/**
 * @file command-palette.test.tsx
 * @description Tests the presentational palette and its trigger: grouped listing, live
 * filtering by label and keyword, keyboard selection, empty state, closing, and axe.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CommandPalette } from "@/components/command-palette/command-palette";
import { CommandPaletteTrigger } from "@/components/command-palette/command-palette-trigger";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";

const commands = [
  { id: "nav.home", label: "Go to home", group: "Navigation", keywords: ["dashboard"] },
  { id: "nav.new", label: "Create workspace", group: "Navigation" },
  { id: "switch.beta", label: "Switch to Beta Labs", group: "Workspaces", keywords: ["beta"] },
];

const setup = (props: Partial<React.ComponentProps<typeof CommandPalette>> = {}) => {
  const handlers = { onOpenChange: vi.fn(), onRun: vi.fn() };
  const view = render(<CommandPalette open commands={commands} {...handlers} {...props} />);
  return { ...handlers, ...view };
};

describe("CommandPalette", () => {
  it("is a named dialog with a labelled search box", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Search commands" })).toBeInTheDocument();
  });

  it("lists commands under their group headings", () => {
    setup();
    const navigation = screen.getByRole("group", { name: "Navigation" });
    expect(navigation).toHaveTextContent("Go to home");
    expect(navigation).toHaveTextContent("Create workspace");
    expect(screen.getByRole("group", { name: "Workspaces" })).toHaveTextContent("Beta Labs");
  });

  it("renders nothing when closed", () => {
    setup({ open: false });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("filters by label", async () => {
    setup();
    await userEvent.type(screen.getByRole("combobox"), "create");
    expect(screen.getByRole("option", { name: "Create workspace" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Go to home" })).not.toBeInTheDocument();
  });

  it("filters by keyword", async () => {
    setup();
    await userEvent.type(screen.getByRole("combobox"), "dashboard");
    expect(screen.getByRole("option", { name: "Go to home" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Create workspace" })).not.toBeInTheDocument();
  });

  it("says so when nothing matches", async () => {
    setup();
    await userEvent.type(screen.getByRole("combobox"), "zzzz");
    expect(screen.getByText("No matching commands.")).toBeInTheDocument();
  });

  it("runs a command chosen with the mouse", async () => {
    const { onRun } = setup();
    await userEvent.click(screen.getByRole("option", { name: "Switch to Beta Labs" }));
    expect(onRun).toHaveBeenCalledWith("switch.beta");
  });

  it("runs the highlighted command with the keyboard", async () => {
    const { onRun } = setup();
    await userEvent.type(screen.getByRole("combobox"), "create{Enter}");
    expect(onRun).toHaveBeenCalledWith("nav.new");
  });

  it("asks to close on Escape", async () => {
    const { onOpenChange } = setup();
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("has no accessibility violations", async () => {
    setup();
    await expectNoA11yViolations(document.body);
  });
});

describe("CommandPaletteTrigger", () => {
  it("opens the palette and announces its shortcut", async () => {
    const onOpen = vi.fn();
    const { container } = render(<CommandPaletteTrigger onOpen={onOpen} />);
    const button = screen.getByRole("button", { name: "Search commands" });
    expect(button).toHaveAttribute("aria-keyshortcuts", "Control+K Meta+K");

    await userEvent.click(button);

    expect(onOpen).toHaveBeenCalledOnce();
    await expectNoA11yViolations(container);
  });
});
