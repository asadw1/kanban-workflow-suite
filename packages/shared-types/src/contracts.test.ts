/**
 * @file contracts.test.ts
 * @description Unit tests for the auth and workspace Zod contracts: input normalisation and the
 * rules that protect invariants (no OWNER via invite, bounded passwords, valid slugs).
 */
import { describe, expect, it } from "vitest";
import {
  ChangeMemberRoleRequestSchema,
  CapabilitySchema,
  CreateWorkspaceRequestSchema,
  InviteMemberRequestSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
  RESERVED_WORKSPACE_SLUGS,
  WorkspaceDtoSchema,
  WorkspaceSlugSchema,
} from "./index";

describe("auth contracts", () => {
  it("normalises email and trims name on register", () => {
    const parsed = RegisterRequestSchema.parse({
      email: "  Ada@Example.COM ",
      name: "  Ada ",
      password: "correct horse",
    });
    expect(parsed.email).toBe("ada@example.com");
    expect(parsed.name).toBe("Ada");
  });

  it("rejects short and oversized passwords on register", () => {
    const base = { email: "a@b.co", name: "A" };
    expect(RegisterRequestSchema.safeParse({ ...base, password: "short" }).success).toBe(false);
    expect(RegisterRequestSchema.safeParse({ ...base, password: "x".repeat(129) }).success).toBe(
      false,
    );
  });

  it("does not apply the password policy on login", () => {
    expect(LoginRequestSchema.safeParse({ email: "a@b.co", password: "old" }).success).toBe(true);
  });
});

describe("workspace contracts", () => {
  it("accepts valid slugs and rejects malformed ones", () => {
    const ok = (slug: string) =>
      CreateWorkspaceRequestSchema.safeParse({ name: "W", slug }).success;
    expect(ok("acme-corp")).toBe(true);
    expect(ok("Acme")).toBe(false);
    expect(ok("-acme")).toBe(false);
    expect(ok("acme--corp")).toBe(false);
    expect(ok("ab")).toBe(false);
  });

  it("rejects every reserved slug with a clear message", () => {
    for (const slug of RESERVED_WORKSPACE_SLUGS) {
      const result = CreateWorkspaceRequestSchema.safeParse({ name: "W", slug });
      expect(result.success, slug).toBe(false);
      if (!result.success) expect(result.error.issues[0]?.message).toMatch(/reserved/);
    }
  });

  it("keeps reserved slugs valid in format, so only the reserved rule rejects them", () => {
    // Guards against a reserved entry that the format rule already blocks (dead weight) or
    // that is too short to ever match (a silent gap).
    for (const slug of RESERVED_WORKSPACE_SLUGS) {
      expect(slug, slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(slug.length, slug).toBeGreaterThanOrEqual(3);
    }
    expect(new Set(RESERVED_WORKSPACE_SLUGS).size).toBe(RESERVED_WORKSPACE_SLUGS.length);
  });

  it("allows slugs that merely contain or extend a reserved word", () => {
    expect(WorkspaceSlugSchema.safeParse("login-team").success).toBe(true);
    expect(WorkspaceSlugSchema.safeParse("my-settings").success).toBe(true);
    expect(WorkspaceSlugSchema.safeParse("apis").success).toBe(true);
  });

  it("defaults invited members to MEMBER and refuses OWNER", () => {
    expect(InviteMemberRequestSchema.parse({ email: "a@b.co" }).role).toBe("MEMBER");
    expect(InviteMemberRequestSchema.safeParse({ email: "a@b.co", role: "OWNER" }).success).toBe(
      false,
    );
    expect(ChangeMemberRoleRequestSchema.safeParse({ role: "OWNER" }).success).toBe(false);
  });
});

describe("workspace DTO permissions", () => {
  const dto = {
    id: "w1",
    name: "Acme",
    slug: "acme",
    role: "ADMIN",
    capabilities: ["workspace.view", "members.invite"],
    assignableRoles: ["MEMBER", "VIEWER"],
  };

  it("accepts the capabilities and assignable roles the API computes", () => {
    expect(WorkspaceDtoSchema.parse(dto)).toEqual(dto);
  });

  it("requires both fields, so the UI never has to guess a default", () => {
    const { capabilities: _capabilities, ...withoutCapabilities } = dto;
    const { assignableRoles: _assignable, ...withoutAssignable } = dto;
    expect(WorkspaceDtoSchema.safeParse(withoutCapabilities).success).toBe(false);
    expect(WorkspaceDtoSchema.safeParse(withoutAssignable).success).toBe(false);
  });

  it("rejects a capability name the contract does not define", () => {
    expect(
      WorkspaceDtoSchema.safeParse({ ...dto, capabilities: ["workspace.delete"] }).success,
    ).toBe(false);
  });

  it("never lets OWNER appear as an assignable role", () => {
    expect(WorkspaceDtoSchema.safeParse({ ...dto, assignableRoles: ["OWNER"] }).success).toBe(
      false,
    );
  });

  it("names the guarded actions in one place", () => {
    expect(CapabilitySchema.options).toEqual([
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
    ]);
  });
});
