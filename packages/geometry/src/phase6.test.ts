import { describe, expect, it } from 'vitest';
import {
  areasOverlap, cellsArea, clearWidth, columnRing, cutAway, deriveFloor, deriveStair, doorLeaves, insideCells, isSimple, joinedCells, outsideCells, panels, platformSteps, shapeRing, signedArea,
  type DoorShape, type DoorType, type Point,
} from './index.ts';

const at = (x: number, y: number): Point => ({ x, y });
const box = (x0: number, y0: number, x1: number, y1: number) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];

describe('areas', () => {
  it('takes a shape out of an area, and leaves an area it does not reach alone', () => {
    const cells = [box(0, 0, 10, 10)];
    expect(cellsArea(cutAway(cells, box(2, 3, 5, 7)))).toBeCloseTo(88, 9);
    expect(cellsArea(cutAway(cells, box(-5, 3, 5, 7)))).toBeCloseTo(80, 9);
    expect(cutAway(cells, box(20, 0, 30, 10))).toEqual(cells);
    expect(cutAway(cells, box(-1, -1, 11, 11))).toEqual([]);
  });
  it('divides a shape that is not convex, and what is around it', () => {
    const arrow = [at(0, 0), at(4, 2), at(8, 0), at(4, 8)]; // 32 less a triangle of 8 at the bottom
    expect(cellsArea(insideCells(arrow))).toBeCloseTo(24, 9);
    expect(cellsArea(outsideCells(arrow, { minX: 0, maxX: 8, minY: 0, maxY: 8 }))).toBeCloseTo(40, 9);
  });
  it('tells touching from overlapping, and simple outlines from crossed ones', () => {
    expect(areasOverlap([box(0, 0, 1000, 1000)], [box(1000, 0, 2000, 1000)])).toBe(false);
    expect(areasOverlap([box(0, 0, 1000, 1000)], [box(999, 0, 2000, 1000)])).toBe(true);
    expect(isSimple(box(0, 0, 10, 10))).toBe(true);
    expect(isSimple([at(0, 0), at(10, 10), at(10, 0), at(0, 10)])).toBe(false);
  });
});

describe('AT-602: shapes of cut-outs', () => {
  it('have the right areas', () => {
    // 1000 wide and 2000 high: a rectangle of 1000 x 1500 under half a circle of radius 500
    expect(signedArea(shapeRing({ type: 'arch' }, 1000, 2000))).toBeGreaterThan(1_892_699 - 700);
    expect(signedArea(shapeRing({ type: 'arch' }, 1000, 2000))).toBeLessThanOrEqual(1_892_700);
    expect(Math.abs(signedArea(shapeRing({ type: 'ellipse' }, 1200, 800)) - 753_982)).toBeLessThan(0.5 * 3200);
    const triangle = { type: 'polygon' as const, points: [at(0, 0), at(1, 0), at(0.5, 1)] };
    expect(signedArea(shapeRing(triangle, 900, 600))).toBeCloseTo(270_000, 6);
  });
  it('have curves within 0.5 mm', () => {
    const ring = shapeRing({ type: 'ellipse' }, 3000, 3000);
    ring.forEach((a, index) => {
      const b = ring[(index + 1) % ring.length] ?? a;
      expect(1500 - Math.hypot((a.x + b.x) / 2 - 1500, (a.y + b.y) / 2 - 1500)).toBeLessThanOrEqual(0.5 + 1e-9);
    });
  });
  it('leave the rest of the wall covered', () => {
    const ring = shapeRing({ type: 'polygon', points: [at(0, 0), at(1, 0), at(0.5, 1)] }, 1000, 1000).map((p) => at(p.x + 500, p.y + 200));
    // 3000 x 2700 less a triangle of 0.5 m²
    expect(cellsArea(panels(3000, 0, 2700, [{ u: 500, width: 1000, bottom: 200, top: 1200, ring }]))).toBeCloseTo(7_600_000, 3);
    // Up to 700 the triangle has a width of 1000 narrowing to 500, over 500: 0.375 m²
    expect(cellsArea(panels(3000, 0, 700, [{ u: 500, width: 1000, bottom: 200, top: 1200, ring }]))).toBeCloseTo(2_100_000 - 375_000, 3);
  });
});

describe('AT-605: doors', () => {
  const door = (type: DoorType, change: Partial<DoorShape> = {}): DoorShape => ({ type, width: 1000, height: 2100, hinge: 'start', side: 'left', thickness: 200, ...change });
  it('have the right clear width between frames of 50 with leaves of 40', () => {
    const widths = (['hinged', 'double', 'french', 'sliding', 'folding', 'pivot', 'pocket'] as const).map((type) => Math.round(clearWidth(door(type)) * 1000) / 1000);
    // 900 between the frames, less one leaf, two leaves, none, two folded, a pivot at 100 and half a leaf, none
    expect(widths).toEqual([860, 820, 820, 900, 820, 780, 900]);
  });
  it('are the same width whichever way they open', () => {
    for (const type of ['hinged', 'folding', 'pivot', 'sliding'] as const) {
      expect(clearWidth(door(type, { hinge: 'end', side: 'right' }))).toBeCloseTo(clearWidth(door(type)), 9);
    }
  });
  it('open to the chosen side from the chosen end', () => {
    const [left] = doorLeaves(door('hinged'), 1);
    expect(left?.to).toMatchObject({ y: 1000 }); // 100 to the face and 900 of leaf
    const [right] = doorLeaves(door('hinged', { hinge: 'end', side: 'right' }), 1);
    expect(right?.from).toEqual({ x: 950, y: -100 });
    expect(right?.to.y).toBeCloseTo(-1000, 9);
    const [pocket] = doorLeaves(door('pocket', { hinge: 'end' }), 1);
    expect([pocket?.from.x, pocket?.to.x]).toEqual([1850, 950]);
  });
});

