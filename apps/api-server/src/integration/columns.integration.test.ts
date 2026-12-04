/**
 * @file columns.integration.test.ts
 * @description Column endpoints against a real PostgreSQL: append ordering, collision
 * re-ranking, the role x action matrix, the board/workspace scoping chain (a column id is only
 * reachable through its own board and workspace), cascade to cards on delete, audit rows and the
 * rank store respread for the `column` scope. Uses unique per-run identifiers and cleans up after
 * itself, so it is safe to run against the dev database.
 */
import { randomBytes } from "node:crypto";
import { createPrismaClient } from "database";
import type { FastifyInstance } from "fastify";
import { spreadRanks, type ColumnDto, type Role } from "shared-types";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "@/app";
import { JoseAccessTokenService } from "@/security/access-token";
import { RoleCapabilityPolicy } from "@/security/capability-policy";
import { ScryptPasswordHasher } from "@/security/password-hasher";
import { DEFAULT_RATE_LIMIT_POLICY } from "@/security/rate-limit-policy";
import { AuthService } from "@/services/auth.service";
import { BoardService } from "@/services/board.service";
import { CardService } from "@/services/card.service";
import { ColumnService } from "@/services/column.service";
import { LoggingRebalanceScheduler } from "@/services/ordering/logging-rebalance-scheduler";
import { OrderingService } from "@/services/ordering/ordering.service";
import { PrismaRankStore } from "@/services/ordering/prisma-rank-store";
import { RebalanceService } from "@/services/ordering/rebalance.service";
import { ReadinessService } from "@/services/readiness.service";
import { WorkspaceAccessService } from "@/services/workspace-access.service";
import { WorkspaceService } from "@/services/workspace.service";
import { FakeRateLimitRedis } from "@/testing/fake-rate-limit-redis";

const databaseUrl = process.env.DATABASE_URL;
const run = randomBytes(4).toString("hex");
const prisma = createPrismaClient(databaseUrl);
const unlimited = { max: 1_000_000, timeWindowMs: DEFAULT_RATE_LIMIT_POLICY.login.timeWindowMs };

let app: FastifyInstance;

interface Account {
  id: string;
  token: string;
}

/** Registers a user through the real HTTP route. */
async function register(label: string): Promise<Account> {
  const res = await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: { email: `${label}-${run}@it.example.com`, name: label, password: "integration-pass" },
  });
  expect(res.statusCode).toBe(201);
  const body = res.json();
  return { id: body.user.id, token: body.accessToken };
}

const bearer = (account: Account) => ({ authorization: `Bearer ${account.token}` });

