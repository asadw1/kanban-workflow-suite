/**
 * @file redis-readiness-check.test.ts
 * @description Tests for the Redis readiness probe using an injected stub client.
 */
import { describe, expect, it } from "vitest";
import { RedisReadinessCheck } from "@/infrastructure/redis-readiness-check";

describe("RedisReadinessCheck", () => {
  it("is named redis", () => {
    expect(new RedisReadinessCheck({ ping: async () => "PONG" }).name).toBe("redis");
  });

  it("resolves when Redis answers PONG", async () => {
    await expect(
      new RedisReadinessCheck({ ping: async () => "PONG" }).check(),
    ).resolves.toBeUndefined();
  });

  it("rejects on an unexpected reply", async () => {
    const check = new RedisReadinessCheck({ ping: async () => "NOPE" as "PONG" });
    await expect(check.check()).rejects.toThrow("unexpected redis ping reply");
  });

  it("propagates connection errors", async () => {
    const check = new RedisReadinessCheck({
      ping: async () => {
        throw new Error("ECONNREFUSED");
      },
    });
    await expect(check.check()).rejects.toThrow("ECONNREFUSED");
  });
});
