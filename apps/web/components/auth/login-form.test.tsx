/**
 * @file login-form.test.tsx
 * @description Tests the presentational sign-in form: shared-schema validation messages, the
 * normalised values handed to onSubmit, the pending and error states, the footer link, and axe.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/components/auth/login-form";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";

const setup = (props: Partial<React.ComponentProps<typeof LoginForm>> = {}) => {
  const onSubmit = vi.fn();
  const view = render(
    <LoginForm onSubmit={onSubmit} isSubmitting={false} registerHref="/register" {...props} />,
  );
  return { onSubmit, ...view };
};

describe("LoginForm", () => {
  it("submits normalised credentials", async () => {
    const { onSubmit } = setup();
    await userEvent.type(screen.getByLabelText("Email"), "  Ada@Example.COM ");
    await userEvent.type(screen.getByLabelText("Password"), "pw");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ email: "ada@example.com", password: "pw" });
  });

  it("blocks submission and links each error to its field", async () => {
    const { onSubmit } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(onSubmit).not.toHaveBeenCalled();
    const email = screen.getByLabelText("Email");
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAccessibleDescription(/.+/);
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
  });

  it("rejects a malformed email using the shared schema", async () => {
    const { onSubmit } = setup();
    await userEvent.type(screen.getByLabelText("Email"), "not-an-email");
    await userEvent.type(screen.getByLabelText("Password"), "pw");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
  });

  it("disables the form while submitting", () => {
    setup({ isSubmitting: true });
    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
    expect(screen.getByLabelText("Email")).toBeDisabled();
    expect(screen.getByLabelText("Password")).toBeDisabled();
  });

  it("announces a server error", () => {
    setup({ formError: "Email or password is incorrect." });
    expect(screen.getByRole("alert")).toHaveTextContent("Email or password is incorrect.");
  });

  it("links to registration", () => {
    setup({ registerHref: "/register?next=%2Facme" });
    expect(screen.getByRole("link", { name: "Create one" })).toHaveAttribute(
      "href",
      "/register?next=%2Facme",
    );
  });

  it("has no accessibility violations, with or without an error", async () => {
    const { container, rerender } = setup();
    await expectNoA11yViolations(container);
    rerender(
      <LoginForm
        onSubmit={vi.fn()}
        isSubmitting={false}
        registerHref="/register"
        formError="Nope"
      />,
    );
    await expectNoA11yViolations(container);
  });
});
