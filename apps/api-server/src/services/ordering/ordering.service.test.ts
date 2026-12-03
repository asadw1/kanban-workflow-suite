/**
 * @file ordering.service.test.ts
 * @description Tests position validation, collision re-ranking, exhausted-gap handling,
 * rebalance scheduling (including enqueue failure) and the rebalance service itself.
 */
import { describe, expect, it, vi } from "vitest";
import {
  MAX_RANK_LENGTH,
  REBALANCE_THRESHOLD_LENGTH,
  compareRanks,
  isValidRank,
} from "shared-types";
import { AppError } from "@/errors/app-error";
import { OrderingService } from "@/services/ordering/ordering.service";
import { RebalanceService } from "@/services/ordering/rebalance.service";
import { orderScopeSchema, type OrderScope } from "@/services/ordering/ordering.types";
import { FakeRankStore } from "@/testing/fake-rank-store";

const scope: OrderScope = { entity: "card", parentId: "col-1" };
const otherScope: OrderScope = { entity: "card", parentId: "col-2" };

function setup() {
  const store = new FakeRankStore();
  const scheduler = { schedule: vi.fn().mockResolvedValue(undefined) };
  const logger = { warn: vi.fn() };
  const service = new OrderingService({ store, scheduler, logger });
  return { store, scheduler, logger, service };
}

describe("OrderingService.resolve", () => {
  it("accepts a free position unchanged", async () => {
    const { store, service, scheduler } = setup();
    store.seed(scope, [{ id: "a", position: "g" }]);

    await expect(service.resolve(scope, "b", "n")).resolves.toEqual({
      position: "n",
      corrected: false,
    });
    expect(scheduler.schedule).not.toHaveBeenCalled();
  });

  it("accepts the item's own current position (a no-op move)", async () => {
    const { store, service } = setup();
    store.seed(scope, [{ id: "a", position: "g" }]);

    await expect(service.resolve(scope, "a", "g")).resolves.toMatchObject({ corrected: false });
  });

  it.each(["", "i0", "A", "a b"])("rejects the malformed position %j", async (bad) => {
    const { service } = setup();
    await expect(service.resolve(scope, "a", bad)).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_POSITION",
    });
  });

  it("re-ranks only the moved item when it collides, landing between the colliding sibling and the next", async () => {
    const { store, service } = setup();
    store.seed(scope, [
      { id: "a", position: "g" },
      { id: "b", position: "n" },
    ]);

    const result = await service.resolve(scope, "c", "g");

    expect(result.corrected).toBe(true);
    expect(compareRanks("g", result.position)).toBeLessThan(0);
    expect(compareRanks(result.position, "n")).toBeLessThan(0);
    expect(isValidRank(result.position)).toBe(true);
  });

  it("re-ranks after the last sibling when nothing follows the collision", async () => {
    const { store, service } = setup();
    store.seed(scope, [{ id: "a", position: "t" }]);

    const result = await service.resolve(scope, "c", "t");

    expect(compareRanks(result.position, "t")).toBeGreaterThan(0);
  });

  it("ignores collisions that exist only in another list", async () => {
    const { store, service } = setup();
    store.seed(otherScope, [{ id: "a", position: "g" }]);

    await expect(service.resolve(scope, "b", "g")).resolves.toMatchObject({ corrected: false });
  });

  it("schedules a rebalance when the stored key is long, without failing the move", async () => {
    const { service, scheduler } = setup();
    const longRank = "a".repeat(REBALANCE_THRESHOLD_LENGTH + 1);

    await expect(service.resolve(scope, "a", longRank)).resolves.toMatchObject({
      position: longRank,
    });
    expect(scheduler.schedule).toHaveBeenCalledWith(scope);
  });

  it("does not schedule at the threshold itself", async () => {
    const { service, scheduler } = setup();
    await service.resolve(scope, "a", "a".repeat(REBALANCE_THRESHOLD_LENGTH));
    expect(scheduler.schedule).not.toHaveBeenCalled();
  });

  it("logs and carries on when the rebalance cannot be scheduled", async () => {
    const { service, scheduler, logger } = setup();
    scheduler.schedule.mockRejectedValue(new Error("redis down"));

    await expect(
      service.resolve(scope, "a", "a".repeat(REBALANCE_THRESHOLD_LENGTH + 1)),
    ).resolves.toBeDefined();
    expect(logger.warn).toHaveBeenCalledWith(
      { scope, error: "redis down" },
      "Could not schedule a rebalance.",
    );
  });

  it("logs a non-Error scheduling failure", async () => {
    const { service, scheduler, logger } = setup();
    scheduler.schedule.mockRejectedValue("boom");

    await service.resolve(scope, "a", "a".repeat(REBALANCE_THRESHOLD_LENGTH + 1));
    expect(logger.warn).toHaveBeenCalledWith({ scope, error: "boom" }, expect.any(String));
  });

  it("answers 409 and schedules a rebalance when the gap is exhausted", async () => {
    const { store, service, scheduler } = setup();
    // An all-z key at the maximum length has no room above it: any rank after it would be longer.
    const full = "z".repeat(MAX_RANK_LENGTH);
    store.seed(scope, [{ id: "a", position: full }]);

    const error = await service.resolve(scope, "b", full).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ statusCode: 409, code: "POSITION_CONFLICT" });
    expect(scheduler.schedule).toHaveBeenCalledWith(scope);
  });

  it("rethrows unexpected store failures untouched", async () => {
    const { store, service } = setup();
    const failure = new Error("db down");
    vi.spyOn(store, "nextPositionAfter").mockRejectedValue(failure);
    store.seed(scope, [{ id: "a", position: "g" }]);

    await expect(service.resolve(scope, "b", "g")).rejects.toBe(failure);
  });
});

