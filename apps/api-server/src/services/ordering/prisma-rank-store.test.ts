/**
 * @file prisma-rank-store.test.ts
 * @description Unit tests for PrismaRankStore and LoggingRebalanceScheduler with a stubbed
 * client: each entity maps to its own table and parent column, values are bound as parameters
 * (never interpolated), and a respread locks, rewrites in one statement and reports the count.
 * The SQL itself is exercised against real PostgreSQL in the board integration test.
 */
import type { Prisma } from "database";
import { describe, expect, it, vi } from "vitest";
import { LoggingRebalanceScheduler } from "@/services/ordering/logging-rebalance-scheduler";
import type { OrderScope } from "@/services/ordering/ordering.types";
import { PrismaRankStore, type RankPrisma } from "@/services/ordering/prisma-rank-store";

/** Builds a store over a stub whose raw queries return `rows` (and the writes succeed). */
function setup(rows: unknown[] = []) {
  const queryRaw = vi.fn(async (..._args: unknown[]) => rows);
  const executeRaw = vi.fn(async (..._args: unknown[]) => 0);
  const tx = { $queryRaw: queryRaw, $executeRaw: executeRaw };
  const prisma = {
    $queryRaw: queryRaw,
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  return {
    store: new PrismaRankStore(prisma as unknown as RankPrisma),
    queryRaw,
    executeRaw,
    prisma,
  };
}

/** The Prisma.Sql object a stub received at call `index`. */
function sqlOf(mock: ReturnType<typeof vi.fn>, index = 0): Prisma.Sql {
  return mock.mock.calls[index]?.[0] as Prisma.Sql;
}

const scopes: [OrderScope, string, string][] = [
  [{ entity: "board", parentId: "w1" }, '"Board"', '"workspaceId"'],
  [{ entity: "column", parentId: "b1" }, '"Column"', '"boardId"'],
  [{ entity: "card", parentId: "c1" }, '"Card"', '"columnId"'],
];

describe("hasSiblingAt", () => {
  it.each(scopes)("queries the right table for %j", async (scope, table, parentColumn) => {
    const { store, queryRaw } = setup([{ "?column?": 1 }]);
    expect(await store.hasSiblingAt(scope, "m", "self")).toBe(true);
    const sql = sqlOf(queryRaw);
    expect(sql.sql).toContain(table);
    expect(sql.sql).toContain(parentColumn);
    expect(sql.values).toEqual([scope.parentId, "m", "self"]);
  });

  it("is false when no other sibling holds the position", async () => {
    const { store } = setup([]);
    expect(await store.hasSiblingAt({ entity: "board", parentId: "w1" }, "m", "self")).toBe(false);
  });

  it("excludes the moved item from the comparison", async () => {
    const { store, queryRaw } = setup([]);
    await store.hasSiblingAt({ entity: "card", parentId: "c1" }, "m", "self");
    expect(sqlOf(queryRaw).sql).toContain('"id" <>');
  });
});

describe("nextPositionAfter", () => {
  it("returns the smallest higher sibling position", async () => {
    const { store, queryRaw } = setup([{ position: "n" }]);
    const result = await store.nextPositionAfter({ entity: "column", parentId: "b1" }, "m", "self");
    expect(result).toBe("n");
    const sql = sqlOf(queryRaw);
    expect(sql.sql).toContain('"position" >');
    expect(sql.sql).toContain('ORDER BY "position" ASC, "id" ASC');
    expect(sql.values).toEqual(["b1", "m", "self"]);
  });

  it("returns null when the item would be last", async () => {
    const { store } = setup([]);
    expect(
      await store.nextPositionAfter({ entity: "column", parentId: "b1" }, "m", "self"),
    ).toBeNull();
  });
});

describe("respread", () => {
  const scope: OrderScope = { entity: "board", parentId: "w1" };

  it("locks the rows, rewrites them in one statement and returns the count", async () => {
    const { store, queryRaw, executeRaw, prisma } = setup([{ id: "a" }, { id: "b" }, { id: "c" }]);
    const spread = vi.fn((count: number) => Array.from({ length: count }, (_, i) => `p${i + 1}`));

    expect(await store.respread(scope, spread)).toBe(3);

    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(spread).toHaveBeenCalledWith(3);
    const lock = sqlOf(queryRaw);
    expect(lock.sql).toContain("FOR UPDATE");
    expect(lock.sql).toContain('ORDER BY "position" ASC, "id" ASC');
    expect(lock.values).toEqual(["w1"]);
    expect(executeRaw).toHaveBeenCalledOnce();
    expect(sqlOf(executeRaw).values).toEqual([
      ["a", "b", "c"],
      ["p1", "p2", "p3"],
    ]);
  });

  it("does not touch updatedAt, so a rebalance cannot fail optimistic-concurrency checks", async () => {
    const { store, executeRaw } = setup([{ id: "a" }]);
    await store.respread(scope, () => ["p1"]);
    expect(sqlOf(executeRaw).sql).not.toContain("updatedAt");
  });

  it("does nothing for an empty list", async () => {
    const { store, executeRaw } = setup([]);
    const spread = vi.fn(() => []);
    expect(await store.respread(scope, spread)).toBe(0);
    expect(spread).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });
});

describe("LoggingRebalanceScheduler", () => {
  it("records the request without queueing anything", async () => {
    const logger = { warn: vi.fn() };
    const scope: OrderScope = { entity: "card", parentId: "c1" };
    await new LoggingRebalanceScheduler(logger).schedule(scope);
    expect(logger.warn).toHaveBeenCalledWith({ scope }, expect.stringContaining("Rebalance"));
  });
});
