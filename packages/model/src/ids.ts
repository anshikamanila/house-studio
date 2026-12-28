import { z } from 'zod';

const id = <P extends string>(prefix: P) =>
  z.custom<`${P}_${string}`>(
    (value) => typeof value === 'string' && value.startsWith(`${prefix}_`) && value.length > prefix.length + 1,
    { error: `expected an ID starting with "${prefix}_"` },
  );

export const projectId = id('project');
export const floorId = id('floor');
export const vertexId = id('vertex');
export const wallId = id('wall');
export const openingId = id('opening');
export const roomId = id('room');
export const assetId = id('asset');
export const groupId = id('group');
export const materialId = id('material');
export const bandId = id('band');
export const elementId = id('element');
export const modelId = id('model');

export type ProjectId = z.infer<typeof projectId>;
export type FloorId = z.infer<typeof floorId>;
export type VertexId = z.infer<typeof vertexId>;
export type WallId = z.infer<typeof wallId>;
export type OpeningId = z.infer<typeof openingId>;
export type RoomId = z.infer<typeof roomId>;
export type AssetId = z.infer<typeof assetId>;
export type GroupId = z.infer<typeof groupId>;
export type MaterialId = z.infer<typeof materialId>;
export type BandId = z.infer<typeof bandId>;
export type ElementId = z.infer<typeof elementId>;
export type ModelId = z.infer<typeof modelId>;

/** Supplies the unique part of an ID. Passed in so that tests are repeatable. */
export type UniqueSource = () => string;
