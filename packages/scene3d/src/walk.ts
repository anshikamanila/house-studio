import { openingRing, openingsOn } from '@house/finishes';
import { along, columnRing, deriveFloor, distance, insideRings, nearestOnSegment, openAt, sliceAlong, subtract, unit, type Point, type Span } from '@house/geometry';
import { modelOf, solidRings } from '@house/furniture';
import { areaRings, beamTop, columnTop, elementsOf, floorAbove, itemBase, itemFrame, outOf, stairOf, stepsOf, type Floor, type FloorId, type Opening, type Project } from '@house/model';

export const BODY = 220;
export const EYE_HEIGHT = 1600;
/** The highest step that a person takes, up or down. */
export const MAX_STEP = 260;
const HEAD = 1700;
/** Lower furniture is walked over, such as a rug or a floor mattress. */
const STEP_OVER = 150;

/** Where a person can pass through a wall. */
function wayThrough(opening: Opening): Span | null {
  if (opening.kind === 'door') return { from: opening.offset, to: opening.offset + opening.width };
  if (opening.kind === 'window' || opening.spec.niche || opening.spec.glass || opening.spec.shelves) return null;
  return openAt(openingRing(opening), [MAX_STEP, 700, 1200, HEAD]);
}

const known = new WeakMap<Floor, { models: Project['models']; rings: Point[][] }>();

/** What stops a person: walls outside their doorways, columns, and furniture that is too high to step on. */
export function obstacles(floor: Floor, models: Project['models'] = {}): Point[][] {
  const before = known.get(floor);
  if (before?.models === models) return before.rings;
  const result: Point[][] = [];
  for (const wall of deriveFloor(floor).walls.values()) {
    const ways = openingsOn(floor, wall.id).flatMap((opening) => wayThrough(opening) ?? []).sort((a, b) => a.from - b.from);
    let from = -1e9;
    for (const way of [...ways, null]) {
      const ring = sliceAlong(wall.outline, wall.start, wall.direction, from, way ? way.from : 1e9);
      if (ring.length > 2) result.push(ring);
      if (way) from = way.to;
    }
  }
  for (const column of elementsOf(floor, 'column')) if (column.base < HEAD && columnTop(floor, column) > MAX_STEP) result.push(columnRing(column));
  for (const beam of elementsOf(floor, 'beam')) {
    const top = beamTop(floor, beam);
    if (top - beam.depth < HEAD && top > MAX_STEP) result.push(rectangle(beam.from, beam.to, beam.width));
  }
  for (const item of elementsOf(floor, 'item')) {
    const base = itemBase(floor, item);
    const frame = itemFrame(floor, item);
    const level = item.place.on === 'floor' ? base - item.place.height : 0;
    // Curtains give way, and what stands on something else is within its edges.
    if (!frame || item.place.on === 'item' || base - level >= HEAD || base + item.size.height - level <= STEP_OVER || (item.spec.form === 'unit' && item.spec.kind === 'curtain')) continue;
    for (const ring of solidRings(item, modelOf({ models }, item.spec))) result.push(ring.map((p) => outOf(frame, p)));
  }
  known.set(floor, { models, rings: result });
  return result;
}
function rectangle(from: Point, to: Point, width: number): Point[] {
  const { x, y } = unit(subtract(to, from));
  const h = width / 2;
  return [{ x: from.x + y * h, y: from.y - x * h }, { x: to.x + y * h, y: to.y - x * h }, { x: to.x - y * h, y: to.y + x * h }, { x: from.x - y * h, y: from.y + x * h }];
}

