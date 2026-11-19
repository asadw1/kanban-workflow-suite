/**
 * @file pagination.test.ts
 * @description Tests the shared first-page constant.
 */
import { DEFAULT_PAGE_SIZE } from "shared-types";
import { describe, expect, it } from "vitest";
import { FIRST_PAGE } from "@/shared/utils/pagination";

describe("FIRST_PAGE", () => {
  it("requests the API default page size with no cursor", () => {
    expect(FIRST_PAGE).toEqual({ limit: DEFAULT_PAGE_SIZE });
  });
});
