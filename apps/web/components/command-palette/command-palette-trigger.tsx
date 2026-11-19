/**
 * @file command-palette-trigger.tsx
 * @description Header button that opens the command palette. It gives mouse, touch and
 * screen-reader users the same entry point the keyboard shortcut gives everyone else.
 * Presentational: it only reports the click.
 */
"use client";

import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Props for {@link CommandPaletteTrigger}. */
export interface CommandPaletteTriggerProps {
  /** Called when the button is activated. */
  onOpen: () => void;
}

/**
 * Renders the trigger.
 *
 * @param props - See {@link CommandPaletteTriggerProps}.
 * @returns The button element.
 */
export function CommandPaletteTrigger({ onOpen }: CommandPaletteTriggerProps) {
  return (
    <Button
      variant="outline"
      onClick={onOpen}
      // Announces the shortcut to assistive technology; both modifiers are accepted.
      aria-keyshortcuts="Control+K Meta+K"
      className="text-muted-foreground"
    >
      <Search aria-hidden="true" />
      <span>Search commands</span>
      <kbd
        aria-hidden="true"
        className="hidden rounded border border-border px-1.5 py-0.5 font-sans text-xs md:inline"
      >
        Ctrl K
      </kbd>
    </Button>
  );
}
