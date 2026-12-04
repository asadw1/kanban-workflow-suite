/**
 * @file contrast.ts
 * @description WCAG contrast maths for the design tokens, used by the token contrast test.
 * Parses the `oklch()` custom properties in `app/globals.css`, composites translucent colors the
 * way browsers do (in gamma-encoded sRGB), and computes WCAG 2.x contrast ratios. jsdom cannot
 * compute styles, so this is how contrast is enforced in CI. Excluded from coverage (test support).
 */

/** An sRGB color with channels in 0..1 (gamma encoded) and an alpha in 0..1. */
export interface Srgb {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Clamps a channel into the displayable range (out-of-gamut OKLCH values are clipped). */
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Linear-light to gamma-encoded sRGB transfer function. */
const encode = (linear: number): number =>
  linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;

/** Gamma-encoded sRGB to linear-light transfer function. */
const decode = (encoded: number): number =>
  encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;

/**
 * Parses a CSS `oklch()` value such as `oklch(0.75 0.13 235)` or `oklch(0.7 0.05 235 / 20%)`.
 *
 * @param value - The CSS color text.
 * @returns The color in sRGB.
 * @throws Error when the text is not an `oklch()` color, so a token written in another format
 * fails the test loudly instead of being skipped.
 */
export function parseOklch(value: string): Srgb {
  const match = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/.exec(
    value.trim(),
  );
  if (!match) throw new Error(`Unsupported color format: ${value}`);
  const [, lightness, chroma, hue, alphaText, percent] = match;
  const L = Number(lightness);
  const a = Number(chroma) * Math.cos((Number(hue) * Math.PI) / 180);
  const b = Number(chroma) * Math.sin((Number(hue) * Math.PI) / 180);

  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;

  const alpha = alphaText === undefined ? 1 : Number(alphaText) / (percent === "%" ? 100 : 1);
  return {
    r: encode(clamp01(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    g: encode(clamp01(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    b: encode(clamp01(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
    a: alpha,
  };
}

/**
 * Draws `top` over an opaque `bottom`, as the browser does for translucent tokens.
 *
 * @param top - Foreground color; its alpha is the coverage (multiplied by `coverage`).
 * @param bottom - Opaque backdrop.
 * @param coverage - Extra opacity multiplier, for utilities such as `bg-input/30`.
 * @returns The resulting opaque color.
 */
export function over(top: Srgb, bottom: Srgb, coverage = 1): Srgb {
  const alpha = top.a * coverage;
  const mix = (t: number, u: number): number => t * alpha + u * (1 - alpha);
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a: 1 };
}

/** Relative luminance per WCAG 2.x. */
function luminance({ r, g, b }: Srgb): number {
  return 0.2126 * decode(r) + 0.7152 * decode(g) + 0.0722 * decode(b);
}

/**
 * WCAG contrast ratio between two opaque colors.
 *
 * @param first - One color.
 * @param second - The other color.
 * @returns A ratio from 1 to 21.
 */
export function contrastRatio(first: Srgb, second: Srgb): number {
  const [hi, lo] = [luminance(first), luminance(second)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Reads the custom properties declared in one CSS rule block.
 *
 * @param css - Full stylesheet text.
 * @param selector - Exact selector of the block, for example `:root` or `.dark`.
 * @returns Map of property name (with `--`) to its raw value.
 * @throws Error when the block is missing.
 */
export function readTokens(css: string, selector: string): Map<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const block = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!block?.[1]) throw new Error(`No ${selector} block in the stylesheet`);
  const tokens = new Map<string, string>();
  for (const declaration of block[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    const [, name, value] = declaration;
    if (name && value) tokens.set(name, value.trim());
  }
  return tokens;
}
