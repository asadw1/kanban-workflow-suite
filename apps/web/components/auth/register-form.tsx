/**
 * @file register-form.tsx
 * @description Presentational registration form. It validates with the shared
 * `RegisterRequestSchema` (the same rules the API enforces), then hands the parsed values to
 * `onSubmit`. It never calls the API; the container owns the mutation and error mapping.
 */
"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { RegisterRequestSchema, type RegisterRequest } from "shared-types";
import type { z } from "zod";
import { AuthFormShell } from "@/components/auth/auth-form-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/shared/components/form-field";

/** Props for {@link RegisterForm}. */
export interface RegisterFormProps {
  /** Called with validated, normalised details (name trimmed, email lower-cased). */
  onSubmit: (values: RegisterRequest) => void;
  /** True while the request is in flight; disables the form so it cannot be double-submitted. */
  isSubmitting: boolean;
  /** Failure message from the server, announced to assistive technology. */
  formError?: string;
  /** Link target of the "sign in" footer link. */
  loginHref: string;
}

/**
 * Renders the registration screen content.
 *
 * @param props - See {@link RegisterFormProps}.
 * @returns The registration card.
 */
export function RegisterForm({ onSubmit, isSubmitting, formError, loginHref }: RegisterFormProps) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.input<typeof RegisterRequestSchema>, unknown, RegisterRequest>({
    resolver: zodResolver(RegisterRequestSchema),
    defaultValues: { name: "", email: "", password: "" },
  });

  return (
    <AuthFormShell
      title="Create your account"
      description="Start collaborating with your team in minutes."
      footer={
        <>
          Already have an account?{" "}
          <Link href={loginHref} className="font-medium text-foreground underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
        {formError ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/40 p-3 text-sm text-destructive"
          >
            {formError}
          </p>
        ) : null}
        <FormField id="register-name" label="Name" error={errors.name?.message}>
          {(control) => (
            <Input
              {...control}
              type="text"
              autoComplete="name"
              disabled={isSubmitting}
              {...register("name")}
            />
          )}
        </FormField>
        <FormField id="register-email" label="Email" error={errors.email?.message}>
          {(control) => (
            <Input
              {...control}
              type="email"
              autoComplete="email"
              disabled={isSubmitting}
              {...register("email")}
            />
          )}
        </FormField>
        <FormField
          id="register-password"
          label="Password"
          hint="Use at least 8 characters. A longer passphrase is better."
          error={errors.password?.message}
        >
          {(control) => (
            <Input
              {...control}
              type="password"
              autoComplete="new-password"
              disabled={isSubmitting}
              {...register("password")}
            />
          )}
        </FormField>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Creating account…" : "Create account"}
        </Button>
      </form>
    </AuthFormShell>
  );
}
