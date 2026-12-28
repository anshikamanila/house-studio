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
  /** Partitions that stand in the room without dividing it. Already subtracted from the net area. */
  footprints: Point[][];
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
  const full = joinWalls(graph);
  const dividing = Object.entries(graph.walls).filter(([, wall]) => wall.dividesRooms !== false);
  // Where a low partition meets walls that run past it, they join as if it were not there, and it stops at their faces.
  const without = dividing.length === Object.keys(graph.walls).length ? full : joinWalls({ vertices: graph.vertices, walls: Object.fromEntries(dividing) });
  const isHost = (id: string) => without !== full && (without.get(id)?.spokes.length ?? 0) > 1;
  const hubs = without === full ? full : new Map([...full].map(([id, hub]) => [id, isHost(id) ? { at: hub.at, spokes: [...(without.get(id)?.spokes ?? []), ...hub.spokes.filter((spoke) => spoke.wall.dividesRooms === false)] } : hub]));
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
    if (!from || !to) continue;
    const wall = buildWall(id, from, to, start, end);
    walls.set(id, wall);
    if (without === full) continue;
    if (start.wall.dividesRooms === false) {
      const [a, b] = [start.wall.startId, start.wall.endId];
      wall.outline = outlineOf(start, end, isHost(a) ? cornerBefore(without.get(a), start) : from, isHost(b) ? cornerBefore(without.get(b), end) : to);
    } else {
      // Openings keep clear of a partition that meets this wall.
      wall.usable = usableOf(from, wall.direction, wall.centreLength, sidesAt(full, start), sidesAt(full, end));
    }
  }
  const tracing = without === full ? full : new Map([...hubs].map(([id, hub]) => [id, { at: hub.at, spokes: hub.spokes.filter((spoke) => spoke.wall.dividesRooms !== false) }]));
  const rooms = buildRooms(tracing, walls);
  for (const wall of without === full ? [] : walls.values()) {
    if (graph.walls[wall.id]?.dividesRooms !== false) continue;
    const middle = { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 };
    const room = rooms.findLast((each) => !each.tooNarrow && insideRings(middle, each.net));
    if (!room) continue;
    wall.leftRoom = room;
    wall.rightRoom = room;
    room.footprints.push(wall.outline);
    room.netArea -= signedArea(wall.outline);
  }
  for (const room of rooms) if (room.footprints.length > 0) room.label = labelPoint([...room.net, ...room.footprints]);
  return { walls, rooms };
}

/** The same spoke in another set of joins. */
const sidesAt = (hubs: Map<string, Hub>, spoke: Spoke): Spoke =>
  hubs.get(spoke.atStart ? spoke.wall.startId : spoke.wall.endId)?.spokes.find((each) => each.wall.id === spoke.wall.id && each.atStart === spoke.atStart) ?? spoke;

/** The corner between the two walls that a partition comes out from. On a straight wall it lies on the wall's face. */
function cornerBefore(hub: Hub | undefined, spoke: Spoke): Point {
  const before = hub?.spokes.findLast((each) => each.angle < spoke.angle) ?? hub?.spokes.at(-1);
  return before?.left.point ?? spoke.left.point;
}

const outlineOf = (start: Spoke, end: Spoke, from: Point, to: Point) => withoutRepeats([
  from, start.right.shared, start.right.point, end.left.point, end.left.shared,
  to, end.right.shared, end.right.point, start.left.point, start.left.shared,
]);

function usableOf(from: Point, direction: Point, length: number, start: Spoke, end: Spoke) {
  const u = (p: Point) => dot(subtract(p, from), direction);
  return { from: Math.max(0, u(start.left.point), u(start.right.point)), to: Math.min(length, u(end.right.point), u(end.left.point)) };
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
    outline: outlineOf(start, end, from, to),
    centreLength: length,
    leftLength: u(leftFace[1]) - u(leftFace[0]),
    rightLength: u(rightFace[1]) - u(rightFace[0]),
    leftFace,
    rightFace,
    usable: usableOf(from, direction, length, start, end),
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
      footprints: [],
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
