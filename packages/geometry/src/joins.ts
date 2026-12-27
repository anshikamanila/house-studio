import type { WallGraph, WallShape } from './types.ts';
import { along, cross, distance, dot, leftOf, meetLines, midpoint, subtract, unit, type Point } from './vec.ts';

/** A corner is cut flat if its point would be further from the vertex than this many thicknesses. */
const MITRE_LIMIT = 4;

/** Where one side of a wall ends. `shared` is the point it shares with the neighbouring wall. */
interface SideEnd {
  point: Point;
  shared: Point;
}

/** One wall seen from one of its vertices, looking outwards. */
export interface Spoke {
  wall: WallShape;
  atStart: boolean;
  direction: Point;
  angle: number;
  left: SideEnd;
  right: SideEnd;
}

export interface Hub {
  at: Point;
  /** Anticlockwise by angle. */
  spokes: Spoke[];
}

/** Works out every wall corner once. Wall outlines and room boundaries both read from the result. */
export function joinWalls(graph: WallGraph): Map<string, Hub> {
  const hubs = new Map<string, Hub>();
  for (const vertex of Object.values(graph.vertices)) hubs.set(vertex.id, { at: { x: vertex.x, y: vertex.y }, spokes: [] });

  for (const wall of Object.values(graph.walls)) {
    const start = hubs.get(wall.startId);
    const end = hubs.get(wall.endId);
    if (!start || !end) continue;
    const direction = unit(subtract(end.at, start.at));
    start.spokes.push(makeSpoke(wall, true, start.at, direction));
    end.spokes.push(makeSpoke(wall, false, end.at, { x: -direction.x, y: -direction.y }));
  }

  for (const hub of hubs.values()) {
    hub.spokes.sort((a, b) => a.angle - b.angle);
    if (hub.spokes.length < 2) continue; // a free end stays cut square
    hub.spokes.forEach((spoke, index) => {
      const next = hub.spokes[(index + 1) % hub.spokes.length];
      if (next) joinSides(hub.at, spoke, next);
    });
  }
  return hubs;
}

function makeSpoke(wall: WallShape, atStart: boolean, at: Point, direction: Point): Spoke {
  const left = along(at, leftOf(direction), wall.thickness / 2);
  const right = along(at, leftOf(direction), -wall.thickness / 2);
  return {
    wall,
    atStart,
    direction,
    angle: Math.atan2(direction.y, direction.x),
    left: { point: left, shared: left },
    right: { point: right, shared: right },
  };
}

/** Joins the left side of `a` to the right side of `b`, the next wall anticlockwise. */
function joinSides(at: Point, a: Spoke, b: Spoke) {
  const met = meetLines(a.left.point, a.direction, b.right.point, b.direction);
  const limit = MITRE_LIMIT * Math.max(a.wall.thickness, b.wall.thickness);
  // Inside a sharp corner the faces really do meet far out, so the limit does not apply there.
  const sharpInside = cross(a.direction, b.direction) > 0 && dot(a.direction, b.direction) > 0;
  if (met && (sharpInside || distance(at, met) <= limit)) {
    a.left = { point: met, shared: met };
    b.right = { point: met, shared: met };
  } else {
    const shared = midpoint(a.left.point, b.right.point);
    a.left = { point: a.left.point, shared };
    b.right = { point: b.right.point, shared };
  }
}
