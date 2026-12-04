/**
 * @file board-api.test.ts
 * @description Tests the board endpoints: paths under the workspace, id encoding, request
 * bodies (rename carries the concurrency token, move carries only a rank), the board view
 * query, and that responses are validated against the shared schemas.
 */
import { describe, expect, it } from "vitest";
import { BoardApi } from "@/shared/services/board-api";
import { createFakeHttp } from "@/shared/testing/fake-http-client";

const board = {
  id: "b1",
  workspaceId: "w1",
  title: "Roadmap",
  position: "m",
  updatedAt: "2026-12-03T10:00:00.000Z",
};

describe("BoardApi", () => {
  it("lists boards under the workspace with the page query", async () => {
    const { http, requests } = createFakeHttp({
      "GET /workspaces/w1/boards": { items: [board], nextCursor: null },
    });
    const page = await new BoardApi(http).list("w1", { limit: 20, cursor: "b0" });
    expect(page.items).toEqual([board]);
    expect(requests[0]).toMatchObject({ query: { limit: 20, cursor: "b0" } });
  });

  it("encodes ids so they cannot alter the path", async () => {
    const { http, requests } = createFakeHttp({
      "GET /workspaces/a%2Fb/boards/c%3Fd/view": view(),
    });
    await new BoardApi(http).load("a/b", "c?d", { columnLimit: 50, cardLimit: 50 });
    expect(requests[0]?.path).toBe("/workspaces/a%2Fb/boards/c%3Fd/view");
  });

  it("loads the board view with its three bounds", async () => {
    const { http, requests } = createFakeHttp({ "GET /workspaces/w1/boards/b1/view": view() });
    const result = await new BoardApi(http).load("w1", "b1", {
      columnLimit: 10,
      columnCursor: "c9",
      cardLimit: 25,
    });
    expect(result.board).toEqual(board);
    expect(requests[0]?.query).toEqual({ columnLimit: 10, columnCursor: "c9", cardLimit: 25 });
  });

  it("rejects a view whose shape breaks the contract", async () => {
    const { http } = createFakeHttp({ "GET /workspaces/w1/boards/b1/view": { board } });
    await expect(
      new BoardApi(http).load("w1", "b1", { columnLimit: 50, cardLimit: 50 }),
    ).rejects.toThrow();
  });

  it("creates a board", async () => {
    const { http, requests } = createFakeHttp({ "POST /workspaces/w1/boards": board });
    await expect(new BoardApi(http).create("w1", { title: "Roadmap" })).resolves.toEqual(board);
    expect(requests[0]).toMatchObject({ method: "POST", body: { title: "Roadmap" } });
  });

  it("renames with PATCH and the concurrency token", async () => {
    const { http, requests } = createFakeHttp({ "PATCH /workspaces/w1/boards/b1": board });
    const input = { title: "New", expectedUpdatedAt: board.updatedAt };
    await new BoardApi(http).rename("w1", "b1", input);
    expect(requests[0]).toMatchObject({ method: "PATCH", body: input });
  });

  it("moves with PUT and only the rank", async () => {
    const { http, requests } = createFakeHttp({ "PUT /workspaces/w1/boards/b1/position": board });
    await new BoardApi(http).move("w1", "b1", { position: "q" });
    expect(requests[0]).toMatchObject({ method: "PUT", body: { position: "q" } });
  });

  it("deletes a board", async () => {
    const { http, requests } = createFakeHttp({ "DELETE /workspaces/w1/boards/b1": undefined });
    await new BoardApi(http).remove("w1", "b1");
    expect(requests[0]).toMatchObject({ method: "DELETE" });
  });
});

function view() {
  return { board, columns: { items: [], nextCursor: null } };
}
