import { faceBase, holesOn, openingRing, openingsOn } from '@house/finishes';
import {
  clip, clipToBox, deriveFloor, distance, dot, faceOf, insideCells, leftOf, panels, signedArea, sliceAlong, subtract, triangulate,
  type DerivedWall, type Hole, type Point, type Span,
} from '@house/geometry';
import type { Floor, GlassSpec, Opening, OpeningId, Wall, WallId } from '@house/model';
import { addPolygon, addPrism, lift, newMesh, type Mesh, type Vec3 } from './mesh.ts';

interface Cut { opening: Opening; ring: Point[]; cells: Point[][]; /** Across the wall, with left positive. */ from: number; to: number }

function cutOf(opening: Opening, thickness: number): Cut {
  const ring = openingRing(opening);
  const half = thickness / 2;
  const niche = opening.kind === 'cutout' ? opening.spec.niche : null;
  return {
    opening, ring, cells: insideCells(ring),
    from: niche?.side === 'left' ? half - niche.depth : -half,
    to: niche?.side === 'right' ? niche.depth - half : half,
  };
}

/** Where an opening passes through a level: it is open just below it (`down`) or just above. */
function gapsAt(cut: Cut, level: number, down: boolean): Span[] {
  const spans = cut.cells.flatMap((cell) => {
    const part = down ? clipToBox(cell, -1e9, -1e9, 1e9, level) : clipToBox(cell, -1e9, level, 1e9, 1e9);
    if (part.length < 3 || signedArea(part) < 1e-6) return [];
    const xs = part.filter((p) => Math.abs(p.y - level) < 1e-6).map((p) => p.x);
    return xs.length > 1 && Math.max(...xs) - Math.min(...xs) > 1e-6 ? [{ from: Math.min(...xs), to: Math.max(...xs) }] : [];
  }).sort((a, b) => a.from - b.from);
  const merged: Span[] = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span.from - last.to < 1e-6) last.to = Math.max(last.to, span.to);
    else merged.push({ ...span });
  }
  return merged;
}

/** The inside of an opening: its sides and, for a niche, its back. */
function addLining(mesh: Mesh, wall: DerivedWall, cut: Cut, height: number) {
  const left = leftOf(wall.direction);
  const at = ({ x, y }: Point, across: number): Vec3 => lift({ x: wall.start.x + wall.direction.x * x + left.x * across, y: wall.start.y + wall.direction.y * x + left.y * across }, y);
  cut.ring.forEach((a, index) => {
    const b = cut.ring[(index + 1) % cut.ring.length] ?? a;
    // Along the floor or the top of the wall the opening is simply open.
    if (Math.abs(a.y - b.y) < 1e-9 && (a.y < 1e-9 || a.y > height - 1e-9)) return;
    const ends = [a, b].map((p, i) => {
      const other = i === 0 ? b : a;
      const y = Math.min(height, Math.max(0, p.y));
      return y === p.y ? p : { x: p.x + ((other.x - p.x) * (y - p.y)) / (other.y - p.y), y };
    });
    const [p, q] = ends;
    if (!p || !q || (a.y >= height && b.y >= height)) return;
    if (distance(p, q) < 1e-9) return;
    addPolygon(mesh, [at(q, cut.from), at(q, cut.to), at(p, cut.to), at(p, cut.from)], [{ x: 0, y: q.y }, { x: cut.to - cut.from, y: q.y }, { x: cut.to - cut.from, y: p.y }, { x: 0, y: p.y }]);
  });
  const niche = cut.opening.kind === 'cutout' ? cut.opening.spec.niche : null;
  if (!niche) return;
  for (const cell of cut.cells) {
    const seen = clipToBox(cell, -1e9, -1e9, 1e9, height);
    const ring = niche.side === 'left' ? [...seen].reverse() : seen;
    addPolygon(mesh, ring.map((p) => at(p, niche.side === 'left' ? cut.from : cut.to)), ring);
  }
}

/** The inside of one opening alone, for a cut-out that has its own material. */
export function liningMesh(floor: Floor, opening: Opening, cut = Infinity): Mesh {
  const mesh = newMesh();
  const wall = deriveFloor(floor).walls.get(opening.wallId);
  const height = Math.min(floor.walls[opening.wallId]?.height ?? 0, cut);
  if (wall && opening.sill < height) addLining(mesh, wall, cutOf(opening, wall.thickness), height);
  return mesh;
}

