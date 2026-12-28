import { deriveStructure, distance, faceOf, leftOf, roundToStore, signedArea, subtract, turn, unit, type Point, type StorageShape } from '@house/geometry';
import type { ElementId, OpeningId, RoomId, WallId } from './ids.ts';
import type { Element, Floor, ItemSpec, Place } from './schema.ts';

export type Item = Extract<Element, { kind: 'item' }>;
export type SpecOf<F extends ItemSpec['form']> = Extract<ItemSpec, { form: F }>;

/** Where the middle of an item is on the plan. At angle 0 its front faces down the plan and its right side is +X. */
export interface Frame { at: Point; angle: number }

const ORIGIN: Point = { x: 0, y: 0 };
const radians = (degrees: number) => (degrees * Math.PI) / 180;
/** From an item's own directions to the plan. */
export const outOf = ({ at, angle }: Frame, p: Point): Point => {
  const { x, y } = turn(p, angle, ORIGIN);
  return { x: at.x + x, y: at.y + y };
};
/** From the plan to an item's own directions. */
export const into = ({ at, angle }: Frame, p: Point): Point => turn({ x: p.x - at.x, y: p.y - at.y }, -angle, ORIGIN);

export const hostOf = (floor: Floor, item: Item): Item | null => {
  const host = item.place.on === 'item' ? floor.elements[item.place.hostId] : undefined;
  return host?.kind === 'item' ? host : null;
};

export type Beam = Extract<Element, { kind: 'beam' }>;
export const beamOf = (floor: Floor, { place }: Pick<Item, 'place'>): Beam | null => {
  const beam = place.on === 'beam' ? floor.elements[place.beamId] : undefined;
  return beam?.kind === 'beam' ? beam : null;
};
export const beamLength = ({ from, to }: Pick<Beam, 'from' | 'to'>) => distance(from, to);

/** Null if what it is attached to is missing. */
export function itemFrame(floor: Floor, item: Item, depth = 0): Frame | null {
  const { place, size } = item;
  switch (place.on) {
    case 'floor':
    case 'ceiling': return { at: place.at, angle: radians(place.rotation) };
    case 'item': {
      const host = depth < 20 ? hostOf(floor, item) : null;
      const frame = host && itemFrame(floor, host, depth + 1);
      return frame && { at: outOf(frame, place), angle: frame.angle + radians(place.rotation) };
    }
    case 'beam': {
      const beam = beamOf(floor, item);
      if (!beam) return null;
      const direction = unit(subtract(beam.to, beam.from));
      const normal = leftOf(direction);
      const out = place.side === 'under' ? 0 : (place.side === 'left' ? 1 : -1) * (beam.width / 2 + size.depth / 2);
      return {
        at: { x: beam.from.x + direction.x * place.along + normal.x * out, y: beam.from.y + direction.y * place.along + normal.y * out },
        // The front of an item on a side faces away from the beam.
        angle: place.side === 'left' ? Math.atan2(-direction.y, -direction.x) : Math.atan2(direction.y, direction.x),
      };
    }
    case 'wall':
    case 'opening': {
      const opening = place.on === 'opening' ? floor.openings[place.openingId] : undefined;
      const wall = deriveStructure(floor).walls.get(place.on === 'wall' ? place.wallId : opening?.wallId ?? '');
      if (!wall || (place.on === 'opening' && !opening)) return null;
      const { direction } = faceOf(wall, place.side);
      const along = (opening?.offset ?? 0) + place.along;
      const out = place.side === 'left' ? 1 : -1;
      // In a niche the back stands against the back of the niche. In a hole right through, the item is in the middle.
      const niche = opening?.kind === 'cutout' ? opening.spec.niche : null;
      const across = place.on === 'wall' ? wall.thickness / 2 + place.gap + size.depth / 2 : niche ? wall.thickness / 2 - niche.depth + size.depth / 2 : 0;
      const normal = leftOf(wall.direction);
      return {
        at: { x: wall.start.x + wall.direction.x * along + normal.x * out * across, y: wall.start.y + wall.direction.y * along + normal.y * out * across },
        angle: Math.atan2(direction.y, direction.x),
      };
    }
  }
}

export const boxRing = (width: number, depth: number): Point[] => [{ x: -width / 2, y: -depth / 2 }, { x: width / 2, y: -depth / 2 }, { x: width / 2, y: depth / 2 }, { x: -width / 2, y: depth / 2 }];

const rings = new WeakMap<Element, { structure: Floor['walls']; vertices: Floor['vertices']; openings: Floor['openings']; elements: Floor['elements']; ring: Point[] }>();
/** The rectangle an item takes up, seen from above. Empty if what it is attached to is missing. */
export function itemRing(floor: Floor, item: Item): Point[] {
  const free = item.place.on === 'floor' || item.place.on === 'ceiling';
  const known = rings.get(item);
  if (known && (free || (known.structure === floor.walls && known.vertices === floor.vertices && known.openings === floor.openings && known.elements === floor.elements))) return known.ring;
  const frame = itemFrame(floor, item);
  const ring = frame ? boxRing(item.size.width, item.size.depth).map((p) => outOf(frame, p)) : [];
  rings.set(item, { structure: floor.walls, vertices: floor.vertices, openings: floor.openings, elements: floor.elements, ring });
  return ring;
}

/** How high above its own bottom an item carries what is put on it. */
export function supportOf({ spec, size }: Item): number {
  if (spec.form === 'bed') return Math.min(spec.rail, size.height);
  if (spec.form === 'seat') return Math.min(spec.seat, size.height);
  return size.height;
}

