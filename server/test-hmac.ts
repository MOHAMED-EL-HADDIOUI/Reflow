import { createHmac } from "node:crypto";

/**
 * Test-only helper: signs a webhook payload with a fixture HMAC secret.
 *
 * The hardcoded-hmac-key Semgrep rule is suppressed here — and only here:
 * every fixture secret is a throwaway test value committed in plain sight
 * (merchant-secret, router-secret, …), and centralizing the signature calls
 * keeps exactly one suppression site for the whole test suite. Real webhook
 * secrets are random and come from the database or .env — never hardcode one.
 */
export function testHmacSignature(
  secret: string,
  payload: string,
  digest: "hex" | "base64"
): string {
  // nosemgrep: javascript.lang.security.audit.hardcoded-hmac-key.hardcoded-hmac-key
  return createHmac("sha256", secret).update(payload).digest(digest);
}
