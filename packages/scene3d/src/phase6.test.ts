import { areasOf, paint, plainFinish, schedule, surfaceFor, surfacesOf } from '@house/finishes';
import { cellsArea, clearWidth, deriveFloor, type Point } from '@house/geometry';
import {
  BUILDS, CUTOUT, DOOR, activeRooms, createProject, execute, fresh, stairHoles,
  type Command, type CutoutSpec, type DoorSpec, type FloorId, type NewElement, type Project, type WallId,
} from '@house/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { elementMesh, levelAt, liningMesh, measureSolid, membersOf, openingParts, openingPieces, thresholds, walk, wallFrame, wallSolid, type Mesh } from './index.ts';

const FLOOR: FloorId = 'floor_1';
let project: Project;
let n = 0;
const act = (command: Command) => {
  const result = execute(project, command, () => String((n += 1)));
  if (!result.ok) throw new Error(result.error.message);
  project = result.project;
};
const floor = (id: FloorId = FLOOR) => {
  const found = project.floors[id];
  if (!found) throw new Error('no floor');
  return found;
};
const at = (x: number, y: number) => ({ x, y });
const walls = () => [...deriveFloor(floor()).walls.values()];
const wallAt = (x: number, y: number): WallId => {
  const found = walls().find((wall) => (wall.start.x + wall.end.x) / 2 === x && (wall.start.y + wall.end.y) / 2 === y);
  if (!found) throw new Error('no wall');
  return found.id as WallId;
};
const solidOf = (id: WallId, cut?: number) => {
  const wall = deriveFloor(floor()).walls.get(id);
  if (!wall) throw new Error('no wall');
  return measureSolid(wallSolid(floor(), wall, cut));
};
const line = (thickness: number, height: number, points: [number, number][], more: object = {}) => {
  act({ type: 'walls.add', floorId: FLOOR, thickness, height, segments: points.slice(1).map(([x, y], i) => ({ from: at(points[i]?.[0] ?? 0, points[i]?.[1] ?? 0), to: at(x, y) })), ...more });
};
const cutout = (wallId: WallId, change: Partial<CutoutSpec>, box = { offset: 1000, width: 600, height: 400, sill: 1000 }): Command =>
  ({ type: 'opening.add', floorId: FLOOR, wallId, kind: 'cutout', ...box, spec: { ...CUTOUT, ...change } });
const add = (element: NewElement) => {
  act({ type: 'element.add', floorId: FLOOR, element });
  const made = Object.values(floor().elements).at(-1);
  if (!made) throw new Error('no element');
  return made;
};
const area = (x0: number, y0: number, x1: number, y1: number) => ({ kind: 'polygon' as const, points: [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)] });
const room = () => {
  const [id] = activeRooms(floor()).keys();
  if (!id) throw new Error('no room');
  return id;
};
/** The sum of all facing areas of several meshes: across, up and towards the viewer. */
const facing = (...meshes: Mesh[]) => {
  const sum: [number, number, number] = [0, 0, 0];
  for (const { positions } of meshes) {
    for (let i = 0; i < positions.length; i += 9) {
      const p = (k: number) => positions[i + k] ?? 0;
      const [a, b] = [[p(3) - p(0), p(4) - p(1), p(5) - p(2)], [p(6) - p(0), p(7) - p(1), p(8) - p(2)]] as [[number, number, number], [number, number, number]];
      sum[0] += (a[1] * b[2] - a[2] * b[1]) / 2;
      sum[1] += (a[2] * b[0] - a[0] * b[2]) / 2;
      sum[2] += (a[0] * b[1] - a[1] * b[0]) / 2;
    }
  }
  return sum;
};
const topOf = (mesh: Mesh) => Math.max(...mesh.positions.filter((_, index) => index % 3 === 1));

beforeEach(() => {
  n = 0;
  project = createProject({ name: 'House', now: new Date(0), unique: () => String((n += 1)) });
  line(200, 2700, [[0, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 0]]); // R1
});

