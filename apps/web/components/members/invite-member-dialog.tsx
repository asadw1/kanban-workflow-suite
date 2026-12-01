/**
 * @file invite-member-dialog.tsx
 * @description Presentational dialog for inviting a registered user by email. It validates with
 * the shared `InviteMemberRequestSchema` and hands parsed values to `onSubmit`; server failures
 * arrive as props.
 */
"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import {
  InviteMemberRequestSchema,
  type AssignableRole,
  type InviteMemberRequest,
} from "shared-types";
import { Input } from "@/components/ui/input";
import { RoleSelect } from "@/components/members/role-select";
import { FormDialog } from "@/shared/components/form-dialog";
import { FormField } from "@/shared/components/form-field";

/** Props for {@link InviteMemberDialog}. */
export interface InviteMemberDialogProps {
  /** Whether the dialog is visible. */
  open: boolean;
  /** Called with the next open state. */
  onOpenChange: (open: boolean) => void;
  /** Roles to offer, from `WorkspaceDto.assignableRoles`. */
  assignableRoles: readonly AssignableRole[];
  /** Called with validated values. */
  onSubmit: (values: InviteMemberRequest) => void;
  /** True while the request is in flight; blocks double submit. */
  isSubmitting: boolean;
  /** General failure message from the server. */
  formError?: string;
  /** Failure that belongs to the email field, for example "no such user". */
  emailError?: string;
}

/**
 * Renders the invite dialog. The form is cleared every time the dialog closes.
 *
 * @param props - See {@link InviteMemberDialogProps}.
 * @returns The dialog element.
 */
export function InviteMemberDialog({
  open,
  onOpenChange,
  assignableRoles,
  onSubmit,
  isSubmitting,
  formError,
  emailError,
}: InviteMemberDialogProps) {
  // Prefer the schema's default, but never preselect a role the server did not offer.
  const defaultRole = assignableRoles.includes("MEMBER") ? "MEMBER" : assignableRoles[0];
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
    // Typed as the parsed output: `role` always has a value here because of `defaultValues`.
  } = useForm<InviteMemberRequest>({
    resolver: zodResolver(InviteMemberRequestSchema),
    defaultValues: { email: "", role: defaultRole },
  });

  // The component stays mounted while closed (so focus can return to the trigger).
  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Invite member"
      description="Add someone who already has an account to this workspace."
      onSubmit={() => void handleSubmit(onSubmit)()}
      submitLabel={isSubmitting ? "Inviting…" : "Send invite"}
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
      <FormField id="invite-email" label="Email" error={errors.email?.message ?? emailError}>
        {(field) => (
          <Input
            {...field}
            type="email"
            autoComplete="off"
            disabled={isSubmitting}
            {...register("email")}
          />
        )}
      </FormField>
      <FormField id="invite-role" label="Role">
        {(field) => (
          <Controller
            control={control}
            name="role"
            render={({ field: role }) => (
              <RoleSelect
                {...field}
                value={role.value}
                roles={assignableRoles}
                onChange={role.onChange}
                disabled={isSubmitting}
              />
            )}
          />
        )}
      </FormField>
    </FormDialog>
  );
}
