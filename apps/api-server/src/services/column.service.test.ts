/**
 * @file column.service.test.ts
 * @description Unit tests for ColumnService with faked Prisma, RBAC guard and ordering:
 * capability enforcement per role, board and column scoping (cross-tenant rejection),
 * append-at-end positioning, collision-corrected moves, pagination and audit entries written in
 * the same transaction.
 */
import { describe, expect, it, vi } from "vitest";
import { MAX_RANK_LENGTH, rankAfter, rankInitial, type Role } from "shared-types";
import { AppError } from "@/errors/app-error";
import { RoleCapabilityPolicy } from "@/security/capability-policy";
import { hasAtLeastRole } from "@/security/rbac";
import { ColumnService, type ColumnOrdering, type ColumnPrisma } from "@/services/column.service";
import type { WorkspaceRoleGuard } from "@/services/workspace-access.service";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const LATER = new Date("2026-12-03T11:00:00.000Z");

/** A stored column row; override what a test cares about. */
function row(
  overrides: Partial<Record<"id" | "title" | "position", string>> & { updatedAt?: Date } = {},
) {
  return { id: "c1", boardId: "b1", title: "To do", position: "m", updatedAt: NOW, ...overrides };
}

/** Builds a service whose guard behaves like the real one for `role`. */
function setup(role: Role | "outsider" = "OWNER") {
  const db = {
    board: { findFirst: vi.fn(async () => ({ id: "b1" }) as { id: string } | null) },
    column: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: vi.fn(),
      delete: vi.fn(),
    },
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
    resolve: vi.fn<ColumnOrdering["resolve"]>(async (_scope, _id, requested) => ({
      position: requested,
      corrected: false,
    })),
  };
  const service = new ColumnService({
    prisma: db as unknown as ColumnPrisma,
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
  it("returns columns ordered by position then id, with a cursor when more exist", async () => {
    const { service, db } = setup("VIEWER");
    db.column.findMany.mockResolvedValue([
      row({ id: "c1", position: "a" }),
      row({ id: "c2", position: "b" }),
      row({ id: "c3", position: "c" }),
    ]);

    const result = await service.list("u1", "w1", "b1", { limit: 2 });

    expect(db.column.findMany).toHaveBeenCalledWith({
      where: { boardId: "b1" },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      take: 3,
    });
    expect(result.items.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(result.nextCursor).toBe("c2");
  });

  it("continues after the cursor", async () => {
    const { service, db } = setup("VIEWER");
    db.column.findMany.mockResolvedValue([]);
    await service.list("u1", "w1", "b1", { limit: 5, cursor: "c2" });
    expect(db.column.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: { id: "c2" }, skip: 1 }),
    );
  });

  it("proves the board is in the workspace before reading its columns", async () => {
    const { service, db } = setup("VIEWER");
    db.board.findFirst.mockResolvedValue(null);
    await expectAppError(service.list("u1", "w1", "foreign", { limit: 5 }), 404, "BOARD_NOT_FOUND");
    expect(db.board.findFirst).toHaveBeenCalledWith({
      where: { id: "foreign", workspaceId: "w1" },
      select: { id: true },
    });
    expect(db.column.findMany).not.toHaveBeenCalled();
  });

  it("rejects non-members without touching the tables", async () => {
    const { service, db } = setup("outsider");
    await expectAppError(service.list("u1", "w1", "b1", { limit: 5 }), 404, "WORKSPACE_NOT_FOUND");
    expect(db.board.findFirst).not.toHaveBeenCalled();
  });
});

