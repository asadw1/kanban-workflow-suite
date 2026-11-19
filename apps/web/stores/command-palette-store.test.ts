/**
 * @file command-palette-store.test.ts
 * @description Tests the palette open-state store.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { useCommandPaletteStore } from "@/stores/command-palette-store";

beforeEach(() => useCommandPaletteStore.setState({ open: false }));

describe("useCommandPaletteStore", () => {
  it("starts closed", () => {
    expect(useCommandPaletteStore.getState().open).toBe(false);
  });

  it("sets visibility explicitly", () => {
    useCommandPaletteStore.getState().setOpen(true);
    expect(useCommandPaletteStore.getState().open).toBe(true);
    useCommandPaletteStore.getState().setOpen(false);
    expect(useCommandPaletteStore.getState().open).toBe(false);
  });

  it("toggles visibility", () => {
    useCommandPaletteStore.getState().toggle();
    expect(useCommandPaletteStore.getState().open).toBe(true);
    useCommandPaletteStore.getState().toggle();
    expect(useCommandPaletteStore.getState().open).toBe(false);
  });
});
