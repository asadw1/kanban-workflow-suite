/**
 * @file use-board-mutations.ts
 * @description Mutations on an open board: creating columns and cards and moving them.
 * Moves are optimistic: the cached board view is edited at once, the request carries only the
 * moved item's new Lexorank rank, and any failure restores the exact snapshot taken before the
 * edit and then refetches, so the screen converges on server truth. On success the server's
 * stored item replaces the optimistic copy (its rank can differ when the server resolved a
 * collision). Mutations are never retried (see `create-query-client`), so a move cannot apply
 * twice.
 */
"use client";

import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type UseMutationResult,
} from "@tanstack/react-query";
import type {
  BoardViewDto,
  CardDto,
  ColumnDto,
  CreateCardRequest,
  CreateColumnRequest,
  MoveCardRequest,
  MoveColumnRequest,
} from "shared-types";
import { useServices } from "@/shared/hooks/use-services";
import type { ApiError } from "@/shared/services/api-error";
import {
  applyCardMove,
  applyColumnMove,
  upsertCard,
  upsertColumn,
} from "@/shared/services/board-view-cache";
import { queryKeys } from "@/shared/services/query-keys";

/** Variables of {@link useMoveCard}. */
export interface MoveCardVariables extends MoveCardRequest {
  cardId: string;
}

/** Variables of {@link useMoveColumn}. */
export interface MoveColumnVariables extends MoveColumnRequest {
  columnId: string;
}

/** Variables of {@link useCreateCard}. */
export interface CreateCardVariables {
  columnId: string;
  input: CreateCardRequest;
}

/** What `onMutate` returns: the cached views as they were before the optimistic edit. */
interface Snapshot {
  entries: [readonly unknown[], BoardViewDto | undefined][];
}

/**
 * Applies an edit to every cached view of one board (a board can be cached under several page
 * sizes) after cancelling in-flight loads, which would otherwise overwrite the edit.
 *
 * @returns The previous cache entries, for rollback.
 */
async function editViews(
  queryClient: QueryClient,
  workspaceId: string,
  boardId: string,
  edit: (view: BoardViewDto) => BoardViewDto,
): Promise<Snapshot> {
  const queryKey = queryKeys.boards.views(workspaceId, boardId);
  await queryClient.cancelQueries({ queryKey });
  const entries = queryClient.getQueriesData<BoardViewDto>({ queryKey });
  queryClient.setQueriesData<BoardViewDto>({ queryKey }, (view) => (view ? edit(view) : view));
  return { entries };
}

/** Restores the cache to a snapshot, then refetches so server truth wins. */
function rollback(
  queryClient: QueryClient,
  workspaceId: string,
  boardId: string,
  snapshot: Snapshot | undefined,
): void {
  for (const [key, data] of snapshot?.entries ?? []) queryClient.setQueryData(key, data);
  void queryClient.invalidateQueries({ queryKey: queryKeys.boards.views(workspaceId, boardId) });
}

/** Writes a server-confirmed edit into every cached view of the board. */
function adopt(
  queryClient: QueryClient,
  workspaceId: string,
  boardId: string,
  edit: (view: BoardViewDto) => BoardViewDto,
): void {
  queryClient.setQueriesData<BoardViewDto>(
    { queryKey: queryKeys.boards.views(workspaceId, boardId) },
    (view) => (view ? edit(view) : view),
  );
}

/**
 * Moves a card, possibly into another column, optimistically.
 *
 * @param workspaceId - Workspace id.
 * @param boardId - Board whose cached view is edited.
 * @returns A mutation; `mutate({ cardId, columnId, position })` where `position` is the rank the
 * caller computed between the new neighbours.
 * @throws Error outside `AppProviders`.
 * @sideEffects Edits the cached view immediately; on failure restores it and refetches. Errors
 * surface as `ApiError` (for example 409 `POSITION_CONFLICT`, 404 `COLUMN_NOT_FOUND`).
 */
export function useMoveCard(
  workspaceId: string,
  boardId: string,
): UseMutationResult<CardDto, ApiError, MoveCardVariables, Snapshot> {
  const { cards } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ cardId, ...input }: MoveCardVariables) => cards.move(workspaceId, cardId, input),
    onMutate: ({ cardId, columnId, position }) =>
      editViews(queryClient, workspaceId, boardId, (view) =>
        applyCardMove(view, cardId, columnId, position),
      ),
    onError: (_error, _variables, snapshot) =>
      rollback(queryClient, workspaceId, boardId, snapshot),
    onSuccess: (card) => adopt(queryClient, workspaceId, boardId, (view) => upsertCard(view, card)),
  });
}

/**
 * Moves a column optimistically.
 *
 * @param workspaceId - Workspace id.
 * @param boardId - Board the column belongs to.
 * @returns A mutation; `mutate({ columnId, position })`.
 * @throws Error outside `AppProviders`.
 * @sideEffects Edits the cached view immediately; on failure restores it and refetches. Errors
 * surface as `ApiError`.
 */
export function useMoveColumn(
  workspaceId: string,
  boardId: string,
): UseMutationResult<ColumnDto, ApiError, MoveColumnVariables, Snapshot> {
  const { columns } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ columnId, ...input }: MoveColumnVariables) =>
      columns.move(workspaceId, boardId, columnId, input),
    onMutate: ({ columnId, position }) =>
      editViews(queryClient, workspaceId, boardId, (view) =>
        applyColumnMove(view, columnId, position),
      ),
    onError: (_error, _variables, snapshot) =>
      rollback(queryClient, workspaceId, boardId, snapshot),
    onSuccess: (column) =>
      adopt(queryClient, workspaceId, boardId, (view) => upsertColumn(view, column)),
  });
}

/**
 * Adds a column at the end of the board.
 *
 * @param workspaceId - Workspace id.
 * @param boardId - Board receiving the column.
 * @returns A mutation; `mutate({ title })`.
 * @throws Error outside `AppProviders`.
 * @sideEffects Inserts the stored column into the cached views on success; not optimistic,
 * because the server chooses the rank.
 */
export function useCreateColumn(
  workspaceId: string,
  boardId: string,
): UseMutationResult<ColumnDto, ApiError, CreateColumnRequest> {
  const { columns } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateColumnRequest) => columns.create(workspaceId, boardId, input),
    onSuccess: (column) =>
      adopt(queryClient, workspaceId, boardId, (view) => upsertColumn(view, column)),
  });
}

/**
 * Adds a card at the end of a column.
 *
 * @param workspaceId - Workspace id.
 * @param boardId - Board the column belongs to.
 * @returns A mutation; `mutate({ columnId, input })`.
 * @throws Error outside `AppProviders`.
 * @sideEffects Inserts the stored card into the cached views on success; not optimistic,
 * because the server chooses the rank.
 */
export function useCreateCard(
  workspaceId: string,
  boardId: string,
): UseMutationResult<CardDto, ApiError, CreateCardVariables> {
  const { cards } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ columnId, input }: CreateCardVariables) =>
      cards.create({ workspaceId, boardId, columnId }, input),
    onSuccess: (card) => adopt(queryClient, workspaceId, boardId, (view) => upsertCard(view, card)),
  });
}
