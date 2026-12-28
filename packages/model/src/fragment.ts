import { EPS_LENGTH, MERGE_DISTANCE, along, cross, deriveFloor, deriveStructure, distance, dot, insideRings, nearestOnSegment, roundToStore, unit, type Point } from '@house/geometry';
import { current } from 'immer';
import { z } from 'zod';
import { copyName } from './create.ts';
import { freeAt, itemFrame, type Remap } from './items.ts';
import { attachAgain, floorAt, itemBase } from './levels.ts';
import { areaRings, placeElement } from './elements.ts';
import { remapElement, remapOrigin } from './finishes.ts';
import { materialId, type ElementId, type GroupId, type OpeningId, type RoomId, type WallId } from './ids.ts';
import { Refusal } from './refusal.ts';
import { DEFAULT_ROOM_NAME, activeRooms, finishesOf } from './rooms.ts';
import { MAX_NAME_LENGTH, buildSchema, cutoutSchema, doorSchema, elementSchema, faceSchema, finishSchema, windowSchema, type CutoutSpec, type DoorSpec, type Floor, type Opening, type WindowSpec } from './schema.ts';
import { addWall, buildOf, nameOf, positionAlong, turnRound, type EditContext, type FloorDraft } from './topology.ts';

const point = z.strictObject({ x: z.number(), y: z.number() });
const size = z.number().positive();
const place = z.number().int().min(0);

/** Part of a plan with no IDs, so that it can be placed anywhere, any number of times. */
export const fragmentSchema = z.strictObject({
  walls: z.array(z.strictObject({ from: point, to: point, thickness: size, height: size, left: faceSchema, right: faceSchema, ...buildSchema.shape, dividesRooms: z.boolean() })),
  openings: z.array(z.strictObject({
    /** The middle of the opening on the plan, and which way its wall runs. */
    at: point, direction: point, kind: z.enum(['door', 'window', 'cutout']), width: size, height: size, sill: z.number().min(0),
    hinge: z.enum(['start', 'end']), swingSide: z.enum(['left', 'right']), materialId: materialId.nullable(), spec: z.union([doorSchema, windowSchema, cutoutSchema]),
  })),
  /** What they are attached to is known by its place in its list, as `room_0`, `wall_0` or `element_0`. */
  elements: z.array(elementSchema),
  /** Items copied without what they were attached to. They look for something like it where they are put. */
  loose: z.array(z.strictObject({ element: place, was: z.enum(['wall', 'opening', 'item', 'beam']) })).optional(),
  rooms: z.array(z.strictObject({ name: z.string().nullable(), at: point, floorFinish: finishSchema.nullable(), ceilingFinish: finishSchema.nullable(), ceilingHeight: size.nullable() })),
  groups: z.array(z.strictObject({ name: z.string(), walls: z.array(place), openings: z.array(place), elements: z.array(place) })),
});
export type Fragment = z.infer<typeof fragmentSchema>;

