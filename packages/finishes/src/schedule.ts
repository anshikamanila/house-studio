import { stairHoles, type FloorId, type MaterialId, type Project, type RoomId, type SurfaceRef } from '@house/model';
import { layoutOf, surfacesOf, type Surface } from './surfaces.ts';

/** Tiles to buy. One whole tile is counted for each cut piece, so offcuts are not reused. */
export interface TileCount {
  pieces: number;
  whole: number;
  cut: number;
  slivers: number;
  smallest: number | null;
  withSpare: number;
  boxes: number | null;
}

export function countTiles(floorSurface: Surface, layout: { whole: number; cut: number; slivers: number; smallest: number | null }): TileCount | null {
  const { finish } = floorSurface;
  if (finish.kind !== 'tiles') return null;
  const pieces = layout.whole + layout.cut;
  // Rounded first, so that 100 × 1.1 does not become 111.
  const withSpare = Math.ceil(Math.round(pieces * (100 + finish.sparePercent) * 1000) / 100_000);
  return { pieces, whole: layout.whole, cut: layout.cut, slivers: layout.slivers, smallest: layout.smallest, withSpare, boxes: finish.boxSize ? Math.ceil(withSpare / finish.boxSize) : null };
}

export interface ScheduleRow {
  floorId: FloorId;
  key: string;
  on: Surface['on'];
  roomId: RoomId | null;
  refs: SurfaceRef[];
  materialId: MaterialId;
  tile: { width: number; height: number } | null;
  /** Square millimetres, without doors and windows. */
  area: number;
  count: TileCount | null;
  tooMany: boolean;
}

/** Everything that has a finish, with its net area and its tiles. */
export function schedule(project: Project): ScheduleRow[] {
  return project.floorOrder.flatMap((floorId) => {
    const floor = project.floors[floorId];
    if (!floor) return [];
    return surfacesOf(floor, stairHoles(project, floorId)).map((surface) => {
      const layout = layoutOf(floor, surface);
      const { finish } = surface;
      return {
        floorId, key: surface.key, on: surface.on, roomId: surface.roomId, refs: surface.refs, materialId: finish.materialId, area: surface.area,
        tile: finish.kind === 'tiles' ? { width: finish.width, height: finish.height } : null,
        count: layout && !layout.tooMany ? countTiles(surface, layout) : null, tooMany: layout?.tooMany ?? false,
      };
    });
  });
}
