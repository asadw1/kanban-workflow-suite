/**
 * @file column.controller.test.ts
 * @description HTTP-level tests for column routes with a faked service: every route requires
 * authentication, inputs are validated before reaching the service, the caller id comes from the
 * token (never the request), and service errors are rendered in the standard shape.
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
  const columns = createFakeColumns();
  app = await buildApp(
    { WEB_ORIGIN: "http://localhost:3000", LOG_LEVEL: "silent", NODE_ENV: "test" },
    {
      readiness: new ReadinessService([]),
      auth: createFakeAuth(),
      workspaces: createFakeWorkspaces(),
      boards: createFakeBoards(),
      columns,
      cards: createFakeCards(),
      accessTokens: fakeAccessTokens,
      rateLimitRedis: new FakeRateLimitRedis(),
    },
  );
  return columns;
}

const stamp = "2026-12-03T10:00:00.000Z";
const authed = { authorization: "Bearer valid" };
const base = "/workspaces/w1/boards/b1/columns";

afterEach(async () => {
  await app.close();
});

describe("authentication", () => {
  const routes = [
    { method: "GET", url: base },
    { method: "POST", url: base },
    { method: "PATCH", url: `${base}/c1` },
    { method: "PUT", url: `${base}/c1/position` },
    { method: "DELETE", url: `${base}/c1` },
  ] as const;

  for (const route of routes) {
    it(`${route.method} ${route.url} requires a bearer token`, async () => {
      const columns = await build();
      const res = await app.inject({ method: route.method, url: route.url, payload: {} });
      expect(res.statusCode).toBe(401);
      expect(res.json().code).toBe("UNAUTHENTICATED");
      for (const spy of Object.values(columns)) expect(spy).not.toHaveBeenCalled();
    });
  }
});

describe("GET columns", () => {
  it("lists with the token user and validated pagination", async () => {
    const columns = await build();
    const res = await app.inject({
      method: "GET",
      url: `${base}?limit=10&cursor=c0`,
      headers: authed,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().items).toHaveLength(1);
    expect(columns.list).toHaveBeenCalledWith("user_1", "w1", "b1", { limit: 10, cursor: "c0" });
  });

  it("rejects an out-of-range limit with 400", async () => {
    const columns = await build();
    const res = await app.inject({ method: "GET", url: `${base}?limit=1000`, headers: authed });
    expect(res.statusCode).toBe(400);
    expect(columns.list).not.toHaveBeenCalled();
  });

  it("renders a missing board as 404", async () => {
    const columns = await build();
    columns.list.mockRejectedValue(new AppError(404, "BOARD_NOT_FOUND", "Board not found."));
    const res = await app.inject({ method: "GET", url: base, headers: authed });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("BOARD_NOT_FOUND");
  });
});

describe("POST columns", () => {
  it("creates a column and answers 201", async () => {
    const columns = await build();
    const res = await app.inject({
      method: "POST",
      url: base,
      headers: authed,
      payload: { title: "  Doing  " },
    });
    expect(res.statusCode).toBe(201);
    expect(columns.create).toHaveBeenCalledWith("user_1", "w1", "b1", { title: "Doing" });
  });

  it("rejects a blank title with 400", async () => {
    const columns = await build();
    const res = await app.inject({
      method: "POST",
      url: base,
      headers: authed,
      payload: { title: " " },
    });
    expect(res.statusCode).toBe(400);
    expect(columns.create).not.toHaveBeenCalled();
  });

  it("renders a capability denial as 403", async () => {
    const columns = await build();
    columns.create.mockRejectedValue(new AppError(403, "FORBIDDEN", "Forbidden."));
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

describe("PATCH column", () => {
  it("renames the column", async () => {
    const columns = await build();
    const res = await app.inject({
      method: "PATCH",
      url: `${base}/c1`,
      headers: authed,
      payload: { expectedUpdatedAt: stamp, title: "Renamed" },
    });
    expect(res.statusCode).toBe(200);
    expect(columns.rename).toHaveBeenCalledWith("user_1", "w1", "b1", "c1", {
      expectedUpdatedAt: stamp,
      title: "Renamed",
    });
  });

  it.each([
    { title: "New" },
    { expectedUpdatedAt: "later", title: "New" },
    { expectedUpdatedAt: stamp },
  ])("rejects the body %j without a valid concurrency token and title", async (payload) => {
    const columns = await build();
    const res = await app.inject({
      method: "PATCH",
      url: `${base}/c1`,
      headers: authed,
      payload,
    });
    expect(res.statusCode).toBe(400);
    expect(columns.rename).not.toHaveBeenCalled();
  });

  it("renders a stale rename as 409 carrying the current token", async () => {
    const columns = await build();
    columns.rename.mockRejectedValue(
      new AppError(409, "STALE_COLUMN", "Changed by someone else.", {
        currentUpdatedAt: stamp,
      }),
    );
    const res = await app.inject({
      method: "PATCH",
      url: `${base}/c1`,
      headers: authed,
      payload: { expectedUpdatedAt: stamp, title: "Mine" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: "STALE_COLUMN",
      details: { currentUpdatedAt: stamp },
    });
  });

  it("rejects a missing title with 400", async () => {
    const columns = await build();
    const res = await app.inject({
      method: "PATCH",
      url: `${base}/c1`,
      headers: authed,
      payload: {},
    });
    expect(res.statusCode).toBe(400);
    expect(columns.rename).not.toHaveBeenCalled();
  });
});

describe("PUT column position", () => {
  it("moves the column using only the new rank", async () => {
    const columns = await build();
    const res = await app.inject({
      method: "PUT",
      url: `${base}/c1/position`,
      headers: authed,
      payload: { position: "q" },
    });
    expect(res.statusCode).toBe(200);
    expect(columns.move).toHaveBeenCalledWith("user_1", "w1", "b1", "c1", { position: "q" });
  });

  it.each([{ position: "Q!" }, { position: "m0" }, { position: 2 }, {}])(
    "rejects the malformed body %j with 400",
    async (payload) => {
      const columns = await build();
      const res = await app.inject({
        method: "PUT",
        url: `${base}/c1/position`,
        headers: authed,
        payload,
      });
      expect(res.statusCode).toBe(400);
      expect(columns.move).not.toHaveBeenCalled();
    },
  );

  it("renders an exhausted gap as 409", async () => {
    const columns = await build();
    columns.move.mockRejectedValue(new AppError(409, "POSITION_CONFLICT", "Try again."));
    const res = await app.inject({
      method: "PUT",
      url: `${base}/c1/position`,
      headers: authed,
      payload: { position: "q" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("POSITION_CONFLICT");
  });
});

describe("DELETE column", () => {
  it("deletes the column and answers 204 with no body", async () => {
    const columns = await build();
    const res = await app.inject({ method: "DELETE", url: `${base}/c1`, headers: authed });
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(columns.remove).toHaveBeenCalledWith("user_1", "w1", "b1", "c1");
  });

  it("renders a missing column as 404", async () => {
    const columns = await build();
    columns.remove.mockRejectedValue(new AppError(404, "COLUMN_NOT_FOUND", "Column not found."));
    const res = await app.inject({ method: "DELETE", url: `${base}/nope`, headers: authed });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("COLUMN_NOT_FOUND");
  });
});
