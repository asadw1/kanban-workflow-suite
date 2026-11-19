/**
 * @file use-logout.test.tsx
 * @description Tests sign-out: the session and the whole query cache are cleared whether or not
 * the server call succeeds, so a failed request can never leave the user signed in or leak data
 * to the next person on the browser.
 */
import { act, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useLogout } from "@/shared/hooks/use-logout";
import { ApiError } from "@/shared/services/api-error";
import { queryKeys } from "@/shared/services/query-keys";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { createFakeServices, renderHookWithServices } from "@/shared/testing/render-with-services";

const arrange = (route: unknown) => {
  const { http, requests } = createFakeHttp({ "POST /auth/logout": route });
  const harness = renderHookWithServices(useLogout, createFakeServices({ authHttp: http }));
  harness.services.session.setAccessToken("tok");
  harness.queryClient.setQueryData(queryKeys.workspaces.bySlug("acme"), { id: "w1" });
  return { ...harness, requests };
};

describe("useLogout", () => {
  it("revokes the session server-side then clears session and cache", async () => {
    const { result, services, queryClient, requests } = arrange(undefined);

    await act(() => result.current.mutateAsync());

    expect(requests).toHaveLength(1);
    expect(services.session.getStatus()).toBe("unauthenticated");
    expect(queryClient.getQueryData(queryKeys.workspaces.bySlug("acme"))).toBeUndefined();
  });

  it("still signs out locally when the server call fails", async () => {
    const { result, services, queryClient } = arrange(() => {
      throw new ApiError(0, "NETWORK_ERROR", "offline");
    });

    act(() => result.current.mutate());

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(services.session.getStatus()).toBe("unauthenticated");
    expect(queryClient.getQueryData(queryKeys.workspaces.bySlug("acme"))).toBeUndefined();
  });
});
