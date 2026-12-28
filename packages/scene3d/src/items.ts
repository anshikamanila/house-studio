import type { Build, Move, Solid, Spot } from '@house/furniture';
import { newMesh, type Mesh, type Vec3 } from './mesh.ts';

/** How far things are open: 0 for shut and 1 for fully open. */
export interface Open { doors: number; drawers: number }
export const SHUT: Open = { doors: 0, drawers: 0 };

type Change = (p: Vec3) => Vec3;
const same: Change = (p) => p;
/** From an item's own directions to those of the scene. */
const toScene = ([x, y, z]: Vec3): Vec3 => [x, z, y === 0 ? 0 : -y];

function moving(move: Move | undefined, open: Open): { point: Change; direction: Change } {
  if (!move) return { point: same, direction: same };
  const { how } = move;
  if (how.kind === 'slide') {
    const { x, y, z } = how.by;
    const k = open.drawers;
    return { point: ([a, b, c]) => [a + x * k, b + y * k, c + z * k], direction: same };
  }
  const angle = (how.angle * open.doors * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const direction: Change = how.axis === 'z' ? ([a, b, c]) => [a * cos - b * sin, a * sin + b * cos, c] : ([a, b, c]) => [a, b * cos - c * sin, b * sin + c * cos];
  const { x, y, z } = how.at;
  return {
    direction,
    point: ([a, b, c]) => {
      const [p, q, r] = direction([a - x, b - y, c - z]);
      return [p + x, q + y, r + z];
    },
  };
}

/** The pieces of an item as one mesh for each part, around the middle of its bottom. Texture positions are in millimetres. */
export function itemMeshes(build: Build, open: Open = SHUT): Map<string, Mesh> {
  const meshes = new Map<string, Mesh>();
  for (const { part, solid, move } of build.pieces) {
    let mesh = meshes.get(part);
    if (!mesh) meshes.set(part, (mesh = newMesh()));
    const { point, direction } = moving(move === undefined ? undefined : build.moves[move], open);
    const target = mesh;
    addSolid(solid, (corners, normals, uvs) => {
      // A four-sided face is cut into two triangles.
      for (const index of corners.length === 3 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3]) {
        const [corner, normal, uv] = [corners[index], normals[index], uvs[index]];
        if (!corner || !normal || !uv) continue;
        target.positions.push(...toScene(point(corner)));
        target.normals.push(...toScene(direction(normal)));
        target.uvs.push(...uv);
        target.colours.push(1, 1, 1);
      }
    });
  }
  return meshes;
}

type Uv = readonly [number, number];
type Face = (corners: readonly Vec3[], normals: readonly Vec3[], uvs: readonly Uv[]) => void;

function addSolid(solid: Solid, face: Face) {
  if (solid.shape === 'box') {
    if (solid.round) addRounded(solid, solid.round, face);
    else addBox(solid, face);
  } else if (solid.shape === 'round') addRound(solid, face);
  else addBall(solid, face);
}

/** Texture runs along the longer side, as the grain of a board does. */
function addBox({ x0, x1, y0, y1, z0, z1 }: Extract<Solid, { shape: 'box' }>, face: Face) {
  const [w, d, h] = [x1 - x0, y1 - y0, z1 - z0];
  const side = (corners: readonly Vec3[], normal: Vec3, across: number, up: number) => {
    const uvs: Uv[] = across >= up ? [[0, 0], [across, 0], [across, up], [0, up]] : [[0, 0], [0, across], [up, across], [up, 0]];
    face(corners, [normal, normal, normal, normal], uvs);
  };
  side([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], w, h);
  side([[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], [0, 1, 0], w, h);
  side([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0], d, h);
  side([[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], [-1, 0, 0], d, h);
  side([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], w, d);
  side([[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]], [0, 0, -1], w, d);
}

const BEND = 3; // steps in a quarter circle
const quarter = (from: number) => Array.from({ length: BEND + 1 }, (_, i) => from + (i / BEND) * (Math.PI / 2));

/** A box with softened edges: a ball that is pulled apart along each axis. */
function addRounded({ x0, x1, y0, y1, z0, z1 }: Extract<Solid, { shape: 'box' }>, radius: number, face: Face) {
  const [hx, hy, hz] = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2];
  const [cx, cy, cz] = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  const [rx, ry, rz] = [Math.min(radius, hx), Math.min(radius, hy), Math.min(radius, hz)];
  // Each quarter keeps its own corner, so the flat sides appear between two quarters.
  const around = [1, 2, 3, 4].flatMap((q) => quarter(((q - 1) * Math.PI) / 2).map((a) => ({ a, sx: q === 1 || q === 4 ? 1 : -1, sy: q < 3 ? 1 : -1 })));
  const up = [-1, 1].flatMap((sz) => quarter(sz < 0 ? -Math.PI / 2 : 0).map((b) => ({ b, sz })));
  const vertex = ({ a, sx, sy }: (typeof around)[number], { b, sz }: (typeof up)[number]): { at: Vec3; normal: Vec3 } => {
    const [nx, ny, nz] = [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)];
    const long = Math.hypot(nx / rx, ny / ry, nz / rz);
    return { at: [cx + sx * (hx - rx) + nx * rx, cy + sy * (hy - ry) + ny * ry, cz + sz * (hz - rz) + nz * rz], normal: [nx / rx / long, ny / ry / long, nz / rz / long] };
  };
  const add = (corners: { at: Vec3; normal: Vec3 }[]) => {
    const normals = corners.map((each) => each.normal);
    const [x, y, z] = [0, 1, 2].map((k) => Math.abs(normals.reduce((sum, n) => sum + (n[k] ?? 0), 0)));
    const flat = (z ?? 0) >= (x ?? 0) && (z ?? 0) >= (y ?? 0) ? ([a, b]: Vec3): Uv => [a, b] : (x ?? 0) > (y ?? 0) ? ([, b, c]: Vec3): Uv => [b, c] : ([a, , c]: Vec3): Uv => [a, c];
    face(corners.map((each) => each.at), normals, corners.map((each) => flat(each.at)));
  };
  around.forEach((one, i) => {
    const next = around[(i + 1) % around.length] ?? one;
    up.slice(1).forEach((high, j) => {
      const low = up[j] ?? high;
      add([vertex(one, low), vertex(next, low), vertex(next, high), vertex(one, high)]);
    });
  });
  const cap = (z: number, normal: Vec3, corners: readonly (readonly [number, number])[]) => {
    const [w, d] = [hx - rx, hy - ry];
    if (w > 0 && d > 0) face(corners.map(([sx, sy]): Vec3 => [cx + sx * w, cy + sy * d, z]), corners.map(() => normal), corners.map(([sx, sy]): Uv => [cx + sx * w, cy + sy * d]));
  };
  cap(z1, [0, 0, 1], [[-1, -1], [1, -1], [1, 1], [-1, 1]]);
  cap(z0, [0, 0, -1], [[-1, 1], [1, 1], [1, -1], [-1, -1]]);
}

