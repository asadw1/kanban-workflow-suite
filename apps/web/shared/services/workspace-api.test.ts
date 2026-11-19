/**
 * @file workspace-api.test.ts
 * @description Tests the workspace endpoints: paths, query parameters, bodies and contract
 * validation, including URL-encoding of the slug.
 */
import { describe, expect, it } from "vitest";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { WorkspaceApi } from "@/shared/services/workspace-api";
import { createFakeHttp } from "@/shared/testing/fake-http-client";

const workspace = makeWorkspace();

describe("WorkspaceApi", () => {
  it("lists a page with pagination parameters", async () => {
    const { http, requests } = createFakeHttp({
      "GET /workspaces": { items: [workspace], nextCursor: "w1" },
    });

    const page = await new WorkspaceApi(http).list({ limit: 20, cursor: "c0" });

    expect(page).toEqual({ items: [workspace], nextCursor: "w1" });
    expect(requests[0]).toMatchObject({
      method: "GET",
      path: "/workspaces",
      query: { limit: 20, cursor: "c0" },
    });
  });

  it("gets a workspace by id", async () => {
    const { http, requests } = createFakeHttp({ "GET /workspaces/w1": workspace });
    await expect(new WorkspaceApi(http).get("w1")).resolves.toEqual(workspace);
    expect(requests[0]?.path).toBe("/workspaces/w1");
  });

  it("resolves a workspace by slug, encoding the segment", async () => {
    const { http, requests } = createFakeHttp({
      "GET /workspaces/by-slug/acme": workspace,
      "GET /workspaces/by-slug/a%2Fb": workspace,
    });
    const api = new WorkspaceApi(http);

    await expect(api.getBySlug("acme")).resolves.toEqual(workspace);
    await api.getBySlug("a/b");

    expect(requests.map((r) => r.path)).toEqual([
      "/workspaces/by-slug/acme",
      "/workspaces/by-slug/a%2Fb",
    ]);
  });

  it("creates a workspace", async () => {
    const { http, requests } = createFakeHttp({ "POST /workspaces": workspace });
    const input = { name: "Acme", slug: "acme" };

    await expect(new WorkspaceApi(http).create(input)).resolves.toEqual(workspace);

    expect(requests[0]).toMatchObject({ method: "POST", path: "/workspaces", body: input });
  });

  it("rejects an unknown role from the server", async () => {
    const { http } = createFakeHttp({ "GET /workspaces/w1": { ...workspace, role: "GOD" } });
    await expect(new WorkspaceApi(http).get("w1")).rejects.toThrow();
  });
});
