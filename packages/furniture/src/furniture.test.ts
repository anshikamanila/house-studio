import {
  createProject, findViolations, fresh, run, startHistory,
  type Command, type Item, type ItemSpec, type NewElement, type Place, type WallId,
} from '@house/model';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CATALOGUE, CATEGORIES, bay, buildItem, definitionFrom, definitionOf, elementFrom, extentOf, flatView, fromBelow, issuesOf, partsOf, pictureOf, planAdding, readDefinition, searchLibrary, storage, type Definition,
} from './index.ts';

let history: ReturnType<typeof startHistory>;
let n = 0;
const at = (x: number, y: number) => ({ x, y });
const project = () => history.project;
const floorId = () => project().floorOrder[0] ?? 'floor_1';
const floor = () => {
  const found = project().floors[floorId()];
  if (!found) throw new Error('no floor');
  return found;
};
const act = (command: Command) => {
  const result = run(history, command, () => String((n += 1)));
  if (!result.ok) throw new Error(result.error.message);
  history = result.history;
  expect(findViolations(project())).toEqual([]);
};
const items = () => Object.values(floor().elements).filter((each): each is Item => each.kind === 'item');
const wallId = (index: number): WallId => Object.values(floor().walls)[index]?.id ?? 'wall_none';
const onFloor = (x: number, y: number, rotation = 0): Place => ({ on: 'floor', at: at(x, y), rotation, height: 0 });
const add = (place: Place, size: Item['size'], spec: ItemSpec, name = 'Thing') => {
  const element: NewElement = { kind: 'item', place, size, spec, rests: false, finishes: {} };
  act({ type: 'element.add', floorId: floorId(), element, name });
};
const need = (id: string): Definition => {
  const found = definitionOf(id);
  if (!found) throw new Error(`no ${id}`);
  return found;
};
const beamId = () => Object.values(floor().elements).find(({ kind }) => kind === 'beam')?.id ?? 'element_none';
/** Somewhere that suits what an item is put on. */
const somewhere = ({ mount, at: height, size }: Definition): Place =>
  mount === 'beam' ? { on: 'beam', beamId: beamId(), side: 'left', along: 1500, height: 50 } :
  mount === 'wall' ? { on: 'wall', wallId: wallId(0), side: 'left', along: 3000, height, gap: 0 }
    : mount === 'ceiling' ? { on: 'ceiling', at: at(3000, 3000), rotation: 0, drop: height }
    : { on: 'floor', at: at(3000, 3000), rotation: 0, height: mount === 'inset' ? -size.height : 0 };

beforeEach(() => {
  history = startHistory(createProject({ name: 'House', now: new Date(0), unique: () => String((n += 1)) }));
  const corners = [at(0, 0), at(8000, 0), at(8000, 6000), at(0, 6000)];
  act({ type: 'walls.add', floorId: floorId(), thickness: 200, height: 2700, segments: corners.map((from, i) => ({ from, to: corners[(i + 1) % 4] ?? from })) });
});

describe('the order of drawing on a plan', () => {
  it('draws a mattress above the bed that it lies on, even when the bed has a taller back', () => {
    const [bed, mattress] = [need('bed-double'), need('mattress-double')];
    add(onFloor(3000, 3000), bed.size, bed.spec, 'Bed');
    const host = items()[0];
    if (!host) throw new Error('no bed');
    add({ on: 'item', hostId: host.id, x: 0, y: 0, height: 0, rotation: 0 }, mattress.size, mattress.spec, 'Mattress');
    expect(bed.size.height).toBeGreaterThan(mattress.size.height);
    expect(fromBelow(floor(), [...items()].reverse()).map(({ name }) => name)).toEqual(['Bed 1', 'Mattress 1']);
  });
});

