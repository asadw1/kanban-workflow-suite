/**
 * @file auth-pages.test.tsx
 * @description Tests that the thin `/login` and `/register` route files read the `next` query
 * parameter (including repeated and missing values) and pass it to their containers, and that the
 * auth layout provides the main landmark.
 */
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AuthLayout from "@/app/(auth)/layout";
import LoginPage, { metadata as loginMetadata } from "@/app/(auth)/login/page";
import RegisterPage, { metadata as registerMetadata } from "@/app/(auth)/register/page";
import { createFakeServices, renderWithServices } from "@/shared/testing/render-with-services";

const signedOut = () => {
  const services = createFakeServices();
  services.session.clear();
  return services;
};

describe("auth routes", () => {
  it("passes next from the query to the login container", async () => {
    const ui = await LoginPage({ searchParams: Promise.resolve({ next: ["/acme", "/other"] }) });
    renderWithServices(ui, signedOut());
    expect(screen.getByRole("link", { name: "Create one" })).toHaveAttribute(
      "href",
      "/register?next=%2Facme",
    );
  });

  it("renders login without a next parameter", async () => {
    const ui = await LoginPage({ searchParams: Promise.resolve({}) });
    renderWithServices(ui, signedOut());
    expect(screen.getByRole("link", { name: "Create one" })).toHaveAttribute("href", "/register");
  });

  it("passes next from the query to the register container", async () => {
    const ui = await RegisterPage({ searchParams: Promise.resolve({ next: "/acme" }) });
    renderWithServices(ui, signedOut());
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login?next=%2Facme",
    );
  });

  it("sets page titles", () => {
    expect(loginMetadata.title).toContain("Sign in");
    expect(registerMetadata.title).toContain("Create account");
  });

  it("wraps pages in a main landmark", () => {
    renderWithServices(
      <AuthLayout>
        <p>child</p>
      </AuthLayout>,
    );
    expect(screen.getByRole("main")).toContainElement(screen.getByText("child"));
  });
});
