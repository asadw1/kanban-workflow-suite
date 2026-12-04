/**
 * @file column-api.ts
 * @description Typed client for columns, which live under a board:
 * `/workspaces/:workspaceId/boards/:boardId/columns`. Exposes list, create, rename, reorder and
 * delete. Responses are validated with the shared schemas and returned as the API sent them.
 */
import {
  ColumnDtoSchema,
  type ColumnDto,
  type CreateColumnRequest,
  type MoveColumnRequest,
  type Page,
  type PaginationQuery,
  type RenameColumnRequest,
} from "shared-types";
import { DataService } from "@/shared/services/data-service";
import type { HttpClient } from "@/shared/services/http-client.types";

/** Path parameters of the column collection. */
interface ColumnScope extends Record<string, string> {
  workspaceId: string;
  boardId: string;
}

/** Column endpoints. */
export class ColumnApi extends DataService<typeof ColumnDtoSchema, ColumnScope> {
  /** @param http - Authenticated client. */
  constructor(http: HttpClient) {
    super(http, {
      entitySchema: ColumnDtoSchema,
      collectionPath: ({ workspaceId, boardId }) =>
        `/workspaces/${encodeURIComponent(workspaceId)}/boards/${encodeURIComponent(boardId)}/columns`,
    });
  }

  /**
   * Lists the columns of a board in display order.
   *
   * @param workspaceId - Workspace id.
   * @param boardId - Board id.
   * @param query - Cursor pagination parameters.
   * @returns One page of columns.
   * @throws ApiError, for example 404 `BOARD_NOT_FOUND`.
   */
  list(workspaceId: string, boardId: string, query: PaginationQuery): Promise<Page<ColumnDto>> {
    return this.listPage({ workspaceId, boardId }, query);
  }

  /**
   * Creates a column at the end of a board.
   *
   * @param workspaceId - Workspace id.
   * @param boardId - Board id.
   * @param input - Validated title.
   * @returns The new column.
   * @throws ApiError, for example 403 `FORBIDDEN`, 409 `POSITION_CONFLICT`.
   */
  create(workspaceId: string, boardId: string, input: CreateColumnRequest): Promise<ColumnDto> {
    return this.createOne({ workspaceId, boardId }, input);
  }

  /**
   * Renames a column.
   *
   * @param workspaceId - Workspace id.
   * @param boardId - Board id.
   * @param columnId - Column id.
   * @param input - New title plus the `updatedAt` the editor last saw.
   * @returns The updated column.
   * @throws ApiError, for example 409 `STALE_COLUMN`.
   */
  rename(
    workspaceId: string,
    boardId: string,
    columnId: string,
    input: RenameColumnRequest,
  ): Promise<ColumnDto> {
    return this.updateOne({ workspaceId, boardId }, columnId, input);
  }

  /**
   * Moves a column to a rank the client computed between its new neighbours.
   *
   * @param workspaceId - Workspace id.
   * @param boardId - Board id.
   * @param columnId - Column id.
   * @param input - The single new rank; never an array index.
   * @returns The column as stored; its `position` can differ if the server resolved a collision.
   * @throws ApiError, for example 409 `POSITION_CONFLICT`.
   */
  move(
    workspaceId: string,
    boardId: string,
    columnId: string,
    input: MoveColumnRequest,
  ): Promise<ColumnDto> {
    return this.http.request(
      {
        method: "PUT",
        path: `/workspaces/${encodeURIComponent(workspaceId)}/boards/${encodeURIComponent(boardId)}/columns/${encodeURIComponent(columnId)}/position`,
        body: input,
      },
      ColumnDtoSchema,
    );
  }

  /**
   * Deletes a column and its cards.
   *
   * @param workspaceId - Workspace id.
   * @param boardId - Board id.
   * @param columnId - Column id.
   * @returns Resolves when the API confirms.
   * @throws ApiError, for example 403 `FORBIDDEN` (deleting needs the admin role).
   */
  remove(workspaceId: string, boardId: string, columnId: string): Promise<void> {
    return this.removeOne({ workspaceId, boardId }, columnId);
  }
}
