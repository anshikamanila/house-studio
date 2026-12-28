import { EPS_LENGTH } from './tolerance.ts';
import { clip, clipToBox, triangulate } from './triangles.ts';
import { boundsOf, cross, distance, leftOf, ringLength, segmentsCross, signedArea, subtract, unit, type Point } from './vec.ts';

/** Areas are handled as lists of convex parts, or cells, whose corners run anticlockwise. */
export type Cells = Point[][];
const TINY = 1e-6; // square millimetres

export const cellsArea = (cells: readonly (readonly Point[])[]) => cells.reduce((sum, cell) => sum + signedArea(cell), 0);
const solid = (cell: readonly Point[]) => cell.length > 2 && signedArea(cell) > TINY;

/**
 * The same area in parts that meet corner to corner. Where a corner lies in the middle of another part's side, rounding would
 * otherwise leave a hairline crack that light shines through.
 */
export function joinedCells(cells: readonly (readonly Point[])[]): Cells {
  const corners = cells.flat();
  return cells.flatMap((cell) => {
    const ring = cell.flatMap((a, index) => {
      const b = cell[(index + 1) % cell.length] ?? a;
      const length = distance(a, b);
      const along = unit(subtract(b, a));
      const between = corners.flatMap((p) => {
        const from = subtract(p, a);
        const at = from.x * along.x + from.y * along.y;
        return at > EPS_LENGTH && at < length - EPS_LENGTH && Math.abs(cross(along, from)) <= EPS_LENGTH ? [{ p, at }] : [];
      }).sort((p, q) => p.at - q.at);
      return [a, ...between.filter(({ at }, i) => at - (between[i - 1]?.at ?? -1) > EPS_LENGTH).map(({ p }) => p)];
    });
    if (ring.length === cell.length) return [[...cell]];
    // Fanned from the middle, so that every point on a side is a corner of a triangle.
    const middle = { x: cell.reduce((sum, p) => sum + p.x, 0) / cell.length, y: cell.reduce((sum, p) => sum + p.y, 0) / cell.length };
    return ring.map((a, index) => [middle, a, ring[(index + 1) % ring.length] ?? a]);
  });
}

/** Removes a convex anticlockwise shape from an area. */
export function cutAway(cells: readonly (readonly Point[])[], shape: readonly Point[]): Cells {
  const kept: Cells = [];
  for (const cell of cells) {
    const outside: Cells = [];
    let rest: Point[] = [...cell];
    shape.forEach((a, index) => {
      const along = subtract(shape[(index + 1) % shape.length] ?? a, a);
      const side = (p: Point) => cross(along, subtract(p, a));
      const beyond = clip(rest, (p) => -side(p));
      if (solid(beyond)) outside.push(beyond);
      rest = clip(rest, side);
    });
    // A cell that the shape does not reach stays whole.
    if (solid(rest)) kept.push(...outside);
    else kept.push([...cell]);
  }
  return kept;
}

/** The part of an area inside a convex anticlockwise shape. */
export function keepWithin(cells: readonly (readonly Point[])[], shape: readonly Point[]): Cells {
  return cells.flatMap((cell) => {
    let rest: Point[] = [...cell];
    shape.forEach((a, index) => {
      const along = subtract(shape[(index + 1) % shape.length] ?? a, a);
      rest = clip(rest, (p) => cross(along, subtract(p, a)));
    });
    return solid(rest) ? [rest] : [];
  });
}

/** True if two areas share more than a sliver as thin as the length tolerance. Each area is an outline followed by its holes. */
export function areasOverlap(a: readonly (readonly Point[])[], b: readonly (readonly Point[])[]): boolean {
  const boxes = [boundsOf(a.flat()), boundsOf(b.flat())] as const;
  const [p, q] = boxes;
  if (!p || !q || p.minX > q.maxX || q.minX > p.maxX || p.minY > q.maxY || q.minY > p.maxY) return false;
  const inB = triangulate(b);
  let shared = 0;
  for (const cell of triangulate(a)) shared += cellsArea(inB.flatMap((other) => keepWithin([cell], other)));
  return shared > EPS_LENGTH * Math.min(ringLength(a[0] ?? []), ringLength(b[0] ?? []));
}

/** An outline that encloses an area once, without crossing or touching itself. */
export function isSimple(ring: readonly Point[]): boolean {
  if (ring.length < 3 || Math.abs(signedArea(ring)) <= EPS_LENGTH) return false;
  const sides = ring.map((a, index) => [a, ring[(index + 1) % ring.length] ?? a] as const);
  return sides.every(([a, b], i) => distance(a, b) > TINY && sides.every(([c, d], j) => j <= i || !segmentsCross(a, b, c, d)))
    && ring.every((p, i) => ring.every((q, j) => j <= i || distance(p, q) > TINY));
}

export const anticlockwise = (ring: readonly Point[]): Point[] => (signedArea(ring) < 0 ? [...ring].reverse() : [...ring]);

