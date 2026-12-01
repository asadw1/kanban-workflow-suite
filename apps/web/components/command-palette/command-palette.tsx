/**
 * @file command-palette.tsx
 * @description Presentational command palette: a modal with a search box and grouped commands,
 * built on the shadcn `CommandDialog` (cmdk + Radix Dialog), which provides focus trapping,
 * Escape to close, arrow-key navigation and a live-filtered listbox. It receives the commands
 * and a callback; it knows nothing about routing, permissions or data.
 */
"use client";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { commandFilter } from "@/shared/utils/command-filter";

/** The part of a command the palette renders. */
export interface PaletteCommand {
  id: string;
  label: string;
  group: string;
  keywords?: readonly string[];
}

/** Props for {@link CommandPalette}. */
export interface CommandPaletteProps {
  /** Whether the dialog is visible. */
  open: boolean;
  /** Called with the next open state (Escape, overlay click, close button). */
  onOpenChange: (open: boolean) => void;
  /** Commands to list; already permission-filtered by the caller. */
  commands: readonly PaletteCommand[];
  /** Called with the id of the chosen command. */
  onRun: (id: string) => void;
}

/** Groups commands by heading, keeping the order in which headings first appear. */
function groupCommands(commands: readonly PaletteCommand[]): [string, PaletteCommand[]][] {
  const groups = new Map<string, PaletteCommand[]>();
  for (const command of commands) {
    const members = groups.get(command.group) ?? [];
    members.push(command);
    groups.set(command.group, members);
  }
  return [...groups];
}

/**
 * Renders the palette dialog.
 *
 * @param props - See {@link CommandPaletteProps}.
 * @returns The dialog element.
 */
export function CommandPalette({ open, onOpenChange, commands, onRun }: CommandPaletteProps) {
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Command palette"
      description="Search for a command, then press Enter to run it."
      label="Search commands"
      filter={commandFilter}
    >
      <CommandInput placeholder="Type a command or search…" />
      <CommandList>
        <CommandEmpty>No matching commands.</CommandEmpty>
        {groupCommands(commands).map(([heading, members]) => (
          <CommandGroup key={heading} heading={heading}>
            {members.map((command) => (
              <CommandItem
                key={command.id}
                // The id is the unique value; the label and keywords are what the search matches.
                value={command.id}
                keywords={[command.label, ...(command.keywords ?? [])]}
                onSelect={() => onRun(command.id)}
              >
                {command.label}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
