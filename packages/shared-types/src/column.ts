/**
 * @file column.ts
 * @description Column contracts shared by `apps/web` and `apps/api-server`: the column DTO and
 * the request bodies for creating, renaming and moving columns. Columns are ordered within a
 * board by a Lexorank `position`; the client only ever sends the position of the one column it
 * moved (see `lexorank.ts`).
 */
import { z } from "zod";
import { rankSchema } from "./lexorank";

/** Column title: trimmed, non-empty and bounded so a column header stays readable. */
export const ColumnTitleSchema = z.string().trim().min(1).max(100);

/** Column as exposed to clients. */
export const ColumnDtoSchema = z.object({
  id: z.string(),
  boardId: z.string(),
  title: z.string(),
  /** Lexorank position among the board columns; sort ascending to display. */
  position: rankSchema,
  /** ISO-8601 timestamp of the last change. */
  updatedAt: z.string().datetime(),
});

/** Column shape, inferred from {@link ColumnDtoSchema}. */
export type ColumnDto = z.infer<typeof ColumnDtoSchema>;

/**
 * Request body for `POST /workspaces/:workspaceId/boards/:boardId/columns`. The server appends
 * the new column at the end, so no position is accepted.
 */
export const CreateColumnRequestSchema = z.object({
  title: ColumnTitleSchema,
});

/** Create-column request body, inferred from {@link CreateColumnRequestSchema}. */
export type CreateColumnRequest = z.infer<typeof CreateColumnRequestSchema>;

/** Request body for renaming a column. */
export const RenameColumnRequestSchema = z.object({
  /** The `updatedAt` of the column as the editor last saw it (the concurrency token). */
  expectedUpdatedAt: z.string().datetime(),
  title: ColumnTitleSchema,
});

/** Rename-column request body, inferred from {@link RenameColumnRequestSchema}. */
export type RenameColumnRequest = z.infer<typeof RenameColumnRequestSchema>;

/**
 * Request body for moving a column. Carries only the moved column's new rank, never an array
 * index, so a reorder is a single-row write. The server may adjust it on a collision and returns
 * the stored column.
 */
export const MoveColumnRequestSchema = z.object({
  position: rankSchema,
});

/** Move-column request body, inferred from {@link MoveColumnRequestSchema}. */
export type MoveColumnRequest = z.infer<typeof MoveColumnRequestSchema>;
