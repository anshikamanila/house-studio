import type { Point } from '@house/geometry';
import { extentOf } from './build.ts';
import type { Build, Solid } from './solids.ts';

/** A face of a small picture. `shade` runs from 0 for dark to 1 for the part's own colour. */
export interface PictureFace { part: string; points: Point[]; shade: number }

const TURN = Math.PI / 6;
const TILT = Math.PI / 7;
const [CT, ST, CE, SE] = [Math.cos(TURN), Math.sin(TURN), Math.cos(TILT), Math.sin(TILT)];
/** Seen from the front, a little from the right and from above. Y runs down, as on a screen. */
const project = (x: number, y: number, z: number): Point => ({ x: x * CT + y * ST, y: -(z * CE + (y * CT - x * ST) * SE) });

/** A small picture of an item, worked out from its real parts. Faces are in the order they have to be painted. */
export function pictureOf(build: Build): PictureFace[] {
  const boxes = build.pieces.map(({ solid }) => extentOf(solid));
  const close = 0.5;
  /** Whether piece `a` has to be painted before `b`. */
  const before = (a: number, b: number) => {
    const [p, q] = [boxes[a], boxes[b]];
    return p !== undefined && q !== undefined && (p.y0 >= q.y1 - close || p.x1 <= q.x0 + close || p.z1 <= q.z0 + close) && !(q.y0 >= p.y1 - close || q.x1 <= p.x0 + close || q.z1 <= p.z0 + close);
  };
  const order: number[] = [];
  const state = new Map<number, 'open' | 'done'>();
  const far = boxes.map((_, index) => index).sort((a, b) => depth(boxes[a]) - depth(boxes[b]));
  const visit = (index: number) => {
    if (state.has(index)) return;
    state.set(index, 'open');
    for (const other of far) if (other !== index && !state.has(other) && before(other, index)) visit(other);
    state.set(index, 'done');
    order.push(index);
  };
  far.forEach(visit);
  return order.flatMap((index) => {
    const piece = build.pieces[index];
    return piece ? faces(piece.solid).map((face) => ({ part: piece.part, ...face })) : [];
  });
}
/** Larger is nearer to the viewer. */
const depth = (box: ReturnType<typeof extentOf> | undefined) => (box ? (box.x0 + box.x1) * ST - (box.y0 + box.y1) * CT + (box.z0 + box.z1) * SE : 0);

function faces(solid: Solid): { points: Point[]; shade: number }[] {
  const { x0, x1, y0, y1, z0, z1 } = extentOf(solid);
  if (solid.shape === 'box') {
    return [
      { points: [project(x1, y0, z0), project(x1, y1, z0), project(x1, y1, z1), project(x1, y0, z1)], shade: 0.72 },
      { points: [project(x0, y0, z0), project(x1, y0, z0), project(x1, y0, z1), project(x0, y0, z1)], shade: 0.88 },
      { points: [project(x0, y0, z1), project(x1, y0, z1), project(x1, y1, z1), project(x0, y1, z1)], shade: 1 },
    ];
  }
  const steps = Array.from({ length: 20 }, (_, i) => (i * Math.PI) / 10);
  if (solid.shape === 'ball') {
    const { at, rx, ry, rz } = solid;
    const points = steps.flatMap((a) => [0, 0.5, 0.87, 1].flatMap((k) => [1, -1].map((side) => project(at.x + Math.cos(a) * rx * k, at.y + Math.sin(a) * ry * k, at.z + side * rz * Math.sqrt(1 - k * k)))));
    return [{ points: hull(points), shade: 0.95 }];
  }
  const { at, axis, length, r, end = r } = solid;
  const ring = (along: number, radius: number) => steps.map((a) => {
    const [u, v] = [Math.cos(a) * radius, Math.sin(a) * radius];
    return axis === 'z' ? project(at.x + u, at.y + v, at.z + along) : axis === 'x' ? project(at.x + along, at.y + u, at.z + v) : project(at.x + u, at.y + along, at.z + v);
  });
  const [first, last] = [ring(0, r), ring(length, end)];
  // The end that the viewer can see: the top, the right or the front.
  return [{ points: hull([...first, ...last]), shade: 0.8 }, axis === 'y' ? { points: first, shade: 0.9 } : { points: last, shade: axis === 'z' ? 1 : 0.72 }];
}

function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      for (let [a, b] = [out.at(-2), out.at(-1)]; a && b && (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) <= 0; [a, b] = [out.at(-2), out.at(-1)]) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}
export const convexHull = hull;
