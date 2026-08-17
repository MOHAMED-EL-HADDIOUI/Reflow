import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { and, desc, eq, like, max, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  InsertUser,
  users,
  merchants,
  returnDecisions,
  returns,
  pilotMetrics,
  fraudRules,
  teamInvitations,
  fraudRuleVersions,
  rateLimitBuckets,
  auditLogs,
} from "../drizzle/schema";
import { ENV } from "./_core/env";
import { calculatePersistedReturnMetrics } from "@shared/metrics";
import {
  calculateFraudScore,
  type FraudConfig,
  type RecommendedAction,
} from "@shared/returns";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// Release the mysql2 pool on graceful shutdown. drizzle-orm exposes the
// underlying callback-style pool as `$client` when built from a connection
// string; if it is absent (no DATABASE_URL, future driver change) this no-ops.
export async function closeDb() {
  const client = (
    _db as unknown as {
      $client?: { end: (cb: (err?: Error | null) => void) => void };
    } | null
  )?.$client;
  _db = null;
  if (!client) return;
  await new Promise<void>(resolve => {
    client.end(err => {
      if (err) console.warn("[Database] Pool close failed:", err.message);
      resolve();
    });
  });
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
    console.warn(
      "[Database] Audit log persistence failed:",
      error instanceof Error ? error.message : String(error)
    );
    return false;
  }
}

export async function listAuditLogsForMerchant(
  merchantId: number,
  options: { from?: Date; to?: Date; limit?: number } = {}
) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [eq(auditLogs.merchantId, merchantId)];
  if (options.from)
    conditions.push(sql`${auditLogs.createdAt} >= ${options.from}`);
  if (options.to) conditions.push(sql`${auditLogs.createdAt} <= ${options.to}`);
  return db
    .select()
    .from(auditLogs)
    .where(and(...conditions))
    .orderBy(desc(auditLogs.createdAt))
    .limit(Math.min(options.limit ?? 1000, 5000));
}

export async function deleteAuditLogsBefore(merchantId: number, before: Date) {
  const db = await getDb();
  if (!db) return 0;
  const result = await db
    .delete(auditLogs)
    .where(
      and(
        eq(auditLogs.merchantId, merchantId),
        sql`${auditLogs.createdAt} < ${before}`
      )
    );
  return Number(result[0]?.affectedRows ?? 0);
}

export async function checkDatabaseHealth() {
  const db = await getDb();
  if (!db) return false;
  try {
    await db.execute(sql`SELECT 1`);
    return true;
  } catch (error) {
    console.warn(
      "[Database] Health check failed:",
      error instanceof Error ? error.message : String(error)
    );
    return false;
  }
}

/**
 * SE-04: atomic, race-free rate limiting. The bucket is created/reset with a
 * single upsert, then a conditional UPDATE increments the counter only while
 * under the limit — `affectedRows === 1` is the allow decision, so concurrent
 * requests can never read-then-write past the limit. When the database is
 * unavailable we report `distributed: false` and let the caller fall back to
 * its in-memory per-instance limiter (fail-degraded, never fail-open here).
 */
export async function consumeDistributedRateLimit(
  key: string,
  limit: number,
  windowMs: number
) {
  const db = await getDb();
  if (!db) return { available: true, distributed: false as const };
  const resetAt = new Date(Date.now() + windowMs);
  await db
    .insert(rateLimitBuckets)
    .values({ key, count: 0, resetAt })
    .onDuplicateKeyUpdate({
      set: {
        // Expired windows reset to zero before the conditional increment below.
        // Column order matters: MySQL evaluates assignments left-to-right, so
        // `count` still sees the pre-update `resetAt` here.
        count: sql`IF(${rateLimitBuckets.resetAt} <= CURRENT_TIMESTAMP(3), 0, ${rateLimitBuckets.count})`,
        resetAt: sql`IF(${rateLimitBuckets.resetAt} <= CURRENT_TIMESTAMP(3), ${resetAt}, ${rateLimitBuckets.resetAt})`,
      },
    });
  const consumed = await db
    .update(rateLimitBuckets)
    .set({ count: sql`${rateLimitBuckets.count} + 1` })
    .where(
      and(
        eq(rateLimitBuckets.key, key),
        sql`${rateLimitBuckets.count} < ${limit}`
      )
    );
  const allowed = Number(consumed[0]?.affectedRows ?? 0) === 1;
  const [bucket] = await db
    .select({
      count: rateLimitBuckets.count,
      resetAt: rateLimitBuckets.resetAt,
    })
    .from(rateLimitBuckets)
    .where(eq(rateLimitBuckets.key, key))
    .limit(1);
  return {
    available: allowed,
    distributed: true as const,
    count: bucket?.count ?? 0,
    resetAt: bucket?.resetAt ?? resetAt,
  };
}

