import {
  EPS_LENGTH, MERGE_DISTANCE, MIN_WALL_LENGTH, along, cross, deriveFloor, deriveStructure, distance, dot, leftOf, meetLines, nearest,
  nearestOnSegment, roundToStore, segmentsCross, subtract, unit, type Point,
} from '@house/geometry';
import { current, type Draft } from 'immer';
import { remapElement, remapOrigin } from './finishes.ts';
import type { ElementId, GroupId, OpeningId, RoomId, UniqueSource, VertexId, WallId } from './ids.ts';
import { Refusal } from './refusal.ts';
import { activeRooms } from './rooms.ts';
import { SOLID } from './defaults.ts';
import { BARE_FACE, type Floor, type Opening, type Wall, type WallBuild } from './schema.ts';

export type FloorDraft = Draft<Floor>;

export interface EditContext {
  unique: UniqueSource;
  /** Walls created from, or absorbed into, another wall. Lets rooms recognise their boundary. */
  lineage: Map<string, string>;
}

const PARALLEL = 1e-3; // sine of the angle below which two walls count as parallel
const rounded = (p: Point) => ({ x: roundToStore(p.x), y: roundToStore(p.y) });
export const nameOf = ({ kind }: Pick<Opening, 'kind'>) => (kind === 'cutout' ? 'cut-out' : kind);

export function getWall(floor: FloorDraft, id: WallId) {
  const wall = floor.walls[id];
  if (!wall) throw new Refusal('not-found', 'That wall no longer exists.', [id]);
  return wall;
}

export function getVertex(floor: FloorDraft, id: VertexId) {
  const vertex = floor.vertices[id];
  if (!vertex) throw new Refusal('not-found', 'That corner no longer exists.', [id]);
  return vertex;
}

const ends = (floor: FloorDraft, wall: Wall) => ({ start: getVertex(floor, wall.startId), end: getVertex(floor, wall.endId) });
const lengthOf = (floor: FloorDraft, wall: Wall) => {
  const { start, end } = ends(floor, wall);
  return distance(start, end);
};
const directionOf = (floor: FloorDraft, wall: Wall) => {
  const { start, end } = ends(floor, wall);
  return unit(subtract(end, start));
};
const wallsAt = (floor: FloorDraft, id: VertexId) => Object.values(floor.walls).filter((wall) => wall.startId === id || wall.endId === id);
const openingsOn = (floor: FloorDraft, id: WallId) => Object.values(floor.openings).filter((opening) => opening.wallId === id);
/** The places of items that hang on a wall. */
const hangingOn = (floor: FloorDraft, id: WallId) =>
  Object.values(floor.elements).flatMap((element) => (element.kind === 'item' && element.place.on === 'wall' && element.place.wallId === id ? [element.place] : []));
/** Items that hang on a wall or stand in its openings, once it runs the other way. */
function turnItems(floor: FloorDraft, id: WallId, length: number) {
  for (const place of hangingOn(floor, id)) {
    place.along = roundToStore(Math.max(0, length - place.along));
    place.side = place.side === 'left' ? 'right' : 'left';
  }
}
function turnInside(floor: FloorDraft, opening: Opening) {
  for (const element of Object.values(floor.elements)) {
    if (element.kind !== 'item' || element.place.on !== 'opening' || element.place.openingId !== opening.id) continue;
    element.place.along = roundToStore(Math.max(0, opening.width - element.place.along));
    element.place.side = element.place.side === 'left' ? 'right' : 'left';
  }
}

