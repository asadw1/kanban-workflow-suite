/**
 * @file workspace.ts
 * @description Workspace and membership contracts shared by `apps/web` and `apps/api-server`:
 * roles, workspace and member DTOs, and the request bodies for creating workspaces, inviting
 * members and changing roles. The `Role` values mirror the Prisma `Role` enum.
 */
import { z } from "zod";
import { EmailSchema } from "./auth";
import { CapabilitySchema } from "./permissions";

/**
 * Workspace roles, ordered from most to least privileged.
 * Must stay in sync with the Prisma `Role` enum; RBAC checks compare against this order.
 */
export const RoleSchema = z.enum(["OWNER", "ADMIN", "MEMBER", "VIEWER"]);

/** Workspace role, inferred from {@link RoleSchema}. */
export type Role = z.infer<typeof RoleSchema>;

/**
 * Roles that may be assigned through invites and role changes.
 * `OWNER` is excluded so ownership can only change through a dedicated transfer flow, which
 * prevents a workspace ending up with zero or silently duplicated owners.
 */
export const AssignableRoleSchema = RoleSchema.exclude(["OWNER"]);

/** Assignable role, inferred from {@link AssignableRoleSchema}. */
export type AssignableRole = z.infer<typeof AssignableRoleSchema>;

/**
 * Slugs that can never name a workspace because they are, or may become, top-level URL
 * segments of the web app. Workspace pages live at `/{slug}`, so a workspace called `login`
 * would shadow the sign-in page (or be unreachable behind it).
 *
 * Invariant: every top-level route folder and every first path segment in the web route
 * registry must appear here. `apps/web` has a test that fails when one is missing. Add the
 * segment here in the same change that adds the route. The list also holds common
 * product-surface names so they stay available for future pages without a breaking rename.
 */
export const RESERVED_WORKSPACE_SLUGS: readonly string[] = [
  // Current top-level routes.
  "api",
  "login",
  "register",
  "workspaces",
  // Planned or likely top-level routes and system names.
  "account",
  "admin",
  "app",
  "auth",
  "billing",
  "dashboard",
  "docs",
  "forgot-password",
  "health",
  "help",
  "invite",
  "invites",
  "logout",
  "new",
  "privacy",
  "profile",
  "reset-password",
  "settings",
  "sign-in",
  "sign-up",
  "signin",
  "signup",
  "static",
  "status",
  "support",
  "terms",
  "verify",
  "www",
];

const RESERVED_SLUG_SET: ReadonlySet<string> = new Set(RESERVED_WORKSPACE_SLUGS);

/**
 * URL-safe workspace slug: lowercase alphanumerics separated by single hyphens, and not one of
 * the {@link RESERVED_WORKSPACE_SLUGS}. Globally unique (`Workspace.slug`), so uniqueness is
 * enforced by the database, not here.
 *
 * The reserved check lives in the shared schema so the API (create and lookup) and the web
 * form reject the same values with the same message.
 */
export const WorkspaceSlugSchema = z
  .string()
  .min(3)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens")
  .refine((slug) => !RESERVED_SLUG_SET.has(slug), {
    message: "This name is reserved. Choose another.",
  });

/** Request body for `POST /workspaces`. The caller becomes the `OWNER`. */
export const CreateWorkspaceRequestSchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: WorkspaceSlugSchema,
});

/** Create-workspace request body, inferred from {@link CreateWorkspaceRequestSchema}. */
export type CreateWorkspaceRequest = z.infer<typeof CreateWorkspaceRequestSchema>;

/**
 * Workspace as exposed to clients, including what the requesting user may do in it.
 *
 * `capabilities` and `assignableRoles` are computed by the API from the caller's role, so the UI
 * shows exactly the controls the server will honour without holding a copy of the rules. They are
 * a display hint only; the API re-checks the role on every request.
 */
export const WorkspaceDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  role: RoleSchema,
  /** Guarded actions the caller holds in this workspace. */
  capabilities: z.array(CapabilitySchema),
  /** Roles the caller may grant to members and may modify on members. Empty for non-admins. */
  assignableRoles: z.array(AssignableRoleSchema),
});

/** Workspace shape, inferred from {@link WorkspaceDtoSchema}. */
export type WorkspaceDto = z.infer<typeof WorkspaceDtoSchema>;

/** Workspace member as exposed to clients. */
export const WorkspaceMemberDtoSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  email: z.string().email(),
  avatarUrl: z.string().url().nullable(),
  role: RoleSchema,
});

/** Workspace member shape, inferred from {@link WorkspaceMemberDtoSchema}. */
export type WorkspaceMemberDto = z.infer<typeof WorkspaceMemberDtoSchema>;

/** Request body for `POST /workspaces/:workspaceId/members` (invite by email). */
export const InviteMemberRequestSchema = z.object({
  email: EmailSchema,
  role: AssignableRoleSchema.default("MEMBER"),
});

/** Invite request body, inferred from {@link InviteMemberRequestSchema}. */
export type InviteMemberRequest = z.infer<typeof InviteMemberRequestSchema>;

/** Request body for `PATCH /workspaces/:workspaceId/members/:memberId`. */
export const ChangeMemberRoleRequestSchema = z.object({
  role: AssignableRoleSchema,
});

/** Change-role request body, inferred from {@link ChangeMemberRoleRequestSchema}. */
export type ChangeMemberRoleRequest = z.infer<typeof ChangeMemberRoleRequestSchema>;
