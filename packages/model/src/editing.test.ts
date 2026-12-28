import { deriveFloor } from '@house/geometry';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  activeRooms, areaText, copyFragment, createProject, findViolations, formatLength, lengthText, parseLength, readProject, run, startHistory, undo,
  type Command, type FloorId, type History, type OpeningId, type WallId,
} from './index.ts';

const FLOOR: FloorId = 'floor_1';
let history: History;
let n: number;
const unique = () => String((n += 1));

const attempt = (command: Command) => run(history, command, unique);
const act = (command: Command) => {
  const result = attempt(command);
  if (!result.ok) throw new Error(result.error.message);
  history = result.history;
  expect(findViolations(history.project)).toEqual([]);
};
const refusal = (command: Command) => {
  const result = attempt(command);
  return result.ok ? null : result.error;
};
const floor = () => {
  const found = history.project.floors[FLOOR];
  if (!found) throw new Error('no floor');
  return found;
};
const draw = (...points: [number, number][]) => {
  act({ type: 'walls.add', floorId: FLOOR, thickness: 200, height: 2700, segments: points.slice(1).map(([x, y], i) => ({ from: { x: points[i]?.[0] ?? 0, y: points[i]?.[1] ?? 0 }, to: { x, y } })) });
};
const drawR1 = () => { draw([0, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 0]); };
const wallAt = (x: number, y: number): WallId => {
  const found = [...deriveFloor(floor()).walls.values()].find((wall) => (wall.start.x + wall.end.x) / 2 === x && (wall.start.y + wall.end.y) / 2 === y);
  if (!found) throw new Error(`no wall at ${x}, ${y}`);
  return found.id as WallId;
};
const wallIds = () => Object.keys(floor().walls) as WallId[];
const openings = () => Object.values(floor().openings);
const areas = () => deriveFloor(floor()).rooms.map((room) => Number((room.netArea / 1e6).toFixed(4)));
const addDoor = (wallId: WallId, offset: number): OpeningId => {
  act({ type: 'opening.add', floorId: FLOOR, wallId, kind: 'door', offset, width: 900, height: 2100, sill: 0 });
  const id = openings().at(-1)?.id;
  if (!id) throw new Error('no door');
  return id;
};
const quarter = Math.PI / 2;

beforeEach(() => {
  n = 0;
  history = startHistory(createProject({ name: 'House', now: new Date(0), unique }));
});

describe('AT-300: feet and inches', () => {
  it.each([
    ['14 ft', 'mm', 4267.2], ["14' 6 1/2\"", 'mm', 4432.3], ['174.5 in', 'mm', 4432.3], ['4.2 m', 'ft-in', 4200], ['420cm', 'in', 4200],
    ['14', 'ft-in', 4267.2], ["14'6", 'ft-in', 4419.6], ['14ft 6in', 'mm', 4419.6], ['1/2"', 'mm', 12.7], ['6 1/2', 'in', 165.1], ['14’ 6”', 'mm', 4419.6],
    ["-1' 6\"", 'mm', -457.2], ['2 feet 3 inches', 'mm', 685.8], ['100', 'in', 2540], ['14.5 ft', 'mm', 4419.6], ["12''", 'mm', 304.8],
  ] as const)('reads %s with %s in use', (text, unit, mm) => { expect(parseLength(text, unit)).toBe(mm); });
  it.each(['', "'", '1/0"', '6 1/2', '14 ft ft', '3 / in', '14 ft 6 m'])('refuses %j', (text) => { expect(parseLength(text, 'mm')).toBeNull(); });
  it.each([
    [4432.3, 'ft-in', "14' 6 1/2\""], [4267.2, 'ft-in', "14'"], [12.7, 'ft-in', '1/2"'], [0, 'ft-in', '0"'], [4432.3, 'in', '174 1/2'], [-457.2, 'ft-in', "-1' 6\""], [4200, 'ft-in', "≈ 13' 9 3/8\""],
    // 304.7 mm is 11.996 in, which rounds up to a whole foot.
    [304.7, 'ft-in', "≈ 1'"],
  ] as const)('shows %d in %s as %s', (mm, unit, text) => { expect(formatLength(mm, unit)).toBe(text); });
  it('names units and areas', () => {
    expect([lengthText(4200, 'mm'), lengthText(4432.3, 'in'), lengthText(4432.3, 'ft-in')]).toEqual(['4200 mm', '174 1/2 in', "14' 6 1/2\""]);
    // 14 ft x 12 ft = 168 square feet.
    expect([areaText(4267.2 * 3657.6, 'ft-in'), areaText(18.24e6, 'mm')]).toEqual(['168.00 ft²', '18.24 m²']);
  });
  it('re-reads any whole sixteenth to within the storage step', () => {
    for (let sixteenths = 1; sixteenths < 4000; sixteenths += 7) {
      const mm = Math.round((sixteenths / 16) * 25.4 * 1000) / 1000;
      for (const unit of ['in', 'ft-in'] as const) expect(Math.abs((parseLength(formatLength(mm, unit), unit) ?? 0) - mm)).toBeLessThan(0.0011);
    }
  });
});

