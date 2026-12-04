/**
 * @file board-list-view.tsx
 * @description Layout of a workspace's board list: heading, create button, the boards as
 * links or the loading, empty and error state, and cursor paging. Presentational: it receives
 * the boards exactly as the API sent them, already in display order.
 */
"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { BoardDto } from "shared-types";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/shared/components/empty-state";
import { ErrorState, type DisplayableError } from "@/shared/components/error-state";
import { LoadingState } from "@/shared/components/loading-state";

/** Props for {@link BoardListView}. */
export interface BoardListViewProps {
  /** The current page of boards; undefined until the first answer arrives. */
  boards?: readonly BoardDto[];
  /** Failure to load the list. */
  loadError?: DisplayableError | null;
  /** Retries loading the list. */
  onRetry: () => void;
  /** Builds the link to a board; supplied by the container so the view knows no routes. */
  hrefFor: (board: BoardDto) => string;
  /** Opens the create dialog; omit to hide the button (the caller may not create boards). */
  onCreate?: () => void;
  /** Goes to the previous page; omit on the first page. */
  onPreviousPage?: () => void;
  /** Goes to the next page; omit on the last page. */
  onNextPage?: () => void;
  /** True while another page is loading and the old one is still shown. */
  isChangingPage: boolean;
}

/**
 * Renders the board list screen.
 *
 * @param props - See {@link BoardListViewProps}.
 * @returns The page content.
 */
export function BoardListView({
  boards,
  loadError,
  onRetry,
  hrefFor,
  onCreate,
  onPreviousPage,
  onNextPage,
  isChangingPage,
}: BoardListViewProps) {
  let content: ReactNode;
  if (boards && boards.length > 0) {
    content = (
      <ul aria-label="Boards" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {boards.map((board) => (
          <li key={board.id}>
            <Link
              href={hrefFor(board)}
              className="block min-h-11 rounded-lg border bg-card p-4 font-medium text-card-foreground hover:bg-accent"
            >
              {board.title}
            </Link>
          </li>
        ))}
      </ul>
    );
  } else if (boards) {
    content = (
      <EmptyState
        title="No boards yet"
        description={
          onCreate
            ? "Create the first board to start organising work."
            : "Boards created in this workspace will appear here."
        }
      />
    );
  } else if (loadError) {
    content = <ErrorState error={loadError} title="Could not load boards" onRetry={onRetry} />;
  } else {
    content = <LoadingState label="Loading boards" />;
  }

  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Boards</h1>
        {onCreate ? <Button onClick={onCreate}>New board</Button> : null}
      </header>
      {content}
      {onPreviousPage || onNextPage ? (
        <nav aria-label="Board pages" className="flex justify-end gap-2">
          <Button
            variant="outline"
            disabled={!onPreviousPage || isChangingPage}
            onClick={onPreviousPage}
          >
            Previous
          </Button>
          <Button variant="outline" disabled={!onNextPage || isChangingPage} onClick={onNextPage}>
            Next
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
