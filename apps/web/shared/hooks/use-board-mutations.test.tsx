/**
 * @file use-board-mutations.test.tsx
 * @description Tests the optimistic board mutations: the cached view changes before the server
 * answers, a refusal restores the exact previous state and refetches, the server's stored rank
 * replaces the optimistic one, and creates land in the view. Requests are answered through a
 * controllable transport so the "pending" window can be observed.
 */
import { act, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { BoardViewDto, CardDto } from "shared-types";
import { useBoardView } from "@/shared/hooks/use-boards";
import {
  useCreateCard,
  useCreateColumn,
  useMoveCard,
  useMoveColumn,
} from "@/shared/hooks/use-board-mutations";
import { ApiError } from "@/shared/services/api-error";
import type { HttpClient, HttpRequest } from "@/shared/services/http-client.types";
import { createFakeServices, renderHookWithServices } from "@/shared/testing/render-with-services";

const stamp = "2026-12-03T10:00:00.000Z";
const card = (id: string, columnId: string, position: string): CardDto => ({
  id,
  columnId,
  title: id,
  description: null,
  position,
  priority: "MEDIUM",
  dueDate: null,
  assigneeId: null,
  creatorId: "u1",
  updatedAt: stamp,
});
const column = (id: string, position: string, cards: CardDto[]) => ({
  id,
  boardId: "b1",
  title: id,
  position,
  updatedAt: stamp,
  cards: { items: cards, nextCursor: null },
});
const view = (): BoardViewDto => ({
  board: { id: "b1", workspaceId: "w1", title: "B", position: "m", updatedAt: stamp },
  columns: {
    items: [
      column("c1", "d", [card("k1", "c1", "d"), card("k2", "c1", "m")]),
      column("c2", "m", []),
    ],
    nextCursor: null,
  },
});

/** Transport whose non-GET answers are released by the test. */
function controllable() {
  const requests: HttpRequest[] = [];
  const pending: { resolve: (value: unknown) => void; reject: (error: unknown) => void }[] = [];
  const http: HttpClient = {
    request: vi.fn(async (request, schema) => {
      requests.push(request);
      if (request.method === "GET") return schema.parse(view());
      return schema.parse(
        await new Promise((resolve, reject) => pending.push({ resolve, reject })),
      );
    }),
    send: vi.fn(async () => undefined),
  };
  const services = createFakeServices({ http });
  services.session.setAccessToken("t");
  return { services, requests, pending };
}

const viewQuery = { columnLimit: 50, cardLimit: 50 };
const cardIds = (data: BoardViewDto | undefined, columnId: string) =>
  data?.columns.items.find((c) => c.id === columnId)?.cards.items.map((c) => c.id);

function setup() {
  const harness = controllable();
  const rendered = renderHookWithServices(
    () => ({
      view: useBoardView("w1", "b1", viewQuery),
      moveCard: useMoveCard("w1", "b1"),
      moveColumn: useMoveColumn("w1", "b1"),
      createColumn: useCreateColumn("w1", "b1"),
      createCard: useCreateCard("w1", "b1"),
    }),
    harness.services,
  );
  return { ...harness, ...rendered };
}

describe("useMoveCard", () => {
  it("shows the move before the server answers and sends only column and rank", async () => {
    const { result, requests, pending } = setup();
    await waitFor(() => expect(result.current.view.data).toBeDefined());

    act(() => result.current.moveCard.mutate({ cardId: "k1", columnId: "c2", position: "h" }));

    await waitFor(() => expect(cardIds(result.current.view.data, "c2")).toEqual(["k1"]));
    expect(cardIds(result.current.view.data, "c1")).toEqual(["k2"]);
    const put = requests.find((r) => r.method === "PUT");
    expect(put?.path).toBe("/workspaces/w1/cards/k1/position");
    expect(put?.body).toEqual({ columnId: "c2", position: "h" });

    await act(async () =>
      pending[0]?.resolve({ ...card("k1", "c2", "h"), updatedAt: "2026-12-03T10:00:09.000Z" }),
    );
    await waitFor(() => expect(result.current.moveCard.isSuccess).toBe(true));
    expect(cardIds(result.current.view.data, "c2")).toEqual(["k1"]);
  });

  it("adopts the rank the server stored when it resolved a collision", async () => {
    const { result, pending } = setup();
    await waitFor(() => expect(result.current.view.data).toBeDefined());
    act(() => result.current.moveCard.mutate({ cardId: "k1", columnId: "c1", position: "z" }));
    await waitFor(() => expect(cardIds(result.current.view.data, "c1")).toEqual(["k2", "k1"]));

    await act(async () => pending[0]?.resolve(card("k1", "c1", "e")));

    await waitFor(() => expect(cardIds(result.current.view.data, "c1")).toEqual(["k1", "k2"]));
    expect(result.current.view.data?.columns.items[0]?.cards.items[0]?.position).toBe("e");
  });

  it("restores the previous view and refetches when the server refuses", async () => {
    const { result, pending, requests } = setup();
    await waitFor(() => expect(result.current.view.data).toBeDefined());
    const before = structuredClone(result.current.view.data);
    act(() => result.current.moveCard.mutate({ cardId: "k1", columnId: "c2", position: "h" }));
    await waitFor(() => expect(cardIds(result.current.view.data, "c2")).toEqual(["k1"]));

    await act(async () => pending[0]?.reject(new ApiError(409, "POSITION_CONFLICT", "Try again.")));

    await waitFor(() => expect(result.current.moveCard.error?.code).toBe("POSITION_CONFLICT"));
    await waitFor(() => expect(result.current.view.data).toEqual(before));
    await waitFor(() => expect(requests.filter((r) => r.method === "GET")).toHaveLength(2));
  });

  it("restores the view on a network failure too", async () => {
    const { result, pending } = setup();
    await waitFor(() => expect(result.current.view.data).toBeDefined());
    act(() => result.current.moveCard.mutate({ cardId: "k2", columnId: "c2", position: "h" }));
    await waitFor(() => expect(cardIds(result.current.view.data, "c2")).toEqual(["k2"]));

    await act(async () => pending[0]?.reject(new ApiError(0, "NETWORK_ERROR", "Offline.")));

    await waitFor(() => expect(cardIds(result.current.view.data, "c1")).toEqual(["k1", "k2"]));
    expect(cardIds(result.current.view.data, "c2")).toEqual([]);
  });
});

describe("useMoveColumn", () => {
  it("reorders the columns optimistically and sends only the rank", async () => {
    const { result, requests, pending } = setup();
    await waitFor(() => expect(result.current.view.data).toBeDefined());

    act(() => result.current.moveColumn.mutate({ columnId: "c1", position: "t" }));

    await waitFor(() =>
      expect(result.current.view.data?.columns.items.map((c) => c.id)).toEqual(["c2", "c1"]),
    );
    expect(requests.find((r) => r.method === "PUT")?.body).toEqual({ position: "t" });
    await act(async () => pending[0]?.resolve({ ...column("c1", "t", []), cards: undefined }));
    await waitFor(() => expect(result.current.moveColumn.isSuccess).toBe(true));
    expect(cardIds(result.current.view.data, "c1")).toEqual(["k1", "k2"]);
  });

  it("restores the order on failure", async () => {
    const { result, pending } = setup();
    await waitFor(() => expect(result.current.view.data).toBeDefined());
    act(() => result.current.moveColumn.mutate({ columnId: "c1", position: "t" }));
    await waitFor(() => expect(result.current.view.data?.columns.items[0]?.id).toBe("c2"));
    await act(async () => pending[0]?.reject(new ApiError(403, "FORBIDDEN", "No.")));
    await waitFor(() =>
      expect(result.current.view.data?.columns.items.map((c) => c.id)).toEqual(["c1", "c2"]),
    );
  });
});

describe("creates", () => {
  it("adds a stored column to the view", async () => {
    const { result, pending } = setup();
    await waitFor(() => expect(result.current.view.data).toBeDefined());
    act(() => result.current.createColumn.mutate({ title: "Done" }));
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () =>
      pending[0]?.resolve({
        id: "c3",
        boardId: "b1",
        title: "Done",
        position: "t",
        updatedAt: stamp,
      }),
    );
    await waitFor(() =>
      expect(result.current.view.data?.columns.items.map((c) => c.id)).toEqual(["c1", "c2", "c3"]),
    );
  });

  it("adds a stored card to its column", async () => {
    const { result, requests, pending } = setup();
    await waitFor(() => expect(result.current.view.data).toBeDefined());
    act(() => result.current.createCard.mutate({ columnId: "c2", input: { title: "New" } }));
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]?.resolve(card("k9", "c2", "m")));
    await waitFor(() => expect(cardIds(result.current.view.data, "c2")).toEqual(["k9"]));
    expect(requests.find((r) => r.method === "POST")?.path).toBe(
      "/workspaces/w1/boards/b1/columns/c2/cards",
    );
  });

  it("leaves the view alone when a create is refused", async () => {
    const { result, pending } = setup();
    await waitFor(() => expect(result.current.view.data).toBeDefined());
    const before = structuredClone(result.current.view.data);
    act(() => result.current.createCard.mutate({ columnId: "c2", input: { title: "New" } }));
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]?.reject(new ApiError(403, "FORBIDDEN", "No.")));
    await waitFor(() => expect(result.current.createCard.isError).toBe(true));
    expect(result.current.view.data).toEqual(before);
  });
});
