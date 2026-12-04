/**
 * @file cards.integration.test.ts
 * @description Card endpoints against a real PostgreSQL: append ordering, the optimistic
 * concurrency compare-and-set on `updatedAt` (including two simultaneous edits), moves within and
 * across columns with collision re-ranking, assignee membership, the role x action matrix, the
 * card -> column -> board -> workspace scoping chain, audit rows and the rank store respread for
 * the `card` scope. Uses unique per-run identifiers and cleans up after itself, so it is safe to
 * run against the dev database.
 */
import { randomBytes } from "node:crypto";
import { createPrismaClient } from "database";
import type { FastifyInstance } from "fastify";
import { spreadRanks, type CardDto, type Role } from "shared-types";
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

describe.skipIf(!databaseUrl)("Cards (real PostgreSQL)", () => {
  const accounts = {} as Record<Role | "outsider", Account>;
  let workspaceId: string;
  let boardId: string;
  let todoId: string;
  let doingId: string;
  let otherWorkspaceId: string;
  let otherBoardId: string;
  let otherColumnId: string;
  let secondBoardId: string;
  let secondBoardColumnId: string;
  let rankStore: PrismaRankStore;

  const cardsUrl = (column = todoId, board = boardId, workspace = workspaceId) =>
    `/workspaces/${workspace}/boards/${board}/columns/${column}/cards`;
  const cardUrl = (id: string, workspace = workspaceId) => `/workspaces/${workspace}/cards/${id}`;

  /** Creates a card and returns it. */
  async function createCard(
    title: string,
    column = todoId,
    as: Account = accounts.OWNER,
    extra: Record<string, unknown> = {},
  ) {
    const res = await app.inject({
      method: "POST",
      url: cardsUrl(column),
      headers: bearer(as),
      payload: { title, ...extra },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json() as CardDto;
  }

  /** Card titles of a column in the order the API lists them. */
  async function listTitles(column = todoId): Promise<string[]> {
    const res = await app.inject({
      method: "GET",
      url: cardsUrl(column),
      headers: bearer(accounts.OWNER),
    });
    return (res.json().items as CardDto[]).map((c) => c.title);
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
      labels.map((label) => register(`k-${label.toLowerCase()}`)),
    );
    labels.forEach((label, index) => {
      accounts[label] = registered[index] as Account;
    });

    const makeWorkspace = async (name: string, slug: string, as: Account) => {
      const res = await app.inject({
        method: "POST",
        url: "/workspaces",
        headers: bearer(as),
        payload: { name, slug },
      });
      return res.json().id as string;
    };
    workspaceId = await makeWorkspace("Cards IT", `cards-${run}`, accounts.OWNER);
    otherWorkspaceId = await makeWorkspace("Other Tenant", `cards-other-${run}`, accounts.outsider);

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
      return res.json().id as string;
    };
    const makeColumn = async (workspace: string, board: string, title: string, as: Account) => {
      const res = await app.inject({
        method: "POST",
        url: `/workspaces/${workspace}/boards/${board}/columns`,
        headers: bearer(as),
        payload: { title },
      });
      return res.json().id as string;
    };
    boardId = await makeBoard(workspaceId, "main", accounts.OWNER);
    todoId = await makeColumn(workspaceId, boardId, "todo", accounts.OWNER);
    doingId = await makeColumn(workspaceId, boardId, "doing", accounts.OWNER);
    secondBoardId = await makeBoard(workspaceId, "second", accounts.OWNER);
    secondBoardColumnId = await makeColumn(workspaceId, secondBoardId, "elsewhere", accounts.OWNER);
    otherBoardId = await makeBoard(otherWorkspaceId, "other", accounts.outsider);
    otherColumnId = await makeColumn(otherWorkspaceId, otherBoardId, "theirs", accounts.outsider);
  });

  afterAll(async () => {
    // Workspaces cascade to boards, columns, cards, members and audit rows.
    await prisma.workspace.deleteMany({ where: { slug: { endsWith: `-${run}` } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${run}@it.example.com` } } });
    await app?.close();
    await prisma.$disconnect();
  });

  it("appends cards in creation order, records the creator and lists them by position", async () => {
    const first = await createCard("first");
    const second = await createCard("second", todoId, accounts.MEMBER);
    await createCard("third");

    expect(first.position < second.position).toBe(true);
    expect(first.creatorId).toBe(accounts.OWNER.id);
    expect(second.creatorId).toBe(accounts.MEMBER.id);
    expect(first).toMatchObject({ priority: "MEDIUM", dueDate: null, assigneeId: null });
    expect(await listTitles()).toEqual(["first", "second", "third"]);
  });

  it("paginates in display order with a stable cursor", async () => {
    const page1 = (
      await app.inject({
        method: "GET",
        url: `${cardsUrl()}?limit=2`,
        headers: bearer(accounts.VIEWER),
      })
    ).json();
    expect(page1.items.map((c: CardDto) => c.title)).toEqual(["first", "second"]);
    const page2 = (
      await app.inject({
        method: "GET",
        url: `${cardsUrl()}?limit=2&cursor=${page1.nextCursor}`,
        headers: bearer(accounts.VIEWER),
      })
    ).json();
    expect(page2.items.map((c: CardDto) => c.title)).toEqual(["third"]);
    expect(page2.nextCursor).toBeNull();
  });

  it("stores optional fields, and only workspace members may be assigned", async () => {
    const due = "2027-01-15T09:30:00.000Z";
    const card = await createCard("detailed", todoId, accounts.OWNER, {
      description: "Some detail",
      priority: "URGENT",
      dueDate: due,
      assigneeId: accounts.MEMBER.id,
    });
    expect(card).toMatchObject({
      description: "Some detail",
      priority: "URGENT",
      dueDate: due,
      assigneeId: accounts.MEMBER.id,
    });

    const stranger = await app.inject({
      method: "POST",
      url: cardsUrl(),
      headers: bearer(accounts.OWNER),
      payload: { title: "bad", assigneeId: accounts.outsider.id },
    });
    expect(stranger.statusCode).toBe(400);
    expect(stranger.json().code).toBe("INVALID_ASSIGNEE");
    expect(await prisma.card.count({ where: { title: "bad", columnId: todoId } })).toBe(0);
  });

  describe("optimistic concurrency", () => {
    it("accepts an edit made against the current copy and issues a new token", async () => {
      const card = await createCard("editable");
      const res = await app.inject({
        method: "PATCH",
        url: cardUrl(card.id),
        headers: bearer(accounts.MEMBER),
        payload: { expectedUpdatedAt: card.updatedAt, title: "edited", priority: "HIGH" },
      });
      expect(res.statusCode, res.body).toBe(200);
      const updated = res.json() as CardDto;
      expect(updated).toMatchObject({ title: "edited", priority: "HIGH" });
      expect(updated.updatedAt > card.updatedAt).toBe(true);

      const audit = await prisma.activityLog.findFirst({
        where: { workspaceId, action: "card:update", entityId: card.id },
      });
      expect(audit?.details).toEqual({ changed: ["title", "priority"] });
    });

    it("refuses a stale edit with 409 and leaves the newer change in place", async () => {
      const card = await createCard("contested");
      const winner = await app.inject({
        method: "PATCH",
        url: cardUrl(card.id),
        headers: bearer(accounts.OWNER),
        payload: { expectedUpdatedAt: card.updatedAt, title: "winner" },
      });
      expect(winner.statusCode).toBe(200);

      const loser = await app.inject({
        method: "PATCH",
        url: cardUrl(card.id),
        headers: bearer(accounts.MEMBER),
        payload: { expectedUpdatedAt: card.updatedAt, title: "loser" },
      });
      expect(loser.statusCode).toBe(409);
      expect(loser.json()).toMatchObject({
        code: "STALE_CARD",
        details: { currentUpdatedAt: winner.json().updatedAt },
      });
      expect((await prisma.card.findUnique({ where: { id: card.id } }))?.title).toBe("winner");
    });

    it("lets exactly one of two simultaneous edits win", async () => {
      const card = await createCard("race");
      const edit = (title: string) =>
        app.inject({
          method: "PATCH",
          url: cardUrl(card.id),
          headers: bearer(accounts.OWNER),
          payload: { expectedUpdatedAt: card.updatedAt, title },
        });

      const results = await Promise.all([edit("a"), edit("b")]);

      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    });

    it("clears optional fields with null", async () => {
      const card = await createCard("clearable", todoId, accounts.OWNER, {
        description: "x",
        dueDate: "2027-01-15T09:30:00.000Z",
        assigneeId: accounts.MEMBER.id,
      });
      const res = await app.inject({
        method: "PATCH",
        url: cardUrl(card.id),
        headers: bearer(accounts.OWNER),
        payload: {
          expectedUpdatedAt: card.updatedAt,
          description: null,
          dueDate: null,
          assigneeId: null,
        },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ description: null, dueDate: null, assigneeId: null });
    });

    it("rejects an empty edit and an outsider assignee without changing the card", async () => {
      const card = await createCard("guarded");
      const empty = await app.inject({
        method: "PATCH",
        url: cardUrl(card.id),
        headers: bearer(accounts.OWNER),
        payload: { expectedUpdatedAt: card.updatedAt },
      });
      expect(empty.statusCode).toBe(400);

      const stranger = await app.inject({
        method: "PATCH",
        url: cardUrl(card.id),
        headers: bearer(accounts.OWNER),
        payload: { expectedUpdatedAt: card.updatedAt, assigneeId: accounts.outsider.id },
      });
      expect(stranger.statusCode).toBe(400);
      expect(stranger.json().code).toBe("INVALID_ASSIGNEE");
      expect((await prisma.card.findUnique({ where: { id: card.id } }))?.assigneeId).toBeNull();
    });
  });

  describe("moving", () => {
    it("reorders within a column with a single position write and audits it", async () => {
      const rows = await prisma.card.findMany({
        where: { columnId: todoId },
        orderBy: [{ position: "asc" }, { id: "asc" }],
      });
      const [first] = rows;
      const last = rows[rows.length - 1];
      if (!first || !last) throw new Error("seed cards missing");

      // A suffix always sorts after the original, so this puts the card last without maths.
      const res = await app.inject({
        method: "PUT",
        url: `${cardUrl(first.id)}/position`,
        headers: bearer(accounts.MEMBER),
        payload: { columnId: todoId, position: `${last.position}8` },
      });
      expect(res.statusCode, res.body).toBe(200);
      expect((await listTitles()).pop()).toBe("first");
      const audit = await prisma.activityLog.findFirst({
        where: { workspaceId, action: "card:move", entityId: first.id },
      });
      expect(audit?.details).toMatchObject({ fromColumnId: todoId, toColumnId: todoId });
    });

    it("moves a card to another column of the same board", async () => {
      const card = await createCard("traveller");
      const res = await app.inject({
        method: "PUT",
        url: `${cardUrl(card.id)}/position`,
        headers: bearer(accounts.MEMBER),
        payload: { columnId: doingId, position: "m" },
      });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({ columnId: doingId, position: "m" });
      expect(await listTitles(doingId)).toContain("traveller");
      expect(await listTitles(todoId)).not.toContain("traveller");
    });

    it("re-ranks the moved card when its position collides with a sibling in the target", async () => {
      const resident = await createCard("resident", doingId);
      const mover = await createCard("mover");
      const res = await app.inject({
        method: "PUT",
        url: `${cardUrl(mover.id)}/position`,
        headers: bearer(accounts.MEMBER),
        payload: { columnId: doingId, position: resident.position },
      });
      expect(res.statusCode, res.body).toBe(200);
      const stored = res.json() as CardDto;
      expect(stored.position).not.toBe(resident.position);
      expect(stored.position > resident.position).toBe(true);
      expect(
        await prisma.card.count({ where: { id: resident.id, position: resident.position } }),
      ).toBe(1);
    });

    it("bumps updatedAt, so an edit begun before a move is refused", async () => {
      const card = await createCard("dragged");
      const moved = await app.inject({
        method: "PUT",
        url: `${cardUrl(card.id)}/position`,
        headers: bearer(accounts.MEMBER),
        payload: { columnId: doingId, position: "n" },
      });
      expect(moved.statusCode).toBe(200);
      const edit = await app.inject({
        method: "PATCH",
        url: cardUrl(card.id),
        headers: bearer(accounts.OWNER),
        payload: { expectedUpdatedAt: card.updatedAt, title: "late" },
      });
      expect(edit.statusCode).toBe(409);
    });

    it("refuses targets on another board or in another tenant, leaving the card in place", async () => {
      const card = await createCard("anchored");
      for (const target of [secondBoardColumnId, otherColumnId, "does-not-exist"]) {
        const res = await app.inject({
          method: "PUT",
          url: `${cardUrl(card.id)}/position`,
          headers: bearer(accounts.OWNER),
          payload: { columnId: target, position: "m" },
        });
        expect(res.statusCode, target).toBe(404);
        expect(res.json().code).toBe("COLUMN_NOT_FOUND");
      }
      expect((await prisma.card.findUnique({ where: { id: card.id } }))?.columnId).toBe(todoId);
    });

    it("answers 400 for a malformed position", async () => {
      const [any] = await prisma.card.findMany({ where: { columnId: todoId }, take: 1 });
      const res = await app.inject({
        method: "PUT",
        url: `${cardUrl(any?.id ?? "x")}/position`,
        headers: bearer(accounts.MEMBER),
        payload: { columnId: todoId, position: "UPPER" },
      });
      expect(res.statusCode).toBe(400);
    });
  });

  it("enforces the role x action matrix", async () => {
    const target = await createCard("matrix");
    const cases: { role: Role; read: number; create: number; edit: number; remove: number }[] = [
      { role: "VIEWER", read: 200, create: 403, edit: 403, remove: 403 },
      // Members may delete, but doing it here would remove the shared target; see below.
      { role: "MEMBER", read: 200, create: 201, edit: 200, remove: 204 },
    ];
    for (const { role, read, create, edit, remove } of cases) {
      const as = bearer(accounts[role]);
      const status = async (
        method: "GET" | "POST" | "PATCH" | "DELETE",
        url: string,
        payload?: object,
      ) => (await app.inject({ method, url, headers: as, ...(payload && { payload }) })).statusCode;

      expect(await status("GET", cardUrl(target.id)), `${role} read`).toBe(read);
      expect(await status("POST", cardsUrl(), { title: `by-${role}` }), `${role} create`).toBe(
        create,
      );
      // The token may be stale after the first role edited; what matters is auth, so a 409
      // counts as "allowed to try".
      const editStatus = await status("PATCH", cardUrl(target.id), {
        expectedUpdatedAt: target.updatedAt,
        title: "matrix",
      });
      expect(edit === 200 ? [200, 409] : [edit], `${role} edit`).toContain(editStatus);
      if (remove === 403) {
        expect(await status("DELETE", cardUrl(target.id)), `${role} delete`).toBe(403);
      }
    }
  });

  it("lets a member delete a card and audits it", async () => {
    const card = await createCard("doomed");
    const res = await app.inject({
      method: "DELETE",
      url: cardUrl(card.id),
      headers: bearer(accounts.MEMBER),
    });
    expect(res.statusCode).toBe(204);
    expect(await prisma.card.findUnique({ where: { id: card.id } })).toBeNull();
    const audit = await prisma.activityLog.findFirst({
      where: { workspaceId, action: "card:delete", entityId: card.id },
    });
    expect(audit?.details).toEqual({ columnId: todoId, title: "doomed" });
  });

  describe("scoping", () => {
    it("hides another tenant's column from non-members", async () => {
      for (const method of ["GET", "POST"] as const) {
        const res = await app.inject({
          method,
          url: cardsUrl(otherColumnId, otherBoardId, otherWorkspaceId),
          headers: bearer(accounts.OWNER),
          ...(method === "POST" && { payload: { title: "intruder" } }),
        });
        expect(res.statusCode, method).toBe(404);
      }
      expect(await prisma.card.count({ where: { columnId: otherColumnId } })).toBe(0);
    });

    it("does not accept another tenant's column id under your own workspace", async () => {
      for (const method of ["GET", "POST"] as const) {
        const res = await app.inject({
          method,
          url: cardsUrl(otherColumnId, otherBoardId, workspaceId),
          headers: bearer(accounts.OWNER),
          ...(method === "POST" && { payload: { title: "intruder" } }),
        });
        expect(res.statusCode, method).toBe(404);
        expect(res.json().code).toBe("COLUMN_NOT_FOUND");
      }
      expect(await prisma.card.count({ where: { columnId: otherColumnId } })).toBe(0);
    });

    it("does not accept a column through the wrong board of the same workspace", async () => {
      const res = await app.inject({
        method: "GET",
        url: cardsUrl(todoId, secondBoardId),
        headers: bearer(accounts.OWNER),
      });
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe("COLUMN_NOT_FOUND");
    });

    it("treats another tenant's card id as missing for every verb", async () => {
      // Seeded directly: the HTTP create route is tied to the caller's own workspace URL.
      const seeded = await prisma.card.create({
        data: {
          columnId: otherColumnId,
          title: "foreign",
          position: "m",
          creatorId: accounts.outsider.id,
        },
      });
      const foreign = { id: seeded.id, updatedAt: seeded.updatedAt.toISOString() };
      const as = bearer(accounts.OWNER);
      const attempts = [
        { method: "GET", url: cardUrl(foreign.id) },
        {
          method: "PATCH",
          url: cardUrl(foreign.id),
          payload: { expectedUpdatedAt: foreign.updatedAt, title: "stolen" },
        },
        {
          method: "PUT",
          url: `${cardUrl(foreign.id)}/position`,
          payload: { columnId: todoId, position: "m" },
        },
        { method: "DELETE", url: cardUrl(foreign.id) },
      ] as const;
      for (const attempt of attempts) {
        const res = await app.inject({ ...attempt, headers: as });
        expect(res.statusCode, attempt.method).toBe(404);
        expect(res.json().code, attempt.method).toBe("CARD_NOT_FOUND");
      }
      const intact = await prisma.card.findUnique({ where: { id: foreign.id } });
      expect(intact).toMatchObject({ title: "foreign", columnId: otherColumnId });
    });
  });

  describe("rank store, card scope", () => {
    it("respreads one column's cards keeping order and leaving other columns untouched", async () => {
      const scope = { entity: "card" as const, parentId: todoId };
      const before = await prisma.card.findMany({
        where: { columnId: todoId },
        orderBy: [{ position: "asc" }, { id: "asc" }],
      });
      const otherBefore = await prisma.card.findMany({ where: { columnId: doingId } });

      const count = await new RebalanceService(rankStore).rebalance(scope);

      expect(count).toBe(before.length);
      const after = await prisma.card.findMany({
        where: { columnId: todoId },
        orderBy: [{ position: "asc" }, { id: "asc" }],
      });
      expect(after.map((c) => c.id)).toEqual(before.map((c) => c.id));
      expect(after.map((c) => c.position)).toEqual(spreadRanks(before.length));
      // A rebalance is not a user edit: it must not invalidate anyone's concurrency token.
      expect(after.map((c) => c.updatedAt.getTime())).toEqual(
        before.map((c) => c.updatedAt.getTime()),
      );
      expect(await prisma.card.findMany({ where: { columnId: doingId } })).toEqual(otherBefore);
    });
  });
});