/**
 * SE-10: the auth layer calls upsertUser on every request; writing unchanged
 * profile rows each time is pure write amplification. Writes are throttled to
 * one per user per interval — the first sighting always writes, later calls
 * skip until the interval elapses.
 */
const USER_UPSERT_MIN_INTERVAL_MS = 5 * 60 * 1000;
const lastUserUpsertAt = new Map<string, number>();

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const now = Date.now();
  const lastWrite = lastUserUpsertAt.get(user.openId);
  if (lastWrite !== undefined && now - lastWrite < USER_UPSERT_MIN_INTERVAL_MS)
    return;
  const db = await getDb();
  if (!db) return;
  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  const textFields = ["name", "email", "loginMethod"] as const;
  for (const field of textFields) {
    if (user[field] !== undefined) {
      values[field] = user[field] ?? null;
      updateSet[field] = user[field] ?? null;
    }
  }
  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }
  values.lastSignedIn ??= new Date();
  if (!Object.keys(updateSet).length) updateSet.lastSignedIn = new Date();
  await db
    .insert(users)
    .values(values)
    .onDuplicateKeyUpdate({ set: updateSet });
  lastUserUpsertAt.set(user.openId, now);
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(users)
    .where(eq(users.openId, openId))
    .limit(1);
  return result[0];
}

// SE-10: webhook HMAC keys are stored encrypted at rest (AES-256-GCM) so a
// database leak does not hand out working signature forgeries. The key is
// derived from JWT_SECRET on every operation; when it is absent (CI runs that
// only set DATABASE_URL) storage falls back to plaintext and reads pass
// values through. Format: "enc:v1:" + base64(iv || ciphertext || tag).
// Legacy plaintext rows keep reading until they are rewritten.
const WEBHOOK_SECRET_ENC_PREFIX = "enc:v1:";
// Explicit 128-bit auth tag: passing the length to create(Ci|De)cipheriv
// pins verification to a full tag, so a truncated tag cannot be smuggled in
// to spoof ciphertexts (Semgrep gcm-no-tag-length).
const GCM_AUTH_TAG_LENGTH = 16;

function getAtRestKey(): Buffer | null {
  const secret = ENV.cookieSecret;
  return secret ? createHash("sha256").update(secret).digest() : null;
}

function encryptAtRest(plaintext: string): string {
  const key = getAtRestKey();
  if (!key) return plaintext;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, {
    authTagLength: GCM_AUTH_TAG_LENGTH,
  });
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const blob = Buffer.concat([iv, ciphertext, cipher.getAuthTag()]);
  return WEBHOOK_SECRET_ENC_PREFIX + blob.toString("base64");
}

function decryptAtRest(stored: string): string | undefined {
  if (!stored.startsWith(WEBHOOK_SECRET_ENC_PREFIX)) return stored || undefined;
  const key = getAtRestKey();
  if (!key) return undefined; // encrypted but no key: unreadable, treat as missing
  try {
    const blob = Buffer.from(
      stored.slice(WEBHOOK_SECRET_ENC_PREFIX.length),
      "base64"
    );
    if (blob.length < 29) return undefined; // iv(12) + tag(16) + at least 1 byte
    const iv = blob.subarray(0, 12);
    const ciphertext = blob.subarray(12, blob.length - 16);
    const tag = blob.subarray(blob.length - 16);
    const decipher = createDecipheriv("aes-256-gcm", key, iv, {
      authTagLength: GCM_AUTH_TAG_LENGTH,
    });
    decipher.setAuthTag(tag);
    return decipher.update(ciphertext) + decipher.final("utf8");
  } catch {
    return undefined; // tampered blob or wrong key: treat as missing, never crash
  }
}

