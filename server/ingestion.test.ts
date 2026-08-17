import { describe, expect, it } from "vitest";
import {
  parseReturnsCsv,
  parseShopifyReturnPayload,
  toReturnInsert,
  verifyShopifyWebhookSignature,
  verifyWebhookSignature,
} from "./ingestion";
import { testHmacSignature } from "./test-hmac";

describe("return CSV ingestion", () => {
  it("parses French reason aliases and computes the fraud decision", () => {
    const result = parseReturnsCsv(
      "orderNumber,customerName,productName,amount,reason,conditionScore\nRF-1,Zoé,Coat,180,Changement d’avis,90"
    );
    expect(result.issues).toHaveLength(0);
    expect(result.rows).toHaveLength(1);
    const item = toReturnInsert(result.rows[0]!, 12);
    expect(item.merchantId).toBe(12);
    expect(item.ingestionSource).toBe("csv");
    expect(item.riskBand).toBe("low");
    expect(item.recommendedAction).toBe("resale");
  });

  it("reports missing required headers", () => {
    const result = parseReturnsCsv("orderNumber,customerName\nRF-1,Zoé");
    expect(result.rows).toHaveLength(0);
    expect(result.issues[0]?.message).toContain("productName");
  });

  it("accepts a valid signed webhook payload", () => {
    const payload = JSON.stringify({
      orderNumber: "RF-2",
      customerName: "Test",
      productName: "Bag",
      amount: 90,
      reason: "defect",
    });
    const signature = testHmacSignature("merchant-secret", payload, "hex");
    expect(verifyWebhookSignature(payload, signature, "merchant-secret")).toBe(
      true
    );
  });

  it("accepts a Shopify base64 signature and normalizes the Shopify payload", () => {
    const payload = JSON.stringify({
      id: 123,
      order_number: "1001",
      customer: { name: "Shopify Client", email: "client@example.com" },
      line_items: [{ title: "Jacket", price: "120" }],
      return_reason: "damaged",
    });
    const signature = testHmacSignature("merchant-secret", payload, "base64");
    expect(
      verifyShopifyWebhookSignature(payload, signature, "merchant-secret")
    ).toBe(true);
    expect(parseShopifyReturnPayload(payload)).toMatchObject({
      externalId: "shopify:123",
      orderNumber: "1001",
      customerName: "Shopify Client",
      productName: "Jacket",
      reason: "damaged",
      amount: 120,
    });
  });

  it("rejects invalid amounts without importing the row", () => {
    const result = parseReturnsCsv(
      "orderNumber,customerName,productName,amount,reason\nRF-1,Zoé,Coat,-2,defect"
    );
    expect(result.rows).toHaveLength(0);
    expect(result.issues[0]?.row).toBe(2);
  });
});
