import { add, deriveFloor, leftOf, midpoint, scale, subtract, unit, type DerivedOpening, type Point } from '@house/geometry';
import type { Floor, OpeningId } from '@house/model';
import { lift, type Vec3 } from './mesh.ts';

/** A box standing on the plan. Size is along, up and across; `angle` turns it anticlockwise seen from above. */
export interface Part {
  role: 'frame' | 'leaf' | 'glass' | 'metal';
  centre: Vec3;
  size: Vec3;
  angle: number;
}

const FRAME = 50;
const LEAF = 40;
const OPEN_ANGLE = (80 * Math.PI) / 180;

/** The frame, leaf and glass of a door or window. These are plain standard shapes, not a product. */
export function openingParts(floor: Floor, opening: DerivedOpening, options: { open: boolean; cut?: number }): Part[] {
  const stored = floor.openings[opening.id as OpeningId];
  if (!stored) return [];
  const { sill, height, width } = stored;
  const { wall, leftNear, leftFar, rightNear, rightFar } = opening;
  const [near, far] = [midpoint(leftNear, rightNear), midpoint(leftFar, rightFar)];
  const along = wall.direction;
  const angle = Math.atan2(along.y, along.x);
  const cut = options.cut ?? Infinity;
  const frame = Math.min(FRAME, width / 5, height / 5);
  const parts: Part[] = [];
  /** A box from `from` to `to` along the wall and between two heights. */
  const box = (role: Part['role'], from: number, to: number, bottom: number, top: number, depth: number) => {
    const end = Math.min(top, cut);
    if (end - bottom < 1 || to - from < 1) return;
    const middle = add(near, scale(along, (from + to) / 2));
    parts.push({ role, centre: lift(middle, (bottom + end) / 2), size: [to - from, end - bottom, depth], angle });
  };
  const top = sill + height;
  const depth = stored.kind === 'door' ? wall.thickness + 20 : Math.min(80, wall.thickness);
  box('frame', 0, frame, sill, top, depth);
  box('frame', width - frame, width, sill, top, depth);
  box('frame', frame, width - frame, top - frame, top, depth);
  if (stored.kind === 'window') {
    box('frame', frame, width - frame, sill, sill + frame, depth);
    const panes = Math.max(1, Math.ceil(width / 1200));
    const step = (width - 2 * frame) / panes;
    for (let i = 1; i < panes; i += 1) box('frame', frame + i * step - frame / 2, frame + i * step + frame / 2, sill + frame, top - frame, depth);
    box('glass', frame, width - frame, sill + frame, top - frame, 8);
    return parts;
  }

  const side = scale(leftOf(along), stored.swingSide === 'left' ? 1 : -1);
  const outer = (at: Point) => add(at, scale(side, wall.thickness / 2 - LEAF / 2));
  const [hingeEnd, latchEnd] = stored.hinge === 'start' ? [near, far] : [far, near];
  const closed = unit(subtract(latchEnd, hingeEnd));
  const hinge = add(outer(hingeEnd), scale(closed, frame));
  const turn = options.open ? OPEN_ANGLE : 0;
  const direction = add(scale(closed, Math.cos(turn)), scale(side, Math.sin(turn)));
  const leafWidth = width - 2 * frame;
  const [bottom, leafTop] = [sill + 5, Math.min(top - frame, cut)];
  if (leafTop - bottom < 1 || leafWidth < 1) return parts;
  const leafAngle = Math.atan2(direction.y, direction.x);
  parts.push({ role: 'leaf', centre: lift(add(hinge, scale(direction, leafWidth / 2)), (bottom + leafTop) / 2), size: [leafWidth, leafTop - bottom, LEAF], angle: leafAngle });
  const handleAt = sill + Math.min(1000, height / 2);
  if (handleAt < leafTop) {
    parts.push({ role: 'metal', centre: lift(add(hinge, scale(direction, leafWidth - Math.min(110, leafWidth / 3))), handleAt), size: [120, 18, LEAF + 90], angle: leafAngle });
  }
  return parts;
}

/** The floor inside a doorway, which belongs to no room. */
export function thresholds(floor: Floor): Point[][] {
  return [...deriveFloor(floor).openings.values()]
    .filter((opening) => floor.openings[opening.id as OpeningId]?.sill === 0)
    .map(({ rightNear, rightFar, leftFar, leftNear }) => [rightNear, rightFar, leftFar, leftNear]);
}
