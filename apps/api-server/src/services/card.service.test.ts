/**
 * @file card.service.test.ts
 * @description Unit tests for CardService with faked Prisma, RBAC guard and ordering: capability
 * enforcement per role, the card -> column -> board -> workspace scoping chain (cross-tenant
 * rejection), assignee membership, append-at-end positioning, optimistic-concurrency edits,
 * collision-corrected moves across columns, pagination and audit entries in the transaction.
 */
import { describe, expect, it, vi } from "vitest";
import { MAX_RANK_LENGTH, rankAfter, rankInitial, type Role } from "shared-types";
import { AppError } from "@/errors/app-error";
import { RoleCapabilityPolicy } from "@/security/capability-policy";
import { hasAtLeastRole } from "@/security/rbac";
import { CardService, type CardOrdering, type CardPrisma } from "@/services/card.service";
import type { WorkspaceRoleGuard } from "@/services/workspace-access.service";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const LATER = new Date("2026-12-03T11:00:00.000Z");

/** A stored card row (with the joined column); override what a test cares about. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "k1",
    columnId: "c1",
    title: "Write tests",
    description: null,
    position: "m",
    priority: "MEDIUM",
    dueDate: null,
    assigneeId: null,
    creatorId: "u1",
    updatedAt: NOW,
    column: { boardId: "b1" },
    ...overrides,
  };
}

/** Builds a service whose guard behaves like the real one for `role`. */
function setup(role: Role | "outsider" = "OWNER") {
  const db = {
    column: { findFirst: vi.fn(async () => ({ id: "c1" }) as { id: string } | null) },
    card: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 1 })),
      delete: vi.fn(),
    },
    workspaceMember: { findUnique: vi.fn(async () => ({ id: "m1" }) as { id: string } | null) },
    activityLog: { create: vi.fn(async () => ({})) },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
  };
  const guard: WorkspaceRoleGuard = {
    requireRole: vi.fn(async (_user, _workspace, minimum) => {
      if (role === "outsider") {
        throw new AppError(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
      }
      if (!hasAtLeastRole(role, minimum)) throw new AppError(403, "FORBIDDEN", "Forbidden.");
      return role;
    }),
  };
  const ordering = {
    resolve: vi.fn<CardOrdering["resolve"]>(async (_scope, _id, requested) => ({
      position: requested,
      corrected: false,
    })),
  };
  const service = new CardService({
    prisma: db as unknown as CardPrisma,
    guard,
    policy: new RoleCapabilityPolicy(),
    ordering,
  });
  return { service, db, ordering };
}

/** Asserts a promise rejects with the given status and code. */
async function expectAppError(promise: Promise<unknown>, statusCode: number, code?: string) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect(error).toMatchObject({ statusCode, ...(code && { code }) });
}

describe("list", () => {
  it("returns cards ordered by position then id, with a cursor when more exist", async () => {
    const { service, db } = setup("VIEWER");
    db.card.findMany.mockResolvedValue([
      row({ id: "k1", position: "a" }),
      row({ id: "k2", position: "b" }),
      row({ id: "k3", position: "c" }),
    ]);

    const result = await service.list("u1", "w1", "b1", "c1", { limit: 2 });

    expect(db.card.findMany).toHaveBeenCalledWith({
      where: { columnId: "c1" },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      take: 3,
    });
    expect(result.items.map((c) => c.id)).toEqual(["k1", "k2"]);
    expect(result.nextCursor).toBe("k2");
    expect(result.items[0]).not.toHaveProperty("column");
  });

  it("continues after the cursor", async () => {
    const { service, db } = setup("VIEWER");
    db.card.findMany.mockResolvedValue([]);
    await service.list("u1", "w1", "b1", "c1", { limit: 5, cursor: "k2" });
    expect(db.card.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: { id: "k2" }, skip: 1 }),
    );
  });

  it("proves the column is on the board and in the workspace first", async () => {
    const { service, db } = setup("VIEWER");
    db.column.findFirst.mockResolvedValue(null);
    await expectAppError(
      service.list("u1", "w1", "b1", "foreign", { limit: 5 }),
      404,
      "COLUMN_NOT_FOUND",
    );
    expect(db.column.findFirst).toHaveBeenCalledWith({
      where: { id: "foreign", boardId: "b1", board: { workspaceId: "w1" } },
      select: { id: true },
    });
    expect(db.card.findMany).not.toHaveBeenCalled();
  });

  it("rejects non-members without touching the tables", async () => {
    const { service, db } = setup("outsider");
    await expectAppError(
      service.list("u1", "w1", "b1", "c1", { limit: 5 }),
      404,
      "WORKSPACE_NOT_FOUND",
    );
    expect(db.column.findFirst).not.toHaveBeenCalled();
  });
});

