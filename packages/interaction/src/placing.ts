import {
  along as walk, boundsOf, deriveFloor, distance, dot, faceOf, fromFace, insideRings, leftOf, nearestOnSegment, onFace, scale, subtract, unit, type DerivedWall, type Face, type Point,
} from '@house/geometry';
import {
  beamBeside, beamLength, beamUnderside, elementsOf, floorAt, freeAt, itemBase, itemFrame, itemRing, lowestCeiling, placeOnItem, sideOf, surfaceUnder, type Beam, type ElementId, type Floor, type Frame, type Item, type ItemSpec, type Place, type WallId,
} from '@house/model';

/** What has to be known about an item to find a place for it. */
export interface Placing {
  mount: 'floor' | 'wall' | 'ceiling' | 'beam' | 'platform' | 'inset';
  /** The height of a wall item, or how far a ceiling item is below the ceiling. */
  at: number;
  size: Item['size'];
  rests: boolean;
  /** A wall item with this goes on a beam when it is put on one, as an air vent does. */
  beams?: boolean;
}
export interface PlaceOptions {
  /** How close counts as near, in millimetres. */
  reach: number;
  /** Puts the back against a wall, and the sides against corners and neighbours. */
  snap: boolean;
  grid: number | null;
  /** Radians, for an item that stands freely. */
  angle: number;
  /** Turns the back of an item towards a wall that it comes near. */
  turn: boolean;
  /** The item being moved. */
  self?: ElementId;
}
export type Placed = { place: Place; size?: Item['size'] } | { message: string };

const round = (value: number, grid: number | null) => (grid ? Math.round(value / grid) * grid : value);
const span = (ring: readonly Point[], origin: Point, direction: Point) => {
  const values = ring.map((p) => dot(subtract(p, origin), direction));
  return [Math.min(...values), Math.max(...values)] as const;
};

/** Finds where an item goes when it is dropped at a point. */
export function placeAt(floor: Floor, item: Placing, point: Point, options: PlaceOptions): Placed {
  const { size, mount, at } = item;
  const free = (angle = options.angle): Frame => ({ at: { x: round(point.x, options.grid), y: round(point.y, options.grid) }, angle });
  switch (mount) {
    case 'beam': return onBeam(floor, item, point, options, 1500) ?? { message: elementsOf(floor, 'beam').length > 0 ? 'This goes on a beam. Put it on or beside one.' : 'This goes on a beam. Draw a beam first, then put it on one.' };
    case 'wall': {
      const beam = item.beams ? onBeam(floor, item, point, options, 1) : null;
      if (beam) return beam;
      return onWall(floor, item, point, options) ?? { message: 'This hangs on a wall. Put it on or beside one.' };
    }
    case 'ceiling': {
      const beam = underBeam(floor, item, point, options);
      if (beam) return beam;
      return { place: { on: 'ceiling', ...freeAt(free()), drop: at } };
    }
    case 'platform': return inPlatform(floor, size, point, options) ?? { message: 'This goes into the edge of a raised area. Draw a platform first, then put it at one of its sides.' };
    case 'inset': return { place: { on: 'floor', ...freeAt(free()), height: -size.height + 4 } };
    case 'floor': {
      const ignore = new Set<ElementId>(options.self ? [options.self] : []);
      const under = item.rests ? surfaceUnder(floor, point, ignore) : null;
      const niche = inOpening(floor, size, point);
      if (niche && !under) return { place: niche };
      if (under) {
        const place = restOn(floor, under, item, free());
        if (place) return { place };
      }
      const frame = (options.snap && besideWall(floor, size, point, options)) || free();
      return { place: { on: 'floor', ...freeAt(frame), height: 0 } };
    }
  }
}

