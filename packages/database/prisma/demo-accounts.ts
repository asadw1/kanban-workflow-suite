/**
 * @file demo-accounts.ts
 * @description The local demo logins the seed script creates, and the guard that keeps them out
 * of real databases. Kept apart from `seed.ts` so it can be tested without running a seed.
 */
import type { Role } from "@prisma/client";

/**
 * Password shared by every demo account. It is public on purpose (documented in the README),
 * which is why {@link assertSafeToSeed} only allows a database on this machine.
 */
export const DEMO_PASSWORD = "Local-demo-pass-1!";

/**
 * {@link DEMO_PASSWORD} hashed by the API's `ScryptPasswordHasher`. Stored precomputed because
 * this package must not depend on an app. An api-server test verifies the two still match, so
 * regenerate this value there if the password or hash format changes.
 */
export const DEMO_PASSWORD_HASH =
  "scrypt$32768$8$1$D3Dz84CSJUfY9xnGcpgaVQ==$ZjxKWjDxch7dDSbNj/r5qcFzSZ6K6c9K6Uz4t4vSQfW7vXUDEg2mK1nqB2cT/MMkMX4mgePLUnAQjmGlPM/EkQ==";

/** One demo user per role, so RBAC can be exercised by signing in as each of them. */
export const DEMO_MEMBERS: ReadonlyArray<{ email: string; name: string; role: Role }> = [
  { email: "olive@example.com", name: "Olive Owner", role: "OWNER" },
  { email: "ada@example.com", name: "Ada Admin", role: "ADMIN" },
  { email: "max@example.com", name: "Max Member", role: "MEMBER" },
  { email: "vera@example.com", name: "Vera Viewer", role: "VIEWER" },
];

/** Database hosts that can only be this machine. */
const LOCAL_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Refuses to seed anything but a local development or test database.
 *
 * Security: the seed creates accounts with a public password, including a workspace owner, so a
 * shared database must never receive them even when `NODE_ENV` was left unset.
 *
 * @param env - Environment to check, normally `process.env`.
 * @throws Error when `NODE_ENV` is `production`, or `DATABASE_URL` is missing, unparsable or
 * points to another machine. The message never includes the URL, which holds credentials.
 */
export function assertSafeToSeed(env: Record<string, string | undefined>): void {
  if (env.NODE_ENV === "production") {
    throw new Error("Refusing to seed: NODE_ENV is production.");
  }
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set; copy packages/database/.env.example to .env.");
  }
  if (!URL.canParse(env.DATABASE_URL) || !LOCAL_HOSTS.has(new URL(env.DATABASE_URL).hostname)) {
    throw new Error("Refusing to seed: DATABASE_URL must point to a database on this machine.");
  }
}
