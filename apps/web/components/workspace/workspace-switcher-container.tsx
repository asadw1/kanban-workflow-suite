/**
 * @file workspace-switcher-container.tsx
 * @description Container for the header workspace switcher: loads the caller's workspaces,
 * works out which one is being viewed from the URL, and navigates on selection. It shares the
 * first-page cache entry with the home redirect, so the list is fetched once.
 */
"use client";

import { WorkspaceSwitcher } from "@/components/workspace/workspace-switcher";
import { useNavigation } from "@/shared/hooks/use-navigation";
import { useRefreshStaleWorkspaces } from "@/shared/hooks/use-refresh-stale-workspaces";
import { useWorkspaces } from "@/shared/hooks/use-workspaces";
import { routes } from "@/shared/services/routes";
import { FIRST_PAGE } from "@/shared/utils/pagination";
import { currentWorkspaceSlug } from "@/shared/utils/workspace-slug";

/**
 * Renders the workspace switcher with live data.
 *
 * @returns The switcher.
 * @throws Error outside `AppProviders`.
 */
export function WorkspaceSwitcherContainer() {
  const navigation = useNavigation();
  const { data, isPending, error, refetch } = useWorkspaces(FIRST_PAGE);
  const refreshStale = useRefreshStaleWorkspaces();

  const currentSlug = currentWorkspaceSlug(navigation.pathname);

  return (
    <WorkspaceSwitcher
      workspaces={data?.items ?? []}
      currentSlug={currentSlug}
      isLoading={isPending}
      errorMessage={error?.message}
      onSelect={(slug) => navigation.push(routes.workspace(slug))}
      onCreate={() => navigation.push(routes.newWorkspace)}
      onRetry={() => void refetch()}
      onOpenChange={(open) => {
        if (open) refreshStale();
      }}
    />
  );
}
