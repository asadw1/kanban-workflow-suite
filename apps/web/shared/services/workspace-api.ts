/**
 * @file workspace-api.ts
 * @description Typed client for the workspace endpoints, built on the generic `DataService`.
 * It exposes only what the API supports: list, get by id, get by slug and create. There is no
 * update or delete, so those base operations are intentionally not surfaced.
 */
import {
  WorkspaceDtoSchema,
  type CreateWorkspaceRequest,
  type Page,
  type PaginationQuery,
  type WorkspaceDto,
} from "shared-types";
import { DataService } from "@/shared/services/data-service";
import type { HttpClient } from "@/shared/services/http-client.types";

/** Workspaces are a top-level collection, so they need no path parameters. */
type NoScope = Record<never, never>;

/** Workspace endpoints. */
export class WorkspaceApi extends DataService<typeof WorkspaceDtoSchema, NoScope> {
  /** @param http - Authenticated client. */
  constructor(http: HttpClient) {
    super(http, { entitySchema: WorkspaceDtoSchema, collectionPath: () => "/workspaces" });
  }

  /**
   * Lists the workspaces the caller belongs to.
   *
   * @param query - Cursor pagination parameters.
   * @returns One page, each workspace carrying the caller's role.
   * @throws ApiError.
   */
  list(query: PaginationQuery): Promise<Page<WorkspaceDto>> {
    return this.listPage({}, query);
  }

  /**
   * Fetches a workspace by id.
   *
   * @param id - Workspace id.
   * @returns The workspace.
   * @throws ApiError, for example 404 `WORKSPACE_NOT_FOUND` (also for non-members).
   */
  get(id: string): Promise<WorkspaceDto> {
    return this.getOne({}, id);
  }

  /**
   * Resolves a workspace from its URL slug.
   *
   * @param slug - Slug from the URL.
   * @returns The workspace.
   * @throws ApiError, 404 `WORKSPACE_NOT_FOUND` for unknown slugs and non-members alike.
   */
  getBySlug(slug: string): Promise<WorkspaceDto> {
    return this.http.request(
      { method: "GET", path: `/workspaces/by-slug/${encodeURIComponent(slug)}` },
      WorkspaceDtoSchema,
    );
  }

  /**
   * Creates a workspace; the caller becomes its owner.
   *
   * @param input - Validated form values.
   * @returns The created workspace.
   * @throws ApiError, for example 409 `SLUG_TAKEN`.
   */
  create(input: CreateWorkspaceRequest): Promise<WorkspaceDto> {
    return this.createOne({}, input);
  }
}
