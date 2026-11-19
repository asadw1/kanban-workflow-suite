/**
 * @file login-form.tsx
 * @description Presentational sign-in form. It validates with the shared `LoginRequestSchema`
 * (the same rules the API enforces), then hands the parsed values to `onSubmit`. It never calls
 * the API; the container owns the mutation, redirects and error mapping.
 */
"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { LoginRequestSchema, type LoginRequest } from "shared-types";
import type { z } from "zod";
import { AuthFormShell } from "@/components/auth/auth-form-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/shared/components/form-field";

/** Props for {@link LoginForm}. */
export interface LoginFormProps {
  /** Called with validated, normalised credentials (email trimmed and lower-cased). */
  onSubmit: (values: LoginRequest) => void;
  /** True while the request is in flight; disables the form so it cannot be double-submitted. */
  isSubmitting: boolean;
  /** Failure message from the server, announced to assistive technology. */
  formError?: string;
  /** Link target of the "create an account" footer link. */
  registerHref: string;
}

/**
 * Renders the sign-in screen content.
 *
 * @param props - See {@link LoginFormProps}.
 * @returns The sign-in card.
 */
export function LoginForm({ onSubmit, isSubmitting, formError, registerHref }: LoginFormProps) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.input<typeof LoginRequestSchema>, unknown, LoginRequest>({
    resolver: zodResolver(LoginRequestSchema),
    defaultValues: { email: "", password: "" },
  });

  return (
    <AuthFormShell
      title="Sign in"
      description="Welcome back. Enter your details to continue."
      footer={
        <>
          No account yet?{" "}
          <Link href={registerHref} className="font-medium text-foreground underline">
            Create one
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
        <FormField id="login-email" label="Email" error={errors.email?.message}>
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
        <FormField id="login-password" label="Password" error={errors.password?.message}>
          {(control) => (
            <Input
              {...control}
              type="password"
              autoComplete="current-password"
              disabled={isSubmitting}
              {...register("password")}
            />
          )}
        </FormField>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthFormShell>
  );
}
