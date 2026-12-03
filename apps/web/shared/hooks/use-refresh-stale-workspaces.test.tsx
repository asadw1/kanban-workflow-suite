/**
 * @file use-refresh-stale-workspaces.test.tsx
 * @description Tests that the refresh only refetches stale, mounted workspace lists.
 */
import { act, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useRefreshStaleWorkspaces } from "@/shared/hooks/use-refresh-stale-workspaces";
import { useWorkspaces } from "@/shared/hooks/use-workspaces";
import { ApiError } from "@/shared/services/api-error";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { createFakeServices, renderHookWithServices } from "@/shared/testing/render-with-services";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { queryKeys } from "@/shared/services/query-keys";

const page = { limit: 50 };

function setup() {
  const { http, requests } = createFakeHttp({
    "GET /workspaces": { items: [makeWorkspace()], nextCursor: null },
  });
  const services = createFakeServices({ http });
  services.session.setAccessToken("t");
  const view = renderHookWithServices(
    () => ({ list: useWorkspaces(page), refresh: useRefreshStaleWorkspaces() }),
    services,
  );
  return { ...view, requests };
}

describe("useRefreshStaleWorkspaces", () => {
  it("does not refetch a fresh list", async () => {
    const { result, requests } = setup();
    await waitFor(() => expect(result.current.list.data).toBeDefined());

    act(() => result.current.refresh());

    expect(requests).toHaveLength(1);
  });

  it("refetches a stale list", async () => {
    const { result, requests, queryClient } = setup();
    await waitFor(() => expect(result.current.list.data).toBeDefined());
    // Mark stale without the automatic refetch, as if staleTime had elapsed.
    await queryClient.invalidateQueries({
      queryKey: queryKeys.workspaces.lists,
      refetchType: "none",
    });

    act(() => result.current.refresh());

    await waitFor(() => expect(requests).toHaveLength(2));
  });

  it("leaves a failed list for the explicit retry", async () => {
    const { http, requests } = createFakeHttp({
      "GET /workspaces": () => {
        throw new ApiError(429, "RATE_LIMITED", "Too many requests.");
      },
    });
    const services = createFakeServices({ http });
    services.session.setAccessToken("t");
    const { result } = renderHookWithServices(
      () => ({ list: useWorkspaces(page), refresh: useRefreshStaleWorkspaces() }),
      services,
    );
    await waitFor(() => expect(result.current.list.error).not.toBeNull());
    const before = requests.length;

    act(() => result.current.refresh());

    expect(requests).toHaveLength(before);
  });
});
