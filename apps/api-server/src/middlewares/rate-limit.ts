/**
 * @file rate-limit.ts
 * @description Redis-backed request throttling. Registers `@fastify/rate-limit` against an
 * injected Redis client so counters are shared by every API instance and nothing lives in
 * process memory (the service stays horizontally scalable). Exceeding a limit becomes the
 * standard `{ message, code, details? }` 429 through the central error handler, with a
 * `Retry-After` header.
 *
 * Failure policy (recorded in ADR-011): the limiter FAILS OPEN. If Redis is unreachable the
 * request is served unthrottled instead of rejected, because an outage of a supporting store
 * must not take sign-in down for every user. The outage is still visible through the
 * readiness probe and the Redis client's error log.
 */
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance, preHandlerAsyncHookHandler } from "fastify";
import type { Redis } from "ioredis";
import { AppError } from "@/errors/app-error";
import type { RateLimitPolicy } from "@/security/rate-limit-policy";

/**
 * The only part of the Redis client the plugin needs at registration (it defines its Lua
 * commands on it). Keeping the dependency this narrow lets tests inject a fake store.
 */
export type RateLimitRedis = Pick<Redis, "defineCommand">;

/** Namespace prefix so limiter keys never collide with other Redis users (presence, locks). */
const KEY_NAMESPACE = "crtwks:rl:";

/** Stable machine-readable code clients may switch on. */
export const RATE_LIMITED_CODE = "RATE_LIMITED";

/** Collaborators and policy for {@link registerRateLimit}. */
export interface RateLimitOptions {
  redis: RateLimitRedis;
  policy: Pick<RateLimitPolicy, "authenticatedUser">;
}

/**
 * Builds the 429 error the plugin throws, as an {@link AppError} so the central handler
 * renders the standard error shape.
 *
 * @param context - Plugin context: `ttl` is the milliseconds until the window resets.
 * @returns The error to throw.
 */
function buildRateLimitError(context: { ttl: number; max: number }): AppError {
  const retryAfterSeconds = Math.max(1, Math.ceil(context.ttl / 1000));
  return new AppError(
    429,
    RATE_LIMITED_CODE,
    `Too many requests. Try again in ${retryAfterSeconds} seconds.`,
    { retryAfterSeconds, limit: context.max },
  );
}

/**
 * Registers the limiter plugin and returns the per-user limiter hook.
 *
 * The plugin is installed with `global: false`, so only routes that opt in with
 * `config.rateLimit` (see `routeRateLimit`) are throttled; health probes are never limited.
 * The returned hook is meant to run AFTER authentication so it can key on the user id.
 *
 * @param app - Fastify instance; call before registering routes so the plugin sees them.
 * @param options - Redis client and policy.
 * @returns A pre-handler enforcing the per-user budget, shared by all authenticated routes.
 * @throws Error if the plugin fails to register.
 * @sideEffects Defines two Lua commands on the Redis client and adds an `onRoute` hook.
 */
export async function registerRateLimit(
  app: FastifyInstance,
  options: RateLimitOptions,
): Promise<preHandlerAsyncHookHandler> {
  await app.register(rateLimit, {
    global: false,
    redis: options.redis,
    nameSpace: KEY_NAMESPACE,
    // Fail open on Redis errors; see the file header and ADR-011.
    skipOnError: true,
    errorResponseBuilder: (_request, context) => buildRateLimitError(context),
  });

  const { max, timeWindowMs } = options.policy.authenticatedUser;
  return app.rateLimit({
    max,
    timeWindow: timeWindowMs,
    hook: "preHandler",
    // `request.auth` is set by the authenticate hook that runs just before this one. The
    // IP fallback only applies if someone wires this hook without authentication, in which
    // case limiting by IP is still the safe behaviour.
    keyGenerator: (request) => (request.auth ? `user:${request.auth.userId}` : request.ip),
  });
}

/**
 * Runs several pre-handlers in order, stopping at the first that throws.
 *
 * Used to put the per-user limiter directly after authentication, so unauthenticated
 * callers are rejected with 401 before they consume any user's budget.
 *
 * @param handlers - Pre-handlers in execution order.
 * @returns One pre-handler running them all.
 */
export function chainPreHandlers(
  ...handlers: preHandlerAsyncHookHandler[]
): preHandlerAsyncHookHandler {
  return async function chained(request, reply) {
    for (const handler of handlers) {
      await handler.call(this, request, reply);
    }
  };
}
