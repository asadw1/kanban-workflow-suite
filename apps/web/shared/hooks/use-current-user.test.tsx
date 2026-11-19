/**
 * @file use-current-user.test.tsx
 * @description Tests the profile query: idle while signed out and fetching once signed in. Cache
 * seeding by login is covered in use-login.test.tsx. Also covers `useIsSignedIn`.
 */
import { act, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useCurrentUser } from "@/shared/hooks/use-current-user";
import { useIsSignedIn } from "@/shared/hooks/use-is-signed-in";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { createFakeServices, renderHookWithServices } from "@/shared/testing/render-with-services";

const user = { id: "u1", email: "ada@example.com", name: "Ada", avatarUrl: null };

describe("useIsSignedIn", () => {
  it("follows the session status", () => {
    const { result, services } = renderHookWithServices(useIsSignedIn);
    expect(result.current).toBe(false);
    act(() => services.session.setAccessToken("t"));
    expect(result.current).toBe(true);
    act(() => services.session.clear());
    expect(result.current).toBe(false);
  });
});

describe("useCurrentUser", () => {
  it("does not request anything while signed out", () => {
    const { http, requests } = createFakeHttp({ "GET /auth/me": user });
    const { result } = renderHookWithServices(useCurrentUser, createFakeServices({ http }));
    expect(result.current.fetchStatus).toBe("idle");
    expect(requests).toEqual([]);
  });

  it("fetches the profile once the session is authenticated", async () => {
    const { http, requests } = createFakeHttp({ "GET /auth/me": user });
    const { result, services } = renderHookWithServices(
      useCurrentUser,
      createFakeServices({ http }),
    );

    act(() => services.session.setAccessToken("t"));

    await waitFor(() => expect(result.current.data).toEqual(user));
    expect(requests).toHaveLength(1);
  });
});
