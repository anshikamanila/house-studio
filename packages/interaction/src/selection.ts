import { boxHolds, boxTouches, deriveFloor, hitTest, insideRings, type Bounds, type Point } from '@house/geometry';
import { activeRooms, areaRings, footprintOf, itemBase, itemGroup, type Element, type ElementId, type Floor, type OpeningId, type RoomId, type VertexId, type WallId } from '@house/model';

export type Selection =
  | { kind: 'wall'; id: WallId }
  | { kind: 'vertex'; id: VertexId }
  | { kind: 'opening'; id: OpeningId }
  | { kind: 'element'; id: ElementId }
  | { kind: 'room'; id: RoomId }
  | { kind: 'image' };

export const CATEGORIES = ['walls', 'doors', 'windows', 'cutouts', 'elements', 'ceilings', 'furniture', 'services', 'rooms', 'image'] as const;
export type Category = (typeof CATEGORIES)[number];
/** Which kinds of thing can be selected. */
export type SelectionFilter = Readonly<Record<Category, boolean>>;

export const keyOf = (item: Selection) => (item.kind === 'image' ? 'image' : item.id);
export const includes = (list: readonly Selection[], item: Selection) => list.some((each) => keyOf(each) === keyOf(item));

const OPENINGS = { door: 'doors', window: 'windows', cutout: 'cutouts' } as const;
export const categoryOfElement = (element: Element | undefined): Category => (element?.kind === 'ceiling' ? 'ceilings' : element?.kind === 'item' ? itemGroup(element.spec) : 'elements');

export function categoryOf(floor: Floor, item: Selection): Category {
  switch (item.kind) {
    case 'wall':
    case 'vertex': return 'walls';
    case 'opening': return OPENINGS[floor.openings[item.id]?.kind ?? 'window'];
    case 'element': return categoryOfElement(floor.elements[item.id]);
    case 'room': return 'rooms';
    case 'image': return 'image';
  }
}

export function exists(floor: Floor, item: Selection): boolean {
  switch (item.kind) {
    case 'wall': return item.id in floor.walls;
    case 'vertex': return item.id in floor.vertices;
    case 'opening': return item.id in floor.openings;
    case 'element': return item.id in floor.elements;
    case 'room': return activeRooms(floor).has(item.id);
    case 'image': return floor.underlay !== null;
  }
}

/** Everything under a point that the filter allows, best choice first. */
export function itemsAt(floor: Floor, point: Point, tolerance: number, filter: SelectionFilter): Selection[] {
  const hits = hitTest(floor, deriveFloor(floor), point, tolerance).flatMap((hit): Selection[] => {
    if (hit.kind === 'room') {
      const id = [...activeRooms(floor)].find(([, room]) => room.boundary === hit.boundary)?.[0];
      return id ? [{ kind: 'room', id }] : [];
    }
    return [{ kind: hit.kind, id: hit.id } as Selection];
  });
  const under = Object.values(floor.elements).filter((element) => {
    if ('outline' in element) return insideRings(point, areaRings(floor, element.outline) ?? []);
    return insideRings(point, [footprintOf(floor, element)]);
  }).map((element) => ({ element, top: element.kind === 'item' ? itemBase(floor, element) + element.size.height : 0 }))
    // The highest item is the one that is seen.
    .sort((a, b) => ORDER.indexOf(a.element.kind) - ORDER.indexOf(b.element.kind) || b.top - a.top).map(({ element }) => element);
  const pick = (test: (element: Element) => boolean) => under.filter(test).map((element): Selection => ({ kind: 'element', id: element.id }));
  const follows = (element: Element) => 'outline' in element && element.outline.kind === 'room';
  const area = (element: Element) => 'outline' in element && !follows(element);
  const of = (...kinds: Selection['kind'][]) => hits.filter((item) => kinds.includes(item.kind));
  // What covers a whole room comes after the room, or the room could not be chosen with one click.
  // A rug is chosen after the wall beside it.
  const low = under.filter((element) => element.kind === 'item' && element.size.height < 30 && element.place.on === 'floor');
  return [...of('vertex'), ...pick((element) => element.kind === 'item' && element.place.on !== 'floor' && element.place.on !== 'item'), ...of('opening'), ...pick((element) => !('outline' in element) && !low.includes(element)), ...of('wall'), ...pick((element) => low.includes(element)), ...pick(area), ...of('room'), ...pick(follows)]
    .filter((item, index, all) => filter[categoryOf(floor, item)] && all.findIndex((each) => keyOf(each) === keyOf(item)) === index);
}
const ORDER: readonly Element['kind'][] = ['item', 'column', 'beam', 'stair', 'platform', 'ceiling'];

/** The item to choose when the same place is clicked again: the next one down, then back to the first. */
export function nextUnder(items: readonly Selection[], current: Selection | null): Selection | null {
  const at = current ? items.findIndex((item) => keyOf(item) === keyOf(current)) : -1;
  return items[(at + 1) % Math.max(1, items.length)] ?? null;
}

/** Walls, openings and elements in a box. Rooms are chosen only when nothing smaller can be, since they cover everything. */
export function itemsInBox(floor: Floor, box: Bounds, mode: 'inside' | 'touching', filter: SelectionFilter): Selection[] {
  const matches = (ring: readonly Point[]) => (mode === 'inside' ? boxHolds(box, ring) : boxTouches(box, ring));
  return allItems(floor, filter).filter((item) => matches(outlineOf(floor, item)));
}

export function allItems(floor: Floor, filter: SelectionFilter): Selection[] {
  const walls = filter.walls ? (Object.keys(floor.walls) as WallId[]).map((id): Selection => ({ kind: 'wall', id })) : [];
  const openings = Object.values(floor.openings)
    .filter((opening) => filter[OPENINGS[opening.kind]])
    .map((opening): Selection => ({ kind: 'opening', id: opening.id }));
  const elements = Object.values(floor.elements).filter((element) => filter[categoryOfElement(element)]).map((element): Selection => ({ kind: 'element', id: element.id }));
  if (CATEGORIES.some((category) => category !== 'rooms' && category !== 'image' && filter[category]) || !filter.rooms) return [...walls, ...openings, ...elements];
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
    case 'element': {
      const element = floor.elements[item.id];
      return element ? footprintOf(floor, element) : [];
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
      const member: Selection = id in floor.walls ? { kind: 'wall', id: id as WallId } : id in floor.openings ? { kind: 'opening', id: id as OpeningId } : { kind: 'element', id: id as ElementId };
      if (!includes(result, member)) result.push(member);
    }
  }
  return result;
}

export const groupOf = (floor: Floor, item: Selection) =>
  item.kind === 'wall' || item.kind === 'opening' || item.kind === 'element' ? Object.values(floor.groups).find((group) => group.members.includes(item.id)) : undefined;

/** Shift-click: adds what was clicked with its group, or removes it if it is already there. */
export function toggle(floor: Floor, current: readonly Selection[], item: Selection): Selection[] {
  const chosen = withGroups(floor, [item]);
  if (includes(current, item)) return current.filter((each) => !includes(chosen, each));
  // A corner or the plan image is edited alone.
  if (item.kind === 'vertex' || item.kind === 'image') return [item];
  return [...current.filter((each) => each.kind !== 'vertex' && each.kind !== 'image' && !includes(chosen, each)), ...chosen];
}
