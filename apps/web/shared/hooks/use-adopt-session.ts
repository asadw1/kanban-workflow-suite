/**
 * @file use-adopt-session.ts
 * @description The single place that turns a successful login or registration into client
 * state: the user is seeded into the query cache and the access token is handed to the session
 * manager. Login and register share it so both leave the app in an identical state.
 */
"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { AuthResponse } from "shared-types";
import { useServices } from "@/shared/hooks/use-services";
import { queryKeys } from "@/shared/services/query-keys";

/**
 * @returns A function that adopts an auth response as the signed-in session.
 * @throws Error outside `AppProviders`.
 * @sideEffects The returned function writes `queryKeys.auth.me` and sets the access token,
 * which also notifies other tabs.
 */
export function useAdoptSession(): (response: AuthResponse) => void {
  const { session } = useServices();
  const queryClient = useQueryClient();
  return useCallback(
    (response) => {
      // Seed the profile first so that, the moment the status flips to authenticated, any
      // component reading the current user already has data and needs no extra request.
      queryClient.setQueryData(queryKeys.auth.me, response.user);
      session.setAccessToken(response.accessToken);
    },
    [queryClient, session],
  );
}
