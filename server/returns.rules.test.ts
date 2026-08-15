import { describe, expect, it } from "vitest";
import { calculateFraudScore, estimateRecovery, recommendAction } from "../shared/returns";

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
});
