/**
 * @file ordering.types.ts
 * @description Contracts of the ordering module. The services depend only on these ports, so
 * the Prisma store, the BullMQ scheduler and the logger can each be swapped or faked
 * (Dependency Inversion) and the ordering rules stay testable without a database or Redis.
 */
import { z } from "zod";

/** The three Lexorank-ordered entities. Each is ordered within exactly one parent. */
export const orderedEntitySchema = z.enum(["board", "column", "card"]);

/** Entity kind whose children are ordered. */
export type OrderedEntity = z.infer<typeof orderedEntitySchema>;

/**
 * Identifies one ordered list: the children of a parent. A board's parent is a workspace, a
 * column's is a board and a card's is a column. Doubles as the rebalance job payload, so it is
 * a Zod schema and a worker re-validates what it dequeues.
 */
export const orderScopeSchema = z.object({
  entity: orderedEntitySchema,
  parentId: z.string().min(1),
});

/** See {@link orderScopeSchema}. */
export type OrderScope = z.infer<typeof orderScopeSchema>;

/** Persistence port for sibling positions. All reads and writes stay inside one scope. */
export interface RankStore {
  /**
   * @param scope - The list to look in.
   * @param position - Exact position to look for.
   * @param excludeId - Item being moved, which must not collide with itself.
   * @returns True when another sibling already holds exactly this position.
   */
  hasSiblingAt(scope: OrderScope, position: string, excludeId: string): Promise<boolean>;

  /**
   * @param scope - The list to look in.
   * @param position - Lower bound, exclusive.
   * @param excludeId - Item being moved, which is ignored.
   * @returns The smallest sibling position above `position`, or null when there is none.
   */
  nextPositionAfter(scope: OrderScope, position: string, excludeId: string): Promise<string | null>;

  /**
   * Rewrites every child of the scope with evenly spread positions, preserving current order.
   * Implementations must do this atomically and lock the rows, so a concurrent move cannot be
   * lost or interleaved; ties are broken by id so the result is deterministic.
   *
   * @param scope - The list to rewrite.
   * @param spread - Produces `count` ascending positions.
   * @returns How many items were rewritten.
   */
  respread(scope: OrderScope, spread: (count: number) => string[]): Promise<number>;
}

/** Queue port: asks for a scope to be rebalanced in the background. */
export interface RebalanceScheduler {
  /**
   * Enqueues a rebalance. Must be idempotent per scope: scheduling the same scope while a job
   * is already pending must not create a second one.
   *
   * @param scope - The list to rebalance.
   */
  schedule(scope: OrderScope): Promise<void>;
}

/** The slice of a logger the ordering module needs. */
export interface OrderingLogger {
  /** Records a non-fatal problem. */
  warn(context: Record<string, unknown>, message: string): void;
}
