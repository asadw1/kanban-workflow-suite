/**
 * @file auth-gate.test.tsx
 * @description Tests the sign-in guard: loading while the session is restored, redirect with the
 * current path as `next` when signed out (including a sign-out that happens while mounted), and
 * transparent rendering when signed in.
 */
import { act, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthGate } from "@/components/auth/auth-gate";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";
import {
  createFakeNavigator,
  createFakeServices,
  renderWithServices,
} from "@/shared/testing/render-with-services";

describe("AuthGate", () => {
  it("shows a loading state while the session is being restored", async () => {
    const { container, navigator } = renderWithServices(
      <AuthGate>
        <p>secret</p>
      </AuthGate>,
    );
    expect(screen.getByRole("status", { name: "Checking your session" })).toBeInTheDocument();
    expect(screen.queryByText("secret")).not.toBeInTheDocument();
    expect(navigator.calls).toEqual([]);
    await expectNoA11yViolations(container);
  });

  it("redirects to sign-in with the current path when signed out", async () => {
    const services = createFakeServices();
    services.session.clear();
    const { navigator } = renderWithServices(
      <AuthGate>
        <p>secret</p>
      </AuthGate>,
      services,
      createFakeNavigator("/acme/boards"),
    );
    await waitFor(() =>
      expect(navigator.calls).toEqual([
        { method: "replace", path: "/login?next=%2Facme%2Fboards" },
      ]),
    );
    expect(screen.queryByText("secret")).not.toBeInTheDocument();
  });

  it("renders the children when signed in", () => {
    const services = createFakeServices();
    services.session.setAccessToken("t");
    const { navigator } = renderWithServices(
      <AuthGate>
        <p>secret</p>
      </AuthGate>,
      services,
    );
    expect(screen.getByText("secret")).toBeInTheDocument();
    expect(navigator.calls).toEqual([]);
  });

  it("hides the children and redirects when the session ends while mounted", async () => {
    const services = createFakeServices();
    services.session.setAccessToken("t");
    const { navigator } = renderWithServices(
      <AuthGate>
        <p>secret</p>
      </AuthGate>,
      services,
      createFakeNavigator("/acme"),
    );

    act(() => services.session.clear());

    await waitFor(() => expect(screen.queryByText("secret")).not.toBeInTheDocument());
    expect(navigator.calls).toEqual([{ method: "replace", path: "/login?next=%2Facme" }]);
  });
});