export async function getMerchantWebhookSecret(merchantId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const row = await db
    .select({ webhookSecret: merchants.webhookSecret })
    .from(merchants)
    .where(eq(merchants.id, merchantId))
    .limit(1);
  const stored = row[0]?.webhookSecret;
  return stored ? decryptAtRest(stored) : undefined;
}

export async function configureMerchantConnection(
  userId: number,
  merchantId: number | null,
  platform: string,
  shopDomain: string
) {
  const db = await getDb();
  if (!db || !merchantId)
    return {
      persisted: false as const,
      reason: "merchant_missing_or_database_unavailable",
    };
  const secret = randomBytes(24).toString("hex");
  // SE-11: saving credentials is not proof of a working link, so the status
  // stays "not_connected". Nothing flips it to "connected" on configure; the
  // first signed webhook/CSV import is the evidence the UI can point to via
  // `lastIngestedAt`.
  // SE-10: store the HMAC key encrypted at rest; the plaintext is returned to
  // the caller once (shown to the merchant, never re-readable from the API).
  await db
    .update(merchants)
    .set({
      ecommercePlatform: platform,
      shopDomain,
      webhookSecret: encryptAtRest(secret),
    })
    .where(eq(merchants.id, merchantId));
  return {
    persisted: true as const,
    platform,
    shopDomain,
    webhookSecret: secret,
    configuredBy: userId,
  };
}

/**
 * SE-11: report only persisted, verifiable integration state — the merchant's
 * configured platform/domain/status plus the last time a non-manual return was
 * actually ingested. No synthetic "healthy" signal.
 */
export async function getMerchantConnection(merchantId: number | null) {
  const db = await getDb();
  if (!db || !merchantId) return undefined;
  const rows = await db
    .select({
      ecommercePlatform: merchants.ecommercePlatform,
      shopDomain: merchants.shopDomain,
      connectionStatus: merchants.connectionStatus,
    })
    .from(merchants)
    .where(eq(merchants.id, merchantId))
    .limit(1);
  if (!rows[0]) return undefined;
  const [lastIngested] = await db
    .select({ at: max(returns.createdAt) })
    .from(returns)
    .where(
      and(
        eq(returns.merchantId, merchantId),
        sql`${returns.ingestionSource} <> 'manual'`
      )
    );
  return { ...rows[0], lastIngestedAt: lastIngested?.at ?? null };
}

export async function createMerchantForUser(
  userId: number,
  name: string,
  industry: string
) {
  const db = await getDb();
  if (!db) return { merchantId: null, persisted: false };
  const slug = `${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}-${userId}`;
  const merchant = await db
    .insert(merchants)
    .values({ name, slug, industry, onboardingCompleted: 1 })
    .$returningId();
  const merchantId = merchant[0]?.id;
  if (merchantId)
    await db.update(users).set({ merchantId }).where(eq(users.id, userId));
  return { merchantId: merchantId ?? null, persisted: true };
}

export type ReturnFilters = {
  status?: string;
  risk?: string;
  search?: string;
  limit?: number;
  offset?: number;
};

function serializeReturn(item: typeof returns.$inferSelect) {
  return {
    ...item,
    amount: Number(item.amount),
    recoverableValue: Number(item.recoverableValue),
    customerReturnRate: Number(item.customerReturnRate),
  };
}

/**
 * SE-06: filtering and pagination happen in SQL, not in application memory —
 * the previous implementation selected every merchant row and filtered in JS.
 */
