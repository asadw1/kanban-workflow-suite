/**
 * @file column.controller.ts
 * @description HTTP transport for columns, nested under a board. Every route sits behind the
 * bearer-token pre-handler; authorization (membership, capability and workspace/board scoping) is
 * enforced inside {@link ColumnService}, so a route cannot forget it. Controllers only parse
 * input and shape output.
 */
import type { FastifyInstance, preHandlerAsyncHookHandler } from "fastify";
import { z } from "zod";
import {
  CreateColumnRequestSchema,
  MoveColumnRequestSchema,
  PaginationQuerySchema,
  RenameColumnRequestSchema,
} from "shared-types";
import { requireAuth } from "@/middlewares/authenticate";
import type { ColumnService } from "@/services/column.service";

/** The slice of {@link ColumnService} the controller depends on (Interface Segregation). */
export type ColumnUseCases = Pick<ColumnService, "list" | "create" | "rename" | "move" | "remove">;

/** Collaborators for {@link registerColumnRoutes}. */
export interface ColumnRouteOptions {
  columns: ColumnUseCases;
  authenticate: preHandlerAsyncHookHandler;
}

const IdSchema = z.string().min(1).max(64);
const BoardParams = z.object({ workspaceId: IdSchema, boardId: IdSchema });
const ColumnParams = z.object({ workspaceId: IdSchema, boardId: IdSchema, columnId: IdSchema });

/**
 * Registers column routes under `/workspaces/:workspaceId/boards/:boardId/columns`:
 * `GET` and `POST` on the collection, `PATCH` (rename) and `DELETE` on `/:columnId`, and
 * `PUT /:columnId/position` for reordering.
 *
 * @param app - Fastify instance.
 * @param options - Service and authentication hook.
 * @returns Nothing.
 * @throws ZodError (rendered as 400) for invalid input; AppError 401/403/404/409 from the
 * authentication hook and the service.
 */
export function registerColumnRoutes(app: FastifyInstance, options: ColumnRouteOptions): void {
  const { columns, authenticate } = options;
  const collection = "/workspaces/:workspaceId/boards/:boardId/columns";

  // Encapsulated scope so the auth hook applies to exactly these routes.
  void app.register(async (scope) => {
    scope.addHook("preHandler", authenticate);

    scope.get(collection, async (request) => {
      const { workspaceId, boardId } = BoardParams.parse(request.params);
      const query = PaginationQuerySchema.parse(request.query);
      return columns.list(requireAuth(request).userId, workspaceId, boardId, query);
    });

    scope.post(collection, async (request, reply) => {
      const { workspaceId, boardId } = BoardParams.parse(request.params);
      const body = CreateColumnRequestSchema.parse(request.body);
      const column = await columns.create(requireAuth(request).userId, workspaceId, boardId, body);
      return reply.status(201).send(column);
    });

    scope.patch(`${collection}/:columnId`, async (request) => {
      const { workspaceId, boardId, columnId } = ColumnParams.parse(request.params);
      const body = RenameColumnRequestSchema.parse(request.body);
      return columns.rename(requireAuth(request).userId, workspaceId, boardId, columnId, body);
    });

    scope.put(`${collection}/:columnId/position`, async (request) => {
      const { workspaceId, boardId, columnId } = ColumnParams.parse(request.params);
      const body = MoveColumnRequestSchema.parse(request.body);
      return columns.move(requireAuth(request).userId, workspaceId, boardId, columnId, body);
    });

    scope.delete(`${collection}/:columnId`, async (request, reply) => {
      const { workspaceId, boardId, columnId } = ColumnParams.parse(request.params);
      await columns.remove(requireAuth(request).userId, workspaceId, boardId, columnId);
      return reply.status(204).send();
    });
  });
}
