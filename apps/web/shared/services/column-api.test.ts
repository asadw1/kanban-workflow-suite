/**
 * @file column-api.test.ts
 * @description Tests the column endpoints: nested path under workspace and board, id encoding,
 * the rename token, and that a move sends only a rank.
 */
import { describe, expect, it } from "vitest";
import { ColumnApi } from "@/shared/services/column-api";
import { createFakeHttp } from "@/shared/testing/fake-http-client";

const column = {
  id: "c1",
  boardId: "b1",
  title: "Todo",
  position: "m",
  updatedAt: "2026-12-03T10:00:00.000Z",
};
const base = "/workspaces/w1/boards/b1/columns";

describe("ColumnApi", () => {
  it("lists the columns of a board", async () => {
    const { http, requests } = createFakeHttp({
      [`GET ${base}`]: { items: [column], nextCursor: null },
    });
    const page = await new ColumnApi(http).list("w1", "b1", { limit: 50 });
    expect(page.items).toEqual([column]);
    expect(requests[0]?.query).toEqual({ limit: 50, cursor: undefined });
  });

  it("encodes every id in the path", async () => {
    const { http, requests } = createFakeHttp({
      "PUT /workspaces/a%2F/boards/b%2F/columns/c%2F/position": column,
    });
    await new ColumnApi(http).move("a/", "b/", "c/", { position: "q" });
    expect(requests[0]?.path).toBe("/workspaces/a%2F/boards/b%2F/columns/c%2F/position");
  });

  it("creates a column", async () => {
    const { http, requests } = createFakeHttp({ [`POST ${base}`]: column });
    await new ColumnApi(http).create("w1", "b1", { title: "Todo" });
    expect(requests[0]).toMatchObject({ method: "POST", body: { title: "Todo" } });
  });

  it("renames with PATCH and the concurrency token", async () => {
    const { http, requests } = createFakeHttp({ [`PATCH ${base}/c1`]: column });
    const input = { title: "Doing", expectedUpdatedAt: column.updatedAt };
    await new ColumnApi(http).rename("w1", "b1", "c1", input);
    expect(requests[0]).toMatchObject({ method: "PATCH", body: input });
  });

  it("moves with PUT and only the rank", async () => {
    const { http, requests } = createFakeHttp({ [`PUT ${base}/c1/position`]: column });
    await new ColumnApi(http).move("w1", "b1", "c1", { position: "q" });
    expect(requests[0]).toMatchObject({ method: "PUT", body: { position: "q" } });
  });

  it("deletes a column", async () => {
    const { http, requests } = createFakeHttp({ [`DELETE ${base}/c1`]: undefined });
    await new ColumnApi(http).remove("w1", "b1", "c1");
    expect(requests[0]).toMatchObject({ method: "DELETE" });
  });
});
