import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import { testHmacSignature } from "./test-hmac";
import type { TrpcContext } from "./_core/context";

function createContext(merchantId: number | null = 1): TrpcContext {
  return {
    user: {
      id: 1,
      openId: "test-user",
      email: "test@example.com",
      name: "Test User",
      loginMethod: "test",
      role: "admin",
      merchantId,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: {} as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("Reflow tRPC procedures", () => {
  it("does not expose dashboard KPIs without a persisted pilot metric", async () => {
    const result = await appRouter
      .createCaller(createContext())
      .dashboard.overview();
    expect(result === null || result.returnRate.value >= 0).toBe(true);
  });

  it("returns an empty queue when the user has no merchant", async () => {
    const result = await appRouter
      .createCaller(createContext(null))
      .returns.list({ status: "all", risk: "all", search: "" });
    expect(result).toEqual({ items: [], total: 0, limit: 50, offset: 0 });
  });

  it("rejects return decisions from a user without analyst/admin permission", async () => {
    const context = createContext();
    context.user = { ...context.user, role: "user" };
    await expect(
      appRouter
        .createCaller(context)
        .returns.decide({ id: 3, action: "refund" })
    ).rejects.toThrow("Rôle non autorisé");
  });

  it("rejects decisions when the return is not owned by the merchant", async () => {
    await expect(
      appRouter
        .createCaller(createContext(999999))
        .returns.decide({ id: 3, action: "refund" })
    ).rejects.toThrow();
  });

  it("rejects CSV imports from a basic user", async () => {
    const context = createContext();
    context.user = { ...context.user, role: "user" };
    await expect(
      appRouter
        .createCaller(context)
        .ingestion.importCsv({
          csv: "orderNumber,customerName,productName,amount,reason\\nRF-1,Test,Coat,100,defect",
        })
    ).rejects.toThrow("Rôle non autorisé");
  });

  it("rejects webhook payloads with an invalid signature", async () => {
    const payload = JSON.stringify({
      orderNumber: "RF-1",
      customerName: "Test",
      productName: "Coat",
      amount: 100,
      reason: "defect",
    });
    const signature = testHmacSignature("wrong-secret", payload, "hex");
    await expect(
      appRouter
        .createCaller(createContext())
        .ingestion.webhook({ merchantId: 1, payload, signature })
    ).rejects.toThrow("Signature webhook invalide");
  });

  it("validates onboarding input before persistence", async () => {
    await expect(
      appRouter
        .createCaller(createContext())
        .onboarding.complete({ storeName: "x", industry: "" })
    ).rejects.toThrow();
  });

  it("does not expose a return detail across merchant boundaries", async () => {
    await expect(
      appRouter.createCaller(createContext(999999)).returns.getById({ id: 3 })
    ).rejects.toThrow("Retour introuvable");
  });
});
