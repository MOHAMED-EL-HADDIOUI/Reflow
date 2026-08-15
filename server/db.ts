import { randomBytes } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { InsertUser, users, merchants, returnDecisions, returns, pilotMetrics, fraudRules, teamInvitations, fraudRuleVersions, rateLimitBuckets, auditLogs } from "../drizzle/schema";
import { ENV } from './_core/env';
import { calculatePersistedReturnMetrics } from "@shared/metrics";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try { _db = drizzle(process.env.DATABASE_URL); }
    catch (error) { console.warn("[Database] Failed to connect:", error); _db = null; }
  }
  return _db;
}

export async function persistAuditLog(input: {
  merchantId?: number | null;
  actorUserId?: number | null;
  requestId?: string | null;
  level: "info" | "error";
  event: string;
  payload: Record<string, unknown>;
}) {
  const db = await getDb();
  if (!db) return false;
  try {
    await db.insert(auditLogs).values({
      merchantId: input.merchantId ?? null,
      actorUserId: input.actorUserId ?? null,
      requestId: input.requestId ?? null,
      level: input.level,
      event: input.event,
      payload: JSON.stringify(input.payload),
    });
    return true;
  } catch (error) {
    console.warn("[Database] Audit log persistence failed:", error instanceof Error ? error.message : String(error));
    return false;
  }
}

export async function listAuditLogsForMerchant(merchantId: number, options: { from?: Date; to?: Date; limit?: number } = {}) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [eq(auditLogs.merchantId, merchantId)];
  if (options.from) conditions.push(sql`${auditLogs.createdAt} >= ${options.from}`);
  if (options.to) conditions.push(sql`${auditLogs.createdAt} <= ${options.to}`);
  return db.select().from(auditLogs).where(and(...conditions)).orderBy(desc(auditLogs.createdAt)).limit(Math.min(options.limit ?? 1000, 5000));
}

export async function deleteAuditLogsBefore(merchantId: number, before: Date) {
  const db = await getDb();
  if (!db) return 0;
  const result = await db.delete(auditLogs).where(and(eq(auditLogs.merchantId, merchantId), sql`${auditLogs.createdAt} < ${before}`));
  return Number(result[0]?.affectedRows ?? 0);
}

export async function checkDatabaseHealth() {
  const db = await getDb();
  if (!db) return false;
  try {
    await db.execute(sql`SELECT 1`);
    return true;
  } catch (error) {
    console.warn("[Database] Health check failed:", error instanceof Error ? error.message : String(error));
    return false;
  }
}

export async function consumeDistributedRateLimit(key: string, limit: number, windowMs: number) {
  const db = await getDb();
  if (!db) return { available: true, distributed: false as const };
  const resetAt = new Date(Date.now() + windowMs);
  await db.insert(rateLimitBuckets).values({ key, count: 1, resetAt }).onDuplicateKeyUpdate({
    set: {
      count: sql`IF(${rateLimitBuckets.resetAt} <= CURRENT_TIMESTAMP, 1, ${rateLimitBuckets.count} + 1)`,
      resetAt: sql`IF(${rateLimitBuckets.resetAt} <= CURRENT_TIMESTAMP, ${resetAt}, ${rateLimitBuckets.resetAt})`,
    },
  });
  const [bucket] = await db.select({ count: rateLimitBuckets.count, resetAt: rateLimitBuckets.resetAt }).from(rateLimitBuckets).where(eq(rateLimitBuckets.key, key)).limit(1);
  return { available: !bucket || bucket.count <= limit, distributed: true as const, count: bucket?.count ?? 0, resetAt: bucket?.resetAt ?? resetAt };
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;
  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  const textFields = ["name", "email", "loginMethod"] as const;
  for (const field of textFields) { if (user[field] !== undefined) { values[field] = user[field] ?? null; updateSet[field] = user[field] ?? null; } }
  if (user.lastSignedIn !== undefined) { values.lastSignedIn = user.lastSignedIn; updateSet.lastSignedIn = user.lastSignedIn; }
  if (user.role !== undefined) { values.role = user.role; updateSet.role = user.role; }
  else if (user.openId === ENV.ownerOpenId) { values.role = 'admin'; updateSet.role = 'admin'; }
  values.lastSignedIn ??= new Date();
  if (!Object.keys(updateSet).length) updateSet.lastSignedIn = new Date();
  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result[0];
}

export async function getMerchantWebhookSecret(merchantId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const row = await db.select({ webhookSecret: merchants.webhookSecret }).from(merchants).where(eq(merchants.id, merchantId)).limit(1);
  return row[0]?.webhookSecret ?? undefined;
}

