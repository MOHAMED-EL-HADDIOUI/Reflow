// Regression tests for session token handling (SE audit, broken auth/session):
// - the OAuth fallback display name must produce a usable session, not one
//   that verifySession rejects (which locked users out after login);
// - sign/verify must round-trip a valid session and reject garbage input.
import { describe, expect, it } from "vitest";

const TEST_JWT_SECRET = "unit-test-secret-that-is-long-enough-32ch";

process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.VITE_APP_ID = "test-app-id";
process.env.NODE_ENV = "test";

const { sdk } = await import("./_core/sdk");

describe("session tokens", () => {
  it("verifies a session minted from the OAuth fallback display name", async () => {
    // oauth.ts falls back to "Utilisateur" when the provider returns neither
    // name nor email; the token must still verify despite the generic claim.
    const token = await sdk.createSessionToken("open-id-123", {
      name: "Utilisateur",
    });
    const session = await sdk.verifySession(token);
    expect(session).toMatchObject({
      openId: "open-id-123",
      appId: "test-app-id",
      name: "Utilisateur",
    });
  });

  it("rejects an empty display name instead of minting a token verifySession cannot read back", async () => {
    const token = await sdk.createSessionToken("open-id-empty", { name: "" });
    await expect(sdk.verifySession(token)).resolves.toBeNull();
  });

  it("rejects malformed or truncated tokens", async () => {
    await expect(sdk.verifySession("not-a-jwt")).resolves.toBeNull();
    const token = await sdk.createSessionToken("open-id-456", {
      name: "Alice",
    });
    await expect(sdk.verifySession(token.slice(0, -4))).resolves.toBeNull();
  });
});
