/**
 * @file command-filter.test.ts
 * @description Tests command palette matching: whole substrings only, any word order.
 */
import { describe, expect, it } from "vitest";
import { commandFilter } from "@/shared/utils/command-filter";

const keywords = ["Switch to Beta Labs", "workspace", "beta"];

describe("commandFilter", () => {
  it.each(["beta", "BETA", "labs switch", "  work  ", ""])("matches %j", (search) => {
    expect(commandFilter("id", search, keywords)).toBe(1);
  });

  it.each(["bt", "beta members", "id"])("rejects %j", (search) => {
    expect(commandFilter("id", search, keywords)).toBe(0);
  });

  it("matches nothing without keywords", () => {
    expect(commandFilter("id", "id")).toBe(0);
  });
});
