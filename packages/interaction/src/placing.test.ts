import {
  createProject, findViolations, fresh, itemBase, itemFrame, run, startHistory,
  type Command, type Item, type ItemSpec, type NewElement, type Place,
} from '@house/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { dragItem, fillSpace, placeAt, planMove, putOn, sizeOn, slideItem, spaceFor, type PlaceOptions, type Placing } from './index.ts';

let history: ReturnType<typeof startHistory>;
let n = 0;
const at = (x: number, y: number) => ({ x, y });
const floorId = () => history.project.floorOrder[0] ?? 'floor_1';
const floor = () => {
  const found = history.project.floors[floorId()];
  if (!found) throw new Error('no floor');
  return found;
};
const act = (command: Command) => {
  const result = run(history, command, () => String((n += 1)));
  if (!result.ok) throw new Error(result.error.message);
  history = result.history;
  expect(findViolations(history.project)).toEqual([]);
};
const items = () => Object.values(floor().elements).filter((each): each is Item => each.kind === 'item');
const last = () => {
  const found = items().at(-1);
  if (!found) throw new Error('no item');
  return found;
};
const where = (item = last()) => {
  const frame = itemFrame(floor(), item);
  if (!frame) throw new Error('no place');
  return frame;
};
const SPEC: ItemSpec = { form: 'table', shape: 'rectangle', thickness: 30, legs: 'four' };
const OPTIONS: PlaceOptions = { reach: 150, snap: true, grid: 100, angle: 0, turn: true };
const thing = (mount: Placing['mount'], size: Item['size'], height = 0, rests = false): Placing => ({ mount, at: height, size, rests });
const put = (placing: Placing, point: { x: number; y: number }, options: Partial<PlaceOptions> = {}) => {
  const placed = placeAt(floor(), placing, point, { ...OPTIONS, ...options });
  if ('message' in placed) throw new Error(placed.message);
  const element: NewElement = { kind: 'item', place: placed.place, size: placed.size ?? placing.size, spec: SPEC, rests: placing.rests, finishes: {} };
  act({ type: 'element.add', floorId: floorId(), element, name: 'Thing' });
  return last();
};
const BOX = { width: 800, depth: 400, height: 700 };

beforeEach(() => {
  history = startHistory(createProject({ name: 'House', now: new Date(0), unique: () => String((n += 1)) }));
  const corners = [at(0, 0), at(8000, 0), at(8000, 6000), at(0, 6000)];
  // The clear room is 100 to 7900 by 100 to 5900.
  act({ type: 'walls.add', floorId: floorId(), thickness: 200, height: 2700, segments: corners.map((from, i) => ({ from, to: corners[(i + 1) % 4] ?? from })) });
});

describe('placing', () => {
  it('in the open, an item keeps to the grid and is not turned', () => {
    put(thing('floor', BOX), at(4020, 3040));
    expect(where().at).toEqual(at(4000, 3000));
    expect(where().angle).toBeCloseTo(0, 9);
  });
  it('near a wall, its back goes against it, whichever wall it is', () => {
    put(thing('floor', BOX), at(4000, 330));
    expect(where().at.y).toBeCloseTo(300, 6); // 100 + 400 / 2
    put(thing('floor', BOX), at(7650, 3000));
    expect(where().at.x).toBeCloseTo(7700, 6); // 7900 - 200
  });
  it('near a corner and near a neighbour, its side goes against that', () => {
    put(thing('floor', BOX), at(560, 300));
    expect(where().at.x).toBeCloseTo(500, 6); // 100 + 400
    put(thing('floor', BOX), at(1250, 300));
    expect(where().at.x).toBeCloseTo(1300, 6); // 900 + 400
  });
  it('a wall item needs a wall, and hangs at its height', () => {
    expect(placeAt(floor(), thing('wall', BOX, 1450), at(4000, 3000), OPTIONS)).toHaveProperty('message');
    put(thing('wall', { width: 600, depth: 300, height: 700 }, 1450), at(4000, 200));
    expect(itemBase(floor(), last())).toBe(1450);
    expect(where().at.y).toBeCloseTo(250, 6);
  });
  it('a small thing goes on top of what is under it, and large ones do not', () => {
    const host = put(thing('floor', BOX), at(4000, 3000));
    put(thing('floor', { width: 200, depth: 200, height: 300 }, 0, true), at(4200, 3000));
    expect(last().place).toMatchObject({ on: 'item', hostId: host.id });
    expect(itemBase(floor(), last())).toBe(700);
  });
  it('a platform drawer needs a raised area, and its front is level with the edge', () => {
    const drawer = thing('platform', { width: 900, depth: 600, height: 200 });
    expect(placeAt(floor(), drawer, at(4000, 3000), OPTIONS)).toHaveProperty('message');
    act({ type: 'element.add', floorId: floorId(), element: { ...fresh.platform({ kind: 'polygon', points: [at(3000, 3000), at(6000, 3000), at(6000, 5000), at(3000, 5000)] }), height: 300 } as NewElement });
    put(drawer, at(4500, 3050));
    // The front stands 4 out from the edge at y = 3000, and half the depth is 300.
    expect(where().at.y).toBeCloseTo(3296, 6);
    expect(itemBase(floor(), last()) + last().size.height).toBeLessThanOrEqual(300);
  });
  it('a floor box has its lid level with the floor', () => {
    put(thing('inset', { width: 600, depth: 600, height: 300 }), at(4000, 3000));
    expect(itemBase(floor(), last())).toBe(-296); // the lid stands 4 above the floor
  });
});

