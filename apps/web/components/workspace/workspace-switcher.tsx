/**
 * @file workspace-switcher.tsx
 * @description Header dropdown for moving between workspaces and starting a new one.
 * Presentational: the container supplies the workspaces and the callbacks. The server decides
 * which workspaces appear and in what order; this component only lists them.
 */
"use client";

import { ChevronsUpDown } from "lucide-react";
import type { WorkspaceDto } from "shared-types";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** Props for {@link WorkspaceSwitcher}. */
export interface WorkspaceSwitcherProps {
  /** Workspaces to list, in server order. */
  workspaces: readonly WorkspaceDto[];
  /** Slug of the workspace being viewed, if any; it is marked as selected. */
  currentSlug?: string;
  /** True while the list is loading. */
  isLoading: boolean;
  /** Message to show when the list failed to load. */
  errorMessage?: string;
  /** Called with the chosen workspace's slug. */
  onSelect: (slug: string) => void;
  /** Called when "Create workspace" is chosen. */
  onCreate: () => void;
  /** Called when the user asks to retry a failed load. */
  onRetry: () => void;
  /** Called when the menu opens or closes, so the container can refresh a stale list. */
  onOpenChange?: (open: boolean) => void;
}

/**
 * Renders the switcher.
 *
 * @param props - See {@link WorkspaceSwitcherProps}.
 * @returns The dropdown element.
 */
export function WorkspaceSwitcher({
  workspaces,
  currentSlug,
  isLoading,
  errorMessage,
  onSelect,
  onCreate,
  onRetry,
  onOpenChange,
}: WorkspaceSwitcherProps) {
  const current = workspaces.find((workspace) => workspace.slug === currentSlug);

  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="max-w-56 justify-between">
          <span className="truncate">{current?.name ?? "Select workspace"}</span>
          <ChevronsUpDown aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
        {isLoading ? (
          <DropdownMenuItem disabled>Loading workspaces…</DropdownMenuItem>
        ) : errorMessage ? (
          <>
            <DropdownMenuItem disabled>{errorMessage}</DropdownMenuItem>
            <DropdownMenuItem onSelect={onRetry}>Try again</DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuRadioGroup value={currentSlug ?? ""} onValueChange={onSelect}>
            {workspaces.map((workspace) => (
              <DropdownMenuRadioItem key={workspace.id} value={workspace.slug}>
                {workspace.name}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onCreate}>Create workspace</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
