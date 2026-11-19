/**
 * @file use-command-palette-shortcut.ts
 * @description Registers the global Cmd+K / Ctrl+K shortcut that toggles the palette.
 */
"use client";

import { useEffect } from "react";

/**
 * Listens for Cmd+K (macOS) or Ctrl+K (elsewhere) on the window.
 *
 * @param onToggle - Called each time the shortcut is pressed.
 * @sideEffects Adds a `keydown` listener while mounted and calls `preventDefault` on a match,
 * because browsers bind Ctrl+K to focusing their own search box. It also fires while a text
 * field has focus, which is the convention users expect from command palettes.
 */
export function useCommandPaletteShortcut(onToggle: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onToggle();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onToggle]);
}
