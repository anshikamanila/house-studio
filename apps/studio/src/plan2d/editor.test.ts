import { deriveFloor, type Point } from '@house/geometry';
import { planMove } from '@house/interaction';
import { activeRooms, createProject } from '@house/model';
import { MemoryRepository } from '@house/persistence';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { createStore, type StoreApi } from 'zustand';
import { DEFAULTS, type Preferences } from '../state/preferences.ts';
import { openSession } from '../state/session.ts';
import { dimensionsOf } from './dimensions.ts';
import { BIN, createEditor, handles, type Editor } from './editor.ts';
import { toPlan, toScreen, zoomAt } from './view.ts';

let editor: Editor;
let settings: StoreApi<Preferences>;
let session: ReturnType<typeof openSession>;

beforeEach(() => {
  let n = 0;
  const unique = () => String((n += 1));
  const project = createProject({ name: 'House', now: new Date(0), unique });
  session = openSession(new MemoryRepository(), { project, revision: 0 }, unique);
  settings = createStore<Preferences>(() => DEFAULTS);
  editor = createEditor(session, settings);
  editor.resize({ width: 1000, height: 800 });
});

const floor = () => {
  const found = session.store.getState().history.project.floors[editor.store.getState().floorId];
  if (!found) throw new Error('no floor');
  return found;
};
const at = (x: number, y: number): Point => toScreen(editor.store.getState().view, { x, y });
const move = (x: number, y: number) => { editor.pointerMove(at(x, y)); };
const click = (x: number, y: number) => {
  move(x, y);
  editor.pointerDown(at(x, y));
  editor.pointerUp(at(x, y));
};
const dragFrom = (x1: number, y1: number, x2: number, y2: number) => {
  editor.pointerDown(at(x1, y1));
  move((x1 + x2) / 2, (y1 + y2) / 2);
  move(x2, y2);
};
const areas = () => deriveFloor(floor()).rooms.map((room) => Number((room.netArea / 1e6).toFixed(4)));
const drawR1 = () => {
  editor.setTool('room');
  click(0, 0);
  click(5000, 4000);
  editor.setTool('select');
};

it('AT-140: zooming keeps the point under the pointer still, through any sequence', async () => {
  await fc.assert(
    fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 1000 }), fc.integer({ min: 0, max: 800 }), fc.double({ min: 0.5, max: 2, noNaN: true })), { maxLength: 30 }), (steps) => {
      let view = { scale: 0.1, x: 100, y: 700 };
      for (const [x, y, factor] of steps) {
        const before = toPlan(view, { x, y });
        view = zoomAt(view, { x, y }, factor);
        const after = toScreen(view, before);
        expect(Math.hypot(after.x - x, after.y - y)).toBeLessThan(0.5);
      }
    }),
  );
});

describe('drawing', () => {
  it('chains walls and stops when the loop closes', () => {
    editor.setTool('wall');
    for (const [x, y] of [[0, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 0]] as const) click(x, y);
    expect(areas()).toEqual([18.24]);
    expect(editor.store.getState().draft).toBeNull();
    expect(session.store.getState().history.past).toHaveLength(4);
  });
  it('AT-103: typed clear sizes give exactly R1', () => {
    editor.setTool('room');
    click(0, 0);
    move(3000, 3000);
    editor.setTyped(0, '4800');
    editor.setTyped(1, '3.8 m');
    editor.submitTyped();
    expect(areas()).toEqual([18.24]);
    expect(deriveFloor(floor()).rooms[0]?.centreArea).toBe(20e6);
  });
  it('typed sizes allow for a shared wall of another thickness', () => {
    drawR1();
    const wall = [...deriveFloor(floor()).walls.values()].find((each) => each.start.x === 5000 && each.end.x === 5000);
    editor.run({ type: 'wall.update', floorId: editor.store.getState().floorId, wallId: wall?.id as `wall_${string}`, thickness: 400 });
    editor.setTool('room');
    click(5000, 0);
    move(8000, 3000);
    editor.setTyped(0, '3000');
    editor.setTyped(1, '3000');
    editor.submitTyped();
    expect(areas()).toContain(9);
  });
  it('AT-143: a typed length beats an active snap', () => {
    editor.setTool('wall');
    click(0, 0);
    move(3010, 20);
    expect(editor.store.getState().snapped?.kind).toBe('alignment');
    editor.setTyped(0, '3123.4');
    editor.setTyped(1, '30');
    editor.submitTyped();
    const wall = [...deriveFloor(floor()).walls.values()][0];
    expect(Math.abs((wall?.centreLength ?? 0) - 3123.4)).toBeLessThan(0.01);
    expect(wall?.end.y).toBeCloseTo(1561.7, 2);
  });
  it('draws a room by pressing, dragging and releasing', () => {
    editor.setTool('room');
    editor.pointerDown(at(0, 0));
    move(5000, 4000);
    editor.pointerUp(at(5000, 4000));
    expect(areas()).toEqual([18.24]);
  });
  it('AT-145: Escape abandons drawing and dragging', () => {
    editor.setTool('wall');
    click(0, 0);
    move(3000, 0);
    editor.cancel();
    expect(floor().walls).toEqual({});
    drawR1();
    const before = floor();
    dragFrom(2500, 0, 2500, -1000);
    expect(editor.store.getState().preview).not.toBeNull();
    editor.cancel();
    editor.pointerUp(at(2500, -1000));
    expect(floor()).toBe(before);
  });
});

