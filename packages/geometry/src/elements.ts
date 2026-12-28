import { arc } from './openings.ts';
import { turn } from './shape.ts';
import { along, leftOf, scale, signedArea, subtract, unit, type Point } from './vec.ts';

/** Part of a plan at one height above the floor level. */
export interface Tread { ring: Point[]; level: number }

export interface StairShape {
  /** The middle of the bottom step's front edge. */
  at: Point;
  /** Degrees anticlockwise from +X, the way up. */
  rotation: number;
  width: number;
  risers: number;
  going: number;
  rise: number;
  turn: 'none' | 'left' | 'right';
  /** Steps before the landing. */
  after: number;
}
export interface DerivedStair {
  treads: Tread[];
  /** Convex parts that together make the outline. */
  parts: Point[][];
  outline: Point[];
  /** The way up, through the middle. */
  line: Point[];
  riser: number;
  /** Along the way up, from the front edge of the first step to the last riser. */
  length: number;
}

const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

export function deriveStair({ at, rotation, width, risers, going, rise, turn: way, after }: StairShape): DerivedStair {
  const riser = rise / risers;
  const half = width / 2;
  const local: Tread[] = [];
  let parts: Point[][];
  let outline: Point[];
  let line: Point[];
  let length: number;
  if (way === 'none') {
    length = (risers - 1) * going;
    for (let i = 0; i < risers - 1; i += 1) local.push({ ring: box(i * going, -half, (i + 1) * going, half), level: (i + 1) * riser });
    outline = box(0, -half, length, half);
    parts = [outline];
    line = [{ x: 0, y: 0 }, { x: length, y: 0 }];
  } else {
    const [first, second] = [after * going, (risers - 2 - after) * going];
    length = first + width + second;
    for (let i = 0; i < after; i += 1) local.push({ ring: box(i * going, -half, (i + 1) * going, half), level: (i + 1) * riser });
    const landing = box(first, -half, first + width, half);
    local.push({ ring: landing, level: (after + 1) * riser });
    for (let i = 0; i < risers - 2 - after; i += 1) local.push({ ring: box(first, half + i * going, first + width, half + (i + 1) * going), level: (after + 2 + i) * riser });
    parts = [box(0, -half, first, half), landing, box(first, half, first + width, half + second)];
    outline = [{ x: 0, y: -half }, { x: first + width, y: -half }, { x: first + width, y: half + second }, { x: first, y: half + second }, { x: first, y: half }, { x: 0, y: half }];
    line = [{ x: 0, y: 0 }, { x: first + half, y: 0 }, { x: first + half, y: half + second }];
  }
  const angle = (rotation * Math.PI) / 180;
  const place = (ring: Point[]) => {
    const placed = ring.map(({ x, y }) => turn({ x: at.x + x, y: at.y + (way === 'right' ? -y : y) }, angle, at));
    return way === 'right' ? placed.reverse() : placed;
  };
  const placedLine = place(line);
  return {
    treads: local.map(({ ring, level }) => ({ ring: place(ring), level })), parts: parts.map(place), outline: place(outline),
    line: way === 'right' ? placedLine.reverse() : placedLine, riser, length,
  };
}

export interface StepsShape { side: number; risers: number; going: number; width: number | null }

/** Steps up to a raised area, outside it, or down into a sunken one, inside it. The outline runs anticlockwise. */
export function platformSteps(outline: readonly Point[], height: number, { side, risers, going, width }: StepsShape): Tread[] {
  const [a, b] = [outline[side], outline[(side + 1) % outline.length]];
  if (!a || !b) return [];
  const direction = unit(subtract(b, a));
  const full = Math.hypot(b.x - a.x, b.y - a.y);
  const own = Math.min(width ?? full, full);
  const inwards = leftOf(direction);
  const start = along(a, direction, (full - own) / 2);
  const treads: Tread[] = [];
  for (let i = 1; i < risers; i += 1) {
    // Counted from the edge of the area.
    const [near, far] = [(i - 1) * going, i * going];
    const out = height > 0 ? scale(inwards, -1) : inwards;
    const ring = [along(start, out, near), along(along(start, direction, own), out, near), along(along(start, direction, own), out, far), along(start, out, far)];
    treads.push({ ring: signedArea(ring) < 0 ? ring.reverse() : ring, level: height > 0 ? (height * (risers - i)) / risers : (height * i) / risers });
  }
  return treads;
}

export type SectionShape = { type: 'rectangle'; width: number; depth: number } | { type: 'round'; diameter: number };

export function columnRing({ at, rotation, section }: { at: Point; rotation: number; section: SectionShape }): Point[] {
  if (section.type === 'round') return arc(at, section.diameter / 2, section.diameter / 2, 0, 2 * Math.PI).slice(0, -1);
  const { width, depth } = section;
  return box(at.x - width / 2, at.y - depth / 2, at.x + width / 2, at.y + depth / 2).map((p) => turn(p, (rotation * Math.PI) / 180, at));
}

export function beamRing({ from, to, width }: { from: Point; to: Point; width: number }): Point[] {
  const side = scale(leftOf(unit(subtract(to, from))), width / 2);
  return [subtract(from, side), subtract(to, side), { x: to.x + side.x, y: to.y + side.y }, { x: from.x + side.x, y: from.y + side.y }];
}
