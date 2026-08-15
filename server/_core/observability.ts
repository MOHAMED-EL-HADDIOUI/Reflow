import { randomUUID } from "node:crypto";
import { consumeDistributedRateLimit, persistAuditLog } from "../db";

const buckets = new Map<string, { count: number; resetAt: number }>();

export function requestId() {
  return randomUUID();
}

function persistStructuredAudit(level: "info" | "error", event: string, data: Record<string, unknown>) {
  const merchantId = typeof data.merchantId === "number" ? data.merchantId : null;
  const actorUserId = typeof data.userId === "number" ? data.userId : null;
  const requestIdValue = typeof data.requestId === "string" ? data.requestId : null;
  void persistAuditLog({ merchantId, actorUserId, requestId: requestIdValue, level, event, payload: data });
}

export function audit(event: string, data: Record<string, unknown> = {}) {
  console.info(JSON.stringify({ ts: new Date().toISOString(), level: "info", event, ...data }));
  persistStructuredAudit("info", event, data);
}

export function auditError(event: string, error: unknown, data: Record<string, unknown> = {}) {
  const message = error instanceof Error ? error.message : String(error);
  const payload = { error: message, ...data };
  console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event, ...payload }));
  persistStructuredAudit("error", event, payload);
}

export async function assertDistributedRateLimit(key: string, limit = 30, windowMs = 60_000, context: Record<string, unknown> = {}) {
  const result = await consumeDistributedRateLimit(key, limit, windowMs);
  if (result.distributed) {
    if (!result.available) {
      const error = new Error("Trop de requêtes, veuillez réessayer dans un instant");
      auditError("rate_limit.exceeded", error, { key, limit, windowMs, distributed: true, ...context });
      throw error;
    }
    return;
  }
  assertRateLimit(key, limit, windowMs, { ...context, distributed: false });
}

export function assertRateLimit(key: string, limit = 30, windowMs = 60_000, context: Record<string, unknown> = {}) {
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  if (current.count >= limit) {
    const error = new Error("Trop de requêtes, veuillez réessayer dans un instant");
    auditError("rate_limit.exceeded", error, { key, limit, windowMs, ...context });
    throw error;
  }
  current.count += 1;
}
