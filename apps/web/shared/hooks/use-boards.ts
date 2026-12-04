/**
 * @file use-boards.ts
 * @description Hooks for reading boards (a workspace's paginated list and one board's bounded
 * view with columns and first cards) and for creating a board. All stay idle until the session
 * is authenticated. Authorization is enforced by the API; capability checks in the UI only hide
 * controls.
 */
"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import type {
  BoardDto,
  BoardViewDto,
  BoardViewQuery,
  CreateBoardRequest,
  Page,
  PaginationQuery,
} from "shared-types";
import { useIsSignedIn } from "@/shared/hooks/use-is-signed-in";
import { useServices } from "@/shared/hooks/use-services";
import type { ApiError } from "@/shared/services/api-error";
import { queryKeys } from "@/shared/services/query-keys";

/**
 * Lists a workspace's boards.
 *
 * @param workspaceId - Workspace id.
 * @param query - Cursor pagination parameters; part of the cache key.
 * @returns The query for one page, in display order. While another page loads, the previous one
 * stays in `data` and `isPlaceholderData` is true.
 * @throws Error outside `AppProviders`.
 */
export function useBoards(
  workspaceId: string,
  query: PaginationQuery,
): UseQueryResult<Page<BoardDto>, ApiError> {
  const { boards } = useServices();
  const signedIn = useIsSignedIn();
  return useQuery({
    queryKey: queryKeys.boards.list(workspaceId, query),
    queryFn: () => boards.list(workspaceId, query),
    enabled: signedIn,
    // Keeps the list (and keyboard focus) in place while paging, restricted to the same
    // workspace so one tenant's boards are never shown under another's page.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === workspaceId ? previous : undefined,
  });
}

/**
 * Loads a board with its columns and the first cards of each column.
 *
 * @param workspaceId - Workspace id.
 * @param boardId - Board id.
 * @param query - Page sizes and optional column cursor; part of the cache key.
 * @returns The query. Optimistic edits (see `use-board-mutations`) write into this cache.
 * @throws Error outside `AppProviders`.
 */
export function useBoardView(
  workspaceId: string,
  boardId: string,
  query: BoardViewQuery,
): UseQueryResult<BoardViewDto, ApiError> {
  const { boards } = useServices();
  const signedIn = useIsSignedIn();
  return useQuery({
    queryKey: queryKeys.boards.view(workspaceId, boardId, query),
    queryFn: () => boards.load(workspaceId, boardId, query),
    enabled: signedIn,
  });
}

/**
 * Creates a board at the end of the workspace's list.
 *
 * @param workspaceId - Workspace the board is created in.
 * @returns A mutation; `mutate({ title })`.
 * @throws Error outside `AppProviders`.
 * @sideEffects Refetches that workspace's board lists on success. Errors surface as `ApiError`
 * (for example 403 `FORBIDDEN`).
 */
export function useCreateBoard(
  workspaceId: string,
): UseMutationResult<BoardDto, ApiError, CreateBoardRequest> {
  const { boards } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateBoardRequest) => boards.create(workspaceId, input),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.boards.lists(workspaceId) }),
  });
}
