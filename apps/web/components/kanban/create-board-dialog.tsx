/**
 * @file create-board-dialog.tsx
 * @description Presentational dialog for naming a new board. It validates with the shared
 * `CreateBoardRequestSchema` and hands the parsed values to `onSubmit`; server failures arrive
 * as props.
 */
"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { CreateBoardRequestSchema, type CreateBoardRequest } from "shared-types";
import { Input } from "@/components/ui/input";
import { FormDialog } from "@/shared/components/form-dialog";
import { FormField } from "@/shared/components/form-field";

/** Props for {@link CreateBoardDialog}. */
export interface CreateBoardDialogProps {
  /** Whether the dialog is visible. */
  open: boolean;
  /** Called with the next open state. */
  onOpenChange: (open: boolean) => void;
  /** Called with validated values. */
  onSubmit: (values: CreateBoardRequest) => void;
  /** True while the request is in flight; blocks double submit. */
  isSubmitting: boolean;
  /** Failure message from the server. */
  formError?: string;
}

/**
 * Renders the create-board dialog. The form is cleared every time the dialog closes.
 *
 * @param props - See {@link CreateBoardDialogProps}.
 * @returns The dialog element.
 */
export function CreateBoardDialog({
  open,
  onOpenChange,
  onSubmit,
  isSubmitting,
  formError,
}: CreateBoardDialogProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateBoardRequest>({
    resolver: zodResolver(CreateBoardRequestSchema),
    defaultValues: { title: "" },
  });

  // The component stays mounted while closed (so focus can return to the trigger).
  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New board"
      description="Give the board a name. You can add columns and cards after it is created."
      onSubmit={() => void handleSubmit(onSubmit)()}
      submitLabel={isSubmitting ? "Creating…" : "Create board"}
      isPending={isSubmitting}
    >
      {formError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 p-3 text-sm text-destructive"
        >
          {formError}
        </p>
      ) : null}
      <FormField id="board-title" label="Title" error={errors.title?.message}>
        {(field) => (
          <Input {...field} autoComplete="off" disabled={isSubmitting} {...register("title")} />
        )}
      </FormField>
    </FormDialog>
  );
}
