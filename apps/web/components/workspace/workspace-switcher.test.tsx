/**
 * @file workspace-switcher.test.tsx
 * @description Tests the presentational workspace switcher: trigger label, listing with the
 * current workspace selected, selection and create callbacks, loading and error states, keyboard
 * operation, and axe on the open menu.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { WorkspaceSwitcher } from "@/components/workspace/workspace-switcher";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";

const acme = makeWorkspace();
const beta = makeWorkspace({ id: "w2", name: "Beta Labs", slug: "beta", role: "MEMBER" });

const setup = (props: Partial<React.ComponentProps<typeof WorkspaceSwitcher>> = {}) => {
  const handlers = { onSelect: vi.fn(), onCreate: vi.fn(), onRetry: vi.fn() };
  const view = render(
    <WorkspaceSwitcher
      workspaces={[acme, beta]}
      currentSlug="acme"
      isLoading={false}
      {...handlers}
      {...props}
    />,
  );
  return { ...handlers, ...view };
};

describe("WorkspaceSwitcher", () => {
  it("names the trigger after the current workspace", () => {
    setup();
    expect(screen.getByRole("button", { name: "Acme" })).toBeInTheDocument();
  });

  it("prompts to select when no workspace is current", () => {
    setup({ currentSlug: undefined });
    expect(screen.getByRole("button", { name: "Select workspace" })).toBeInTheDocument();
  });

  it("lists workspaces with the current one selected", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Acme" }));
    expect(screen.getByRole("menuitemradio", { name: "Acme" })).toBeChecked();
    expect(screen.getByRole("menuitemradio", { name: "Beta Labs" })).not.toBeChecked();
  });

  it("reports the chosen slug", async () => {
    const { onSelect } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Acme" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Beta Labs" }));
    expect(onSelect).toHaveBeenCalledWith("beta");
  });

  it("offers workspace creation", async () => {
    const { onCreate } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Acme" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Create workspace" }));
    expect(onCreate).toHaveBeenCalledOnce();
  });

  it("is operable from the keyboard", async () => {
    const { onSelect } = setup();
    screen.getByRole("button", { name: "Acme" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("menu")).toBeInTheDocument();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(onSelect).toHaveBeenCalled();
  });

  it("shows a loading row while the list loads", async () => {
    setup({ isLoading: true, workspaces: [], currentSlug: undefined });
    await userEvent.click(screen.getByRole("button", { name: "Select workspace" }));
    expect(screen.getByRole("menuitem", { name: "Loading workspaces…" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("shows the error and lets the user retry", async () => {
    const { onRetry } = setup({ errorMessage: "Unable to reach the server.", workspaces: [] });
    await userEvent.click(screen.getByRole("button", { name: "Select workspace" }));
    expect(screen.getByText("Unable to reach the server.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("has no accessibility violations closed or open", async () => {
    const { container } = setup();
    await expectNoA11yViolations(container);
    await userEvent.click(screen.getByRole("button", { name: "Acme" }));
    await expectNoA11yViolations(document.body);
  });
});
