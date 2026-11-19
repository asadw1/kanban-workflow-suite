/**
 * @file redis-client.test.ts
 * @description Tests that the Redis client factory applies the fail-fast connection policy.
 * Uses `lazyConnect` so no server is contacted.
 */
import { describe, expect, it } from "vitest";
import { createRedisClient } from "@/infrastructure/redis-client";

describe("createRedisClient", () => {
  it("fails fast instead of queueing commands while disconnected", () => {
    const client = createRedisClient("redis://localhost:6379", { lazyConnect: true });
    expect(client.options.enableOfflineQueue).toBe(false);
    expect(client.options.maxRetriesPerRequest).toBe(1);
    expect(client.options.commandTimeout).toBe(500);
    client.disconnect();
  });

  it("caps the reconnect backoff", () => {
    const client = createRedisClient("redis://localhost:6379", { lazyConnect: true });
    const strategy = client.options.retryStrategy;
    expect(strategy?.(1)).toBe(200);
    expect(strategy?.(100)).toBe(2000);
    client.disconnect();
  });

  it("lets callers override options", () => {
    const client = createRedisClient("redis://localhost:6379", {
      lazyConnect: true,
      commandTimeout: 42,
    });
    expect(client.options.commandTimeout).toBe(42);
    client.disconnect();
  });
});
