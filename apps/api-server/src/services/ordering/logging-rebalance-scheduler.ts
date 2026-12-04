/**
 * @file logging-rebalance-scheduler.ts
 * @description {@link RebalanceScheduler} that records the request instead of queueing it. The
 * production server uses the BullMQ scheduler (`queues/rebalance-queue.ts`); this one remains
 * for environments without Redis, such as the database integration tests. The ordering rules
 * tolerate a rebalance that never runs (ties are ordered by id, and a move into an exhausted gap
 * answers 409).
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
    this.logger.warn({ scope }, "Rebalance requested but no queue is configured.");
  }
}
