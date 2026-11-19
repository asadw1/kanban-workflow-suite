/**
 * @file use-workspaces.test.tsx
 * @description Tests the workspace read hooks and the create mutation: gating on sign-in,
 * caching per page and slug, 404 passthrough, and cache coherence after creation.
 */
import { act, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { useCreateWorkspace } from "@/shared/hooks/use-create-workspace";
import { useWorkspaceBySlug, useWorkspaces } from "@/shared/hooks/use-workspaces";
import { ApiError } from "@/shared/services/api-error";
import { queryKeys } from "@/shared/services/query-keys";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { createFakeServices, renderHookWithServices } from "@/shared/testing/render-with-services";

const workspace = makeWorkspace();
const page = { limit: 50 };

function signedIn(routes: Parameters<typeof createFakeHttp>[0]) {
  const fake = createFakeHttp(routes);
  const services = createFakeServices({ http: fake.http });
  services.session.setAccessToken("t");
  return { ...fake, services };
}

describe("useWorkspaces", () => {
  it("stays idle while signed out", () => {
    const { http, requests } = createFakeHttp({});
    const { result } = renderHookWithServices(
      () => useWorkspaces(page),
      createFakeServices({ http }),
    );
    expect(result.current.fetchStatus).toBe("idle");
    expect(requests).toEqual([]);
  });

  it("loads the caller's workspaces", async () => {
    const { services } = signedIn({ "GET /workspaces": { items: [workspace], nextCursor: null } });
    const { result } = renderHookWithServices(() => useWorkspaces(page), services);
    await waitFor(() => expect(result.current.data?.items).toEqual([workspace]));
  });
});

describe("useWorkspaceBySlug", () => {
  it("resolves a workspace from its slug", async () => {
    const { services } = signedIn({ "GET /workspaces/by-slug/acme": workspace });
    const { result } = renderHookWithServices(() => useWorkspaceBySlug("acme"), services);
    await waitFor(() => expect(result.current.data).toEqual(workspace));
  });

  it("exposes a 404 without retrying forever", async () => {
    const { services, requests } = signedIn({
      "GET /workspaces/by-slug/nope": () => {
        throw new ApiError(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
      },
    });
    const { result } = renderHookWithServices(() => useWorkspaceBySlug("nope"), services);
    await waitFor(() => expect(result.current.error?.code).toBe("WORKSPACE_NOT_FOUND"));
    expect(requests.length).toBeLessThanOrEqual(2);
  });
});

describe("useCreateWorkspace", () => {
  it("seeds the by-slug cache and refreshes cached lists", async () => {
    const { services } = signedIn({
      "POST /workspaces": workspace,
      "GET /workspaces": { items: [workspace], nextCursor: null },
    });
    const { result, queryClient } = renderHookWithServices(
      () => ({ create: useCreateWorkspace(), list: useWorkspaces(page) }),
      services,
    );
    await waitFor(() => expect(result.current.list.data?.items).toHaveLength(1));
    const listKey = queryKeys.workspaces.list(page);

    await act(() => result.current.create.mutateAsync({ name: "Acme", slug: "acme" }));

    expect(queryClient.getQueryData(queryKeys.workspaces.bySlug("acme"))).toEqual(workspace);
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(false);
    // The list was refetched (not merely marked stale), so the switcher shows the new row.
    expect(
      (services.http.request as unknown as { mock: { calls: unknown[][] } }).mock.calls.length,
    ).toBeGreaterThanOrEqual(3);
  });

  it("exposes SLUG_TAKEN without touching the cache", async () => {
    const { services } = signedIn({
      "POST /workspaces": () => {
        throw new ApiError(409, "SLUG_TAKEN", "A workspace with this slug already exists.");
      },
    });
    const { result, queryClient } = renderHookWithServices(useCreateWorkspace, services);

    act(() => result.current.mutate({ name: "Acme", slug: "acme" }));

    await waitFor(() => expect(result.current.error?.code).toBe("SLUG_TAKEN"));
    expect(queryClient.getQueryData(queryKeys.workspaces.bySlug("acme"))).toBeUndefined();
  });
});
