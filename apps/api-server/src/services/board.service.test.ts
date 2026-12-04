/**
 * @file board.service.test.ts
 * @description Unit tests for BoardService with faked Prisma, RBAC guard and ordering: capability
 * enforcement per role, cross-tenant rejection, append-at-end positioning, collision-corrected
 * moves, pagination order and audit entries written in the same transaction.
 */
import { describe, expect, it, vi } from "vitest";
import { MAX_RANK_LENGTH, rankAfter, rankInitial, type Role } from "shared-types";
import { AppError } from "@/errors/app-error";
import { RoleCapabilityPolicy } from "@/security/capability-policy";
import { hasAtLeastRole } from "@/security/rbac";
import { BoardService, type BoardOrdering, type BoardPrisma } from "@/services/board.service";
import type { WorkspaceRoleGuard } from "@/services/workspace-access.service";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const LATER = new Date("2026-12-03T11:00:00.000Z");

/** A stored board row; override what a test cares about. */
function row(
  overrides: Partial<Record<"id" | "title" | "position", string>> & { updatedAt?: Date } = {},
) {
  return {
    id: "b1",
    workspaceId: "w1",
    title: "Roadmap",
    position: "m",
    updatedAt: NOW,
    ...overrides,
  };
}

/** The DTO a stored row must map to. */
function dto(overrides: Partial<Record<"id" | "title" | "position", string>> = {}) {
  const { updatedAt, ...rest } = row(overrides);
  return { ...rest, updatedAt: updatedAt.toISOString() };
}

/**
 * Builds a service whose guard behaves like the real one for `role`: a non-member gets 404 and a
 * role below the requested minimum gets 403.
 */
function setup(role: Role | "outsider" = "OWNER") {
  const db = {
    board: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: vi.fn(),
      delete: vi.fn(),
    },
    column: { findMany: vi.fn() },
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
    resolve: vi.fn<BoardOrdering["resolve"]>(async (_scope, _id, requested) => ({
      position: requested,
      corrected: false,
    })),
  };
  const service = new BoardService({
    prisma: db as unknown as BoardPrisma,
    guard,
    policy: new RoleCapabilityPolicy(),
    ordering,
  });
  return { service, db, guard, ordering };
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
  it("returns boards ordered by position then id, with a cursor when more exist", async () => {
    const { service, db } = setup("VIEWER");
    db.board.findMany.mockResolvedValue([
      row({ id: "b1", position: "a" }),
      row({ id: "b2", position: "b" }),
      row({ id: "b3", position: "c" }),
    ]);

    const result = await service.list("u1", "w1", { limit: 2 });

    expect(db.board.findMany).toHaveBeenCalledWith({
      where: { workspaceId: "w1" },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      take: 3,
    });
    expect(result.items.map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(result.nextCursor).toBe("b2");
  });

  it("continues after the cursor", async () => {
    const { service, db } = setup("VIEWER");
    db.board.findMany.mockResolvedValue([]);
    await service.list("u1", "w1", { limit: 5, cursor: "b2" });
    expect(db.board.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: { id: "b2" }, skip: 1 }),
    );
  });

  it("rejects non-members without touching the table", async () => {
    const { service, db } = setup("outsider");
    await expectAppError(service.list("u1", "w1", { limit: 5 }), 404, "WORKSPACE_NOT_FOUND");
    expect(db.board.findMany).not.toHaveBeenCalled();
  });
});

describe("get", () => {
  it("returns the board as a DTO", async () => {
    const { service, db } = setup("VIEWER");
    db.board.findFirst.mockResolvedValue(row());
    expect(await service.get("u1", "w1", "b1")).toEqual(dto());
  });

  it("scopes the lookup to the workspace so another tenant's board is 404", async () => {
    const { service, db } = setup("VIEWER");
    db.board.findFirst.mockResolvedValue(null);
    await expectAppError(service.get("u1", "w1", "foreign"), 404, "BOARD_NOT_FOUND");
    expect(db.board.findFirst).toHaveBeenCalledWith({
      where: { id: "foreign", workspaceId: "w1" },
    });
  });

  it("rejects non-members", async () => {
    const { service } = setup("outsider");
    await expectAppError(service.get("u1", "w1", "b1"), 404, "WORKSPACE_NOT_FOUND");
  });
});

