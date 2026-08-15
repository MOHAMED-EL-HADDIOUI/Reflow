import { describe, expect, it } from "vitest";
import { getClientAuthHeaders } from "./authHeaders";

describe("getClientAuthHeaders", () => {
  it("does not forward a bearer token in production", () => {
    expect(
      getClientAuthHeaders({
        dev: false,
        enabled: true,
        rawCookie: "manus-cookie=production-session",
      }),
    ).toEqual({});
  });

  it("does not forward a bearer token in development without explicit opt-in", () => {
    expect(
      getClientAuthHeaders({
        dev: true,
        enabled: false,
        rawCookie: "manus-cookie=preview-session",
      }),
    ).toEqual({});
  });

  it("forwards only an explicitly enabled development preview token", () => {
    expect(
      getClientAuthHeaders({
        dev: true,
        enabled: true,
        rawCookie: "other=value; manus-cookie=preview-session",
      }),
    ).toEqual({ Authorization: "Bearer preview-session" });
  });
});
