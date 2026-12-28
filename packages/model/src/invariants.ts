import { EPS_LENGTH, MIN_POCKET_WALL, MIN_WALL_LENGTH, areasOverlap, deriveFloor, findWallConflict, isSimple, layoutStorage, pocketLength, shapeRing } from '@house/geometry';
import { areaRings, ceilingOver, elementsOf, stepsOf } from './elements.ts';
import { beamLength, beamOf, itemFrame, standsOn, storageShape } from './items.ts';
import type { OpeningId } from './ids.ts';
import { finishesIn } from './finishes.ts';
import type { Element, Floor, Project } from './schema.ts';
import { nameOf } from './topology.ts';
import { lengthText } from './units.ts';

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
  checkKeys(project.models, add);
  for (const { id, assetId } of Object.values(project.models)) if (!project.assets[assetId]) add('A model refers to a missing file.', id, assetId);
  checkKeys(project.floors, add);
  for (const [, floor] of floors) {
    found.push(...floorViolations(floor).map(({ message, entityIds, lengths }) => ({ message: message.replace(/\{(\d)\}/g, (_, index: string) => lengthText(lengths[Number(index)] ?? 0, project.settings.displayUnit)), entityIds })));
    if (floor.underlay && !project.assets[floor.underlay.assetId]) {
      add('A floor-plan image refers to a missing file.', floor.id, floor.underlay.assetId);
    }
    const missing = finishesIn(floor).materials.find((id) => !(id in project.materials));
    if (missing) add('A finish refers to a missing material.', floor.id, missing); // rule 13
    const lost = elementsOf(floor, 'item').find(({ spec }) => spec.form === 'model' && !(spec.modelId in project.models));
    if (lost) add('An item refers to a missing model.', lost.id); // rule 23
  }
  return found;
}

/** Lengths are put into the message last, because the result is kept while the unit may change. */
interface FloorViolation extends Violation { lengths: number[] }
const checked = new WeakMap<Floor, FloorViolation[]>();

function floorViolations(floor: Floor): FloorViolation[] {
  let found = checked.get(floor);
  if (found) return found;
  found = [];
  const list = found;
  const add: Add = (message, ...entityIds) => list.push({ message, entityIds, lengths: [] });
  checkFloor(floor, add);
  if (found.length === 0) checkGeometry(floor, add, (message, lengths, ...entityIds) => list.push({ message, entityIds, lengths }));
  if (found.length === 0) checkElements(floor, add);
  if (found.length === 0) checkItems(floor, add, (message, lengths, ...entityIds) => list.push({ message, entityIds, lengths }));
  checked.set(floor, found);
  return found;
}

/** Rules that depend on where walls meet. Runs only once references are known to be sound. */
function checkGeometry(floor: Floor, add: Add, addWith: (message: string, lengths: number[], ...entityIds: string[]) => void) {
  const conflict = findWallConflict(floor);
  if (conflict) {
    add(conflict.kind === 'angle' ? 'Two walls would meet at too sharp an angle.' : 'Walls would cross or touch without a corner.', ...conflict.walls); // rules 5, 6
    return;
  }
  const { openings } = deriveFloor(floor);
  for (const { id, wall, offset, width } of openings.values()) {
    const stored = floor.openings[id as OpeningId];
    if (!stored) continue;
    if (offset < wall.usable.from - EPS_LENGTH || offset + width > wall.usable.to + EPS_LENGTH) {
      add(`A ${nameOf(stored)} would not fit in its wall.`, id); // rule 7
      continue;
    }
    if (stored.kind !== 'door' || stored.spec.type !== 'pocket') continue;
    // Rule 16: the open leaf stands inside the wall.
    const others = [...openings.values()].filter((each) => each.wall === wall && each.id !== id);
    const clear = stored.hinge === 'start'
      ? offset - Math.max(wall.usable.from, ...others.filter((each) => each.offset < offset).map((each) => each.offset + each.width))
      : Math.min(wall.usable.to, ...others.filter((each) => each.offset > offset).map((each) => each.offset)) - offset - width;
    const needed = pocketLength(width, stored.height);
    if (clear < needed - EPS_LENGTH) addWith(`A pocket door needs {0} of clear wall beside it, towards end ${stored.hinge === 'start' ? 'A' : 'B'}. There is {1}.`, [needed, Math.max(0, clear)], id);
    else if (wall.thickness < MIN_POCKET_WALL - EPS_LENGTH) addWith('A pocket door needs a wall at least {0} thick.', [MIN_POCKET_WALL], id, wall.id);
  }
}

type Add = (message: string, ...entityIds: string[]) => void;

function checkKeys(table: Record<string, { id: string }>, add: Add) {
  for (const [key, entity] of Object.entries(table)) {
    if (key !== entity.id) add('An entity is stored under the wrong ID.', key, entity.id);
  }
}

