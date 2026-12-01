/**
 * @file use-members.ts
 * @description Hooks for workspace membership: the paginated member list, inviting a member and
 * changing a role. An invite refetches that workspace's member lists; a role change refetches
 * every workspace query, because it can also alter the permissions the API reports.
 */
"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import type {
  ChangeMemberRoleRequest,
  InviteMemberRequest,
  Page,
  PaginationQuery,
  WorkspaceMemberDto,
} from "shared-types";
import { useIsSignedIn } from "@/shared/hooks/use-is-signed-in";
import { useServices } from "@/shared/hooks/use-services";
import type { ApiError } from "@/shared/services/api-error";
import { queryKeys } from "@/shared/services/query-keys";

/** Variables for {@link useChangeMemberRole}. */
export interface ChangeMemberRoleVariables {
  /** Id of the membership row (not the user id). */
  memberId: string;
  input: ChangeMemberRoleRequest;
}

/**
 * Lists a workspace's members.
 *
 * @param workspaceId - Workspace id.
 * @param query - Cursor pagination parameters.
 * @returns The query for one page of members. While another page of the same workspace loads,
 * the previous page stays in `data` and `isPlaceholderData` is true.
 * @throws Error outside `AppProviders`.
 */
export function useMembers(
  workspaceId: string,
  query: PaginationQuery,
): UseQueryResult<Page<WorkspaceMemberDto>, ApiError> {
  const { members } = useServices();
  const signedIn = useIsSignedIn();
  return useQuery({
    queryKey: queryKeys.workspaces.members(workspaceId, query),
    queryFn: () => members.list(workspaceId, query),
    enabled: signedIn,
    // Keeps the table (and keyboard focus) in place while paging. Restricted to the same
    // workspace so one tenant's roster is never shown under another's page.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === workspaceId ? previous : undefined,
  });
}

/**
 * Invites an existing user to a workspace.
 *
 * @param workspaceId - Workspace the member is added to.
 * @returns A mutation; `mutate({ email, role })`.
 * @throws Error outside `AppProviders`.
 * @sideEffects Invalidates that workspace's member lists. Errors surface as `ApiError` (for
 * example 403 `FORBIDDEN`, 404 `USER_NOT_FOUND`, 409 `ALREADY_MEMBER`).
 */
export function useInviteMember(
  workspaceId: string,
): UseMutationResult<WorkspaceMemberDto, ApiError, InviteMemberRequest> {
  const { members } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: InviteMemberRequest) => members.invite(workspaceId, input),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.allMembers(workspaceId) }),
  });
}

/**
 * Changes a member's role.
 *
 * @param workspaceId - Workspace the member belongs to.
 * @returns A mutation; `mutate({ memberId, input })`.
 * @throws Error outside `AppProviders`.
 * @sideEffects Once the request settles, invalidates every workspace query (member lists and
 * the DTOs carrying `capabilities`); the mutation stays pending until the refetch finishes. The
 * server enforces who may change which role; the UI only hides controls. Errors surface as
 * `ApiError` (for example 403).
 */
export function useChangeMemberRole(
  workspaceId: string,
): UseMutationResult<WorkspaceMemberDto, ApiError, ChangeMemberRoleVariables> {
  const { members } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, input }: ChangeMemberRoleVariables) =>
      members.changeRole(workspaceId, memberId, input),
    // Also on failure: a refusal usually means the cached roster or capabilities are stale.
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.all }),
  });
}
