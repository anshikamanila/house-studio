import {
  boundsOf, deriveFloor, faceOf, layTiles, onFace, panels, signedArea, triangulate, wallRun,
  type DerivedRoom, type DerivedWall, type Face, type Hole, type Point, type TileLayout, type WallRun, type WallSide,
} from '@house/geometry';
import { activeRooms, type FaceRef, type Finish, type Floor, type RoomId, type SurfaceRef, type Tiling, type WallId } from '@house/model';

/** A flat area with one finish. Several faces in one line with the same finish form one surface, so tiles run on across them. */
export interface Surface {
  key: string;
  on: 'floor' | 'ceiling' | 'wall';
  refs: SurfaceRef[];
  finish: Finish;
  /** Convex parts that do not overlap: plan positions, or positions on the wall from its left end and the floor. */
  cells: Point[][];
  area: number;
  /** For a wall: where its left end is on the plan, and the direction to the right. */
  wall: { origin: Point; direction: Point } | null;
  /** Height above the floor level, for a floor or ceiling. */
  level: number;
  roomId: RoomId | null;
}

/** The ceiling height that applies to a room. */
export const ceilingOf = (floor: Floor, id: RoomId) => floor.rooms[id]?.ceilingHeight ?? floor.ceilingHeight;

export function roomOnSide(floor: Floor, wall: DerivedWall, side: WallSide): RoomId | null {
  const room = side === 'left' ? wall.leftRoom : wall.rightRoom;
  return room ? roomIdOf(floor, room) : null;
}
const ids = new WeakMap<Floor, Map<DerivedRoom, RoomId>>();
function roomIdOf(floor: Floor, room: DerivedRoom): RoomId | null {
  let known = ids.get(floor);
  if (!known) ids.set(floor, (known = new Map([...activeRooms(floor)].map(([id, each]) => [each, id]))));
  return known.get(room) ?? null;
}

/** How high a face can be seen: up to the ceiling inside a room, or the whole wall. */
export function faceHeight(floor: Floor, wall: DerivedWall, side: WallSide): number {
  const height = floor.walls[wall.id as WallId]?.height ?? 0;
  const room = roomOnSide(floor, wall, side);
  return room ? Math.min(height, ceilingOf(floor, room)) : height;
}

const openingsByWall = new WeakMap<Floor['openings'], Map<string, Floor['openings'][keyof Floor['openings']][]>>();
export function openingsOn(floor: Floor, wallId: string) {
  let known = openingsByWall.get(floor.openings);
  if (!known) {
    known = new Map();
    for (const opening of Object.values(floor.openings)) known.set(opening.wallId, [...(known.get(opening.wallId) ?? []), opening]);
    openingsByWall.set(floor.openings, known);
  }
  return known.get(wallId) ?? [];
}
export const holesOn = (floor: Floor, face: Face): Hole[] =>
  openingsOn(floor, face.wall.id).map(({ offset, width, sill, height }) => ({ u: onFace(face, offset, width), width, bottom: sill, top: sill + height }));

const areaOf = (cells: readonly Point[][]) => cells.reduce((sum, cell) => sum + signedArea(cell), 0);

const known = new WeakMap<Floor, Surface[]>();
const roomCells = new WeakMap<DerivedRoom, Point[][]>();
export function cellsOf(room: DerivedRoom): Point[][] {
  let cells = roomCells.get(room);
  if (!cells) roomCells.set(room, (cells = triangulate(room.net)));
  return cells;
}

/** Every finished surface of a floor. Every view and every quantity reads this list. */
export function surfacesOf(floor: Floor): Surface[] {
  let result = known.get(floor);
  if (result) return result;
  result = [];
  for (const [id, room] of activeRooms(floor)) {
    const record = floor.rooms[id];
    if (!record) continue;
    for (const [on, finish] of [['floor', record.floorFinish], ['ceiling', record.ceilingFinish]] as const) {
      if (!finish) continue;
      const cells = cellsOf(room);
      result.push({ key: `${on} ${id}`, on, refs: [{ on, roomId: id }], finish, cells, area: areaOf(cells), wall: null, level: on === 'floor' ? 0 : ceilingOf(floor, id), roomId: id });
    }
  }
  result.push(...wallSurfaces(floor));
  known.set(floor, result);
  return result;
}

interface Strip { ref: SurfaceRef; finish: Finish; bottom: number; top: number; like: string }

/** The strips of one face from the floor up, with the main finish filling what the strips leave. */
function stripsOf(floor: Floor, face: Face): Strip[] {
  const wallId = face.wall.id as WallId;
  const stored = floor.walls[wallId]?.[face.side];
  if (!stored || (!stored.finish && stored.bands.length === 0)) return [];
  const top = faceHeight(floor, face.wall, face.side);
  const strips: Strip[] = [];
  const main = (from: number, to: number) => {
    if (stored.finish && to - from > 1e-6) strips.push({ ref: { on: 'wall', wallId, side: face.side }, finish: stored.finish, bottom: from, top: to, like: `main ${JSON.stringify(stored.finish)}` });
  };
  let at = 0;
  for (const band of [...stored.bands].sort((a, b) => a.bottom - b.bottom)) {
    if (band.bottom >= top) break;
    main(at, band.bottom);
    const end = Math.min(top, band.bottom + band.height);
    strips.push({ ref: { on: 'band', wallId, side: face.side, bandId: band.id }, finish: band.finish, bottom: band.bottom, top: end, like: `${band.bottom} ${band.height} ${JSON.stringify(band.finish)}` });
    at = end;
  }
  main(at, top);
  return strips;
}

