/**
 * @file members-table.tsx
 * @description Presentational roster of one page of workspace members. A member's role is shown
 * as a picker when the server allows the caller to modify it, and as a badge otherwise.
 */
"use client";

import type { AssignableRole, WorkspaceMemberDto } from "shared-types";
import { RoleSelect } from "@/components/members/role-select";
import { RoleBadge } from "@/shared/components/role-badge";
import { UserAvatar } from "@/shared/components/user-avatar";

/** Props for {@link MembersTable}. */
export interface MembersTableProps {
  /** Members exactly as the API returned them. */
  members: readonly WorkspaceMemberDto[];
  /**
   * Roles the caller may grant and may modify (`WorkspaceDto.assignableRoles`). Pass an empty
   * list to render the roster read-only. The API re-checks every change.
   */
  assignableRoles: readonly AssignableRole[];
  /** Called when the caller picks a new role for a member. */
  onRoleChange: (member: WorkspaceMemberDto, role: AssignableRole) => void;
  /** Disables the pickers while a change is in flight, so changes cannot overlap. */
  isChangingRole: boolean;
}

/**
 * Renders the members table.
 *
 * @param props - See {@link MembersTableProps}.
 * @returns The table, scrollable sideways on narrow screens.
 */
export function MembersTable({
  members,
  assignableRoles,
  onRoleChange,
  isChangingRole,
}: MembersTableProps) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Workspace members and their roles</caption>
        <thead className="border-b border-border text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-2 font-medium">
              Name
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              Email
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              Role
            </th>
          </tr>
        </thead>
        <tbody>
          {members.map((member) => {
            // `find` both answers "may the caller modify this member?" from the server's list
            // and narrows the role to an assignable one for the picker.
            const editableRole = assignableRoles.find((role) => role === member.role);
            return (
              <tr key={member.id} className="border-b border-border last:border-0">
                <th scope="row" className="px-4 py-3 font-normal">
                  <span className="flex items-center gap-3">
                    {/* The name is printed beside it, so the avatar is hidden from readers. */}
                    <span aria-hidden="true">
                      <UserAvatar name={member.name} imageUrl={member.avatarUrl} />
                    </span>
                    {member.name}
                  </span>
                </th>
                <td className="px-4 py-3 text-muted-foreground">{member.email}</td>
                <td className="px-4 py-3">
                  {editableRole ? (
                    <RoleSelect
                      aria-label={`Role for ${member.name}`}
                      size="sm"
                      value={editableRole}
                      roles={assignableRoles}
                      disabled={isChangingRole}
                      onChange={(role) => onRoleChange(member, role)}
                    />
                  ) : (
                    <RoleBadge role={member.role} />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
