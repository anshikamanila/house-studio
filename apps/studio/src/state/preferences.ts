import type { SnapKind } from '@house/geometry';
import { createStore } from 'zustand';

export interface Preferences {
  grid: boolean;
  dimensions: boolean;
  /** Shows the floor below as an outline. */
  below: boolean;
  snap: Record<SnapKind, boolean>;
}

const KEY = 'house-studio.canvas';
const DEFAULTS: Preferences = {
  grid: true,
  dimensions: true,
  below: true,
  snap: { vertex: true, wall: true, alignment: true, angle: true, grid: true },
};

function load(): Preferences {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (typeof stored !== 'object' || stored === null) return DEFAULTS;
    const { grid, dimensions, below, snap } = stored as { grid?: unknown; dimensions?: unknown; below?: unknown; snap?: Record<string, unknown> };
    const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);
    return {
      grid: flag(grid, DEFAULTS.grid),
      dimensions: flag(dimensions, DEFAULTS.dimensions),
      below: flag(below, DEFAULTS.below),
      snap: {
        vertex: flag(snap?.vertex, true), wall: flag(snap?.wall, true), alignment: flag(snap?.alignment, true),
        angle: flag(snap?.angle, true), grid: flag(snap?.grid, true),
      },
    };
  } catch {
    return DEFAULTS; // storage is blocked or holds something unreadable
  }
}

export const preferences = createStore<Preferences>(() => load());

preferences.subscribe((state) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // The settings still apply until the page is closed.
  }
});
