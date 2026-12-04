/**
 * @file fetch-http-client.network.test.ts
 * @description Simulates bad and slow networks against the fetch client: stalled and slow
 * connections (fake timers), connections that drop after the headers arrive, truncated and
 * non-JSON bodies, gateway errors, failures during a token refresh, and timer hygiene. The
 * contract under test: every failure surfaces as an `ApiError` with a stable code, a hung call
 * always ends, and nothing leaks a pending timer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiError } from "@/shared/services/api-error";
import { DEFAULT_REQUEST_TIMEOUT_MS, FetchHttpClient } from "@/shared/services/fetch-http-client";

const Schema = z.object({ id: z.string() });
const get = { method: "GET", path: "/x" } as const;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A fetch that never answers on its own and rejects like the browser when aborted. */
const stalledFetch = (): typeof fetch => (_url, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () =>
      reject(new DOMException("The operation was aborted.", "AbortError")),
    );
  });

/** A response whose headers arrive but whose body never finishes, until aborted. */
function stalledBodyResponse(signal: AbortSignal | null | undefined): Response {
  const response = new Response(null, { status: 200 });
  vi.spyOn(response, "text").mockImplementation(
    () =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () =>
          reject(new DOMException("The operation was aborted.", "AbortError")),
        );
      }),
  );
  return response;
}

function setup(options: { timeoutMs?: number; refresh?: () => Promise<string | null> } = {}) {
  const fetchImpl = vi.fn<typeof fetch>();
  const refreshAccessToken = vi.fn(options.refresh ?? (async () => "tok-2"));
  const client = new FetchHttpClient({
    baseUrl: "http://api.test",
    getAccessToken: () => "tok-1",
    refreshAccessToken,
    fetchImpl,
    ...(options.timeoutMs !== undefined && { timeoutMs: options.timeoutMs }),
  });
  return { client, fetchImpl, refreshAccessToken };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("stalled and slow connections", () => {
  it("gives up on a connection that never answers, after the default limit", async () => {
    const { client, fetchImpl } = setup();
    fetchImpl.mockImplementation(stalledFetch());

    const outcome = client.request(get, Schema).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(DEFAULT_REQUEST_TIMEOUT_MS - 1);
    // Still waiting one millisecond before the limit.
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);

    const error = await outcome;
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: "REQUEST_TIMEOUT" });
  });

  it("honours a custom limit", async () => {
    const { client, fetchImpl } = setup({ timeoutMs: 500 });
    fetchImpl.mockImplementation(stalledFetch());
    const outcome = client.request(get, Schema).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(500);
    expect(await outcome).toMatchObject({ code: "REQUEST_TIMEOUT" });
  });

  it("aborts the underlying request when the limit elapses, so the socket is released", async () => {
    const { client, fetchImpl } = setup({ timeoutMs: 500 });
    fetchImpl.mockImplementation(stalledFetch());
    const outcome = client.request(get, Schema).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(500);
    await outcome;
    const signal = fetchImpl.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(true);
  });

  it("succeeds when a slow network answers just inside the limit", async () => {
    const { client, fetchImpl } = setup({ timeoutMs: 10_000 });
    fetchImpl.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(json({ id: "a" })), 9_999)),
    );
    const outcome = client.request(get, Schema);
    await vi.advanceTimersByTimeAsync(9_999);
    await expect(outcome).resolves.toEqual({ id: "a" });
  });

  it("times out when the headers arrive but the body stalls", async () => {
    const { client, fetchImpl } = setup({ timeoutMs: 500 });
    fetchImpl.mockImplementation(async (_url, init) => stalledBodyResponse(init?.signal));
    const outcome = client.request(get, Schema).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(500);
    expect(await outcome).toMatchObject({ status: 0, code: "REQUEST_TIMEOUT" });
  });

  it("applies the limit to bodyless calls too", async () => {
    const { client, fetchImpl } = setup({ timeoutMs: 500 });
    fetchImpl.mockImplementation(stalledFetch());
    const outcome = client.send({ method: "DELETE", path: "/x" }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(500);
    expect(await outcome).toMatchObject({ code: "REQUEST_TIMEOUT" });
  });

  it("starts a fresh limit for the retry after a token refresh", async () => {
    const { client, fetchImpl, refreshAccessToken } = setup({ timeoutMs: 500 });
    fetchImpl
      .mockResolvedValueOnce(json({ message: "expired", code: "UNAUTHENTICATED" }, 401))
      .mockImplementationOnce(stalledFetch());

    const outcome = client.request(get, Schema).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(500);

    expect(refreshAccessToken).toHaveBeenCalledOnce();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(await outcome).toMatchObject({ code: "REQUEST_TIMEOUT" });
  });
});

