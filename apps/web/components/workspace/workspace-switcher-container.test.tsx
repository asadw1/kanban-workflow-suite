/**
 * @file workspace-switcher-container.test.tsx
 * @description Tests the live switcher: it loads workspaces, derives the current one from the
 * URL, navigates on selection, and links to creation.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { WorkspaceSwitcherContainer } from "@/components/workspace/workspace-switcher-container";
import { ApiError } from "@/shared/services/api-error";
import { queryKeys } from "@/shared/services/query-keys";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import {
  createFakeNavigator,
  createFakeServices,
  renderWithServices,
} from "@/shared/testing/render-with-services";

const items = [
  makeWorkspace(),
  makeWorkspace({ id: "w2", name: "Beta Labs", slug: "beta", role: "MEMBER" }),
];

function setup(pathname: string, route: unknown = { items, nextCursor: null }) {
  const { http } = createFakeHttp({ "GET /workspaces": route });
  const services = createFakeServices({ http });
  services.session.setAccessToken("t");
  return renderWithServices(
    <WorkspaceSwitcherContainer />,
    services,
    createFakeNavigator(pathname),
  );
}

describe("WorkspaceSwitcherContainer", () => {
  it("shows the workspace named in the URL as current", async () => {
    setup("/beta/boards");
    expect(await screen.findByRole("button", { name: "Beta Labs" })).toBeInTheDocument();
  });

  it("shows no current workspace on a static page", async () => {
    setup("/workspaces/new");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Select workspace" })).toBeInTheDocument(),
    );
  });

  it("navigates to the chosen workspace", async () => {
    const { navigator } = setup("/acme");
    await userEvent.click(await screen.findByRole("button", { name: "Acme" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Beta Labs" }));
    expect(navigator.calls).toEqual([{ method: "push", path: "/beta" }]);
  });

  it("navigates to workspace creation", async () => {
    const { navigator } = setup("/acme");
    await userEvent.click(await screen.findByRole("button", { name: "Acme" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Create workspace" }));
    expect(navigator.calls).toEqual([{ method: "push", path: "/workspaces/new" }]);
  });

  it("refetches a stale list when the menu opens, but not a fresh one", async () => {
    const { http, requests } = createFakeHttp({ "GET /workspaces": { items, nextCursor: null } });
    const services = createFakeServices({ http });
    services.session.setAccessToken("t");
    const { queryClient } = renderWithServices(
      <WorkspaceSwitcherContainer />,
      services,
      createFakeNavigator("/acme"),
    );
    const trigger = await screen.findByRole("button", { name: "Acme" });

    // Fresh: opening must not hit the API again.
    await userEvent.click(trigger);
    await userEvent.keyboard("{Escape}");
    expect(requests).toHaveLength(1);

    // Stale (as if staleTime elapsed): opening refetches.
    await queryClient.invalidateQueries({
      queryKey: queryKeys.workspaces.lists,
      refetchType: "none",
    });
    await userEvent.click(trigger);
    await waitFor(() => expect(requests).toHaveLength(2));
  });

  it("reports a load failure and can retry", async () => {
    let calls = 0;
    setup("/acme", () => {
      calls += 1;
      if (calls === 1) throw new ApiError(429, "RATE_LIMITED", "Too many requests.");
      return { items, nextCursor: null };
    });
    await userEvent.click(await screen.findByRole("button", { name: "Select workspace" }));
    expect(await screen.findByText("Too many requests.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: "Try again" }));
    await waitFor(() => expect(calls).toBe(2));
  });
});
