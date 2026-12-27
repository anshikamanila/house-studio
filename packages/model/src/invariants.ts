import { EPS_LENGTH, MIN_WALL_LENGTH } from '@house/geometry';
import type { Floor, Project } from './schema.ts';

export interface Violation {
  message: string;
  entityIds: string[];
}

/**
 * Checks rules that the schema cannot express. Numbers refer to docs/DATA_MODEL.md section 3.
 * Rules 5 to 7 (crossings, wall angles, usable opening range) need wall-join geometry and
 * arrive with the wall commands in Phase 1.
 */
export function findViolations(project: Project): Violation[] {
  const found: Violation[] = [];
  const add = (message: string, ...entityIds: string[]) => found.push({ message, entityIds });

  const floors = Object.entries(project.floors);
  const order = new Set<string>(project.floorOrder);
  if (order.size !== project.floorOrder.length || order.size !== floors.length || floors.some(([key]) => !order.has(key))) {
    add('The floor order does not list every floor exactly once.');
  }
  checkKeys(project.assets, add);
  checkKeys(project.floors, add);
  for (const [, floor] of floors) {
    checkFloor(floor, add);
    if (floor.underlay && !project.assets[floor.underlay.assetId]) {
      add('A floor-plan image refers to a missing file.', floor.id, floor.underlay.assetId);
    }
  }
  return found;
}

type Add = (message: string, ...entityIds: string[]) => void;

function checkKeys(table: Record<string, { id: string }>, add: Add) {
  for (const [key, entity] of Object.entries(table)) {
    if (key !== entity.id) add('An entity is stored under the wrong ID.', key, entity.id);
  }
}

function checkFloor(floor: Floor, add: Add) {
  for (const table of [floor.vertices, floor.walls, floor.openings, floor.rooms]) checkKeys(table, add);

  const used = new Set<string>();
  const pairs = new Map<string, string>();
  for (const wall of Object.values(floor.walls)) {
    const start = floor.vertices[wall.startId];
    const end = floor.vertices[wall.endId];
    if (!start || !end) {
      add('A wall refers to a missing corner.', wall.id); // rule 1
      continue;
    }
    used.add(start.id).add(end.id);
    if (Math.hypot(end.x - start.x, end.y - start.y) < MIN_WALL_LENGTH - EPS_LENGTH) {
      add(`A wall is shorter than ${MIN_WALL_LENGTH} mm.`, wall.id); // rule 3
    }
    const pair = [wall.startId, wall.endId].sort().join(' ');
    const twin = pairs.get(pair);
    if (twin) add('Two walls join the same corners.', twin, wall.id); // rule 4
    pairs.set(pair, wall.id);
  }
  for (const vertex of Object.values(floor.vertices)) {
    if (!used.has(vertex.id)) add('A corner is not used by any wall.', vertex.id); // rule 2
  }

  const byWall = new Map<string, { id: string; from: number; to: number }[]>();
  for (const opening of Object.values(floor.openings)) {
    const wall = floor.walls[opening.wallId];
    if (!wall) {
      add('A door or window refers to a missing wall.', opening.id); // rule 1
      continue;
    }
    if (opening.sill + opening.height > wall.height + EPS_LENGTH) {
      add('A door or window is taller than its wall allows.', opening.id, wall.id); // rule 9
    }
    const spans = byWall.get(wall.id) ?? [];
    spans.push({ id: opening.id, from: opening.offset, to: opening.offset + opening.width });
    byWall.set(wall.id, spans);
  }
  for (const spans of byWall.values()) {
    spans.sort((a, b) => a.from - b.from);
    spans.forEach((span, index) => {
      const next = spans[index + 1];
      if (next && next.from < span.to - EPS_LENGTH) add('Two openings overlap.', span.id, next.id); // rule 8
    });
  }
}
