/**
 * @file board.ts
 * @description Board contracts shared by `apps/web` and `apps/api-server`: the board DTO and the
 * request bodies for creating, renaming and moving boards. Boards are ordered within a
 * workspace by a Lexorank `position`; the client only ever sends the position of the one board
 * it moved (see `lexorank.ts`).
 */
import { z } from "zod";
import { rankSchema } from "./lexorank";

/** Board title: trimmed, non-empty and bounded so a list row stays readable. */
export const BoardTitleSchema = z.string().trim().min(1).max(100);

/** Board as exposed to clients. */
export const BoardDtoSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  title: z.string(),
  /** Lexorank position among the workspace boards; sort ascending to display. */
  position: rankSchema,
  /** ISO-8601 timestamp of the last change. */
  updatedAt: z.string().datetime(),
});

/** Board shape, inferred from {@link BoardDtoSchema}. */
export type BoardDto = z.infer<typeof BoardDtoSchema>;

/**
 * Request body for `POST /workspaces/:workspaceId/boards`. The server appends the new board at
 * the end of the list, so no position is accepted: a client cannot pick a rank for an item that
 * does not exist yet.
 */
export const CreateBoardRequestSchema = z.object({
  title: BoardTitleSchema,
});

/** Create-board request body, inferred from {@link CreateBoardRequestSchema}. */
export type CreateBoardRequest = z.infer<typeof CreateBoardRequestSchema>;

/** Request body for `PATCH /workspaces/:workspaceId/boards/:boardId` (rename). */
export const RenameBoardRequestSchema = z.object({
  /** The `updatedAt` of the board as the editor last saw it (the concurrency token). */
  expectedUpdatedAt: z.string().datetime(),
  title: BoardTitleSchema,
});

/** Rename-board request body, inferred from {@link RenameBoardRequestSchema}. */
export type RenameBoardRequest = z.infer<typeof RenameBoardRequestSchema>;

/**
 * Request body for `PUT /workspaces/:workspaceId/boards/:boardId/position`. Carries only the
 * moved board's new rank, never an array index, so a reorder is a single-row write. The server
 * may adjust it on a collision and returns the stored board.
 */
export const MoveBoardRequestSchema = z.object({
  position: rankSchema,
});

/** Move-board request body, inferred from {@link MoveBoardRequestSchema}. */
export type MoveBoardRequest = z.infer<typeof MoveBoardRequestSchema>;