/** Copies walls with everything on them, and the names of rooms they fully enclose. */
export function copyFragment(floor: Floor, wallIds: readonly WallId[], elementIds: readonly ElementId[] = []): Fragment | null {
  const derived = deriveFloor(floor);
  const walls = [...new Set(wallIds)].filter((id) => derived.walls.has(id));
  const elements = [...new Set(elementIds)].flatMap((id) => floor.elements[id] ?? []);
  if (walls.length + elements.length === 0) return null;
  const own = new Set<string>(walls);
  const openings = Object.values(floor.openings).filter((opening) => own.has(opening.wallId));
  const rooms = [...activeRooms(floor)].filter(([id, room]) => floor.rooms[id] && room.boundary.every((each) => own.has(each)));
  const wallOf = (wall: WallId): WallId | undefined => (own.has(wall) ? `wall_${walls.indexOf(wall)}` : undefined);
  const placeIn = (list: readonly { id: string }[], id: string) => {
    const at = list.findIndex((each) => each.id === id);
    return at < 0 ? undefined : at;
  };
  const ids: Remap = {
    room: () => undefined, wall: wallOf,
    opening: (id) => (placeIn(openings, id) === undefined ? undefined : `opening_${placeIn(openings, id)}`),
    element: (id) => (placeIn(elements, id) === undefined ? undefined : `element_${placeIn(elements, id)}`),
  };
  const loose: NonNullable<Fragment['loose']> = [];
  return {
    loose,
    walls: walls.flatMap((id) => {
      const [wall, stored] = [derived.walls.get(id), floor.walls[id]];
      return wall && stored ? [{ from: { x: wall.start.x, y: wall.start.y }, to: { x: wall.end.x, y: wall.end.y }, thickness: stored.thickness, height: stored.height, left: stored.left, right: stored.right, ...buildOf(stored) }] : [];
    }),
    openings: openings.flatMap(({ id, kind, width, height, sill, materialId: made, spec, ...rest }) => {
      const found = derived.openings.get(id);
      if (!found) return [];
      const { wall, offset } = found;
      const door = 'hinge' in rest ? { hinge: rest.hinge, swingSide: rest.swingSide } : { hinge: 'start' as const, swingSide: 'left' as const };
      return [{ at: along(wall.start, wall.direction, offset + width / 2), direction: wall.direction, kind, width, height, sill, materialId: made, spec, ...door }];
    }),
    rooms: rooms.flatMap(([id, room]) => {
      const record = floor.rooms[id];
      if (!record) return [];
      return [{ name: DEFAULT_ROOM_NAME.test(record.name) ? null : record.name, at: { x: room.label.x, y: room.label.y }, ...remapped(finishesOf(record), wallOf) }];
    }),
    elements: elements.flatMap((element, index) => {
      if (element.kind === 'item') {
        const copy = remapElement(element, ids);
        const frame = itemFrame(floor, element);
        const { on } = element.place;
        if (copy || !frame || on === 'floor' || on === 'ceiling') return copy ?? element;
        loose.push({ element: index, was: on });
        return { ...element, place: { on: 'floor' as const, ...freeAt(frame), height: roundToStore(itemBase(floor, element) - floorAt(floor, frame.at)) } };
      }
      const at = 'outline' in element && element.outline.kind === 'room' ? element.outline.roomId : null;
      const place = rooms.findIndex(([id]) => id === at);
      const ring = 'outline' in element && place < 0 ? areaRings(floor, element.outline)?.[0] : undefined;
      // Without its room, an element that covered one keeps the shape it has now.
      const free = 'outline' in element && ring ? { ...element, outline: { kind: 'polygon' as const, points: ring.map(({ x, y }) => ({ x, y })) } } : element;
      return remapElement(free, { ...ids, room: () => (place < 0 ? undefined : `room_${place}`) }) ?? [];
    }),
    groups: Object.values(floor.groups).flatMap(({ name, members }) => {
      const group = { name, walls: members.map((id) => walls.indexOf(id as WallId)).filter((at) => at >= 0), openings: members.map((id) => openings.findIndex((each) => each.id === id)).filter((at) => at >= 0), elements: members.map((id) => elements.findIndex((each) => each.id === id)).filter((at) => at >= 0) };
      return group.walls.length + group.openings.length + group.elements.length === members.length ? [group] : [];
    }),
  };
}

