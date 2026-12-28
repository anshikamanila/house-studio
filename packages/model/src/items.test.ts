import { beforeEach, describe, expect, it } from 'vitest';
import {
  createProject, findViolations, fresh, itemBase, itemFrame, readProject, redo, run, startHistory, undo,
  type Command, type ElementId, type FloorId, type History, type Item, type ItemSpec, type NewElement, type Place, type WallId,
} from './index.ts';

const FLOOR: FloorId = 'floor_1';
const at = (x: number, y: number) => ({ x, y });
let history: History;
let n: number;
const attempt = (command: Command) => run(history, command, () => String((n += 1)));
const act = (command: Command) => {
  const result = attempt(command);
  if (!result.ok) throw new Error(result.error.message);
  history = result.history;
  expect(findViolations(history.project)).toEqual([]);
};
const refused = (command: Command) => {
  const result = attempt(command);
  if (result.ok) throw new Error('it was accepted');
  return result.error;
};
const floor = () => {
  const found = history.project.floors[FLOOR];
  if (!found) throw new Error('no floor');
  return found;
};
const items = () => Object.values(floor().elements).filter((element): element is Item => element.kind === 'item');
const item = (index = 0) => {
  const found = items()[index];
  if (!found) throw new Error('no item');
  return found;
};
const frame = (index = 0) => {
  const found = itemFrame(floor(), item(index));
  if (!found) throw new Error('no place');
  return found;
};
/** The wall whose middle is nearest to a point. */
const wallAt = (x: number, y: number) => {
  const all = Object.values(floor().walls).map((wall) => {
    const [a, b] = [floor().vertices[wall.startId], floor().vertices[wall.endId]];
    return { wall, far: a && b ? Math.hypot((a.x + b.x) / 2 - x, (a.y + b.y) / 2 - y) : Infinity };
  }).sort((p, q) => p.far - q.far);
  if (!all[0]) throw new Error('no wall');
  return all[0].wall;
};
const TABLE: ItemSpec = { form: 'table', shape: 'rectangle', thickness: 30, legs: 'four' };
const make = (place: Place, size = { width: 1000, depth: 500, height: 700 }, spec: ItemSpec = TABLE): NewElement => ({ kind: 'item', place, size, spec, rests: false, finishes: {} });
const add = (place: Place, size?: Item['size'], spec?: ItemSpec) => { act({ type: 'element.add', floorId: FLOOR, element: make(place, size, spec), name: 'Thing' }); };
const onWall = (wallId: WallId, along: number, height = 1500, side: 'left' | 'right' = 'left'): Place => ({ on: 'wall', wallId, side, along, height, gap: 0 });

beforeEach(() => {
  n = 0;
  history = startHistory(createProject({ name: 'House', now: new Date(0), unique: () => String((n += 1)) }));
  n = 0;
  history = startHistory(createProject({ name: 'House', now: new Date(0), unique: () => String((n += 1)) }));
  const corners = [at(0, 0), at(8000, 0), at(8000, 6000), at(0, 6000)];
  // Anticlockwise, so the room is on the left of every wall.
  act({ type: 'walls.add', floorId: floorId(), thickness: 200, height: 2700, segments: corners.map((from, i) => ({ from, to: corners[(i + 1) % 4] ?? from })) });
});
const floorId = () => history.project.floorOrder[0] ?? FLOOR;

