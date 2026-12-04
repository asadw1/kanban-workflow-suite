/**
 * @file card.service.ts
 * @description Card use cases: list, get, create, update, move and delete. Every operation
 * resolves the caller role through the injected {@link WorkspaceRoleGuard} first. A card is
 * reachable only through the chain card -> column -> board -> workspace, which each lookup proves
 * in one query, so an id from another tenant is indistinguishable from a missing one. Every
 * mutation writes its `ActivityLog` row in the same `$transaction` as the change.
 *
 * Invariants:
 * - Ordering: cards are ordered by `(position, id)` within a column; new cards are appended with
 *   a Lexorank key after the current last card; a move writes only the moved card (O(1)) after
 *   {@link OrderingService} validated and, on a collision, corrected the position.
 * - Concurrency: edits are optimistic. The client sends the `updatedAt` it last saw and the
 *   write is a compare-and-set on that value, so two editors cannot silently overwrite each
 *   other (409 `STALE_CARD`). Moves are last-write-wins on position only, but they do bump
 *   `updatedAt`, so an edit begun before a drag is refused and must be retried on fresh data.
 * - Assignees must be members of the card's workspace, so a card never points at an outsider.
 */
import type { PrismaClient } from "database";
import {
  LexorankError,
  rankAfter,
  rankInitial,
  type CardDto,
  type Capability,
  type CreateCardRequest,
  type MoveCardRequest,
  type Page,
  type PaginationQuery,
  type Priority,
  type UpdateCardRequest,
} from "shared-types";
import { AppError } from "@/errors/app-error";
import type { CapabilityPolicy } from "@/security/capability-policy";
import type { OrderingService } from "@/services/ordering/ordering.service";
import { toPage } from "@/services/page";
import type { WorkspaceRoleGuard } from "@/services/workspace-access.service";

/** Subset of Prisma the service needs. */
export type CardPrisma = Pick<PrismaClient, "column" | "card" | "workspaceMember" | "$transaction">;

/** The slice of {@link OrderingService} the service depends on (Interface Segregation). */
export type CardOrdering = Pick<OrderingService, "resolve">;

/** Collaborators for {@link CardService}. */
export interface CardServiceDeps {
  prisma: CardPrisma;
  guard: WorkspaceRoleGuard;
  policy: CapabilityPolicy;
  ordering: CardOrdering;
}

/**
 * Item id passed to the ordering service for a card that does not exist yet. No row has an
 * empty id, so the collision check excludes nothing, which is exactly right for an insert.
 */
const NEW_ITEM_ID = "";

/** A card row as stored. */
interface CardRow {
  id: string;
  columnId: string;
  title: string;
  description: string | null;
  position: string;
  priority: Priority;
  dueDate: Date | null;
  assigneeId: string | null;
  creatorId: string;
  updatedAt: Date;
}

/** A card row plus the board its column sits on, needed to validate moves. */
interface OwnedCard extends CardRow {
  column: { boardId: string };
}

/** Card use cases. */
export class CardService {
  /** @param deps - Injected client, RBAC guard, capability policy and ordering service. */
  constructor(private readonly deps: CardServiceDeps) {}

  /**
   * Lists the cards of a column in display order.
   *
   * @param userId - Authenticated caller.
   * @param workspaceId - Workspace the column must belong to.
   * @param boardId - Board the column must belong to.
   * @param columnId - Column whose cards are listed.
   * @param page - Validated pagination query.
   * @returns One page of cards ordered by `(position, id)`.
   * @throws AppError 404 `WORKSPACE_NOT_FOUND` for non-members, 404 `COLUMN_NOT_FOUND`.
   */
  async list(
    userId: string,
    workspaceId: string,
    boardId: string,
    columnId: string,
    page: PaginationQuery,
  ): Promise<Page<CardDto>> {
    await this.requireCapability(userId, workspaceId, "boards.view");
    await this.requireColumn(this.deps.prisma, workspaceId, boardId, columnId);
    const rows = await this.deps.prisma.card.findMany({
      where: { columnId },
      // Ties are tolerated by design (concurrent moves), so the id makes the order total and
      // keeps cursor pages stable.
      orderBy: [{ position: "asc" }, { id: "asc" }],
      take: page.limit + 1,
      ...(page.cursor && { cursor: { id: page.cursor }, skip: 1 }),
    });
    return toPage(rows, page.limit, toCardDto);
  }

