export type ReturnMetricRow = { createdAt: Date; amount: number | string; recoverableValue: number | string; riskScore: number };

/**
 * Baseline handling cost assumed for every processed return, expressed as a
 * share of the return amount. Savings = recovered value minus this cost.
 * The 8% figure covers reverse-logistics handling (label, intake,
 * inspection, restocking); replace with the merchant's actual per-return
 * cost once pilot telemetry is available.
 */
export const RETURN_HANDLING_COST_RATE = 0.08;

export function calculatePersistedReturnMetrics(rows: ReturnMetricRow[], now = new Date()) {
  const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const periodRows = rows.filter(row => new Date(row.createdAt) >= start && new Date(row.createdAt) <= now);
  const amount = periodRows.reduce((sum, row) => sum + Number(row.amount), 0);
  const recoveredValue = periodRows.reduce((sum, row) => sum + Number(row.recoverableValue), 0);
  const averageFraud = periodRows.length ? Math.round(periodRows.reduce((sum, row) => sum + row.riskScore, 0) / periodRows.length) : 0;
  return {
    count: periodRows.length,
    grossValue: amount,
    recoveredValue,
    savings: Math.max(0, recoveredValue - amount * RETURN_HANDLING_COST_RATE),
    averageFraud,
  };
}
