/**
 * @file layout.tsx
 * @description Layout of the signed-in `(dashboard)` route group. Thin by rule: the sign-in guard
 * wraps the application frame, so nothing below renders for signed-out visitors.
 */
import type { ReactNode } from "react";
import { AppShellContainer } from "@/components/app-shell/app-shell-container";
import { AuthGate } from "@/components/auth/auth-gate";

/**
 * Guards and frames every signed-in page.
 *
 * @param props.children - The matched page.
 * @returns The guarded shell.
 */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGate>
      <AppShellContainer>{children}</AppShellContainer>
    </AuthGate>
  );
}
