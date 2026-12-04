/**
 * @file rate-limit.integration.test.ts
 * @description Rate limiting against a real Redis: proves the plugin's Lua script enforces
 * the budget with a TTL, that two API instances share one counter (the horizontal-scaling
 * requirement), that an outage fails open, and that the readiness probe reports Redis.
 * Skipped unless `REDIS_URL` is set. Counters are namespaced and expire within a minute, and
 * each run uses its own client address so reruns never collide.
 */
import { randomInt } from "node:crypto";
import { once } from "node:events";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "@/app";
import { createRedisClient } from "@/infrastructure/redis-client";
import { RedisReadinessCheck } from "@/infrastructure/redis-readiness-check";
import { DEFAULT_RATE_LIMIT_POLICY } from "@/security/rate-limit-policy";
import { ReadinessService } from "@/services/readiness.service";
import {
  createFakeAuth,
  createFakeBoards,
  createFakeCards,
  createFakeColumns,
  createFakeWorkspaces,
  fakeAccessTokens,
} from "@/testing/auth-fakes";

const redisUrl = process.env.REDIS_URL;
const config = {
  WEB_ORIGIN: "http://localhost:3000",
  LOG_LEVEL: "silent",
  NODE_ENV: "test",
} as const;
const LOGIN_MAX = DEFAULT_RATE_LIMIT_POLICY.login.max;

/** A client address unique to this run (TEST-NET-3 range), so earlier runs cannot interfere. */
const runAddress = () => `203.0.113.${randomInt(1, 255)}`;

async function instance(redis: Redis): Promise<FastifyInstance> {
  return buildApp(config, {
    readiness: new ReadinessService([new RedisReadinessCheck(redis)]),
    auth: createFakeAuth(),
    workspaces: createFakeWorkspaces(),
    boards: createFakeBoards(),
    columns: createFakeColumns(),
    cards: createFakeCards(),
    accessTokens: fakeAccessTokens,
    rateLimitRedis: redis,
  });
}

const login = (app: FastifyInstance, remoteAddress: string) =>
  app.inject({
    method: "POST",
    url: "/auth/login",
    remoteAddress,
    payload: { email: "ada@example.com", password: "a-long-enough-password" },
  });

describe.skipIf(!redisUrl)("rate limiting (real Redis)", () => {
  let redis: Redis;
  let appA: FastifyInstance;
  let appB: FastifyInstance;

  beforeAll(async () => {
    redis = createRedisClient(redisUrl ?? "");
    // Commands are not queued while connecting (fail-fast policy), so wait for the handshake;
    // otherwise the first requests would fail open by design and the test would be flaky. In
    // production the readiness probe keeps traffic away until this point.
    await once(redis, "ready");
    // Two apps over one Redis stand in for two API instances behind a load balancer.
    appA = await instance(redis);
    appB = await instance(redis);
  });

  afterAll(async () => {
    await Promise.all([appA.close(), appB.close()]);
    await redis.quit();
  });

  it("enforces the budget with Retry-After and stores a counter that expires", async () => {
    const address = runAddress();
    for (let i = 0; i < LOGIN_MAX; i += 1) {
      expect((await login(appA, address)).statusCode).toBe(200);
    }

    const blocked = await login(appA, address);

    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().code).toBe("RATE_LIMITED");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);

    const keys = await redis.keys(`crtwks:rl:*${address}`);
    expect(keys.length).toBeGreaterThan(0);
    // A counter without a TTL would block that client forever.
    expect(await redis.pttl(keys[0] as string)).toBeGreaterThan(0);
  });

  it("shares one counter across API instances", async () => {
    const address = runAddress();
    for (let i = 0; i < LOGIN_MAX; i += 1) {
      const app = i % 2 === 0 ? appA : appB;
      expect((await login(app, address)).statusCode).toBe(200);
    }
    // Neither instance saw more than half the traffic, yet both now refuse.
    expect((await login(appA, address)).statusCode).toBe(429);
    expect((await login(appB, address)).statusCode).toBe(429);
  });

  it("fails open when Redis is unreachable", async () => {
    // Nothing listens on port 1: commands fail immediately (no offline queue).
    const dead = createRedisClient("redis://127.0.0.1:1");
    dead.on("error", () => undefined);
    const app = await instance(dead);
    const address = runAddress();

    for (let i = 0; i < LOGIN_MAX + 3; i += 1) {
      expect((await login(app, address)).statusCode).toBe(200);
    }

    const ready = await app.inject({ method: "GET", url: "/health/ready" });
    expect(ready.statusCode).toBe(503);
    expect(ready.json().checks).toEqual({ redis: "down" });

    await app.close();
    dead.disconnect();
  });

  it("reports Redis as up in the readiness probe", async () => {
    const ready = await appA.inject({ method: "GET", url: "/health/ready" });
    expect(ready.statusCode).toBe(200);
    expect(ready.json().checks).toEqual({ redis: "up" });
  });
});
