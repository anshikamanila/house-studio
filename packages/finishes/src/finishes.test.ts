import { deriveFloor, layTiles, triangulate, wallRun, type TileSpec } from '@house/geometry';
import { BARE_FACE, activeRooms, createProject, execute, type Command, type Finish, type Floor, type FloorId, type Project, type RoomId, type Tiling, type WallId } from '@house/model';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  PAINTS, STARTERS, bestCentring, ceramic, countTiles, layoutOf, newTiling, paint, parseColour, plainFinish, rgbOf, roomFaces, schedule, surfaceFor, surfacesOf,
} from './index.ts';

const FLOOR: FloorId = 'floor_1';
let project: Project;
let n = 0;
const act = (command: Command) => {
  const result = execute(project, command, () => String((n += 1)));
  if (!result.ok) throw new Error(result.error.message);
  project = result.project;
};
const floor = (): Floor => {
  const found = project.floors[FLOOR];
  if (!found) throw new Error('no floor');
  return found;
};
const draw = (...points: [number, number][]) => {
  act({ type: 'walls.add', floorId: FLOOR, thickness: 200, height: 2700, segments: points.slice(1).map(([x, y], i) => ({ from: { x: points[i]?.[0] ?? 0, y: points[i]?.[1] ?? 0 }, to: { x, y } })) });
};
const wallAt = (x: number, y: number): WallId => {
  const found = [...deriveFloor(floor()).walls.values()].find((wall) => (wall.start.x + wall.end.x) / 2 === x && (wall.start.y + wall.end.y) / 2 === y);
  if (!found) throw new Error('no wall');
  return found.id as WallId;
};
const room = (): RoomId => {
  const [id] = activeRooms(floor()).keys();
  if (!id) throw new Error('no room');
  return id;
};
const inside = (wallId: WallId) => {
  const face = roomFaces(floor(), room()).find((each) => each.wallId === wallId);
  if (!face) throw new Error('no face');
  return face;
};
const oak = STARTERS[0] ?? paint('#ffffff');
const tile = (change: Partial<Tiling> = {}): Tiling => ({ ...newTiling(oak.id, 'floor'), width: 597, height: 597, ...change });
const tileFloor = (finish: Finish) => {
  act({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'floor', roomId: room() }], finish });
  const surface = surfaceFor(floor(), { on: 'floor', roomId: room() }, []);
  const layout = surface && layoutOf(floor(), surface);
  if (!surface || !layout) throw new Error('no layout');
  return { surface, layout };
};

beforeEach(() => {
  n = 0;
  project = createProject({ name: 'House', now: new Date(0), unique: () => String((n += 1)) });
  act({ type: 'material.set', material: oak });
  draw([0, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 0]); // R1: 4800 x 3800 inside
});

