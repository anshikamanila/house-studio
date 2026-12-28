import type { Draft } from 'immer';
import { z } from 'zod';
import { bandId, elementId, openingId, roomId, wallId, type BandId, type MaterialId, type WallId } from './ids.ts';
import { remapPlace, type Remap } from './items.ts';
import { Refusal } from './refusal.ts';
import type { Element, Finish, Floor, Project } from './schema.ts';

export const faceRef = z.strictObject({ wallId, side: z.enum(['left', 'right']) });
export type FaceRef = z.infer<typeof faceRef>;

/** Anything that can carry a finish. It names an entity, so it follows every change of shape. */
export const surfaceRef = z.discriminatedUnion('on', [
  z.strictObject({ on: z.literal('floor'), roomId }),
  z.strictObject({ on: z.literal('ceiling'), roomId }),
  z.strictObject({ on: z.literal('wall'), ...faceRef.shape }),
  z.strictObject({ on: z.literal('band'), ...faceRef.shape, bandId }),
  z.strictObject({ on: z.literal('opening'), openingId }),
  /** Items have parts with a finish each. */
  z.strictObject({ on: z.literal('element'), elementId, part: z.string().optional() }),
]);
export type SurfaceRef = z.infer<typeof surfaceRef>;

const plain = (id: MaterialId | null | undefined): Finish | null => (id ? { kind: 'material', materialId: id, rotation: 0 } : null);

export function finishOf(floor: Floor, surface: SurfaceRef): Finish | null {
  switch (surface.on) {
    case 'floor': return floor.rooms[surface.roomId]?.floorFinish ?? null;
    case 'ceiling': return floor.rooms[surface.roomId]?.ceilingFinish ?? null;
    case 'wall': return floor.walls[surface.wallId]?.[surface.side].finish ?? null;
    case 'band': return floor.walls[surface.wallId]?.[surface.side].bands.find((band) => band.id === surface.bandId)?.finish ?? null;
    case 'opening': {
      const id = floor.openings[surface.openingId]?.materialId;
      return plain(id);
    }
    case 'element': {
      const element = floor.elements[surface.elementId];
      if (!element) return null;
      if (element.kind === 'item') return plain(element.finishes[surface.part ?? '']);
      return 'finish' in element ? element.finish : plain(element.materialId);
    }
  }
}

export function applyFinish(floor: Draft<Floor>, surface: SurfaceRef, finish: Finish | null) {
  switch (surface.on) {
    case 'floor':
    case 'ceiling': {
      const room = floor.rooms[surface.roomId];
      if (!room) throw new Refusal('not-found', 'That room no longer exists.', [surface.roomId]);
      if (surface.on === 'floor') room.floorFinish = finish;
      else room.ceilingFinish = finish;
      return;
    }
    case 'wall':
      if (finish && floor.walls[surface.wallId]?.construction === 'glass') throw new Refusal('invalid-value', 'A glass wall has a tint instead of a finish.', [surface.wallId]);
      faceIn(floor, surface).finish = finish;
      return;
    case 'band': {
      if (!finish) throw new Refusal('invalid-value', 'A strip needs a finish. Remove the strip instead.');
      changedBand(floor, surface, surface.bandId).finish = finish;
      return;
    }
    case 'opening': {
      const opening = floor.openings[surface.openingId];
      if (!opening) throw new Refusal('not-found', 'That door or window no longer exists.', [surface.openingId]);
      if (finish?.kind === 'tiles') throw new Refusal('invalid-value', 'Doors and windows cannot be tiled.', [opening.id]);
      opening.materialId = finish?.materialId ?? null;
      return;
    }
    case 'element': {
      const element = floor.elements[surface.elementId];
      if (!element) throw new Refusal('not-found', 'That element no longer exists.', [surface.elementId]);
      if (element.kind === 'item') {
        if (!surface.part) throw new Refusal('invalid-value', 'Choose a part of the item first.', [element.id]);
        if (finish?.kind === 'tiles') throw new Refusal('invalid-value', 'Furniture and fittings cannot be tiled.', [element.id]);
        if (finish) element.finishes = { ...element.finishes, [surface.part]: finish.materialId };
        else element.finishes = Object.fromEntries(Object.entries(element.finishes).filter(([part]) => part !== surface.part));
      } else if ('finish' in element) element.finish = finish;
      else if (finish?.kind === 'tiles') throw new Refusal('invalid-value', 'Columns, beams and stairs cannot be tiled.', [element.id]);
      else element.materialId = finish?.materialId ?? null;
    }
  }
}

function faceIn(floor: Draft<Floor>, { wallId: id, side }: FaceRef) {
  const wall = floor.walls[id];
  if (!wall) throw new Refusal('not-found', 'That wall no longer exists.', [id]);
  // A new wall shares its bare face with others, so each change makes its own copy.
  wall[side] = { finish: wall[side].finish, bands: [...wall[side].bands] };
  return wall[side];
}
export const bandIn = (floor: Draft<Floor>, face: FaceRef) => faceIn(floor, face).bands;

