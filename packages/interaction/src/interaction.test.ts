import { besideRun, deriveFloor, wallRun } from '@house/geometry';
import { createProject, run, startHistory, type Command, type FloorId, type History, type OpeningId, type RoomId, type WallId } from '@house/model';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ACTIONS, actionForKey, actionsFor, allItems, checkLegs, clearanceOnWall, copyItems, facingWalls, itemsAt, itemsInBox, nextUnder, outlineWalls, planAlign, planDelete,
  planDistribute, planDrag, planDuplicate, planDuplicateBeside, planMove, planPaste, planSlide, planTurn, rectangleWalls, references, roomSize, toggle, withGroups,
  type Plan, type Selection, type SelectionFilter,
} from './index.ts';

const FLOOR: FloorId = 'floor_1';
const ALL: SelectionFilter = { walls: true, doors: true, windows: true, cutouts: true, elements: true, ceilings: true, furniture: true, services: true, rooms: true, image: true };
let history: History;
let n: number;
const unique = () => String((n += 1));

const act = (command: Command) => {
  const result = run(history, command, unique);
  if (!result.ok) throw new Error(result.error.message);
  history = result.history;
};
const carry = (plan: Plan) => {
  if (!plan.ok) throw new Error(plan.message);
  act({ type: 'batch', commands: plan.commands });
};
const why = (plan: Plan) => (plan.ok ? null : plan.message);
/** The ID of an item of one kind. */
const idOf = (item: Selection): string => ('id' in item ? item.id : '');
const floor = () => {
  const found = history.project.floors[FLOOR];
  if (!found) throw new Error('no floor');
  return found;
};
const draw = (thickness: number, ...points: [number, number][]) => {
  act({ type: 'walls.add', floorId: FLOOR, thickness, height: 2700, segments: points.slice(1).map(([x, y], i) => ({ from: { x: points[i]?.[0] ?? 0, y: points[i]?.[1] ?? 0 }, to: { x, y } })) });
};
const drawR1 = () => { draw(200, [0, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 0]); };
const wallAt = (x: number, y: number): WallId => {
  const found = [...deriveFloor(floor()).walls.values()].find((wall) => (wall.start.x + wall.end.x) / 2 === x && (wall.start.y + wall.end.y) / 2 === y);
  if (!found) throw new Error(`no wall at ${x}, ${y}`);
  return found.id as WallId;
};
const wall = (x: number, y: number): Selection => ({ kind: 'wall', id: wallAt(x, y) });
const add = (wallId: WallId, kind: 'door' | 'window', offset: number, width: number): Selection => {
  act({ type: 'opening.add', floorId: FLOOR, wallId, kind, offset, width, height: 1200, sill: kind === 'door' ? 0 : 900 });
  return { kind: 'opening', id: Object.keys(floor().openings).at(-1) as OpeningId };
};
const theRoom = (): Selection => {
  const [room] = allItems(floor(), { ...ALL, walls: false, doors: false, windows: false, cutouts: false, elements: false, ceilings: false, furniture: false, services: false });
  if (!room) throw new Error('no room');
  return room;
};
const offsets = () => Object.values(floor().openings).map((opening) => opening.offset);
const areas = () => deriveFloor(floor()).rooms.map((room) => Number((room.netArea / 1e6).toFixed(4))).sort((a, b) => a - b);

beforeEach(() => {
  n = 0;
  history = startHistory(createProject({ name: 'House', now: new Date(0), unique }));
  drawR1();
});

describe('choosing items', () => {
  it('AT-311: a box takes what is fully inside, or everything it touches', () => {
    const window = add(wallAt(2500, 0), 'window', 1000, 1200);
    const box = { minX: -200, minY: -200, maxX: 3000, maxY: 1000 };
    expect(itemsInBox(floor(), box, 'inside', ALL)).toEqual([window]);
    expect(itemsInBox(floor(), box, 'touching', ALL)).toEqual(expect.arrayContaining([wall(2500, 0), wall(0, 2000), window]));
    expect(itemsInBox(floor(), box, 'touching', ALL)).toHaveLength(3);
  });
  it('AT-312: select all follows the filter', () => {
    const window = add(wallAt(2500, 0), 'window', 1000, 1200);
    add(wallAt(2500, 0), 'door', 3000, 900);
    expect(allItems(floor(), { ...ALL, walls: false, doors: false, rooms: false })).toEqual([window]);
    expect(allItems(floor(), ALL)).toHaveLength(6);
  });
  it('AT-313: goes through everything under a point, then starts again', () => {
    const window = add(wallAt(2500, 0), 'window', 1000, 1200);
    const items = itemsAt(floor(), { x: 1600, y: 0 }, 50, ALL);
    expect(items).toEqual([window, wall(2500, 0)]);
    expect(nextUnder(items, null)).toEqual(window);
    expect(nextUnder(items, window)).toEqual(wall(2500, 0));
    expect(nextUnder(items, wall(2500, 0))).toEqual(window);
  });
  it('AT-310: adds and removes, with whole groups', () => {
    const [a, b, c] = [wall(2500, 0), wall(2500, 4000), wall(5000, 2000)];
    act({ type: 'group.add', floorId: FLOOR, name: 'Sides', members: [wallAt(2500, 0), wallAt(2500, 4000)] });
    expect(withGroups(floor(), [a])).toEqual([a, b]);
    expect(toggle(floor(), [c], a)).toEqual([c, a, b]);
    expect(toggle(floor(), [c, a, b], b)).toEqual([c]);
  });
});

