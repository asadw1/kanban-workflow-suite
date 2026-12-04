/**
 * @file card-api.ts
 * @description Typed client for cards. Cards are listed and created under their column
 * (`/workspaces/:workspaceId/boards/:boardId/columns/:columnId/cards`) but read, edited, moved
 * and deleted by id under the workspace (`/workspaces/:workspaceId/cards/:cardId`), which is how
 * the API addresses them so a move can cross columns. Responses are validated with the shared
 * schemas and returned as the API sent them.
 */
import {
  CardDtoSchema,
  type CardDto,
  type CreateCardRequest,
  type MoveCardRequest,
  type Page,
  type PaginationQuery,
  type UpdateCardRequest,
} from "shared-types";
import { DataService } from "@/shared/services/data-service";
import type { HttpClient } from "@/shared/services/http-client.types";

/** Path parameters of the card collection of one column. */
interface CardScope extends Record<string, string> {
  workspaceId: string;
  boardId: string;
  columnId: string;
}

/** `/workspaces/:workspaceId/cards/:cardId`, with both ids URL-encoded. */
const itemPath = (workspaceId: string, cardId: string): string =>
  `/workspaces/${encodeURIComponent(workspaceId)}/cards/${encodeURIComponent(cardId)}`;

/** Card endpoints. */
export class CardApi extends DataService<typeof CardDtoSchema, CardScope> {
  /** @param http - Authenticated client. */
  constructor(http: HttpClient) {
    super(http, {
      entitySchema: CardDtoSchema,
      collectionPath: ({ workspaceId, boardId, columnId }) =>
        `/workspaces/${encodeURIComponent(workspaceId)}/boards/${encodeURIComponent(boardId)}/columns/${encodeURIComponent(columnId)}/cards`,
    });
  }

  /**
   * Lists the cards of one column in display order.
   *
   * @param scope - Workspace, board and column ids.
   * @param query - Cursor pagination parameters.
   * @returns One page of cards.
   * @throws ApiError, for example 404 `COLUMN_NOT_FOUND`.
   */
  list(scope: CardScope, query: PaginationQuery): Promise<Page<CardDto>> {
    return this.listPage(scope, query);
  }

  /**
   * Fetches one card.
   *
   * @param workspaceId - Workspace id.
   * @param cardId - Card id.
   * @returns The card.
   * @throws ApiError, for example 404 `CARD_NOT_FOUND`.
   */
  get(workspaceId: string, cardId: string): Promise<CardDto> {
    return this.http.request({ method: "GET", path: itemPath(workspaceId, cardId) }, CardDtoSchema);
  }

  /**
   * Creates a card at the end of a column.
   *
   * @param scope - Workspace, board and column ids.
   * @param input - Validated card fields.
   * @returns The new card.
   * @throws ApiError, for example 400 `INVALID_ASSIGNEE`, 403 `FORBIDDEN`.
   */
  create(scope: CardScope, input: CreateCardRequest): Promise<CardDto> {
    return this.createOne(scope, input);
  }

  /**
   * Edits a card's fields.
   *
   * @param workspaceId - Workspace id.
   * @param cardId - Card id.
   * @param input - Changed fields plus the `updatedAt` the editor last saw.
   * @returns The updated card; its `updatedAt` is the next concurrency token.
   * @throws ApiError, for example 409 `STALE_CARD` with `details.currentUpdatedAt`.
   */
  update(workspaceId: string, cardId: string, input: UpdateCardRequest): Promise<CardDto> {
    return this.http.request(
      { method: "PATCH", path: itemPath(workspaceId, cardId), body: input },
      CardDtoSchema,
    );
  }

  /**
   * Moves a card, possibly into another column of the same board.
   *
   * @param workspaceId - Workspace id.
   * @param cardId - Card id.
   * @param input - Target column and the single new rank; never an array index.
   * @returns The card as stored; its `position` can differ if the server resolved a collision.
   * @throws ApiError, for example 404 `COLUMN_NOT_FOUND`, 409 `POSITION_CONFLICT`.
   */
  move(workspaceId: string, cardId: string, input: MoveCardRequest): Promise<CardDto> {
    return this.http.request(
      { method: "PUT", path: `${itemPath(workspaceId, cardId)}/position`, body: input },
      CardDtoSchema,
    );
  }

  /**
   * Deletes a card.
   *
   * @param workspaceId - Workspace id.
   * @param cardId - Card id.
   * @returns Resolves when the API confirms.
   * @throws ApiError, for example 404 `CARD_NOT_FOUND`.
   */
  remove(workspaceId: string, cardId: string): Promise<void> {
    return this.http.send({ method: "DELETE", path: itemPath(workspaceId, cardId) });
  }
}