export async function getReturnsForMerchant(
  merchantId: number | null,
  filters: ReturnFilters = {}
) {
  const limit = Math.min(Math.max(1, Math.floor(filters.limit ?? 50)), 200);
  const offset = Math.max(0, Math.floor(filters.offset ?? 0));
  const db = await getDb();
  if (!db || !merchantId)
    return {
      items: [] as Array<ReturnType<typeof serializeReturn>>,
      total: 0,
      limit,
      offset,
    };
  const conditions = [eq(returns.merchantId, merchantId)];
  if (filters.status && filters.status !== "all")
    conditions.push(sql`${returns.status} = ${filters.status}`);
  if (filters.risk && filters.risk !== "all")
    conditions.push(sql`${returns.riskBand} = ${filters.risk}`);
  const query = filters.search?.toLowerCase().trim();
  if (query) {
    const pattern = `%${query.replace(/[\\%_]/g, match => `\\${match}`)}%`;
    conditions.push(
      or(
        like(returns.orderNumber, pattern),
        like(returns.customerName, pattern),
        like(returns.productName, pattern)
      )!
    );
  }
  const whereClause = and(...conditions);
  const [countRow, rows] = await Promise.all([
    db
      .select({ value: sql<number>`COUNT(*)` })
      .from(returns)
      .where(whereClause),
    db
      .select()
      .from(returns)
      .where(whereClause)
      .orderBy(desc(returns.createdAt), desc(returns.id))
      .limit(limit)
      .offset(offset),
  ]);
  return {
    items: rows.map(serializeReturn),
    total: Number(countRow[0]?.value ?? 0),
    limit,
    offset,
  };
}

export async function getReturnForMerchant(
  returnId: number,
  merchantId: number | null
) {
  const db = await getDb();
  if (!db || !merchantId) return undefined;
  const row = await db
    .select()
    .from(returns)
    .where(and(eq(returns.id, returnId), eq(returns.merchantId, merchantId)))
    .limit(1);
  return row[0] ? serializeReturn(row[0]) : undefined;
}

export async function getDashboardOverview(merchantId: number | null) {
  const db = await getDb();
  if (!db || !merchantId) return undefined;
  // The metrics helper only considers the trailing 30 days; pre-filter in SQL
  // so we never materialize the merchant's full returns history.
  const windowStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [metricRows, returnRows] = await Promise.all([
    db
      .select()
      .from(pilotMetrics)
      .where(eq(pilotMetrics.merchantId, merchantId))
      .orderBy(desc(pilotMetrics.periodEnd))
      .limit(1),
    db
      .select({
        riskScore: returns.riskScore,
        amount: returns.amount,
        recoverableValue: returns.recoverableValue,
        createdAt: returns.createdAt,
      })
      .from(returns)
      .where(
        and(
          eq(returns.merchantId, merchantId),
          sql`${returns.createdAt} >= ${windowStart}`
        )
      ),
  ]);
  const metric = metricRows[0];
  if (!metric && returnRows.length === 0) return undefined;
  const derived = calculatePersistedReturnMetrics(returnRows);
  return { metric, averageFraud: derived.averageFraud, derived };
}

function isDuplicateKeyError(error: unknown): boolean {
  const candidate = error as {
    code?: string;
    errno?: number;
    message?: string;
    cause?: unknown;
  };
  return (
    candidate?.code === "ER_DUP_ENTRY" ||
    candidate?.errno === 1062 ||
    candidate?.message?.includes("Duplicate entry") === true ||
    (candidate?.cause ? isDuplicateKeyError(candidate.cause) : false)
  );
}

const IMPORT_BATCH_SIZE = 100;

/**
 * SE-06: bulk import. Rows carrying an externalId ride the
 * (merchantId, externalId) unique index via a single upsert per batch — a
 * no-op ON DUPLICATE KEY UPDATE means duplicates are skipped without a
 * per-row round trip. Rows without an externalId keep the legacy
 * orderNumber pre-check (that column has no unique constraint).
 */
