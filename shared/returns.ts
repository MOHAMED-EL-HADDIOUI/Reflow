export type ReturnReason =
  | "defect"
  | "change_of_mind"
  | "damaged"
  | "wrong_variant"
  | "fraud_suspected";
export type ReturnStatus =
  | "new"
  | "review"
  | "approved"
  | "processing"
  | "completed"
  | "escalated";
export type RecommendedAction =
  | "refund"
  | "exchange"
  | "resale"
  | "refurbish"
  | "liquidation"
  | "review";

export const reasonLabels: Record<ReturnReason, string> = {
  defect: "Défaut produit",
  change_of_mind: "Changement d’avis",
  damaged: "Article endommagé",
  wrong_variant: "Taille / variante",
  fraud_suspected: "Fraude suspectée",
};

export const actionLabels: Record<RecommendedAction, string> = {
  refund: "Remboursement",
  exchange: "Échange",
  resale: "Revente",
  refurbish: "Reconditionnement",
  liquidation: "Liquidation",
  review: "Revue humaine",
};

export type FraudInputs = {
  customerReturnRate: number;
  returnCount90d: number;
  amount: number;
  crossAccountSignal: number;
  timingAnomaly: number;
};

export type FraudWeights = {
  history: number;
  frequency: number;
  value: number;
  crossAccount: number;
  timing: number;
};

export type FraudThresholds = {
  /** Upper bound of the low band: score <= lowThreshold is "low". */
  lowThreshold: number;
  /** Lower bound of the high band: score >= reviewThreshold is "high". */
  reviewThreshold: number;
};

export type FraudConfig = {
  weights: FraudWeights;
  thresholds: FraudThresholds;
  /** Order value at which the value signal saturates (merchant AOV scale). */
  amountBaseline?: number;
};

/** 90-day return count at which the frequency signal saturates. */
export const FREQUENCY_SATURATION_RETURNS = 8;
/** Raw cross-account signal value at which the signal saturates. */
export const CROSS_ACCOUNT_SIGNAL_MAX = 15;
/** Raw timing-anomaly value at which the signal saturates. */
export const TIMING_ANOMALY_MAX = 10;
/** Default order value used to normalize the value signal. */
export const DEFAULT_AMOUNT_BASELINE = 500;

/**
 * Scoring configuration matching the seeded fraudRules defaults.
 * Merchant-specific rules (weights summing to 100, strictly increasing
 * thresholds) are validated in rules.updateFraud and must be threaded
 * through here — the defaults only apply when a merchant has no rule.
 */
export const DEFAULT_FRAUD_CONFIG: FraudConfig = {
  weights: { history: 35, frequency: 25, value: 15, crossAccount: 15, timing: 10 },
  thresholds: { lowThreshold: 34, reviewThreshold: 70 },
  amountBaseline: DEFAULT_AMOUNT_BASELINE,
};

const clampUnit = (value: number) => Math.max(0, Math.min(1, value));

/**
 * Deterministic five-signal fraud score. Each normalized signal is
 * multiplied by its configured weight and saturates at that weight, so
 * the total stays within 0–100 when the weights sum to 100.
 */
export function calculateFraudScore(
  input: FraudInputs,
  config: FraudConfig = DEFAULT_FRAUD_CONFIG,
) {
  const { weights, thresholds } = config;
  const amountBaseline = config.amountBaseline ?? DEFAULT_AMOUNT_BASELINE;

  const signals = {
    history:
      clampUnit(Math.max(0, input.customerReturnRate) / 100) * weights.history,
    frequency:
      clampUnit(Math.max(0, input.returnCount90d) / FREQUENCY_SATURATION_RETURNS) *
      weights.frequency,
    value: clampUnit(Math.max(0, input.amount) / amountBaseline) * weights.value,
    crossAccount:
      clampUnit(Math.max(0, input.crossAccountSignal) / CROSS_ACCOUNT_SIGNAL_MAX) *
      weights.crossAccount,
    timing:
      clampUnit(Math.max(0, input.timingAnomaly) / TIMING_ANOMALY_MAX) *
      weights.timing,
  };

  const score = Math.round(
    Math.max(
      0,
      Math.min(
        100,
        signals.history +
          signals.frequency +
          signals.value +
          signals.crossAccount +
          signals.timing,
      ),
    ),
  );

  const band =
    score >= thresholds.reviewThreshold
      ? ("high" as const)
      : score > thresholds.lowThreshold
        ? ("review" as const)
        : ("low" as const);

  return { score, band, signals };
}

export function recommendAction(
  input: {
    reason: ReturnReason;
    amount: number;
    conditionScore: number;
    fraudScore: number;
  },
  config: FraudConfig = DEFAULT_FRAUD_CONFIG,
): RecommendedAction {
  if (input.fraudScore >= config.thresholds.reviewThreshold) return "review";
  if (input.reason === "defect" || input.reason === "damaged") {
    return input.conditionScore >= 70 ? "refurbish" : "liquidation";
  }
  if (input.reason === "wrong_variant") return "exchange";
  if (input.reason === "change_of_mind") {
    return input.conditionScore >= 65 ? "resale" : "refund";
  }
  return "refund";
}

