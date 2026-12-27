import { EPS_LENGTH, distance, polar, subtract, unit, dot, cross, type Point, type WallGraph } from '@house/geometry';

/** Text typed while drawing: length and angle for a wall, width and depth for a room. */
export interface Typed {
  first: number | null;
  second: number | null;
}

/** Where a wall ends, given the pointer and any typed length (mm) or angle (degrees). Typed values always win. */
export function wallTarget(from: Point, pointer: Point, typed: Typed): Point {
  const offset = subtract(pointer, from);
  const angle = typed.second === null ? Math.atan2(offset.y, offset.x) : (typed.second * Math.PI) / 180;
  if (typed.first !== null) return polar(from, angle, typed.first);
  if (typed.second === null) return pointer;
  return polar(from, angle, Math.max(0, dot(offset, unit(subtract(polar(from, angle, 1), from)))));
}

/** The opposite corner of a room, on wall centrelines, given the pointer and any typed clear sizes. */
export function roomTarget(graph: WallGraph, from: Point, pointer: Point, typed: Typed, thickness: number): Point {
  const sign = { x: pointer.x < from.x ? -1 : 1, y: pointer.y < from.y ? -1 : 1 };
  let to: Point = pointer;
  // The far sides may land on existing walls of another thickness, which changes the size needed.
  for (let pass = 0; pass < 2; pass += 1) {
    const { left, right, near, far } = sideThicknesses(graph, from, to, thickness);
    to = {
      x: typed.first === null ? pointer.x : from.x + sign.x * (typed.first + (left + right) / 2),
      y: typed.second === null ? pointer.y : from.y + sign.y * (typed.second + (near + far) / 2),
    };
  }
  return to;
}

/** Clear width and depth of the room that two centreline corners would make. */
export function clearSize(graph: WallGraph, from: Point, to: Point, thickness: number) {
  const { left, right, near, far } = sideThicknesses(graph, from, to, thickness);
  return { width: Math.abs(to.x - from.x) - (left + right) / 2, depth: Math.abs(to.y - from.y) - (near + far) / 2 };
}

export const roomSegments = (a: Point, c: Point) => {
  const corners = [a, { x: c.x, y: a.y }, c, { x: a.x, y: c.y }];
  return corners.map((from, index) => ({ from, to: corners[(index + 1) % 4] ?? a }));
};

function sideThicknesses(graph: WallGraph, a: Point, c: Point, thickness: number) {
  const side = (p: Point, q: Point) => existingThickness(graph, p, q) ?? thickness;
  return {
    left: side(a, { x: a.x, y: c.y }),
    right: side({ x: c.x, y: a.y }, c),
    near: side(a, { x: c.x, y: a.y }),
    far: side({ x: a.x, y: c.y }, c),
  };
}

/** Thickness of a wall already standing along a segment, if any. */
function existingThickness(graph: WallGraph, a: Point, b: Point): number | null {
  const length = distance(a, b);
  const direction = unit(subtract(b, a));
  for (const wall of Object.values(graph.walls)) {
    const [start, end] = [graph.vertices[wall.startId], graph.vertices[wall.endId]];
    if (!start || !end) continue;
    if (Math.abs(cross(direction, subtract(start, a))) > EPS_LENGTH || Math.abs(cross(direction, subtract(end, a))) > EPS_LENGTH) continue;
    const [u, v] = [dot(direction, subtract(start, a)), dot(direction, subtract(end, a))];
    if (Math.min(length, Math.max(u, v)) - Math.max(0, Math.min(u, v)) > EPS_LENGTH) return wall.thickness;
  }
  return null;
}
