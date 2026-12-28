import { MAX_COORDINATE, calibrate, distance, roundToStore } from '@house/geometry';
import { current, type Draft } from 'immer';
import { z } from 'zod';
import { addFragment, fragmentSchema, withSpec } from './fragment.ts';
import { applyFinish, bandIn, changedBand, checkOrigins, faceRef, materialUsed, surfaceRef, turnFinishes } from './finishes.ts';
import { ELEMENT_NAMES, goodElement, placeElement } from './elements.ts';
import { bandId, elementId, floorId, groupId, materialId, openingId, roomId, vertexId, wallId, type BandId, type ElementId, type FloorId, type GroupId, type OpeningId, type WallId } from './ids.ts';
import { moveItem, standsOn, tidyItems } from './items.ts';
import { readProject } from './read.ts';
import { Refusal } from './refusal.ts';
import { CUTOUT, DOOR, windowSpec } from './defaults.ts';
import { BARE_FACE, MAX_NAME_LENGTH, assetSchema, buildSchema, cutoutSchema, displayUnitSchema, doorSchema, elementSchema, finishSchema, materialSchema, modelSchema, newElementSchema, windowSchema, type Floor, type Project } from './schema.ts';
import { addWall, copyWalls, deleteWall, getWall, joinAt, moveVertex, moveWall, setWallLength, transformWalls, type EditContext } from './topology.ts';

const point = z.strictObject({ x: z.number(), y: z.number() });
const command = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) => z.strictObject({ type: z.literal(type), ...shape });
const onFloor = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) => z.strictObject({ type: z.literal(type), floorId, ...shape });

const memberId = z.union([wallId, openingId, elementId]);
const spec = z.union([doorSchema, windowSchema, cutoutSchema]);

const singleCommandSchema = z.discriminatedUnion('type', [
  command('project.rename', { name: z.string() }),
  command('project.setDisplayUnit', { unit: displayUnitSchema }),
  command('project.setDefaults', {
    wallThickness: z.number().optional(), wallHeight: z.number().optional(), gridSpacing: z.number().optional(), walkway: z.number().nullable().optional(),
  }),
  /** `document` is a saved version. It is checked and upgraded like any stored file. */
  command('project.restore', { document: z.unknown() }),
  command('floor.add', {
    name: z.string(), elevation: z.number(), copy: z.strictObject({ from: floorId, what: z.enum(['outer', 'all']) }).nullable(),
  }),
  /** Adds a material to the project, or replaces the one with the same ID everywhere it is used. */
  command('material.set', { material: materialSchema, asset: assetSchema.optional() }),
  command('material.remove', { materialId }),
  /** Adds an imported model. It leaves the project with the last item that uses it. */
  command('model.set', { model: modelSchema, asset: assetSchema }),
  onFloor('floor.delete', {}),
  onFloor('floor.rename', { name: z.string() }),
  onFloor('floor.setElevation', { elevation: z.number() }),
  onFloor('floor.setCeiling', { height: z.number() }),
  onFloor('room.setCeiling', { roomId, height: z.number().nullable() }),
  /** Null removes the finish. */
  onFloor('finish.set', { surfaces: z.array(surfaceRef).min(1), finish: finishSchema.nullable() }),
  onFloor('band.add', { faces: z.array(faceRef).min(1), bottom: z.number(), height: z.number(), finish: finishSchema }),
  onFloor('band.update', { face: faceRef, bandId, bottom: z.number().optional(), height: z.number().optional() }),
  onFloor('band.remove', { face: faceRef, bandId }),
  onFloor('walls.add', {
    segments: z.array(z.strictObject({ from: point, to: point })).min(1), thickness: z.number(), height: z.number(),
    build: buildSchema.optional(), dividesRooms: z.boolean().optional(),
  }),
  onFloor('wall.setLength', {
    wallId, measure: z.enum(['centre', 'left', 'right']), length: z.number(), fixed: z.enum(['start', 'end']),
  }),
  onFloor('wall.move', { wallId, sideways: z.number() }),
  onFloor('wall.update', { wallId, thickness: z.number().optional(), height: z.number().optional(), build: buildSchema.optional(), dividesRooms: z.boolean().optional() }),
  onFloor('wall.delete', { wallId }),
  onFloor('vertex.move', { vertexId, to: point }),
  onFloor('vertex.join', { vertexId }),
  onFloor('opening.add', {
    wallId, kind: z.enum(['door', 'window', 'cutout']), offset: z.number(), width: z.number(), height: z.number(), sill: z.number(),
    hinge: z.enum(['start', 'end']).optional(), swingSide: z.enum(['left', 'right']).optional(), materialId: materialId.nullable().optional(),
    /** Must belong to the kind of opening. Without it, common details are used. */
    spec: spec.optional(),
  }),
  onFloor('opening.update', {
    openingId, offset: z.number().optional(), width: z.number().optional(), height: z.number().optional(), sill: z.number().optional(),
    hinge: z.enum(['start', 'end']).optional(), swingSide: z.enum(['left', 'right']).optional(), spec: spec.optional(),
  }),
  onFloor('opening.delete', { openingId }),
  onFloor('element.add', { element: newElementSchema, name: z.string().optional() }),
  /** Replaces an element with an edited one that has the same ID and kind. */
  onFloor('element.set', { element: elementSchema }),
  onFloor('element.delete', { elementId }),
  /** Turns by `angle` radians around `about`, and then moves by `by`. */
  onFloor('elements.transform', { ids: z.array(elementId).min(1), by: point, angle: z.number(), about: point }),
  onFloor('room.rename', { roomId, name: z.string() }),
  onFloor('image.set', { asset: assetSchema, origin: point, mmPerPixel: z.number() }),
  onFloor('image.update', {
    origin: point.optional(), opacity: z.number().optional(), visible: z.boolean().optional(), locked: z.boolean().optional(),
  }),
  onFloor('image.calibrate', { first: point, second: point, distance: z.number() }),
  onFloor('image.remove', {}),
  /** Moves by `by` after turning by `angle` radians around `about`. */
  onFloor('walls.transform', { wallIds: z.array(wallId).min(1), by: point, angle: z.number(), about: point }),
  onFloor('fragment.add', { fragment: fragmentSchema, by: point }),
  onFloor('items.lock', { ids: z.array(memberId).min(1), locked: z.boolean() }),
  onFloor('group.add', { name: z.string(), members: z.array(memberId).min(2) }),
  onFloor('group.rename', { groupId, name: z.string() }),
  onFloor('group.remove', { groupId }),
]);
export type SingleCommand = z.infer<typeof singleCommandSchema>;