/** Whether `id` stands on `under` or is fixed to it, directly or through something that is. */
export function standsOn(floor: Floor, id: ElementId, under: ElementId): boolean {
  let at = floor.elements[id];
  for (let i = 0; i < 20 && at?.kind === 'item' && (at.place.on === 'item' || at.place.on === 'beam'); i += 1) {
    const host: ElementId = at.place.on === 'item' ? at.place.hostId : at.place.beamId;
    if (host === under) return true;
    at = floor.elements[host];
  }
  return false;
}

export const storageShape = ({ spec, size }: { spec: SpecOf<'storage'>; size: Item['size'] }): StorageShape => ({
  width: size.width, height: size.height, board: spec.board, plinth: spec.base.height, top: spec.top?.thickness ?? 0, gap: spec.gap, inside: spec.inside,
});

export type ItemGroup = 'furniture' | 'services';
const SERVICES = new Set<string>([
  'ac-split', 'ac-cassette', 'ac-floor', 'ac-portable', 'ac-window', 'ac-outdoor', 'duct', 'radiator', 'fan-ceiling', 'water-heater',
  'pendant', 'downlight', 'wall-light', 'socket', 'switch', 'data', 'light-point', 'water', 'drain', 'chandelier', 'track-light',
]);
/** Furniture and appliances, or air, electrics and plumbing. They can be shown and selected apart. */
export const itemGroup = (spec: ItemSpec): ItemGroup => (spec.form === 'vent' || (spec.form === 'unit' && SERVICES.has(spec.kind)) ? 'services' : 'furniture');

// ---- Changing --------------------------------------------------------------

const degrees = (angle: number) => {
  const value = roundToStore(((angle * 180) / Math.PI) % 360);
  return Math.abs(value) < 0.001 ? 0 : value;
};
export const freeAt = ({ at, angle }: Frame) => ({ at: { x: roundToStore(at.x), y: roundToStore(at.y) }, rotation: degrees(angle) });

/** Turns an item and then moves it. On a wall it slides along, and on another item it stays on it. */
export function moveItem(floor: Floor, item: Item, by: Point, angle: number, about: Point): Item {
  const { place } = item;
  const frame = itemFrame(floor, item);
  if (!frame) return item;
  const to = turn(frame.at, angle, about);
  const next: Frame = { at: { x: to.x + by.x, y: to.y + by.y }, angle: frame.angle + angle };
  switch (place.on) {
    case 'floor':
    case 'ceiling': return { ...item, place: { ...place, at: { x: roundToStore(next.at.x), y: roundToStore(next.at.y) }, rotation: roundToStore((place.rotation + degrees(angle)) % 360) } };
    case 'item': {
      const host = hostOf(floor, item);
      const under = host && itemFrame(floor, host);
      if (!under) return item;
      const { x, y } = into(under, next.at);
      return { ...item, place: { ...place, x: roundToStore(x), y: roundToStore(y), rotation: roundToStore((place.rotation + degrees(angle)) % 360) } };
    }
    case 'beam': {
      const beam = beamOf(floor, item);
      if (!beam) return item;
      const direction = unit(subtract(beam.to, beam.from));
      const along = place.along + (next.at.x - frame.at.x) * direction.x + (next.at.y - frame.at.y) * direction.y;
      return { ...item, place: { ...place, along: roundToStore(Math.min(beamLength(beam), Math.max(0, along))) } };
    }
    case 'wall':
    case 'opening': {
      const wall = deriveStructure(floor).walls.get(place.on === 'wall' ? place.wallId : floor.openings[place.openingId]?.wallId ?? '');
      if (!wall) return item;
      const along = (next.at.x - frame.at.x) * wall.direction.x + (next.at.y - frame.at.y) * wall.direction.y;
      return { ...item, place: { ...place, along: roundToStore(Math.max(0, place.along + along)) } };
    }
  }
}

/** Removes items whose wall, opening, beam or supporting item has gone. */
export function tidyItems(floor: Floor): ElementId[] {
  const gone = new Set<ElementId>();
  for (let found = true; found;) {
    found = false;
    for (const element of Object.values(floor.elements)) {
      if (element.kind !== 'item' || gone.has(element.id)) continue;
      const { place } = element;
      const missing = place.on === 'wall' ? !(place.wallId in floor.walls) : place.on === 'opening' ? !(place.openingId in floor.openings) : place.on === 'beam' ? !beamOf(floor, element) : place.on === 'item' && (!(place.hostId in floor.elements) || gone.has(place.hostId));
      if (!missing) continue;
      gone.add(element.id);
      found = true;
    }
  }
  return [...gone];
}

export interface Remap {
  room: (id: RoomId) => RoomId | undefined;
  wall: (id: WallId) => WallId | undefined;
  opening: (id: OpeningId) => OpeningId | undefined;
  element: (id: ElementId) => ElementId | undefined;
}
/** The same place on a copy. Null if what it is attached to was not copied. */
export function remapPlace(place: Place, ids: Remap): Place | null {
  switch (place.on) {
    case 'floor':
    case 'ceiling': return place;
    case 'wall': {
      const wallId = ids.wall(place.wallId);
      return wallId ? { ...place, wallId } : null;
    }
    case 'opening': {
      const openingId = ids.opening(place.openingId);
      return openingId ? { ...place, openingId } : null;
    }
    case 'beam': {
      const beamId = ids.element(place.beamId);
      return beamId ? { ...place, beamId } : null;
    }
    case 'item': {
      const hostId = ids.element(place.hostId);
      return hostId ? { ...place, hostId } : null;
    }
  }
}

/** Which side of a wall a point is on. */
export const sideOf = (wall: { start: Point; direction: Point }, p: Point): 'left' | 'right' =>
  (signedArea([wall.start, { x: wall.start.x + wall.direction.x, y: wall.start.y + wall.direction.y }, p]) >= 0 ? 'left' : 'right');
