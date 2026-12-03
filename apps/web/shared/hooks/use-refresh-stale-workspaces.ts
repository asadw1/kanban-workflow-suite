/**
 * @file use-refresh-stale-workspaces.ts
 * @description Lets a surface that lists workspaces (the switcher, the command palette) refresh
 * the list when the user opens it, so a workspace added elsewhere (another tab, an invite, a
 * seed run) appears without a page reload.
 */
"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { queryKeys } from "@/shared/services/query-keys";

/**
 * @returns A function that refetches every mounted workspace list whose cache entry is stale.
 * @throws Error outside `AppProviders`.
 * @sideEffects The returned function may issue `GET /workspaces` requests.
 */
export function useRefreshStaleWorkspaces(): () => void {
  const queryClient = useQueryClient();

  return useCallback(() => {
    // `stale: true` honours the client's staleTime, so rapidly reopening a surface does not
    // hit the API on every open. `active` skips lists nobody is rendering. The refetch is
    // fire-and-forget: the surface keeps showing the cached rows and updates in place, and
    // a failure is already surfaced by the query's own error state. Errored lists are skipped
    // on purpose: a failed query always counts as stale, so refetching it here would silently
    // retry right after a failure (for example a 429) and hide the error and its explicit
    // "Try again" action.
    void queryClient.refetchQueries({
      queryKey: queryKeys.workspaces.lists,
      stale: true,
      type: "active",
      predicate: (query) => query.state.status === "success",
    });
  }, [queryClient]);
}
