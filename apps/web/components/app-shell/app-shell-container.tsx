/**
 * @file app-shell-container.tsx
 * @description Composes the application frame with its live header parts (workspace switcher
 * and account menu). Kept apart from `AppShell` so the frame stays presentational.
 */
"use client";

import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell/app-shell";
import { UserMenuContainer } from "@/components/auth/user-menu-container";
import { WorkspaceSwitcherContainer } from "@/components/workspace/workspace-switcher-container";

/**
 * Renders the frame around a signed-in page.
 *
 * @param props.children - The page.
 * @returns The shell with live header controls.
 */
export function AppShellContainer({ children }: { children: ReactNode }) {
  return (
    <AppShell workspaceSwitcher={<WorkspaceSwitcherContainer />} userMenu={<UserMenuContainer />}>
      {children}
    </AppShell>
  );
}