describe('tiles on the floor of R1, 597 x 597 with 3 mm joints', () => {
  it('AT-800: with a tile in the middle both ways', () => {
    const { layout } = tileFloor(tile());
    // Across: 7 whole tiles take 4197, and 603 is left: two cuts of 298.5. Up: 5 whole take 2997; two cuts of 398.5.
    expect([layout.whole, layout.cut, layout.pieces.length]).toEqual([35, 28, 63]);
    const widths = new Set(layout.pieces.filter((piece) => !piece.whole).map((piece) => Math.round(piece.narrowest * 10) / 10));
    expect([...widths].sort()).toEqual([298.5, 398.5]);
  });
  it('AT-801: with a joint in the middle both ways', () => {
    const { layout } = tileFloor(tile({ origin: { at: 'surface', x: 'joint', y: 'joint' } }));
    // Across: 8 tiles are 4797, so whole ones fit in 4800. Up: 6 whole take 3597, leaving 98.5 at each end.
    expect([layout.whole, layout.cut, layout.slivers]).toEqual([48, 16, 16]);
    expect(layout.smallest).toBeCloseTo(98.5, 6);
  });
  it('AT-802: with spare and boxes', () => {
    const { surface, layout } = tileFloor(tile({ sparePercent: 10, boxSize: 6 }));
    expect(countTiles(surface, layout)).toMatchObject({ pieces: 63, withSpare: 70, boxes: 12 });
  });
  it('does not add a tile through rounding', () => {
    const { surface } = tileFloor(tile({ sparePercent: 10 }));
    expect(countTiles(surface, { whole: 100, cut: 0, slivers: 0, smallest: null })?.withSpare).toBe(110);
  });
  it('AT-804: stays centred when the room is resized', () => {
    tileFloor(tile());
    act({ type: 'wall.move', floorId: FLOOR, wallId: wallAt(5000, 2000), sideways: -600 }); // 600 further out
    const surface = surfaceFor(floor(), { on: 'floor', roomId: room() }, []);
    const layout = surface && layoutOf(floor(), surface);
    expect(surface?.area).toBeCloseTo(5400 * 3800, 3);
    // Across: 9 whole tiles take 5397, and a joint covers the 1.5 at each end. Up: 5 whole rows and 2 cut ones.
    expect([layout?.whole, layout?.cut]).toEqual([45, 18]);
  });
  it('AT-806: starts at an edge, a typed point and a chosen wall', () => {
    const starts = (change: Partial<Tiling>, x: number, y: number) => {
      const { layout } = tileFloor(tile(change));
      return layout.pieces.some((piece) => Math.abs(piece.corner.x - x) < 0.001 && Math.abs(piece.corner.y - y) < 0.001 && piece.whole);
    };
    expect(starts({ origin: { at: 'surface', x: 'left', y: 'bottom' } }, 100, 100)).toBe(true);
    expect(starts({ origin: { at: 'surface', x: 'right', y: 'top' } }, 4900 - 597, 3900 - 597)).toBe(true);
    expect(starts({ origin: { at: 'point', x: 250, y: 400 } }, 350, 500)).toBe(true);
    // Along the lower wall, from its left end seen from outside.
    expect(starts({ origin: { at: 'wall', wallId: wallAt(2500, 0) } }, 100, 100)).toBe(true);
  });
  it('offers the centring with the fewest narrow cuts', () => {
    const { surface } = tileFloor(tile({ origin: { at: 'surface', x: 'joint', y: 'joint' } }));
    // A joint across needs no cuts there; a tile in the middle up the room leaves 398.5.
    expect(bestCentring(surface)).toEqual({ x: 'joint', y: 'tile' });
  });
});

it('AT-803: every pattern covers every shape exactly, at any angle', () => {
  const shapes: [number, number][][] = [
    [[0, 0], [4800, 0], [4800, 3800], [0, 3800]],
    [[0, 0], [6000, 0], [6000, 2000], [2500, 2000], [2500, 5000], [0, 5000]],
    [[0, 0], [5000, 0], [6200, 2300], [3000, 4700], [-900, 2600]],
  ];
  for (const shape of shapes) {
    const ring = shape.map(([x, y]) => ({ x, y }));
    const area = ring.reduce((sum, a, i) => { const b = ring[(i + 1) % ring.length] ?? a; return sum + (a.x * b.y - b.x * a.y) / 2; }, 0);
    for (const pattern of ['grid', 'half', 'third', 'herringbone'] as const) {
      for (const rotation of [0, 45, 90, 17]) {
        const spec: TileSpec = { width: 600, height: 200, joint: 0, pattern, rotation, origin: { x: 'tile', y: 'joint' } };
        const covered = layTiles(triangulate([ring]), spec, 0).pieces.reduce((sum, piece) => sum + piece.area, 0);
        // Without joints, an equal area means no gaps and no overlaps, because no piece leaves the shape.
        expect(Math.abs(covered - area) / 1e6, `${pattern} ${rotation}`).toBeLessThan(0.0001);
        const jointed = layTiles(triangulate([ring]), { ...spec, joint: 4 }, 0).pieces.reduce((sum, piece) => sum + piece.area, 0);
        // One tile and its joints take 604 x 204, of which 600 x 200 is tile.
        expect(jointed / area).toBeGreaterThan(((600 * 200) / (604 * 204)) * 0.985);
        expect(jointed / area).toBeLessThan(((600 * 200) / (604 * 204)) * 1.015);
      }
    }
  }
});

