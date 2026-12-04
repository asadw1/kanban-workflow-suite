/**
 * @file rebalance-processor.ts
 * @description The function the BullMQ worker runs for each rebalance job. It re-validates the
 * payload (a queue is an untrusted boundary: anything with Redis access can enqueue), then
 * delegates to {@link RebalanceService}. Kept free of BullMQ runtime objects so it is unit
 * tested with plain fakes.
 */
import { UnrecoverableError } from "bullmq";
import { orderScopeSchema, type OrderScope } from "@/services/ordering/ordering.types";

/** The slice of {@link RebalanceService} the processor depends on. */
export interface RebalanceRunner {
  /** Rewrites one list's positions and returns how many rows changed. */
  rebalance(scope: OrderScope): Promise<number>;
}

/** The slice of a logger the processor needs. */
export interface ProcessorLogger {
  /** Records a routine event. */
  info(context: Record<string, unknown>, message: string): void;
}

/** The part of a BullMQ job the processor reads. */
export interface RebalanceJobLike {
  data: unknown;
}

/**
 * Builds the job processor.
 *
 * @param deps - Runner and logger.
 * @returns A function BullMQ calls per job; it resolves with the number of rewritten rows.
 * @throws UnrecoverableError from the returned function for a malformed payload, so the job
 * fails at once instead of burning its retries; any error from the runner propagates so BullMQ
 * retries with backoff.
 */
export function createRebalanceProcessor(deps: {
  runner: RebalanceRunner;
  logger: ProcessorLogger;
}): (job: RebalanceJobLike) => Promise<number> {
  return async (job) => {
    const parsed = orderScopeSchema.safeParse(job.data);
    if (!parsed.success) {
      throw new UnrecoverableError("Invalid rebalance job payload.");
    }
    const rewritten = await deps.runner.rebalance(parsed.data);
    deps.logger.info({ scope: parsed.data, rewritten }, "Rebalanced list.");
    return rewritten;
  };
}
