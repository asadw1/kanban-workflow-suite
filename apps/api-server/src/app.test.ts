/**
 * @file app.test.ts
 * @description Integration tests for the app factory: health endpoints, the standard error
 * shape, request-id propagation and the CORS origin restriction. Uses `app.inject()` so no
 * port is opened and no real dependencies are required.
 */
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { ErrorResponseSchema } from "shared-types";
import { buildApp } from "@/app";
import { AppError } from "@/errors/app-error";
import { DEFAULT_RATE_LIMIT_POLICY } from "@/security/rate-limit-policy";
import { ReadinessService, type ReadinessCheck } from "@/services/readiness.service";
import {
  createFakeAuth,
  createFakeBoards,
  createFakeCards,
  createFakeColumns,
  createFakeWorkspaces,
  fakeAccessTokens,
} from "@/testing/auth-fakes";
import { FakeRateLimitRedis } from "@/testing/fake-rate-limit-redis";

const config = {
  WEB_ORIGIN: "http://localhost:3000",
  LOG_LEVEL: "silent",
  NODE_ENV: "test",
} as const;

const upCheck: ReadinessCheck = { name: "postgres", check: async () => undefined };
const downCheck: ReadinessCheck = {
  name: "postgres",
  check: async () => {
    throw new Error("connection refused: secret-host");
  },
};

let app: FastifyInstance;

async function build(
  checks: ReadinessCheck[] = [upCheck],
  overrides: { redis?: FakeRateLimitRedis; trustProxy?: boolean } = {},
): Promise<FastifyInstance> {
  app = await buildApp(
    { ...config, ...(overrides.trustProxy !== undefined && { TRUST_PROXY: overrides.trustProxy }) },
    {
      readiness: new ReadinessService(checks),
      auth: createFakeAuth(),
      workspaces: createFakeWorkspaces(),
      boards: createFakeBoards(),
      columns: createFakeColumns(),
      cards: createFakeCards(),
      accessTokens: fakeAccessTokens,
      rateLimitRedis: overrides.redis ?? new FakeRateLimitRedis(),
    },
  );
  return app;
}

afterEach(async () => {
  await app.close();
});

