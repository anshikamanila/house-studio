import { deriveFloor } from '@house/geometry';
import { beforeEach, describe, expect, it } from 'vitest';
import { activeRooms, createProject, findViolations, run, startHistory, undo, type Command, type FloorId, type History } from './index.ts';

let history: History;
let n: number;
const unique = () => String((n += 1));
const GROUND: FloorId = 'floor_1';

beforeEach(() => {
  n = 0;
  history = startHistory(createProject({ name: 'House', now: new Date(0), unique }));
});

const attempt = (command: Command) => run(history, command, unique);
const act = (command: Command) => {
  const result = attempt(command);
  if (!result.ok) throw new Error(result.error.message);
  history = result.history;
  expect(findViolations(history.project)).toEqual([]);
};
const refusal = (command: Command) => {
  const result = attempt(command);
  return result.ok ? null : result.error.message;
};
const draw = (floorId: FloorId, thickness: number, ...points: [number, number][]) => {
  const segments = points.slice(1).map(([x, y], i) => ({ from: { x: points[i]?.[0] ?? 0, y: points[i]?.[1] ?? 0 }, to: { x, y } }));
  act({ type: 'walls.add', floorId, segments, thickness, height: 2700 });
};
/** Reference shape R2: 5000 x 4000 with a 100 mm partition at x = 3000. */
const drawR2 = () => {
  draw(GROUND, 200, [0, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 0]);
  draw(GROUND, 100, [3000, 0], [3000, 4000]);
};
const floors = () => history.project.floorOrder.map((id) => history.project.floors[id]);
const names = () => floors().map((floor) => floor?.name);
const floorAt = (index: number) => {
  const floor = floors().at(index);
  if (!floor) throw new Error('no floor');
  return floor;
};
const areas = (index: number) => deriveFloor(floorAt(index)).rooms.map((room) => Number((room.netArea / 1e6).toFixed(4))).sort((a, b) => a - b);

describe('floors', () => {
  it('AT-200: adds floors in order of level and undoes exactly', () => {
    const start = history.project;
    act({ type: 'floor.add', name: 'First floor', elevation: 2900, copy: null });
    act({ type: 'floor.add', name: 'Basement', elevation: -2500, copy: null });
    expect(names()).toEqual(['Basement', 'Ground floor', 'First floor']);
    history = undo(undo(history));
    expect(history.project).toEqual(start);
  });

  it('AT-201: re-sorts when a level changes, and refuses two floors at one level', () => {
    act({ type: 'floor.add', name: 'Upper', elevation: 3000, copy: null });
    const upper = floorAt(1).id;
    expect(refusal({ type: 'floor.add', name: 'Clash', elevation: 3000, copy: null })).toMatch(/same level/);
    expect(refusal({ type: 'floor.setElevation', floorId: upper, elevation: 0 })).toMatch(/same level/);
    act({ type: 'floor.setElevation', floorId: upper, elevation: -3000 });
    expect(names()).toEqual(['Upper', 'Ground floor']);
  });

  it('AT-202: copies the outer walls as whole walls, without openings', () => {
    drawR2();
    const wall = Object.keys(floorAt(0).walls)[0] as `wall_${string}`;
    act({ type: 'opening.add', floorId: GROUND, wallId: wall, kind: 'window', offset: 500, width: 1000, height: 1000, sill: 900 });
    act({ type: 'floor.add', name: 'First floor', elevation: 2900, copy: { from: GROUND, what: 'outer' } });
    const upper = floorAt(1);
    expect(Object.keys(upper.walls)).toHaveLength(4);
    expect(Object.keys(upper.vertices)).toHaveLength(4);
    expect(upper.openings).toEqual({});
    expect(areas(1)).toEqual([18.24]);
    expect(Object.values(upper.rooms).map((room) => room.name)).toEqual(['Room 1']);
  });

  it('AT-203: copies everything with new IDs, so that the floors are independent', () => {
    drawR2();
    const [roomId] = activeRooms(floorAt(0)).keys();
    act({ type: 'room.rename', floorId: GROUND, roomId: roomId ?? 'room_none', name: 'Kitchen' });
    act({ type: 'opening.add', floorId: GROUND, wallId: Object.keys(floorAt(0).walls)[0] as `wall_${string}`, kind: 'door', offset: 500, width: 900, height: 2100, sill: 0 });
    act({ type: 'floor.add', name: 'First floor', elevation: 2900, copy: { from: GROUND, what: 'all' } });
    const [ground, upper] = [floorAt(0), floorAt(1)];
    expect(areas(1)).toEqual([7.03, 10.83]);
    expect(Object.keys(upper.openings)).toHaveLength(1);
    expect(Object.values(upper.rooms).map((room) => room.name).sort()).toEqual(Object.values(ground.rooms).map((room) => room.name).sort());
    for (const key of ['vertices', 'walls', 'openings', 'rooms'] as const) {
      expect(Object.keys(upper[key]).filter((id) => id in ground[key])).toEqual([]);
    }
    act({ type: 'wall.delete', floorId: upper.id, wallId: Object.keys(upper.walls)[0] as `wall_${string}` });
    expect(floorAt(0)).toBe(ground);
  });

  it('AT-204: deletes a floor and its image, but never the last floor', () => {
    expect(refusal({ type: 'floor.delete', floorId: GROUND })).toBe('A project needs at least one floor.');
    act({ type: 'floor.add', name: 'Upper', elevation: 3000, copy: null });
    const asset = { id: 'asset_1', fileName: 'a.png', mimeType: 'image/png', pixelWidth: 9, pixelHeight: 9, byteSize: 9 } as const;
    act({ type: 'image.set', floorId: floorAt(1).id, asset, origin: { x: 0, y: 0 }, mmPerPixel: 5 });
    const before = history.project;
    act({ type: 'floor.delete', floorId: floorAt(1).id });
    expect(names()).toEqual(['Ground floor']);
    expect(history.project.assets).toEqual({});
    history = undo(history);
    expect(history.project).toEqual(before);
  });
});

describe('restoring a version', () => {
  it('AT-211: brings back the exact plan, keeps the current name, and can be undone', () => {
    drawR2();
    const version: unknown = JSON.parse(JSON.stringify(history.project));
    const saved = history.project;
    act({ type: 'project.rename', name: 'Renamed' });
    act({ type: 'floor.add', name: 'Upper', elevation: 3000, copy: { from: GROUND, what: 'all' } });
    act({ type: 'wall.delete', floorId: GROUND, wallId: Object.keys(floorAt(0).walls)[0] as `wall_${string}` });
    const changed = history.project;
    act({ type: 'project.restore', document: version });
    expect(history.project).toEqual({ ...saved, name: 'Renamed' });
    history = undo(history);
    expect(history.project).toEqual(changed);
  });

  it('AT-212: refuses a damaged or newer version', () => {
    expect(refusal({ type: 'project.restore', document: { ...history.project, floors: {} } })).toMatch(/damaged/);
    expect(refusal({ type: 'project.restore', document: { ...history.project, schemaVersion: 99 } })).toMatch(/newer/);
  });
});