export function addFragment(ctx: EditContext, floor: FloorDraft, fragment: Fragment, by: Point) {
  const moved = ({ x, y }: Point) => ({ x: x + by.x, y: y + by.y });
  const walls = fragment.walls.map((wall) => {
    const ids = addWall(ctx, floor, moved(wall.from), moved(wall.to), wall.thickness, wall.height, { construction: wall.construction, frame: wall.frame, glass: wall.glass }, wall.dividesRooms);
    for (const id of ids) Object.assign(floor.walls[id] ?? {}, { left: wall.left, right: wall.right });
    return ids;
  });
  if (fragment.walls.length > 0 && walls.every((ids) => ids.length === 0)) throw new Refusal('blocked', 'There are already walls here.');

  const openings = fragment.openings.map(({ at, direction, hinge, swingSide, spec, ...rest }) => {
    const host = hostWall(current(floor), moved(at), unit(direction), rest.width);
    if (!host) throw new Refusal('blocked', `There is no single wall here for the ${nameOf(rest)}.`);
    const id: OpeningId = `opening_${ctx.unique()}`;
    const base = { ...rest, id, wallId: host.id, offset: roundToStore(Math.max(0, host.middle - rest.width / 2)), locked: false };
    const opening = withSpec(base, rest.kind, spec, hinge, swingSide);
    if (host.reversed) turnRound(opening);
    floor.openings[id] = opening;
    return id;
  });

  const plain = current(floor);
  const enclosed = deriveStructure(plain).rooms.filter((room) => !room.tooNarrow);
  const names = new Set([...activeRooms(plain).keys()].map((id) => plain.rooms[id]?.name));
  const wallOf = (wall: WallId) => walls[Number(wall.slice('wall_'.length))]?.[0];
  const made: (RoomId | undefined)[] = [];
  for (const [index, { name, at, ...finishes }] of fragment.rooms.entries()) {
    const middle = moved(at);
    const room = enclosed.findLast((each) => insideRings(middle, each.net));
    if (!room) continue;
    const id: RoomId = `room_${ctx.unique()}`;
    made[index] = id;
    const kept = name === null ? nextName(names) : names.has(name) ? copyName(name, MAX_NAME_LENGTH) : name;
    names.add(kept);
    floor.rooms[id] = { id, name: kept, ...remapped(finishes, wallOf), boundary: room.boundary as WallId[], anchor: { x: room.label.x, y: room.label.y } };
  }

  const ids = fragment.elements.map((): ElementId => `element_${ctx.unique()}`);
  const at = (id: string) => Number(id.slice(id.lastIndexOf('_') + 1));
  const itemNames = new Set(Object.values(plain.elements).map((element) => element.name));
  const elements = fragment.elements.map((element, index) => {
    const id = ids[index];
    const copy = remapElement(element, { room: (each) => made[at(each)], wall: wallOf, opening: (each) => openings[at(each)], element: (each) => ids[at(each)] });
    if (!copy || !id) return undefined;
    const next = { ...placeElement(copy, by, 0, { x: 0, y: 0 }), id, locked: false };
    if (next.kind === 'item') next.name = freeName(next.name, itemNames);
    itemNames.add(next.name);
    floor.elements[id] = next;
    return id;
  });
  for (const { element, was } of fragment.loose ?? []) {
    const id = elements[element];
    const now = current(floor);
    const item = id && now.elements[id];
    if (id && item?.kind === 'item') floor.elements[id] = attachAgain(now, item, was);
  }

  for (const group of fragment.groups) {
    const members = [...group.walls.flatMap((at) => walls[at] ?? []), ...group.openings.flatMap((at) => openings[at] ?? []), ...group.elements.flatMap((at) => elements[at] ?? [])];
    if (members.length < 2) continue;
    const id: GroupId = `group_${ctx.unique()}`;
    floor.groups[id] = { id, name: group.name, members };
  }
}

/** "Chair 2" becomes "Chair 3" beside one that has that name. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  const base = name.replace(/ \d+$/, '');
  if (base.length + 5 > MAX_NAME_LENGTH) return name;
  let number = 1;
  while (taken.has(`${base} ${number}`)) number += 1;
  return `${base} ${number}`;
}

/** Puts an opening together, so that its details always belong to its kind. */
export function withSpec(base: Omit<Opening, 'kind' | 'spec' | 'hinge' | 'swingSide'>, kind: Opening['kind'], spec: DoorSpec | WindowSpec | CutoutSpec, hinge: 'start' | 'end', swingSide: 'left' | 'right'): Opening {
  const own = JSON.parse(JSON.stringify(spec)) as typeof spec; // so that copies never share details
  if (kind === 'door' && 'hinges' in own) return { ...base, kind, hinge, swingSide, spec: own };
  if (kind === 'window' && 'across' in own) return { ...base, kind, spec: own };
  if (kind === 'cutout' && 'niche' in own) return { ...base, kind, spec: own };
  throw new Refusal('invalid-value', `These details do not belong to a ${nameOf({ kind })}.`, [base.id]);
}

type RoomFinishes = ReturnType<typeof finishesOf>;
/** Inside a fragment, a wall that tiles start from is known by its place in the list. */
const remapped = (finishes: RoomFinishes, idOf: (id: WallId) => WallId | undefined): RoomFinishes =>
  ({ ...finishes, floorFinish: remapOrigin(finishes.floorFinish, idOf), ceilingFinish: remapOrigin(finishes.ceilingFinish, idOf) });

function nextName(names: ReadonlySet<string | undefined>): string {
  let number = 1;
  while (names.has(`Room ${number}`)) number += 1;
  return `Room ${number}`;
}

function hostWall(floor: Floor, middle: Point, direction: Point, width: number) {
  for (const wall of deriveFloor(floor).walls.values()) {
    if (Math.abs(cross(wall.direction, direction)) > 1e-3 || nearestOnSegment(middle, wall.start, wall.end).gap > MERGE_DISTANCE) continue;
    const u = positionAlong(wall, middle);
    if (u - width / 2 < -EPS_LENGTH || u + width / 2 > distance(wall.start, wall.end) + EPS_LENGTH) continue;
    return { id: wall.id as WallId, middle: u, reversed: dot(wall.direction, direction) < 0 };
  }
  return null;
}
