/**
 * @file routes.test.ts
 * @description Tests the route registry: static paths, encoded dynamic segments and the
 * redirect-safe login URL builder.
 */
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { RESERVED_WORKSPACE_SLUGS } from "shared-types";
import { describe, expect, it } from "vitest";
import { NEXT_PARAM, loginUrl, registerUrl, routes } from "@/shared/services/routes";

describe("routes", () => {
  it("exposes the static paths", () => {
    expect(routes.home).toBe("/");
    expect(routes.login).toBe("/login");
    expect(routes.register).toBe("/register");
    expect(routes.newWorkspace).toBe("/workspaces/new");
  });

  it("builds workspace paths", () => {
    expect(routes.workspace("acme")).toBe("/acme");
    expect(routes.workspaceMembers("acme")).toBe("/acme/settings/members");
    expect(routes.boards("acme")).toBe("/acme/boards");
    expect(routes.board("acme", "b/1")).toBe("/acme/boards/b%2F1");
  });

  it("encodes dynamic segments so they cannot change the path structure", () => {
    expect(routes.workspace("a/b?c")).toBe("/a%2Fb%3Fc");
  });
});

describe("loginUrl", () => {
  it("returns the bare login path without a target", () => {
    expect(loginUrl()).toBe("/login");
    expect(loginUrl(null)).toBe("/login");
  });

  it("remembers a safe internal target", () => {
    expect(loginUrl("/acme/boards?x=1")).toBe(
      `/login?${NEXT_PARAM}=${encodeURIComponent("/acme/boards?x=1")}`,
    );
  });

  it("drops the home page and unsafe targets", () => {
    expect(loginUrl("/")).toBe("/login");
    expect(loginUrl("https://evil.example")).toBe("/login");
    expect(loginUrl("//evil.example")).toBe("/login");
  });
});

describe("registerUrl", () => {
  it("mirrors loginUrl for the registration page", () => {
    expect(registerUrl()).toBe("/register");
    expect(registerUrl("/acme/boards")).toBe(`/register?${NEXT_PARAM}=%2Facme%2Fboards`);
    expect(registerUrl("https://evil.example")).toBe("/register");
    expect(registerUrl("/")).toBe("/register");
  });
});

describe("reserved workspace slugs", () => {
  // Workspace pages live at `/{slug}`, so every top-level URL segment must be unusable as a
  // slug or a workspace could shadow a real page. These tests fail when a route is added
  // without updating RESERVED_WORKSPACE_SLUGS in shared-types.
  const firstSegment = (path: string): string => path.split("/")[1] ?? "";

  it("reserves the first segment of every static route", () => {
    const staticPaths: string[] = [];
    for (const value of Object.values(routes)) {
      if (typeof value === "string" && value !== routes.home) staticPaths.push(value);
    }
    expect(staticPaths.length).toBeGreaterThan(0);
    for (const path of staticPaths) {
      expect(RESERVED_WORKSPACE_SLUGS, path).toContain(firstSegment(path));
    }
  });

  it("reserves every top-level folder under app/", () => {
    // Vitest runs with the package root (`apps/web`) as the working directory.
    const appDir = resolve(process.cwd(), "app");
    const folders = readdirSync(appDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      // Route groups `(x)`, dynamic `[x]` and private `_x` folders add no static URL segment.
      .filter((name) => !/^[([_]/.test(name));
    expect(folders).toContain("api");
    for (const folder of folders) {
      expect(RESERVED_WORKSPACE_SLUGS, folder).toContain(folder);
    }
  });
});
