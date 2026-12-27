import { MAX_COORDINATE } from '@house/geometry';
import { z } from 'zod';
import { assetId, floorId, openingId, projectId, roomId, vertexId, wallId } from './ids.ts';

export const SCHEMA_VERSION = 1;
export const MAX_NAME_LENGTH = 120;

const coordinate = z.number().min(-MAX_COORDINATE).max(MAX_COORDINATE);
const size = z.number().positive().max(MAX_COORDINATE);
export const nameSchema = z.string().trim().min(1).max(MAX_NAME_LENGTH);
const point = z.strictObject({ x: coordinate, y: coordinate });

export const displayUnitSchema = z.enum(['mm', 'cm', 'm']);
export type DisplayUnit = z.infer<typeof displayUnitSchema>;

const settings = z.strictObject({
  displayUnit: displayUnitSchema,
  defaultWallThickness: size,
  defaultWallHeight: size,
  gridSpacing: size,
});

const vertex = z.strictObject({ id: vertexId, x: coordinate, y: coordinate });
const wall = z.strictObject({
  id: wallId,
  startId: vertexId,
  endId: vertexId,
  thickness: size,
  height: size,
});

const openingBase = {
  id: openingId,
  wallId,
  offset: z.number().min(0).max(2 * MAX_COORDINATE),
  width: size,
  height: size,
  sill: z.number().min(0).max(MAX_COORDINATE),
};
const opening = z.discriminatedUnion('kind', [
  z.strictObject({
    ...openingBase,
    kind: z.literal('door'),
    hinge: z.enum(['start', 'end']),
    swingSide: z.enum(['left', 'right']),
  }),
  z.strictObject({ ...openingBase, kind: z.literal('window') }),
]);

const room = z.strictObject({ id: roomId, name: nameSchema, boundary: z.array(wallId), anchor: point });
const underlay = z.strictObject({
  assetId,
  origin: point,
  mmPerPixel: z.number().positive(),
  rotation: z.number(),
  calibrated: z.boolean(),
  opacity: z.number().min(0).max(1),
  visible: z.boolean(),
  locked: z.boolean(),
});

const floor = z.strictObject({
  id: floorId,
  name: nameSchema,
  elevation: coordinate,
  vertices: z.record(vertexId, vertex),
  walls: z.record(wallId, wall),
  openings: z.record(openingId, opening),
  rooms: z.record(roomId, room),
  underlay: underlay.nullable(),
});

export const assetSchema = z.strictObject({
  id: assetId,
  fileName: z.string(),
  mimeType: z.string(),
  pixelWidth: z.number().int().positive(),
  pixelHeight: z.number().int().positive(),
  byteSize: z.number().int().positive(),
});

export const projectSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: projectId,
  name: nameSchema,
  createdAt: z.iso.datetime(),
  settings,
  floorOrder: z.array(floorId).min(1),
  floors: z.record(floorId, floor),
  assets: z.record(assetId, assetSchema),
});

export type Project = z.infer<typeof projectSchema>;
export type Floor = z.infer<typeof floor>;
export type Vertex = z.infer<typeof vertex>;
export type Wall = z.infer<typeof wall>;
export type Opening = z.infer<typeof opening>;
export type RoomRecord = z.infer<typeof room>;
export type Underlay = z.infer<typeof underlay>;
export type AssetMeta = z.infer<typeof assetSchema>;
