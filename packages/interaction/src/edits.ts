import {
  EPS_LENGTH, along, boundsOf, centreOf, cross, deriveFloor, distance, dot, leftOf, placeOnWall, unit, type Bounds, type Point,
} from '@house/geometry';
import {
  activeRooms, copyFragment, lengthText,
  type DisplayUnit, type Floor, type FloorId, type Fragment, type Opening, type OpeningId, type RoomId, type SingleCommand, type WallId,
} from '@house/model';
import { groupOf, outlineOf, type Selection } from './selection.ts';

/** An edit ready to run, or the reason it cannot be made. */
export type Plan = { ok: true; commands: SingleCommand[] } | { ok: false; message: string; entityIds: string[] };

const plan = (...commands: SingleCommand[]): Plan => ({ ok: true, commands });
const refuse = (message: string, ...entityIds: string[]): Plan => ({ ok: false, message, entityIds });
const PARALLEL = 1e-3;
const ORIGIN = { x: 0, y: 0 };

/** A room is moved, copied or turned through the walls around it. */
export function wallsIn(floor: Floor, items: readonly Selection[]): WallId[] {
  return [...new Set(items.flatMap((item): WallId[] => {
    if (item.kind === 'wall') return [item.id];
    return item.kind === 'room' ? ((activeRooms(floor).get(item.id)?.boundary ?? []) as WallId[]) : [];
  }))];
}

/** Openings that are not carried along by a selected wall. */
function looseOpenings(floor: Floor, items: readonly Selection[]): Opening[] {
  const walls = new Set<string>(wallsIn(floor, items));
  return items.flatMap((item) => {
    const opening = item.kind === 'opening' ? floor.openings[item.id] : undefined;
    return opening && !walls.has(opening.wallId) ? [opening] : [];
  });
}

export function boundsOfItems(floor: Floor, items: readonly Selection[]): Bounds | null {
  const walls = wallsIn(floor, items).map((id): Selection => ({ kind: 'wall', id }));
  return boundsOf([...walls, ...items.filter((item) => item.kind !== 'room')].flatMap((item) => outlineOf(floor, item)));
}

export function planMove(floor: Floor, items: readonly Selection[], by: Point): Plan {
  const [only] = items;
  if (items.length === 1 && only?.kind === 'vertex') {
    const vertex = floor.vertices[only.id];
    return vertex ? plan({ type: 'vertex.move', floorId: floor.id, vertexId: only.id, to: { x: vertex.x + by.x, y: vertex.y + by.y } }) : refuse('That corner no longer exists.');
  }
  if (items.length === 1 && only?.kind === 'image') {
    const origin = floor.underlay?.origin;
    return origin ? plan({ type: 'image.update', floorId: floor.id, origin: { x: origin.x + by.x, y: origin.y + by.y } }) : refuse('This floor has no plan image.');
  }
  if (items.length === 1 && only?.kind === 'wall' && isJoined(floor, only.id)) {
    // Moving a joined wall along itself would tilt its neighbours, so only the sideways part counts.
    const wall = deriveFloor(floor).walls.get(only.id);
    const sideways = wall ? dot(by, leftOf(wall.direction)) : 0;
    if (Math.abs(sideways) < EPS_LENGTH) return refuse('This wall is joined to others, so it only moves sideways.');
    return plan({ type: 'wall.move', floorId: floor.id, wallId: only.id, sideways });
  }
  const commands: SingleCommand[] = [];
  const wallIds = wallsIn(floor, items);
  if (wallIds.length > 0) commands.push({ type: 'walls.transform', floorId: floor.id, wallIds, by, angle: 0, about: ORIGIN });
  const derived = deriveFloor(floor);
  for (const opening of looseOpenings(floor, items)) {
    const wall = derived.openings.get(opening.id)?.wall;
    if (wall) commands.push({ type: 'opening.update', floorId: floor.id, openingId: opening.id, offset: Math.max(0, opening.offset + dot(by, wall.direction)) });
  }
  return commands.length > 0 ? plan(...commands) : refuse('Nothing here can be moved.');
}

export function isJoined(floor: Floor, id: WallId): boolean {
  const wall = floor.walls[id];
  if (!wall) return false;
  const ends = [wall.startId, wall.endId];
  return Object.values(floor.walls).some((each) => each.id !== id && (ends.includes(each.startId) || ends.includes(each.endId)));
}

