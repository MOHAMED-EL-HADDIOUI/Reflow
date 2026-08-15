import { beforeEach, describe, expect, it, vi } from "vitest";

const checkDatabaseHealth = vi.fn(async () => true);
const notifyOwner = vi.fn(async () => true);
const authenticateRequest = vi.fn();

vi.mock("./db", () => ({ checkDatabaseHealth }));
vi.mock("./_core/notification", () => ({ notifyOwner }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest } }));

const { healthMonitorHandler } = await import("./health-monitor");

function response() {
  return {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) { this.statusCode = code; return this; },
    json(value: unknown) { this.body = value; return this; },
  };
}

describe("health monitor callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authenticateRequest.mockResolvedValue({ isCron: true, taskUid: "cron-health-1" });
    checkDatabaseHealth.mockResolvedValue(true);
  });

  it("rejects non-cron callers", async () => {
    authenticateRequest.mockResolvedValue({ isCron: false });
    const res = response();
    await healthMonitorHandler({ originalUrl: "/api/scheduled/health-monitor" } as never, res as never);
    expect(res.statusCode).toBe(403);
    expect(notifyOwner).not.toHaveBeenCalled();
  });

  it("returns healthy status without alerting", async () => {
    const res = response();
    await healthMonitorHandler({ originalUrl: "/api/scheduled/health-monitor" } as never, res as never);
    expect(res.statusCode).toBe(200);
    expect((res.body as { ok: boolean }).ok).toBe(true);
    expect(notifyOwner).not.toHaveBeenCalled();
  });

  it("returns degraded status and alerts the owner", async () => {
    checkDatabaseHealth.mockResolvedValue(false);
    const res = response();
    await healthMonitorHandler({ originalUrl: "/api/scheduled/health-monitor" } as never, res as never);
    expect(res.statusCode).toBe(503);
    expect((res.body as { ok: boolean }).ok).toBe(false);
    expect(notifyOwner).toHaveBeenCalledTimes(1);
  });
});
