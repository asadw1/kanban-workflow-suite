/**
 * @file rate-limit-policy.ts
 * @description Declarative rate-limit budgets for the REST API. The numbers live here, apart
 * from the transport and the Redis store, so tuning a limit is a one-line change and the
 * enforcement code never needs editing (Open/Closed). Limits are counted per client IP for
 * anonymous credential endpoints and per user for authenticated routes.
 */
import type { RateLimitOptions } from "@fastify/rate-limit";

/** A fixed-window budget: at most `max` requests per `timeWindowMs`. */
export interface RateLimitRule {
  max: number;
  timeWindowMs: number;
}

/** Budgets for every limited surface of the API. */
export interface RateLimitPolicy {
  /** Per-IP budget for `POST /auth/login`; the main online password-guessing surface. */
  login: RateLimitRule;
  /** Per-IP budget for `POST /auth/register`; limits account-creation abuse. */
  register: RateLimitRule;
  /** Per-IP budget for `POST /auth/refresh`; generous because every open tab refreshes. */
  refresh: RateLimitRule;
  /** Per-user budget shared by all authenticated routes. */
  authenticatedUser: RateLimitRule;
}

/** The slice of the policy the auth controller needs (Interface Segregation). */
export type AuthRateLimits = Pick<RateLimitPolicy, "login" | "register" | "refresh">;

const ONE_MINUTE_MS = 60_000;

/**
 * Production defaults. Credential endpoints are deliberately tight; the refresh and the
 * authenticated budgets leave headroom for normal multi-tab use.
 */
export const DEFAULT_RATE_LIMIT_POLICY: RateLimitPolicy = {
  login: { max: 10, timeWindowMs: ONE_MINUTE_MS },
  register: { max: 5, timeWindowMs: ONE_MINUTE_MS },
  refresh: { max: 30, timeWindowMs: ONE_MINUTE_MS },
  authenticatedUser: { max: 300, timeWindowMs: ONE_MINUTE_MS },
};

/**
 * Builds the Fastify route `config` that opts a single route into a per-IP limit.
 *
 * The limiter hooks `onRequest`, so a throttled caller is refused before its body is parsed
 * or any password is hashed, which keeps the rejection cheap.
 *
 * @param rule - The budget to apply to the route.
 * @returns An object to pass as the route's `config` option.
 */
export function routeRateLimit(rule: RateLimitRule): { rateLimit: RateLimitOptions } {
  return { rateLimit: { max: rule.max, timeWindow: rule.timeWindowMs } };
}
