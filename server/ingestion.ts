import { createHmac, timingSafeEqual } from "node:crypto";
import { calculateFraudScore, estimateRecovery, recommendAction, type FraudConfig } from "@shared/returns";

export type ImportedReturn = {
  externalId?: string;
  orderNumber: string;
  customerName: string;
  customerEmail?: string;
  productName: string;
  reason: "defect" | "change_of_mind" | "damaged" | "wrong_variant" | "fraud_suspected";
  amount: number;
  conditionScore: number;
  customerReturnRate: number;
  returnCount90d: number;
  crossAccountSignal: number;
  timingAnomaly: number;
};

export type ImportIssue = { row: number; message: string };

const reasonAliases: Record<string, ImportedReturn["reason"]> = {
  defect: "defect", défaut: "defect", "defaut produit": "defect",
  change_of_mind: "change_of_mind", "changement d'avis": "change_of_mind", "changement d’avis": "change_of_mind",
  damaged: "damaged", endommagé: "damaged", endommage: "damaged",
  wrong_variant: "wrong_variant", taille: "wrong_variant", variante: "wrong_variant",
  fraud_suspected: "fraud_suspected", fraude: "fraud_suspected", "fraude suspectée": "fraud_suspected",
};

function parseCsvLine(line: string) {
  const values: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') { if (quoted && line[i + 1] === '"') { value += '"'; i += 1; } else quoted = !quoted; }
    else if (char === "," && !quoted) { values.push(value.trim()); value = ""; }
    else value += char;
  }
  values.push(value.trim());
  return values;
}

function numberField(value: string | undefined, field: string, row: number, min = 0, max = Number.POSITIVE_INFINITY) {
  const parsed = Number((value ?? "").replace(",", "."));
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) throw new Error(`Ligne ${row}: ${field} doit être un nombre entre ${min} et ${max === Number.POSITIVE_INFINITY ? "∞" : max}`);
  return parsed;
}

export function parseReturnsCsv(csv: string) {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2) return { rows: [] as ImportedReturn[], issues: [{ row: 1, message: "Le CSV doit contenir un en-tête et au moins une ligne." }] };
  const headers = parseCsvLine(lines[0]).map(header => header.toLowerCase().replace(/\s+/g, "_").trim());
  const required = ["orderNumber", "customerName", "productName", "amount", "reason"];
  const normalizedHeaders = headers.map(header => header.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase());
  const index = (name: string) => normalizedHeaders.indexOf(name.toLowerCase());
  const missing = required.filter(name => index(name) < 0);
  if (missing.length) return { rows: [] as ImportedReturn[], issues: [{ row: 1, message: `Colonnes obligatoires manquantes : ${missing.join(", ")}` }] };
  const rows: ImportedReturn[] = [];
  const issues: ImportIssue[] = [];
  lines.slice(1).forEach((line, offset) => {
    const rowNumber = offset + 2;
    try {
      const cells = parseCsvLine(line);
      const get = (name: string) => cells[index(name)] ?? "";
      const reason = reasonAliases[get("reason").toLowerCase()];
      if (!reason) throw new Error(`Ligne ${rowNumber}: motif inconnu`);
      rows.push({
        externalId: get("externalId") || undefined,
        orderNumber: get("orderNumber"), customerName: get("customerName"), customerEmail: get("customerEmail") || undefined,
        productName: get("productName"), reason,
        amount: numberField(get("amount"), "amount", rowNumber, 0.01, 1000000),
        conditionScore: numberField(get("conditionScore") || "70", "conditionScore", rowNumber, 0, 100),
        customerReturnRate: numberField(get("customerReturnRate") || "0", "customerReturnRate", rowNumber, 0, 100),
        returnCount90d: numberField(get("returnCount90d") || "0", "returnCount90d", rowNumber, 0, 1000),
        crossAccountSignal: numberField(get("crossAccountSignal") || "0", "crossAccountSignal", rowNumber, 0, 15),
        timingAnomaly: numberField(get("timingAnomaly") || "0", "timingAnomaly", rowNumber, 0, 10),
      });
      if (!rows.at(-1)?.orderNumber || !rows.at(-1)?.customerName || !rows.at(-1)?.productName) throw new Error(`Ligne ${rowNumber}: commande, client et produit sont obligatoires`);
    } catch (error) { issues.push({ row: rowNumber, message: error instanceof Error ? error.message : "Ligne invalide" }); }
  });
  return { rows, issues };
}

// SE-04: compare HMACs in constant time and constant length. Comparing the
// hex/base64 strings directly would leak the signature length (and timing) of
// the expected digest; here the expected value is always the raw 32-byte
// digest and a wrongly-encoded candidate pays for a dummy comparison instead
// of an early return.
function compareDigest(expected: Buffer, candidate: Buffer | undefined): boolean {
  if (!candidate || candidate.length !== expected.length) {
    // Burn one comparison either way so reject time does not depend on input.
    timingSafeEqual(expected, expected);
    return false;
  }
  return timingSafeEqual(expected, candidate);
}

export function verifyWebhookSignature(payload: string, signature: string, secret: string) {
  const expected = createHmac("sha256", secret).update(payload).digest();
  const actual = signature.replace(/^sha256=/, "");
  let candidate: Buffer | undefined;
  if (/^[0-9a-fA-F]{64}$/.test(actual)) candidate = Buffer.from(actual, "hex");
  return compareDigest(expected, candidate);
}

