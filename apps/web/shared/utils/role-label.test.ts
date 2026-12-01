/**
 * @file role-label.test.ts
 * @description Tests that every shared role has a display name.
 */
import { RoleSchema } from "shared-types";
import { describe, expect, it } from "vitest";
import { ROLE_LABELS } from "@/shared/utils/role-label";

describe("ROLE_LABELS", () => {
  it("names every role", () => {
    expect(RoleSchema.options.map((role) => ROLE_LABELS[role])).toEqual([
      "Owner",
      "Admin",
      "Member",
      "Viewer",
    ]);
  });
});
