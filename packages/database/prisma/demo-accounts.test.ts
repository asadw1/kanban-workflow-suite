/**
 * @file demo-accounts.test.ts
 * @description Tests the demo account list and the guard that limits seeding to local databases.
 */
import { describe, expect, it } from "vitest";
import { assertSafeToSeed, DEMO_MEMBERS } from "./demo-accounts";

const url = (host: string) => `postgresql://user:secret@${host}:5432/kanban_db`;

describe("DEMO_MEMBERS", () => {
  it("has one account per role, owner first", () => {
    expect(DEMO_MEMBERS.map((member) => member.role)).toEqual([
      "OWNER",
      "ADMIN",
      "MEMBER",
      "VIEWER",
    ]);
  });

  it("uses only the reserved example.com domain, in the lowercase form the API looks up", () => {
    for (const { email } of DEMO_MEMBERS) {
      expect(email).toMatch(/^[a-z]+@example\.com$/);
    }
  });
});

describe("assertSafeToSeed", () => {
  it.each(["localhost", "127.0.0.1", "[::1]"])("allows a database on %s", (host) => {
    expect(() => assertSafeToSeed({ DATABASE_URL: url(host) })).not.toThrow();
  });

  it("refuses production even for a local database", () => {
    expect(() =>
      assertSafeToSeed({ NODE_ENV: "production", DATABASE_URL: url("localhost") }),
    ).toThrow("production");
  });

  it("requires DATABASE_URL", () => {
    expect(() => assertSafeToSeed({})).toThrow("DATABASE_URL is not set");
  });

  it.each([url("db.internal"), url("localhost.example.com"), "not a url"])(
    "refuses %s without echoing it",
    (databaseUrl) => {
      expect(() => assertSafeToSeed({ DATABASE_URL: databaseUrl })).toThrow(
        "Refusing to seed: DATABASE_URL must point to a database on this machine.",
      );
    },
  );
});
