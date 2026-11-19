/**
 * @file app-shell.test.tsx
 * @description Tests the application frame: landmarks, the skip link as the first tab stop and
 * its target, slot placement, and axe.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AppShell, MAIN_CONTENT_ID } from "@/components/app-shell/app-shell";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";

const setup = () =>
  render(
    <AppShell
      workspaceSwitcher={<button>Switcher</button>}
      commandTrigger={<button>Search</button>}
      userMenu={<button>Account</button>}
    >
      <p>page body</p>
    </AppShell>,
  );

describe("AppShell", () => {
  it("exposes banner, workspace navigation and main landmarks", () => {
    setup();
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Workspace" })).toContainElement(
      screen.getByText("Switcher"),
    );
    expect(screen.getByRole("main")).toContainElement(screen.getByText("page body"));
    expect(screen.getByRole("banner")).toContainElement(screen.getByText("Account"));
  });

  it("makes the skip link the first tab stop and points it at main", async () => {
    setup();
    await userEvent.tab();
    const skip = screen.getByRole("link", { name: "Skip to main content" });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute("href", `#${MAIN_CONTENT_ID}`);
    expect(screen.getByRole("main")).toHaveAttribute("id", MAIN_CONTENT_ID);
  });

  it("has no accessibility violations", async () => {
    const { container } = setup();
    await expectNoA11yViolations(container);
  });
});
