/**
 * @file workspace-overview.tsx
 * @description Landing page of a workspace. Presentational: shows the workspace name, the
 * caller's role and the empty state until boards exist.
 */
import type { WorkspaceDto } from "shared-types";
import { EmptyState } from "@/shared/components/empty-state";
import { RoleBadge } from "@/shared/components/role-badge";

/** Props for {@link WorkspaceOverview}. */
export interface WorkspaceOverviewProps {
  /** The workspace, including the caller's role. */
  workspace: WorkspaceDto;
}

/**
 * Renders the workspace landing content.
 *
 * @param props - See {@link WorkspaceOverviewProps}.
 * @returns The overview element.
 */
export function WorkspaceOverview({ workspace }: WorkspaceOverviewProps) {
  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{workspace.name}</h1>
        <RoleBadge role={workspace.role} />
      </header>
      <EmptyState
        title="No boards yet"
        description="Boards you create in this workspace will appear here."
      />
    </div>
  );
}
