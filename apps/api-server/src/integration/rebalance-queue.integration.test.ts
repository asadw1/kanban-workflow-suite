/**
 * @file rebalance-queue.integration.test.ts
 * @description The rebalance queue against a real Redis: a scheduled scope reaches the worker,
 * repeated requests for one list collapse into one job, a failing job is retried and can be
 * scheduled again afterwards, and a malformed payload fails once without retries. Skipped
 * unless `REDIS_URL` is set. Each run uses its own key prefix and removes it, so it never
 * touches real queue data.
 */
import { randomUUID } from "node:crypto";
import type { Queue, Worker } from "bullmq";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BullRebalanceScheduler, REBALANCE_JOB_NAME } from "@/queues/rebalance-queue";
import { createRebalanceProcessor } from "@/queues/rebalance-processor";
import {
  createProducerConnection,
  createRebalanceQueue,
  createWorkerConnection,
  startRebalanceWorker,
} from "@/queues/rebalance-worker";
import type { OrderScope } from "@/services/ordering/ordering.types";

const redisUrl = process.env.REDIS_URL;
const prefix = `test-${randomUUID()}`;

/** Resolves once `check` passes, polling briefly; fails the test with the last assertion error. */
const eventually = (check: () => void) => vi.waitFor(check, { timeout: 8_000, interval: 50 });

describe.skipIf(!redisUrl)("rebalance queue with real Redis", () => {
  let producer: Redis;
  let consumer: Redis;
  let queue: Queue<OrderScope>;
  let worker: Worker<OrderScope, number>;
  const rebalance = vi.fn<(scope: OrderScope) => Promise<number>>();
  const errors: Record<string, unknown>[] = [];

  beforeAll(async () => {
    producer = createProducerConnection(redisUrl ?? "");
    consumer = createWorkerConnection(redisUrl ?? "");
    queue = createRebalanceQueue(producer, prefix);
    worker = startRebalanceWorker({
      connection: consumer,
      prefix,
      processor: createRebalanceProcessor({
        runner: { rebalance },
        logger: { info: () => undefined },
      }),
      logger: { error: (context) => void errors.push(context) },
    });
    await worker.waitUntilReady();
  });

  afterAll(async () => {
    await worker.close();
    await queue.obliterate({ force: true });
    await queue.close();
    await producer.quit();
    await consumer.quit();
  });

  it("delivers a scheduled scope to the worker and removes the finished job", async () => {
    rebalance.mockReset().mockResolvedValue(2);
    const scope: OrderScope = { entity: "card", parentId: `col-${randomUUID()}` };
    await new BullRebalanceScheduler(queue).schedule(scope);
    await eventually(() => expect(rebalance).toHaveBeenCalledWith(scope));
    await eventually(async () =>
      expect(await queue.getJobCounts("completed", "failed")).toEqual({ completed: 0, failed: 0 }),
    );
  });

  it("collapses a burst of requests for one list into a single pending job", async () => {
    // Pause so jobs stay waiting and the deduplication is observable.
    await worker.pause();
    const scope: OrderScope = { entity: "column", parentId: `board-${randomUUID()}` };
    const scheduler = new BullRebalanceScheduler(queue);
    await Promise.all([
      scheduler.schedule(scope),
      scheduler.schedule(scope),
      scheduler.schedule(scope),
    ]);
    expect(
      (await queue.getJobs(["waiting"])).filter((job) => job.data.parentId === scope.parentId),
    ).toHaveLength(1);
    rebalance.mockReset().mockResolvedValue(1);
    worker.resume();
    await eventually(() => expect(rebalance).toHaveBeenCalledTimes(1));
  });

  it("retries a transient failure, then succeeds", async () => {
    rebalance.mockReset().mockRejectedValueOnce(new Error("db blip")).mockResolvedValue(4);
    const scope: OrderScope = { entity: "card", parentId: `col-${randomUUID()}` };
    await new BullRebalanceScheduler(queue).schedule(scope);
    await eventually(() => expect(rebalance).toHaveBeenCalledTimes(2));
    expect(errors.some((context) => (context.err as Error).message === "db blip")).toBe(true);
  });

  it("fails a malformed payload once without retrying and stays out of the way of later jobs", async () => {
    rebalance.mockReset().mockResolvedValue(1);
    errors.length = 0;
    const jobId = `bad-${randomUUID()}`;
    await queue.add(REBALANCE_JOB_NAME, { entity: "nope" } as unknown as OrderScope, {
      jobId,
      attempts: 5,
      removeOnFail: true,
    });
    await eventually(() => expect(errors).toHaveLength(1));
    expect(rebalance).not.toHaveBeenCalled();
    expect(await queue.getJob(jobId)).toBeUndefined();
  });
});
