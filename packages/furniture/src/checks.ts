import {
  EPS_LENGTH, areasOverlap, boundsOf, deriveFloor, distance, doorLeaves, gapBetween, insideRings, type Bounds, type Point,
} from '@house/geometry';
import {
  beamTop, columnTop, elementsOf, footprintOf, itemBase, itemFrame, outOf, stairOf, standsOn, type ElementId, type Floor, type Item, type OpeningId, type Project, type WallId,
} from '@house/model';
import { modelOf, reachesOf, solidRings } from './build.ts';

/** Something that stands in the way. Lengths are put into the message where it is shown. */
export interface Issue {
  kind: 'overlap' | 'door' | 'opening' | 'walkway';
  /** `{0}` and so on stand for the lengths. */
  message: string;
  lengths: number[];
  /** Everything involved, the item it is mostly about first. */
  ids: string[];
  /** Where to show it on the plan. */
  at: Point;
}

/** Gaps smaller than this are not routes, such as the one beside a bed. */
export const MIN_ROUTE = 400;
/** Two sides have to face each other for this far to make a route. */
const ROUTE_LENGTH = 300;
const HEAD = 2000;
/** Lower things can be stepped over or are walked on. */
const STEP = 60;
/** Touching is not overlapping, and neither is what a hand can push. */
const CLOSE = 2;

interface Body { id: string; name: string; rings: Point[][]; box: Bounds; z0: number; z1: number; item: Item | null; wall: boolean }
const touches = (a: Bounds, b: Bounds, by = 0) => a.minX < b.maxX + by && b.minX < a.maxX + by && a.minY < b.maxY + by && b.minY < a.maxY + by;
const boxOf = (rings: readonly Point[][]) => boundsOf(rings.flat()) ?? { minX: 0, maxX: 0, minY: 0, maxY: 0 };
/** Drawn in a little, so that things that touch do not count as overlapping. */
const smaller = (ring: readonly Point[], by = CLOSE): Point[] => {
  const middle = centre(ring);
  return ring.map((p) => {
    const far = distance(middle, p);
    const k = far > by ? (far - by) / far : 0;
    return { x: middle.x + (p.x - middle.x) * k, y: middle.y + (p.y - middle.y) * k };
  });
};
const centre = (ring: readonly Point[]): Point => ({ x: ring.reduce((sum, p) => sum + p.x, 0) / ring.length, y: ring.reduce((sum, p) => sum + p.y, 0) / ring.length });
const bothTall = (a: { z0: number; z1: number }, b: { z0: number; z1: number }) => Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > CLOSE;

const found = new WeakMap<Floor, { models: Project['models']; walkway: number | null; issues: Issue[] }>();

/** Items that overlap something, block a door, cannot open, or leave too little room to walk. */
export function issuesOf(project: Pick<Project, 'models' | 'settings'>, floor: Floor): Issue[] {
  const { walkway } = project.settings;
  const known = found.get(floor);
  if (known && known.models === project.models && known.walkway === walkway) return known.issues;
  const issues = findIssues(project, floor, walkway);
  found.set(floor, { models: project.models, walkway, issues });
  return issues;
}