/** Adds a wall, connecting it to everything it meets and skipping parts where a wall already stands. */
export function addWall(ctx: EditContext, floor: FloorDraft, from: Point, to: Point, thickness: number, height: number, build: WallBuild = SOLID, dividesRooms = true): WallId[] {
  if (distance(from, to) < MIN_WALL_LENGTH - EPS_LENGTH) throw new Refusal('invalid-value', `A wall must be at least ${MIN_WALL_LENGTH} mm long.`);
  const startId = vertexAt(ctx, floor, from);
  const endId = vertexAt(ctx, floor, to);
  const start = { ...getVertex(floor, startId) };
  const end = { ...getVertex(floor, endId) };

  const stops: { id: VertexId; at: number }[] = [{ id: startId, at: 0 }, { id: endId, at: distance(start, end) }];
  const onLine = new Set<VertexId>([startId, endId]);
  for (const vertex of Object.values(floor.vertices)) {
    if (onLine.has(vertex.id)) continue;
    const { gap, from: at } = nearestOnSegment(vertex, start, end);
    if (gap > MERGE_DISTANCE) continue;
    onLine.add(vertex.id);
    stops.push({ id: vertex.id, at });
  }
  for (const wall of Object.values(floor.walls)) {
    if (onLine.has(wall.startId) || onLine.has(wall.endId)) continue;
    const other = ends(floor, wall);
    if (!segmentsCross(start, end, other.start, other.end)) continue;
    const point = meetLines(start, subtract(end, start), other.start, subtract(other.end, other.start));
    if (!point) continue;
    stops.push({ id: splitWall(ctx, floor, wall.id, point), at: distance(start, point) });
  }

  stops.sort((a, b) => a.at - b.at);
  const added: WallId[] = [];
  stops.forEach((stop, index) => {
    const next = stops[index + 1];
    if (!next || wallsAt(floor, stop.id).some((wall) => wall.startId === next.id || wall.endId === next.id)) return;
    const id: WallId = `wall_${ctx.unique()}`;
    floor.walls[id] = { id, startId: stop.id, endId: next.id, thickness: roundToStore(thickness), height: roundToStore(height), locked: false, ...copyOf(build), dividesRooms, left: BARE_FACE, right: BARE_FACE };
    added.push(id);
  });
  return added;
}

/** Finds or creates the vertex for a point, joining an existing corner or wall if the point is on one. */
function vertexAt(ctx: EditContext, floor: FloorDraft, point: Point): VertexId {
  const corner = nearest(Object.values(floor.vertices), (vertex) => distance(vertex, point), MERGE_DISTANCE);
  if (corner) return corner.id;
  const wall = wallNear(floor, point);
  if (wall) {
    const { start, end } = ends(floor, wall);
    return splitWall(ctx, floor, wall.id, nearestOnSegment(point, start, end).point);
  }
  return createVertex(ctx, floor, point);
}

function wallNear(floor: Floor | FloorDraft, point: Point, ignore?: VertexId, among = Object.values(floor.walls)) {
  const candidates = among.filter((wall) => wall.startId !== ignore && wall.endId !== ignore);
  return nearest(candidates, (wall) => {
    const { start, end } = ends(floor, wall);
    return nearestOnSegment(point, start, end).gap;
  }, MERGE_DISTANCE);
}

function createVertex(ctx: EditContext, floor: FloorDraft, point: Point): VertexId {
  const id: VertexId = `vertex_${ctx.unique()}`;
  floor.vertices[id] = { id, ...rounded(point) };
  return id;
}

const copyOf = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Splits a wall. The part with the original start keeps the ID; openings go with the part they are in. */
function splitWall(ctx: EditContext, floor: FloorDraft, wallId: WallId, at: Point | VertexId): VertexId {
  const wall = getWall(floor, wallId);
  const { start } = ends(floor, wall);
  const length = lengthOf(floor, wall);
  const u = distance(start, typeof at === 'string' ? getVertex(floor, at) : at);
  if (u < MIN_WALL_LENGTH || length - u < MIN_WALL_LENGTH) {
    throw new Refusal('blocked', 'That point is too close to an existing corner. Use the corner itself.', [wallId]);
  }
  const vertexId = typeof at === 'string' ? at : createVertex(ctx, floor, at);
  const id: WallId = `wall_${ctx.unique()}`;
  for (const opening of openingsOn(floor, wallId)) {
    if (opening.offset + opening.width <= u + EPS_LENGTH) continue;
    if (opening.offset < u - EPS_LENGTH) {
      throw new Refusal('blocked', `A ${nameOf(opening)} is in the way. Move or delete it first.`, [opening.id]);
    }
    opening.wallId = id;
    opening.offset = roundToStore(Math.max(0, opening.offset - u));
  }
  for (const place of hangingOn(floor, wallId)) {
    if (place.along <= u) continue;
    place.wallId = id;
    place.along = roundToStore(place.along - u);
  }
  // Copied, so that a later change to one part does not reach the other.
  floor.walls[id] = { ...wall, frame: copyOf(wall.frame), glass: copyOf(wall.glass), left: copyOf(wall.left), right: copyOf(wall.right), id, startId: vertexId };
  wall.endId = vertexId;
  ctx.lineage.set(id, wallId);
  return vertexId;
}

