import { deriveStructure, insideRings, type DerivedRoom, type Point } from '@house/geometry';
import type { RoomId, UniqueSource, WallId } from './ids.ts';
import type { Floor, RoomRecord } from './schema.ts';

export const DEFAULT_ROOM_NAME = /^Room \d+$/;
const cache = new WeakMap<Floor, Map<RoomId, DerivedRoom>>();
const contains = (room: DerivedRoom, point: Point) => insideRings(point, room.net);
const keyOf = (boundary: readonly string[]) => [...boundary].sort().join(' ');

/** Pairs stored room records with the rooms the walls currently enclose. Records without a room are left out. */
export function activeRooms(floor: Floor): ReadonlyMap<RoomId, DerivedRoom> {
  let active = cache.get(floor);
  if (active) return active;
  active = new Map();
  const detected = new Map(deriveStructure(floor).rooms.filter((room) => !room.tooNarrow).map((room) => [keyOf(room.boundary), room]));
  for (const record of Object.values(floor.rooms)) {
    const key = keyOf(record.boundary);
    const room = detected.get(key);
    if (!room || !contains(room, record.anchor)) continue;
    active.set(record.id, room);
    detected.delete(key);
  }
  cache.set(floor, active);
  return active;
}

/** Matches room records to the rooms found after a change. The rules are in docs/DATA_MODEL.md section 6. */
export function reconcileRooms(before: Floor, after: Floor, lineage: ReadonlyMap<string, string>, unique: UniqueSource): Floor['rooms'] {
  const origin = (id: string): string => {
    const parent = lineage.get(id);
    return parent === undefined ? id : origin(parent);
  };
  const previous = activeRooms(before);
  const detected = deriveStructure(after).rooms.filter((room) => !room.tooNarrow);
  // Only rooms that share a wall with a record can match it.
  const roomsOn = new Map<string, DerivedRoom[]>();
  for (const room of detected) {
    for (const id of new Set(room.boundary.map(origin))) roomsOn.set(id, [...(roomsOn.get(id) ?? []), room]);
  }

  const pairs = Object.values(after.rooms).flatMap((record) => {
    const own = new Set(record.boundary.map(origin));
    const sharing = new Map<DerivedRoom, number>();
    for (const id of own) for (const room of roomsOn.get(id) ?? []) sharing.set(room, (sharing.get(room) ?? 0) + 1);
    return [...sharing].flatMap(([room, shared]) => {
      const anchored = contains(room, record.anchor);
      // Sharing a single wall with a former neighbour is not enough to take over its name.
      if (!anchored && shared * 2 < own.size) return [];
      return [{ record, room, shared, anchored, formerArea: previous.get(record.id)?.netArea ?? 0 }];
    });
  });
  pairs.sort((a, b) =>
    b.shared - a.shared || Number(b.anchored) - Number(a.anchored) || b.room.netArea - a.room.netArea
    || b.formerArea - a.formerArea || (a.record.id < b.record.id ? -1 : 1));

  const matched = new Map<RoomId, DerivedRoom>();
  const taken = new Set<DerivedRoom>();
  for (const { record, room } of pairs) {
    if (matched.has(record.id) || taken.has(room)) continue;
    matched.set(record.id, room);
    taken.add(room);
  }

  const rooms: Record<RoomId, RoomRecord> = {};
  for (const record of Object.values(after.rooms)) {
    const room = matched.get(record.id);
    if (room) rooms[record.id] = { ...record, ...placement(room) };
    // Without a room, only a name or finish the user chose is worth keeping.
    else if (!DEFAULT_ROOM_NAME.test(record.name) || record.floorFinish || record.ceilingFinish) rooms[record.id] = record;
  }
  const names = new Set(Object.values(rooms).map((record) => record.name));
  for (const room of detected) {
    if (taken.has(room)) continue;
    let number = 1;
    while (names.has(`Room ${number}`)) number += 1;
    const id: RoomId = `room_${unique()}`;
    // A room divided in two keeps its finishes in both parts.
    const parent = [...previous].find(([, each]) => contains(each, room.label))?.[0];
    const source = parent && before.rooms[parent];
    rooms[id] = { id, name: `Room ${number}`, ...(source ? finishesOf(source) : BARE_ROOM), ...placement(room) };
    names.add(`Room ${number}`);
  }
  return rooms;
}

export const BARE_ROOM = { floorFinish: null, ceilingFinish: null, ceilingHeight: null };
export const finishesOf = ({ floorFinish, ceilingFinish, ceilingHeight }: Pick<RoomRecord, 'floorFinish' | 'ceilingFinish' | 'ceilingHeight'>) => ({ floorFinish, ceilingFinish, ceilingHeight });
const placement = (room: DerivedRoom) => ({ boundary: room.boundary as WallId[], anchor: { x: room.label.x, y: room.label.y } });