describe('batch', () => {
  beforeEach(drawR1);
  it('applies all commands as one undo step', () => {
    const before = history;
    act({ type: 'batch', commands: wallIds().map((wallId) => ({ type: 'wall.update', floorId: FLOOR, wallId, thickness: 300 })) });
    expect(areas()).toEqual([17.39]);
    expect(history.past).toHaveLength(before.past.length + 1);
    expect(undo(history).project).toEqual(before.project);
  });
  it('AT-326: applies none if one is refused, and names the item', () => {
    const door = addDoor(wallAt(2500, 0), 3000);
    const before = history;
    const wallId = wallAt(2500, 0);
    const error = refusal({ type: 'batch', commands: [{ type: 'project.rename', name: 'New' }, { type: 'wall.update', floorId: FLOOR, wallId, height: 2000 }] });
    expect(error?.entityIds).toEqual([door]);
    expect(history).toBe(before);
  });
  it('AT-324: a shared change leaves other values alone', () => {
    act({ type: 'wall.update', floorId: FLOOR, wallId: wallAt(2500, 0), height: 1200 });
    act({ type: 'batch', commands: wallIds().map((wallId) => ({ type: 'wall.update', floorId: FLOOR, wallId, thickness: 100 })) });
    expect(Object.values(floor().walls).map((wall) => wall.height).sort()).toEqual([1200, 2700, 2700, 2700]);
  });
  it('can add a floor and draw on what earlier commands made', () => {
    act({ type: 'batch', commands: [{ type: 'wall.update', floorId: FLOOR, wallId: wallAt(2500, 0), thickness: 400 }, { type: 'floor.add', name: 'Upper', elevation: 3000, copy: { from: FLOOR, what: 'all' } }] });
    const upper = history.project.floorOrder[1] ?? FLOOR;
    expect(Object.values(history.project.floors[upper]?.walls ?? {}).some((wall) => wall.thickness === 400)).toBe(true);
  });
});

