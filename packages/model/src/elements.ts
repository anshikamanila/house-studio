import {
  EPS_LENGTH, anticlockwise, beamRing, columnRing, deriveStair, deriveStructure, insidePoint, insideRings, platformSteps, roundToStore, signedArea, turn, type DerivedStair, type Point, type Tread,
} from '@house/geometry';
import type { FloorId, RoomId } from './ids.ts';
import { itemRing } from './items.ts';
import { Refusal } from './refusal.ts';
import { activeRooms } from './rooms.ts';
import type { Element, Floor, Outline, Project } from './schema.ts';

export type ElementOf<K extends Element['kind']> = Extract<Element, { kind: K }>;
export const ELEMENT_NAMES: Readonly<Record<Element['kind'], string>> = { platform: 'Platform', ceiling: 'False ceiling', column: 'Column', beam: 'Beam', stair: 'Stairs', item: 'Item' };

export const elementsOf = <K extends Element['kind']>(floor: Floor, kind: K) =>
  Object.values(floor.elements).filter((element): element is ElementOf<K> => element.kind === kind);

/** The area an outline covers now, with any holes after it. Null while its room is not enclosed. */
export function areaRings(floor: Floor, outline: Outline): readonly Point[][] | null {
  return outline.kind === 'polygon' ? [outline.points] : activeRooms(floor).get(outline.roomId)?.net ?? null;
}

const stairs = new WeakMap<Element, DerivedStair>();
export function stairOf(element: ElementOf<'stair'>): DerivedStair {
  let derived = stairs.get(element);
  if (!derived) stairs.set(element, (derived = deriveStair(element)));
  return derived;
}

export function stepsOf(element: ElementOf<'platform'>): Tread[] {
  return element.steps && element.outline.kind === 'polygon' ? platformSteps(element.outline.points, element.height, element.steps) : [];
}

/** The element as seen from above. */
export function footprintOf(floor: Floor, element: Element): readonly Point[] {
  switch (element.kind) {
    case 'platform':
    case 'ceiling': return areaRings(floor, element.outline)?.[0] ?? [];
    case 'column': return columnRing(element);
    case 'beam': return beamRing(element);
    case 'stair': return stairOf(element).outline;
    case 'item': return itemRing(floor, element);
  }
}

// ---- Heights ---------------------------------------------------------------

/** The height of the structural ceiling that applies to a room. */
export const ceilingOf = (floor: Floor, id: RoomId) => floor.rooms[id]?.ceilingHeight ?? floor.ceilingHeight;

export function roomAt(floor: Floor, point: Point): RoomId | null {
  return [...activeRooms(floor)].findLast(([, room]) => insideRings(point, room.net))?.[0] ?? null;
}
export function ceilingAt(floor: Floor, point: Point): number {
  const room = roomAt(floor, point);
  return room ? ceilingOf(floor, room) : floor.ceilingHeight;
}
/** The ceiling above an outline. A drawn one takes it from the room it lies in. */
export function ceilingOver(floor: Floor, outline: Outline): number {
  if (outline.kind === 'room') return ceilingOf(floor, outline.roomId);
  return ceilingAt(floor, insidePoint(outline.points));
}
export const undersideOf = (floor: Floor, element: ElementOf<'ceiling'>) => ceilingOver(floor, element.outline) - element.drop;

/** From the floor up to the lowest ceiling that covers the whole room. */
export function clearHeight(floor: Floor, id: RoomId): number {
  const whole = elementsOf(floor, 'ceiling').filter(({ outline }) => outline.kind === 'room' && outline.roomId === id);
  return Math.min(ceilingOf(floor, id), ...whole.map((element) => undersideOf(floor, element)));
}
/** The height of a platform that covers a whole room, or 0. */
export function baseOf(floor: Floor, id: RoomId): number {
  return elementsOf(floor, 'platform').find(({ outline }) => outline.kind === 'room' && outline.roomId === id)?.height ?? 0;
}
export const columnTop = (floor: Floor, element: ElementOf<'column'>) => (element.height === null ? Math.max(element.base, ceilingAt(floor, element.at)) : element.base + element.height);
export const beamTop = (floor: Floor, element: ElementOf<'beam'>) => element.top ?? ceilingAt(floor, { x: (element.from.x + element.to.x) / 2, y: (element.from.y + element.to.y) / 2 });

// ---- Stairs between floors -------------------------------------------------

export function floorAbove(project: Project, id: FloorId): Floor | null {
  const above = project.floorOrder[project.floorOrder.indexOf(id) + 1];
  return (above && project.floors[above]) ?? null;
}

const NONE: readonly Point[][] = [];
const holes = new WeakMap<Floor['elements'], Map<number, readonly Point[][]>>();
/** The convex parts of the holes that stairs from the floor below make in a floor. */
export function stairHoles(project: Project, id: FloorId): readonly Point[][] {
  const at = project.floorOrder.indexOf(id);
  const below = project.floors[project.floorOrder[at - 1] ?? id];
  const own = project.floors[id];
  if (at < 1 || !below || !own) return NONE;
  const gap = own.elevation - below.elevation;
  const known = holes.get(below.elements) ?? new Map<number, readonly Point[][]>();
  holes.set(below.elements, known);
  let found = known.get(gap);
  if (!found) {
    const parts = elementsOf(below, 'stair').filter((stair) => Math.abs(stair.rise - gap) <= EPS_LENGTH).flatMap((stair) => stairOf(stair).parts);
    known.set(gap, (found = parts.length > 0 ? parts : NONE));
  }
  return found;
}

