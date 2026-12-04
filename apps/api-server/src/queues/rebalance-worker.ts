/**
 * @file rebalance-worker.ts
 * @description Wiring for the BullMQ worker and producer queue: connection policy, queue and
 * worker construction, and failure logging. It holds no business rules (those live in
 * {@link createRebalanceProcessor}), so it is exercised by the Redis integration test rather
 * than mocked.
 */
import { Queue, Worker, type Processor } from "bullmq";
import type { Redis } from "ioredis";
import { createRedisClient } from "@/infrastructure/redis-client";
import { REBALANCE_QUEUE_NAME } from "@/queues/rebalance-queue";
import type { OrderScope } from "@/services/ordering/ordering.types";

/** Rebalances are heavy and each locks one list, so a few at a time is plenty per worker. */
export const REBALANCE_CONCURRENCY = 4;

/** The slice of a logger the worker needs. */
export interface WorkerLogger {
  /** Records a failed job attempt. */
  error(context: Record<string, unknown>, message: string): void;
}

/**
 * Creates a Redis connection for the producer (API) side. Fails fast while Redis is down, so a
 * move request never waits on the queue; the caller treats an enqueue error as non-fatal.
 *
 * @param url - Redis URL.
 * @returns A client that connects immediately.
 * @sideEffects Opens a TCP connection; the caller must attach an `error` listener and `quit`.
 */
export function createProducerConnection(url: string): Redis {
  return createRedisClient(url);
}

/**
 * Creates a Redis connection for the worker side. BullMQ workers use blocking commands, which
 * require `maxRetriesPerRequest: null`, and they must survive an outage by queueing commands
 * until Redis returns, so the API's fail-fast policy is deliberately not used.
 *
 * @param url - Redis URL.
 * @returns A client that connects immediately.
 * @sideEffects Opens a TCP connection; the caller must attach an `error` listener and `quit`.
 */
export function createWorkerConnection(url: string): Redis {
  return createRedisClient(url, {
    maxRetriesPerRequest: null,
    enableOfflineQueue: true,
    commandTimeout: undefined,
  });
}

/**
 * Creates the producer queue.
 *
 * @param connection - Connection from {@link createProducerConnection}.
 * @param prefix - Redis key prefix; only tests set it, to isolate their keys from real queues.
 * @returns The queue the API adds rebalance jobs to.
 */
export function createRebalanceQueue(connection: Redis, prefix?: string): Queue<OrderScope> {
  return new Queue<OrderScope>(REBALANCE_QUEUE_NAME, { connection, ...(prefix && { prefix }) });
}

/**
 * Starts consuming rebalance jobs.
 *
 * @param options - Connection, processor and logger.
 * @returns The running worker; call `close()` on shutdown to finish active jobs first.
 * @sideEffects Begins pulling jobs from Redis. Failed attempts are logged with the job's scope
 * and attempt number; the payload is never logged beyond the scope.
 */
export function startRebalanceWorker(options: {
  connection: Redis;
  processor: Processor<OrderScope, number>;
  logger: WorkerLogger;
  prefix?: string;
}): Worker<OrderScope, number> {
  const worker = new Worker<OrderScope, number>(REBALANCE_QUEUE_NAME, options.processor, {
    connection: options.connection,
    concurrency: REBALANCE_CONCURRENCY,
    ...(options.prefix && { prefix: options.prefix }),
  });
  worker.on("failed", (job, error) => {
    options.logger.error(
      { scope: job?.data, attempt: job?.attemptsMade, err: error },
      "Rebalance job failed.",
    );
  });
  // Without a listener an `error` event (for example a lost connection) would crash the process.
  worker.on("error", (error) => options.logger.error({ err: error }, "Rebalance worker error."));
  return worker;
}
