/**
 * @file board.service.ts
 * @description Board use cases: list, get, create, rename, move and delete, all scoped to one
 * workspace. Every operation resolves the caller role through the injected
 * {@link WorkspaceRoleGuard} first, every lookup of an existing board filters by `workspaceId`
 * (so a board id from another tenant is indistinguishable from a missing one), and every
 * mutation writes its `ActivityLog` row in the same `$transaction` as the change.
 *
 * Ordering invariants: boards are ordered by `(position, id)`; new boards are appended with a
 * Lexorank key after the current last board; a move writes only the moved board's position
 * (O(1)) after {@link OrderingService} validated and, on a collision, corrected it.
 */
import type { PrismaClient } from "database";
import {
  LexorankError,
  rankAfter,
  rankInitial,
  type BoardDto,
  type BoardViewDto,
  type BoardViewQuery,
  type CreateBoardRequest,
  type MoveBoardRequest,
  type Page,
  type PaginationQuery,
  type RenameBoardRequest,
} from "shared-types";
import { AppError } from "@/errors/app-error";
import type { CapabilityPolicy } from "@/security/capability-policy";
import type { OrderingService } from "@/services/ordering/ordering.service";
import { toBoardDto, toCardDto, toColumnDto, type BoardRow } from "@/services/mappers";
import { toPage } from "@/services/page";
import type { WorkspaceRoleGuard } from "@/services/workspace-access.service";

/** Subset of Prisma the service needs. */
export type BoardPrisma = Pick<PrismaClient, "board" | "column" | "$transaction">;

/** Read access shared by the plain client and a transaction client. */
interface BoardReader {
  board: Pick<PrismaClient["board"], "findFirst">;
}

/** The slice of {@link OrderingService} the service depends on (Interface Segregation). */
export type BoardOrdering = Pick<OrderingService, "resolve">;

/** Collaborators for {@link BoardService}. */
export interface BoardServiceDeps {
  prisma: BoardPrisma;
  guard: WorkspaceRoleGuard;
  policy: CapabilityPolicy;
  ordering: BoardOrdering;
}

/**
 * Item id passed to the ordering service for a board that does not exist yet. No row has an
 * empty id, so the collision check excludes nothing, which is exactly right for an insert.
 */
const NEW_ITEM_ID = "";

/** Board use cases for one workspace at a time. */
export class BoardService {
  /** @param deps - Injected client, RBAC guard, capability policy and ordering service. */
  constructor(private readonly deps: BoardServiceDeps) {}

  /**
   * Lists the boards of a workspace in display order.
   *
   * @param userId - Authenticated caller.
   * @param workspaceId - Target workspace.
   * @param page - Validated pagination query.
   * @returns One page of boards ordered by `(position, id)`.
   * @throws AppError 404 `WORKSPACE_NOT_FOUND` for non-members.
   */
  async list(userId: string, workspaceId: string, page: PaginationQuery): Promise<Page<BoardDto>> {
    await this.requireCapability(userId, workspaceId, "boards.view");
    const rows = await this.deps.prisma.board.findMany({
      where: { workspaceId },
      // Ties are tolerated by design (concurrent moves), so the id makes the order total and
      // keeps cursor pages stable.
      orderBy: [{ position: "asc" }, { id: "asc" }],
      take: page.limit + 1,
      ...(page.cursor && { cursor: { id: page.cursor }, skip: 1 }),
    });
    return toPage(rows, page.limit, toBoardDto);
  }

  /**
   * Resolves one board.
   *
   * @param userId - Authenticated caller.
   * @param workspaceId - Workspace the board must belong to.
   * @param boardId - Board to resolve.
   * @returns The board.
   * @throws AppError 404 `WORKSPACE_NOT_FOUND` for non-members, 404 `BOARD_NOT_FOUND` when the
   * board is missing or belongs to another workspace.
   */
  async get(userId: string, workspaceId: string, boardId: string): Promise<BoardDto> {
    await this.requireCapability(userId, workspaceId, "boards.view");
    return toBoardDto(await this.findOwned(this.deps.prisma, workspaceId, boardId));
  }

