/**
 * @file auth-gate.tsx
 * @description Client-side guard for protected screens. It renders its children only while the
 * session is authenticated; while the session is being restored it shows a loading state, and
 * when there is no session it redirects to `/login?next=<current path>`.
 *
 * This is a UX convenience, not a security boundary: the API authorises every request, so a
 * user who bypasses the gate still receives no data.
 */
"use client";

import { useEffect, type ReactNode } from "react";
import { LoadingState } from "@/shared/components/loading-state";
import { useNavigation } from "@/shared/hooks/use-navigation";
import { useSessionStatus } from "@/shared/hooks/use-session-status";
import { loginUrl } from "@/shared/services/routes";

/** Props for {@link AuthGate}. */
export interface AuthGateProps {
  /** The protected subtree. */
  children: ReactNode;
}

/**
 * Guards a subtree behind sign-in.
 *
 * @param props - See {@link AuthGateProps}.
 * @returns The children when authenticated, otherwise a loading state.
 * @throws Error outside `AppProviders`.
 * @sideEffects Calls `navigation.replace(loginUrl(pathname))` when the session is
 * unauthenticated, including after signing out here or in another tab. Only the pathname is
 * preserved as the return target; query strings are dropped.
 */
export function AuthGate({ children }: AuthGateProps) {
  const status = useSessionStatus();
  const navigation = useNavigation();

  useEffect(() => {
    if (status === "unauthenticated") navigation.replace(loginUrl(navigation.pathname));
  }, [status, navigation]);

  if (status !== "authenticated") {
    return (
      <main className="mx-auto max-w-md p-8">
        <LoadingState label="Checking your session" />
      </main>
    );
  }
  return <>{children}</>;
}
