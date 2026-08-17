import {
  COOKIE_NAME,
  SESSION_TTL_MS,
  OAUTH_STATE_COOKIE,
  decodeOAuthState,
} from "@shared/const";
import { parse as parseCookieHeader } from "cookie";
import type { Express, Request, Response } from "express";
import * as db from "../db";
import { getSessionCookieOptions } from "./cookies";
import { sdk } from "./sdk";

function getQueryParam(req: Request, key: string): string | undefined {
  const value = req.query[key];
  return typeof value === "string" ? value : undefined;
}

export function registerOAuthRoutes(app: Express) {
  app.get("/api/oauth/callback", async (req: Request, res: Response) => {
    const code = getQueryParam(req, "code");
    const state = getQueryParam(req, "state");

    if (!code || !state) {
      res.status(400).json({ error: "code and state are required" });
      return;
    }

    // CSRF guard: the nonce in `state` must match the one-time cookie that
    // startLogin set in the browser that began this login. An attacker can
    // forge `state`, but cannot plant this cookie in the victim's browser.
    const { nonce } = decodeOAuthState(state);
    const expectedNonce = parseCookieHeader(req.headers.cookie ?? "")[
      OAUTH_STATE_COOKIE
    ];
    if (!nonce || nonce !== expectedNonce) {
      res.status(403).json({ error: "invalid oauth state" });
      return;
    }
    res.clearCookie(OAUTH_STATE_COOKIE, {
      ...getSessionCookieOptions(req),
      maxAge: -1,
    });

    try {
      const tokenResponse = await sdk.exchangeCodeForToken(code, state);
      const userInfo = await sdk.getUserInfo(tokenResponse.accessToken);

      if (!userInfo.openId) {
        res.status(400).json({ error: "openId missing from user info" });
        return;
      }

      await db.upsertUser({
        openId: userInfo.openId,
        name: userInfo.name || null,
        email: userInfo.email ?? null,
        loginMethod: userInfo.loginMethod ?? userInfo.platform ?? null,
        lastSignedIn: new Date(),
      });

      const sessionToken = await sdk.createSessionToken(userInfo.openId, {
        // verifySession rejects tokens whose `name` claim is empty — a missing
        // OAuth display name must never produce an unusable session, so fall
        // back to the email, then to a neutral French label.
        name: userInfo.name || userInfo.email || "Utilisateur",
        expiresInMs: SESSION_TTL_MS,
      });

      const cookieOptions = getSessionCookieOptions(req);
      // getSessionCookieOptions (./cookies.ts) always sets httpOnly: true,
      // sameSite: "lax", and secure (forced true in production) — the flags
      // are spread here so the analyzer cannot trace them across files, hence
      // the targeted nosemgrep on the call line below.
      res.cookie(
        COOKIE_NAME,
        sessionToken,
        // nosemgrep: javascript.express.web.cookies-httponly-missing-express.cookies-httponly-missing-express, javascript.express.web.cookies-samesite-missing-express.cookies-samesite-missing-express, javascript.express.web.cookies-secure-missing-express.cookies-secure-missing-express
        { ...cookieOptions, maxAge: SESSION_TTL_MS }
      );

      res.redirect(302, "/");
    } catch (error) {
      // Log only the message — the raw error can carry tokens or stack frames
      // with user data (SE-15).
      console.error(
        "[OAuth] Callback failed:",
        error instanceof Error ? error.message : String(error)
      );
      res.status(500).json({ error: "OAuth callback failed" });
    }
  });
}