/** A wall as a closed solid with its openings cut out. `cut` shows only the part below a height. `bare` leaves out linings that are drawn apart. */
export function wallSolid(floor: Floor, wall: DerivedWall, cut = Infinity, bare = false): Mesh {
  const mesh = newMesh();
  const stored = floor.walls[wall.id as WallId];
  // The walls that meet here already cover all of a wall shorter than its junctions.
  if (!stored || stored.construction === 'glass' || signedArea(wall.outline) <= 0) return mesh;
  const height = Math.min(stored.height, cut);
  const cuts = openingsOn(floor, wall.id).filter((opening) => opening.sill < height).map((opening) => cutOf(opening, wall.thickness));

  // Above and below, the outline is interrupted by openings that reach that far.
  // A cut wall has a dark top, as in a drawing of a section.
  const shade = cut < stored.height ? 0.3 : 0.9;
  const left = leftOf(wall.direction);
  const across = (p: Point) => dot(subtract(p, wall.start), left);
  const cap = (level: number, up: boolean) => {
    const add = (ring: Point[]) => {
      for (const triangle of ring.length > 2 && signedArea(ring) > 1e-6 ? triangulate([ring]) : []) addPolygon(mesh, (up ? triangle : [...triangle].reverse()).map((p) => lift(p, level)), [], up ? shade : 1);
    };
    const gaps = cuts.flatMap((each) => gapsAt(each, level, up).map((span) => ({ ...span, cut: each }))).sort((a, b) => a.from - b.from);
    let from = -1e9;
    for (const gap of [...gaps, null]) {
      add(sliceAlong(wall.outline, wall.start, wall.direction, from, gap ? gap.from : 1e9));
      if (!gap) continue;
      // Behind a niche the wall goes on.
      const middle = sliceAlong(wall.outline, wall.start, wall.direction, gap.from, gap.to);
      add(clip(middle, (p) => gap.cut.from - across(p)));
      add(clip(middle, (p) => across(p) - gap.cut.to));
      from = gap.to;
    }
  };
  cap(0, false);
  cap(height, true);

  const faces = [faceOf(wall, 'left'), faceOf(wall, 'right')].map((face) => ({ face, end: { x: face.origin.x + face.direction.x * face.length, y: face.origin.y + face.direction.y * face.length } }));
  wall.outline.forEach((a, index) => {
    const b = wall.outline[(index + 1) % wall.outline.length] ?? a;
    const own = faces.find(({ face, end }) => distance(face.origin, a) < 1e-6 && distance(end, b) < 1e-6);
    // At a sharp junction a very short wall can have a face that runs backwards. It holds nothing, so it is a plain side.
    if (!own || own.face.length <= 0) {
      addPolygon(mesh, [lift(a, 0), lift(b, 0), lift(b, height), lift(a, height)]);
      return;
    }
    const { origin, direction, length } = own.face;
    for (const ring of panels(length, 0, height, holesOn(floor, own.face))) {
      addPolygon(mesh, ring.map(({ x, y }) => lift({ x: origin.x + direction.x * x, y: origin.y + direction.y * x }, y)));
    }
  });
  for (const each of cuts) if (!bare || each.opening.materialId === null || each.opening.kind !== 'cutout') addLining(mesh, wall, each, height);
  return mesh;
}

/** The floor inside doorways and cut-outs that reach it, which belongs to no room. */
export function thresholds(floor: Floor): Point[][] {
  const { walls } = deriveFloor(floor);
  return Object.values(floor.openings).flatMap((opening) => {
    const wall = walls.get(opening.wallId);
    if (!wall || opening.sill !== 0 || (opening.kind === 'cutout' && opening.spec.niche)) return [];
    const left = leftOf(wall.direction);
    const at = (u: number, v: number) => ({ x: wall.start.x + wall.direction.x * u + left.x * v, y: wall.start.y + wall.direction.y * u + left.y * v });
    const half = wall.thickness / 2;
    return gapsAt(cutOf(opening, wall.thickness), 0, false).map(({ from, to }) => [at(from, -half), at(to, -half), at(to, half), at(from, half)]);
  });
}

/** How far the frame of a timber or metal wall stands in front of its panels, so that both can be seen. */
const PROUD = 8;
export interface WallFrame { frame: Mesh; panes: { mesh: Mesh; glass: GlassSpec } | null }

