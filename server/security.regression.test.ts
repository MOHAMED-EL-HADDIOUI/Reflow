import { describe, expect, it, vi } from "vitest";

describe("security regression contracts", () => {
  it("does not expose raw health-monitor errors", async () => {
    vi.resetModules();
    const checkDatabaseHealth = vi.fn(async () => { throw new Error("secret database connection details"); });
    const notifyOwner = vi.fn(async () => true);
    const authenticateRequest = vi.fn(async () => ({ isCron: true, taskUid: "cron-test" }));
    vi.doMock("./db", () => ({ checkDatabaseHealth, persistAuditLog: vi.fn(async () => true) }));
    vi.doMock("./_core/notification", () => ({ notifyOwner }));
    vi.doMock("./_core/sdk", () => ({ sdk: { authenticateRequest } }));
    const { healthMonitorHandler } = await import("./health-monitor");
    const res = {
      statusCode: 200,
      body: undefined as unknown,
      status(code: number) { this.statusCode = code; return this; },
      json(value: unknown) { this.body = value; return this; },
    };
    await healthMonitorHandler({ path: "/api/scheduled/health-monitor", method: "POST" } as never, res as never);
    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("secret database connection details");
    expect(notifyOwner).not.toHaveBeenCalled();
  });

  it("uses a generic production environment validator contract", async () => {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    vi.resetModules();
    const { validateProductionEnv } = await import("./_core/env");
    const previous = {
      JWT_SECRET: process.env.JWT_SECRET,
      DATABASE_URL: process.env.DATABASE_URL,
      OAUTH_SERVER_URL: process.env.OAUTH_SERVER_URL,
      VITE_APP_ID: process.env.VITE_APP_ID,
      BUILT_IN_FORGE_API_URL: process.env.BUILT_IN_FORGE_API_URL,
      BUILT_IN_FORGE_API_KEY: process.env.BUILT_IN_FORGE_API_KEY,
    };
    for (const key of Object.keys(previous)) delete process.env[key];
    expect(() => validateProductionEnv()).toThrow(/production environment variables|JWT_SECRET/);
    Object.assign(process.env, previous);
    if (original === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = original;
  });
});