describe("create", () => {
  it("gives the first column the initial rank", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.column.findFirst.mockResolvedValue(null);
    db.column.create.mockImplementation(async ({ data }) => row({ ...data, id: "c1" }));

    const result = await service.create("u1", "w1", "b1", { title: "To do" });

    expect(ordering.resolve).toHaveBeenCalledWith(
      { entity: "column", parentId: "b1" },
      "",
      rankInitial(),
    );
    expect(result.position).toBe(rankInitial());
  });

  it("appends after the current last column", async () => {
    const { service, db } = setup("MEMBER");
    db.column.findFirst.mockResolvedValue({ position: "m" });
    db.column.create.mockImplementation(async ({ data }) => row({ ...data, id: "c2" }));

    const result = await service.create("u1", "w1", "b1", { title: "Next" });

    expect(db.column.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { boardId: "b1" },
        orderBy: [{ position: "desc" }, { id: "desc" }],
      }),
    );
    expect(result.position).toBe(rankAfter("m"));
  });

  it("stores the position the ordering service settled on", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.column.findFirst.mockResolvedValue({ position: "m" });
    ordering.resolve.mockResolvedValue({ position: "n5", corrected: true });
    db.column.create.mockImplementation(async ({ data }) => row({ ...data }));

    await service.create("u1", "w1", "b1", { title: "Next" });

    expect(db.column.create).toHaveBeenCalledWith({
      data: { boardId: "b1", title: "Next", position: "n5" },
    });
  });

  it("writes the audit row in the same transaction", async () => {
    const { service, db } = setup("OWNER");
    db.column.findFirst.mockResolvedValue(null);
    db.column.create.mockResolvedValue(row());

    await service.create("u1", "w1", "b1", { title: "To do" });

    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.activityLog.create).toHaveBeenCalledWith({
      data: {
        action: "column:create",
        entityType: "column",
        entityId: "c1",
        details: { boardId: "b1", title: "To do" },
        actorId: "u1",
        workspaceId: "w1",
      },
    });
  });

  it("answers 409 when the last rank is too long to extend", async () => {
    const { service, db } = setup("MEMBER");
    db.column.findFirst.mockResolvedValue({ position: "z".repeat(MAX_RANK_LENGTH) });
    await expectAppError(
      service.create("u1", "w1", "b1", { title: "X" }),
      409,
      "POSITION_CONFLICT",
    );
    expect(db.column.create).not.toHaveBeenCalled();
  });

  it("rejects another tenant's board without writing", async () => {
    const { service, db } = setup("MEMBER");
    db.board.findFirst.mockResolvedValue(null);
    await expectAppError(
      service.create("u1", "w1", "foreign", { title: "X" }),
      404,
      "BOARD_NOT_FOUND",
    );
    expect(db.column.create).not.toHaveBeenCalled();
  });

  it("denies viewers and non-members before reading or writing anything", async () => {
    for (const [role, status] of [
      ["VIEWER", 403],
      ["outsider", 404],
    ] as const) {
      const { service, db } = setup(role);
      await expectAppError(service.create("u1", "w1", "b1", { title: "X" }), status);
      expect(db.board.findFirst).not.toHaveBeenCalled();
      expect(db.column.create).not.toHaveBeenCalled();
    }
  });
});

const STAMP = NOW.toISOString();

