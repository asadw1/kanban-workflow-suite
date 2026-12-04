/**
 * @file board-list-container.tsx
 * @description Container for the board list page. It reads the current workspace, shows the
 * create control only when the server-reported capabilities allow it, runs the list and create
 * requests and keeps the paging position and dialog state.
 */
"use client";

import { useState } from "react";
import { DEFAULT_PAGE_SIZE, type WorkspaceDto } from "shared-types";
import { BoardListView } from "@/components/kanban/board-list-view";
import { CreateBoardDialog } from "@/components/kanban/create-board-dialog";
import { EmptyState } from "@/shared/components/empty-state";
import { useBoards, useCreateBoard } from "@/shared/hooks/use-boards";
import { useCurrentWorkspace } from "@/shared/hooks/use-current-workspace";
import { useNotifier } from "@/shared/hooks/use-notifier";
import { routes } from "@/shared/services/routes";

/**
 * Renders the board list of the current workspace.
 *
 * @returns The screen, or a notice when the caller may not view boards.
 * @throws Error outside `AppProviders` or `WorkspaceBoundary`.
 * @sideEffects Creating a board calls the API and shows a toast on success.
 */
export function BoardListContainer() {
  const workspace = useCurrentWorkspace();

  if (!workspace.capabilities.includes("boards.view")) {
    return (
      <EmptyState
        title="Boards are not available"
        description="You do not have permission to see the boards of this workspace."
      />
    );
  }
  // Keyed so paging and dialog state never carry over to another workspace.
  return <BoardListScreen key={workspace.id} workspace={workspace} />;
}

/** The screen for one workspace the caller may view. */
function BoardListScreen({ workspace }: { workspace: WorkspaceDto }) {
  const notifier = useNotifier();
  // Cursor of every page visited after the first; the API only pages forwards.
  const [cursors, setCursors] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const list = useBoards(workspace.id, {
    limit: DEFAULT_PAGE_SIZE,
    cursor: cursors[cursors.length - 1],
  });
  const create = useCreateBoard(workspace.id);
  const nextCursor = list.data?.nextCursor;

  /** Closing discards the last failure so a reopened dialog starts clean. */
  const setCreateOpen = (open: boolean) => {
    setCreating(open);
    if (!open) create.reset();
  };

  return (
    <>
      <BoardListView
        boards={list.data?.items}
        loadError={list.error}
        onRetry={() => void list.refetch()}
        hrefFor={(board) => routes.board(workspace.slug, board.id)}
        onCreate={
          workspace.capabilities.includes("boards.create") ? () => setCreateOpen(true) : undefined
        }
        onPreviousPage={cursors.length > 0 ? () => setCursors(cursors.slice(0, -1)) : undefined}
        onNextPage={nextCursor ? () => setCursors([...cursors, nextCursor]) : undefined}
        isChangingPage={list.isPlaceholderData}
      />
      {workspace.capabilities.includes("boards.create") ? (
        <CreateBoardDialog
          open={creating}
          onOpenChange={setCreateOpen}
          onSubmit={(values) =>
            create.mutate(values, {
              onSuccess: (board) => {
                setCreateOpen(false);
                notifier.success(`Board "${board.title}" was created.`);
              },
            })
          }
          isSubmitting={create.isPending}
          formError={create.error?.message}
        />
      ) : null}
    </>
  );
}
