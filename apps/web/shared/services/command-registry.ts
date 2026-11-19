/**
 * @file command-registry.ts
 * @description The command palette's extension point. A command is plain data plus a `run`
 * callback; a provider turns the current context (which workspace is open, which workspaces the
 * user has) into commands; the registry gathers every provider and filters the result by the
 * caller's permissions.
 *
 * Open/Closed: a new feature adds a command by registering a provider. Neither the registry nor
 * the palette UI changes. Permission filtering lives here once, so no provider can forget it.
 *
 * Permissions come from the API: each workspace DTO lists the capabilities the caller holds in it,
 * and the registry only checks that list. The web app holds no table of which role may do what.
 *
 * Security note: filtering by capability only hides commands the server would refuse anyway. The
 * API re-checks the caller's role on every request.
 */
import type { Capability, WorkspaceDto } from "shared-types";

/** What a provider needs to know to build commands. */
export interface CommandContext {
  /** Workspaces the user belongs to, in server order. */
  workspaces: readonly WorkspaceDto[];
  /** The workspace named in the URL, when the user is inside one. */
  currentWorkspace?: WorkspaceDto;
  /** Navigates to an application path; commands never touch the router directly. */
  navigate: (path: string) => void;
}

/** One entry in the palette. */
export interface CommandDefinition {
  /** Globally unique and stable, for example `workspace.members`. */
  id: string;
  /** Text shown and searched. */
  label: string;
  /** Section heading the command is listed under. */
  group: string;
  /** Extra search terms that are not in the label. */
  keywords?: readonly string[];
  /**
   * Capability the caller must hold in the current workspace, as reported by the API. A command
   * with a capability is hidden outside a workspace and when the list does not include it.
   */
  capability?: Capability;
  /** Performs the action. Providers close over what they need from the context. */
  run: () => void;
}

/** Builds commands from the context. Returning an empty list means "nothing to offer now". */
export type CommandProvider = (context: CommandContext) => readonly CommandDefinition[];

/** Gathers commands from providers and applies permission filtering. */
export class CommandRegistry {
  /** @param providers - Providers consulted, in order, on every resolution. */
  constructor(private readonly providers: readonly CommandProvider[]) {}

  /**
   * Builds the commands available in a context.
   *
   * @param context - Current workspace, workspace list and navigation.
   * @returns Commands in provider order, without the ones the caller may not use.
   * @throws Error when two commands share an id, which would make selection ambiguous.
   */
  resolve(context: CommandContext): CommandDefinition[] {
    const seen = new Set<string>();
    const available: CommandDefinition[] = [];
    for (const provider of this.providers) {
      for (const command of provider(context)) {
        if (seen.has(command.id)) throw new Error(`Duplicate command id: ${command.id}`);
        seen.add(command.id);
        if (isPermitted(command, context)) available.push(command);
      }
    }
    return available;
  }
}

/** A command without a capability is always shown; one with a capability must be on the DTO list. */
function isPermitted(command: CommandDefinition, context: CommandContext): boolean {
  if (!command.capability) return true;
  return context.currentWorkspace?.capabilities.includes(command.capability) ?? false;
}
