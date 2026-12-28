import { deriveFloor, type Point } from '@house/geometry';
import { activeRooms, createProject } from '@house/model';
import { MemoryRepository } from '@house/persistence';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { createStore, type StoreApi } from 'zustand';
import type { Preferences } from '../state/preferences.ts';
import { openSession } from '../state/session.ts';
import { createEditor, type Editor } from './editor.ts';
import { toPlan, toScreen, zoomAt } from './view.ts';

let editor: Editor;
let settings: StoreApi<Preferences>;
let session: ReturnType<typeof openSession>;

beforeEach(() => {
  let n = 0;
  const unique = () => String((n += 1));
  const project = createProject({ name: 'House', now: new Date(0), unique });
  session = openSession(new MemoryRepository(), { project, revision: 0 }, unique);
  settings = createStore<Preferences>(() => ({ grid: true, dimensions: true, below: true, snap: { vertex: true, wall: true, alignment: true, angle: true, grid: true } }));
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
    expect(editor.store.getState().selection?.kind).toBe('wall');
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
  expect(editor.store.getState().selection).toEqual({ kind: 'room', id: [...activeRooms(floor()).keys()][0] });
  session.store.getState().undo();
  expect(editor.store.getState().selection).toBeNull();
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
