/**
 * @file board-view-cache.test.ts
 * @description Tests the pure board-view cache edits: moves land in display order, inputs are
 * never mutated, unloaded targets and unknown ids are handled, and server-confirmed DTOs replace
 * optimistic copies without duplicating a card.
 */
import { describe, expect, it } from "vitest";
import type { BoardViewDto, CardDto, ColumnViewDto } from "shared-types";
import {
  applyCardMove,
  applyColumnMove,
  removeCardFromView,
  removeColumnFromView,
  upsertCard,
  upsertColumn,
} from "@/shared/services/board-view-cache";

const stamp = "2026-12-03T10:00:00.000Z";

const card = (id: string, columnId: string, position: string): CardDto => ({
  id,
  columnId,
  title: id,
  description: null,
  position,
  priority: "MEDIUM",
  dueDate: null,
  assigneeId: null,
  creatorId: "u1",
  updatedAt: stamp,
});

const column = (
  id: string,
  position: string,
  cards: CardDto[],
  next: string | null = null,
): ColumnViewDto => ({
  id,
  boardId: "b1",
  title: id,
  position,
  updatedAt: stamp,
  cards: { items: cards, nextCursor: next },
});

function view(): BoardViewDto {
  return {
    board: { id: "b1", workspaceId: "w1", title: "B", position: "m", updatedAt: stamp },
    columns: {
      items: [
        column("c1", "d", [card("k1", "c1", "d"), card("k2", "c1", "m")]),
        column("c2", "m", [card("k3", "c2", "m")], "k3"),
      ],
      nextCursor: null,
    },
  };
}

const ids = (v: BoardViewDto, columnId: string) =>
  v.columns.items.find((c) => c.id === columnId)?.cards.items.map((c) => c.id);

describe("applyCardMove", () => {
  it("reorders within a column to the requested rank", () => {
    const moved = applyCardMove(view(), "k1", "c1", "t");
    expect(ids(moved, "c1")).toEqual(["k2", "k1"]);
    expect(moved.columns.items[0]?.cards.items[1]).toMatchObject({ position: "t", columnId: "c1" });
  });

  it("moves across columns, leaving the source and joining the target in order", () => {
    const moved = applyCardMove(view(), "k1", "c2", "a");
    expect(ids(moved, "c1")).toEqual(["k2"]);
    expect(ids(moved, "c2")).toEqual(["k1", "k3"]);
    expect(moved.columns.items[1]?.cards.items[0]?.columnId).toBe("c2");
  });

  it("orders equal ranks by id, as the API does", () => {
    expect(ids(applyCardMove(view(), "k1", "c2", "m"), "c2")).toEqual(["k1", "k3"]);
  });

  it("keeps the other cards, the cursors and the card's updatedAt untouched", () => {
    const moved = applyCardMove(view(), "k1", "c2", "a");
    expect(moved.columns.items[1]?.cards.nextCursor).toBe("k3");
    expect(moved.columns.items[1]?.cards.items[0]?.updatedAt).toBe(stamp);
  });

  it("does not mutate its input", () => {
    const original = view();
    const snapshot = structuredClone(original);
    applyCardMove(original, "k1", "c2", "a");
    expect(original).toEqual(snapshot);
  });

  it("returns the same view for a card that is not loaded", () => {
    const original = view();
    expect(applyCardMove(original, "missing", "c2", "a")).toBe(original);
  });

  it("removes the card from view when the target column is not loaded", () => {
    const moved = applyCardMove(view(), "k1", "elsewhere", "a");
    expect(ids(moved, "c1")).toEqual(["k2"]);
    expect(ids(moved, "c2")).toEqual(["k3"]);
  });
});

describe("applyColumnMove", () => {
  it("re-orders the columns", () => {
    const moved = applyColumnMove(view(), "c1", "t");
    expect(moved.columns.items.map((c) => c.id)).toEqual(["c2", "c1"]);
    expect(moved.columns.items[1]?.cards.items).toHaveLength(2);
  });

  it("returns the same view for an unknown column", () => {
    const original = view();
    expect(applyColumnMove(original, "nope", "t")).toBe(original);
  });
});

describe("upsertCard", () => {
  it("replaces an optimistic copy with the server's, in the column the server chose", () => {
    const optimistic = applyCardMove(view(), "k1", "c2", "a");
    const confirmed = { ...card("k1", "c2", "b"), updatedAt: "2026-12-03T10:00:05.000Z" };
    const next = upsertCard(optimistic, confirmed);
    expect(ids(next, "c2")).toEqual(["k1", "k3"]);
    expect(next.columns.items[1]?.cards.items[0]).toEqual(confirmed);
  });

  it("never leaves a card in two columns", () => {
    const next = upsertCard(view(), card("k1", "c2", "z"));
    expect(ids(next, "c1")).toEqual(["k2"]);
    expect(ids(next, "c2")).toEqual(["k3", "k1"]);
  });

  it("adds a new card to its column", () => {
    expect(ids(upsertCard(view(), card("k9", "c1", "z")), "c1")).toEqual(["k1", "k2", "k9"]);
  });
});

describe("upsertColumn", () => {
  it("updates a known column and keeps its cards", () => {
    const next = upsertColumn(view(), {
      id: "c1",
      boardId: "b1",
      title: "Renamed",
      position: "d",
      updatedAt: "2026-12-03T11:00:00.000Z",
    });
    expect(next.columns.items[0]).toMatchObject({
      title: "Renamed",
      updatedAt: "2026-12-03T11:00:00.000Z",
    });
    expect(ids(next, "c1")).toEqual(["k1", "k2"]);
  });

  it("adds a new column empty, in order", () => {
    const next = upsertColumn(view(), {
      id: "c0",
      boardId: "b1",
      title: "New",
      position: "a",
      updatedAt: stamp,
    });
    expect(next.columns.items.map((c) => c.id)).toEqual(["c0", "c1", "c2"]);
    expect(next.columns.items[0]?.cards).toEqual({ items: [], nextCursor: null });
  });
});

describe("removals", () => {
  it("removes a card", () => {
    expect(ids(removeCardFromView(view(), "k2"), "c1")).toEqual(["k1"]);
  });

  it("removes a column with its cards", () => {
    expect(removeColumnFromView(view(), "c1").columns.items.map((c) => c.id)).toEqual(["c2"]);
  });
});