/** Where along a beam an item goes: its ends or its middle if one is near, or else on the grid. */
function slideBeam(length: number, width: number, wanted: number, { reach, snap, grid }: PlaceOptions): number {
  if (width >= length) return length / 2;
  const half = width / 2;
  const near = snap ? [half, length / 2, length - half].filter((stop) => Math.abs(stop - wanted) <= reach).sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0] : undefined;
  return near ?? Math.min(length - half, Math.max(half, round(wanted - half, grid) + half));
}
/** Whether there is a wall right against a side of a beam, so that nothing can be put there. */
function covered(floor: Floor, beam: Beam, side: 'left' | 'right', along: number): boolean {
  const direction = unit(subtract(beam.to, beam.from));
  const beside = walk(walk(beam.from, direction, along), leftOf(direction), (side === 'left' ? 1 : -1) * (beam.width / 2 + 20));
  return [...deriveFloor(floor).walls.values()].some((wall) => insideRings(beside, [wall.outline]));
}
/** On the nearer side of a beam that is open to a room, in the middle of its height. */
function onBeam(floor: Floor, { size }: Placing, point: Point, options: PlaceOptions, within: number): { place: Place } | null {
  const found = beamBeside(floor, point, within);
  if (!found) return null;
  const { beam } = found;
  const along = slideBeam(beamLength(beam), size.width, found.along, options);
  const nearer = found.out >= 0 ? 'left' : 'right';
  const other = nearer === 'left' ? 'right' : 'left';
  const side = covered(floor, beam, nearer, along) && !covered(floor, beam, other, along) ? other : nearer;
  return { place: { on: 'beam', beamId: beam.id, side, along, height: Math.round((beam.depth - size.height) / 2) } };
}
/** A ceiling item goes to the underside of a beam that hangs below the ceiling there. */
function underBeam(floor: Floor, { size, at }: Placing, point: Point, options: PlaceOptions): { place: Place } | null {
  const found = beamBeside(floor, point, 1);
  if (!found || beamUnderside(floor, found.beam) >= lowestCeiling(floor, point) - 1) return null;
  return { place: { on: 'beam', beamId: found.beam.id, side: 'under', along: slideBeam(beamLength(found.beam), size.width, found.along, options), height: at } };
}

/** Something about as large as what it lies on, such as a mattress on a bed, goes to its middle. */
function restOn(floor: Floor, host: Item, { size }: Placing, frame: Frame): Place | null {
  const under = itemFrame(floor, host);
  if (!under) return null;
  const fits = size.width > host.size.width * 0.7 && size.depth > host.size.depth * 0.7;
  if (!fits) return placeOnItem(floor, host, { at: frame.at, angle: under.angle });
  const head = host.spec.form === 'bed' && host.spec.headboard ? 20 : 0;
  return { on: 'item', hostId: host.id, x: 0, y: -head, height: 0, rotation: 0 };
}

/** Into a niche or other cut-out that the item is smaller than. */
function inOpening(floor: Floor, size: Item['size'], point: Point): Place | null {
  for (const opening of deriveFloor(floor).openings.values()) {
    const stored = Object.values(floor.openings).find((each) => each.id === opening.id);
    if (stored?.kind !== 'cutout' || size.width > stored.width || size.height > stored.height) continue;
    if (!insideRings(point, [[opening.leftNear, opening.leftFar, opening.rightFar, opening.rightNear]])) continue;
    const along = dot(subtract(point, opening.wall.start), opening.wall.direction) - opening.offset;
    const half = size.width / 2;
    return { on: 'opening', openingId: stored.id, side: stored.spec.niche?.side ?? sideOf(opening.wall, point), along: Math.min(stored.width - half, Math.max(half, along)), height: 0 };
  }
  return null;
}

const facesOf = (walls: Iterable<DerivedWall>) => [...walls].flatMap((wall) => [faceOf(wall, 'left'), faceOf(wall, 'right')]).filter((face) => face.length > 1);
const normalOf = (face: Face) => scale(leftOf(face.direction), -1);

/** The face nearest to a point that is in front of it. */
function nearestFace(floor: Floor, point: Point, within: number): { face: Face; u: number; out: number } | null {
  let best: { face: Face; u: number; out: number } | null = null;
  for (const face of facesOf(deriveFloor(floor).walls.values())) {
    const from = subtract(point, face.origin);
    const [u, out] = [dot(from, face.direction), dot(from, normalOf(face))];
    // A point inside a wall belongs to the side it is nearer to.
    if (u < 0 || u > face.length || out < -face.wall.thickness / 2 || out > within || (best && Math.abs(out) >= Math.abs(best.out))) continue;
    best = { face, u, out };
  }
  return best;
}

