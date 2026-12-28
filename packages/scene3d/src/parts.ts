import { clipToBox, doorLeaves, frameOf, inset, insideCells, leftOf, openAt, type DerivedOpening, type Point } from '@house/geometry';
import type { Floor, GlassSpec, Opening, OpeningId } from '@house/model';
import { addPolygon, addPrism, lift, newMesh, type Mesh, type Vec3 } from './mesh.ts';
import { addPane, cutOfOpening } from './walls.ts';

export type Role = 'frame' | 'leaf' | 'glass' | 'metal';
/** A box standing on the plan. Size is along, up and across; `angle` turns it anticlockwise seen from above. */
export interface Part {
  role: Role;
  centre: Vec3;
  size: Vec3;
  angle: number;
}
/** Triangles that share one look. */
export interface Piece { role: Role; mesh: Mesh; glass: GlassSpec | null }

const HANDLE_HEIGHT = 1000;
type Door = Extract<Opening, { kind: 'door' }>;
type Window = Extract<Opening, { kind: 'window' }>;

/** Boxes of a door or window, in positions along the wall from the near edge, and across it with left positive. */
export function openingParts(floor: Floor, opening: DerivedOpening, options: { open: boolean; cut?: number }): Part[] {
  const stored = floor.openings[opening.id as OpeningId];
  if (!stored || stored.kind === 'cutout') return [];
  const { wall } = opening;
  const left = leftOf(wall.direction);
  const angle = Math.atan2(wall.direction.y, wall.direction.x);
  const cut = options.cut ?? Infinity;
  const parts: Part[] = [];
  const place = ({ x, y }: Point): Point => {
    const u = stored.offset + x;
    return { x: wall.start.x + wall.direction.x * u + left.x * y, y: wall.start.y + wall.direction.y * u + left.y * y };
  };
  /** A box around `middle`, turned by `turn` from the wall. */
  const add = (role: Role, middle: Point, length: number, bottom: number, top: number, depth: number, turn = 0) => {
    const end = Math.min(top, cut);
    if (end - bottom < 1 || length < 1 || depth < 0.5) return;
    parts.push({ role, centre: lift(place(middle), (bottom + end) / 2), size: [length, end - bottom, depth], angle: angle + turn });
  };
  if (stored.kind === 'door') addDoor(stored, wall.thickness, options.open, add);
  else addWindow(stored, wall.thickness, (wall.rightRoom === null) === (wall.leftRoom === null) || wall.leftRoom === null ? 1 : -1, add);
  return parts;
}
type Add = (role: Role, middle: Point, length: number, bottom: number, top: number, depth: number, turn?: number) => void;
/** A box from `from` to `to` along the wall. */
const bar = (add: Add, role: Role, from: number, to: number, bottom: number, top: number, depth: number, across = 0) => { add(role, { x: (from + to) / 2, y: across }, to - from, bottom, top, depth); };

