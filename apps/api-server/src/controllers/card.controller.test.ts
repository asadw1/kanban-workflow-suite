/**
 * @file card.controller.test.ts
 * @description HTTP-level tests for card routes with a faked service: every route requires
 * authentication, inputs are validated before reaching the service, the caller id comes from the
 * token (never the request), and service errors (including the 409 stale-write) are rendered in
 * the standard shape.
 */
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "@/app";
import { AppError } from "@/errors/app-error";
import { ReadinessService } from "@/services/readiness.service";
import {
  createFakeAuth,
  createFakeBoards,
  createFakeCards,
  createFakeColumns,
  createFakeWorkspaces,
  fakeAccessTokens,
} from "@/testing/auth-fakes";
import { FakeRateLimitRedis } from "@/testing/fake-rate-limit-redis";

let app: FastifyInstance;

async function build() {
  const cards = createFakeCards();
  app = await buildApp(
    { WEB_ORIGIN: "http://localhost:3000", LOG_LEVEL: "silent", NODE_ENV: "test" },
    {
      readiness: new ReadinessService([]),
      auth: createFakeAuth(),
      workspaces: createFakeWorkspaces(),
      boards: createFakeBoards(),
      columns: createFakeColumns(),
      cards,
      accessTokens: fakeAccessTokens,
      rateLimitRedis: new FakeRateLimitRedis(),
    },
  );
  return cards;
}

const authed = { authorization: "Bearer valid" };
const collection = "/workspaces/w1/boards/b1/columns/c1/cards";
const item = "/workspaces/w1/cards/k1";
const stamp = "2026-12-03T10:00:00.000Z";

afterEach(async () => {
  await app.close();
});

describe("authentication", () => {
  const routes = [
    { method: "GET", url: collection },
    { method: "POST", url: collection },
    { method: "GET", url: item },
    { method: "PATCH", url: item },
    { method: "PUT", url: `${item}/position` },
    { method: "DELETE", url: item },
  ] as const;

  for (const route of routes) {
    it(`${route.method} ${route.url} requires a bearer token`, async () => {
      const cards = await build();
      const res = await app.inject({ method: route.method, url: route.url, payload: {} });
      expect(res.statusCode).toBe(401);
      expect(res.json().code).toBe("UNAUTHENTICATED");
      for (const spy of Object.values(cards)) expect(spy).not.toHaveBeenCalled();
    });
  }
});