describe('an item on a wall', () => {
  it('has its back on the face, and faces the room', () => {
    add(onWall(wallAt(4000, 0).id, 3000));
    // The face is 100 above the centreline, and half the depth is 250.
    expect(frame().at.x).toBeCloseTo(3000, 6);
    expect(frame().at.y).toBeCloseTo(350, 6);
    // Its front looks up the plan, which is half a turn from looking down it.
    expect(Math.abs(Math.cos(frame().angle) + 1)).toBeLessThan(1e-9);
    expect(itemBase(floor(), item())).toBe(1500);
  });
  it('goes with the wall when that moves, and leaves with it', () => {
    const wall = wallAt(4000, 0);
    add(onWall(wall.id, 3000));
    act({ type: 'wall.move', floorId: FLOOR, wallId: wall.id, sideways: 500 });
    expect(frame().at.y).toBeCloseTo(850, 6);
    act({ type: 'wall.delete', floorId: FLOOR, wallId: wall.id });
    expect(items()).toEqual([]);
    history = undo(history);
    expect(items()).toHaveLength(1);
  });
  it('stays where it is when a new wall divides its wall', () => {
    add(onWall(wallAt(4000, 0).id, 6000));
    act({ type: 'walls.add', floorId: FLOOR, thickness: 100, height: 2700, segments: [{ from: at(4000, 0), to: at(4000, 6000) }] });
    expect(frame().at.x).toBeCloseTo(6000, 6);
    expect(frame().at.y).toBeCloseTo(350, 6);
    const { place } = item();
    expect(place.on === 'wall' && place.along).toBeCloseTo(2000, 6);
  });
});

describe('an item on another', () => {
  const lamp = (hostId: ElementId): Place => ({ on: 'item', hostId, x: 200, y: 0, height: 0, rotation: 0 });
  beforeEach(() => {
    add({ on: 'floor', at: at(3000, 3000), rotation: 90, height: 0 });
    add(lamp(item().id), { width: 200, depth: 200, height: 400 });
  });
  const second = () => items().findIndex((each) => each.place.on === 'item');
  it('stands on top of it, in its directions', () => {
    // 200 to the right of something turned a quarter to the left is 200 up the plan.
    expect(frame(second()).at.x).toBeCloseTo(3000, 6);
    expect(frame(second()).at.y).toBeCloseTo(3200, 6);
    expect(itemBase(floor(), item(second()))).toBe(700);
  });
  it('moves once when both are moved, and is deleted with it', () => {
    act({ type: 'elements.transform', floorId: FLOOR, ids: items().map(({ id }) => id), by: at(1000, 0), angle: 0, about: at(0, 0) });
    expect(frame(second()).at.x).toBeCloseTo(4000, 6);
    expect(frame(second()).at.y).toBeCloseTo(3200, 6);
    const host = items().find((each) => each.place.on === 'floor');
    act({ type: 'element.delete', floorId: FLOOR, elementId: host?.id ?? 'element_none' });
    expect(items()).toEqual([]);
  });
});

it('stands on a platform, hangs from the lowest ceiling, and goes below the floor', () => {
  act({ type: 'element.add', floorId: FLOOR, element: { kind: 'platform', outline: { kind: 'polygon', points: [at(500, 500), at(3500, 500), at(3500, 3500), at(500, 3500)] }, height: 450, steps: null, finish: null } });
  act({ type: 'element.add', floorId: FLOOR, element: { kind: 'ceiling', outline: { kind: 'polygon', points: [at(4000, 500), at(7000, 500), at(7000, 3500), at(4000, 3500)] }, drop: 300, thickness: 12, finish: null } });
  add({ on: 'floor', at: at(2000, 2000), rotation: 0, height: 0 });
  add({ on: 'ceiling', at: at(5000, 2000), rotation: 0, drop: 0 }, { width: 600, depth: 600, height: 20 });
  add({ on: 'floor', at: at(6000, 5000), rotation: 0, height: -300 }, { width: 600, depth: 600, height: 300 });
  expect(items().map((each) => itemBase(floor(), each)).sort((a, b) => a - b)).toEqual([-300, 450, 2380]); // 2700 - 300 - 20
});

