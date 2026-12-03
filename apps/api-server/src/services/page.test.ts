/**
 * @file page.test.ts
 * @description Unit tests for the cursor-pagination slicing helper.
 */
import { describe, expect, it } from "vitest";
import { toPage } from "@/services/page";

const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];

describe("toPage", () => {
  it("drops the look-ahead row and points the cursor at the last returned row", () => {
    expect(toPage(rows, 2, (row) => row.id)).toEqual({ items: ["a", "b"], nextCursor: "b" });
  });

  it("returns a null cursor when the fetch did not exceed the limit", () => {
    expect(toPage(rows, 3, (row) => row.id)).toEqual({
      items: ["a", "b", "c"],
      nextCursor: null,
    });
  });

  it("returns an empty page for no rows", () => {
    expect(toPage([], 5, (row: { id: string }) => row.id)).toEqual({ items: [], nextCursor: null });
  });
});
