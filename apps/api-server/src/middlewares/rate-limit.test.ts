/**
 * @file rate-limit.test.ts
 * @description Unit tests for the rate-limit wiring using the real `@fastify/rate-limit`
 * plugin over a fake Redis: per-route limits, the standard 429 body with `Retry-After`, window
 * reset, per-IP and per-user isolation, fail-open on a Redis outage, and handler chaining.
 */
import Fastify, { type FastifyInstance, type preHandlerAsyncHookHandler } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorResponseSchema } from "shared-types";
import { AppError } from "@/errors/app-error";
import { registerErrorHandling } from "@/middlewares/error-handler";
import { chainPreHandlers, registerRateLimit } from "@/middlewares/rate-limit";
import { routeRateLimit } from "@/security/rate-limit-policy";
import { FakeRateLimitRedis } from "@/testing/fake-rate-limit-redis";

const WINDOW_MS = 60_000;
const policy = { authenticatedUser: { max: 3, timeWindowMs: WINDOW_MS } };

let app: FastifyInstance;
let redis: FakeRateLimitRedis;

/** Test authenticator: the bearer value is the user id; anything else is a 401. */
const fakeAuthenticate: preHandlerAsyncHookHandler = async (request) => {
  const header = request.headers.authorization;
  if (!header?.startsWith("Bearer ")) throw new AppError(401, "UNAUTHENTICATED", "no token");
  request.auth = { userId: header.slice("Bearer ".length) };
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  redis = new FakeRateLimitRedis();
  app = Fastify();
  registerErrorHandling(app);
  const userLimit = await registerRateLimit(app, { redis, policy });

  app.post(
    "/limited",
    { config: routeRateLimit({ max: 2, timeWindowMs: WINDOW_MS }) },
    async () => ({
      ok: true,
    }),
  );
  app.get("/open", async () => ({ ok: true }));
  app.get(
    "/me",
    { preHandler: chainPreHandlers(fakeAuthenticate, userLimit) },
    async (request) => ({ userId: request.auth?.userId }),
  );
});

afterEach(async () => {
  vi.useRealTimers();
  await app.close();
});

const hit = (url = "/limited", remoteAddress = "10.0.0.1") =>
  app.inject({ method: "POST", url, remoteAddress });
const getMe = (user: string) =>
  app.inject({ method: "GET", url: "/me", headers: { authorization: `Bearer ${user}` } });

describe("per-route limits", () => {
  it("registers its Lua commands on the injected Redis client", () => {
    expect(redis.definedCommands).toEqual(expect.arrayContaining(["rateLimit", "rateLimitRead"]));
  });

  it("allows requests up to the budget and reports the remaining count", async () => {
    const first = await hit();
    expect(first.statusCode).toBe(200);
    expect(first.headers["x-ratelimit-limit"]).toBe("2");
    expect(first.headers["x-ratelimit-remaining"]).toBe("1");
    expect((await hit()).statusCode).toBe(200);
  });

  it("answers 429 in the standard error shape with Retry-After once exhausted", async () => {
    await hit();
    await hit();
    const res = await hit();

    expect(res.statusCode).toBe(429);
    const body = ErrorResponseSchema.parse(res.json());
    expect(body.code).toBe("RATE_LIMITED");
    expect(body.details).toEqual({ retryAfterSeconds: 60, limit: 2 });
    expect(res.headers["retry-after"]).toBe("60");
  });

  it("starts a new window after the time window elapses", async () => {
    await hit();
    await hit();
    expect((await hit()).statusCode).toBe(429);

    vi.setSystemTime(Date.now() + WINDOW_MS + 1);

    expect((await hit()).statusCode).toBe(200);
  });

  it("counts each client IP separately", async () => {
    await hit("/limited", "10.0.0.1");
    await hit("/limited", "10.0.0.1");
    expect((await hit("/limited", "10.0.0.1")).statusCode).toBe(429);
    expect((await hit("/limited", "10.0.0.2")).statusCode).toBe(200);
  });

  it("stores counters under the crtwks namespace", async () => {
    await hit();
    expect(redis.keys).toHaveLength(1);
    expect(redis.keys[0]).toMatch(/^crtwks:rl:/);
  });

  it("never limits routes that did not opt in", async () => {
    for (let i = 0; i < 10; i += 1) {
      expect((await app.inject({ method: "GET", url: "/open" })).statusCode).toBe(200);
    }
  });
});