export async function importReturnsForMerchant(
  merchantId: number | null,
  rows: Array<Record<string, unknown>>
) {
  const db = await getDb();
  if (!db || !merchantId)
    return {
      persisted: false as const,
      imported: 0,
      skipped: 0,
      reason: "merchant_missing_or_database_unavailable",
    };
  let imported = 0;
  let skipped = 0;
  const keyed = rows.filter(
    row => row.externalId != null && String(row.externalId).length > 0
  );
  const unkeyed = rows.filter(row => !keyed.includes(row));
  for (let start = 0; start < keyed.length; start += IMPORT_BATCH_SIZE) {
    const batch = keyed
      .slice(start, start + IMPORT_BATCH_SIZE)
      .map(row => ({ ...(row as typeof returns.$inferInsert), merchantId }));
    const result = await db
      .insert(returns)
      .values(batch)
      .onDuplicateKeyUpdate({
        set: { merchantId: sql`${returns.merchantId}` },
      });
    const inserted = Number(result[0]?.affectedRows ?? 0);
    imported += inserted;
    skipped += batch.length - inserted;
  }
  for (const row of unkeyed) {
    const duplicate = await db
      .select({ id: returns.id })
      .from(returns)
      .where(
        and(
          eq(returns.merchantId, merchantId),
          eq(returns.orderNumber, String(row.orderNumber))
        )
      )
      .limit(1);
    if (duplicate.length) {
      skipped += 1;
      continue;
    }
    try {
      await db
        .insert(returns)
        .values({ ...(row as typeof returns.$inferInsert), merchantId });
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

const DECISION_STATUS: Record<
  RecommendedAction,
  "approved" | "review" | "processing"
> = {
  refund: "approved",
  exchange: "approved",
  review: "review",
  resale: "processing",
  refurbish: "processing",
  liquidation: "processing",
};

/**
 * Decision insert + return update run in one transaction so a failure can
 * never leave a decision recorded against an unchanged return (or vice
 * versa). "review" is a first-class decision keeping the return in human
 * review (AI-08).
 */
export async function saveReturnDecision(
  returnId: number,
  action: RecommendedAction,
  note: string | undefined,
  userId: number,
  merchantId: number | null
) {
  const db = await getDb();
  if (!db) return { persisted: false, reason: "database_unavailable" as const };
  if (!merchantId)
    return { persisted: false, reason: "merchant_missing" as const };
  try {
    await db.transaction(async tx => {
      const owned = await tx
        .select({ id: returns.id })
        .from(returns)
        .where(
          and(eq(returns.id, returnId), eq(returns.merchantId, merchantId))
        )
        .limit(1);
      if (!owned.length) throw new Error("return_not_owned");
      await tx
        .insert(returnDecisions)
        .values({ returnId, action, note, decidedBy: userId });
      await tx
        .update(returns)
        .set({ status: DECISION_STATUS[action], recommendedAction: action })
        .where(
          and(eq(returns.id, returnId), eq(returns.merchantId, merchantId))
        );
    });
    return { persisted: true as const };
  } catch (error) {
    if (error instanceof Error && error.message === "return_not_owned")
      return { persisted: false, reason: "return_not_owned" as const };
    throw error;
  }
}

/**
 * AI-02: re-score every merchant return after a rules change, using the
 * signals persisted on each row. The temporal-anomaly signal is not stored
 * (it is synthetic at ingestion), so re-scoring treats it as zero — the
 * breakdown UI says as much. Rows whose band escalates to high while still
 * early in the workflow are moved to "escalated".
 */
export async function rescoreReturnsForMerchant(
  merchantId: number | null,
  config: FraudConfig
) {
  const db = await getDb();
  if (!db || !merchantId)
    return {
      persisted: false as const,
      updated: 0,
      reason: "merchant_missing_or_database_unavailable",
    };
  const rows = await db
    .select({
      id: returns.id,
      amount: returns.amount,
      customerReturnRate: returns.customerReturnRate,
      returnCount90d: returns.returnCount90d,
      crossAccountSignal: returns.crossAccountSignal,
      riskScore: returns.riskScore,
      riskBand: returns.riskBand,
      status: returns.status,
    })
    .from(returns)
    .where(eq(returns.merchantId, merchantId));
  let updated = 0;
  await db.transaction(async tx => {
    for (const row of rows) {
      const { score, band } = calculateFraudScore(
        {
          customerReturnRate: Number(row.customerReturnRate),
          returnCount90d: row.returnCount90d,
          amount: Number(row.amount),
          crossAccountSignal: row.crossAccountSignal,
          timingAnomaly: 0,
        },
        config
      );
      const escalates =
        band === "high" && (row.status === "new" || row.status === "review");
      if (score === row.riskScore && band === row.riskBand && !escalates)
        continue;
      await tx
        .update(returns)
        .set({
          riskScore: score,
          riskBand: band,
          ...(escalates ? { status: "escalated" as const } : {}),
        })
        .where(eq(returns.id, row.id));
      updated += 1;
    }
  });
  return { persisted: true as const, updated };
}

export async function listMerchantMembers(merchantId: number | null) {
  if (!merchantId) return [];
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      lastSignedIn: users.lastSignedIn,
    })
    .from(users)
    .where(eq(users.merchantId, merchantId));
}

export async function updateMerchantMemberRole(
  merchantId: number | null,
  memberId: number,
  role: "admin" | "analyst"
) {
  if (!merchantId)
    return { persisted: false as const, reason: "merchant_missing" };
  const db = await getDb();
  if (!db) return { persisted: false as const, reason: "database_unavailable" };
  const member = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, memberId), eq(users.merchantId, merchantId)))
    .limit(1);
  if (!member[0])
    return { persisted: false as const, reason: "member_not_found" };
  await db
    .update(users)
    .set({ role })
    .where(and(eq(users.id, memberId), eq(users.merchantId, merchantId)));
  return { persisted: true as const, role };
}

