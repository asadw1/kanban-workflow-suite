/**
 * @file capability-policy.ts
 * @description The single authority on what each workspace role may do. The API enforces it (the
 * services require a capability's minimum role before acting) and reports it to clients inside
 * the workspace DTO, so the UI shows exactly the controls the server will honour without
 * carrying any copy of the rules.
 *
 * Today the answer depends only on the caller's role. When rules depend on more (per-board
 * permissions, plan limits, feature flags) this interface becomes an entitlement service behind
 * its own endpoint; callers depend on the interface, so they do not change.
 */
import type { AssignableRole, Capability, Role } from "shared-types";
import { hasAtLeastRole } from "@/security/rbac";

/** What the services need to know about permissions (Interface Segregation). */
export interface CapabilityPolicy {
  /**
   * @param capability - A guarded action.
   * @returns The least privileged role that holds it; pass to the role guard.
   */
  minimumRole(capability: Capability): Role;

  /**
   * @param role - The caller's role in a workspace.
   * @returns Every capability that role holds, in a stable order.
   */
  capabilitiesFor(role: Role): Capability[];

  /**
   * Roles the caller may grant to others and may modify on others. The two sets are identical
   * by design: you can only manage the roles you are allowed to hand out.
   *
   * @param role - The caller's role in a workspace.
   * @returns Assignable roles, empty when the role cannot manage members.
   */
  assignableRoles(role: Role): AssignableRole[];
}

/** Minimum role per capability. Keep in step with `CapabilitySchema` in shared-types. */
const MINIMUM_ROLE: Readonly<Record<Capability, Role>> = {
  "workspace.view": "VIEWER",
  "members.view": "VIEWER",
  "members.invite": "ADMIN",
  "members.changeRole": "ADMIN",
  // Boards: anyone reads, contributors shape the work, only admins destroy it (deleting a board
  // cascades to every column and card, so it is not a contributor action).
  "boards.view": "VIEWER",
  "boards.create": "MEMBER",
  "boards.edit": "MEMBER",
  "boards.delete": "ADMIN",
  // Columns follow boards: viewing a column is covered by `boards.view`; deleting one cascades
  // to its cards, so it needs ADMIN like deleting a board.
  "columns.create": "MEMBER",
  "columns.edit": "MEMBER",
  "columns.delete": "ADMIN",
  // Cards are the unit of day-to-day work, so every contributor may create, change and remove
  // them. Viewing a card is covered by `boards.view`.
  "cards.create": "MEMBER",
  "cards.edit": "MEMBER",
  "cards.delete": "MEMBER",
};

/** Capability names in a fixed order, so DTOs are deterministic. */
const CAPABILITY_ORDER = Object.keys(MINIMUM_ROLE) as Capability[];

/**
 * Roles each role may assign. The OWNER cannot be assigned at all (ownership changes through a
 * dedicated transfer flow), and an ADMIN may not hand out ADMIN: only the OWNER can.
 */
const ASSIGNABLE: Readonly<Record<Role, readonly AssignableRole[]>> = {
  OWNER: ["ADMIN", "MEMBER", "VIEWER"],
  ADMIN: ["MEMBER", "VIEWER"],
  MEMBER: [],
  VIEWER: [],
};

/** Policy driven purely by the caller's workspace role. */
export class RoleCapabilityPolicy implements CapabilityPolicy {
  minimumRole(capability: Capability): Role {
    return MINIMUM_ROLE[capability];
  }

  capabilitiesFor(role: Role): Capability[] {
    return CAPABILITY_ORDER.filter((capability) => hasAtLeastRole(role, MINIMUM_ROLE[capability]));
  }

  assignableRoles(role: Role): AssignableRole[] {
    // Copy so a caller mutating the result cannot change the policy.
    return [...ASSIGNABLE[role]];
  }
}
