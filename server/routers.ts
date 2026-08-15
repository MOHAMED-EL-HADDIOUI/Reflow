import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { actionLabels, reasonLabels } from "@shared/returns";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { commerceRouter } from "./routers/commerce";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { configureMerchantConnection, createMerchantForUser, createTeamInvitation, deleteAuditLogsBefore, getDashboardOverview, getMerchantConnection, getMerchantFraudRule, getMerchantWebhookSecret, getReturnForMerchant, getReturnsForMerchant, importReturnsForMerchant, listAuditLogsForMerchant, listMerchantMembers, listTeamInvitations, saveReturnDecision, updateMerchantMemberRole, upsertMerchantFraudRule } from "./db";
import { parseReturnsCsv, parseShopifyReturnPayload, parseWebhookPayload, toReturnInsert, verifyShopifyWebhookSignature, verifyWebhookSignature } from "./ingestion";
import { assertDistributedRateLimit, audit, auditError, requestId } from "./_core/observability";

const returnIdSchema = z.object({ id: z.number().int().positive() });

function enrichReturn(item: NonNullable<Awaited<ReturnType<typeof getReturnForMerchant>>>) {
  return {
    ...item,
    reasonLabel: reasonLabels[item.reason],
    actionLabel: actionLabels[item.recommendedAction],
    scoreBreakdown: [
      { label: "Historique client", value: Math.min(item.customerReturnRate * 0.35, 35), max: 35 },
      { label: "Fréquence 90 jours", value: Math.min((item.returnCount90d / 8) * 25, 25), max: 25 },
      { label: "Valeur de commande", value: Math.min((item.amount / 500) * 15, 15), max: 15 },
      { label: "Signal cross-compte", value: item.crossAccountSignal, max: 15 },
      { label: "Anomalie temporelle", value: item.riskScore > 70 ? 7 : 2, max: 10 },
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
    activity: protectedProcedure.query(async ({ ctx }) => (await getReturnsForMerchant(ctx.user.merchantId ?? null)).slice(0, 5)),
  }),
  returns: router({
    list: protectedProcedure
      .input(z.object({ status: z.string().optional(), risk: z.string().optional(), search: z.string().optional() }).optional())
      .query(({ input, ctx }) => getReturnsForMerchant(ctx.user.merchantId ?? null, input)),
    getById: protectedProcedure.input(returnIdSchema).query(async ({ input, ctx }) => {
      const item = await getReturnForMerchant(input.id, ctx.user.merchantId ?? null);
      if (!item) throw new Error("Retour introuvable pour cet espace marchand");
      return enrichReturn(item);
    }),
    decide: protectedProcedure
      .input(z.object({ id: z.number().int().positive(), action: z.enum(["refund", "exchange", "resale", "refurbish", "liquidation"]), note: z.string().max(500).optional() }))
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
      const row = toReturnInsert(input.provider === "shopify" ? parseShopifyReturnPayload(input.payload) : parseWebhookPayload(input.payload), input.merchantId);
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
      const rows = parsed.rows.map(row => toReturnInsert(row, ctx.user.merchantId ?? 0));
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
    updateFraud: protectedProcedure.input(z.object({ name: z.string().min(2).max(160), lowThreshold: z.number().int().min(0).max(99), reviewThreshold: z.number().int().min(1).max(100), customerHistoryWeight: z.number().int().min(0).max(100), frequencyWeight: z.number().int().min(0).max(100), valueWeight: z.number().int().min(0).max(100), crossAccountWeight: z.number().int().min(0).max(100), temporalWeight: z.number().int().min(0).max(100) })).mutation(async ({ input, ctx }) => {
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
      const result = await upsertMerchantFraudRule(ctx.user.merchantId ?? null, input);
      if (!result.persisted) {
        const error = new Error(`Règle non persistée: ${result.reason}`);
        auditError("rules.update_fraud.persistence_failed", error, { requestId: rid, userId: ctx.user.id, merchantId: ctx.user.merchantId ?? null });
        throw error;
      }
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
      return connection ?? { ecommercePlatform: null, shopDomain: null, connectionStatus: "disconnected", updatedAt: null };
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
      return { success: true as const, platform: result.platform, shopDomain: result.shopDomain, webhookConfigured: true as const };
    }),
  }),
  audit: router({
    exportCsv: protectedProcedure.input(z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional(), limit: z.number().int().min(1).max(5000).default(1000) }).optional()).query(async ({ input, ctx }) => {
      if (ctx.user.role !== "admin") throw new Error("Seul un administrateur peut exporter les journaux d’audit");
      const merchantId = ctx.user.merchantId;
      if (!merchantId) throw new Error("Aucun espace marchand associé");
      const rows = await listAuditLogsForMerchant(merchantId, input ?? {});
      const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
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
      const result = await createMerchantForUser(ctx.user.id, input.storeName, input.industry);
      if (!result.persisted) throw new Error("Onboarding non persisté: base de données indisponible");
      return { success: true, ...input, ...result };
    }),
  }),
});

export type AppRouter = typeof appRouter;