describe("RebalanceService.rebalance", () => {
  it("rewrites a crowded list as short, ordered, distinct positions and keeps the order", async () => {
    const store = new FakeRankStore();
    const crowded = ["a", "a1", "a11", "a111", "a1111"].map((position, index) => ({
      id: `i${index}`,
      position,
    }));
    store.seed(scope, crowded);

    const count = await new RebalanceService(store).rebalance(scope);

    expect(count).toBe(5);
    const after = store.ordered(scope);
    expect(after.map((item) => item.id)).toEqual(["i0", "i1", "i2", "i3", "i4"]);
    expect(after.every((item) => isValidRank(item.position))).toBe(true);
    expect(new Set(after.map((item) => item.position)).size).toBe(5);
    expect(Math.max(...after.map((item) => item.position.length))).toBeLessThan(5);
  });

  it("resolves duplicate positions by id and is idempotent", async () => {
    const store = new FakeRankStore();
    store.seed(scope, [
      { id: "b", position: "g" },
      { id: "a", position: "g" },
    ]);
    const service = new RebalanceService(store);

    await service.rebalance(scope);
    const first = store.ordered(scope);
    await service.rebalance(scope);

    expect(first.map((item) => item.id)).toEqual(["a", "b"]);
    expect(store.ordered(scope)).toEqual(first);
  });

  it("handles an empty list and leaves other lists alone", async () => {
    const store = new FakeRankStore();
    store.seed(otherScope, [{ id: "x", position: "g" }]);

    await expect(new RebalanceService(store).rebalance(scope)).resolves.toBe(0);
    expect(store.ordered(otherScope)).toEqual([{ id: "x", position: "g" }]);
  });
});

describe("orderScopeSchema", () => {
  it("accepts a known entity with a parent id", () => {
    expect(orderScopeSchema.safeParse(scope).success).toBe(true);
  });

  it.each([
    { entity: "workspace", parentId: "x" },
    { entity: "card", parentId: "" },
    { entity: "card" },
  ])("rejects %j", (bad) => {
    expect(orderScopeSchema.safeParse(bad).success).toBe(false);
  });
});
