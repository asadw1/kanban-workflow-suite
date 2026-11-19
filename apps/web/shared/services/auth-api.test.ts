/**
 * @file auth-api.test.ts
 * @description Tests that `AuthApi` calls the right endpoints on the right client (credential
 * calls use the no-refresh client, `me` uses the authenticated one) and validates responses
 * with the shared schemas.
 */
import { describe, expect, it } from "vitest";
import { AuthApi } from "@/shared/services/auth-api";
import { createFakeHttp } from "@/shared/testing/fake-http-client";

const user = { id: "u1", email: "ada@example.com", name: "Ada", avatarUrl: null };
const session = { accessToken: "token", user };

function build() {
  const auth = createFakeHttp({
    "POST /auth/register": session,
    "POST /auth/login": session,
    "POST /auth/logout": undefined,
  });
  const authed = createFakeHttp({ "GET /auth/me": user });
  return { api: new AuthApi({ authHttp: auth.http, http: authed.http }), auth, authed };
}

describe("AuthApi", () => {
  it("registers through the credential client and returns the parsed session", async () => {
    const { api, auth, authed } = build();
    const input = { email: "ada@example.com", name: "Ada", password: "correct horse" };

    await expect(api.register(input)).resolves.toEqual(session);

    expect(auth.requests).toEqual([{ method: "POST", path: "/auth/register", body: input }]);
    expect(authed.requests).toEqual([]);
  });

  it("logs in through the credential client", async () => {
    const { api, auth } = build();
    const input = { email: "ada@example.com", password: "pw" };

    await expect(api.login(input)).resolves.toEqual(session);

    expect(auth.requests).toEqual([{ method: "POST", path: "/auth/login", body: input }]);
  });

  it("logs out without a body", async () => {
    const { api, auth } = build();
    await expect(api.logout()).resolves.toBeUndefined();
    expect(auth.requests).toEqual([{ method: "POST", path: "/auth/logout" }]);
  });

  it("reads the profile through the authenticated client", async () => {
    const { api, auth, authed } = build();
    await expect(api.me()).resolves.toEqual(user);
    expect(authed.requests).toEqual([{ method: "GET", path: "/auth/me" }]);
    expect(auth.requests).toEqual([]);
  });

  it("rejects a response that breaks the shared contract", async () => {
    const auth = createFakeHttp({ "POST /auth/login": { accessToken: "t" } });
    const api = new AuthApi({ authHttp: auth.http, http: auth.http });
    await expect(api.login({ email: "a@b.co", password: "x" })).rejects.toThrow();
  });
});
