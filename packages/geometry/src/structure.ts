import { joinWalls, type Hub, type Spoke } from './joins.ts';
import { labelPoint } from './label.ts';
import { EPS_LENGTH } from './tolerance.ts';
import type { WallGraph } from './types.ts';
import { distance, dot, insideRings, ringLength, segmentsCross, signedArea, subtract, unit, type Point } from './vec.ts';

export interface DerivedWall {
  id: string;
  start: Point;
  end: Point;
  direction: Point;
  thickness: number;
  /** Anticlockwise, including both vertices so that junctions have no gaps. */
  outline: Point[];
  centreLength: number;
  leftLength: number;
  rightLength: number;
  leftFace: [Point, Point];
  rightFace: [Point, Point];
  /** The part covered by both faces, measured along the centreline from the start. */
  usable: { from: number; to: number };
  leftRoom: DerivedRoom | null;
  rightRoom: DerivedRoom | null;
}

export interface DerivedRoom {
  /** IDs of all walls around the room, including those around holes. Sorted. */
  boundary: string[];
  /** Outer ring first, then holes. */
  net: Point[][];
  centreline: Point[];
  centreArea: number;
  /** True if walls overlap inside the boundary, so that net values cannot be given. */
  tooNarrow: boolean;
  netArea: number;
  netPerimeter: number;
  /** A point well inside the room. */
  label: Point;
}

export interface Structure {
  walls: Map<string, DerivedWall>;
  /** Largest first. */
  rooms: DerivedRoom[];
}

const cache = new WeakMap<object, WeakMap<object, Structure>>();

/** Everything that follows from walls and vertices. Cached, because project data is never changed in place. */
export function deriveStructure(graph: WallGraph): Structure {
  let byWalls = cache.get(graph.vertices);
  if (!byWalls) cache.set(graph.vertices, (byWalls = new WeakMap()));
  let structure = byWalls.get(graph.walls);
  if (!structure) byWalls.set(graph.walls, (structure = build(graph)));
  return structure;
}

function build(graph: WallGraph): Structure {
  const hubs = joinWalls(graph);
  const spokes = new Map<string, { start: Spoke; end: Spoke }>();
  for (const hub of hubs.values()) {
    for (const spoke of hub.spokes) {
      const pair = spokes.get(spoke.wall.id) ?? { start: spoke, end: spoke };
      if (spoke.atStart) pair.start = spoke;
      else pair.end = spoke;
      spokes.set(spoke.wall.id, pair);
    }
  }

  const walls = new Map<string, DerivedWall>();
  for (const [id, { start, end }] of spokes) {
    const from = hubs.get(start.wall.startId)?.at;
    const to = hubs.get(start.wall.endId)?.at;
    if (from && to) walls.set(id, buildWall(id, from, to, start, end));
  }
  return { walls, rooms: buildRooms(hubs, walls) };
}

function buildWall(id: string, from: Point, to: Point, start: Spoke, end: Spoke): DerivedWall {
  const direction = unit(subtract(to, from));
  // Seen from the end vertex, left and right swap.
  const leftFace: [Point, Point] = [start.left.point, end.right.point];
  const rightFace: [Point, Point] = [start.right.point, end.left.point];
  const u = (p: Point) => dot(subtract(p, from), direction);
  const length = distance(from, to);
  return {
    id,
    start: from,
    end: to,
    direction,
    thickness: start.wall.thickness,
    outline: withoutRepeats([
      from, start.right.shared, start.right.point, end.left.point, end.left.shared,
      to, end.right.shared, end.right.point, start.left.point, start.left.shared,
    ]),
    centreLength: length,
    leftLength: u(leftFace[1]) - u(leftFace[0]),
    rightLength: u(rightFace[1]) - u(rightFace[0]),
    leftFace,
    rightFace,
    usable: {
      from: Math.max(0, u(leftFace[0]), u(rightFace[0])),
      to: Math.min(length, u(leftFace[1]), u(rightFace[1])),
    },
    leftRoom: null,
    rightRoom: null,
  };
}

function withoutRepeats(ring: Point[]): Point[] {
  return ring.filter((point, index) => distance(point, ring[(index + ring.length - 1) % ring.length] ?? point) > 1e-9);
}

/** A walk around one side of connected walls. Its interior is on the left. */
interface Loop {
  sides: { wall: DerivedWall; forward: boolean }[];
  centreline: Point[];
  centreArea: number;
  net: Point[];
  reversedFace: boolean;
}

