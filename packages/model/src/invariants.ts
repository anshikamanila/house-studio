import { EPS_LENGTH, MIN_WALL_LENGTH, deriveFloor, findWallConflict } from '@house/geometry';
import type { OpeningId } from './ids.ts';
import { finishesIn } from './finishes.ts';
import type { Floor, Project } from './schema.ts';

export interface Violation {
  message: string;
  entityIds: string[];
}

/**
 * Checks rules that the schema cannot express. Numbers refer to docs/DATA_MODEL.md section 3.
 */
export function findViolations(project: Project): Violation[] {
  const found: Violation[] = [];
  const add = (message: string, ...entityIds: string[]) => found.push({ message, entityIds });

  const floors = Object.entries(project.floors);
  const order = new Set<string>(project.floorOrder);
  if (order.size !== project.floorOrder.length || order.size !== floors.length || floors.some(([key]) => !order.has(key))) {
    add('The floor order does not list every floor exactly once.');
  }
  project.floorOrder.forEach((id, index) => {
    const [floor, next] = [project.floors[id], project.floors[project.floorOrder[index + 1] ?? id]];
    if (!floor || !next || floor === next) return;
    const gap = next.elevation - floor.elevation;
    if (Math.abs(gap) <= EPS_LENGTH) add(`${floor.name} and ${next.name} would be at the same level.`, floor.id, next.id); // rule 11
    else if (gap < 0) add('The floors are not listed from lowest to highest.', floor.id, next.id);
  });
  checkKeys(project.assets, add);
  checkKeys(project.materials, add);
  for (const { id, assetId } of Object.values(project.materials)) {
    if (assetId && !project.assets[assetId]) add('A material refers to a missing picture.', id, assetId);
  }
  checkKeys(project.floors, add);
  for (const [, floor] of floors) {
    found.push(...floorViolations(floor));
    if (floor.underlay && !project.assets[floor.underlay.assetId]) {
      add('A floor-plan image refers to a missing file.', floor.id, floor.underlay.assetId);
    }
    const missing = finishesIn(floor).materials.find((id) => !(id in project.materials));
    if (missing) add('A finish refers to a missing material.', floor.id, missing); // rule 13
  }
  return found;
}

const checked = new WeakMap<Floor, Violation[]>();

function floorViolations(floor: Floor): Violation[] {
  let found = checked.get(floor);
  if (found) return found;
  found = [];
  const list = found;
  checkFloor(floor, (message, ...entityIds) => list.push({ message, entityIds }));
  if (found.length === 0) checkGeometry(floor, (message, ...entityIds) => list.push({ message, entityIds }));
  checked.set(floor, found);
  return found;
}

/** Rules that depend on where walls meet. Runs only once references are known to be sound. */
function checkGeometry(floor: Floor, add: Add) {
  const conflict = findWallConflict(floor);
  if (conflict) {
    add(conflict.kind === 'angle' ? 'Two walls would meet at too sharp an angle.' : 'Walls would cross or touch without a corner.', ...conflict.walls); // rules 5, 6
    return;
  }
  const { openings } = deriveFloor(floor);
  for (const { id, wall, offset, width } of openings.values()) {
    if (offset >= wall.usable.from - EPS_LENGTH && offset + width <= wall.usable.to + EPS_LENGTH) continue;
    const kind = floor.openings[id as OpeningId]?.kind ?? 'opening';
    add(`A ${kind} would not fit in its wall.`, id); // rule 7
  }
}

type Add = (message: string, ...entityIds: string[]) => void;

function checkKeys(table: Record<string, { id: string }>, add: Add) {
  for (const [key, entity] of Object.entries(table)) {
    if (key !== entity.id) add('An entity is stored under the wrong ID.', key, entity.id);
  }
}

function checkFloor(floor: Floor, add: Add) {
  for (const table of [floor.vertices, floor.walls, floor.openings, floor.rooms, floor.groups]) checkKeys(table, add);

  const grouped = new Set<string>();
  for (const { id, members } of Object.values(floor.groups)) {
    for (const member of members) {
      if (!(member in floor.walls) && !(member in floor.openings)) add('A group refers to a missing item.', id, member); // rule 12
      if (grouped.has(member)) add('An item is in two groups, or in one group twice.', id, member); // rule 12
      grouped.add(member);
    }
  }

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

  for (const wall of Object.values(floor.walls)) {
    for (const face of [wall.left, wall.right]) {
      const bands = [...face.bands].sort((a, b) => a.bottom - b.bottom);
      bands.forEach((band, index) => {
        const next = bands[index + 1];
        if (next && next.bottom < band.bottom + band.height - EPS_LENGTH) add('Two strips on this wall would overlap.', wall.id); // rule 14
      });
    }
  }

  const byWall = new Map<string, { id: string; from: number; to: number }[]>();
  for (const opening of Object.values(floor.openings)) {
    const wall = floor.walls[opening.wallId];
    if (!wall) {
      add('A door or window refers to a missing wall.', opening.id); // rule 1
      continue;
    }
    if (opening.sill + opening.height > wall.height + EPS_LENGTH) {
      add(`A ${opening.kind} would be higher than its wall.`, opening.id); // rule 9
    }
    const spans = byWall.get(wall.id) ?? [];
    spans.push({ id: opening.id, from: opening.offset, to: opening.offset + opening.width });
    byWall.set(wall.id, spans);
  }
  for (const spans of byWall.values()) {
    spans.sort((a, b) => a.from - b.from);
    spans.forEach((span, index) => {
      const next = spans[index + 1];
      if (next && next.from < span.to - EPS_LENGTH) add('Two openings would overlap.', span.id, next.id); // rule 8
    });
  }
}
