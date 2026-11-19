/**
 * @file user-menu-container.tsx
 * @description Container for the header account menu: reads the current user and wires the
 * sign-out mutation. After sign-out the session ends, and `AuthGate` takes the user to sign-in.
 */
"use client";

import { UserMenu } from "@/components/auth/user-menu";
import { useCurrentUser } from "@/shared/hooks/use-current-user";
import { useLogout } from "@/shared/hooks/use-logout";

/**
 * Renders the account menu with live data.
 *
 * @returns The menu.
 * @throws Error outside `AppProviders`.
 */
export function UserMenuContainer() {
  const { data: user } = useCurrentUser();
  const logout = useLogout();
  return <UserMenu user={user} onSignOut={() => logout.mutate()} isSigningOut={logout.isPending} />;
}
