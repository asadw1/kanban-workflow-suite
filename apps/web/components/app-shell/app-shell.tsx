/**
 * @file app-shell.tsx
 * @description Page frame for signed-in screens: a skip link, a header holding the workspace
 * switcher and the account menu, and the main landmark. Presentational: the switcher and menu
 * are passed in as nodes, so the shell knows nothing about data, routing or the session.
 */
import type { ReactNode } from "react";

/** Id of the main landmark; the skip link and tests target it. */
export const MAIN_CONTENT_ID = "main-content";

/** Props for {@link AppShell}. */
export interface AppShellProps {
  /** Workspace switcher, shown at the start of the header. */
  workspaceSwitcher: ReactNode;
  /** Button that opens the command palette, shown before the account menu. */
  commandTrigger: ReactNode;
  /** Account menu, shown at the end of the header. */
  userMenu: ReactNode;
  /** The page. */
  children: ReactNode;
}

/**
 * Renders the application frame.
 *
 * @param props - See {@link AppShellProps}.
 * @returns The shell element.
 */
export function AppShell({ workspaceSwitcher, commandTrigger, userMenu, children }: AppShellProps) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* First focusable element, so keyboard users can bypass the header (WCAG 2.4.1). It is
          visually hidden until focused. */}
      <a
        href={`#${MAIN_CONTENT_ID}`}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to main content
      </a>
      <header className="flex h-14 items-center justify-between gap-4 border-b border-border px-4">
        <nav aria-label="Workspace" className="flex items-center gap-2">
          {workspaceSwitcher}
        </nav>
        <div className="flex items-center gap-2">
          {commandTrigger}
          {userMenu}
        </div>
      </header>
      {/* tabIndex -1 lets the skip link move focus here without adding a tab stop. */}
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="p-4 outline-none">
        {children}
      </main>
    </div>
  );
}