  /**
   * Loads a board screen in one call: the board, a page of its columns in display order, and the
   * first page of cards of each of those columns.
   *
   * Every level is bounded (`columnLimit`, `cardLimit`, both capped by the contract), so cost does
   * not grow with board size. A column with more cards than `cardLimit` reports a
   * `cards.nextCursor` that continues through the per-column cards endpoint. The reads are not
   * one snapshot: a change landing between them is picked up by the real-time layer, and the
   * client reconciles by `updatedAt`.
   *
   * @param userId - Authenticated caller.
   * @param workspaceId - Workspace the board must belong to.
   * @param boardId - Board to load.
   * @param query - Validated page sizes and the columns cursor.
   * @returns The board with its columns and their cards.
   * @throws AppError 404 `WORKSPACE_NOT_FOUND` for non-members, 404 `BOARD_NOT_FOUND`.
   */
  async load(
    userId: string,
    workspaceId: string,
    boardId: string,
    query: BoardViewQuery,
  ): Promise<BoardViewDto> {
    await this.requireCapability(userId, workspaceId, "boards.view");
    const board = await this.findOwned(this.deps.prisma, workspaceId, boardId);
    const rows = await this.deps.prisma.column.findMany({
      // Scoped by the board just proven to belong to the workspace.
      where: { boardId: board.id },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      take: query.columnLimit + 1,
      ...(query.columnCursor && { cursor: { id: query.columnCursor }, skip: 1 }),
      // `take` inside an include is applied per column, so one huge column cannot starve the rest.
      include: {
        cards: { orderBy: [{ position: "asc" }, { id: "asc" }], take: query.cardLimit + 1 },
      },
    });
    return {
      board: toBoardDto(board),
      columns: toPage(rows, query.columnLimit, (column) => ({
        ...toColumnDto(column),
        cards: toPage(column.cards, query.cardLimit, toCardDto),
      })),
    };
  }

  /**
   * Creates a board at the end of the workspace's list.
   *
   * @param userId - Authenticated caller; needs `boards.create`.
   * @param workspaceId - Target workspace.
   * @param input - Validated title.
   * @returns The new board.
   * @throws AppError 403 `FORBIDDEN`, 404 `WORKSPACE_NOT_FOUND`, 409 `POSITION_CONFLICT` when
   * no rank fits after the last board (a rebalance is already pending, so a retry succeeds).
   * @sideEffects Inserts the board and an audit row atomically; may schedule a rebalance.
   */
  async create(userId: string, workspaceId: string, input: CreateBoardRequest): Promise<BoardDto> {
    await this.requireCapability(userId, workspaceId, "boards.create");

    const last = await this.deps.prisma.board.findFirst({
      where: { workspaceId },
      orderBy: [{ position: "desc" }, { id: "desc" }],
      select: { position: true },
    });
    const requested = this.nextRankAfter(last?.position ?? null);
    const { position } = await this.deps.ordering.resolve(
      { entity: "board", parentId: workspaceId },
      NEW_ITEM_ID,
      requested,
    );

    return this.deps.prisma.$transaction(async (tx) => {
      const board = await tx.board.create({ data: { workspaceId, title: input.title, position } });
      await tx.activityLog.create({
        data: {
          action: "board:create",
          entityType: "board",
          entityId: board.id,
          details: { title: board.title },
          actorId: userId,
          workspaceId,
        },
      });
      return toBoardDto(board);
    });
  }

  /**
   * Renames a board.
   *
   * @param userId - Authenticated caller; needs `boards.edit`.
   * @param workspaceId - Workspace the board must belong to.
   * @param boardId - Board to rename.
   * @param input - Validated new title plus the `updatedAt` the editor last saw.
   * @returns The updated board, whose new `updatedAt` is the next concurrency token.
   * @throws AppError 403, 404 `WORKSPACE_NOT_FOUND`, 404 `BOARD_NOT_FOUND`, 409 `STALE_BOARD`
   * when the board changed since the editor loaded it.
   * @sideEffects Updates the title and writes an audit row atomically.
   */
  async rename(
    userId: string,
    workspaceId: string,
    boardId: string,
    input: RenameBoardRequest,
  ): Promise<BoardDto> {
    await this.requireCapability(userId, workspaceId, "boards.edit");
    return this.deps.prisma.$transaction(async (tx) => {
      const current = await this.findOwned(tx, workspaceId, boardId);
      // Compare-and-set in one statement: a concurrent writer (for example the same board open
      // in another tab) that commits first changes `updatedAt`, so this matches no row instead
      // of silently overwriting their change.
      const { count } = await tx.board.updateMany({
        where: { id: current.id, updatedAt: new Date(input.expectedUpdatedAt) },
        data: { title: input.title },
      });
      if (count === 0) {
        throw new AppError(
          409,
          "STALE_BOARD",
          "This board was changed by someone else. Reload it and try again.",
          { currentUpdatedAt: current.updatedAt.toISOString() },
        );
      }
      const updated = await tx.board.findUniqueOrThrow({ where: { id: current.id } });
      await tx.activityLog.create({
        data: {
          action: "board:rename",
          entityType: "board",
          entityId: current.id,
          details: { from: current.title, to: updated.title },
          actorId: userId,
          workspaceId,
        },
      });
      return toBoardDto(updated);
    });
  }

