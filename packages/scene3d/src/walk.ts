import { openingsOn } from '@house/finishes';
import { along, deriveFloor, distance, insideRings, nearestOnSegment, sliceAlong, subtract, unit, type Point } from '@house/geometry';
import type { Floor } from '@house/model';

export const BODY = 220;
export const EYE_HEIGHT = 1600;

const known = new WeakMap<Floor, Point[][]>();

/** The parts of walls that stop a person. Doorways are left out. */
export function obstacles(floor: Floor): Point[][] {
  let result = known.get(floor);
  if (result) return result;
  result = [];
  for (const wall of deriveFloor(floor).walls.values()) {
    const doors = openingsOn(floor, wall.id).filter((opening) => opening.kind === 'door').sort((a, b) => a.offset - b.offset);
    let from = -1e9;
    for (const door of [...doors, null]) {
      const ring = sliceAlong(wall.outline, wall.start, wall.direction, from, door ? door.offset : 1e9);
      if (ring.length > 2) result.push(ring);
      if (door) from = door.offset + door.width;
    }
  }
  known.set(floor, result);
  return result;
}

/** Walks towards a point, sliding along walls. `body` is the radius of the person. */
export function walk(floor: Floor, from: Point, to: Point, body = BODY): Point {
  const rings = obstacles(floor);
  const length = distance(from, to);
  const steps = Math.max(1, Math.ceil(length / (body / 2))); // short enough never to jump through a wall
  const step = { x: (to.x - from.x) / steps, y: (to.y - from.y) / steps };
  let at = from;
  for (let i = 0; i < steps; i += 1) {
    const next = settle(rings, { x: at.x + step.x, y: at.y + step.y }, body);
    if (!next) return at;
    at = next;
  }
  return at;
}

/** Pushes a position out of walls, or returns null if there is no room for it. */
function settle(rings: readonly Point[][], wanted: Point, body: number): Point | null {
  let at = wanted;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    let deepest: { point: Point; gap: number } | null = null;
    for (const ring of rings) {
      const near = nearestOnRing(ring, at);
      const gap = insideRings(at, [ring]) ? -near.gap : near.gap;
      if (gap < body - 0.1 && (!deepest || gap < deepest.gap)) deepest = { point: near.point, gap };
    }
    if (!deepest) return at;
    const away = deepest.gap < 0 ? unit(subtract(deepest.point, at)) : unit(subtract(at, deepest.point));
    if (away.x === 0 && away.y === 0) return null;
    at = along(deepest.point, away, body);
  }
  return null;
}

function nearestOnRing(ring: readonly Point[], p: Point): { point: Point; gap: number } {
  let best = { point: ring[0] ?? p, gap: Infinity };
  ring.forEach((a, index) => {
    const near = nearestOnSegment(p, a, ring[(index + 1) % ring.length] ?? a);
    if (near.gap < best.gap) best = near;
  });
  return best;
}