function checkFloor(floor: Floor, add: Add) {
  for (const table of [floor.vertices, floor.walls, floor.openings, floor.rooms, floor.elements, floor.groups]) checkKeys(table, add);

  const grouped = new Set<string>();
  for (const { id, members } of Object.values(floor.groups)) {
    for (const member of members) {
      if (!(member in floor.walls) && !(member in floor.openings) && !(member in floor.elements)) add('A group refers to a missing item.', id, member); // rule 12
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

  for (const { id, construction, frame, glass } of Object.values(floor.walls)) {
    if ((construction === 'glass') !== (glass !== null) || (construction === 'solid' && frame) || ((construction === 'timber' || construction === 'metal') && !frame)) {
      add('The frame or glass does not match what the wall is made of.', id); // rule 20
    } else if (frame && frame.spacing <= frame.post) add('The posts of a wall must be further apart than they are wide.', id); // rule 20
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
      add(`A ${nameOf(opening)} would be higher than its wall.`, opening.id); // rule 9
    }
    if (opening.kind === 'cutout') {
      const { shape, niche } = opening.spec;
      if (niche && niche.depth > wall.thickness - EPS_LENGTH) add('A niche must be shallower than its wall. Make it go right through instead.', opening.id); // rule 15
      if (niche && wall.construction === 'glass') add('A glass wall cannot hold a niche.', opening.id);
      if (shape.type === 'polygon' && !isSimple(shapeRing(shape, opening.width, opening.height))) add('The outline of a cut-out must not cross itself.', opening.id);
    }
    if (opening.kind === 'door' && opening.spec.type === 'pocket' && wall.construction === 'glass') add('A pocket door cannot slide into a glass wall.', opening.id); // rule 16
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

/** Rules 21 and 22. */
function checkItems(floor: Floor, add: Add, addWith: (message: string, lengths: number[], ...entityIds: string[]) => void) {
  for (const item of elementsOf(floor, 'item')) {
    const { place, spec, size } = item;
    if (!itemFrame(floor, item)) {
      add(`${item.name} is attached to something that does not exist.`, item.id); // rule 21
      continue;
    }
    if (place.on === 'item' && standsOn(floor, item.id, item.id)) add(`${item.name} cannot stand on itself.`, item.id); // rule 21
    if (place.on === 'wall') {
      const wall = floor.walls[place.wallId];
      const [a, b] = [wall && floor.vertices[wall.startId], wall && floor.vertices[wall.endId]];
      if (wall && a && b && place.along > Math.hypot(b.x - a.x, b.y - a.y) + EPS_LENGTH) add(`${item.name} would not fit on its wall.`, item.id, wall.id); // rule 21
    }
    const beam = beamOf(floor, item);
    if (beam && place.on === 'beam' && place.along > beamLength(beam) + EPS_LENGTH) add(`${item.name} would not fit on ${beam.name}.`, item.id, beam.id); // rule 21
    if (place.on === 'opening') {
      const opening = floor.openings[place.openingId];
      if (opening && place.along > opening.width + EPS_LENGTH) add(`${item.name} would not fit in its opening.`, item.id, opening.id); // rule 21
      if (opening && opening.kind !== 'cutout') add('Items can stand in a cut-out, not in a door or window.', item.id, opening.id);
    }
    if (spec.form !== 'storage') continue;
    const { excess } = layoutStorage(storageShape({ spec, size }));
    if (excess > EPS_LENGTH) addWith(`The parts of ${item.name} need {0} more than there is. Make it larger or a part smaller.`, [excess], item.id); // rule 22
    else if (excess < -EPS_LENGTH) addWith(`The sizes inside ${item.name} leave {0} over. Leave one of them empty to take what is left.`, [-excess], item.id); // rule 22
  }
}

/** Rules 17 to 19. Runs only once walls are known to be sound. */
function checkElements(floor: Floor, add: Add) {
  const covering = Object.values(floor.elements).flatMap((element) => ('outline' in element ? [element] : []));
  for (const element of Object.values(floor.elements)) {
    if (element.kind === 'stair' && element.turn !== 'none' && element.after > element.risers - 3) add('Stairs that turn need at least one step before and after the landing.', element.id); // rule 19
    if (element.kind === 'beam' && Math.hypot(element.to.x - element.from.x, element.to.y - element.from.y) < MIN_WALL_LENGTH - EPS_LENGTH) add(`A beam must be at least ${MIN_WALL_LENGTH} mm long.`, element.id);
  }
  if (covering.length === 0) return;
  const { walls } = deriveFloor(floor);
  const dividers = [...walls.values()].filter((wall) => floor.walls[wall.id as keyof Floor['walls']]?.dividesRooms);
  const areas: { element: Element; rings: readonly (readonly { x: number; y: number }[])[] }[] = [];
  for (const element of covering) {
    const { outline } = element;
    if (element.kind === 'ceiling') {
      if (element.thickness > element.drop + EPS_LENGTH) add('A false ceiling cannot be thicker than its drop.', element.id); // rule 18
      if (element.drop > ceilingOver(floor, outline) - EPS_LENGTH) add(`${element.name} would leave no height beneath it.`, element.id); // rule 18
    }
    if (outline.kind === 'room') {
      if (!(outline.roomId in floor.rooms)) add('An element refers to a missing room.', element.id, outline.roomId);
      if (element.kind === 'platform' && element.steps) add('Steps need an area that was drawn, not a whole room.', element.id); // rule 19
    } else if (!isSimple(outline.points)) {
      add(`The outline of ${element.name} must not cross itself.`, element.id); // rule 17
      continue;
    } else {
      if (element.kind === 'platform' && element.steps && element.steps.side >= outline.points.length) add('The steps refer to a side that does not exist.', element.id); // rule 19
      const rings = [outline.points, ...(element.kind === 'platform' ? stepsOf(element).map((step) => step.ring) : [])];
      const wall = dividers.find((each) => rings.some((ring) => areasOverlap([ring], [each.outline])));
      if (wall) add(`${element.name} and a wall would overlap. Move or resize one of them.`, element.id, wall.id); // rule 17
    }
    const rings = areaRings(floor, outline);
    if (!rings) continue;
    const other = areas.find((each) => each.element.kind === element.kind && areasOverlap(each.rings, rings));
    if (other) add(`${other.element.name} and ${element.name} would overlap.`, other.element.id, element.id); // rule 17
    areas.push({ element, rings });
  }
}
