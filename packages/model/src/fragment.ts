import { EPS_LENGTH, MERGE_DISTANCE, along, cross, deriveFloor, deriveStructure, distance, dot, insideRings, nearestOnSegment, roundToStore, unit, type Point } from '@house/geometry';
import { current } from 'immer';
import { z } from 'zod';
import { copyName } from './create.ts';
import { remapOrigin } from './finishes.ts';
import { materialId, type GroupId, type OpeningId, type RoomId, type WallId } from './ids.ts';
import { Refusal } from './refusal.ts';
import { DEFAULT_ROOM_NAME, activeRooms, finishesOf } from './rooms.ts';
import { MAX_NAME_LENGTH, faceSchema, finishSchema, type Floor } from './schema.ts';
import { addWall, positionAlong, turnRound, type EditContext, type FloorDraft } from './topology.ts';

const point = z.strictObject({ x: z.number(), y: z.number() });
const size = z.number().positive();
const index = z.number().int().min(0);

/** Part of a plan with no IDs, so that it can be placed anywhere, any number of times. */
export const fragmentSchema = z.strictObject({
  walls: z.array(z.strictObject({ from: point, to: point, thickness: size, height: size, left: faceSchema, right: faceSchema })).min(1),
  openings: z.array(z.strictObject({
    /** The middle of the opening on the plan, and which way its wall runs. */
    at: point, direction: point, kind: z.enum(['door', 'window']), width: size, height: size, sill: z.number().min(0),
    hinge: z.enum(['start', 'end']), swingSide: z.enum(['left', 'right']), materialId: materialId.nullable(),
  })),
  rooms: z.array(z.strictObject({ name: z.string().nullable(), at: point, floorFinish: finishSchema.nullable(), ceilingFinish: finishSchema.nullable(), ceilingHeight: size.nullable() })),
  groups: z.array(z.strictObject({ name: z.string(), walls: z.array(index), openings: z.array(index) })),
});
export type Fragment = z.infer<typeof fragmentSchema>;

/** Copies walls with everything on them, and the names of rooms they fully enclose. */
export function copyFragment(floor: Floor, wallIds: readonly WallId[]): Fragment | null {
  const derived = deriveFloor(floor);
  const walls = [...new Set(wallIds)].filter((id) => derived.walls.has(id));
  if (walls.length === 0) return null;
  const own = new Set<string>(walls);
  const openings = Object.values(floor.openings).filter((opening) => own.has(opening.wallId));
  return {
    walls: walls.flatMap((id) => {
      const [wall, stored] = [derived.walls.get(id), floor.walls[id]];
      return wall && stored ? [{ from: { x: wall.start.x, y: wall.start.y }, to: { x: wall.end.x, y: wall.end.y }, thickness: stored.thickness, height: stored.height, left: stored.left, right: stored.right }] : [];
    }),
    openings: openings.flatMap(({ id, kind, width, height, sill, materialId: made, ...rest }) => {
      const found = derived.openings.get(id);
      if (!found) return [];
      const { wall, offset } = found;
      const door = 'hinge' in rest ? { hinge: rest.hinge, swingSide: rest.swingSide } : { hinge: 'start' as const, swingSide: 'left' as const };
      return [{ at: along(wall.start, wall.direction, offset + width / 2), direction: wall.direction, kind, width, height, sill, materialId: made, ...door }];
    }),
    rooms: [...activeRooms(floor)].flatMap(([id, room]) => {
      const record = floor.rooms[id];
      if (!record || !room.boundary.every((each) => own.has(each))) return [];
      return [{ name: DEFAULT_ROOM_NAME.test(record.name) ? null : record.name, at: { x: room.label.x, y: room.label.y }, ...remapped(finishesOf(record), (wall) => (own.has(wall) ? `wall_${walls.indexOf(wall)}` : undefined)) }];
    }),
    groups: Object.values(floor.groups).flatMap(({ name, members }) => {
      const group = { name, walls: members.map((id) => walls.indexOf(id as WallId)).filter((at) => at >= 0), openings: members.map((id) => openings.findIndex((each) => each.id === id)).filter((at) => at >= 0) };
      return group.walls.length + group.openings.length === members.length ? [group] : [];
    }),
  };
}

export function addFragment(ctx: EditContext, floor: FloorDraft, fragment: Fragment, by: Point) {
  const moved = ({ x, y }: Point) => ({ x: x + by.x, y: y + by.y });
  const walls = fragment.walls.map((wall) => {
    const ids = addWall(ctx, floor, moved(wall.from), moved(wall.to), wall.thickness, wall.height);
    for (const id of ids) Object.assign(floor.walls[id] ?? {}, { left: wall.left, right: wall.right });
    return ids;
  });
  if (walls.every((ids) => ids.length === 0)) throw new Refusal('blocked', 'There are already walls here.');

  const openings = fragment.openings.map(({ at, direction, hinge, swingSide, ...rest }) => {
    const host = hostWall(current(floor), moved(at), unit(direction), rest.width);
    if (!host) throw new Refusal('blocked', `There is no single wall here for the ${rest.kind}.`);
    const id: OpeningId = `opening_${ctx.unique()}`;
    const base = { ...rest, id, wallId: host.id, offset: roundToStore(Math.max(0, host.middle - rest.width / 2)), locked: false };
    const opening = rest.kind === 'door' ? { ...base, kind: rest.kind, hinge, swingSide } : { ...base, kind: rest.kind };
    if (host.reversed) turnRound(opening);
    floor.openings[id] = opening;
    return id;
  });

  const plain = current(floor);
  const enclosed = deriveStructure(plain).rooms.filter((room) => !room.tooNarrow);
  const names = new Set([...activeRooms(plain).keys()].map((id) => plain.rooms[id]?.name));
  for (const { name, at, ...finishes } of fragment.rooms) {
    const place = moved(at);
    const room = enclosed.findLast((each) => insideRings(place, each.net));
    if (!room) continue;
    const id: RoomId = `room_${ctx.unique()}`;
    const kept = name === null ? nextName(names) : names.has(name) ? copyName(name, MAX_NAME_LENGTH) : name;
    names.add(kept);
    floor.rooms[id] = { id, name: kept, ...remapped(finishes, (wall) => walls[Number(wall.slice('wall_'.length))]?.[0]), boundary: room.boundary as WallId[], anchor: { x: room.label.x, y: room.label.y } };
  }

  for (const group of fragment.groups) {
    const members = [...group.walls.flatMap((at) => walls[at] ?? []), ...group.openings.flatMap((at) => openings[at] ?? [])];
    if (members.length < 2) continue;
    const id: GroupId = `group_${ctx.unique()}`;
    floor.groups[id] = { id, name: group.name, members };
  }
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
