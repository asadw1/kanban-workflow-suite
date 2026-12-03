/**
 * @file board.test.ts
 * @description Unit tests for the board contracts: title normalisation and bounds, rank
 * validation on moves, and the DTO shape.
 */
import { describe, expect, it } from "vitest";
import {
  BoardDtoSchema,
  CreateBoardRequestSchema,
  MoveBoardRequestSchema,
  RenameBoardRequestSchema,
  rankInitial,
} from "./index";

const board = {
  id: "b1",
  workspaceId: "w1",
  title: "Roadmap",
  position: rankInitial(),
  updatedAt: "2026-12-03T10:00:00.000Z",
};

describe("board titles", () => {
  it.each([
    ["create", CreateBoardRequestSchema],
    ["rename", RenameBoardRequestSchema],
  ])("trims the title on %s", (_name, schema) => {
    expect(schema.parse({ title: "  Sprint 1 " })).toEqual({ title: "Sprint 1" });
  });

  it.each([
    ["create", CreateBoardRequestSchema],
    ["rename", RenameBoardRequestSchema],
  ])("rejects blank and oversized titles on %s", (_name, schema) => {
    expect(schema.safeParse({ title: "   " }).success).toBe(false);
    expect(schema.safeParse({ title: "x".repeat(101) }).success).toBe(false);
    expect(schema.safeParse({ title: "x".repeat(100) }).success).toBe(true);
  });

  it("does not accept a client-chosen position on create", () => {
    expect(CreateBoardRequestSchema.parse({ title: "A", position: "m" })).toEqual({ title: "A" });
  });
});

describe("MoveBoardRequestSchema", () => {
  it("accepts a valid rank", () => {
    expect(MoveBoardRequestSchema.safeParse({ position: rankInitial() }).success).toBe(true);
  });

  it("rejects malformed ranks and array indexes", () => {
    expect(MoveBoardRequestSchema.safeParse({ position: "ABC" }).success).toBe(false);
    expect(MoveBoardRequestSchema.safeParse({ position: "m0" }).success).toBe(false);
    expect(MoveBoardRequestSchema.safeParse({ position: 3 }).success).toBe(false);
    expect(MoveBoardRequestSchema.safeParse({}).success).toBe(false);
  });
});

describe("BoardDtoSchema", () => {
  it("accepts a well-formed board", () => {
    expect(BoardDtoSchema.parse(board)).toEqual(board);
  });

  it("rejects a bad timestamp or position", () => {
    expect(BoardDtoSchema.safeParse({ ...board, updatedAt: "yesterday" }).success).toBe(false);
    expect(BoardDtoSchema.safeParse({ ...board, position: "" }).success).toBe(false);
  });
});
