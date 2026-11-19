/**
 * @file use-logout.ts
 * @description Mutation hook for signing out. Local sign-out always happens, even when the
 * server call fails, because the user asked to leave and must never be stuck signed in.
 */
"use client";

import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { useServices } from "@/shared/hooks/use-services";
import type { ApiError } from "@/shared/services/api-error";

/**
 * @returns A TanStack mutation; `mutate()` signs out.
 * @throws Error outside `AppProviders`.
 * @sideEffects After the call settles (success or failure) it clears the session in this and
 * every other tab and empties the whole query cache. Clearing the cache is a tenant-isolation
 * measure: the next person to sign in on this browser must never see the previous user's
 * workspaces, members or boards.
 */
export function useLogout(): UseMutationResult<void, ApiError, void> {
  const { auth, session } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => auth.logout(),
    onSettled: () => {
      session.clear();
      queryClient.clear();
    },
  });
}
