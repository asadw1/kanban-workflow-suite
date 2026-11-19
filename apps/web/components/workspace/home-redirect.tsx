/**
 * @file home-redirect.tsx
 * @description Behaviour of the `/` route for a signed-in user: send them to a workspace, or to
 * workspace creation when they belong to none. The API decides the order of the list, so the
 * first entry is whatever the server considers first; the client does not sort or filter it.
 */
"use client";

import { useEffect } from "react";
import { ErrorState } from "@/shared/components/error-state";
import { LoadingState } from "@/shared/components/loading-state";
import { useNavigation } from "@/shared/hooks/use-navigation";
import { useWorkspaces } from "@/shared/hooks/use-workspaces";
import { routes } from "@/shared/services/routes";
import { FIRST_PAGE } from "@/shared/utils/pagination";

/**
 * Redirects from `/` once the caller's workspaces are known.
 *
 * @returns A loading state while fetching or redirecting, or a retryable error.
 * @throws Error outside `AppProviders`.
 * @sideEffects Calls `navigation.replace` to the first workspace, or to `/workspaces/new` when
 * the list is empty.
 */
export function HomeRedirect() {
  const navigation = useNavigation();
  const { data, error, refetch } = useWorkspaces(FIRST_PAGE);

  useEffect(() => {
    if (!data) return;
    const [first] = data.items;
    navigation.replace(first ? routes.workspace(first.slug) : routes.newWorkspace);
  }, [data, navigation]);

  if (error) {
    return (
      <main className="mx-auto max-w-md p-8">
        <ErrorState
          error={error}
          title="Could not load your workspaces"
          onRetry={() => void refetch()}
        />
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-md p-8">
      <LoadingState label="Opening your workspace" />
    </main>
  );
}
