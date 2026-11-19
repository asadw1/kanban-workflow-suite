/**
 * @file loading-state.test.tsx
 * @description Tests the loading placeholder: accessible name, busy state, line count, and axe.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LoadingState } from "@/shared/components/loading-state";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";

describe("LoadingState", () => {
  it("is a named, busy status region", () => {
    render(<LoadingState label="Checking your session" />);
    const region = screen.getByRole("status", { name: "Checking your session" });
    expect(region).toHaveAttribute("aria-busy", "true");
  });

  it("renders the requested number of skeleton lines", () => {
    const { container } = render(<LoadingState label="Loading" lines={5} />);
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(5);
  });

  it("defaults to three lines and has no accessibility violations", async () => {
    const { container } = render(<LoadingState label="Loading" />);
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
    await expectNoA11yViolations(container);
  });
});