describe("create", () => {
  it("gives the first board the initial rank", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.board.findFirst.mockResolvedValue(null);
    db.board.create.mockImplementation(async ({ data }) => row({ ...data, id: "b1" }));

    const result = await service.create("u1", "w1", { title: "Roadmap" });

    expect(ordering.resolve).toHaveBeenCalledWith(
      { entity: "board", parentId: "w1" },
      "",
      rankInitial(),
    );
    expect(result.position).toBe(rankInitial());
  });

  it("appends after the current last board", async () => {
    const { service, db } = setup("MEMBER");
    db.board.findFirst.mockResolvedValue({ position: "m" });
    db.board.create.mockImplementation(async ({ data }) => row({ ...data, id: "b2" }));

    const result = await service.create("u1", "w1", { title: "Next" });

    expect(db.board.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ position: "desc" }, { id: "desc" }] }),
    );
    expect(result.position).toBe(rankAfter("m"));
  });

  it("stores the position the ordering service settled on", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.board.findFirst.mockResolvedValue({ position: "m" });
    ordering.resolve.mockResolvedValue({ position: "n5", corrected: true });
    db.board.create.mockImplementation(async ({ data }) => row({ ...data }));

    await service.create("u1", "w1", { title: "Next" });

    expect(db.board.create).toHaveBeenCalledWith({
      data: { workspaceId: "w1", title: "Next", position: "n5" },
    });
  });

  it("writes the audit row in the same transaction", async () => {
    const { service, db } = setup("OWNER");
    db.board.findFirst.mockResolvedValue(null);
    db.board.create.mockResolvedValue(row());

    await service.create("u1", "w1", { title: "Roadmap" });

    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.activityLog.create).toHaveBeenCalledWith({
      data: {
        action: "board:create",
        entityType: "board",
        entityId: "b1",
        details: { title: "Roadmap" },
        actorId: "u1",
        workspaceId: "w1",
      },
    });
  });

  it("answers 409 when the last rank is too long to extend", async () => {
    const { service, db } = setup("MEMBER");
    db.board.findFirst.mockResolvedValue({ position: "z".repeat(MAX_RANK_LENGTH) });
    await expectAppError(service.create("u1", "w1", { title: "X" }), 409, "POSITION_CONFLICT");
    expect(db.board.create).not.toHaveBeenCalled();
  });

  it("denies viewers and non-members before reading or writing anything", async () => {
    for (const [role, status] of [
      ["VIEWER", 403],
      ["outsider", 404],
    ] as const) {
      const { service, db } = setup(role);
      await expectAppError(service.create("u1", "w1", { title: "X" }), status);
      expect(db.board.findFirst).not.toHaveBeenCalled();
      expect(db.board.create).not.toHaveBeenCalled();
    }
  });
});

const STAMP = NOW.toISOString();