function wallSurfaces(floor: Floor): Surface[] {
  const { walls } = deriveFloor(floor);
  const surfaces: Surface[] = [];
  const done = new Set<string>();
  for (const wall of walls.values()) {
    for (const side of ['left', 'right'] as const) {
      if (done.has(`${wall.id} ${side}`)) continue;
      if (stripsOf(floor, faceOf(wall, side)).length === 0) continue;
      const run = wallRun(walls, wall.id, side);
      if (!run) continue;
      const open = new Map<string, Surface>();
      for (const { face, from } of run.faces) {
        done.add(`${face.wall.id} ${face.side}`);
        const strips = stripsOf(floor, face);
        const holes = strips.length > 0 ? holesOn(floor, face) : [];
        const present = new Set(strips.map((strip) => strip.like));
        // A face with something else on it ends the surface.
        for (const like of open.keys()) if (!present.has(like)) open.delete(like);
        for (const strip of strips) {
          const cells = panels(face.length, strip.bottom, strip.top, holes).map((ring) => ring.map((p) => ({ x: p.x + from, y: p.y })));
          let surface = open.get(strip.like);
          if (!surface) {
            surface = {
              key: `${face.wall.id} ${face.side} ${strip.ref.on === 'band' ? strip.ref.bandId : 'main'}`, on: 'wall', refs: [], finish: strip.finish, cells: [], area: 0,
              wall: { origin: run.origin, direction: run.direction }, level: 0, roomId: roomOnSide(floor, face.wall, face.side),
            };
            open.set(strip.like, surface);
            surfaces.push(surface);
          }
          surface.cells.push(...cells);
          surface.area += areaOf(cells);
          if (!surface.refs.some((ref) => JSON.stringify(ref) === JSON.stringify(strip.ref))) surface.refs.push(strip.ref);
        }
      }
    }
  }
  return surfaces;
}

export const sameRef = (a: SurfaceRef, b: SurfaceRef) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
export const surfaceFor = (floor: Floor, ref: SurfaceRef) => surfacesOf(floor).find((surface) => surface.refs.some((each) => sameRef(each, ref)));

const layouts = new WeakMap<Surface, TileLayout>();
/** The last few layouts by content, so that editing one thing does not lay every other surface again. */
const recent = new Map<string, TileLayout>();

export function layoutOf(floor: Floor, surface: Surface): TileLayout | null {
  if (surface.finish.kind !== 'tiles') return null;
  let layout = layouts.get(surface);
  if (layout) return layout;
  const spec = resolve(floor, surface, surface.finish);
  const key = JSON.stringify([surface.cells, spec, surface.finish.sliverLimit]);
  layout = recent.get(key) ?? layTiles(surface.cells, spec, surface.finish.sliverLimit);
  recent.delete(key);
  recent.set(key, layout);
  const [oldest] = recent.keys();
  if (recent.size > 200 && oldest !== undefined) recent.delete(oldest);
  layouts.set(surface, layout);
  return layout;
}

/** Turns a stored starting rule into a position and a rotation on the surface. */
function resolve(floor: Floor, surface: Surface, { width, height, joint, pattern, rotation, origin }: Tiling) {
  const base = { width, height, joint: joint.width, pattern };
  if (origin.at === 'surface') return { ...base, rotation, origin: { x: origin.x, y: origin.y } };
  if (origin.at === 'point') {
    const box = boundsOf(surface.cells.flat());
    return { ...base, rotation, origin: { at: { x: (box?.minX ?? 0) + origin.x, y: (box?.minY ?? 0) + origin.y } } };
  }
  const wall = deriveFloor(floor).walls.get(origin.wallId);
  const side = wall && surface.roomId && roomOnSide(floor, wall, 'left') === surface.roomId ? 'left' : 'right';
  if (!wall || surface.wall) return { ...base, rotation, origin: { x: 'tile' as const, y: 'tile' as const } };
  // Tiles lie on the room's side of the face, so they run from the viewer's right end.
  const face = faceOf(wall, side);
  const start = { x: face.origin.x + face.direction.x * face.length, y: face.origin.y + face.direction.y * face.length };
  const angle = (Math.atan2(-face.direction.y, -face.direction.x) * 180) / Math.PI;
  return { ...base, rotation: rotation + Math.round(angle * 1e9) / 1e9, origin: { at: start } };
}

/** The parts of a run's faces, for an elevation. */
export function runPanels(floor: Floor, run: WallRun) {
  return run.faces.map(({ face, from }) => ({ face, from, height: floor.walls[face.wall.id as WallId]?.height ?? 0, visible: faceHeight(floor, face.wall, face.side) }));
}

/** The sides of walls that face into a room. */
export function roomFaces(floor: Floor, id: RoomId): FaceRef[] {
  return [...deriveFloor(floor).walls.values()].flatMap((wall) =>
    (['left', 'right'] as const).filter((side) => roomOnSide(floor, wall, side) === id).map((side) => ({ wallId: wall.id as WallId, side })));
}

/** The centred start with the fewest narrow pieces, and then the fewest cuts. */
export function bestCentring(surface: Surface): { x: 'tile' | 'joint'; y: 'tile' | 'joint' } | null {
  if (surface.finish.kind !== 'tiles') return null;
  const { width, height, joint, pattern, rotation, sliverLimit } = surface.finish;
  let best: { x: 'tile' | 'joint'; y: 'tile' | 'joint'; slivers: number; cut: number } | null = null;
  for (const x of ['tile', 'joint'] as const) {
    for (const y of ['tile', 'joint'] as const) {
      const { slivers, cut, tooMany } = layTiles(surface.cells, { width, height, joint: joint.width, pattern, rotation, origin: { x, y } }, sliverLimit);
      if (!tooMany && (!best || slivers < best.slivers || (slivers === best.slivers && cut < best.cut))) best = { x, y, slivers, cut };
    }
  }
  return best && { x: best.x, y: best.y };
}
