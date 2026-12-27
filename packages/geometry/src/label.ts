import { boundsOf, insideRings, type Point } from './vec.ts';

/** Finds a point far from every edge by searching a grid and refining around the best cell. */
export function labelPoint(rings: readonly (readonly Point[])[]): Point {
  const bounds = boundsOf(rings[0] ?? []);
  if (!bounds) return { x: 0, y: 0 };
  let half = { x: (bounds.maxX - bounds.minX) / 2, y: (bounds.maxY - bounds.minY) / 2 };
  const limit = Math.min(half.x, half.y) - 1e-6; // no point can be further from the edges than this
  let centre: Point = { x: bounds.minX + half.x, y: bounds.minY + half.y };
  let best = clearance(centre, rings, -Infinity);

  for (let pass = 0; pass < 4 && best < limit; pass += 1) {
    const middle = centre;
    const steps = pass === 0 ? 6 : 2;
    for (let i = -steps; i <= steps; i += 1) {
      for (let j = -steps; j <= steps; j += 1) {
        const p = { x: middle.x + (half.x * i) / (steps + 0.5), y: middle.y + (half.y * j) / (steps + 0.5) };
        const value = clearance(p, rings, best);
        if (value > best + 1e-6) {
          best = value;
          centre = p;
        }
      }
    }
    half = { x: half.x / (steps + 0.5), y: half.y / (steps + 0.5) };
  }
  return centre;
}

/** Distance to the nearest edge, negative outside. Gives up once it is clear that `toBeat` is out of reach. */
function clearance(p: Point, rings: readonly (readonly Point[])[], toBeat: number): number {
  const inside = insideRings(p, rings);
  if (!inside && toBeat > 0) return -Infinity;
  const enough = inside && toBeat > 0 ? toBeat * toBeat : -1;
  let nearest = Infinity; // squared
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const a = ring[j];
      const b = ring[i];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      const gapX = p.x - a.x - t * dx;
      const gapY = p.y - a.y - t * dy;
      nearest = Math.min(nearest, gapX * gapX + gapY * gapY);
      if (nearest <= enough) return -Infinity;
    }
  }
  return inside ? Math.sqrt(nearest) : -Math.sqrt(nearest);
}
