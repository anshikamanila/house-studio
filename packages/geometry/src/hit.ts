import type { DerivedFloor } from './floor.ts';
import { nearest } from './snap.ts';
import type { FloorShape } from './types.ts';
import { distance, dot, insideRings, nearestOnSegment, subtract, type Point } from './vec.ts';

export type Hit =
  | { kind: 'vertex' | 'opening' | 'wall'; id: string }
  | { kind: 'room'; boundary: string[] };

/** Everything under a point, in the order a click should choose it. Small things come before large ones. */
export function hitTest(floor: FloorShape, derived: DerivedFloor, point: Point, tolerance: number): Hit[] {
  const hits: Hit[] = [];
  const vertex = nearest(Object.values(floor.vertices), (each) => distance(each, point), tolerance);
  if (vertex) hits.push({ kind: 'vertex', id: vertex.id });

  for (const opening of derived.openings.values()) {
    const { wall, offset, width } = opening;
    const u = dot(subtract(point, wall.start), wall.direction);
    const { gap } = nearestOnSegment(point, wall.start, wall.end);
    if (u >= offset && u <= offset + width && gap <= Math.max(wall.thickness / 2, tolerance)) hits.push({ kind: 'opening', id: opening.id });
  }

  const wall = nearest([...derived.walls.values()], (each) => nearestOnSegment(point, each.start, each.end).gap - each.thickness / 2, tolerance / 2);
  if (wall) hits.push({ kind: 'wall', id: wall.id });
  // Where walls meet, their bodies overlap.
  for (const other of derived.walls.values()) {
    if (other !== wall && nearestOnSegment(point, other.start, other.end).gap <= other.thickness / 2) hits.push({ kind: 'wall', id: other.id });
  }

  const room = derived.rooms.findLast((each) => insideRings(point, each.tooNarrow ? [each.centreline] : each.net));
  if (room) hits.push({ kind: 'room', boundary: room.boundary });
  return hits;
}
