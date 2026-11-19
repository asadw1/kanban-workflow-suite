/**
 * @file slugify.test.ts
 * @description Tests the slug suggestion helper, including that its output satisfies the
 * shared slug format.
 */
import { WorkspaceSlugSchema } from "shared-types";
import { describe, expect, it } from "vitest";
import { slugify } from "@/shared/utils/slugify";

describe("slugify", () => {
  it("lower-cases and joins words with single hyphens", () => {
    expect(slugify("Acme Corp")).toBe("acme-corp");
    expect(slugify("  Acme   &   Sons!! ")).toBe("acme-sons");
  });

  it("strips accents", () => {
    expect(slugify("Café Münch")).toBe("cafe-munch");
  });

  it("returns an empty string when nothing usable remains", () => {
    expect(slugify("!!!")).toBe("");
    expect(slugify("")).toBe("");
  });

  it("cuts to the maximum length without a trailing hyphen", () => {
    const slug = slugify(`${"a".repeat(47)} b`);
    expect(slug.length).toBeLessThanOrEqual(48);
    expect(slug.endsWith("-")).toBe(false);
    expect(WorkspaceSlugSchema.safeParse(slug).success).toBe(true);
  });

  it("produces slugs the shared schema accepts", () => {
    expect(WorkspaceSlugSchema.safeParse(slugify("Product Team 2026")).success).toBe(true);
  });
});
