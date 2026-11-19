/**
 * @file register-container.test.tsx
 * @description Tests the registration container over a fake transport: success signs in and
 * redirects safely, a taken email is announced, and an existing session skips the form.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { RegisterContainer } from "@/components/auth/register-container";
import { ApiError } from "@/shared/services/api-error";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";
import { createFakeServices, renderWithServices } from "@/shared/testing/render-with-services";

const user = { id: "u1", email: "ada@example.com", name: "Ada", avatarUrl: null };

function setup(next: string | undefined, route: unknown, signedIn = false) {
  const { http, requests } = createFakeHttp({ "POST /auth/register": route });
  const services = createFakeServices({ authHttp: http });
  if (signedIn) services.session.setAccessToken("t");
  else services.session.clear();
  return { ...renderWithServices(<RegisterContainer next={next} />, services), requests };
}

async function submit() {
  await userEvent.type(screen.getByLabelText("Name"), "Ada");
  await userEvent.type(screen.getByLabelText("Email"), "ada@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "correct horse");
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));
}

describe("RegisterContainer", () => {
  it("registers, signs in and redirects", async () => {
    const { navigator, requests } = setup("/acme", { accessToken: "tok", user });
    await submit();

    await waitFor(() => expect(navigator.calls).toEqual([{ method: "replace", path: "/acme" }]));
    expect(requests[0]?.body).toEqual({
      name: "Ada",
      email: "ada@example.com",
      password: "correct horse",
    });
  });

  it("falls back to home for an unsafe next target", async () => {
    const { navigator } = setup("//evil.example", { accessToken: "tok", user });
    await submit();
    await waitFor(() => expect(navigator.calls).toEqual([{ method: "replace", path: "/" }]));
  });

  it("announces EMAIL_TAKEN and does not redirect", async () => {
    const { navigator } = setup(undefined, () => {
      throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.");
    });
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("already exists");
    expect(navigator.calls).toEqual([]);
  });

  it("keeps the destination on the sign-in link", () => {
    setup("/acme", undefined);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login?next=%2Facme",
    );
  });

  it("skips the form when already signed in", async () => {
    const { navigator } = setup(undefined, undefined, true);
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
    await waitFor(() => expect(navigator.calls).toEqual([{ method: "replace", path: "/" }]));
  });

  it("has no accessibility violations", async () => {
    const { container } = setup(undefined, undefined);
    await expectNoA11yViolations(container);
  });
});