describe('cut-outs and niches', () => {
  it('AT-600: a niche of 600 x 400 x 200 takes out 0.048 m³ and is not seen from behind', () => {
    line(300, 2700, [[0, 10_000], [4000, 10_000]]);
    const id = wallAt(2000, 10_000);
    const before = solidOf(id).volume;
    act(cutout(id, { niche: { side: 'left', depth: 200 } }));
    const { volume, open } = solidOf(id);
    expect((before - volume) / 1e9).toBeCloseTo(0.048, 9);
    expect(open).toBeLessThan(1);
    const wall = deriveFloor(floor()).walls.get(id);
    if (!wall) throw new Error('no wall');
    // Every triangle that faces the other side lies on that side, and together they cover all of it.
    const { positions, normals } = wallSolid(floor(), wall);
    const behind = -wall.direction.x; // the wall's right side, as Z is the plan's -Y
    let covered = 0;
    for (let i = 0; i < positions.length; i += 9) {
      if ((normals[i + 2] ?? 0) * -behind < 0.99) continue;
      const p = (k: number) => positions[i + k] ?? 0;
      covered += Math.abs((p(3) - p(0)) * (p(7) - p(1)) - (p(6) - p(0)) * (p(4) - p(1))) / 2;
    }
    expect(covered).toBeCloseTo(4000 * 2700, 3);
  });
  it('AT-602: takes out exactly the shape, and stays closed', () => {
    const id = wallAt(2500, 0);
    const whole = solidOf(id).volume;
    act(cutout(id, { shape: { type: 'polygon', points: [at(0, 0), at(1, 0), at(0.5, 1)] } }, { offset: 1000, width: 1000, height: 1000, sill: 500 }));
    expect(whole - solidOf(id).volume).toBeCloseTo(500_000 * 200, 0);
    act(cutout(id, { shape: { type: 'arch' } }, { offset: 2500, width: 1000, height: 2000, sill: 0 }));
    // 1000 x 1500 under a half circle of radius 500 = 1.8927 m²
    expect(Math.abs((whole - solidOf(id).volume) / 200 - 500_000 - 1_892_699)).toBeLessThan(700);
    for (const cut of [undefined, 1200, 1800]) expect(solidOf(id, cut).open).toBeLessThan(1);
    expect(thresholds(floor())).toHaveLength(1);
  });
  it('stays closed for niches that reach the floor and the top, at any height of cut', () => {
    const id = wallAt(2500, 0);
    act(cutout(id, { niche: { side: 'right', depth: 120 } }, { offset: 300, width: 800, height: 2700, sill: 0 }));
    act(cutout(id, { shape: { type: 'ellipse' }, niche: { side: 'left', depth: 50 } }, { offset: 1300, width: 800, height: 1600, sill: 200 }));
    act(cutout(id, { shape: { type: 'polygon', points: [at(0, 0), at(0.4, 0), at(0.5, 0.5), at(0.6, 0), at(1, 0), at(1, 1), at(0, 1)] } }, { offset: 2300, width: 1000, height: 1000, sill: 0 }));
    for (const cut of [undefined, 100, 250, 1000, 1200]) expect(solidOf(id, cut).open).toBeLessThan(1);
    // Two feet of the opening reach the floor.
    expect(thresholds(floor())).toHaveLength(2);
  });
  it('has a lining, shelves and shaped glass of its own', () => {
    act(cutout(wallAt(2500, 0), { shape: { type: 'arch' }, glass: { thickness: 6, tint: '#ffffff', transparency: 0.5 }, frame: 40, shelves: { count: 2, thickness: 20 } }, { offset: 1000, width: 1000, height: 1500, sill: 500 }));
    const [opening] = deriveFloor(floor()).openings.values();
    const [stored] = Object.values(floor().openings);
    if (!opening || !stored) throw new Error('no opening');
    expect(openingPieces(floor(), opening, { open: false }).map((piece) => piece.role).sort()).toEqual(['frame', 'glass', 'leaf']);
    expect(liningMesh(floor(), stored).positions.length).toBeGreaterThan(0);
  });
});

