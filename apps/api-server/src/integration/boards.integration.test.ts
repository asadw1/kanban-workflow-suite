/**
 * @file boards.integration.test.ts
 * @description Board endpoints against a real PostgreSQL: the role x action matrix, cross-tenant
 * rejection, append-at-end ordering under the binary collation, collision re-ranking through the
 * raw-SQL rank store, the rebalance rewrite (including row order and untouched `updatedAt`),
 * cascade on delete and audit rows. Uses unique per-run identifiers and cleans up after itself,
 * so it is safe to run against the dev database.
 */
import { randomBytes } from "node:crypto";
import { createPrismaClient } from "database";
import type { FastifyInstance } from "fastify";
import { spreadRanks, type BoardDto, type Role } from "shared-types";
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

describe.skipIf(!databaseUrl)("Boards (real PostgreSQL)", () => {
  const accounts = {} as Record<Role | "outsider", Account>;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let rankStore: PrismaRankStore;

  const boardsUrl = (id = workspaceId) => `/workspaces/${id}/boards`;

  /** Creates a board as the owner and returns it. */
  async function createBoard(title: string, id = workspaceId, as: Account = accounts.OWNER) {
    const res = await app.inject({
      method: "POST",
      url: boardsUrl(id),
      headers: bearer(as),
      payload: { title },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as BoardDto;
  }

  /** Board titles in the order the API lists them. */
  async function listTitles(id = workspaceId): Promise<string[]> {
    const res = await app.inject({
      method: "GET",
      url: boardsUrl(id),
      headers: bearer(accounts.OWNER),
    });
    return (res.json().items as BoardDto[]).map((b) => b.title);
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
    const registered = await Promise.all(labels.map((label) => register(label.toLowerCase())));
    labels.forEach((label, index) => {
      accounts[label] = registered[index] as Account;
    });

    const created = await app.inject({
      method: "POST",
      url: "/workspaces",
      headers: bearer(accounts.OWNER),
      payload: { name: "Boards IT", slug: `boards-${run}` },
    });
    workspaceId = created.json().id;
    const other = await app.inject({
      method: "POST",
      url: "/workspaces",
      headers: bearer(accounts.outsider),
      payload: { name: "Other Tenant", slug: `boards-other-${run}` },
    });
    otherWorkspaceId = other.json().id;

    // Seat the other roles directly: the invite flow is covered by the Stage 1 suite.
    for (const role of ["ADMIN", "MEMBER", "VIEWER"] as const) {
      await prisma.workspaceMember.create({
        data: { workspaceId, userId: accounts[role].id, role },
      });
    }
  });

  afterAll(async () => {
    // Workspaces cascade to boards, members and audit rows; users cascade to refresh tokens.
    await prisma.workspace.deleteMany({ where: { slug: { endsWith: `-${run}` } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${run}@it.example.com` } } });
    await app?.close();
    await prisma.$disconnect();
  });

  it("appends boards in creation order and lists them by position", async () => {
    const first = await createBoard("first");
    const second = await createBoard("second");
    const third = await createBoard("third");

    expect(first.position < second.position).toBe(true);
    expect(second.position < third.position).toBe(true);
    expect(await listTitles()).toEqual(["first", "second", "third"]);
  });

  it("paginates in display order with a stable cursor", async () => {
    const page1 = await app.inject({
      method: "GET",
      url: `${boardsUrl()}?limit=2`,
      headers: bearer(accounts.VIEWER),
    });
    const body1 = page1.json();
    expect(body1.items.map((b: BoardDto) => b.title)).toEqual(["first", "second"]);
    expect(body1.nextCursor).toBe(body1.items[1].id);

    const page2 = await app.inject({
      method: "GET",
      url: `${boardsUrl()}?limit=2&cursor=${body1.nextCursor}`,
      headers: bearer(accounts.VIEWER),
    });
    expect(page2.json().items.map((b: BoardDto) => b.title)).toEqual(["third"]);
    expect(page2.json().nextCursor).toBeNull();
  });

  it("moves a board with a single position write and audits it", async () => {
    const [first, , third] = await prisma.board.findMany({
      where: { workspaceId },
      orderBy: [{ position: "asc" }, { id: "asc" }],
    });
    if (!first || !third) throw new Error("seed boards missing");

    // Moving "first" to just after "third" needs no neighbour maths: a suffix always sorts higher.
    const res = await app.inject({
      method: "PUT",
      url: `${boardsUrl()}/${first.id}/position`,
      headers: bearer(accounts.MEMBER),
      payload: { position: `${third.position}8` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().position).toBe(`${third.position}8`);
    expect(await listTitles()).toEqual(["second", "third", "first"]);

    const audit = await prisma.activityLog.findFirst({
      where: { workspaceId, action: "board:move", entityId: first.id },
    });
    expect(audit).not.toBeNull();
  });

  it("re-ranks the moved board when its position collides with a sibling", async () => {
    const rows = await prisma.board.findMany({
      where: { workspaceId },
      orderBy: [{ position: "asc" }, { id: "asc" }],
    });
    const [head, second] = rows;
    if (!head || !second) throw new Error("seed boards missing");

    const res = await app.inject({
      method: "PUT",
      url: `${boardsUrl()}/${second.id}/position`,
      headers: bearer(accounts.MEMBER),
      payload: { position: head.position },
    });
    expect(res.statusCode).toBe(200);
    const stored = res.json() as BoardDto;
    expect(stored.position).not.toBe(head.position);
    expect(stored.position > head.position).toBe(true);
  });

  it("answers 400 for a malformed position and 404 for an unknown board", async () => {
    const [any] = await prisma.board.findMany({ where: { workspaceId }, take: 1 });
    const bad = await app.inject({
      method: "PUT",
      url: `${boardsUrl()}/${any?.id}/position`,
      headers: bearer(accounts.MEMBER),
      payload: { position: "UPPER" },
    });
    expect(bad.statusCode).toBe(400);

    const missing = await app.inject({
      method: "PUT",
      url: `${boardsUrl()}/does-not-exist/position`,
      headers: bearer(accounts.MEMBER),
      payload: { position: "m" },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe("BOARD_NOT_FOUND");
  });

  it("renames a board and audits the change", async () => {
    const board = await createBoard("to-rename");
    const res = await app.inject({
      method: "PATCH",
      url: `${boardsUrl()}/${board.id}`,
      headers: bearer(accounts.MEMBER),
      payload: { expectedUpdatedAt: board.updatedAt, title: "renamed" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().title).toBe("renamed");
    const audit = await prisma.activityLog.findFirst({
      where: { workspaceId, action: "board:rename", entityId: board.id },
    });
    expect(audit?.details).toEqual({ from: "to-rename", to: "renamed" });
  });

  describe("two tabs of the same user editing one board", () => {
    /** Two independent "tabs": same account, each holding its own copy of the board. */
    const rename = (id: string, token: string, title: string) =>
      app.inject({
        method: "PATCH",
        url: `${boardsUrl()}/${id}`,
        headers: bearer(accounts.OWNER),
        payload: { expectedUpdatedAt: token, title },
      });
    const read = async (id: string) =>
      (
        await app.inject({
          method: "GET",
          url: `${boardsUrl()}/${id}`,
          headers: bearer(accounts.OWNER),
        })
      ).json() as BoardDto;

    it("refuses the stale tab, keeps the first tab's change, and lets the stale tab recover by reloading", async () => {
      const original = await createBoard("shared");
      const tabA = await rename(original.id, original.updatedAt, "from-tab-a");
      expect(tabA.statusCode).toBe(200);

      const tabB = await rename(original.id, original.updatedAt, "from-tab-b");
      expect(tabB.statusCode).toBe(409);
      expect(tabB.json()).toMatchObject({
        code: "STALE_BOARD",
        details: { currentUpdatedAt: tabA.json().updatedAt },
      });
      expect((await read(original.id)).title).toBe("from-tab-a");

      // Recovery path the UI follows: reload, then retry on the fresh token.
      const fresh = await read(original.id);
      const retried = await rename(original.id, fresh.updatedAt, "from-tab-b");
      expect(retried.statusCode).toBe(200);
      expect(retried.json().title).toBe("from-tab-b");
    });

    it("lets exactly one of two simultaneous renames win and audits only the winner", async () => {
      const original = await createBoard("race");
      const results = await Promise.all([
        rename(original.id, original.updatedAt, "a"),
        rename(original.id, original.updatedAt, "b"),
      ]);
      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      expect(
        await prisma.activityLog.count({
          where: { workspaceId, action: "board:rename", entityId: original.id },
        }),
      ).toBe(1);
    });

    it("refuses a replayed request after a lost response instead of applying or auditing it twice", async () => {
      const original = await createBoard("retry");
      const first = await rename(original.id, original.updatedAt, "once");
      expect(first.statusCode).toBe(200);
      // The client never saw the 200 (dropped connection) and sends the identical request again.
      const replay = await rename(original.id, original.updatedAt, "once");
      expect(replay.statusCode).toBe(409);
      expect(
        await prisma.activityLog.count({
          where: { workspaceId, action: "board:rename", entityId: original.id },
        }),
      ).toBe(1);
    });

    it("refuses a rename begun before the other tab reordered the board", async () => {
      const original = await createBoard("reordered");
      const moved = await app.inject({
        method: "PUT",
        url: `${boardsUrl()}/${original.id}/position`,
        headers: bearer(accounts.OWNER),
        payload: { position: `${original.position}8` },
      });
      expect(moved.statusCode).toBe(200);
      expect((await rename(original.id, original.updatedAt, "late")).statusCode).toBe(409);
    });

    it("answers 404, not 500, when the other tab deleted the board first", async () => {
      const original = await createBoard("vanishing");
      const deleted = await app.inject({
        method: "DELETE",
        url: `${boardsUrl()}/${original.id}`,
        headers: bearer(accounts.OWNER),
      });
      expect(deleted.statusCode).toBe(204);

      const edit = await rename(original.id, original.updatedAt, "ghost");
      expect(edit.statusCode).toBe(404);
      expect(edit.json().code).toBe("BOARD_NOT_FOUND");
      const move = await app.inject({
        method: "PUT",
        url: `${boardsUrl()}/${original.id}/position`,
        headers: bearer(accounts.OWNER),
        payload: { position: "m" },
      });
      expect(move.statusCode).toBe(404);
      const again = await app.inject({
        method: "DELETE",
        url: `${boardsUrl()}/${original.id}`,
        headers: bearer(accounts.OWNER),
      });
      expect(again.statusCode).toBe(404);
    });

    it("lets two tabs append concurrently without losing or duplicating a board", async () => {
      const before = await prisma.board.count({ where: { workspaceId } });
      const results = await Promise.all([createBoard("tab-a-new"), createBoard("tab-b-new")]);
      expect(new Set(results.map((b) => b.id)).size).toBe(2);
      expect(await prisma.board.count({ where: { workspaceId } })).toBe(before + 2);
    });
  });

  it("enforces the role x action matrix", async () => {
    const target = await createBoard("matrix");
    const cases: { role: Role; create: number; edit: number; remove: number; read: number }[] = [
      { role: "VIEWER", read: 200, create: 403, edit: 403, remove: 403 },
      { role: "MEMBER", read: 200, create: 201, edit: 200, remove: 403 },
      { role: "ADMIN", read: 200, create: 201, edit: 200, remove: 204 },
    ];
    for (const { role, read, create, edit, remove } of cases) {
      const as = bearer(accounts[role]);
      const status = async (
        method: "GET" | "POST" | "PATCH" | "DELETE",
        url: string,
        payload?: object,
      ) => (await app.inject({ method, url, headers: as, ...(payload && { payload }) })).statusCode;

      expect(await status("GET", boardsUrl()), `${role} read`).toBe(read);
      expect(await status("POST", boardsUrl(), { title: `by-${role}` }), `${role} create`).toBe(
        create,
      );
      // After the first role edited, the token is stale; a 409 still proves authorization passed.
      const editStatus = await status("PATCH", `${boardsUrl()}/${target.id}`, {
        expectedUpdatedAt: target.updatedAt,
        title: "matrix",
      });
      expect(edit === 200 ? [200, 409] : [edit], `${role} edit`).toContain(editStatus);
      // Only refusals are asserted here: an allowed delete would remove the shared target, and
      // the admin delete is covered by its own test below.
      if (remove === 403) {
        expect(await status("DELETE", `${boardsUrl()}/${target.id}`), `${role} delete`).toBe(403);
      }
    }
  });

  it("lets an admin delete a board and cascades to its columns", async () => {
    const board = await createBoard("doomed");
    await prisma.column.create({ data: { boardId: board.id, title: "col", position: "m" } });

    const res = await app.inject({
      method: "DELETE",
      url: `${boardsUrl()}/${board.id}`,
      headers: bearer(accounts.ADMIN),
    });
    expect(res.statusCode).toBe(204);
    expect(await prisma.board.findUnique({ where: { id: board.id } })).toBeNull();
    expect(await prisma.column.count({ where: { boardId: board.id } })).toBe(0);
    const audit = await prisma.activityLog.findFirst({
      where: { workspaceId, action: "board:delete", entityId: board.id },
    });
    expect(audit?.details).toEqual({ title: "doomed" });
  });

  describe("cross-tenant isolation", () => {
    it("hides another tenant's workspace from non-members", async () => {
      for (const method of ["GET", "POST"] as const) {
        const res = await app.inject({
          method,
          url: boardsUrl(otherWorkspaceId),
          headers: bearer(accounts.OWNER),
          ...(method === "POST" && { payload: { title: "intruder" } }),
        });
        expect(res.statusCode, method).toBe(404);
      }
      expect(await prisma.board.count({ where: { workspaceId: otherWorkspaceId } })).toBe(0);
    });

    it("treats a board id from another workspace as missing for every verb", async () => {
      const foreign = await createBoard("foreign", otherWorkspaceId, accounts.outsider);
      const as = bearer(accounts.OWNER);
      const attempts = [
        { method: "GET", url: `${boardsUrl()}/${foreign.id}` },
        {
          method: "PATCH",
          url: `${boardsUrl()}/${foreign.id}`,
          payload: { expectedUpdatedAt: foreign.updatedAt, title: "stolen" },
        },
        { method: "PUT", url: `${boardsUrl()}/${foreign.id}/position`, payload: { position: "m" } },
        { method: "DELETE", url: `${boardsUrl()}/${foreign.id}` },
      ] as const;
      for (const attempt of attempts) {
        const res = await app.inject({ ...attempt, headers: as });
        expect(res.statusCode, attempt.method).toBe(404);
        expect(res.json().code, attempt.method).toBe("BOARD_NOT_FOUND");
      }
      const intact = await prisma.board.findUnique({ where: { id: foreign.id } });
      expect(intact?.title).toBe("foreign");
    });
  });

  describe("rank store SQL", () => {
    const scope = () => ({ entity: "board" as const, parentId: workspaceId });

    it("finds a sibling at a position, excluding the moved board itself", async () => {
      const [row] = await prisma.board.findMany({ where: { workspaceId }, take: 1 });
      if (!row) throw new Error("no boards");
      expect(await rankStore.hasSiblingAt(scope(), row.position, "someone-else")).toBe(true);
      expect(await rankStore.hasSiblingAt(scope(), row.position, row.id)).toBe(false);
    });

    it("finds the next higher position under the binary collation", async () => {
      // Uppercase would sort before lowercase under a locale collation; "C" keeps it code-point.
      const rows = await prisma.board.findMany({
        where: { workspaceId },
        orderBy: [{ position: "asc" }, { id: "asc" }],
      });
      const [head, next] = rows;
      if (!head || !next) throw new Error("need two boards");
      expect(await rankStore.nextPositionAfter(scope(), head.position, "x")).toBe(next.position);
      const last = rows[rows.length - 1];
      expect(await rankStore.nextPositionAfter(scope(), `${last?.position}z`, "x")).toBeNull();
    });

    it("respreads a scope keeping order, leaving updatedAt alone and other tenants untouched", async () => {
      const before = await prisma.board.findMany({
        where: { workspaceId },
        orderBy: [{ position: "asc" }, { id: "asc" }],
      });
      const otherBefore = await prisma.board.findMany({
        where: { workspaceId: otherWorkspaceId },
      });

      const count = await new RebalanceService(rankStore).rebalance(scope());

      expect(count).toBe(before.length);
      const after = await prisma.board.findMany({
        where: { workspaceId },
        orderBy: [{ position: "asc" }, { id: "asc" }],
      });
      expect(after.map((b) => b.id)).toEqual(before.map((b) => b.id));
      expect(after.map((b) => b.position)).toEqual(spreadRanks(before.length));
      expect(after.map((b) => b.updatedAt.getTime())).toEqual(
        before.map((b) => b.updatedAt.getTime()),
      );
      const otherAfter = await prisma.board.findMany({ where: { workspaceId: otherWorkspaceId } });
      expect(otherAfter).toEqual(otherBefore);
    });

    it("returns 0 for a scope with no children", async () => {
      expect(
        await new RebalanceService(rankStore).rebalance({ entity: "board", parentId: "nobody" }),
      ).toBe(0);
    });
  });
});
