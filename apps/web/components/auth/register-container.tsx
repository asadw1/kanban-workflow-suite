/**
 * @file register-container.tsx
 * @description Container for the registration screen: wires the register mutation, the redirect
 * after sign-up and the loading state to the presentational {@link RegisterForm}.
 */
"use client";

import { RegisterForm } from "@/components/auth/register-form";
import { useRedirectWhenSignedIn } from "@/components/auth/use-redirect-when-signed-in";
import { LoadingState } from "@/shared/components/loading-state";
import { useRegister } from "@/shared/hooks/use-register";
import { loginUrl } from "@/shared/services/routes";

/** Props for {@link RegisterContainer}. */
export interface RegisterContainerProps {
  /** Untrusted `next` query parameter; validated before use. */
  next?: string;
}

/**
 * Renders the registration screen.
 *
 * @param props - See {@link RegisterContainerProps}.
 * @returns A loading state while the session is restored or the redirect happens, otherwise the
 * registration form.
 * @throws Error outside `AppProviders`.
 */
export function RegisterContainer({ next }: RegisterContainerProps) {
  const { status, destination } = useRedirectWhenSignedIn(next);
  const register = useRegister();

  if (status !== "unauthenticated") return <LoadingState label="Checking your session" />;

  return (
    <RegisterForm
      onSubmit={(details) => register.mutate(details)}
      isSubmitting={register.isPending}
      // Shown as received: for example "An account with this email already exists."
      formError={register.error?.message}
      loginHref={loginUrl(destination)}
    />
  );
}
