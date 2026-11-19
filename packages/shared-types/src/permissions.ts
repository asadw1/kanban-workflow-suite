/**
 * @file permissions.ts
 * @description The role hierarchy and the capability map, shared by the API and the web app.
 * The API enforces a capability by requiring its minimum role; the web app uses the same map to
 * decide which controls and commands to show. Sharing one table means the UI cannot offer an
 * action the server will refuse because the two tables drifted apart.
 *
 * Security note: the UI use is cosmetic. Hiding a control is never authorization; the server
 * re-checks the caller's role against the database on every request.
 */
import type { Role } from "./workspace";

/** Privilege rank per role; a higher number can do everything a lower one can. */
const ROLE_RANK: Readonly<Record<Role, number>> = {
  VIEWER: 0,
  MEMBER: 1,
  ADMIN: 2,
  OWNER: 3,
};

/**
 * Compares two roles in the hierarchy `OWNER > ADMIN > MEMBER > VIEWER`.
 *
 * @param actual - The role the caller holds.
 * @param minimum - The least privileged role allowed to proceed.
 * @returns True when `actual` is at least as privileged as `minimum`.
 */
export function hasAtLeastRole(actual: Role, minimum: Role): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[minimum];
}

/**
 * The least privileged role that holds each capability. Add a row when a new guarded action is
 * introduced and reference it from the server guard in the same change.
 */
export const CAPABILITY_MINIMUM_ROLE = {
  /** Open a workspace the caller belongs to. */
  "workspace.view": "VIEWER",
  /** See who belongs to a workspace. */
  "members.view": "VIEWER",
  /** Add a member to a workspace. Which roles an ADMIN may grant is a separate server rule. */
  "members.invite": "ADMIN",
  /** Change a member's role. Which targets an ADMIN may change is a separate server rule. */
  "members.changeRole": "ADMIN",
} as const satisfies Record<string, Role>;

/** Name of a guarded action. */
export type Capability = keyof typeof CAPABILITY_MINIMUM_ROLE;

/**
 * Whether a role holds a capability.
 *
 * @param role - The caller's role in the workspace.
 * @param capability - The action to check.
 * @returns True when the role is at least the capability's minimum role.
 */
export function can(role: Role, capability: Capability): boolean {
  return hasAtLeastRole(role, CAPABILITY_MINIMUM_ROLE[capability]);
}
