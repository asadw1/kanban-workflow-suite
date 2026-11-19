/**
 * @file workspace-switcher-container.tsx
 * @description Container for the header workspace switcher: loads the caller's workspaces,
 * works out which one is being viewed from the URL, and navigates on selection. It shares the
 * first-page cache entry with the home redirect, so the list is fetched once.
 */
"use client";

import { WorkspaceSwitcher } from "@/components/workspace/workspace-switcher";
import { useNavigation } from "@/shared/hooks/use-navigation";
import { useWorkspaces } from "@/shared/hooks/use-workspaces";
import { routes } from "@/shared/services/routes";
import { FIRST_PAGE } from "@/shared/utils/pagination";

/**
 * Renders the workspace switcher with live data.
 *
 * @returns The switcher.
 * @throws Error outside `AppProviders`.
 */
export function WorkspaceSwitcherContainer() {
  const navigation = useNavigation();
  const { data, isPending, error, refetch } = useWorkspaces(FIRST_PAGE);

  // The first path segment is the workspace slug on workspace pages. Slugs that collide with
  // static routes (`workspaces`, `login`, ...) are reserved, so on `/workspaces/new` it simply
  // matches nothing and no workspace is shown as current.
  const currentSlug = navigation.pathname.split("/")[1] || undefined;

  return (
    <WorkspaceSwitcher
      workspaces={data?.items ?? []}
      currentSlug={currentSlug}
      isLoading={isPending}
      errorMessage={error?.message}
      onSelect={(slug) => navigation.push(routes.workspace(slug))}
      onCreate={() => navigation.push(routes.newWorkspace)}
      onRetry={() => void refetch()}
    />
  );
}
