/**
 * @file login-container.tsx
 * @description Container for the sign-in screen: wires the login mutation, the redirect after
 * sign-in and the loading state to the presentational {@link LoginForm}. All behaviour lives in
 * hooks; this file only connects them.
 */
"use client";

import { LoginForm } from "@/components/auth/login-form";
import { useRedirectWhenSignedIn } from "@/components/auth/use-redirect-when-signed-in";
import { LoadingState } from "@/shared/components/loading-state";
import { useLogin } from "@/shared/hooks/use-login";
import { registerUrl } from "@/shared/services/routes";

/** Props for {@link LoginContainer}. */
export interface LoginContainerProps {
  /** Untrusted `next` query parameter; validated before use. */
  next?: string;
}

/**
 * Renders the sign-in screen.
 *
 * @param props - See {@link LoginContainerProps}.
 * @returns A loading state while the session is restored or the redirect happens, otherwise the
 * sign-in form.
 * @throws Error outside `AppProviders`.
 */
export function LoginContainer({ next }: LoginContainerProps) {
  const { status, destination } = useRedirectWhenSignedIn(next);
  const login = useLogin();

  // While the refresh cookie is being checked, or the redirect is under way, show progress
  // instead of flashing a form the user is about to leave.
  if (status !== "unauthenticated") return <LoadingState label="Checking your session" />;

  return (
    <LoginForm
      onSubmit={(credentials) => login.mutate(credentials)}
      isSubmitting={login.isPending}
      // The server message is written for users (for example "Email or password is incorrect."
      // or "Too many requests. Try again in 30 seconds."), so it is shown as received.
      formError={login.error?.message}
      registerHref={registerUrl(destination)}
    />
  );
}