describe('moving, turning and copying', () => {
  it('AT-X2: moves a joined wall sideways, the same as the wall command', () => {
    const plan = planMove(floor(), [wall(5000, 2000)], { x: 1000, y: 0 });
    // The right-hand wall runs upwards, so moving it to the right is negative.
    expect(plan).toEqual({ ok: true, commands: [{ type: 'wall.move', floorId: FLOOR, wallId: wallAt(5000, 2000), sideways: -1000 }] });
    expect(why(planMove(floor(), [wall(5000, 2000)], { x: 0, y: 100 }))).toMatch(/only moves sideways/);
  });
  it('AT-323: moves a group with its relative positions', () => {
    act({ type: 'group.add', floorId: FLOOR, name: 'All', members: Object.keys(floor().walls) as WallId[] });
    const before = Object.values(floor().vertices);
    carry(planMove(floor(), withGroups(floor(), [wall(2500, 0)]), { x: 1234, y: -567 }));
    expect(Object.values(floor().vertices)).toEqual(before.map((each) => ({ ...each, x: each.x + 1234, y: each.y - 567 })));
  });
  it('turns a room about its middle, and refuses a door on its own', () => {
    const door = add(wallAt(2500, 0), 'door', 1000, 900);
    carry(planTurn(floor(), [theRoom()], Math.PI / 2));
    expect(areas()).toEqual([18.24]);
    expect(why(planTurn(floor(), [door], 1))).toMatch(/turn with their wall/);
  });
  it('AT-321: duplicates a room', () => {
    carry(planDuplicate(floor(), [theRoom()], { x: 6000, y: 0 }));
    expect(areas()).toEqual([18.24, 18.24]);
    expect(Object.keys(floor().walls)).toHaveLength(8);
  });
  it('puts a duplicate window in the next free space', () => {
    const window = add(wallAt(2500, 0), 'window', 1000, 1200);
    carry(planDuplicateBeside(floor(), [window], 'mm'));
    expect(offsets()).toEqual([1000, 2300]);
  });
  it('AT-333: refuses to paste a door on a wall that is too short', () => {
    draw(100, [0, 6000], [700, 6000]);
    const door = add(wallAt(2500, 0), 'door', 1000, 900);
    const clip = copyItems(floor(), [door]);
    if (!clip) throw new Error('nothing copied');
    // A free wall can be used from end to end.
    expect(why(planPaste(floor(), clip, { at: null, wallId: wallAt(350, 6000) }, 'mm'))).toMatch(/900 mm wide.*700 mm of usable length/);
    carry(planPaste(floor(), clip, { at: null, wallId: wallAt(2500, 4000) }, 'mm'));
    expect(offsets()).toEqual([1000, 1000]);
  });
});

describe('deleting', () => {
  const planned = (...items: Selection[]) => {
    const deletion = planDelete(floor(), items);
    if (!('commands' in deletion)) throw new Error(deletion.message);
    return deletion;
  };
  it('AT-331: asks only for a large change', () => {
    const window = add(wallAt(2500, 0), 'window', 1000, 1200);
    draw(100, [7000, 0], [9000, 0]);
    expect(planned(window)).toMatchObject({ question: null, summary: 'Deleted 1 window' });
    expect(planned(wall(8000, 0)).question).toBeNull();
    expect(planned(wall(2500, 4000)).question?.detail).toMatch(/Room 1 will no longer be enclosed/);
    const many = Array.from({ length: 11 }, (_, i): Selection => {
      draw(100, [0, 6000 + i * 1000], [2000, 6000 + i * 1000]);
      return wall(1000, 6000 + i * 1000);
    });
    expect(planned(...many.slice(0, 10)).question).toBeNull();
    expect(planned(...many).question?.title).toBe('Delete 11 walls?');
  });
  it('keeps a wall shared with another room', () => {
    draw(100, [3000, 0], [3000, 4000]);
    const [room] = allItems(floor(), { ...ALL, walls: false, doors: false, windows: false, cutouts: false, elements: false, ceilings: false, furniture: false, services: false });
    if (!room) throw new Error('no room');
    const deletion = planned(room);
    expect(deletion.question?.detail).toMatch(/Walls shared with other rooms stay/);
    act({ type: 'batch', commands: deletion.commands });
    expect(areas()).toHaveLength(1);
    expect(Object.keys(floor().walls)).toHaveLength(4);
  });
});

