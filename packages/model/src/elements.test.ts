import { deriveFloor, shapeRing } from '@house/geometry';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  BUILDS, CUTOUT, DOOR, activeRooms, blockedDoors, clearHeight, copyFragment, createProject, findViolations, fresh, readProject, run, startHistory, stairHoles, stairOf, undo,
  type Command, type CutoutSpec, type FloorId, type History, type NewElement, type Opening, type WallId,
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
  expect(readProject(JSON.parse(JSON.stringify(history.project)))).toEqual({ status: 'ok', project: history.project });
};
const refusal = (command: Command) => {
  const result = attempt(command);
  return result.ok ? null : result.error.message;
};
const floor = (id: FloorId = FLOOR) => {
  const found = history.project.floors[id];
  if (!found) throw new Error('no floor');
  return found;
};
const at = (x: number, y: number) => ({ x, y });
const wallAt = (x: number, y: number): WallId => {
  const found = [...deriveFloor(floor()).walls.values()].find((wall) => (wall.start.x + wall.end.x) / 2 === x && (wall.start.y + wall.end.y) / 2 === y);
  if (!found) throw new Error(`no wall at ${x}, ${y}`);
  return found.id as WallId;
};
const area = (x0: number, y0: number, x1: number, y1: number) => ({ kind: 'polygon' as const, points: [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)] });
const add = (element: NewElement) => {
  act({ type: 'element.add', floorId: FLOOR, element });
  const made = Object.values(floor().elements).at(-1);
  if (!made) throw new Error('no element');
  return made;
};
const walls = (thickness: number, height: number, points: [number, number][], more: object = {}) => {
  act({ type: 'walls.add', floorId: FLOOR, thickness, height, segments: points.slice(1).map(([x, y], i) => ({ from: at(points[i]?.[0] ?? 0, points[i]?.[1] ?? 0), to: at(x, y) })), ...more });
};
const opening = (wallId: WallId, kind: Opening['kind'], offset: number, width: number, height: number, sill: number, more: object = {}): Command =>
  ({ type: 'opening.add', floorId: FLOOR, wallId, kind, offset, width, height, sill, ...more });
const only = () => {
  const [found] = Object.values(floor().openings);
  if (!found) throw new Error('no opening');
  return found;
};
const roomId = () => {
  const [id] = activeRooms(floor()).keys();
  if (!id) throw new Error('no room');
  return id;
};

beforeEach(() => {
  n = 0;
  history = startHistory(createProject({ name: 'House', now: new Date(0), unique }));
  walls(200, 2700, [[0, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 0]]); // R1
});

describe('cut-outs', () => {
  const niche = (depth: number): { spec: CutoutSpec } => ({ spec: { ...CUTOUT, niche: { side: 'left', depth } } });
  it('AT-601: a niche as deep as its wall is refused', () => {
    act({ type: 'wall.update', floorId: FLOOR, wallId: wallAt(2500, 0), thickness: 300 });
    act(opening(wallAt(2500, 0), 'cutout', 1000, 600, 400, 1000, niche(200)));
    expect(refusal({ type: 'opening.update', floorId: FLOOR, openingId: only().id, ...niche(300) })).toMatch(/go right through/);
    // And making the wall thinner than the niche is refused too.
    expect(refusal({ type: 'wall.update', floorId: FLOOR, wallId: wallAt(2500, 0), thickness: 200 })).toMatch(/shallower/);
  });
  it('refuses an outline that crosses itself, and details of another kind', () => {
    const bow = { ...CUTOUT, shape: { type: 'polygon' as const, points: [at(0, 0), at(1, 1), at(1, 0), at(0, 1)] } };
    expect(refusal(opening(wallAt(2500, 0), 'cutout', 1000, 600, 400, 1000, { spec: bow }))).toMatch(/cross itself/);
    expect(refusal(opening(wallAt(2500, 0), 'cutout', 1000, 600, 400, 1000, { spec: DOOR }))).toMatch(/do not belong to a cut-out/);
  });
  it('keep their side and shape when their wall is turned round', () => {
    // A stub and its mirror image along one line, joined into one wall that takes the first one's direction.
    walls(100, 2700, [[1000, 2000], [2000, 2000]]);
    walls(100, 2700, [[3000, 2000], [2000, 2000]]);
    const reversed = wallAt(2500, 2000); // runs from x 3000 to x 2000
    act(opening(reversed, 'cutout', 100, 600, 400, 1000, { spec: { ...CUTOUT, niche: { side: 'left', depth: 50 }, shape: { type: 'polygon', points: [at(0, 0), at(1, 0), at(0, 1)] } } }));
    // Its upright side is at x 2900, and the niche opens downwards on the plan.
    const joint = Object.values(floor().vertices).find((vertex) => vertex.x === 2000 && vertex.y === 2000);
    act({ type: 'vertex.join', floorId: FLOOR, vertexId: joint?.id ?? 'vertex_none' });
    const after = only();
    const host = deriveFloor(floor()).walls.get(after.wallId);
    if (!host || after.kind !== 'cutout') throw new Error('lost');
    const upright = shapeRing(after.spec.shape, after.width, after.height).filter((p) => p.x === (host.direction.x > 0 ? 600 : 0));
    expect(upright).toHaveLength(2);
    expect(host.start.x + host.direction.x * (after.offset + (upright[0]?.x ?? 0))).toBeCloseTo(2900, 6);
    expect(after.spec.niche?.side).toBe(host.direction.x > 0 ? 'right' : 'left');
  });
});

