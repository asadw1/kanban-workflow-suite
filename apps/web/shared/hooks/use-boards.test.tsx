/**
 * @file use-boards.test.tsx
 * @description Tests the board read hooks and board creation: gating on sign-in, query paths,
 * and that creating a board refetches that workspace's lists.
 */
import { act, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useBoardView, useBoards, useCreateBoard } from "@/shared/hooks/use-boards";
import { ApiError } from "@/shared/services/api-error";
import { createFakeHttp } from "@/shared/testing/fake-http-client";
import { createFakeServices, renderHookWithServices } from "@/shared/testing/render-with-services";

const board = {
  id: "b1",
  workspaceId: "w1",
  title: "Roadmap",
  position: "m",
  updatedAt: "2026-12-03T10:00:00.000Z",
};
const page = { limit: 50 };

function signedIn(routes: Parameters<typeof createFakeHttp>[0]) {
  const fake = createFakeHttp(routes);
  const services = createFakeServices({ http: fake.http });
  services.session.setAccessToken("t");
  return { ...fake, services };
}

describe("useBoards", () => {
  it("stays idle while signed out", () => {
    const { http } = createFakeHttp({});
    const { result } = renderHookWithServices(
      () => useBoards("w1", page),
      createFakeServices({ http }),
    );
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("loads a page of boards", async () => {
    const { services } = signedIn({
      "GET /workspaces/w1/boards": { items: [board], nextCursor: null },
    });
    const { result } = renderHookWithServices(() => useBoards("w1", page), services);
    await waitFor(() => expect(result.current.data?.items).toEqual([board]));
  });
});

describe("useBoardView", () => {
  it("loads the board with its columns", async () => {
    const view = { board, columns: { items: [], nextCursor: null } };
    const { services, requests } = signedIn({ "GET /workspaces/w1/boards/b1/view": view });
    const { result } = renderHookWithServices(
      () => useBoardView("w1", "b1", { columnLimit: 50, cardLimit: 50 }),
      services,
    );
    await waitFor(() => expect(result.current.data).toEqual(view));
    expect(requests[0]?.query).toMatchObject({ columnLimit: 50, cardLimit: 50 });
  });

  it("exposes a 404 without retrying", async () => {
    const { services } = signedIn({
      "GET /workspaces/w1/boards/b1/view": () => {
        throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found.");
      },
    });
    const { result } = renderHookWithServices(
      () => useBoardView("w1", "b1", { columnLimit: 50, cardLimit: 50 }),
      services,
    );
    await waitFor(() => expect(result.current.error?.code).toBe("BOARD_NOT_FOUND"));
  });
});

describe("useCreateBoard", () => {
  it("creates and refetches the workspace's lists", async () => {
    const { services, requests } = signedIn({
      "GET /workspaces/w1/boards": { items: [board], nextCursor: null },
      "POST /workspaces/w1/boards": board,
    });
    const { result } = renderHookWithServices(
      () => ({ list: useBoards("w1", page), create: useCreateBoard("w1") }),
      services,
    );
    await waitFor(() => expect(result.current.list.data).toBeDefined());

    await act(() => result.current.create.mutateAsync({ title: "Roadmap" }));

    await waitFor(() =>
      expect(requests.filter((r) => r.method === "GET" && r.path.endsWith("/boards"))).toHaveLength(
        2,
      ),
    );
  });

  it("exposes a refusal", async () => {
    const { services } = signedIn({
      "POST /workspaces/w1/boards": () => {
        throw new ApiError(403, "FORBIDDEN", "Forbidden.");
      },
    });
    const { result } = renderHookWithServices(() => useCreateBoard("w1"), services);
    act(() => result.current.mutate({ title: "X" }));
    await waitFor(() => expect(result.current.error?.code).toBe("FORBIDDEN"));
  });
});