describe('what is refused', () => {
  it('a cabinet whose parts do not fit, with the length that is too much', () => {
    const open = { kind: 'bay' as const, fill: 'open' as const, shelves: 0, drawers: [null], door: 'none' as const };
    const spec: ItemSpec = {
      form: 'storage', board: 18, back: true, base: { height: 0, legs: false }, top: null, front: 'flat', gap: 3, handle: 'bar', lock: false,
      inside: { kind: 'split', way: 'columns', parts: [{ size: 500, section: open }, { size: 400, section: open }] },
    };
    const error = refused({ type: 'element.add', floorId: FLOOR, element: make({ on: 'floor', at: at(3000, 3000), rotation: 0, height: 0 }, { width: 900, depth: 500, height: 720 }, spec) });
    expect(error.message).toMatch(/54/);
  });
  it('an item on something that is not there, or on itself', () => {
    refused({ type: 'element.add', floorId: FLOOR, element: make(onWall('wall_none', 0)) });
    add({ on: 'floor', at: at(3000, 3000), rotation: 0, height: 0 });
    const own = item();
    refused({ type: 'element.set', floorId: FLOOR, element: { ...own, place: { on: 'item', hostId: own.id, x: 0, y: 0, height: 0, rotation: 0 } } });
  });
  it('an imported model that the project does not have', () => {
    refused({ type: 'element.add', floorId: FLOOR, element: make({ on: 'floor', at: at(3000, 3000), rotation: 0, height: 0 }, undefined, { form: 'model', modelId: 'model_none' }) });
  });
});

it('keeps a model only while something uses it', () => {
  const model = { id: 'model_a' as const, name: 'Cube', assetId: 'asset_a' as const, size: { width: 1000, depth: 1000, height: 1000 }, outline: [{ x: -0.5, y: -0.5 }, { x: 0.5, y: -0.5 }, { x: 0.5, y: 0.5 }], parts: [{ name: 'Cube', colour: '#cccccc' }] };
  const asset = { id: 'asset_a' as const, fileName: 'cube.glb', mimeType: 'model/gltf-binary' as const, triangles: 12, byteSize: 900 };
  act({ type: 'batch', commands: [{ type: 'model.set', model, asset }, { type: 'element.add', floorId: FLOOR, element: make({ on: 'floor', at: at(3000, 3000), rotation: 0, height: 0 }, model.size, { form: 'model', modelId: model.id }) }] });
  expect(Object.keys(history.project.assets)).toEqual(['asset_a']);
  act({ type: 'element.delete', floorId: FLOOR, elementId: item().id });
  expect([history.project.models, history.project.assets]).toEqual([{}, {}]);
  history = redo(undo(history));
  expect(history.project.models).toEqual({});
});

it('copies of items get names of their own, and take what stands on them along', () => {
  add({ on: 'floor', at: at(2000, 3000), rotation: 0, height: 0 });
  add({ on: 'item', hostId: item().id, x: 0, y: 0, height: 0, rotation: 0 }, { width: 200, depth: 200, height: 400 });
  act({ type: 'floor.add', name: 'Upstairs', elevation: 3000, copy: { from: FLOOR, what: 'all' } });
  const above = history.project.floors[history.project.floorOrder[1] ?? FLOOR];
  const copies = Object.values(above?.elements ?? {}).filter((each): each is Item => each.kind === 'item');
  expect(copies).toHaveLength(2);
  expect(new Set(copies.map(({ name }) => name)).size).toBe(2);
  const host = copies.find((each) => each.place.on === 'floor');
  expect(copies.find((each) => each.place.on === 'item')?.place).toMatchObject({ hostId: host?.id });
});

it('upgrades a version 4 project: a walking width is set and there are no models', () => {
  const without = (record: object, key: string) => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
  const { project } = history;
  const result = readProject({ ...without(project, 'models'), settings: without(project.settings, 'walkway'), schemaVersion: 4 });
  if (result.status !== 'ok') throw new Error(JSON.stringify(result));
  expect(result.project).toEqual(history.project);
});