/** Commands are plain data. This schema is also the check applied to untrusted callers. */
export const commandSchema = z.discriminatedUnion('type', [
  ...singleCommandSchema.options,
  /** Several commands as one step. All of them apply, or none do. Rules are checked once, at the end. */
  command('batch', { commands: z.array(singleCommandSchema).min(1) }),
]);
export type Command = z.infer<typeof commandSchema>;

export const MIN_CALIBRATION_PIXELS = 20;

/** Changes the draft, or throws a Refusal. Results are rounded here; checks run afterwards in execute. */
export function applyCommand(draft: Draft<Project>, command: Command, ctx: EditContext): void {
  switch (command.type) {
    case 'batch':
      for (const each of command.commands) applyCommand(draft, each, ctx);
      return;
    case 'project.rename':
      draft.name = goodName(command.name);
      return;
    case 'project.setDisplayUnit':
      draft.settings.displayUnit = command.unit;
      return;
    case 'project.setDefaults':
      if (command.wallThickness !== undefined) draft.settings.defaultWallThickness = goodSize(command.wallThickness);
      if (command.wallHeight !== undefined) draft.settings.defaultWallHeight = goodSize(command.wallHeight);
      if (command.gridSpacing !== undefined) draft.settings.gridSpacing = goodSize(command.gridSpacing);
      if (command.walkway !== undefined) draft.settings.walkway = command.walkway === null ? null : goodSize(command.walkway);
      return;
    case 'project.restore':
      restore(draft, command.document);
      return;
    case 'material.set': {
      const { material, asset } = command;
      if ((material.look === 'photo') !== (material.assetId !== null)) throw new Refusal('invalid-value', 'A picture material needs its picture.');
      if (asset) draft.assets[asset.id] = asset;
      draft.materials[material.id] = { ...material, name: goodName(material.name) };
      dropUnusedAssets(draft);
      return;
    }
    case 'material.remove': {
      if (!draft.materials[command.materialId]) throw new Refusal('not-found', 'That material no longer exists.', [command.materialId]);
      if (materialUsed(current(draft), command.materialId)) throw new Refusal('blocked', 'This material is in use. Choose another finish where it is used, then remove it.', [command.materialId]);
      Reflect.deleteProperty(draft.materials, command.materialId);
      dropUnusedAssets(draft);
      return;
    }
    case 'model.set':
      draft.assets[command.asset.id] = command.asset;
      draft.models[command.model.id] = { ...command.model, name: goodName(command.model.name) };
      return;
    case 'floor.add': {
      const id: FloorId = `floor_${ctx.unique()}`;
      const floor: Floor = { id, name: goodName(command.name), elevation: goodLevel(command.elevation), ceilingHeight: command.copy ? draft.floors[command.copy.from]?.ceilingHeight ?? draft.settings.defaultWallHeight : draft.settings.defaultWallHeight, vertices: {}, walls: {}, openings: {}, rooms: {}, elements: {}, groups: {}, underlay: null };
      if (command.copy) {
        const held = draft.floors[command.copy.from];
        const source = held && current(held);
        if (!source) throw new Refusal('not-found', 'The floor to copy no longer exists.', [command.copy.from]);
        copyWalls(ctx, source, floor, command.copy.what);
      }
      draft.floors[id] = floor;
      draft.floorOrder.push(id);
      sortFloors(draft);
      return;
    }
    default:
      applyToFloor(draft, command, ctx);
  }
}

