/**
 * @file column.service.ts
 * @description Column use cases: list, create, rename, move and delete, scoped to one board of
 * one workspace. Every operation resolves the caller role through the injected
 * {@link WorkspaceRoleGuard} first, then proves the board belongs to the workspace, and every
 * column lookup filters by both `boardId` and the board's `workspaceId`, so an id from another
 * tenant is indistinguishable from a missing one. Every mutation writes its `ActivityLog` row in
 * the same `$transaction` as the change.
 *
 * Ordering invariants: columns are ordered by `(position, id)` within a board; new columns are
 * appended with a Lexorank key after the current last column; a move writes only the moved
 * column's position (O(1)) after {@link OrderingService} validated and, on a collision,
 * corrected it. Viewing needs `boards.view`: a column is part of its board.
 */
import type { PrismaClient } from "database";
import {
  LexorankError,
  rankAfter,
  rankInitial,
  type Capability,
  type ColumnDto,
  type CreateColumnRequest,
  type MoveColumnRequest,
  type Page,
  type PaginationQuery,
  type RenameColumnRequest,
} from "shared-types";
import { AppError } from "@/errors/app-error";
import type { CapabilityPolicy } from "@/security/capability-policy";
import type { OrderingService } from "@/services/ordering/ordering.service";
import { toPage } from "@/services/page";
import type { WorkspaceRoleGuard } from "@/services/workspace-access.service";

/** Subset of Prisma the service needs. */
export type ColumnPrisma = Pick<PrismaClient, "board" | "column" | "$transaction">;

/** The slice of {@link OrderingService} the service depends on (Interface Segregation). */
export type ColumnOrdering = Pick<OrderingService, "resolve">;

/** Collaborators for {@link ColumnService}. */
export interface ColumnServiceDeps {
  prisma: ColumnPrisma;
  guard: WorkspaceRoleGuard;
  policy: CapabilityPolicy;
  ordering: ColumnOrdering;
}

/** Read access shared by the plain client and a transaction client. */
interface ColumnReader {
  board: Pick<PrismaClient["board"], "findFirst">;
  column: Pick<PrismaClient["column"], "findFirst">;
}

/**
 * Item id passed to the ordering service for a column that does not exist yet. No row has an
 * empty id, so the collision check excludes nothing, which is exactly right for an insert.
 */
const NEW_ITEM_ID = "";

/** A column row as stored. */
interface ColumnRow {
  id: string;
  boardId: string;
  title: string;
  position: string;
  updatedAt: Date;
}

/** Column use cases for one board at a time. */
export class ColumnService {
  /** @param deps - Injected client, RBAC guard, capability policy and ordering service. */
  constructor(private readonly deps: ColumnServiceDeps) {}

  /**
   * Lists the columns of a board in display order.
   *
   * @param userId - Authenticated caller.
   * @param workspaceId - Workspace the board must belong to.
   * @param boardId - Board whose columns are listed.
   * @param page - Validated pagination query.
   * @returns One page of columns ordered by `(position, id)`.
   * @throws AppError 404 `WORKSPACE_NOT_FOUND` for non-members, 404 `BOARD_NOT_FOUND`.
   */
  async list(
    userId: string,
    workspaceId: string,
    boardId: string,
    page: PaginationQuery,
  ): Promise<Page<ColumnDto>> {
    await this.requireCapability(userId, workspaceId, "boards.view");
    await this.requireBoard(this.deps.prisma, workspaceId, boardId);
    const rows = await this.deps.prisma.column.findMany({
      where: { boardId },
      // Ties are tolerated by design (concurrent moves), so the id makes the order total and
      // keeps cursor pages stable.
      orderBy: [{ position: "asc" }, { id: "asc" }],
      take: page.limit + 1,
      ...(page.cursor && { cursor: { id: page.cursor }, skip: 1 }),
    });
    return toPage(rows, page.limit, toColumnDto);
  }

