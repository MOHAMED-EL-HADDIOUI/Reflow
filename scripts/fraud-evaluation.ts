import { calculateFraudScore, type FraudInputs } from "../shared/returns";

type Case = FraudInputs & { label: "high" | "not_high"; name: string };

const cases: Case[] = [
  { name: "high_return_rate", customerReturnRate: 82, returnCount90d: 8, amount: 520, crossAccountSignal: 14, timingAnomaly: 9, label: "high" },
  { name: "cross_account_pattern", customerReturnRate: 68, returnCount90d: 6, amount: 310, crossAccountSignal: 13, timingAnomaly: 8, label: "high" },
  { name: "ordinary_exchange", customerReturnRate: 12, returnCount90d: 1, amount: 129, crossAccountSignal: 1, timingAnomaly: 1, label: "not_high" },
  { name: "low_value_defect", customerReturnRate: 4, returnCount90d: 0, amount: 75, crossAccountSignal: 0, timingAnomaly: 0, label: "not_high" },
  { name: "borderline_review", customerReturnRate: 48, returnCount90d: 3, amount: 260, crossAccountSignal: 5, timingAnomaly: 4, label: "not_high" },
];

const results = cases.map(item => ({ ...item, prediction: calculateFraudScore(item).band === "high" ? "high" : "not_high", score: calculateFraudScore(item).score }));
const tp = results.filter(item => item.label === "high" && item.prediction === "high").length;
const tn = results.filter(item => item.label === "not_high" && item.prediction === "not_high").length;
const fp = results.filter(item => item.label === "not_high" && item.prediction === "high").length;
const fn = results.filter(item => item.label === "high" && item.prediction === "not_high").length;
const accuracy = (tp + tn) / results.length;
const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
const recall = tp + fn === 0 ? 0 : tp / (tp + fn);

console.log(JSON.stringify({
  dataset: "synthetic-calibration-v1",
  threshold: 70,
  sampleSize: results.length,
  metrics: { accuracy, precision, recall, falsePositiveRate: fp / Math.max(1, fp + tn) },
  confusionMatrix: { truePositive: tp, trueNegative: tn, falsePositive: fp, falseNegative: fn },
  cases: results.map(({ name, label, prediction, score }) => ({ name, label, prediction, score })),
}, null, 2));

// Regression gate: the benchmark fails the pipeline if scoring quality
// degrades on the calibration dataset (CI: `pnpm fraud:evaluate`).
const MIN_ACCURACY = 0.8;
const MIN_PRECISION = 0.7;
const MIN_RECALL = 0.7;
if (accuracy < MIN_ACCURACY || precision < MIN_PRECISION || recall < MIN_RECALL) {
  console.error(
    `Fraud evaluation gate failed: accuracy ${accuracy} (min ${MIN_ACCURACY}), precision ${precision} (min ${MIN_PRECISION}), recall ${recall} (min ${MIN_RECALL}).`,
  );
  process.exitCode = 1;
}
