/**
 * @file layout.tsx
 * @description Layout of every workspace route (`/{workspaceSlug}/...`). Thin by rule: it
 * rejects slugs that cannot name a workspace and hands the rest to the boundary, which resolves
 * the workspace from the API.
 */
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { WorkspaceSlugSchema } from "shared-types";
import { WorkspaceBoundary } from "@/components/workspace/workspace-boundary";

/** Props Next.js passes to the layout; `params` is a promise in Next.js 15. */
export interface WorkspaceLayoutProps {
  children: ReactNode;
  params: Promise<{ workspaceSlug: string }>;
}

/**
 * Wraps workspace pages in the workspace boundary.
 *
 * @param props - See {@link WorkspaceLayoutProps}.
 * @returns The boundary around the pages.
 * @throws Triggers the Next.js 404 page when the slug is malformed or reserved, without
 * calling the API.
 */
export default async function WorkspaceLayout({ children, params }: WorkspaceLayoutProps) {
  const { workspaceSlug } = await params;
  if (!WorkspaceSlugSchema.safeParse(workspaceSlug).success) notFound();
  return <WorkspaceBoundary slug={workspaceSlug}>{children}</WorkspaceBoundary>;
}