const SIDES = 24;
function addRound({ axis, at, length, r, end = r }: Extract<Solid, { shape: 'round' }>, face: Face) {
  // Two directions across the axis, so that all three together are right-handed.
  const place = (u: number, v: number, along: number): Vec3 => (axis === 'z' ? [u, v, along] : axis === 'x' ? [along, u, v] : [v, along, u]);
  const spot = (p: Vec3): Vec3 => [at.x + p[0], at.y + p[1], at.z + p[2]];
  const slope = (r - end) / length;
  const long = Math.hypot(1, slope);
  const ring = Array.from({ length: SIDES + 1 }, (_, i) => (i / SIDES) * Math.PI * 2);
  ring.slice(1).forEach((b, i) => {
    const a = ring[i] ?? 0;
    const point = (angle: number, radius: number, along: number) => spot(place(Math.cos(angle) * radius, Math.sin(angle) * radius, along));
    const normal = (angle: number) => place(Math.cos(angle) / long, Math.sin(angle) / long, slope / long);
    const [ua, ub] = [a * r, b * r];
    face([point(a, r, 0), point(b, r, 0), point(b, end, length), point(a, end, length)], [normal(a), normal(b), normal(b), normal(a)], [[0, ua], [0, ub], [length, ub], [length, ua]]);
    const flat = (angle: number, radius: number): Uv => [Math.cos(angle) * radius, Math.sin(angle) * radius];
    const [up, down] = [place(0, 0, 1), place(0, 0, -1)];
    if (end > 0) face([spot(place(0, 0, length)), point(a, end, length), point(b, end, length)], [up, up, up], [[0, 0], flat(a, end), flat(b, end)]);
    if (r > 0) face([spot(place(0, 0, 0)), point(b, r, 0), point(a, r, 0)], [down, down, down], [[0, 0], flat(b, r), flat(a, r)]);
  });
}

function addBall({ at, rx, ry, rz }: Extract<Solid, { shape: 'ball' }>, face: Face) {
  const rows = 10;
  const vertex = (i: number, j: number): { at: Vec3; normal: Vec3; uv: Uv } => {
    const [a, b] = [(i / SIDES) * Math.PI * 2, (j / rows - 0.5) * Math.PI];
    const n: Spot = { x: Math.cos(a) * Math.cos(b), y: Math.sin(a) * Math.cos(b), z: Math.sin(b) };
    const long = Math.hypot(n.x / rx, n.y / ry, n.z / rz) || 1;
    return { at: [at.x + n.x * rx, at.y + n.y * ry, at.z + n.z * rz], normal: [n.x / rx / long, n.y / ry / long, n.z / rz / long], uv: [a * rx, b * rz] };
  };
  for (let i = 0; i < SIDES; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const corners = j === 0 ? [vertex(i, 0), vertex(i + 1, 1), vertex(i, 1)] : j === rows - 1 ? [vertex(i, j), vertex(i + 1, j), vertex(i, rows)] : [vertex(i, j), vertex(i + 1, j), vertex(i + 1, j + 1), vertex(i, j + 1)];
      face(corners.map((each) => each.at), corners.map((each) => each.normal), corners.map((each) => each.uv));
    }
  }
}
