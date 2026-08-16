import "dotenv/config";
import express from "express";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { checkDatabaseHealth, closeDb } from "../db";
import { buildHealthPayload, healthStatusCode } from "./health";
import { healthMonitorHandler } from "../health-monitor";
import { validateBootEnv, validateProductionEnv } from "./env";
import { serveStatic, setupVite } from "./vite";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

function sameOrigin(origin: string, req: express.Request): boolean {
  try {
    const parsed = new URL(origin);
    const originPort =
      parsed.port || (parsed.protocol === "https:" ? "443" : "80");
    // Compare against the Host header, not req.socket.localPort: with
    // `trust proxy` the socket port is the internal listen port, which never
    // matches the public port behind a reverse proxy and would 403 every
    // legitimate browser mutation in production.
    const host = req.get("host");
    if (!host) return false;
    const scheme = req.protocol === "https" ? "https:" : "http:";
    const hostUrl = new URL(`${scheme}//${host}`);
    const hostPort = hostUrl.port || (scheme === "https:" ? "443" : "80");
    return parsed.hostname === hostUrl.hostname && originPort === hostPort;
  } catch {
    return false;
  }
}

async function startServer() {
  // JWT_SECRET must be real in every environment (sessions are signed with
  // it), so fail fast before accepting any request.
  validateBootEnv();
  validateProductionEnv();
  const app = express();
  const server = createServer(app);
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (process.env.NODE_ENV === "production") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
      // SE-05: production CSP — no inline scripts, and connect-src is limited
      // to own origin plus the Shopify origins the product surfaces.
      res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://cdn.shopify.com https://*.myshopify.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests");
    } else {
      // Development runs Vite as middleware: it injects inline bootstrap
      // scripts and talks to the HMR WebSocket, so the dev policy keeps those
      // relaxations. This branch never applies in production.
      res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' ws: wss: https:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    }
    next();
  });
  const bodyLimit = process.env.BODY_LIMIT ?? "10mb";
  app.use(express.json({ limit: bodyLimit }));
  app.use(express.urlencoded({ limit: bodyLimit, extended: true }));
  // Trust the first hop (LB / reverse proxy) so req.protocol, secure-cookie
  // handling and req.hostname reflect the client connection instead of the
  // proxy hop.
  app.set("trust proxy", 1);
  // CSRF guard for cookie-authenticated browsers: a state-changing /api
  // request carrying an Origin header must originate from this app's own
  // host. Requests without Origin/Referer come from non-browser clients
  // (webhook providers, scheduled jobs) which authenticate with the webhook
  // HMAC or a Bearer session token — both CSRF-proof, so they pass through.
  app.use("/api", (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
      const origin = req.headers.origin;
      const referer = req.headers.referer;
      if (typeof origin === "string" && origin.length > 0) {
        if (!sameOrigin(origin, req)) {
          res.status(403).json({ error: "Cross-origin request rejected" });
          return;
        }
      } else if (typeof referer === "string" && referer.length > 0) {
        try {
          if (!sameOrigin(new URL(referer).origin, req)) {
            res.status(403).json({ error: "Cross-origin request rejected" });
            return;
          }
        } catch {
          res.status(403).json({ error: "Cross-origin request rejected" });
          return;
        }
      }
    }
    next();
  });
  registerOAuthRoutes(app);
  app.get("/api/healthz", async (_req, res) => {
    const databaseAvailable = await checkDatabaseHealth();
    res.status(healthStatusCode(databaseAvailable)).json(buildHealthPayload(databaseAvailable));
  });
  app.post("/api/scheduled/health-monitor", healthMonitorHandler);
  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  // In development a busy port just means another dev server is running, so
  // scan forward. In production a port collision must fail loudly — silently
  // moving the service breaks load balancers, health checks, and firewalls.
  const port =
    process.env.NODE_ENV === "production"
      ? preferredPort
      : await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });

  // Graceful shutdown: stop accepting connections, drain in-flight requests,
  // then release the database pool before exiting.
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Server] ${signal} received, shutting down`);
    const forceExit = setTimeout(() => {
      console.error("[Server] Forced shutdown after drain timeout");
      process.exit(1);
    }, 10_000);
    forceExit.unref();
    server.close(() => {
      void closeDb().finally(() => process.exit(0));
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

// Last-resort crash guards: log enough to trace the failure, then let the
// process supervisor restart us rather than limping on with unknown state.
process.on("unhandledRejection", reason => {
  console.error(
    "[Server] Unhandled promise rejection:",
    reason instanceof Error ? reason.message : String(reason)
  );
});
process.on("uncaughtException", error => {
  console.error(
    "[Server] Uncaught exception:",
    error instanceof Error ? error.message : String(error)
  );
  process.exit(1);
});

startServer().catch(error => {
  console.error(
    "[Server] Failed to start:",
    error instanceof Error ? error.message : String(error)
  );
  process.exit(1);
});