describe('dragging', () => {
  beforeEach(drawR1);
  it('AT-144: a whole drag is one undo step, and the preview matches the result', () => {
    const before = session.store.getState().history;
    dragFrom(5000, 2000, 6000, 2100);
    const { preview } = editor.store.getState();
    expect(session.store.getState().history).toBe(before);
    editor.pointerUp(at(6000, 2100));
    expect(session.store.getState().history.project).toEqual(preview);
    expect(areas()).toEqual([22.04]);
    session.store.getState().undo();
    expect(areas()).toEqual([18.24]);
  });
  it('a refused drag explains itself and changes nothing', () => {
    const before = floor();
    dragFrom(0, 0, 6000, 2000);
    expect(editor.store.getState()).toMatchObject({ preview: null, dragging: true });
    editor.pointerUp(at(6000, 2000));
    expect(editor.store.getState().notice?.message).toMatch(/cross|angle/);
    expect(floor()).toBe(before);
  });
  it('a click without movement only selects', () => {
    const before = session.store.getState().history;
    click(2500, 0);
    expect(editor.store.getState().selected.map((item) => item.kind)).toEqual(['wall']);
    expect(session.store.getState().history).toBe(before);
  });
  it('keeps a dragged door inside its wall and clear of others', () => {
    editor.setTool('door');
    click(1500, 0);
    editor.setTool('door');
    click(3500, 0);
    expect(Object.values(floor().openings).map((opening) => opening.offset)).toEqual([1100, 3100]);
    dragFrom(3500, 0, 1700, 0);
    editor.pointerUp(at(1700, 0));
    expect(Object.values(floor().openings).map((opening) => opening.offset)).toEqual([1100, 2000]);
  });
});

it('drops the selection when undo removes it', () => {
  drawR1();
  click(2500, 2000);
  expect(editor.store.getState().selected).toEqual([{ kind: 'room', id: [...activeRooms(floor()).keys()][0] }]);
  session.store.getState().undo();
  expect(editor.store.getState().selected).toEqual([]);
});

