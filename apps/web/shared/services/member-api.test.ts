/**
 * @file member-api.test.ts
 * @description Tests the member endpoints: the nested path under the workspace id, encoding of
 * ids, and the invite and role-change bodies.
 */
import { describe, expect, it } from "vitest";
import { MemberApi } from "@/shared/services/member-api";
import { createFakeHttp } from "@/shared/testing/fake-http-client";

const member = {
  id: "m1",
  userId: "u1",
  name: "Ada",
  email: "ada@example.com",
  avatarUrl: null,
  role: "MEMBER",
};

describe("MemberApi", () => {
  it("lists members under the workspace", async () => {
    const { http, requests } = createFakeHttp({
      "GET /workspaces/w1/members": { items: [member], nextCursor: null },
    });

    const page = await new MemberApi(http).list("w1", { limit: 50 });

    expect(page.items).toEqual([member]);
    expect(requests[0]).toMatchObject({ path: "/workspaces/w1/members", query: { limit: 50 } });
  });

  it("encodes the workspace id so it cannot alter the path", async () => {
    const { http, requests } = createFakeHttp({
      "GET /workspaces/a%2Fb/members": { items: [], nextCursor: null },
    });
    await new MemberApi(http).list("a/b", { limit: 50 });
    expect(requests[0]?.path).toBe("/workspaces/a%2Fb/members");
  });

  it("invites a member by email", async () => {
    const { http, requests } = createFakeHttp({ "POST /workspaces/w1/members": member });
    const input = { email: "ada@example.com", role: "MEMBER" as const };

    await expect(new MemberApi(http).invite("w1", input)).resolves.toEqual(member);

    expect(requests[0]).toMatchObject({ method: "POST", body: input });
  });

  it("changes a member role with PATCH on the membership id", async () => {
    const updated = { ...member, role: "ADMIN" };
    const { http, requests } = createFakeHttp({ "PATCH /workspaces/w1/members/m1": updated });

    await expect(new MemberApi(http).changeRole("w1", "m1", { role: "ADMIN" })).resolves.toEqual(
      updated,
    );

    expect(requests[0]).toMatchObject({ method: "PATCH", body: { role: "ADMIN" } });
  });
});