/** An item whose wall is deleted goes with it, but nothing can be put on something that is not there. */
function needHost(floor: Draft<Floor>, id: ElementId) {
  if (tidyItems(current(floor)).includes(id)) throw new Refusal('not-found', 'What this item is attached to no longer exists.', [id]);
}

function applyToFloor(draft: Draft<Project>, command: Extract<SingleCommand, { floorId: unknown }>, ctx: EditContext): void {
  const floor = draft.floors[command.floorId];
  if (!floor) throw new Refusal('not-found', 'That floor no longer exists.', [command.floorId]);

  switch (command.type) {
    case 'floor.rename':
      floor.name = goodName(command.name);
      return;
    case 'floor.setElevation':
      floor.elevation = goodLevel(command.elevation);
      sortFloors(draft);
      return;
    case 'floor.delete':
      if (draft.floorOrder.length === 1) throw new Refusal('blocked', 'A project needs at least one floor.', [floor.id]);
      draft.floorOrder.splice(draft.floorOrder.indexOf(floor.id), 1);
      Reflect.deleteProperty(draft.floors, floor.id);
      dropUnusedAssets(draft);
      return;

    case 'floor.setCeiling':
      floor.ceilingHeight = goodSize(command.height);
      return;
    case 'room.setCeiling': {
      const room = floor.rooms[command.roomId];
      if (!room) throw new Refusal('not-found', 'That room no longer exists.', [command.roomId]);
      room.ceilingHeight = command.height === null ? null : goodSize(command.height);
      return;
    }
    case 'finish.set':
      for (const surface of command.surfaces) applyFinish(floor, surface, command.finish);
      checkOrigins(floor, command.finish);
      return;
    case 'band.add':
      for (const face of command.faces) {
        const id: BandId = `band_${ctx.unique()}`;
        bandIn(floor, face).push({ id, bottom: goodDistance(command.bottom), height: goodSize(command.height), finish: command.finish });
      }
      return;
    case 'band.update': {
      const band = changedBand(floor, command.face, command.bandId);
      if (command.bottom !== undefined) band.bottom = goodDistance(command.bottom);
      if (command.height !== undefined) band.height = goodSize(command.height);
      return;
    }
    case 'band.remove': {
      const band = changedBand(floor, command.face, command.bandId);
      const list = bandIn(floor, command.face);
      list.splice(list.indexOf(band), 1);
      return;
    }

    case 'walls.add': {
      const [thickness, height] = [goodSize(command.thickness), goodSize(command.height)];
      let added = 0;
      for (const { from, to } of command.segments) {
        goodPoint(from);
        goodPoint(to);
        added += addWall(ctx, floor, from, to, thickness, height, command.build, command.dividesRooms).length;
      }
      if (added === 0) throw new Refusal('blocked', 'There is already a wall here.');
      return;
    }
    case 'wall.setLength':
      setWallLength(floor, command.wallId, command.measure, goodSize(command.length), command.fixed);
      return;
    case 'wall.move':
      moveWall(floor, command.wallId, command.sideways);
      return;
    case 'wall.update': {
      const wall = getWall(floor, command.wallId);
      if (command.thickness !== undefined) wall.thickness = goodSize(command.thickness);
      if (command.height !== undefined) wall.height = goodSize(command.height);
      if (command.build) Object.assign(wall, command.build);
      if (command.build?.construction === 'glass') Object.assign(wall, { left: BARE_FACE, right: BARE_FACE });
      if (command.dividesRooms !== undefined) wall.dividesRooms = command.dividesRooms;
      return;
    }
    case 'wall.delete':
      deleteWall(floor, command.wallId);
      return;
    case 'vertex.move':
      moveVertex(ctx, floor, command.vertexId, goodPoint(command.to));
      return;
    case 'vertex.join':
      joinAt(ctx, floor, command.vertexId);
      return;

    case 'opening.add': {
      getWall(floor, command.wallId);
      const id: OpeningId = `opening_${ctx.unique()}`;
      const base = {
        id, wallId: command.wallId, offset: goodDistance(command.offset), width: goodSize(command.width),
        height: goodSize(command.height), sill: goodDistance(command.sill), locked: false, materialId: command.materialId ?? null,
      };
      const details = command.spec ?? { door: DOOR, window: windowSpec(command.width), cutout: CUTOUT }[command.kind];
      floor.openings[id] = withSpec(base, command.kind, details, command.hinge ?? 'start', command.swingSide ?? 'left');
      return;
    }
    case 'opening.update': {
      const opening = floor.openings[command.openingId];
      if (!opening) throw new Refusal('not-found', 'That door or window no longer exists.', [command.openingId]);
      if (command.offset !== undefined) opening.offset = goodDistance(command.offset);
      if (command.width !== undefined) opening.width = goodSize(command.width);
      if (command.height !== undefined) opening.height = goodSize(command.height);
      if (command.sill !== undefined) opening.sill = goodDistance(command.sill);
      if (command.spec) opening.spec = withSpec(current(opening), opening.kind, command.spec, 'start', 'left').spec;
      if (command.hinge === undefined && command.swingSide === undefined) return;
      if (opening.kind !== 'door') throw new Refusal('invalid-value', 'Only a door has a hinge and swing.', [opening.id]);
      if (command.hinge) opening.hinge = command.hinge;
      if (command.swingSide) opening.swingSide = command.swingSide;
      return;
    }
    case 'opening.delete':
      if (!floor.openings[command.openingId]) throw new Refusal('not-found', 'That door or window no longer exists.', [command.openingId]);
      Reflect.deleteProperty(floor.openings, command.openingId);
      return;

    case 'element.add': {
      const id: ElementId = `element_${ctx.unique()}`;
      const { kind } = command.element;
      const names = new Set(Object.values(floor.elements).map((element) => element.name));
      const base = command.name === undefined ? ELEMENT_NAMES[kind] : goodName(command.name);
      let number = 1;
      while (names.has(`${base} ${number}`)) number += 1;
      const name = command.name === undefined || (kind === 'item' && base.length + 5 <= MAX_NAME_LENGTH) ? `${base} ${number}` : base;
      floor.elements[id] = goodElement({ ...command.element, id, name, locked: false });
      needHost(floor, id);
      return;
    }
    case 'element.set': {
      const { element } = command;
      const old = elementIn(floor, element.id);
      if (old.kind !== element.kind) throw new Refusal('invalid-value', 'An element cannot become another kind.', [element.id]);
      floor.elements[element.id] = goodElement({ ...element, name: goodName(element.name) });
      needHost(floor, element.id);
      return;
    }
    case 'element.delete':
      elementIn(floor, command.elementId);
      Reflect.deleteProperty(floor.elements, command.elementId);
      return;
    case 'elements.transform':
      goodPoint(command.by);
      goodPoint(command.about);
      {
        const before = current(floor);
        const moving = new Set(command.ids);
        for (const id of moving) {
          const element = current(elementIn(floor, id));
          // What stands on something that moves is carried along with it.
          if (element.kind === 'item' && [...moving].some((other) => standsOn(before, id, other))) continue;
          floor.elements[id] = element.kind === 'item' ? moveItem(before, element, command.by, command.angle, command.about) : placeElement(element, command.by, command.angle, command.about);
        }
      }
      return;

    case 'room.rename': {
      const room = floor.rooms[command.roomId];
      if (!room) throw new Refusal('not-found', 'That room no longer exists.', [command.roomId]);
      room.name = goodName(command.name);
      return;
    }

    case 'walls.transform':
      goodPoint(command.by);
      transformWalls(ctx, floor, command.wallIds, command.by, command.angle, goodPoint(command.about));
      turnFinishes(floor, command.wallIds, command.angle);
      return;
    case 'fragment.add':
      for (const { from, to } of command.fragment.walls) [from, to].forEach((each) => goodPoint({ x: each.x + command.by.x, y: each.y + command.by.y }));
      addFragment(ctx, floor, command.fragment, command.by);
      return;
    case 'items.lock':
      for (const id of command.ids) item(floor, id).locked = command.locked;
      return;
    case 'group.add': {
      const members = [...new Set(command.members)];
      if (members.length < 2) throw new Refusal('invalid-value', 'A group needs at least two items.');
      for (const id of members) item(floor, id);
      const chosen = new Set<string>(members);
      // An item is in one group at most, so it leaves its old one.
      for (const group of Object.values(floor.groups)) group.members = group.members.filter((id) => !chosen.has(id));
      const id: GroupId = `group_${ctx.unique()}`;
      floor.groups[id] = { id, name: goodName(command.name), members };
      return;
    }
    case 'group.rename': {
      const group = floor.groups[command.groupId];
      if (!group) throw new Refusal('not-found', 'That group no longer exists.', [command.groupId]);
      group.name = goodName(command.name);
      return;
    }
    case 'group.remove':
      if (!floor.groups[command.groupId]) throw new Refusal('not-found', 'That group no longer exists.', [command.groupId]);
      Reflect.deleteProperty(floor.groups, command.groupId);
      return;

    case 'image.set':
      draft.assets[command.asset.id] = command.asset;
      floor.underlay = {
        assetId: command.asset.id, origin: goodPoint(command.origin), mmPerPixel: command.mmPerPixel, rotation: 0,
        calibrated: false, opacity: 0.5, visible: true, locked: false,
      };
      dropUnusedAssets(draft);
      return;
    case 'image.remove':
      floor.underlay = null;
      dropUnusedAssets(draft);
      return;
    case 'image.update':
    case 'image.calibrate': {
      const image = floor.underlay;
      if (!image) throw new Refusal('not-found', 'This floor has no plan image.');
      if (command.type === 'image.calibrate') {
        if (distance(command.first, command.second) < MIN_CALIBRATION_PIXELS) {
          throw new Refusal('invalid-value', 'These points are too close together to be accurate. Pick points further apart.');
        }
        const next = calibrate(image, command.first, command.second, goodSize(command.distance));
        Object.assign(image, { mmPerPixel: next.mmPerPixel, origin: goodPoint(next.origin), calibrated: true });
        return;
      }
      if (command.origin) {
        if (image.locked) throw new Refusal('blocked', 'The plan image is locked. Unlock it to move it.');
        image.origin = goodPoint(command.origin);
      }
      if (command.opacity !== undefined) image.opacity = command.opacity;
      if (command.visible !== undefined) image.visible = command.visible;
      if (command.locked !== undefined) image.locked = command.locked;
    }
  }
}

