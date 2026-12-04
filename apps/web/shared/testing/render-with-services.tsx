/**
 * @file render-with-services.tsx
 * @description Test helper that renders a component inside the real provider tree with fake
 * services and a fresh QueryClient, so hook and container tests read like production usage.
 * Excluded from coverage (test support).
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { NavigationContext } from "@/shared/hooks/use-navigation";
import { ServicesContext } from "@/shared/hooks/use-services";
import type { AppServices } from "@/shared/services/create-app-services";
import { AuthApi } from "@/shared/services/auth-api";
import { createQueryClient } from "@/shared/services/create-query-client";
import { BoardApi } from "@/shared/services/board-api";
import { CardApi } from "@/shared/services/card-api";
import { ColumnApi } from "@/shared/services/column-api";
import { MemberApi } from "@/shared/services/member-api";
import { WorkspaceApi } from "@/shared/services/workspace-api";
import type { AppNavigator } from "@/shared/services/navigator.types";
import type { HttpClient } from "@/shared/services/http-client.types";
import { SessionManager } from "@/shared/services/session-manager";
import { InMemoryTabBus } from "@/shared/testing/in-memory-tab-bus";

/** Builds services whose network clients are the supplied (usually fake) ones. */
export function createFakeServices(overrides: Partial<AppServices> = {}): AppServices {
  const unusedHttp: HttpClient = {
    request: async () => {
      throw new Error("unexpected http.request");
    },
    send: async () => {
      throw new Error("unexpected http.send");
    },
  };
  // The typed services default to real ones over whichever transports the test supplied, so a
  // test can fake only the HTTP layer and still exercise real request building and validation.
  const http = overrides.http ?? unusedHttp;
  const authHttp = overrides.authHttp ?? unusedHttp;
  return {
    session: new SessionManager({
      refreshTransport: async () => "fake-token",
      coordinator: new InMemoryTabBus().createTab(),
      sleep: async () => undefined,
    }),
    http,
    authHttp,
    auth: new AuthApi({ authHttp, http }),
    workspaces: new WorkspaceApi(http),
    members: new MemberApi(http),
    boards: new BoardApi(http),
    columns: new ColumnApi(http),
    cards: new CardApi(http),
    notifier: { success: () => undefined, info: () => undefined, error: () => undefined },
    ...overrides,
  };
}

/** Navigator that records calls instead of changing the URL, for asserting redirects in tests. */
export function createFakeNavigator(pathname = "/"): AppNavigator & {
  calls: { method: "push" | "replace" | "back"; path?: string }[];
} {
  const calls: { method: "push" | "replace" | "back"; path?: string }[] = [];
  return {
    pathname,
    calls,
    push: (path) => void calls.push({ method: "push", path }),
    replace: (path) => void calls.push({ method: "replace", path }),
    back: () => void calls.push({ method: "back" }),
  };
}

/**
 * Renders a hook inside the real provider tree (services, navigation, QueryClient).
 *
 * @param hook - The hook under test.
 * @param services - Fake services; defaults to {@link createFakeServices}.
 * @returns The RTL `renderHook` result plus the services, query client and navigator.
 */
export function renderHookWithServices<T>(
  hook: () => T,
  services: AppServices = createFakeServices(),
  navigator: ReturnType<typeof createFakeNavigator> = createFakeNavigator(),
) {
  const queryClient = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ServicesContext.Provider value={services}>
      <NavigationContext.Provider value={navigator}>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </NavigationContext.Provider>
    </ServicesContext.Provider>
  );
  return { ...renderHook(hook, { wrapper }), services, queryClient, navigator };
}

/** Renders `ui` with services and a QueryClient; returns the RTL result plus the services. */
export function renderWithServices(
  ui: ReactElement,
  services: AppServices = createFakeServices(),
  navigator: ReturnType<typeof createFakeNavigator> = createFakeNavigator(),
) {
  const queryClient = createQueryClient();
  const result = render(
    <ServicesContext.Provider value={services}>
      <NavigationContext.Provider value={navigator}>
        <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
      </NavigationContext.Provider>
    </ServicesContext.Provider>,
  );
  return { ...result, services, queryClient, navigator };
}