describe("per-user limit", () => {
  it("throttles one user after their budget without affecting another", async () => {
    for (let i = 0; i < 3; i += 1) expect((await getMe("alice")).statusCode).toBe(200);

    const blocked = await getMe("alice");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().code).toBe("RATE_LIMITED");
    expect(blocked.headers["retry-after"]).toBeDefined();

    expect((await getMe("bob")).statusCode).toBe(200);
  });

  it("keys on the user, so changing IP does not reset the budget", async () => {
    const as = (remoteAddress: string) =>
      app.inject({
        method: "GET",
        url: "/me",
        remoteAddress,
        headers: { authorization: "Bearer carol" },
      });
    await as("10.0.0.1");
    await as("10.0.0.2");
    await as("10.0.0.3");
    expect((await as("10.0.0.4")).statusCode).toBe(429);
  });

  it("falls back to the client IP when wired without authentication", async () => {
    const local = Fastify();
    registerErrorHandling(local);
    const limit = await registerRateLimit(local, {
      redis,
      policy: { authenticatedUser: { max: 1, timeWindowMs: WINDOW_MS } },
    });
    local.get("/anon", { preHandler: limit }, async () => ({}));

    expect(
      (await local.inject({ method: "GET", url: "/anon", remoteAddress: "10.9.9.9" })).statusCode,
    ).toBe(200);
    expect(
      (await local.inject({ method: "GET", url: "/anon", remoteAddress: "10.9.9.9" })).statusCode,
    ).toBe(429);
    expect(redis.keys.some((key) => key.endsWith("10.9.9.9"))).toBe(true);
    await local.close();
  });

  it("rejects unauthenticated callers with 401 before spending any budget", async () => {
    for (let i = 0; i < 5; i += 1) {
      expect((await app.inject({ method: "GET", url: "/me" })).statusCode).toBe(401);
    }
    expect(redis.keys).toHaveLength(0);
  });
});

describe("Redis outage (fail open)", () => {
  it("serves per-route limited requests when Redis is down", async () => {
    redis.failing = true;
    for (let i = 0; i < 5; i += 1) expect((await hit()).statusCode).toBe(200);
  });

  it("serves authenticated requests when Redis is down", async () => {
    redis.failing = true;
    for (let i = 0; i < 5; i += 1) expect((await getMe("alice")).statusCode).toBe(200);
  });

  it("resumes enforcing once Redis recovers", async () => {
    redis.failing = true;
    await hit();
    redis.failing = false;
    await hit();
    await hit();
    expect((await hit()).statusCode).toBe(429);
  });
});

describe("chainPreHandlers", () => {
  it("runs handlers in order and stops at the first failure", async () => {
    const order: string[] = [];
    const first: preHandlerAsyncHookHandler = async () => {
      order.push("first");
      throw new AppError(401, "UNAUTHENTICATED", "stop");
    };
    const second: preHandlerAsyncHookHandler = async () => {
      order.push("second");
    };
    const local = Fastify();
    registerErrorHandling(local);
    local.get("/", { preHandler: chainPreHandlers(first, second) }, async () => ({}));

    const res = await local.inject({ method: "GET", url: "/" });

    expect(res.statusCode).toBe(401);
    expect(order).toEqual(["first"]);
    await local.close();
  });

  it("runs every handler when none fails", async () => {
    const order: string[] = [];
    const make =
      (name: string): preHandlerAsyncHookHandler =>
      async () => {
        order.push(name);
      };
    const local = Fastify();
    local.get("/", { preHandler: chainPreHandlers(make("a"), make("b")) }, async () => ({}));

    expect((await local.inject({ method: "GET", url: "/" })).statusCode).toBe(200);
    expect(order).toEqual(["a", "b"]);
    await local.close();
  });
});