describe('AT-605: doors', () => {
  const types: DoorSpec['type'][] = ['hinged', 'double', 'french', 'sliding', 'folding', 'pivot', 'pocket'];
  it.each(types)('%s: what stands in the opening leaves the clear width', (type) => {
    for (const hinge of ['start', 'end'] as const) {
      for (const swingSide of ['left', 'right'] as const) {
        const before = project;
        act({ type: 'opening.add', floorId: FLOOR, wallId: wallAt(2500, 0), kind: 'door', offset: 2000, width: 1000, height: 2100, sill: 0, hinge, swingSide, spec: { ...DOOR, type } });
        const [opening] = deriveFloor(floor()).openings.values();
        if (!opening) throw new Error('no door');
        const { start, direction, thickness } = opening.wall;
        const spans = openingParts(floor(), opening, { open: true }).filter((part) => part.role === 'leaf' || (part.role === 'frame' && part.size[1] > 2000)).map(({ centre, size, angle }) => {
          const middle = (centre[0] - start.x) * direction.x + (-centre[2] - start.y) * direction.y - 2000;
          const turn = angle - Math.atan2(direction.y, direction.x);
          const half = (Math.abs(Math.cos(turn)) * size[0] + Math.abs(Math.sin(turn)) * size[2]) / 2;
          return { from: middle - half, to: middle + half };
        }).sort((a, b) => a.from - b.from);
        let [reach, widest] = [0, 0];
        for (const span of spans) {
          if (reach > 0) widest = Math.max(widest, Math.min(1000, span.from) - reach);
          reach = Math.max(reach, span.to);
        }
        expect(widest).toBeCloseTo(clearWidth({ type, width: 1000, height: 2100, hinge, side: swingSide, thickness }), 3);
        project = before;
      }
    }
  });
});

describe('partitions', () => {
  it('has posts at equal distances of at most the spacing', () => {
    const uprights = membersOf({ post: 50, rail: 50, spacing: 600, colour: '#000000' }, 2450, 0, 2700).slice(0, -2);
    // 2400 between the first and last post, in 4 steps of 600
    expect(uprights.map((each) => each.x0)).toEqual([0, 600, 1200, 1800, 2400]);
  });
  it('draws glass with its frame instead of a solid wall', () => {
    const id = wallAt(2500, 0);
    act({ type: 'wall.update', floorId: FLOOR, wallId: id, build: { ...BUILDS.glass, frame: null } });
    act(cutout(id, {}));
    const wall = deriveFloor(floor()).walls.get(id);
    if (!wall) throw new Error('no wall');
    expect(solidOf(id).volume).toBe(0);
    const made = wallFrame(floor(), wall);
    expect(made?.frame.positions).toEqual([]);
    const pane = made?.panes?.mesh ?? { positions: [] };
    let sum = 0;
    for (let i = 0; i < pane.positions.length; i += 9) {
      const p = (k: number) => pane.positions[i + k] ?? 0;
      sum += Math.abs((p(3) - p(0)) * (p(7) - p(1)) - (p(6) - p(0)) * (p(4) - p(1))) / 2;
    }
    expect(sum).toBeCloseTo(2 * (5000 * 2700 - 600 * 400), 3); // both faces
  });
});