describe('walls', () => {
  it('AT-700 and 701: paints one side, and leaves out windows', () => {
    const wallId = wallAt(2500, 4000);
    const white = paint('#f3efe6');
    act({ type: 'material.set', material: white });
    act({ type: 'opening.add', floorId: FLOOR, wallId, kind: 'window', offset: 1900, width: 1200, height: 1000, sill: 900 });
    act({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'wall', ...inside(wallId) }], finish: plainFinish(white.id) });
    const surfaces = surfacesOf(floor(), []);
    expect(surfaces).toHaveLength(1);
    expect((surfaces[0]?.area ?? 0) / 1e6).toBeCloseTo(11.76, 9);
    const wall = floor().walls[wallId];
    expect(wall?.[inside(wallId).side === 'left' ? 'right' : 'left']).toEqual(BARE_FACE);
  });
  it('AT-805: tiles are cut around a window', () => {
    const wallId = wallAt(2500, 4000);
    act({ type: 'opening.add', floorId: FLOOR, wallId, kind: 'window', offset: 1900, width: 1200, height: 1000, sill: 900 });
    act({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'wall', ...inside(wallId) }], finish: { ...newTiling(oak.id, 'wall'), joint: { width: 0, colour: '#ffffff' } } });
    const [surface] = surfacesOf(floor(), []);
    const layout = surface && layoutOf(floor(), surface);
    const parts = layout?.pieces.flatMap((piece) => piece.parts) ?? [];
    expect((layout?.pieces.reduce((sum, piece) => sum + piece.area, 0) ?? 0) / 1e6).toBeCloseTo(11.76, 6);
    // The window is 1800 to 3000 along the inside face, whichever way it is read.
    expect(parts.every((part) => part.every((p) => !(p.x > 1800.01 && p.x < 2999.99 && p.y > 900.01 && p.y < 1899.99)))).toBe(true);
  });
  it('stops at the ceiling, and a strip replaces the finish behind it', () => {
    const face = inside(wallAt(2500, 0));
    act({ type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'wall', ...face }], finish: plainFinish(oak.id) });
    act({ type: 'room.setCeiling', floorId: FLOOR, roomId: room(), height: 2400 });
    act({ type: 'band.add', floorId: FLOOR, faces: [face], bottom: 900, height: 600, finish: newTiling(oak.id, 'wall') });
    const areas = surfacesOf(floor(), []).map((surface) => surface.area / 1e6).sort();
    expect(areas[0]).toBeCloseTo(4.8 * 0.6, 9);
    expect(areas[1]).toBeCloseTo(4.8 * 1.8, 9);
  });
  it('AT-501: walls in one line with one finish make one surface', () => {
    draw([2000, 0], [2000, 4000]); // divides the lower and upper walls
    const [left, right] = [wallAt(1000, 0), wallAt(3500, 0)];
    const outside = [left, right].map((wallId) => ({ wallId, side: deriveFloor(floor()).walls.get(wallId)?.leftRoom ? 'right' as const : 'left' as const }));
    act({ type: 'finish.set', floorId: FLOOR, surfaces: outside.map((face) => ({ on: 'wall', ...face })), finish: newTiling(oak.id, 'wall') });
    expect(surfacesOf(floor(), [])).toHaveLength(1);
    expect(surfacesOf(floor(), [])[0]?.area).toBeCloseTo(5200 * 2700, 3);
    const [face] = outside;
    expect(face && wallRun(deriveFloor(floor()).walls, face.wallId, face.side)?.length).toBeCloseTo(5200, 6);
  });
});

describe('library and colours', () => {
  it('AT-703: reads HEX and RGB', () => {
    expect(rgbOf('#1560cc')).toEqual([21, 96, 204]);
    expect(['#1560CC', '1560cc', '21, 96, 204', 'rgb(21 96 204)'].map(parseColour)).toEqual(Array(4).fill('#1560cc'));
    expect(parseColour('#16c')).toBe('#1166cc');
    expect(['', '#12', '256, 0, 0', 'blue'].map(parseColour)).toEqual([null, null, null, null]);
  });
  it('has only materials that the project accepts, with different IDs', () => {
    const all = [...STARTERS, ...PAINTS, ceramic('#1560CC')];
    for (const material of all) act({ type: 'material.set', material });
    expect(new Set(all.map((material) => material.id)).size).toBe(all.length);
  });
  it('lists every finish with its quantity', () => {
    tileFloor(tile());
    expect(schedule(project)).toMatchObject([{ on: 'floor', area: 18_240_000, count: { withSpare: 70 }, tile: { width: 597, height: 597 } }]);
  });
});
