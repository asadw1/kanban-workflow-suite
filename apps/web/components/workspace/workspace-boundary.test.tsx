/**
 * @file workspace-boundary.test.tsx
 * @description Tests the workspace boundary: it provides the resolved workspace, and handles the
 * loading, not-found and retryable error states. Also covers `useCurrentWorkspace`.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { WorkspaceBoundary } from "@/components/workspace/workspace-boundary";
import { useCurrentWorkspace } from "@/shared/hooks/use-current-workspace";
import { ApiError } from "@/shared/services/api-error";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";
import { createFakeServices, renderWithServices } from "@/shared/testing/render-with-services";

const workspace = makeWorkspace({ role: "ADMIN" });

function Child() {
  const current = useCurrentWorkspace();
  return (
    <p>
      {current.name} as {current.role}
    </p>
  );
}

function setup(route: unknown) {
  const { http, requests } = createFakeHttp({ "GET /workspaces/by-slug/acme": route });
  const services = createFakeServices({ http });
  services.session.setAccessToken("t");
  return {
    ...renderWithServices(
      <WorkspaceBoundary slug="acme">
        <Child />
      </WorkspaceBoundary>,
      services,
    ),
    requests,
  };
}

describe("WorkspaceBoundary", () => {
  it("shows a loading state, then provides the workspace to its children", async () => {
    const { container } = setup(workspace);
    expect(screen.getByRole("status", { name: "Loading workspace" })).toBeInTheDocument();
    await expectNoA11yViolations(container);
    expect(await screen.findByText("Acme as ADMIN")).toBeInTheDocument();
  });

  it("shows a not-found panel for an unknown or inaccessible workspace", async () => {
    const { container } = setup(() => {
      throw new ApiError(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
    });
    expect(await screen.findByText("Workspace not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to my workspaces" })).toHaveAttribute("href", "/");
    expect(screen.queryByText(/Acme as/)).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("offers a retry for other failures", async () => {
    let calls = 0;
    setup(() => {
      calls += 1;
      if (calls === 1) throw new ApiError(429, "RATE_LIMITED", "Too many requests.");
      return workspace;
    });
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText("Acme as ADMIN")).toBeInTheDocument());
  });
});

describe("useCurrentWorkspace", () => {
  it("fails loudly outside a workspace route", () => {
    expect(() => renderHook(() => useCurrentWorkspace())).toThrow(/WorkspaceBoundary/);
  });
});