describe("connections that fail mid-flight", () => {
  it.each([
    ["offline", new TypeError("Failed to fetch")],
    ["connection reset", new TypeError("network error")],
    ["user navigated away", new DOMException("aborted", "AbortError")],
  ])("maps %s to NETWORK_ERROR, not a timeout", async (_label, failure) => {
    const { client, fetchImpl } = setup();
    fetchImpl.mockRejectedValue(failure);
    await expect(client.request(get, Schema)).rejects.toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
  });

  it("maps a connection that drops while the body is being read to NETWORK_ERROR", async () => {
    const { client, fetchImpl } = setup();
    const response = new Response(null, { status: 200 });
    vi.spyOn(response, "text").mockRejectedValue(new TypeError("network error"));
    fetchImpl.mockResolvedValue(response);
    await expect(client.request(get, Schema)).rejects.toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
  });

  it("maps a drop while reading an error body to NETWORK_ERROR", async () => {
    const { client, fetchImpl } = setup();
    const response = new Response(null, { status: 500 });
    vi.spyOn(response, "text").mockRejectedValue(new TypeError("network error"));
    fetchImpl.mockResolvedValue(response);
    await expect(client.send({ method: "DELETE", path: "/x" })).rejects.toMatchObject({
      code: "NETWORK_ERROR",
    });
  });

  it("recovers on the next call after a failure; one bad request does not poison the client", async () => {
    const { client, fetchImpl } = setup();
    fetchImpl
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(json({ id: "ok" }));
    await expect(client.request(get, Schema)).rejects.toMatchObject({ code: "NETWORK_ERROR" });
    await expect(client.request(get, Schema)).resolves.toEqual({ id: "ok" });
  });
});

describe("bodies damaged by the network", () => {
  it.each([
    ["truncated JSON", '{"id": "a'],
    ["an HTML captive-portal page", "<html><body>Sign in to the Wi-Fi</body></html>"],
    ["an empty body", ""],
  ])("turns a 200 with %s into INVALID_RESPONSE, not a raw SyntaxError", async (_label, text) => {
    const { client, fetchImpl } = setup();
    fetchImpl.mockResolvedValue(new Response(text, { status: 200 }));
    const error = await client.request(get, Schema).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 200, code: "INVALID_RESPONSE" });
  });

  it.each([502, 503, 504])(
    "keeps the status of a %i gateway error that carries an HTML body",
    async (status) => {
      const { client, fetchImpl } = setup();
      fetchImpl.mockResolvedValue(new Response("<h1>Bad gateway</h1>", { status }));
      await expect(client.request(get, Schema)).rejects.toMatchObject({
        status,
        code: "UNKNOWN_ERROR",
      });
    },
  );

  it("preserves a structured 429 so callers can back off", async () => {
    const { client, fetchImpl } = setup();
    fetchImpl.mockResolvedValue(json({ message: "slow down", code: "RATE_LIMITED" }, 429));
    await expect(client.request(get, Schema)).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
    });
  });
});

describe("failures during a token refresh", () => {
  it("surfaces a network failure of the refresh itself instead of masking it as a sign-out", async () => {
    const refreshFailure = new ApiError(0, "NETWORK_ERROR", "Unable to reach the server.");
    const { client, fetchImpl } = setup({
      refresh: async () => {
        throw refreshFailure;
      },
    });
    fetchImpl.mockResolvedValue(json({ message: "expired", code: "UNAUTHENTICATED" }, 401));
    await expect(client.request(get, Schema)).rejects.toBe(refreshFailure);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("reports the original 401 when the session is gone, without retrying", async () => {
    const { client, fetchImpl } = setup({ refresh: async () => null });
    fetchImpl.mockResolvedValue(json({ message: "expired", code: "UNAUTHENTICATED" }, 401));
    await expect(client.request(get, Schema)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("timer hygiene", () => {
  it("leaves no pending timer after a success, an API error or a network failure", async () => {
    const { client, fetchImpl } = setup();

    fetchImpl.mockResolvedValueOnce(json({ id: "a" }));
    await client.request(get, Schema);
    expect(vi.getTimerCount()).toBe(0);

    fetchImpl.mockResolvedValueOnce(json({ message: "no", code: "FORBIDDEN" }, 403));
    await client.request(get, Schema).catch(() => undefined);
    expect(vi.getTimerCount()).toBe(0);

    fetchImpl.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await client.request(get, Schema).catch(() => undefined);
    expect(vi.getTimerCount()).toBe(0);
  });
});
