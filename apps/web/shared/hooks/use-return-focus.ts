/**
 * @file use-return-focus.ts
 * @description Returns keyboard focus to whatever opened a controlled dialog (WCAG 2.4.3). Radix
 * only restores focus to its own `DialogTrigger`; our dialogs are opened by state, so without
 * this, focus would fall back to the document body when they close.
 */
"use client";

import { useRef } from "react";

/** Handlers to spread onto a Radix `DialogContent`. */
export interface ReturnFocusHandlers {
  onOpenAutoFocus: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

/**
 * Remembers the focused element when a dialog opens and focuses it again when it closes.
 *
 * @returns The handlers for the dialog content.
 * @sideEffects Moves focus when the dialog closes.
 */
export function useReturnFocus(): ReturnFocusHandlers {
  const opener = useRef<HTMLElement | null>(null);
  return {
    // Fires before Radix moves focus into the dialog, so the opener is still the active element.
    onOpenAutoFocus: () => {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    },
    onCloseAutoFocus: (event) => {
      // Preventing the default stops Radix from focusing its (absent) trigger.
      event.preventDefault();
      opener.current?.focus();
    },
  };
}