/** Where along a face an item goes: against a corner or a neighbour if one is near, or else on the grid. */
function slide(floor: Floor, face: Face, width: number, depth: number, wanted: number, { reach, snap, grid, self }: PlaceOptions, heights: readonly [number, number]): number {
  const half = width / 2;
  if (snap) {
    const stops = [half, face.length - half];
    for (const item of elementsOf(floor, 'item')) {
      if (item.id === self || item.place.on === 'item' || item.place.on === 'ceiling' || item.place.on === 'beam') continue;
      const ring = itemRing(floor, item);
      const [out0, out1] = span(ring, face.origin, normalOf(face));
      if (ring.length === 0 || out0 > depth || out1 < 1) continue;
      const base = itemBase(floor, item);
      if (base >= heights[1] || base + item.size.height <= heights[0]) continue;
      const [u0, u1] = span(ring, face.origin, face.direction);
      stops.push(u0 - half, u1 + half);
    }
    const near = stops.filter((stop) => Math.abs(stop - wanted) <= reach).sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0];
    if (near !== undefined) return near;
  }
  const u = round(wanted - half, grid) + half;
  return width >= face.length ? face.length / 2 : Math.min(face.length - half, Math.max(half, u));
}

function onWall(floor: Floor, { size, at }: Placing, point: Point, options: PlaceOptions): { place: Place } | null {
  const found = nearestFace(floor, point, Math.max(1500, size.depth + options.reach));
  if (!found) return null;
  const { face } = found;
  const u = slide(floor, face, size.width, size.depth, found.u, options, [at, at + size.height]);
  const length = distance(face.wall.start, face.wall.end);
  return { place: { on: 'wall', wallId: face.wall.id as WallId, side: face.side, along: Math.min(length, Math.max(0, fromFace(face, u, 0))), height: at, gap: 0 } };
}

function besideWall(floor: Floor, size: Item['size'], point: Point, options: PlaceOptions): Frame | null {
  const most = Math.max(size.width, size.depth) / 2 + options.reach;
  const found = nearestFace(floor, point, most);
  if (!found) return null;
  const { face } = found;
  const facing = Math.atan2(face.direction.y, face.direction.x);
  // Without turning, a side that is already square to the wall goes against it.
  const off = (options.angle - facing) / (Math.PI / 2);
  const quarter = Math.round(off);
  if (!options.turn && Math.abs(off - quarter) > 1e-4) return null;
  const sideways = !options.turn && Math.abs(quarter) % 2 === 1;
  const [width, depth] = sideways ? [size.depth, size.width] : [size.width, size.depth];
  if (Math.abs(found.out - depth / 2) > options.reach && found.out > depth / 2) return null;
  const u = slide(floor, face, width, depth, found.u, options, [0, size.height]);
  return { at: walk(walk(face.origin, face.direction, u), normalOf(face), depth / 2), angle: options.turn ? facing : options.angle };
}

/** Into the side of a raised area, with the front level with its edge. */
function inPlatform(floor: Floor, size: Item['size'], point: Point, options: PlaceOptions): { place: Place; size?: Item['size'] } | null {
  let best: { gap: number; a: Point; b: Point; from: number; height: number } | null = null;
  for (const platform of elementsOf(floor, 'platform')) {
    if (platform.outline.kind !== 'polygon' || platform.height <= 0) continue;
    const { points } = platform.outline;
    points.forEach((a, index) => {
      const b = points[(index + 1) % points.length] ?? a;
      const { gap, from } = nearestOnSegment(point, a, b);
      if (gap <= Math.max(800, options.reach) && (!best || gap < best.gap)) best = { gap, a, b, from, height: platform.height };
    });
  }
  const edge = best as { a: Point; b: Point; from: number; height: number } | null;
  if (!edge) return null;
  const direction = unit(subtract(edge.b, edge.a));
  const inwards = leftOf(direction);
  const length = distance(edge.a, edge.b);
  const half = size.width / 2;
  const u = size.width >= length ? length / 2 : Math.min(length - half, Math.max(half, round(edge.from - half, options.grid) + half));
  // Just proud of the edge, so that its front can be seen.
  const at = walk(walk(edge.a, direction, u), inwards, size.depth / 2 - 4);
  const fitted = size.height > edge.height ? { ...size, height: edge.height } : undefined;
  return {
    place: { on: 'floor', ...freeAt({ at, angle: Math.atan2(direction.y, direction.x) }), height: -(edge.height + (fitted ?? size).height) / 2 },
    ...(fitted ? { size: fitted } : {}),
  };
}

