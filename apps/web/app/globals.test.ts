/**
 * @file globals.test.ts
 * @description Enforces WCAG 2.2 AA contrast on the design tokens in `app/globals.css`, in light
 * and dark mode, because jsdom-based axe runs cannot check contrast. Text pairs need 4.5:1 and
 * non-text pairs (focus indicator, control boundaries, error borders) need 3:1. A palette edit
 * that breaks a pair fails here, naming the pair and the measured ratio. Also checks that the
 * stylesheet honours `prefers-reduced-motion`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio, over, parseOklch, readTokens, type Srgb } from "@/shared/testing/contrast";

const css = readFileSync(join(__dirname, "globals.css"), "utf8");

/** Text needs 4.5:1; non-text UI parts need 3:1 (WCAG 1.4.3 and 1.4.11). */
const TEXT = 4.5;
const UI = 3;

/** Surfaces body text and controls sit on. */
const SURFACES = ["background", "card", "popover"] as const;

interface Palette {
  /** Opaque color of a token, with any alpha composited over the page background. */
  solid: (token: string) => Srgb;
  /** A token drawn at a Tailwind-style opacity over a backdrop, such as `bg-primary/90`. */
  at: (token: string, coverage: number, backdrop: string) => Srgb;
}

/** Builds a palette for one mode; `.dark` falls back to `:root` for tokens it does not redefine. */
function paletteFor(mode: "light" | "dark"): Palette {
  const base = readTokens(css, ":root");
  const tokens = mode === "dark" ? new Map([...base, ...readTokens(css, ".dark")]) : base;
  const raw = (token: string): Srgb => {
    const value = tokens.get(`--${token}`);
    if (!value) throw new Error(`Missing token --${token} in ${mode} mode`);
    return parseOklch(value);
  };
  const solid = (token: string): Srgb => over(raw(token), raw("background"));
  return {
    solid,
    at: (token, coverage, backdrop) => over(raw(token), solid(backdrop), coverage),
  };
}

/** Collects every failing pair so one run reports them all. */
function check(
  mode: "light" | "dark",
  pairs: { name: string; first: Srgb; second: Srgb; min: number }[],
): string[] {
  return pairs
    .map(({ name, first, second, min }) => ({ name, min, ratio: contrastRatio(first, second) }))
    .filter(({ ratio, min }) => ratio < min)
    .map(({ name, ratio, min }) => `${mode}: ${name} is ${ratio.toFixed(2)}:1, needs ${min}:1`);
}

