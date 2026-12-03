/**
 * @file command-palette-container.tsx
 * @description Container for the command palette: owns the open state (Zustand), the global
 * shortcut and the live, permission-filtered command list, and runs the chosen command.
 */
"use client";

import { useEffect } from "react";
import { CommandPalette } from "@/components/command-palette/command-palette";
import { useCommandPaletteShortcut } from "@/components/command-palette/use-command-palette-shortcut";
import { useCommands } from "@/shared/hooks/use-commands";
import { useRefreshStaleWorkspaces } from "@/shared/hooks/use-refresh-stale-workspaces";
import { useCommandPaletteStore } from "@/stores/command-palette-store";

/**
 * Renders the palette with live commands.
 *
 * @returns The palette dialog (closed until opened).
 * @throws Error outside `AppProviders`.
 * @sideEffects Closes the palette, then runs the chosen command (usually a navigation).
 */
export function CommandPaletteContainer() {
  const open = useCommandPaletteStore((state) => state.open);
  const setOpen = useCommandPaletteStore((state) => state.setOpen);
  const toggle = useCommandPaletteStore((state) => state.toggle);
  const commands = useCommands();

  const refreshStale = useRefreshStaleWorkspaces();

  useCommandPaletteShortcut(toggle);

  // Every way of opening the palette (shortcut, trigger button, store) flows through `open`,
  // so refreshing here covers them all; the command list updates in place when rows arrive.
  useEffect(() => {
    if (open) refreshStale();
  }, [open, refreshStale]);

  return (
    <CommandPalette
      open={open}
      onOpenChange={setOpen}
      commands={commands}
      onRun={(id) => {
        setOpen(false);
        commands.find((command) => command.id === id)?.run();
      }}
    />
  );
}
