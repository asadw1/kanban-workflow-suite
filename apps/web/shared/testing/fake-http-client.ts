/**
 * @file fake-http-client.ts
 * @description Scriptable `HttpClient` for tests. It records every request and answers from a
 * handler keyed by `METHOD path`, parsing the answer with the schema the service passed, exactly
 * like the real client validates responses. A path with no handler fails the test loudly.
 * Excluded from coverage (test support).
 */
import { vi } from "vitest";
import type { HttpClient, HttpRequest } from "@/shared/services/http-client.types";

/** Maps `METHOD /path` (query string excluded) to the JSON body to return, or a thrown error. */
export type FakeRoutes = Record<string, unknown | (() => unknown)>;

/** A fake client plus the requests it has received, in order. */
export interface FakeHttp {
  http: HttpClient;
  requests: HttpRequest[];
}

/**
 * Builds a fake transport.
 *
 * @param routes - Responses by `METHOD /path`. A function value is called per request and may
 * throw (to simulate an `ApiError`) or return the body.
 * @returns The client and its recorded requests.
 */
export function createFakeHttp(routes: FakeRoutes): FakeHttp {
  const requests: HttpRequest[] = [];
  const answer = (request: HttpRequest): unknown => {
    requests.push(request);
    const key = `${request.method} ${request.path}`;
    if (!(key in routes)) throw new Error(`unexpected request: ${key}`);
    const route = routes[key];
    return typeof route === "function" ? (route as () => unknown)() : route;
  };
  const http: HttpClient = {
    request: vi.fn(async (request, schema) => schema.parse(answer(request))),
    send: vi.fn(async (request) => void answer(request)),
  };
  return { http, requests };
}