/** Slides an opening along its wall, and a window up or down as well. It stops at corners and at other openings. */
export function planSlide(floor: Floor, id: OpeningId, by: number, up: number, grid: number | null): Plan {
  const opening = floor.openings[id];
  const wall = opening && floor.walls[opening.wallId];
  if (!opening || !wall) return refuse('That door or window no longer exists.');
  const step = (value: number) => (grid ? Math.round(value / grid) * grid : value);
  const offset = by === 0 ? opening.offset : placeOnWall(deriveFloor(floor), wall.id, step(opening.offset + by), opening.width, id) ?? opening.offset;
  const sill = opening.kind === 'window' && up !== 0 ? Math.max(0, Math.min(wall.height - opening.height, step(opening.sill + up))) : opening.sill;
  return plan({ type: 'opening.update', floorId: floor.id, openingId: id, offset, sill });
}

/** Moves items by a distance rounded to the grid. A joined wall is rounded across, which is the way it moves. */
export function planDrag(floor: Floor, items: readonly Selection[], by: Point, grid: number | null): Plan {
  const step = (value: number) => (grid ? Math.round(value / grid) * grid : value);
  const [only] = items;
  const wall = items.length === 1 && only?.kind === 'wall' && isJoined(floor, only.id) ? deriveFloor(floor).walls.get(only.id) : undefined;
  if (!wall) return planMove(floor, items, { x: step(by.x), y: step(by.y) });
  return plan({ type: 'wall.move', floorId: floor.id, wallId: wall.id as WallId, sideways: step(dot(by, leftOf(wall.direction))) });
}

/** Turns walls anticlockwise, around the middle of the selection unless a point is given. */
export function planTurn(floor: Floor, items: readonly Selection[], angle: number, about?: Point): Plan {
  const wallIds = wallsIn(floor, items);
  const box = boundsOfItems(floor, items);
  if (wallIds.length === 0 || !box) return refuse('Select walls or a room to turn. Doors and windows turn with their wall.');
  const [loose] = looseOpenings(floor, items);
  if (loose) return refuse('A door or window turns with its wall. Select the wall as well.', loose.id);
  return plan({ type: 'walls.transform', floorId: floor.id, wallIds, by: ORIGIN, angle, about: about ?? centreOf(box) });
}

export function planDuplicate(floor: Floor, items: readonly Selection[], by: Point): Plan {
  const commands: SingleCommand[] = [];
  const fragment = copyFragment(floor, wallsIn(floor, items));
  if (fragment) commands.push({ type: 'fragment.add', floorId: floor.id, fragment, by });
  const derived = deriveFloor(floor);
  for (const opening of looseOpenings(floor, items)) {
    const wall = derived.openings.get(opening.id)?.wall;
    if (wall) commands.push(addOpening(floor.id, opening.wallId, opening, opening.offset + dot(by, wall.direction)));
  }
  return commands.length > 0 ? plan(...commands) : refuse('Nothing here can be duplicated.');
}

type OpeningCopy = Pick<Opening, 'kind' | 'width' | 'height' | 'sill' | 'materialId'> & { hinge?: 'start' | 'end'; swingSide?: 'left' | 'right' };
const addOpening = (floorId: FloorId, wallId: WallId, { kind, width, height, sill, materialId, hinge, swingSide }: OpeningCopy, offset: number): SingleCommand => ({
  type: 'opening.add', floorId, wallId, kind, width, height, sill, materialId, offset: Math.max(0, offset), ...(hinge ? { hinge } : {}), ...(swingSide ? { swingSide } : {}),
});

/** Where a duplicate goes when no place was given: beside the walls, or in the next free space on the wall. */
export function planDuplicateBeside(floor: Floor, items: readonly Selection[], unit: DisplayUnit): Plan {
  const box = boundsOfItems(floor, items);
  if (wallsIn(floor, items).length > 0 && box) return planDuplicate(floor, items, { x: box.maxX - box.minX + 1000, y: 0 });
  const [opening, second] = looseOpenings(floor, items);
  if (!opening) return refuse('Nothing here can be duplicated.');
  if (second) {
    // Several openings keep their spacing, so they move along by their whole extent.
    const own = looseOpenings(floor, items).filter((each) => each.wallId === opening.wallId);
    const wall = deriveFloor(floor).walls.get(opening.wallId);
    if (own.length < looseOpenings(floor, items).length || !wall) return refuse('Select openings on one wall to duplicate them, or select the walls.');
    const span = Math.max(...own.map((each) => each.offset + each.width)) - Math.min(...own.map((each) => each.offset));
    return planDuplicate(floor, items, { x: wall.direction.x * (span + 100), y: wall.direction.y * (span + 100) });
  }
  return planOpeningOn(floor, opening, opening.wallId, opening.offset + opening.width + 100, unit);
}

