/**
 * @file member-api.ts
 * @description Typed client for workspace membership, built on the generic `DataService` with
 * the workspace id as the collection scope. Exposes list, invite and role change; the API has
 * no member removal yet, so none is surfaced.
 */
import {
  WorkspaceMemberDtoSchema,
  type ChangeMemberRoleRequest,
  type InviteMemberRequest,
  type Page,
  type PaginationQuery,
  type WorkspaceMemberDto,
} from "shared-types";
import { DataService } from "@/shared/services/data-service";
import type { HttpClient } from "@/shared/services/http-client.types";

/** Members live under a workspace: `/workspaces/:workspaceId/members`. */
interface MemberScope extends Record<string, string> {
  workspaceId: string;
}

/** Member endpoints. */
export class MemberApi extends DataService<typeof WorkspaceMemberDtoSchema, MemberScope> {
  /** @param http - Authenticated client. */
  constructor(http: HttpClient) {
    super(http, {
      entitySchema: WorkspaceMemberDtoSchema,
      collectionPath: ({ workspaceId }) => `/workspaces/${encodeURIComponent(workspaceId)}/members`,
    });
  }

  /**
   * Lists a workspace's members.
   *
   * @param workspaceId - Workspace id.
   * @param query - Cursor pagination parameters.
   * @returns One page of members.
   * @throws ApiError, for example 404 for non-members.
   */
  list(workspaceId: string, query: PaginationQuery): Promise<Page<WorkspaceMemberDto>> {
    return this.listPage({ workspaceId }, query);
  }

  /**
   * Adds an existing user to the workspace by email.
   *
   * @param workspaceId - Workspace id.
   * @param input - Validated invite form values.
   * @returns The new member.
   * @throws ApiError, for example 403 `FORBIDDEN`, 404 `USER_NOT_FOUND`, 409 `ALREADY_MEMBER`.
   */
  invite(workspaceId: string, input: InviteMemberRequest): Promise<WorkspaceMemberDto> {
    return this.createOne({ workspaceId }, input);
  }

  /**
   * Changes a member's role.
   *
   * @param workspaceId - Workspace id.
   * @param memberId - Id of the membership row (not the user id).
   * @param input - The new role.
   * @returns The updated member.
   * @throws ApiError, for example 403 `FORBIDDEN`, 404 `MEMBER_NOT_FOUND`.
   */
  changeRole(
    workspaceId: string,
    memberId: string,
    input: ChangeMemberRoleRequest,
  ): Promise<WorkspaceMemberDto> {
    return this.updateOne({ workspaceId }, memberId, input);
  }
}
