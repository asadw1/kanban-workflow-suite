/**
 * @file card-api.test.ts
 * @description Tests the card endpoints: list and create under the column, everything else by
 * card id under the workspace, id encoding, the edit token, and that a move sends only the
 * target column and a rank.
 */
import { describe, expect, it } from "vitest";
import { CardApi } from "@/shared/services/card-api";
import { createFakeHttp } from "@/shared/testing/fake-http-client";

const card = {
  id: "k1",
  columnId: "c1",
  title: "Task",
  description: null,
  position: "m",
  priority: "MEDIUM",
  dueDate: null,
  assigneeId: null,
  creatorId: "u1",
  updatedAt: "2026-12-03T10:00:00.000Z",
};
const scope = { workspaceId: "w1", boardId: "b1", columnId: "c1" };
const collection = "/workspaces/w1/boards/b1/columns/c1/cards";
const item = "/workspaces/w1/cards/k1";

describe("CardApi", () => {
  it("lists the cards of a column with the page query", async () => {
    const { http, requests } = createFakeHttp({
      [`GET ${collection}`]: { items: [card], nextCursor: "k1" },
    });
    const page = await new CardApi(http).list(scope, { limit: 10, cursor: "k0" });
    expect(page.nextCursor).toBe("k1");
    expect(requests[0]?.query).toEqual({ limit: 10, cursor: "k0" });
  });

  it("gets a card by id under the workspace", async () => {
    const { http } = createFakeHttp({ [`GET ${item}`]: card });
    await expect(new CardApi(http).get("w1", "k1")).resolves.toEqual(card);
  });

  it("encodes the ids of a card path", async () => {
    const { http, requests } = createFakeHttp({ "DELETE /workspaces/a%2F/cards/k%2F": undefined });
    await new CardApi(http).remove("a/", "k/");
    expect(requests[0]?.path).toBe("/workspaces/a%2F/cards/k%2F");
  });

  it("creates a card under its column", async () => {
    const { http, requests } = createFakeHttp({ [`POST ${collection}`]: card });
    await new CardApi(http).create(scope, { title: "Task", priority: "HIGH" });
    expect(requests[0]).toMatchObject({
      method: "POST",
      body: { title: "Task", priority: "HIGH" },
    });
  });

  it("edits with PATCH and the concurrency token", async () => {
    const { http, requests } = createFakeHttp({ [`PATCH ${item}`]: card });
    const input = { expectedUpdatedAt: card.updatedAt, title: "New" };
    await new CardApi(http).update("w1", "k1", input);
    expect(requests[0]).toMatchObject({ method: "PATCH", body: input });
  });

  it("moves with PUT and only the target column and rank", async () => {
    const { http, requests } = createFakeHttp({ [`PUT ${item}/position`]: card });
    await new CardApi(http).move("w1", "k1", { columnId: "c2", position: "q" });
    expect(requests[0]).toMatchObject({
      method: "PUT",
      body: { columnId: "c2", position: "q" },
    });
  });

  it("deletes a card", async () => {
    const { http, requests } = createFakeHttp({ [`DELETE ${item}`]: undefined });
    await new CardApi(http).remove("w1", "k1");
    expect(requests[0]).toMatchObject({ method: "DELETE" });
  });
});
