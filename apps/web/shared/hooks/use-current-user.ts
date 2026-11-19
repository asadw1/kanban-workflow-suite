/**
 * @file use-current-user.ts
 * @description Query hook for the signed-in user's profile. Login and register seed this cache
 * entry, so it normally resolves without a request; after a page reload it fetches `/auth/me`
 * once the session has been restored.
 */
"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import type { UserDto } from "shared-types";
import { useIsSignedIn } from "@/shared/hooks/use-is-signed-in";
import { useServices } from "@/shared/hooks/use-services";
import type { ApiError } from "@/shared/services/api-error";
import { queryKeys } from "@/shared/services/query-keys";

/**
 * @returns The query for the current user; idle while signed out.
 * @throws Error outside `AppProviders`.
 */
export function useCurrentUser(): UseQueryResult<UserDto, ApiError> {
  const { auth } = useServices();
  const signedIn = useIsSignedIn();
  return useQuery({
    queryKey: queryKeys.auth.me,
    queryFn: () => auth.me(),
    enabled: signedIn,
  });
}
