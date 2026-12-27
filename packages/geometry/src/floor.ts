import { deriveStructure, type DerivedRoom, type DerivedWall } from './structure.ts';
import type { FloorShape } from './types.ts';
import { along, leftOf, type Point } from './vec.ts';

export interface DerivedOpening {
  id: string;
  wall: DerivedWall;
  offset: number;
  width: number;
  /** Near and far edge on each wall face. */
  leftNear: Point;
  leftFar: Point;
  rightNear: Point;
  rightFar: Point;
}

export interface DerivedFloor {
  walls: ReadonlyMap<string, DerivedWall>;
  rooms: readonly DerivedRoom[];
  openings: ReadonlyMap<string, DerivedOpening>;
}

const cache = new WeakMap<FloorShape, DerivedFloor>();

/** The one source of geometry for every view. */
export function deriveFloor(floor: FloorShape): DerivedFloor {
  let derived = cache.get(floor);
  if (derived) return derived;
  const { walls, rooms } = deriveStructure(floor);
  const openings = new Map<string, DerivedOpening>();
  for (const { id, wallId, offset, width } of Object.values(floor.openings)) {
    const wall = walls.get(wallId);
    if (!wall) continue;
    const near = along(wall.start, wall.direction, offset);
    const far = along(wall.start, wall.direction, offset + width);
    const left = leftOf(wall.direction);
    const half = wall.thickness / 2;
    openings.set(id, {
      id, wall, offset, width,
      leftNear: along(near, left, half),
      leftFar: along(far, left, half),
      rightNear: along(near, left, -half),
      rightFar: along(far, left, -half),
    });
  }
  derived = { walls, rooms, openings };
  cache.set(floor, derived);
  return derived;
}

/**
 * Finds the free position nearest to the one wanted for an opening of a given width.
 * Returns null if it does not fit anywhere on the wall.
 */
export function placeOnWall(floor: DerivedFloor, wallId: string, wanted: number, width: number, ignore?: string): number | null {
  const wall = floor.walls.get(wallId);
  if (!wall) return null;
  const others = [...floor.openings.values()]
    .filter((opening) => opening.wall.id === wallId && opening.id !== ignore)
    .sort((a, b) => a.offset - b.offset);
  let best: number | null = null;
  let from = wall.usable.from;
  for (const to of [...others.map((opening) => opening.offset), wall.usable.to]) {
    if (to - from >= width - 1e-6) {
      const offset = Math.max(from, Math.min(wanted, to - width));
      if (best === null || Math.abs(offset - wanted) < Math.abs(best - wanted)) best = offset;
    }
    const next = others.find((opening) => opening.offset === to);
    if (next) from = next.offset + next.width;
  }
  return best;
}
