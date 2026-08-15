import { describe, expect, it } from "vitest";
import { calculatePersistedReturnMetrics } from "@shared/metrics";

describe("pilot metrics", () => {
  it("calculates the 30-day window and ignores older returns", () => {
    const now = new Date("2026-08-15T00:00:00Z");
    const result = calculatePersistedReturnMetrics([
      { createdAt: new Date("2026-08-10T00:00:00Z"), amount: "200.00", recoverableValue: "120.00", riskScore: 20 },
      { createdAt: new Date("2026-07-01T00:00:00Z"), amount: "500.00", recoverableValue: "400.00", riskScore: 90 },
    ], now);
    expect(result.count).toBe(1);
    expect(result.recoveredValue).toBe(120);
    expect(result.averageFraud).toBe(20);
    expect(result.savings).toBe(104);
  });
});
