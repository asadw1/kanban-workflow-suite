/**
 * @file board-view-cache.ts
 * @description Pure functions that edit a cached {@link BoardViewDto} for optimistic updates
 * and for adopting what the server confirmed. They never mutate their input and never invent
 * server data: an optimistic move only changes `columnId` and `position` (the two fields the
 * move request itself carries), and everything else comes from DTOs the API returned. Siblings
 * are kept in the server's display order, `(position, id)` ascending, so a cache edit renders
 * exactly as a refetch would.
 */
import {
  compareRanks,
  type BoardViewDto,
  type CardDto,
  type ColumnDto,
  type ColumnViewDto,
} from "shared-types";

/** Orders two items the way the API does: by rank, ties broken by id. */
const byPositionThenId = (
  a: { position: string; id: string },
  b: { position: string; id: string },
): number => compareRanks(a.position, b.position) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Returns a copy of the view with `edit` applied to every column. */
function mapColumns(
  view: BoardViewDto,
  edit: (column: ColumnViewDto) => ColumnViewDto,
): BoardViewDto {
  return { ...view, columns: { ...view.columns, items: view.columns.items.map(edit) } };
}

/** Returns a copy of the column with its cards replaced, keeping the page cursor. */
function withCards(column: ColumnViewDto, items: CardDto[]): ColumnViewDto {
  return { ...column, cards: { ...column.cards, items } };
}

/** Removes a card from whichever loaded column holds it. */
function withoutCard(view: BoardViewDto, cardId: string): BoardViewDto {
  return mapColumns(view, (column) =>
    column.cards.items.some((card) => card.id === cardId)
      ? withCards(
          column,
          column.cards.items.filter((card) => card.id !== cardId),
        )
      : column,
  );
}

/** Inserts a card into its column (if that column is loaded), keeping display order. */
function withCard(view: BoardViewDto, card: CardDto): BoardViewDto {
  return mapColumns(view, (column) =>
    column.id === card.columnId
      ? withCards(column, [...column.cards.items, card].sort(byPositionThenId))
      : column,
  );
}

/**
 * Optimistically moves a card.
 *
 * @param view - Cached board view.
 * @param cardId - Card being moved.
 * @param columnId - Target column.
 * @param position - New rank the client computed.
 * @returns A new view with the card in place, or the same view when the card is not loaded
 * (nothing to show moving). If the target column is not loaded the card simply leaves the
 * source column; the server response or a refetch reconciles the rest.
 */
export function applyCardMove(
  view: BoardViewDto,
  cardId: string,
  columnId: string,
  position: string,
): BoardViewDto {
  const card = view.columns.items
    .flatMap((column) => column.cards.items)
    .find((c) => c.id === cardId);
  if (!card) return view;
  return withCard(withoutCard(view, cardId), { ...card, columnId, position });
}

/**
 * Optimistically moves a column.
 *
 * @param view - Cached board view.
 * @param columnId - Column being moved.
 * @param position - New rank the client computed.
 * @returns A new view with the columns re-ordered, or the same view when the column is not loaded.
 */
export function applyColumnMove(
  view: BoardViewDto,
  columnId: string,
  position: string,
): BoardViewDto {
  if (!view.columns.items.some((column) => column.id === columnId)) return view;
  const items = view.columns.items
    .map((column) => (column.id === columnId ? { ...column, position } : column))
    .sort(byPositionThenId);
  return { ...view, columns: { ...view.columns, items } };
}

/**
 * Adopts a card as the server stored it (after a create, edit or move). Removes any copy first,
 * so a card the server placed elsewhere than requested ends up in exactly one column.
 *
 * @param view - Cached board view.
 * @param card - Card DTO from the API.
 * @returns A new view.
 */
export function upsertCard(view: BoardViewDto, card: CardDto): BoardViewDto {
  return withCard(withoutCard(view, card.id), card);
}

/**
 * Adopts a column as the server stored it, keeping the cards already loaded in it.
 *
 * @param view - Cached board view.
 * @param column - Column DTO from the API.
 * @returns A new view; a column not yet in the cache is added empty.
 */
export function upsertColumn(view: BoardViewDto, column: ColumnDto): BoardViewDto {
  const existing = view.columns.items.find((item) => item.id === column.id);
  const next: ColumnViewDto = existing
    ? { ...existing, ...column }
    : { ...column, cards: { items: [], nextCursor: null } };
  const items = [...view.columns.items.filter((item) => item.id !== column.id), next].sort(
    byPositionThenId,
  );
  return { ...view, columns: { ...view.columns, items } };
}

/**
 * Drops a deleted card from the view.
 *
 * @param view - Cached board view.
 * @param cardId - Deleted card.
 * @returns A new view.
 */
export function removeCardFromView(view: BoardViewDto, cardId: string): BoardViewDto {
  return withoutCard(view, cardId);
}

/**
 * Drops a deleted column (and with it its cards) from the view.
 *
 * @param view - Cached board view.
 * @param columnId - Deleted column.
 * @returns A new view.
 */
export function removeColumnFromView(view: BoardViewDto, columnId: string): BoardViewDto {
  return {
    ...view,
    columns: {
      ...view.columns,
      items: view.columns.items.filter((column) => column.id !== columnId),
    },
  };
}
