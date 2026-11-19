/**
 * @file workspace-overview-container.tsx
 * @description Container for the workspace landing page: reads the workspace the boundary
 * resolved and renders the presentational overview.
 */
"use client";

import { WorkspaceOverview } from "@/components/workspace/workspace-overview";
import { useCurrentWorkspace } from "@/shared/hooks/use-current-workspace";

/**
 * @returns The overview of the current workspace.
 * @throws Error outside `WorkspaceBoundary`.
 */
export function WorkspaceOverviewContainer() {
  return <WorkspaceOverview workspace={useCurrentWorkspace()} />;
}
