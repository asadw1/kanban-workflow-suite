/**
 * @file board-list-container.test.tsx
 * @description Tests the board list screen over a fake transport: loading, empty and error
 * states, permission gating from the workspace DTO, creating a board (success, validation and
 * server refusal), paging, links and accessibility.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BoardDto, WorkspaceDto } from "shared-types";
import { describe, expect, it, vi } from "vitest";
import BoardsPage from "@/app/(dashboard)/[workspaceSlug]/boards/page";
import { CurrentWorkspaceContext } from "@/shared/hooks/use-current-workspace";
import { ApiError } from "@/shared/services/api-error";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";
import { createFakeHttp, type FakeRoutes } from "@/shared/testing/fake-http-client";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { createFakeServices, renderWithServices } from "@/shared/testing/render-with-services";

const LIST = "GET /workspaces/w1/boards";
const CREATE = "POST /workspaces/w1/boards";
const stamp = "2026-12-03T10:00:00.000Z";

const board = (id: string, title: string): BoardDto => ({
  id,
  workspaceId: "w1",
  title,
  position: "m",
  updatedAt: stamp,
});
const roadmap = board("b1", "Roadmap");
const sprint = board("b2", "Sprint 12");

function setup(routes: FakeRoutes = {}, workspace: WorkspaceDto = makeWorkspace()) {
  const { http, requests } = createFakeHttp({
    [LIST]: { items: [roadmap, sprint], nextCursor: null },
    ...routes,
  });
  const notifier = { success: vi.fn(), info: vi.fn(), error: vi.fn() };
  const services = createFakeServices({ http, notifier });
  services.session.setAccessToken("t");
  const view = renderWithServices(
    <CurrentWorkspaceContext.Provider value={workspace}>
      <BoardsPage />
    </CurrentWorkspaceContext.Provider>,
    services,
  );
  return { ...view, requests, notifier };
}

describe("board list", () => {
  it("shows a loading state, then the boards as links to their pages", async () => {
    setup();
    expect(screen.getByRole("status", { name: /loading boards/i })).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Boards" });
    const links = within(list).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["Roadmap", "Sprint 12"]);
    expect(links[0]).toHaveAttribute("href", "/acme/boards/b1");
  });

  it("is accessible", async () => {
    const { container } = setup();
    await screen.findByRole("list", { name: "Boards" });
    await expectNoA11yViolations(container);
  });

  it("explains an empty workspace and offers creation to contributors", async () => {
    setup({ [LIST]: { items: [], nextCursor: null } });
    expect(await screen.findByText("No boards yet")).toBeInTheDocument();
    expect(screen.getByText(/create the first board/i)).toBeInTheDocument();
  });

  it("explains an empty workspace without offering creation to viewers", async () => {
    setup({ [LIST]: { items: [], nextCursor: null } }, makeWorkspace({ role: "VIEWER" }));
    expect(await screen.findByText("No boards yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New board" })).not.toBeInTheDocument();
  });

  it("shows the server's error with a retry that refetches", async () => {
    let fail = true;
    const { requests } = setup({
      [LIST]: () => {
        if (fail) throw new ApiError(403, "FORBIDDEN", "Something broke.");
        return { items: [roadmap], nextCursor: null };
      },
    });
    const retry = await screen.findByRole("button", { name: /try again|retry/i });
    fail = false;
    await userEvent.click(retry);
    expect(await screen.findByRole("link", { name: "Roadmap" })).toBeInTheDocument();
    expect(requests.filter((r) => r.method === "GET").length).toBeGreaterThanOrEqual(2);
  });

  it("tells a caller without boards.view that the page is unavailable, without calling the API", () => {
    const { requests } = setup({}, makeWorkspace({ capabilities: ["workspace.view"] }));
    expect(screen.getByText("Boards are not available")).toBeInTheDocument();
    expect(requests).toHaveLength(0);
  });
});

describe("creating a board", () => {
  async function open() {
    await screen.findByRole("list", { name: "Boards" });
    await userEvent.click(screen.getByRole("button", { name: "New board" }));
    return screen.findByRole("dialog", { name: "New board" });
  }

  it("creates a board, closes the dialog, refreshes the list and confirms", async () => {
    const { requests, notifier } = setup({ [CREATE]: board("b3", "Launch") });
    const dialog = await open();
    await userEvent.type(within(dialog).getByLabelText("Title"), "  Launch  ");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create board" }));

    await waitFor(() =>
      expect(notifier.success).toHaveBeenCalledWith('Board "Launch" was created.'),
    );
    expect(requests.find((r) => r.method === "POST")?.body).toEqual({ title: "Launch" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(requests.filter((r) => r.method === "GET").length).toBeGreaterThanOrEqual(2),
    );
  });

  it("blocks an empty title with an accessible field error and sends nothing", async () => {
    const { requests } = setup();
    const dialog = await open();
    await userEvent.click(within(dialog).getByRole("button", { name: "Create board" }));
    const field = await within(dialog).findByLabelText("Title");
    await waitFor(() => expect(field).toHaveAttribute("aria-invalid", "true"));
    expect(requests.some((r) => r.method === "POST")).toBe(false);
  });

  it("shows a server refusal in the dialog and keeps it open", async () => {
    setup({
      [CREATE]: () => {
        throw new ApiError(403, "FORBIDDEN", "You may not create boards.");
      },
    });
    const dialog = await open();
    await userEvent.type(within(dialog).getByLabelText("Title"), "Launch");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create board" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "You may not create boards.",
    );
  });

  it("starts clean after the dialog is closed and reopened", async () => {
    setup();
    const dialog = await open();
    await userEvent.type(within(dialog).getByLabelText("Title"), "Draft");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const again = await open();
    expect(within(again).getByLabelText("Title")).toHaveValue("");
  });

  it("hides the create button from viewers", async () => {
    setup({}, makeWorkspace({ role: "VIEWER" }));
    await screen.findByRole("list", { name: "Boards" });
    expect(screen.queryByRole("button", { name: "New board" })).not.toBeInTheDocument();
  });
});

describe("paging", () => {
  it("moves forward and back using the cursor", async () => {
    const { requests } = setup({
      [LIST]: () => ({ items: [roadmap], nextCursor: "b1" }),
    });
    await screen.findByRole("link", { name: "Roadmap" });
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(requests.some((r) => r.query?.cursor === "b1")).toBe(true));
    await userEvent.click(await screen.findByRole("button", { name: "Previous" }));
    expect(await screen.findByRole("link", { name: "Roadmap" })).toBeInTheDocument();
  });
});
