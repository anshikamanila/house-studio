import { MAX_COORDINATE } from './tolerance.ts';
import { add, along, cross, distance, dot, leftOf, meetLines, nearestOnSegment, segmentsCross, subtract, unit, type Bounds, type Point } from './vec.ts';

/** One side of an outline: its length, and the inside angle in degrees at its far end. */
export interface Leg {
  length: number;
  angle: number;
}

/**
 * Walks round an outline, starting along +X. `gap` is how far the last side ends from the start.
 * If the last length is null, that side runs straight back to the start.
 */
export function outlineFromLegs(legs: readonly (Leg | { length: null })[]): { points: Point[]; end: Point; gap: number } {
  const start = { x: 0, y: 0 };
  const points: Point[] = [start];
  let at: Point = start;
  let heading = 0;
  legs.forEach((leg, index) => {
    if (leg.length === null) {
      at = start;
      return;
    }
    const direction = cardinal(heading);
    at = along(at, direction, leg.length);
    heading = (((heading + 180 - leg.angle) % 360) + 360) % 360;
    if (index < legs.length - 1) points.push(at);
  });
  return { points, end: at, gap: distance(at, start) };
}

/** Exact for right angles, where cosine and sine leave rounding noise. */
function cardinal(degrees: number): Point {
  const exact = ({ 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] } as Record<number, [number, number]>)[degrees];
  const angle = (degrees * Math.PI) / 180;
  return exact ? { x: exact[0], y: exact[1] } : { x: Math.cos(angle), y: Math.sin(angle) };
}

/** Moves every side of an anticlockwise outline outwards. Returns null if two sides in a row are parallel but not in line. */
export function offsetOutline(ring: readonly Point[], outwards: number): Point[] | null {
  const result: Point[] = [];
  for (let i = 0; i < ring.length; i += 1) {
    const [before, at, after] = [ring[(i + ring.length - 1) % ring.length], ring[i], ring[(i + 1) % ring.length]];
    if (!before || !at || !after) return null;
    const [into, out] = [unit(subtract(at, before)), unit(subtract(after, at))];
    const shift = (direction: Point) => along(at, leftOf(direction), -outwards);
    const corner = Math.abs(cross(into, out)) < 1e-9 ? (dot(into, out) > 0 ? shift(into) : null) : meetLines(shift(into), into, shift(out), out);
    if (!corner || Math.max(Math.abs(corner.x), Math.abs(corner.y)) > 2 * MAX_COORDINATE) return null;
    result.push(corner);
  }
  return result;
}

const sidesOf = (ring: readonly Point[]) => ring.map((a, index) => [a, ring[(index + 1) % ring.length] ?? a] as const);

/** The shortest distance between two outlines, with the points it runs between. Zero if their edges cross. */
export function gapBetween(a: readonly Point[], b: readonly Point[]): { gap: number; from: Point; to: Point } | null {
  let best: { gap: number; from: Point; to: Point } | null = null;
  const consider = (from: Point, to: Point) => {
    const gap = distance(from, to);
    if (!best || gap < best.gap) best = { gap, from, to };
  };
  for (const [p, q] of sidesOf(a)) {
    for (const [r, s] of sidesOf(b)) {
      if (segmentsCross(p, q, r, s)) return { gap: 0, from: p, to: p };
      consider(p, nearestOnSegment(p, r, s).point);
      consider(nearestOnSegment(r, p, q).point, r);
    }
  }
  return best;
}

export function boxTouches(box: Bounds, ring: readonly Point[]): boolean {
  const inBox = ({ x, y }: Point) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
  if (ring.some(inBox)) return true;
  const corners = [{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY }, { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }];
  const sides = sidesOf(corners);
  return sidesOf(ring).some(([p, q]) => sides.some(([r, s]) => segmentsCross(p, q, r, s)));
}

export const boxHolds = (box: Bounds, ring: readonly Point[]) =>
  ring.every(({ x, y }) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY);

export const centreOf = (box: Bounds): Point => ({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 });

/** Turns a point around another. */
export function turn(point: Point, angle: number, about: Point): Point {
  const { x, y } = subtract(point, about);
  return add(about, { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) });
}
