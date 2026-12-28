import { along, boundsOf, deriveFloor, leftOf, offsetOutline, outlineFromLegs, type Leg, type Point } from '@house/geometry';
import type { Floor, WallId } from '@house/model';

export interface Segment { from: Point; to: Point }
export type Place =
  | { at: 'beside' }
  /** The bottom left inside corner. */
  | { at: 'point'; x: number; y: number }
  | { at: 'wall'; wallId: WallId };

const GAP = 1000;
const closed = (ring: readonly Point[]): Segment[] => ring.map((from, index) => ({ from, to: ring[(index + 1) % ring.length] ?? from }));

/** Walls whose inside faces enclose exactly `width` by `depth`. */
export function rectangleWalls(floor: Floor, size: { width: number; depth: number }, thickness: number, place: Place): Segment[] | string {
  if (place.at === 'wall') return againstWall(floor, place.wallId, size, thickness);
  const ring = [{ x: 0, y: 0 }, { x: size.width, y: 0 }, { x: size.width, y: size.depth }, { x: 0, y: size.depth }];
  return outlineWalls(floor, ring, 'inside', thickness, place);
}

/** The host wall becomes one side of the room, which starts at its first free corner. */
function againstWall(floor: Floor, wallId: WallId, { width, depth }: { width: number; depth: number }, thickness: number): Segment[] | string {
  const wall = deriveFloor(floor).walls.get(wallId);
  if (!wall) return 'That wall no longer exists.';
  if (wall.leftRoom && wall.rightRoom) return 'This wall already has a room on both sides.';
  const out = wall.leftRoom ? leftOf(leftOf(leftOf(wall.direction))) : leftOf(wall.direction);
  const far = along(wall.start, wall.direction, width + thickness);
  const rise = wall.thickness / 2 + depth + thickness / 2;
  return closed([wall.start, far, along(far, out, rise), along(wall.start, out, rise)]);
}

/** `measured` says whether the outline gives the inside faces or the middle of the walls. */
export function outlineWalls(floor: Floor, ring: readonly Point[], measured: 'inside' | 'centre', thickness: number, place: Exclude<Place, { at: 'wall' }>): Segment[] | string {
  const centre = measured === 'inside' ? offsetOutline(ring, thickness / 2) : ring;
  const inside = measured === 'inside' ? ring : offsetOutline(ring, -thickness / 2);
  const [box, clear] = [boundsOf(centre ?? []), boundsOf(inside ?? [])];
  if (!centre || !box || !clear) return 'These walls fold back on themselves. Check the angles.';
  let by = { x: 0, y: 0 };
  if (place.at === 'point') by = { x: place.x - clear.minX, y: place.y - clear.minY };
  else {
    const drawn = boundsOf([...deriveFloor(floor).walls.values()].flatMap((wall) => wall.outline));
    if (drawn) by = { x: drawn.maxX + GAP + thickness / 2 - box.minX, y: drawn.minY + thickness / 2 - box.minY };
  }
  return closed(centre.map(({ x, y }) => ({ x: x + by.x, y: y + by.y })));
}

/** Checks a list of side lengths and inside angles, and says what is wrong in words. */
export function checkLegs(legs: readonly (Leg | { length: null })[], tolerance: number): { points: Point[]; /** Where the last wall stops. */ end: Point; gap: number; problem: string | null } {
  const { points, end, gap } = outlineFromLegs(legs);
  const twice = points.reduce((sum, p, index) => {
    const q = points[(index + 1) % points.length] ?? p;
    return sum + p.x * q.y - q.x * p.y;
  }, 0);
  if (legs.length < 3) return { points, end, gap, problem: 'Add at least three walls.' };
  if (gap > tolerance) return { points, end, gap, problem: 'open' };
  return { points, end, gap, problem: twice <= 0 ? 'These angles turn the wrong way. Give the angle on the inside of the room.' : null };
}
