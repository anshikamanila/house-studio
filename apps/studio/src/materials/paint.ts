import { layoutOf, type Surface } from '@house/finishes';
import type { Point } from '@house/geometry';
import type { Floor, Material, Project } from '@house/model';
import { toScreen, type View } from '../plan2d/view.ts';
import { textureOf } from './textures.ts';

type Context = CanvasRenderingContext2D;

/** Draws a finish at its real size. Used for the plan and for wall views, which share one kind of view transform. */
export function paintSurface(ctx: Context, view: View, project: Project, floor: Floor, surface: Surface) {
  const material = project.materials[surface.finish.materialId];
  if (!material) return;
  const layout = layoutOf(floor, surface);
  const { finish } = surface;
  if (finish.kind === 'tiles' && layout && !layout.tooMany) {
    // Below about three pixels tiles would only shimmer, so their colour stands in for them.
    const small = Math.min(finish.width, finish.height) * view.scale < 3;
    ctx.beginPath();
    for (const cell of surface.cells) trace(ctx, view, cell);
    ctx.fillStyle = small ? material.colour : finish.joint.colour;
    ctx.fill();
    if (small) return;
    ctx.beginPath();
    for (const piece of layout.pieces) for (const part of piece.parts) trace(ctx, view, part);
    ctx.fillStyle = fillOf(ctx, view, material, finish.rotation, false);
    ctx.fill();
    if (finish.joint.width * view.scale < 1.5) {
      // Joints thinner than a pixel or so would vanish.
      ctx.strokeStyle = 'rgba(60, 60, 60, 0.45)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      for (const piece of layout.pieces) traceEdge(ctx, view, piece.parts);
      ctx.stroke();
    }
    // Some tiles are a little darker, as in 3D.
    ctx.beginPath();
    for (const piece of layout.pieces) if (toneOf(piece.corner) < 0.4) for (const part of piece.parts) trace(ctx, view, part);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.035)';
    ctx.fill();
    return;
  }
  ctx.beginPath();
  for (const cell of surface.cells) trace(ctx, view, cell);
  ctx.fillStyle = fillOf(ctx, view, material, finish.rotation, true);
  ctx.fill();
}

/** The outside edge of a piece made of several parts. An edge that two parts share is not an edge of the piece. */
function traceEdge(ctx: Context, view: View, parts: readonly (readonly Point[])[]) {
  const [only] = parts;
  if (only && parts.length === 1) {
    trace(ctx, view, only);
    return;
  }
  const name = (p: Point) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  const edges = new Map<string, [Point, Point]>();
  for (const part of parts) {
    part.forEach((a, index) => {
      const b = part[(index + 1) % part.length] ?? a;
      if (!edges.delete(`${name(b)} ${name(a)}`)) edges.set(`${name(a)} ${name(b)}`, [a, b]);
    });
  }
  for (const [a, b] of edges.values()) {
    const [p, q] = [toScreen(view, a), toScreen(view, b)];
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
  }
}

const toneOf = ({ x, y }: Point) => {
  const value = Math.sin(Math.round(x) * 12.9898 + Math.round(y) * 78.233) * 43758.5453;
  return value - Math.floor(value);
};

function fillOf(ctx: Context, view: View, material: Material, rotation: number, boards: boolean): string | CanvasPattern {
  const canvas = textureOf(material, boards);
  const pattern = canvas && ctx.createPattern(canvas, 'repeat');
  if (!pattern) return material.colour;
  pattern.setTransform(new DOMMatrix([view.scale, 0, 0, -view.scale, view.x, view.y])
    .rotate(rotation)
    .scale(material.repeat.width / canvas.width, -material.repeat.height / canvas.height));
  return pattern;
}

function trace(ctx: Context, view: View, ring: readonly Point[]) {
  ring.forEach((point, index) => {
    const p = toScreen(view, point);
    if (index === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
}