function findIssues(project: Pick<Project, 'models'>, floor: Floor, walkway: number | null): Issue[] {
  const items = elementsOf(floor, 'item');
  if (items.length === 0) return [];
  const issues: Issue[] = [];
  const bodies = items.flatMap((item): Body[] => {
    const frame = itemFrame(floor, item);
    if (!frame) return [];
    const rings = solidRings(item, modelOf(project, item.spec)).map((ring) => ring.map((p) => outOf(frame, p)));
    const z0 = itemBase(floor, item);
    return [{ id: item.id, name: item.name, rings, box: boxOf(rings), z0, z1: z0 + item.size.height, item, wall: false }];
  });
  const { walls, openings } = deriveFloor(floor);
  const fixed: Body[] = [...walls.values()].flatMap((wall): Body[] => {
    // Each piece of a wall beside, under and over its openings.
    const height = floor.walls[wall.id as WallId]?.height ?? 0;
    const across = { x: -wall.direction.y * (wall.thickness / 2), y: wall.direction.x * (wall.thickness / 2) };
    const at = (u: number, side: number) => ({ x: wall.start.x + wall.direction.x * u + across.x * side, y: wall.start.y + wall.direction.y * u + across.y * side });
    const own = [...openings.values()].filter((opening) => opening.wall === wall).sort((a, b) => a.offset - b.offset);
    if (own.length === 0) return [{ id: wall.id, name: 'the wall', rings: [wall.outline], box: boxOf([wall.outline]), z0: 0, z1: height, item: null, wall: true }];
    const piece = (from: number, to: number, z0: number, z1: number): Body[] => {
      const ring = [at(from, -1), at(to, -1), at(to, 1), at(from, 1)];
      return to - from > CLOSE && z1 - z0 > CLOSE ? [{ id: wall.id, name: 'the wall', rings: [ring], box: boxOf([ring]), z0, z1, item: null, wall: true }] : [];
    };
    const length = distance(wall.start, wall.end);
    return [
      ...own.flatMap((opening, index) => {
        const stored = floor.openings[opening.id as OpeningId];
        const before = own[index - 1];
        return [
          ...piece(before ? before.offset + before.width : 0, opening.offset, 0, height),
          ...(stored ? [...piece(opening.offset, opening.offset + opening.width, 0, stored.sill), ...piece(opening.offset, opening.offset + opening.width, stored.sill + stored.height, height)] : []),
        ];
      }),
      ...piece((own.at(-1)?.offset ?? 0) + (own.at(-1)?.width ?? 0), length, 0, height),
    ];
  });
  for (const element of Object.values(floor.elements)) {
    if (element.kind === 'column' || element.kind === 'beam') {
      const top = element.kind === 'column' ? columnTop(floor, element) : beamTop(floor, element);
      const rings = [[...footprintOf(floor, element)]];
      fixed.push({ id: element.id, name: element.name, rings, box: boxOf(rings), z0: element.kind === 'column' ? element.base : top - element.depth, z1: top, item: null, wall: false });
    }
    if (element.kind === 'stair') {
      for (const tread of stairOf(element).treads) fixed.push({ id: element.id, name: element.name, rings: [tread.ring], box: boxOf([tread.ring]), z0: element.style === 'open' ? tread.level - 60 : 0, z1: tread.level, item: null, wall: false });
    }
  }
  const overlap = (a: readonly Point[][], b: readonly Point[][]) => a.some((ring) => b.some((other) => areasOverlap([smaller(ring)], [other])));
  const related = (a: Item, b: Item) => a.id === b.id || standsOn(floor, a.id, b.id) || standsOn(floor, b.id, a.id);
  const seen = new Set<string>();
  const add = (issue: Issue) => {
    const key = `${issue.kind} ${issue.message} ${[...issue.ids].sort().join(' ')}`;
    if (!seen.has(key)) issues.push(issue);
    seen.add(key);
  };

  // 1. Things in the same place.
  bodies.forEach((body, index) => {
    const { item } = body;
    if (!item) return;
    // What is let into a floor, wall or platform is meant to be there.
    const inset = item.place.on === 'opening' || (item.place.on === 'floor' && item.place.height < 0);
    for (const other of bodies.slice(index + 1)) {
      if (!other.item || related(item, other.item) || !touches(body.box, other.box) || !bothTall(body, other) || !overlap(body.rings, other.rings)) continue;
      // Things on the same bed or table may lie on each other.
      if (item.place.on === 'item' && other.item.place.on === 'item' && item.spec.form === 'soft' && other.item.spec.form === 'soft') continue;
      add({ kind: 'overlap', message: `${body.name} and ${other.name} are in the same place.`, lengths: [], ids: [body.id, other.id], at: centre(body.rings[0] ?? []) });
    }
    if (inset) return;
    for (const other of fixed) {
      if (item.place.on === 'beam' && item.place.beamId === other.id) continue;
      if (!touches(body.box, other.box) || !bothTall(body, other) || !overlap(body.rings, other.rings)) continue;
      add({ kind: 'overlap', message: `${body.name} stands in ${other.name}.`, lengths: [], ids: [body.id, other.id], at: centre(body.rings[0] ?? []) });
    }
  });

  // 2. Doors of the house that cannot open.
  for (const opening of openings.values()) {
    const stored = floor.openings[opening.id as OpeningId];
    if (stored?.kind !== 'door') continue;
    const { wall, offset, width } = opening;
    const side = { x: -wall.direction.y, y: wall.direction.x };
    const place = ({ x, y }: Point): Point => ({ x: wall.start.x + wall.direction.x * (offset + x) + side.x * y, y: wall.start.y + wall.direction.y * (offset + x) + side.y * y });
    const shape = { type: stored.spec.type, width, height: stored.height, hinge: stored.hinge, side: stored.swingSide, thickness: wall.thickness };
    const swept = doorLeaves(shape, 1).flatMap(({ from, corners, swing }) => [corners, ...(swing.length > 0 ? [[from, ...swing]] : [])].map((ring) => ring.map(place)));
    // Whatever the type, somebody has to walk through.
    const through = [-1, 1].map((way) => [[0, 0], [width, 0], [width, 1], [0, 1]].map(([u = 0, v = 0]) => place({ x: u, y: way * (wall.thickness / 2 + v * 250) })));
    const area = [...swept, ...through];
    const box = boxOf(area);
    for (const body of bodies) {
      if (!body.item || body.z1 - Math.max(0, stored.sill) < STEP || body.z0 > stored.sill + stored.height - CLOSE || !touches(body.box, box)) continue;
      if (body.item.place.on === 'floor' && body.item.place.height < 0) continue;
      if (overlap(body.rings, area)) add({ kind: 'door', message: `${body.name} is in the way of a door.`, lengths: [], ids: [body.id, opening.id], at: place({ x: width / 2, y: 0 }) });
    }
  }

  // 3. Doors and drawers of items that cannot open.
  for (const body of bodies) {
    const { item } = body;
    const frame = item && itemFrame(floor, item);
    if (!item || !frame) continue;
    const blocked = new Map<string, { other: Body; needed: number; free: number; names: string[]; at: Point }>();
    for (const reach of reachesOf(item)) {
      const ring = reach.ring.map((p) => outOf(frame, p));
      const area = { z0: body.z0 + reach.z0, z1: body.z0 + reach.z1 };
      const box = boxOf([ring]);
      for (const other of [...bodies, ...fixed]) {
        if (other === body || !touches(box, other.box) || !bothTall(area, other) || (other.item && standsOn(floor, item.id, other.item.id))) continue;
        // What lies on top of a lid moves with it or is in the way. What lies on a cabinet is not in front of it.
        if (other.z1 - other.z0 < STEP && other.item?.spec.form === 'soft') continue;
        if (!overlap([ring], other.rings)) continue;
        const free = freeBefore(item, body, other, reach.distance);
        const known = blocked.get(other.id);
        if (known) {
          known.names.push(reach.name);
          known.needed = Math.max(known.needed, reach.distance);
          known.free = Math.min(known.free, free);
        } else blocked.set(other.id, { other, needed: reach.distance, free, names: [reach.name], at: centre(ring) });
      }
    }
    for (const { other, needed, free, names, at } of blocked.values()) {
      const what = names.length === 1 ? names[0]?.toLowerCase() ?? '' : 'doors and drawers';
      add({ kind: 'opening', message: `The ${what} of ${body.name} cannot open fully because of ${other.name}. There is {0}, and {1} is needed.`, lengths: [free, needed], ids: [body.id, other.id], at });
    }
  }

  // 4. Routes that are too narrow.
  if (walkway !== null) {
    const standing = [...bodies.filter((body) => body.z0 < HEAD && body.z1 > 100 + STEP && body.item?.place.on !== 'item' && body.item?.place.on !== 'opening'), ...fixed.filter((body) => body.z0 < HEAD && body.z1 > 100 + STEP && !floorIsUnder(floor, body))];
    standing.forEach((body, index) => {
      if (!body.item) return;
      standing.forEach((other, at) => {
        if ((other.item && at <= index) || other === body || !touches(body.box, other.box, walkway)) return;
        const route = routeBetween(body.rings, other.rings, walkway);
        if (!route || standing.some((each) => each !== body && each !== other && each.rings.some((ring) => insideRings(route.at, [ring])))) return;
        add({ kind: 'walkway', message: `Only {0} to walk between ${body.name} and ${other.name}. You set {1}.`, lengths: [route.gap, walkway], ids: [body.id, other.id], at: route.at });
      });
    });
  }
  return issues;
}