describe("rename", () => {
  it("compare-and-sets on the expected updatedAt and audits the change in one transaction", async () => {
    const { service, db } = setup("MEMBER");
    db.board.findFirst.mockResolvedValue(row({ title: "Old" }));
    db.board.findUniqueOrThrow.mockResolvedValue(row({ title: "New", updatedAt: LATER }));

    const result = await service.rename("u1", "w1", "b1", {
      expectedUpdatedAt: STAMP,
      title: "New",
    });

    expect(db.board.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", updatedAt: NOW },
      data: { title: "New" },
    });
    expect(result.title).toBe("New");
    expect(result.updatedAt).toBe(LATER.toISOString());
    expect(db.activityLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "board:rename",
        details: { from: "Old", to: "New" },
      }),
    });
  });

  it("answers 409 STALE_BOARD with the current token when it changed meanwhile, writing no audit row", async () => {
    const { service, db } = setup("MEMBER");
    db.board.findFirst.mockResolvedValue(row({ updatedAt: LATER }));
    db.board.updateMany.mockResolvedValue({ count: 0 });

    const error = await service
      .rename("u1", "w1", "b1", { expectedUpdatedAt: STAMP, title: "New" })
      .catch((e: unknown) => e);

    expect(error).toMatchObject({
      statusCode: 409,
      code: "STALE_BOARD",
      details: { currentUpdatedAt: LATER.toISOString() },
    });
    expect(db.activityLog.create).not.toHaveBeenCalled();
    expect(db.board.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it("rejects another tenant's board before comparing tokens", async () => {
    const { service, db } = setup("MEMBER");
    db.board.findFirst.mockResolvedValue(null);
    await expectAppError(
      service.rename("u1", "w1", "foreign", { expectedUpdatedAt: STAMP, title: "X" }),
      404,
      "BOARD_NOT_FOUND",
    );
    expect(db.board.findFirst).toHaveBeenCalledWith({
      where: { id: "foreign", workspaceId: "w1" },
    });
    expect(db.board.updateMany).not.toHaveBeenCalled();
    expect(db.activityLog.create).not.toHaveBeenCalled();
  });

  it("denies viewers", async () => {
    const { service, db } = setup("VIEWER");
    await expectAppError(
      service.rename("u1", "w1", "b1", { expectedUpdatedAt: STAMP, title: "X" }),
      403,
      "FORBIDDEN",
    );
    expect(db.board.updateMany).not.toHaveBeenCalled();
  });
});

describe("move", () => {
  it("writes only the moved board's position and audits from and to", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.board.findFirst.mockResolvedValue(row({ position: "m" }));
    db.board.update.mockResolvedValue(row({ position: "q" }));

    const result = await service.move("u1", "w1", "b1", { position: "q" });

    expect(ordering.resolve).toHaveBeenCalledWith({ entity: "board", parentId: "w1" }, "b1", "q");
    expect(db.board.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { position: "q" } });
    expect(result.position).toBe("q");
    expect(db.activityLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "board:move", details: { from: "m", to: "q" } }),
    });
  });

  it("persists the corrected position when the ordering service adjusts a collision", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.board.findFirst.mockResolvedValue(row());
    ordering.resolve.mockResolvedValue({ position: "q5", corrected: true });
    db.board.update.mockResolvedValue(row({ position: "q5" }));

    await service.move("u1", "w1", "b1", { position: "q" });

    expect(db.board.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { position: "q5" } });
  });

  it("propagates ordering failures without writing", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.board.findFirst.mockResolvedValue(row());
    ordering.resolve.mockRejectedValue(new AppError(409, "POSITION_CONFLICT", "Retry."));
    await expectAppError(
      service.move("u1", "w1", "b1", { position: "q" }),
      409,
      "POSITION_CONFLICT",
    );
    expect(db.board.update).not.toHaveBeenCalled();
  });

  it("checks ownership before consulting the ordering service", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.board.findFirst.mockResolvedValue(null);
    await expectAppError(
      service.move("u1", "w1", "foreign", { position: "q" }),
      404,
      "BOARD_NOT_FOUND",
    );
    expect(ordering.resolve).not.toHaveBeenCalled();
    expect(db.board.update).not.toHaveBeenCalled();
  });

  it("denies viewers and non-members", async () => {
    for (const [role, status] of [
      ["VIEWER", 403],
      ["outsider", 404],
    ] as const) {
      const { service, db } = setup(role);
      await expectAppError(service.move("u1", "w1", "b1", { position: "q" }), status);
      expect(db.board.update).not.toHaveBeenCalled();
    }
  });
});

describe("remove", () => {
  it("deletes the board and audits the title in one transaction", async () => {
    const { service, db } = setup("ADMIN");
    db.board.findFirst.mockResolvedValue(row({ title: "Gone" }));

    await service.remove("u1", "w1", "b1");

    expect(db.board.delete).toHaveBeenCalledWith({ where: { id: "b1" } });
    expect(db.activityLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "board:delete", details: { title: "Gone" } }),
    });
  });

  it("rejects another tenant's board without deleting", async () => {
    const { service, db } = setup("ADMIN");
    db.board.findFirst.mockResolvedValue(null);
    await expectAppError(service.remove("u1", "w1", "foreign"), 404, "BOARD_NOT_FOUND");
    expect(db.board.delete).not.toHaveBeenCalled();
  });

  it("denies members: deleting cascades to columns and cards, so it needs ADMIN", async () => {
    const { service, db } = setup("MEMBER");
    await expectAppError(service.remove("u1", "w1", "b1"), 403, "FORBIDDEN");
    expect(db.board.delete).not.toHaveBeenCalled();
  });
});

