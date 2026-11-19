/**
 * @file search-params.ts
 * @description Helpers for reading Next.js `searchParams`, whose values are `string`,
 * `string[]` (repeated key) or `undefined`. Pure so they are trivially testable.
 */

/** Shape of the `searchParams` object Next.js passes to a page. */
export type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Picks one value from a possibly repeated query parameter.
 *
 * @param value - Raw parameter value.
 * @returns The first value, or undefined when the parameter is absent or empty.
 */
export function firstQueryValue(value: string | string[] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first === "" ? undefined : first;
}
