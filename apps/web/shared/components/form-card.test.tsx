/**
 * @file form-card.test.tsx
 * @description Tests the form card: named region, heading, optional footer, axe.
 */
import { render, screen } from "@testing-library/react";
import Link from "next/link";
import { describe, expect, it } from "vitest";
import { FormCard } from "@/shared/components/form-card";
import { expectNoA11yViolations } from "@/shared/testing/expect-accessible";

describe("FormCard", () => {
  it("labels its region with the title", () => {
    render(
      <FormCard title="Sign in" description="Welcome back." footer={<Link href="/x">Other</Link>}>
        <p>form</p>
      </FormCard>,
    );
    expect(screen.getByRole("region", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Other" })).toBeInTheDocument();
  });

  it("omits the footer when none is given", () => {
    render(
      <FormCard title="T" description="D">
        <p>form</p>
      </FormCard>,
    );
    expect(screen.queryByRole("contentinfo")).not.toBeInTheDocument();
  });

  it("gives two cards distinct heading ids", () => {
    render(
      <>
        <FormCard title="A" description="a">
          <p />
        </FormCard>
        <FormCard title="B" description="b">
          <p />
        </FormCard>
      </>,
    );
    const [a, b] = screen.getAllByRole("heading");
    expect(a?.id).not.toBe(b?.id);
  });

  it("has no accessibility violations", async () => {
    const { container } = render(
      <FormCard title="Sign in" description="Welcome back.">
        <p>form</p>
      </FormCard>,
    );
    await expectNoA11yViolations(container);
  });
});