describe("load", () => {
  const query = { columnLimit: 2, cardLimit: 2 };
  const columnRow = (id: string, position: string, cardCount: number) => ({
    id,
    boardId: "b1",
    title: id,
    position,
    updatedAt: NOW,
    cards: Array.from({ length: cardCount }, (_, i) => ({
      id: `${id}-k${i + 1}`,
      columnId: id,
      title: `card ${i + 1}`,
      description: null,
      position: `p${i + 1}`,
      priority: "MEDIUM" as const,
      dueDate: null,
      assigneeId: null,
      creatorId: "u1",
      updatedAt: NOW,
    })),
  });

  it("returns the board with its columns and each column's cards in one call", async () => {
    const { service, db } = setup("VIEWER");
    db.board.findFirst.mockResolvedValue(row());
    db.column.findMany.mockResolvedValue([columnRow("c1", "a", 2), columnRow("c2", "b", 0)]);

    const view = await service.load("u1", "w1", "b1", query);

    expect(view.board).toEqual(dto());
    expect(view.columns.items.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(view.columns.items[0]?.cards.items.map((k) => k.id)).toEqual(["c1-k1", "c1-k2"]);
    expect(view.columns.items[1]?.cards).toEqual({ items: [], nextCursor: null });
    expect(view.columns.nextCursor).toBeNull();
    // Wire shape only: no leaked relation fields.
    expect(Object.keys(view.columns.items[0] ?? {}).sort()).toEqual(
      ["boardId", "cards", "id", "position", "title", "updatedAt"].sort(),
    );
    expect(db.board.findFirst).toHaveBeenCalledTimes(1);
    expect(db.column.findMany).toHaveBeenCalledTimes(1);
  });

  it("bounds both levels with a look-ahead row, in display order", async () => {
    const { service, db } = setup("VIEWER");
    db.board.findFirst.mockResolvedValue(row());
    db.column.findMany.mockResolvedValue([]);

    await service.load("u1", "w1", "b1", query);

    expect(db.column.findMany).toHaveBeenCalledWith({
      where: { boardId: "b1" },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      take: 3,
      include: { cards: { orderBy: [{ position: "asc" }, { id: "asc" }], take: 3 } },
    });
  });

  it("reports a cards cursor for a column with more cards than the limit, and drops the look-ahead card", async () => {
    const { service, db } = setup("VIEWER");
    db.board.findFirst.mockResolvedValue(row());
    db.column.findMany.mockResolvedValue([columnRow("c1", "a", 3)]);

    const view = await service.load("u1", "w1", "b1", query);

    const cards = view.columns.items[0]?.cards;
    expect(cards?.items.map((k) => k.id)).toEqual(["c1-k1", "c1-k2"]);
    expect(cards?.nextCursor).toBe("c1-k2");
  });

  it("reports a columns cursor when more columns exist and drops the look-ahead column", async () => {
    const { service, db } = setup("VIEWER");
    db.board.findFirst.mockResolvedValue(row());
    db.column.findMany.mockResolvedValue([
      columnRow("c1", "a", 0),
      columnRow("c2", "b", 0),
      columnRow("c3", "c", 5),
    ]);

    const view = await service.load("u1", "w1", "b1", query);

    expect(view.columns.items.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(view.columns.nextCursor).toBe("c2");
  });

  it("continues after the columns cursor", async () => {
    const { service, db } = setup("VIEWER");
    db.board.findFirst.mockResolvedValue(row());
    db.column.findMany.mockResolvedValue([]);
    await service.load("u1", "w1", "b1", { ...query, columnCursor: "c2" });
    expect(db.column.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: { id: "c2" }, skip: 1 }),
    );
  });

  it("returns an empty board without error", async () => {
    const { service, db } = setup("VIEWER");
    db.board.findFirst.mockResolvedValue(row());
    db.column.findMany.mockResolvedValue([]);
    const view = await service.load("u1", "w1", "b1", query);
    expect(view.columns).toEqual({ items: [], nextCursor: null });
  });

  it("rejects another tenant's board before reading any column", async () => {
    const { service, db } = setup("VIEWER");
    db.board.findFirst.mockResolvedValue(null);
    await expectAppError(service.load("u1", "w1", "foreign", query), 404, "BOARD_NOT_FOUND");
    expect(db.board.findFirst).toHaveBeenCalledWith({
      where: { id: "foreign", workspaceId: "w1" },
    });
    expect(db.column.findMany).not.toHaveBeenCalled();
  });

  it("rejects non-members without touching the tables", async () => {
    const { service, db } = setup("outsider");
    await expectAppError(service.load("u1", "w1", "b1", query), 404, "WORKSPACE_NOT_FOUND");
    expect(db.board.findFirst).not.toHaveBeenCalled();
    expect(db.column.findMany).not.toHaveBeenCalled();
  });
});
