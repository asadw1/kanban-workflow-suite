/**
 * @file default-commands.test.ts
 * @description Tests the built-in command providers and the default registry: what each offers
 * in and out of a workspace, and the navigation each command performs.
 */
import type { WorkspaceDto } from "shared-types";
import { describe, expect, it, vi } from "vitest";
import { makeWorkspace } from "@/shared/testing/fixtures";
import {
  defaultCommandRegistry,
  globalNavigationCommands,
  workspaceBoardCommands,
  workspaceMemberCommands,
  workspaceNavigationCommands,
  workspaceSwitchCommands,
} from "@/shared/services/default-commands";

const acme: WorkspaceDto = makeWorkspace();
const beta: WorkspaceDto = makeWorkspace({
  id: "w2",
  name: "Beta Labs",
  slug: "beta",
  role: "MEMBER",
});

const base = () => ({ workspaces: [acme, beta], navigate: vi.fn() });

describe("globalNavigationCommands", () => {
  it("offers home and workspace creation everywhere", () => {
    const ctx = base();
    const commands = globalNavigationCommands(ctx);
    expect(commands.map((c) => c.id)).toEqual(["nav.home", "nav.newWorkspace"]);

    commands[0]?.run();
    commands[1]?.run();
    expect(ctx.navigate.mock.calls).toEqual([["/"], ["/workspaces/new"]]);
  });
});

describe("workspaceNavigationCommands", () => {
  it("offers nothing outside a workspace", () => {
    expect(workspaceNavigationCommands(base())).toEqual([]);
  });

  it("offers the overview of the open workspace", () => {
    const ctx = { ...base(), currentWorkspace: acme };
    const [overview] = workspaceNavigationCommands(ctx);
    expect(overview?.label).toBe("Open Acme");
    overview?.run();
    expect(ctx.navigate).toHaveBeenCalledWith("/acme");
  });
});

describe("workspaceMemberCommands", () => {
  it("offers nothing outside a workspace", () => {
    expect(workspaceMemberCommands(base())).toEqual([]);
  });

  it("opens the members page of the open workspace", () => {
    const ctx = { ...base(), currentWorkspace: acme };
    const [members] = workspaceMemberCommands(ctx);
    expect(members?.capability).toBe("members.view");
    members?.run();
    expect(ctx.navigate).toHaveBeenCalledWith("/acme/settings/members");
  });
});

describe("workspaceBoardCommands", () => {
  it("offers nothing outside a workspace", () => {
    expect(workspaceBoardCommands(base())).toEqual([]);
  });

  it("opens the board list of the open workspace", () => {
    const ctx = { ...base(), currentWorkspace: acme };
    const [boards] = workspaceBoardCommands(ctx);
    expect(boards?.capability).toBe("boards.view");
    boards?.run();
    expect(ctx.navigate).toHaveBeenCalledWith("/acme/boards");
  });
});

describe("workspaceSwitchCommands", () => {
  it("offers every workspace when none is open", () => {
    const commands = workspaceSwitchCommands(base());
    expect(commands.map((c) => c.label)).toEqual(["Switch to Acme", "Switch to Beta Labs"]);
  });

  it("leaves out the open workspace and navigates to the chosen one", () => {
    const ctx = { ...base(), currentWorkspace: acme };
    const commands = workspaceSwitchCommands(ctx);
    expect(commands.map((c) => c.id)).toEqual(["workspace.switch.w2"]);
    commands[0]?.run();
    expect(ctx.navigate).toHaveBeenCalledWith("/beta");
  });

  it("offers nothing when the user has no workspaces", () => {
    expect(workspaceSwitchCommands({ workspaces: [], navigate: vi.fn() })).toEqual([]);
  });
});

describe("defaultCommandRegistry", () => {
  it("combines the providers without duplicate ids", () => {
    const ids = defaultCommandRegistry
      .resolve({ ...base(), currentWorkspace: acme })
      .map((c) => c.id);
    expect(ids).toEqual([
      "nav.home",
      "nav.newWorkspace",
      "workspace.overview",
      "workspace.boards",
      "workspace.members",
      "workspace.switch.w2",
    ]);
  });

  it("hides the members command without the capability", () => {
    const currentWorkspace = makeWorkspace({ capabilities: ["workspace.view"] });
    const ids = defaultCommandRegistry.resolve({ ...base(), currentWorkspace }).map((c) => c.id);
    expect(ids).not.toContain("workspace.members");
  });
});
