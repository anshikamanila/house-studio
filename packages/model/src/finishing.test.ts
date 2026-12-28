import { deriveFloor } from '@house/geometry';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  BARE_FACE, activeRooms, copyFragment, createProject, findViolations, readProject, run, startHistory, undo,
  type Command, type Finish, type FloorId, type History, type Material, type RoomId, type WallId, SCHEMA_VERSION,
} from './index.ts';

const FLOOR: FloorId = 'floor_1';
let history: History;
let n: number;
const attempt = (command: Command) => run(history, command, () => String((n += 1)));
const act = (command: Command) => {
  const result = attempt(command);
  if (!result.ok) throw new Error(result.error.message);
  history = result.history;
  expect(findViolations(history.project)).toEqual([]);
};
const refusal = (command: Command) => {
  const result = attempt(command);
  return result.ok ? null : result.error.code;
};
const floor = () => {
  const found = history.project.floors[FLOOR];
  if (!found) throw new Error('no floor');
  return found;
};
const material: Material = { id: 'material_a', name: 'Oak', category: 'wood', colour: '#c8a27a', look: 'wood', assetId: null, repeat: { width: 2000, height: 1000 }, roughness: 0.6, metalness: 0 };
const plain: Finish = { kind: 'material', materialId: 'material_a', rotation: 0 };
const tiles = (wallId: WallId): Finish => ({ kind: 'tiles', materialId: 'material_a', width: 300, height: 300, joint: { width: 2, colour: '#ffffff' }, pattern: 'grid', rotation: 0, origin: { at: 'wall', wallId }, sliverLimit: 100, sparePercent: 10, boxSize: null });
const wallAt = (x: number, y: number): WallId => {
  const found = [...deriveFloor(floor()).walls.values()].find((wall) => (wall.start.x + wall.end.x) / 2 === x && (wall.start.y + wall.end.y) / 2 === y);
  if (!found) throw new Error(`no wall at ${x}, ${y}`);
  return found.id as WallId;
};
const rooms = () => [...activeRooms(floor()).keys()];
const room = (): RoomId => rooms()[0] ?? 'room_none';

beforeEach(() => {
  n = 0;
  history = startHistory(createProject({ name: 'House', now: new Date(0), unique: () => String((n += 1)) }));
  const corners = [{ x: 0, y: 0 }, { x: 5000, y: 0 }, { x: 5000, y: 4000 }, { x: 0, y: 4000 }];
  act({ type: 'walls.add', floorId: FLOOR, thickness: 200, height: 2700, segments: corners.map((from, i) => ({ from, to: corners[(i + 1) % 4] ?? from })) });
  act({ type: 'material.set', material });
});

describe('finishes stay with what they are on', () => {
  it('AT-702: when a wall is split and a room is renamed, resized and divided', () => {
    const lower = wallAt(2500, 0);
    act({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'wall', wallId: lower, side: 'left' }, { on: 'floor', roomId: room() }], finish: plain });
    act({ type: 'room.rename', floorId: FLOOR, roomId: room(), name: 'Kitchen' });
    act({ type: 'wall.move', floorId: FLOOR, wallId: wallAt(5000, 2000), sideways: -500 });
    act({ type: 'walls.add', floorId: FLOOR, thickness: 100, height: 2700, segments: [{ from: { x: 2000, y: 0 }, to: { x: 2000, y: 4000 } }] });
    expect([wallAt(1000, 0), wallAt(3750, 0)].map((id) => floor().walls[id]?.left.finish)).toEqual([plain, plain]);
    expect(rooms().map((id) => floor().rooms[id]?.floorFinish)).toEqual([plain, plain]);
  });
  it('copies tiles that start from a wall to start from the copied wall', () => {
    act({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'floor', roomId: room() }], finish: tiles(wallAt(2500, 0)) });
    const fragment = copyFragment(floor(), Object.keys(floor().walls) as WallId[]);
    if (!fragment) throw new Error('no fragment');
    const [first] = rooms();
    act({ type: 'fragment.add', floorId: FLOOR, fragment, by: { x: 8000, y: 0 } });
    const copy = rooms().find((id) => id !== first);
    expect(copy && floor().rooms[copy]?.floorFinish).toEqual(tiles(wallAt(10_500, 0)));
  });
  it('turns with a room that is turned', () => {
    act({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'floor', roomId: room() }], finish: plain });
    act({ type: 'walls.transform', floorId: FLOOR, wallIds: Object.keys(floor().walls) as WallId[], by: { x: 0, y: 0 }, angle: Math.PI / 2, about: { x: 0, y: 0 } });
    expect(floor().rooms[room()]?.floorFinish).toEqual({ ...plain, rotation: 90 });
  });
  it('starts tiles in the middle if the wall they start from is deleted with the room gone and back', () => {
    const lower = wallAt(2500, 0);
    act({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'floor', roomId: room() }], finish: tiles(lower) });
    act({ type: 'wall.delete', floorId: FLOOR, wallId: lower });
    expect(Object.values(floor().rooms)[0]?.floorFinish).toMatchObject({ origin: { at: 'surface', x: 'tile', y: 'tile' } });
    history = undo(history);
    expect(floor().rooms[room()]?.floorFinish).toEqual(tiles(lower));
  });
});