describe.each(["light", "dark"] as const)("%s mode token contrast", (mode) => {
  const p = paletteFor(mode);

  it("keeps body text readable on every surface and tinted fill", () => {
    const pairs = [
      ...(["background", "card", "popover", "muted", "secondary", "accent"] as const).map((s) => ({
        name: `foreground on ${s}`,
        first: p.solid("foreground"),
        second: p.solid(s),
        min: TEXT,
      })),
      ...(["background", "card", "popover", "muted"] as const).map((s) => ({
        name: `muted-foreground on ${s}`,
        first: p.solid("muted-foreground"),
        second: p.solid(s),
        min: TEXT,
      })),
      {
        name: "card-foreground on card",
        first: p.solid("card-foreground"),
        second: p.solid("card"),
        min: TEXT,
      },
      {
        name: "popover-foreground on popover",
        first: p.solid("popover-foreground"),
        second: p.solid("popover"),
        min: TEXT,
      },
      {
        name: "secondary-foreground on secondary",
        first: p.solid("secondary-foreground"),
        second: p.solid("secondary"),
        min: TEXT,
      },
      {
        name: "accent-foreground on accent",
        first: p.solid("accent-foreground"),
        second: p.solid("accent"),
        min: TEXT,
      },
    ];
    expect(check(mode, pairs)).toEqual([]);
  });

  it("keeps button and badge labels readable, including the 90% hover fill", () => {
    const pairs = [
      {
        name: "primary-foreground on primary",
        first: p.solid("primary-foreground"),
        second: p.solid("primary"),
        min: TEXT,
      },
      {
        name: "primary-foreground on primary/90 (hover)",
        first: p.solid("primary-foreground"),
        second: p.at("primary", 0.9, "background"),
        min: TEXT,
      },
      {
        name: "destructive-foreground on destructive",
        first: p.solid("destructive-foreground"),
        second: p.solid("destructive"),
        min: TEXT,
      },
      {
        name: "destructive-foreground on destructive/90 (hover)",
        first: p.solid("destructive-foreground"),
        second: p.at("destructive", 0.9, "background"),
        min: TEXT,
      },
    ];
    expect(check(mode, pairs)).toEqual([]);
  });

  it("keeps error text and links readable on every surface", () => {
    const pairs = SURFACES.flatMap((s) => [
      {
        name: `destructive text on ${s}`,
        first: p.solid("destructive"),
        second: p.solid(s),
        min: TEXT,
      },
      { name: `link on ${s}`, first: p.solid("link"), second: p.solid(s), min: TEXT },
    ]);
    pairs.push({
      name: "link on muted",
      first: p.solid("link"),
      second: p.solid("muted"),
      min: TEXT,
    });
    expect(check(mode, pairs)).toEqual([]);
  });

  it.runIf(mode === "dark")("keeps text readable inside tinted form fields", () => {
    // Only dark mode tints fields (`dark:bg-input/30`); light mode fields are transparent.
    const fills = [
      { fill: p.at("input", 0.3, "background"), where: "the page" },
      { fill: p.at("input", 0.3, "card"), where: "a card" },
      // `dark:hover:bg-input/40` on outline buttons and selects.
      { fill: p.at("input", 0.4, "background"), where: "the page (hover)" },
    ];
    const pairs = fills.flatMap(({ fill, where }) => {
      return [
        {
          name: `foreground in a field on ${where}`,
          first: p.solid("foreground"),
          second: fill,
          min: TEXT,
        },
        {
          name: `placeholder in a field on ${where}`,
          first: p.solid("muted-foreground"),
          second: fill,
          min: TEXT,
        },
      ];
    });
    // Light mode fields are transparent, so this only adds a fill in dark mode; both must pass.
    expect(check(mode, pairs)).toEqual([]);
  });

  it("makes the focus indicator visible on every surface (WCAG 1.4.11)", () => {
    const pairs = SURFACES.map((s) => ({
      name: `ring on ${s}`,
      first: p.solid("ring"),
      second: p.solid(s),
      min: UI,
    }));
    expect(check(mode, pairs)).toEqual([]);
  });

  it("makes form control boundaries and invalid borders visible (WCAG 1.4.11)", () => {
    const pairs = SURFACES.flatMap((s) => [
      { name: `input border on ${s}`, first: p.solid("input"), second: p.solid(s), min: UI },
      {
        name: `destructive border on ${s}`,
        first: p.solid("destructive"),
        second: p.solid(s),
        min: UI,
      },
    ]);
    expect(check(mode, pairs)).toEqual([]);
  });
});

/** Source files of every component, excluding tests. */
function componentSources(dir: string): { file: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return componentSources(path);
    return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name)
      ? [{ file: path, text: readFileSync(path, "utf8") }]
      : [];
  });
}

describe("components use the tokens that were measured", () => {
  const sources = componentSources(join(__dirname, "..", "components"));

  it("draws focus rings at full strength: a ring at reduced opacity was measured at 1.55:1", () => {
    expect(css).not.toContain("outline-ring/");
    const offenders = sources.filter(({ text }) =>
      /\b(?:focus(?:-visible)?:)?ring-ring\/\d+/.test(text),
    );
    expect(offenders.map(({ file }) => file)).toEqual([]);
  });

  it("never shows a bare brand-colored link: text-primary on a light surface is 2.12:1", () => {
    const offenders = sources.filter(({ text }) => /\btext-primary\b(?!-)/.test(text));
    expect(offenders.map(({ file }) => file)).toEqual([]);
  });

  it("underlines links, so color is not the only cue (WCAG 1.4.1)", () => {
    for (const file of ["ui/button.tsx", "ui/badge.tsx"]) {
      const text =
        sources.find(
          (source) => source.file.endsWith(file.replace("/", "\\")) || source.file.endsWith(file),
        )?.text ?? "";
      expect(text, file).toMatch(/link: "text-link underline /);
    }
  });
});

describe("motion", () => {
  it("shortens animations and transitions when the user prefers reduced motion", () => {
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    const block = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1];
    expect(block).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
    expect(block).toMatch(/transition-duration:\s*0\.01ms\s*!important/);
    expect(block).toMatch(/scroll-behavior:\s*auto\s*!important/);
  });
});
