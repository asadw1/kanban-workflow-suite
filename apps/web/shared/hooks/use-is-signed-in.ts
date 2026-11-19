/**
 * @file use-is-signed-in.ts
 * @description Boolean view of the session status. Data hooks use it as their `enabled` flag so
 * no authenticated request is sent before the session is restored (or after sign-out), which
 * would only produce a 401 and a pointless refresh attempt.
 */
"use client";

import { useSessionStatus } from "@/shared/hooks/use-session-status";

/**
 * @returns True only when the session status is `authenticated`.
 * @throws Error outside `AppProviders`.
 */
export function useIsSignedIn(): boolean {
  return useSessionStatus() === "authenticated";
}