  /**
   * Resolves one card.
   *
   * @param userId - Authenticated caller.
   * @param workspaceId - Workspace the card must belong to.
   * @param cardId - Card to resolve.
   * @returns The card.
   * @throws AppError 404 `WORKSPACE_NOT_FOUND` for non-members, 404 `CARD_NOT_FOUND`.
   */
  async get(userId: string, workspaceId: string, cardId: string): Promise<CardDto> {
    await this.requireCapability(userId, workspaceId, "boards.view");
    return toCardDto(await this.findOwned(this.deps.prisma, workspaceId, cardId));
  }

  /**
   * Creates a card at the end of a column.
   *
   * @param userId - Authenticated caller; needs `cards.create` and becomes the creator.
   * @param workspaceId - Workspace the column must belong to.
   * @param boardId - Board the column must belong to.
   * @param columnId - Column receiving the card.
   * @param input - Validated card fields.
   * @returns The new card.
   * @throws AppError 400 `INVALID_ASSIGNEE`, 403, 404 `WORKSPACE_NOT_FOUND`, 404
   * `COLUMN_NOT_FOUND`, 409 `POSITION_CONFLICT` when no rank fits after the last card.
   * @sideEffects Inserts the card and an audit row atomically; may schedule a rebalance.
   */
  async create(
    userId: string,
    workspaceId: string,
    boardId: string,
    columnId: string,
    input: CreateCardRequest,
  ): Promise<CardDto> {
    await this.requireCapability(userId, workspaceId, "cards.create");
    await this.requireColumn(this.deps.prisma, workspaceId, boardId, columnId);
    if (input.assigneeId) await this.requireAssignee(workspaceId, input.assigneeId);

    const last = await this.deps.prisma.card.findFirst({
      where: { columnId },
      orderBy: [{ position: "desc" }, { id: "desc" }],
      select: { position: true },
    });
    const requested = this.nextRankAfter(last?.position ?? null);
    const { position } = await this.deps.ordering.resolve(
      { entity: "card", parentId: columnId },
      NEW_ITEM_ID,
      requested,
    );

    return this.deps.prisma.$transaction(async (tx) => {
      const card = await tx.card.create({
        data: {
          columnId,
          creatorId: userId,
          position,
          title: input.title,
          description: input.description ?? null,
          ...(input.priority && { priority: input.priority }),
          dueDate: input.dueDate ? new Date(input.dueDate) : null,
          assigneeId: input.assigneeId ?? null,
        },
      });
      await tx.activityLog.create({
        data: {
          action: "card:create",
          entityType: "card",
          entityId: card.id,
          details: { columnId, title: card.title },
          actorId: userId,
          workspaceId,
        },
      });
      return toCardDto(card);
    });
  }

  /**
   * Edits a card, refusing the write when the editor's copy is stale.
   *
   * @param userId - Authenticated caller; needs `cards.edit`.
   * @param workspaceId - Workspace the card must belong to.
   * @param cardId - Card to edit.
   * @param input - Validated changes plus the `updatedAt` the editor last saw.
   * @returns The updated card, whose new `updatedAt` is the next concurrency token.
   * @throws AppError 400 `INVALID_ASSIGNEE`, 403, 404 `WORKSPACE_NOT_FOUND`, 404
   * `CARD_NOT_FOUND`, 409 `STALE_CARD` when the card changed since the editor loaded it.
   * @sideEffects Updates the card and writes an audit row atomically.
   */
  async update(
    userId: string,
    workspaceId: string,
    cardId: string,
    input: UpdateCardRequest,
  ): Promise<CardDto> {
    await this.requireCapability(userId, workspaceId, "cards.edit");
    if (input.assigneeId) await this.requireAssignee(workspaceId, input.assigneeId);

    const { expectedUpdatedAt, ...fields } = input;
    const data = toUpdateData(fields);

    return this.deps.prisma.$transaction(async (tx) => {
      const current = await this.findOwned(tx, workspaceId, cardId);
      // Compare-and-set in one statement: a concurrent writer that commits first changes
      // `updatedAt`, so this matches no row instead of overwriting their change.
      const { count } = await tx.card.updateMany({
        where: { id: current.id, updatedAt: new Date(expectedUpdatedAt) },
        data,
      });
      if (count === 0) {
        throw new AppError(
          409,
          "STALE_CARD",
          "This card was changed by someone else. Reload it and try again.",
          { currentUpdatedAt: current.updatedAt.toISOString() },
        );
      }
      const updated = await tx.card.findUniqueOrThrow({ where: { id: current.id } });
      await tx.activityLog.create({
        data: {
          action: "card:update",
          entityType: "card",
          entityId: current.id,
          details: { changed: Object.keys(data) },
          actorId: userId,
          workspaceId,
        },
      });
      return toCardDto(updated);
    });
  }

