/**
 * @file command-registry.test.ts
 * @description Tests the registry: provider order, filtering by the capability list the API
 * reports (and not by role), hiding capability commands outside a workspace, and duplicate-id
 * detection.
 */
import type { Capability, WorkspaceDto } from "shared-types";
import { describe, expect, it, vi } from "vitest";
import {
  CommandRegistry,
  type CommandContext,
  type CommandDefinition,
  type CommandProvider,
} from "@/shared/services/command-registry";
import { makeWorkspace } from "@/shared/testing/fixtures";

const context = (currentWorkspace?: WorkspaceDto): CommandContext => ({
  workspaces: [],
  currentWorkspace,
  navigate: vi.fn(),
});

const withCapabilities = (capabilities: Capability[], role: WorkspaceDto["role"] = "MEMBER") =>
  makeWorkspace({ role, capabilities });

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
    const ctx = context(makeWorkspace());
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

  it("shows a capability command only when the API listed that capability", () => {
    const registry = new CommandRegistry([
      () => [
        command("view", { capability: "members.view" }),
        command("invite", { capability: "members.invite" }),
      ],
    ]);
    const idsFor = (capabilities: Capability[]) =>
      registry.resolve(context(withCapabilities(capabilities))).map((c) => c.id);

    expect(idsFor([])).toEqual([]);
    expect(idsFor(["members.view"])).toEqual(["view"]);
    expect(idsFor(["members.view", "members.invite"])).toEqual(["view", "invite"]);
  });

  it("trusts the API's list over the role, since the client holds no role rules", () => {
    const registry = new CommandRegistry([
      () => [command("invite", { capability: "members.invite" })],
    ]);
    // An OWNER the server did not grant the capability to (for example a future per-workspace
    // restriction) must not see the command; a MEMBER the server did grant it to must.
    expect(registry.resolve(context(withCapabilities([], "OWNER")))).toEqual([]);
    expect(
      registry.resolve(context(withCapabilities(["members.invite"], "MEMBER"))).map((c) => c.id),
    ).toEqual(["invite"]);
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
