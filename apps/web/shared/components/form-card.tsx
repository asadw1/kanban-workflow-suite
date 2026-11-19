/**
 * @file form-card.tsx
 * @description Card layout for a single-purpose form page (sign in, register, create workspace):
 * the page heading, a short description, the form, and a footer. Presentational only.
 */
import { useId, type ReactNode } from "react";

/** Props for {@link FormCard}. */
export interface FormCardProps {
  /** Page heading; also the accessible name of the card region. */
  title: string;
  /** One sentence under the heading. */
  description: string;
  /** The form. */
  children: ReactNode;
  /** Optional footer content, usually a link to a related screen. */
  footer?: ReactNode;
}

/**
 * Renders the form card.
 *
 * @param props - See {@link FormCardProps}.
 * @returns The card element.
 */
export function FormCard({ title, description, children, footer }: FormCardProps) {
  // useId keeps the heading id unique if two cards ever appear on one page.
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="grid w-full max-w-sm gap-6 rounded-lg border border-border bg-card p-6 text-card-foreground shadow-sm"
    >
      <header className="grid gap-1">
        <h1 id={titleId} className="text-xl font-semibold">
          {title}
        </h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </header>
      {children}
      {footer ? (
        <footer className="text-center text-sm text-muted-foreground">{footer}</footer>
      ) : null}
    </section>
  );
}
