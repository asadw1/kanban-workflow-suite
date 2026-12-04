/**
 * @file board-view.ts
 * @description Contract of the board-load endpoint, which returns everything a board screen needs
 * in one round trip: the board, a bounded page of its columns, and the first page of cards of each
 * column. Every level is bounded: columns by `columnLimit` and cards per column by `cardLimit`
 * (both capped at {@link MAX_PAGE_SIZE}), so a huge board costs the same as a small one. A column
 * whose cards do not all fit carries a `cards.nextCursor` that continues through the existing
 * per-column cards endpoint; further columns continue with `columns.nextCursor`.
 */
import { z } from "zod";
import { BoardDtoSchema } from "./board";
import { CardDtoSchema } from "./card";
import { ColumnDtoSchema } from "./column";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, pageSchema } from "./pagination";

/** Query-string parameters of the board-load endpoint. */
export const BoardViewQuerySchema = z.object({
  /** Columns per page. */
  columnLimit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  /** `nextCursor` of the previous columns page. */
  columnCursor: z.string().min(1).max(64).optional(),
  /** Cards loaded inline per column. */
  cardLimit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

/** Board-load query, inferred from {@link BoardViewQuerySchema}. */
export type BoardViewQuery = z.infer<typeof BoardViewQuerySchema>;

/** A column together with the first page of its cards. */
export const ColumnViewDtoSchema = ColumnDtoSchema.extend({
  cards: pageSchema(CardDtoSchema),
});

/** Column with cards, inferred from {@link ColumnViewDtoSchema}. */
export type ColumnViewDto = z.infer<typeof ColumnViewDtoSchema>;

/** Response of `GET /workspaces/:workspaceId/boards/:boardId/view`. */
export const BoardViewDtoSchema = z.object({
  board: BoardDtoSchema,
  columns: pageSchema(ColumnViewDtoSchema),
});

/** Board view, inferred from {@link BoardViewDtoSchema}. */
export type BoardViewDto = z.infer<typeof BoardViewDtoSchema>;