describe('several floors', () => {
  const shown = () => floor().name;
  const addUpper = (copy: 'outer' | null) => editor.run({
    type: 'floor.add', name: 'Upper', elevation: 3000, copy: copy && { from: editor.store.getState().floorId, what: copy },
  });

  it('AT-205: shows a new floor, and follows undo and redo to the floor they change', () => {
    drawR1();
    addUpper('outer');
    expect(shown()).toBe('Upper');
    expect(areas()).toEqual([18.24]);
    const ground = session.store.getState().history.project.floorOrder[0] ?? 'floor_none';
    dragFrom(5000, 2000, 6000, 2000);
    editor.pointerUp(at(6000, 2000));
    expect(areas()).toEqual([22.04]);
    editor.setFloor(ground);
    expect(areas()).toEqual([18.24]);
    session.store.getState().undo();
    expect(shown()).toBe('Upper');
    session.store.getState().undo();
    expect(shown()).toBe('Ground floor');
    session.store.getState().redo();
    expect(shown()).toBe('Upper');
  });

  it('AT-206: snaps to corners of the floor below only while it is shown', () => {
    settings.setState({ snap: { vertex: true, wall: false, alignment: false, angle: false, grid: false } });
    drawR1();
    const corner = Object.values(floor().vertices).find((vertex) => vertex.x > 1000 && vertex.y > 1000);
    if (!corner) throw new Error('no corner');
    addUpper(null);
    editor.setTool('wall');
    move(corner.x + 40, corner.y + 30);
    expect(editor.store.getState().snapped?.point).toMatchObject({ x: corner.x, y: corner.y });
    settings.setState({ below: false });
    move(corner.x + 41, corner.y + 30);
    expect(editor.store.getState().snapped?.kind).not.toBe('vertex');
  });
});

describe('selecting', () => {
  const kinds = () => editor.store.getState().selected.map((item) => item.kind);
  const shift = { shift: true, alt: false, mod: false };
  const shiftClick = (x: number, y: number) => {
    editor.pointerDown(at(x, y), shift);
    editor.pointerUp(at(x, y), shift);
  };
  beforeEach(() => {
    settings.setState({ dimensions: false });
    drawR1();
  });

  it('AT-310: Shift-click adds and removes, and Escape clears', () => {
    click(2500, 0);
    shiftClick(2500, 4000);
    expect(kinds()).toEqual(['wall', 'wall']);
    shiftClick(2500, 0);
    expect(kinds()).toEqual(['wall']);
    editor.setTool('wall');
    editor.escape();
    expect(editor.store.getState().tool).toBe('select');
    click(2500, 0);
    editor.escape();
    expect(kinds()).toEqual([]);
  });
  it('AT-311: the direction of a box decides what it takes', () => {
    dragFrom(-500, -500, 5500, 1000);
    editor.pointerUp(at(5500, 1000));
    expect(kinds()).toEqual(['wall']);
    dragFrom(5500, 1000, -500, -500);
    editor.pointerUp(at(-500, -500));
    expect(kinds()).toEqual(['wall', 'wall', 'wall']);
  });
  it('D8: dragging over a room floor draws a box and moves nothing', () => {
    const before = floor();
    dragFrom(1000, 1000, 3000, 3000);
    expect(editor.store.getState().box).not.toBeNull();
    editor.pointerUp(at(3000, 3000));
    expect(floor()).toBe(before);
  });
  it('AT-313: clicking again in the same place goes to the next item', () => {
    editor.setTool('window');
    click(2500, 0);
    editor.select();
    click(2500, 0);
    expect(kinds()).toEqual(['opening']);
    click(2500, 0);
    expect(kinds()).toEqual(['wall']);
    click(2500, 0);
    expect(kinds()).toEqual(['opening']);
  });
  it('a double-click opens the details of the item it first chose', () => {
    editor.setTool('window');
    click(2500, 0);
    editor.select();
    click(2500, 0);
    click(2500, 0);
    editor.doubleClick();
    expect(kinds()).toEqual(['opening']);
    expect(editor.store.getState().detail).toBe(1);
  });
  it('AT-314: three pixels is a click', () => {
    const before = floor();
    const { x, y } = at(5000, 2000);
    editor.pointerDown({ x, y });
    editor.pointerMove({ x: x + 3, y });
    editor.pointerUp({ x: x + 3, y });
    expect(kinds()).toEqual(['wall']);
    expect(floor()).toBe(before);
  });
  it('never selects what is hidden or filtered out', () => {
    settings.setState({ select: { ...DEFAULTS.select, walls: false } });
    click(2500, 0);
    expect(kinds()).toEqual([]);
    settings.setState({ select: DEFAULTS.select });
    click(2500, 0);
    settings.setState({ show: { ...DEFAULTS.show, walls: false } });
    editor.dropHidden();
    expect(kinds()).toEqual([]);
  });
});

