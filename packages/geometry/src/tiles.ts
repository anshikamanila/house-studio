import { EPS_LENGTH } from './tolerance.ts';
import { clipToBox } from './triangles.ts';
import { boundsOf, signedArea, type Bounds, type Point } from './vec.ts';

export type TilePattern = 'grid' | 'half' | 'third' | 'herringbone';

export interface TileSpec {
  width: number;
  height: number;
  joint: number;
  pattern: TilePattern;
  /** Anticlockwise, in degrees. */
  rotation: number;
  /** Against an edge, or with a tile or a joint in the middle. Or the first tile's lower left corner. */
  origin: { x: 'left' | 'right' | 'tile' | 'joint'; y: 'bottom' | 'top' | 'tile' | 'joint' } | { at: Point };
}

export interface TilePiece {
  /** Convex parts that together make the visible piece. */
  parts: Point[][];
  /** The whole tile's lower left corner and turn, for placing its texture. */
  corner: Point;
  turned: boolean;
  whole: boolean;
  area: number;
  /** The smaller side of the box around the piece, measured along the tile. */
  narrowest: number;
}

export interface TileLayout {
  pieces: TilePiece[];
  whole: number;
  cut: number;
  /** Cut pieces narrower than the limit. */
  slivers: number;
  /** Smallest cut, or null if nothing is cut. */
  smallest: number | null;
  /** True if there would be more tiles than can be worked out. Nothing else is filled in then. */
  tooMany: boolean;
}

export const MAX_TILES = 20_000;

/**
 * Lays tiles over a surface given as convex cells that do not overlap. Every tile is a rectangle along
 * the axes once the surface is turned back by the rotation, so all cutting happens there.
 */
export function layTiles(cells: readonly (readonly Point[])[], spec: TileSpec, sliverLimit: number): TileLayout {
  const angle = (spec.rotation * Math.PI) / 180;
  const turn = quarter(spec.rotation) ?? { cos: Math.cos(angle), sin: Math.sin(angle) };
  const toLocal = ({ x, y }: Point): Point => ({ x: x * turn.cos + y * turn.sin, y: y * turn.cos - x * turn.sin });
  const toSurface = ({ x, y }: Point): Point => ({ x: x * turn.cos - y * turn.sin, y: x * turn.sin + y * turn.cos });
  const local = cells.map((cell) => cell.map(toLocal)).flatMap((ring) => {
    const bounds = boundsOf(ring);
    return bounds ? [{ ring, bounds }] : [];
  });
  const all = boundsOf(local.flatMap(({ ring }) => ring));
  const empty: TileLayout = { pieces: [], whole: 0, cut: 0, slivers: 0, smallest: null, tooMany: false };
  if (!all) return empty;
  const step = { x: spec.width + spec.joint, y: spec.height + spec.joint };
  if (((all.maxX - all.minX) * (all.maxY - all.minY)) / (step.x * step.y) > MAX_TILES) return { ...empty, tooMany: true };

  const start = 'at' in spec.origin ? toLocal(spec.origin.at) : startOf(all, spec, spec.origin);
  const result = { ...empty };
  for (const tile of tilesOver(all, start, spec)) {
    const full = tile.width * tile.height;
    const parts: Point[][] = [];
    let area = 0;
    for (const { ring, bounds } of local) {
      if (bounds.minX >= tile.x + tile.width || bounds.maxX <= tile.x || bounds.minY >= tile.y + tile.height || bounds.maxY <= tile.y) continue;
      const part = clipToBox(ring, tile.x, tile.y, tile.x + tile.width, tile.y + tile.height);
      const size = part.length > 2 ? signedArea(part) : 0;
      if (size <= 1e-6) continue;
      parts.push(part);
      area += size;
    }
    // Contact along a line is not a piece.
    if (area <= EPS_LENGTH * Math.max(tile.width, tile.height)) continue;
    const whole = full - area <= EPS_LENGTH * (tile.width + tile.height);
    const box = boundsOf(parts.flat());
    const narrowest = whole || !box ? Math.min(tile.width, tile.height) : Math.min(box.maxX - box.minX, box.maxY - box.minY);
    const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x = 0, y = 0]) => ({ x: tile.x + x * tile.width, y: tile.y + y * tile.height }));
    result.pieces.push({
      parts: (whole ? [corners] : parts).map((part) => part.map(toSurface)), corner: toSurface({ x: tile.x, y: tile.y }), turned: tile.turned, whole, area, narrowest,
    });
    if (whole) result.whole += 1;
    else {
      result.cut += 1;
      if (narrowest < sliverLimit - EPS_LENGTH) result.slivers += 1;
      result.smallest = Math.min(result.smallest ?? Infinity, narrowest);
    }
  }
  return result;
}

/** Exact values, so that square layouts have no rounding noise. */
function quarter(degrees: number) {
  const [cos, sin] = ({ 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] } as Record<number, [number, number]>)[((degrees % 360) + 360) % 360] ?? [];
  return cos === undefined || sin === undefined ? null : { cos, sin };
}

function startOf(all: Bounds, spec: TileSpec, origin: { x: string; y: string }): Point {
  const pick = (put: string, low: number, high: number, size: number) => {
    if (put === 'left' || put === 'bottom') return low;
    if (put === 'right' || put === 'top') return high - size;
    return (low + high) / 2 + (put === 'tile' ? -size / 2 : spec.joint / 2);
  };
  return { x: pick(origin.x, all.minX, all.maxX, spec.width), y: pick(origin.y, all.minY, all.maxY, spec.height) };
}

interface Placed { x: number; y: number; width: number; height: number; turned: boolean }

function* tilesOver(all: Bounds, start: Point, { width, height, joint, pattern }: TileSpec): Generator<Placed> {
  const [w, h] = [width + joint, height + joint];
  const touches = (tile: Placed) => tile.x < all.maxX && tile.x + tile.width > all.minX && tile.y < all.maxY && tile.y + tile.height > all.minY;
  if (pattern !== 'herringbone') {
    const parts = { grid: 1, half: 2, third: 3 }[pattern];
    for (let row = Math.floor((all.minY - start.y) / h); start.y + row * h < all.maxY; row += 1) {
      const shift = ((((row % parts) + parts) % parts) * w) / parts;
      for (let column = Math.floor((all.minX - start.x - shift) / w); start.x + shift + column * w < all.maxX; column += 1) {
        const tile = { x: start.x + shift + column * w, y: start.y + row * h, width, height, turned: false };
        if (touches(tile)) yield tile;
      }
    }
    return;
  }
  // One flat and one upright tile make an L. It repeats along (h, h) and along (w, -w).
  const corners = [[all.minX, all.minY], [all.maxX, all.minY], [all.maxX, all.maxY], [all.minX, all.maxY]].map(([x = 0, y = 0]) => ({ x: x - start.x, y: y - start.y }));
  const across = corners.map(({ x, y }) => (x - y) / (2 * w));
  const up = corners.map(({ x, y }) => (x + y) / (2 * h));
  const reach = Math.ceil(w / h) + 2;
  for (let m = Math.floor(Math.min(...across)) - 2; m <= Math.max(...across) + 2; m += 1) {
    for (let k = Math.floor(Math.min(...up)) - reach; k <= Math.max(...up) + reach; k += 1) {
      const [x, y] = [start.x + k * h + m * w, start.y + k * h - m * w];
      for (const tile of [{ x, y, width, height, turned: false }, { x: x + w, y: y + h - w, width: height, height: width, turned: true }]) {
        if (touches(tile)) yield tile;
      }
    }
  }
}