function buildRooms(hubs: Map<string, Hub>, walls: Map<string, DerivedWall>): DerivedRoom[] {
  const loops = traceLoops(hubs, walls);
  // Each enclosed area gives an anticlockwise loop. The other loops run around the outside of a group of walls.
  const enclosed = loops.filter((loop) => loop.centreArea > EPS_LENGTH).sort((a, b) => a.centreArea - b.centreArea);
  const holes = new Map<Loop, Loop[]>();
  for (const loop of loops) {
    if (loop.centreArea > EPS_LENGTH) continue;
    const own = new Set(loop.sides.map((side) => side.wall));
    const sample = loop.centreline[0];
    const around = sample && enclosed.find((outer) => !outer.sides.some((side) => own.has(side.wall)) && insideRings(sample, [outer.centreline]));
    if (around) holes.set(around, [...(holes.get(around) ?? []), loop]);
  }

  const rooms = enclosed.map((loop) => {
    const inner = holes.get(loop) ?? [];
    const all = [loop, ...inner];
    const net = all.map((each) => each.net);
    const netArea = net.reduce((sum, ring) => sum + signedArea(ring), 0);
    const tooNarrow = netArea <= 0 || signedArea(loop.net) <= 0 || all.some((each) => each.reversedFace) || ringsCross(net);
    const centreRings = all.map((each) => each.centreline);
    const room: DerivedRoom = {
      boundary: [...new Set(all.flatMap((each) => each.sides.map((side) => side.wall.id)))].sort(),
      net,
      centreline: loop.centreline,
      centreArea: centreRings.reduce((sum, ring) => sum + signedArea(ring), 0),
      tooNarrow,
      netArea: tooNarrow ? 0 : netArea,
      netPerimeter: tooNarrow ? 0 : net.reduce((sum, ring) => sum + ringLength(ring), 0),
      label: labelPoint(tooNarrow ? centreRings : net),
    };
    for (const each of all) {
      for (const { wall, forward } of each.sides) {
        if (forward) wall.leftRoom = room;
        else wall.rightRoom = room;
      }
    }
    return room;
  });
  return rooms.reverse();
}

function traceLoops(hubs: Map<string, Hub>, walls: Map<string, DerivedWall>): Loop[] {
  const loops: Loop[] = [];
  const seen = new Set<Spoke>();
  // Each spoke is one direction of travel along one wall, so this visits each side of each wall once.
  for (const first of [...hubs.values()].flatMap((hub) => hub.spokes)) {
    if (seen.has(first)) continue;
    const loop: Loop = { sides: [], centreline: [], centreArea: 0, net: [], reversedFace: false };
    let spoke = first;
    do {
      seen.add(spoke);
      const wall = walls.get(spoke.wall.id);
      const from = hubs.get(spoke.atStart ? spoke.wall.startId : spoke.wall.endId);
      const to = hubs.get(spoke.atStart ? spoke.wall.endId : spoke.wall.startId);
      const arrivingIndex = to?.spokes.findIndex((other) => other.wall === spoke.wall && other.atStart !== spoke.atStart) ?? -1;
      const arriving = to?.spokes[arrivingIndex];
      if (!wall || !from || !to || !arriving) break;
      loop.sides.push({ wall, forward: spoke.atStart });
      loop.centreline.push(from.at);
      // Travelling out along the spoke, its left side ends at the arriving spoke's right side.
      loop.net.push(spoke.left.point, arriving.right.point);
      if (dot(subtract(arriving.right.point, spoke.left.point), spoke.direction) < -EPS_LENGTH) loop.reversedFace = true;
      // Turning as far left as possible keeps the same area on the left.
      const next = to.spokes[(arrivingIndex + to.spokes.length - 1) % to.spokes.length];
      if (!next) break;
      spoke = next;
    } while (spoke !== first);
    loop.net = withoutRepeats(loop.net);
    loop.centreArea = signedArea(loop.centreline);
    loops.push(loop);
  }
  return loops;
}

function ringsCross(rings: Point[][]): boolean {
  const segments = rings
    .flatMap((ring) => ring.map((a, index) => ({ a, b: ring[(index + 1) % ring.length] ?? a })))
    .map((s) => ({ ...s, minX: Math.min(s.a.x, s.b.x), maxX: Math.max(s.a.x, s.b.x), minY: Math.min(s.a.y, s.b.y), maxY: Math.max(s.a.y, s.b.y) }))
    .sort((s, t) => s.minX - t.minX);
  for (let i = 0; i < segments.length; i += 1) {
    const s = segments[i];
    for (let j = i + 1; s && j < segments.length; j += 1) {
      const t = segments[j];
      if (!t || t.minX > s.maxX) break;
      if (t.minY <= s.maxY && s.minY <= t.maxY && segmentsCross(s.a, s.b, t.a, t.b)) return true;
    }
  }
  return false;
}
