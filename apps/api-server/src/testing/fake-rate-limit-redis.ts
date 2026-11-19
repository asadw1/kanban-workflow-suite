/**
 * @file fake-rate-limit-redis.ts
 * @description In-memory stand-in for the Redis commands `@fastify/rate-limit` defines and
 * calls (`rateLimit` and `rateLimitRead`), so unit tests exercise the real plugin and our
 * wiring without a Redis server. It mirrors the Lua script's contract (INCR with a TTL set on
 * the first hit, returning `[count, ttlMs]`); the real script is covered by the integration
 * test against actual Redis. Test-only; excluded from coverage.
 */
import type { RateLimitRedis } from "@/middlewares/rate-limit";

type Callback = (error: Error | null, result?: [number, number]) => void;

/** Fake Redis whose availability can be toggled to simulate an outage. */
export class FakeRateLimitRedis implements RateLimitRedis {
  /** When true every limiter command fails, as with an unreachable server. */
  failing = false;

  private readonly counters = new Map<string, { count: number; expiresAt: number }>();

  /** Commands the plugin registered, so tests can assert it was wired to this client. */
  readonly definedCommands: string[] = [];

  /** Keys currently stored, for asserting the namespace and per-route separation. */
  get keys(): string[] {
    return [...this.counters.keys()];
  }

  /** Emulates ioredis `defineCommand`: installs the named command as a method. */
  defineCommand(name: string): void {
    this.definedCommands.push(name);
    if (name === "rateLimit") {
      Object.assign(this, {
        rateLimit: (key: string, timeWindow: number, _max: number, ...rest: unknown[]) =>
          this.incr(key, timeWindow, rest[rest.length - 1] as Callback),
      });
    } else if (name === "rateLimitRead") {
      Object.assign(this, {
        rateLimitRead: (key: string, cb: Callback) => this.read(key, cb),
      });
    }
  }

  private incr(key: string, timeWindow: number, cb: Callback): void {
    if (this.failing) return cb(new Error("ECONNREFUSED"));
    const now = Date.now();
    const existing = this.counters.get(key);
    const live = existing && existing.expiresAt > now ? existing : undefined;
    const entry = live ?? { count: 0, expiresAt: now + timeWindow };
    entry.count += 1;
    this.counters.set(key, entry);
    cb(null, [entry.count, entry.expiresAt - now]);
  }

  private read(key: string, cb: Callback): void {
    if (this.failing) return cb(new Error("ECONNREFUSED"));
    const entry = this.counters.get(key);
    cb(null, entry ? [entry.count, Math.max(0, entry.expiresAt - Date.now())] : [0, 0]);
  }
}
