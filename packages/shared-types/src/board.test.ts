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

const stamp = "2026-12-03T10:00:00.000Z";

const board = {
  id: "b1",
  workspaceId: "w1",
  title: "Roadmap",
  position: rankInitial(),
  updatedAt: "2026-12-03T10:00:00.000Z",
};

describe("board titles", () => {
  it("trims the title on create and rename", () => {
    expect(CreateBoardRequestSchema.parse({ title: "  Sprint 1 " })).toEqual({
      title: "Sprint 1",
    });
    expect(
      RenameBoardRequestSchema.parse({ expectedUpdatedAt: stamp, title: "  Sprint 1 " }),
    ).toEqual({ expectedUpdatedAt: stamp, title: "Sprint 1" });
  });

  it("rejects blank and oversized titles on create and rename", () => {
    const rename = (title: string) =>
      RenameBoardRequestSchema.safeParse({ expectedUpdatedAt: stamp, title }).success;
    const create = (title: string) => CreateBoardRequestSchema.safeParse({ title }).success;
    for (const check of [rename, create]) {
      expect(check("   ")).toBe(false);
      expect(check("x".repeat(101))).toBe(false);
      expect(check("x".repeat(100))).toBe(true);
    }
  });

  it("requires a valid concurrency token on rename but not on create", () => {
    expect(RenameBoardRequestSchema.safeParse({ title: "T" }).success).toBe(false);
    expect(
      RenameBoardRequestSchema.safeParse({ expectedUpdatedAt: "later", title: "T" }).success,
    ).toBe(false);
    expect(CreateBoardRequestSchema.safeParse({ title: "T" }).success).toBe(true);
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

describe("board edit bodies: partial and malformed input", () => {
  it("ignores fields the client may not set, so rename cannot change position or ownership", () => {
    const parsed = RenameBoardRequestSchema.parse({
      expectedUpdatedAt: stamp,
      title: "T",
      position: "m",
      id: "other",
      workspaceId: "w2",
      boardId: "b2",
    });
    expect(parsed).toEqual({ expectedUpdatedAt: stamp, title: "T" });
  });

  it("ignores a smuggled title on a move", () => {
    const parsed = MoveBoardRequestSchema.parse({ position: rankInitial(), title: "sneaky" });
    expect(parsed).toEqual({ position: rankInitial() });
  });

  it.each([
    ["null", { title: null }],
    ["a number", { title: 123 }],
    ["an array", { title: ["a"] }],
    ["an object", { title: { value: "a" } }],
    ["a missing title", {}],
  ])("rejects %s as the title on rename and create", (_label, body) => {
    expect(RenameBoardRequestSchema.safeParse({ expectedUpdatedAt: stamp, ...body }).success).toBe(
      false,
    );
    expect(CreateBoardRequestSchema.safeParse(body).success).toBe(false);
  });

  it.each([null, undefined, "title", 5, []])("rejects a non-object body %j", (body) => {
    expect(RenameBoardRequestSchema.safeParse(body).success).toBe(false);
    expect(MoveBoardRequestSchema.safeParse(body).success).toBe(false);
  });

  it("counts length after trimming, so padding cannot push a valid title over the limit", () => {
    expect(
      RenameBoardRequestSchema.safeParse({
        expectedUpdatedAt: stamp,
        title: ` ${"x".repeat(100)} `,
      }).success,
    ).toBe(true);
  });
});
