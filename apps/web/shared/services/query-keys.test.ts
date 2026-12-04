/**
 * @file query-keys.test.ts
 * @description Tests the key hierarchy: parent keys must prefix their children, which is what
 * makes targeted invalidation work.
 */
import { describe, expect, it } from "vitest";
import { queryKeys } from "@/shared/services/query-keys";

const page = { limit: 50 };

describe("queryKeys", () => {
  it("builds stable keys", () => {
    expect(queryKeys.auth.me).toEqual(["auth", "me"]);
    expect(queryKeys.workspaces.list(page)).toEqual(["workspaces", "list", page]);
    expect(queryKeys.workspaces.bySlug("acme")).toEqual(["workspaces", "slug", "acme"]);
  });

  it("nests every workspace key under the workspaces root", () => {
    const root = queryKeys.workspaces.all;
    for (const key of [
      queryKeys.workspaces.lists,
      queryKeys.workspaces.list(page),
      queryKeys.workspaces.bySlug("acme"),
      queryKeys.workspaces.members("w1", page),
    ]) {
      expect(key.slice(0, root.length)).toEqual(root);
    }
  });

  it("nests every list page under the lists prefix", () => {
    const prefix = queryKeys.workspaces.lists;
    expect(queryKeys.workspaces.list(page).slice(0, prefix.length)).toEqual(prefix);
  });

  it("nests member pages under the per-workspace members prefix", () => {
    const prefix = queryKeys.workspaces.allMembers("w1");
    expect(queryKeys.workspaces.members("w1", page).slice(0, prefix.length)).toEqual(prefix);
  });
});

describe("board keys", () => {
  const view = { columnLimit: 50, cardLimit: 50 };

  it("scopes every board key to its workspace", () => {
    expect(queryKeys.boards.all("w1")).toEqual(["boards", "w1"]);
    expect(queryKeys.boards.all("w1")).not.toEqual(queryKeys.boards.all("w2"));
  });

  it("nests lists and views under the workspace root so one call invalidates both", () => {
    const root = queryKeys.boards.all("w1");
    for (const key of [
      queryKeys.boards.lists("w1"),
      queryKeys.boards.list("w1", page),
      queryKeys.boards.views("w1", "b1"),
      queryKeys.boards.view("w1", "b1", view),
    ]) {
      expect(key.slice(0, root.length)).toEqual(root);
    }
  });

  it("nests a view under its board's views prefix, and not under another board's", () => {
    const prefix = queryKeys.boards.views("w1", "b1");
    expect(queryKeys.boards.view("w1", "b1", view).slice(0, prefix.length)).toEqual(prefix);
    expect(queryKeys.boards.view("w1", "b2", view).slice(0, prefix.length)).not.toEqual(prefix);
  });
});