function addDoor(door: Door, thickness: number, open: boolean, add: Add) {
  const { width, height, sill, spec } = door;
  const frame = frameOf(width, height);
  const top = sill + height;
  const depth = thickness + 20;
  // A pocket door's leaf passes through the frame on its own side.
  for (const [end, from] of [['start', 0], ['end', width - frame]] as const) {
    if (spec.type === 'pocket' && door.hinge === end) for (const side of [1, -1]) bar(add, 'frame', from, from + frame, sill, top, (depth - 50) / 2, (side * (depth + 50)) / 4);
    else bar(add, 'frame', from, from + frame, sill, top, depth);
  }
  bar(add, 'frame', frame, width - frame, top - frame, top, depth);

  const leaves = doorLeaves({ type: spec.type, width, height, hinge: door.hinge, side: door.swingSide, thickness }, open ? 1 : 0);
  const [bottom, leafTop] = [sill + 5, spec.type === 'sliding' ? top + 20 : top - frame];
  leaves.forEach((leaf, index) => {
    const turn = Math.atan2(leaf.to.y - leaf.from.y, leaf.to.x - leaf.from.x);
    const length = Math.hypot(leaf.to.x - leaf.from.x, leaf.to.y - leaf.from.y);
    const [dx, dy] = [Math.cos(turn), Math.sin(turn)];
    /** A point along the leaf, and out from its middle. */
    const on = (u: number, v = 0): Point => ({ x: leaf.centre.x + dx * (u - length / 2) - dy * v, y: leaf.centre.y + dy * (u - length / 2) + dx * v });
    const thick = Math.min(40, thickness);
    if (spec.type === 'french') {
      const stile = Math.min(90, length / 4, height / 6);
      for (const u of [stile / 2, length - stile / 2]) add('leaf', on(u), stile, bottom, leafTop, thick, turn);
      for (const [from, to] of [[bottom, bottom + stile * 2], [leafTop - stile, leafTop]] as const) add('leaf', on(length / 2), length - 2 * stile, from, to, thick, turn);
      add('glass', on(length / 2), length - 2 * stile, bottom + stile * 2, leafTop - stile, 6, turn);
    } else add('leaf', on(length / 2), length, bottom, leafTop, thick, turn);

    const at = sill + Math.min(HANDLE_HEIGHT, height / 2);
    // A folding door has one handle, where its two leaves meet the frame.
    if (spec.type !== 'folding' || index === 1) {
      const u = length - Math.min(60, length / 6);
      if (spec.type === 'pocket') {
        if (spec.handle !== 'none') add('metal', on(u), 30, at - 60, at + 60, thick + 2, turn); // let into the leaf
      } else if (spec.handle === 'lever') {
        add('metal', on(u), 16, at - 8, at + 8, thick + 90, turn);
        for (const v of [1, -1]) add('metal', on(u - 50, v * (thick / 2 + 45)), 116, at - 8, at + 8, 14, turn);
      } else if (spec.handle === 'knob') add('metal', on(u), 50, at - 25, at + 25, thick + 100, turn);
      else if (spec.handle === 'pull') {
        for (const v of [1, -1]) {
          add('metal', on(u, v * (thick / 2 + 40)), 22, at - 200, at + 200, 22, turn);
          for (const y of [at - 160, at + 160]) add('metal', on(u, v * (thick / 2 + 15)), 14, y - 7, y + 7, 30, turn);
        }
      }
      if (spec.lock) add('metal', on(u), 34, at - 130, at - 70, thick + 14, turn);
    }
    if (['hinged', 'double', 'french', 'folding'].includes(spec.type)) {
      const free = leafTop - bottom - 300;
      for (let i = 0; i < spec.hinges && free > 0; i += 1) {
        const y = bottom + 150 + (free * i) / (spec.hinges - 1);
        add('metal', leaf.from, 18, y - 45, y + 45, 18, turn);
      }
    }
  });
  if (spec.type === 'sliding') {
    const side = door.swingSide === 'left' ? 1 : -1;
    bar(add, 'metal', door.hinge === 'start' ? -width : 0, door.hinge === 'start' ? width : 2 * width, top + 25, top + 65, 20, side * (thickness / 2 + 30));
  }
}

function addWindow(window: Window, thickness: number, outside: 1 | -1, add: Add) {
  const { width, height, sill, spec } = window;
  const top = sill + height;
  const frame = Math.min(spec.frame, width / 5, height / 5);
  const depth = Math.max(Math.min(80, thickness), Math.min(spec.glass.thickness, thickness));
  bar(add, 'frame', 0, frame, sill, top, depth);
  bar(add, 'frame', width - frame, width, sill, top, depth);
  bar(add, 'frame', frame, width - frame, top - frame, top, depth);
  bar(add, 'frame', frame, width - frame, sill, sill + frame, depth);
  const [w, h] = [(width - 2 * frame) / spec.across, (height - 2 * frame) / spec.up];
  // Bars between panes are never wider than leaves some glass.
  const [upright, level] = [Math.min(frame, w / 2), Math.min(frame, h / 2)];
  for (let i = 1; i < spec.across; i += 1) bar(add, 'frame', frame + i * w - upright / 2, frame + i * w + upright / 2, sill + frame, top - frame, depth);
  for (let j = 1; j < spec.up; j += 1) bar(add, 'frame', frame, width - frame, sill + frame + j * h - level / 2, sill + frame + j * h + level / 2, depth * 0.9);
  bar(add, 'glass', frame, width - frame, sill + frame, top - frame, Math.min(spec.glass.thickness, thickness));

  if (spec.grille) {
    const across = outside * Math.min(thickness / 2 - 8, depth / 2 + 15);
    const count = Math.max(1, Math.floor(width / spec.grille.spacing));
    for (let i = 1; i < count; i += 1) add('metal', { x: (width * i) / count, y: across }, 14, sill, top, 14);
    const rows = spec.grille.pattern === 'crossed' ? Math.max(1, Math.floor(height / spec.grille.spacing)) : 2;
    for (let j = spec.grille.pattern === 'crossed' ? 1 : 0; j < rows + (spec.grille.pattern === 'crossed' ? 0 : 1); j += 1) {
      const y = Math.min(top - 7, Math.max(sill + 7, sill + (height * j) / rows));
      bar(add, 'metal', 0, width, y - 7, y + 7, 14, across);
    }
  }
  if (spec.shutter?.type === 'hinged') {
    const face = outside * (thickness / 2 + 20);
    for (const x of spec.shutter.open ? [-width / 4 - 5, width + width / 4 + 5] : [width / 4, (width * 3) / 4]) add('leaf', { x, y: face }, width / 2 - 4, sill, top, 30);
  } else if (spec.shutter) {
    bar(add, 'leaf', 0, width, top, top + 180, 160, outside * (thickness / 2 + 80));
    if (!spec.shutter.open) bar(add, 'leaf', 10, width - 10, sill, top, 14, outside * (thickness / 2 + 20));
  }
}