/** Steps of stairs are walked on, so they do not narrow a route by themselves. */
const floorIsUnder = (floor: Floor, body: Body) => floor.elements[body.id as ElementId]?.kind === 'stair' && body.z1 < 400;

/** The clear distance in front of an item, or 0 if they touch. */
function freeBefore(item: Item, body: Body, other: Body, most: number): number {
  let least = most;
  for (const a of body.rings) for (const b of other.rings) least = Math.min(least, gapBetween(a, b)?.gap ?? 0);
  return item.size.depth > 0 ? Math.max(0, least) : 0;
}

/** The narrowest place between two shapes where people could walk, if it is narrower than it should be. */
function routeBetween(a: readonly Point[][], b: readonly Point[][], walkway: number): { gap: number; at: Point } | null {
  let best: { gap: number; at: Point } | null = null;
  for (const p of a) {
    for (const q of b) {
      const near = gapBetween(p, q);
      if (!near || near.gap <= EPS_LENGTH) return null; // they touch, so nobody walks between them
      if (near.gap < MIN_ROUTE - EPS_LENGTH) return null;
      if (near.gap >= walkway - EPS_LENGTH || (best && near.gap >= best.gap)) continue;
      // How far the two run beside each other, across the shortest line between them.
      const way = { x: -(near.to.y - near.from.y) / near.gap, y: (near.to.x - near.from.x) / near.gap };
      const span = (ring: readonly Point[]) => ring.map((point) => point.x * way.x + point.y * way.y);
      const [m, n] = [span(p), span(q)];
      const [from, to] = [Math.max(Math.min(...m), Math.min(...n)), Math.min(Math.max(...m), Math.max(...n))];
      if (to - from < ROUTE_LENGTH) continue;
      const middle = { x: (near.from.x + near.to.x) / 2, y: (near.from.y + near.to.y) / 2 };
      const shift = (from + to) / 2 - (middle.x * way.x + middle.y * way.y);
      best = { gap: near.gap, at: { x: middle.x + way.x * shift, y: middle.y + way.y * shift } };
    }
  }
  return best;
}
