/**
 * @file members-container.test.tsx
 * @description Tests the members screen over a fake transport: loading, empty and error states,
 * permission gating from the workspace DTO, invites, role changes and server refusals, paging,
 * and accessibility.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Role, WorkspaceDto, WorkspaceMemberDto } from "shared-types";
import { describe, expect, it, vi } from "vitest";
import MembersPage from "@/app/(dashboard)/[workspaceSlug]/settings/members/page";
import { CurrentWorkspaceContext } from "@/shared/hooks/use-current-workspace";
import { ApiError } from "@/shared/services/api-error";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";
import { createFakeHttp, type FakeRoutes } from "@/shared/testing/fake-http-client";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { createFakeServices, renderWithServices } from "@/shared/testing/render-with-services";

const LIST = "GET /workspaces/w1/members";
const INVITE = "POST /workspaces/w1/members";
const change = (id: string) => `PATCH /workspaces/w1/members/${id}`;

function member(id: string, name: string, role: Role): WorkspaceMemberDto {
  return {
    id,
    userId: `user-${id}`,
    name,
    email: `${id}@example.com`,
    avatarUrl: null,
    role,
  };
}

const owner = member("m1", "Olive Owner", "OWNER");
const admin = member("m2", "Ada Admin", "ADMIN");
const grace = member("m3", "Grace Member", "MEMBER");
const roster = { items: [owner, admin, grace], nextCursor: null };

function setup(routes: FakeRoutes = {}, workspace: WorkspaceDto = makeWorkspace()) {
  const { http, requests } = createFakeHttp({ [LIST]: roster, ...routes });
  const notifier = { success: vi.fn(), info: vi.fn(), error: vi.fn() };
  const services = createFakeServices({ http, notifier });
  services.session.setAccessToken("t");
  const view = renderWithServices(
    <CurrentWorkspaceContext.Provider value={workspace}>
      <MembersPage />
    </CurrentWorkspaceContext.Provider>,
    services,
  );
  return { ...view, requests, notifier };
}

const rolePicker = (name: string) => screen.findByRole("combobox", { name: `Role for ${name}` });

async function pickRole(trigger: HTMLElement, role: string) {
  await userEvent.click(trigger);
  await userEvent.click(await screen.findByRole("option", { name: role }));
}

async function openInvite() {
  await userEvent.click(screen.getByRole("button", { name: "Invite member" }));
  return screen.findByRole("dialog", { name: "Invite member" });
}

async function sendInvite(email: string) {
  const dialog = await openInvite();
  await userEvent.type(within(dialog).getByLabelText("Email"), email);
  await userEvent.click(within(dialog).getByRole("button", { name: "Send invite" }));
  return dialog;
}

describe("members page: roster states", () => {
  it("announces loading, then lists members accessibly", async () => {
    const { container } = setup();
    expect(screen.getByRole("status", { name: "Loading members" })).toBeInTheDocument();

    const row = await screen.findByRole("row", { name: /Grace Member/ });
    expect(row).toHaveTextContent("m3@example.com");
    expect(screen.getByRole("heading", { level: 1, name: "Members" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Member pages" })).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("shows an empty state", async () => {
    setup({ [LIST]: { items: [], nextCursor: null } });
    expect(await screen.findByText("No members to show")).toBeInTheDocument();
  });

  it("shows a load failure and retries", async () => {
    let calls = 0;
    setup({
      [LIST]: () => {
        calls += 1;
        if (calls === 1) throw new ApiError(403, "FORBIDDEN", "No access.");
        return roster;
      },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("No access.");

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("row", { name: /Grace Member/ })).toBeInTheDocument();
  });

  it("explains missing access without calling the API", () => {
    const { requests } = setup({}, makeWorkspace({ capabilities: ["workspace.view"] }));
    expect(screen.getByText("Members are not available")).toBeInTheDocument();
    expect(requests).toEqual([]);
  });
});

describe("members page: permissions", () => {
  it.each<Role>(["MEMBER", "VIEWER"])("is read-only for a %s", async (role) => {
    setup({}, makeWorkspace({ role }));
    await screen.findByRole("row", { name: /Grace Member/ });
    expect(screen.queryByRole("button", { name: "Invite member" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("offers pickers only for members whose role the server lets the caller assign", async () => {
    setup({}, makeWorkspace({ role: "ADMIN" }));
    const picker = await rolePicker("Grace Member");
    expect(screen.getAllByRole("combobox")).toHaveLength(1);

    await userEvent.click(picker);
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Member", "Viewer"]);
  });

  it("stays read-only without the change-role capability", async () => {
    setup({}, makeWorkspace({ capabilities: ["members.view", "members.invite"] }));
    await screen.findByRole("row", { name: /Grace Member/ });
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Invite member" })).toBeInTheDocument();
  });
});

describe("members page: role changes", () => {
  it("changes a role, refetches and confirms", async () => {
    let current = grace;
    const { requests, notifier } = setup({
      [LIST]: () => ({ items: [current], nextCursor: null }),
      [change("m3")]: () => (current = { ...grace, role: "VIEWER" }),
    });

    await pickRole(await rolePicker("Grace Member"), "Viewer");

    await waitFor(() =>
      expect(notifier.success).toHaveBeenCalledWith("Grace Member is now Viewer."),
    );
    expect(requests.find((r) => r.method === "PATCH")?.body).toEqual({ role: "VIEWER" });
    expect(await rolePicker("Grace Member")).toHaveTextContent("Viewer");
  });

  it("shows the server message when a change is refused", async () => {
    const { notifier } = setup({
      [change("m3")]: () => {
        throw new ApiError(403, "FORBIDDEN", "Only the owner can change an admin.");
      },
    });

    await pickRole(await rolePicker("Grace Member"), "Viewer");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Only the owner can change an admin.",
    );
    expect(await rolePicker("Grace Member")).toHaveTextContent("Member");
    expect(notifier.success).not.toHaveBeenCalled();
  });
});

describe("members page: invites", () => {
  it("invites with the default role, closes the dialog and confirms", async () => {
    const { requests, notifier } = setup({ [INVITE]: grace });
    await screen.findByRole("row", { name: /Grace Member/ });

    await sendInvite("m3@example.com");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(requests.find((r) => r.method === "POST")?.body).toEqual({
      email: "m3@example.com",
      role: "MEMBER",
    });
    expect(notifier.success).toHaveBeenCalledWith("Grace Member was added to Acme.");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Invite member" })).toHaveFocus(),
    );
  });

  it("sends the chosen role", async () => {
    const { requests } = setup({ [INVITE]: grace });
    const dialog = await openInvite();
    await userEvent.type(within(dialog).getByLabelText("Email"), "m3@example.com");
    await pickRole(within(dialog).getByRole("combobox", { name: "Role" }), "Admin");
    await userEvent.click(within(dialog).getByRole("button", { name: "Send invite" }));

    await waitFor(() =>
      expect(requests.find((r) => r.method === "POST")?.body).toMatchObject({ role: "ADMIN" }),
    );
  });

  it("preselects the first offered role when MEMBER is not offered", async () => {
    setup({}, makeWorkspace({ assignableRoles: ["VIEWER"] }));
    const dialog = await openInvite();
    expect(within(dialog).getByRole("combobox", { name: "Role" })).toHaveTextContent("Viewer");
  });

  it("validates the email before calling the API", async () => {
    const { requests } = setup();
    await screen.findByRole("row", { name: /Grace Member/ });

    const dialog = await sendInvite("nope");

    await waitFor(() =>
      expect(within(dialog).getByLabelText("Email")).toHaveAttribute("aria-invalid", "true"),
    );
    expect(requests.some((r) => r.method === "POST")).toBe(false);
    await expectNoA11yViolations(dialog);
  });

  it.each([
    ["USER_NOT_FOUND", 404, "No registered user has this email address."],
    ["ALREADY_MEMBER", 409, "This user is already a member."],
  ])("shows %s on the email field and clears it on reopen", async (code, status, message) => {
    setup({
      [INVITE]: () => {
        throw new ApiError(status, code, message);
      },
    });

    const dialog = await sendInvite("x@example.com");

    await waitFor(() =>
      expect(within(dialog).getByLabelText("Email")).toHaveAccessibleDescription(message),
    );

    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    const reopened = await openInvite();
    expect(within(reopened).getByLabelText("Email")).toHaveValue("");
    expect(within(reopened).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows other failures at the top of the dialog", async () => {
    setup({
      [INVITE]: () => {
        throw new ApiError(429, "RATE_LIMITED", "Too many requests.");
      },
    });

    const dialog = await sendInvite("x@example.com");

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Too many requests.");
    expect(within(dialog).getByLabelText("Email")).toHaveAttribute("aria-invalid", "false");
  });
});

describe("members page: paging", () => {
  it("moves forward with the server cursor and back again", async () => {
    let page = 0;
    const answers = [
      { items: [owner], nextCursor: "m1" },
      { items: [grace], nextCursor: null },
    ];
    const { requests } = setup({ [LIST]: () => answers[page] });
    await screen.findByRole("row", { name: /Olive Owner/ });
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();

    page = 1;
    await userEvent.click(screen.getByRole("button", { name: "Next" }));

    await screen.findByRole("row", { name: /Grace Member/ });
    expect(requests[1]?.query).toMatchObject({ cursor: "m1" });
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByRole("row", { name: /Olive Owner/ })).toBeInTheDocument();
  });
});
