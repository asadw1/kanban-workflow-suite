/**
 * @file use-current-workspace.ts
 * @description React context and hook exposing the workspace named in the URL, including the
 * caller's role in it. The workspace boundary resolves it once from the API and provides it, so
 * every page below reads the same server-supplied object and never re-derives it.
 */
"use client";

import { createContext, useContext } from "react";
import type { WorkspaceDto } from "shared-types";

/** Context holding the resolved workspace; provided by `WorkspaceBoundary`. */
export const CurrentWorkspaceContext = createContext<WorkspaceDto | null>(null);

/**
 * Reads the workspace of the current route.
 *
 * @returns The workspace, with the caller's `role`.
 * @throws Error when used outside a workspace route, which is a programming mistake.
 */
export function useCurrentWorkspace(): WorkspaceDto {
  const workspace = useContext(CurrentWorkspaceContext);
  if (!workspace) throw new Error("useCurrentWorkspace must be used inside <WorkspaceBoundary>.");
  return workspace;
}
