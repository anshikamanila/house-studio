import type { DerivedFloor } from './floor.ts';
import { nearest } from './snap.ts';
import type { FloorShape } from './types.ts';
import { distance, dot, insideRings, nearestOnSegment, subtract, type Point } from './vec.ts';

export type Hit =
  | { kind: 'vertex' | 'opening' | 'wall'; id: string }
  | { kind: 'room'; boundary: string[] };

/** What is under a point. Small things win over large ones. */
export function hitTest(floor: FloorShape, derived: DerivedFloor, point: Point, tolerance: number): Hit | null {
  const vertex = nearest(Object.values(floor.vertices), (each) => distance(each, point), tolerance);
  if (vertex) return { kind: 'vertex', id: vertex.id };

  for (const opening of derived.openings.values()) {
    const { wall, offset, width } = opening;
    const u = dot(subtract(point, wall.start), wall.direction);
    const { gap } = nearestOnSegment(point, wall.start, wall.end);
    if (u >= offset && u <= offset + width && gap <= Math.max(wall.thickness / 2, tolerance)) return { kind: 'opening', id: opening.id };
  }

  const wall = nearest([...derived.walls.values()], (each) => nearestOnSegment(point, each.start, each.end).gap - each.thickness / 2, tolerance / 2);
  if (wall) return { kind: 'wall', id: wall.id };

  const room = derived.rooms.findLast((each) => insideRings(point, each.tooNarrow ? [each.centreline] : each.net));
  return room ? { kind: 'room', boundary: room.boundary } : null;
}
