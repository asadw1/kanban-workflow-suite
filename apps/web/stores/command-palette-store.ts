/**
 * @file command-palette-store.ts
 * @description Zustand store for the one piece of client-only UI state the palette needs: whether
 * it is open. It is shared because two unrelated components control it (the header button and the
 * keyboard shortcut). No server data lives here.
 */
import { create } from "zustand";

/** State and actions of the palette. */
export interface CommandPaletteState {
  /** True while the palette dialog is visible. */
  open: boolean;
  /** Sets visibility explicitly (dialog close, command run). */
  setOpen: (open: boolean) => void;
  /** Flips visibility (the keyboard shortcut). */
  toggle: () => void;
}

/** Hook to read and update the palette state. */
export const useCommandPaletteStore = create<CommandPaletteState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((state) => ({ open: !state.open })),
}));
