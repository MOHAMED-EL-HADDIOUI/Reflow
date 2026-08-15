import { describe, expect, it } from "vitest";
import { buildHealthPayload, healthStatusCode } from "./_core/health";
import { checkDatabaseHealth } from "./db";

describe("healthz contract", () => {
  it("returns an OK payload when the database is available", () => {
    const payload = buildHealthPayload(true);
    expect(payload.status).toBe("ok");
    expect(payload.database).toBe("available");
    expect(payload.service).toBe("reflow");
    expect(healthStatusCode(true)).toBe(200);
    expect(Number.isNaN(Date.parse(payload.timestamp))).toBe(false);
  });

  it("confirms real database reachability when DATABASE_URL is configured", async () => {
    if (!process.env.DATABASE_URL) return;
    await expect(checkDatabaseHealth()).resolves.toBe(true);
  });

  it("returns a degraded payload without exposing connection details", () => {
    const payload = buildHealthPayload(false);
    expect(payload.status).toBe("degraded");
    expect(payload.database).toBe("unavailable");
    expect(healthStatusCode(false)).toBe(503);
    expect(JSON.stringify(payload)).not.toContain("DATABASE_URL");
  });
});
