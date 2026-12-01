/**
 * @file members-container.tsx
 * @description Container for the members settings page. It reads the current workspace, shows
 * only the controls its server-reported capabilities allow, runs the list, invite and role-change
 * requests, and keeps the paging position.
 */
"use client";

import { useState } from "react";
import { DEFAULT_PAGE_SIZE, type WorkspaceDto } from "shared-types";
import { InviteMemberDialog } from "@/components/members/invite-member-dialog";
import { MembersView } from "@/components/members/members-view";
import { EmptyState } from "@/shared/components/empty-state";
import { useCurrentWorkspace } from "@/shared/hooks/use-current-workspace";
import { useChangeMemberRole, useInviteMember, useMembers } from "@/shared/hooks/use-members";
import { useNotifier } from "@/shared/hooks/use-notifier";
import { ROLE_LABELS } from "@/shared/utils/role-label";

/** API codes that are about the email the user typed, so they belong on that field. */
const EMAIL_ERROR_CODES: ReadonlySet<string> = new Set(["USER_NOT_FOUND", "ALREADY_MEMBER"]);

/**
 * Renders the members screen of the current workspace.
 *
 * @returns The screen, or a notice when the caller may not view members.
 * @throws Error outside `AppProviders` or `WorkspaceBoundary`.
 * @sideEffects Invites and role changes call the API and show a toast on success.
 */
export function MembersContainer() {
  const workspace = useCurrentWorkspace();

  if (!workspace.capabilities.includes("members.view")) {
    return (
      <EmptyState
        title="Members are not available"
        description="You do not have permission to see the members of this workspace."
      />
    );
  }
  // Keyed so paging, dialog and error state never carry over to another workspace.
  return <MembersScreen key={workspace.id} workspace={workspace} />;
}

/** The screen for one workspace the caller may view. */
function MembersScreen({ workspace }: { workspace: WorkspaceDto }) {
  const notifier = useNotifier();
  // Cursor of every page visited after the first. The API only pages forwards, so going back
  // means returning to an earlier cursor.
  const [cursors, setCursors] = useState<string[]>([]);
  const [inviting, setInviting] = useState(false);

  const list = useMembers(workspace.id, {
    limit: DEFAULT_PAGE_SIZE,
    cursor: cursors[cursors.length - 1],
  });
  const invite = useInviteMember(workspace.id);
  const changeRole = useChangeMemberRole(workspace.id);

  const canInvite = workspace.capabilities.includes("members.invite");
  const canChangeRole = workspace.capabilities.includes("members.changeRole");
  const nextCursor = list.data?.nextCursor;
  const emailError =
    invite.error && EMAIL_ERROR_CODES.has(invite.error.code) ? invite.error.message : undefined;

  /** Closing discards the last failure so a reopened dialog starts clean. */
  const setInviteOpen = (open: boolean) => {
    setInviting(open);
    if (!open) invite.reset();
  };

  /** Moves to another page, dropping a refusal that referred to the page being left. */
  const goTo = (next: string[]) => {
    changeRole.reset();
    setCursors(next);
  };

  return (
    <>
      <MembersView
        members={list.data?.items}
        loadError={list.error}
        onRetry={() => void list.refetch()}
        assignableRoles={canChangeRole ? workspace.assignableRoles : []}
        onRoleChange={(member, role) =>
          changeRole.mutate(
            { memberId: member.id, input: { role } },
            {
              onSuccess: (updated) =>
                notifier.success(`${updated.name} is now ${ROLE_LABELS[updated.role]}.`),
            },
          )
        }
        isChangingRole={changeRole.isPending}
        roleError={changeRole.error?.message}
        onInvite={canInvite ? () => setInviteOpen(true) : undefined}
        onPreviousPage={cursors.length > 0 ? () => goTo(cursors.slice(0, -1)) : undefined}
        onNextPage={nextCursor ? () => goTo([...cursors, nextCursor]) : undefined}
        isChangingPage={list.isPlaceholderData}
      />
      {canInvite ? (
        <InviteMemberDialog
          open={inviting}
          onOpenChange={setInviteOpen}
          assignableRoles={workspace.assignableRoles}
          onSubmit={(values) =>
            invite.mutate(values, {
              onSuccess: (member) => {
                setInviteOpen(false);
                notifier.success(`${member.name} was added to ${workspace.name}.`);
              },
            })
          }
          isSubmitting={invite.isPending}
          emailError={emailError}
          formError={emailError ? undefined : invite.error?.message}
        />
      ) : null}
    </>
  );
}
