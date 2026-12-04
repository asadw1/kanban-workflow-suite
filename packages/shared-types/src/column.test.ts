/**
 * @file column.test.ts
 * @description Unit tests for the column contracts: title normalisation and bounds, rank
 * validation on moves, and the DTO shape.
 */
import { describe, expect, it } from "vitest";
import {
  ColumnDtoSchema,
  CreateColumnRequestSchema,
  MoveColumnRequestSchema,
  RenameColumnRequestSchema,
  rankInitial,
} from "./index";

const stamp = "2026-12-03T10:00:00.000Z";

const column = {
  id: "c1",
  boardId: "b1",
  title: "To do",
  position: rankInitial(),
  updatedAt: "2026-12-03T10:00:00.000Z",
};

describe("column titles", () => {
  it("trims the title on create and rename", () => {
    expect(CreateColumnRequestSchema.parse({ title: "  Doing " })).toEqual({
      title: "Doing",
    });
    expect(
      RenameColumnRequestSchema.parse({ expectedUpdatedAt: stamp, title: "  Doing " }),
    ).toEqual({ expectedUpdatedAt: stamp, title: "Doing" });
  });

  it("rejects blank and oversized titles on create and rename", () => {
    const rename = (title: string) =>
      RenameColumnRequestSchema.safeParse({ expectedUpdatedAt: stamp, title }).success;
    const create = (title: string) => CreateColumnRequestSchema.safeParse({ title }).success;
    for (const check of [rename, create]) {
      expect(check("   ")).toBe(false);
      expect(check("x".repeat(101))).toBe(false);
      expect(check("x".repeat(100))).toBe(true);
    }
  });

  it("requires a valid concurrency token on rename but not on create", () => {
    expect(RenameColumnRequestSchema.safeParse({ title: "T" }).success).toBe(false);
    expect(
      RenameColumnRequestSchema.safeParse({ expectedUpdatedAt: "later", title: "T" }).success,
    ).toBe(false);
    expect(CreateColumnRequestSchema.safeParse({ title: "T" }).success).toBe(true);
  });

  it("does not accept a client-chosen position on create", () => {
    expect(CreateColumnRequestSchema.parse({ title: "A", position: "m" })).toEqual({ title: "A" });
  });
});

describe("MoveColumnRequestSchema", () => {
  it("accepts a valid rank", () => {
    expect(MoveColumnRequestSchema.safeParse({ position: rankInitial() }).success).toBe(true);
  });

  it("rejects malformed ranks and array indexes", () => {
    expect(MoveColumnRequestSchema.safeParse({ position: "ABC" }).success).toBe(false);
    expect(MoveColumnRequestSchema.safeParse({ position: 3 }).success).toBe(false);
    expect(MoveColumnRequestSchema.safeParse({}).success).toBe(false);
  });
});

describe("ColumnDtoSchema", () => {
  it("accepts a well-formed column", () => {
    expect(ColumnDtoSchema.parse(column)).toEqual(column);
  });

  it("rejects a bad timestamp or position", () => {
    expect(ColumnDtoSchema.safeParse({ ...column, updatedAt: "soon" }).success).toBe(false);
    expect(ColumnDtoSchema.safeParse({ ...column, position: "" }).success).toBe(false);
  });
});

describe("column edit bodies: partial and malformed input", () => {
  it("ignores fields the client may not set, so rename cannot change position or ownership", () => {
    const parsed = RenameColumnRequestSchema.parse({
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
    const parsed = MoveColumnRequestSchema.parse({ position: rankInitial(), title: "sneaky" });
    expect(parsed).toEqual({ position: rankInitial() });
  });

  it.each([
    ["null", { title: null }],
    ["a number", { title: 123 }],
    ["an array", { title: ["a"] }],
    ["an object", { title: { value: "a" } }],
    ["a missing title", {}],
  ])("rejects %s as the title on rename and create", (_label, body) => {
    expect(RenameColumnRequestSchema.safeParse({ expectedUpdatedAt: stamp, ...body }).success).toBe(
      false,
    );
    expect(CreateColumnRequestSchema.safeParse(body).success).toBe(false);
  });

  it.each([null, undefined, "title", 5, []])("rejects a non-object body %j", (body) => {
    expect(RenameColumnRequestSchema.safeParse(body).success).toBe(false);
    expect(MoveColumnRequestSchema.safeParse(body).success).toBe(false);
  });

  it("counts length after trimming, so padding cannot push a valid title over the limit", () => {
    expect(
      RenameColumnRequestSchema.safeParse({
        expectedUpdatedAt: stamp,
        title: ` ${"x".repeat(100)} `,
      }).success,
    ).toBe(true);
  });
});
