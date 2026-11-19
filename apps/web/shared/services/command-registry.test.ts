/**
 * @file command-registry.test.ts
 * @description Tests the registry: provider order, capability-based permission filtering for
 * every role, hiding capability commands outside a workspace, and duplicate-id detection.
 */
import { CAPABILITY_MINIMUM_ROLE, type Role, type WorkspaceDto } from "shared-types";
import { describe, expect, it, vi } from "vitest";
import {
  CommandRegistry,
  type CommandContext,
  type CommandDefinition,
  type CommandProvider,
} from "@/shared/services/command-registry";

const workspaceAs = (role: Role): WorkspaceDto => ({ id: "w1", name: "Acme", slug: "acme", role });

const context = (role?: Role): CommandContext => ({
  workspaces: [],
  currentWorkspace: role ? workspaceAs(role) : undefined,
  navigate: vi.fn(),
});

const command = (id: string, extra: Partial<CommandDefinition> = {}): CommandDefinition => ({
  id,
  label: id,
  group: "Test",
  run: () => undefined,
  ...extra,
});

describe("CommandRegistry", () => {
  it("returns commands in provider order", () => {
    const registry = new CommandRegistry([
      () => [command("a"), command("b")],
      () => [command("c")],
    ]);
    expect(registry.resolve(context()).map((c) => c.id)).toEqual(["a", "b", "c"]);
  });

  it("passes the context to every provider", () => {
    const provider = vi.fn<CommandProvider>(() => []);
    const ctx = context("OWNER");
    new CommandRegistry([provider]).resolve(ctx);
    expect(provider).toHaveBeenCalledWith(ctx);
  });

  it("always shows commands without a capability", () => {
    const registry = new CommandRegistry([() => [command("open")]]);
    expect(registry.resolve(context())).toHaveLength(1);
  });

  it("hides a capability command outside a workspace", () => {
    const registry = new CommandRegistry([
      () => [command("invite", { capability: "members.invite" })],
    ]);
    expect(registry.resolve(context())).toEqual([]);
  });

  it("filters capability commands by role for every role", () => {
    const registry = new CommandRegistry([
      () => [
        command("view", { capability: "members.view" }),
        command("invite", { capability: "members.invite" }),
      ],
    ]);
    const idsFor = (role: Role) => registry.resolve(context(role)).map((c) => c.id);

    expect(idsFor("VIEWER")).toEqual(["view"]);
    expect(idsFor("MEMBER")).toEqual(["view"]);
    expect(idsFor("ADMIN")).toEqual(["view", "invite"]);
    expect(idsFor("OWNER")).toEqual(["view", "invite"]);
    // The registry must agree with the shared capability map the server uses.
    expect(CAPABILITY_MINIMUM_ROLE["members.invite"]).toBe("ADMIN");
  });

  it("rejects duplicate ids even across providers", () => {
    const registry = new CommandRegistry([() => [command("same")], () => [command("same")]]);
    expect(() => registry.resolve(context())).toThrow("Duplicate command id: same");
  });

  it("does not run commands while resolving", () => {
    const run = vi.fn();
    new CommandRegistry([() => [command("x", { run })]]).resolve(context());
    expect(run).not.toHaveBeenCalled();
  });
});
