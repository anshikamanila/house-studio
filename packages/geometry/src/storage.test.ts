import { describe, expect, it } from 'vitest';
import { drawerFronts, layoutStorage, sectionAt, shares, withSection, type Bay, type Section, type StorageShape } from './index.ts';

const bay = (more: Partial<Bay> = {}): Bay => ({ kind: 'bay', fill: 'open', shelves: 0, drawers: [null], door: 'none', ...more });
const shape = (inside: Section, more: Partial<StorageShape> = {}): StorageShape => ({ width: 900, height: 720, board: 18, plinth: 0, top: 0, gap: 3, inside, ...more });
const columns = (...sizes: (number | null)[]): Section => ({ kind: 'split', way: 'columns', parts: sizes.map((size) => ({ size, section: bay() })) });
const widths = (inside: Section, width = 900) => layoutStorage(shape(inside, { width })).cells.map(({ inside: { x0, x1 } }) => x1 - x0);

describe('the inside of a cabinet', () => {
  it('900 wide with 18 mm boards and one divider: 864 inside, two bays of 423', () => {
    expect(widths(bay())).toEqual([864]); // 900 - 2 × 18
    expect(widths(columns(null, null))).toEqual([423, 423]); // (864 - 18) / 2
  });
  it('a fixed bay keeps its width and the rest share what is left', () => {
    expect(widths(columns(300, null))).toEqual([300, 546]); // 864 - 18 - 300
    expect(widths(columns(300, null), 1200)).toEqual([300, 846]); // 300 wider in all, all of it in the free bay
  });
  it('says by how much fixed sizes are too large, or too small if none is free', () => {
    expect(layoutStorage(shape(columns(500, 400))).excess).toBe(54); // 500 + 18 + 400 = 918, and 864 are there
    expect(layoutStorage(shape(columns(400, 400))).excess).toBe(-46); // 818 used
  });
  it('a base and a worktop take their height from the box', () => {
    const { body, cells } = layoutStorage(shape(bay(), { height: 900, plinth: 100, top: 30 }));
    expect([body.z0, body.z1]).toEqual([100, 870]);
    expect([cells[0]?.inside.z0, cells[0]?.inside.z1]).toEqual([118, 852]);
  });
});

describe('drawer fronts', () => {
  const heights = (drawers: (number | null)[]) => {
    const [cell] = layoutStorage(shape(bay({ fill: 'drawers', drawers }))).cells;
    return cell ? drawerFronts(cell, 3).map(({ z0, z1 }) => Math.round((z1 - z0) * 1e6) / 1e6) : [];
  };
  it('three equal fronts in 720 with gaps of 3 are 238 high each', () => {
    expect(heights([null, null, null])).toEqual([238, 238, 238]); // (720 - 2 × 3) / 3
  });
  it('with one of 300 the others are 207', () => {
    expect(heights([300, null, null])).toEqual([300, 207, 207]); // (714 - 300) / 2
  });
  it('fixed fronts that do not fit are reported', () => {
    expect(layoutStorage(shape(bay({ fill: 'drawers', drawers: [400, 400] }))).excess).toBe(83); // 803 needed, 720 there
  });
});

it('shares out a length and never gives less than nothing', () => {
  expect(shares(100, 10, [null, null])).toEqual({ sizes: [45, 45], excess: 0 });
  expect(shares(100, 0, [120, null])).toEqual({ sizes: [120, 0], excess: 40 }); // 20 over, and a bay needs at least 20
});

it('finds and changes one section and leaves the others alone', () => {
  const inside = columns(300, null);
  const next = withSection(inside, [1], () => bay({ fill: 'shelves', shelves: 3 }));
  expect(sectionAt(next, [1])).toMatchObject({ fill: 'shelves', shelves: 3 });
  expect(sectionAt(next, [0])).toBe(sectionAt(inside, [0]));
});
