/**
 * @file use-commands.ts
 * @description Builds the list of palette commands for the current screen: the user's
 * workspaces, the workspace named in the URL (with the caller's role from the API), and the
 * navigation function, all handed to the registry, which applies permission filtering.
 */
"use client";

import { useMemo } from "react";
import { useNavigation } from "@/shared/hooks/use-navigation";
import { useWorkspaces } from "@/shared/hooks/use-workspaces";
import type { CommandDefinition, CommandRegistry } from "@/shared/services/command-registry";
import { defaultCommandRegistry } from "@/shared/services/default-commands";
import { FIRST_PAGE } from "@/shared/utils/pagination";
import { currentWorkspaceSlug } from "@/shared/utils/workspace-slug";

/**
 * @param registry - Source of commands; injectable for tests, defaults to the app registry.
 * @returns The commands the signed-in user may use right now.
 * @throws Error outside `AppProviders`, or when the registry reports duplicate command ids.
 */
export function useCommands(
  registry: CommandRegistry = defaultCommandRegistry,
): CommandDefinition[] {
  const navigation = useNavigation();
  const { data } = useWorkspaces(FIRST_PAGE);
  const slug = currentWorkspaceSlug(navigation.pathname);

  return useMemo(() => {
    const workspaces = data?.items ?? [];
    return registry.resolve({
      workspaces,
      currentWorkspace: workspaces.find((workspace) => workspace.slug === slug),
      navigate: navigation.push,
    });
  }, [registry, data, slug, navigation]);
}