export async function getMerchantFraudRule(merchantId: number | null) {
  if (!merchantId) return undefined;
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(fraudRules)
    .where(and(eq(fraudRules.merchantId, merchantId), eq(fraudRules.active, 1)))
    .limit(1);
  return rows[0];
}

export async function upsertMerchantFraudRule(
  merchantId: number | null,
  input: {
    name: string;
    lowThreshold: number;
    reviewThreshold: number;
    customerHistoryWeight: number;
    frequencyWeight: number;
    valueWeight: number;
    crossAccountWeight: number;
    temporalWeight: number;
    amountBaseline?: number;
  }
) {
  if (!merchantId)
    return { persisted: false as const, reason: "merchant_missing" };
  const db = await getDb();
  if (!db) return { persisted: false as const, reason: "database_unavailable" };
  const current = await getMerchantFraudRule(merchantId);
  // Decimal columns take strings on insert/update; the numeric baseline is
  // normalized to two decimals like every other persisted amount.
  const values = {
    name: input.name,
    lowThreshold: input.lowThreshold,
    reviewThreshold: input.reviewThreshold,
    customerHistoryWeight: input.customerHistoryWeight,
    frequencyWeight: input.frequencyWeight,
    valueWeight: input.valueWeight,
    crossAccountWeight: input.crossAccountWeight,
    temporalWeight: input.temporalWeight,
    amountBaseline:
      input.amountBaseline === undefined
        ? undefined
        : input.amountBaseline.toFixed(2),
  };
  if (current) {
    await db
      .update(fraudRules)
      .set({ ...values, updatedAt: new Date() })
      .where(
        and(
          eq(fraudRules.id, current.id),
          eq(fraudRules.merchantId, merchantId)
        )
      );
    await db
      .insert(fraudRuleVersions)
      .values({
        merchantId,
        ruleName: input.name,
        snapshot: JSON.stringify(input),
      });
    return { persisted: true as const, id: current.id };
  }
  const created = await db
    .insert(fraudRules)
    .values({ merchantId, ...values })
    .$returningId();
  await db
    .insert(fraudRuleVersions)
    .values({
      merchantId,
      ruleName: input.name,
      snapshot: JSON.stringify(input),
    });
  return { persisted: true as const, id: created[0]?.id ?? null };
}

/**
 * SE-03: pilot metrics are persisted, not recomputed from demo data. The
 * unique (merchantId, periodStart, periodEnd) index makes the write an
 * idempotent upsert per reporting period.
 */
export async function recordPilotMetrics(
  merchantId: number | null,
  input: {
    periodStart: Date;
    periodEnd: Date;
    returnRate: number;
    csat: number;
    repeatPurchaseRate: number;
    recoveredValue: number;
    savings: number;
  }
) {
  if (!merchantId)
    return { persisted: false as const, reason: "merchant_missing" };
  const db = await getDb();
  if (!db) return { persisted: false as const, reason: "database_unavailable" };
  const values = {
    merchantId,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    returnRate: input.returnRate.toFixed(2),
    csat: input.csat.toFixed(2),
    repeatPurchaseRate: input.repeatPurchaseRate.toFixed(2),
    recoveredValue: input.recoveredValue.toFixed(2),
    savings: input.savings.toFixed(2),
  };
  await db
    .insert(pilotMetrics)
    .values(values)
    .onDuplicateKeyUpdate({
      set: {
        returnRate: values.returnRate,
        csat: values.csat,
        repeatPurchaseRate: values.repeatPurchaseRate,
        recoveredValue: values.recoveredValue,
        savings: values.savings,
      },
    });
  return { persisted: true as const };
}