/** Everything that stands in an opening, with one mesh for each look. These are plain standard shapes, not products. */
export function openingPieces(floor: Floor, opening: DerivedOpening, options: { open: boolean; cut?: number }): Piece[] {
  const stored = floor.openings[opening.id as OpeningId];
  if (!stored) return [];
  if (stored.kind === 'cutout') return cutoutPieces(floor, stored, options.cut ?? Infinity);
  const byRole = new Map<Role, Mesh>();
  for (const part of openingParts(floor, opening, options)) {
    let mesh = byRole.get(part.role);
    if (!mesh) byRole.set(part.role, (mesh = newMesh()));
    addBox(mesh, part);
  }
  return [...byRole].map(([role, mesh]) => ({ role, mesh, glass: role === 'glass' && stored.kind === 'window' ? stored.spec.glass : null }));
}

function addBox(mesh: Mesh, { centre: [x, level, z], size: [length, height, depth], angle }: Part) {
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  const ring = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]) => ({ x: x + (dx * u * length - dy * v * depth) / 2, y: -z + (dy * u * length + dx * v * depth) / 2 }));
  addPrism(mesh, ring, level - height / 2, level + height / 2);
}

/** The glass, frame and shelves of a cut-out. */
function cutoutPieces(floor: Floor, cutout: Extract<Opening, { kind: 'cutout' }>, cut: number): Piece[] {
  const found = cutOfOpening(floor, cutout.id);
  if (!found) return [];
  const { wall, ring, from, to } = found;
  const { glass, frame, shelves, niche } = cutout.spec;
  const pieces: Piece[] = [];
  const left = leftOf(wall.direction);
  const at = ({ x, y }: Point, v: number): Vec3 => lift({ x: wall.start.x + wall.direction.x * x + left.x * v, y: wall.start.y + wall.direction.y * x + left.y * v }, y);
  const visible = (cell: Point[]) => clipToBox(cell, -1e9, -1e9, 1e9, cut);
  if (glass) {
    const depth = Math.min(60, to - from);
    // The glass of a niche closes its front.
    const middle = niche ? (niche.side === 'left' ? to - depth / 2 : from + depth / 2) : 0;
    const inner = frame > 0 ? inset(ring, frame) : null;
    const mesh = newMesh();
    addPane(mesh, wall, insideCells(inner ?? ring).map(visible).filter((cell) => cell.length > 2), middle, Math.min(glass.thickness, to - from));
    pieces.push({ role: 'glass', mesh, glass });
    if (inner) {
      const border = newMesh();
      ring.forEach((a, index) => {
        const next = (index + 1) % ring.length;
        const [b, c, d] = [ring[next] ?? a, inner[next] ?? a, inner[index] ?? a];
        const face = visible([a, b, c, d]);
        if (face.length < 3) return;
        addPolygon(border, face.map((p) => at(p, middle - depth / 2)));
        addPolygon(border, [...face].reverse().map((p) => at(p, middle + depth / 2)));
        if (d.y <= cut && c.y <= cut) addPolygon(border, [at(c, middle - depth / 2), at(c, middle + depth / 2), at(d, middle + depth / 2), at(d, middle - depth / 2)]);
      });
      pieces.push({ role: 'frame', mesh: border, glass: null });
    }
  }
  if (shelves) {
    const mesh = newMesh();
    for (const shelf of shelvesOf(cutout, ring)) {
      const corner = (x: number, v: number) => ({ x: wall.start.x + wall.direction.x * x + left.x * v, y: wall.start.y + wall.direction.y * x + left.y * v });
      addPrism(mesh, [corner(shelf.from, from), corner(shelf.to, from), corner(shelf.to, to), corner(shelf.from, to)], shelf.bottom, Math.min(cut, shelf.top));
    }
    pieces.push({ role: 'leaf', mesh, glass: null });
  }
  return pieces;
}

/** Shelves at equal distances, each as wide as the shape is there. Also drawn in the wall view. */
export function shelvesOf(cutout: Extract<Opening, { kind: 'cutout' }>, ring: readonly Point[]): { from: number; to: number; bottom: number; top: number }[] {
  const { shelves } = cutout.spec;
  if (!shelves) return [];
  const clear = (cutout.height - shelves.count * shelves.thickness) / (shelves.count + 1);
  if (clear <= 0) return [];
  return Array.from({ length: shelves.count }, (_, index) => {
    const bottom = cutout.sill + clear + index * (clear + shelves.thickness);
    return { bottom, top: bottom + shelves.thickness };
  }).flatMap((shelf) => {
    const span = openAt(ring, [shelf.bottom, shelf.top]);
    return span ? [{ ...shelf, ...span }] : [];
  });
}
