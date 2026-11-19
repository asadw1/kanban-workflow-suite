/**
 * @file workspace-slug.test.ts
 * @description Tests reading the workspace slug from a pathname.
 */
import { describe, expect, it } from "vitest";
import { currentWorkspaceSlug } from "@/shared/utils/workspace-slug";

describe("currentWorkspaceSlug", () => {
  it("returns the first segment", () => {
    expect(currentWorkspaceSlug("/acme")).toBe("acme");
    expect(currentWorkspaceSlug("/acme/settings/members")).toBe("acme");
  });

  it("returns undefined at the root", () => {
    expect(currentWorkspaceSlug("/")).toBeUndefined();
    expect(currentWorkspaceSlug("")).toBeUndefined();
  });

  it("returns the reserved word on static pages, which matches no workspace", () => {
    expect(currentWorkspaceSlug("/workspaces/new")).toBe("workspaces");
  });
});
