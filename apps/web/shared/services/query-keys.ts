/**
 * @file query-keys.ts
 * @description The only place TanStack Query keys are defined. Keys are never written inline,
 * so invalidation targets (`queryKeys.workspaces.all`) and cache reads/writes cannot drift
 * apart. Keys are hierarchical: invalidating a parent key invalidates everything beneath it.
 */
import type { BoardViewQuery, PaginationQuery } from "shared-types";

/** Central query-key factory. */
export const queryKeys = {
  auth: {
    /** The signed-in user's profile. */
    me: ["auth", "me"] as const,
  },
  workspaces: {
    /** Everything about workspaces; invalidate to refetch any workspace query. */
    all: ["workspaces"] as const,
    /** Prefix of every workspace list query, for invalidation after a workspace is created. */
    lists: ["workspaces", "list"] as const,
    list: (query: PaginationQuery) => ["workspaces", "list", query] as const,
    bySlug: (slug: string) => ["workspaces", "slug", slug] as const,
    members: (workspaceId: string, query: PaginationQuery) =>
      ["workspaces", workspaceId, "members", query] as const,
    /** Prefix of every members query of one workspace, for invalidation after a change. */
    allMembers: (workspaceId: string) => ["workspaces", workspaceId, "members"] as const,
  },
  boards: {
    /** Everything about one workspace's boards; invalidate to refetch lists and views. */
    all: (workspaceId: string) => ["boards", workspaceId] as const,
    /** Prefix of every board list page of a workspace. */
    lists: (workspaceId: string) => ["boards", workspaceId, "list"] as const,
    list: (workspaceId: string, query: PaginationQuery) =>
      ["boards", workspaceId, "list", query] as const,
    /** One board with its columns and first cards; the cache the Kanban screen edits. */
    view: (workspaceId: string, boardId: string, query: BoardViewQuery) =>
      ["boards", workspaceId, "view", boardId, query] as const,
    /** Prefix of every view query of one board, whatever its page sizes. */
    views: (workspaceId: string, boardId: string) =>
      ["boards", workspaceId, "view", boardId] as const,
  },
} as const;