/** Posts at equal distances of at most the given spacing, and rails along the top and bottom. */
export function membersOf(frame: NonNullable<Wall['frame']>, length: number, bottom: number, top: number): { x0: number; x1: number; y0: number; y1: number }[] {
  const post = Math.min(frame.post, length / 2);
  const rail = Math.min(frame.rail, (top - bottom) / 2);
  const count = Math.max(1, Math.ceil((length - post) / frame.spacing - 1e-9));
  const step = (length - post) / count;
  return [
    ...Array.from({ length: count + 1 }, (_, index) => ({ x0: index * step, x1: index * step + post, y0: bottom + rail, y1: top - rail })),
    { x0: 0, x1: length, y0: bottom, y1: bottom + rail }, { x0: 0, x1: length, y0: top - rail, y1: top },
  ];
}
/** What openings leave of a rectangle. */
const around = ({ x0, x1, y0, y1 }: { x0: number; x1: number; y0: number; y1: number }, holes: readonly Hole[]) =>
  panels(x1 - x0, y0, y1, holes.map(({ u, width, bottom, top }) => ({ u: u - x0, width, bottom, top })).filter((hole) => hole.u < x1 - x0 && hole.u + hole.width > 0)).map((ring) => {
    const xs = ring.map((p) => p.x);
    const ys = ring.map((p) => p.y);
    return { x0: Math.min(...xs) + x0, x1: Math.max(...xs) + x0, y0: Math.min(...ys), y1: Math.max(...ys) };
  });

/** The frame of a partition, and the glass of a glass one. Null for a wall that has neither. */
export function wallFrame(floor: Floor, wall: DerivedWall, cut = Infinity): WallFrame | null {
  const stored = floor.walls[wall.id as WallId];
  if (!stored || (!stored.frame && !stored.glass) || signedArea(wall.outline) <= 0) return null;
  const frame = newMesh();
  const { height, glass } = stored;
  if (!glass) {
    for (const side of ['left', 'right'] as const) {
      const face = faceOf(wall, side);
      if (!stored.frame || face.length <= 0) continue;
      const out = { x: face.direction.y * PROUD, y: -face.direction.x * PROUD }; // the viewer is on the right
      const at = (x: number) => ({ x: face.origin.x + face.direction.x * x, y: face.origin.y + face.direction.y * x });
      const base = Math.min(faceBase(floor, wall, side), height);
      for (const rect of membersOf(stored.frame, face.length, base, height).flatMap((member) => around(member, holesOn(floor, face)))) {
        const [a, b] = [at(rect.x0), at(rect.x1)];
        addPrism(frame, [{ x: a.x + out.x, y: a.y + out.y }, { x: b.x + out.x, y: b.y + out.y }, b, a], rect.y0, Math.min(cut, rect.y1));
      }
    }
    return { frame, panes: null };
  }
  const holes = openingsOn(floor, wall.id).map((opening): Hole => ({ u: opening.offset, width: opening.width, bottom: opening.sill, top: opening.sill + opening.height, ring: openingRing(opening) }));
  const length = wall.centreLength;
  if (stored.frame) {
    for (const rect of membersOf(stored.frame, length, 0, height).flatMap((member) => around(member, holes))) {
      // Sliced from the wall's own outline, so that frames meet at corners.
      addPrism(frame, sliceAlong(wall.outline, wall.start, wall.direction, rect.x0 <= 1e-6 ? -1e9 : rect.x0, rect.x1 >= length - 1e-6 ? 1e9 : rect.x1), rect.y0, Math.min(cut, rect.y1));
    }
  }
  const mesh = newMesh();
  addPane(mesh, wall, panels(length, 0, Math.min(cut, height), holes), 0, glass.thickness);
  return { frame, panes: { mesh, glass } };
}

/** Both faces of a sheet of glass that stands in the plane of a wall. */
export function addPane(mesh: Mesh, wall: DerivedWall, cells: readonly Point[][], across: number, thickness: number) {
  const left = leftOf(wall.direction);
  for (const cell of cells) {
    const at = (by: number) => cell.map(({ x, y }) => lift({ x: wall.start.x + wall.direction.x * x + left.x * by, y: wall.start.y + wall.direction.y * x + left.y * by }, y));
    addPolygon(mesh, at(across - thickness / 2));
    addPolygon(mesh, at(across + thickness / 2).reverse());
  }
}

export const cutOfOpening = (floor: Floor, id: OpeningId) => {
  const opening = floor.openings[id];
  const wall = opening && deriveFloor(floor).walls.get(opening.wallId);
  return opening && wall ? { ...cutOf(opening, wall.thickness), wall } : null;
};
