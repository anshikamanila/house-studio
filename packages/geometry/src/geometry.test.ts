import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  calibrate, deriveFloor, findWallConflict, hitTest, pixelToPlan, placeOnWall, planToPixel, signedArea, snap,
  type FloorShape, type OpeningShape, type Point, type SnapToggles, type VertexShape, type WallShape,
} from './index.ts';

type Line = [x1: number, y1: number, x2: number, y2: number, thickness?: number];

/** Builds a floor from lines whose ends already coincide where walls meet. */
function plan(lines: Line[], openings: OpeningShape[] = []): FloorShape {
  const vertices: Record<string, VertexShape> = {};
  const walls: Record<string, WallShape> = {};
  const vertex = (x: number, y: number) => {
    const id = `${x},${y}`;
    vertices[id] = { id, x, y };
    return id;
  };
  lines.forEach(([x1, y1, x2, y2, thickness = 200], index) => {
    const id = `w${index}`;
    walls[id] = { id, startId: vertex(x1, y1), endId: vertex(x2, y2), thickness };
  });
  return { vertices, walls, openings: Object.fromEntries(openings.map((opening) => [opening.id, opening])) };
}

const loop = (points: [number, number][], thickness = 200): Line[] =>
  points.map(([x, y], index) => [x, y, ...(points[(index + 1) % points.length] ?? [0, 0]), thickness] as Line);
const rectangle = (x0: number, y0: number, x1: number, y1: number, thickness = 200) => loop([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], thickness);

const R1 = rectangle(0, 0, 5000, 4000);
const R2: Line[] = [
  [0, 0, 3000, 0], [3000, 0, 5000, 0], [5000, 0, 5000, 4000], [5000, 4000, 3000, 4000], [3000, 4000, 0, 4000], [0, 4000, 0, 0],
  [3000, 0, 3000, 4000, 100],
];
const R3 = loop([[0, 0], [6000, 0], [6000, 3000], [3000, 3000], [3000, 5000], [0, 5000]]);
const R4 = [...rectangle(0, 0, 8000, 8000), ...rectangle(3000, 3000, 5000, 5000)];
const R5: Line[] = [
  [0, 0, 2500, 0], [2500, 0, 5000, 0], [5000, 0, 5000, 4000], [5000, 4000, 0, 4000], [0, 4000, 0, 0],
  [2500, 0, 2500, 1000, 100],
];
const R6 = loop([[0, 0], [4000, 0], [0, 3000]]);

/** [net m², perimeter m, centreline m²], largest room first. Hand-calculated in docs/ACCEPTANCE_TESTS.md. */
const REFERENCE: [string, Line[], [number, number, number][]][] = [
  ['R1', R1, [[18.24, 17.2, 20]]],
  ['R2', R2, [[10.83, 13.3, 12], [7.03, 11.3, 8]]],
  ['R3', R3, [[21.84, 21.2, 24]]],
  ['R4', R4, [[56, 40, 60], [3.24, 7.2, 4]]],
  ['R5', R5, [[18.15, 19, 20]]],
  ['R6', R6, [[4.86, 10.8, 6]]],
];

const measure = (lines: Line[]) =>
  deriveFloor(plan(lines)).rooms.map((room) => [room.netArea / 1e6, room.netPerimeter / 1e3, room.centreArea / 1e6]);

function expectRooms(actual: number[][], expected: number[][]) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((values, room) => {
    values.forEach((value, index) => {
      expect(Math.abs(value - (expected[room]?.[index] ?? NaN))).toBeLessThan(index === 1 ? 1e-5 : 1e-4);
    });
  });
}

describe('AT-130: reference shapes', () => {
  it.each(REFERENCE)('%s', (_name, lines, expected) => {
    expectRooms(measure(lines), expected);
  });
});

