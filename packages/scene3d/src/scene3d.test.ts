import { newTiling, paint, plainFinish, roomFaces, surfacesOf } from '@house/finishes';
import { EPS_LENGTH, deriveFloor, signedArea, type Point } from '@house/geometry';
import { activeRooms, createProject, execute, type Command, type Floor, type FloorId, type Project, type WallId } from '@house/model';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { measureSolid, openingParts, surfaceMesh, walk, wallSolid } from './index.ts';

const FLOOR: FloorId = 'floor_1';
let project: Project;
let n = 0;
const attempt = (command: Command) => {
  const result = execute(project, command, () => String((n += 1)));
  if (result.ok) project = result.project;
  return result;
};
const act = (command: Command) => {
  const result = attempt(command);
  if (!result.ok) throw new Error(result.error.message);
};
const start = () => {
  n = 0;
  project = createProject({ name: 'House', now: new Date(0), unique: () => String((n += 1)) });
};
const floor = (): Floor => {
  const found = project.floors[FLOOR];
  if (!found) throw new Error('no floor');
  return found;
};
const walls = () => [...deriveFloor(floor()).walls.values()];
const wallAt = (x: number, y: number): WallId => {
  const found = walls().find((wall) => (wall.start.x + wall.end.x) / 2 === x && (wall.start.y + wall.end.y) / 2 === y);
  if (!found) throw new Error('no wall');
  return found.id as WallId;
};
const rectangle = ([x0, y0]: [number, number], [x1, y1]: [number, number]): Command => {
  const corners: Point[] = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  return { type: 'walls.add', floorId: FLOOR, thickness: 200, height: 2700, segments: corners.map((from, i) => ({ from, to: corners[(i + 1) % 4] ?? from })) };
};
const stroll = (from: Point, to: Point) => walk(project, { floorId: FLOOR, at: from }, to).at;
const volume = (cut?: number) => walls().reduce((sum, wall) => sum + measureSolid(wallSolid(floor(), wall, cut)).volume, 0) / 1e9;
const door = (wallId: WallId, offset: number): Command => ({ type: 'opening.add', floorId: FLOOR, wallId, kind: 'door', offset, width: 900, height: 2100, sill: 0 });

beforeEach(() => {
  start();
  act(rectangle([0, 0], [5000, 4000]));
});

describe('wall solids', () => {
  it('AT-400 and 401: have the right volume', () => {
    expect(volume()).toBeCloseTo(9.72, 9);
    act(door(wallAt(2500, 0), 2000));
    expect(volume()).toBeCloseTo(9.342, 9);
  });
  it('are cut at a height, through doors and windows', () => {
    act(door(wallAt(2500, 0), 2000));
    act({ type: 'opening.add', floorId: FLOOR, wallId: wallAt(2500, 4000), kind: 'window', offset: 1000, width: 1200, height: 1200, sill: 900 });
    // 3.6 m² x 1.2, less 0.18 m² x 1.2 of door and 0.24 m² x 0.3 of window
    expect(volume(1200)).toBeCloseTo(4.32 - 0.216 - 0.072, 9);
    for (const wall of walls()) expect(measureSolid(wallSolid(floor(), wall, 1200)).open).toBeLessThan(1);
  });
  it('AT-402: are closed for random plans', async () => {
    const at = fc.integer({ min: 0, max: 12 }).map((value) => value * 700);
    const point = fc.record({ x: at, y: at });
    const opening = fc.record({ wall: fc.nat(50), offset: fc.integer({ min: 0, max: 5000 }), width: fc.integer({ min: 400, max: 2000 }), sill: fc.constantFrom(0, 900), height: fc.constantFrom(1200, 1800, 2700) });
    await fc.assert(fc.property(fc.array(fc.tuple(point, point, fc.constantFrom(100, 200, 300)), { minLength: 1, maxLength: 10 }), fc.array(opening, { maxLength: 6 }), (segments, openings) => {
      start();
      for (const [from, to, thickness] of segments) attempt({ type: 'walls.add', floorId: FLOOR, segments: [{ from, to }], thickness, height: 2700 });
      for (const { wall, ...rest } of openings) {
        const id = walls()[wall % Math.max(1, walls().length)]?.id;
        if (id) attempt({ type: 'opening.add', floorId: FLOOR, wallId: id as WallId, kind: rest.sill ? 'window' : 'door', ...rest });
      }
      for (const wall of walls()) {
        for (const cut of [undefined, 1200]) {
          const solid = measureSolid(wallSolid(floor(), wall, cut));
          // An opening may end within the length tolerance of a corner, at both of its ends.
          expect(solid.open).toBeLessThan(2 * EPS_LENGTH * 2700);
          // Seen from outside, never inside out. A wall that its junctions cover completely has no solid of its own.
          if (signedArea(wall.outline) > 0) expect(solid.volume).toBeGreaterThan(0);
          else expect(solid.volume).toBe(0);
        }
      }
    }), { numRuns: 1000, seed: 4 });
  }, 60_000);
});

