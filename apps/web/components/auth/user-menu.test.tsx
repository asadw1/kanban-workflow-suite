/**
 * @file user-menu.test.tsx
 * @description Tests the presentational account menu: identity display, sign-out callback,
 * pending state, availability without a profile, and axe.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { UserMenu } from "@/components/auth/user-menu";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";

const user = { id: "u1", email: "ada@example.com", name: "Ada Lovelace", avatarUrl: null };

const setup = (props: Partial<React.ComponentProps<typeof UserMenu>> = {}) => {
  const onSignOut = vi.fn();
  const view = render(
    <UserMenu user={user} onSignOut={onSignOut} isSigningOut={false} {...props} />,
  );
  return { onSignOut, ...view };
};

describe("UserMenu", () => {
  it("shows who is signed in", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
  });

  it("signs out", async () => {
    const { onSignOut } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    expect(onSignOut).toHaveBeenCalledOnce();
  });

  it("disables sign-out while it is in flight", async () => {
    setup({ isSigningOut: true });
    await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
    expect(screen.getByRole("menuitem", { name: "Signing out…" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("still offers sign-out when the profile is unavailable", async () => {
    const { onSignOut } = setup({ user: undefined });
    await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
    expect(screen.queryByText("ada@example.com")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    expect(onSignOut).toHaveBeenCalledOnce();
  });

  it("has no accessibility violations closed or open", async () => {
    const { container } = setup();
    await expectNoA11yViolations(container);
    await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
    await expectNoA11yViolations(document.body);
  });
});