  /**
   * Creates a column at the end of a board.
   *
   * @param userId - Authenticated caller; needs `columns.create`.
   * @param workspaceId - Workspace the board must belong to.
   * @param boardId - Board receiving the column.
   * @param input - Validated title.
   * @returns The new column.
   * @throws AppError 403, 404 `WORKSPACE_NOT_FOUND`, 404 `BOARD_NOT_FOUND`, 409
   * `POSITION_CONFLICT` when no rank fits after the last column.
   * @sideEffects Inserts the column and an audit row atomically; may schedule a rebalance.
   */
  async create(
    userId: string,
    workspaceId: string,
    boardId: string,
    input: CreateColumnRequest,
  ): Promise<ColumnDto> {
    await this.requireCapability(userId, workspaceId, "columns.create");
    await this.requireBoard(this.deps.prisma, workspaceId, boardId);

    const last = await this.deps.prisma.column.findFirst({
      where: { boardId },
      orderBy: [{ position: "desc" }, { id: "desc" }],
      select: { position: true },
    });
    const requested = this.nextRankAfter(last?.position ?? null);
    const { position } = await this.deps.ordering.resolve(
      { entity: "column", parentId: boardId },
      NEW_ITEM_ID,
      requested,
    );

    return this.deps.prisma.$transaction(async (tx) => {
      const column = await tx.column.create({ data: { boardId, title: input.title, position } });
      await tx.activityLog.create({
        data: {
          action: "column:create",
          entityType: "column",
          entityId: column.id,
          details: { boardId, title: column.title },
          actorId: userId,
          workspaceId,
        },
      });
      return toColumnDto(column);
    });
  }

  /**
   * Renames a column.
   *
   * @param userId - Authenticated caller; needs `columns.edit`.
   * @param workspaceId - Workspace the column must belong to.
   * @param boardId - Board the column must belong to.
   * @param columnId - Column to rename.
   * @param input - Validated new title plus the `updatedAt` the editor last saw.
   * @returns The updated column, whose new `updatedAt` is the next concurrency token.
   * @throws AppError 403, 404 `WORKSPACE_NOT_FOUND`, 404 `COLUMN_NOT_FOUND`, 409 `STALE_COLUMN`
   * when the column changed since the editor loaded it.
   * @sideEffects Updates the title and writes an audit row atomically.
   */
  async rename(
    userId: string,
    workspaceId: string,
    boardId: string,
    columnId: string,
    input: RenameColumnRequest,
  ): Promise<ColumnDto> {
    await this.requireCapability(userId, workspaceId, "columns.edit");
    return this.deps.prisma.$transaction(async (tx) => {
      const current = await this.findOwned(tx, workspaceId, boardId, columnId);
      // Compare-and-set in one statement: a concurrent writer (for example the same board open
      // in another tab) that commits first changes `updatedAt`, so this matches no row instead
      // of silently overwriting their change.
      const { count } = await tx.column.updateMany({
        where: { id: current.id, updatedAt: new Date(input.expectedUpdatedAt) },
        data: { title: input.title },
      });
      if (count === 0) {
        throw new AppError(
          409,
          "STALE_COLUMN",
          "This column was changed by someone else. Reload it and try again.",
          { currentUpdatedAt: current.updatedAt.toISOString() },
        );
      }
      const updated = await tx.column.findUniqueOrThrow({ where: { id: current.id } });
      await tx.activityLog.create({
        data: {
          action: "column:rename",
          entityType: "column",
          entityId: current.id,
          details: { boardId, from: current.title, to: updated.title },
          actorId: userId,
          workspaceId,
        },
      });
      return toColumnDto(updated);
    });
  }