describe("GET cards in a column", () => {
  it("lists with the token user and validated pagination", async () => {
    const cards = await build();
    const res = await app.inject({
      method: "GET",
      url: `${collection}?limit=10&cursor=k0`,
      headers: authed,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().items).toHaveLength(1);
    expect(cards.list).toHaveBeenCalledWith("user_1", "w1", "b1", "c1", {
      limit: 10,
      cursor: "k0",
    });
  });

  it("rejects an out-of-range limit with 400", async () => {
    const cards = await build();
    const res = await app.inject({
      method: "GET",
      url: `${collection}?limit=1000`,
      headers: authed,
    });
    expect(res.statusCode).toBe(400);
    expect(cards.list).not.toHaveBeenCalled();
  });

  it("renders a missing column as 404", async () => {
    const cards = await build();
    cards.list.mockRejectedValue(new AppError(404, "COLUMN_NOT_FOUND", "Column not found."));
    const res = await app.inject({ method: "GET", url: collection, headers: authed });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("COLUMN_NOT_FOUND");
  });
});

describe("POST card", () => {
  it("creates a card and answers 201", async () => {
    const cards = await build();
    const res = await app.inject({
      method: "POST",
      url: collection,
      headers: authed,
      payload: { title: "  Task  ", priority: "HIGH" },
    });
    expect(res.statusCode).toBe(201);
    expect(cards.create).toHaveBeenCalledWith("user_1", "w1", "b1", "c1", {
      title: "Task",
      priority: "HIGH",
    });
  });

  it.each([{ title: " " }, { title: "T", priority: "NOW" }, { title: "T", dueDate: "tomorrow" }])(
    "rejects the invalid body %j with 400",
    async (payload) => {
      const cards = await build();
      const res = await app.inject({ method: "POST", url: collection, headers: authed, payload });
      expect(res.statusCode).toBe(400);
      expect(cards.create).not.toHaveBeenCalled();
    },
  );

  it("renders an invalid assignee as 400", async () => {
    const cards = await build();
    cards.create.mockRejectedValue(new AppError(400, "INVALID_ASSIGNEE", "Not a member."));
    const res = await app.inject({
      method: "POST",
      url: collection,
      headers: authed,
      payload: { title: "T", assigneeId: "x" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("INVALID_ASSIGNEE");
  });

  it("renders a capability denial as 403", async () => {
    const cards = await build();
    cards.create.mockRejectedValue(new AppError(403, "FORBIDDEN", "Forbidden."));
    const res = await app.inject({
      method: "POST",
      url: collection,
      headers: authed,
      payload: { title: "T" },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("GET card", () => {
  it("returns the card", async () => {
    const cards = await build();
    const res = await app.inject({ method: "GET", url: item, headers: authed });
    expect(res.statusCode).toBe(200);
    expect(cards.get).toHaveBeenCalledWith("user_1", "w1", "k1");
  });

  it("renders a missing card as 404", async () => {
    const cards = await build();
    cards.get.mockRejectedValue(new AppError(404, "CARD_NOT_FOUND", "Card not found."));
    const res = await app.inject({ method: "GET", url: item, headers: authed });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("CARD_NOT_FOUND");
  });
});

describe("PATCH card", () => {
  it("edits the card with the concurrency token", async () => {
    const cards = await build();
    const res = await app.inject({
      method: "PATCH",
      url: item,
      headers: authed,
      payload: { expectedUpdatedAt: stamp, title: "New" },
    });
    expect(res.statusCode).toBe(200);
    expect(cards.update).toHaveBeenCalledWith("user_1", "w1", "k1", {
      expectedUpdatedAt: stamp,
      title: "New",
    });
  });

  it.each([
    { title: "New" },
    { expectedUpdatedAt: stamp },
    { expectedUpdatedAt: "later", title: "New" },
    { expectedUpdatedAt: stamp, title: "" },
  ])("rejects the invalid body %j with 400", async (payload) => {
    const cards = await build();
    const res = await app.inject({ method: "PATCH", url: item, headers: authed, payload });
    expect(res.statusCode).toBe(400);
    expect(cards.update).not.toHaveBeenCalled();
  });

  it("renders a stale write as 409 with the current token", async () => {
    const cards = await build();
    cards.update.mockRejectedValue(
      new AppError(409, "STALE_CARD", "Changed by someone else.", { currentUpdatedAt: stamp }),
    );
    const res = await app.inject({
      method: "PATCH",
      url: item,
      headers: authed,
      payload: { expectedUpdatedAt: stamp, title: "Mine" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "STALE_CARD", details: { currentUpdatedAt: stamp } });
  });
});

describe("PUT card position", () => {
  it("moves the card using only the target column and new rank", async () => {
    const cards = await build();
    const res = await app.inject({
      method: "PUT",
      url: `${item}/position`,
      headers: authed,
      payload: { columnId: "c2", position: "q" },
    });
    expect(res.statusCode).toBe(200);
    expect(cards.move).toHaveBeenCalledWith("user_1", "w1", "k1", {
      columnId: "c2",
      position: "q",
    });
  });

  it.each([
    { columnId: "c2", position: "Q!" },
    { columnId: "c2", position: "m0" },
    { columnId: "c2", position: 2 },
    { position: "q" },
    { columnId: "", position: "q" },
  ])("rejects the malformed body %j with 400", async (payload) => {
    const cards = await build();
    const res = await app.inject({
      method: "PUT",
      url: `${item}/position`,
      headers: authed,
      payload,
    });
    expect(res.statusCode).toBe(400);
    expect(cards.move).not.toHaveBeenCalled();
  });

  it("renders an exhausted gap as 409", async () => {
    const cards = await build();
    cards.move.mockRejectedValue(new AppError(409, "POSITION_CONFLICT", "Try again."));
    const res = await app.inject({
      method: "PUT",
      url: `${item}/position`,
      headers: authed,
      payload: { columnId: "c2", position: "q" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("POSITION_CONFLICT");
  });
});

describe("DELETE card", () => {
  it("deletes the card and answers 204 with no body", async () => {
    const cards = await build();
    const res = await app.inject({ method: "DELETE", url: item, headers: authed });
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(cards.remove).toHaveBeenCalledWith("user_1", "w1", "k1");
  });

  it("renders a capability denial as 403", async () => {
    const cards = await build();
    cards.remove.mockRejectedValue(new AppError(403, "FORBIDDEN", "Forbidden."));
    const res = await app.inject({ method: "DELETE", url: item, headers: authed });
    expect(res.statusCode).toBe(403);
  });
});
