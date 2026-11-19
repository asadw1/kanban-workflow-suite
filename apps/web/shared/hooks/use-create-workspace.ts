/**
 * @file use-create-workspace.ts
 * @description Mutation hook for creating a workspace. It keeps the cache coherent so the
 * workspace switcher shows the new workspace immediately and the new workspace page loads
 * without a second request.
 */
"use client";

import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import type { CreateWorkspaceRequest, WorkspaceDto } from "shared-types";
import { useServices } from "@/shared/hooks/use-services";
import type { ApiError } from "@/shared/services/api-error";
import { queryKeys } from "@/shared/services/query-keys";

/**
 * @returns A TanStack mutation; `mutate({ name, slug })` creates a workspace owned by the user.
 * @throws Error outside `AppProviders`.
 * @sideEffects On success seeds the by-slug cache entry with the created workspace and
 * invalidates every cached workspace list. Errors surface as `ApiError` (for example 409
 * `SLUG_TAKEN`).
 */
export function useCreateWorkspace(): UseMutationResult<
  WorkspaceDto,
  ApiError,
  CreateWorkspaceRequest
> {
  const { workspaces } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateWorkspaceRequest) => workspaces.create(input),
    onSuccess: async (created) => {
      queryClient.setQueryData(queryKeys.workspaces.bySlug(created.slug), created);
      // Lists are paginated and ordered by the server, so refetch rather than guess where the
      // new row belongs.
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.lists });
    },
  });
}
