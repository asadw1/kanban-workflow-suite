/**
 * @file permissions.ts
 * @description The names of the capabilities the API reports to clients. This module is only a
 * vocabulary: it says which strings may appear in `WorkspaceDto.capabilities`, so the API and the
 * web app agree on them.
 *
 * It deliberately holds no rules. Which role holds which capability, and which roles a caller may
 * assign, are decided by the API (`CapabilityPolicy`) and delivered to the client inside the
 * workspace DTO. The client only ever reads the answer; it cannot disagree with the server,
 * because it does not carry a copy of the rules.
 *
 * Security note: the capability list is for showing and hiding controls. The API re-checks the
 * caller's role from the database on every request, so editing the client changes nothing.
 */
import { z } from "zod";

/**
 * Guarded actions a client may be told it holds. Add a name here when a new guarded action is
 * introduced, then give it a minimum role in the API policy in the same change.
 */
export const CapabilitySchema = z.enum([
  /** Open a workspace the caller belongs to. */
  "workspace.view",
  /** See who belongs to a workspace. */
  "members.view",
  /** Add a member to a workspace. */
  "members.invite",
  /** Change a member's role. */
  "members.changeRole",
  /** See the boards of a workspace. */
  "boards.view",
  /** Create a board. */
  "boards.create",
  /** Rename or reorder a board. */
  "boards.edit",
  /** Delete a board together with its columns and cards. */
  "boards.delete",
  /** Add a column to a board. */
  "columns.create",
  /** Rename or reorder a column. */
  "columns.edit",
  /** Delete a column together with its cards. */
  "columns.delete",
  /** Add a card to a column. */
  "cards.create",
  /** Edit, reorder or move a card. */
  "cards.edit",
  /** Delete a card. */
  "cards.delete",
]);

/** Name of a guarded action, inferred from {@link CapabilitySchema}. */
export type Capability = z.infer<typeof CapabilitySchema>;