describe('moving walls together', () => {
  beforeEach(drawR1);
  it('AT-320: turns a room without changing it or its door', () => {
    const id = addDoor(wallAt(2500, 0), 1000);
    const door = floor().openings[id];
    act({ type: 'walls.transform', floorId: FLOOR, wallIds: wallIds(), by: { x: 0, y: 0 }, angle: quarter, about: { x: 2500, y: 2000 } });
    expect(areas()).toEqual([18.24]);
    expect(floor().openings[id]).toEqual(door);
    // Turned about (2500, 2000), the corners are 2000 either side in x and 2500 in y.
    expect(Object.values(floor().vertices).map(({ x, y }) => `${x},${y}`).sort()).toEqual(['4500,-500', '4500,4500', '500,-500', '500,4500']);
  });
  it('stretches walls that are attached but not chosen', () => {
    act({ type: 'walls.transform', floorId: FLOOR, wallIds: [wallAt(5000, 2000)], by: { x: 1000, y: 0 }, angle: 0, about: { x: 0, y: 0 } });
    expect(areas()).toEqual([22.04]);
  });
  it('joins a room to the one it is moved against, keeping the opening in the shared wall', () => {
    draw([8000, 0], [13000, 0], [13000, 4000], [8000, 4000], [8000, 0]);
    const moving = [wallAt(10500, 0), wallAt(13000, 2000), wallAt(10500, 4000), wallAt(8000, 2000)];
    // The second room's west wall runs downwards, and its door starts 500 from the top.
    const door = addDoor(wallAt(8000, 2000), 500);
    act({ type: 'walls.transform', floorId: FLOOR, wallIds: moving, by: { x: -3000, y: 0 }, angle: 0, about: { x: 0, y: 0 } });
    expect(wallIds()).toHaveLength(7);
    expect(areas()).toEqual([18.24, 18.24]);
    const placed = deriveFloor(floor()).openings.get(door);
    expect(placed?.leftNear.x).toBeCloseTo(4900);
    // It still covers y from 2600 to 3500: the shared wall runs upwards, so that is an offset of 2600.
    expect(floor().openings[door]).toMatchObject({ offset: 2600, hinge: 'end', swingSide: 'right' });
  });
  it('divides a wall that a corner lands on', () => {
    draw([7000, 1000], [9000, 1000]);
    act({ type: 'walls.transform', floorId: FLOOR, wallIds: [wallAt(8000, 1000)], by: { x: -2000, y: 0 }, angle: 0, about: { x: 0, y: 0 } });
    expect(wallIds()).toHaveLength(6);
  });
  it('divides a wall at a corner between two that merge with its ends', () => {
    // A straight run of two walls, with a corner in the middle, lands on the room's bottom wall.
    draw([0, -3000], [2000, -3000]);
    draw([2000, -3000], [2000, -4000]);
    draw([2000, -3000], [5000, -3000]);
    act({ type: 'walls.transform', floorId: FLOOR, wallIds: [wallAt(1000, -3000), wallAt(3500, -3000), wallAt(2000, -3500)], by: { x: 0, y: 3000 }, angle: 0, about: { x: 0, y: 0 } });
    // The bottom wall in two pieces, three other sides, and the stub below.
    expect(wallIds()).toHaveLength(6);
    expect(areas()).toEqual([18.24]);
  });
  it('refuses to cross other walls', () => {
    draw([7000, 1000], [9000, 1000]);
    expect(refusal({ type: 'walls.transform', floorId: FLOOR, wallIds: [wallAt(8000, 1000)], by: { x: -3000, y: 0 }, angle: 0, about: { x: 0, y: 0 } })?.message).toMatch(/cross/);
  });
});

describe('copying part of a plan', () => {
  beforeEach(drawR1);
  const copy = () => {
    const fragment = copyFragment(floor(), wallIds());
    if (!fragment) throw new Error('nothing copied');
    return fragment;
  };
  it('AT-321: places a second room with its own IDs in one step', () => {
    addDoor(wallAt(2500, 0), 1000);
    const [room] = activeRooms(floor()).keys();
    if (room) act({ type: 'room.rename', floorId: FLOOR, roomId: room, name: 'Study' });
    const before = history;
    act({ type: 'fragment.add', floorId: FLOOR, fragment: copy(), by: { x: 6000, y: 0 } });
    expect(wallIds()).toHaveLength(8);
    expect(areas()).toEqual([18.24, 18.24]);
    expect(openings().map((opening) => opening.offset)).toEqual([1000, 1000]);
    expect(new Set(openings().map((opening) => opening.wallId)).size).toBe(2);
    expect([...activeRooms(floor()).keys()].map((id) => floor().rooms[id]?.name).sort()).toEqual(['Study', 'Study (copy)']);
    expect(history.past).toHaveLength(before.past.length + 1);
    expect(undo(history).project).toEqual(before.project);
  });
  it('shares the wall when placed against the original', () => {
    act({ type: 'fragment.add', floorId: FLOOR, fragment: copy(), by: { x: 5000, y: 0 } });
    expect(wallIds()).toHaveLength(7);
    expect(areas()).toEqual([18.24, 18.24]);
  });
  it('refuses to land exactly on itself, and leaves nothing behind', () => {
    expect(refusal({ type: 'fragment.add', floorId: FLOOR, fragment: copy(), by: { x: 0, y: 0 } })?.message).toBe('There are already walls here.');
  });
  it('keeps groups together in the copy', () => {
    act({ type: 'group.add', floorId: FLOOR, name: 'Shell', members: wallIds() });
    act({ type: 'fragment.add', floorId: FLOOR, fragment: copy(), by: { x: 6000, y: 0 } });
    const groups = Object.values(floor().groups).map((group) => group.members);
    expect(groups.map((members) => members.length)).toEqual([4, 4]);
    expect(new Set(groups.flat()).size).toBe(8);
  });
});

