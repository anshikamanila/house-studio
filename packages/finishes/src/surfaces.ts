import {
  EPS_LENGTH, beamRing, boundsOf, cellsArea, columnRing, cutAway, deriveFloor, faceOf, insidePoint, layTiles, onFace, panels, shapeRing, triangulate, wallRun,
  type DerivedRoom, type DerivedWall, type Face, type Hole, type Point, type TileLayout, type WallRun, type WallSide,
} from '@house/geometry';
import {
  activeRooms, baseOf, beamTop, ceilingOf, clearHeight, columnTop, elementsOf, roomAt, stairOf, stepsOf, undersideOf,
  type ElementId, type FaceRef, type Finish, type Floor, type Opening, type RoomId, type SurfaceRef, type Tiling, type WallId,
} from '@house/model';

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

/** How high a face can be seen: up to the lowest ceiling inside a room, or the whole wall. */
export function faceHeight(floor: Floor, wall: DerivedWall, side: WallSide): number {
  const height = floor.walls[wall.id as WallId]?.height ?? 0;
  const room = roomOnSide(floor, wall, side);
  return room ? Math.min(height, clearHeight(floor, room)) : height;
}
/** Where a face can be seen from: the floor, or a platform that covers the whole room. */
export function faceBase(floor: Floor, wall: DerivedWall, side: WallSide): number {
  const room = roomOnSide(floor, wall, side);
  return room ? Math.max(0, baseOf(floor, room)) : 0;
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
/** The outline of an opening on its wall: distance from the wall's start, and height. */
export function openingRing(opening: Opening): Point[] {
  return shapeRing(opening.kind === 'cutout' ? opening.spec.shape : { type: 'rectangle' }, opening.width, opening.height).map((p) => ({ x: p.x + opening.offset, y: p.y + opening.sill }));
}
/** The holes that can be seen in a face. A niche is only seen from its own side. */
export const holesOn = (floor: Floor, face: Face): Hole[] =>
  openingsOn(floor, face.wall.id).flatMap((opening) => {
    const { offset, width, sill, height } = opening;
    if (opening.kind === 'cutout' && opening.spec.niche && opening.spec.niche.side !== face.side) return [];
    const hole = { u: onFace(face, offset, width), width, bottom: sill, top: sill + height };
    if (opening.kind !== 'cutout' || opening.spec.shape.type === 'rectangle') return [hole];
    return [{ ...hole, ring: openingRing(opening).map((p) => ({ x: onFace(face, p.x, 0), y: p.y })) }];
  });

const known = new WeakMap<Floor, { holes: readonly Point[][]; surfaces: Surface[] }>();
const roomCells = new WeakMap<DerivedRoom, Point[][]>();
export function cellsOf(room: DerivedRoom): Point[][] {
  let cells = roomCells.get(room);
  if (!cells) {
    cells = triangulate(room.net);
    // Low partitions stand on the floor.
    for (const footprint of room.footprints) for (const part of triangulate([footprint])) cells = cutAway(cells, part);
    roomCells.set(room, cells);
  }
  return cells;
}

export interface Areas {
  /** What is left of each room's floor, at the floor level. */
  floors: Map<RoomId, Point[][]>;
  /** What is left of each room's own ceiling. */
  ceilings: Map<RoomId, Point[][]>;
  /** The flat parts of platforms and false ceilings, the main one first and then any steps. */
  elements: Map<ElementId, { roomId: RoomId | null; parts: { level: number; cells: Point[][] }[] }>;
}
const areas = new WeakMap<Floor, { holes: readonly Point[][]; value: Areas }>();

/** Divides floors and ceilings between rooms, platforms and false ceilings, without what stands on or passes through them. */
export function areasOf(floor: Floor, holes: readonly Point[][]): Areas {
  const known = areas.get(floor);
  if (known?.holes === holes) return known.value;
  const elements = Object.values(floor.elements);
  const stairs = elementsOf(floor, 'stair').map((stair) => ({ stair, parts: stairOf(stair).parts }));
  const columns = elementsOf(floor, 'column').map((column) => ({ base: column.base, top: columnTop(floor, column), ring: columnRing(column) }));
  const beams = elementsOf(floor, 'beam').map((beam) => ({ base: beamTop(floor, beam) - beam.depth, top: beamTop(floor, beam), ring: beamRing(beam) }));
  const without = (cells: Point[][], shapes: readonly (readonly Point[])[]) => shapes.reduce<Point[][]>((left, shape) => cutAway(left, shape), cells);
  const upwards = (cells: Point[][], level: number) => without(cells, [
    ...holes, ...columns.filter(({ base, top }) => base <= level + EPS_LENGTH && top > level).map(({ ring }) => ring),
    ...(level === 0 ? stairs.filter(({ stair }) => stair.style === 'solid').flatMap(({ parts }) => parts) : []),
  ]);
  const downwards = (cells: Point[][], level: number) => without(cells, [
    ...stairs.filter(({ stair }) => stair.rise >= level - EPS_LENGTH).flatMap(({ parts }) => parts),
    ...[...columns, ...beams].filter(({ base, top }) => base < level && top >= level - EPS_LENGTH).map(({ ring }) => ring),
  ]);
  const value: Areas = { floors: new Map(), ceilings: new Map(), elements: new Map() };
  const covered: Record<'platform' | 'ceiling', Point[][]> = { platform: [], ceiling: [] };
  for (const element of elements) {
    if (element.kind !== 'platform' && element.kind !== 'ceiling') continue;
    const own = element.outline.kind === 'room' ? activeRooms(floor).get(element.outline.roomId) : undefined;
    const drawn = element.outline.kind === 'polygon' ? element.outline.points : null;
    if (!own && !drawn) continue;
    const roomId = element.outline.kind === 'room' ? element.outline.roomId : roomAt(floor, insidePoint(element.outline.points));
    const cells = own ? cellsOf(own) : triangulate([drawn ?? []]);
    covered[element.kind].push(...cells);
    if (element.kind === 'ceiling') {
      const level = undersideOf(floor, element);
      value.elements.set(element.id, { roomId, parts: [{ level, cells: downwards(cells, level) }] });
      continue;
    }
    const steps = stepsOf(element);
    if (element.height > 0) covered.platform.push(...steps.map((step) => step.ring));
    value.elements.set(element.id, {
      roomId,
      parts: [
        { level: element.height, cells: upwards(element.height < 0 ? without(cells, steps.map((step) => step.ring)) : cells, element.height) },
        ...steps.map((step) => ({ level: step.level, cells: [step.ring] })),
      ],
    });
  }
  for (const [id, room] of activeRooms(floor)) {
    const level = ceilingOf(floor, id);
    value.floors.set(id, upwards(without(cellsOf(room), covered.platform), 0));
    const partitions = room.footprints.length > 0 ? triangulate(room.net) : cellsOf(room);
    value.ceilings.set(id, downwards(without(partitions, covered.ceiling), level));
  }
  areas.set(floor, { holes, value });
  return value;
}

/**
 * Every finished surface of a floor. Every view and every quantity reads this list.
 * `holes` are the ones that stairs from the floor below make: see `stairHoles`.
 */
export function surfacesOf(floor: Floor, holes: readonly Point[][]): Surface[] {
  const before = known.get(floor);
  if (before?.holes === holes) return before.surfaces;
  const result: Surface[] = [];
  const { floors, ceilings, elements } = areasOf(floor, holes);
  for (const id of activeRooms(floor).keys()) {
    const record = floor.rooms[id];
    if (!record) continue;
    for (const [on, finish] of [['floor', record.floorFinish], ['ceiling', record.ceilingFinish]] as const) {
      if (!finish) continue;
      const cells = (on === 'floor' ? floors : ceilings).get(id) ?? [];
      if (cells.length === 0) continue; // all of it is under a platform or above a false ceiling
      result.push({ key: `${on} ${id}`, on, refs: [{ on, roomId: id }], finish, cells, area: cellsArea(cells), wall: null, level: on === 'floor' ? 0 : ceilingOf(floor, id), roomId: id });
    }
  }
  for (const [elementId, { roomId, parts }] of elements) {
    const element = floor.elements[elementId];
    if (!element || !('outline' in element)) continue;
    const room = roomId && floor.rooms[roomId];
    const on = element.kind === 'platform' ? 'floor' : 'ceiling';
    const finish = element.finish ?? (room ? (on === 'floor' ? room.floorFinish : room.ceilingFinish) : null);
    if (!finish) continue;
    parts.forEach(({ level, cells }, index) => {
      if (cells.length > 0) result.push({ key: `${on} ${elementId} ${index}`, on, refs: [{ on: 'element', elementId }], finish, cells, area: cellsArea(cells), wall: null, level, roomId });
    });
  }
  result.push(...wallSurfaces(floor));
  known.set(floor, { holes, surfaces: result });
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
  const base = faceBase(floor, face.wall, face.side);
  let at = base;
  for (const band of [...stored.bands].sort((a, b) => a.bottom - b.bottom)) {
    if (band.bottom >= top) break;
    if (band.bottom + band.height <= base) continue;
    main(at, band.bottom);
    const end = Math.min(top, band.bottom + band.height);
    strips.push({ ref: { on: 'band', wallId, side: face.side, bandId: band.id }, finish: band.finish, bottom: Math.max(base, band.bottom), top: end, like: `${band.bottom} ${band.height} ${JSON.stringify(band.finish)}` });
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
          surface.area += cellsArea(cells);
          if (!surface.refs.some((ref) => JSON.stringify(ref) === JSON.stringify(strip.ref))) surface.refs.push(strip.ref);
        }
      }
    }
  }
  return surfaces;
}

export const sameRef = (a: SurfaceRef, b: SurfaceRef) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
export const surfaceFor = (floor: Floor, ref: SurfaceRef, holes: readonly Point[][]) => surfacesOf(floor, holes).find((surface) => surface.refs.some((each) => sameRef(each, ref)));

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
