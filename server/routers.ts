import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { actionLabels, calculateFraudScore, DEFAULT_FRAUD_CONFIG, reasonLabels, type FraudConfig } from "@shared/returns";
import type { FraudRule } from "../drizzle/schema";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { commerceRouter } from "./routers/commerce";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { acceptTeamInvitation, configureMerchantConnection, createMerchantForUser, createTeamInvitation, deleteAuditLogsBefore, getDashboardOverview, getMerchantConnection, getMerchantFraudRule, getMerchantWebhookSecret, getReturnForMerchant, getReturnsForMerchant, importReturnsForMerchant, listAuditLogsForMerchant, listMerchantMembers, listTeamInvitations, rescoreReturnsForMerchant, saveReturnDecision, updateMerchantMemberRole, upsertMerchantFraudRule } from "./db";
import { parseReturnsCsv, parseShopifyReturnPayload, parseWebhookPayload, toReturnInsert, verifyShopifyWebhookSignature, verifyWebhookSignature } from "./ingestion";
import { assertDistributedRateLimit, audit, auditError, requestId } from "./_core/observability";

const returnIdSchema = z.object({ id: z.number().int().positive() });

// SE-04: a throwaway HMAC key so the "no secret configured" rejection costs
// the same work as a real signature check — the error message is identical in
// both cases, and the timing oracle for merchant enumeration is closed.
const DUMMY_WEBHOOK_SECRET = "reflow-dummy-webhook-secret-for-timing";

/** Map a persisted merchant fraud rule onto the scoring configuration. */
export function fraudRuleToConfig(rule: FraudRule | null | undefined): FraudConfig | undefined {
  if (!rule) return undefined;
  return {
    weights: {
      history: rule.customerHistoryWeight,
      frequency: rule.frequencyWeight,
      value: rule.valueWeight,
      crossAccount: rule.crossAccountWeight,
      timing: rule.temporalWeight,
    },
    thresholds: { lowThreshold: rule.lowThreshold, reviewThreshold: rule.reviewThreshold },
    amountBaseline: Number(rule.amountBaseline),
  };
}

/**
 * AI-01: the breakdown shown in the UI is derived from the same
 * merchant-configured scoring function used at ingestion — no hardcoded copy.
 */
function enrichReturn(item: NonNullable<Awaited<ReturnType<typeof getReturnForMerchant>>>, config?: FraudConfig) {
  const analysis = calculateFraudScore({
    customerReturnRate: Number(item.customerReturnRate),
    returnCount90d: item.returnCount90d,
    amount: Number(item.amount),
    crossAccountSignal: item.crossAccountSignal,
    timingAnomaly: 0, // le signal temporel n'est pas conservé après l'ingestion
  }, config);
  const weights = { ...DEFAULT_FRAUD_CONFIG.weights, ...config?.weights };
  return {
    ...item,
    reasonLabel: reasonLabels[item.reason],
    actionLabel: actionLabels[item.recommendedAction],
    scoreBreakdown: [
      { label: "Historique client", value: analysis.signals.history, max: weights.history },
      { label: "Fréquence 90 jours", value: analysis.signals.frequency, max: weights.frequency },
      { label: "Valeur de commande", value: analysis.signals.value, max: weights.value },
      { label: "Signal cross-compte", value: analysis.signals.crossAccount, max: weights.crossAccount },
      { label: "Anomalie temporelle", value: analysis.signals.timing, max: weights.timing },
    ],
    timeline: [
      { label: "Demande reçue", detail: "Le portail retour a transmis la demande", date: item.createdAt, tone: "blue" },
      { label: "Analyse Reflow terminée", detail: `Score de fraude ${item.riskScore}/100 · ${item.riskBand === "high" ? "revue requise" : "confiance suffisante"}`, date: item.updatedAt, tone: item.riskBand === "high" ? "red" : "green" },
      { label: "Recommandation prête", detail: `${actionLabels[item.recommendedAction]} · valeur estimée ${item.recoverableValue} €`, date: item.updatedAt, tone: "purple" },
    ],
  };
}