describe('moving', () => {
  it('AT-906: a drag and a typed move of the same distance give the same data', () => {
    put(thing('floor', BOX), at(4000, 3000));
    const item = last();
    const dragged = dragItem(floor(), item, at(500, 300), { reach: 150, snap: true, grid: 100 });
    const typed = planMove(floor(), [{ kind: 'element', id: item.id }], at(500, 300));
    if ('message' in dragged || !typed.ok) throw new Error('refused');
    act({ type: 'batch', commands: typed.commands });
    expect(last()).toEqual(dragged.item);
  });
  it('an item dragged round a corner turns its back to the next wall', () => {
    put(thing('floor', BOX), at(4000, 300));
    const dragged = dragItem(floor(), last(), at(3650, 2700), { reach: 150, snap: true, grid: 100 });
    if ('message' in dragged) throw new Error(dragged.message);
    act({ type: 'element.set', floorId: floorId(), element: dragged.item });
    expect(where().at.x).toBeCloseTo(7700, 6);
    expect(Math.abs(Math.cos(where().angle))).toBeLessThan(1e-9);
  });
  it('a wall item slides along and up its wall, and stops at the corner', () => {
    put(thing('wall', { width: 600, depth: 300, height: 700 }, 1450), at(4000, 200));
    const before = where().at.x;
    const moved = slideItem(floor(), last(), 0, 200, 50);
    expect(moved.place).toMatchObject({ height: 1650 });
    act({ type: 'element.set', floorId: floorId(), element: slideItem(floor(), last(), 100_000, 0, 50) });
    const { x } = where().at;
    // On one side of the room or the other, half of it from the corner.
    expect([400, 7600].some((corner) => Math.abs(corner - x) < 1e-6)).toBe(true);
    expect(x).not.toBe(before);
  });
});

it('fills the space between two neighbours', () => {
  put(thing('floor', BOX), at(500, 300)); // 100 to 900
  put(thing('floor', BOX), at(2700, 300), { snap: true }); // 2300 to 3100
  put(thing('floor', { ...BOX, width: 600 }), at(1600, 300));
  expect(spaceFor(floor(), last())?.width).toBeCloseTo(1400, 6);
  const filled = fillSpace(floor(), last());
  if (!filled) throw new Error('no space');
  act({ type: 'element.set', floorId: floorId(), element: filled });
  expect(last().size.width).toBeCloseTo(1400, 6);
  expect(where().at.x).toBeCloseTo(1600, 6);
});

it('something that stands on another is dragged off it onto the floor', () => {
  put(thing('floor', BOX), at(4000, 3000));
  put(thing('floor', { width: 200, depth: 200, height: 300 }, 0, true), at(4000, 3000));
  const dragged = dragItem(floor(), last(), at(2000, 0), { reach: 150, snap: true, grid: 100 });
  if ('message' in dragged) throw new Error(dragged.message);
  expect((dragged.item.place satisfies Place).on).toBe('floor');
});