describe("get", () => {
  it("returns the card as a DTO without leaking the joined column", async () => {
    const { service, db } = setup("VIEWER");
    db.card.findFirst.mockResolvedValue(row({ dueDate: LATER, assigneeId: "u2" }));
    expect(await service.get("u1", "w1", "k1")).toEqual({
      id: "k1",
      columnId: "c1",
      title: "Write tests",
      description: null,
      position: "m",
      priority: "MEDIUM",
      dueDate: LATER.toISOString(),
      assigneeId: "u2",
      creatorId: "u1",
      updatedAt: NOW.toISOString(),
    });
  });

  it("scopes the lookup through column, board and workspace", async () => {
    const { service, db } = setup("VIEWER");
    db.card.findFirst.mockResolvedValue(null);
    await expectAppError(service.get("u1", "w1", "foreign"), 404, "CARD_NOT_FOUND");
    expect(db.card.findFirst).toHaveBeenCalledWith({
      where: { id: "foreign", column: { board: { workspaceId: "w1" } } },
      include: { column: { select: { boardId: true } } },
    });
  });

  it("rejects non-members", async () => {
    const { service } = setup("outsider");
    await expectAppError(service.get("u1", "w1", "k1"), 404, "WORKSPACE_NOT_FOUND");
  });
});

describe("create", () => {
  it("gives the first card the initial rank and records the caller as creator", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(null);
    db.card.create.mockImplementation(async ({ data }) => row({ ...data, id: "k1" }));

    const result = await service.create("u1", "w1", "b1", "c1", { title: "Task" });

    expect(ordering.resolve).toHaveBeenCalledWith(
      { entity: "card", parentId: "c1" },
      "",
      rankInitial(),
    );
    expect(db.card.create).toHaveBeenCalledWith({
      data: {
        columnId: "c1",
        creatorId: "u1",
        position: rankInitial(),
        title: "Task",
        description: null,
        dueDate: null,
        assigneeId: null,
      },
    });
    expect(result.position).toBe(rankInitial());
  });

  it("appends after the current last card and stores optional fields", async () => {
    const { service, db } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue({ position: "m" });
    db.card.create.mockImplementation(async ({ data }) => row({ ...data }));

    const result = await service.create("u1", "w1", "b1", "c1", {
      title: "Task",
      description: "Details",
      priority: "URGENT",
      dueDate: LATER.toISOString(),
      assigneeId: "u2",
    });

    expect(db.card.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { columnId: "c1" },
        orderBy: [{ position: "desc" }, { id: "desc" }],
      }),
    );
    expect(db.card.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        position: rankAfter("m"),
        description: "Details",
        priority: "URGENT",
        dueDate: LATER,
        assigneeId: "u2",
      }),
    });
    expect(result.position).toBe(rankAfter("m"));
  });

  it("stores the position the ordering service settled on", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue({ position: "m" });
    ordering.resolve.mockResolvedValue({ position: "n5", corrected: true });
    db.card.create.mockImplementation(async ({ data }) => row({ ...data }));

    await service.create("u1", "w1", "b1", "c1", { title: "Task" });

    expect(db.card.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ position: "n5" }),
    });
  });

  it("writes the audit row in the same transaction", async () => {
    const { service, db } = setup("OWNER");
    db.card.findFirst.mockResolvedValue(null);
    db.card.create.mockResolvedValue(row());

    await service.create("u1", "w1", "b1", "c1", { title: "Write tests" });

    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.activityLog.create).toHaveBeenCalledWith({
      data: {
        action: "card:create",
        entityType: "card",
        entityId: "k1",
        details: { columnId: "c1", title: "Write tests" },
        actorId: "u1",
        workspaceId: "w1",
      },
    });
  });

  it("refuses an assignee who is not a workspace member", async () => {
    const { service, db } = setup("MEMBER");
    db.workspaceMember.findUnique.mockResolvedValue(null);
    await expectAppError(
      service.create("u1", "w1", "b1", "c1", { title: "T", assigneeId: "stranger" }),
      400,
      "INVALID_ASSIGNEE",
    );
    expect(db.workspaceMember.findUnique).toHaveBeenCalledWith({
      where: { userId_workspaceId: { userId: "stranger", workspaceId: "w1" } },
      select: { id: true },
    });
    expect(db.card.create).not.toHaveBeenCalled();
  });

  it("answers 409 when the last rank is too long to extend", async () => {
    const { service, db } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue({ position: "z".repeat(MAX_RANK_LENGTH) });
    await expectAppError(
      service.create("u1", "w1", "b1", "c1", { title: "T" }),
      409,
      "POSITION_CONFLICT",
    );
    expect(db.card.create).not.toHaveBeenCalled();
  });

  it("rejects another tenant's column without writing", async () => {
    const { service, db } = setup("MEMBER");
    db.column.findFirst.mockResolvedValue(null);
    await expectAppError(
      service.create("u1", "w1", "b1", "foreign", { title: "T" }),
      404,
      "COLUMN_NOT_FOUND",
    );
    expect(db.card.create).not.toHaveBeenCalled();
  });

  it("denies viewers and non-members before reading or writing anything", async () => {
    for (const [role, status] of [
      ["VIEWER", 403],
      ["outsider", 404],
    ] as const) {
      const { service, db } = setup(role);
      await expectAppError(service.create("u1", "w1", "b1", "c1", { title: "T" }), status);
      expect(db.column.findFirst).not.toHaveBeenCalled();
      expect(db.card.create).not.toHaveBeenCalled();
    }
  });
});

