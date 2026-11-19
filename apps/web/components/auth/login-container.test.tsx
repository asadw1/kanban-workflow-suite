/**
 * @file login-container.test.tsx
 * @description Tests the sign-in container end to end over a fake transport: successful login
 * redirects (only to safe paths), failures are announced, and already-signed-in or still-loading
 * sessions never show the form.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { LoginContainer } from "@/components/auth/login-container";
import { ApiError } from "@/shared/services/api-error";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";
import { createFakeServices, renderWithServices } from "@/shared/testing/render-with-services";

const user = { id: "u1", email: "ada@example.com", name: "Ada", avatarUrl: null };

function setup(next: string | undefined, route: unknown, status: "out" | "in" | "loading" = "out") {
  const { http } = createFakeHttp({ "POST /auth/login": route });
  const services = createFakeServices({ authHttp: http });
  if (status === "out") services.session.clear();
  if (status === "in") services.session.setAccessToken("t");
  return renderWithServices(<LoginContainer next={next} />, services);
}

async function submit() {
  await userEvent.type(screen.getByLabelText("Email"), "ada@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "pw");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("LoginContainer", () => {
  it("signs in and redirects to the requested page", async () => {
    const { navigator } = setup("/acme/boards", { accessToken: "tok", user });
    await submit();
    await waitFor(() =>
      expect(navigator.calls).toEqual([{ method: "replace", path: "/acme/boards" }]),
    );
  });

  it("falls back to home for an unsafe next target", async () => {
    const { navigator } = setup("https://evil.example/phish", { accessToken: "tok", user });
    await submit();
    await waitFor(() => expect(navigator.calls).toEqual([{ method: "replace", path: "/" }]));
  });

  it("shows the server message and stays on the form when credentials are wrong", async () => {
    const { navigator } = setup(undefined, () => {
      throw new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    });
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect.");
    expect(navigator.calls).toEqual([]);
  });

  it("shows the rate-limit message from the API", async () => {
    setup(undefined, () => {
      throw new ApiError(429, "RATE_LIMITED", "Too many requests. Try again in 30 seconds.");
    });
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again in 30 seconds");
  });

  it("keeps the destination on the registration link", () => {
    setup("/acme", undefined);
    expect(screen.getByRole("link", { name: "Create one" })).toHaveAttribute(
      "href",
      "/register?next=%2Facme",
    );
  });

  it("redirects immediately when already signed in, without showing the form", async () => {
    const { navigator } = setup("/acme", undefined, "in");
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
    await waitFor(() => expect(navigator.calls).toEqual([{ method: "replace", path: "/acme" }]));
  });

  it("shows a loading state while the session is being restored", async () => {
    const { container, services } = setup(undefined, undefined, "loading");
    expect(screen.getByRole("status", { name: "Checking your session" })).toBeInTheDocument();
    await expectNoA11yViolations(container);
    // Once the bootstrap fails to find a session, the form appears.
    act(() => services.session.clear());
    expect(await screen.findByLabelText("Email")).toBeInTheDocument();
  });

  it("has no accessibility violations", async () => {
    const { container } = setup(undefined, undefined);
    await expectNoA11yViolations(container);
  });
});
