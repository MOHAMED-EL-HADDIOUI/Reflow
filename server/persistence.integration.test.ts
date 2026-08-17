import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { vi } from "vitest";
import { merchants, returns } from "../drizzle/schema";
import {
  getDb,
  configureMerchantConnection,
  getMerchantWebhookSecret,
  importReturnsForMerchant,
  getReturnsForMerchant,
} from "./db";
import { appRouter } from "./routers";
import { testHmacSignature } from "./test-hmac";
import type { TrpcContext } from "./_core/context";

const run = process.env.DATABASE_URL ? it : it.skip;

describe("Reflow persistence integration", () => {
  run(
    "persists and reads the e-commerce configuration for one merchant",
    async () => {
      const db = await getDb();
      if (!db) throw new Error("Database de test indisponible");
      const slug = `integration-${Date.now()}`;
      const created = await db
        .insert(merchants)
        .values({ name: "Integration Merchant", slug, industry: "Test" })
        .$returningId();
      const merchantId = created[0]!.id;
      try {
        const result = await configureMerchantConnection(
          1,
          merchantId,
          "shopify",
          "integration.myshopify.com"
        );
        expect(result.persisted).toBe(true);
        const secret = await getMerchantWebhookSecret(merchantId);
        const row = await db
          .select()
          .from(merchants)
          .where(eq(merchants.id, merchantId))
          .limit(1);
        expect(row[0]).toMatchObject({
          ecommercePlatform: "shopify",
          shopDomain: "integration.myshopify.com",
          connectionStatus: "connected",
          webhookSecret: secret,
        });
      } finally {
        await db.delete(merchants).where(eq(merchants.id, merchantId));
      }
    }
  );

  run(
    "calls the real webhook procedure and inserts a return for the targeted merchant",
    async () => {
      const db = await getDb();
      if (!db) throw new Error("Database de test indisponible");
      const slug = `router-webhook-${Date.now()}`;
      const created = await db
        .insert(merchants)
        .values({
          name: "Router Webhook Merchant",
          slug,
          industry: "Test",
          webhookSecret: "router-secret",
          connectionStatus: "connected",
        })
        .$returningId();
      const merchantId = created[0]!.id;
      const payload = JSON.stringify({
        id: Date.now(),
        order_number: `RF-${Date.now()}`,
        customer: { name: "Router" },
        line_items: [{ title: "Coat", price: "110" }],
        return_reason: "defect",
      });
      const signature = testHmacSignature("router-secret", payload, "base64");
      const context = {
        user: {
          id: 1,
          openId: "integration",
          email: "integration@example.com",
          name: "Integration",
          loginMethod: "test",
          role: "admin",
          merchantId,
          createdAt: new Date(),
          updatedAt: new Date(),
          lastSignedIn: new Date(),
        },
        req: {} as TrpcContext["req"],
        res: {} as TrpcContext["res"],
      } as TrpcContext;
      try {
        const caller = appRouter.createCaller(context);
        const result = await caller.ingestion.webhook({
          merchantId,
          payload,
          signature,
          provider: "shopify",
        });
        const replay = await caller.ingestion.webhook({
          merchantId,
          payload,
          signature,
          provider: "shopify",
        });
        expect(result.imported).toBe(1);
        expect(replay.imported).toBe(0);
        expect(replay.skipped).toBe(1);
        expect(
          (await getReturnsForMerchant(merchantId)).filter(
            item => item.orderNumber === JSON.parse(payload).order_number
          )
        ).toHaveLength(1);
      } finally {
        await db.delete(returns).where(eq(returns.merchantId, merchantId));
        await db.delete(merchants).where(eq(merchants.id, merchantId));
      }
    }
  );

  run("persists a return only for the targeted merchant", async () => {
    const db = await getDb();
    if (!db) throw new Error("Database de test indisponible");
    const slug = `webhook-${Date.now()}`;
    const created = await db
      .insert(merchants)
      .values({
        name: "Webhook Merchant",
        slug,
        industry: "Test",
        webhookSecret: "integration-secret",
        connectionStatus: "connected",
      })
      .$returningId();
    const merchantId = created[0]!.id;
    try {
      const payload = {
        orderNumber: `RF-${Date.now()}`,
        customerName: "Integration",
        productName: "Bag",
        amount: 80,
        reason: "defect",
      };
      const signature = testHmacSignature(
        "integration-secret",
        JSON.stringify(payload),
        "hex"
      );
      expect(signature).toHaveLength(64);
      const inserted = await importReturnsForMerchant(merchantId, [
        {
          merchantId,
          orderNumber: payload.orderNumber,
          customerName: payload.customerName,
          productName: payload.productName,
          amount: payload.amount,
          reason: "defect",
          status: "new",
          riskBand: "low",
          riskScore: 10,
          recommendedAction: "refund",
          recoverableValue: 50,
          customerReturnRate: 0,
          returnCount90d: 0,
          crossAccountSignal: 0,
          externalId: `ext-${Date.now()}`,
          ingestionSource: "webhook",
        },
      ]);
      expect(inserted.imported).toBe(1);
      expect(
        (await getReturnsForMerchant(merchantId)).some(
          item => item.orderNumber === payload.orderNumber
        )
      ).toBe(true);
    } finally {
      await db.delete(returns).where(eq(returns.merchantId, merchantId));
      await db.delete(merchants).where(eq(merchants.id, merchantId));
    }
  });
});