export function verifyShopifyWebhookSignature(payload: string, signature: string, secret: string) {
  const expected = createHmac("sha256", secret).update(payload).digest();
  const actual = signature.trim().replace(/^sha256=/, "");
  let candidate: Buffer | undefined;
  if (/^[A-Za-z0-9+/]{43}=$/.test(actual)) candidate = Buffer.from(actual, "base64");
  return compareDigest(expected, candidate);
}

export function parseShopifyReturnPayload(payload: string) {
  const body = JSON.parse(payload) as Record<string, unknown>;
  const customer = (body.customer ?? {}) as Record<string, unknown>;
  const line = Array.isArray(body.line_items) ? ((body.line_items[0] ?? {}) as Record<string, unknown>) : {};
  const reason = body.return_reason ?? body.reason ?? "change_of_mind";
  const firstName = String(customer.first_name ?? "");
  const lastName = String(customer.last_name ?? "");
  const composedName = `${firstName} ${lastName}`.trim();
  const customerName = customer.name ?? (composedName || "Client Shopify");
  return parseWebhookPayload(JSON.stringify({
    externalId: body.id ? `shopify:${String(body.id)}` : undefined,
    orderNumber: body.order_number ?? body.name,
    customerName,
    customerEmail: customer.email,
    productName: line.title ?? line.name ?? body.product_title ?? "Article retourné",
    amount: body.total_price ?? body.current_total_price ?? line.price,
    reason,
    conditionScore: body.condition_score ?? 70,
    customerReturnRate: body.customer_return_rate ?? 0,
    returnCount90d: body.return_count_90d ?? 0,
    crossAccountSignal: body.cross_account_signal ?? 0,
    timingAnomaly: body.timing_anomaly ?? 0,
  }));
}

function webhookNumber(value: unknown, field: string, { min, max, integer = false }: { min: number; max: number; integer?: boolean }) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`Webhook: champ ${field} invalide`);
  if (integer && !Number.isInteger(parsed)) throw new Error(`Webhook: champ ${field} doit être un entier`);
  if (parsed < min || parsed > max) throw new Error(`Webhook: champ ${field} hors bornes (${min}–${max})`);
  return parsed;
}

export function parseWebhookPayload(payload: string) {
  const body = JSON.parse(payload) as Partial<ImportedReturn>;
  const required = ["orderNumber", "customerName", "productName", "amount", "reason"] as const;
  for (const field of required) if (body[field] === undefined || body[field] === "") throw new Error(`Webhook: champ ${field} manquant`);
  const reason = reasonAliases[String(body.reason).toLowerCase()];
  if (!reason) throw new Error("Webhook: motif inconnu");
  // AI-04: reject out-of-range signals instead of letting adversarial or
  // misconfigured payloads feed unbounded values into the fraud score.
  // Ranges mirror parseReturnsCsv so webhook and CSV imports behave identically.
  const amount = webhookNumber(body.amount, "amount", { min: 0.01, max: 1_000_000 });
  const conditionScore = webhookNumber(body.conditionScore ?? 70, "conditionScore", { min: 0, max: 100 });
  const customerReturnRate = webhookNumber(body.customerReturnRate ?? 0, "customerReturnRate", { min: 0, max: 100 });
  const returnCount90d = webhookNumber(body.returnCount90d ?? 0, "returnCount90d", { min: 0, max: 1000, integer: true });
  const crossAccountSignal = webhookNumber(body.crossAccountSignal ?? 0, "crossAccountSignal", { min: 0, max: 15, integer: true });
  const timingAnomaly = webhookNumber(body.timingAnomaly ?? 0, "timingAnomaly", { min: 0, max: 10, integer: true });
  return { externalId: body.externalId, orderNumber: String(body.orderNumber), customerName: String(body.customerName), customerEmail: body.customerEmail, productName: String(body.productName), reason, amount, conditionScore, customerReturnRate, returnCount90d, crossAccountSignal, timingAnomaly } satisfies ImportedReturn;
}

export function toReturnInsert(row: ImportedReturn, merchantId: number, config?: FraudConfig) {
  const fraud = calculateFraudScore(row, config);
  // AI-08: "review" is a first-class recommendation — a suspicious return is
  // sent to human review, never silently converted into a refund.
  const recommendedAction = recommendAction({ reason: row.reason, amount: row.amount, conditionScore: row.conditionScore, fraudScore: fraud.score }, config);
  return {
    merchantId, externalId: row.externalId, ingestionSource: "csv", orderNumber: row.orderNumber, customerName: row.customerName, customerEmail: row.customerEmail,
    productName: row.productName, reason: row.reason, status: fraud.band === "high" ? "escalated" as const : "new" as const,
    amount: row.amount.toFixed(2), riskScore: fraud.score, riskBand: fraud.band, recommendedAction,
    recoverableValue: estimateRecovery({ amount: row.amount, action: recommendedAction, conditionScore: row.conditionScore }).toFixed(2),
    recoveryChannel: recommendedAction === "resale" ? "Revente directe" : recommendedAction === "refurbish" ? "Atelier partenaire" : recommendedAction === "liquidation" ? "Liquidation contrôlée" : "Revue humaine",
    customerReturnRate: row.customerReturnRate.toFixed(2), returnCount90d: row.returnCount90d, crossAccountSignal: row.crossAccountSignal,
  };
}
