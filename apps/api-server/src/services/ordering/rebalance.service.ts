/**
 * @file rebalance.service.ts
 * @description Rewrites one list's positions as short, evenly spread ranks. Run by the queue
 * worker, never inside a request. Safe to retry: the spread is deterministic and the store
 * applies it atomically in the list's current order, so a repeated job rewrites the same values.
 */
import { spreadRanks } from "shared-types";
import type { OrderScope, RankStore } from "@/services/ordering/ordering.types";

/** Rebalances sibling lists. */
export class RebalanceService {
  /** @param store - Injected persistence port. */
  constructor(private readonly store: RankStore) {}

  /**
   * Rebalances every child of a parent.
   *
   * @param scope - The list to rewrite; the caller (the worker) has already validated it.
   * @returns How many items were rewritten.
   * @sideEffects Updates positions of all siblings in one atomic store operation. Clients learn
   * the new positions from the broadcast the Stage 3 real-time layer adds on top of this.
   */
  async rebalance(scope: OrderScope): Promise<number> {
    return this.store.respread(scope, spreadRanks);
  }
}