/** Moves vertices. On a wall with one moving end, openings keep their distance from the other end. */
function moveVertices(floor: FloorDraft, moves: ReadonlyMap<VertexId, Point>) {
  const before = new Map(
    Object.values(floor.walls)
      .filter((wall) => moves.has(wall.startId) && !moves.has(wall.endId))
      .map((wall) => [wall.id, lengthOf(floor, wall)]),
  );
  for (const [id, point] of moves) Object.assign(getVertex(floor, id), rounded(point));
  for (const opening of Object.values(floor.openings)) {
    const old = before.get(opening.wallId);
    if (old === undefined) continue;
    const offset = roundToStore(opening.offset + lengthOf(floor, getWall(floor, opening.wallId)) - old);
    if (offset < 0) throw new Refusal('invariant', `A ${nameOf(opening)} would not fit in its wall.`, [opening.id]);
    opening.offset = offset;
  }
  for (const element of before.size > 0 ? Object.values(floor.elements) : []) {
    if (element.kind !== 'item' || element.place.on !== 'wall') continue;
    const old = before.get(element.place.wallId);
    if (old === undefined) continue;
    const along = roundToStore(element.place.along + lengthOf(floor, getWall(floor, element.place.wallId)) - old);
    if (along < 0) throw new Refusal('invariant', `${element.name} would not fit on its wall.`, [element.id]);
    element.place.along = along;
  }
}

/** Collects the vertices reached from some seeds through walls that pass a test. */
function spread(floor: FloorDraft, seeds: VertexId[], follow: (direction: Point) => boolean): Set<VertexId> {
  const reached = new Set(seeds);
  const queue = [...seeds];
  for (let id = queue.pop(); id; id = queue.pop()) {
    for (const wall of wallsAt(floor, id)) {
      const other = wall.startId === id ? wall.endId : wall.startId;
      if (reached.has(other) || !follow(directionOf(floor, wall))) continue;
      reached.add(other);
      queue.push(other);
    }
  }
  return reached;
}

const isParallel = (a: Point, b: Point) => Math.abs(cross(a, b)) < PARALLEL;

export type WallMeasure = 'centre' | 'left' | 'right';
export type WallEnd = 'start' | 'end';

/**
 * Which vertices move when a wall's length changes. Walls not parallel to the movement carry it on;
 * parallel walls stretch. `square` is false if that would move the fixed end too, so that only one
 * corner can move and neighbouring walls change angle.
 */
export function planLengthChange(floor: Floor, wallId: WallId, fixed: WallEnd): { square: boolean; moving: VertexId[] } {
  const wall = getWall(floor, wallId);
  const [movingId, fixedId] = fixed === 'start' ? [wall.endId, wall.startId] : [wall.startId, wall.endId];
  const direction = directionOf(floor, wall);
  const reached = spread(floor, [movingId], (each) => !isParallel(each, direction));
  return reached.has(fixedId) ? { square: false, moving: [movingId] } : { square: true, moving: [...reached] };
}

export function setWallLength(floor: FloorDraft, wallId: WallId, measure: WallMeasure, length: number, fixed: WallEnd) {
  const plain = current(floor);
  const { square, moving } = planLengthChange(plain, wallId, fixed);
  if (!square && measure !== 'centre') {
    throw new Refusal('blocked', 'Changing this wall changes the angles around it, so only its centreline length can be set.', [wallId]);
  }
  const read = (graph: Floor) => {
    const wall = deriveStructure(graph).walls.get(wallId);
    return wall ? { centre: wall.centreLength, left: wall.leftLength, right: wall.rightLength }[measure] : 0;
  };
  const sign = fixed === 'start' ? 1 : -1;
  const direction = directionOf(floor, getWall(floor, wallId));
  const change = sign * (length - read(plain));
  // Moving past the fixed end would turn the wall round.
  if (lengthOf(floor, getWall(floor, wallId)) + sign * change < MIN_WALL_LENGTH) {
    throw new Refusal('invalid-value', `A wall must be at least ${MIN_WALL_LENGTH} mm long.`, [wallId]);
  }
  moveVertices(floor, new Map(moving.map((id) => [id, along(getVertex(floor, id), direction, change)])));
  if (Math.abs(read(current(floor)) - length) > EPS_LENGTH) {
    throw new Refusal('blocked', 'This length cannot be set exactly here. Move the corner instead.', [wallId]);
  }
}

