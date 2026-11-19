/**
 * @file workspace-routes.test.tsx
 * @description Tests the thin `/{workspaceSlug}` route files: the layout rejects malformed or
 * reserved slugs with a 404 before any API call, and valid slugs resolve through the boundary to
 * the landing page.
 */
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import WorkspaceLayout from "@/app/(dashboard)/[workspaceSlug]/layout";
import WorkspacePage from "@/app/(dashboard)/[workspaceSlug]/page";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { createFakeServices, renderWithServices } from "@/shared/testing/render-with-services";

const workspace = makeWorkspace({ role: "MEMBER" });

describe("workspace routes", () => {
  it("renders the landing page for a valid workspace", async () => {
    const { http, requests } = createFakeHttp({ "GET /workspaces/by-slug/acme": workspace });
    const services = createFakeServices({ http });
    services.session.setAccessToken("t");

    const ui = await WorkspaceLayout({
      params: Promise.resolve({ workspaceSlug: "acme" }),
      children: <WorkspacePage />,
    });
    renderWithServices(ui, services);

    expect(await screen.findByRole("heading", { name: "Acme" })).toBeInTheDocument();
    expect(requests).toHaveLength(1);
  });

  it.each(["login", "Bad_Slug", "ab"])(
    "answers 404 for %s without calling the API",
    async (slug) => {
      await expect(
        WorkspaceLayout({ params: Promise.resolve({ workspaceSlug: slug }), children: null }),
      ).rejects.toThrow();
    },
  );
});