describe('doors', () => {
  it('AT-606: a pocket door without enough wall beside it is refused, with the length needed', () => {
    const pocket = { hinge: 'start', spec: { ...DOOR, type: 'pocket' } };
    // 1000 wide has a leaf of 900. The wall's own clear face starts 100 from its corner.
    expect(refusal(opening(wallAt(2500, 0), 'door', 900, 1000, 2100, 0, pocket))).toMatch(/needs 900 mm.*There is 800 mm/);
    act(opening(wallAt(2500, 0), 'door', 1000, 1000, 2100, 0, pocket));
    expect(refusal(opening(wallAt(2500, 0), 'window', 200, 500, 1000, 900))).toMatch(/pocket door/);
    expect(refusal({ type: 'wall.update', floorId: FLOOR, wallId: wallAt(2500, 0), thickness: 70 })).toMatch(/at least 80 mm thick/);
  });
});

describe('partitions', () => {
  it('AT-603: a low partition across a room leaves it one room, under the same name', () => {
    act({ type: 'room.rename', floorId: FLOOR, roomId: roomId(), name: 'Studio' });
    const id = roomId();
    walls(100, 1200, [[2500, 0], [2500, 4000]], { dividesRooms: false });
    const rooms = [...activeRooms(floor())];
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.[0]).toBe(id);
    expect(rooms[0]?.[1].netArea).toBeCloseTo(18_240_000 - 380_000, 3); // 100 x 3800
    act({ type: 'wall.update', floorId: FLOOR, wallId: wallAt(2500, 2000), dividesRooms: true });
    expect(activeRooms(floor()).size).toBe(2);
  });
  it('holds the frame and glass to what the wall is made of', () => {
    const wallId = wallAt(2500, 0);
    act({ type: 'wall.update', floorId: FLOOR, wallId, build: BUILDS.glass });
    expect(floor().walls[wallId]).toMatchObject({ construction: 'glass', glass: { thickness: 10 } });
    expect(refusal({ type: 'wall.update', floorId: FLOOR, wallId, build: { ...BUILDS.glass, glass: null } })).toMatch(/does not match/);
    expect(refusal(opening(wallId, 'cutout', 1000, 600, 400, 1000, { spec: { ...CUTOUT, niche: { side: 'left', depth: 20 } } }))).toMatch(/glass wall/);
  });
  it('is kept when a wall is split and copied', () => {
    act({ type: 'wall.update', floorId: FLOOR, wallId: wallAt(2500, 0), build: BUILDS.timber });
    walls(100, 2700, [[2000, 0], [2000, 4000]]);
    expect([wallAt(1000, 0), wallAt(3500, 0)].map((id) => floor().walls[id]?.construction)).toEqual(['timber', 'timber']);
    const fragment = copyFragment(floor(), [wallAt(1000, 0)]);
    if (!fragment) throw new Error('nothing copied');
    act({ type: 'fragment.add', floorId: FLOOR, fragment, by: at(0, 10_000) });
    expect(floor().walls[wallAt(1000, 10_000)]?.frame).toEqual(BUILDS.timber.frame);
  });
});

