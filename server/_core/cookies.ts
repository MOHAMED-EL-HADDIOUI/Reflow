import type { CookieOptions, Request } from "express";
import { ENV } from "./env";

export function getSessionCookieOptions(
  req: Request
): Pick<CookieOptions, "domain" | "httpOnly" | "path" | "sameSite" | "secure"> {
  // `req.protocol` already reflects X-Forwarded-Proto: the bootstrap sets
  // `app.set("trust proxy", 1)`, so no manual header parsing is needed here.
  // SE-05: in production the cookie is always Secure, even if the request
  // arrives mislabeled as http (broken proxy config) — a stolen plaintext
  // session is the cost we avoid by not trusting the hop.
  return {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: ENV.isProduction ? true : req.protocol === "https",
  };
}
