/**
 * @file auth-form-shell.tsx
 * @description Card layout shared by the sign-in and registration screens: the page heading,
 * a short description, the form, and a footer link to the sibling screen. Presentational only.
 */
import type { ReactNode } from "react";

/** Props for {@link AuthFormShell}. */
export interface AuthFormShellProps {
  /** Page heading; also the accessible name of the card region. */
  title: string;
  /** One sentence under the heading. */
  description: string;
  /** The form. */
  children: ReactNode;
  /** Footer content, usually a link to the other auth screen. */
  footer: ReactNode;
}

/**
 * Renders the auth card.
 *
 * @param props - See {@link AuthFormShellProps}.
 * @returns The card element.
 */
export function AuthFormShell({ title, description, children, footer }: AuthFormShellProps) {
  return (
    <section
      aria-labelledby="auth-title"
      className="grid w-full max-w-sm gap-6 rounded-lg border border-border bg-card p-6 text-card-foreground shadow-sm"
    >
      <header className="grid gap-1">
        <h1 id="auth-title" className="text-xl font-semibold">
          {title}
        </h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </header>
      {children}
      <footer className="text-center text-sm text-muted-foreground">{footer}</footer>
    </section>
  );
}
