import { outsideCells } from './cells.ts';
import type { DerivedWall } from './structure.ts';
import { EPS_LENGTH } from './tolerance.ts';
import { clipToBox } from './triangles.ts';
import { along, distance, dot, scale, signedArea, subtract, type Point } from './vec.ts';

export type WallSide = 'left' | 'right';

/** One side of a wall, as someone standing in front of it sees it. Positions run from their left to their right. */
export interface Face {
  wall: DerivedWall;
  side: WallSide;
  /** The left end at floor level, and the direction to the right. */
  origin: Point;
  direction: Point;
  length: number;
}

export function faceOf(wall: DerivedWall, side: WallSide): Face {
  // From the left side of a wall, its end is on the viewer's left.
  return side === 'left'
    ? { wall, side, origin: wall.leftFace[1], direction: scale(wall.direction, -1), length: wall.leftLength }
    : { wall, side, origin: wall.rightFace[0], direction: wall.direction, length: wall.rightLength };
}

/** Where a stretch of the wall's centreline appears on a face. */
export function onFace(face: Face, offset: number, width: number): number {
  const at = along(face.wall.start, face.wall.direction, face.side === 'left' ? offset + width : offset);
  return dot(subtract(at, face.origin), face.direction);
}
/** The reverse: the distance from the wall's start of something `width` wide at `u` on the face. */
export function fromFace(face: Face, u: number, width: number): number {
  const at = along(face.origin, face.direction, face.side === 'left' ? u + width : u);
  return dot(subtract(at, face.wall.start), face.wall.direction);
}

/** Walls in one line whose faces join without a step, so that they look like one wall. */
export interface WallRun {
  faces: { face: Face; from: number }[];
  origin: Point;
  direction: Point;
  length: number;
}

export function wallRun(walls: ReadonlyMap<string, DerivedWall>, wallId: string, side: WallSide): WallRun | null {
  const wall = walls.get(wallId);
  if (!wall) return null;
  const own = faceOf(wall, side);
  const faces = [own];
  const seen = new Set([wallId]);
  const endOf = (face: Face) => along(face.origin, face.direction, face.length);
  const beside = (test: (face: Face) => boolean) => {
    for (const other of walls.values()) {
      if (seen.has(other.id)) continue;
      const found = [faceOf(other, 'left'), faceOf(other, 'right')].find((face) => dot(face.direction, own.direction) > 1 - 1e-9 && test(face));
      if (found) {
        seen.add(other.id);
        return found;
      }
    }
    return null;
  };
  for (let last = own, next = beside((face) => distance(face.origin, endOf(last)) <= EPS_LENGTH); next; next = beside((face) => distance(face.origin, endOf(last)) <= EPS_LENGTH)) {
    faces.push(next);
    last = next;
  }
  for (let first = own, next = beside((face) => distance(endOf(face), first.origin) <= EPS_LENGTH); next; next = beside((face) => distance(endOf(face), first.origin) <= EPS_LENGTH)) {
    faces.unshift(next);
    first = next;
  }
  const origin = faces[0]?.origin ?? own.origin;
  const placed = faces.map((face) => ({ face, from: dot(subtract(face.origin, origin), own.direction) }));
  const last = placed.at(-1);
  return { faces: placed, origin, direction: own.direction, length: last ? last.from + last.face.length : own.length };
}

export interface Hole {
  u: number;
  width: number;
  bottom: number;
  top: number;
  /** The outline of a hole that does not fill its box, in the same positions. */
  ring?: readonly Point[];
}

/** Divides a rectangle between two heights into smaller ones that leave out the holes, which must not overlap across. */
export function panels(length: number, bottom: number, top: number, holes: readonly Hole[]): Point[][] {
  const result: Point[][] = [];
  const add = (u0: number, u1: number, v0: number, v1: number) => {
    const [a, b, c, d] = [Math.max(0, u0), Math.min(length, u1), Math.max(bottom, v0), Math.min(top, v1)];
    if (b - a > 1e-6 && d - c > 1e-6) result.push([{ x: a, y: c }, { x: b, y: c }, { x: b, y: d }, { x: a, y: d }]);
  };
  let at = 0;
  for (const hole of [...holes].sort((a, b) => a.u - b.u)) {
    add(at, hole.u, bottom, top);
    if (hole.ring) {
      const cells = outsideCells(hole.ring, { minX: hole.u, maxX: hole.u + hole.width, minY: hole.bottom, maxY: hole.top });
      result.push(...cells.map((cell) => clipToBox(cell, 0, bottom, length, top)).filter((cell) => cell.length > 2 && signedArea(cell) > 1e-6));
    }
    add(hole.u, hole.u + hole.width, bottom, hole.bottom);
    add(hole.u, hole.u + hole.width, hole.top, top);
    at = Math.max(at, hole.u + hole.width);
  }
  add(at, length, bottom, top);
  return result;
}

/** The next face to the right (1) or left (-1) around a corner, as seen by someone turning on the spot. */
export function besideRun(walls: ReadonlyMap<string, DerivedWall>, run: WallRun, step: 1 | -1): Face | null {
  const corner = step === 1 ? along(run.origin, run.direction, run.length) : run.origin;
  const own = new Set(run.faces.map(({ face }) => `${face.wall.id} ${face.side}`));
  for (const wall of walls.values()) {
    for (const side of ['left', 'right'] as const) {
      const face = faceOf(wall, side);
      if (own.has(`${wall.id} ${side}`)) continue;
      if (distance(step === 1 ? face.origin : along(face.origin, face.direction, face.length), corner) <= EPS_LENGTH) return face;
    }
  }
  return null;
}
