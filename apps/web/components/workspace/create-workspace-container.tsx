/**
 * @file create-workspace-container.tsx
 * @description Container for the create-workspace page: runs the mutation, shows a taken slug on
 * the slug field and other failures at the top of the form, and opens the new workspace on
 * success.
 */
"use client";

import { CreateWorkspaceForm } from "@/components/workspace/create-workspace-form";
import { useCreateWorkspace } from "@/shared/hooks/use-create-workspace";
import { useNavigation } from "@/shared/hooks/use-navigation";
import { routes } from "@/shared/services/routes";

/** API code returned when the slug belongs to another workspace. */
const SLUG_TAKEN = "SLUG_TAKEN";

/**
 * Renders the create-workspace screen.
 *
 * @returns The form wired to the API.
 * @throws Error outside `AppProviders`.
 * @sideEffects On success navigates to the new workspace.
 */
export function CreateWorkspaceContainer() {
  const navigation = useNavigation();
  const create = useCreateWorkspace();
  const slugTaken = create.error?.code === SLUG_TAKEN;

  return (
    <CreateWorkspaceForm
      onSubmit={(values) =>
        create.mutate(values, {
          onSuccess: (workspace) => navigation.push(routes.workspace(workspace.slug)),
        })
      }
      isSubmitting={create.isPending}
      slugError={slugTaken ? "This URL name is already taken. Choose another." : undefined}
      formError={slugTaken ? undefined : create.error?.message}
    />
  );
}
