/**
 * @file mappers.ts
 * @description Row-to-DTO mappers shared by the board, column and card services (and the board
 * load, which assembles all three). One place defines what each entity looks like on the wire, so
 * the shapes cannot drift between endpoints. Dates become ISO-8601 strings here; nothing else is
 * reshaped, in line with "the API owns the data contract".
 */
import type { BoardDto, CardDto, ColumnDto, Priority } from "shared-types";

/** A board row as stored. */
export interface BoardRow {
  id: string;
  workspaceId: string;
  title: string;
  position: string;
  updatedAt: Date;
}

/** A column row as stored. */
export interface ColumnRow {
  id: string;
  boardId: string;
  title: string;
  position: string;
  updatedAt: Date;
}

/** A card row as stored. */
export interface CardRow {
  id: string;
  columnId: string;
  title: string;
  description: string | null;
  position: string;
  priority: Priority;
  dueDate: Date | null;
  assigneeId: string | null;
  creatorId: string;
  updatedAt: Date;
}

/**
 * Maps a stored board to its DTO.
 *
 * @param board - Row as read from the database (extra joined fields are ignored).
 * @returns The wire shape.
 */
export function toBoardDto(board: BoardRow): BoardDto {
  return {
    id: board.id,
    workspaceId: board.workspaceId,
    title: board.title,
    position: board.position,
    updatedAt: board.updatedAt.toISOString(),
  };
}

/**
 * Maps a stored column to its DTO.
 *
 * @param column - Row as read from the database (extra joined fields are ignored).
 * @returns The wire shape.
 */
export function toColumnDto(column: ColumnRow): ColumnDto {
  return {
    id: column.id,
    boardId: column.boardId,
    title: column.title,
    position: column.position,
    updatedAt: column.updatedAt.toISOString(),
  };
}

/**
 * Maps a stored card to its DTO.
 *
 * @param card - Row as read from the database (extra joined fields are ignored).
 * @returns The wire shape.
 */
export function toCardDto(card: CardRow): CardDto {
  return {
    id: card.id,
    columnId: card.columnId,
    title: card.title,
    description: card.description,
    position: card.position,
    priority: card.priority,
    dueDate: card.dueDate ? card.dueDate.toISOString() : null,
    assigneeId: card.assigneeId,
    creatorId: card.creatorId,
    updatedAt: card.updatedAt.toISOString(),
  };
}