/** Moves a wall sideways, together with walls that continue it in a straight line. */
export function moveWall(floor: FloorDraft, wallId: WallId, sideways: number) {
  const wall = getWall(floor, wallId);
  const direction = directionOf(floor, wall);
  const moving = spread(floor, [wall.startId, wall.endId], (each) => isParallel(each, direction));
  moveVertices(floor, new Map([...moving].map((id) => [id, along(getVertex(floor, id), leftOf(direction), sideways)])));
}

/** Moves a corner. Dropping it on another corner merges them; dropping it on a wall joins it there. */
export function moveVertex(ctx: EditContext, floor: FloorDraft, id: VertexId, to: Point) {
  getVertex(floor, id);
  const others = Object.values(floor.vertices).filter((vertex) => vertex.id !== id);
  const target = nearest(others, (vertex) => distance(vertex, to), MERGE_DISTANCE);
  if (target) {
    moveVertices(floor, new Map([[id, target]]));
    for (const wall of wallsAt(floor, id)) {
      if (wall.startId === id) wall.startId = target.id;
      if (wall.endId === id) wall.endId = target.id;
      if (wall.startId === wall.endId) throw new Refusal('blocked', 'These corners are the two ends of one wall. Delete the wall instead.', [wall.id]);
    }
    Reflect.deleteProperty(floor.vertices, id);
    return;
  }
  const wall = wallNear(floor, to, id);
  if (!wall) {
    moveVertices(floor, new Map([[id, to]]));
    return;
  }
  const { start, end } = ends(floor, wall);
  moveVertices(floor, new Map([[id, nearestOnSegment(to, start, end).point]]));
  splitWall(ctx, floor, wall.id, id);
}

/** Returns the two walls that would become one if this corner were removed, or the reason they cannot. */
function joinable(floor: FloorDraft, id: VertexId): [Draft<Wall>, Draft<Wall>] | string {
  const [a, b, third] = wallsAt(floor, id);
  if (!a || !b || third) return 'Only a corner between exactly two walls can be removed. Delete a wall instead.';
  if (a.thickness !== b.thickness || a.height !== b.height) return 'These walls have different thicknesses or heights, so they cannot become one.';
  if (JSON.stringify(buildOf(a)) !== JSON.stringify(buildOf(b))) return 'These walls are built differently, so they cannot become one.';
  const vertex = getVertex(floor, id);
  const far = (wall: Wall) => getVertex(floor, wall.startId === id ? wall.endId : wall.startId);
  const { gap, from } = nearestOnSegment(vertex, far(a), far(b));
  return gap <= EPS_LENGTH && from > 0 ? [a, b] : 'These walls are not in a straight line, so they cannot become one.';
}

/** What must be the same for two walls to become one. */
export const buildOf = ({ construction, frame, glass, dividesRooms }: Wall) => ({ construction, frame, glass, dividesRooms });

export const canJoinAt = (floor: Floor, id: VertexId) => typeof joinable(floor, id) !== 'string';

/** Removes a corner in a straight run, making its two walls one. */
export function joinAt(ctx: EditContext, floor: FloorDraft, id: VertexId) {
  getVertex(floor, id);
  const walls = joinable(floor, id);
  if (typeof walls === 'string') throw new Refusal('blocked', walls, [id]);
  const [kept, removed] = walls;
  const [keptLength, removedLength] = [lengthOf(floor, kept), lengthOf(floor, removed)];
  const removedFirst = kept.startId === id;
  // True if the removed wall runs the other way, so that its openings must be turned round.
  const reversed = removedFirst ? removed.startId === id : removed.endId === id;

  if (removedFirst) for (const opening of openingsOn(floor, kept.id)) opening.offset = roundToStore(opening.offset + removedLength);
  if (removedFirst) for (const place of hangingOn(floor, kept.id)) place.along = roundToStore(place.along + removedLength);
  if (reversed) turnItems(floor, removed.id, removedLength);
  for (const place of hangingOn(floor, removed.id)) Object.assign(place, { wallId: kept.id, along: roundToStore(place.along + (removedFirst ? 0 : keptLength)) });
  for (const opening of openingsOn(floor, removed.id)) {
    const own = reversed ? removedLength - opening.offset - opening.width : opening.offset;
    opening.offset = roundToStore(Math.max(0, own + (removedFirst ? 0 : keptLength)));
    opening.wallId = kept.id;
    if (reversed) {
      turnRound(opening);
      turnInside(floor, opening);
    }
  }
  const farId = removed.startId === id ? removed.endId : removed.startId;
  if (removedFirst) kept.startId = farId;
  else kept.endId = farId;
  Reflect.deleteProperty(floor.walls, removed.id);
  Reflect.deleteProperty(floor.vertices, id);
  ctx.lineage.set(removed.id, kept.id);
}