describe("health endpoints", () => {
  it("reports liveness without consulting dependencies", async () => {
    const instance = await build([downCheck]);
    const res = await instance.inject({ method: "GET", url: "/health/live" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("reports ready when every dependency is up", async () => {
    const instance = await build();
    const res = await instance.inject({ method: "GET", url: "/health/ready" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ready: true, checks: { postgres: "up" } });
  });

  it("returns 503 without leaking error details when a dependency is down", async () => {
    const instance = await build([downCheck]);
    const res = await instance.inject({ method: "GET", url: "/health/ready" });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ ready: false, checks: { postgres: "down" } });
    expect(res.body).not.toContain("secret-host");
  });
});

describe("error handling", () => {
  it("returns the standard shape for unknown routes", async () => {
    const instance = await build();
    const res = await instance.inject({ method: "GET", url: "/nope" });
    expect(res.statusCode).toBe(404);
    expect(ErrorResponseSchema.parse(res.json()).code).toBe("NOT_FOUND");
  });

  it("maps AppError to its status and code", async () => {
    const instance = await build();
    instance.get("/forbidden", async () => {
      throw new AppError(403, "FORBIDDEN", "Insufficient role.");
    });
    const res = await instance.inject({ method: "GET", url: "/forbidden" });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ message: "Insufficient role.", code: "FORBIDDEN" });
  });

  it("hides internals of unexpected errors", async () => {
    const instance = await build();
    instance.get("/boom", async () => {
      throw new Error("db password is hunter2");
    });
    const res = await instance.inject({ method: "GET", url: "/boom" });
    expect(res.statusCode).toBe(500);
    expect(ErrorResponseSchema.parse(res.json()).code).toBe("INTERNAL_ERROR");
    expect(res.body).not.toContain("hunter2");
  });

  it("maps malformed JSON bodies to a 400 BAD_REQUEST", async () => {
    const instance = await build();
    instance.post("/echo", async (request) => request.body);
    const res = await instance.inject({
      method: "POST",
      url: "/echo",
      headers: { "content-type": "application/json" },
      payload: "{not json",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("BAD_REQUEST");
  });
});

describe("request ids and CORS", () => {
  it("generates a request id and echoes a caller-supplied one", async () => {
    const instance = await build();
    const generated = await instance.inject({ method: "GET", url: "/health/live" });
    expect(generated.headers["x-request-id"]).toBeTruthy();

    const supplied = await instance.inject({
      method: "GET",
      url: "/health/live",
      headers: { "x-request-id": "trace-123" },
    });
    expect(supplied.headers["x-request-id"]).toBe("trace-123");
  });

  it("allows only the configured web origin", async () => {
    const instance = await build();
    const allowed = await instance.inject({
      method: "GET",
      url: "/health/live",
      headers: { origin: "http://localhost:3000" },
    });
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:3000");

    const denied = await instance.inject({
      method: "GET",
      url: "/health/live",
      headers: { origin: "http://evil.example" },
    });
    // A fixed origin is always echoed as configured, so browsers on other origins are
    // blocked by the mismatch. It must never reflect the caller's origin or use a wildcard.
    expect(denied.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
  });

  it("allows the verbs the API uses in preflight, including PATCH and DELETE", async () => {
    const instance = await build();
    const res = await instance.inject({
      method: "OPTIONS",
      url: "/workspaces/w1/members/m1",
      headers: {
        origin: "http://localhost:3000",
        "access-control-request-method": "PATCH",
        "access-control-request-headers": "authorization,content-type",
      },
    });
    expect(res.statusCode).toBe(204);
    const methods = String(res.headers["access-control-allow-methods"])
      .split(",")
      .map((m) => m.trim());
    expect(methods).toEqual(expect.arrayContaining(["GET", "POST", "PATCH", "DELETE"]));
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });
});

describe("rate limiting", () => {
  const login = (instance: FastifyInstance, remoteAddress = "10.0.0.1", headers = {}) =>
    instance.inject({
      method: "POST",
      url: "/auth/login",
      remoteAddress,
      headers,
      payload: { email: "ada@example.com", password: "a-long-enough-password" },
    });

  it("throttles /auth/login per IP with the standard 429 body and Retry-After", async () => {
    const instance = await build();
    for (let i = 0; i < DEFAULT_RATE_LIMIT_POLICY.login.max; i += 1) {
      expect((await login(instance)).statusCode).toBe(200);
    }

    const blocked = await login(instance);

    expect(blocked.statusCode).toBe(429);
    expect(ErrorResponseSchema.parse(blocked.json()).code).toBe("RATE_LIMITED");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    // Another address has its own budget.
    expect((await login(instance, "10.0.0.2")).statusCode).toBe(200);
  });

  it("throttles /auth/register and /auth/refresh on their own budgets", async () => {
    const instance = await build();
    const register = () =>
      instance.inject({
        method: "POST",
        url: "/auth/register",
        payload: { email: "ada@example.com", name: "Ada", password: "a-long-enough-password" },
      });
    for (let i = 0; i < DEFAULT_RATE_LIMIT_POLICY.register.max; i += 1) await register();
    expect((await register()).statusCode).toBe(429);

    const refresh = () =>
      instance.inject({
        method: "POST",
        url: "/auth/refresh",
        cookies: { refresh_token: "token" },
      });
    for (let i = 0; i < DEFAULT_RATE_LIMIT_POLICY.refresh.max; i += 1) await refresh();
    expect((await refresh()).statusCode).toBe(429);
    // Login was not touched by either.
    expect((await login(instance)).statusCode).toBe(200);
  });

  it("throttles authenticated routes per user after a valid token", async () => {
    const instance = await build();
    const call = () =>
      instance.inject({
        method: "GET",
        url: "/workspaces",
        headers: { authorization: "Bearer valid" },
      });
    const { max } = DEFAULT_RATE_LIMIT_POLICY.authenticatedUser;
    for (let i = 0; i < max; i += 1) expect((await call()).statusCode).toBe(200);
    expect((await call()).statusCode).toBe(429);
  });

  it("never throttles health probes", async () => {
    const instance = await build();
    for (let i = 0; i < 50; i += 1) {
      expect((await instance.inject({ method: "GET", url: "/health/live" })).statusCode).toBe(200);
    }
  });

  it("keeps serving logins when Redis is down (fail open)", async () => {
    const redis = new FakeRateLimitRedis();
    redis.failing = true;
    const instance = await build([upCheck], { redis });
    for (let i = 0; i < DEFAULT_RATE_LIMIT_POLICY.login.max + 5; i += 1) {
      expect((await login(instance)).statusCode).toBe(200);
    }
  });

  it("ignores X-Forwarded-For unless the proxy is trusted", async () => {
    const instance = await build();
    for (let i = 0; i < DEFAULT_RATE_LIMIT_POLICY.login.max; i += 1) {
      await login(instance, "10.0.0.1", { "x-forwarded-for": `203.0.113.${i}` });
    }
    // Spoofing a fresh forwarded address must not earn a fresh budget.
    const spoofed = await login(instance, "10.0.0.1", { "x-forwarded-for": "198.51.100.9" });
    expect(spoofed.statusCode).toBe(429);
  });

  it("uses the forwarded client address when the proxy is trusted", async () => {
    const instance = await build([upCheck], { trustProxy: true });
    for (let i = 0; i < DEFAULT_RATE_LIMIT_POLICY.login.max; i += 1) {
      await login(instance, "10.0.0.1", { "x-forwarded-for": "203.0.113.7" });
    }
    const sameClient = await login(instance, "10.0.0.1", { "x-forwarded-for": "203.0.113.7" });
    const otherClient = await login(instance, "10.0.0.1", { "x-forwarded-for": "203.0.113.8" });
    expect(sameClient.statusCode).toBe(429);
    expect(otherClient.statusCode).toBe(200);
  });
});