export async function createTeamInvitation(
  merchantId: number | null,
  email: string,
  role: "admin" | "analyst"
) {
  if (!merchantId)
    return { persisted: false as const, reason: "merchant_missing" };
  const db = await getDb();
  if (!db) return { persisted: false as const, reason: "database_unavailable" };
  const token = randomBytes(32).toString("hex");
  // SE-09: only the SHA-256 hash is persisted. The raw token is returned to
  // the caller once (sent by email) — a database leak then exposes hashes
  // that are useless without a 256-bit preimage.
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const created = await db
    .insert(teamInvitations)
    .values({
      merchantId,
      email: email.toLowerCase().trim(),
      role,
      token: tokenHash,
      expiresAt,
    })
    .$returningId();
  return {
    persisted: true as const,
    id: created[0]?.id ?? null,
    token,
    expiresAt,
  };
}

export async function listTeamInvitations(merchantId: number | null) {
  if (!merchantId) return [];
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(teamInvitations)
    .where(eq(teamInvitations.merchantId, merchantId));
}

/**
 * UX-02: accept a pending team invitation. The invitation is consumed
 * conditionally (status must still be "pending" at update time) so two users
 * racing on the same token cannot both claim it, then the accepting user is
 * attached to the merchant with the invited role — both in one transaction.
 * SE-09: the token is looked up by SHA-256 hash (only the hash is stored) and
 * the accepting user's account email must match the invited address.
 */
export async function acceptTeamInvitation(token: string, userId: number) {
  const db = await getDb();
  if (!db)
    return {
      persisted: false as const,
      reason: "database_unavailable" as const,
    };
  const normalized = token.trim();
  if (!normalized)
    return { persisted: false as const, reason: "invitation_invalid" as const };
  const tokenHash = createHash("sha256").update(normalized).digest("hex");
  const [invitation] = await db
    .select()
    .from(teamInvitations)
    .where(eq(teamInvitations.token, tokenHash))
    .limit(1);
  if (!invitation || invitation.status !== "pending")
    return { persisted: false as const, reason: "invitation_invalid" as const };
  if (invitation.expiresAt.getTime() <= Date.now())
    return { persisted: false as const, reason: "invitation_expired" as const };
  const [merchant] = await db
    .select({ id: merchants.id, name: merchants.name })
    .from(merchants)
    .where(eq(merchants.id, invitation.merchantId))
    .limit(1);
  if (!merchant)
    return { persisted: false as const, reason: "merchant_missing" as const };
  try {
    await db.transaction(async tx => {
      const claimed = await tx
        .update(teamInvitations)
        .set({ status: "accepted" })
        .where(
          and(
            eq(teamInvitations.id, invitation.id),
            eq(teamInvitations.status, "pending")
          )
        );
      if (Number(claimed[0]?.affectedRows ?? 0) !== 1)
        throw new Error("invitation_invalid");
      const [accepting] = await tx
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (
        !accepting ||
        (accepting.email ?? "").toLowerCase().trim() !== invitation.email
      ) {
        throw new Error("invitation_email_mismatch");
      }
      await tx
        .update(users)
        .set({ merchantId: merchant.id, role: invitation.role })
        .where(eq(users.id, userId));
    });
  } catch (error) {
    if (error instanceof Error && error.message === "invitation_invalid")
      return {
        persisted: false as const,
        reason: "invitation_invalid" as const,
      };
    if (error instanceof Error && error.message === "invitation_email_mismatch")
      return {
        persisted: false as const,
        reason: "invitation_email_mismatch" as const,
      };
    throw error;
  }
  return {
    persisted: true as const,
    merchantId: merchant.id,
    merchantName: merchant.name,
    role: invitation.role,
  };
}
