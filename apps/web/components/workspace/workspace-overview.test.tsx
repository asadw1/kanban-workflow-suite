/**
 * @file workspace-overview.test.tsx
 * @description Tests the workspace landing content and its container.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { WorkspaceOverview } from "@/components/workspace/workspace-overview";
import { WorkspaceOverviewContainer } from "@/components/workspace/workspace-overview-container";
import { CurrentWorkspaceContext } from "@/shared/hooks/use-current-workspace";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";

const workspace = makeWorkspace();

describe("WorkspaceOverview", () => {
  it("shows the workspace name, the caller role and the empty state", async () => {
    const { container } = render(<WorkspaceOverview workspace={workspace} />);
    expect(screen.getByRole("heading", { level: 1, name: "Acme" })).toBeInTheDocument();
    expect(screen.getByText("Owner")).toBeInTheDocument();
    expect(screen.getByText("No boards yet")).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("is fed from the current workspace by its container", () => {
    render(
      <CurrentWorkspaceContext.Provider value={workspace}>
        <WorkspaceOverviewContainer />
      </CurrentWorkspaceContext.Provider>,
    );
    expect(screen.getByRole("heading", { name: "Acme" })).toBeInTheDocument();
  });
});