function item(floor: Draft<Floor>, id: z.infer<typeof memberId>) {
  const found = floor.walls[id as WallId] ?? floor.openings[id as OpeningId] ?? floor.elements[id as ElementId];
  if (!found) throw new Refusal('not-found', 'That item no longer exists.', [id]);
  return found;
}

function elementIn(floor: Draft<Floor>, id: ElementId) {
  const found = floor.elements[id];
  if (!found) throw new Refusal('not-found', 'That element no longer exists.', [id]);
  return found;
}

/** Keeps groups to items that exist. Pieces of a divided wall stay in its group, and a group of one is no group. */
export function tidyGroups(floor: Draft<Floor>, lineage: ReadonlyMap<string, string>) {
  for (const group of Object.values(floor.groups)) {
    const members = new Set(group.members);
    for (const [id, parent] of lineage) if (members.has(parent as WallId) || members.has(id as WallId)) members.add(id as WallId).add(parent as WallId);
    const kept = [...members].filter((id) => id in floor.walls || id in floor.openings || id in floor.elements);
    if (kept.length < 2) Reflect.deleteProperty(floor.groups, group.id);
    else if (kept.length !== group.members.length || kept.some((id, index) => id !== group.members[index])) group.members = kept;
  }
}

/** Models that no item uses leave the project. */
export function dropUnusedModels(draft: Draft<Project>) {
  const models = Object.values(draft.models);
  if (models.length === 0) return;
  const used = new Set(Object.values(draft.floors).flatMap((floor) => Object.values(floor.elements).flatMap((element) => (element.kind === 'item' && element.spec.form === 'model' ? [element.spec.modelId] : []))));
  const unused = models.filter((model) => !used.has(model.id));
  for (const { id } of unused) Reflect.deleteProperty(draft.models, id);
  if (unused.length > 0) dropUnusedAssets(draft);
}

