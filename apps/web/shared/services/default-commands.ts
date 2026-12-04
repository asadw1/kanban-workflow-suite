/**
 * @file default-commands.ts
 * @description The palette's built-in providers: global navigation, navigation inside the open
 * workspace, and switching between workspaces. Later features register their own providers in
 * `defaultCommandRegistry`; nothing else needs to change.
 */
import {
  CommandRegistry,
  type CommandDefinition,
  type CommandProvider,
} from "@/shared/services/command-registry";
import { routes } from "@/shared/services/routes";

/** Places reachable from anywhere. */
export const globalNavigationCommands: CommandProvider = ({ navigate }) => [
  {
    id: "nav.home",
    label: "Go to home",
    group: "Navigation",
    keywords: ["start", "dashboard"],
    run: () => navigate(routes.home),
  },
  {
    id: "nav.newWorkspace",
    label: "Create workspace",
    group: "Navigation",
    keywords: ["new", "add"],
    run: () => navigate(routes.newWorkspace),
  },
];

/** Places inside the workspace the user has open; offers nothing outside a workspace. */
export const workspaceNavigationCommands: CommandProvider = ({ currentWorkspace, navigate }) =>
  currentWorkspace
    ? [
        {
          id: "workspace.overview",
          label: `Open ${currentWorkspace.name}`,
          group: "Navigation",
          keywords: ["overview", "workspace"],
          run: () => navigate(routes.workspace(currentWorkspace.slug)),
        },
      ]
    : [];

/** The open workspace's boards, offered only when the API says the caller may see them. */
export const workspaceBoardCommands: CommandProvider = ({ currentWorkspace, navigate }) =>
  currentWorkspace
    ? [
        {
          id: "workspace.boards",
          label: "View boards",
          group: "Navigation",
          keywords: ["kanban", "cards", "columns", "projects"],
          capability: "boards.view",
          run: () => navigate(routes.boards(currentWorkspace.slug)),
        },
      ]
    : [];

/** The open workspace's member roster, offered only when the API says the caller may see it. */
export const workspaceMemberCommands: CommandProvider = ({ currentWorkspace, navigate }) =>
  currentWorkspace
    ? [
        {
          id: "workspace.members",
          label: "View members",
          group: "Navigation",
          keywords: ["people", "team", "invite", "roles", "settings"],
          capability: "members.view",
          run: () => navigate(routes.workspaceMembers(currentWorkspace.slug)),
        },
      ]
    : [];

/** One "Switch to ..." command per workspace the user belongs to, except the open one. */
export const workspaceSwitchCommands: CommandProvider = ({
  workspaces,
  currentWorkspace,
  navigate,
}) =>
  workspaces
    .filter((workspace) => workspace.id !== currentWorkspace?.id)
    .map((workspace): CommandDefinition => ({
      id: `workspace.switch.${workspace.id}`,
      label: `Switch to ${workspace.name}`,
      group: "Workspaces",
      keywords: ["workspace", "change", workspace.slug],
      run: () => navigate(routes.workspace(workspace.slug)),
    }));

/** The registry the app uses. Append providers here as features add commands. */
export const defaultCommandRegistry = new CommandRegistry([
  globalNavigationCommands,
  workspaceNavigationCommands,
  workspaceBoardCommands,
  workspaceMemberCommands,
  workspaceSwitchCommands,
]);
