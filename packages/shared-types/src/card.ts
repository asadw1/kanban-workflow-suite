/**
 * @file card.ts
 * @description Card contracts shared by `apps/web` and `apps/api-server`: the card DTO and the
 * request bodies for creating, editing and moving cards. Cards are ordered within a column by a
 * Lexorank `position`; a move sends only the target column and the one new rank (see
 * `lexorank.ts`). Edits carry the `updatedAt` the editor last saw, which is the optimistic
 * concurrency token: the API refuses a write made against a stale copy instead of silently
 * overwriting a teammate's change.
 */
import { z } from "zod";
import { rankSchema } from "./lexorank";

/** Card priority. Mirrors the Prisma `Priority` enum. */
export const PrioritySchema = z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]);

/** Card priority, inferred from {@link PrioritySchema}. */
export type Priority = z.infer<typeof PrioritySchema>;

/** Card title: trimmed, non-empty and bounded so a card face stays readable. */
export const CardTitleSchema = z.string().trim().min(1).max(200);

/** Card description: free text, bounded so one card cannot hold an unbounded payload. */
export const CardDescriptionSchema = z.string().max(10_000);

/** Card as exposed to clients. */
export const CardDtoSchema = z.object({
  id: z.string(),
  columnId: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  /** Lexorank position among the column cards; sort ascending to display. */
  position: rankSchema,
  priority: PrioritySchema,
  /** ISO-8601 timestamp, or null when no due date is set. */
  dueDate: z.string().datetime().nullable(),
  /** `User.id` of the assignee, who is always a member of the workspace; null when unassigned. */
  assigneeId: z.string().nullable(),
  creatorId: z.string(),
  /** ISO-8601 timestamp of the last change; send it back as `expectedUpdatedAt` when editing. */
  updatedAt: z.string().datetime(),
});

/** Card shape, inferred from {@link CardDtoSchema}. */
export type CardDto = z.infer<typeof CardDtoSchema>;

/**
 * Request body for `POST .../columns/:columnId/cards`. The server appends the card at the end of
 * the column, so no position is accepted.
 */
export const CreateCardRequestSchema = z.object({
  title: CardTitleSchema,
  description: CardDescriptionSchema.nullable().optional(),
  priority: PrioritySchema.optional(),
  dueDate: z.string().datetime().nullable().optional(),
  assigneeId: z.string().min(1).max(64).nullable().optional(),
});

/** Create-card request body, inferred from {@link CreateCardRequestSchema}. */
export type CreateCardRequest = z.infer<typeof CreateCardRequestSchema>;

/**
 * Request body for `PATCH /workspaces/:workspaceId/cards/:cardId`. Only the fields present are
 * changed; `null` clears an optional field. At least one field must be present, otherwise the
 * request would be a no-op that still bumps `updatedAt`.
 */
export const UpdateCardRequestSchema = z
  .object({
    /** The `updatedAt` of the card as the editor last saw it. */
    expectedUpdatedAt: z.string().datetime(),
    title: CardTitleSchema.optional(),
    description: CardDescriptionSchema.nullable().optional(),
    priority: PrioritySchema.optional(),
    dueDate: z.string().datetime().nullable().optional(),
    assigneeId: z.string().min(1).max(64).nullable().optional(),
  })
  .refine(
    ({ expectedUpdatedAt: _token, ...fields }) =>
      Object.values(fields).some((value) => value !== undefined),
    { message: "Provide at least one field to change." },
  );

/** Update-card request body, inferred from {@link UpdateCardRequestSchema}. */
export type UpdateCardRequest = z.infer<typeof UpdateCardRequestSchema>;

/**
 * Request body for `PUT /workspaces/:workspaceId/cards/:cardId/position`. Carries the target
 * column (which may be the current one) and only the moved card's new rank, never an array
 * index, so a reorder or a move across columns is a single-row write. The target column must be
 * on the same board. The server may adjust the rank on a collision and returns the stored card.
 */
export const MoveCardRequestSchema = z.object({
  columnId: z.string().min(1).max(64),
  position: rankSchema,
});

/** Move-card request body, inferred from {@link MoveCardRequestSchema}. */
export type MoveCardRequest = z.infer<typeof MoveCardRequestSchema>;