describe('refusals', () => {
  it('for a material that is missing or in use', () => {
    const surfaces = [{ on: 'floor' as const, roomId: room() }];
    expect(attempt({ type: 'finish.set', floorId: FLOOR, surfaces, finish: { ...plain, materialId: 'material_none' } }).ok).toBe(false);
    act({ type: 'finish.set', floorId: FLOOR, surfaces, finish: plain });
    expect(refusal({ type: 'material.remove', materialId: 'material_a' })).toBe('blocked');
    act({ type: 'finish.set', floorId: FLOOR, surfaces, finish: null });
    act({ type: 'material.remove', materialId: 'material_a' });
  });
  it('for strips that overlap, tiles on a door, and changes to a locked wall', () => {
    const wallId = wallAt(2500, 0);
    const face = { wallId, side: 'left' as const };
    act({ type: 'band.add', floorId: FLOOR, faces: [face], bottom: 900, height: 600, finish: plain });
    expect(attempt({ type: 'band.add', floorId: FLOOR, faces: [face], bottom: 1400, height: 300, finish: plain }).ok).toBe(false);
    act({ type: 'band.add', floorId: FLOOR, faces: [face], bottom: 1500, height: 300, finish: plain });
    act({ type: 'opening.add', floorId: FLOOR, wallId, kind: 'door', offset: 1000, width: 900, height: 2100, sill: 0 });
    const [door] = Object.values(floor().openings);
    if (!door) throw new Error('no door');
    expect(refusal({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'opening', openingId: door.id }], finish: tiles(wallId) })).toBe('invalid-value');
    act({ type: 'items.lock', floorId: FLOOR, ids: [wallId], locked: true });
    expect(attempt({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'wall', ...face }], finish: plain }).ok).toBe(false);
  });
});

it('upgrades a version 2 project: ceilings are as high as the walls were', () => {
  const old = JSON.parse(JSON.stringify(history.project)) as { schemaVersion: number; materials?: unknown; floors: Record<string, Record<string, unknown>> };
  old.schemaVersion = 2;
  delete old.materials;
  for (const each of Object.values(old.floors)) {
    delete each.ceilingHeight;
    delete each.elements;
    for (const wall of Object.values(each.walls as Record<string, Record<string, unknown>>)) {
      delete wall.left;
      delete wall.right;
      for (const key of ['construction', 'frame', 'glass', 'dividesRooms']) Reflect.deleteProperty(wall, key);
      wall.height = 2600;
    }
    for (const record of Object.values(each.rooms as Record<string, Record<string, unknown>>)) for (const key of ['floorFinish', 'ceilingFinish', 'ceilingHeight']) Reflect.deleteProperty(record, key);
  }
  const result = readProject(old);
  if (result.status !== 'ok') throw new Error(JSON.stringify(result));
  const upgraded = result.project.floors[FLOOR];
  expect(result.project).toMatchObject({ schemaVersion: SCHEMA_VERSION, materials: {} });
  expect(upgraded?.ceilingHeight).toBe(2600);
  expect(Object.values(upgraded?.walls ?? {}).every((wall) => JSON.stringify([wall.left, wall.right]) === JSON.stringify([BARE_FACE, BARE_FACE]))).toBe(true);
  expect(Object.values(upgraded?.rooms ?? {})[0]).toMatchObject({ floorFinish: null, ceilingFinish: null, ceilingHeight: null });
});
