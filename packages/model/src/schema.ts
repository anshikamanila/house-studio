import { MAX_COORDINATE } from '@house/geometry';
import { z } from 'zod';
import { assetId, bandId, elementId, floorId, groupId, materialId, openingId, projectId, roomId, vertexId, wallId } from './ids.ts';

export const SCHEMA_VERSION = 4;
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

export const glassSchema = z.strictObject({ thickness: z.number().min(1).max(200), tint: hex, transparency: z.number().min(0).max(1) });
export type GlassSpec = z.infer<typeof glassSchema>;

/** What a wall is made of. Timber and metal have a frame, and glass may have one. */
export const buildSchema = z.strictObject({
  construction: z.enum(['solid', 'timber', 'metal', 'glass']),
  frame: z.strictObject({ post: z.number().min(5).max(1000), rail: z.number().min(5).max(1000), spacing: z.number().min(50).max(MAX_COORDINATE), colour: hex }).nullable(),
  glass: glassSchema.nullable(),
});
export type WallBuild = z.infer<typeof buildSchema>;

const vertex = z.strictObject({ id: vertexId, x: coordinate, y: coordinate });
const wall = z.strictObject({
  id: wallId,
  startId: vertexId,
  endId: vertexId,
  thickness: size,
  height: size,
  locked: z.boolean(),
  ...buildSchema.shape,
  /** False for a partition that stands inside a room. */
  dividesRooms: z.boolean(),
  /** Looking from the start to the end. */
  left: faceSchema,
  right: faceSchema,
});

export const doorSchema = z.strictObject({
  type: z.enum(['hinged', 'double', 'french', 'sliding', 'folding', 'pivot', 'pocket']),
  handle: z.enum(['lever', 'knob', 'pull', 'none']),
  hinges: z.number().int().min(2).max(6),
  lock: z.boolean(),
});
export type DoorSpec = z.infer<typeof doorSchema>;

export const windowSchema = z.strictObject({
  frame: z.number().min(5).max(500),
  across: z.number().int().min(1).max(40),
  up: z.number().int().min(1).max(40),
  glass: glassSchema,
  grille: z.strictObject({ pattern: z.enum(['upright', 'crossed']), spacing: z.number().min(30).max(2000) }).nullable(),
  shutter: z.strictObject({ type: z.enum(['hinged', 'roller']), open: z.boolean() }).nullable(),
});
export type WindowSpec = z.infer<typeof windowSchema>;

const fraction = z.number().min(0).max(1);
export const cutoutSchema = z.strictObject({
  shape: z.discriminatedUnion('type', [
    z.strictObject({ type: z.enum(['rectangle', 'arch', 'ellipse']) }),
    /** Fractions of the width and height, so that the shape always fits its box. */
    z.strictObject({ type: z.literal('polygon'), points: z.array(z.strictObject({ x: fraction, y: fraction })).min(3).max(100) }),
  ]),
  /** Null goes right through the wall. */
  niche: z.strictObject({ side: z.enum(['left', 'right']), depth: size }).nullable(),
  glass: glassSchema.nullable(),
  /** Around the glass. 0 for none. */
  frame: z.number().min(0).max(500),
  shelves: z.strictObject({ count: z.number().int().min(1).max(30), thickness: z.number().min(3).max(300) }).nullable(),
});
export type CutoutSpec = z.infer<typeof cutoutSchema>;

const openingBase = {
  id: openingId,
  wallId,
  offset: z.number().min(0).max(2 * MAX_COORDINATE),
  width: size,
  height: size,
  sill: z.number().min(0).max(MAX_COORDINATE),
  locked: z.boolean(),
  /** The leaf of a door, the frame of a window, or the inside of a cut-out. */
  materialId: materialId.nullable(),
};
const opening = z.discriminatedUnion('kind', [
  z.strictObject({
    ...openingBase,
    kind: z.literal('door'),
    hinge: z.enum(['start', 'end']),
    swingSide: z.enum(['left', 'right']),
    spec: doorSchema,
  }),
  z.strictObject({ ...openingBase, kind: z.literal('window'), spec: windowSchema }),
  z.strictObject({ ...openingBase, kind: z.literal('cutout'), spec: cutoutSchema }),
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

const outline = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('room'), roomId }),
  z.strictObject({ kind: z.literal('polygon'), points: z.array(point).min(3).max(200) }),
]);
export type Outline = z.infer<typeof outline>;

const elementBase = { name: nameSchema, locked: z.boolean() };
const degrees = z.number().min(-360).max(360);
const shapes = {
  platform: z.strictObject({
    ...elementBase, kind: z.literal('platform'), outline,
    /** From the floor level. Negative for a sunken area. */
    height: z.number().min(-20_000).max(20_000),
    steps: z.strictObject({ side: z.number().int().min(0), risers: z.number().int().min(1).max(100), going: size, width: size.nullable() }).nullable(),
    /** Null takes the room's floor finish. */
    finish: finishSchema.nullable(),
  }),
  ceiling: z.strictObject({ ...elementBase, kind: z.literal('ceiling'), outline, drop: size, thickness: size, finish: finishSchema.nullable() }),
  column: z.strictObject({
    ...elementBase, kind: z.literal('column'), at: point, rotation: degrees,
    section: z.discriminatedUnion('type', [z.strictObject({ type: z.literal('rectangle'), width: size, depth: size }), z.strictObject({ type: z.literal('round'), diameter: size })]),
    base: coordinate,
    /** Null reaches the ceiling. */
    height: size.nullable(), materialId: materialId.nullable(),
  }),
  beam: z.strictObject({
    ...elementBase, kind: z.literal('beam'), from: point, to: point, width: size, depth: size,
    /** Null is against the ceiling. */
    top: coordinate.nullable(), materialId: materialId.nullable(),
  }),
  stair: z.strictObject({
    ...elementBase, kind: z.literal('stair'), at: point, rotation: degrees, width: size, risers: z.number().int().min(2).max(100), going: size, rise: size,
    turn: z.enum(['none', 'left', 'right']), after: z.number().int().min(1).max(100), style: z.enum(['solid', 'open']), materialId: materialId.nullable(),
  }),
};
const withId = { id: elementId };
/** Everything that stands apart from walls. */
export const elementSchema = z.discriminatedUnion('kind', [
  shapes.platform.extend(withId), shapes.ceiling.extend(withId), shapes.column.extend(withId), shapes.beam.extend(withId), shapes.stair.extend(withId),
]);
export type Element = z.infer<typeof elementSchema>;
const unnamed = { name: true, locked: true } as const;
/** An element that has no identity yet. */
export const newElementSchema = z.discriminatedUnion('kind', [
  shapes.platform.omit(unnamed), shapes.ceiling.omit(unnamed), shapes.column.omit(unnamed), shapes.beam.omit(unnamed), shapes.stair.omit(unnamed),
]);
export type NewElement = z.infer<typeof newElementSchema>;

/** Items that are selected and moved together. Positions stay with the items. */
const group = z.strictObject({ id: groupId, name: nameSchema, members: z.array(z.union([wallId, openingId, elementId])).min(2) });

const floor = z.strictObject({
  id: floorId,
  name: nameSchema,
  elevation: coordinate,
  ceilingHeight: size,
  vertices: z.record(vertexId, vertex),
  walls: z.record(wallId, wall),
  openings: z.record(openingId, opening),
  rooms: z.record(roomId, room),
  elements: z.record(elementId, elementSchema),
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
