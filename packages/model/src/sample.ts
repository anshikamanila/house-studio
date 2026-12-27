import { deriveFloor, insideRings, nearest, nearestOnSegment, type Point } from '@house/geometry';
import type { Command } from './commands.ts';
import { createProject } from './create.ts';
import { execute } from './execute.ts';
import type { UniqueSource, WallId } from './ids.ts';
import { activeRooms } from './rooms.ts';
import { positionAlong } from './topology.ts';

const OUTER = 300;
const INNER = 100;
const HEIGHT = 2700;

/** Builds the sample flat with the same commands a user's edits produce. */
export function createSample(input: { now: Date; unique: UniqueSource }) {
  let project = createProject({ name: 'Sample garden flat', ...input });
  const floorId = project.floorOrder[0];
  if (!floorId) throw new Error('A new project has no floor.');
  const run = (command: Command) => {
    const result = execute(project, command, input.unique);
    if (!result.ok) throw new Error(`The sample project is invalid: ${result.error.message}`);
    project = result.project;
  };
  const floor = () => {
    const found = project.floors[floorId];
    if (!found) throw new Error('The sample floor is missing.');
    return found;
  };
  const walls = (thickness: number, lines: [number, number, number, number][]) => {
    run({
      type: 'walls.add', floorId, thickness, height: HEIGHT,
      segments: lines.map(([x1, y1, x2, y2]) => ({ from: { x: x1, y: y1 }, to: { x: x2, y: y2 } })),
    });
  };
  /** Places an opening centred on a point of the plan. */
  const opening = (kind: 'door' | 'window', centre: Point, width: number, height: number, sill: number) => {
    const wall = nearest([...deriveFloor(floor()).walls.values()], (each) => nearestOnSegment(centre, each.start, each.end).gap, 1);
    if (!wall) throw new Error('The sample opening is not on a wall.');
    run({ type: 'opening.add', floorId, wallId: wall.id as WallId, kind, width, height, sill, offset: positionAlong(wall, centre) - width / 2 });
  };

  walls(OUTER, [[0, 0, 10000, 0], [10000, 0, 10000, 7000], [10000, 7000, 0, 7000], [0, 7000, 0, 0]]);
  walls(INNER, [[6000, 0, 6000, 7000], [6000, 3000, 10000, 3000], [7600, 0, 7600, 3000]]);

  opening('door', { x: 6800, y: 0 }, 1000, 2100, 0);
  opening('door', { x: 6000, y: 1500 }, 900, 2100, 0);
  opening('door', { x: 7600, y: 2200 }, 800, 2100, 0);
  opening('door', { x: 6800, y: 3000 }, 900, 2100, 0);
  opening('window', { x: 3000, y: 0 }, 2400, 1500, 800);
  opening('window', { x: 0, y: 3500 }, 1800, 1500, 800);
  opening('window', { x: 3000, y: 7000 }, 2400, 1500, 800);
  opening('window', { x: 8000, y: 7000 }, 1800, 1300, 900);
  opening('window', { x: 10000, y: 1500 }, 600, 600, 1500);

  const names: [string, Point][] = [
    ['Living and kitchen', { x: 3000, y: 3500 }], ['Bedroom', { x: 8000, y: 5000 }],
    ['Hall', { x: 6800, y: 1500 }], ['Bathroom', { x: 8800, y: 1500 }],
  ];
  for (const [name, at] of names) {
    const room = [...activeRooms(floor())].find(([, each]) => insideRings(at, each.net));
    if (!room) throw new Error(`The sample room "${name}" is not enclosed.`);
    run({ type: 'room.rename', floorId, roomId: room[0], name });
  }
  return project;
}