  /**
   * Moves a board to the position the client computed between its new neighbours.
   *
   * @param userId - Authenticated caller; needs `boards.edit`.
   * @param workspaceId - Workspace the board must belong to.
   * @param boardId - Board being moved.
   * @param input - Validated requested rank; the only thing the client sends.
   * @returns The board as stored; clients adopt its `position` (it differs from the request
   * when the server resolved a collision).
   * @throws AppError 400 `INVALID_POSITION`, 403, 404 `WORKSPACE_NOT_FOUND`, 404
   * `BOARD_NOT_FOUND`, 409 `POSITION_CONFLICT`.
   * @sideEffects Writes one row and an audit row atomically; may schedule a rebalance.
   */
  async move(
    userId: string,
    workspaceId: string,
    boardId: string,
    input: MoveBoardRequest,
  ): Promise<BoardDto> {
    await this.requireCapability(userId, workspaceId, "boards.edit");
    // Ownership is checked before ordering so a foreign board id cannot probe the sibling list.
    const current = await this.findOwned(this.deps.prisma, workspaceId, boardId);
    const { position } = await this.deps.ordering.resolve(
      { entity: "board", parentId: workspaceId },
      current.id,
      input.position,
    );

    return this.deps.prisma.$transaction(async (tx) => {
      const updated = await tx.board.update({ where: { id: current.id }, data: { position } });
      await tx.activityLog.create({
        data: {
          action: "board:move",
          entityType: "board",
          entityId: current.id,
          details: { from: current.position, to: position },
          actorId: userId,
          workspaceId,
        },
      });
      return toBoardDto(updated);
    });
  }

  /**
   * Deletes a board; its columns and cards go with it (database cascade).
   *
   * @param userId - Authenticated caller; needs `boards.delete`.
   * @param workspaceId - Workspace the board must belong to.
   * @param boardId - Board to delete.
   * @returns Nothing.
   * @throws AppError 403, 404 `WORKSPACE_NOT_FOUND`, 404 `BOARD_NOT_FOUND`.
   * @sideEffects Deletes the board tree and writes an audit row atomically.
   */
  async remove(userId: string, workspaceId: string, boardId: string): Promise<void> {
    await this.requireCapability(userId, workspaceId, "boards.delete");
    await this.deps.prisma.$transaction(async (tx) => {
      const current = await this.findOwned(tx, workspaceId, boardId);
      await tx.board.delete({ where: { id: current.id } });
      await tx.activityLog.create({
        data: {
          action: "board:delete",
          entityType: "board",
          entityId: current.id,
          details: { title: current.title },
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
    capability: "boards.view" | "boards.create" | "boards.edit" | "boards.delete",
  ): Promise<void> {
    await this.deps.guard.requireRole(
      userId,
      workspaceId,
      this.deps.policy.minimumRole(capability),
    );
  }

  /**
   * Loads a board only if it belongs to the workspace.
   *
   * @throws AppError 404 `BOARD_NOT_FOUND` for a missing board or another tenant's board.
   */
  private async findOwned(
    db: BoardReader,
    workspaceId: string,
    boardId: string,
  ): Promise<BoardRow> {
    const board = await db.board.findFirst({ where: { id: boardId, workspaceId } });
    if (!board) throw new AppError(404, "BOARD_NOT_FOUND", "Board not found.");
    return board;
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
