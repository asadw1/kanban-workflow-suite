/**
 * @file rate-limit-policy.test.ts
 * @description Tests for the rate-limit policy defaults and the route config builder.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_RATE_LIMIT_POLICY, routeRateLimit } from "@/security/rate-limit-policy";

describe("routeRateLimit", () => {
  it("translates a rule into plugin route options", () => {
    expect(routeRateLimit({ max: 7, timeWindowMs: 1234 })).toEqual({
      rateLimit: { max: 7, timeWindow: 1234 },
    });
  });
});

describe("DEFAULT_RATE_LIMIT_POLICY", () => {
  it("keeps credential endpoints tighter than the authenticated budget", () => {
    const { login, register, refresh, authenticatedUser } = DEFAULT_RATE_LIMIT_POLICY;
    expect(login.max).toBeLessThan(refresh.max);
    expect(register.max).toBeLessThan(refresh.max);
    expect(refresh.max).toBeLessThan(authenticatedUser.max);
  });

  it("uses positive budgets and windows everywhere", () => {
    for (const rule of Object.values(DEFAULT_RATE_LIMIT_POLICY)) {
      expect(rule.max).toBeGreaterThan(0);
      expect(rule.timeWindowMs).toBeGreaterThan(0);
    }
  });
});
