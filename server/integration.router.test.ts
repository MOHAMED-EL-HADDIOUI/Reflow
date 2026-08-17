import { describe, expect, it, vi } from "vitest";
import { testHmacSignature } from "./test-hmac";

const configureMerchantConnection = vi.fn(async () => ({
  persisted: true as const,
  platform: "shopify",
  shopDomain: "demo.myshopify.com",
  webhookSecret: "merchant-secret",
  configuredBy: 1,
}));
const importReturnsForMerchant = vi.fn(async () => ({
  persisted: true as const,
  imported: 1,
  skipped: 0,
}));
const consumeDistributedRateLimit = vi.fn(async () => ({
  available: true,
  distributed: false as const,
}));
const persistAuditLog = vi.fn(async () => true);
const getMerchantWebhookSecret = vi.fn(async () => "merchant-secret");
vi.mock("./db", () => ({
  configureMerchantConnection,
  importReturnsForMerchant,
  consumeDistributedRateLimit,
  persistAuditLog,
  getMerchantWebhookSecret,
  getMerchantFraudRule: vi.fn(async () => null),
  createMerchantForUser: vi.fn(),
  getDashboardOverview: vi.fn(),
  getReturnForMerchant: vi.fn(),
  getReturnsForMerchant: vi.fn(async () => ({
    items: [],
    total: 0,
    limit: 50,
    offset: 0,
  })),
  saveReturnDecision: vi.fn(),
}));

const { appRouter } = await import("./routers");

type Context = Parameters<typeof appRouter.createCaller>[0];
const context = {
  user: {
    id: 1,
    openId: "test",
    email: "test@example.com",
    name: "Test",
    loginMethod: "test",
    role: "admin",
    merchantId: 42,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  },
  req: {} as Context["req"],
  res: {} as Context["res"],
} as Context;

describe("e-commerce integrations", () => {
  it("persists a merchant connection configuration", async () => {
    const result = await appRouter
      .createCaller(context)
      .integration.configure({
        platform: "shopify",
        shopDomain: "demo.myshopify.com",
      });
    expect(result.success).toBe(true);
    // SE-11: configure generates the secret but verifies no connectivity, so the
    // honest response is webhookSecretGenerated — not a claimed "webhookConfigured".
    expect(result).toMatchObject({ webhookSecretGenerated: true });
    expect(result).not.toHaveProperty("webhookSecret");
    expect(configureMerchantConnection).toHaveBeenCalledWith(
      1,
      42,
      "shopify",
      "demo.myshopify.com"
    );
  });

  it("persists a valid signed Shopify webhook and skips an exact replay by externalId", async () => {
    const payload = JSON.stringify({
      id: 991,
      order_number: "RF-99",
      customer: { name: "Test" },
      line_items: [{ title: "Bag", price: "90" }],
      return_reason: "defect",
    });
    const signature = testHmacSignature("merchant-secret", payload, "base64");
    importReturnsForMerchant
      .mockResolvedValueOnce({
        persisted: true as const,
        imported: 1,
        skipped: 0,
      })
      .mockResolvedValueOnce({
        persisted: true as const,
        imported: 0,
        skipped: 1,
      });
    const caller = appRouter.createCaller(context);
    const first = await caller.ingestion.webhook({
      merchantId: 42,
      payload,
      signature,
      provider: "shopify",
    });
    const replay = await caller.ingestion.webhook({
      merchantId: 42,
      payload,
      signature,
      provider: "shopify",
    });
    expect(first).toMatchObject({ success: true, imported: 1 });
    expect(replay).toMatchObject({ success: true, imported: 0, skipped: 1 });
    expect(importReturnsForMerchant).toHaveBeenCalledWith(
      42,
      expect.arrayContaining([
        expect.objectContaining({
          externalId: "shopify:991",
          ingestionSource: "webhook",
        }),
      ])
    );
  });

  it("rejects a webhook when the merchant has no dedicated secret", async () => {
    getMerchantWebhookSecret.mockResolvedValueOnce(undefined);
    await expect(
      appRouter
        .createCaller(context)
        .ingestion.webhook({
          merchantId: 42,
          payload: JSON.stringify({ id: 992, return_reason: "defect" }),
          signature: "invalid-signature",
          provider: "shopify",
        })
    ).rejects.toThrow("Signature webhook invalide");
  });
});