export async function configureMerchantConnection(userId: number, merchantId: number | null, platform: string, shopDomain: string) {
  const db = await getDb();
  if (!db || !merchantId) return { persisted: false as const, reason: "merchant_missing_or_database_unavailable" };
  const secret = randomBytes(24).toString("hex");
  await db.update(merchants).set({ ecommercePlatform: platform, shopDomain, connectionStatus: "connected", webhookSecret: secret }).where(eq(merchants.id, merchantId));
  return { persisted: true as const, platform, shopDomain, webhookSecret: secret, configuredBy: userId };
}

export async function getMerchantConnection(merchantId: number | null) {
  const db = await getDb();
  if (!db || !merchantId) return undefined;
  const rows = await db.select({ ecommercePlatform: merchants.ecommercePlatform, shopDomain: merchants.shopDomain, connectionStatus: merchants.connectionStatus }).from(merchants).where(eq(merchants.id, merchantId)).limit(1);
  return rows[0];
}

export async function createMerchantForUser(userId: number, name: string, industry: string) {
  const db = await getDb();
  if (!db) return { merchantId: null, persisted: false };
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${userId}`;
  const merchant = await db.insert(merchants).values({ name, slug, industry, onboardingCompleted: 1 }).$returningId();
  const merchantId = merchant[0]?.id;
  if (merchantId) await db.update(users).set({ merchantId }).where(eq(users.id, userId));
  return { merchantId: merchantId ?? null, persisted: true };
}

export type ReturnFilters = { status?: string; risk?: string; search?: string };

function serializeReturn(item: typeof returns.$inferSelect) {
  return { ...item, amount: Number(item.amount), recoverableValue: Number(item.recoverableValue), customerReturnRate: Number(item.customerReturnRate) };
}

export async function getReturnsForMerchant(merchantId: number | null, filters: ReturnFilters = {}) {
  const db = await getDb();
  if (!db || !merchantId) return [];
  const rows = await db.select().from(returns).where(eq(returns.merchantId, merchantId)).orderBy(desc(returns.createdAt));
  const query = filters.search?.toLowerCase().trim();
  return rows.filter(item => {
    const statusMatch = !filters.status || filters.status === "all" || item.status === filters.status;
    const riskMatch = !filters.risk || filters.risk === "all" || item.riskBand === filters.risk;
    const searchMatch = !query || [item.orderNumber, item.customerName, item.productName].some(value => value.toLowerCase().includes(query));
    return statusMatch && riskMatch && searchMatch;
  }).map(serializeReturn);
}

export async function getReturnForMerchant(returnId: number, merchantId: number | null) {
  const db = await getDb();
  if (!db || !merchantId) return undefined;
  const row = await db.select().from(returns).where(and(eq(returns.id, returnId), eq(returns.merchantId, merchantId))).limit(1);
  return row[0] ? serializeReturn(row[0]) : undefined;
}

export async function getDashboardOverview(merchantId: number | null) {
  const db = await getDb();
  if (!db || !merchantId) return undefined;
  const [metricRows, returnRows] = await Promise.all([
    db.select().from(pilotMetrics).where(eq(pilotMetrics.merchantId, merchantId)).orderBy(desc(pilotMetrics.periodEnd)).limit(1),
    db.select({ riskScore: returns.riskScore, amount: returns.amount, recoverableValue: returns.recoverableValue, createdAt: returns.createdAt }).from(returns).where(eq(returns.merchantId, merchantId)),
  ]);
  const metric = metricRows[0];
  if (!metric && returnRows.length === 0) return undefined;
  const derived = calculatePersistedReturnMetrics(returnRows);
  return { metric, averageFraud: derived.averageFraud, derived };
}

function isDuplicateKeyError(error: unknown): boolean {
  const candidate = error as { code?: string; errno?: number; message?: string; cause?: unknown };
  return candidate?.code === "ER_DUP_ENTRY" || candidate?.errno === 1062 || candidate?.message?.includes("Duplicate entry") === true || (candidate?.cause ? isDuplicateKeyError(candidate.cause) : false);
}

export async function importReturnsForMerchant(merchantId: number | null, rows: Array<Record<string, unknown>>) {
  const db = await getDb();
  if (!db || !merchantId) return { persisted: false as const, imported: 0, skipped: 0, reason: "merchant_missing_or_database_unavailable" };
  let imported = 0;
  let skipped = 0;
  for (const row of rows) {
    const duplicate = await db.select({ id: returns.id }).from(returns).where(row.externalId ? and(eq(returns.merchantId, merchantId), eq(returns.externalId, String(row.externalId))) : and(eq(returns.merchantId, merchantId), eq(returns.orderNumber, String(row.orderNumber)))).limit(1);
    if (duplicate.length) { skipped += 1; continue; }
    try {
      await db.insert(returns).values({ ...(row as typeof returns.$inferInsert), merchantId });
      imported += 1;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        skipped += 1;
        continue;
      }
      throw error;
    }
  }
  return { persisted: true as const, imported, skipped };
}

export async function saveReturnDecision(returnId: number, action: string, note: string | undefined, userId: number, merchantId: number | null) {
  const db = await getDb();
  if (!db) return { persisted: false, reason: "database_unavailable" as const };
  if (!merchantId) return { persisted: false, reason: "merchant_missing" as const };
  const owned = await db.select({ id: returns.id }).from(returns).where(and(eq(returns.id, returnId), eq(returns.merchantId, merchantId))).limit(1);
  if (!owned.length) return { persisted: false, reason: "return_not_owned" as const };
  await db.insert(returnDecisions).values({ returnId, action, note, decidedBy: userId });
  await db.update(returns).set({ status: action === "refund" || action === "exchange" ? "approved" : "processing", recommendedAction: action as "refund" | "exchange" | "resale" | "refurbish" | "liquidation" }).where(and(eq(returns.id, returnId), eq(returns.merchantId, merchantId)));
  return { persisted: true as const };
}


export async function listMerchantMembers(merchantId: number | null) {
  if (!merchantId) return [];
  const db = await getDb();
  if (!db) return [];
  return db.select({ id: users.id, name: users.name, email: users.email, role: users.role, lastSignedIn: users.lastSignedIn }).from(users).where(eq(users.merchantId, merchantId));
}

export async function updateMerchantMemberRole(merchantId: number | null, memberId: number, role: "admin" | "analyst") {
  if (!merchantId) return { persisted: false as const, reason: "merchant_missing" };
  const db = await getDb();
  if (!db) return { persisted: false as const, reason: "database_unavailable" };
  const member = await db.select({ id: users.id }).from(users).where(and(eq(users.id, memberId), eq(users.merchantId, merchantId))).limit(1);
  if (!member[0]) return { persisted: false as const, reason: "member_not_found" };
  await db.update(users).set({ role }).where(and(eq(users.id, memberId), eq(users.merchantId, merchantId)));
  return { persisted: true as const, role };
}


export async function getMerchantFraudRule(merchantId: number | null) {
  if (!merchantId) return undefined;
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(fraudRules).where(and(eq(fraudRules.merchantId, merchantId), eq(fraudRules.active, 1))).limit(1);
  return rows[0];
}

export async function upsertMerchantFraudRule(merchantId: number | null, input: { name: string; lowThreshold: number; reviewThreshold: number; customerHistoryWeight: number; frequencyWeight: number; valueWeight: number; crossAccountWeight: number; temporalWeight: number }) {
  if (!merchantId) return { persisted: false as const, reason: "merchant_missing" };
  const db = await getDb();
  if (!db) return { persisted: false as const, reason: "database_unavailable" };
  const current = await getMerchantFraudRule(merchantId);
  if (current) {
    await db.update(fraudRules).set({ ...input, updatedAt: new Date() }).where(and(eq(fraudRules.id, current.id), eq(fraudRules.merchantId, merchantId)));
    await db.insert(fraudRuleVersions).values({ merchantId, ruleName: input.name, snapshot: JSON.stringify(input) });
    return { persisted: true as const, id: current.id };
  }
  const created = await db.insert(fraudRules).values({ merchantId, ...input }).$returningId();
  await db.insert(fraudRuleVersions).values({ merchantId, ruleName: input.name, snapshot: JSON.stringify(input) });
  return { persisted: true as const, id: created[0]?.id ?? null };
}


export async function createTeamInvitation(merchantId: number | null, email: string, role: "admin" | "analyst") {
  if (!merchantId) return { persisted: false as const, reason: "merchant_missing" };
  const db = await getDb();
  if (!db) return { persisted: false as const, reason: "database_unavailable" };
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const created = await db.insert(teamInvitations).values({ merchantId, email: email.toLowerCase().trim(), role, token, expiresAt }).$returningId();
  return { persisted: true as const, id: created[0]?.id ?? null, token, expiresAt };
}

export async function listTeamInvitations(merchantId: number | null) {
  if (!merchantId) return [];
  const db = await getDb();
  if (!db) return [];
  return db.select().from(teamInvitations).where(eq(teamInvitations.merchantId, merchantId));
}