describe('items on beams', () => {
  const beamId = (): ElementId => Object.values(floor().elements).find(({ kind }) => kind === 'beam')?.id ?? 'element_none';
  const VENT = { width: 600, depth: 30, height: 150 };
  // 200 wide and 300 deep against a ceiling at 2700, so its lower edge is at 2400.
  beforeEach(() => { act({ type: 'element.add', floorId: FLOOR, element: fresh.beam(at(1000, 3000), at(6000, 3000)) }); });

  it('stands against either side with its front to the room, or underneath', () => {
    add({ on: 'beam', beamId: beamId(), side: 'left', along: 2000, height: 75 }, VENT);
    expect(frame().at).toEqual(at(3000, 3115)); // 100 to the side of the beam and half of 30
    expect(Math.cos(frame().angle)).toBeCloseTo(-1, 9);
    expect(itemBase(floor(), item())).toBe(2475);
    add({ on: 'beam', beamId: beamId(), side: 'right', along: 2000, height: 75 }, VENT);
    expect(frame(1).at).toEqual(at(3000, 2885));
    expect(Math.cos(frame(1).angle)).toBeCloseTo(1, 9);
    add({ on: 'beam', beamId: beamId(), side: 'under', along: 500, height: 0 }, { width: 600, depth: 150, height: 20 });
    expect(frame(2).at).toEqual(at(1500, 3000));
    expect(itemBase(floor(), item(2))).toBe(2380);
  });
  it('moves with its beam once, also when both are chosen, and goes when the beam is deleted', () => {
    add({ on: 'beam', beamId: beamId(), side: 'left', along: 2000, height: 75 }, VENT);
    const { place, id } = item();
    act({ type: 'elements.transform', floorId: FLOOR, ids: [beamId(), id], by: at(500, 200), angle: 0, about: at(0, 0) });
    expect(item().place).toEqual(place);
    expect(frame().at).toEqual(at(3500, 3315));
    act({ type: 'element.delete', floorId: FLOOR, elementId: beamId() });
    expect(items()).toEqual([]);
    history = undo(history);
    expect(items()).toHaveLength(1);
  });
  it('slides along on its own, and keeps to the beam', () => {
    add({ on: 'beam', beamId: beamId(), side: 'left', along: 2000, height: 75 }, VENT);
    act({ type: 'elements.transform', floorId: FLOOR, ids: [item().id], by: at(300, 900), angle: 0, about: at(0, 0) });
    expect(item().place).toMatchObject({ along: 2300 });
    act({ type: 'elements.transform', floorId: FLOOR, ids: [item().id], by: at(90_000, 0), angle: 0, about: at(0, 0) });
    expect(item().place).toMatchObject({ along: 5000 });
    expect(refused({ type: 'element.set', floorId: FLOOR, element: { ...item(), place: { on: 'beam', beamId: beamId(), side: 'left', along: 5001, height: 0 } } }).message).toMatch(/would not fit on Beam/);
  });
  it('is refused on something that is not a beam', () => {
    add({ on: 'floor', at: at(2000, 1000), rotation: 0, height: 0 });
    refused({ type: 'element.add', floorId: FLOOR, element: make({ on: 'beam', beamId: item().id, side: 'left', along: 0, height: 0 }), name: 'Vent' });
  });
  it('is on the beam of the new floor when a floor is copied', () => {
    add({ on: 'beam', beamId: beamId(), side: 'left', along: 2000, height: 75 }, VENT);
    act({ type: 'floor.add', name: 'Upstairs', elevation: 3000, copy: { from: FLOOR, what: 'all' } });
    const above = Object.values(history.project.floors[history.project.floorOrder[1] ?? FLOOR]?.elements ?? {});
    const copy = above.find((each) => each.kind === 'item');
    expect(copy?.place).toMatchObject({ on: 'beam', beamId: above.find(({ kind }) => kind === 'beam')?.id });
  });
});

it('upgrades a version 5 project without changing anything in it', () => {
  add({ on: 'ceiling', at: at(2000, 2000), rotation: 0, drop: 0 });
  const result = readProject({ ...history.project, schemaVersion: 5 });
  expect(result).toMatchObject({ status: 'ok', project: history.project });
});
