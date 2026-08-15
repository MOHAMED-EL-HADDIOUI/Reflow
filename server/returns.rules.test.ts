import { describe, expect, it } from "vitest";
import {
  calculateFraudScore,
  estimateRecovery,
  recommendAction,
  type FraudConfig,
} from "../shared/returns";

describe("Reflow return intelligence rules", () => {
  it("keeps a low-risk customer below the review threshold", () => {
    const result = calculateFraudScore({ customerReturnRate: 8, returnCount90d: 1, amount: 185, crossAccountSignal: 0, timingAnomaly: 2 });
    expect(result.score).toBeLessThan(35);
    expect(result.band).toBe("low");
  });

  it("flags combined high-frequency and cross-account signals", () => {
    const result = calculateFraudScore({ customerReturnRate: 74, returnCount90d: 7, amount: 248, crossAccountSignal: 13, timingAnomaly: 7 });
    expect(result.score).toBeGreaterThanOrEqual(70);
    expect(result.band).toBe("high");
  });

  it("recommends exchange for a wrong variant", () => {
    expect(recommendAction({ reason: "wrong_variant", amount: 129, conditionScore: 80, fraudScore: 20 })).toBe("exchange");
  });

  it("does not auto-recommend a financial action for high risk", () => {
    expect(recommendAction({ reason: "change_of_mind", amount: 185, conditionScore: 95, fraudScore: 81 })).toBe("review");
  });

  it("estimates more recovery for better condition", () => {
    const excellent = estimateRecovery({ amount: 300, action: "resale", conditionScore: 95 });
    const worn = estimateRecovery({ amount: 300, action: "resale", conditionScore: 45 });
    expect(excellent).toBeGreaterThan(worn);
    expect(excellent).toBeGreaterThan(0);
  });

  it("estimates zero recovery while a return awaits human review", () => {
    expect(estimateRecovery({ amount: 300, action: "review", conditionScore: 95 })).toBe(0);
  });
});

describe("merchant-configurable scoring (AI-01 regression)", () => {
  const inputs = { customerReturnRate: 50, returnCount90d: 4, amount: 250, crossAccountSignal: 8, timingAnomaly: 5 };

  const withConfig = (overrides: Partial<FraudConfig>): FraudConfig => ({
    weights: { history: 35, frequency: 25, value: 15, crossAccount: 15, timing: 10, ...overrides.weights },
    thresholds: { lowThreshold: 34, reviewThreshold: 70, ...overrides.thresholds },
    amountBaseline: overrides.amountBaseline,
  });

  it("keeps the default config identical to the seeded rule defaults", () => {
    const result = calculateFraudScore(inputs);
    expect(result.score).toBe(51);
    expect(result.band).toBe("review");
  });

  it("changes the score when a merchant changes a weight", () => {
    // A history-dominant profile so shifting weight toward history provably
    // raises the score (the shared `inputs` saturate every signal near 0.5,
    // making a reweighting nearly neutral).
    const historyHeavy = { customerReturnRate: 90, returnCount90d: 1, amount: 80, crossAccountSignal: 1, timingAnomaly: 0 };
    const baseline = calculateFraudScore(historyHeavy);
    const heavierHistory = calculateFraudScore(
      historyHeavy,
      withConfig({ weights: { history: 60, frequency: 10, value: 10, crossAccount: 10, timing: 10 } }),
    );
    expect(heavierHistory.score).not.toBe(baseline.score);
    expect(heavierHistory.score).toBeGreaterThan(baseline.score);
  });

  it("changes the band when a merchant changes the thresholds", () => {
    expect(calculateFraudScore(inputs).band).toBe("review");
    const strict = calculateFraudScore(inputs, withConfig({ thresholds: { lowThreshold: 34, reviewThreshold: 50 } }));
    expect(strict.band).toBe("high");
    const lenient = calculateFraudScore(inputs, withConfig({ thresholds: { lowThreshold: 60, reviewThreshold: 90 } }));
    expect(lenient.band).toBe("low");
  });

  it("normalizes the value signal against the merchant amount baseline", () => {
    const luxuryBaseline = calculateFraudScore({ ...inputs, amount: 400 }, withConfig({ amountBaseline: 1200 }));
    const defaultBaseline = calculateFraudScore({ ...inputs, amount: 400 });
    expect(luxuryBaseline.score).toBeLessThan(defaultBaseline.score);
  });

  it("clamps inbound signals so no single signal exceeds its weight", () => {
    const clamped = calculateFraudScore({ customerReturnRate: 400, returnCount90d: 500, amount: 9000, crossAccountSignal: 200, timingAnomaly: 999 });
    expect(clamped.score).toBe(100);
  });

  it("routes high-risk returns to human review via configured thresholds", () => {
    const config = withConfig({ thresholds: { lowThreshold: 34, reviewThreshold: 40 } });
    expect(recommendAction({ reason: "change_of_mind", amount: 185, conditionScore: 95, fraudScore: 45 }, config)).toBe("review");
    expect(recommendAction({ reason: "change_of_mind", amount: 185, conditionScore: 95, fraudScore: 30 }, config)).toBe("resale");
  });
});
