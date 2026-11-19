/**
 * @file use-redirect-when-signed-in.ts
 * @description Shared behaviour of the sign-in and registration screens: once the session is
 * authenticated (after submitting the form, after opening the page while already signed in, or
 * after signing in from another tab) the user is moved on, and the redirect target is always
 * a safe internal path so the `next` query parameter cannot become an open redirect.
 */
"use client";

import { useEffect } from "react";
import { useNavigation } from "@/shared/hooks/use-navigation";
import { useSessionStatus } from "@/shared/hooks/use-session-status";
import type { SessionStatus } from "@/shared/services/session-manager";
import { routes } from "@/shared/services/routes";
import { sanitizeNextPath } from "@/shared/utils/safe-redirect";

/** What the screen needs back from {@link useRedirectWhenSignedIn}. */
export interface SignedInRedirect {
  /** Current session status, so the screen can show a loading state while it is restored. */
  status: SessionStatus;
  /** The validated post-sign-in path; also used to keep `next` on the sibling-screen link. */
  destination: string;
}

/**
 * Redirects to the destination as soon as the user is signed in.
 *
 * @param next - Untrusted `next` query parameter, if any.
 * @returns The session status and the sanitised destination.
 * @throws Error outside `AppProviders`.
 * @sideEffects Calls `navigation.replace(destination)` (not `push`, so Back does not return to
 * the sign-in screen) when the status becomes `authenticated`.
 */
export function useRedirectWhenSignedIn(next: string | undefined): SignedInRedirect {
  const status = useSessionStatus();
  const navigation = useNavigation();
  const destination = sanitizeNextPath(next, routes.home);

  useEffect(() => {
    if (status === "authenticated") navigation.replace(destination);
  }, [status, destination, navigation]);

  return { status, destination };
}
