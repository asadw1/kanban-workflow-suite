/**
 * @file layout.test.tsx
 * @description Tests the `(dashboard)` layout composition and the live header it builds: signed
 * out visitors are redirected, signed-in users get the shell with their profile, and signing out
 * clears the session and returns to sign-in.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { makeWorkspace } from "@/shared/testing/fixtures";
import DashboardLayout from "@/app/(dashboard)/layout";
import { useCommandPaletteStore } from "@/stores/command-palette-store";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import {
  createFakeNavigator,
  createFakeServices,
  renderWithServices,
} from "@/shared/testing/render-with-services";

const user = { id: "u1", email: "ada@example.com", name: "Ada Lovelace", avatarUrl: null };
const workspace = makeWorkspace();

function setup(signedIn: boolean) {
  const authed = createFakeHttp({
    "GET /auth/me": user,
    "GET /workspaces": { items: [workspace], nextCursor: null },
  });
  const auth = createFakeHttp({ "POST /auth/logout": undefined });
  const services = createFakeServices({ http: authed.http, authHttp: auth.http });
  if (signedIn) services.session.setAccessToken("t");
  else services.session.clear();
  const view = renderWithServices(
    <DashboardLayout>
      <p>page body</p>
    </DashboardLayout>,
    services,
    createFakeNavigator("/acme"),
  );
  return { ...view, authRequests: auth.requests };
}

describe("DashboardLayout", () => {
  beforeEach(() => useCommandPaletteStore.setState({ open: false }));

  it("redirects signed-out visitors without rendering the page", async () => {
    const { navigator } = setup(false);
    await waitFor(() =>
      expect(navigator.calls).toEqual([{ method: "replace", path: "/login?next=%2Facme" }]),
    );
    expect(screen.queryByText("page body")).not.toBeInTheDocument();
  });

  it("frames the page with the live switcher and account menu", async () => {
    setup(true);
    expect(screen.getByText("page body")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Acme" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
    expect(await screen.findByText("ada@example.com")).toBeInTheDocument();
  });

  it("opens the command palette from the header button and the keyboard", async () => {
    setup(true);
    await userEvent.click(screen.getByRole("button", { name: "Search commands" }));
    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await userEvent.keyboard("{Control>}k{/Control}");
    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
  });

  it("signs out through the menu and ends the session", async () => {
    const { services, authRequests, navigator } = setup(true);
    await userEvent.click(await screen.findByRole("button", { name: "Account menu" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));

    await waitFor(() => expect(services.session.getStatus()).toBe("unauthenticated"));
    expect(authRequests).toEqual([{ method: "POST", path: "/auth/logout" }]);
    await waitFor(() =>
      expect(navigator.calls).toEqual([{ method: "replace", path: "/login?next=%2Facme" }]),
    );
  });
});
