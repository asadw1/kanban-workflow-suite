/**
 * @file rebalance-queue.test.ts
 * @description Unit tests for the BullMQ scheduler against a fake queue port: one deduplicated
 * job per list, retry policy applied, queue errors surfaced to the caller.
 */
import { describe, expect, it, vi } from "vitest";
import {
  BullRebalanceScheduler,
  REBALANCE_JOB_NAME,
  REBALANCE_JOB_OPTIONS,
  rebalanceJobId,
} from "@/queues/rebalance-queue";

const scope = { entity: "card", parentId: "col_1" } as const;

describe("rebalanceJobId", () => {
  it("is stable for a scope and distinct across entity and parent", () => {
    expect(rebalanceJobId(scope)).toBe(rebalanceJobId({ ...scope }));
    expect(rebalanceJobId(scope)).not.toBe(rebalanceJobId({ entity: "column", parentId: "col_1" }));
    expect(rebalanceJobId(scope)).not.toBe(rebalanceJobId({ entity: "card", parentId: "col_2" }));
  });

  it("never contains a colon, which BullMQ rejects", () => {
    expect(rebalanceJobId({ entity: "board", parentId: "a:b:c" })).not.toContain(":");
  });
});

describe("BullRebalanceScheduler", () => {
  it("adds one job carrying the scope, the retry policy and the dedupe id", async () => {
    const add = vi.fn().mockResolvedValue({});
    await new BullRebalanceScheduler({ add }).schedule(scope);
    expect(add).toHaveBeenCalledExactlyOnceWith(REBALANCE_JOB_NAME, scope, {
      ...REBALANCE_JOB_OPTIONS,
      jobId: rebalanceJobId(scope),
    });
  });

  it("removes finished jobs so a failed one can never block later rebalances", () => {
    expect(REBALANCE_JOB_OPTIONS.removeOnComplete).toBe(true);
    expect(REBALANCE_JOB_OPTIONS.removeOnFail).toBe(true);
  });

  it("propagates a queue failure for the caller to downgrade", async () => {
    const add = vi.fn().mockRejectedValue(new Error("redis down"));
    await expect(new BullRebalanceScheduler({ add }).schedule(scope)).rejects.toThrow("redis down");
  });
});