function dropUnusedAssets(draft: Draft<Project>) {
  const used = new Set([...Object.values(draft.floors).map((floor) => floor.underlay?.assetId), ...Object.values(draft.materials).map((material) => material.assetId), ...Object.values(draft.models).map((model) => model.assetId)]);
  for (const asset of Object.values(draft.assets)) {
    if (!used.has(asset.id)) Reflect.deleteProperty(draft.assets, asset.id);
  }
}

/** Replaces everything except the project's identity and name, which say which project this is. */
function restore(draft: Draft<Project>, document: unknown) {
  const read = readProject(document);
  if (read.status === 'newer-version') throw new Refusal('blocked', 'This version was saved by a newer House Studio.');
  if (read.status === 'corrupt') throw new Refusal('blocked', `This version is damaged and cannot be restored: ${read.reason}`);
  const { settings, floorOrder, floors, assets, materials, models } = read.project;
  Object.assign(draft, { settings, floorOrder, floors, assets, materials, models });
}

/** Keeps the order that everything else relies on: lowest floor first. */
function sortFloors(draft: Draft<Project>) {
  const level = (id: FloorId) => draft.floors[id]?.elevation ?? 0;
  const sorted = [...draft.floorOrder].sort((a, b) => level(a) - level(b));
  if (sorted.some((id, index) => id !== draft.floorOrder[index])) draft.floorOrder = sorted;
}