/** Keeps a door's hinge and swing, and a cut-out's shape, in place when its wall now runs the other way. */
export function turnRound(opening: Draft<Opening>) {
  if (opening.kind === 'cutout') {
    const { shape, niche } = opening.spec;
    if (niche) niche.side = niche.side === 'left' ? 'right' : 'left';
    if (shape.type === 'polygon') shape.points = shape.points.map(({ x, y }) => ({ x: 1 - x, y })).reverse();
  }
  if (opening.kind !== 'door') return;
  opening.hinge = opening.hinge === 'start' ? 'end' : 'start';
  opening.swingSide = opening.swingSide === 'left' ? 'right' : 'left';
}

/** Moves and turns walls together. Walls attached to them follow, and what they land on is joined. */
export function transformWalls(ctx: EditContext, floor: FloorDraft, wallIds: readonly WallId[], by: Point, angle: number, about: Point) {
  const plain = current(floor);
  const moved = new Set<VertexId>();
  for (const id of wallIds) {
    const wall = getWall(plain, id);
    moved.add(wall.startId).add(wall.endId);
  }
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  moveVertices(floor, new Map([...moved].map((id) => {
    const { x, y } = subtract(getVertex(plain, id), about);
    return [id, { x: about.x + x * cos - y * sin + by.x, y: about.y + x * sin + y * cos + by.y }];
  })));
  weld(ctx, floor, moved, new Set(wallIds));
}

/** Joins moved corners and walls to the others they now touch, and merges walls that coincide. */
function weld(ctx: EditContext, floor: FloorDraft, moved: ReadonlySet<VertexId>, movedWalls: ReadonlySet<WallId>) {
  // Things that moved together keep their distances, so only pairs where one side moved can newly touch.
  const start = current(floor);
  const rigid = new Set<WallId>();
  const touched = new Set<WallId>();
  for (const wall of Object.values(start.walls)) {
    if (moved.has(wall.startId) && moved.has(wall.endId)) rigid.add(wall.id);
    if (moved.has(wall.startId) || moved.has(wall.endId)) touched.add(wall.id);
  }
  const isNew = (id: WallId) => !(id in start.walls);
  const rest = Object.values(start.vertices).filter((vertex) => !moved.has(vertex.id));
  const landed = [...moved].flatMap((id) => {
    const vertex = getVertex(floor, id);
    const target = nearest(rest, (each) => distance(each, vertex), MERGE_DISTANCE);
    return target ? [[id, target] as const] : [];
  });
  moveVertices(floor, new Map(landed));
  for (const [id, target] of landed) {
    for (const wall of wallsAt(floor, id)) {
      if (wall.startId === id) wall.startId = target.id;
      if (wall.endId === id) wall.endId = target.id;
    }
    Reflect.deleteProperty(floor.vertices, id);
  }
  // A corner that lies on a wall divides it.
  let plain = current(floor);
  const candidates = () => {
    const walls = Object.values(plain.walls);
    return { forMoved: walls.filter((wall) => !rigid.has(wall.id) || isNew(wall.id)), forRest: walls.filter((wall) => touched.has(wall.id) || isNew(wall.id)) };
  };
  let near = candidates();
  for (const vertex of Object.values(plain.vertices)) {
    const find = () => wallNear(plain, vertex, vertex.id, moved.has(vertex.id) ? near.forMoved : near.forRest);
    for (let hit = find(); hit; hit = find()) {
      const { start, end } = ends(plain, hit);
      if (moved.has(vertex.id)) moveVertices(floor, new Map([[vertex.id, nearestOnSegment(vertex, start, end).point]]));
      splitWall(ctx, floor, hit.id, vertex.id);
      plain = current(floor);
      near = candidates();
    }
  }
  const byEnds = new Map<string, Wall>();
  for (const wall of Object.values(plain.walls)) {
    const key = [wall.startId, wall.endId].sort().join(' ');
    const twin = byEnds.get(key);
    if (!twin) {
      byEnds.set(key, wall);
      continue;
    }
    const [kept, removed] = movedWalls.has(twin.id) ? [wall, twin] : [twin, wall];
    const length = lengthOf(floor, kept);
    if (removed.startId !== kept.startId) turnItems(floor, removed.id, length);
    for (const place of hangingOn(floor, removed.id)) place.wallId = kept.id;
    for (const opening of openingsOn(floor, removed.id)) {
      opening.wallId = kept.id;
      if (removed.startId === kept.startId) continue;
      opening.offset = roundToStore(Math.max(0, length - opening.offset - opening.width));
      turnRound(opening);
      turnInside(floor, opening);
    }
    Reflect.deleteProperty(floor.walls, removed.id);
    ctx.lineage.set(removed.id, kept.id);
    byEnds.set(key, kept);
  }
}

