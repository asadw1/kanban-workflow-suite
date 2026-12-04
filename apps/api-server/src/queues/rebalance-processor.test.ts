/**
 * @file rebalance-processor.test.ts
 * @description Unit tests for the job processor: valid payloads rebalance, malformed payloads
 * fail permanently without touching the store, runner errors propagate so BullMQ retries.
 */
import { UnrecoverableError } from "bullmq";
import { describe, expect, it, vi } from "vitest";
import { createRebalanceProcessor } from "@/queues/rebalance-processor";

function build(rebalance = vi.fn().mockResolvedValue(3)) {
  const logger = { info: vi.fn() };
  return {
    rebalance,
    logger,
    process: createRebalanceProcessor({ runner: { rebalance }, logger }),
  };
}

describe("createRebalanceProcessor", () => {
  it("rebalances the scope and returns how many rows were rewritten", async () => {
    const { process, rebalance, logger } = build();
    const scope = { entity: "column", parentId: "b1" };
    await expect(process({ data: scope })).resolves.toBe(3);
    expect(rebalance).toHaveBeenCalledWith(scope);
    expect(logger.info).toHaveBeenCalledWith({ scope, rewritten: 3 }, expect.any(String));
  });

  it.each([
    null,
    "card",
    {},
    { entity: "card" },
    { entity: "card", parentId: "" },
    { entity: "workspace", parentId: "w1" },
    { entity: "card", parentId: 5 },
  ])("rejects the malformed payload %j permanently", async (data) => {
    const { process, rebalance } = build();
    await expect(process({ data })).rejects.toBeInstanceOf(UnrecoverableError);
    expect(rebalance).not.toHaveBeenCalled();
  });

  it("drops unknown extra fields before delegating", async () => {
    const { process, rebalance } = build();
    await process({ data: { entity: "card", parentId: "c1", evil: "x" } });
    expect(rebalance).toHaveBeenCalledWith({ entity: "card", parentId: "c1" });
  });

  it("lets a runner failure propagate so BullMQ retries", async () => {
    const { process } = build(vi.fn().mockRejectedValue(new Error("db down")));
    await expect(process({ data: { entity: "card", parentId: "c1" } })).rejects.toThrow("db down");
  });
});
