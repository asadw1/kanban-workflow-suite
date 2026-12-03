/**
 * @file ordering.service.ts
 * @description Server-side authority on Lexorank positions. The client proposes the position of
 * the one item it moved; this service validates it, resolves collisions with a sibling by
 * re-ranking only the moved item (still an O(1) write), and schedules a background rebalance
 * when keys grow long or a gap is exhausted. It does no authorization: callers verify the
 * workspace role and that the scope belongs to the workspace before calling it.
 *
 * Consistency note: the collision check and the caller's write are not one atomic step, so two
 * simultaneous moves can still land on the same position. That is tolerated by design (database
 * design section 6): list queries order by `(position, id)` so ties are deterministic, and the
 * next rebalance of the scope rewrites distinct positions.
 */
import { LexorankError, needsRebalance, rankBetween, rankSchema } from "shared-types";
import { AppError } from "@/errors/app-error";
import type {
  OrderScope,
  OrderingLogger,
  RankStore,
  RebalanceScheduler,
} from "@/services/ordering/ordering.types";

/** Collaborators for {@link OrderingService}. */
export interface OrderingServiceDeps {
  store: RankStore;
  scheduler: RebalanceScheduler;
  logger: OrderingLogger;
}

/** The position to persist for a move. */
export interface ResolvedPosition {
  /** Position to write on the moved item. */
  position: string;
  /** True when the server changed the requested position; clients must adopt `position`. */
  corrected: boolean;
}

/** Validates proposed positions and keeps sibling lists healthy. */
export class OrderingService {
  /** @param deps - Injected store, scheduler and logger. */
  constructor(private readonly deps: OrderingServiceDeps) {}

  /**
   * Decides the position to store for a moved or newly created item.
   *
   * @param scope - The list the item belongs to after the move.
   * @param itemId - The item being placed (excluded from collision checks).
   * @param requested - Position the client computed with `rankBetween`.
   * @returns The position to persist and whether it differs from the request.
   * @throws AppError 400 `INVALID_POSITION` for a malformed rank; 409 `POSITION_CONFLICT` when
   * the gap is exhausted (a rebalance has been scheduled, so a retry will succeed).
   * @sideEffects May enqueue a rebalance job; an enqueue failure is logged, never thrown, so
   * a queue outage cannot block moves.
   */
  async resolve(scope: OrderScope, itemId: string, requested: string): Promise<ResolvedPosition> {
    if (!rankSchema.safeParse(requested).success) {
      throw new AppError(400, "INVALID_POSITION", "Position is not a valid rank.");
    }

    let position = requested;
    if (await this.deps.store.hasSiblingAt(scope, requested, itemId)) {
      position = await this.placeAfterCollision(scope, itemId, requested);
    }

    if (needsRebalance(position)) await this.scheduleRebalance(scope);
    return { position, corrected: position !== requested };
  }

  /**
   * Finds the nearest free spot just after the sibling a request collided with.
   *
   * @returns A position strictly between the colliding rank and the next sibling.
   * @throws AppError 409 `POSITION_CONFLICT` when no such rank exists.
   */
  private async placeAfterCollision(
    scope: OrderScope,
    itemId: string,
    requested: string,
  ): Promise<string> {
    const next = await this.deps.store.nextPositionAfter(scope, requested, itemId);
    try {
      return rankBetween(requested, next);
    } catch (error) {
      // Defensive: `rankBetween` only ever throws LexorankError, so this rethrow cannot be
      // reached today. It stops a future bug from being reported as a retryable conflict.
      /* v8 ignore next */
      if (!(error instanceof LexorankError)) throw error;
      // The gap is used up. Repair it in the background and ask the client to try again.
      await this.scheduleRebalance(scope);
      throw new AppError(
        409,
        "POSITION_CONFLICT",
        "The list is being reordered. Please try again in a moment.",
      );
    }
  }

  /** Enqueues a rebalance, downgrading failures to a warning (see {@link resolve}). */
  private async scheduleRebalance(scope: OrderScope): Promise<void> {
    try {
      await this.deps.scheduler.schedule(scope);
    } catch (error) {
      this.deps.logger.warn(
        { scope, error: error instanceof Error ? error.message : String(error) },
        "Could not schedule a rebalance.",
      );
    }
  }
}