/** Puts a copy of an opening on a wall, in the free space nearest to where it is wanted. */
function planOpeningOn(floor: Floor, copy: OpeningCopy, wallId: WallId, wanted: number, unit: DisplayUnit): Plan {
  const derived = deriveFloor(floor);
  const wall = derived.walls.get(wallId);
  if (!wall) return refuse('That wall no longer exists.');
  const offset = placeOnWall(derived, wallId, wanted, copy.width);
  if (offset !== null) return plan(addOpening(floor.id, wallId, copy, offset));
  const usable = Math.max(0, wall.usable.to - wall.usable.from);
  return refuse(`The ${copy.kind} is ${lengthText(copy.width, unit)} wide and does not fit. This wall has ${lengthText(usable, unit)} of usable length, including its other openings.`, wallId);
}

// ---- Copy and paste --------------------------------------------------------

export interface Clip {
  floorId: FloorId;
  fragment: Fragment | null;
  /** Openings copied without their wall. */
  openings: { copy: OpeningCopy; wallId: WallId; offset: number }[];
  bounds: Bounds;
}

export function copyItems(floor: Floor, items: readonly Selection[]): Clip | null {
  const bounds = boundsOfItems(floor, items);
  const fragment = copyFragment(floor, wallsIn(floor, items));
  const openings = looseOpenings(floor, items).map((opening) => ({ copy: opening, wallId: opening.wallId, offset: opening.offset }));
  return bounds && (fragment || openings.length > 0) ? { floorId: floor.id, fragment, openings, bounds } : null;
}

/**
 * Walls go to the pointer, or to the same place on another floor. Openings go on the selected wall,
 * the wall under the pointer, or their own wall.
 */
export function planPaste(floor: Floor, clip: Clip, target: { at: Point | null; wallId: WallId | null }, unit: DisplayUnit): Plan {
  if (clip.fragment) {
    const middle = centreOf(clip.bounds);
    const sameFloor = clip.floorId === floor.id;
    const by = !sameFloor ? ORIGIN : target.at ? { x: target.at.x - middle.x, y: target.at.y - middle.y } : { x: clip.bounds.maxX - clip.bounds.minX + 1000, y: 0 };
    return plan({ type: 'fragment.add', floorId: floor.id, fragment: clip.fragment, by });
  }
  const [first] = clip.openings;
  if (!first) return refuse('There is nothing to paste.');
  const wallId = target.wallId ?? (first.wallId in floor.walls ? first.wallId : null);
  if (!wallId) return refuse('Select a wall to paste onto.');
  if (clip.openings.length === 1) {
    const wall = deriveFloor(floor).walls.get(wallId);
    const wanted = target.at && wall ? dot({ x: target.at.x - wall.start.x, y: target.at.y - wall.start.y }, wall.direction) - first.copy.width / 2 : first.offset;
    return planOpeningOn(floor, first.copy, wallId, wanted, unit);
  }
  if (new Set(clip.openings.map((each) => each.wallId)).size > 1) return refuse('These openings came from different walls. Copy their walls as well, or paste one at a time.');
  return plan(...clip.openings.map(({ copy, offset }) => addOpening(floor.id, wallId, copy, offset)));
}

// ---- Deleting --------------------------------------------------------------

export const MANY_ITEMS = 10;

