/**
 * @file command-palette-container.test.tsx
 * @description Tests the live palette: the Cmd/Ctrl+K shortcut, commands built from the user's
 * real workspaces and the open workspace, navigation on selection, closing, and shortcut cleanup.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { CommandPaletteContainer } from "@/components/command-palette/command-palette-container";
import { queryKeys } from "@/shared/services/query-keys";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import {
  createFakeNavigator,
  createFakeServices,
  renderWithServices,
} from "@/shared/testing/render-with-services";
import { useCommandPaletteStore } from "@/stores/command-palette-store";

const items = [
  makeWorkspace(),
  makeWorkspace({ id: "w2", name: "Beta Labs", slug: "beta", role: "VIEWER" }),
];

function setup(pathname = "/acme") {
  const { http, requests } = createFakeHttp({ "GET /workspaces": { items, nextCursor: null } });
  const services = createFakeServices({ http });
  services.session.setAccessToken("t");
  const view = renderWithServices(
    <CommandPaletteContainer />,
    services,
    createFakeNavigator(pathname),
  );
  return { ...view, requests };
}

beforeEach(() => useCommandPaletteStore.setState({ open: false }));

describe("CommandPaletteContainer", () => {
  it("stays closed until the shortcut is pressed", () => {
    setup();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([
    ["Ctrl+K", "{Control>}k{/Control}"],
    ["Cmd+K", "{Meta>}k{/Meta}"],
  ])("opens and closes with %s", async (_name, keys) => {
    setup();
    await userEvent.keyboard(keys);
    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();

    await userEvent.keyboard(keys);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("ignores a plain k keypress", async () => {
    setup();
    await userEvent.keyboard("k");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("lists navigation for the open workspace and switches for the others", async () => {
    setup("/acme");
    act(() => useCommandPaletteStore.getState().setOpen(true));

    expect(await screen.findByRole("option", { name: "Go to home" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Create workspace" })).toBeInTheDocument();
    expect(await screen.findByRole("option", { name: "Open Acme" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Switch to Beta Labs" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Switch to Acme" })).not.toBeInTheDocument();
  });

  it("offers no workspace navigation on a static page", async () => {
    setup("/workspaces/new");
    act(() => useCommandPaletteStore.getState().setOpen(true));

    expect(await screen.findByRole("option", { name: "Switch to Acme" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /^Open / })).not.toBeInTheDocument();
  });

  it("closes the palette and navigates when a command is chosen", async () => {
    const { navigator } = setup("/acme");
    act(() => useCommandPaletteStore.getState().setOpen(true));

    await userEvent.click(await screen.findByRole("option", { name: "Switch to Beta Labs" }));

    expect(navigator.calls).toEqual([{ method: "push", path: "/beta" }]);
    expect(useCommandPaletteStore.getState().open).toBe(false);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("runs the first match from the keyboard", async () => {
    const { navigator } = setup("/acme");
    await userEvent.keyboard("{Control>}k{/Control}");
    await screen.findByRole("option", { name: "Switch to Beta Labs" });

    await userEvent.type(screen.getByRole("combobox"), "beta{Enter}");

    expect(navigator.calls).toEqual([{ method: "push", path: "/beta" }]);
  });

  it("refetches a stale workspace list when the palette opens", async () => {
    const { requests, queryClient } = setup();
    await waitFor(() => expect(requests).toHaveLength(1));
    await queryClient.invalidateQueries({
      queryKey: queryKeys.workspaces.lists,
      refetchType: "none",
    });

    act(() => useCommandPaletteStore.getState().setOpen(true));

    await waitFor(() => expect(requests).toHaveLength(2));
  });

  it("does not refetch a fresh workspace list when the palette opens", async () => {
    const { requests } = setup();
    await waitFor(() => expect(requests).toHaveLength(1));

    act(() => useCommandPaletteStore.getState().setOpen(true));
    await screen.findByRole("dialog", { name: "Command palette" });

    expect(requests).toHaveLength(1);
  });

  it("removes the shortcut listener on unmount", async () => {
    const { unmount } = setup();
    unmount();
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(useCommandPaletteStore.getState().open).toBe(false);
  });
});