/** How an item that is already placed would be placed again. */
export function placingOf(floor: Floor, item: Item): Placing {
  const { place, size, rests } = item;
  if (place.on === 'beam') return { mount: place.side === 'under' ? 'ceiling' : 'beam', at: place.side === 'under' ? place.height : 0, size, rests };
  if (place.on === 'wall') return { mount: 'wall', at: place.height, size, rests, beams: item.spec.form === 'vent' };
  if (place.on === 'ceiling') return { mount: 'ceiling', at: place.drop, size, rests };
  if (place.on === 'floor' && place.height < 0) return { mount: floorAt(floor, place.at) > 0 ? 'platform' : 'inset', at: 0, size, rests };
  return { mount: 'floor', at: 0, size, rests };
}

/** Whether the back of an item is against a wall, so that it should turn towards the next wall it is dragged to. */
function backToWall(floor: Floor, item: Item): boolean {
  const frame = itemFrame(floor, item);
  if (!frame) return false;
  const back = { x: frame.at.x - Math.sin(frame.angle) * (item.size.depth / 2), y: frame.at.y + Math.cos(frame.angle) * (item.size.depth / 2) };
  const found = nearestFace(floor, back, 60);
  return found !== null && Math.cos(Math.atan2(found.face.direction.y, found.face.direction.x) - frame.angle) > 0.999;
}

/** An item dragged by a distance. It hangs on, stands on or leans against whatever it comes to. */
export function dragItem(floor: Floor, item: Item, by: Point, options: Omit<PlaceOptions, 'angle' | 'turn' | 'self'>): { item: Item } | { message: string } {
  const frame = itemFrame(floor, item);
  if (!frame) return { message: 'What this was attached to is missing.' };
  const lifted = item.place.on === 'floor' && item.place.height > 0;
  const placing = placingOf(floor, item);
  const placed = placeAt(floor, placing, { x: frame.at.x + by.x, y: frame.at.y + by.y }, { ...options, angle: frame.angle, turn: backToWall(floor, item), self: item.id });
  if ('message' in placed) return placed;
  const { place } = placed;
  // A height or gap that was typed stays.
  const kept: Place = place.on === 'floor' && lifted && item.place.on === 'floor' ? { ...place, height: item.place.height }
    : place.on === 'beam' && item.place.on === 'beam' && place.side !== 'under' && item.place.side !== 'under' ? { ...place, height: item.place.height }
    : place.on === 'wall' && item.place.on === 'wall' ? { ...place, gap: item.place.gap }
      : place.on === 'item' && item.place.on === 'item' && place.hostId === item.place.hostId ? { ...place, height: item.place.height, rotation: item.place.rotation }
        : place.on === 'opening' && item.place.on === 'opening' && place.openingId === item.place.openingId ? { ...place, height: item.place.height } : place;
  return { item: { ...item, place: kept } };
}

export type Support = 'floor' | 'wall' | 'ceiling' | 'beam';
/** What an item is on, in the words that a person chooses from. Null for places that need something special, such as a cut-out. */
export const supportFor = ({ place }: Item): Support | null => (place.on === 'item' || place.on === 'opening' ? null : place.on);

/** An air vent faces the room, so it lies flat on a ceiling or floor and stands upright on a wall or the side of a beam. */
export function sizeOn(to: Support, spec: ItemSpec, size: Item['size']): Item['size'] {
  if (spec.form !== 'vent') return size;
  const flat = size.height < Math.min(size.width, size.depth) / 2;
  const wanted = to === 'floor' || to === 'ceiling';
  return flat === wanted ? size : { ...size, depth: size.height, height: size.depth };
}

/** The same item on something else, as near as possible to where it is now. */
export function putOn(floor: Floor, item: Item, to: Support): { item: Item } | { message: string } {
  const frame = itemFrame(floor, item);
  if (!frame) return { message: 'What this was attached to is missing.' };
  const size = sizeOn(to, item.spec, item.size);
  const far = 1e6;
  // On a wall it keeps its height above the floor, if it has one.
  const at = to === 'wall' ? Math.max(0, itemBase(floor, item) + (item.size.height - size.height) / 2) : 0;
  const placed = placeAt(floor, { mount: to, at, size, rests: to === 'floor' && item.rests }, frame.at, { reach: to === 'wall' ? far : 0, snap: false, grid: null, angle: frame.angle, turn: false, self: item.id });
  return 'message' in placed ? placed : { item: { ...item, size, place: placed.place } };
}