run(
  "handles concurrent Shopify replays as one import and one skip",
  async () => {
    const db = await getDb();
    if (!db) throw new Error("Database de test indisponible");
    const slug = `router-concurrent-${Date.now()}`;
    const created = await db
      .insert(merchants)
      .values({
        name: "Concurrent Merchant",
        slug,
        industry: "Test",
        webhookSecret: "concurrent-secret",
        connectionStatus: "connected",
      })
      .$returningId();
    const merchantId = created[0]!.id;
    const payload = JSON.stringify({
      id: Date.now(),
      order_number: `RF-CONCURRENT-${Date.now()}`,
      customer: { name: "Concurrent" },
      line_items: [{ title: "Coat", price: "110" }],
      return_reason: "defect",
    });
    const signature = testHmacSignature("concurrent-secret", payload, "base64");
    const context = {
      user: {
        id: 1,
        openId: "integration-concurrent",
        email: "integration@example.com",
        name: "Integration",
        loginMethod: "test",
        role: "admin",
        merchantId,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastSignedIn: new Date(),
      },
      req: {} as TrpcContext["req"],
      res: {} as TrpcContext["res"],
    } as TrpcContext;
    const logSpy = vi
      .spyOn(console, "info")
      .mockImplementation(() => undefined);
    try {
      const caller = appRouter.createCaller(context);
      const results = await Promise.all([
        caller.ingestion.webhook({
          merchantId,
          payload,
          signature,
          provider: "shopify",
        }),
        caller.ingestion.webhook({
          merchantId,
          payload,
          signature,
          provider: "shopify",
        }),
      ]);
      expect(
        results
          .map(result => result.imported)
          .reduce((sum, value) => sum + value, 0)
      ).toBe(1);
      expect(
        results
          .map(result => result.skipped)
          .reduce((sum, value) => sum + value, 0)
      ).toBe(1);
      const events = logSpy.mock.calls
        .map(([line]) => {
          try {
            return JSON.parse(String(line)) as {
              event?: string;
              requestId?: string;
              merchantId?: number;
            };
          } catch {
            return null;
          }
        })
        .filter(
          (
            entry
          ): entry is {
            event?: string;
            requestId?: string;
            merchantId?: number;
          } => Boolean(entry)
        );
      const received = events.filter(
        entry => entry.event === "returns.webhook.received"
      );
      const completed = events.filter(
        entry => entry.event === "returns.webhook.completed"
      );
      expect(received).toHaveLength(2);
      expect(completed).toHaveLength(2);
      expect(new Set(received.map(entry => entry.requestId)).size).toBe(2);
      expect(new Set(completed.map(entry => entry.requestId)).size).toBe(2);
      expect(
        [...received, ...completed].every(
          entry => entry.merchantId === merchantId
        )
      ).toBe(true);
    } finally {
      logSpy.mockRestore();
      await db.delete(returns).where(eq(returns.merchantId, merchantId));
      await db.delete(merchants).where(eq(merchants.id, merchantId));
    }
  }
);
