/**
 * @file demo-credentials.test.ts
 * @description Guards the seeded demo logins: the precomputed hash in the database package must
 * be accepted by the real password hasher, and the password must satisfy the sign-up policy.
 */
import { PasswordSchema } from "shared-types";
import { describe, expect, it } from "vitest";
import {
  DEMO_PASSWORD,
  DEMO_PASSWORD_HASH,
} from "../../../../packages/database/prisma/demo-accounts";
import { ScryptPasswordHasher } from "@/security/password-hasher";

describe("seeded demo credentials", () => {
  it("can sign in: the stored hash matches the documented password", async () => {
    await expect(
      new ScryptPasswordHasher().verify(DEMO_PASSWORD, DEMO_PASSWORD_HASH),
    ).resolves.toBe(true);
  });

  it("meets the password policy", () => {
    expect(PasswordSchema.safeParse(DEMO_PASSWORD).success).toBe(true);
  });
});
