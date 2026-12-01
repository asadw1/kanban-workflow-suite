/**
 * @file command-filter.ts
 * @description Search matching for the command palette. cmdk's default fuzzy scoring accepts
 * letters scattered across a command's text, and cmdk does not reliably reorder groups by score,
 * so a barely matching command in an early group could be what Enter runs. Requiring every typed
 * word to appear as written keeps the selection predictable.
 */

/**
 * Scores one command against the search text.
 *
 * @param _value - The command's unique id; deliberately not searched.
 * @param search - What the user typed.
 * @param keywords - The command's label and extra search terms.
 * @returns 1 when every word of the search occurs in the keywords (case-insensitive), else 0.
 */
export function commandFilter(_value: string, search: string, keywords: string[] = []): number {
  const text = keywords.join(" ").toLowerCase();
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((word) => text.includes(word)) ? 1 : 0;
}
