/**
 * @file pagination.ts
 * @description Shared pagination constants. Using one object for "the first page" means every
 * screen that lists the same collection (the switcher, the home redirect) shares one cache entry
 * instead of fetching it twice under slightly different keys.
 */
import { DEFAULT_PAGE_SIZE, type PaginationQuery } from "shared-types";

/** The first page at the API's default size. */
export const FIRST_PAGE: PaginationQuery = { limit: DEFAULT_PAGE_SIZE };
