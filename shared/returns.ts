export type ReturnReason = "defect" | "change_of_mind" | "damaged" | "wrong_variant" | "fraud_suspected";
export type ReturnStatus = "new" | "review" | "approved" | "processing" | "completed" | "escalated";
export type RecommendedAction = "refund" | "exchange" | "resale" | "refurbish" | "liquidation";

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
};

export type FraudInputs = {
  customerReturnRate: number;
  returnCount90d: number;
  amount: number;
  crossAccountSignal: number;
  timingAnomaly: number;
};

export function calculateFraudScore(input: FraudInputs) {
  const history = Math.min(input.customerReturnRate * 0.35, 35);
  const frequency = Math.min((input.returnCount90d / 8) * 25, 25);
  const value = Math.min((input.amount / 500) * 15, 15);
  const crossAccount = Math.min(input.crossAccountSignal, 15);
  const timing = Math.min(input.timingAnomaly, 10);
  const score = Math.round(Math.max(0, Math.min(100, history + frequency + value + crossAccount + timing)));
  return { score, band: score >= 70 ? "high" as const : score >= 35 ? "review" as const : "low" as const };
}

export function recommendAction(input: { reason: ReturnReason; amount: number; conditionScore: number; fraudScore: number }) {
  if (input.fraudScore >= 70) return "review" as const;
  if (input.reason === "defect" || input.reason === "damaged") {
    return input.conditionScore >= 70 ? "refurbish" as const : "liquidation" as const;
  }
  if (input.reason === "wrong_variant") return "exchange" as const;
  if (input.reason === "change_of_mind") return input.conditionScore >= 65 ? "resale" as const : "refund" as const;
  return "refund" as const;
}

export function estimateRecovery(input: { amount: number; action: RecommendedAction; conditionScore: number }) {
  const multipliers: Record<RecommendedAction, number> = {
    refund: 0,
    exchange: 0.82,
    resale: 0.72,
    refurbish: 0.58,
    liquidation: 0.24,
  };
  const conditionFactor = 0.6 + input.conditionScore / 250;
  return Math.round(input.amount * multipliers[input.action] * conditionFactor);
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
