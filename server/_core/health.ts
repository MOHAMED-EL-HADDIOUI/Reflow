export type HealthStatus = "ok" | "degraded";

export function buildHealthPayload(databaseAvailable: boolean) {
  return {
    status: databaseAvailable ? ("ok" as const) : ("degraded" as const),
    service: "reflow",
    database: databaseAvailable ? ("available" as const) : ("unavailable" as const),
    timestamp: new Date().toISOString(),
  };
}

export function healthStatusCode(databaseAvailable: boolean) {
  return databaseAvailable ? 200 : 503;
}
