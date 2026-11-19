/**
 * @file use-login.test.tsx
 * @description Tests the sign-in mutation: success adopts the session (token + seeded profile),
 * failure leaves the user signed out and exposes the ApiError.
 */
import { act, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useLogin } from "@/shared/hooks/use-login";
import { ApiError } from "@/shared/services/api-error";
import { queryKeys } from "@/shared/services/query-keys";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { createFakeServices, renderHookWithServices } from "@/shared/testing/render-with-services";

const user = { id: "u1", email: "ada@example.com", name: "Ada", avatarUrl: null };
const credentials = { email: "ada@example.com", password: "pw" };

describe("useLogin", () => {
  it("adopts the session and seeds the current user on success", async () => {
    const { http } = createFakeHttp({ "POST /auth/login": { accessToken: "tok", user } });
    const { result, services, queryClient } = renderHookWithServices(
      useLogin,
      createFakeServices({ authHttp: http }),
    );

    await act(() => result.current.mutateAsync(credentials));

    expect(services.session.getAccessToken()).toBe("tok");
    expect(services.session.getStatus()).toBe("authenticated");
    expect(queryClient.getQueryData(queryKeys.auth.me)).toEqual(user);
  });

  it("stays signed out and exposes the error when credentials are wrong", async () => {
    const { http } = createFakeHttp({
      "POST /auth/login": () => {
        throw new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
      },
    });
    const { result, services, queryClient } = renderHookWithServices(
      useLogin,
      createFakeServices({ authHttp: http }),
    );

    act(() => result.current.mutate(credentials));

    await waitFor(() => expect(result.current.error?.code).toBe("INVALID_CREDENTIALS"));
    expect(services.session.getAccessToken()).toBeNull();
    expect(queryClient.getQueryData(queryKeys.auth.me)).toBeUndefined();
  });
});
