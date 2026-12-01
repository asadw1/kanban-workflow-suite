/**
 * @file use-return-focus.test.tsx
 * @description Tests that the shared controlled dialogs give focus back to their opener.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { ConfirmDialog } from "@/shared/components/confirm-dialog";
import { FormDialog } from "@/shared/components/form-dialog";

type Dialog = (props: { open: boolean; onOpenChange: (open: boolean) => void }) => React.ReactNode;

function Harness({ dialog: Dialog }: { dialog: Dialog }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <Dialog open={open} onOpenChange={setOpen} />
    </>
  );
}

const dialogs: [string, Dialog][] = [
  [
    "FormDialog",
    (props) => (
      <FormDialog {...props} title="Form" description="A form." onSubmit={() => undefined}>
        <input aria-label="Field" />
      </FormDialog>
    ),
  ],
  [
    "ConfirmDialog",
    (props) => (
      <ConfirmDialog
        {...props}
        title="Sure?"
        description="Confirm it."
        onConfirm={() => undefined}
      />
    ),
  ],
];

describe("useReturnFocus", () => {
  it.each(dialogs)("returns focus to the opener of %s", async (_name, dialog) => {
    render(<Harness dialog={dialog} />);
    const opener = screen.getByRole("button", { name: "Open" });
    await userEvent.click(opener);
    expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement);

    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(opener).toHaveFocus());
  });
});