describe('joined areas', () => {
  it('has no corner of one part in the middle of the side of another', () => {
    // The left half is one part and the right half is two, so (5, 5) lies on the left half's side.
    const cells = [box(0, 0, 5, 10), box(5, 0, 10, 5), box(5, 5, 10, 10)];
    const joined = joinedCells(cells);
    expect(cellsArea(joined)).toBeCloseTo(100, 9);
    const middle = at(5, 5);
    for (const cell of joined) {
      cell.forEach((a, index) => {
        const b = cell[(index + 1) % cell.length] ?? a;
        const across = (b.x - a.x) * (middle.y - a.y) - (b.y - a.y) * (middle.x - a.x);
        const between = (middle.x - a.x) * (middle.x - b.x) + (middle.y - a.y) * (middle.y - b.y) < 0;
        expect(across === 0 && between).toBe(false);
      });
    }
    expect(joinedCells([box(0, 0, 5, 10)])).toEqual([box(0, 0, 5, 10)]);
  });
});

describe('low partitions', () => {
  const plan = (low: boolean) => {
    const corners = { a: at(0, 0), b: at(2500, 0), c: at(5000, 0), d: at(5000, 4000), e: at(2500, 4000), f: at(0, 4000) };
    const wall = (id: string, startId: string, endId: string, thickness = 200, dividesRooms = true) => ({ id, startId, endId, thickness, dividesRooms });
    return {
      vertices: Object.fromEntries(Object.entries(corners).map(([id, p]) => [id, { id, ...p }])),
      walls: Object.fromEntries([wall('1', 'a', 'b'), wall('2', 'b', 'c'), wall('3', 'c', 'd'), wall('4', 'd', 'e'), wall('5', 'e', 'f'), wall('6', 'f', 'a'), wall('p', 'b', 'e', 100, !low)].map((each) => [each.id, each])),
      openings: {},
    };
  };
  it('AT-603: stand in a room without dividing it', () => {
    expect(deriveFloor(plan(false)).rooms).toHaveLength(2);
    const { rooms, walls } = deriveFloor(plan(true));
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.netArea).toBeCloseTo(18_240_000 - 100 * 3800, 3);
    expect(rooms[0]?.footprints).toHaveLength(1);
    // The name is written beside it, not on it: at least half its thickness from its centreline at x = 2500.
    expect(Math.abs((rooms[0]?.label.x ?? 2500) - 2500)).toBeGreaterThan(50);
    // The walls it meets run past it, and it stops at their faces.
    expect(walls.get('1')?.leftLength).toBeCloseTo(2400, 9);
    expect(walls.get('p')?.leftLength).toBeCloseTo(3800, 9);
    expect(walls.get('p')?.leftRoom).toBe(rooms[0]);
    // An opening still may not run into the end of the partition.
    expect(walls.get('1')?.usable).toEqual({ from: 100, to: 2450 });
  });
});

describe('AT-609: stairs', () => {
  const stair = { at: at(1000, 1000), rotation: 0, width: 900, risers: 15, going: 250, rise: 2700, turn: 'none' as const, after: 6 };
  it('have equal risers that add up', () => {
    const { treads, riser, length, outline } = deriveStair(stair);
    expect([riser, treads.length, length]).toEqual([180, 14, 3500]);
    expect(treads.at(-1)?.level).toBe(2520);
    expect(signedArea(outline)).toBeCloseTo(3500 * 900, 6);
  });
  it('turn at a landing', () => {
    const { treads, length, outline, parts } = deriveStair({ ...stair, turn: 'right' });
    // Six steps, a landing of 900, then seven steps: again 14 levels
    expect([treads.length, length]).toEqual([14, 6 * 250 + 900 + 7 * 250]);
    expect(signedArea(outline)).toBeCloseTo((1500 + 900 + 1750) * 900, 6);
    expect(cellsArea(parts)).toBeCloseTo((1500 + 900 + 1750) * 900, 6);
    expect(Math.min(...outline.map((p) => p.y))).toBeCloseTo(1000 - 450 - 1750, 6); // to the right of the way up
  });
});

describe('platforms and columns', () => {
  it('AT-607: has steps of equal height outside a raised area', () => {
    const steps = platformSteps(box(0, 0, 2000, 1800), 450, { side: 0, risers: 3, going: 300, width: 1000 });
    expect(steps.map((step) => step.level)).toEqual([300, 150]);
    expect(steps[1]?.ring.map((p) => p.y).sort((a, b) => a - b)).toEqual([-600, -600, -300, -300]);
  });
  it('has steps inside a sunken one', () => {
    const steps = platformSteps(box(0, 0, 2000, 1800), -400, { side: 0, risers: 2, going: 300, width: null });
    expect(steps).toHaveLength(1);
    expect(steps[0]?.level).toBe(-200);
    expect(steps[0]?.ring).toHaveLength(4);
    expect(signedArea(steps[0]?.ring ?? [])).toBe(600_000);
    expect(Math.min(...(steps[0]?.ring ?? []).map((p) => p.y))).toBe(0);
  });
  it('turns a column about its middle', () => {
    const ring = columnRing({ at: at(100, 100), rotation: 90, section: { type: 'rectangle', width: 400, depth: 200 } });
    expect(Math.max(...ring.map((p) => p.y))).toBeCloseTo(300, 9);
    expect(signedArea(ring)).toBeCloseTo(80_000, 6);
  });
});
