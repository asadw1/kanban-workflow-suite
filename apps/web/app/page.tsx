/**
 * @file page.tsx
 * @description The `/` route. Thin by rule: it guards the screen behind sign-in and renders the
 * redirect behaviour from `components/workspace`.
 */
import { AuthGate } from "@/components/auth/auth-gate";
import { HomeRedirect } from "@/components/workspace/home-redirect";

/**
 * Home page: signed-out visitors are sent to sign-in, signed-in users to a workspace.
 *
 * @returns The guarded redirect screen.
 */
export default function HomePage() {
  return (
    <AuthGate>
      <HomeRedirect />
    </AuthGate>
  );
}
