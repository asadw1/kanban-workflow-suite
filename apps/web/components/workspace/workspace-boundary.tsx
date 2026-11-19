/**
 * @file workspace-boundary.tsx
 * @description Resolves the workspace named in the URL and provides it to the pages below. It
 * owns the three non-happy states of every workspace route: loading, "not found" (unknown slug
 * or no access, which the API deliberately does not distinguish) and a retryable error.
 */
"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/shared/components/empty-state";
import { ErrorState } from "@/shared/components/error-state";
import { LoadingState } from "@/shared/components/loading-state";
import { CurrentWorkspaceContext } from "@/shared/hooks/use-current-workspace";
import { useWorkspaceBySlug } from "@/shared/hooks/use-workspaces";
import { routes } from "@/shared/services/routes";

/** Props for {@link WorkspaceBoundary}. */
export interface WorkspaceBoundaryProps {
  /** Workspace slug from the route; already format-validated by the route layout. */
  slug: string;
  /** The workspace pages. */
  children: ReactNode;
}

/**
 * Loads the workspace and renders the children once it is known.
 *
 * @param props - See {@link WorkspaceBoundaryProps}.
 * @returns A loading state, a not-found or error panel, or the children inside the provider.
 * @throws Error outside `AppProviders`.
 */
export function WorkspaceBoundary({ slug, children }: WorkspaceBoundaryProps) {
  const { data, error, refetch } = useWorkspaceBySlug(slug);

  if (data) {
    return (
      <CurrentWorkspaceContext.Provider value={data}>{children}</CurrentWorkspaceContext.Provider>
    );
  }
  if (error?.status === 404) {
    return (
      <EmptyState
        title="Workspace not found"
        description="It may not exist, or you may not have access to it."
        action={
          <Link href={routes.home} className={buttonVariants({ variant: "outline" })}>
            Go to my workspaces
          </Link>
        }
      />
    );
  }
  if (error) {
    return (
      <ErrorState
        error={error}
        title="Could not load this workspace"
        onRetry={() => void refetch()}
      />
    );
  }
  return <LoadingState label="Loading workspace" />;
}
