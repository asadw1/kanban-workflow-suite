/**
 * @file role-label.ts
 * @description The display name of each workspace role, shared by badges and role pickers so the
 * wording cannot drift. Formatting only: it says nothing about what a role may do.
 */
import type { Role } from "shared-types";

/** Keyed by the shared `Role`, so adding a role fails typecheck until it is named. */
export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  MEMBER: "Member",
  VIEWER: "Viewer",
};