it('AT-131: areas do not depend on wall order, wall direction, rotation or position', async () => {
  await fc.assert(
    fc.property(
      fc.constantFrom(...REFERENCE), fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
      fc.integer({ min: -100_000, max: 100_000 }), fc.integer({ min: -100_000, max: 100_000 }), fc.array(fc.nat(1000), { minLength: 40, maxLength: 40 }),
      ([, lines, expected], angle, dx, dy, random) => {
        let used = 0;
        const next = () => random[(used += 1) % random.length] ?? 0;
        const turn = (x: number, y: number): [number, number] => [
          Math.round((x * Math.cos(angle) - y * Math.sin(angle) + dx) * 1000) / 1000,
          Math.round((x * Math.sin(angle) + y * Math.cos(angle) + dy) * 1000) / 1000,
        ];
        const changed = lines
          .map((line) => ({ line, key: next() }))
          .sort((a, b) => a.key - b.key)
          .map(({ line: [x1, y1, x2, y2, t = 200] }): Line => (next() % 2 ? [...turn(x1, y1), ...turn(x2, y2), t] : [...turn(x2, y2), ...turn(x1, y1), t]));
        expectRooms(measure(changed), expected);
      },
    ),
    { numRuns: 300 },
  );
});

describe('AT-114: wall outlines', () => {
  const footprint = (lines: Line[]) => [...deriveFloor(plan(lines)).walls.values()].reduce((sum, wall) => sum + signedArea(wall.outline), 0) / 1e6;

  it('L corners: outlines fill exactly the space between outer and inner rectangles', () => {
    expect(footprint(R1)).toBeCloseTo(5.2 * 4.2 - 4.8 * 3.8, 9);
  });
  it('T junctions: a partition adds only its own clear length', () => {
    expect(footprint(R2)).toBeCloseTo(3.6 + 0.1 * 3.8, 9);
  });
  it('X junction: the shared square is counted once', () => {
    expect(footprint([[-1000, 0, 0, 0], [0, 0, 1000, 0], [0, -1000, 0, 0], [0, 0, 0, 1000]])).toBeCloseTo(0.4 + 0.4 - 0.04, 9);
  });
  it('a change of thickness on a straight run leaves a step', () => {
    expect(footprint([[0, 0, 1000, 0, 200], [1000, 0, 3000, 0, 100]])).toBeCloseTo(0.2 + 0.2, 9);
  });
  it('a sharp corner is cut flat outside and still leaves no gap', () => {
    // 10 degrees: an uncut point would reach 100 / sin(5°) = 1147 mm, over the limit of 800.
    const angle = (10 * Math.PI) / 180;
    const floor = plan([[0, 0, 5000, 0], [0, 0, 5000 * Math.cos(angle), 5000 * Math.sin(angle)]]);
    const { walls } = deriveFloor(floor);
    const furthest = Math.max(...[...walls.values()].flatMap((wall) => wall.outline).map((p) => (p.x < 0 ? Math.hypot(p.x, p.y) : 0)));
    expect(furthest).toBeLessThanOrEqual(100.0001);
    // Two full walls, less the overlapping kite inside the corner, plus the flat triangle outside it.
    const inside = 100 * (100 / Math.tan(angle / 2));
    const outside = 0.5 * 100 * 100 * Math.sin(Math.PI - angle);
    expect([...walls.values()].reduce((sum, wall) => sum + signedArea(wall.outline), 0)).toBeCloseTo(2 * 5000 * 200 - inside + outside, 3);
  });
  it('outlines and rooms together fill the outer shape', () => {
    for (const [lines, outer] of [[R3, 6.2 * 5.2 - 3 * 2], [R4, 8.2 * 8.2]] as const) {
      const rooms = deriveFloor(plan(lines)).rooms.reduce((sum, room) => sum + room.netArea, 0) / 1e6;
      expect(footprint(lines) + rooms).toBeCloseTo(outer, 6);
    }
  });
});