describe('editing the selection', () => {
  const walls = () => Object.keys(floor().walls).length;
  const selectRoom = () => { editor.select({ kind: 'room', id: [...activeRooms(floor()).keys()][0] ?? 'room_none' }); };
  const alt = { shift: false, alt: true, mod: false };
  beforeEach(() => {
    settings.setState({ dimensions: false });
    drawR1();
  });
  const handle = (which: 'move' | 'turn') => {
    const found = handles(floor(), editor.store.getState().selected, editor.store.getState().view);
    if (!found) throw new Error('no handles');
    return found[which];
  };

  it('AT-321: Alt and the move handle duplicate the room, and select the copy', () => {
    selectRoom();
    const from = handle('move');
    const step = 6000 * editor.store.getState().view.scale;
    editor.pointerDown(from, alt);
    editor.pointerMove({ x: from.x + step, y: from.y }, alt);
    editor.pointerUp({ x: from.x + step, y: from.y }, alt);
    expect(walls()).toBe(8);
    expect(areas()).toEqual([18.24, 18.24]);
    expect(editor.store.getState().selected).toHaveLength(1);
    session.store.getState().undo();
    expect(walls()).toBe(4);
  });
  it('AT-X2: dragging a room and typing its move give the same project', () => {
    selectRoom();
    const from = handle('move');
    const { scale } = editor.store.getState().view;
    editor.pointerDown(from);
    editor.pointerMove({ x: from.x + 700 * scale, y: from.y - 300 * scale });
    editor.pointerUp({ x: from.x + 700 * scale, y: from.y - 300 * scale });
    const dragged = floor().vertices;
    session.store.getState().undo();
    editor.carry(planMove(floor(), editor.store.getState().selected, { x: 700, y: 300 }));
    expect(floor().vertices).toEqual(dragged);
  });
  it('turns in steps of 15 degrees with the turn handle', () => {
    selectRoom();
    const from = handle('turn');
    const centre = at(2500, 2000);
    // A quarter turn to the right takes (dx, dy) on the screen to (-dy, dx).
    const to = { x: centre.x - (from.y - centre.y), y: centre.y + (from.x - centre.x) + 3 };
    editor.pointerDown(from);
    editor.pointerMove(to);
    editor.pointerUp(to);
    expect(areas()).toEqual([18.24]);
    const ys = Object.values(floor().vertices).map((vertex) => vertex.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBe(5000);
  });
  it('nudges by the grid, and by 1 mm or ten steps', () => {
    const { gridSpacing } = session.store.getState().history.project.settings;
    selectRoom();
    const left = () => Math.min(...Object.values(floor().vertices).map((vertex) => vertex.x));
    editor.nudge(1, 0, { shift: false, alt: false, mod: false });
    expect(left()).toBe(gridSpacing);
    editor.nudge(1, 0, alt);
    expect(left()).toBe(gridSpacing + 1);
    editor.nudge(-1, 0, { shift: true, alt: false, mod: false });
    expect(left()).toBe(gridSpacing + 1 - gridSpacing * 10);
  });
  it('AT-330 to 332: the bin deletes only what is dropped on it', () => {
    editor.setTool('window');
    click(2500, 0);
    const near = { x: 1000 - BIN.right - BIN.width - 5, y: 800 - BIN.bottom - 20 };
    const from = at(2500, 0);
    editor.pointerDown(from);
    editor.pointerMove(near);
    editor.pointerUp(near);
    expect(Object.keys(floor().openings)).toHaveLength(1);
    const opening = Object.values(floor().openings)[0];
    const now = at((opening?.offset ?? 0) + 600, 0);
    editor.pointerDown(now);
    editor.pointerMove({ x: 1000 - BIN.right - 5, y: 800 - BIN.bottom - 5 });
    editor.pointerUp({ x: 1000 - BIN.right - 5, y: 800 - BIN.bottom - 5 });
    expect(floor().openings).toEqual({});
    expect(editor.store.getState().message?.text).toBe('Deleted 1 window');
    session.store.getState().undo();
    expect(editor.store.getState().message).toBeNull();
  });
  it('AT-331: asks before deleting a wall that bounds a room', () => {
    click(2500, 0);
    editor.act('delete');
    expect(walls()).toBe(4);
    editor.answer(false);
    expect(walls()).toBe(4);
    editor.act('delete');
    editor.answer(true);
    expect(walls()).toBe(3);
  });
  it('copies to another floor in the same place', () => {
    selectRoom();
    editor.act('copy');
    editor.run({ type: 'floor.add', name: 'Upper', elevation: 3000, copy: null });
    editor.act('paste');
    expect(floor().name).toBe('Upper');
    expect(areas()).toEqual([18.24]);
    expect(Object.values(floor().vertices).map(({ x, y }) => `${x},${y}`).sort()).toEqual(['0,0', '0,4000', '5000,0', '5000,4000']);
  });
  it('AT-305: a number clicked on the plan can be typed over', () => {
    settings.setState({ dimensions: true });
    const { view } = editor.store.getState();
    const label = dimensionsOf(floor(), view, 'mm').find((each) => each.text === '4800');
    if (!label) throw new Error('no label');
    editor.pointerDown(label.at);
    editor.pointerUp(label.at);
    expect(editor.store.getState().dimension?.value).toBe(4800);
    expect(editor.commitDimension('5 m')).toBeNull();
    expect(areas()).toEqual([19]);
  });
  it('Ctrl or Command turns snapping off', () => {
    const mod = { shift: false, alt: false, mod: true };
    editor.pointerDown(at(5000, 2000), mod);
    editor.pointerMove(at(5433, 2000), mod);
    editor.pointerUp(at(5433, 2000), mod);
    expect(Math.max(...Object.values(floor().vertices).map((vertex) => vertex.x))).toBeCloseTo(5433, 0);
  });
  it('measures between two snapped points and changes nothing', () => {
    const before = floor();
    editor.setTool('measure');
    click(0, 0);
    click(5010, 4010);
    expect(editor.store.getState().draft).toEqual({ kind: 'measure', from: { x: 0, y: 0 }, to: { x: 5000, y: 4000 }, done: true });
    expect(floor()).toBe(before);
  });
});

describe('Phase 6 tools', () => {
  const elements = () => Object.values(floor().elements);
  it('AT-603: a partition stands in the room and leaves it whole', () => {
    drawR1();
    editor.setTool('partition');
    click(2500, 0);
    click(2500, 4000);
    expect(areas()).toEqual([17.86]); // 18.24 less 3.8 x 0.1
    session.store.getState().undo();
    expect(areas()).toEqual([18.24]);
  });
  it('draws a platform as a rectangle, by corners and over a whole room', () => {
    drawR1();
    editor.setTool('platform');
    click(1000, 1000);
    click(3000, 2500);
    expect(elements()).toMatchObject([{ kind: 'platform', outline: { kind: 'polygon', points: [{ x: 1000, y: 1000 }, { x: 3000, y: 1000 }, { x: 3000, y: 2500 }, { x: 1000, y: 2500 }] } }]);
    session.store.getState().undo();
    editor.setTool('platform');
    editor.setOptions({ platform: 'corners' });
    for (const [x, y] of [[1000, 1000], [3000, 1000], [2000, 3000], [1000, 1000]] as const) click(x, y);
    expect(elements()).toMatchObject([{ outline: { kind: 'polygon', points: { length: 3 } } }]);
    session.store.getState().undo();
    editor.setTool('ceiling');
    click(2500, 1000);
    expect(elements()).toMatchObject([{ kind: 'ceiling', outline: { kind: 'room' } }]);
  });
  it('places a door of the chosen type', () => {
    drawR1();
    editor.setTool('door');
    editor.setOptions({ door: 'pocket' });
    click(2500, 0);
    expect(Object.values(floor().openings)).toMatchObject([{ kind: 'door', width: 800, spec: { type: 'pocket' } }]);
  });
  it('gives stairs the rise to the floor above', () => {
    drawR1();
    expect(session.store.getState().run({ type: 'floor.add', name: 'First floor', elevation: 3000, copy: null })).toBeNull();
    editor.setFloor(session.store.getState().history.project.floorOrder[0] ?? editor.store.getState().floorId);
    editor.setTool('stair');
    click(1000, 2000);
    expect(elements()).toMatchObject([{ kind: 'stair', rise: 3000, risers: 17 }]); // 3000 / 175 = 17.1
  });
});
