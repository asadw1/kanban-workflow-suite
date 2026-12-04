/**
 * @file create-query-client.test.ts
 * @description Tests the retry policy and the client defaults.
 */
import { QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/services/api-error";
import { createQueryClient, shouldRetry } from "@/shared/services/create-query-client";

describe("shouldRetry", () => {
  it("never retries a definitive 4xx answer", () => {
    expect(shouldRetry(0, new ApiError(403, "FORBIDDEN", "no"))).toBe(false);
    expect(shouldRetry(0, new ApiError(404, "NOT_FOUND", "gone"))).toBe(false);
  });

  it("retries network errors and 5xx twice, then stops", () => {
    for (const error of [new ApiError(0, "NETWORK_ERROR", "x"), new ApiError(500, "X", "x")]) {
      expect(shouldRetry(0, error)).toBe(true);
      expect(shouldRetry(1, error)).toBe(true);
      expect(shouldRetry(2, error)).toBe(false);
    }
  });

  it("retries a request timeout, because a stalled network usually recovers", () => {
    expect(shouldRetry(0, new ApiError(0, "REQUEST_TIMEOUT", "slow"))).toBe(true);
  });

  it("does not retry rate limiting or a stale-write conflict, which the server answered on purpose", () => {
    expect(shouldRetry(0, new ApiError(429, "RATE_LIMITED", "slow down"))).toBe(false);
    expect(shouldRetry(0, new ApiError(409, "STALE_CARD", "changed"))).toBe(false);
  });

  it("treats unknown errors as transient", () => {
    expect(shouldRetry(0, new Error("boom"))).toBe(true);
  });
});

describe("createQueryClient", () => {
  it("applies the app defaults", () => {
    const options = createQueryClient().getDefaultOptions().queries;
    expect(options).toMatchObject({
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: shouldRetry,
    });
  });
});

describe("flaky networks end to end", () => {
  /** A client whose retry delay is zero so tests do not wait on exponential back-off. */
  function fastClient() {
    const client = createQueryClient();
    client.setDefaultOptions({
      ...client.getDefaultOptions(),
      queries: { ...client.getDefaultOptions().queries, retryDelay: 0 },
    });
    return client;
  }

  it("recovers a query that fails twice on the network and then succeeds", async () => {
    const client = fastClient();
    const queryFn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new ApiError(0, "NETWORK_ERROR", "offline"))
      .mockRejectedValueOnce(new ApiError(0, "REQUEST_TIMEOUT", "slow"))
      .mockResolvedValueOnce("loaded");
    await expect(client.fetchQuery({ queryKey: ["flaky"], queryFn })).resolves.toBe("loaded");
    expect(queryFn).toHaveBeenCalledTimes(3);
  });

  it("gives up after the retry budget and keeps the error for the UI to show", async () => {
    const client = fastClient();
    const queryFn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(new ApiError(0, "NETWORK_ERROR", "offline"));
    const observer = new QueryObserver(client, { queryKey: ["down"], queryFn });
    const result = await new Promise((resolve) => {
      const stop = observer.subscribe((r) => {
        if (r.isError) {
          stop();
          resolve(r);
        }
      });
    });
    expect(queryFn).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({ isError: true, error: { code: "NETWORK_ERROR" } });
  });

  it("does not retry a 403 at all", async () => {
    const client = fastClient();
    const queryFn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(new ApiError(403, "FORBIDDEN", "no"));
    await expect(client.fetchQuery({ queryKey: ["denied"], queryFn })).rejects.toMatchObject({
      status: 403,
    });
    expect(queryFn).toHaveBeenCalledTimes(1);
  });

  it("never retries a failed mutation, so a timed-out create cannot silently duplicate", async () => {
    const client = fastClient();
    const mutationFn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(new ApiError(0, "REQUEST_TIMEOUT", "slow"));
    const mutation = client.getMutationCache().build(client, { mutationFn });
    await expect(mutation.execute(undefined)).rejects.toMatchObject({ code: "REQUEST_TIMEOUT" });
    expect(mutationFn).toHaveBeenCalledTimes(1);
  });
});
