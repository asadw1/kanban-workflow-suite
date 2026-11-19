/**
 * @file use-register.test.tsx
 * @description Tests the registration mutation: it signs the new user in like login does, and a
 * taken email surfaces as an ApiError without touching the session.
 */
import { act, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useRegister } from "@/shared/hooks/use-register";
import { ApiError } from "@/shared/services/api-error";
import { queryKeys } from "@/shared/services/query-keys";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { createFakeServices, renderHookWithServices } from "@/shared/testing/render-with-services";

const user = { id: "u1", email: "ada@example.com", name: "Ada", avatarUrl: null };
const details = { email: "ada@example.com", name: "Ada", password: "correct horse" };

describe("useRegister", () => {
  it("adopts the session of the newly created account", async () => {
    const { http, requests } = createFakeHttp({
      "POST /auth/register": { accessToken: "tok", user },
    });
    const { result, services, queryClient } = renderHookWithServices(
      useRegister,
      createFakeServices({ authHttp: http }),
    );

    await act(() => result.current.mutateAsync(details));

    expect(requests[0]?.body).toEqual(details);
    expect(services.session.getStatus()).toBe("authenticated");
    expect(queryClient.getQueryData(queryKeys.auth.me)).toEqual(user);
  });

  it("exposes EMAIL_TAKEN and leaves the session untouched", async () => {
    const { http } = createFakeHttp({
      "POST /auth/register": () => {
        throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.");
      },
    });
    const { result, services } = renderHookWithServices(
      useRegister,
      createFakeServices({ authHttp: http }),
    );

    act(() => result.current.mutate(details));

    await waitFor(() => expect(result.current.error?.code).toBe("EMAIL_TAKEN"));
    expect(services.session.getAccessToken()).toBeNull();
  });
});
