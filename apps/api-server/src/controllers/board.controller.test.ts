/**
 * @file board.controller.test.ts
 * @description HTTP-level tests for board routes with a faked service: every route requires
 * authentication, inputs are validated before reaching the service, the caller id comes from
 * the token (never the request), and service errors are rendered in the standard shape.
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
  const boards = createFakeBoards();
  app = await buildApp(
    { WEB_ORIGIN: "http://localhost:3000", LOG_LEVEL: "silent", NODE_ENV: "test" },
    {
      readiness: new ReadinessService([]),
      auth: createFakeAuth(),
      workspaces: createFakeWorkspaces(),
      boards,
      columns: createFakeColumns(),
      cards: createFakeCards(),
      accessTokens: fakeAccessTokens,
      rateLimitRedis: new FakeRateLimitRedis(),
    },
  );
  return boards;
}

const stamp = "2026-12-03T10:00:00.000Z";
const authed = { authorization: "Bearer valid" };
const base = "/workspaces/w1/boards";

afterEach(async () => {
  await app.close();
});

describe("authentication", () => {
  const routes = [
    { method: "GET", url: base },
    { method: "POST", url: base },
    { method: "GET", url: `${base}/b1` },
    { method: "GET", url: `${base}/b1/view` },
    { method: "PATCH", url: `${base}/b1` },
    { method: "PUT", url: `${base}/b1/position` },
    { method: "DELETE", url: `${base}/b1` },
  ] as const;

  for (const route of routes) {
    it(`${route.method} ${route.url} requires a bearer token`, async () => {
      const boards = await build();
      const res = await app.inject({ method: route.method, url: route.url, payload: {} });
      expect(res.statusCode).toBe(401);
      expect(res.json().code).toBe("UNAUTHENTICATED");
      for (const spy of Object.values(boards)) expect(spy).not.toHaveBeenCalled();
    });
  }
});

describe("GET /workspaces/:workspaceId/boards", () => {
  it("lists with the token user and validated pagination", async () => {
    const boards = await build();
    const res = await app.inject({
      method: "GET",
      url: `${base}?limit=10&cursor=b0`,
      headers: authed,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().items).toHaveLength(1);
    expect(boards.list).toHaveBeenCalledWith("user_1", "w1", { limit: 10, cursor: "b0" });
  });

  it("rejects an out-of-range limit with 400", async () => {
    const boards = await build();
    const res = await app.inject({ method: "GET", url: `${base}?limit=1000`, headers: authed });
    expect(res.statusCode).toBe(400);
    expect(boards.list).not.toHaveBeenCalled();
  });

  it("renders a service denial in the standard error shape", async () => {
    const boards = await build();
    boards.list.mockRejectedValue(new AppError(404, "WORKSPACE_NOT_FOUND", "Workspace not found."));
    const res = await app.inject({ method: "GET", url: base, headers: authed });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: "WORKSPACE_NOT_FOUND" });
  });
});

describe("POST /workspaces/:workspaceId/boards", () => {
  it("creates a board and answers 201", async () => {
    const boards = await build();
    const res = await app.inject({
      method: "POST",
      url: base,
      headers: authed,
      payload: { title: "  Sprint  " },
    });
    expect(res.statusCode).toBe(201);
    expect(boards.create).toHaveBeenCalledWith("user_1", "w1", { title: "Sprint" });
  });

  it("rejects a blank title with 400", async () => {
    const boards = await build();
    const res = await app.inject({
      method: "POST",
      url: base,
      headers: authed,
      payload: { title: "   " },
    });
    expect(res.statusCode).toBe(400);
    expect(boards.create).not.toHaveBeenCalled();
  });

  it("renders a capability denial as 403", async () => {
    const boards = await build();
    boards.create.mockRejectedValue(new AppError(403, "FORBIDDEN", "Forbidden."));
    const res = await app.inject({
      method: "POST",
      url: base,
      headers: authed,
      payload: { title: "X" },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("FORBIDDEN");
  });
});

describe("GET /workspaces/:workspaceId/boards/:boardId", () => {
  it("returns the board", async () => {
    const boards = await build();
    const res = await app.inject({ method: "GET", url: `${base}/b1`, headers: authed });
    expect(res.statusCode).toBe(200);
    expect(boards.get).toHaveBeenCalledWith("user_1", "w1", "b1");
  });

  it("renders a missing board as 404", async () => {
    const boards = await build();
    boards.get.mockRejectedValue(new AppError(404, "BOARD_NOT_FOUND", "Board not found."));
    const res = await app.inject({ method: "GET", url: `${base}/nope`, headers: authed });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("BOARD_NOT_FOUND");
  });
});

describe("PATCH /workspaces/:workspaceId/boards/:boardId", () => {
  it("renames the board", async () => {
    const boards = await build();
    const res = await app.inject({
      method: "PATCH",
      url: `${base}/b1`,
      headers: authed,
      payload: { expectedUpdatedAt: stamp, title: "Renamed" },
    });
    expect(res.statusCode).toBe(200);
    expect(boards.rename).toHaveBeenCalledWith("user_1", "w1", "b1", {
      expectedUpdatedAt: stamp,
      title: "Renamed",
    });
  });

  it.each([
    { title: "New" },
    { expectedUpdatedAt: "later", title: "New" },
    { expectedUpdatedAt: stamp },
  ])("rejects the body %j without a valid concurrency token and title", async (payload) => {
    const boards = await build();
    const res = await app.inject({
      method: "PATCH",
      url: `${base}/b1`,
      headers: authed,
      payload,
    });
    expect(res.statusCode).toBe(400);
    expect(boards.rename).not.toHaveBeenCalled();
  });

  it("renders a stale rename as 409 carrying the current token", async () => {
    const boards = await build();
    boards.rename.mockRejectedValue(
      new AppError(409, "STALE_BOARD", "Changed by someone else.", {
        currentUpdatedAt: stamp,
      }),
    );
    const res = await app.inject({
      method: "PATCH",
      url: `${base}/b1`,
      headers: authed,
      payload: { expectedUpdatedAt: stamp, title: "Mine" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: "STALE_BOARD",
      details: { currentUpdatedAt: stamp },
    });
  });

  it("rejects a missing title with 400", async () => {
    const boards = await build();
    const res = await app.inject({
      method: "PATCH",
      url: `${base}/b1`,
      headers: authed,
      payload: {},
    });
    expect(res.statusCode).toBe(400);
    expect(boards.rename).not.toHaveBeenCalled();
  });
});

describe("PUT /workspaces/:workspaceId/boards/:boardId/position", () => {
  it("moves the board using only the new rank", async () => {
    const boards = await build();
    const res = await app.inject({
      method: "PUT",
      url: `${base}/b1/position`,
      headers: authed,
      payload: { position: "q" },
    });
    expect(res.statusCode).toBe(200);
    expect(boards.move).toHaveBeenCalledWith("user_1", "w1", "b1", { position: "q" });
  });

  it.each([{ position: "Q!" }, { position: "m0" }, { position: 2 }, {}])(
    "rejects the malformed body %j with 400",
    async (payload) => {
      const boards = await build();
      const res = await app.inject({
        method: "PUT",
        url: `${base}/b1/position`,
        headers: authed,
        payload,
      });
      expect(res.statusCode).toBe(400);
      expect(boards.move).not.toHaveBeenCalled();
    },
  );

  it("renders an exhausted gap as 409", async () => {
    const boards = await build();
    boards.move.mockRejectedValue(new AppError(409, "POSITION_CONFLICT", "Try again."));
    const res = await app.inject({
      method: "PUT",
      url: `${base}/b1/position`,
      headers: authed,
      payload: { position: "q" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("POSITION_CONFLICT");
  });
});

describe("DELETE /workspaces/:workspaceId/boards/:boardId", () => {
  it("deletes the board and answers 204 with no body", async () => {
    const boards = await build();
    const res = await app.inject({ method: "DELETE", url: `${base}/b1`, headers: authed });
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(boards.remove).toHaveBeenCalledWith("user_1", "w1", "b1");
  });

  it("renders a capability denial as 403", async () => {
    const boards = await build();
    boards.remove.mockRejectedValue(new AppError(403, "FORBIDDEN", "Forbidden."));
    const res = await app.inject({ method: "DELETE", url: `${base}/b1`, headers: authed });
    expect(res.statusCode).toBe(403);
  });
});

describe("PATCH board: partial and malformed bodies", () => {
  it("passes only the title to the service, dropping fields the client may not set", async () => {
    const boards = await build();
    const res = await app.inject({
      method: "PATCH",
      url: `${base}/b1`,
      headers: authed,
      payload: {
        expectedUpdatedAt: stamp,
        title: "T",
        position: "m",
        workspaceId: "w2",
        id: "other",
      },
    });
    expect(res.statusCode).toBe(200);
    expect(boards.rename).toHaveBeenCalledWith("user_1", "w1", "b1", {
      expectedUpdatedAt: stamp,
      title: "T",
    });
  });

  it.each([{ title: null }, { title: 123 }, { title: ["a"] }, null])(
    "rejects the body %j with 400",
    async (payload) => {
      const boards = await build();
      const res = await app.inject({
        method: "PATCH",
        url: `${base}/b1`,
        headers: authed,
        payload: payload as never,
      });
      expect(res.statusCode).toBe(400);
      expect(boards.rename).not.toHaveBeenCalled();
    },
  );

  it("rejects an absent body and malformed JSON with 400, not 500", async () => {
    const boards = await build();
    const absent = await app.inject({ method: "PATCH", url: `${base}/b1`, headers: authed });
    expect(absent.statusCode).toBe(400);
    const malformed = await app.inject({
      method: "PATCH",
      url: `${base}/b1`,
      headers: { ...authed, "content-type": "application/json" },
      payload: "{ not json",
    });
    expect(malformed.statusCode).toBe(400);
    expect(boards.rename).not.toHaveBeenCalled();
  });
});

describe("GET /workspaces/:workspaceId/boards/:boardId/view", () => {
  it("loads the board with the token user and defaulted page sizes", async () => {
    const boards = await build();
    const res = await app.inject({ method: "GET", url: `${base}/b1/view`, headers: authed });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ board: { id: "b1" }, columns: { items: [] } });
    expect(boards.load).toHaveBeenCalledWith("user_1", "w1", "b1", {
      columnLimit: 50,
      cardLimit: 50,
    });
  });

  it("passes validated limits and the columns cursor through", async () => {
    const boards = await build();
    await app.inject({
      method: "GET",
      url: `${base}/b1/view?columnLimit=5&cardLimit=20&columnCursor=c9`,
      headers: authed,
    });
    expect(boards.load).toHaveBeenCalledWith("user_1", "w1", "b1", {
      columnLimit: 5,
      cardLimit: 20,
      columnCursor: "c9",
    });
  });

  it.each(["columnLimit=0", "columnLimit=101", "cardLimit=0", "cardLimit=1000", "cardLimit=x"])(
    "rejects ?%s with 400 before reaching the service",
    async (query) => {
      const boards = await build();
      const res = await app.inject({
        method: "GET",
        url: `${base}/b1/view?${query}`,
        headers: authed,
      });
      expect(res.statusCode).toBe(400);
      expect(boards.load).not.toHaveBeenCalled();
    },
  );

  it("renders a missing board as 404", async () => {
    const boards = await build();
    boards.load.mockRejectedValue(new AppError(404, "BOARD_NOT_FOUND", "Board not found."));
    const res = await app.inject({ method: "GET", url: `${base}/nope/view`, headers: authed });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("BOARD_NOT_FOUND");
  });
});