describe('finishes', () => {
  it('AT-704: a 600 mm pattern repeats 8 times on a 4800 face, facing the room', () => {
    const wallId = wallAt(2500, 0);
    const material = { ...paint('#ffffff'), repeat: { width: 600, height: 600 } };
    const [face] = roomFaces(floor(), [...activeRooms(floor()).keys()][0] ?? 'room_none').filter((each) => each.wallId === wallId);
    if (!face) throw new Error('no face');
    act({ type: 'material.set', material });
    act({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'wall', ...face }], finish: plainFinish(material.id) });
    const [surface] = surfacesOf(floor(), []);
    if (!surface) throw new Error('no surface');
    const { main } = surfaceMesh(floor(), surface, material);
    const us = main.uvs.filter((_, index) => index % 2 === 0);
    expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(8, 9);
    // The room is above the lower wall on the plan, which is towards negative Z.
    expect(main.normals.slice(0, 3).map((value) => Math.round(value) + 0)).toEqual([0, 0, -1]);
    // It stands just inside the wall's face at y = 100.
    const zs = main.positions.filter((_, index) => index % 3 === 2);
    expect(Math.max(...zs)).toBeLessThan(-100);
    expect(Math.min(...zs)).toBeGreaterThan(-105);
  });
  it('floor tiles face up and leave the joints visible', () => {
    const [roomId] = activeRooms(floor()).keys();
    const material = paint('#ffffff');
    if (!roomId) throw new Error('no room');
    act({ type: 'material.set', material });
    act({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'floor', roomId }], finish: newTiling(material.id, 'floor') });
    const [surface] = surfacesOf(floor(), []);
    const mesh = surface && surfaceMesh(floor(), surface, material);
    expect(mesh?.main.normals.filter((_, index) => index % 3 === 1).every((value) => value > 0.999)).toBe(true);
    const level = (positions: number[] | undefined) => positions?.[1] ?? NaN;
    expect(level(mesh?.main.positions)).toBeGreaterThan(level(mesh?.joints?.positions));
  });
});

describe('doors and walking', () => {
  it('an open door leaf swings to the chosen side', () => {
    act(door(wallAt(2500, 0), 2000));
    const [opening] = deriveFloor(floor()).openings.values();
    const leaf = (open: boolean) => opening && openingParts(floor(), opening, { open }).find((part) => part.role === 'leaf');
    expect(leaf(false)?.size[0]).toBe(800); // 900 less two frames of 50
    const stored = Object.values(floor().openings)[0];
    const left = deriveFloor(floor()).walls.get(wallAt(2500, 0))?.direction.x === 1 ? -1 : 1; // Z of the wall's left side
    const side = stored?.kind === 'door' && stored.swingSide === 'left' ? left : -left;
    expect(Math.sign(leaf(true)?.centre[2] ?? 0)).toBe(side);
  });
  it('AT-406: a wall stops a person and a doorway lets them through', () => {
    // The person is 220 around, and the inside face is at y = 100.
    expect(stroll({ x: 2500, y: 2000 }, { x: 2500, y: -2000 }).y).toBeCloseTo(320, 0);
    act(door(wallAt(2500, 0), 2050));
    expect(stroll({ x: 2500, y: 2000 }, { x: 2500, y: -2000 }).y).toBeCloseTo(-2000, 0);
    // Sliding along a wall keeps the movement beside it.
    const slid = stroll({ x: 1000, y: 400 }, { x: 2000, y: 0 });
    expect(slid.x).toBeCloseTo(2000, 0);
    expect(slid.y).toBeCloseTo(320, 0);
  });
});
