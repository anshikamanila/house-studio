import { CUTOUT, createProject, findViolations, fresh, readProject, redo, run, startHistory, undo, type Command, type FloorId, type History, type NewElement, type Place, type WallId } from '@house/model';
import { boundsOf } from '@house/geometry';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  actionsFor, allItems, copyItems, cornersOf, isLocked, itemsAt, itemsInBox, outlineOf, planCorner, planDelete, planDuplicateBeside, planMove, planPaste, planTurn, withGroups,
  type Plan, type Selection, type SelectionFilter,
} from './index.ts';

/** The checklist in docs/ROADMAP.md, "Rule for every new element type". Every type goes through all of it. */
const FLOOR: FloorId = 'floor_1';
const ALL: SelectionFilter = { walls: true, doors: true, windows: true, cutouts: true, elements: true, ceilings: true, furniture: true, services: true, rooms: true, image: true };
const at = (x: number, y: number) => ({ x, y });
const area = { kind: 'polygon' as const, points: [at(1000, 1000), at(2000, 1000), at(2000, 1800), at(1000, 1800)] };

const element = (made: NewElement): Command => ({ type: 'element.add', floorId: FLOOR, element: made });
const thing = (place: Place, height = 700): Command => element({ kind: 'item', place, size: { width: 800, depth: 400, height }, spec: { form: 'table', shape: 'rectangle', thickness: 28, legs: 'four' }, rests: false, finishes: {} });
const TYPES: [string, (wallId: WallId) => Command][] = [
  ['platform', () => element(fresh.platform(area))],
  ['false ceiling', () => element(fresh.ceiling(area))],
  ['column', () => element(fresh.column(at(1500, 1500)))],
  ['beam', () => element(fresh.beam(at(1000, 1500), at(2000, 1500)))],
  ['stairs', () => element({ ...fresh.stair(at(1000, 1500), 700), risers: 4 })],
  ['furniture', () => thing({ on: 'floor', at: at(1500, 1500), rotation: 0, height: 0 })],
  ['ceiling item', () => thing({ on: 'ceiling', at: at(1500, 1500), rotation: 0, drop: 0 }, 20)],
  ['cut-out', (wallId) => ({ type: 'opening.add', floorId: FLOOR, wallId, kind: 'cutout', offset: 1000, width: 600, height: 400, sill: 1000, spec: CUTOUT })],
];

let history: History;
let n: number;
const unique = () => String((n += 1));
const act = (command: Command) => {
  const result = run(history, command, unique);
  if (!result.ok) throw new Error(result.error.message);
  history = result.history;
  expect(findViolations(history.project)).toEqual([]);
};
const carry = (plan: Plan) => {
  if (!plan.ok) throw new Error(plan.message);
  act({ type: 'batch', commands: plan.commands });
};
const floor = () => {
  const found = history.project.floors[FLOOR];
  if (!found) throw new Error('no floor');
  return found;
};
const items = () => allItems(floor(), { ...ALL, walls: false });
const left = (item: Selection) => boundsOf([...outlineOf(floor(), item)])?.minX ?? NaN;

beforeEach(() => {
  n = 0;
  history = startHistory(createProject({ name: 'House', now: new Date(0), unique }));
  const corners = [at(0, 0), at(8000, 0), at(8000, 6000), at(0, 6000)];
  act({ type: 'walls.add', floorId: FLOOR, thickness: 200, height: 2700, segments: corners.map((from, i) => ({ from, to: corners[(i + 1) % 4] ?? from })) });
});

