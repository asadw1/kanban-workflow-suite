/**
 * @file use-login.ts
 * @description Mutation hook for signing in. On success it adopts the returned session; the
 * caller decides where to navigate and how to present a failure.
 */
"use client";

import { useMutation, type UseMutationResult } from "@tanstack/react-query";
import type { AuthResponse, LoginRequest } from "shared-types";
import { useAdoptSession } from "@/shared/hooks/use-adopt-session";
import { useServices } from "@/shared/hooks/use-services";
import type { ApiError } from "@/shared/services/api-error";

/**
 * @returns A TanStack mutation; `mutate(credentials)` signs in.
 * @throws Error outside `AppProviders`.
 * @sideEffects On success sets the access token and seeds the current-user cache. Errors surface
 * as `ApiError` in `mutation.error` (for example 401 `INVALID_CREDENTIALS`, 429 `RATE_LIMITED`).
 */
export function useLogin(): UseMutationResult<AuthResponse, ApiError, LoginRequest> {
  const { auth } = useServices();
  const adopt = useAdoptSession();
  return useMutation({
    mutationFn: (credentials: LoginRequest) => auth.login(credentials),
    onSuccess: adopt,
  });
}