describe('locks', () => {
  beforeEach(drawR1);
  it('AT-325: refuses a change that reaches a locked wall through another', () => {
    const locked = wallAt(2500, 0);
    act({ type: 'items.lock', floorId: FLOOR, ids: [locked], locked: true });
    // Moving the right-hand wall would stretch the locked bottom wall.
    expect(refusal({ type: 'wall.move', floorId: FLOOR, wallId: wallAt(5000, 2000), sideways: 500 })).toMatchObject({ entityIds: [locked], message: /locked wall/ });
    expect(refusal({ type: 'wall.delete', floorId: FLOOR, wallId: locked })?.entityIds).toEqual([locked]);
    act({ type: 'wall.move', floorId: FLOOR, wallId: wallAt(2500, 4000), sideways: -500 });
    act({ type: 'items.lock', floorId: FLOOR, ids: [locked], locked: false });
    act({ type: 'wall.move', floorId: FLOOR, wallId: wallAt(5000, 2250), sideways: 500 });
  });
  it('locks a door to its place on its wall', () => {
    const door = addDoor(wallAt(2500, 0), 1000);
    act({ type: 'items.lock', floorId: FLOOR, ids: [door], locked: true });
    expect(refusal({ type: 'opening.update', floorId: FLOOR, openingId: door, offset: 1100 })?.entityIds).toEqual([door]);
    act({ type: 'wall.move', floorId: FLOOR, wallId: wallAt(2500, 0), sideways: -500 });
  });
  it('refuses to delete a floor that holds locked items', () => {
    act({ type: 'floor.add', name: 'Upper', elevation: 3000, copy: null });
    act({ type: 'items.lock', floorId: FLOOR, ids: [wallAt(2500, 0)], locked: true });
    expect(refusal({ type: 'floor.delete', floorId: FLOOR })?.message).toMatch(/locked/);
  });
});

describe('AT-323: groups', () => {
  beforeEach(drawR1);
  const groups = () => Object.values(floor().groups);
  it('keeps divided walls in the group and drops deleted ones', () => {
    const [bottom, top] = [wallAt(2500, 0), wallAt(2500, 4000)];
    act({ type: 'group.add', floorId: FLOOR, name: 'Sides', members: [bottom, top] });
    draw([3000, 0], [3000, 4000]);
    expect(groups()[0]?.members).toHaveLength(4);
    act({ type: 'wall.delete', floorId: FLOOR, wallId: bottom });
    expect(groups()[0]?.members).toHaveLength(3);
  });
  it('removes a group left with one member, and undo brings it back', () => {
    const [bottom, top] = [wallAt(2500, 0), wallAt(2500, 4000)];
    act({ type: 'group.add', floorId: FLOOR, name: 'Sides', members: [bottom, top] });
    const before = history.project;
    act({ type: 'wall.delete', floorId: FLOOR, wallId: bottom });
    expect(groups()).toEqual([]);
    expect(undo(history).project).toEqual(before);
  });
  it('moves an item from its old group to the new one', () => {
    const [a, b, c] = [wallAt(2500, 0), wallAt(2500, 4000), wallAt(5000, 2000)];
    act({ type: 'group.add', floorId: FLOOR, name: 'One', members: [a, b] });
    act({ type: 'group.add', floorId: FLOOR, name: 'Two', members: [b, c] });
    expect(groups().map((group) => group.name)).toEqual(['Two']);
    act({ type: 'group.remove', floorId: FLOOR, groupId: groups()[0]?.id ?? 'group_none' });
    expect(groups()).toEqual([]);
    expect(wallIds()).toHaveLength(4);
  });
});

it('AT-X6: upgrades a version 1 project without losing anything', () => {
  drawR1();
  addDoor(wallAt(2500, 0), 1000);
  const old = JSON.parse(JSON.stringify(history.project)) as { schemaVersion: number; floors: Record<string, Record<string, Record<string, Record<string, unknown>>>> };
  old.schemaVersion = 1;
  for (const each of Object.values(old.floors)) {
    Reflect.deleteProperty(each, 'groups');
    for (const table of [each.walls, each.openings]) for (const entity of Object.values(table ?? {})) for (const key of ['locked', 'construction', 'frame', 'glass', 'dividesRooms', 'spec']) Reflect.deleteProperty(entity, key);
    Reflect.deleteProperty(each, 'elements');
  }
  const input = JSON.stringify(old);
  expect(readProject(old)).toEqual({ status: 'ok', project: history.project });
  expect(JSON.stringify(old)).toBe(input);
});
