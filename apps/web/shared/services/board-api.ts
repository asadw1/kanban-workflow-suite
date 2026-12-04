/**
 * @file board-api.ts
 * @description Typed client for boards: list, get, create, rename, reorder, delete and the
 * bounded board view (a board with its columns and their first cards). Built on the generic
 * `DataService` with the workspace id as the collection scope. Responses are validated with the
 * shared schemas and returned exactly as the API sent them.
 */
import {
  BoardDtoSchema,
  BoardViewDtoSchema,
  type BoardDto,
  type BoardViewDto,
  type BoardViewQuery,
  type CreateBoardRequest,
  type MoveBoardRequest,
  type Page,
  type PaginationQuery,
  type RenameBoardRequest,
} from "shared-types";
import { DataService } from "@/shared/services/data-service";
import type { HttpClient } from "@/shared/services/http-client.types";

/** Boards live under a workspace: `/workspaces/:workspaceId/boards`. */
interface BoardScope extends Record<string, string> {
  workspaceId: string;
}

/** Board endpoints. */
export class BoardApi extends DataService<typeof BoardDtoSchema, BoardScope> {
  /** @param http - Authenticated client. */
  constructor(http: HttpClient) {
    super(http, {
      entitySchema: BoardDtoSchema,
      collectionPath: ({ workspaceId }) => `/workspaces/${encodeURIComponent(workspaceId)}/boards`,
    });
  }

  /**
   * Lists a workspace's boards in display order.
   *
   * @param workspaceId - Workspace id.
   * @param query - Cursor pagination parameters.
   * @returns One page of boards.
   * @throws ApiError, for example 404 `WORKSPACE_NOT_FOUND` for non-members.
   */
  list(workspaceId: string, query: PaginationQuery): Promise<Page<BoardDto>> {
    return this.listPage({ workspaceId }, query);
  }

  /**
   * Loads a board with its columns and the first cards of each column in one request.
   *
   * @param workspaceId - Workspace id.
   * @param boardId - Board id.
   * @param query - Page sizes and the optional column cursor.
   * @returns The board view; each column page carries its own `nextCursor`.
   * @throws ApiError, for example 404 `BOARD_NOT_FOUND`.
   */
  load(workspaceId: string, boardId: string, query: BoardViewQuery): Promise<BoardViewDto> {
    return this.http.request(
      {
        method: "GET",
        path: `/workspaces/${encodeURIComponent(workspaceId)}/boards/${encodeURIComponent(boardId)}/view`,
        query: {
          columnLimit: query.columnLimit,
          columnCursor: query.columnCursor,
          cardLimit: query.cardLimit,
        },
      },
      BoardViewDtoSchema,
    );
  }

  /**
   * Creates a board at the end of the list.
   *
   * @param workspaceId - Workspace id.
   * @param input - Validated title.
   * @returns The new board.
   * @throws ApiError, for example 403 `FORBIDDEN`.
   */
  create(workspaceId: string, input: CreateBoardRequest): Promise<BoardDto> {
    return this.createOne({ workspaceId }, input);
  }

  /**
   * Renames a board.
   *
   * @param workspaceId - Workspace id.
   * @param boardId - Board id.
   * @param input - New title plus the `updatedAt` the editor last saw.
   * @returns The updated board; its `updatedAt` is the next concurrency token.
   * @throws ApiError, for example 409 `STALE_BOARD` when someone else changed it first.
   */
  rename(workspaceId: string, boardId: string, input: RenameBoardRequest): Promise<BoardDto> {
    return this.updateOne({ workspaceId }, boardId, input);
  }

  /**
   * Moves a board to a rank the client computed between its new neighbours.
   *
   * @param workspaceId - Workspace id.
   * @param boardId - Board id.
   * @param input - The single new rank; never an array index.
   * @returns The board as stored; its `position` can differ if the server resolved a collision.
   * @throws ApiError, for example 409 `POSITION_CONFLICT`.
   */
  move(workspaceId: string, boardId: string, input: MoveBoardRequest): Promise<BoardDto> {
    return this.http.request(
      {
        method: "PUT",
        path: `/workspaces/${encodeURIComponent(workspaceId)}/boards/${encodeURIComponent(boardId)}/position`,
        body: input,
      },
      BoardDtoSchema,
    );
  }

  /**
   * Deletes a board and everything on it.
   *
   * @param workspaceId - Workspace id.
   * @param boardId - Board id.
   * @returns Resolves when the API confirms.
   * @throws ApiError, for example 403 `FORBIDDEN` (deleting needs the admin role).
   */
  remove(workspaceId: string, boardId: string): Promise<void> {
    return this.removeOne({ workspaceId }, boardId);
  }
}
