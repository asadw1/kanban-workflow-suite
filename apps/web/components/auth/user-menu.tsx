/**
 * @file user-menu.tsx
 * @description Header account menu: the user's avatar opens a menu showing who is signed in and
 * a "Sign out" action. Presentational: the container supplies the user and the callback.
 */
"use client";

import type { UserDto } from "shared-types";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/shared/components/user-avatar";

/** Props for {@link UserMenu}. */
export interface UserMenuProps {
  /** The signed-in user; absent while the profile loads or if it failed to load. */
  user?: UserDto;
  /** Called when "Sign out" is chosen. */
  onSignOut: () => void;
  /** True while sign-out is in flight; disables the action to avoid a double request. */
  isSigningOut: boolean;
}

/**
 * Renders the account menu.
 *
 * Sign-out stays available even when the profile has not loaded, so a failed `/auth/me` can
 * never trap the user in a session they want to leave.
 *
 * @param props - See {@link UserMenuProps}.
 * @returns The menu element.
 */
export function UserMenu({ user, onSignOut, isSigningOut }: UserMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Account menu">
          <UserAvatar name={user?.name ?? "Account"} imageUrl={user?.avatarUrl} size="sm" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        {user ? (
          <>
            <DropdownMenuLabel className="grid gap-0.5">
              <span>{user.name}</span>
              <span className="text-xs font-normal text-muted-foreground">{user.email}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem disabled={isSigningOut} onSelect={onSignOut}>
          {isSigningOut ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
