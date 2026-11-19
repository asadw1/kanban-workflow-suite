/**
 * @file create-workspace-container.test.tsx
 * @description Tests the create-workspace flow over a fake transport: success opens the new
 * workspace, a taken slug is shown on the slug field, and other failures at the top.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { CreateWorkspaceContainer } from "@/components/workspace/create-workspace-container";
import { ApiError } from "@/shared/services/api-error";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { createFakeServices, renderWithServices } from "@/shared/testing/render-with-services";

const workspace = makeWorkspace({ name: "Acme Corp", slug: "acme-corp" });

function setup(route: unknown) {
  const { http, requests } = createFakeHttp({
    "POST /workspaces": route,
    "GET /workspaces": { items: [workspace], nextCursor: null },
  });
  const services = createFakeServices({ http });
  services.session.setAccessToken("t");
  return { ...renderWithServices(<CreateWorkspaceContainer />, services), requests };
}

async function submit() {
  await userEvent.type(screen.getByLabelText("Name"), "Acme Corp");
  await userEvent.click(screen.getByRole("button", { name: "Create workspace" }));
}

describe("CreateWorkspaceContainer", () => {
  it("creates the workspace and navigates to it", async () => {
    const { navigator, requests } = setup(workspace);
    await submit();

    await waitFor(() => expect(navigator.calls).toEqual([{ method: "push", path: "/acme-corp" }]));
    expect(requests[0]?.body).toEqual({ name: "Acme Corp", slug: "acme-corp" });
  });

  it("shows a taken URL name on the slug field", async () => {
    const { navigator } = setup(() => {
      throw new ApiError(409, "SLUG_TAKEN", "A workspace with this slug already exists.");
    });
    await submit();

    await waitFor(() =>
      expect(screen.getByLabelText("URL name")).toHaveAccessibleDescription(/already taken/),
    );
    expect(navigator.calls).toEqual([]);
  });

  it("shows other failures at the top of the form", async () => {
    setup(() => {
      throw new ApiError(429, "RATE_LIMITED", "Too many requests. Try again in 30 seconds.");
    });
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again in 30 seconds");
  });
});
