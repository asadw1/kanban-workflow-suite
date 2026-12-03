/**
 * @file lexorank.ts
 * @description Lexorank: fractional string positions that let one item move by rewriting only its
 * own `position`. Shared by `apps/web` (computes the new rank on drag) and `apps/api-server`
 * (validates it and, later, rebalances), so both sides agree on exactly one algorithm.
 *
 * Model: a rank is a base-36 fraction in the open interval (0, 1), written as the digits after
 * the point, using `0-9a-z`. Ranks compare as plain strings, which is the same order PostgreSQL
 * gives a `COLLATE "C"` column (see docs/database-design.md section 8). Never compare ranks with
 * `localeCompare`: locale collation orders digits and letters differently.
 *
 * Invariants every valid rank holds:
 * - non-empty, made only of `0-9a-z`, at most {@link MAX_RANK_LENGTH} characters;
 * - never ends in `0`. A trailing zero is the same fraction as the shorter string, so allowing it
 *   would create two spellings of one position and would leave no rank before `"1"`-style keys.
 *
 * Concurrency: two clients can compute the same rank for the same gap. These functions are pure
 * and cannot see that; the server owns collision handling.
 */
import { z } from "zod";

/** Digits in ascending code-point order, which is also ascending numeric order. */
const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

/** Number of distinct digits; the exclusive upper bound of a single digit position. */
const BASE = DIGITS.length;

/** The smallest digit, which a valid rank may never end with. */
const ZERO = DIGITS[0] as string;

/**
 * Longest rank accepted. Keys grow by about one character per five repeated inserts into the
 * same gap, so this leaves room for hundreds of such inserts before a rebalance is needed, while
 * still bounding row size and comparison cost.
 */
export const MAX_RANK_LENGTH = 64;

/** Raised when ranks are malformed or cannot be ordered; always a caller bug or bad input. */
export class LexorankError extends Error {
  /**
   * @param message - What was wrong with the ranks.
   */
  constructor(message: string) {
    super(message);
    this.name = "LexorankError";
  }
}

/** Matches a well-formed rank: base-36 digits, last digit non-zero. Length is checked apart. */
const RANK_PATTERN = /^[0-9a-z]*[1-9a-z]$/;

/**
 * Tells whether a string is a well-formed rank.
 *
 * @param value - Candidate rank.
 * @returns True when it satisfies every invariant in the file header.
 */
export function isValidRank(value: string): boolean {
  return value.length <= MAX_RANK_LENGTH && RANK_PATTERN.test(value);
}

/**
 * Zod schema for a `position` received from a client. Use it on every inbound payload so a
 * malformed rank is rejected before it can be stored.
 */
export const rankSchema = z
  .string()
  .refine(isValidRank, { message: "Position is not a valid rank." });

/**
 * Orders two ranks the way the database does.
 *
 * @param a - First rank.
 * @param b - Second rank.
 * @returns A negative number when `a` sorts first, positive when `b` does, 0 when equal.
 */