/** Doors that a raised platform stands in front of. */
export function blockedDoors(floor: Floor): { openingId: keyof Floor['openings']; elementId: keyof Floor['elements'] }[] {
  const raised = elementsOf(floor, 'platform').flatMap((element) => {
    const rings = element.height > 0 ? areaRings(floor, element.outline) : null;
    return rings ? [{ element, rings }] : [];
  });
  if (raised.length === 0) return [];
  const { walls } = deriveStructure(floor);
  return Object.values(floor.openings).flatMap((opening) => {
    const wall = walls.get(opening.wallId);
    if (opening.kind !== 'door' || !wall) return [];
    const across = { x: -wall.direction.y, y: wall.direction.x };
    const near = [0.2, 0.5, 0.8].flatMap((part) => [1, -1].map((side) => {
      const [u, v] = [opening.offset + opening.width * part, side * (wall.thickness / 2 + 50)];
      return { x: wall.start.x + wall.direction.x * u + across.x * v, y: wall.start.y + wall.direction.y * u + across.y * v };
    }));
    return raised.filter(({ element, rings }) => element.height > opening.sill + EPS_LENGTH && near.some((p) => insideRings(p, rings))).map(({ element }) => ({ openingId: opening.id, elementId: element.id }));
  });
}

// ---- Changing --------------------------------------------------------------

const SIZES = new Set(['width', 'depth', 'diameter', 'thickness', 'drop', 'going', 'rise']);

/** Rounds to storage precision, runs outlines anticlockwise, and refuses sizes that make no sense. */
export function goodElement<E extends Omit<Element, 'id'>>(element: E): E {
  const tidy = (value: unknown, key = '', inPlace = false): unknown => {
    if (typeof value === 'number') {
      // Where something is may be 0, such as right below a ceiling. How large it is may not.
      if (!inPlace && SIZES.has(key) && value <= 0) throw new Refusal('invalid-value', 'Enter a length greater than 0.');
      return roundToStore(value);
    }
    if (Array.isArray(value)) return value.map((each) => tidy(each));
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([name, each]: [string, unknown]) => [name, name === 'finish' ? each : tidy(each, name, inPlace || name === 'place')]));
  };
  const result = tidy(element) as Element;
  if (result.kind === 'item' && result.size.height <= 0) throw new Refusal('invalid-value', 'Enter a height greater than 0.');
  if (result.kind === 'platform' && result.height === 0) throw new Refusal('invalid-value', 'Enter a height above or below the floor, such as 150 or -400.');
  if (result.kind === 'column' && result.height !== null && result.height <= 0) throw new Refusal('invalid-value', 'Enter a height greater than 0.');
  if (result.kind === 'stair' || (result.kind === 'platform' && result.steps)) {
    const risers = result.kind === 'stair' ? result.risers : result.steps?.risers ?? 0;
    if (!Number.isInteger(risers) || risers < (result.kind === 'stair' ? 2 : 1) || risers > 100) throw new Refusal('invalid-value', 'Enter a whole number of risers, up to 100.');
  }
  if ((result.kind === 'platform' || result.kind === 'ceiling') && result.outline.kind === 'polygon' && signedArea(result.outline.points) < 0) {
    const { points } = result.outline;
    result.outline = { kind: 'polygon', points: anticlockwise(points) };
    if (result.kind === 'platform' && result.steps) result.steps = { ...result.steps, side: (2 * points.length - 2 - result.steps.side) % points.length };
  }
  return result as unknown as E;
}

/** Turns an element around a point and then moves it. An outline that follows a room stays with its room. */
export function placeElement<E extends Element>(element: E, by: Point, angle: number, about: Point): E {
  const at = (p: Point) => {
    const { x, y } = turn(p, angle, about);
    return { x: roundToStore(x + by.x), y: roundToStore(y + by.y) };
  };
  const degrees = Math.round((angle * 180_000) / Math.PI) / 1000;
  const rotated = (rotation: number) => roundToStore((rotation + degrees) % 360);
  const moved = (each: Element): Element => {
    switch (each.kind) {
      case 'platform':
      case 'ceiling':
        if (each.outline.kind === 'room') return each;
        return {
          ...each, outline: { kind: 'polygon', points: each.outline.points.map(at) },
          finish: each.finish && degrees !== 0 && !(each.finish.kind === 'tiles' && each.finish.origin.at === 'wall') ? { ...each.finish, rotation: (each.finish.rotation + degrees) % 360 } : each.finish,
        };
      case 'column':
      case 'stair': return { ...each, at: at(each.at), rotation: rotated(each.rotation) };
      case 'beam': return { ...each, from: at(each.from), to: at(each.to) };
      // An item that is attached to something goes with that. See `moveItem`.
      case 'item': return each.place.on === 'floor' || each.place.on === 'ceiling' ? { ...each, place: { ...each.place, at: at(each.place.at), rotation: rotated(each.place.rotation) } } : each;
    }
  };
  return moved(element) as E;
}