export function changedBand(floor: Draft<Floor>, face: FaceRef, id: BandId) {
  const list = faceIn(floor, face).bands;
  const index = list.findIndex((band) => band.id === id);
  const band = list[index];
  if (!band) throw new Refusal('not-found', 'That strip no longer exists.', [face.wallId]);
  const copy = { ...band };
  list[index] = copy;
  return copy;
}

export function checkOrigins(floor: Draft<Floor>, finish: Finish | null) {
  if (finish?.kind === 'tiles' && finish.origin.at === 'wall' && !floor.walls[finish.origin.wallId]) {
    throw new Refusal('not-found', 'The wall to start from no longer exists.', [finish.origin.wallId]);
  }
}

const found = new WeakMap<Floor, { materials: MaterialId[] }>();

/** Every material used on a floor. */
export function finishesIn(floor: Floor): { materials: MaterialId[] } {
  let result = found.get(floor);
  if (result) return result;
  const ids = new Set<MaterialId>();
  const add = (finish: Finish | null) => { if (finish) ids.add(finish.materialId); };
  for (const wall of Object.values(floor.walls)) {
    for (const face of [wall.left, wall.right]) {
      add(face.finish);
      for (const band of face.bands) add(band.finish);
    }
  }
  for (const room of Object.values(floor.rooms)) [room.floorFinish, room.ceilingFinish].forEach(add);
  for (const opening of Object.values(floor.openings)) if (opening.materialId) ids.add(opening.materialId);
  for (const element of Object.values(floor.elements)) {
    if (element.kind === 'item') for (const id of Object.values(element.finishes)) ids.add(id);
    else if ('finish' in element) add(element.finish);
    else if (element.materialId) ids.add(element.materialId);
  }
  result = { materials: [...ids] };
  found.set(floor, result);
  return result;
}

export const materialUsed = (project: Project, id: MaterialId) => Object.values(project.floors).some((floor) => finishesIn(floor).materials.includes(id));

/** A tiling that starts at a wall which has since gone, or been joined to another, starts there or in the middle instead. */
export function tidyOrigins(floor: Draft<Floor>, lineage: ReadonlyMap<string, string>) {
  const finishes = [...Object.values(floor.rooms).flatMap((room) => [room.floorFinish, room.ceilingFinish]), ...Object.values(floor.elements).map((element) => ('finish' in element ? element.finish : null))];
  for (const finish of finishes) {
    if (finish?.kind !== 'tiles' || finish.origin.at !== 'wall' || finish.origin.wallId in floor.walls) continue;
    let id: string | undefined = finish.origin.wallId;
    while (id !== undefined && !(id in floor.walls)) id = lineage.get(id);
    finish.origin = id === undefined ? { at: 'surface', x: 'tile', y: 'tile' } : { at: 'wall', wallId: id as WallId };
  }
}

/** Grain and tiles turn with a room that is turned as a whole. */
export function turnFinishes(floor: Draft<Floor>, wallIds: readonly WallId[], angle: number) {
  if (angle === 0) return;
  const turned = new Set<string>(wallIds);
  const by = Math.round((angle * 180) / Math.PI * 1000) / 1000;
  for (const room of Object.values(floor.rooms)) {
    if (!room.boundary.every((id) => turned.has(id))) continue;
    for (const part of ['floorFinish', 'ceilingFinish'] as const) {
      const finish = room[part];
      if (finish && !(finish.kind === 'tiles' && finish.origin.at === 'wall')) room[part] = { ...finish, rotation: (finish.rotation + by) % 360 };
    }
  }
}

/** The same finish on a copy, where walls have other IDs. */
export function remapOrigin(finish: Finish | null, idOf: (id: WallId) => WallId | undefined): Finish | null {
  if (finish?.kind !== 'tiles' || finish.origin.at !== 'wall') return finish;
  const id = idOf(finish.origin.wallId);
  return { ...finish, origin: id ? { at: 'wall', wallId: id } : { at: 'surface', x: 'tile', y: 'tile' } };
}

/** The same element on a copy, where everything has other IDs. Null if it covers or is attached to something that was not copied. */
export function remapElement(element: Element, ids: Remap): Element | null {
  if (element.kind === 'item') {
    const place = remapPlace(element.place, ids);
    return place && { ...element, place };
  }
  if (!('outline' in element)) return element;
  const { outline } = element;
  const finish = remapOrigin(element.finish, ids.wall);
  if (outline.kind === 'polygon') return { ...element, finish };
  const id = ids.room(outline.roomId);
  return id ? { ...element, finish, outline: { kind: 'room', roomId: id } } : null;
}