describe("rename", () => {
  it("compare-and-sets on the expected updatedAt and audits the change in one transaction", async () => {
    const { service, db } = setup("MEMBER");
    db.column.findFirst.mockResolvedValue(row({ title: "Old" }));
    db.column.findUniqueOrThrow.mockResolvedValue(row({ title: "New", updatedAt: LATER }));

    const result = await service.rename("u1", "w1", "b1", "c1", {
      expectedUpdatedAt: STAMP,
      title: "New",
    });

    expect(db.column.updateMany).toHaveBeenCalledWith({
      where: { id: "c1", updatedAt: NOW },
      data: { title: "New" },
    });
    expect(result.title).toBe("New");
    expect(result.updatedAt).toBe(LATER.toISOString());
    expect(db.activityLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "column:rename",
        details: { boardId: "b1", from: "Old", to: "New" },
      }),
    });
  });

  it("answers 409 STALE_COLUMN with the current token when it changed meanwhile, writing no audit row", async () => {
    const { service, db } = setup("MEMBER");
    db.column.findFirst.mockResolvedValue(row({ updatedAt: LATER }));
    db.column.updateMany.mockResolvedValue({ count: 0 });

    const error = await service
      .rename("u1", "w1", "b1", "c1", { expectedUpdatedAt: STAMP, title: "New" })
      .catch((e: unknown) => e);

    expect(error).toMatchObject({
      statusCode: 409,
      code: "STALE_COLUMN",
      details: { currentUpdatedAt: LATER.toISOString() },
    });
    expect(db.activityLog.create).not.toHaveBeenCalled();
    expect(db.column.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it("rejects another tenant's column before comparing tokens", async () => {
    const { service, db } = setup("MEMBER");
    db.column.findFirst.mockResolvedValue(null);
    await expectAppError(
      service.rename("u1", "w1", "b1", "foreign", { expectedUpdatedAt: STAMP, title: "X" }),
      404,
      "COLUMN_NOT_FOUND",
    );
    expect(db.column.findFirst).toHaveBeenCalledWith({
      where: { id: "foreign", boardId: "b1", board: { workspaceId: "w1" } },
    });
    expect(db.column.updateMany).not.toHaveBeenCalled();
    expect(db.activityLog.create).not.toHaveBeenCalled();
  });

  it("denies viewers", async () => {
    const { service, db } = setup("VIEWER");
    await expectAppError(
      service.rename("u1", "w1", "b1", "c1", { expectedUpdatedAt: STAMP, title: "X" }),
      403,
      "FORBIDDEN",
    );
    expect(db.column.updateMany).not.toHaveBeenCalled();
  });
});

describe("move", () => {
  it("writes only the moved column's position and audits from and to", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.column.findFirst.mockResolvedValue(row({ position: "m" }));
    db.column.update.mockResolvedValue(row({ position: "q" }));

    const result = await service.move("u1", "w1", "b1", "c1", { position: "q" });

    expect(ordering.resolve).toHaveBeenCalledWith({ entity: "column", parentId: "b1" }, "c1", "q");
    expect(db.column.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { position: "q" },
    });
    expect(result.position).toBe("q");
    expect(db.activityLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "column:move",
        details: { boardId: "b1", from: "m", to: "q" },
      }),
    });
  });

  it("persists the corrected position when the ordering service adjusts a collision", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.column.findFirst.mockResolvedValue(row());
    ordering.resolve.mockResolvedValue({ position: "q5", corrected: true });
    db.column.update.mockResolvedValue(row({ position: "q5" }));

    await service.move("u1", "w1", "b1", "c1", { position: "q" });

    expect(db.column.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { position: "q5" },
    });
  });

  it("propagates ordering failures without writing", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.column.findFirst.mockResolvedValue(row());
    ordering.resolve.mockRejectedValue(new AppError(409, "POSITION_CONFLICT", "Retry."));
    await expectAppError(
      service.move("u1", "w1", "b1", "c1", { position: "q" }),
      409,
      "POSITION_CONFLICT",
    );
    expect(db.column.update).not.toHaveBeenCalled();
  });

  it("checks ownership before consulting the ordering service", async () => {
    const { service, db, ordering } = setup("MEMBER");
    db.column.findFirst.mockResolvedValue(null);
    await expectAppError(
      service.move("u1", "w1", "b1", "foreign", { position: "q" }),
      404,
      "COLUMN_NOT_FOUND",
    );
    expect(ordering.resolve).not.toHaveBeenCalled();
    expect(db.column.update).not.toHaveBeenCalled();
  });

  it("denies viewers and non-members", async () => {
    for (const [role, status] of [
      ["VIEWER", 403],
      ["outsider", 404],
    ] as const) {
      const { service, db } = setup(role);
      await expectAppError(service.move("u1", "w1", "b1", "c1", { position: "q" }), status);
      expect(db.column.update).not.toHaveBeenCalled();
    }
  });
});

describe("remove", () => {
  it("deletes the column and audits the title in one transaction", async () => {
    const { service, db } = setup("ADMIN");
    db.column.findFirst.mockResolvedValue(row({ title: "Gone" }));

    await service.remove("u1", "w1", "b1", "c1");

    expect(db.column.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(db.activityLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "column:delete",
        details: { boardId: "b1", title: "Gone" },
      }),
    });
  });

  it("rejects another tenant's column without deleting", async () => {
    const { service, db } = setup("ADMIN");
    db.column.findFirst.mockResolvedValue(null);
    await expectAppError(service.remove("u1", "w1", "b1", "foreign"), 404, "COLUMN_NOT_FOUND");
    expect(db.column.delete).not.toHaveBeenCalled();
  });

  it("denies members: deleting cascades to cards, so it needs ADMIN", async () => {
    const { service, db } = setup("MEMBER");
    await expectAppError(service.remove("u1", "w1", "b1", "c1"), 403, "FORBIDDEN");
    expect(db.column.delete).not.toHaveBeenCalled();
  });
});
