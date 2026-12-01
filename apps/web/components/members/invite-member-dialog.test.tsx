/**
 * @file invite-member-dialog.test.tsx
 * @description Tests the in-flight state of the invite dialog, which the container tests pass
 * through too quickly to observe.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { InviteMemberDialog } from "@/components/members/invite-member-dialog";

describe("InviteMemberDialog", () => {
  it("locks the form while the invite is being sent", () => {
    render(
      <InviteMemberDialog
        open
        isSubmitting
        assignableRoles={["MEMBER"]}
        onOpenChange={() => undefined}
        onSubmit={() => undefined}
      />,
    );
    expect(screen.getByRole("button", { name: "Inviting…" })).toBeDisabled();
    expect(screen.getByLabelText("Email")).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Role" })).toBeDisabled();
  });
});
