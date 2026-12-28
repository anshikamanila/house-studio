import { anticlockwise } from './cells.ts';
import { EPS_CURVE } from './tolerance.ts';
import { leftOf, type Point } from './vec.ts';

/** Polygon points are fractions of the width and height, so that the shape always fits its box. */
export type ShapeSpec = { type: 'rectangle' | 'arch' | 'ellipse' } | { type: 'polygon'; points: readonly Point[] };

/** Points on an ellipse between two angles, close enough to the curve for EPS_CURVE. */
export function arc(centre: Point, rx: number, ry: number, from: number, to: number): Point[] {
  const largest = Math.max(rx, ry, EPS_CURVE);
  const step = 2 * Math.acos(Math.max(0, 1 - EPS_CURVE / largest));
  const count = Math.max(8, Math.ceil(Math.abs(to - from) / step));
  return Array.from({ length: count + 1 }, (_, index) => {
    const angle = from + ((to - from) * index) / count;
    return { x: centre.x + rx * Math.cos(angle), y: centre.y + ry * Math.sin(angle) };
  });
}

/** The outline of an opening from its lower corner nearest the wall's start, anticlockwise seen from the right of the wall. */
export function shapeRing(shape: ShapeSpec, width: number, height: number): Point[] {
  switch (shape.type) {
    case 'rectangle': return [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
    case 'ellipse': return arc({ x: width / 2, y: height / 2 }, width / 2, height / 2, 0, 2 * Math.PI).slice(0, -1);
    case 'arch': {
      const rise = Math.min(width / 2, height);
      const spring = height - rise;
      const top = arc({ x: width / 2, y: spring }, width / 2, rise, 0, Math.PI);
      // The ends are set exactly, without the noise of cosine and sine.
      top[0] = { x: width, y: spring };
      top[top.length - 1] = { x: 0, y: spring };
      return spring > 1e-9 ? [{ x: 0, y: 0 }, { x: width, y: 0 }, ...top] : top;
    }
    case 'polygon': return anticlockwise(shape.points.map(({ x, y }) => ({ x: x * width, y: y * height })));
  }
}

export type DoorType = 'hinged' | 'double' | 'french' | 'sliding' | 'folding' | 'pivot' | 'pocket';
export interface DoorShape {
  type: DoorType;
  width: number;
  height: number;
  /** The end that leaves turn on, or slide or fold towards. */
  hinge: 'start' | 'end';
  side: 'left' | 'right';
  /** Of the wall. */
  thickness: number;
}

/** A leaf seen from above. X runs along the wall from the near edge of the opening, and Y to the left from the wall's centre. */
export interface Leaf {
  from: Point;
  to: Point;
  /** The middle of the leaf's body. */
  centre: Point;
  corners: Point[];
  /** The path of the free end, for leaves that turn. */
  swing: Point[];
}

export const LEAF_THICKNESS = 40;
export const frameOf = (width: number, height: number) => Math.min(50, width / 5, height / 5);

/** The leaves of a door, `open` from 0 to 1. The plan, 3D and the clear width all come from here. */
export function doorLeaves(door: DoorShape, open: number): Leaf[] {
  const { type, width, height, hinge, side, thickness } = door;
  const frame = frameOf(width, height);
  const clear = width - 2 * frame;
  const face = thickness / 2;
  const leaves: { from: Point; angle: number; length: number; body: 1 | -1 | 0; swing: boolean }[] = [];
  const angle = (open * Math.PI) / 2;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  switch (type) {
    case 'hinged': leaves.push({ from: { x: frame, y: face }, angle, length: clear, body: -1, swing: true }); break;
    case 'double':
    case 'french':
      leaves.push({ from: { x: frame, y: face }, angle, length: clear / 2, body: -1, swing: true });
      leaves.push({ from: { x: width - frame, y: face }, angle: Math.PI - angle, length: clear / 2, body: 1, swing: true });
      break;
    // Hangs in front of the wall and covers the whole opening.
    case 'sliding': leaves.push({ from: { x: -open * width, y: face + 30 }, angle: 0, length: width, body: 0, swing: false }); break;
    case 'folding': {
      const half = clear / 2;
      leaves.push({ from: { x: frame, y: face }, angle, length: half, body: -1, swing: false });
      leaves.push({ from: { x: frame + cos * half + sin * LEAF_THICKNESS, y: face + sin * half - cos * LEAF_THICKNESS }, angle: -angle, length: half, body: 1, swing: false });
      break;
    }
    case 'pivot': {
      const inset = Math.min(100, clear / 5);
      leaves.push({ from: { x: frame + inset - cos * inset, y: -sin * inset }, angle, length: clear, body: 0, swing: true });
      break;
    }
    case 'pocket': leaves.push({ from: { x: frame - open * clear, y: 0 }, angle: 0, length: clear, body: 0, swing: false });
  }
  const place = ({ x, y }: Point): Point => ({ x: hinge === 'end' ? width - x : x, y: side === 'right' ? -y : y });
  return leaves.map(({ from, angle: turn, length, body, swing }) => {
    const direction = { x: Math.cos(turn), y: Math.sin(turn) };
    const across = leftOf(direction);
    const at = (u: number, v: number): Point => ({ x: from.x + direction.x * u + across.x * v, y: from.y + direction.y * u + across.y * v });
    const middle = (body * LEAF_THICKNESS) / 2;
    const path = swing ? pathOf(door, turn, from, length) : [];
    return {
      from: place(from), to: place(at(length, 0)), centre: place(at(length / 2, middle)),
      corners: ([[0, -1], [length, -1], [length, 1], [0, 1]] as const).map(([u, v]) => place(at(u, middle + (v * LEAF_THICKNESS) / 2))),
      swing: path.map(place),
    };
  });
}

/** The free end's path from closed to where the leaf is now. */
function pathOf({ type, width, height }: DoorShape, angle: number, from: Point, length: number): Point[] {
  const frame = frameOf(width, height);
  const inset = type === 'pivot' ? Math.min(100, (width - 2 * frame) / 5) : 0;
  const pivot = { x: from.x + Math.cos(angle) * inset, y: from.y + Math.sin(angle) * inset };
  const closed = angle > Math.PI / 2 + 1e-9 || (type !== 'hinged' && type !== 'pivot' && from.x > width / 2) ? Math.PI : 0;
  return Array.from({ length: 17 }, (_, index) => {
    const at = angle + ((closed - angle) * index) / 16;
    return { x: pivot.x + Math.cos(at) * (length - inset), y: pivot.y + Math.sin(at) * (length - inset) };
  });
}

/** The widest way through between the frames when every leaf is fully open. */
export function clearWidth(door: DoorShape): number {
  const frame = frameOf(door.width, door.height);
  const taken = doorLeaves(door, 1)
    .map(({ corners }) => ({ from: Math.min(...corners.map((p) => p.x)), to: Math.max(...corners.map((p) => p.x)) }))
    .sort((a, b) => a.from - b.from);
  let [at, widest] = [frame, 0];
  for (const each of taken) {
    widest = Math.max(widest, Math.min(each.from, door.width - frame) - at);
    at = Math.max(at, each.to);
  }
  return Math.max(widest, door.width - frame - at, 0);
}

/** The length of the leaf that has to fit inside the wall beside a pocket door. */
export const pocketLength = (width: number, height: number) => width - 2 * frameOf(width, height);
export const MIN_POCKET_WALL = 80;
