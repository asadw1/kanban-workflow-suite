/**
 * @file home-redirect.test.tsx
 * @description Tests the post-sign-in redirect: first workspace, workspace creation for new
 * users, a retryable error, and the loading state.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { makeWorkspace } from "@/shared/testing/fixtures";
import { HomeRedirect } from "@/components/workspace/home-redirect";
import { ApiError } from "@/shared/services/api-error";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";
import { createFakeServices, renderWithServices } from "@/shared/testing/render-with-services";

function setup(route: unknown) {
  const { http, requests } = createFakeHttp({ "GET /workspaces": route });
  const services = createFakeServices({ http });
  services.session.setAccessToken("t");
  return { ...renderWithServices(<HomeRedirect />, services), requests };
}

const acme = makeWorkspace();

describe("HomeRedirect", () => {
  it("opens the first workspace the server lists", async () => {
    const { navigator } = setup({
      items: [acme, { ...acme, id: "w2", slug: "zeta" }],
      nextCursor: null,
    });
    await waitFor(() => expect(navigator.calls).toEqual([{ method: "replace", path: "/acme" }]));
  });

  it("sends a user with no workspaces to workspace creation", async () => {
    const { navigator } = setup({ items: [], nextCursor: null });
    await waitFor(() =>
      expect(navigator.calls).toEqual([{ method: "replace", path: "/workspaces/new" }]),
    );
  });

  it("shows a loading state while fetching", async () => {
    const { container } = setup({ items: [acme], nextCursor: null });
    expect(screen.getByRole("status", { name: "Opening your workspace" })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("offers a retry when the list cannot be loaded", async () => {
    let calls = 0;
    const { navigator } = setup(() => {
      calls += 1;
      // A 4xx is not retried by the query client, so the error panel appears immediately.
      if (calls === 1) throw new ApiError(429, "RATE_LIMITED", "Too many requests.");
      return { items: [acme], nextCursor: null };
    });

    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(navigator.calls).toEqual([]);
    await userEvent.click(retry);

    await waitFor(() => expect(navigator.calls).toEqual([{ method: "replace", path: "/acme" }]));
  });
});
