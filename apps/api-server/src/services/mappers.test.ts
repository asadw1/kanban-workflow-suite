/**
 * @file mappers.test.ts
 * @description Unit tests for the shared row-to-DTO mappers: ISO dates, null handling and that
 * joined or extra row fields never leak onto the wire.
 */
import { describe, expect, it } from "vitest";
import { toBoardDto, toCardDto, toColumnDto } from "@/services/mappers";

const at = new Date("2026-12-03T10:00:00.000Z");

describe("toBoardDto", () => {
  it("maps the wire fields and drops anything else", () => {
    const row = {
      id: "b1",
      workspaceId: "w1",
      title: "T",
      position: "m",
      updatedAt: at,
      secret: 1,
    };
    expect(toBoardDto(row)).toEqual({
      id: "b1",
      workspaceId: "w1",
      title: "T",
      position: "m",
      updatedAt: at.toISOString(),
    });
  });
});

describe("toColumnDto", () => {
  it("maps the wire fields and drops joined relations", () => {
    const row = { id: "c1", boardId: "b1", title: "T", position: "m", updatedAt: at, cards: [] };
    expect(toColumnDto(row)).toEqual({
      id: "c1",
      boardId: "b1",
      title: "T",
      position: "m",
      updatedAt: at.toISOString(),
    });
  });
});

describe("toCardDto", () => {
  const base = {
    id: "k1",
    columnId: "c1",
    title: "T",
    description: null,
    position: "m",
    priority: "HIGH" as const,
    dueDate: null,
    assigneeId: null,
    creatorId: "u1",
    updatedAt: at,
  };

  it("keeps nulls as nulls", () => {
    expect(toCardDto(base)).toEqual({ ...base, updatedAt: at.toISOString() });
  });

  it("renders a due date as ISO-8601 and drops joined fields", () => {
    const due = new Date("2027-01-15T09:30:00.000Z");
    // A row read with `include` carries relations; a variable avoids the literal excess check.
    const joined = { ...base, dueDate: due, assigneeId: "u2", column: { boardId: "b1" } };
    const dto = toCardDto(joined);
    expect(dto.dueDate).toBe(due.toISOString());
    expect(dto.assigneeId).toBe("u2");
    expect(dto).not.toHaveProperty("column");
  });
});
