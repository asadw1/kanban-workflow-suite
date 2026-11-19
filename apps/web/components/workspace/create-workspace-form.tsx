/**
 * @file create-workspace-form.tsx
 * @description Presentational form for creating a workspace. It validates with the shared
 * `CreateWorkspaceRequestSchema` (including reserved slugs), suggests a slug from the name until
 * the user edits the slug themselves, and hands parsed values to `onSubmit`. Server failures
 * arrive as props; the container decides how to map them.
 */
"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { CreateWorkspaceRequestSchema, type CreateWorkspaceRequest } from "shared-types";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormCard } from "@/shared/components/form-card";
import { FormField } from "@/shared/components/form-field";
import { slugify } from "@/shared/utils/slugify";

/** Props for {@link CreateWorkspaceForm}. */
export interface CreateWorkspaceFormProps {
  /** Called with validated values. */
  onSubmit: (values: CreateWorkspaceRequest) => void;
  /** True while the request is in flight; disables the form against double submit. */
  isSubmitting: boolean;
  /** General failure message from the server. */
  formError?: string;
  /** Failure that belongs to the slug field, for example "already taken". */
  slugError?: string;
}

/**
 * Renders the create-workspace card.
 *
 * @param props - See {@link CreateWorkspaceFormProps}.
 * @returns The card element.
 */
export function CreateWorkspaceForm({
  onSubmit,
  isSubmitting,
  formError,
  slugError,
}: CreateWorkspaceFormProps) {
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, dirtyFields },
  } = useForm<z.input<typeof CreateWorkspaceRequestSchema>, unknown, CreateWorkspaceRequest>({
    resolver: zodResolver(CreateWorkspaceRequestSchema),
    defaultValues: { name: "", slug: "" },
  });

  const name = useWatch({ control, name: "name" });
  const slugEdited = Boolean(dirtyFields.slug);

  // Suggest a slug while the user types the name, but stop the moment they edit the slug: their
  // choice must never be overwritten. `setValue` without `shouldDirty` keeps the field pristine.
  useEffect(() => {
    if (!slugEdited) setValue("slug", slugify(name));
  }, [name, slugEdited, setValue]);

  return (
    <FormCard title="Create a workspace" description="A workspace holds your boards and your team.">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
        {formError ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/40 p-3 text-sm text-destructive"
          >
            {formError}
          </p>
        ) : null}
        <FormField id="workspace-name" label="Name" error={errors.name?.message}>
          {(control) => (
            <Input
              {...control}
              type="text"
              autoComplete="organization"
              disabled={isSubmitting}
              {...register("name")}
            />
          )}
        </FormField>
        <FormField
          id="workspace-slug"
          label="URL name"
          hint="Lowercase letters, numbers and hyphens. It appears in your workspace address."
          error={slugError ?? errors.slug?.message}
        >
          {(control) => (
            <Input
              {...control}
              type="text"
              autoComplete="off"
              spellCheck={false}
              disabled={isSubmitting}
              {...register("slug")}
            />
          )}
        </FormField>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Creating…" : "Create workspace"}
        </Button>
      </form>
    </FormCard>
  );
}