export interface Deletion {
  commands: SingleCommand[];
  /** What was deleted, for the message afterwards. */
  summary: string;
  /** Asked first if the change is a large one. */
  question: { title: string; detail: string } | null;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const list = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}`);

export function planDelete(floor: Floor, items: readonly Selection[]): Deletion | { message: string } {
  const floorId = floor.id;
  const [only] = items;
  if (!only) return { message: 'Nothing is selected.' };
  if (items.length === 1 && only.kind === 'vertex') return { commands: [{ type: 'vertex.join', floorId, vertexId: only.id }], summary: 'Joined two walls into one', question: null };
  if (items.length === 1 && only.kind === 'image') return { commands: [{ type: 'image.remove', floorId }], summary: 'Removed the plan image', question: null };

  const rooms = activeRooms(floor);
  const chosenRooms = items.flatMap((item) => (item.kind === 'room' ? [item.id] : []));
  const chosen = new Set<string>(items.flatMap((item) => (item.kind === 'wall' ? [item.id] : [])));
  // A wall shared with a room that stays is kept.
  const staying = new Set([...rooms].filter(([id]) => !chosenRooms.includes(id)).flatMap(([, room]) => room.boundary));
  const walls = wallsIn(floor, items).filter((id) => chosen.has(id) || !staying.has(id));
  const loose = looseOpenings(floor, items).filter((opening) => !walls.includes(opening.wallId));
  if (walls.length + loose.length === 0) return { message: 'Every wall around this room also belongs to another room. Delete a wall to join them.' };

  const gone = new Set<string>(walls);
  const carried = Object.values(floor.openings).filter((opening) => gone.has(opening.wallId));
  const openings = [...loose, ...carried];
  const doors = openings.filter((opening) => opening.kind === 'door').length;
  const parts = [walls.length > 0 && count(walls.length, 'wall'), doors > 0 && count(doors, 'door'), openings.length > doors && count(openings.length - doors, 'window')].filter((part) => part !== false);
  const summary = `Deleted ${list(parts)}`;
  const opened = [...rooms].filter(([, room]) => room.boundary.some((id) => gone.has(id))).map(([id]) => floor.rooms[id]?.name ?? '');

  const roomName = chosenRooms.length === 1 ? floor.rooms[chosenRooms[0] ?? 'room_none']?.name : undefined;
  const title = chosenRooms.length > 0 ? `Delete ${roomName ?? count(chosenRooms.length, 'room')}?` : `Delete ${list(parts)}?`;
  const effects = [
    chosenRooms.length > 0 && `This deletes ${list(parts)}.${staying.size > 0 && wallsIn(floor, items).length > walls.length ? ' Walls shared with other rooms stay.' : ''}`,
    chosenRooms.length === 0 && opened.length > 0 && `${list(opened)} will no longer be enclosed.`,
    chosenRooms.length === 0 && carried.length > 0 && 'Doors and windows go with their walls.',
  ].filter((part) => part !== false);
  const large = chosenRooms.length > 0 || opened.length > 0 || carried.length > 0 || walls.length + loose.length > MANY_ITEMS;
  return {
    commands: [
      ...loose.map((opening): SingleCommand => ({ type: 'opening.delete', floorId, openingId: opening.id })),
      ...walls.map((wallId): SingleCommand => ({ type: 'wall.delete', floorId, wallId })),
    ],
    summary,
    question: large ? { title, detail: [...effects, 'You can undo this until you close the project.'].join(' ') } : null,
  };
}

// ---- Align and distribute --------------------------------------------------

export type Alignment = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';

/** Items that keep their places relative to each other: a whole group, or one item. */
function unitsOf(floor: Floor, items: readonly Selection[]): Selection[][] {
  const units = new Map<string, Selection[]>();
  for (const item of items) {
    if (item.kind === 'vertex' || item.kind === 'image') continue;
    const key = groupOf(floor, item)?.id ?? item.id;
    units.set(key, [...(units.get(key) ?? []), item]);
  }
  return [...units.values()];
}
export const unitCount = (floor: Floor, items: readonly Selection[]) => unitsOf(floor, items).length;

function moveUnits(floor: Floor, moves: { unit: Selection[]; by: Point }[]): Plan {
  const commands: SingleCommand[] = [];
  const derived = deriveFloor(floor);
  for (const { unit, by } of moves) {
    if (Math.hypot(by.x, by.y) < 1e-6) continue;
    for (const opening of looseOpenings(floor, unit)) {
      const wall = derived.openings.get(opening.id)?.wall;
      if (wall && Math.abs(cross(by, wall.direction)) > PARALLEL * Math.hypot(by.x, by.y)) {
        return refuse(`This ${opening.kind} can only move along its own wall, which runs the other way.`, opening.id);
      }
    }
    const step = planMove(floor, unit, by);
    if (!step.ok) return step;
    commands.push(...step.commands);
  }
  return commands.length > 0 ? plan(...commands) : refuse('These items are already lined up.');
}

export function planAlign(floor: Floor, items: readonly Selection[], to: Alignment): Plan {
  const whole = boundsOfItems(floor, items);
  const units = unitsOf(floor, items);
  if (!whole || units.length < 2) return refuse('Select at least two items to align.');
  const middle = centreOf(whole);
  return moveUnits(floor, units.map((unit) => {
    const box = boundsOfItems(floor, unit) ?? whole;
    const own = centreOf(box);
    const by = {
      left: { x: whole.minX - box.minX, y: 0 }, centre: { x: middle.x - own.x, y: 0 }, right: { x: whole.maxX - box.maxX, y: 0 },
      top: { x: 0, y: whole.maxY - box.maxY }, middle: { x: 0, y: middle.y - own.y }, bottom: { x: 0, y: whole.minY - box.minY },
    }[to];
    return { unit, by };
  }));
}

/** Makes the gaps between items equal. The two outer items stay where they are. */
export function planDistribute(floor: Floor, items: readonly Selection[], axis: 'x' | 'y'): Plan {
  const units = unitsOf(floor, items).flatMap((unit) => {
    const box = boundsOfItems(floor, unit);
    if (!box) return [];
    return [axis === 'x' ? { unit, from: box.minX, size: box.maxX - box.minX } : { unit, from: box.minY, size: box.maxY - box.minY }];
  }).sort((a, b) => a.from + a.size / 2 - (b.from + b.size / 2));
  const [first, last] = [units[0], units.at(-1)];
  if (!first || !last || units.length < 3) return refuse('Select at least three items to space evenly.');
  const used = units.reduce((sum, each) => sum + each.size, 0);
  const gap = (last.from + last.size - first.from - used) / (units.length - 1);
  if (gap < 0) return refuse('There is not enough room between the outer items for equal gaps.');
  let at = first.from;
  return moveUnits(floor, units.map(({ unit, from, size }) => {
    const move = at - from;
    at += size + gap;
    return { unit, by: axis === 'x' ? { x: move, y: 0 } : { x: 0, y: move } };
  }));
}

// ---- Locks, groups and places to measure from ------------------------------

export const lockable = (items: readonly Selection[]) => items.flatMap((item): (WallId | OpeningId)[] => (item.kind === 'wall' || item.kind === 'opening' ? [item.id] : []));

export function isLocked(floor: Floor, item: Selection): boolean {
  if (item.kind === 'wall') return floor.walls[item.id]?.locked ?? false;
  return item.kind === 'opening' && (floor.openings[item.id]?.locked ?? false);
}

export interface Reference {
  key: string;
  name: string;
  at: Point;
}

/** Points that a position can be measured from. The result is a position, not a lasting link. */
export function references(floor: Floor, without: readonly Selection[] = []): Reference[] {
  const own = new Set<string>(wallsIn(floor, without));
  for (const item of without) if (item.kind === 'vertex') own.add(item.id);
  const moving = new Set<string>(Object.values(floor.walls).filter((wall) => own.has(wall.id)).flatMap((wall) => [wall.startId, wall.endId]));
  const rooms = [...activeRooms(floor)]
    .filter(([, room]) => !room.boundary.some((id) => own.has(id)))
    .flatMap(([id, room]) => {
      const box = boundsOf(room.net[0] ?? []);
      const name = floor.rooms[id]?.name ?? 'Room';
      if (!box) return [];
      return [
        { key: `${id} centre`, name: `${name}, centre`, at: centreOf(box) },
        { key: `${id} corner`, name: `${name}, bottom left inside`, at: { x: box.minX, y: box.minY } },
      ];
    });
  const corners = Object.values(floor.vertices)
    .filter((vertex) => !moving.has(vertex.id) && !own.has(vertex.id))
    .map((vertex, index) => ({ key: vertex.id, name: `Corner ${index + 1} (${Math.round(vertex.x)}, ${Math.round(vertex.y)})`, at: { x: vertex.x, y: vertex.y } }));
  return [{ key: 'origin', name: 'Plan origin', at: ORIGIN }, ...rooms, ...corners];
}

/** The clear space on each side of an opening, to a corner or the next opening. */
export function clearanceOnWall(floor: Floor, id: OpeningId): { before: number; after: number; from: Point; to: Point } | null {
  const derived = deriveFloor(floor);
  const opening = derived.openings.get(id);
  if (!opening) return null;
  const { wall, offset, width } = opening;
  const others = [...derived.openings.values()].filter((each) => each.wall.id === wall.id && each.id !== id);
  const start = Math.max(wall.usable.from, ...others.filter((each) => each.offset < offset).map((each) => each.offset + each.width));
  const end = Math.min(wall.usable.to, ...others.filter((each) => each.offset > offset).map((each) => each.offset));
  return { before: offset - start, after: end - offset - width, from: along(wall.start, wall.direction, start), to: along(wall.start, wall.direction, end) };
}

/** Walls that face this one, with the clear distance between their faces. */
export function facingWalls(floor: Floor, id: WallId): { id: WallId; gap: number; /** 1 if it is on the left. */ side: 1 | -1 }[] {
  const { walls } = deriveFloor(floor);
  const own = walls.get(id);
  if (!own) return [];
  const normal = leftOf(own.direction);
  return [...walls.values()].flatMap((wall) => {
    if (wall.id === id || Math.abs(cross(own.direction, wall.direction)) > PARALLEL) return [];
    const from = { x: wall.start.x - own.start.x, y: wall.start.y - own.start.y };
    const to = { x: wall.end.x - own.start.x, y: wall.end.y - own.start.y };
    const [u, v] = [dot(from, own.direction), dot(to, own.direction)];
    const overlap = Math.min(own.centreLength, Math.max(u, v)) - Math.max(0, Math.min(u, v));
    const apart = dot(from, normal);
    const gap = Math.abs(apart) - (own.thickness + wall.thickness) / 2;
    return overlap > EPS_LENGTH && gap > EPS_LENGTH ? [{ id: wall.id as WallId, gap, side: apart > 0 ? 1 as const : -1 as const }] : [];
  }).sort((a, b) => a.gap - b.gap);
}

export interface RoomSide { size: number; wallId: WallId; /** Moving the wall by this sideways makes the room 1 mm larger. */ outwards: 1 | -1 }

/** Width and depth of a four-sided room with square corners, and the wall that moves when each is typed. */
export function roomSize(floor: Floor, id: RoomId): { width: RoomSide; depth: RoomSide } | null {
  const room = activeRooms(floor).get(id);
  const ring = room?.net[0];
  if (!room || !ring || room.net.length > 1) return null;
  const corners = ring.filter((at, index) => {
    const [before, after] = [ring[(index + ring.length - 1) % ring.length] ?? at, ring[(index + 1) % ring.length] ?? at];
    return Math.abs(cross(unit({ x: at.x - before.x, y: at.y - before.y }), unit({ x: after.x - at.x, y: after.y - at.y }))) > PARALLEL;
  });
  const sides = corners.map((from, index) => {
    const to = corners[(index + 1) % 4] ?? from;
    return { from, to, direction: unit({ x: to.x - from.x, y: to.y - from.y }), size: distance(from, to) };
  });
  if (sides.length !== 4 || sides.some((side, index) => Math.abs(dot(side.direction, sides[(index + 1) % 4]?.direction ?? side.direction)) > PARALLEL)) return null;
  // The outline runs anticlockwise, so the side heading most nearly right is the bottom one.
  const bottom = sides.reduce((best, side, index) => (side.direction.x > (sides[best]?.direction.x ?? -2) + 1e-9 ? index : best), 0);
  const [base, right, top] = [sides[bottom], sides[(bottom + 1) % 4], sides[(bottom + 2) % 4]];
  if (!base || !right || !top) return null;
  const wallAt = (side: typeof base): Omit<RoomSide, 'size'> | null => {
    const middle = { x: (side.from.x + side.to.x) / 2, y: (side.from.y + side.to.y) / 2 };
    const { walls } = deriveFloor(floor);
    for (const wallId of room.boundary) {
      const wall = walls.get(wallId);
      if (!wall || Math.abs(cross(wall.direction, side.direction)) > PARALLEL) continue;
      const apart = dot({ x: middle.x - wall.start.x, y: middle.y - wall.start.y }, leftOf(wall.direction));
      if (Math.abs(Math.abs(apart) - wall.thickness / 2) > EPS_LENGTH) continue;
      // The room is on the side of the wall that its face is on.
      return { wallId: wall.id as WallId, outwards: apart > 0 ? -1 : 1 };
    }
    return null;
  };
  const [forWidth, forDepth] = [wallAt(right), wallAt(top)];
  return forWidth && forDepth ? { width: { size: base.size, ...forWidth }, depth: { size: right.size, ...forDepth } } : null;
}

/** How a wall is named in lists. */
export const wallNumber = (floor: Floor, id: WallId) => Object.keys(floor.walls).indexOf(id) + 1;

export const spanOf = (a: Point, b: Point) => ({ length: distance(a, b), across: Math.abs(b.x - a.x), up: Math.abs(b.y - a.y) });
