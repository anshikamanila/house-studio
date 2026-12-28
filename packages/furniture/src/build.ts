import type { Point } from '@house/geometry';
import { boxRing, itemBase, type Floor, type Item, type ItemModel, type ItemSpec, type Project, type UnitKind } from '@house/model';
import { buildBed, buildSeat, buildSoft, buildTable, buildVent } from './forms.ts';
import { STYLES, type Build, type Move, type PartInfo, type Solid } from './solids.ts';
import { buildStorage } from './storage.ts';
import { buildUnit } from './units.ts';

type Shape = Pick<Item, 'spec' | 'size'>;
const built = new WeakMap<ItemSpec, { key: string; build: Build }>();
const NOTHING: Build = { parts: [], pieces: [], moves: [] };

/** Every piece of an item, worked out from its values. An imported model has none: its file is its shape. */
export function buildItem({ spec, size }: Shape): Build {
  const key = `${size.width} ${size.depth} ${size.height}`;
  const known = built.get(spec);
  if (known?.key === key) return known.build;
  const build = make(spec, size);
  built.set(spec, { key, build });
  return build;
}
function make(spec: ItemSpec, size: Item['size']): Build {
  switch (spec.form) {
    case 'storage': return buildStorage(spec, size);
    case 'bed': return buildBed(spec, size);
    case 'soft': return buildSoft(spec, size);
    case 'table': return buildTable(spec, size);
    case 'seat': return buildSeat(spec, size);
    case 'vent': return buildVent(spec, size);
    case 'unit': return buildUnit(spec.kind, size);
    case 'model': return NOTHING;
  }
}

export const modelOf = (project: Pick<Project, 'models'>, spec: ItemSpec): ItemModel | undefined => (spec.form === 'model' ? project.models[spec.modelId] : undefined);
/** The parts that can have a finish. */
export function partsOf(project: Pick<Project, 'models'>, item: Shape): PartInfo[] {
  const model = modelOf(project, item.spec);
  return model ? model.parts.map(({ name, colour }, index) => ({ key: `part${index}`, name: name || `Part ${index + 1}`, standard: { ...STYLES.white, colour } })) : buildItem(item).parts;
}

const circle = (cx: number, cy: number, rx: number, ry: number): Point[] => Array.from({ length: 24 }, (_, i) => ({ x: cx + Math.cos((i * Math.PI) / 12) * rx, y: cy + Math.sin((i * Math.PI) / 12) * ry }));
export interface Extent { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }
export function extentOf(solid: Solid): Extent {
  if (solid.shape === 'box') return solid;
  const { x, y, z } = solid.at;
  if (solid.shape === 'ball') return { x0: x - solid.rx, x1: x + solid.rx, y0: y - solid.ry, y1: y + solid.ry, z0: z - solid.rz, z1: z + solid.rz };
  const r = Math.max(solid.r, solid.end ?? 0);
  const span = (at: number, axis: 'x' | 'y' | 'z'): [number, number] => (solid.axis === axis ? [at, at + solid.length] : [at - r, at + r]);
  const [[x0, x1], [y0, y1], [z0, z1]] = [span(x, 'x'), span(y, 'y'), span(z, 'z')];
  return { x0, x1, y0, y1, z0, z1 };
}

/** Items from the lowest to the highest, as they are painted on a plan. What stands on something is above it, even if that has a tall back. */
export function fromBelow(floor: Floor, items: readonly Item[]): Item[] {
  return items.map((item) => ({ item, base: itemBase(floor, item) })).sort((a, b) => a.base - b.base || a.item.size.height - b.item.size.height).map(({ item }) => item);
}

/** One piece as a flat shape. On the plan, y runs to the back. From the front, y runs up. */
export interface Flat { part: string; ring: Point[] }
const views = new WeakMap<Build, Partial<Record<'above' | 'below' | 'front', Flat[]>>>();

