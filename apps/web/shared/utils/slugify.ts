/**
 * @file slugify.ts
 * @description Input convenience that suggests a URL slug from a workspace name. It only
 * pre-fills a field the user can edit; the shared `WorkspaceSlugSchema` and the API remain the
 * authority on what is valid, so the result may still be rejected (too short, reserved).
 */

/** Longest slug the shared schema accepts; suggestions are cut to fit. */
const MAX_SLUG_LENGTH = 48;

/**
 * Converts a display name to a slug candidate: accents stripped, lower-cased, every run of
 * other characters collapsed to one hyphen, no leading or trailing hyphen.
 *
 * @param name - Workspace name as typed.
 * @returns A slug candidate, possibly empty or shorter than the minimum.
 */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, "");
}
