/**
 * @file board-view.test.ts
 * @description Unit tests for the board-load contract: query defaults and bounds (every level
 * must be capped), coercion from query strings, and the nested response shape.
 */
import { describe, expect, it } from "vitest";
import {
  BoardViewDtoSchema,
  BoardViewQuerySchema,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  rankInitial,
} from "./index";

const stamp = "2026-12-03T10:00:00.000Z";
const board = {
  id: "b1",
  workspaceId: "w1",
  title: "Roadmap",
  position: rankInitial(),
  updatedAt: stamp,
};
const card = {
  id: "k1",
  columnId: "c1",
  title: "Task",
  description: null,
  position: rankInitial(),
  priority: "LOW",
  dueDate: null,
  assigneeId: null,
  creatorId: "u1",
  updatedAt: stamp,
};
const column = {
  id: "c1",
  boardId: "b1",
  title: "To do",
  position: rankInitial(),
  updatedAt: stamp,
  cards: { items: [card], nextCursor: null },
};

describe("BoardViewQuerySchema", () => {
  it("defaults both limits so an unbounded read is impossible", () => {
    expect(BoardViewQuerySchema.parse({})).toEqual({
      columnLimit: DEFAULT_PAGE_SIZE,
      cardLimit: DEFAULT_PAGE_SIZE,
    });
  });

  it("coerces query-string numbers and keeps the cursor", () => {
    expect(
      BoardViewQuerySchema.parse({ columnLimit: "10", cardLimit: "5", columnCursor: "c9" }),
    ).toEqual({ columnLimit: 10, cardLimit: 5, columnCursor: "c9" });
  });

  it.each([
    { columnLimit: "0" },
    { columnLimit: String(MAX_PAGE_SIZE + 1) },
    { cardLimit: "0" },
    { cardLimit: String(MAX_PAGE_SIZE + 1) },
    { cardLimit: "1.5" },
    { cardLimit: "many" },
    { columnCursor: "" },
    { columnCursor: "x".repeat(65) },
  ])("rejects out-of-range or malformed query %j", (query) => {
    expect(BoardViewQuerySchema.safeParse(query).success).toBe(false);
  });

  it("accepts the largest allowed page at both levels", () => {
    expect(
      BoardViewQuerySchema.safeParse({ columnLimit: MAX_PAGE_SIZE, cardLimit: MAX_PAGE_SIZE })
        .success,
    ).toBe(true);
  });
});

describe("BoardViewDtoSchema", () => {
  it("accepts a board with columns and per-column card pages", () => {
    const view = { board, columns: { items: [column], nextCursor: "c1" } };
    expect(BoardViewDtoSchema.parse(view)).toEqual(view);
  });

  it("accepts an empty board", () => {
    const view = { board, columns: { items: [], nextCursor: null } };
    expect(BoardViewDtoSchema.parse(view)).toEqual(view);
  });

  it("rejects a column without its cards page, so the client never has to guess", () => {
    const { cards: _cards, ...bare } = column;
    expect(
      BoardViewDtoSchema.safeParse({ board, columns: { items: [bare], nextCursor: null } }).success,
    ).toBe(false);
  });
});
