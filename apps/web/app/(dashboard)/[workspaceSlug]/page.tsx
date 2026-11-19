/**
 * @file page.tsx
 * @description `/{workspaceSlug}` route, the workspace landing page. Thin by rule: the layout
 * supplies the sign-in guard, the shell and the resolved workspace.
 */
import { WorkspaceOverviewContainer } from "@/components/workspace/workspace-overview-container";

/**
 * Workspace landing page.
 *
 * @returns The overview container.
 */
export default function WorkspacePage() {
  return <WorkspaceOverviewContainer />;
}
