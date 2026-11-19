/**
 * @file page.tsx
 * @description `/workspaces/new` route. Thin by rule: the `(dashboard)` layout supplies the
 * sign-in guard and the shell; this file only renders the container.
 */
import { CreateWorkspaceContainer } from "@/components/workspace/create-workspace-container";

/** Document metadata for the page. */
export const metadata = { title: "Create workspace | Kanban Suite" };

/**
 * Create-workspace page.
 *
 * @returns The create-workspace container.
 */
export default function NewWorkspacePage() {
  return <CreateWorkspaceContainer />;
}