describe("update", () => {
  const stamp = NOW.toISOString();

  it("compare-and-sets on the expected updatedAt and audits the changed fields", async () => {
    const { service, db } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(row());
    db.card.findUniqueOrThrow.mockResolvedValue(row({ title: "New", updatedAt: LATER }));

    const result = await service.update("u1", "w1", "k1", {
      expectedUpdatedAt: stamp,
      title: "New",
      priority: "HIGH",
    });

    expect(db.card.updateMany).toHaveBeenCalledWith({
      where: { id: "k1", updatedAt: NOW },
      data: { title: "New", priority: "HIGH" },
    });
    expect(result.title).toBe("New");
    expect(result.updatedAt).toBe(LATER.toISOString());
    expect(db.activityLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "card:update",
        details: { changed: ["title", "priority"] },
      }),
    });
  });

  it("leaves absent fields untouched and lets null clear optional ones", async () => {
    const { service, db } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(row());
    db.card.findUniqueOrThrow.mockResolvedValue(row());

    await service.update("u1", "w1", "k1", {
      expectedUpdatedAt: stamp,
      description: null,
      dueDate: null,
      assigneeId: null,
    });

    expect(db.card.updateMany).toHaveBeenCalledWith({
      where: { id: "k1", updatedAt: NOW },
      data: { description: null, dueDate: null, assigneeId: null },
    });
    // Clearing the assignee needs no membership lookup.
    expect(db.workspaceMember.findUnique).not.toHaveBeenCalled();
  });

  it("converts a due date to a Date and validates a new assignee", async () => {
    const { service, db } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(row());
    db.card.findUniqueOrThrow.mockResolvedValue(row());

    await service.update("u1", "w1", "k1", {
      expectedUpdatedAt: stamp,
      dueDate: LATER.toISOString(),
      assigneeId: "u2",
    });

    expect(db.workspaceMember.findUnique).toHaveBeenCalled();
    expect(db.card.updateMany).toHaveBeenCalledWith({
      where: { id: "k1", updatedAt: NOW },
      data: { dueDate: LATER, assigneeId: "u2" },
    });
  });

  it("answers 409 STALE_CARD with the current token when the card changed meanwhile", async () => {
    const { service, db } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(row({ updatedAt: LATER }));
    db.card.updateMany.mockResolvedValue({ count: 0 });

    const error = await service
      .update("u1", "w1", "k1", { expectedUpdatedAt: stamp, title: "Mine" })
      .catch((e: unknown) => e);

    expect(error).toMatchObject({
      statusCode: 409,
      code: "STALE_CARD",
      details: { currentUpdatedAt: LATER.toISOString() },
    });
    expect(db.activityLog.create).not.toHaveBeenCalled();
  });

  it("refuses an assignee who is not a workspace member without writing", async () => {
    const { service, db } = setup("MEMBER");
    db.workspaceMember.findUnique.mockResolvedValue(null);
    await expectAppError(
      service.update("u1", "w1", "k1", { expectedUpdatedAt: stamp, assigneeId: "stranger" }),
      400,
      "INVALID_ASSIGNEE",
    );
    expect(db.card.updateMany).not.toHaveBeenCalled();
  });

  it("rejects another tenant's card before comparing tokens", async () => {
    const { service, db } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(null);
    await expectAppError(
      service.update("u1", "w1", "foreign", { expectedUpdatedAt: stamp, title: "X" }),
      404,
      "CARD_NOT_FOUND",
    );
    expect(db.card.updateMany).not.toHaveBeenCalled();
  });

  it("denies viewers", async () => {
    const { service, db } = setup("VIEWER");
    await expectAppError(
      service.update("u1", "w1", "k1", { expectedUpdatedAt: stamp, title: "X" }),
      403,
      "FORBIDDEN",
    );
    expect(db.card.updateMany).not.toHaveBeenCalled();
  });
});

