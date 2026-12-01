/**
 * @file use-members.test.tsx
 * @description Tests the membership hooks: list gating, invite and role-change requests, and
 * the queries each mutation refetches.
 */
import { act, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useChangeMemberRole, useInviteMember, useMembers } from "@/shared/hooks/use-members";
import { ApiError } from "@/shared/services/api-error";
import { queryKeys } from "@/shared/services/query-keys";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { createFakeServices, renderHookWithServices } from "@/shared/testing/render-with-services";

const member = {
  id: "m1",
  userId: "u1",
  name: "Ada",
  email: "ada@example.com",
  avatarUrl: null,
  role: "MEMBER",
};
const page = { limit: 50 };

function signedIn(routes: Parameters<typeof createFakeHttp>[0]) {
  const fake = createFakeHttp(routes);
  const services = createFakeServices({ http: fake.http });
  services.session.setAccessToken("t");
  return { ...fake, services };
}

describe("useMembers", () => {
  it("stays idle while signed out", () => {
    const { http } = createFakeHttp({});
    const { result } = renderHookWithServices(
      () => useMembers("w1", page),
      createFakeServices({ http }),
    );
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("loads a page of members", async () => {
    const { services } = signedIn({
      "GET /workspaces/w1/members": { items: [member], nextCursor: null },
    });
    const { result } = renderHookWithServices(() => useMembers("w1", page), services);
    await waitFor(() => expect(result.current.data?.items).toEqual([member]));
  });
});

describe("useInviteMember", () => {
  it("invites and refreshes that workspace's member lists", async () => {
    const { services, requests } = signedIn({
      "GET /workspaces/w1/members": { items: [member], nextCursor: null },
      "POST /workspaces/w1/members": member,
    });
    const { result } = renderHookWithServices(
      () => ({ list: useMembers("w1", page), invite: useInviteMember("w1") }),
      services,
    );
    await waitFor(() => expect(result.current.list.data).toBeDefined());

    await act(() =>
      result.current.invite.mutateAsync({ email: "ada@example.com", role: "MEMBER" }),
    );

    await waitFor(() =>
      expect(
        requests.filter((r) => r.method === "GET" && r.path.endsWith("/members")),
      ).toHaveLength(2),
    );
  });

  it("exposes ALREADY_MEMBER", async () => {
    const { services } = signedIn({
      "POST /workspaces/w1/members": () => {
        throw new ApiError(409, "ALREADY_MEMBER", "This user is already a member.");
      },
    });
    const { result } = renderHookWithServices(() => useInviteMember("w1"), services);

    act(() => result.current.mutate({ email: "ada@example.com", role: "MEMBER" }));

    await waitFor(() => expect(result.current.error?.code).toBe("ALREADY_MEMBER"));
  });
});

describe("useChangeMemberRole", () => {
  it("patches the membership and invalidates members and capabilities", async () => {
    const { services, requests } = signedIn({
      "PATCH /workspaces/w1/members/m1": { ...member, role: "ADMIN" },
    });
    const { result, queryClient } = renderHookWithServices(
      () => useChangeMemberRole("w1"),
      services,
    );
    queryClient.setQueryData(queryKeys.workspaces.members("w1", page), { items: [member] });
    queryClient.setQueryData(queryKeys.workspaces.bySlug("acme"), {});

    await act(() => result.current.mutateAsync({ memberId: "m1", input: { role: "ADMIN" } }));

    expect(requests[0]).toMatchObject({ method: "PATCH", body: { role: "ADMIN" } });
    expect(queryClient.getQueryState(queryKeys.workspaces.members("w1", page))?.isInvalidated).toBe(
      true,
    );
    // The cached workspace carries `capabilities`, so it must be refetched too.
    expect(queryClient.getQueryState(queryKeys.workspaces.bySlug("acme"))?.isInvalidated).toBe(
      true,
    );
  });

  it("exposes a FORBIDDEN refusal", async () => {
    const { services } = signedIn({
      "PATCH /workspaces/w1/members/m1": () => {
        throw new ApiError(403, "FORBIDDEN", "Only the owner can change an admin.");
      },
    });
    const { result, queryClient } = renderHookWithServices(
      () => useChangeMemberRole("w1"),
      services,
    );
    queryClient.setQueryData(queryKeys.workspaces.bySlug("acme"), {});

    act(() => result.current.mutate({ memberId: "m1", input: { role: "MEMBER" } }));

    await waitFor(() => expect(result.current.error?.code).toBe("FORBIDDEN"));
    expect(queryClient.getQueryState(queryKeys.workspaces.bySlug("acme"))?.isInvalidated).toBe(
      true,
    );
  });
});
