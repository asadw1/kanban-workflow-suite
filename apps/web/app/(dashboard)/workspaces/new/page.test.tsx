/**
 * @file page.test.tsx
 * @description Tests the thin `/workspaces/new` route file.
 */
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import NewWorkspacePage, { metadata } from "@/app/(dashboard)/workspaces/new/page";
import { createFakeServices, renderWithServices } from "@/shared/testing/render-with-services";

describe("NewWorkspacePage", () => {
  it("renders the create-workspace form", () => {
    renderWithServices(<NewWorkspacePage />, createFakeServices());
    expect(screen.getByRole("heading", { name: "Create a workspace" })).toBeInTheDocument();
  });

  it("sets the page title", () => {
    expect(metadata.title).toContain("Create workspace");
  });
});
