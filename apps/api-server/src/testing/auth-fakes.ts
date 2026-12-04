/**
 * @file auth-fakes.ts
 * @description Test doubles for the auth collaborators of the app factory. Shared by app and
 * controller tests so each does not re-declare them. Excluded from coverage (test support).
 */
import type { BoardDto, BoardViewDto, CardDto, ColumnDto, WorkspaceDto } from "shared-types";
import { vi } from "vitest";
import type { AuthUseCases } from "@/controllers/auth.controller";
import type { BoardUseCases } from "@/controllers/board.controller";
import type { CardUseCases } from "@/controllers/card.controller";
import type { ColumnUseCases } from "@/controllers/column.controller";
import type { WorkspaceUseCases } from "@/controllers/workspace.controller";
import type { AccessTokenService } from "@/security/access-token";
import type { AuthSession } from "@/services/auth.service";

/** A deterministic session returned by the fake use cases. */
export const fakeSession: AuthSession = {
  accessToken: "access-token",
  expiresInSeconds: 900,
  user: { id: "user_1", email: "ada@example.com", name: "Ada", avatarUrl: null },
  refreshToken: "refresh-token",
  refreshExpiresAt: new Date("2026-11-26T10:00:00Z"),
};

/** Auth use cases whose every method is a spy resolving to {@link fakeSession}. */
export function createFakeAuth() {
  return {
    register: vi.fn<AuthUseCases["register"]>(async () => fakeSession),
    login: vi.fn<AuthUseCases["login"]>(async () => fakeSession),
    refresh: vi.fn<AuthUseCases["refresh"]>(async () => fakeSession),
    logout: vi.fn<AuthUseCases["logout"]>(async () => undefined),
    getProfile: vi.fn<AuthUseCases["getProfile"]>(async () => fakeSession.user),
  };
}

/** Workspace use cases whose every method is a spy returning plausible data. */
export function createFakeWorkspaces() {
  const workspace: WorkspaceDto = {
    id: "w1",
    name: "Acme",
    slug: "acme",
    role: "OWNER",
    capabilities: [
      "workspace.view",
      "members.view",
      "members.invite",
      "members.changeRole",
      "boards.view",
      "boards.create",
      "boards.edit",
      "boards.delete",
      "columns.create",
      "columns.edit",
      "columns.delete",
      "cards.create",
      "cards.edit",
      "cards.delete",
    ],
    assignableRoles: ["ADMIN", "MEMBER", "VIEWER"],
  };
  const member = {
    id: "m1",
    userId: "user_1",
    name: "Ada",
    email: "ada@example.com",
    avatarUrl: null,
    role: "MEMBER",
  } as const;
  return {
    create: vi.fn<WorkspaceUseCases["create"]>(async () => workspace),
    listForUser: vi.fn<WorkspaceUseCases["listForUser"]>(async () => ({
      items: [workspace],
      nextCursor: null,
    })),
    get: vi.fn<WorkspaceUseCases["get"]>(async () => workspace),
    getBySlug: vi.fn<WorkspaceUseCases["getBySlug"]>(async () => workspace),
    listMembers: vi.fn<WorkspaceUseCases["listMembers"]>(async () => ({
      items: [member],
      nextCursor: null,
    })),
    inviteMember: vi.fn<WorkspaceUseCases["inviteMember"]>(async () => member),
    changeMemberRole: vi.fn<WorkspaceUseCases["changeMemberRole"]>(async () => member),
  };
}

/** Board use cases whose every method is a spy returning a plausible board. */
export function createFakeBoards() {
  const board: BoardDto = {
    id: "b1",
    workspaceId: "w1",
    title: "Roadmap",
    position: "m",
    updatedAt: "2026-12-03T10:00:00.000Z",
  };
  return {
    list: vi.fn<BoardUseCases["list"]>(async () => ({ items: [board], nextCursor: null })),
    get: vi.fn<BoardUseCases["get"]>(async () => board),
    load: vi.fn<BoardUseCases["load"]>(async (): Promise<BoardViewDto> => ({
      board,
      columns: { items: [], nextCursor: null },
    })),
    create: vi.fn<BoardUseCases["create"]>(async () => board),
    rename: vi.fn<BoardUseCases["rename"]>(async () => board),
    move: vi.fn<BoardUseCases["move"]>(async () => board),
    remove: vi.fn<BoardUseCases["remove"]>(async () => undefined),
  };
}

/** Column use cases whose every method is a spy returning a plausible column. */
export function createFakeColumns() {
  const column: ColumnDto = {
    id: "c1",
    boardId: "b1",
    title: "To do",
    position: "m",
    updatedAt: "2026-12-03T10:00:00.000Z",
  };
  return {
    list: vi.fn<ColumnUseCases["list"]>(async () => ({ items: [column], nextCursor: null })),
    create: vi.fn<ColumnUseCases["create"]>(async () => column),
    rename: vi.fn<ColumnUseCases["rename"]>(async () => column),
    move: vi.fn<ColumnUseCases["move"]>(async () => column),
    remove: vi.fn<ColumnUseCases["remove"]>(async () => undefined),
  };
}

/** Card use cases whose every method is a spy returning a plausible card. */
export function createFakeCards() {
  const card: CardDto = {
    id: "k1",
    columnId: "c1",
    title: "Write tests",
    description: null,
    position: "m",
    priority: "MEDIUM",
    dueDate: null,
    assigneeId: null,
    creatorId: "user_1",
    updatedAt: "2026-12-03T10:00:00.000Z",
  };
  return {
    list: vi.fn<CardUseCases["list"]>(async () => ({ items: [card], nextCursor: null })),
    get: vi.fn<CardUseCases["get"]>(async () => card),
    create: vi.fn<CardUseCases["create"]>(async () => card),
    update: vi.fn<CardUseCases["update"]>(async () => card),
    move: vi.fn<CardUseCases["move"]>(async () => card),
    remove: vi.fn<CardUseCases["remove"]>(async () => undefined),
  };
}

/** Token verifier that accepts only the literal token `valid` and maps it to `user_1`. */
export const fakeAccessTokens: AccessTokenService = {
  sign: async () => ({ token: "valid", expiresInSeconds: 900 }),
  verify: async (token) => {
    if (token !== "valid") {
      const { AppError } = await import("@/errors/app-error");
      throw new AppError(401, "UNAUTHENTICATED", "Invalid or expired access token.");
    }
    return { userId: "user_1" };
  },
};