describe('elements', () => {
  it('AT-607: a raised area with steps leaves the rest alone, and refuses to overlap', () => {
    const platform = add({ ...fresh.platform(area(500, 1500, 2500, 3300)), height: 450, steps: { side: 0, risers: 3, going: 300, width: 1000 } });
    expect(platform.name).toBe('Platform 1');
    expect(refusal({ type: 'element.add', floorId: FLOOR, element: fresh.platform(area(2000, 2000, 3000, 3000)) })).toMatch(/Platform 1 and Platform 2 would overlap/);
    expect(refusal({ type: 'element.add', floorId: FLOOR, element: fresh.platform(area(4500, 2000, 5500, 3000)) })).toMatch(/wall would overlap/);
    act({ type: 'element.add', floorId: FLOOR, element: fresh.platform(area(2500, 1500, 3500, 3300)) }); // touching is fine
  });
  it('keeps the steps on their side when the outline is given clockwise', () => {
    const { points } = area(500, 500, 2500, 2300);
    const made = add({ ...fresh.platform({ kind: 'polygon', points: [...points].reverse() }), steps: { side: 0, risers: 2, going: 300, width: null } });
    if (made.kind !== 'platform' || made.outline.kind !== 'polygon' || !made.steps) throw new Error('wrong element');
    const ring = made.outline.points;
    // Side 0 of the reversed outline joins (500, 2300) and (2500, 2300).
    expect([ring[made.steps.side]?.y, ring[(made.steps.side + 1) % 4]?.y]).toEqual([2300, 2300]);
  });
  it('AT-610: a false ceiling lowers the clear height, and cannot take all of it', () => {
    add({ ...fresh.ceiling({ kind: 'room', roomId: roomId() }), drop: 200 });
    expect(clearHeight(floor(), roomId())).toBe(2500);
    expect(refusal({ type: 'element.add', floorId: FLOOR, element: fresh.ceiling(area(500, 500, 1000, 1000)) })).toMatch(/overlap/);
    const [ceiling] = Object.values(floor().elements);
    if (ceiling?.kind !== 'ceiling') throw new Error('no ceiling');
    expect(refusal({ type: 'element.set', floorId: FLOOR, element: { ...ceiling, drop: 2700 } })).toMatch(/no height/);
    expect(refusal({ type: 'element.set', floorId: FLOOR, element: { ...ceiling, drop: 10 } })).toMatch(/thicker than its drop/);
  });
  it('covering a room follows the room, and goes with it', () => {
    add(fresh.ceiling({ kind: 'room', roomId: roomId() }));
    act({ type: 'wall.move', floorId: FLOOR, wallId: wallAt(5000, 2000), sideways: 500 });
    expect(Object.keys(floor().elements)).toHaveLength(1);
    walls(100, 2700, [[2500, 0], [2500, 4000]]);
    expect(activeRooms(floor()).size).toBe(2);
    expect(Object.keys(floor().elements)).toHaveLength(1);
  });
  it('AT-609: stairs that reach the floor above make a hole in it', () => {
    act({ type: 'floor.add', name: 'First floor', elevation: 2700, copy: { from: FLOOR, what: 'outer' } });
    const [, above] = history.project.floorOrder;
    if (!above) throw new Error('no floor above');
    const stair = add({ ...fresh.stair(at(500, 1000), 2700), risers: 15, going: 250 });
    if (stair.kind !== 'stair') throw new Error('no stair');
    expect(stairOf(stair)).toMatchObject({ riser: 180, length: 3500 });
    expect(stairOf(stair).treads).toHaveLength(14);
    expect(stairHoles(history.project, above)).toHaveLength(1);
    act({ type: 'element.set', floorId: FLOOR, element: { ...stair, rise: 1350 } });
    expect(stairHoles(history.project, above)).toEqual([]);
    expect(refusal({ type: 'element.set', floorId: FLOOR, element: { ...stair, turn: 'left', after: 13 } })).toMatch(/before and after the landing/);
  });
  it('finds doors that a raised floor stands in front of', () => {
    act(opening(wallAt(2500, 0), 'door', 1000, 900, 2100, 0));
    expect(blockedDoors(floor())).toEqual([]);
    const platform = add(fresh.platform({ kind: 'room', roomId: roomId() }));
    expect(blockedDoors(floor())).toEqual([{ openingId: only().id, elementId: platform.id }]);
  });
  it('are locked, grouped, moved, copied and undone like everything else', () => {
    const column = add(fresh.column(at(1000, 1000)));
    const beam = add(fresh.beam(at(1000, 1000), at(4000, 1000)));
    act({ type: 'group.add', floorId: FLOOR, name: 'Frame', members: [column.id, beam.id] });
    act({ type: 'elements.transform', floorId: FLOOR, ids: [column.id, beam.id], by: at(0, 500), angle: Math.PI / 2, about: at(1000, 1000) });
    expect(floor().elements[column.id]).toMatchObject({ at: at(1000, 1500), rotation: 90 });
    expect(floor().elements[beam.id]).toMatchObject({ from: at(1000, 1500), to: at(1000, 4500) });
    const fragment = copyFragment(floor(), [], [column.id, beam.id]);
    if (!fragment) throw new Error('nothing copied');
    act({ type: 'fragment.add', floorId: FLOOR, fragment, by: at(500, 0) });
    expect(Object.values(floor().groups).map((group) => group.members.length)).toEqual([2, 2]);
    act({ type: 'items.lock', floorId: FLOOR, ids: [column.id], locked: true });
    expect(refusal({ type: 'element.delete', floorId: FLOOR, elementId: column.id })).toMatch(/Column 1 is locked/);
    act({ type: 'element.delete', floorId: FLOOR, elementId: beam.id });
    expect(Object.values(floor().groups)).toHaveLength(1);
    history = undo(history);
    expect(Object.values(floor().groups)).toHaveLength(2);
  });
  it('refuses sizes that make no sense', () => {
    expect(refusal({ type: 'element.add', floorId: FLOOR, element: { ...fresh.platform(area(500, 500, 1000, 1000)), height: 0 } })).toMatch(/above or below/);
    expect(refusal({ type: 'element.add', floorId: FLOOR, element: { ...fresh.beam(at(0, 0), at(0, 5)) } })).toMatch(/at least 10 mm/);
    expect(refusal({ type: 'element.add', floorId: FLOOR, element: { ...fresh.stair(at(0, 0), 2700), width: 0 } })).not.toBeNull();
  });
});

it('upgrades a version 3 project: walls are solid, and doors and windows keep their look', () => {
  act(opening(wallAt(2500, 0), 'door', 1000, 900, 2100, 0));
  act(opening(wallAt(2500, 4000), 'window', 1000, 2500, 1200, 900)); // three panes, because each is at most 1200
  const old = JSON.parse(JSON.stringify(history.project)) as { schemaVersion: number; floors: Record<string, Record<string, Record<string, Record<string, unknown>>>> };
  old.schemaVersion = 3;
  for (const each of Object.values(old.floors)) {
    for (const wall of Object.values(each.walls ?? {})) for (const key of ['construction', 'frame', 'glass', 'dividesRooms']) Reflect.deleteProperty(wall, key);
    for (const one of Object.values(each.openings ?? {})) Reflect.deleteProperty(one, 'spec');
    Reflect.deleteProperty(each, 'elements');
  }
  expect(readProject(old)).toEqual({ status: 'ok', project: history.project });
  expect(Object.values(floor().openings).map((each) => (each.kind === 'window' ? each.spec.across : 0)).sort()).toEqual([0, 3]);
});
