import { describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function context(role: "admin" | "analyst" = "admin", merchantId: number | null = 77): TrpcContext {
  return {
    user: { id: 9, openId: "policy-user", name: "Policy User", email: "policy@example.com", loginMethod: "test", role, merchantId, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

function lastStructuredError(spy: ReturnType<typeof vi.spyOn>) {
  const payload = spy.mock.calls.at(-1)?.[0];
  return JSON.parse(String(payload)) as Record<string, unknown>;
}

describe("policy routes", () => {
  it("refuses rule changes from an analyst and emits a correlated error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const caller = appRouter.createCaller(context("analyst"));
    await expect(caller.rules.updateFraud({ name: "Rule", lowThreshold: 34, reviewThreshold: 70, customerHistoryWeight: 35, frequencyWeight: 25, valueWeight: 15, crossAccountWeight: 15, temporalWeight: 10 })).rejects.toThrow("administrateur");
    const event = lastStructuredError(errorSpy);
    expect(event.event).toBe("rules.update_fraud.forbidden");
    expect(event.requestId).toEqual(expect.any(String));
    expect(event.merchantId).toBe(77);
    errorSpy.mockRestore();
  });

  it("rejects weights that do not sum to 100 and emits a structured error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.rules.updateFraud({ name: "Rule", lowThreshold: 34, reviewThreshold: 70, customerHistoryWeight: 30, frequencyWeight: 25, valueWeight: 15, crossAccountWeight: 15, temporalWeight: 10 })).rejects.toThrow("100");
    const event = lastStructuredError(errorSpy);
    expect(event.event).toBe("rules.update_fraud.invalid_weights");
    expect(event.requestId).toEqual(expect.any(String));
    errorSpy.mockRestore();
  });

  it("refuses role changes from an analyst and emits a correlated error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const caller = appRouter.createCaller(context("analyst"));
    await expect(caller.team.updateRole({ memberId: 10, role: "admin" })).rejects.toThrow("administrateur");
    const event = lastStructuredError(errorSpy);
    expect(event.event).toBe("team.update_role.forbidden");
    expect(event.requestId).toEqual(expect.any(String));
    errorSpy.mockRestore();
  });

  it("refuses integration configuration from an unauthorised role and logs the merchant", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const caller = appRouter.createCaller(context("analyst", null));
    await expect(caller.integration.configure({ platform: "shopify", shopDomain: "demo.myshopify.com" })).rejects.toThrow("Configuration non persistée");
    const event = lastStructuredError(errorSpy);
    expect(event.event).toBe("integration.configure.persistence_failed");
    expect(event.requestId).toEqual(expect.any(String));
    expect(event.merchantId).toBeNull();
    errorSpy.mockRestore();
  });
});
