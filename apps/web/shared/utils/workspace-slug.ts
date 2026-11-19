/**
 * @file workspace-slug.ts
 * @description Reads the workspace slug out of a URL pathname. Workspace pages live at
 * `/{slug}/...`, and slugs that could collide with static routes are reserved by the shared
 * schema, so the first segment is a workspace slug only on workspace pages.
 */

/**
 * @param pathname - URL pathname, for example `/acme/boards`.
 * @returns The first path segment (`acme`), or undefined for `/`. On static pages such as
 * `/workspaces/new` the segment is a reserved word that matches no workspace, which callers
 * treat as "no workspace open".
 */
export function currentWorkspaceSlug(pathname: string): string | undefined {
  return pathname.split("/")[1] || undefined;
}