describe.skipIf(!databaseUrl)("Columns (real PostgreSQL)", () => {
  const accounts = {} as Record<Role | "outsider", Account>;
  let workspaceId: string;
  let boardId: string;
  let secondBoardId: string;
  let otherWorkspaceId: string;
  let otherBoardId: string;
  let rankStore: PrismaRankStore;

  const columnsUrl = (board = boardId, workspace = workspaceId) =>
    `/workspaces/${workspace}/boards/${board}/columns`;

  /** Creates a column and returns it. */
  async function createColumn(
    title: string,
    board = boardId,
    workspace = workspaceId,
    as: Account = accounts.OWNER,
  ) {
    const res = await app.inject({
      method: "POST",
      url: columnsUrl(board, workspace),
      headers: bearer(as),
      payload: { title },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as ColumnDto;
  }

  /** Column titles of a board in the order the API lists them. */
  async function listTitles(board = boardId): Promise<string[]> {
    const res = await app.inject({
      method: "GET",
      url: columnsUrl(board),
      headers: bearer(accounts.OWNER),
    });
    return (res.json().items as ColumnDto[]).map((c) => c.title);
  }

  beforeAll(async () => {
    const accessTokens = new JoseAccessTokenService("i".repeat(32), 900);
    const guard = new WorkspaceAccessService(prisma);
    const policy = new RoleCapabilityPolicy();
    rankStore = new PrismaRankStore(prisma);
    const silent = { warn: () => undefined };
    const ordering = new OrderingService({
      store: rankStore,
      scheduler: new LoggingRebalanceScheduler(silent),
      logger: silent,
    });
    app = await buildApp(
      { WEB_ORIGIN: "http://localhost:3000", LOG_LEVEL: "silent", NODE_ENV: "test" },
      {
        readiness: new ReadinessService([]),
        accessTokens,
        rateLimitRedis: new FakeRateLimitRedis(),
        rateLimitPolicy: {
          login: unlimited,
          register: unlimited,
          refresh: unlimited,
          authenticatedUser: unlimited,
        },
        auth: new AuthService({
          prisma,
          hasher: new ScryptPasswordHasher({ N: 1024, r: 8, p: 1 }),
          tokens: accessTokens,
          refreshTtlMs: 86_400_000,
          reuseGraceMs: 300,
        }),
        workspaces: new WorkspaceService({ prisma, guard, policy }),
        boards: new BoardService({ prisma, guard, policy, ordering }),
        columns: new ColumnService({ prisma, guard, policy, ordering }),
        cards: new CardService({ prisma, guard, policy, ordering }),
      },
    );

    const labels = ["OWNER", "ADMIN", "MEMBER", "VIEWER", "outsider"] as const;
    const registered = await Promise.all(
      labels.map((label) => register(`c-${label.toLowerCase()}`)),
    );
    labels.forEach((label, index) => {
      accounts[label] = registered[index] as Account;
    });

    const created = await app.inject({
      method: "POST",
      url: "/workspaces",
      headers: bearer(accounts.OWNER),
      payload: { name: "Columns IT", slug: `columns-${run}` },
    });
    workspaceId = created.json().id;
    const other = await app.inject({
      method: "POST",
      url: "/workspaces",
      headers: bearer(accounts.outsider),
      payload: { name: "Other Tenant", slug: `columns-other-${run}` },
    });
    otherWorkspaceId = other.json().id;

    // Seat the other roles directly: the invite flow is covered by the Stage 1 suite.
    for (const role of ["ADMIN", "MEMBER", "VIEWER"] as const) {
      await prisma.workspaceMember.create({
        data: { workspaceId, userId: accounts[role].id, role },
      });
    }
    const makeBoard = async (workspace: string, title: string, as: Account) => {
      const res = await app.inject({
        method: "POST",
        url: `/workspaces/${workspace}/boards`,
        headers: bearer(as),
        payload: { title },
      });
      expect(res.statusCode).toBe(201);
      return res.json().id as string;
    };
    boardId = await makeBoard(workspaceId, "main", accounts.OWNER);
    secondBoardId = await makeBoard(workspaceId, "second", accounts.OWNER);
    otherBoardId = await makeBoard(otherWorkspaceId, "other", accounts.outsider);
  });

  afterAll(async () => {
    // Workspaces cascade to boards, columns, cards, members and audit rows.
    await prisma.workspace.deleteMany({ where: { slug: { endsWith: `-${run}` } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${run}@it.example.com` } } });
    await app?.close();
    await prisma.$disconnect();
  });

  it("appends columns in creation order and lists them by position", async () => {
    const first = await createColumn("todo");
    const second = await createColumn("doing");
    const third = await createColumn("done");

    expect(first.position < second.position).toBe(true);
    expect(second.position < third.position).toBe(true);
    expect(await listTitles()).toEqual(["todo", "doing", "done"]);
  });

  it("orders columns per board, not across boards", async () => {
    await createColumn("lonely", secondBoardId);
    expect(await listTitles(secondBoardId)).toEqual(["lonely"]);
    expect(await listTitles()).toEqual(["todo", "doing", "done"]);
  });

  it("paginates in display order with a stable cursor", async () => {
    const page1 = (
      await app.inject({
        method: "GET",
        url: `${columnsUrl()}?limit=2`,
        headers: bearer(accounts.VIEWER),
      })
    ).json();
    expect(page1.items.map((c: ColumnDto) => c.title)).toEqual(["todo", "doing"]);
    const page2 = (
      await app.inject({
        method: "GET",
        url: `${columnsUrl()}?limit=2&cursor=${page1.nextCursor}`,
        headers: bearer(accounts.VIEWER),
      })
    ).json();
    expect(page2.items.map((c: ColumnDto) => c.title)).toEqual(["done"]);
    expect(page2.nextCursor).toBeNull();
  });

  it("moves a column with a single position write and audits it", async () => {
    const rows = await prisma.column.findMany({
      where: { boardId },
      orderBy: [{ position: "asc" }, { id: "asc" }],
    });
    const [first, , third] = rows;
    if (!first || !third) throw new Error("seed columns missing");

    // A suffix always sorts after the original, so this puts "todo" last without neighbour maths.
    const res = await app.inject({
      method: "PUT",
      url: `${columnsUrl()}/${first.id}/position`,
      headers: bearer(accounts.MEMBER),
      payload: { position: `${third.position}8` },
    });
    expect(res.statusCode).toBe(200);
    expect(await listTitles()).toEqual(["doing", "done", "todo"]);
    const audit = await prisma.activityLog.findFirst({
      where: { workspaceId, action: "column:move", entityId: first.id },
    });
    expect(audit).not.toBeNull();
  });

  it("re-ranks the moved column when its position collides with a sibling", async () => {
    const rows = await prisma.column.findMany({
      where: { boardId },
      orderBy: [{ position: "asc" }, { id: "asc" }],
    });
    const [head, second] = rows;
    if (!head || !second) throw new Error("seed columns missing");

    const res = await app.inject({
      method: "PUT",
      url: `${columnsUrl()}/${second.id}/position`,
      headers: bearer(accounts.MEMBER),
      payload: { position: head.position },
    });
    expect(res.statusCode).toBe(200);
    const stored = res.json() as ColumnDto;
    expect(stored.position).not.toBe(head.position);
    expect(stored.position > head.position).toBe(true);
  });

  it("answers 400 for a malformed position and 404 for an unknown column", async () => {
    const [any] = await prisma.column.findMany({ where: { boardId }, take: 1 });
    const bad = await app.inject({
      method: "PUT",
      url: `${columnsUrl()}/${any?.id}/position`,
      headers: bearer(accounts.MEMBER),
      payload: { position: "UPPER" },
    });
    expect(bad.statusCode).toBe(400);

    const missing = await app.inject({
      method: "PUT",
      url: `${columnsUrl()}/nope/position`,
      headers: bearer(accounts.MEMBER),
      payload: { position: "m" },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe("COLUMN_NOT_FOUND");
  });

  it("renames a column and audits the change", async () => {
    const column = await createColumn("to-rename");
    const res = await app.inject({
      method: "PATCH",
      url: `${columnsUrl()}/${column.id}`,
      headers: bearer(accounts.MEMBER),
      payload: { expectedUpdatedAt: column.updatedAt, title: "renamed" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().title).toBe("renamed");
    const audit = await prisma.activityLog.findFirst({
      where: { workspaceId, action: "column:rename", entityId: column.id },
    });
    expect(audit?.details).toEqual({ boardId, from: "to-rename", to: "renamed" });
  });

  describe("two tabs of the same user editing one column", () => {
    /** Two independent "tabs": same account, each holding its own copy of the column. */
    const rename = (id: string, token: string, title: string) =>
      app.inject({
        method: "PATCH",
        url: `${columnsUrl()}/${id}`,
        headers: bearer(accounts.OWNER),
        payload: { expectedUpdatedAt: token, title },
      });
    const read = async (id: string) =>
      (
        (
          await app.inject({
            method: "GET",
            url: columnsUrl(),
            headers: bearer(accounts.OWNER),
          })
        ).json().items as ColumnDto[]
      ).find((c) => c.id === id);

    it("refuses the stale tab, keeps the first tab's change, and lets the stale tab recover by reloading", async () => {
      const original = await createColumn("shared");
      const tabA = await rename(original.id, original.updatedAt, "from-tab-a");
      expect(tabA.statusCode).toBe(200);

      const tabB = await rename(original.id, original.updatedAt, "from-tab-b");
      expect(tabB.statusCode).toBe(409);
      expect(tabB.json()).toMatchObject({
        code: "STALE_COLUMN",
        details: { currentUpdatedAt: tabA.json().updatedAt },
      });
      const fresh = await read(original.id);
      expect(fresh?.title).toBe("from-tab-a");

      const retried = await rename(original.id, fresh?.updatedAt ?? "", "from-tab-b");
      expect(retried.statusCode).toBe(200);
      expect(retried.json().title).toBe("from-tab-b");
    });

    it("lets exactly one of two simultaneous renames win and audits only the winner", async () => {
      const original = await createColumn("race");
      const results = await Promise.all([
        rename(original.id, original.updatedAt, "a"),
        rename(original.id, original.updatedAt, "b"),
      ]);
      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      expect(
        await prisma.activityLog.count({
          where: { workspaceId, action: "column:rename", entityId: original.id },
        }),
      ).toBe(1);
    });

    it("refuses a replayed request after a lost response instead of applying or auditing it twice", async () => {
      const original = await createColumn("retry");
      expect((await rename(original.id, original.updatedAt, "once")).statusCode).toBe(200);
      expect((await rename(original.id, original.updatedAt, "once")).statusCode).toBe(409);
      expect(
        await prisma.activityLog.count({
          where: { workspaceId, action: "column:rename", entityId: original.id },
        }),
      ).toBe(1);
    });

    it("refuses a rename begun before the other tab reordered the column", async () => {
      const original = await createColumn("reordered");
      const moved = await app.inject({
        method: "PUT",
        url: `${columnsUrl()}/${original.id}/position`,
        headers: bearer(accounts.OWNER),
        payload: { position: `${original.position}8` },
      });
      expect(moved.statusCode).toBe(200);
      expect((await rename(original.id, original.updatedAt, "late")).statusCode).toBe(409);
    });

    it("answers 404, not 500, when the other tab deleted the column (or its board) first", async () => {
      const original = await createColumn("vanishing");
      const deleted = await app.inject({
        method: "DELETE",
        url: `${columnsUrl()}/${original.id}`,
        headers: bearer(accounts.OWNER),
      });
      expect(deleted.statusCode).toBe(204);
      const edit = await rename(original.id, original.updatedAt, "ghost");
      expect(edit.statusCode).toBe(404);
      expect(edit.json().code).toBe("COLUMN_NOT_FOUND");

      // The whole board disappears in the other tab: the column routes under it must also 404.
      const doomedBoard = await app.inject({
        method: "POST",
        url: `/workspaces/${workspaceId}/boards`,
        headers: bearer(accounts.OWNER),
        payload: { title: "doomed-board" },
      });
      const doomedId = doomedBoard.json().id as string;
      await app.inject({
        method: "DELETE",
        url: `/workspaces/${workspaceId}/boards/${doomedId}`,
        headers: bearer(accounts.OWNER),
      });
      const list = await app.inject({
        method: "GET",
        url: columnsUrl(doomedId),
        headers: bearer(accounts.OWNER),
      });
      expect(list.statusCode).toBe(404);
      expect(list.json().code).toBe("BOARD_NOT_FOUND");
    });
  });

  it("enforces the role x action matrix", async () => {
    const target = await createColumn("matrix");
    const cases: { role: Role; read: number; create: number; edit: number; remove: number }[] = [
      { role: "VIEWER", read: 200, create: 403, edit: 403, remove: 403 },
      { role: "MEMBER", read: 200, create: 201, edit: 200, remove: 403 },
      // Admins may delete, but doing it here would remove the shared target; see the next test.
      { role: "ADMIN", read: 200, create: 201, edit: 200, remove: 204 },
    ];
    for (const { role, read, create, edit, remove } of cases) {
      const as = bearer(accounts[role]);
      const status = async (
        method: "GET" | "POST" | "PATCH" | "DELETE",
        url: string,
        payload?: object,
      ) => (await app.inject({ method, url, headers: as, ...(payload && { payload }) })).statusCode;

      expect(await status("GET", columnsUrl()), `${role} read`).toBe(read);
      expect(await status("POST", columnsUrl(), { title: `by-${role}` }), `${role} create`).toBe(
        create,
      );
      // After the first role edited, the token is stale; a 409 still proves authorization passed.
      const editStatus = await status("PATCH", `${columnsUrl()}/${target.id}`, {
        expectedUpdatedAt: target.updatedAt,
        title: "matrix",
      });
      expect(edit === 200 ? [200, 409] : [edit], `${role} edit`).toContain(editStatus);
      if (remove === 403) {
        expect(await status("DELETE", `${columnsUrl()}/${target.id}`), `${role} delete`).toBe(403);
      }
    }
  });

  it("lets an admin delete a column and cascades to its cards", async () => {
    const column = await createColumn("doomed");
    await prisma.card.create({
      data: {
        columnId: column.id,
        title: "card",
        position: "m",
        creatorId: accounts.OWNER.id,
      },
    });

    const res = await app.inject({
      method: "DELETE",
      url: `${columnsUrl()}/${column.id}`,
      headers: bearer(accounts.ADMIN),
    });
    expect(res.statusCode).toBe(204);
    expect(await prisma.column.findUnique({ where: { id: column.id } })).toBeNull();
    expect(await prisma.card.count({ where: { columnId: column.id } })).toBe(0);
    const audit = await prisma.activityLog.findFirst({
      where: { workspaceId, action: "column:delete", entityId: column.id },
    });
    expect(audit?.details).toEqual({ boardId, title: "doomed" });
  });

  describe("scoping", () => {
    it("hides another tenant's workspace and board from non-members", async () => {
      for (const method of ["GET", "POST"] as const) {
        const res = await app.inject({
          method,
          url: columnsUrl(otherBoardId, otherWorkspaceId),
          headers: bearer(accounts.OWNER),
          ...(method === "POST" && { payload: { title: "intruder" } }),
        });
        expect(res.statusCode, method).toBe(404);
      }
      expect(await prisma.column.count({ where: { boardId: otherBoardId } })).toBe(0);
    });

    it("does not accept another tenant's board id under your own workspace", async () => {
      for (const method of ["GET", "POST"] as const) {
        const res = await app.inject({
          method,
          url: columnsUrl(otherBoardId, workspaceId),
          headers: bearer(accounts.OWNER),
          ...(method === "POST" && { payload: { title: "intruder" } }),
        });
        expect(res.statusCode, method).toBe(404);
        expect(res.json().code, method).toBe("BOARD_NOT_FOUND");
      }
      expect(await prisma.column.count({ where: { boardId: otherBoardId } })).toBe(0);
    });

    it("treats a column reached through the wrong board or workspace as missing", async () => {
      const foreign = await createColumn(
        "foreign",
        otherBoardId,
        otherWorkspaceId,
        accounts.outsider,
      );
      const sibling = await createColumn("sibling", secondBoardId);
      const as = bearer(accounts.OWNER);
      const urls = [
        // Another tenant's column through our own board.
        `${columnsUrl(boardId)}/${foreign.id}`,
        // Our own column, but addressed through a different board of the same workspace.
        `${columnsUrl(boardId)}/${sibling.id}`,
      ];
      for (const url of urls) {
        for (const attempt of [
          {
            method: "PATCH",
            url,
            payload: { expectedUpdatedAt: new Date().toISOString(), title: "stolen" },
          },
          { method: "PUT", url: `${url}/position`, payload: { position: "m" } },
          { method: "DELETE", url },
        ] as const) {
          const res = await app.inject({ ...attempt, headers: as });
          expect(res.statusCode, `${attempt.method} ${url}`).toBe(404);
          expect(res.json().code).toBe("COLUMN_NOT_FOUND");
        }
      }
      expect((await prisma.column.findUnique({ where: { id: foreign.id } }))?.title).toBe(
        "foreign",
      );
      expect((await prisma.column.findUnique({ where: { id: sibling.id } }))?.boardId).toBe(
        secondBoardId,
      );
    });
  });

  describe("rank store, column scope", () => {
    it("respreads one board's columns keeping order and leaving other boards untouched", async () => {
      const scope = { entity: "column" as const, parentId: boardId };
      const before = await prisma.column.findMany({
        where: { boardId },
        orderBy: [{ position: "asc" }, { id: "asc" }],
      });
      const otherBefore = await prisma.column.findMany({ where: { boardId: secondBoardId } });

      const count = await new RebalanceService(rankStore).rebalance(scope);

      expect(count).toBe(before.length);
      const after = await prisma.column.findMany({
        where: { boardId },
        orderBy: [{ position: "asc" }, { id: "asc" }],
      });
      expect(after.map((c) => c.id)).toEqual(before.map((c) => c.id));
      expect(after.map((c) => c.position)).toEqual(spreadRanks(before.length));
      expect(after.map((c) => c.updatedAt.getTime())).toEqual(
        before.map((c) => c.updatedAt.getTime()),
      );
      expect(await prisma.column.findMany({ where: { boardId: secondBoardId } })).toEqual(
        otherBefore,
      );
    });
  });
});
