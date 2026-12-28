import type { CutoutSpec, DoorSpec, Element, GlassSpec, Outline, WallBuild, WindowSpec } from './schema.ts';
import type { Point } from '@house/geometry';

export const CLEAR_GLASS: GlassSpec = { thickness: 6, tint: '#cfe0e6', transparency: 0.75 };

/** What a wall is made of when nothing else is chosen. */
export const SOLID: WallBuild = { construction: 'solid', frame: null, glass: null };
export const BUILDS: Readonly<Record<WallBuild['construction'], WallBuild>> = {
  solid: SOLID,
  timber: { construction: 'timber', frame: { post: 60, rail: 60, spacing: 600, colour: '#a9825a' }, glass: null },
  metal: { construction: 'metal', frame: { post: 40, rail: 40, spacing: 900, colour: '#3b4046' }, glass: null },
  glass: { construction: 'glass', frame: { post: 40, rail: 40, spacing: 1000, colour: '#3b4046' }, glass: { ...CLEAR_GLASS, thickness: 10 } },
};

export const DOOR: DoorSpec = { type: 'hinged', handle: 'lever', hinges: 3, lock: false };
export const windowSpec = (width: number): WindowSpec => ({ frame: 50, across: Math.max(1, Math.ceil(width / 1200)), up: 1, glass: CLEAR_GLASS, grille: null, shutter: null });
export const CUTOUT: CutoutSpec = { shape: { type: 'rectangle' }, niche: null, glass: null, frame: 0, shelves: null };

type Fresh<K extends Element['kind']> = Omit<Extract<Element, { kind: K }>, 'id' | 'name' | 'locked'>;
/** Elements at common sizes. Everything can be changed afterwards. */
export const fresh = {
  platform: (outline: Outline): Fresh<'platform'> => ({ kind: 'platform', outline, height: 150, steps: null, finish: null }),
  ceiling: (outline: Outline): Fresh<'ceiling'> => ({ kind: 'ceiling', outline, drop: 200, thickness: 15, finish: null }),
  column: (at: Point): Fresh<'column'> => ({ kind: 'column', at, rotation: 0, section: { type: 'rectangle', width: 300, depth: 300 }, base: 0, height: null, materialId: null }),
  beam: (from: Point, to: Point): Fresh<'beam'> => ({ kind: 'beam', from, to, width: 200, depth: 300, top: null, materialId: null }),
  /** As close to a 175 riser as equal risers allow. */
  stair: (at: Point, rise: number): Fresh<'stair'> => ({
    kind: 'stair', at, rotation: 0, width: 900, risers: Math.max(2, Math.round(rise / 175)), going: 250, rise, turn: 'none', after: 6, style: 'solid', materialId: null,
  }),
};