describe('lining up', () => {
  it('AT-322: spaces windows evenly', () => {
    const items = [100, 900, 3000].map((offset) => add(wallAt(2500, 0), 'window', offset, 600));
    carry(planDistribute(floor(), items, 'x'));
    expect(offsets()).toEqual([100, 1550, 3000]);
  });
  it('aligns free walls by their edges and refuses what cannot move that way', () => {
    draw(100, [0, 6000], [2000, 6000]);
    draw(100, [500, 7000], [3500, 7000]);
    carry(planAlign(floor(), [wall(1000, 6000), wall(2000, 7000)], 'left'));
    expect(deriveFloor(floor()).walls.get(wallAt(1500, 7000))?.start.x).toBe(0);
    const [a, b] = [add(wallAt(2500, 0), 'window', 1000, 600), add(wallAt(2500, 4000), 'window', 1000, 600)];
    expect(why(planAlign(floor(), [a, b], 'top'))).toMatch(/only move along its own wall/);
  });
});

describe('measuring', () => {
  it('AT-306: gives the clear space beside an opening', () => {
    const window = add(wallAt(2500, 0), 'window', 1900, 1200);
    const other = add(wallAt(2500, 0), 'door', 3500, 900);
    if (window.kind !== 'opening' || other.kind !== 'opening') throw new Error('not openings');
    // The inside corner is 100 from the end of the wall, and the door starts at 3500.
    expect(clearanceOnWall(floor(), window.id)).toMatchObject({ before: 1800, after: 400 });
    expect(clearanceOnWall(floor(), other.id)).toMatchObject({ before: 400, after: 500 });
  });
  it('finds facing walls and their clear distance', () => {
    expect(facingWalls(floor(), wallAt(2500, 0))).toEqual([{ id: wallAt(2500, 4000), gap: 3800, side: 1 }]);
  });
  it('offers room centres and corners, but not those that would move', () => {
    const names = references(floor()).map((each) => each.name);
    expect(names).toEqual(expect.arrayContaining(['Plan origin', 'Room 1, centre', 'Room 1, bottom left inside']));
    expect(references(floor(), [theRoom()]).map((each) => each.key)).toEqual(['origin']);
  });
});

describe('rooms from numbers', () => {
  const build = (segments: ReturnType<typeof rectangleWalls>) => {
    if (typeof segments === 'string') throw new Error(segments);
    act({ type: 'walls.add', floorId: FLOOR, segments, thickness: 200, height: 2700 });
  };
  const net = () => {
    const ring = deriveFloor(floor()).rooms.map((room) => room.net[0] ?? []).sort((a, b) => (b[0]?.x ?? 0) - (a[0]?.x ?? 0))[0] ?? [];
    return { x: Math.min(...ring.map((p) => p.x)), y: Math.min(...ring.map((p) => p.y)), right: Math.max(...ring.map((p) => p.x)), top: Math.max(...ring.map((p) => p.y)) };
  };
  it('AT-301: makes a 14 ft by 12 ft room beside the plan', () => {
    build(rectangleWalls(floor(), { width: 4267.2, depth: 3657.6 }, 200, { at: 'beside' }));
    expect(areas()).toEqual([15.6077, 18.24]);
    // One metre clear of the outer face at x = 5100, plus a 200 wall.
    expect(net()).toMatchObject({ x: 6300, y: 100 });
  });
  it('starts at a typed inside corner', () => {
    build(rectangleWalls(floor(), { width: 3000, depth: 2000 }, 200, { at: 'point', x: 8000, y: 1000 }));
    expect(net()).toEqual({ x: 8000, y: 1000, right: 11000, top: 3000 });
  });
  it('shares the wall it is placed against', () => {
    build(rectangleWalls(floor(), { width: 3800, depth: 3000 }, 200, { at: 'wall', wallId: wallAt(5000, 2000) }));
    expect(areas()).toEqual([11.4, 18.24]);
    expect(Object.keys(floor().walls)).toHaveLength(7);
  });
  const R3 = [[6000, 90], [3000, 90], [3000, 270], [2000, 90], [3000, 90], [5000, 90]].map(([length, angle]) => ({ length: length ?? 0, angle: angle ?? 0 }));
  it('AT-303: builds R3 from lengths and angles', () => {
    const { points, problem } = checkLegs(R3, 1);
    expect(problem).toBeNull();
    build(outlineWalls(floor(), points, 'centre', 200, { at: 'beside' }));
    expect(areas()).toEqual([18.24, 21.84]);
  });
  it('AT-304: reports a gap of 20', () => {
    const last = R3.map((leg, index) => (index === 5 ? { ...leg, length: 4980 } : leg));
    expect(checkLegs(last, 1)).toMatchObject({ problem: 'open', gap: 20 });
    expect(checkLegs([...R3.slice(0, 5), { length: null }], 1).problem).toBeNull();
  });
  it('keeps typed inside lengths inside', () => {
    const { points } = checkLegs(R3, 1);
    build(outlineWalls(floor(), points, 'inside', 200, { at: 'beside' }));
    // 6000 x 3000 plus 3000 x 2000.
    expect(areas()).toEqual([18.24, 24]);
  });
});

