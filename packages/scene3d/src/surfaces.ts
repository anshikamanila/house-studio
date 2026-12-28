import { layoutOf, type Surface } from '@house/finishes';
import { clipToBox, type Point } from '@house/geometry';
import type { Floor, Material } from '@house/model';
import { addPolygon, lift, newMesh, type Mesh, type Vec3 } from './mesh.ts';

/** Finishes stand this far in front of what they cover, so that both can be drawn. */
const JOINT_LIFT = 1.5;
const TILE_LIFT = 3;

export interface SurfaceMesh {
  /** The material itself, or the tiles. */
  main: Mesh;
  /** What shows between tiles. */
  joints: Mesh | null;
}

/** Triangles for a finish. Texture positions are real sizes, so a pattern has the same scale everywhere. */
export function surfaceMesh(floor: Floor, surface: Surface, material: Pick<Material, 'repeat'>, cut = Infinity): SurfaceMesh {
  const { finish } = surface;
  const visible = (ring: Point[]) => (surface.wall && cut < Infinity ? clipToBox(ring, -1e9, -1e9, 1e9, cut) : ring);
  const add = (mesh: Mesh, ring: Point[], raise: number, uv: (p: Point) => Point, shade = 1) => {
    const shown = visible(ring);
    if (shown.length < 3) return;
    const corners = shown.map((p) => place(surface, p, raise));
    const uvs = shown.map((p) => {
      const at = uv(p);
      return { x: at.x / material.repeat.width, y: at.y / material.repeat.height };
    });
    if (surface.on === 'ceiling') addPolygon(mesh, corners.reverse(), uvs.reverse(), shade);
    else addPolygon(mesh, corners, uvs, shade);
  };
  const main = newMesh();
  const angle = (finish.rotation * Math.PI) / 180;
  const turned = ({ x, y }: Point) => ({ x: x * Math.cos(angle) + y * Math.sin(angle), y: y * Math.cos(angle) - x * Math.sin(angle) });
  const layout = layoutOf(floor, surface);
  if (!layout || layout.tooMany) {
    for (const cell of surface.cells) add(main, cell, JOINT_LIFT, turned);
    return { main, joints: null };
  }
  const joints = newMesh();
  for (const cell of surface.cells) add(joints, cell, JOINT_LIFT, (p) => p);
  for (const piece of layout.pieces) {
    // Each tile shows another part of the pattern and a slightly different tone, as real ones do.
    const chance = scatter(piece.corner);
    const [dx, dy] = [chance * material.repeat.width * 7.3, chance * material.repeat.height * 3.7];
    const [corner, { x: cx, y: cy }] = [turned, turned(piece.corner)];
    const uv = (p: Point) => {
      const { x, y } = corner(p);
      return piece.turned ? { x: y - cy + dx, y: x - cx + dy } : { x: x - cx + dx, y: y - cy + dy };
    };
    for (const part of piece.parts) add(main, part, TILE_LIFT, uv, 0.88 + 0.12 * scatter({ x: piece.corner.y, y: piece.corner.x }));
  }
  return { main, joints };
}

function place(surface: Surface, p: Point, raise: number): Vec3 {
  if (!surface.wall) return lift(p, surface.on === 'floor' ? surface.level + raise - JOINT_LIFT : surface.level - raise);
  const { origin, direction } = surface.wall;
  // The room is on the right of the direction in which positions run.
  return lift({ x: origin.x + direction.x * p.x + direction.y * raise, y: origin.y + direction.y * p.x - direction.x * raise }, p.y);
}

/** A number from 0 to 1 that depends only on the position, so that nothing flickers between frames. */
function scatter({ x, y }: Point): number {
  const value = Math.sin(Math.round(x) * 12.9898 + Math.round(y) * 78.233) * 43758.5453;
  return value - Math.floor(value);
}