/** Slides an item along the wall it is on and up or down it, as seen in a view of the wall. */
export function slideItem(floor: Floor, item: Item, by: number, up: number, grid: number | null): Item {
  const { place, size } = item;
  if (place.on === 'wall') {
    const wall = deriveFloor(floor).walls.get(place.wallId);
    if (!wall) return item;
    const face = faceOf(wall, place.side);
    const u = onFace(face, place.along, 0);
    const sign = place.side === 'left' ? -1 : 1;
    const half = size.width / 2;
    const at = by === 0 ? u : size.width >= face.length ? face.length / 2 : Math.min(face.length - half, Math.max(half, round(u - half + by * sign, grid) + half));
    return { ...item, place: { ...place, along: Math.max(0, fromFace(face, at, 0)), height: up === 0 ? place.height : Math.max(0, round(place.height + up, grid)) } };
  }
  if (place.on === 'opening') {
    const opening = floor.openings[place.openingId];
    if (!opening) return item;
    const half = size.width / 2;
    return {
      ...item,
      place: {
        ...place, along: Math.max(Math.min(half, opening.width / 2), Math.min(Math.max(opening.width - half, opening.width / 2), place.along + (by === 0 ? 0 : round(by, grid)))),
        height: up === 0 ? place.height : Math.max(0, Math.min(Math.max(0, opening.height - size.height), round(place.height + up, grid))),
      },
    };
  }
  return item;
}

/** The clear width beside an item along the line of its back, between walls and other items. For built-in furniture. */
export function spaceFor(floor: Floor, item: Item): { width: number; shift: number } | null {
  const frame = itemFrame(floor, item);
  if (!frame) return null;
  if (item.place.on === 'opening') {
    const opening = floor.openings[item.place.openingId];
    return opening ? { width: opening.width, shift: 0 } : null;
  }
  const right = { x: Math.cos(frame.angle), y: Math.sin(frame.angle) };
  const back = leftOf(right);
  const [y0, y1] = [-item.size.depth / 2 + 5, item.size.depth / 2 - 5];
  const base = itemBase(floor, item);
  let [from, to] = [-Infinity, Infinity];
  const stop = (ring: readonly Point[]) => {
    const [v0, v1] = span(ring, frame.at, back);
    if (v0 >= y1 || v1 <= y0) return;
    const [u0, u1] = span(ring, frame.at, right);
    if (u1 <= 1) from = Math.max(from, u1);
    else if (u0 >= -1) to = Math.min(to, u0);
  };
  for (const wall of deriveFloor(floor).walls.values()) {
    // Only the part of a slanted or long wall beside the item counts.
    const box = boundsOf(wall.outline);
    if (box) stop(wall.outline);
  }
  for (const other of elementsOf(floor, 'item')) {
    const low = itemBase(floor, other);
    if (other.id !== item.id && other.place.on !== 'item' && low < base + item.size.height - 1 && low + other.size.height > base + 1) stop(itemRing(floor, other));
  }
  if (!Number.isFinite(from) || !Number.isFinite(to) || to - from < 1) return null;
  return { width: to - from, shift: (from + to) / 2 };
}

/** An item made as wide as the space it stands in. */
export function fillSpace(floor: Floor, item: Item): Item | null {
  const space = spaceFor(floor, item);
  const frame = itemFrame(floor, item);
  if (!space || !frame) return null;
  const size = { ...item.size, width: Math.round(space.width * 1000) / 1000 };
  const { place } = item;
  const at = { x: frame.at.x + Math.cos(frame.angle) * space.shift, y: frame.at.y + Math.sin(frame.angle) * space.shift };
  if (place.on === 'floor' || place.on === 'ceiling') return { ...item, size, place: { ...place, at: freeAt({ at, angle: 0 }).at } };
  if (place.on === 'opening') return { ...item, size: { ...size, height: Math.min(item.size.height, floor.openings[place.openingId]?.height ?? item.size.height) }, place: { ...place, along: size.width / 2 } };
  if (place.on !== 'wall') return null;
  const wall = deriveFloor(floor).walls.get(place.wallId);
  return wall ? { ...item, size, place: { ...place, along: Math.max(0, dot(subtract(at, wall.start), wall.direction)) } } : null;
}