describe('AT-334: actions', () => {
  it('finds every listed shortcut, and no two that clash', () => {
    const door = add(wallAt(2500, 0), 'door', 1000, 900);
    const contexts: Selection[][] = [[], [door], [theRoom()], [wall(2500, 0), wall(2500, 4000)]];
    act({ type: 'group.add', floorId: FLOOR, name: 'G', members: [wallAt(5000, 2000), wallAt(0, 2000)] });
    act({ type: 'items.lock', floorId: FLOOR, ids: [wallAt(5000, 2000)], locked: true });
    contexts.push([wall(5000, 2000), wall(0, 2000)], [{ kind: 'vertex', id: Object.values(floor().vertices)[0]?.id ?? 'vertex_none' }]);
    const reached = new Set(contexts.flatMap((selected) => {
      const context = { floor: floor(), selected, canPaste: true };
      return actionsFor(context).filter((action) => action.shortcut).map((action) => {
        const parts = action.shortcut?.split('+') ?? [];
        const press = { key: parts.at(-1) ?? '', mod: parts.includes('Mod'), shift: parts.includes('Shift'), alt: false };
        expect(actionForKey(press, context)).toBe(action);
        return action;
      });
    }));
    expect(ACTIONS.filter((action) => action.shortcut && !reached.has(action))).toEqual([]);
  });
});

describe('dragging in 3D and on a wall', () => {
  const only = () => Object.values(floor().openings)[0];
  it('AT-502: a window slides along its wall and up it, on the grid, and stays inside the wall', () => {
    const id = idOf(add(wallAt(2500, 0), 'window', 1000, 1200)) as OpeningId;
    carry(planSlide(floor(), id, 130, 0, 100));
    expect(only()).toMatchObject({ offset: 1100, sill: 900 });
    carry(planSlide(floor(), id, 0, 1000, 100)); // 1900 would pass the top: 2700 - 1200 = 1500
    expect(only()).toMatchObject({ offset: 1100, sill: 1500 });
    carry(planSlide(floor(), id, 0, -5000, null));
    expect(only()).toMatchObject({ offset: 1100, sill: 0 });
  });
  it('a door slides along but never up', () => {
    const id = idOf(add(wallAt(2500, 0), 'door', 1000, 900)) as OpeningId;
    carry(planSlide(floor(), id, 200, 400, null));
    expect(only()).toMatchObject({ offset: 1200, sill: 0 });
  });
  it('AT-405: a joined wall moves only across, rounded to the grid', () => {
    carry(planDrag(floor(), [wall(2500, 0)], { x: 70, y: 260 }, 100));
    expect(areas()).toEqual([16.8]); // 4800 x (3800 - 300)
  });
});

describe('what the panels and the wall view ask', () => {
  it('the size of a room comes with the walls that change it', () => {
    expect(roomSize(floor(), idOf(theRoom()) as RoomId)).toEqual({
      width: { size: 4800, wallId: wallAt(5000, 2000), outwards: expect.any(Number) as number },
      depth: { size: 3800, wallId: wallAt(2500, 4000), outwards: expect.any(Number) as number },
    });
  });
  it('a room that is not a rectangle has no width and depth', () => {
    draw(200, [5000, 0], [8000, 2000], [5000, 4000]);
    const triangle = allItems(floor(), { ...ALL, walls: false, doors: false, windows: false, cutouts: false, elements: false, ceilings: false, furniture: false, services: false }).map((room) => roomSize(floor(), idOf(room) as RoomId));
    expect(triangle.filter((size) => size === null)).toHaveLength(1);
  });
  it('AT-500: the next wall is the one the viewer finds round the corner', () => {
    const { walls } = deriveFloor(floor());
    const beside = (side: 'left' | 'right', step: 1 | -1) => {
      const run = wallRun(walls, wallAt(2500, 0), side);
      return run && besideRun(walls, run, step)?.wall.id;
    };
    // Facing the bottom wall from inside, right is west. From outside, right is east.
    expect(beside('left', 1)).toBe(wallAt(0, 2000));
    expect(beside('left', -1)).toBe(wallAt(5000, 2000));
    expect(beside('right', 1)).toBe(wallAt(5000, 2000));
  });
});
