/**
 * @file page.tsx
 * @description `/{workspaceSlug}/boards` route. Thin by rule: the workspace layout supplies the
 * sign-in guard, the shell and the resolved workspace.
 */
import { BoardListContainer } from "@/components/kanban/board-list-container";

/**
 * Board list page.
 *
 * @returns The board list container.
 */
export default function BoardsPage() {
  return <BoardListContainer />;
}
