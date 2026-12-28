import earcut from 'earcut';
import { signedArea, type Point } from './vec.ts';

/** Cuts an outline with holes into triangles that run anticlockwise. The first ring is the outer one. */
export function triangulate(rings: readonly (readonly Point[])[]): Point[][] {
  const points = rings.flat();
  const holes: number[] = [];
  let count = 0;
  for (const ring of rings.slice(0, -1)) holes.push((count += ring.length));
  const indices = earcut(points.flatMap(({ x, y }) => [x, y]), holes);
  const triangles: Point[][] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const triangle = [0, 1, 2].flatMap((k) => points[indices[i + k] ?? -1] ?? []);
    const area = signedArea(triangle);
    if (triangle.length === 3 && area !== 0) triangles.push(area > 0 ? triangle : triangle.reverse());
  }
  return triangles;
}

/** Keeps the part of a ring where `side` is not negative. */
export function clip(ring: readonly Point[], side: (p: Point) => number): Point[] {
  const kept: Point[] = [];
  ring.forEach((a, index) => {
    const b = ring[(index + 1) % ring.length] ?? a;
    const [from, to] = [side(a), side(b)];
    if (from >= 0) kept.push(a);
    if ((from > 0 && to < 0) || (from < 0 && to > 0)) {
      const t = from / (from - to);
      kept.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  });
  return kept;
}

export const clipToBox = (ring: readonly Point[], minX: number, minY: number, maxX: number, maxY: number): Point[] =>
  clip(clip(clip(clip(ring, (p) => p.x - minX), (p) => maxX - p.x), (p) => p.y - minY), (p) => maxY - p.y);

/** The part of a ring between two distances along a direction from a point. */
export const sliceAlong = (ring: readonly Point[], origin: Point, direction: Point, from: number, to: number): Point[] => {
  const u = (p: Point) => (p.x - origin.x) * direction.x + (p.y - origin.y) * direction.y;
  return clip(clip(ring, (p) => u(p) - from), (p) => to - u(p));
};