export function compareRanks(a: string, b: string): number {
  // Plain code-unit comparison on purpose: it equals "C" collation for ASCII keys.
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Numeric value of a rank character.
 *
 * @param char - A single `0-9a-z` character.
 * @returns Its digit value, 0 to 35.
 */
function digitValue(char: string): number {
  return DIGITS.indexOf(char);
}

/**
 * Core of the algorithm: a string strictly between `lower` and `upper`.
 *
 * @param lower - Lower bound as digits; the empty string means 0. Never ends in `0`.
 * @param upper - Upper bound as digits, or null for 1. Never ends in `0`, and sorts above `lower`.
 * @returns A string `s` with `lower < s < upper` that never ends in `0`.
 */
function midpoint(lower: string, upper: string | null): string {
  if (upper !== null) {
    // Peel off the digits both bounds share (reading missing lower digits as 0) so the
    // recursion only has to split the first position where they differ.
    let shared = 0;
    while ((lower[shared] ?? ZERO) === upper[shared]) shared += 1;
    if (shared > 0) {
      return upper.slice(0, shared) + midpoint(lower.slice(shared), upper.slice(shared));
    }
  }

  const lowDigit = lower === "" ? 0 : digitValue(lower.charAt(0));
  const highDigit = upper === null ? BASE : digitValue(upper.charAt(0));

  if (highDigit - lowDigit > 1) {
    // Room for a whole digit between them: take the middle one.
    return DIGITS.charAt(Math.round((lowDigit + highDigit) / 2));
  }
  if (upper !== null && upper.length > 1) {
    // Adjacent first digits and a longer upper bound: its first digit alone is already below
    // it and above `lower`, and keeps the result as short as possible.
    return upper.slice(0, 1);
  }
  // Adjacent first digits and nothing longer to borrow: keep the lower digit and split the
  // remainder of `lower` against the open top of the range.
  return DIGITS.charAt(lowDigit) + midpoint(lower.slice(1), null);
}

/**
 * Computes a rank strictly between two neighbours. This is the one call a move needs: pass the
 * rank of the item above and the item below the drop slot.
 *
 * @param previous - Rank of the item before the slot, or null when moving to the start.
 * @param next - Rank of the item after the slot, or null when moving to the end.
 * @returns A valid rank sorting strictly between them. With both null (an empty list) it is the
 * list's first rank.
 * @throws LexorankError when a bound is malformed or `previous` does not sort below `next`
 * (equal ranks mean the neighbours already collide and must be rebalanced first), or when the
 * result would exceed {@link MAX_RANK_LENGTH} (the gap is exhausted and needs a rebalance).
 */
export function rankBetween(previous: string | null, next: string | null): string {
  if (previous !== null && !isValidRank(previous)) {
    throw new LexorankError(`Invalid rank: "${previous}".`);
  }
  if (next !== null && !isValidRank(next)) {
    throw new LexorankError(`Invalid rank: "${next}".`);
  }
  if (previous !== null && next !== null && compareRanks(previous, next) >= 0) {
    throw new LexorankError(`Rank "${previous}" must sort before "${next}".`);
  }
  const result = midpoint(previous ?? "", next);
  if (result.length > MAX_RANK_LENGTH) {
    throw new LexorankError("No rank of allowed length fits here; rebalance the list.");
  }
  return result;
}

/**
 * Rank for the first item of an empty list.
 *
 * @returns A rank near the middle of the range, so both ends keep room to grow.
 */
export function rankInitial(): string {
  return rankBetween(null, null);
}

/**
 * Rank that sorts immediately before an item, with nothing in between to worry about.
 *
 * @param rank - Rank of the current first item.
 * @returns A rank sorting before it. Use to move something to the top of a list.
 * @throws LexorankError as {@link rankBetween} does.
 */
export function rankBefore(rank: string): string {
  return rankBetween(null, rank);
}

/**
 * Rank that sorts after an item.
 *
 * @param rank - Rank of the current last item.
 * @returns A rank sorting after it. Use to move something to the bottom of a list.
 * @throws LexorankError as {@link rankBetween} does.
 */
export function rankAfter(rank: string): string {
  return rankBetween(rank, null);
}

/**
 * Length above which a rank is considered too long. The server schedules a rebalance of the
 * affected parent once a stored rank passes it, well before {@link MAX_RANK_LENGTH} is reached,
 * so a hot gap is repaired in the background instead of ever becoming unusable.
 */
export const REBALANCE_THRESHOLD_LENGTH = 32;

/**
 * Tells whether a stored rank has grown long enough to warrant rebalancing its siblings.
 *
 * @param rank - A valid rank.
 * @returns True when it is longer than {@link REBALANCE_THRESHOLD_LENGTH}.
 */
export function needsRebalance(rank: string): boolean {
  return rank.length > REBALANCE_THRESHOLD_LENGTH;
}

/** Minimum spacing, in units of the last digit, left between neighbouring spread ranks. */
const MIN_SPREAD_GAP = BigInt(BASE) ** 2n;

/**
 * Generates `count` evenly spread, strictly ascending ranks, used to rewrite a parent's children
 * when it is rebalanced. The ranks are short and leave wide gaps, so many midpoint inserts fit
 * before the next rebalance.
 *
 * Deterministic: the same count always yields the same ranks, which keeps rebalancing jobs
 * idempotent (a retried job writes the values the first attempt did).
 *
 * @param count - How many ranks to produce; 0 yields an empty list.
 * @returns `count` valid ranks in ascending order.
 * @throws LexorankError when `count` is not a non-negative safe integer.
 */
export function spreadRanks(count: number): string[] {
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new LexorankError(`Cannot spread ${count} ranks.`);
  }
  if (count === 0) return [];

  // Smallest digit count whose range leaves MIN_SPREAD_GAP between each pair of ranks.
  const slots = BigInt(count) + 1n;
  let length = 1;
  let range = BigInt(BASE);
  while (range / slots < MIN_SPREAD_GAP) {
    length += 1;
    range *= BigInt(BASE);
  }
  const step = range / slots;

  return Array.from({ length: count }, (_, index) => {
    const value = step * BigInt(index + 1);
    // Fixed-width digits keep numeric order equal to string order; trailing zeros are the same
    // fraction as the shorter string, so they are dropped to satisfy the rank invariant.
    return value.toString(BASE).padStart(length, ZERO).replace(/0+$/, "");
  });
}
