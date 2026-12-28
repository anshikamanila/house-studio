import type { SelectionFilter } from '@house/interaction';
import type { SnapKind } from '@house/geometry';
import { createStore } from 'zustand';

export interface Preferences {
  grid: boolean;
  dimensions: boolean;
  /** Shows the floor below as an outline. */
  below: boolean;
  /** Shows floor finishes and tiles on the plan. */
  finishes: boolean;
  view3d: { walls: 'whole' | 'near' | 'cut'; allFloors: boolean; openDoors: boolean };
  snap: Record<SnapKind, boolean>;
  /** How close the pointer must be to snap, in pixels. */
  snapDistance: number;
  /** What is drawn, and what can be selected. */
  show: Record<'walls' | 'doors' | 'windows' | 'rooms', boolean>;
  select: SelectionFilter;
}

const KEY = 'house-studio.canvas';
export const SNAP_DISTANCE = { min: 4, max: 24 };
export const DEFAULTS: Preferences = {
  grid: true,
  dimensions: true,
  below: true,
  finishes: true,
  view3d: { walls: 'near', allFloors: false, openDoors: true },
  snap: { vertex: true, wall: true, alignment: true, angle: true, grid: true },
  snapDistance: 9,
  show: { walls: true, doors: true, windows: true, rooms: true },
  select: { walls: true, doors: true, windows: true, rooms: true, image: true },
};

function load(): Preferences {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (typeof stored !== 'object' || stored === null) return DEFAULTS;
    const { finishes, view3d, grid, dimensions, below, snap, snapDistance, show, select } = stored as {
      finishes?: unknown; view3d?: Record<string, unknown>; grid?: unknown; dimensions?: unknown; below?: unknown; snapDistance?: unknown; snap?: Record<string, unknown>; show?: Record<string, unknown>; select?: Record<string, unknown>;
    };
    const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);
    return {
      grid: flag(grid, DEFAULTS.grid),
      dimensions: flag(dimensions, DEFAULTS.dimensions),
      below: flag(below, DEFAULTS.below),
      finishes: flag(finishes, DEFAULTS.finishes),
      view3d: {
        walls: view3d?.walls === 'whole' || view3d?.walls === 'cut' ? view3d.walls : DEFAULTS.view3d.walls,
        allFloors: flag(view3d?.allFloors, DEFAULTS.view3d.allFloors), openDoors: flag(view3d?.openDoors, DEFAULTS.view3d.openDoors),
      },
      snap: {
        vertex: flag(snap?.vertex, true), wall: flag(snap?.wall, true), alignment: flag(snap?.alignment, true),
        angle: flag(snap?.angle, true), grid: flag(snap?.grid, true),
      },
      snapDistance: typeof snapDistance === 'number' && snapDistance >= SNAP_DISTANCE.min && snapDistance <= SNAP_DISTANCE.max ? snapDistance : DEFAULTS.snapDistance,
      show: { walls: flag(show?.walls, true), doors: flag(show?.doors, true), windows: flag(show?.windows, true), rooms: flag(show?.rooms, true) },
      select: {
        walls: flag(select?.walls, true), doors: flag(select?.doors, true), windows: flag(select?.windows, true), rooms: flag(select?.rooms, true), image: flag(select?.image, true),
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
