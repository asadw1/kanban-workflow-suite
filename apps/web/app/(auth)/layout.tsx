/**
 * @file layout.tsx
 * @description Layout of the unauthenticated `(auth)` route group: a centred main landmark that
 * holds the sign-in and registration cards.
 */
import type { ReactNode } from "react";

/**
 * Wraps auth pages in a centred `<main>` landmark.
 *
 * @param props.children - The matched auth page.
 * @returns The layout element.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return <main className="flex min-h-screen items-center justify-center p-4">{children}</main>;
}