describe('the catalogue', () => {
  it('has every kind of thing once, in a category that exists', () => {
    expect(new Set(CATALOGUE.map(({ id }) => id)).size).toBe(CATALOGUE.length);
    expect(new Set(CATALOGUE.map(({ name }) => name)).size).toBe(CATALOGUE.length);
    for (const { category } of CATALOGUE) expect(CATEGORIES).toContain(category);
  });
  it.each(CATALOGUE.map((each) => [each.name, each] as const))('%s can be added, has parts, and keeps to its size', (_name, definition) => {
    act({ type: 'element.add', floorId: floorId(), element: fresh.beam(at(1000, 3000), at(6000, 3000)) as NewElement });
    for (const command of planAdding(project(), floorId(), definition, somewhere(definition))) act(command);
    expect(items()).toHaveLength(1 + (definition.with?.length ?? 0));
    const build = buildItem(definition);
    const { width, depth, height } = definition.size;
    expect(build.pieces.length).toBeGreaterThan(0);
    for (const { part, solid, move } of build.pieces) {
      expect(build.parts.map(({ key }) => key)).toContain(part);
      if (move !== undefined) expect(build.moves[move]).toBeDefined();
      const { x0, x1, y0, y1, z0, z1 } = extentOf(solid);
      expect([x1 > x0, y1 > y0, z1 > z0]).toEqual([true, true, true]);
      // Handles and overhangs may stand out a little, and a tap stands above its basin.
      expect([x0 >= -width / 2 - 60, x1 <= width / 2 + 60, y0 >= -depth / 2 - 80, y1 <= depth / 2 + 60, z0 >= -60, z1 <= height + (/basin|sink|bath/i.test(definition.name) ? 320 : 60)]).toEqual([true, true, true, true, true, true]);
    }
    expect(flatView(build, 'above').length).toBeGreaterThan(0);
    expect(flatView(build, 'front').length).toBeGreaterThan(0);
    expect(pictureOf(build).every(({ points }) => points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)))).toBe(true);
  });
  it.each([
    ['mattress', 'Single mattress'], ['pillows', 'Pillow'], ['chest', 'Chest of 3 drawers'], ['floor drawer', 'Drawer in a platform'], ['ac vent', 'Square ceiling AC vent'], ['ac', 'Wall air conditioner'], ['DRAWERS', 'Small set of drawers'], ['beam vent', 'Beam AC vent'], ['decoration plant', 'Hanging plant'],
  ])('finds “%s”', (text, name) => {
    expect(searchLibrary(CATALOGUE, text, null).map((each) => each.name)).toContain(name);
  });
  it('finds nothing for nonsense, and keeps to a category', () => {
    expect(searchLibrary(CATALOGUE, 'xyzzy', null)).toEqual([]);
    expect(searchLibrary(CATALOGUE, '', 'Seating').every((each) => each.category === 'Seating')).toBe(true);
  });
});

it('a made-up bed has its mattress on the bed and its pillows on the mattress', () => {
  for (const command of planAdding(project(), floorId(), need('bed-made-double'), onFloor(4000, 3000))) act(command);
  const [bed, mattress, ...pillows] = ['Double bed', 'Double mattress', 'Pillow'].flatMap((name) => items().filter((each) => each.name.startsWith(name)));
  expect(mattress?.place).toMatchObject({ on: 'item', hostId: bed?.id });
  expect(pillows).toHaveLength(2);
  for (const pillow of pillows) expect(pillow.place).toMatchObject({ on: 'item', hostId: mattress?.id });
});

describe('cabinets', () => {
  const spec = storage(bay('shelves', { door: 'left' }));
  const size = { width: 600, depth: 400, height: 720 };
  it('AT-905: other handles leave the other parts as they are', () => {
    const others = (item: Item['spec']) => buildItem({ spec: item, size }).pieces.filter(({ part }) => part !== 'handle');
    expect(others({ ...spec, handle: 'knob' })).toEqual(others(spec));
  });
  it('drawers and doors can be opened, and a plain shelf cannot', () => {
    expect(buildItem({ spec: storage(bay('drawers', { drawers: [null, null] })), size }).moves).toHaveLength(2);
    expect(buildItem({ spec, size }).moves).toHaveLength(1);
    expect(buildItem({ spec: storage(bay('shelves')), size }).moves).toHaveLength(0);
  });
  it('every part with a finish of its own has a name', () => {
    for (const { name, key } of partsOf(project(), { spec, size })) expect(name).not.toBe(key);
  });
});

describe('vents on beams', () => {
  it('a vent on a beam is not in its way, and one put in the same place by hand is', () => {
    act({ type: 'element.add', floorId: floorId(), element: fresh.beam(at(1000, 3000), at(6000, 3000)) as NewElement });
    const vent = need('vent-beam');
    add({ on: 'beam', beamId: beamId(), side: 'under', along: 2000, height: -20 }, vent.size, vent.spec);
    expect(issuesOf(project(), floor())).toEqual([]);
    add({ on: 'floor', at: at(4500, 3000), rotation: 0, height: 2500 }, vent.size, vent.spec);
    expect(issuesOf(project(), floor())).toHaveLength(1);
  });
});

