/**
 * @file page.ts
 * @description Cursor-pagination helper shared by every list use case, so each service slices
 * pages the same way and the contract in `shared-types/pagination` stays the only definition of
 * what a page is.
 */
import type { Page } from "shared-types";

/**
 * Slices a `limit + 1` fetch into a page. Fetching one extra row tells us whether another page
 * exists without a separate COUNT query.
 *
 * @param rows - Rows fetched with `take: limit + 1`, already in their final order.
 * @param limit - Page size the caller asked for.
 * @param map - Converts a row into its DTO.
 * @returns The page; `nextCursor` is the id of the last returned row, or null on the last page.
 */
export function toPage<T extends { id: string }, R>(
  rows: T[],
  limit: number,
  map: (row: T) => R,
): Page<R> {
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return { items: items.map(map), nextCursor: hasMore && last ? last.id : null };
}
