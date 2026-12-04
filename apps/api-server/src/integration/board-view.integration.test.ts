/**
 * @file board-view.integration.test.ts
 * @description The board-load endpoint against a real PostgreSQL: one request returns the board,
 * its columns in display order and each column's first cards; every level is bounded and
 * continues through cursors (including into the per-column cards endpoint); a large column cannot
 * starve the others; viewers may load, other tenants get 404; invalid page sizes are refused.
 * Rows are seeded directly so the volumes are cheap. Uses unique per-run identifiers and cleans up
 * after itself, so it is safe to run against the dev database.
 */
import { randomBytes } from "node:crypto";
import { createPrismaClient } from "database";
import type { FastifyInstance } from "fastify";
import { spreadRanks, type BoardViewDto, type CardDto } from "shared-types";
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

describe.skipIf(!databaseUrl)("Board load (real PostgreSQL)", () => {
  let owner: Account;
  let viewer: Account;
  let outsider: Account;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let boardId: string;
  let emptyBoardId: string;
  let otherBoardId: string;
  /** Column ids in display order, and how many cards each was seeded with. */
  const columnIds: string[] = [];
  const cardCounts = [5, 0, 3, 1];

  const viewUrl = (query = "", board = boardId, workspace = workspaceId) =>
    `/workspaces/${workspace}/boards/${board}/view${query}`;

  /** Loads the view as `as` and returns the response. */
  const load = (query = "", as: Account = owner, board = boardId, workspace = workspaceId) =>
    app.inject({ method: "GET", url: viewUrl(query, board, workspace), headers: bearer(as) });

  beforeAll(async () => {
    const accessTokens = new JoseAccessTokenService("i".repeat(32), 900);
    const guard = new WorkspaceAccessService(prisma);
    const policy = new RoleCapabilityPolicy();
    const silent = { warn: () => undefined };
    const ordering = new OrderingService({
      store: new PrismaRankStore(prisma),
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

    [owner, viewer, outsider] = await Promise.all([
      register("v-owner"),
      register("v-viewer"),
      register("v-outsider"),
    ]);
    const makeWorkspace = async (name: string, slug: string, as: Account) =>
      (
        await app.inject({
          method: "POST",
          url: "/workspaces",
          headers: bearer(as),
          payload: { name, slug },
        })
      ).json().id as string;
    workspaceId = await makeWorkspace("View IT", `view-${run}`, owner);
    otherWorkspaceId = await makeWorkspace("Other", `view-other-${run}`, outsider);
    await prisma.workspaceMember.create({
      data: { workspaceId, userId: viewer.id, role: "VIEWER" },
    });

    const boardRanks = spreadRanks(2);
    const board = await prisma.board.create({
      data: { workspaceId, title: "full", position: boardRanks[0] ?? "m" },
    });
    boardId = board.id;
    emptyBoardId = (
      await prisma.board.create({
        data: { workspaceId, title: "empty", position: boardRanks[1] ?? "n" },
      })
    ).id;
    otherBoardId = (
      await prisma.board.create({
        data: { workspaceId: otherWorkspaceId, title: "theirs", position: "m" },
      })
    ).id;

    // Column positions are spread in display order; titles say which is which.
    const columnRanks = spreadRanks(cardCounts.length);
    for (const [index, count] of cardCounts.entries()) {
      const column = await prisma.column.create({
        data: { boardId, title: `col-${index + 1}`, position: columnRanks[index] ?? "m" },
      });
      columnIds.push(column.id);
      const cardRanks = spreadRanks(Math.max(count, 1));
      for (let i = 0; i < count; i += 1) {
        await prisma.card.create({
          data: {
            columnId: column.id,
            title: `col-${index + 1}-card-${i + 1}`,
            position: cardRanks[i] ?? "m",
            creatorId: owner.id,
          },
        });
      }
    }
    // A foreign column and card must never appear in our board's view.
    const foreignColumn = await prisma.column.create({
      data: { boardId: otherBoardId, title: "foreign-col", position: "m" },
    });
    await prisma.card.create({
      data: {
        columnId: foreignColumn.id,
        title: "foreign-card",
        position: "m",
        creatorId: outsider.id,
      },
    });
  });

  afterAll(async () => {
    // Workspaces cascade to boards, columns, cards, members and audit rows.
    await prisma.workspace.deleteMany({ where: { slug: { endsWith: `-${run}` } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${run}@it.example.com` } } });
    await app?.close();
    await prisma.$disconnect();
  });

  it("returns the board, its columns in display order and every column's cards in one request", async () => {
    const res = await load();
    expect(res.statusCode, res.body).toBe(200);
    const view = res.json() as BoardViewDto;

    expect(view.board).toMatchObject({ id: boardId, title: "full", workspaceId });
    expect(view.columns.items.map((c) => c.title)).toEqual(["col-1", "col-2", "col-3", "col-4"]);
    expect(view.columns.items.map((c) => c.cards.items.length)).toEqual(cardCounts);
    expect(view.columns.nextCursor).toBeNull();
    for (const column of view.columns.items) expect(column.cards.nextCursor).toBeNull();
    expect(view.columns.items[0]?.cards.items.map((k) => k.title)).toEqual([
      "col-1-card-1",
      "col-1-card-2",
      "col-1-card-3",
      "col-1-card-4",
      "col-1-card-5",
    ]);
  });

  it("never includes rows from another tenant", async () => {
    const view = (await load()).json() as BoardViewDto;
    const titles = view.columns.items.flatMap((c) => [
      c.title,
      ...c.cards.items.map((k) => k.title),
    ]);
    expect(titles.some((t) => t.startsWith("foreign"))).toBe(false);
  });

  it("bounds the cards per column and continues through the per-column cards endpoint", async () => {
    const view = (await load("?cardLimit=2")).json() as BoardViewDto;
    const first = view.columns.items[0];
    expect(first?.cards.items.map((k) => k.title)).toEqual(["col-1-card-1", "col-1-card-2"]);
    expect(first?.cards.nextCursor).toBe(first?.cards.items[1]?.id);
    // A column that fits exactly or has fewer cards has no cursor.
    expect(view.columns.items[1]?.cards.nextCursor).toBeNull();
    expect(view.columns.items[3]?.cards.nextCursor).toBeNull();

    const rest = await app.inject({
      method: "GET",
      url: `/workspaces/${workspaceId}/boards/${boardId}/columns/${first?.id}/cards?cursor=${first?.cards.nextCursor}&limit=10`,
      headers: bearer(owner),
    });
    expect((rest.json().items as CardDto[]).map((k) => k.title)).toEqual([
      "col-1-card-3",
      "col-1-card-4",
      "col-1-card-5",
    ]);
  });

  it("does not let one large column starve the others of cards", async () => {
    const view = (await load("?cardLimit=1")).json() as BoardViewDto;
    expect(view.columns.items.map((c) => c.cards.items.length)).toEqual([1, 0, 1, 1]);
  });

  it("pages through columns with a stable cursor", async () => {
    const page1 = (await load("?columnLimit=3&cardLimit=1")).json() as BoardViewDto;
    expect(page1.columns.items.map((c) => c.title)).toEqual(["col-1", "col-2", "col-3"]);
    expect(page1.columns.nextCursor).toBe(page1.columns.items[2]?.id);

    const page2 = (
      await load(`?columnLimit=3&cardLimit=1&columnCursor=${page1.columns.nextCursor}`)
    ).json() as BoardViewDto;
    expect(page2.columns.items.map((c) => c.title)).toEqual(["col-4"]);
    expect(page2.columns.nextCursor).toBeNull();
    // The board itself is repeated on every page, so a client can render from any page.
    expect(page2.board.id).toBe(boardId);
  });

  it("returns an empty board with no columns", async () => {
    const view = (await load("", owner, emptyBoardId)).json() as BoardViewDto;
    expect(view.board.title).toBe("empty");
    expect(view.columns).toEqual({ items: [], nextCursor: null });
  });

  it("lets a viewer load the board", async () => {
    expect((await load("", viewer)).statusCode).toBe(200);
  });

  it("returns 404 to outsiders and for another tenant's board, leaking nothing", async () => {
    const outsiderOnOurs = await load("", outsider);
    expect(outsiderOnOurs.statusCode).toBe(404);
    expect(outsiderOnOurs.json().code).toBe("WORKSPACE_NOT_FOUND");

    const ourWorkspaceTheirBoard = await load("", owner, otherBoardId, workspaceId);
    expect(ourWorkspaceTheirBoard.statusCode).toBe(404);
    expect(ourWorkspaceTheirBoard.json().code).toBe("BOARD_NOT_FOUND");

    const theirWorkspace = await load("", owner, otherBoardId, otherWorkspaceId);
    expect(theirWorkspace.statusCode).toBe(404);
    expect(theirWorkspace.json().code).toBe("WORKSPACE_NOT_FOUND");
  });

  it("refuses unauthenticated callers and invalid page sizes", async () => {
    expect((await app.inject({ method: "GET", url: viewUrl() })).statusCode).toBe(401);
    for (const query of [
      "?columnLimit=0",
      "?columnLimit=101",
      "?cardLimit=0",
      "?cardLimit=101",
      "?cardLimit=abc",
    ]) {
      expect((await load(query)).statusCode, query).toBe(400);
    }
  });

  it("sees a column deleted by another tab on the next load, without erroring", async () => {
    const doomed = await prisma.column.create({
      data: { boardId: emptyBoardId, title: "short-lived", position: "m" },
    });
    expect(
      ((await load("", owner, emptyBoardId)).json() as BoardViewDto).columns.items,
    ).toHaveLength(1);
    await prisma.column.delete({ where: { id: doomed.id } });
    expect(
      ((await load("", owner, emptyBoardId)).json() as BoardViewDto).columns.items,
    ).toHaveLength(0);
  });
});