describe('warnings', () => {
  const box: ItemSpec = { form: 'table', shape: 'rectangle', thickness: 30, legs: 'four' };
  const issues = () => issuesOf(project(), floor());
  it('AT-907: two items 750 apart with an 800 walking width give a warning with 750', () => {
    act({ type: 'project.setDefaults', walkway: 800 });
    // 1000 wide each, so faces at 3500 and 4250.
    add(onFloor(3000, 3000), { width: 1000, depth: 1000, height: 700 }, box);
    add(onFloor(4750, 3000), { width: 1000, depth: 1000, height: 700 }, box);
    const [found] = issues().filter(({ lengths }) => lengths.length > 0);
    expect(found?.lengths[0]).toBeCloseTo(750, 3);
    act({ type: 'project.setDefaults', walkway: 700 });
    expect(issues()).toEqual([]);
  });
  it('AT-908: names a cabinet in the way of a door, and a drawer with 300 in front of it', () => {
    act({ type: 'opening.add', floorId: floorId(), wallId: wallId(0), kind: 'door', offset: 1000, width: 900, height: 2100, sill: 0, hinge: 'start', swingSide: 'left' });
    add(onFloor(1500, 500), { width: 500, depth: 400, height: 900 }, storage(bay('shelves')), 'Cabinet');
    expect(issues().some(({ message, ids }) => /door/i.test(message) && ids.includes(items()[0]?.id ?? 'element_none'))).toBe(true);
    // The front faces the wall at x = 100, from x = 400. Turned a quarter clockwise, down the plan becomes left.
    add(onFloor(650, 4000, -90), { width: 800, depth: 500, height: 600 }, storage(bay('drawers', { drawers: [null] })), 'Drawers');
    const drawers = items().find((each) => each.name.startsWith('Drawers'));
    const about = issues().filter(({ ids }) => ids.includes(drawers?.id ?? 'element_none'));
    expect(about.some(({ lengths }) => lengths.some((length) => Math.abs(length - 300) < 0.01))).toBe(true);
  });
  it('finds two things in the same place, and is quiet about a mattress on a bed', () => {
    for (const command of planAdding(project(), floorId(), need('bed-made-double'), onFloor(4000, 3000))) act(command);
    expect(issues()).toEqual([]);
    add(onFloor(4200, 3000), { width: 500, depth: 500, height: 500 }, box, 'Table');
    expect(issues().length).toBeGreaterThan(0);
  });
});

describe('the user’s own things', () => {
  it('come back from storage as they were, and bring their material to another project', () => {
    act({ type: 'material.set', material: { id: 'material_mine', name: 'Mine', category: 'wood', look: 'plain', colour: '#aa7744', repeat: { width: 1000, height: 1000 }, roughness: 0.5, metalness: 0, assetId: null } });
    add(onFloor(3000, 3000), { width: 1000, depth: 500, height: 700 }, { form: 'table', shape: 'rectangle', thickness: 30, legs: 'four' });
    const [item] = items();
    if (!item) throw new Error('no item');
    const part = partsOf(project(), item)[0]?.key ?? 'top';
    act({ type: 'element.set', floorId: floorId(), element: { ...item, finishes: { [part]: 'material_mine' } } });
    const [finished] = items();
    if (!finished) throw new Error('no item');
    const kept = definitionFrom(project(), finished, { id: 'own_1', name: 'My table', category: 'Tables', mount: 'floor', at: 0 });
    const read = readDefinition(JSON.parse(JSON.stringify(kept)));
    expect(read).toEqual(kept);
    if (!read) return;
    history = startHistory(createProject({ name: 'Other', now: new Date(0), unique: () => String((n += 1)) }));
    act({ type: 'batch', commands: planAdding(project(), floorId(), read, onFloor(0, 0)) });
    expect(Object.keys(project().materials)).toEqual(['material_mine']);
    expect(items()[0]?.finishes).toEqual({ [part]: 'material_mine' });
  });
  it('damaged ones are refused', () => {
    const good = definitionFrom(project(), { ...elementFrom(need('pillow'), onFloor(0, 0)), id: 'element_x', name: 'P', locked: false }, { id: 'own_2', name: 'P', category: 'Decoration', mount: 'floor', at: 0 });
    expect(readDefinition(good)).not.toBeNull();
    for (const broken of [null, {}, { ...good, size: { width: 0, depth: 1, height: 1 } }, { ...good, spec: { form: 'nothing' } }, { ...good, name: '' }, { ...good, category: 'Boats' }]) expect(readDefinition(broken)).toBeNull();
  });
});
