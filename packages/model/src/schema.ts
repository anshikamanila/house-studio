import { MAX_COORDINATE } from '@house/geometry';
import { z } from 'zod';
import { assetId, bandId, floorId, groupId, materialId, openingId, projectId, roomId, vertexId, wallId } from './ids.ts';

export const SCHEMA_VERSION = 3;
export const MAX_NAME_LENGTH = 120;

const coordinate = z.number().min(-MAX_COORDINATE).max(MAX_COORDINATE);
const size = z.number().positive().max(MAX_COORDINATE);
export const nameSchema = z.string().trim().min(1).max(MAX_NAME_LENGTH);
const point = z.strictObject({ x: coordinate, y: coordinate });

export const displayUnitSchema = z.enum(['mm', 'cm', 'm', 'in', 'ft-in']);
export type DisplayUnit = z.infer<typeof displayUnitSchema>;

const settings = z.strictObject({
  displayUnit: displayUnitSchema,
  defaultWallThickness: size,
  defaultWallHeight: size,
  gridSpacing: size,
});

const hex = z.string().regex(/^#[0-9a-f]{6}$/, 'expected a colour such as #1560cc');

export const materialSchema = z.strictObject({
  id: materialId,
  name: nameSchema,
  category: z.enum(['paint', 'wood', 'stone', 'ceramic', 'concrete', 'fabric', 'photo']),
  colour: hex,
  /** Drawn by the app, or `photo` for an imported picture. */
  look: z.enum(['plain', 'wood', 'marble', 'stone', 'terrazzo', 'concrete', 'fabric', 'photo']),
  assetId: assetId.nullable(),
  /** The real size that one repeat of the look covers. */
  repeat: z.strictObject({ width: size, height: size }),
  roughness: z.number().min(0).max(1),
  metalness: z.number().min(0).max(1),
});
export type Material = z.infer<typeof materialSchema>;

export const tilingSchema = z.strictObject({
  kind: z.literal('tiles'),
  materialId,
  width: z.number().min(10).max(5000),
  height: z.number().min(10).max(5000),
  joint: z.strictObject({ width: z.number().min(0).max(100), colour: hex }),
  pattern: z.enum(['grid', 'half', 'third', 'herringbone']),
  rotation: z.number().min(-360).max(360),
  /** A rule rather than a position, so that a centred layout stays centred. */
  origin: z.discriminatedUnion('at', [
    z.strictObject({ at: z.literal('surface'), x: z.enum(['left', 'right', 'tile', 'joint']), y: z.enum(['bottom', 'top', 'tile', 'joint']) }),
    /** The first tile's lower left corner, measured from the lower left of the surface. */
    z.strictObject({ at: z.literal('point'), x: coordinate, y: coordinate }),
    /** Along the inside face of a wall, starting at its left end. For floors and ceilings. */
    z.strictObject({ at: z.literal('wall'), wallId }),
  ]),
  /** A cut piece narrower than this is reported. */
  sliverLimit: z.number().min(0).max(5000),
  sparePercent: z.number().min(0).max(100),
  boxSize: z.number().int().min(1).max(10_000).nullable(),
});
export type Tiling = z.infer<typeof tilingSchema>;

export const finishSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('material'), materialId, rotation: z.number().min(-360).max(360) }),
  tilingSchema,
]);
export type Finish = z.infer<typeof finishSchema>;

/** A strip across the whole width of a wall face, such as tiles behind a worktop. */
const band = z.strictObject({ id: bandId, bottom: z.number().min(0).max(MAX_COORDINATE), height: size, finish: finishSchema });
export const faceSchema = z.strictObject({ finish: finishSchema.nullable(), bands: z.array(band) });
export type FaceFinish = z.infer<typeof faceSchema>;
export type Band = z.infer<typeof band>;
export const BARE_FACE: FaceFinish = { finish: null, bands: [] };

const vertex = z.strictObject({ id: vertexId, x: coordinate, y: coordinate });
const wall = z.strictObject({
  id: wallId,
  startId: vertexId,
  endId: vertexId,
  thickness: size,
  height: size,
  locked: z.boolean(),
  /** Looking from the start to the end. */
  left: faceSchema,
  right: faceSchema,
});

const openingBase = {
  id: openingId,
  wallId,
  offset: z.number().min(0).max(2 * MAX_COORDINATE),
  width: size,
  height: size,
  sill: z.number().min(0).max(MAX_COORDINATE),
  locked: z.boolean(),
  /** The leaf of a door, or the frame of a window. */
  materialId: materialId.nullable(),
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

const room = z.strictObject({
  id: roomId, name: nameSchema, boundary: z.array(wallId), anchor: point,
  floorFinish: finishSchema.nullable(), ceilingFinish: finishSchema.nullable(),
  /** Null to use the floor's height. */
  ceilingHeight: size.nullable(),
});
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

/** Items that are selected and moved together. Positions stay with the items. */
const group = z.strictObject({ id: groupId, name: nameSchema, members: z.array(z.union([wallId, openingId])).min(2) });

const floor = z.strictObject({
  id: floorId,
  name: nameSchema,
  elevation: coordinate,
  ceilingHeight: size,
  vertices: z.record(vertexId, vertex),
  walls: z.record(wallId, wall),
  openings: z.record(openingId, opening),
  rooms: z.record(roomId, room),
  groups: z.record(groupId, group),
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
  materials: z.record(materialId, materialSchema),
});

export type Project = z.infer<typeof projectSchema>;
export type Floor = z.infer<typeof floor>;
export type Vertex = z.infer<typeof vertex>;
export type Wall = z.infer<typeof wall>;
export type Opening = z.infer<typeof opening>;
export type RoomRecord = z.infer<typeof room>;
export type Group = z.infer<typeof group>;
export type Underlay = z.infer<typeof underlay>;
export type AssetMeta = z.infer<typeof assetSchema>;