export const appRouter = router({
  system: systemRouter,
  commerce: commerceRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  dashboard: router({
    overview: protectedProcedure.query(async ({ ctx }) => {
      const overview = await getDashboardOverview(ctx.user.merchantId ?? null);
      if (!overview) return null;
      const metric = overview.metric;
      if (!metric) return { returnRate: { label: "Taux de retour", value: 0, delta: 0 }, recoveredValue: { label: "Valeur récupérée", value: 0, delta: 0 }, fraudScore: { label: "Score fraude moyen", value: overview.averageFraud, delta: 0 }, savings: { label: "Économies réalisées", value: 0, delta: 0 }, csat: 0, repeatPurchaseRate: 0 };
      return {
        returnRate: { label: "Taux de retour", value: Number(metric.returnRate), delta: 0 },
        recoveredValue: { label: "Valeur récupérée", value: Number(metric.recoveredValue), delta: 0 },
        fraudScore: { label: "Score fraude moyen", value: overview.averageFraud, delta: 0 },
        savings: { label: "Économies réalisées", value: Number(metric.savings), delta: 0 },
        csat: Number(metric.csat),
        repeatPurchaseRate: Number(metric.repeatPurchaseRate),
      };
    }),
    activity: protectedProcedure.query(async ({ ctx }) => (await getReturnsForMerchant(ctx.user.merchantId ?? null, { limit: 5 })).items),
  }),
  returns: router({
    list: protectedProcedure
      .input(z.object({ status: z.string().optional(), risk: z.string().optional(), search: z.string().max(200).optional(), limit: z.number().int().min(1).max(200).optional(), offset: z.number().int().min(0).optional() }).optional())
      .query(({ input, ctx }) => getReturnsForMerchant(ctx.user.merchantId ?? null, input)),
    getById: protectedProcedure.input(returnIdSchema).query(async ({ input, ctx }) => {
      const item = await getReturnForMerchant(input.id, ctx.user.merchantId ?? null);
      if (!item) throw new Error("Retour introuvable pour cet espace marchand");
      const config = fraudRuleToConfig(await getMerchantFraudRule(ctx.user.merchantId ?? null));
      return enrichReturn(item, config);
    }),
    decide: protectedProcedure
      .input(z.object({ id: z.number().int().positive(), action: z.enum(["refund", "exchange", "resale", "refurbish", "liquidation", "review"]), note: z.string().max(500).optional() }))
      .mutation(async ({ input, ctx }) => {
        if (!["admin", "analyst"].includes(ctx.user.role)) throw new Error("Rôle non autorisé");
        const persistence = await saveReturnDecision(input.id, input.action, input.note, ctx.user.id, ctx.user.merchantId ?? null);
        if (!persistence.persisted) throw new Error(`Décision non persistée: ${persistence.reason}`);
        return { success: true, ...persistence, id: input.id, action: input.action, decidedBy: ctx.user.id, decidedAt: new Date().toISOString() };
      }),
  }),
  ingestion: router({
    webhook: publicProcedure.input(z.object({ merchantId: z.number().int().positive(), payload: z.string().min(10).max(200_000), signature: z.string().min(16), provider: z.enum(["reflow", "shopify"]).default("reflow") })).mutation(async ({ input }) => {
      const rid = requestId();
      await assertDistributedRateLimit(`webhook:${input.merchantId}`, 60, 60_000, { requestId: rid, merchantId: input.merchantId });
      audit("returns.webhook.received", { requestId: rid, merchantId: input.merchantId });
      const secret = await getMerchantWebhookSecret(input.merchantId);
      if (!secret) {
        // SE-04: burn a dummy HMAC so the "no secret configured" path and the
        // "wrong signature" path take comparable time — a fast rejection would
        // let an attacker enumerate which merchant ids have no integration.
        verifyWebhookSignature(input.payload, input.signature, DUMMY_WEBHOOK_SECRET);
        const error = new Error("Signature webhook invalide");
        auditError("returns.webhook.rejected_missing_secret", error, { requestId: rid, merchantId: input.merchantId });
        throw error;
      }
      const validSignature = input.provider === "shopify" ? verifyShopifyWebhookSignature(input.payload, input.signature, secret) : verifyWebhookSignature(input.payload, input.signature, secret);
      if (!validSignature) {
        const error = new Error("Signature webhook invalide");
        auditError("returns.webhook.rejected", error, { requestId: rid, merchantId: input.merchantId });
        throw error;
      }
      const config = fraudRuleToConfig(await getMerchantFraudRule(input.merchantId));
      const row = toReturnInsert(input.provider === "shopify" ? parseShopifyReturnPayload(input.payload) : parseWebhookPayload(input.payload), input.merchantId, config);
      const result = await importReturnsForMerchant(input.merchantId, [{ ...row, ingestionSource: "webhook" }]);
      if (!result.persisted) {
        const error = new Error("Webhook non persisté");
        auditError("returns.webhook.persistence_failed", error, { requestId: rid, merchantId: input.merchantId });
        throw error;
      }
      audit("returns.webhook.completed", { requestId: rid, merchantId: input.merchantId, imported: result.imported, skipped: result.skipped });
      return { success: true as const, imported: result.imported, skipped: result.skipped };
    }),
    importCsv: protectedProcedure.input(z.object({ csv: z.string().min(20).max(2_000_000) })).mutation(async ({ input, ctx }) => {
      const rid = requestId();
      await assertDistributedRateLimit(`import:${ctx.user.id}`, 10, 60_000, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
      audit("returns.import_csv.started", { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
      if (!["admin", "analyst"].includes(ctx.user.role)) {
        const error = new Error("Rôle non autorisé pour importer des retours");
        auditError("returns.import_csv.forbidden", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      const parsed = parseReturnsCsv(input.csv);
      if (parsed.issues.length) return { success: false as const, imported: 0, skipped: 0, issues: parsed.issues };
      const config = fraudRuleToConfig(await getMerchantFraudRule(ctx.user.merchantId ?? null));
      const rows = parsed.rows.map(row => toReturnInsert(row, ctx.user.merchantId ?? 0, config));
      const result = await importReturnsForMerchant(ctx.user.merchantId ?? null, rows);
      if (!result.persisted) {
        const error = new Error("Import impossible : espace marchand ou base indisponible");
        auditError("returns.import_csv.persistence_failed", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      audit("returns.import_csv.completed", { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null, imported: result.imported, skipped: result.skipped });
      return { success: true as const, imported: result.imported, skipped: result.skipped, issues: [] };
    }),
  }),
  rules: router({
    fraud: protectedProcedure.query(({ ctx }) => getMerchantFraudRule(ctx.user.merchantId ?? null)),
    updateFraud: protectedProcedure.input(z.object({ name: z.string().min(2).max(160), lowThreshold: z.number().int().min(0).max(99), reviewThreshold: z.number().int().min(1).max(100), customerHistoryWeight: z.number().int().min(0).max(100), frequencyWeight: z.number().int().min(0).max(100), valueWeight: z.number().int().min(0).max(100), crossAccountWeight: z.number().int().min(0).max(100), temporalWeight: z.number().int().min(0).max(100), amountBaseline: z.number().min(1).max(1_000_000).optional() })).mutation(async ({ input, ctx }) => {
      const rid = requestId();
      await assertDistributedRateLimit(`rules:${ctx.user.id}`, 20, 60_000, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
      if (ctx.user.role !== "admin") {
        const error = new Error("Seul un administrateur peut modifier les règles IA");
        auditError("rules.update_fraud.forbidden", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      const total = input.customerHistoryWeight + input.frequencyWeight + input.valueWeight + input.crossAccountWeight + input.temporalWeight;
      if (total !== 100) {
        const error = new Error("La somme des pondérations doit être égale à 100");
        auditError("rules.update_fraud.invalid_weights", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      if (input.lowThreshold >= input.reviewThreshold) {
        const error = new Error("Les seuils doivent être croissants");
        auditError("rules.update_fraud.invalid_thresholds", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      if (input.amountBaseline !== undefined && !(input.amountBaseline >= 1 && input.amountBaseline <= 1_000_000)) {
        const error = new Error("Le montant de référence doit être compris entre 1 et 1 000 000");
        auditError("rules.update_fraud.invalid_baseline", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      const result = await upsertMerchantFraudRule(ctx.user.merchantId ?? null, input);
      if (!result.persisted) {
        const error = new Error(`Règle non persistée: ${result.reason}`);
        auditError("rules.update_fraud.persistence_failed", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      const config = fraudRuleToConfig(await getMerchantFraudRule(ctx.user.merchantId ?? null));
      if (!config) {
        const error = new Error("Règle introuvable après la mise à jour");
        auditError("rules.update_fraud.rule_missing", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      // AI-02: apply the updated configuration to every existing return so the
      // merchant's tuning takes effect immediately, not just on new ingests.
      const rescored = await rescoreReturnsForMerchant(ctx.user.merchantId ?? null, config);
      if (!rescored.persisted) {
        const error = new Error("Règle enregistrée mais recalcul des retours existants impossible");
        auditError("rules.update_fraud.rescore_failed", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      audit("rules.update_fraud.completed", { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null, rescored: rescored.updated });
      return { success: true as const, ...input, id: result.id };
    }),
  }),
  team: router({
    members: protectedProcedure.query(({ ctx }) => listMerchantMembers(ctx.user.merchantId ?? null)),
    invitations: protectedProcedure.query(({ ctx }) => listTeamInvitations(ctx.user.merchantId ?? null)),
    invite: protectedProcedure.input(z.object({ email: z.string().email(), role: z.enum(["admin", "analyst"]) })).mutation(async ({ input, ctx }) => {
      const rid = requestId();
      await assertDistributedRateLimit(`team-invite:${ctx.user.id}`, 10, 60_000, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
      if (ctx.user.role !== "admin") {
        const error = new Error("Seul un administrateur peut inviter un membre");
        auditError("team.invite.forbidden", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      const result = await createTeamInvitation(ctx.user.merchantId ?? null, input.email, input.role);
      if (!result.persisted) {
        const error = new Error(`Invitation non persistée: ${result.reason}`);
        auditError("team.invite.persistence_failed", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      return { success: true as const, ...input, token: result.token, expiresAt: result.expiresAt };
    }),
    acceptInvite: protectedProcedure.input(z.object({ token: z.string().min(10).max(96) })).mutation(async ({ input, ctx }) => {
      const rid = requestId();
      await assertDistributedRateLimit(`team-accept:${ctx.user.id}`, 10, 60_000, { requestId: rid, userId: ctx.user.id });
      audit("team.accept_invite.started", { requestId: rid, userId: ctx.user.id });
      // UX-02: invitation acceptance so an invited member actually lands in
      // the merchant workspace instead of a dead link.
      const result = await acceptTeamInvitation(input.token, ctx.user.id);
      if (!result.persisted) {
        const error = new Error(result.reason === "invitation_expired" ? "Cette invitation a expiré" : result.reason === "invitation_invalid" ? "Invitation invalide ou déjà utilisée" : result.reason === "invitation_email_mismatch" ? "Cette invitation est destinée à une autre adresse e-mail" : "Invitation impossible pour le moment");
        auditError("team.accept_invite.failed", error, { requestId: rid, userId: ctx.user.id, reason: result.reason });
        throw error;
      }
      audit("team.accept_invite.completed", { requestId: rid, userId: ctx.user.id, merchantId: result.merchantId });
      return { success: true as const, merchantId: result.merchantId, merchantName: result.merchantName, role: result.role };
    }),
    updateRole: protectedProcedure.input(z.object({ memberId: z.number().int().positive(), role: z.enum(["admin", "analyst"]) })).mutation(async ({ input, ctx }) => {
      const rid = requestId();
      await assertDistributedRateLimit(`team-role:${ctx.user.id}`, 20, 60_000, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
      if (ctx.user.role !== "admin") {
        const error = new Error("Seul un administrateur peut modifier les rôles");
        auditError("team.update_role.forbidden", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      const result = await updateMerchantMemberRole(ctx.user.merchantId ?? null, input.memberId, input.role);
      if (!result.persisted) {
        const error = new Error(`Rôle non modifié: ${result.reason}`);
        auditError("team.update_role.persistence_failed", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      return { success: true as const, ...input };
    }),
  }),
  integration: router({
    status: protectedProcedure.query(async ({ ctx }) => {
      const rid = requestId();
      const connection = await getMerchantConnection(ctx.user.merchantId ?? null);
      audit("integration.status.read", { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null, connected: Boolean(connection?.connectionStatus === "connected") });
      // "disconnected" is a sentinel for "no row configured yet" — the schema
      // enum itself only holds not_connected/connected/error.
      return connection ?? { ecommercePlatform: null, shopDomain: null, connectionStatus: "disconnected", updatedAt: null, lastIngestedAt: null };
    }),
    configure: protectedProcedure.input(z.object({ platform: z.enum(["shopify", "woocommerce", "csv"]), shopDomain: z.string().min(3).max(200) })).mutation(async ({ input, ctx }) => {
      const rid = requestId();
      await assertDistributedRateLimit(`integration:${ctx.user.id}`, 10, 60_000, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
      if (!["admin", "analyst"].includes(ctx.user.role)) {
        const error = new Error("Rôle non autorisé pour configurer une intégration");
        auditError("integration.configure.forbidden", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      const result = await configureMerchantConnection(ctx.user.id, ctx.user.merchantId ?? null, input.platform, input.shopDomain);
      if (!result.persisted) {
        const error = new Error("Configuration non persistée");
        auditError("integration.configure.persistence_failed", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
      // SE-11: configure only generates + stores a webhook secret; it performs no
      // connectivity check, so the honest claim is "secret generated" — never
      // "webhook configured". Proof of a working link arrives later via
      // `lastIngestedAt` on integration.status once a signed payload lands.
      return { success: true as const, platform: result.platform, shopDomain: result.shopDomain, webhookSecretGenerated: true as const };
    }),
  }),
  audit: router({
    exportCsv: protectedProcedure.input(z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional(), limit: z.number().int().min(1).max(5000).default(1000) }).optional()).query(async ({ input, ctx }) => {
      if (ctx.user.role !== "admin") throw new Error("Seul un administrateur peut exporter les journaux d’audit");
      const merchantId = ctx.user.merchantId;
      if (!merchantId) throw new Error("Aucun espace marchand associé");
      const rows = await listAuditLogsForMerchant(merchantId, input ?? {});
      // SE-03: CSV formula injection — a cell starting with =, +, -, @, tab or
      // CR can execute in Excel/Sheets when the export is opened. Prefix such
      // cells with a single quote so they render as literal text.
      const escape = (value: unknown) => {
        const text = String(value ?? "").replaceAll('"', '""');
        const dangerous = /^[=+\-@\t\r]/.test(text);
        return `"${dangerous ? `'${text}` : text}"`;
      };
      const header = "id,createdAt,level,event,requestId,actorUserId,payload";
      const body = rows.map(row => [row.id, row.createdAt.toISOString(), row.level, row.event, row.requestId, row.actorUserId, row.payload].map(escape).join(","));
      audit("audit.export.completed", { requestId: requestId(), userId: ctx.user.id, merchantId, count: rows.length });
      return { filename: `reflow-audit-${merchantId}-${new Date().toISOString().slice(0, 10)}.csv`, content: [header, ...body].join("\n"), count: rows.length };
    }),
    purge: protectedProcedure.input(z.object({ retentionDays: z.number().int().min(30).max(3650).default(365) })).mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "admin") throw new Error("Seul un administrateur peut appliquer la rétention des journaux");
      const merchantId = ctx.user.merchantId;
      if (!merchantId) throw new Error("Aucun espace marchand associé");
      const before = new Date(Date.now() - input.retentionDays * 24 * 60 * 60 * 1000);
      const deleted = await deleteAuditLogsBefore(merchantId, before);
      audit("audit.retention.completed", { requestId: requestId(), userId: ctx.user.id, merchantId, retentionDays: input.retentionDays, deleted });
      return { success: true as const, deleted, before: before.toISOString() };
    }),
  }),
  onboarding: router({
    complete: protectedProcedure.input(z.object({ storeName: z.string().min(2), industry: z.string().min(2) })).mutation(async ({ input, ctx }) => {
      const rid = requestId();
      // SE-04: onboarding creates a merchant row; bound it like every other
      // mutating procedure so an account cannot spam merchant creation.
      await assertDistributedRateLimit(`onboarding:${ctx.user.id}`, 5, 60_000, { requestId: rid, userId: ctx.user.id });
      const result = await createMerchantForUser(ctx.user.id, input.storeName, input.industry);
      if (!result.persisted) throw new Error("Onboarding non persisté: base de données indisponible");
      return { success: true, ...input, ...result };
    }),
  }),
});

export type AppRouter = typeof appRouter;