describe('floors at other levels', () => {
  const finish = () => {
    const material = paint('#ffffff');
    act({ type: 'material.set', material });
    act({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'floor', roomId: room() }, { on: 'ceiling', roomId: room() }], finish: plainFinish(material.id) });
    return material;
  };
  it('AT-607: 3.6 m² raised with 3 risers of 150, and the rest unchanged', () => {
    finish();
    const platform = add({ ...fresh.platform(area(500, 1500, 2500, 3300)), height: 450, steps: { side: 0, risers: 3, going: 300, width: 1000 } });
    const surfaces = surfacesOf(floor(), []);
    const mine = surfaces.filter((surface) => surface.refs.some((ref) => ref.on === 'element'));
    expect(mine.map((surface) => [surface.level, Math.round(surface.area)])).toEqual([[450, 3_600_000], [300, 300_000], [150, 300_000]]);
    // 18.24 less 3.6 and two steps of 0.3
    expect(surfaceFor(floor(), { on: 'floor', roomId: room() }, [])?.area).toBeCloseTo(14_040_000, 0);
    expect(topOf(elementMesh(floor(), platform, []).sides)).toBe(450);
    expect(surfaceFor(floor(), { on: 'element', elementId: platform.id }, [])?.level).toBe(450);
  });
  it('AT-608: a sunken floor has side faces and no gaps', () => {
    const platform = add({ ...fresh.platform(area(500, 1500, 2500, 3300)), height: -400, steps: { side: 1, risers: 2, going: 300, width: null } });
    const { flat, sides } = elementMesh(floor(), platform, []);
    const [x, y, z] = facing(flat, sides);
    // Looking down, floor and hole together cover the whole room, and the side faces cancel out.
    expect(y + cellsArea(areasOf(floor(), []).floors.get(room()) ?? [])).toBeCloseTo(18_240_000, 0);
    expect(Math.hypot(x, z)).toBeLessThan(1);
    expect(Math.min(...flat.positions.filter((_, index) => index % 3 === 1))).toBe(-400);
  });
  it('AT-609: takes the stair out of the floor above', () => {
    act({ type: 'floor.add', name: 'First floor', elevation: 2700, copy: { from: FLOOR, what: 'all' } });
    const above = project.floorOrder[1] ?? FLOOR;
    add({ ...fresh.stair(at(500, 2000), 2700), risers: 15, going: 250, width: 900 });
    const [upstairs] = activeRooms(floor(above)).keys();
    const cells = areasOf(floor(above), stairHoles(project, above)).floors.get(upstairs ?? 'room_none') ?? [];
    expect(cellsArea(cells)).toBeCloseTo(18_240_000 - 3500 * 900, 0);
    // The ceiling below is open there too.
    expect(cellsArea(areasOf(floor(), []).ceilings.get(room()) ?? [])).toBeCloseTo(18_240_000 - 3500 * 900, 0);
  });
  it('AT-610: a false ceiling is seen instead of the ceiling, and hides the wall above it', () => {
    const material = finish();
    const wallId = wallAt(2500, 0);
    const wall = deriveFloor(floor()).walls.get(wallId);
    const side = wall?.leftRoom ? 'left' : 'right';
    act({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'wall', wallId, side }], finish: plainFinish(material.id) });
    const ceiling = add(fresh.ceiling({ kind: 'room', roomId: room() }));
    const rows = schedule(project);
    expect(rows.filter((row) => row.on === 'ceiling').map((row) => [row.refs[0]?.on, Math.round(row.area)])).toEqual([['element', 18_240_000]]);
    expect(rows.find((row) => row.on === 'wall')?.area).toBeCloseTo(4800 * 2500, 0);
    const { flat } = elementMesh(floor(), ceiling, []);
    expect(topOf(flat)).toBe(2500);
    expect(facing(flat)[1]).toBeCloseTo(-18_240_000, 0); // it faces down
  });
  it('leaves out the floor under columns and low partitions', () => {
    add(fresh.column(at(1000, 1000))); // 300 x 300
    line(100, 1200, [[2500, 0], [2500, 4000]], { dividesRooms: false });
    expect(cellsArea(areasOf(floor(), []).floors.get(room()) ?? [])).toBeCloseTo(18_240_000 - 90_000 - 380_000, 0);
  });
});

describe('walking', () => {
  const go = (from: Point, to: Point, floorId = FLOOR) => walk(project, { floorId, at: from }, to);
  it('goes up steps but not up a high edge', () => {
    add({ ...fresh.platform(area(500, 1500, 2500, 3300)), height: 450, steps: { side: 0, risers: 3, going: 300, width: 1000 } });
    expect(go(at(1500, 500), at(1500, 2500))).toMatchObject({ level: 450 });
    const stopped = go(at(3500, 2500), at(1500, 2500));
    expect(stopped.level).toBe(0);
    expect(stopped.at.x).toBeGreaterThanOrEqual(2500);
  });
  it('climbs to the floor above and comes back down', () => {
    act({ type: 'floor.add', name: 'First floor', elevation: 2700, copy: { from: FLOOR, what: 'all' } });
    const above = project.floorOrder[1] ?? FLOOR;
    add({ ...fresh.stair(at(600, 2000), 2700), risers: 15, going: 250, width: 900 });
    const top = go(at(350, 2000), at(4500, 2000));
    expect(top).toMatchObject({ floorId: above, level: 0 });
    expect(levelAt(project, above, at(600 + 13.5 * 250, 2000))).toBeCloseTo(-180, 6);
    expect(go(top.at, at(350, 2000), above)).toMatchObject({ floorId: FLOOR, level: 0 });
  });
  it('is stopped by a column, and passes through an arch', () => {
    add(fresh.column(at(2500, 2000)));
    expect(go(at(1000, 2000), at(2000, 2000)).at.x).toBeCloseTo(2000, 0);
    expect(go(at(1000, 2000), at(2330, 2000)).at.x).toBeCloseTo(2130, 0); // 2350 less a body of 220
    act(cutout(wallAt(2500, 0), { shape: { type: 'arch' } }, { offset: 3500, width: 1000, height: 2300, sill: 0 }));
    const { start, direction } = walls().find((wall) => wall.id === wallAt(2500, 0)) ?? { start: at(0, 0), direction: at(1, 0) };
    const x = start.x + direction.x * 4000;
    expect(go(at(x, 1000), at(x, -1000)).at.y).toBeCloseTo(-1000, 0);
  });
});