interface Edge { x0: number; x1: number; at: (x: number) => number }
/** Upright strips between neighbouring corners, with the heights at which the outline crosses each. */
function strips(ring: readonly Point[], more: readonly number[]) {
  const edges = ring.flatMap((a, index): Edge[] => {
    const b = ring[(index + 1) % ring.length] ?? a;
    if (Math.abs(a.x - b.x) < 1e-9) return [];
    return [{ x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), at: (x) => (x === a.x ? a.y : x === b.x ? b.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)) }];
  });
  const xs = [...ring.map((p) => p.x), ...more].sort((a, b) => a - b).filter((x, index, all) => index === 0 || x - (all[index - 1] ?? x) > 1e-9);
  return xs.slice(1).map((x1, index) => {
    const x0 = xs[index] ?? x1;
    const middle = (x0 + x1) / 2;
    return { x0, x1, crossings: edges.filter((edge) => edge.x0 < middle && edge.x1 > middle).sort((a, b) => a.at(middle) - b.at(middle)) };
  });
}
const between = (x0: number, x1: number, low: (x: number) => number, high: (x: number) => number): Point[] =>
  [{ x: x0, y: low(x0) }, { x: x1, y: low(x1) }, { x: x1, y: high(x1) }, { x: x0, y: high(x0) }]
    .filter((p, index, all) => distance(p, all[(index + 3) % 4] ?? p) > 1e-9);

/** Divides any simple outline into convex parts. */
export function insideCells(ring: readonly Point[]): Cells {
  return strips(ring, []).flatMap(({ x0, x1, crossings }) => crossings.flatMap((low, index) => {
    const high = crossings[index + 1];
    const cell = index % 2 === 0 && high ? between(x0, x1, low.at, high.at) : [];
    return solid(cell) ? [cell] : [];
  }));
}

/** What an outline leaves of the box around it. */
export function outsideCells(ring: readonly Point[], box: { minX: number; maxX: number; minY: number; maxY: number }): Cells {
  return strips(ring, [box.minX, box.maxX]).flatMap(({ x0, x1, crossings }) => {
    const levels = [() => box.minY, ...crossings.map((edge) => edge.at), () => box.maxY];
    return levels.flatMap((low, index) => {
      const high = levels[index + 1];
      const cell = index % 2 === 0 && high ? clipToBox(between(x0, x1, low, high), box.minX, box.minY, box.maxX, box.maxY) : [];
      return solid(cell) ? [cell] : [];
    });
  });
}

/** A point inside an outline: the middle of its largest triangle. */
export function insidePoint(ring: readonly Point[]): Point {
  let [best, largest] = [ring[0] ?? { x: 0, y: 0 }, 0];
  for (const triangle of triangulate([ring])) {
    const area = signedArea(triangle);
    if (area <= largest) continue;
    largest = area;
    best = { x: triangle.reduce((sum, p) => sum + p.x, 0) / 3, y: triangle.reduce((sum, p) => sum + p.y, 0) / 3 };
  }
  return best;
}

export interface Span { from: number; to: number }
/** Where an outline is open at one height, from left to right. */
export function chords(ring: readonly Point[], y: number): Span[] {
  const xs = ring.flatMap((a, index) => {
    const b = ring[(index + 1) % ring.length] ?? a;
    return (a.y > y) === (b.y > y) ? [] : [a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)];
  }).sort((a, b) => a - b);
  return xs.flatMap((from, index) => (index % 2 === 0 ? [{ from, to: xs[index + 1] ?? from }] : []));
}
/** The widest stretch that is open at every one of these heights. */
export function openAt(ring: readonly Point[], heights: readonly number[]): Span | null {
  let spans: Span[] | null = null;
  for (const y of heights) {
    const here = chords(ring, y);
    spans = spans === null ? here : spans.flatMap((a) => here.map((b) => ({ from: Math.max(a.from, b.from), to: Math.min(a.to, b.to) }))).filter((span) => span.to > span.from);
  }
  return (spans ?? []).reduce<Span | null>((best, span) => (!best || span.to - span.from > best.to - best.from ? span : best), null);
}

/** An anticlockwise outline drawn in by a distance, or null if nothing would be left. */
export function inset(ring: readonly Point[], by: number): Point[] | null {
  const result = ring.map((p, index): Point => {
    const [before, after] = [ring[(index + ring.length - 1) % ring.length] ?? p, ring[(index + 1) % ring.length] ?? p];
    const [a, b] = [leftOf(unit(subtract(p, before))), leftOf(unit(subtract(after, p)))];
    const k = by / Math.max(0.1, 1 + a.x * b.x + a.y * b.y);
    return { x: p.x + (a.x + b.x) * k, y: p.y + (a.y + b.y) * k };
  });
  // Every side must still run the way it did.
  const sound = result.every((p, index) => {
    const [next, a, b] = [result[(index + 1) % ring.length] ?? p, ring[index] ?? p, ring[(index + 1) % ring.length] ?? p];
    return (next.x - p.x) * (b.x - a.x) + (next.y - p.y) * (b.y - a.y) > 0;
  });
  return sound && signedArea(result) > 0 ? result : null;
}