/** What is seen from one side, in the order it has to be painted. Pieces that others hide completely are left out. */
export function flatView(build: Build, from: 'above' | 'below' | 'front'): Flat[] {
  const known = views.get(build) ?? {};
  views.set(build, known);
  const ready = known[from];
  if (ready) return ready;
  const seen = build.pieces.map(({ part, solid }) => {
    const { x0, x1, y0, y1, z0, z1 } = extentOf(solid);
    const [v0, v1] = from === 'front' ? [z0, z1] : [y0, y1];
    const along = solid.shape === 'ball' || (solid.shape === 'round' && solid.axis === (from === 'front' ? 'y' : 'z'));
    const ring = along ? circle((x0 + x1) / 2, (v0 + v1) / 2, (x1 - x0) / 2, (v1 - v0) / 2) : [{ x: x0, y: v0 }, { x: x1, y: v0 }, { x: x1, y: v1 }, { x: x0, y: v1 }];
    return { part, ring, x0, x1, v0, v1, near: from === 'above' ? z1 : from === 'below' ? -z0 : -y0, covers: solid.shape === 'box' && part !== 'glass' };
  }).sort((a, b) => a.near - b.near);
  const shown = seen.filter((piece, index) => !seen.some((other, at) => at > index && other.covers && other.x0 <= piece.x0 && other.x1 >= piece.x1 && other.v0 <= piece.v0 && other.v1 >= piece.v1)).map(({ part, ring }) => ({ part, ring }));
  known[from] = shown;
  return shown;
}

const ROUND = new Set<UnitKind>(['rug-round', 'vase', 'flowers', 'dried-stems', 'cactus', 'candle', 'basket', 'umbrella-stand', 'christmas-tree', 'hanging-plant', 'paper-lantern', 'chandelier', 'plant']);
/** The convex parts that an item really covers on the plan, in its own directions. */
export function solidRings({ spec, size: { width, depth } }: Shape, model?: ItemModel): Point[][] {
  if (model) return [model.outline.map(({ x, y }) => ({ x: x * width, y: y * depth }))];
  const r = Math.min(width, depth) / 2;
  if ((spec.form === 'table' && spec.shape === 'round') || (spec.form === 'seat' && spec.kind === 'stool') || (spec.form === 'soft' && spec.kind === 'pouffe') || (spec.form === 'unit' && ROUND.has(spec.kind))) return [circle(0, 0, r, r)];
  if (spec.form === 'seat' && spec.kind === 'corner') {
    const [w, d] = [width / 2, depth / 2];
    const front = d - Math.max(depth * 0.4, Math.min(950, depth));
    const reach = Math.max(width / 3, Math.min(180, width / 6) * 3);
    const box = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    return [box(-w, front, w, d), ...(front > -d ? [spec.longEnd === 'left' ? box(-w, -d, -w + reach, front) : box(w - reach, -d, w, front)] : [])];
  }
  return [boxRing(width, depth)];
}

/** The space that a door, drawer or lid needs to open. */
export interface Reach { name: string; ring: Point[]; z0: number; z1: number; /** How far it comes out. */ distance: number }
export function reachesOf(item: Shape): Reach[] {
  return buildItem(item).moves.flatMap((move) => reachOf(move, item.size) ?? []);
}
function reachOf({ name, how, front: { x0, x1, z0, z1 }, side }: Move, size: Item['size']): Reach | null {
  const [w, d] = [size.width / 2, size.depth / 2];
  const box = (xa: number, ya: number, xb: number, yb: number) => [{ x: xa, y: ya }, { x: xb, y: ya }, { x: xb, y: yb }, { x: xa, y: yb }];
  if (how.kind === 'slide') {
    if (side) return { name, ring: how.by.x > 0 ? box(w, x0, w + how.by.x, x1) : box(-w + how.by.x, x0, -w, x1), z0, z1, distance: Math.abs(how.by.x) };
    return how.by.y < 0 ? { name, ring: box(x0, -d + how.by.y, x1, -d), z0, z1, distance: -how.by.y } : null;
  }
  const width = x1 - x0;
  if (how.axis === 'x') {
    if (z0 === z1) return { name, ring: box(x0, -d, x1, d), z0, z1: z1 + size.depth, distance: size.depth };
    const tall = z1 - z0;
    return { name, ring: box(x0, -d - tall, x1, -d), z0, z1, distance: tall };
  }
  // A quarter circle in front of the item.
  const hinge = how.at.x;
  const way = hinge === x0 ? 1 : -1;
  const arc = Array.from({ length: 9 }, (_, i) => ({ x: hinge + way * Math.cos((i * Math.PI) / 16) * width, y: -d - Math.sin((i * Math.PI) / 16) * width }));
  const ring = [{ x: hinge, y: -d }, ...(way > 0 ? arc.reverse() : arc)];
  return { name, ring, z0, z1, distance: width };
}
