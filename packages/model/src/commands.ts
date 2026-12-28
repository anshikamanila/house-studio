import { MAX_COORDINATE, calibrate, distance, roundToStore } from '@house/geometry';
import { original, type Draft } from 'immer';
import { z } from 'zod';
import { floorId, openingId, roomId, vertexId, wallId, type FloorId, type OpeningId } from './ids.ts';
import { readProject } from './read.ts';
import { Refusal } from './refusal.ts';
import { MAX_NAME_LENGTH, assetSchema, displayUnitSchema, type Floor, type Project } from './schema.ts';
import { addWall, copyWalls, deleteWall, getWall, joinAt, moveVertex, moveWall, setWallLength, type EditContext } from './topology.ts';

const point = z.strictObject({ x: z.number(), y: z.number() });
const command = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) => z.strictObject({ type: z.literal(type), ...shape });
const onFloor = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) => z.strictObject({ type: z.literal(type), floorId, ...shape });

/** Commands are plain data. This schema is also the check applied to untrusted callers. */
export const commandSchema = z.discriminatedUnion('type', [
  command('project.rename', { name: z.string() }),
  command('project.setDisplayUnit', { unit: displayUnitSchema }),
  command('project.setDefaults', {
    wallThickness: z.number().optional(), wallHeight: z.number().optional(), gridSpacing: z.number().optional(),
  }),
  /** `document` is a saved version. It is checked and upgraded like any stored file. */
  command('project.restore', { document: z.unknown() }),
  command('floor.add', {
    name: z.string(), elevation: z.number(), copy: z.strictObject({ from: floorId, what: z.enum(['outer', 'all']) }).nullable(),
  }),
  onFloor('floor.delete', {}),
  onFloor('floor.rename', { name: z.string() }),
  onFloor('floor.setElevation', { elevation: z.number() }),
  onFloor('walls.add', {
    segments: z.array(z.strictObject({ from: point, to: point })).min(1), thickness: z.number(), height: z.number(),
  }),
  onFloor('wall.setLength', {
    wallId, measure: z.enum(['centre', 'left', 'right']), length: z.number(), fixed: z.enum(['start', 'end']),
  }),
  onFloor('wall.move', { wallId, sideways: z.number() }),
  onFloor('wall.update', { wallId, thickness: z.number().optional(), height: z.number().optional() }),
  onFloor('wall.delete', { wallId }),
  onFloor('vertex.move', { vertexId, to: point }),
  onFloor('vertex.join', { vertexId }),
  onFloor('opening.add', {
    wallId, kind: z.enum(['door', 'window']), offset: z.number(), width: z.number(), height: z.number(), sill: z.number(),
  }),
  onFloor('opening.update', {
    openingId, offset: z.number().optional(), width: z.number().optional(), height: z.number().optional(), sill: z.number().optional(),
    hinge: z.enum(['start', 'end']).optional(), swingSide: z.enum(['left', 'right']).optional(),
  }),
  onFloor('opening.delete', { openingId }),
  onFloor('room.rename', { roomId, name: z.string() }),
  onFloor('image.set', { asset: assetSchema, origin: point, mmPerPixel: z.number() }),
  onFloor('image.update', {
    origin: point.optional(), opacity: z.number().optional(), visible: z.boolean().optional(), locked: z.boolean().optional(),
  }),
  onFloor('image.calibrate', { first: point, second: point, distance: z.number() }),
  onFloor('image.remove', {}),
]);
export type Command = z.infer<typeof commandSchema>;

export const MIN_CALIBRATION_PIXELS = 20;

/** Changes the draft, or throws a Refusal. Results are rounded here; checks run afterwards in execute. */
export function applyCommand(draft: Draft<Project>, command: Command, ctx: EditContext): void {
  switch (command.type) {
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
      return;
    case 'project.restore':
      restore(draft, command.document);
      return;
    case 'floor.add': {
      const id: FloorId = `floor_${ctx.unique()}`;
      const floor: Floor = { id, name: goodName(command.name), elevation: goodLevel(command.elevation), vertices: {}, walls: {}, openings: {}, rooms: {}, underlay: null };
      if (command.copy) {
        const held = draft.floors[command.copy.from];
        const source = held && original(held);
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

function applyToFloor(draft: Draft<Project>, command: Extract<Command, { floorId: unknown }>, ctx: EditContext): void {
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

    case 'walls.add': {
      const [thickness, height] = [goodSize(command.thickness), goodSize(command.height)];
      let added = 0;
      for (const { from, to } of command.segments) {
        goodPoint(from);
        goodPoint(to);
        added += addWall(ctx, floor, from, to, thickness, height);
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
        height: goodSize(command.height), sill: goodDistance(command.sill),
      };
      floor.openings[id] = command.kind === 'door' ? { ...base, kind: 'door', hinge: 'start', swingSide: 'left' } : { ...base, kind: 'window' };
      return;
    }
    case 'opening.update': {
      const opening = floor.openings[command.openingId];
      if (!opening) throw new Refusal('not-found', 'That door or window no longer exists.', [command.openingId]);
      if (command.offset !== undefined) opening.offset = goodDistance(command.offset);
      if (command.width !== undefined) opening.width = goodSize(command.width);
      if (command.height !== undefined) opening.height = goodSize(command.height);
      if (command.sill !== undefined) opening.sill = goodDistance(command.sill);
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

    case 'room.rename': {
      const room = floor.rooms[command.roomId];
      if (!room) throw new Refusal('not-found', 'That room no longer exists.', [command.roomId]);
      room.name = goodName(command.name);
      return;
    }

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

function dropUnusedAssets(draft: Draft<Project>) {
  const used = new Set(Object.values(draft.floors).map((floor) => floor.underlay?.assetId));
  for (const asset of Object.values(draft.assets)) {
    if (!used.has(asset.id)) Reflect.deleteProperty(draft.assets, asset.id);
  }
}

/** Replaces everything except the project's identity and name, which say which project this is. */
function restore(draft: Draft<Project>, document: unknown) {
  const read = readProject(document);
  if (read.status === 'newer-version') throw new Refusal('blocked', 'This version was saved by a newer House Studio.');
  if (read.status === 'corrupt') throw new Refusal('blocked', `This version is damaged and cannot be restored: ${read.reason}`);
  const { settings, floorOrder, floors, assets } = read.project;
  Object.assign(draft, { settings, floorOrder, floors, assets });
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
