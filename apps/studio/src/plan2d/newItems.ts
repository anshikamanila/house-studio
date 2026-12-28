import type { DoorType, WallSide } from '@house/geometry';
import { BUILDS, CUTOUT, DOOR, type CutoutSpec, type DoorSpec, type WallBuild } from '@house/model';

export const OPENING_TOOLS = ['door', 'window', 'cutout'] as const;
export type OpeningKind = (typeof OPENING_TOOLS)[number];

/** What the next item of each kind will be. Chosen above the drawing before it is placed. */
export interface ToolOptions {
  door: DoorType;
  cutout: { shape: 'rectangle' | 'arch' | 'ellipse'; niche: boolean };
  partition: { construction: WallBuild['construction']; height: number; thickness: number; dividesRooms: boolean };
  platform: AreaWay;
  ceiling: AreaWay;
}
/** Tools with choices of their own, shown over the drawing. */
export const CHOOSING: readonly string[] = ['door', 'cutout', 'partition', 'platform', 'ceiling'];
/** Drag a rectangle, click corner after corner, or cover a whole room. */
export type AreaWay = 'rectangle' | 'corners' | 'room';

export const FIRST_OPTIONS: ToolOptions = {
  door: 'hinged', cutout: { shape: 'rectangle', niche: false }, partition: { construction: 'timber', height: 1200, thickness: 100, dividesRooms: false }, platform: 'rectangle', ceiling: 'room',
};
export const DOOR_NAMES: Readonly<Record<DoorType, string>> = {
  hinged: 'Hinged', double: 'Double', french: 'French', sliding: 'Sliding', folding: 'Folding', pivot: 'Pivot', pocket: 'Pocket',
};
const DOOR_WIDTHS: Readonly<Record<DoorType, number>> = { hinged: 900, double: 1500, french: 1500, sliding: 900, folding: 900, pivot: 1000, pocket: 800 };

export interface NewOpening { width: number; height: number; sill: number; spec?: DoorSpec | CutoutSpec }

/** The opening that a click places. `thickness` is the wall's, and `side` is the one a niche opens to. */
export function newOpening(kind: OpeningKind, options: ToolOptions, thickness = 0, side: WallSide = 'left'): NewOpening {
  if (kind === 'window') return { width: 1200, height: 1200, sill: 900 };
  if (kind === 'door') return { width: DOOR_WIDTHS[options.door], height: 2100, sill: 0, spec: { ...DOOR, type: options.door } };
  const { shape, niche } = options.cutout;
  const spec: CutoutSpec = { ...CUTOUT, shape: { type: shape }, niche: niche ? { side, depth: Math.max(10, Math.min(150, Math.round(thickness / 2))) } : null };
  // An arch right through a wall is most often a doorway.
  return shape === 'arch' && !niche ? { width: 900, height: 2100, sill: 0, spec } : { width: 600, height: 600, sill: 1000, spec };
}
export const partitionOf = ({ partition }: ToolOptions) => ({ thickness: partition.thickness, height: partition.height, build: BUILDS[partition.construction], dividesRooms: partition.dividesRooms });
