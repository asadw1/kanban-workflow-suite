/**
 * @file use-register.ts
 * @description Mutation hook for creating an account. The API signs the new user in, so on
 * success it adopts the returned session exactly as login does.
 */
"use client";

import { useMutation, type UseMutationResult } from "@tanstack/react-query";
import type { AuthResponse, RegisterRequest } from "shared-types";
import { useAdoptSession } from "@/shared/hooks/use-adopt-session";
import { useServices } from "@/shared/hooks/use-services";
import type { ApiError } from "@/shared/services/api-error";

/**
 * @returns A TanStack mutation; `mutate(details)` registers and signs in.
 * @throws Error outside `AppProviders`.
 * @sideEffects On success sets the access token and seeds the current-user cache. Errors surface
 * as `ApiError` (for example 409 `EMAIL_TAKEN`, 429 `RATE_LIMITED`).
 */
export function useRegister(): UseMutationResult<AuthResponse, ApiError, RegisterRequest> {
  const { auth } = useServices();
  const adopt = useAdoptSession();
  return useMutation({
    mutationFn: (details: RegisterRequest) => auth.register(details),
    onSuccess: adopt,
  });
}