describe.each(TYPES)('every element type: %s', (_name, make) => {
  let item: Selection;
  beforeEach(() => {
    const [host] = Object.values(floor().walls);
    act(make(host?.id ?? 'wall_none'));
    const [made] = items();
    if (!made) throw new Error('nothing was added');
    item = made;
  });
  const middle = () => {
    const box = boundsOf([...outlineOf(floor(), item)]);
    return box ? at((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2) : at(0, 0);
  };

  it('is found by a click, a box and Select all, and can be filtered out', () => {
    expect(itemsAt(floor(), middle(), 10, ALL)[0]).toEqual(item);
    expect(itemsInBox(floor(), { minX: 500, minY: -500, maxX: 3000, maxY: 2500 }, 'inside', ALL)).toEqual([item]);
    expect(itemsAt(floor(), middle(), 10, { ...ALL, elements: false, ceilings: false, furniture: false, services: false, cutouts: false })).not.toContainEqual(item);
  });
  it('moves by a typed distance, and undo and redo are exact', () => {
    const before = history.project;
    const from = left(item);
    carry(planMove(floor(), [item], at(300, 0)));
    expect(left(item) - from).toBeCloseTo(300, 6);
    const after = history.project;
    history = undo(history);
    expect(history.project).toEqual(before);
    history = redo(history);
    expect(history.project).toEqual(after);
  });
  it('is duplicated, copied and pasted with its own ID', () => {
    carry(planDuplicateBeside(floor(), [item], 'mm'));
    expect(items()).toHaveLength(2);
    const clip = copyItems(floor(), [item]);
    if (!clip) throw new Error('nothing copied');
    const wallId = item.kind === 'opening' ? floor().openings[item.id]?.wallId ?? null : null;
    carry(planPaste(floor(), clip, { at: item.kind === 'opening' ? at(5000, 0) : at(5500, 4500), wallId }, 'mm'));
    expect(new Set(items().map((each) => ('id' in each ? each.id : ''))).size).toBe(3);
  });
  it('is locked, grouped and deleted through the shared actions', () => {
    const [wall] = allItems(floor(), { ...ALL, elements: false, ceilings: false, furniture: false, services: false, cutouts: false });
    if (!wall || !('id' in item) || !('id' in wall)) throw new Error('no wall');
    const ids = actionsFor({ floor: floor(), selected: [item], canPaste: false }).map((action) => action.id);
    for (const id of ['edit', 'duplicate', 'cut', 'copy', 'lock', 'delete']) expect(ids).toContain(id);
    act({ type: 'group.add', floorId: FLOOR, name: 'Both', members: [item.id, wall.id] as never });
    expect(withGroups(floor(), [item])).toHaveLength(2);
    act({ type: 'items.lock', floorId: FLOOR, ids: [item.id] as never, locked: true });
    expect(isLocked(floor(), item)).toBe(true);
    const move = planMove(floor(), [item], at(100, 0));
    expect(move.ok && run(history, { type: 'batch', commands: move.commands }, unique).ok).toBe(false);
    act({ type: 'items.lock', floorId: FLOOR, ids: [item.id] as never, locked: false });
    const deletion = planDelete(floor(), [item]);
    if (!('commands' in deletion)) throw new Error(deletion.message);
    act({ type: 'batch', commands: deletion.commands });
    expect(items()).toEqual([]);
    expect(floor().groups).toEqual({});
  });
  it('is saved, reloaded, and copied to another floor', () => {
    expect(readProject(JSON.parse(JSON.stringify(history.project)))).toEqual({ status: 'ok', project: history.project });
    act({ type: 'floor.add', name: 'First floor', elevation: 3000, copy: { from: FLOOR, what: 'all' } });
    const above = history.project.floors[history.project.floorOrder[1] ?? FLOOR];
    expect(above && allItems(above, { ...ALL, walls: false })).toHaveLength(1);
  });
});

describe('elements', () => {
  const only = () => {
    const [found] = Object.values(floor().elements);
    if (!found) throw new Error('no element');
    return found;
  };
  it('a dragged corner keeps a rectangle rectangular', () => {
    act(element(fresh.platform(area)));
    carry(planCorner(floor(), only().id, 2, at(2500, 2000)));
    expect(cornersOf(only())).toEqual([at(1000, 1000), at(2500, 1000), at(2500, 2000), at(1000, 2000)]);
  });
  it('turn around their own middle', () => {
    act(element(fresh.beam(at(1000, 1500), at(2000, 1500))));
    carry(planTurn(floor(), [{ kind: 'element', id: only().id }], Math.PI / 2));
    expect(cornersOf(only())).toEqual([at(1500, 1000), at(1500, 2000)]);
  });
  it('go with their room, and one that covers a room comes after it when clicked', () => {
    const [room] = allItems(floor(), { ...ALL, walls: false, doors: false, windows: false, cutouts: false, elements: false, ceilings: false, furniture: false, services: false });
    if (room?.kind !== 'room') throw new Error('no room');
    act(element(fresh.ceiling({ kind: 'room', roomId: room.id })));
    act(element(fresh.column(at(1500, 1500))));
    expect(itemsAt(floor(), at(5000, 4000), 10, ALL).map((each) => each.kind)).toEqual(['room', 'element']);
    carry(planMove(floor(), [room], at(0, 1000)));
    expect(Object.values(floor().elements).find((each) => each.kind === 'column')).toMatchObject({ at: at(1500, 2500) });
    const ceiling = Object.values(floor().elements).find((each) => each.kind === 'ceiling');
    expect(planMove(floor(), [{ kind: 'element', id: ceiling?.id ?? 'element_none' }], at(0, 100))).toMatchObject({ ok: false });
    const deletion = planDelete(floor(), [room]);
    expect('summary' in deletion && deletion.summary).toBe('Deleted 4 walls, 1 false ceiling and 1 column');
    if ('commands' in deletion) act({ type: 'batch', commands: deletion.commands });
    expect(floor().elements).toEqual({});
  });
});
