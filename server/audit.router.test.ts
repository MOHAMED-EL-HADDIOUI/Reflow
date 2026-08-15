import { describe, expect, it } from "vitest";
import type { TrpcContext } from "./_core/context";
import { appRouter } from "./routers";

const hasDatabase = Boolean(process.env.DATABASE_URL);

function context(role: "admin" | "analyst" = "admin"): TrpcContext {
  return {
    user: { id: 901, openId: "audit-test", name: "Audit Test", email: "audit@example.com", loginMethod: "test", role, merchantId: 901, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("audit administration", () => {
  it("rejects export for analysts", async () => {
    await expect(appRouter.createCaller(context("analyst")).audit.exportCsv()).rejects.toThrow("administrateur");
  });

  it.skipIf(!hasDatabase)("exports only the targeted merchant audit stream", async () => {
    const result = await appRouter.createCaller(context("admin")).audit.exportCsv({ limit: 25 });
    expect(result.filename).toContain("reflow-audit-901-");
    expect(result.content.split("\n")[0]).toBe("id,createdAt,level,event,requestId,actorUserId,payload");
    expect(result.count).toBeLessThanOrEqual(25);
  });
});
