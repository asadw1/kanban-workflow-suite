/**
 * @file card.test.ts
 * @description Unit tests for the card contracts: title and description bounds, optional-field
 * handling on create, the at-least-one-field rule and concurrency token on update, rank
 * validation on moves, and the DTO shape.
 */
import { describe, expect, it } from "vitest";
import {
  CardDtoSchema,
  CreateCardRequestSchema,
  MoveCardRequestSchema,
  UpdateCardRequestSchema,
  rankInitial,
} from "./index";

const stamp = "2026-12-03T10:00:00.000Z";

const card = {
  id: "k1",
  columnId: "c1",
  title: "Write tests",
  description: null,
  position: rankInitial(),
  priority: "MEDIUM",
  dueDate: null,
  assigneeId: null,
  creatorId: "u1",
  updatedAt: stamp,
};

describe("CreateCardRequestSchema", () => {
  it("accepts a title alone and trims it", () => {
    expect(CreateCardRequestSchema.parse({ title: "  Task " })).toEqual({ title: "Task" });
  });

  it("accepts every optional field, including explicit nulls", () => {
    const body = {
      title: "Task",
      description: "Details",
      priority: "URGENT",
      dueDate: stamp,
      assigneeId: "u2",
    };
    expect(CreateCardRequestSchema.parse(body)).toEqual(body);
    expect(
      CreateCardRequestSchema.safeParse({
        title: "T",
        description: null,
        dueDate: null,
        assigneeId: null,
      }).success,
    ).toBe(true);
  });

  it("rejects blank and oversized titles and descriptions", () => {
    expect(CreateCardRequestSchema.safeParse({ title: " " }).success).toBe(false);
    expect(CreateCardRequestSchema.safeParse({ title: "x".repeat(201) }).success).toBe(false);
    expect(
      CreateCardRequestSchema.safeParse({ title: "T", description: "x".repeat(10_001) }).success,
    ).toBe(false);
  });

  it("rejects an unknown priority and a malformed due date", () => {
    expect(CreateCardRequestSchema.safeParse({ title: "T", priority: "NOW" }).success).toBe(false);
    expect(CreateCardRequestSchema.safeParse({ title: "T", dueDate: "tomorrow" }).success).toBe(
      false,
    );
  });

  it("does not accept a client-chosen position", () => {
    expect(CreateCardRequestSchema.parse({ title: "T", position: "m" })).toEqual({ title: "T" });
  });
});

describe("UpdateCardRequestSchema", () => {
  it("accepts a partial change with the concurrency token", () => {
    expect(UpdateCardRequestSchema.parse({ expectedUpdatedAt: stamp, title: " New " })).toEqual({
      expectedUpdatedAt: stamp,
      title: "New",
    });
  });

  it("lets null clear optional fields", () => {
    const body = { expectedUpdatedAt: stamp, description: null, dueDate: null, assigneeId: null };
    expect(UpdateCardRequestSchema.parse(body)).toEqual(body);
  });

  it("requires the concurrency token", () => {
    expect(UpdateCardRequestSchema.safeParse({ title: "New" }).success).toBe(false);
    expect(
      UpdateCardRequestSchema.safeParse({ expectedUpdatedAt: "later", title: "New" }).success,
    ).toBe(false);
  });

  it("rejects a request that changes nothing", () => {
    const result = UpdateCardRequestSchema.safeParse({ expectedUpdatedAt: stamp });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toMatch(/at least one field/);
  });

  it("rejects invalid field values", () => {
    expect(UpdateCardRequestSchema.safeParse({ expectedUpdatedAt: stamp, title: "" }).success).toBe(
      false,
    );
    expect(
      UpdateCardRequestSchema.safeParse({ expectedUpdatedAt: stamp, priority: "x" }).success,
    ).toBe(false);
  });
});

describe("UpdateCardRequestSchema: fields the client may not set", () => {
  it("drops identity, ownership and ordering fields instead of applying them", () => {
    const parsed = UpdateCardRequestSchema.parse({
      expectedUpdatedAt: stamp,
      title: "T",
      id: "other",
      columnId: "c2",
      position: "m",
      creatorId: "u9",
      updatedAt: stamp,
    });
    expect(parsed).toEqual({ expectedUpdatedAt: stamp, title: "T" });
  });

  it("does not let unknown fields alone satisfy the at-least-one-field rule", () => {
    expect(
      UpdateCardRequestSchema.safeParse({ expectedUpdatedAt: stamp, columnId: "c2" }).success,
    ).toBe(false);
  });

  it.each([null, undefined, "x", 5, []])("rejects a non-object body %j", (body) => {
    expect(UpdateCardRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("MoveCardRequestSchema", () => {
  it("accepts a target column and a valid rank", () => {
    expect(
      MoveCardRequestSchema.safeParse({ columnId: "c2", position: rankInitial() }).success,
    ).toBe(true);
  });

  it("rejects malformed ranks, array indexes and a missing column", () => {
    expect(MoveCardRequestSchema.safeParse({ columnId: "c2", position: "ABC" }).success).toBe(
      false,
    );
    expect(MoveCardRequestSchema.safeParse({ columnId: "c2", position: 3 }).success).toBe(false);
    expect(MoveCardRequestSchema.safeParse({ position: rankInitial() }).success).toBe(false);
    expect(MoveCardRequestSchema.safeParse({ columnId: "", position: rankInitial() }).success).toBe(
      false,
    );
  });
});

describe("CardDtoSchema", () => {
  it("accepts a well-formed card", () => {
    expect(CardDtoSchema.parse(card)).toEqual(card);
  });

  it("rejects a bad timestamp, priority or position", () => {
    expect(CardDtoSchema.safeParse({ ...card, updatedAt: "soon" }).success).toBe(false);
    expect(CardDtoSchema.safeParse({ ...card, priority: "NONE" }).success).toBe(false);
    expect(CardDtoSchema.safeParse({ ...card, position: "" }).success).toBe(false);
  });
});
