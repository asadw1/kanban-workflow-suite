/**
 * @file redis-readiness-check.ts
 * @description Readiness probe for Redis, registered next to the PostgreSQL probe so
 * orchestrators see the full dependency picture.
 */
import type { Redis } from "ioredis";
import type { ReadinessCheck } from "@/services/readiness.service";

/** Probes Redis with `PING` through the injected client. */
export class RedisReadinessCheck implements ReadinessCheck {
  readonly name = "redis";

  /** @param redis - Client to probe; injected so tests can pass a stub. */
  constructor(private readonly redis: Pick<Redis, "ping">) {}

  /**
   * @returns Resolves when Redis answers `PONG`.
   * @throws The client error when Redis is unreachable, or an Error on an unexpected reply.
   */
  async check(): Promise<void> {
    const reply = await this.redis.ping();
    if (reply !== "PONG") throw new Error("unexpected redis ping reply");
  }
}
