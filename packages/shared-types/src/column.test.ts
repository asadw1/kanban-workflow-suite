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

const column = {
  id: "c1",
  boardId: "b1",
  title: "To do",
  position: rankInitial(),
  updatedAt: "2026-12-03T10:00:00.000Z",
};

describe("column titles", () => {
  it.each([
    ["create", CreateColumnRequestSchema],
    ["rename", RenameColumnRequestSchema],
  ])("trims the title on %s", (_name, schema) => {
    expect(schema.parse({ title: "  Doing " })).toEqual({ title: "Doing" });
  });

  it.each([
    ["create", CreateColumnRequestSchema],
    ["rename", RenameColumnRequestSchema],
  ])("rejects blank and oversized titles on %s", (_name, schema) => {
    expect(schema.safeParse({ title: "  " }).success).toBe(false);
    expect(schema.safeParse({ title: "x".repeat(101) }).success).toBe(false);
    expect(schema.safeParse({ title: "x".repeat(100) }).success).toBe(true);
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
      title: "T",
      position: "m",
      id: "other",
      workspaceId: "w2",
      boardId: "b2",
    });
    expect(parsed).toEqual({ title: "T" });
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
    expect(RenameColumnRequestSchema.safeParse(body).success).toBe(false);
    expect(CreateColumnRequestSchema.safeParse(body).success).toBe(false);
  });

  it.each([null, undefined, "title", 5, []])("rejects a non-object body %j", (body) => {
    expect(RenameColumnRequestSchema.safeParse(body).success).toBe(false);
    expect(MoveColumnRequestSchema.safeParse(body).success).toBe(false);
  });

  it("counts length after trimming, so padding cannot push a valid title over the limit", () => {
    expect(RenameColumnRequestSchema.safeParse({ title: ` ${"x".repeat(100)} ` }).success).toBe(
      true,
    );
  });
});
