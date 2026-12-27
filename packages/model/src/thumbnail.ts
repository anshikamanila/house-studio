import { boundsOf, deriveFloor } from '@house/geometry';
import type { Project } from './schema.ts';

export interface Thumbnail {
  viewBox: string;
  /** SVG path of the walls, with openings cut out by a second path. */
  walls: string;
  openings: string;
}

/** A small drawing of the lowest floor that has walls. A cache for the dashboard, never read as data. */
export function drawThumbnail(project: Project): Thumbnail | null {
  const floor = project.floorOrder.map((id) => project.floors[id]).find((each) => each && Object.keys(each.walls).length > 0);
  if (!floor) return null;
  const derived = deriveFloor(floor);
  const outlines = [...derived.walls.values()].map((wall) => wall.outline);
  const bounds = boundsOf(outlines.flat());
  if (!bounds) return null;
  const path = (rings: readonly (readonly { x: number; y: number }[])[]) =>
    rings.map((ring) => `M${ring.map((p) => `${Math.round(p.x)} ${Math.round(-p.y)}`).join('L')}Z`).join('');
  return {
    viewBox: [bounds.minX, -bounds.maxY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY].map(Math.round).join(' '),
    walls: path(outlines),
    openings: path([...derived.openings.values()].map((o) => [o.leftNear, o.leftFar, o.rightFar, o.rightNear])),
  };
}
