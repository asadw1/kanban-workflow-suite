/**
 * @file search-params.test.ts
 * @description Tests for reading Next.js search parameters.
 */
import { describe, expect, it } from "vitest";
import { firstQueryValue } from "@/shared/utils/search-params";

describe("firstQueryValue", () => {
  it("returns a single value unchanged", () => {
    expect(firstQueryValue("/acme")).toBe("/acme");
  });

  it("takes the first of a repeated parameter", () => {
    expect(firstQueryValue(["/a", "/b"])).toBe("/a");
  });

  it("treats missing and empty values as absent", () => {
    expect(firstQueryValue(undefined)).toBeUndefined();
    expect(firstQueryValue("")).toBeUndefined();
    expect(firstQueryValue([])).toBeUndefined();
  });
});
