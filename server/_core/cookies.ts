import type { CookieOptions, Request } from "express";

export function getSessionCookieOptions(
  req: Request
): Pick<CookieOptions, "domain" | "httpOnly" | "path" | "sameSite" | "secure"> {
  // `req.protocol` already reflects X-Forwarded-Proto: the bootstrap sets
  // `app.set("trust proxy", 1)`, so no manual header parsing is needed here.
  return {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: req.protocol === "https",
  };
}
