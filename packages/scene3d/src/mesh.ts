import { triangulate, type Point } from '@house/geometry';

/**
 * Plain triangles in millimetres, three corners each. X is right, Y is up and Z is towards the viewer,
 * so a plan position (x, y) at a height h becomes (x, h, -y).
 */
export interface Mesh {
  positions: number[];
  normals: number[];
  uvs: number[];
  colours: number[];
}
export type Vec3 = readonly [number, number, number];

export const newMesh = (): Mesh => ({ positions: [], normals: [], uvs: [], colours: [] });
export const lift = ({ x, y }: Point, height: number): Vec3 => [x, height, y === 0 ? 0 : -y];

/** Adds a convex polygon whose corners run anticlockwise seen from the front. */
export function addPolygon(mesh: Mesh, corners: readonly Vec3[], uvs: readonly Point[] = [], shade = 1) {
  const [a, b, c] = corners;
  if (!a || !b || !c) return;
  const normal = normalOf(corners);
  for (let i = 1; i < corners.length - 1; i += 1) {
    for (const index of [0, i, i + 1]) {
      const corner = corners[index] ?? a;
      const uv = uvs[index] ?? { x: 0, y: 0 };
      mesh.positions.push(...corner);
      mesh.normals.push(...normal);
      mesh.uvs.push(uv.x, uv.y);
      mesh.colours.push(shade, shade, shade);
    }
  }
}

/** Newell's method, which copes with corners in one line. */
function normalOf(corners: readonly Vec3[]): Vec3 {
  let [x, y, z] = [0, 0, 0];
  corners.forEach((a, index) => {
    const b = corners[(index + 1) % corners.length] ?? a;
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  });
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

/** Volume, and how far the surface is from being closed: the sum of all its facing areas, which is zero for a closed solid. */
export function measureSolid({ positions }: Mesh): { volume: number; open: number } {
  let volume = 0;
  let [sx, sy, sz] = [0, 0, 0];
  const at = (index: number): Vec3 => [positions[index] ?? 0, positions[index + 1] ?? 0, positions[index + 2] ?? 0];
  const origin = at(0); // measured from a corner, which keeps precision far from the origin
  const from = (p: Vec3): Vec3 => [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
  for (let i = 0; i < positions.length; i += 9) {
    const [a, b, c] = [from(at(i)), from(at(i + 3)), from(at(i + 6))];
    const cross = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]] as const;
    volume += (a[0] * cross[0] + a[1] * cross[1] + a[2] * cross[2]) / 6;
    const [p, q] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]] as const;
    sx += (p[1] * q[2] - p[2] * q[1]) / 2;
    sy += (p[2] * q[0] - p[0] * q[2]) / 2;
    sz += (p[0] * q[1] - p[1] * q[0]) / 2;
  }
  return { volume, open: Math.hypot(sx, sy, sz) };
}

/** A closed block standing on an anticlockwise outline. */
export function addPrism(mesh: Mesh, ring: readonly Point[], bottom: number, top: number, shade = 1) {
  if (ring.length < 3 || top - bottom < 1e-6) return;
  for (const triangle of triangulate([ring])) {
    addPolygon(mesh, triangle.map((p) => lift(p, top)), triangle, shade);
    addPolygon(mesh, [...triangle].reverse().map((p) => lift(p, bottom)));
  }
  addSides(mesh, [ring], bottom, top);
}
/** The upright faces around outlines, facing out. Texture positions run along each side and up. */
export function addSides(mesh: Mesh, rings: readonly (readonly Point[])[], bottom: number, top: number) {
  if (top - bottom < 1e-6) return;
  for (const ring of rings) {
    ring.forEach((a, index) => {
      const b = ring[(index + 1) % ring.length] ?? a;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      addPolygon(mesh, [lift(a, bottom), lift(b, bottom), lift(b, top), lift(a, top)], [{ x: 0, y: bottom }, { x: length, y: bottom }, { x: length, y: top }, { x: 0, y: top }]);
    });
  }
}
