import { boxHolds, boxTouches, deriveFloor, hitTest, type Bounds, type Point } from '@house/geometry';
import { activeRooms, type Floor, type OpeningId, type RoomId, type VertexId, type WallId } from '@house/model';

export type Selection =
  | { kind: 'wall'; id: WallId }
  | { kind: 'vertex'; id: VertexId }
  | { kind: 'opening'; id: OpeningId }
  | { kind: 'room'; id: RoomId }
  | { kind: 'image' };

export const CATEGORIES = ['walls', 'doors', 'windows', 'rooms', 'image'] as const;
export type Category = (typeof CATEGORIES)[number];
/** Which kinds of thing can be selected. */
export type SelectionFilter = Readonly<Record<Category, boolean>>;

export const keyOf = (item: Selection) => (item.kind === 'image' ? 'image' : item.id);
export const includes = (list: readonly Selection[], item: Selection) => list.some((each) => keyOf(each) === keyOf(item));

export function categoryOf(floor: Floor, item: Selection): Category {
  switch (item.kind) {
    case 'wall':
    case 'vertex': return 'walls';
    case 'opening': return floor.openings[item.id]?.kind === 'door' ? 'doors' : 'windows';
    case 'room': return 'rooms';
    case 'image': return 'image';
  }
}

export function exists(floor: Floor, item: Selection): boolean {
  switch (item.kind) {
    case 'wall': return item.id in floor.walls;
    case 'vertex': return item.id in floor.vertices;
    case 'opening': return item.id in floor.openings;
    case 'room': return activeRooms(floor).has(item.id);
    case 'image': return floor.underlay !== null;
  }
}

/** Everything under a point that the filter allows, best choice first. */
export function itemsAt(floor: Floor, point: Point, tolerance: number, filter: SelectionFilter): Selection[] {
  return hitTest(floor, deriveFloor(floor), point, tolerance).flatMap((hit): Selection[] => {
    if (hit.kind === 'room') {
      const id = [...activeRooms(floor)].find(([, room]) => room.boundary === hit.boundary)?.[0];
      return id ? [{ kind: 'room', id }] : [];
    }
    return [{ kind: hit.kind, id: hit.id } as Selection];
  }).filter((item) => filter[categoryOf(floor, item)]);
}

/** The item to choose when the same place is clicked again: the next one down, then back to the first. */
export function nextUnder(items: readonly Selection[], current: Selection | null): Selection | null {
  const at = current ? items.findIndex((item) => keyOf(item) === keyOf(current)) : -1;
  return items[(at + 1) % Math.max(1, items.length)] ?? null;
}

/** Walls and openings in a box. Rooms are chosen only when nothing smaller can be, since they cover everything. */
export function itemsInBox(floor: Floor, box: Bounds, mode: 'inside' | 'touching', filter: SelectionFilter): Selection[] {
  const matches = (ring: readonly Point[]) => (mode === 'inside' ? boxHolds(box, ring) : boxTouches(box, ring));
  return allItems(floor, filter).filter((item) => matches(outlineOf(floor, item)));
}

export function allItems(floor: Floor, filter: SelectionFilter): Selection[] {
  const walls = filter.walls ? (Object.keys(floor.walls) as WallId[]).map((id): Selection => ({ kind: 'wall', id })) : [];
  const openings = Object.values(floor.openings)
    .filter((opening) => filter[opening.kind === 'door' ? 'doors' : 'windows'])
    .map((opening): Selection => ({ kind: 'opening', id: opening.id }));
  if (filter.walls || filter.doors || filter.windows || !filter.rooms) return [...walls, ...openings];
  return [...activeRooms(floor).keys()].map((id) => ({ kind: 'room', id }));
}

export function outlineOf(floor: Floor, item: Selection): readonly Point[] {
  const derived = deriveFloor(floor);
  switch (item.kind) {
    case 'wall': return derived.walls.get(item.id)?.outline ?? [];
    case 'opening': {
      const opening = derived.openings.get(item.id);
      return opening ? [opening.rightNear, opening.rightFar, opening.leftFar, opening.leftNear] : [];
    }
    case 'room': return activeRooms(floor).get(item.id)?.net[0] ?? [];
    case 'vertex': {
      const vertex = floor.vertices[item.id];
      return vertex ? [vertex] : [];
    }
    case 'image': return [];
  }
}

/** Adds the rest of any group that an item belongs to. */
export function withGroups(floor: Floor, items: readonly Selection[]): Selection[] {
  const result = [...items];
  for (const item of items) {
    const group = groupOf(floor, item);
    for (const id of group?.members ?? []) {
      const member: Selection = id in floor.walls ? { kind: 'wall', id: id as WallId } : { kind: 'opening', id: id as OpeningId };
      if (!includes(result, member)) result.push(member);
    }
  }
  return result;
}

export const groupOf = (floor: Floor, item: Selection) =>
  item.kind === 'wall' || item.kind === 'opening' ? Object.values(floor.groups).find((group) => group.members.includes(item.id)) : undefined;

/** Shift-click: adds what was clicked with its group, or removes it if it is already there. */
export function toggle(floor: Floor, current: readonly Selection[], item: Selection): Selection[] {
  const chosen = withGroups(floor, [item]);
  if (includes(current, item)) return current.filter((each) => !includes(chosen, each));
  // A corner or the plan image is edited alone.
  if (item.kind === 'vertex' || item.kind === 'image') return [item];
  return [...current.filter((each) => each.kind !== 'vertex' && each.kind !== 'image' && !includes(chosen, each)), ...chosen];
}