describe('walls', () => {
  it('reports centreline, face and usable lengths', () => {
    const wall = deriveFloor(plan(R1)).walls.get('w0');
    expect(wall).toMatchObject({ centreLength: 5000, leftLength: 4800, rightLength: 5200, usable: { from: 100, to: 4900 } });
    expect(wall?.leftRoom).not.toBeNull();
    expect(wall?.rightRoom).toBeNull();
  });
  it('places openings through the wall', () => {
    const { openings } = deriveFloor(plan(R1, [{ id: 'd', wallId: 'w0', offset: 500, width: 900 }]));
    expect(openings.get('d')).toMatchObject({ leftNear: { x: 500, y: 100 }, rightFar: { x: 1400, y: -100 } });
  });
  it('gives no area when walls overlap inside the boundary', () => {
    for (const lines of [rectangle(0, 0, 5000, 150), rectangle(0, 0, 150, 150), [...rectangle(0, 0, 3000, 3000), ...rectangle(150, 150, 2000, 2000)]]) {
      expect(deriveFloor(plan(lines)).rooms.at(0)).toMatchObject({ tooNarrow: true, netArea: 0 });
    }
  });
  it('open walls make no room', () => {
    expect(deriveFloor(plan(R1.slice(0, 3))).rooms).toEqual([]);
  });
});

describe('conflicts', () => {
  it('accepts every reference shape', () => {
    for (const [, lines] of REFERENCE) expect(findWallConflict(plan(lines))).toBeNull();
  });
  it.each<[string, Line[], string | null]>([
    ['crossing', [[0, 0, 1000, 0], [500, -500, 500, 500]], 'touching'],
    ['ending on a wall without a vertex', [[0, 0, 1000, 0], [500, 0, 500, 500]], 'touching'],
    ['overlapping in line', [[0, 0, 1000, 0], [500, 0, 1500, 0]], 'touching'],
    ['4 degrees apart', [[0, 0, 1000, 0], [0, 0, 1000, 69.9]], 'angle'],
    ['6 degrees apart', [[0, 0, 1000, 0], [0, 0, 1000, 105.2]], null],
    ['parallel and separate', [[0, 0, 1000, 0], [0, 1, 1000, 1]], null],
  ])('%s', (_name, lines, kind) => {
    expect(findWallConflict(plan(lines))?.kind ?? null).toBe(kind);
  });
});

describe('snapping', () => {
  const floor = plan(R1);
  const all: SnapToggles = { vertex: true, wall: true, alignment: true, angle: true, grid: true };
  const none: SnapToggles = { vertex: false, wall: false, alignment: false, angle: false, grid: false };
  const at = (point: Point, enabled: SnapToggles, from?: Point) =>
    snap({ point, tolerance: 50, vertices: Object.values(floor.vertices), walls: deriveFloor(floor).walls.values(), gridSpacing: 100, enabled, from });

  it('AT-141: a vertex wins over a grid point, a wall and alignment', () => {
    expect(at({ x: 5020, y: 4030 }, all)).toMatchObject({ point: { x: 5000, y: 4000 }, kind: 'vertex' });
  });
  it('AT-142: each kind can be turned off, leaving the next', () => {
    const point = { x: 5020, y: 4030 };
    expect(at(point, { ...all, vertex: false }).kind).toBe('wall');
    expect(at(point, { ...all, vertex: false, wall: false }).kind).toBe('alignment');
    expect(at(point, { ...all, vertex: false, wall: false, alignment: false })).toMatchObject({ kind: 'grid', point: { x: 5000, y: 4000 } });
    expect(at(point, none)).toEqual({ point, kind: null, guides: [] });
  });
  it('lines up one axis and puts the other on the grid', () => {
    expect(at({ x: 7030, y: 4020 }, all)).toMatchObject({ point: { x: 7000, y: 4000 }, kind: 'alignment' });
  });
  it('meets a wall squarely from the start of the drawn wall', () => {
    expect(at({ x: 2530, y: 3980 }, all, { x: 2510, y: 0 })).toMatchObject({ point: { x: 2510, y: 4000 }, kind: 'wall' });
  });
  it('snaps to 15 degree steps', () => {
    const result = at({ x: 11_000, y: 9_010 }, { ...none, angle: true }, { x: 10_000, y: 8_000 });
    expect(result.kind).toBe('angle');
    expect(result.point.x - 10_000).toBeCloseTo(result.point.y - 8_000, 6);
  });
});