export function deleteWall(floor: FloorDraft, id: WallId) {
  const wall = getWall(floor, id);
  for (const opening of openingsOn(floor, id)) Reflect.deleteProperty(floor.openings, opening.id);
  const corners = [wall.startId, wall.endId];
  Reflect.deleteProperty(floor.walls, id);
  for (const corner of corners) {
    if (wallsAt(floor, corner).length === 0) Reflect.deleteProperty(floor.vertices, corner);
  }
}

/**
 * Fills an empty floor from another, giving everything a new ID. 'outer' takes only walls with a room on
 * exactly one side, and joins the pieces left where partitions met them. 'all' also takes openings and room names.
 */
export function copyWalls(ctx: EditContext, source: Floor, target: Floor, what: 'outer' | 'all') {
  const derived = deriveFloor(source);
  const isOuter = (id: WallId) => {
    const wall = derived.walls.get(id);
    return wall !== undefined && (wall.leftRoom === null) !== (wall.rightRoom === null);
  };
  const vertices = new Map<VertexId, VertexId>();
  const copyVertex = (id: VertexId): VertexId => {
    const known = vertices.get(id);
    if (known) return known;
    const { x, y } = getVertex(source, id);
    const copy: VertexId = `vertex_${ctx.unique()}`;
    target.vertices[copy] = { id: copy, x, y };
    vertices.set(id, copy);
    return copy;
  };
  const walls = new Map<WallId, WallId>();
  for (const wall of Object.values(source.walls)) {
    if (what === 'outer' && !isOuter(wall.id)) continue;
    const id: WallId = `wall_${ctx.unique()}`;
    target.walls[id] = { ...wall, locked: false, id, startId: copyVertex(wall.startId), endId: copyVertex(wall.endId) };
    walls.set(wall.id, id);
  }
  if (what === 'outer') {
    for (const id of vertices.values()) if (canJoinAt(target, id)) joinAt(ctx, target, id);
    return;
  }
  const openings = new Map<OpeningId, OpeningId>();
  for (const opening of Object.values(source.openings)) {
    const id: OpeningId = `opening_${ctx.unique()}`;
    openings.set(opening.id, id);
    target.openings[id] = { ...opening, locked: false, id, wallId: walls.get(opening.wallId) ?? opening.wallId };
  }
  const rooms = new Map<RoomId, RoomId>();
  for (const roomId of activeRooms(source).keys()) {
    const room = source.rooms[roomId];
    if (!room) continue;
    const id: RoomId = `room_${ctx.unique()}`;
    const idOf = (wall: WallId) => walls.get(wall);
    rooms.set(roomId, id);
    target.rooms[id] = { ...room, id, floorFinish: remapOrigin(room.floorFinish, idOf), ceilingFinish: remapOrigin(room.ceilingFinish, idOf), boundary: room.boundary.map((wall) => walls.get(wall) ?? wall) };
  }
  const elements = new Map<ElementId, ElementId>(Object.values(source.elements).map(({ id }) => [id, `element_${ctx.unique()}`]));
  for (const element of Object.values(source.elements)) {
    const id = elements.get(element.id);
    const copy = remapElement(element, { room: (each) => rooms.get(each), wall: (each) => walls.get(each), opening: (each) => openings.get(each), element: (each) => elements.get(each) });
    if (!id) continue;
    if (!copy) {
      elements.delete(element.id);
      continue;
    }
    target.elements[id] = { ...copy, id, locked: false };
  }
  for (const group of Object.values(source.groups)) {
    const id: GroupId = `group_${ctx.unique()}`;
    const members = group.members.flatMap((member) => walls.get(member as WallId) ?? openings.get(member as OpeningId) ?? elements.get(member as ElementId) ?? []);
    if (members.length > 1) target.groups[id] = { ...group, id, members };
  }
}

/** How far along a wall a point lies, from the wall's start. */
export function positionAlong(wall: { start: Point; direction: Point }, point: Point): number {
  return dot(subtract(point, wall.start), wall.direction);
}