  /**
   * Moves a card to the position the client computed, in the same or another column of the
   * same board.
   *
   * @param userId - Authenticated caller; needs `cards.edit`.
   * @param workspaceId - Workspace the card must belong to.
   * @param cardId - Card being moved.
   * @param input - Target column and the requested rank; the only things the client sends.
   * @returns The card as stored; clients adopt its `position`, which differs from the request
   * when the server resolved a collision.
   * @throws AppError 400 `INVALID_POSITION`, 403, 404 `WORKSPACE_NOT_FOUND`, 404
   * `CARD_NOT_FOUND`, 404 `COLUMN_NOT_FOUND` for a target outside the card's board, 409
   * `POSITION_CONFLICT`.
   * @sideEffects Writes one row and an audit row atomically; may schedule a rebalance.
   */
  async move(
    userId: string,
    workspaceId: string,
    cardId: string,
    input: MoveCardRequest,
  ): Promise<CardDto> {
    await this.requireCapability(userId, workspaceId, "cards.edit");
    // Ownership is checked before ordering so a foreign card id cannot probe a sibling list.
    const current = await this.findOwned(this.deps.prisma, workspaceId, cardId);
    // The card's board is already proven to be in the workspace, so requiring the target to be
    // on that same board is enough to keep a move from leaving the tenant.
    await this.requireColumn(this.deps.prisma, workspaceId, current.column.boardId, input.columnId);
    const { position } = await this.deps.ordering.resolve(
      { entity: "card", parentId: input.columnId },
      current.id,
      input.position,
    );

    return this.deps.prisma.$transaction(async (tx) => {
      const updated = await tx.card.update({
        where: { id: current.id },
        data: { columnId: input.columnId, position },
      });
      await tx.activityLog.create({
        data: {
          action: "card:move",
          entityType: "card",
          entityId: current.id,
          details: {
            fromColumnId: current.columnId,
            toColumnId: input.columnId,
            from: current.position,
            to: position,
          },
          actorId: userId,
          workspaceId,
        },
      });
      return toCardDto(updated);
    });
  }

  /**
   * Deletes a card.
   *
   * @param userId - Authenticated caller; needs `cards.delete`.
   * @param workspaceId - Workspace the card must belong to.
   * @param cardId - Card to delete.
   * @returns Nothing.
   * @throws AppError 403, 404 `WORKSPACE_NOT_FOUND`, 404 `CARD_NOT_FOUND`.
   * @sideEffects Deletes the card (and its dependents by cascade) and writes an audit row
   * atomically.
   */
  async remove(userId: string, workspaceId: string, cardId: string): Promise<void> {
    await this.requireCapability(userId, workspaceId, "cards.delete");
    await this.deps.prisma.$transaction(async (tx) => {
      const current = await this.findOwned(tx, workspaceId, cardId);
      await tx.card.delete({ where: { id: current.id } });
      await tx.activityLog.create({
        data: {
          action: "card:delete",
          entityType: "card",
          entityId: current.id,
          details: { columnId: current.columnId, title: current.title },
          actorId: userId,
          workspaceId,
        },
      });
    });
  }

