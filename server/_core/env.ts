export const ENV = {
  shopifyStoreDomain: process.env.SHOPIFY_STORE_DOMAIN ?? "",
  shopifyStorefrontApiAccessToken: process.env.SHOPIFY_STOREFRONT_API_ACCESS_TOKEN ?? "",
  appId: process.env.VITE_APP_ID ?? "",
  // Live getter: tests set process.env.JWT_SECRET after this module is
  // imported, and the crypto layer reads the key on every operation.
  get cookieSecret(): string {
    return process.env.JWT_SECRET ?? "";
  },
  databaseUrl: process.env.DATABASE_URL ?? "",
  oAuthServerUrl: process.env.OAUTH_SERVER_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  get isProduction(): boolean {
    return process.env.NODE_ENV === "production";
  },
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",
};

export function validateProductionEnv() {
  if (!ENV.isProduction) return;
  const required: Array<[string, string]> = [
    ["JWT_SECRET", ENV.cookieSecret],
    ["DATABASE_URL", ENV.databaseUrl],
    ["OAUTH_SERVER_URL", ENV.oAuthServerUrl],
    ["VITE_APP_ID", ENV.appId],
    ["BUILT_IN_FORGE_API_URL", ENV.forgeApiUrl],
    ["BUILT_IN_FORGE_API_KEY", ENV.forgeApiKey],
  ];
  const missing = required.filter(([, value]) => !value.trim()).map(([key]) => key);
  if (missing.length > 0) throw new Error(`Missing required production environment variables: ${missing.join(", ")}`);
  if (ENV.cookieSecret.length < 32) throw new Error("JWT_SECRET must contain at least 32 characters in production");
}

// Called from startServer in EVERY environment (not only production): sessions
// are signed with JWT_SECRET everywhere, so a missing or placeholder secret in
// development silently issues forgeable cookies. Kept as a function (not a
// module-level side effect) so tests importing this module don't crash.
export function validateBootEnv() {
  const secret = ENV.cookieSecret;
  if (!secret.trim()) {
    throw new Error(
      "JWT_SECRET is required in every environment: session cookies are signed with it. Set it in .env (see .env.example)."
    );
  }
  if (secret.includes("change-me")) {
    throw new Error(
      "JWT_SECRET still contains the 'change-me' placeholder — replace it with a real random secret (≥32 chars)."
    );
  }
  if (secret.length < 32) {
    throw new Error("JWT_SECRET must contain at least 32 characters in every environment");
  }
}