/** The height of the floor under a point, from the floor's own level. On an upper floor, stairs that come up through it count too. */
export function levelAt(project: Project, id: FloorId, p: Point): number {
  const floor = project.floors[id];
  if (!floor) return 0;
  const levels: number[] = [];
  for (const platform of elementsOf(floor, 'platform')) {
    const step = stepsOf(platform).find(({ ring }) => insideRings(p, [ring]));
    if (step) levels.push(step.level);
    else if (insideRings(p, areaRings(floor, platform.outline) ?? [])) levels.push(platform.height);
  }
  for (const stair of elementsOf(floor, 'stair')) {
    const tread = stairOf(stair).treads.find(({ ring }) => insideRings(p, [ring]));
    if (tread) levels.push(tread.level);
  }
  if (levels.length > 0) return Math.max(...levels);
  const below = project.floors[project.floorOrder[project.floorOrder.indexOf(id) - 1] ?? id];
  if (!below || below === floor) return 0;
  const gap = floor.elevation - below.elevation;
  for (const stair of elementsOf(below, 'stair')) {
    if (Math.abs(stair.rise - gap) > 1) continue;
    const tread = stairOf(stair).treads.find(({ ring }) => insideRings(p, [ring]));
    if (tread) return tread.level - gap;
  }
  return 0;
}

export interface Standing { floorId: FloorId; at: Point; level: number }

/** Walks towards a point: slides along walls, takes steps that are not too high, and changes floor on stairs. */
export function walk(project: Project, from: Pick<Standing, 'floorId' | 'at'>, to: Point, body = BODY): Standing {
  let now: Standing = { ...from, level: levelAt(project, from.floorId, from.at) };
  const length = distance(from.at, to);
  const steps = Math.max(1, Math.ceil(length / (body / 2))); // short enough never to jump through a wall
  const step = { x: (to.x - from.at.x) / steps, y: (to.y - from.at.y) / steps };
  for (let i = 0; i < steps; i += 1) {
    const floor = project.floors[now.floorId];
    if (!floor) return now;
    // Beside something too high to step on, a person still moves along it.
    let next: Standing | null = null;
    for (const by of [step, { x: step.x, y: 0 }, { x: 0, y: step.y }]) {
      const at = settle(obstacles(floor, project.models), { x: now.at.x + by.x, y: now.at.y + by.y }, body);
      const level = at && levelAt(project, now.floorId, at);
      if (!at || level === null || Math.abs(level - now.level) > MAX_STEP) continue;
      next = { floorId: now.floorId, at, level };
      break;
    }
    if (!next) return now;
    now = otherFloor(project, next);
  }
  return now;
}

/** Halfway up a stair a person belongs to the floor above, and halfway down to the one below. */
function otherFloor(project: Project, now: Standing): Standing {
  const [floor, above] = [project.floors[now.floorId], floorAbove(project, now.floorId)];
  const below = project.floors[project.floorOrder[project.floorOrder.indexOf(now.floorId) - 1] ?? now.floorId];
  if (!floor) return now;
  const change = (other: Floor | null | undefined): Standing | null => {
    if (!other || other === floor) return null;
    const level = now.level + floor.elevation - other.elevation;
    // Only a stair joins two floors. A raised platform does not.
    return Math.abs(levelAt(project, other.id, now.at) - level) <= 1 ? { ...now, floorId: other.id, level } : null;
  };
  if (above && now.level > (above.elevation - floor.elevation) / 2) return change(above) ?? now;
  if (below && now.level < (below.elevation - floor.elevation) / 2) return change(below) ?? now;
  return now;
}

/** Pushes a position out of walls, or returns null if there is no room for it. */
function settle(rings: readonly Point[][], wanted: Point, body: number): Point | null {
  let at = wanted;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    let deepest: { point: Point; gap: number } | null = null;
    for (const ring of rings) {
      const near = nearestOnRing(ring, at);
      const gap = insideRings(at, [ring]) ? -near.gap : near.gap;
      if (gap < body - 0.1 && (!deepest || gap < deepest.gap)) deepest = { point: near.point, gap };
    }
    if (!deepest) return at;
    const away = deepest.gap < 0 ? unit(subtract(deepest.point, at)) : unit(subtract(at, deepest.point));
    if (away.x === 0 && away.y === 0) return null;
    at = along(deepest.point, away, body);
  }
  return null;
}

function nearestOnRing(ring: readonly Point[], p: Point): { point: Point; gap: number } {
  let best = { point: ring[0] ?? p, gap: Infinity };
  ring.forEach((a, index) => {
    const near = nearestOnSegment(p, a, ring[(index + 1) % ring.length] ?? a);
    if (near.gap < best.gap) best = near;
  });
  return best;
}
