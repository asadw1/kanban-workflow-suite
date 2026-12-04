/**
 * @file board.controller.ts
 * @description HTTP transport for boards. Every route sits behind the bearer-token pre-handler;
 * authorization (membership, capability and workspace scoping) is enforced inside
 * {@link BoardService}, so a route cannot forget it. Controllers only parse input and shape
 * output.
 */
import type { FastifyInstance, preHandlerAsyncHookHandler } from "fastify";
import { z } from "zod";
import {
  BoardViewQuerySchema,
  CreateBoardRequestSchema,
  MoveBoardRequestSchema,
  PaginationQuerySchema,
  RenameBoardRequestSchema,
} from "shared-types";
import { requireAuth } from "@/middlewares/authenticate";
import type { BoardService } from "@/services/board.service";

/** The slice of {@link BoardService} the controller depends on (Interface Segregation). */
export type BoardUseCases = Pick<
  BoardService,
  "list" | "get" | "load" | "create" | "rename" | "move" | "remove"
>;

/** Collaborators for {@link registerBoardRoutes}. */
export interface BoardRouteOptions {
  boards: BoardUseCases;
  authenticate: preHandlerAsyncHookHandler;
}

const IdSchema = z.string().min(1).max(64);
const WorkspaceParams = z.object({ workspaceId: IdSchema });
const BoardParams = z.object({ workspaceId: IdSchema, boardId: IdSchema });

/**
 * Registers board routes under `/workspaces/:workspaceId/boards`:
 * `GET` and `POST` on the collection, `GET`, `PATCH` (rename) and `DELETE` on
 * `/:boardId`, `GET /:boardId/view` to load a board with its columns and cards, and
 * `PUT /:boardId/position` for reordering.
 *
 * @param app - Fastify instance.
 * @param options - Service and authentication hook.
 * @returns Nothing.
 * @throws ZodError (rendered as 400) for invalid input; AppError 401/403/404/409 from the
 * authentication hook and the service.
 */
export function registerBoardRoutes(app: FastifyInstance, options: BoardRouteOptions): void {
  const { boards, authenticate } = options;

  // Encapsulated scope so the auth hook applies to exactly these routes.
  void app.register(async (scope) => {
    scope.addHook("preHandler", authenticate);

    scope.get("/workspaces/:workspaceId/boards", async (request) => {
      const { workspaceId } = WorkspaceParams.parse(request.params);
      const query = PaginationQuerySchema.parse(request.query);
      return boards.list(requireAuth(request).userId, workspaceId, query);
    });

    scope.post("/workspaces/:workspaceId/boards", async (request, reply) => {
      const { workspaceId } = WorkspaceParams.parse(request.params);
      const body = CreateBoardRequestSchema.parse(request.body);
      const board = await boards.create(requireAuth(request).userId, workspaceId, body);
      return reply.status(201).send(board);
    });

    scope.get("/workspaces/:workspaceId/boards/:boardId", async (request) => {
      const { workspaceId, boardId } = BoardParams.parse(request.params);
      return boards.get(requireAuth(request).userId, workspaceId, boardId);
    });

    scope.get("/workspaces/:workspaceId/boards/:boardId/view", async (request) => {
      const { workspaceId, boardId } = BoardParams.parse(request.params);
      const query = BoardViewQuerySchema.parse(request.query);
      return boards.load(requireAuth(request).userId, workspaceId, boardId, query);
    });

    scope.patch("/workspaces/:workspaceId/boards/:boardId", async (request) => {
      const { workspaceId, boardId } = BoardParams.parse(request.params);
      const body = RenameBoardRequestSchema.parse(request.body);
      return boards.rename(requireAuth(request).userId, workspaceId, boardId, body);
    });

    scope.put("/workspaces/:workspaceId/boards/:boardId/position", async (request) => {
      const { workspaceId, boardId } = BoardParams.parse(request.params);
      const body = MoveBoardRequestSchema.parse(request.body);
      return boards.move(requireAuth(request).userId, workspaceId, boardId, body);
    });

    scope.delete("/workspaces/:workspaceId/boards/:boardId", async (request, reply) => {
      const { workspaceId, boardId } = BoardParams.parse(request.params);
      await boards.remove(requireAuth(request).userId, workspaceId, boardId);
      return reply.status(204).send();
    });
  });
}