  /** Resolves the caller role and enforces the capability's minimum role. */
  private async requireCapability(
    userId: string,
    workspaceId: string,
    capability: Capability,
  ): Promise<void> {
    await this.deps.guard.requireRole(
      userId,
      workspaceId,
      this.deps.policy.minimumRole(capability),
    );
  }

  /**
   * Proves the column sits on the board and the board is in the workspace.
   *
   * @throws AppError 404 `COLUMN_NOT_FOUND` otherwise.
   */
  private async requireColumn(
    db: Pick<CardPrisma, "column">,
    workspaceId: string,
    boardId: string,
    columnId: string,
  ): Promise<void> {
    // One query proves the whole chain column -> board -> workspace.
    const column = await db.column.findFirst({
      where: { id: columnId, boardId, board: { workspaceId } },
      select: { id: true },
    });
    if (!column) throw new AppError(404, "COLUMN_NOT_FOUND", "Column not found.");
  }

  /**
   * Loads a card only if it belongs to the workspace.
   *
   * @throws AppError 404 `CARD_NOT_FOUND` for a missing card or another tenant's card.
   */
  private async findOwned(
    db: Pick<CardPrisma, "card">,
    workspaceId: string,
    cardId: string,
  ): Promise<OwnedCard> {
    const card = await db.card.findFirst({
      where: { id: cardId, column: { board: { workspaceId } } },
      include: { column: { select: { boardId: true } } },
    });
    if (!card) throw new AppError(404, "CARD_NOT_FOUND", "Card not found.");
    return card;
  }

  /**
   * Ensures an assignee belongs to the workspace.
   *
   * @throws AppError 400 `INVALID_ASSIGNEE` when the user is not a member.
   */
  private async requireAssignee(workspaceId: string, assigneeId: string): Promise<void> {
    const member = await this.deps.prisma.workspaceMember.findUnique({
      where: { userId_workspaceId: { userId: assigneeId, workspaceId } },
      select: { id: true },
    });
    if (!member) {
      throw new AppError(
        400,
        "INVALID_ASSIGNEE",
        "The assignee must be a member of this workspace.",
      );
    }
  }

  /**
   * Rank for the end of the list.
   *
   * @throws AppError 409 `POSITION_CONFLICT` when the last rank is too long to extend.
   */
  private nextRankAfter(last: string | null): string {
    try {
      return last === null ? rankInitial() : rankAfter(last);
    } catch (error) {
      // Defensive: `rankAfter` only throws LexorankError; anything else is a real bug.
      /* v8 ignore next */
      if (!(error instanceof LexorankError)) throw error;
      throw new AppError(
        409,
        "POSITION_CONFLICT",
        "The list is being reordered. Please try again in a moment.",
      );
    }
  }
}

/** Columns an edit may change, with the request value converted for storage. */
interface UpdateData {
  title?: string;
  description?: string | null;
  priority?: Priority;
  dueDate?: Date | null;
  assigneeId?: string | null;
}

/**
 * Converts the changed request fields to storage values, leaving absent fields out so they are
 * not touched (`undefined` means "unchanged", `null` means "clear").
 */
function toUpdateData(fields: Omit<UpdateCardRequest, "expectedUpdatedAt">): UpdateData {
  const data: UpdateData = {};
  if (fields.title !== undefined) data.title = fields.title;
  if (fields.description !== undefined) data.description = fields.description;
  if (fields.priority !== undefined) data.priority = fields.priority;
  if (fields.dueDate !== undefined) {
    data.dueDate = fields.dueDate === null ? null : new Date(fields.dueDate);
  }
  if (fields.assigneeId !== undefined) data.assigneeId = fields.assigneeId;
  return data;
}

/** Maps a stored card to its DTO. */
function toCardDto(card: CardRow): CardDto {
  return {
    id: card.id,
    columnId: card.columnId,
    title: card.title,
    description: card.description,
    position: card.position,
    priority: card.priority,
    dueDate: card.dueDate ? card.dueDate.toISOString() : null,
    assigneeId: card.assigneeId,
    creatorId: card.creatorId,
    updatedAt: card.updatedAt.toISOString(),
  };
}
