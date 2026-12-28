import { deriveStructure, distance, dot, insideRings, leftOf, nearestOnSegment, roundToStore, subtract, unit, type Point } from '@house/geometry';
import { areaRings, beamTop, ceilingAt, elementsOf, undersideOf } from './elements.ts';
import type { ElementId, WallId } from './ids.ts';
import { beamLength, beamOf, freeAt, hostOf, into, itemFrame, itemRing, sideOf, standsOn, supportOf, type Beam, type Frame, type Item } from './items.ts';
import type { Floor, Place } from './schema.ts';

/** The height of the finished floor at a point: a platform's, or 0. */
export function floorAt(floor: Floor, point: Point): number {
  for (const platform of elementsOf(floor, 'platform')) {
    const rings = areaRings(floor, platform.outline);
    if (rings && insideRings(point, rings)) return platform.height;
  }
  return 0;
}

/** The lowest ceiling above a point. */
export function lowestCeiling(floor: Floor, point: Point): number {
  const false_ = elementsOf(floor, 'ceiling').filter((each) => {
    const rings = areaRings(floor, each.outline);
    return rings !== null && insideRings(point, rings);
  });
  return Math.min(ceilingAt(floor, point), ...false_.map((each) => undersideOf(floor, each)));
}

export const beamUnderside = (floor: Floor, beam: Beam) => beamTop(floor, beam) - beam.depth;

/** The height of an item's bottom above the level of the floor. */
export function itemBase(floor: Floor, item: Item, depth = 0): number {
  const { place, size } = item;
  switch (place.on) {
    case 'floor': return floorAt(floor, place.at) + place.height;
    case 'ceiling': return lowestCeiling(floor, place.at) - place.drop - size.height;
    case 'wall': return place.height;
    case 'opening': return (floor.openings[place.openingId]?.sill ?? 0) + place.height;
    case 'beam': {
      const beam = beamOf(floor, item);
      if (!beam) return place.height;
      return beamUnderside(floor, beam) + (place.side === 'under' ? -place.height - size.height : place.height);
    }
    case 'item': {
      const host = depth < 20 ? hostOf(floor, item) : null;
      return host ? itemBase(floor, host, depth + 1) + supportOf(host) + place.height : place.height;
    }
  }
}

/** The wall whose face is nearest to a point, within a distance. */
export function wallBeside(floor: Floor, point: Point, within: number): { wallId: WallId; side: 'left' | 'right'; along: number; gap: number } | null {
  let best: { wallId: WallId; side: 'left' | 'right'; along: number; gap: number } | null = null;
  for (const wall of deriveStructure(floor).walls.values()) {
    const { gap, from } = nearestOnSegment(point, wall.start, wall.end);
    const clear = gap - wall.thickness / 2;
    if (clear > within || (best && clear >= best.gap)) continue;
    best = { wallId: wall.id as WallId, side: sideOf(wall, point), along: from, gap: clear };
  }
  return best;
}

/** The beam nearest to a point, counted from its sides. `out` is how far the point is to the left of its middle line. */
export function beamBeside(floor: Floor, point: Point, within: number): { beam: Beam; along: number; out: number } | null {
  let best: { beam: Beam; along: number; out: number; clear: number } | null = null;
  for (const beam of elementsOf(floor, 'beam')) {
    const { gap, from } = nearestOnSegment(point, beam.from, beam.to);
    const clear = Math.max(0, gap - beam.width / 2);
    if (clear > within || (best && clear >= best.clear)) continue;
    const left = leftOf(unit(subtract(beam.to, beam.from)));
    best = { beam, along: from, out: dot(subtract(point, beam.from), left), clear };
  }
  return best;
}

/** The highest thing that can carry an item at a point. */
export function surfaceUnder(floor: Floor, point: Point, ignore: ReadonlySet<ElementId> = new Set()): Item | null {
  let best: { item: Item; top: number } | null = null;
  for (const item of elementsOf(floor, 'item')) {
    if (ignore.has(item.id) || item.place.on === 'ceiling' || item.place.on === 'beam' || !canCarry(item)) continue;
    if ([...ignore].some((id) => standsOn(floor, item.id, id)) || !insideRings(point, [itemRing(floor, item)])) continue;
    const top = itemBase(floor, item) + supportOf(item);
    if (!best || top > best.top) best = { item, top };
  }
  return best?.item ?? null;
}
/** Tables, cabinets, beds, seats, mattresses and low appliances can have things on them. */
export function canCarry({ spec, size }: Item): boolean {
  if (spec.form === 'storage') return size.height < 1700;
  if (spec.form === 'table' || spec.form === 'bed' || spec.form === 'seat' || spec.form === 'model') return true;
  if (spec.form === 'soft') return spec.kind === 'mattress' || spec.kind === 'pouffe' || spec.kind === 'duvet';
  return spec.form === 'unit' && (spec.kind === 'washer' || spec.kind === 'dishwasher' || spec.kind === 'fridge' || spec.kind === 'microwave' || spec.kind === 'fireplace' || spec.kind === 'piano' || spec.kind === 'tray');
}

export function placeOnItem(floor: Floor, host: Item, frame: Frame, height = 0): Place | null {
  const under = itemFrame(floor, host);
  if (!under) return null;
  const { x, y } = into(under, frame.at);
  return { on: 'item', hostId: host.id, x: roundToStore(x), y: roundToStore(y), height, rotation: freeAt({ at: frame.at, angle: frame.angle - under.angle }).rotation };
}

/** Finds something like what an item was attached to before it was copied, or leaves it standing where it is. */
export function attachAgain(floor: Floor, item: Item, was: 'wall' | 'opening' | 'item' | 'beam'): Item {
  const { place } = item;
  if (place.on !== 'floor') return item;
  const frame: Frame = { at: place.at, angle: (place.rotation * Math.PI) / 180 };
  if (was === 'item') {
    const host = surfaceUnder(floor, place.at, new Set([item.id]));
    const on = host && placeOnItem(floor, host, frame);
    return { ...item, place: on ?? { ...place, height: 0 } };
  }
  if (was === 'beam') {
    const near = beamBeside(floor, place.at, Math.max(400, item.size.depth * 2));
    if (!near) return item;
    const height = floorAt(floor, place.at) + place.height - beamUnderside(floor, near.beam);
    // Below the beam it was underneath, and beside it on a side.
    const under = height < 0 && Math.abs(near.out) < near.beam.width / 2;
    return {
      ...item,
      place: {
        on: 'beam', beamId: near.beam.id, side: under ? 'under' : near.out >= 0 ? 'left' : 'right', along: roundToStore(Math.min(beamLength(near.beam), near.along)),
        height: roundToStore(under ? -height - item.size.height : height),
      },
    };
  }
  const found = wallBeside(floor, place.at, Math.max(800, item.size.depth * 2));
  if (!found) return item;
  const wall = floor.walls[found.wallId];
  const [a, b] = [wall && floor.vertices[wall.startId], wall && floor.vertices[wall.endId]];
  const half = item.size.width / 2;
  const length = a && b ? distance(a, b) : 0;
  const along = length > 2 * half ? Math.min(length - half, Math.max(half, found.along)) : length / 2;
  return { ...item, place: { on: 'wall', wallId: found.wallId, side: found.side, along: roundToStore(along), height: place.height, gap: 0 } };
}
