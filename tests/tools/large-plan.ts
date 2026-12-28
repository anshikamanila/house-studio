import { deriveFloor } from '@house/geometry';
import { createProject, execute, type Command, type Project, type WallId } from '@house/model';

/** A 12 x 12 grid of rooms: 312 walls, with 100 doors. Used to measure speed. */
export function largePlan(doors = 100): { project: Project; unique: () => string } {
  let n = 0;
  const unique = () => String((n += 1));
  let project = createProject({ name: 'Large plan', now: new Date(0), unique });
  const floorId = project.floorOrder[0];
  if (!floorId) throw new Error('no floor');
  const run = (command: Command) => {
    const result = execute(project, command, unique);
    if (!result.ok) throw new Error(result.error.message);
    project = result.project;
  };
  const lines = Array.from({ length: 13 }, (_, i) => i * 3000);
  const segments = lines.flatMap((at) => [
    { from: { x: 0, y: at }, to: { x: 36_000, y: at } },
    { from: { x: at, y: 0 }, to: { x: at, y: 36_000 } },
  ]);
  run({ type: 'walls.add', floorId, segments, thickness: 100, height: 2700 });
  const floor = project.floors[floorId];
  if (!floor) throw new Error('no floor');
  for (const id of [...deriveFloor(floor).walls.keys()].slice(0, doors)) {
    run({ type: 'opening.add', floorId, wallId: id as WallId, kind: 'door', offset: 1000, width: 900, height: 2100, sill: 0 });
  }
  return { project, unique };
}
