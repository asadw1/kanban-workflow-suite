/**
 * @file command-palette-container.tsx
 * @description Container for the command palette: owns the open state (Zustand), the global
 * shortcut and the live, permission-filtered command list, and runs the chosen command.
 */
"use client";

import { CommandPalette } from "@/components/command-palette/command-palette";
import { useCommandPaletteShortcut } from "@/components/command-palette/use-command-palette-shortcut";
import { useCommands } from "@/shared/hooks/use-commands";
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

  useCommandPaletteShortcut(toggle);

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
