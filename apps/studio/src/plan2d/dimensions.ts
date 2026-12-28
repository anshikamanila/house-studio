import { add, deriveFloor, leftOf, midpoint, scale, type DerivedWall, type Point } from '@house/geometry';
import { clearanceOnWall } from '@house/interaction';
import { planLengthChange, showLength, type Command, type DisplayUnit, type Floor, type OpeningId, type WallId, type WallMeasure } from '@house/model';
import { toScreen, type View } from './view.ts';

/** A number written on the plan. Typing a new one runs the same command as the property panel. */
export interface Dimension {
  id: string;
  kind: 'wall' | 'opening' | 'space';
  /** What it measures, for the field that edits it. */
  name: string;
  value: number;
  text: string;
  at: Point; // screen
  angle: number;
  /** False where the shape of the walls means no single length can be set. */
  editable: boolean;
  command: (value: number) => Command;
}

/** A place beside a wall, `gap` pixels from its face, turned to read along it. */
function beside(view: View, wall: DerivedWall, at: Point, side: 1 | -1, gap: number): Pick<Dimension, 'at' | 'angle'> {
  const normal = scale(leftOf(wall.direction), side);
  const edge = toScreen(view, add(at, scale(normal, wall.thickness / 2)));
  let angle = Math.atan2(-wall.direction.y, wall.direction.x);
  if (angle > Math.PI / 2 - 1e-6) angle -= Math.PI;
  if (angle <= -Math.PI / 2 - 1e-6) angle += Math.PI;
  return { at: { x: edge.x + normal.x * gap, y: edge.y - normal.y * gap }, angle };
}

const onWall = (wall: DerivedWall, u: number) => add(wall.start, scale(wall.direction, u));

/** Every length shown on the plan. Drawing and clicking both use this list. */
export function dimensionsOf(floor: Floor, view: View, unit: DisplayUnit): Dimension[] {
  const derived = deriveFloor(floor);
  const result: Dimension[] = [];
  for (const wall of derived.walls.values()) {
    if (wall.centreLength * view.scale < 55) continue;
    const middle = midpoint(wall.start, wall.end);
    const inLeft = wall.leftRoom && !wall.leftRoom.tooNarrow;
    const inRight = wall.rightRoom && !wall.rightRoom.tooNarrow;
    const label = (measure: WallMeasure, value: number, side: 1 | -1) => {
      const wallId = wall.id as WallId;
      const shown = showLength(value, unit);
      result.push({
        id: wall.id, kind: 'wall', name: measure === 'centre' ? 'Centreline length' : 'Clear length', value, text: measure === 'centre' ? `CL ${shown}` : shown,
        editable: measure === 'centre' || planLengthChange(floor, wallId, 'start').square,
        command: (length) => ({ type: 'wall.setLength', floorId: floor.id, wallId, measure, length, fixed: 'start' }), ...beside(view, wall, middle, side, 11),
      });
    };
    // Inside a room the clear length is shown. A wall with no room shows its centreline length, marked CL.
    if (inLeft) label('left', wall.leftLength, 1);
    if (inRight) label('right', wall.rightLength, -1);
    if (!inLeft && !inRight) label('centre', wall.centreLength, 1);
  }
  for (const opening of derived.openings.values()) {
    if (opening.width * view.scale < 40) continue;
    result.push({
      id: opening.id, kind: 'opening', name: 'Width', value: opening.width, text: showLength(opening.width, unit), editable: true,
      command: (width) => ({ type: 'opening.update', floorId: floor.id, openingId: opening.id as OpeningId, width }),
      ...beside(view, opening.wall, onWall(opening.wall, opening.offset + opening.width / 2), ...openingRow(opening.wall)),
    });
  }
  return result;
}

/** Inside a room, sit beyond the row that holds the wall's clear length. */
function openingRow(wall: DerivedWall): [1 | -1, number] {
  const side = wall.leftRoom && !wall.rightRoom ? -1 : 1;
  return [side, (side === 1 ? wall.leftRoom : wall.rightRoom) ? 27 : 11];
}

/** The clear space on each side of an opening, up to a corner or the next opening. */
export function spacesBeside(floor: Floor, id: OpeningId, view: View, unit: DisplayUnit): Dimension[] {
  const opening = deriveFloor(floor).openings.get(id);
  const space = clearanceOnWall(floor, id);
  if (!opening || !space) return [];
  const { wall, offset, width } = opening;
  const row = openingRow(wall);
  const label = (value: number, u: number, name: string, command: Dimension['command']): Dimension[] =>
    (value * view.scale < 28 ? [] : [{ id, kind: 'space', name, value, text: showLength(value, unit), editable: true, command, ...beside(view, wall, onWall(wall, u), ...row) }]);
  const move = (to: number): Command => ({ type: 'opening.update', floorId: floor.id, openingId: id, offset: Math.max(0, to) });
  return [
    ...label(space.before, offset - space.before / 2, 'Clear space before', (value) => move(offset - space.before + value)),
    ...label(space.after, offset + width + space.after / 2, 'Clear space after', (value) => move(offset + space.after - value)),
  ];
}

export function dimensionAt(floor: Floor, view: View, unit: DisplayUnit, screen: Point, selected: OpeningId | null = null): Dimension | null {
  const all = [...(selected ? spacesBeside(floor, selected, view, unit) : []), ...dimensionsOf(floor, view, unit)];
  return all.find((each) => {
    if (!each.editable) return false;
    const [x, y] = [screen.x - each.at.x, screen.y - each.at.y];
    const [along, across] = [x * Math.cos(each.angle) + y * Math.sin(each.angle), -x * Math.sin(each.angle) + y * Math.cos(each.angle)];
    return Math.abs(across) <= 8 && Math.abs(along) <= each.text.length * 3.6 + 4;
  }) ?? null;
}
