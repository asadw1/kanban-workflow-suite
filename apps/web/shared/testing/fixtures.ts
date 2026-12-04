/**
 * @file fixtures.ts
 * @description Test data builders for API DTOs. They mimic what the server sends so tests
 * exercise the real contract (including the permissions the API computes). The role-to-access
 * table here is test data standing in for the server, not application logic: the web app itself
 * never derives permissions from a role. Excluded from coverage (test support).
 */
import type { AssignableRole, Capability, Role, WorkspaceDto } from "shared-types";

/** What the server reports a role may do. */
interface Access {
  capabilities: Capability[];
  assignableRoles: AssignableRole[];
}

const READ: Capability[] = ["workspace.view", "members.view", "boards.view"];
const CONTRIBUTE: Capability[] = [
  ...READ,
  "boards.create",
  "boards.edit",
  "columns.create",
  "columns.edit",
  "cards.create",
  "cards.edit",
  "cards.delete",
];
// Same order the API reports: member administration sits before the board capabilities.
const ADMINISTER: Capability[] = [
  "workspace.view",
  "members.view",
  "members.invite",
  "members.changeRole",
  "boards.view",
  "boards.create",
  "boards.edit",
  "boards.delete",
  "columns.create",
  "columns.edit",
  "columns.delete",
  "cards.create",
  "cards.edit",
  "cards.delete",
];

/** Access as the API reports it for each role. */
export const ACCESS_BY_ROLE: Readonly<Record<Role, Access>> = {
  OWNER: { capabilities: ADMINISTER, assignableRoles: ["ADMIN", "MEMBER", "VIEWER"] },
  ADMIN: { capabilities: ADMINISTER, assignableRoles: ["MEMBER", "VIEWER"] },
  MEMBER: { capabilities: CONTRIBUTE, assignableRoles: [] },
  VIEWER: { capabilities: READ, assignableRoles: [] },
};

/**
 * Builds a workspace DTO as the API would return it.
 *
 * @param overrides - Fields to change. `capabilities` and `assignableRoles` default to what the
 * server reports for the (possibly overridden) role, and can be overridden to simulate other
 * server answers.
 * @returns A complete DTO.
 */
export function makeWorkspace(overrides: Partial<WorkspaceDto> = {}): WorkspaceDto {
  const role = overrides.role ?? "OWNER";
  return {
    id: "w1",
    name: "Acme",
    slug: "acme",
    role,
    ...ACCESS_BY_ROLE[role],
    ...overrides,
  };
}
