/**
 * @file create-workspace-form.test.tsx
 * @description Tests the presentational create-workspace form: slug suggestion that stops once
 * the user edits the slug, shared-schema validation (including reserved names), server error
 * display, pending state and axe.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CreateWorkspaceForm } from "@/components/workspace/create-workspace-form";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";

const setup = (props: Partial<React.ComponentProps<typeof CreateWorkspaceForm>> = {}) => {
  const onSubmit = vi.fn();
  const view = render(<CreateWorkspaceForm onSubmit={onSubmit} isSubmitting={false} {...props} />);
  return { onSubmit, ...view };
};

const submit = () => userEvent.click(screen.getByRole("button", { name: "Create workspace" }));

describe("CreateWorkspaceForm", () => {
  it("suggests a URL name from the workspace name", async () => {
    setup();
    await userEvent.type(screen.getByLabelText("Name"), "Acme Corp");
    expect(screen.getByLabelText("URL name")).toHaveValue("acme-corp");
  });

  it("stops suggesting once the user edits the URL name", async () => {
    setup();
    await userEvent.type(screen.getByLabelText("Name"), "Acme");
    await userEvent.clear(screen.getByLabelText("URL name"));
    await userEvent.type(screen.getByLabelText("URL name"), "my-team");
    await userEvent.type(screen.getByLabelText("Name"), " Corp");
    expect(screen.getByLabelText("URL name")).toHaveValue("my-team");
  });

  it("submits the name and slug", async () => {
    const { onSubmit } = setup();
    await userEvent.type(screen.getByLabelText("Name"), "Acme Corp");
    await submit();
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ name: "Acme Corp", slug: "acme-corp" });
  });

  it("rejects a reserved URL name using the shared schema", async () => {
    const { onSubmit } = setup();
    await userEvent.type(screen.getByLabelText("Name"), "Login");
    await submit();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText("URL name")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent(/reserved/i);
  });

  it("requires a name and a URL name", async () => {
    const { onSubmit } = setup();
    await submit();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("URL name")).toHaveAttribute("aria-invalid", "true");
  });

  it("shows a slug error from the server on the slug field", () => {
    setup({ slugError: "This URL name is already taken. Choose another." });
    expect(screen.getByLabelText("URL name")).toHaveAccessibleDescription(/already taken/);
  });

  it("announces a general server error", () => {
    setup({ formError: "Too many requests." });
    expect(screen.getByRole("alert")).toHaveTextContent("Too many requests.");
  });

  it("disables the form while submitting", () => {
    setup({ isSubmitting: true });
    expect(screen.getByRole("button", { name: "Creating…" })).toBeDisabled();
    expect(screen.getByLabelText("Name")).toBeDisabled();
  });

  it("has no accessibility violations, with or without errors", async () => {
    const { container, rerender } = setup();
    await expectNoA11yViolations(container);
    rerender(
      <CreateWorkspaceForm
        onSubmit={vi.fn()}
        isSubmitting={false}
        formError="Nope"
        slugError="Taken"
      />,
    );
    await expectNoA11yViolations(container);
  });
});
