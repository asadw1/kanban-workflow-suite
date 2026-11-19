/**
 * @file permissions.test.ts
 * @description Exhaustive tests of the role hierarchy and the capability map: every role against
 * every minimum role, and every role against every capability.
 */
import { describe, expect, it } from "vitest";
import { CAPABILITY_MINIMUM_ROLE, can, hasAtLeastRole, type Capability, type Role } from "./index";

const ORDER: Role[] = ["VIEWER", "MEMBER", "ADMIN", "OWNER"];

describe("hasAtLeastRole", () => {
  for (const [actualIndex, actual] of ORDER.entries()) {
    for (const [minIndex, minimum] of ORDER.entries()) {
      it(`${actual} vs minimum ${minimum} -> ${actualIndex >= minIndex}`, () => {
        expect(hasAtLeastRole(actual, minimum)).toBe(actualIndex >= minIndex);
      });
    }
  }
});

describe("can", () => {
  const capabilities = Object.keys(CAPABILITY_MINIMUM_ROLE) as Capability[];

  it("grants a capability to its minimum role and every role above it, never below", () => {
    for (const capability of capabilities) {
      const minimumIndex = ORDER.indexOf(CAPABILITY_MINIMUM_ROLE[capability]);
      for (const [index, role] of ORDER.entries()) {
        expect(can(role, capability), `${role} / ${capability}`).toBe(index >= minimumIndex);
      }
    }
  });

  it("keeps administration capabilities away from members and viewers", () => {
    for (const capability of ["members.invite", "members.changeRole"] as const) {
      expect(can("MEMBER", capability)).toBe(false);
      expect(can("VIEWER", capability)).toBe(false);
      expect(can("ADMIN", capability)).toBe(true);
      expect(can("OWNER", capability)).toBe(true);
    }
  });

  it("lets every role view a workspace and its members", () => {
    for (const role of ORDER) {
      expect(can(role, "workspace.view")).toBe(true);
      expect(can(role, "members.view")).toBe(true);
    }
  });
});