  /**
   * Moves a column to the position the client computed between its new neighbours.
   *
   * @param userId - Authenticated caller; needs `columns.edit`.
   * @param workspaceId - Workspace the column must belong to.
   * @param boardId - Board the column must belong to.
   * @param columnId - Column being moved.
   * @param input - Validated requested rank; the only thing the client sends.
   * @returns The column as stored; clients adopt its `position`, which differs from the
   * request when the server resolved a collision.
   * @throws AppError 400 `INVALID_POSITION`, 403, 404 `WORKSPACE_NOT_FOUND`, 404
   * `COLUMN_NOT_FOUND`, 409 `POSITION_CONFLICT`.
   * @sideEffects Writes one row and an audit row atomically; may schedule a rebalance.
   */
  async move(
    userId: string,
    workspaceId: string,
    boardId: string,
    columnId: string,
    input: MoveColumnRequest,
  ): Promise<ColumnDto> {
    await this.requireCapability(userId, workspaceId, "columns.edit");
    // Ownership is checked before ordering so a foreign column id cannot probe a sibling list.
    const current = await this.findOwned(this.deps.prisma, workspaceId, boardId, columnId);
    const { position } = await this.deps.ordering.resolve(
      { entity: "column", parentId: boardId },
      current.id,
      input.position,
    );

    return this.deps.prisma.$transaction(async (tx) => {
      const updated = await tx.column.update({ where: { id: current.id }, data: { position } });
      await tx.activityLog.create({
        data: {
          action: "column:move",
          entityType: "column",
          entityId: current.id,
          details: { boardId, from: current.position, to: position },
          actorId: userId,
          workspaceId,
        },
      });
      return toColumnDto(updated);
    });
  }

  /**
   * Deletes a column; its cards go with it (database cascade).
   *
   * @param userId - Authenticated caller; needs `columns.delete`.
   * @param workspaceId - Workspace the column must belong to.
   * @param boardId - Board the column must belong to.
   * @param columnId - Column to delete.
   * @returns Nothing.
   * @throws AppError 403, 404 `WORKSPACE_NOT_FOUND`, 404 `COLUMN_NOT_FOUND`.
   * @sideEffects Deletes the column tree and writes an audit row atomically.
   */
  async remove(
    userId: string,
    workspaceId: string,
    boardId: string,
    columnId: string,
  ): Promise<void> {
    await this.requireCapability(userId, workspaceId, "columns.delete");
    await this.deps.prisma.$transaction(async (tx) => {
      const current = await this.findOwned(tx, workspaceId, boardId, columnId);
      await tx.column.delete({ where: { id: current.id } });
      await tx.activityLog.create({
        data: {
          action: "column:delete",
          entityType: "column",
          entityId: current.id,
          details: { boardId, title: current.title },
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
   * Proves the board belongs to the workspace.
   *
   * @throws AppError 404 `BOARD_NOT_FOUND` for a missing board or another tenant's board.
   */
  private async requireBoard(
    db: Pick<ColumnReader, "board">,
    workspaceId: string,
    boardId: string,
  ): Promise<void> {
    const board = await db.board.findFirst({
      where: { id: boardId, workspaceId },
      select: { id: true },
    });
    if (!board) throw new AppError(404, "BOARD_NOT_FOUND", "Board not found.");
  }

  /**
   * Loads a column only if it sits on the given board and that board is in the workspace.
   *
   * @throws AppError 404 `COLUMN_NOT_FOUND` otherwise.
   */
  private async findOwned(
    db: Pick<ColumnReader, "column">,
    workspaceId: string,
    boardId: string,
    columnId: string,
  ): Promise<ColumnRow> {
    // One query proves the whole chain column -> board -> workspace.
    const column = await db.column.findFirst({
      where: { id: columnId, boardId, board: { workspaceId } },
    });
    if (!column) throw new AppError(404, "COLUMN_NOT_FOUND", "Column not found.");
    return column;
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

/** Maps a stored column to its DTO. */
function toColumnDto(column: ColumnRow): ColumnDto {
  return {
    id: column.id,
    boardId: column.boardId,
    title: column.title,
    position: column.position,
    updatedAt: column.updatedAt.toISOString(),
  };
}
