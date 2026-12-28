import * as fc from 'fast-check';
import { expect } from 'vitest';
import {
  createProject, findViolations, readProject, redo, run, startHistory, undo,
  type Command, type FloorId, type Project, type WallId,
} from './index.ts';

const FLOOR: FloorId = 'floor_1';
const coordinate = fc.oneof({ weight: 4, arbitrary: fc.integer({ min: 0, max: 8 }).map((n) => n * 1000) }, { weight: 1, arbitrary: fc.double({ min: 0, max: 8000, noNaN: true }) });
const point = fc.record({ x: coordinate, y: coordinate });
const pick = fc.nat(1000);

type Step = (project: Project) => Command | null;
const floorOf = (project: Project) => project.floors[FLOOR];
const choose = <T extends string>(table: Readonly<Record<T, unknown>> | undefined, n: number) => {
  const keys = Object.keys(table ?? {}) as T[];
  return keys[n % Math.max(1, keys.length)];
};
const onWall = (n: number, make: (wallId: WallId) => Command): Step => (project) => {
  const id = choose(floorOf(project)?.walls, n);
  return id ? make(id) : null;
};

const step: fc.Arbitrary<Step> = fc.oneof(
  { weight: 6, arbitrary: fc.tuple(point, point, fc.constantFrom(100, 200, 300)).map(([from, to, thickness]): Step => () => ({ type: 'walls.add', floorId: FLOOR, segments: [{ from, to }], thickness, height: 2700 })) },
  { weight: 3, arbitrary: fc.tuple(point, point).map(([a, c]): Step => () => ({
    type: 'walls.add', floorId: FLOOR, thickness: 200, height: 2700,
    segments: [[a, { x: c.x, y: a.y }], [{ x: c.x, y: a.y }, c], [c, { x: a.x, y: c.y }], [{ x: a.x, y: c.y }, a]].map(([from = a, to = a]) => ({ from, to })),
  })) },
  { weight: 2, arbitrary: fc.tuple(pick, fc.constantFrom('centre' as const, 'left' as const, 'right' as const), fc.integer({ min: 500, max: 9000 }), fc.constantFrom('start' as const, 'end' as const)).map(([n, measure, length, fixed]) => onWall(n, (wallId) => ({ type: 'wall.setLength', floorId: FLOOR, wallId, measure, length, fixed }))) },
  { weight: 2, arbitrary: fc.tuple(pick, fc.integer({ min: -1500, max: 1500 })).map(([n, sideways]) => onWall(n, (wallId) => ({ type: 'wall.move', floorId: FLOOR, wallId, sideways }))) },
  { weight: 1, arbitrary: fc.tuple(pick, fc.integer({ min: 50, max: 400 })).map(([n, thickness]) => onWall(n, (wallId) => ({ type: 'wall.update', floorId: FLOOR, wallId, thickness }))) },
  { weight: 1, arbitrary: pick.map((n) => onWall(n, (wallId) => ({ type: 'wall.delete', floorId: FLOOR, wallId }))) },
  { weight: 2, arbitrary: fc.tuple(pick, point).map(([n, to]): Step => (project) => {
    const vertexId = choose(floorOf(project)?.vertices, n);
    return vertexId ? { type: 'vertex.move', floorId: FLOOR, vertexId, to } : null;
  }) },
  { weight: 1, arbitrary: pick.map((n): Step => (project) => {
    const vertexId = choose(floorOf(project)?.vertices, n);
    return vertexId ? { type: 'vertex.join', floorId: FLOOR, vertexId } : null;
  }) },
  { weight: 4, arbitrary: fc.tuple(pick, fc.integer({ min: 0, max: 5000 }), fc.integer({ min: 400, max: 2000 })).map(([n, offset, width]) => onWall(n, (wallId) => ({ type: 'opening.add', floorId: FLOOR, wallId, kind: n % 2 ? 'door' : 'window', offset, width, height: 1200, sill: 0 }))) },
  { weight: 1, arbitrary: fc.tuple(pick, fc.integer({ min: 0, max: 5000 })).map(([n, offset]): Step => (project) => {
    const openingId = choose(floorOf(project)?.openings, n);
    return openingId ? { type: 'opening.update', floorId: FLOOR, openingId, offset } : null;
  }) },
  { weight: 1, arbitrary: pick.map((n): Step => (project) => {
    const roomId = choose(floorOf(project)?.rooms, n);
    return roomId ? { type: 'room.rename', floorId: FLOOR, roomId, name: `Named ${n}` } : null;
  }) },
  { weight: 1, arbitrary: fc.tuple(fc.integer({ min: -2, max: 4 }), fc.constantFrom(null, 'outer' as const, 'all' as const)).map(([level, what]): Step => () => ({
    type: 'floor.add', name: `Level ${level}`, elevation: level * 3000, copy: what && { from: FLOOR, what },
  })) },
  { weight: 1, arbitrary: fc.tuple(pick, fc.integer({ min: -2, max: 4 }), fc.boolean()).map(([n, level, remove]): Step => (project) => {
    const others = project.floorOrder.filter((id) => id !== FLOOR);
    const floorId = others[n % Math.max(1, others.length)];
    if (!floorId) return null;
    return remove ? { type: 'floor.delete', floorId } : { type: 'floor.setElevation', floorId, elevation: level * 3000 };
  }) },
);

/** AT-160: whatever is done, the project stays valid, and undoing or redoing everything is exact. */
export async function checkRandomEdits(numRuns: number, seed: number) {
  let applied = 0;
  await fc.assert(
    fc.property(fc.array(step, { maxLength: 100, size: 'max' }), (steps) => {
      let n = 0;
      const unique = () => String((n += 1));
      const start = createProject({ name: 'Random', now: new Date(0), unique });
      let history = startHistory(start);
      for (const next of steps) {
        const command = next(history.project);
        if (!command) continue;
        const result = run(history, command, unique);
        if (!result.ok) continue;
        if (result.history !== history) applied += 1;
        history = result.history;
        expect(findViolations(history.project)).toEqual([]);
      }
      const end = history.project;
      expect(readProject(JSON.parse(JSON.stringify(end)))).toEqual({ status: 'ok', project: end });
      while (history.past.length > 0) history = undo(history);
      expect(history.project).toEqual(start);
      while (history.future.length > 0) history = redo(history);
      expect(history.project).toEqual(end);
    }),
    { numRuns, seed },
  );
  expect(applied).toBeGreaterThan(numRuns * 5); // the test would mean little if most steps were refused
}
