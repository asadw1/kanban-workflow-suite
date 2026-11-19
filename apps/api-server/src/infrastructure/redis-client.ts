/**
 * @file redis-client.ts
 * @description Factory for the shared ioredis client. Centralises the connection policy so
 * every consumer (rate limiting now; presence, locks and the Socket.io adapter later) fails
 * the same way when Redis is unavailable.
 */
import { Redis, type RedisOptions } from "ioredis";

/**
 * Connection policy chosen for a request/response API:
 * - `enableOfflineQueue: false` makes commands fail immediately while disconnected instead of
 *   queueing, so an outage cannot pile up hung requests (the limiter then fails open, see
 *   ADR-011).
 * - `maxRetriesPerRequest: 1` and `commandTimeout` bound how long any single command can stall
 *   a request.
 * - Reconnection stays enabled with a capped backoff so the client heals by itself.
 */
const DEFAULT_OPTIONS: RedisOptions = {
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  commandTimeout: 500,
  retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
};

/**
 * Creates the Redis client.
 *
 * @param url - Connection URL, validated at startup by the env schema.
 * @param overrides - Option overrides, used by tests (for example `lazyConnect`).
 * @returns A client that begins connecting immediately unless `lazyConnect` is set.
 * @sideEffects Opens a TCP connection. Callers should attach an `error` listener so connection
 * failures are logged rather than raised as unhandled events, and call `quit()` on shutdown.
 */
export function createRedisClient(url: string, overrides: RedisOptions = {}): Redis {
  return new Redis(url, { ...DEFAULT_OPTIONS, ...overrides });
}
