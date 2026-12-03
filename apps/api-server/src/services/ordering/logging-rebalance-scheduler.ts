/**
 * @file logging-rebalance-scheduler.ts
 * @description Interim {@link RebalanceScheduler} that records the request instead of queueing
 * it. It lets the board endpoints run before the BullMQ queue and worker exist; the ordering
 * rules already tolerate a rebalance that never runs (ties are ordered by id, and a move into an
 * exhausted gap answers 409). Replace it with the BullMQ scheduler when the worker lands.
 */
import type {
  OrderScope,
  OrderingLogger,
  RebalanceScheduler,
} from "@/services/ordering/ordering.types";

/** Scheduler that only logs the request. */
export class LoggingRebalanceScheduler implements RebalanceScheduler {
  /** @param logger - Where requests are recorded. */
  constructor(private readonly logger: Pick<OrderingLogger, "warn">) {}

  /**
   * @param scope - The list that needs a rebalance.
   * @returns Resolves once logged.
   * @sideEffects Writes one warning log line.
   */
  async schedule(scope: OrderScope): Promise<void> {
    this.logger.warn({ scope }, "Rebalance requested but no queue worker is configured yet.");
  }
}