describe('hit testing', () => {
  const floor = plan(R2, [{ id: 'd', wallId: 'w0', offset: 500, width: 900 }]);
  const hit = (x: number, y: number) => hitTest(floor, deriveFloor(floor), { x, y }, 20)[0];
  it('finds the smallest thing under the pointer', () => {
    expect(hit(5, 5)).toMatchObject({ kind: 'vertex' });
    expect(hit(900, 60)).toEqual({ kind: 'opening', id: 'd' });
    expect(hit(2000, 60)).toEqual({ kind: 'wall', id: 'w0' });
    expect(hit(1500, 2000)).toMatchObject({ kind: 'room' });
    expect(hit(-500, 2000)).toBeUndefined();
  });
});

describe('image calibration', () => {
  const image = { origin: { x: 1000, y: 2000 }, mmPerPixel: 1, rotation: 0 };
  it('AT-150, AT-151: distance over pixels', () => {
    expect(calibrate(image, { x: 0, y: 0 }, { x: 400, y: 0 }, 3200).mmPerPixel).toBe(8);
    expect(calibrate(image, { x: 0, y: 0 }, { x: 300, y: 400 }, 4000).mmPerPixel).toBe(8);
  });
  it('keeps the first point still and makes the distance exact, at any rotation', () => {
    const turned = { ...image, rotation: 0.7 };
    const [first, second] = [{ x: 120, y: 40 }, { x: 420, y: 440 }];
    const after = calibrate(turned, first, second, 4000);
    const [a, b] = [pixelToPlan(after, first), pixelToPlan(after, second)];
    expect(a.x).toBeCloseTo(pixelToPlan(turned, first).x, 9);
    expect(a.y).toBeCloseTo(pixelToPlan(turned, first).y, 9);
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(4000, 9);
    expect(planToPixel(after, b).x).toBeCloseTo(420, 9);
    expect(planToPixel(after, b).y).toBeCloseTo(440, 9);
  });
});

it('finds the nearest free place for an opening', () => {
  const floor = deriveFloor(plan(R1, [{ id: 'a', wallId: 'w0', offset: 1000, width: 900 }, { id: 'b', wallId: 'w0', offset: 2500, width: 900 }]));
  expect(placeOnWall(floor, 'w0', 0, 900)).toBe(100);
  expect(placeOnWall(floor, 'w0', 1200, 900)).toBe(100);
  expect(placeOnWall(floor, 'w0', 2000, 600)).toBe(1900);
  expect(placeOnWall(floor, 'w0', 2000, 900)).toBe(3400);
  expect(placeOnWall(floor, 'w0', 9000, 900)).toBe(4000);
  expect(placeOnWall(floor, 'w0', 1200, 900, 'a')).toBe(1200);
  expect(placeOnWall(floor, 'w0', 0, 1600)).toBeNull();
});

describe('room label position', () => {
  it('is the centre of a rectangle', () => {
    expect(deriveFloor(plan(R1)).rooms[0]?.label).toEqual({ x: 2500, y: 2000 });
  });
  it('is well inside an L-shape and clear of a hole', () => {
    // The widest circle in R3's net shape has a radius over 1400: half the height of its lower arm.
    const inL = deriveFloor(plan(R3)).rooms[0]?.label ?? { x: 0, y: 0 };
    expect(Math.min(inL.x - 100, inL.y - 100)).toBeGreaterThan(1350);
    expect(hitTest(plan(R3), deriveFloor(plan(R3)), inL, 10)[0]?.kind).toBe('room');
    const aroundHole = deriveFloor(plan(R4)).rooms[0]?.label ?? { x: 4000, y: 4000 };
    expect(Math.max(Math.abs(aroundHole.x - 4000), Math.abs(aroundHole.y - 4000))).toBeGreaterThan(2000);
  });
});
