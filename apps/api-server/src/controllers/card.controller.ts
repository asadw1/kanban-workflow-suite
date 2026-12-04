/**
 * @file card.controller.ts
 * @description HTTP transport for cards. Collection routes (list, create) nest under a column;
 * item routes address a card by id within the workspace, because a card's column can change.
 * Every route sits behind the bearer-token pre-handler; authorization (membership, capability
 * and the card -> column -> board -> workspace scoping) is enforced inside {@link CardService},
 * so a route cannot forget it. Controllers only parse input and shape output.
 */
import type { FastifyInstance, preHandlerAsyncHookHandler } from "fastify";
import { z } from "zod";
import {
  CreateCardRequestSchema,
  MoveCardRequestSchema,
  PaginationQuerySchema,
  UpdateCardRequestSchema,
} from "shared-types";
import { requireAuth } from "@/middlewares/authenticate";
import type { CardService } from "@/services/card.service";

/** The slice of {@link CardService} the controller depends on (Interface Segregation). */
export type CardUseCases = Pick<
  CardService,
  "list" | "get" | "create" | "update" | "move" | "remove"
>;

/** Collaborators for {@link registerCardRoutes}. */
export interface CardRouteOptions {
  cards: CardUseCases;
  authenticate: preHandlerAsyncHookHandler;
}

const IdSchema = z.string().min(1).max(64);
const ColumnParams = z.object({ workspaceId: IdSchema, boardId: IdSchema, columnId: IdSchema });
const CardParams = z.object({ workspaceId: IdSchema, cardId: IdSchema });

/**
 * Registers card routes: `GET` and `POST` on
 * `/workspaces/:workspaceId/boards/:boardId/columns/:columnId/cards`, and `GET`, `PATCH`,
 * `DELETE` plus `PUT .../position` (move) on `/workspaces/:workspaceId/cards/:cardId`.
 *
 * @param app - Fastify instance.
 * @param options - Service and authentication hook.
 * @returns Nothing.
 * @throws ZodError (rendered as 400) for invalid input; AppError 401/403/404/409 from the
 * authentication hook and the service.
 */
export function registerCardRoutes(app: FastifyInstance, options: CardRouteOptions): void {
  const { cards, authenticate } = options;
  const collection = "/workspaces/:workspaceId/boards/:boardId/columns/:columnId/cards";
  const item = "/workspaces/:workspaceId/cards/:cardId";

  // Encapsulated scope so the auth hook applies to exactly these routes.
  void app.register(async (scope) => {
    scope.addHook("preHandler", authenticate);

    scope.get(collection, async (request) => {
      const { workspaceId, boardId, columnId } = ColumnParams.parse(request.params);
      const query = PaginationQuerySchema.parse(request.query);
      return cards.list(requireAuth(request).userId, workspaceId, boardId, columnId, query);
    });

    scope.post(collection, async (request, reply) => {
      const { workspaceId, boardId, columnId } = ColumnParams.parse(request.params);
      const body = CreateCardRequestSchema.parse(request.body);
      const card = await cards.create(
        requireAuth(request).userId,
        workspaceId,
        boardId,
        columnId,
        body,
      );
      return reply.status(201).send(card);
    });

    scope.get(item, async (request) => {
      const { workspaceId, cardId } = CardParams.parse(request.params);
      return cards.get(requireAuth(request).userId, workspaceId, cardId);
    });

    scope.patch(item, async (request) => {
      const { workspaceId, cardId } = CardParams.parse(request.params);
      const body = UpdateCardRequestSchema.parse(request.body);
      return cards.update(requireAuth(request).userId, workspaceId, cardId, body);
    });

    scope.put(`${item}/position`, async (request) => {
      const { workspaceId, cardId } = CardParams.parse(request.params);
      const body = MoveCardRequestSchema.parse(request.body);
      return cards.move(requireAuth(request).userId, workspaceId, cardId, body);
    });

    scope.delete(item, async (request, reply) => {
      const { workspaceId, cardId } = CardParams.parse(request.params);
      await cards.remove(requireAuth(request).userId, workspaceId, cardId);
      return reply.status(204).send();
    });
  });
}
