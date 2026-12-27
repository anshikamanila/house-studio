import type { DerivedWall } from './structure.ts';
import type { VertexShape } from './types.ts';
import { distance, dot, nearestOnSegment, polar, subtract, unit, type Point } from './vec.ts';

export type SnapKind = 'vertex' | 'wall' | 'alignment' | 'angle' | 'grid';
export type SnapToggles = Readonly<Record<SnapKind, boolean>>;

export interface SnapInput {
  point: Point;
  /** How close counts as near, in millimetres. */
  tolerance: number;
  vertices: Iterable<VertexShape>;
  walls: Iterable<DerivedWall>;
  gridSpacing: number;
  enabled: SnapToggles;
  /** Where the current wall starts, if one is being drawn. */
  from?: Point | undefined;
}

export interface SnapResult {
  point: Point;
  kind: SnapKind | null;
  /** Points that the result lines up with, for drawing guides. */
  guides: Point[];
}

const ANGLE_STEP = Math.PI / 12;

/** Tries each kind in order of priority: vertex, wall, alignment, angle, grid. */
export function snap(input: SnapInput): SnapResult {
  const { point, tolerance, enabled, from, gridSpacing } = input;
  const vertices = [...input.vertices];

  if (enabled.vertex) {
    const found = nearest(vertices, (vertex) => distance(vertex, point), tolerance);
    if (found) return { point: { x: found.x, y: found.y }, kind: 'vertex', guides: [] };
  }
  if (enabled.wall) {
    const found = nearest([...input.walls], (wall) => nearestOnSegment(point, wall.start, wall.end).gap, tolerance);
    if (found) {
      const on = nearestOnSegment(point, found.start, found.end).point;
      // Prefer meeting the wall squarely.
      const square = from && nearestOnSegment(from, found.start, found.end).point;
      return { point: square && distance(square, on) <= tolerance ? square : on, kind: 'wall', guides: [] };
    }
  }

  const toGrid = (value: number) => (enabled.grid ? Math.round(value / gridSpacing) * gridSpacing : value);
  if (enabled.alignment) {
    const references: Point[] = from ? [from, ...vertices] : vertices;
    const x = nearest(references, (reference) => Math.abs(reference.x - point.x), tolerance);
    const y = nearest(references, (reference) => Math.abs(reference.y - point.y), tolerance);
    if (x || y) {
      return {
        point: { x: x ? x.x : toGrid(point.x), y: y ? y.y : toGrid(point.y) },
        kind: 'alignment',
        guides: [x, y].filter((guide) => guide !== undefined).map((guide) => ({ x: guide.x, y: guide.y })),
      };
    }
  }
  if (enabled.angle && from) {
    const offset = subtract(point, from);
    const angle = Math.round(Math.atan2(offset.y, offset.x) / ANGLE_STEP) * ANGLE_STEP;
    const direction = unit(subtract(polar(from, angle, 1), from));
    const onRay = polar(from, angle, dot(offset, direction));
    if (distance(onRay, point) <= tolerance) return { point: onRay, kind: 'angle', guides: [from] };
  }
  if (enabled.grid) return { point: { x: toGrid(point.x), y: toGrid(point.y) }, kind: 'grid', guides: [] };
  return { point, kind: null, guides: [] };
}

/** The item with the smallest measure within the limit. The first wins a tie. */
export function nearest<T>(items: readonly T[], measure: (item: T) => number, limit: number): T | undefined {
  let best: T | undefined;
  let bestValue = limit;
  for (const item of items) {
    const value = measure(item);
    if (value < bestValue || (best === undefined && value === bestValue)) {
      best = item;
      bestValue = value;
    }
  }
  return best;
}