describe('ceilings and beams', () => {
  const VENT: ItemSpec = { form: 'vent', louvre: 'level', spacing: 20, flow: 'supply' };
  const FLAT = { width: 600, depth: 150, height: 20 };
  const SLIM = { width: 600, depth: 30, height: 150 };
  const beam = (from = at(1000, 3000), to = at(6000, 3000)) => { act({ type: 'element.add', floorId: floorId(), element: fresh.beam(from, to) as NewElement }); };
  const placed = (placing: Placing, point: { x: number; y: number }) => {
    const found = placeAt(floor(), placing, point, OPTIONS);
    if ('message' in found) throw new Error(found.message);
    return found.place;
  };

  it('a ceiling item needs no false ceiling: it hangs from the bare one', () => {
    put(thing('ceiling', FLAT), at(4000, 1500));
    expect(last().place).toEqual({ on: 'ceiling', at: at(4000, 1500), rotation: 0, drop: 0 });
    expect(itemBase(floor(), last())).toBe(2680); // 2700 - 20
  });
  it('a ceiling item put where a beam is goes underneath it', () => {
    beam();
    expect(placed(thing('ceiling', FLAT), at(2990, 3050))).toMatchObject({ on: 'beam', side: 'under', along: 2000, height: 0 });
    expect(placed(thing('ceiling', FLAT), at(2990, 3150))).toMatchObject({ on: 'ceiling' }); // 50 beside it
  });
  it('a beam item goes to the nearer side, in the middle of its height, and stops at the end', () => {
    expect(placeAt(floor(), thing('beam', SLIM), at(3000, 3000), OPTIONS)).toMatchObject({ message: expect.stringMatching(/Draw a beam first/) as string });
    beam();
    expect(placed(thing('beam', SLIM), at(3000, 3400))).toMatchObject({ on: 'beam', side: 'left', along: 2000, height: 75 }); // (300 - 150) / 2
    expect(placed(thing('beam', SLIM), at(900, 2700))).toMatchObject({ side: 'right', along: 300 });
    expect(placed(thing('beam', SLIM), at(3400, 2900))).toMatchObject({ along: 2500 }); // near its middle
  });
  it('a beam along a wall gets the item on its open side', () => {
    beam(at(1000, 200), at(6000, 200)); // from 100, the face of the wall, to 300
    expect(placed(thing('beam', SLIM), at(3000, 150))).toMatchObject({ on: 'beam', side: 'left' });
  });
  it('a wall vent goes on a beam that it is put on, and other wall items do not', () => {
    beam(at(1000, 200), at(6000, 200));
    expect(placed({ ...thing('wall', SLIM, 2200), beams: true }, at(3000, 200))).toMatchObject({ on: 'beam' });
    expect(placed(thing('wall', SLIM, 2200), at(3000, 200))).toMatchObject({ on: 'wall', height: 2200 });
  });
  it('anything can be moved to the ceiling, a beam, a wall and back to the floor', () => {
    beam(at(1000, 5000), at(6000, 5000));
    put(thing('floor', BOX), at(4000, 3000));
    const go = (to: Parameters<typeof putOn>[2], item = last()) => {
      const next = putOn(floor(), item, to);
      if ('message' in next) throw new Error(next.message);
      return next.item;
    };
    expect(go('ceiling').place).toEqual({ on: 'ceiling', at: at(4000, 3000), rotation: 0, drop: 0 });
    act({ type: 'element.set', floorId: floorId(), element: go('ceiling') });
    expect(go('floor').place).toEqual({ on: 'floor', at: at(4000, 3000), rotation: 0, height: 0 });
    expect(go('wall').place).toMatchObject({ on: 'wall', height: 2000 }); // it stays between 2000 and 2700
    act({ type: 'element.set', floorId: floorId(), element: { ...last(), place: { on: 'floor', at: at(4000, 4000), rotation: 0, height: 0 } } });
    expect(go('beam').place).toMatchObject({ on: 'beam', side: 'right', along: 3000, height: -200 }); // (300 - 700) / 2
  });
  it('a vent turns to face the room', () => {
    expect(sizeOn('ceiling', VENT, SLIM)).toEqual({ width: 600, depth: 150, height: 30 });
    expect(sizeOn('beam', VENT, FLAT)).toEqual({ width: 600, depth: 20, height: 150 });
    expect(sizeOn('wall', VENT, SLIM)).toEqual(SLIM);
    expect(sizeOn('ceiling', SPEC, SLIM)).toEqual(SLIM);
  });
  it('dragged off its beam, what was underneath hangs from the ceiling again', () => {
    beam();
    put(thing('ceiling', FLAT), at(3000, 3000));
    const dragged = dragItem(floor(), last(), at(0, 1000), { reach: 150, snap: true, grid: 100 });
    expect(dragged).toMatchObject({ item: { place: { on: 'ceiling', at: at(3000, 4000) } } });
  });
});
