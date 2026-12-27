export interface Point {
  readonly x: number;
  readonly y: number;
}

export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });
/** The point reached from `a` by going `distance` along `direction`. */
export const along = (a: Point, direction: Point, distance: number): Point => ({
  x: a.x + direction.x * distance,
  y: a.y + direction.y * distance,
});
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
export const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
export const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
/** Turns a direction a quarter turn anticlockwise. */
export const leftOf = (a: Point): Point => ({ x: -a.y, y: a.x });
export const unit = (a: Point): Point => {
  const length = Math.hypot(a.x, a.y);
  return length === 0 ? { x: 0, y: 0 } : { x: a.x / length, y: a.y / length };
};
export const polar = (from: Point, angle: number, length: number): Point => ({
  x: from.x + Math.cos(angle) * length,
  y: from.y + Math.sin(angle) * length,
});

/** Where the infinite lines p + t·u and q + s·v meet, or null if they are parallel. */
export function meetLines(p: Point, u: Point, q: Point, v: Point): Point | null {
  const denominator = cross(u, v);
  if (Math.abs(denominator) < 1e-12) return null;
  return along(p, u, cross(subtract(q, p), v) / denominator);
}

/** The nearest point on segment ab, and its distance from a. */
export function nearestOnSegment(p: Point, a: Point, b: Point): { point: Point; from: number; gap: number } {
  const length = distance(a, b);
  const direction = unit(subtract(b, a));
  const from = Math.min(length, Math.max(0, dot(subtract(p, a), direction)));
  const point = along(a, direction, from);
  return { point, from, gap: distance(p, point) };
}

/** True if the interiors of segments ab and cd cross at one point. */
export function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const ab = subtract(b, a);
  const cd = subtract(d, c);
  const s1 = cross(ab, subtract(c, a));
  const s2 = cross(ab, subtract(d, a));
  const s3 = cross(cd, subtract(a, c));
  const s4 = cross(cd, subtract(b, c));
  return s1 * s2 < 0 && s3 * s4 < 0;
}

/** Positive for an anticlockwise ring. */
export function signedArea(ring: readonly Point[]): number {
  const origin = ring[0];
  if (!origin) return 0;
  let twice = 0;
  ring.forEach((point, index) => {
    // Measured from the first point, which keeps precision far from the origin.
    twice += cross(subtract(point, origin), subtract(ring[(index + 1) % ring.length] ?? origin, origin));
  });
  return twice / 2;
}

export function ringLength(ring: readonly Point[]): number {
  return ring.reduce((sum, point, index) => sum + distance(point, ring[(index + 1) % ring.length] ?? point), 0);
}

/** Even-odd test over all rings, so holes count as outside. */
export function insideRings(p: Point, rings: readonly (readonly Point[])[]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const a = ring[i];
      const b = ring[j];
      if (a && b && a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
  }
  return inside;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function boundsOf(points: Iterable<Point>): Bounds | null {
  let bounds: Bounds | null = null;
  for (const { x, y } of points) {
    bounds = bounds
      ? { minX: Math.min(bounds.minX, x), minY: Math.min(bounds.minY, y), maxX: Math.max(bounds.maxX, x), maxY: Math.max(bounds.maxY, y) }
      : { minX: x, minY: y, maxX: x, maxY: y };
  }
  return bounds;
}
