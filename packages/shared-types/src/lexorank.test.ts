/**
 * @file lexorank.test.ts
 * @description Tests the Lexorank algorithm: validity rules, ordering, every bound combination,
 * and randomized insertion runs that must always stay sorted, unique and valid.
 */
import { describe, expect, it } from "vitest";
import {
  LexorankError,
  MAX_RANK_LENGTH,
  REBALANCE_THRESHOLD_LENGTH,
  compareRanks,
  isValidRank,
  needsRebalance,
  rankAfter,
  rankBefore,
  rankBetween,
  rankInitial,
  rankSchema,
  spreadRanks,
} from "./lexorank";

/** Small deterministic PRNG so a failing randomized run can be reproduced. */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

describe("isValidRank / rankSchema", () => {
  it.each(["i", "g", "0i", "zz", "a1"])("accepts %s", (rank) => {
    expect(isValidRank(rank)).toBe(true);
    expect(rankSchema.safeParse(rank).success).toBe(true);
  });

  it.each([
    ["empty", ""],
    ["trailing zero", "i0"],
    ["only zero", "0"],
    ["uppercase", "A"],
    ["punctuation", "a-b"],
    ["space", "a b"],
    ["too long", "a".repeat(MAX_RANK_LENGTH + 1)],
  ])("rejects %s", (_name, rank) => {
    expect(isValidRank(rank)).toBe(false);
    expect(rankSchema.safeParse(rank).success).toBe(false);
  });

  it("accepts the longest allowed rank", () => {
    expect(isValidRank("a".repeat(MAX_RANK_LENGTH))).toBe(true);
  });
});

describe("compareRanks", () => {
  it("orders digits before letters, as the C collation does", () => {
    expect(compareRanks("9", "a")).toBeLessThan(0);
    expect(compareRanks("a", "9")).toBeGreaterThan(0);
  });

  it("orders a prefix before its extension", () => {
    expect(compareRanks("i", "i1")).toBeLessThan(0);
  });

  it("returns 0 for equal ranks", () => {
    expect(compareRanks("i", "i")).toBe(0);
  });
});

describe("rankBetween", () => {
  it("returns a middle rank for an empty list", () => {
    expect(rankInitial()).toBe("i");
    expect(rankBetween(null, null)).toBe("i");
  });

  it.each([
    ["a", "c", "b"],
    ["a", "b", "ai"],
    ["a", "a1", "a0i"],
    ["a", "b1", "b"],
    ["i", "j", "ii"],
    ["zz", null, "zzi"],
    [null, "1", "0i"],
    [null, "01", "00i"],
    [null, "0i", "09"],
  ])("places a rank between %s and %s", (previous, next, expected) => {
    const rank = rankBetween(previous, next);
    expect(rank).toBe(expected);
    expect(isValidRank(rank)).toBe(true);
    if (previous !== null) expect(compareRanks(previous, rank)).toBeLessThan(0);
    if (next !== null) expect(compareRanks(rank, next)).toBeLessThan(0);
  });

  it("moves to the start and the end with a single neighbour", () => {
    expect(compareRanks(rankBefore("g"), "g")).toBeLessThan(0);
    expect(compareRanks(rankAfter("t"), "t")).toBeGreaterThan(0);
  });

  it("rejects a malformed bound", () => {
    expect(() => rankBetween("i0", null)).toThrow(LexorankError);
    expect(() => rankBetween(null, "A")).toThrow(LexorankError);
  });

  it("rejects neighbours that are equal or reversed", () => {
    expect(() => rankBetween("g", "g")).toThrow(/must sort before/);
    expect(() => rankBetween("n", "g")).toThrow(LexorankError);
  });

  it("reports an exhausted gap instead of exceeding the length limit", () => {
    // Repeatedly inserting just below the same upper bound lengthens the key until it overflows.
    let rank = "i";
    const upper = "j";
    expect(() => {
      for (let i = 0; i < 1000; i += 1) rank = rankBetween(rank, upper);
    }).toThrow(/rebalance/);
  });
});

describe("randomized insertion", () => {
  it("keeps a list sorted, unique and valid under random inserts", () => {
    const random = seededRandom(42);
    const ranks: string[] = [rankInitial()];
    for (let i = 0; i < 2000; i += 1) {
      const slot = Math.floor(random() * (ranks.length + 1));
      const previous = slot === 0 ? null : (ranks[slot - 1] as string);
      const next = slot === ranks.length ? null : (ranks[slot] as string);
      ranks.splice(slot, 0, rankBetween(previous, next));
    }
    const sorted = [...ranks].sort(compareRanks);
    expect(ranks).toEqual(sorted);
    expect(new Set(ranks).size).toBe(ranks.length);
    expect(ranks.every(isValidRank)).toBe(true);
  });

  it("supports long runs of appends and prepends", () => {
    let last = rankInitial();
    let first = last;
    for (let i = 0; i < 200; i += 1) {
      const after = rankAfter(last);
      const before = rankBefore(first);
      expect(compareRanks(last, after)).toBeLessThan(0);
      expect(compareRanks(before, first)).toBeLessThan(0);
      last = after;
      first = before;
    }
  });
});

describe("needsRebalance", () => {
  it("flags only ranks longer than the threshold", () => {
    expect(needsRebalance("a".repeat(REBALANCE_THRESHOLD_LENGTH))).toBe(false);
    expect(needsRebalance("a".repeat(REBALANCE_THRESHOLD_LENGTH + 1))).toBe(true);
  });
});

describe("spreadRanks", () => {
  it("returns nothing for zero and rejects bad counts", () => {
    expect(spreadRanks(0)).toEqual([]);
    expect(() => spreadRanks(-1)).toThrow(LexorankError);
    expect(() => spreadRanks(1.5)).toThrow(LexorankError);
    expect(() => spreadRanks(Number.NaN)).toThrow(LexorankError);
  });

  it("is deterministic so a retried rebalance writes the same values", () => {
    expect(spreadRanks(10)).toEqual(spreadRanks(10));
  });

  it.each([1, 2, 3, 35, 36, 37, 500, 1296, 5000])(
    "yields %i valid, ascending, unique ranks with room between them",
    (count) => {
      const ranks = spreadRanks(count);
      expect(ranks).toHaveLength(count);
      expect(ranks.every(isValidRank)).toBe(true);
      expect(ranks).toEqual([...ranks].sort(compareRanks));
      expect(new Set(ranks).size).toBe(count);
      // Every neighbouring pair, and both ends, can still take a midpoint insert.
      for (let i = 0; i <= count; i += 1) {
        const lower = i === 0 ? null : (ranks[i - 1] as string);
        const upper = i === count ? null : (ranks[i] as string);
        expect(isValidRank(rankBetween(lower, upper))).toBe(true);
      }
      expect(ranks.every((rank) => !needsRebalance(rank))).toBe(true);
    },
  );
});
