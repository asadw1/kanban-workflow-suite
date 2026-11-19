/**
 * @file page.test.tsx
 * @description Tests the `/` route composition: signed-out visitors are sent to sign-in and
 * signed-in users reach the workspace redirect.
 */
import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeWorkspace } from "@/shared/testing/fixtures";
import HomePage from "@/app/page";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { createFakeServices, renderWithServices } from "@/shared/testing/render-with-services";

describe("HomePage", () => {
  it("sends a signed-out visitor to sign-in", async () => {
    const services = createFakeServices();
    services.session.clear();
    const { navigator } = renderWithServices(<HomePage />, services);
    await waitFor(() => expect(navigator.calls).toEqual([{ method: "replace", path: "/login" }]));
  });

  it("sends a signed-in user to their first workspace", async () => {
    const { http } = createFakeHttp({
      "GET /workspaces": {
        items: [makeWorkspace()],
        nextCursor: null,
      },
    });
    const services = createFakeServices({ http });
    services.session.setAccessToken("t");
    const { navigator } = renderWithServices(<HomePage />, services);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    await waitFor(() => expect(navigator.calls).toEqual([{ method: "replace", path: "/acme" }]));
  });
});
