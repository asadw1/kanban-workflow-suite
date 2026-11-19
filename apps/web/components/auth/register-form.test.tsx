/**
 * @file register-form.test.tsx
 * @description Tests the presentational registration form: shared-schema rules (name, email,
 * password length), normalised values, pending and error states, the hint, and axe.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RegisterForm } from "@/components/auth/register-form";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";

const setup = (props: Partial<React.ComponentProps<typeof RegisterForm>> = {}) => {
  const onSubmit = vi.fn();
  const view = render(
    <RegisterForm onSubmit={onSubmit} isSubmitting={false} loginHref="/login" {...props} />,
  );
  return { onSubmit, ...view };
};

async function fill(name: string, email: string, password: string) {
  if (name) await userEvent.type(screen.getByLabelText("Name"), name);
  if (email) await userEvent.type(screen.getByLabelText("Email"), email);
  if (password) await userEvent.type(screen.getByLabelText("Password"), password);
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));
}

describe("RegisterForm", () => {
  it("submits trimmed name and lower-cased email", async () => {
    const { onSubmit } = setup();
    await fill("  Ada Lovelace ", "Ada@Example.com", "correct horse");

    expect(onSubmit.mock.calls[0]?.[0]).toEqual({
      name: "Ada Lovelace",
      email: "ada@example.com",
      password: "correct horse",
    });
  });

  it("rejects a password shorter than the policy and keeps the hint available", async () => {
    const { onSubmit } = setup();
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(/at least 8/i);

    await fill("Ada", "ada@example.com", "short");

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
  });

  it("requires every field", async () => {
    const { onSubmit } = setup();
    await fill("", "", "");
    expect(onSubmit).not.toHaveBeenCalled();
    for (const label of ["Name", "Email", "Password"]) {
      expect(screen.getByLabelText(label)).toHaveAttribute("aria-invalid", "true");
    }
  });

  it("disables the form while submitting", () => {
    setup({ isSubmitting: true });
    expect(screen.getByRole("button", { name: "Creating account…" })).toBeDisabled();
    expect(screen.getByLabelText("Name")).toBeDisabled();
  });

  it("announces a server error and links to sign in", () => {
    setup({
      formError: "An account with this email already exists.",
      loginHref: "/login?next=%2Fx",
    });
    expect(screen.getByRole("alert")).toHaveTextContent("already exists");
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login?next=%2Fx",
    );
  });

  it("has no accessibility violations, with or without an error", async () => {
    const { container, rerender } = setup();
    await expectNoA11yViolations(container);
    rerender(
      <RegisterForm onSubmit={vi.fn()} isSubmitting={false} loginHref="/login" formError="Nope" />,
    );
    await expectNoA11yViolations(container);
  });
});