function goodLevel(value: number): number {
  if (Math.abs(value) > MAX_COORDINATE) throw new Refusal('invalid-value', 'Enter a level between -500 m and 500 m.');
  return roundToStore(value);
}

function goodSize(value: number): number {
  const size = roundToStore(value);
  if (size <= 0 || size > MAX_COORDINATE) throw new Refusal('invalid-value', 'Enter a length greater than 0 and up to 500 m.');
  return size;
}

function goodDistance(value: number): number {
  const size = roundToStore(value);
  if (size < 0 || size > MAX_COORDINATE) throw new Refusal('invalid-value', 'Enter a distance from 0 to 500 m.');
  return size;
}

function goodPoint({ x, y }: { x: number; y: number }) {
  if (Math.max(Math.abs(x), Math.abs(y)) > MAX_COORDINATE) throw new Refusal('invalid-value', 'Stay within 500 m of the plan origin.');
  return { x: roundToStore(x), y: roundToStore(y) };
}

function goodName(name: string): string {
  const problem = nameProblem(name);
  if (problem) throw new Refusal('invalid-value', problem);
  return name.trim();
}

/** Explains why a project, floor or room name cannot be used, or returns null. */
export function nameProblem(name: string): string | null {
  const { length } = name.trim();
  if (length === 0) return 'Enter a name.';
  return length > MAX_NAME_LENGTH ? `Use ${MAX_NAME_LENGTH} characters or fewer.` : null;
}
