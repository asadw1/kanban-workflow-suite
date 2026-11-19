/**
 * @file app-shell-container.tsx
 * @description Composes the application frame with its live header parts (workspace switcher,
 * command palette trigger and account menu) and mounts the palette itself. Kept apart from `AppShell` so the frame stays presentational.
 */
"use client";

import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell/app-shell";
import { CommandPaletteContainer } from "@/components/command-palette/command-palette-container";
import { CommandPaletteTrigger } from "@/components/command-palette/command-palette-trigger";
import { UserMenuContainer } from "@/components/auth/user-menu-container";
import { WorkspaceSwitcherContainer } from "@/components/workspace/workspace-switcher-container";
import { useCommandPaletteStore } from "@/stores/command-palette-store";

/**
 * Renders the frame around a signed-in page.
 *
 * @param props.children - The page.
 * @returns The shell with live header controls.
 */
export function AppShellContainer({ children }: { children: ReactNode }) {
  const openPalette = useCommandPaletteStore((state) => state.setOpen);
  return (
    <AppShell
      workspaceSwitcher={<WorkspaceSwitcherContainer />}
      commandTrigger={<CommandPaletteTrigger onOpen={() => openPalette(true)} />}
      userMenu={<UserMenuContainer />}
    >
      {children}
      <CommandPaletteContainer />
    </AppShell>
  );
}
