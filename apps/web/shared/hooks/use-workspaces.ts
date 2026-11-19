/**
 * @file use-workspaces.ts
 * @description Query hooks for reading workspaces: the caller's paginated list and a single
 * workspace resolved from its URL slug. Both stay idle until the session is authenticated.
 */
"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import type { Page, PaginationQuery, WorkspaceDto } from "shared-types";
import { useIsSignedIn } from "@/shared/hooks/use-is-signed-in";
import { useServices } from "@/shared/hooks/use-services";
import type { ApiError } from "@/shared/services/api-error";
import { queryKeys } from "@/shared/services/query-keys";

/**
 * Lists the workspaces the signed-in user belongs to.
 *
 * @param query - Cursor pagination parameters; part of the cache key, so each page is cached.
 * @returns The query for one page.
 * @throws Error outside `AppProviders`.
 */
export function useWorkspaces(
  query: PaginationQuery,
): UseQueryResult<Page<WorkspaceDto>, ApiError> {
  const { workspaces } = useServices();
  const signedIn = useIsSignedIn();
  return useQuery({
    queryKey: queryKeys.workspaces.list(query),
    queryFn: () => workspaces.list(query),
    enabled: signedIn,
  });
}

/**
 * Resolves a workspace from the slug in the URL. An unknown slug and a workspace the user may
 * not access both fail with 404, so the UI cannot tell them apart (by design).
 *
 * @param slug - Workspace slug from the route.
 * @returns The query for the workspace, including the caller's role.
 * @throws Error outside `AppProviders`.
 */
export function useWorkspaceBySlug(slug: string): UseQueryResult<WorkspaceDto, ApiError> {
  const { workspaces } = useServices();
  const signedIn = useIsSignedIn();
  return useQuery({
    queryKey: queryKeys.workspaces.bySlug(slug),
    queryFn: () => workspaces.getBySlug(slug),
    enabled: signedIn,
  });
}
