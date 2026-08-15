import type { Request, Response } from "express";
import { checkDatabaseHealth } from "./db";
import { notifyOwner } from "./_core/notification";
import { sdk } from "./_core/sdk";
import { buildHealthPayload, healthStatusCode } from "./_core/health";
import { auditError } from "./_core/observability";

export async function healthMonitorHandler(req: Request, res: Response) {
  try {
    const user = await sdk.authenticateRequest(req);
    if (!user.isCron || !user.taskUid) {
      return res.status(403).json({ error: "cron-only" });
    }

    const databaseAvailable = await checkDatabaseHealth();
    const payload = buildHealthPayload(databaseAvailable);
    if (!databaseAvailable) {
      await notifyOwner({
        title: "Reflow : service dégradé",
        content: `Le contrôle healthz du job ${user.taskUid} a détecté une base indisponible à ${payload.timestamp}.`,
      });
    }

    return res.status(healthStatusCode(databaseAvailable)).json({ ok: databaseAvailable, ...payload, taskUid: user.taskUid });
  } catch (error) {
    auditError("health_monitor.failed", error, { path: req.path, method: req.method });
    return res.status(500).json({
      error: "health-monitor unavailable",
      timestamp: new Date().toISOString(),
    });
  }
}
