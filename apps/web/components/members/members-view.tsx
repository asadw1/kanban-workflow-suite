/**
 * @file members-view.tsx
 * @description Layout of the members settings page: heading, invite button, refusal message, the
 * roster or its loading, empty and error state, and cursor paging. Presentational.
 */
"use client";

import type { ReactNode } from "react";
import type { AssignableRole, WorkspaceMemberDto } from "shared-types";
import { Button } from "@/components/ui/button";
import { MembersTable } from "@/components/members/members-table";
import { EmptyState } from "@/shared/components/empty-state";
import { ErrorState, type DisplayableError } from "@/shared/components/error-state";
import { LoadingState } from "@/shared/components/loading-state";

/** Props for {@link MembersView}. */
export interface MembersViewProps {
  /** The current page of members; undefined until the first answer arrives. */
  members?: readonly WorkspaceMemberDto[];
  /** Failure to load the list. */
  loadError?: DisplayableError | null;
  /** Retries loading the list. */
  onRetry: () => void;
  /** Roles the caller may change; empty renders a read-only roster. */
  assignableRoles: readonly AssignableRole[];
  /** Called when a role is picked. */
  onRoleChange: (member: WorkspaceMemberDto, role: AssignableRole) => void;
  /** True while a role change is in flight. */
  isChangingRole: boolean;
  /** Server message explaining why the last role change was refused. */
  roleError?: string;
  /** Opens the invite dialog; omit to hide the button. */
  onInvite?: () => void;
  /** Goes to the previous page; omit on the first page. */
  onPreviousPage?: () => void;
  /** Goes to the next page; omit on the last page. */
  onNextPage?: () => void;
  /** True while another page is loading and the old one is still shown. */
  isChangingPage: boolean;
}

/**
 * Renders the members screen.
 *
 * @param props - See {@link MembersViewProps}.
 * @returns The page content.
 */
export function MembersView({
  members,
  loadError,
  onRetry,
  assignableRoles,
  onRoleChange,
  isChangingRole,
  roleError,
  onInvite,
  onPreviousPage,
  onNextPage,
  isChangingPage,
}: MembersViewProps) {
  let roster: ReactNode;
  if (members && members.length > 0) {
    roster = (
      <MembersTable
        members={members}
        assignableRoles={assignableRoles}
        onRoleChange={onRoleChange}
        isChangingRole={isChangingRole}
      />
    );
  } else if (members) {
    roster = <EmptyState title="No members to show" />;
  } else if (loadError) {
    roster = <ErrorState error={loadError} title="Could not load members" onRetry={onRetry} />;
  } else {
    roster = <LoadingState label="Loading members" />;
  }

  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Members</h1>
        {onInvite ? <Button onClick={onInvite}>Invite member</Button> : null}
      </header>
      {roleError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 p-3 text-sm text-destructive"
        >
          {roleError}
        </p>
      ) : null}
      {roster}
      {onPreviousPage || onNextPage ? (
        <nav aria-label="Member pages" className="flex justify-end gap-2">
          <Button
            variant="outline"
            disabled={!onPreviousPage || isChangingPage}
            onClick={onPreviousPage}
          >
            Previous
          </Button>
          <Button variant="outline" disabled={!onNextPage || isChangingPage} onClick={onNextPage}>
            Next
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
