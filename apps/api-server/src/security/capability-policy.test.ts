/**
 * @file capability-policy.test.ts
 * @description Tests the policy for every role: capabilities follow the hierarchy, the owner role
 * is never assignable, an ADMIN cannot hand out ADMIN, and results are copies.
 */
import { CapabilitySchema, type Capability, type Role } from "shared-types";
import { describe, expect, it } from "vitest";
import { RoleCapabilityPolicy } from "@/security/capability-policy";
import { hasAtLeastRole } from "@/security/rbac";

const policy = new RoleCapabilityPolicy();
const ROLES: Role[] = ["VIEWER", "MEMBER", "ADMIN", "OWNER"];
const CAPABILITIES = CapabilitySchema.options as Capability[];

describe("minimumRole", () => {
  it("defines a minimum role for every capability the contract names", () => {
    for (const capability of CAPABILITIES) {
      expect(ROLES, capability).toContain(policy.minimumRole(capability));
    }
  });

  it("requires ADMIN to administer members and VIEWER to look", () => {
    expect(policy.minimumRole("members.invite")).toBe("ADMIN");
    expect(policy.minimumRole("members.changeRole")).toBe("ADMIN");
    expect(policy.minimumRole("workspace.view")).toBe("VIEWER");
    expect(policy.minimumRole("members.view")).toBe("VIEWER");
  });

  it("lets viewers see boards, members shape them and only admins delete them", () => {
    expect(policy.minimumRole("boards.view")).toBe("VIEWER");
    expect(policy.minimumRole("boards.create")).toBe("MEMBER");
    expect(policy.minimumRole("boards.edit")).toBe("MEMBER");
    expect(policy.minimumRole("boards.delete")).toBe("ADMIN");
  });

  it("lets members shape columns and only admins delete them", () => {
    expect(policy.minimumRole("columns.create")).toBe("MEMBER");
    expect(policy.minimumRole("columns.edit")).toBe("MEMBER");
    expect(policy.minimumRole("columns.delete")).toBe("ADMIN");
  });

  it("lets every contributor work on cards but not viewers", () => {
    expect(policy.minimumRole("cards.create")).toBe("MEMBER");
    expect(policy.minimumRole("cards.edit")).toBe("MEMBER");
    expect(policy.minimumRole("cards.delete")).toBe("MEMBER");
  });
});

describe("capabilitiesFor", () => {
  it("grants exactly the capabilities whose minimum role the caller meets", () => {
    for (const role of ROLES) {
      const expected = CAPABILITIES.filter((c) => hasAtLeastRole(role, policy.minimumRole(c)));
      expect(policy.capabilitiesFor(role), role).toEqual(expected);
    }
  });

  it("gives viewers read-only capabilities", () => {
    expect(policy.capabilitiesFor("VIEWER")).toEqual([
      "workspace.view",
      "members.view",
      "boards.view",
    ]);
  });

  it("lets members work on boards but not administer members or delete boards", () => {
    expect(policy.capabilitiesFor("MEMBER")).toEqual([
      "workspace.view",
      "members.view",
      "boards.view",
      "boards.create",
      "boards.edit",
      "columns.create",
      "columns.edit",
      "cards.create",
      "cards.edit",
      "cards.delete",
    ]);
  });

  it("gives admins and owners every capability", () => {
    expect(policy.capabilitiesFor("ADMIN")).toEqual(CAPABILITIES);
    expect(policy.capabilitiesFor("OWNER")).toEqual(CAPABILITIES);
  });
});

describe("assignableRoles", () => {
  it("lets the owner hand out every assignable role", () => {
    expect(policy.assignableRoles("OWNER")).toEqual(["ADMIN", "MEMBER", "VIEWER"]);
  });

  it("stops an admin handing out ADMIN", () => {
    expect(policy.assignableRoles("ADMIN")).toEqual(["MEMBER", "VIEWER"]);
  });

  it("gives members and viewers nothing to assign", () => {
    expect(policy.assignableRoles("MEMBER")).toEqual([]);
    expect(policy.assignableRoles("VIEWER")).toEqual([]);
  });

  it("never offers OWNER, so ownership cannot be granted through invites or role changes", () => {
    for (const role of ROLES) {
      expect(policy.assignableRoles(role)).not.toContain("OWNER");
    }
  });

  it("only offers roles to callers who hold the member-management capabilities", () => {
    for (const role of ROLES) {
      const manages = policy.capabilitiesFor(role).includes("members.changeRole");
      expect(policy.assignableRoles(role).length > 0, role).toBe(manages);
    }
  });

  it("returns a copy, so callers cannot change the policy", () => {
    policy.assignableRoles("OWNER").pop();
    expect(policy.assignableRoles("OWNER")).toEqual(["ADMIN", "MEMBER", "VIEWER"]);
  });
});