/**
 * Share of the return amount recoverable per action, before the
 * condition factor is applied. "review" recovers nothing until a human
 * decision is made; "refund" is a pure cost.
 *
 * AI-07: these multipliers are planning assumptions from industry-standard
 * recovery ranges (exchange retains most value; liquidation is cents on the
 * dollar), NOT measured outcomes for any merchant. They must be recalibrated
 * from realized recovery data once decisions settle; the savings they feed
 * are estimates and should be presented as such.
 */
export const RECOVERY_MULTIPLIERS: Record<RecommendedAction, number> = {
  refund: 0,
  exchange: 0.82,
  resale: 0.72,
  refurbish: 0.58,
  liquidation: 0.24,
  review: 0,
};

/**
 * AI-07: `conditionFactor` (0.6 + score/250) linearly scales the multiplier
 * so a return in poor condition recovers less — another planning assumption
 * to replace with merchant-specific calibration once outcomes are observed.
 */
export function estimateRecovery(input: {
  amount: number;
  action: RecommendedAction;
  conditionScore: number;
}) {
  const conditionFactor = 0.6 + input.conditionScore / 250;
  return Math.round(
    input.amount * RECOVERY_MULTIPLIERS[input.action] * conditionFactor,
  );
}

export const demoReturns = [
  { id: 1, orderNumber: "#RF-10482", customerName: "Camille Martin", productName: "Studio Tote — Sable", reason: "change_of_mind" as const, status: "new" as const, amount: 185, riskScore: 18, riskBand: "low" as const, recommendedAction: "resale" as const, recoverableValue: 126, recoveryChannel: "Revente directe", createdAt: "2026-08-15T08:42:00Z", customerReturnRate: 8, returnCount90d: 1, crossAccountSignal: 0 },
  { id: 2, orderNumber: "#RF-10477", customerName: "Antoine Bernard", productName: "Noma Knit — Écru", reason: "wrong_variant" as const, status: "review" as const, amount: 129, riskScore: 46, riskBand: "review" as const, recommendedAction: "exchange" as const, recoverableValue: 102, recoveryChannel: "Échange assisté", createdAt: "2026-08-15T07:18:00Z", customerReturnRate: 22, returnCount90d: 3, crossAccountSignal: 4 },
  { id: 3, orderNumber: "#RF-10469", customerName: "Sofia Rossi", productName: "Lumen Sneaker — 39", reason: "fraud_suspected" as const, status: "escalated" as const, amount: 248, riskScore: 82, riskBand: "high" as const, recommendedAction: "refund" as const, recoverableValue: 0, recoveryChannel: "Revue humaine", createdAt: "2026-08-14T18:33:00Z", customerReturnRate: 74, returnCount90d: 7, crossAccountSignal: 13 },
  { id: 4, orderNumber: "#RF-10461", customerName: "Léa Fontaine", productName: "Onda Lamp — Noisette", reason: "damaged" as const, status: "processing" as const, amount: 310, riskScore: 29, riskBand: "low" as const, recommendedAction: "refurbish" as const, recoverableValue: 176, recoveryChannel: "Atelier partenaire", createdAt: "2026-08-14T16:05:00Z", customerReturnRate: 11, returnCount90d: 1, crossAccountSignal: 1 },
  { id: 5, orderNumber: "#RF-10455", customerName: "Nina Dupont", productName: "Miro Set — 4 pièces", reason: "defect" as const, status: "approved" as const, amount: 420, riskScore: 12, riskBand: "low" as const, recommendedAction: "liquidation" as const, recoverableValue: 96, recoveryChannel: "Liquidation contrôlée", createdAt: "2026-08-14T12:47:00Z", customerReturnRate: 5, returnCount90d: 0, crossAccountSignal: 0 },
  { id: 6, orderNumber: "#RF-10439", customerName: "Louis Perez", productName: "Arc Chair — Graphite", reason: "change_of_mind" as const, status: "completed" as const, amount: 680, riskScore: 21, riskBand: "low" as const, recommendedAction: "resale" as const, recoverableValue: 488, recoveryChannel: "Revente directe", createdAt: "2026-08-13T11:26:00Z", customerReturnRate: 9, returnCount90d: 1, crossAccountSignal: 0 },
];

export const dashboardMetrics = {
  returnRate: { value: 6.8, delta: -1.4, label: "Taux de retour" },
  recoveredValue: { value: 18420, delta: 18.6, label: "Valeur récupérée" },
  fraudScore: { value: 28, delta: -6.2, label: "Score fraude moyen" },
  savings: { value: 12680, delta: 24.1, label: "Économies réalisées" },
  csat: 92,
  repeatPurchaseRate: 38,
};