describe("move", () => {
  it("writes only the column and position and audits both ends of the move", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(row({ columnId: "c1", position: "m" }));
    db.card.update.mockResolvedValue(row({ columnId: "c2", position: "q" }));

    const result = await service.move("u1", "w1", "k1", { columnId: "c2", position: "q" });

    // Ordering is resolved in the TARGET column's scope.
    expect(ordering.resolve).toHaveBeenCalledWith({ entity: "card", parentId: "c2" }, "k1", "q");
    expect(db.card.update).toHaveBeenCalledWith({
      where: { id: "k1" },
      data: { columnId: "c2", position: "q" },
    });
    expect(result).toMatchObject({ columnId: "c2", position: "q" });
    expect(db.activityLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "card:move",
        details: { fromColumnId: "c1", toColumnId: "c2", from: "m", to: "q" },
      }),
    });
  });

  it("requires the target column to be on the card's own board", async () => {
    const { service, db } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(row({ column: { boardId: "b1" } }));
    db.card.update.mockResolvedValue(row({ columnId: "c2", position: "q" }));
    await service.move("u1", "w1", "k1", { columnId: "c2", position: "q" });
    expect(db.column.findFirst).toHaveBeenCalledWith({
      where: { id: "c2", boardId: "b1", board: { workspaceId: "w1" } },
      select: { id: true },
    });
  });

  it("rejects a target column outside the board without writing", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(row());
    db.column.findFirst.mockResolvedValue(null);
    await expectAppError(
      service.move("u1", "w1", "k1", { columnId: "foreign", position: "q" }),
      404,
      "COLUMN_NOT_FOUND",
    );
    expect(ordering.resolve).not.toHaveBeenCalled();
    expect(db.card.update).not.toHaveBeenCalled();
  });

  it("persists the corrected position when the ordering service adjusts a collision", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(row());
    ordering.resolve.mockResolvedValue({ position: "q5", corrected: true });
    db.card.update.mockResolvedValue(row({ position: "q5" }));

    await service.move("u1", "w1", "k1", { columnId: "c1", position: "q" });

    expect(db.card.update).toHaveBeenCalledWith({
      where: { id: "k1" },
      data: { columnId: "c1", position: "q5" },
    });
  });

  it("propagates ordering failures without writing", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(row());
    ordering.resolve.mockRejectedValue(new AppError(409, "POSITION_CONFLICT", "Retry."));
    await expectAppError(
      service.move("u1", "w1", "k1", { columnId: "c1", position: "q" }),
      409,
      "POSITION_CONFLICT",
    );
    expect(db.card.update).not.toHaveBeenCalled();
  });

  it("checks ownership before anything else", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(null);
    await expectAppError(
      service.move("u1", "w1", "foreign", { columnId: "c1", position: "q" }),
      404,
      "CARD_NOT_FOUND",
    );
    expect(db.column.findFirst).not.toHaveBeenCalled();
    expect(ordering.resolve).not.toHaveBeenCalled();
  });

  it("denies viewers and non-members", async () => {
    for (const [role, status] of [
      ["VIEWER", 403],
      ["outsider", 404],
    ] as const) {
      const { service, db } = setup(role);
      await expectAppError(
        service.move("u1", "w1", "k1", { columnId: "c1", position: "q" }),
        status,
      );
      expect(db.card.update).not.toHaveBeenCalled();
    }
  });
});

describe("remove", () => {
  it("deletes the card and audits its title in one transaction", async () => {
    const { service, db } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(row({ title: "Gone" }));

    await service.remove("u1", "w1", "k1");

    expect(db.card.delete).toHaveBeenCalledWith({ where: { id: "k1" } });
    expect(db.activityLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "card:delete",
        details: { columnId: "c1", title: "Gone" },
      }),
    });
  });

  it("rejects another tenant's card without deleting", async () => {
    const { service, db } = setup("MEMBER");
    db.card.findFirst.mockResolvedValue(null);
    await expectAppError(service.remove("u1", "w1", "foreign"), 404, "CARD_NOT_FOUND");
    expect(db.card.delete).not.toHaveBeenCalled();
  });

  it("denies viewers", async () => {
    const { service, db } = setup("VIEWER");
    await expectAppError(service.remove("u1", "w1", "k1"), 403, "FORBIDDEN");
    expect(db.card.delete).not.toHaveBeenCalled();
  });
});
