import { EPS_LENGTH, MIN_WALL_ANGLE } from './tolerance.ts';
import type { WallGraph } from './types.ts';
import { dot, nearestOnSegment, segmentsCross, subtract, unit, type Point } from './vec.ts';

export interface WallConflict {
  kind: 'touching' | 'angle';
  walls: [string, string];
}

/** Finds the first pair of walls that cross, overlap or touch without sharing a vertex, or meet too sharply. */
export function findWallConflict(graph: WallGraph): WallConflict | null {
  const segments = Object.values(graph.walls)
    .flatMap((wall) => {
      const a = graph.vertices[wall.startId];
      const b = graph.vertices[wall.endId];
      if (!a || !b) return [];
      return [{
        wall, a, b,
        minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x) + EPS_LENGTH,
        minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y) + EPS_LENGTH,
      }];
    })
    .sort((s, t) => s.minX - t.minX);

  for (let i = 0; i < segments.length; i += 1) {
    const s = segments[i];
    for (let j = i + 1; s && j < segments.length; j += 1) {
      const t = segments[j];
      if (!t || t.minX > s.maxX) break;
      if (t.minY > s.maxY || s.minY > t.maxY) continue;
      const walls: [string, string] = [s.wall.id, t.wall.id];
      const common = [s.a, s.b].find((v) => v.id === t.a.id || v.id === t.b.id);
      if (common) {
        const away = (v: Point & { id: string }, w: Point & { id: string }) => unit(subtract(v.id === common.id ? w : v, common));
        if (dot(away(s.a, s.b), away(t.a, t.b)) > Math.cos(MIN_WALL_ANGLE - 1e-6)) return { kind: 'angle', walls };
      } else if (segmentsCross(s.a, s.b, t.a, t.b) || gap(s.a, s.b, t.a, t.b) < EPS_LENGTH) {
        return { kind: 'touching', walls };
      }
    }
  }
  return null;
}

const gap = (a: Point, b: Point, c: Point, d: Point) =>
  Math.min(nearestOnSegment(a, c, d).gap, nearestOnSegment(b, c, d).gap, nearestOnSegment(c, a, b).gap, nearestOnSegment(d, a, b).gap);
