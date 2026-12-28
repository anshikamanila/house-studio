import * as fc from 'fast-check';
import { expect } from 'vitest';
import {
  BUILDS, CUTOUT, DOOR, copyFragment, createProject, fresh, findViolations, readProject, redo, run, startHistory, undo,
  type Command, type ElementId, type Finish, type Floor, type FloorId, type Place, type Project, type WallId,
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

const chooseWalls = (project: Project, picks: number[]) => [...new Set(picks.flatMap((n) => choose(floorOf(project)?.walls, n) ?? []))];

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
  { weight: 3, arbitrary: fc.tuple(fc.array(pick, { minLength: 1, maxLength: 4 }), point, fc.constantFrom(0, 0, 90, 180, 37)).map(([picks, to, degrees]): Step => (project) => {
    const wallIds = chooseWalls(project, picks);
    return wallIds.length > 0 ? { type: 'walls.transform', floorId: FLOOR, wallIds, by: { x: to.x - 4000, y: to.y - 4000 }, angle: (degrees * Math.PI) / 180, about: { x: 4000, y: 4000 } } : null;
  }) },
  { weight: 2, arbitrary: fc.tuple(fc.array(pick, { minLength: 1, maxLength: 4 }), point).map(([picks, by]): Step => (project) => {
    const floor = floorOf(project);
    const elements = picks.flatMap((n) => choose(floor?.elements, n) ?? []);
    const fragment = floor && copyFragment(floor, chooseWalls(project, picks), elements);
    return fragment ? { type: 'fragment.add', floorId: FLOOR, fragment, by } : null;
  }) },
  { weight: 1, arbitrary: fc.tuple(fc.array(pick, { minLength: 2, maxLength: 4 }), fc.boolean()).map(([picks, together]): Step => (project) => {
    const wallIds = chooseWalls(project, picks);
    const openingId = choose(floorOf(project)?.openings, picks[0] ?? 0);
    const elementId = choose(floorOf(project)?.elements, picks[0] ?? 0);
    const members = [...wallIds, ...(openingId ? [openingId] : []), ...(elementId ? [elementId] : [])];
    if (members.length < 2) return null;
    if (together) return { type: 'group.add', floorId: FLOOR, name: 'Group', members };
    return { type: 'batch', commands: [{ type: 'items.lock', floorId: FLOOR, ids: members.slice(0, 1), locked: true }, { type: 'project.rename', name: `House ${picks.length}` }] };
  }) },
  { weight: 1, arbitrary: pick.map((n) => onWall(n, (wallId) => ({ type: 'items.lock', floorId: FLOOR, ids: [wallId], locked: false }))) },
  { weight: 1, arbitrary: fc.tuple(fc.integer({ min: -2, max: 4 }), fc.constantFrom(null, 'outer' as const, 'all' as const)).map(([level, what]): Step => () => ({
    type: 'floor.add', name: `Level ${level}`, elevation: level * 3000, copy: what && { from: FLOOR, what },
  })) },
  { weight: 3, arbitrary: fc.tuple(pick, fc.constantFrom('floor' as const, 'left' as const, 'right' as const, 'strip' as const, 'remove' as const), fc.integer({ min: 0, max: 5 })).map(([n, on, k]): Step => (project) => {
    const materialId = `material_${k}` as const;
    const add: Command = { type: 'material.set', material: { id: materialId, name: `Material ${k}`, category: 'paint', colour: '#ffffff', look: 'plain', assetId: null, repeat: { width: 100, height: 100 }, roughness: 1, metalness: 0 } };
    const [roomId, wallId] = [choose(floorOf(project)?.rooms, n), choose(floorOf(project)?.walls, n)];
    const finish = (origin: Extract<Finish, { kind: 'tiles' }>['origin']): Finish => ({ kind: 'tiles', materialId, width: 300, height: 300, joint: { width: 2, colour: '#000000' }, pattern: 'grid', rotation: 0, origin, sliverLimit: 100, sparePercent: 10, boxSize: null });
    if (on === 'remove') return { type: 'material.remove', materialId };
    if (on === 'floor') {
      const from = roomId && floorOf(project)?.rooms[roomId]?.boundary[0];
      return from ? { type: 'batch', commands: [add, { type: 'finish.set', floorId: FLOOR, surfaces: [{ on, roomId }], finish: finish({ at: 'wall', wallId: from }) }] } : null;
    }
    if (!wallId) return null;
    if (on === 'strip') return { type: 'batch', commands: [add, { type: 'band.add', floorId: FLOOR, faces: [{ wallId, side: 'left' }], bottom: k * 400, height: 400, finish: finish({ at: 'surface', x: 'left', y: 'bottom' }) }] };
    return { type: 'batch', commands: [add, { type: 'finish.set', floorId: FLOOR, surfaces: [{ on: 'wall', wallId, side: on }], finish: { kind: 'material', materialId, rotation: 0 } }] };
  }) },
  // Phase 6: partitions, cut-outs, door types and elements
  { weight: 3, arbitrary: fc.tuple(point, point, fc.constantFrom('solid' as const, 'timber' as const, 'metal' as const, 'glass' as const), fc.boolean()).map(([from, to, made, dividesRooms]): Step => () => ({ type: 'walls.add', floorId: FLOOR, segments: [{ from, to }], thickness: 100, height: 1200, build: BUILDS[made], dividesRooms })) },
  { weight: 1, arbitrary: fc.tuple(pick, fc.boolean()).map(([n, dividesRooms]) => onWall(n, (wallId) => ({ type: 'wall.update', floorId: FLOOR, wallId, dividesRooms }))) },
  { weight: 3, arbitrary: fc.tuple(pick, fc.integer({ min: 0, max: 5000 }), fc.constantFrom('left' as const, 'right' as const, null), fc.boolean()).map(([n, offset, side, end]) => onWall(n, (wallId) => (n % 2
    ? { type: 'opening.add', floorId: FLOOR, wallId, kind: 'cutout', offset, width: 600, height: 800, sill: 100, spec: { ...CUTOUT, niche: side && { side, depth: 60 }, shape: { type: 'polygon', points: [{ x: 0, y: 0 }, { x: 1, y: 0.25 }, { x: 0.5, y: 1 }] } } }
    : { type: 'opening.add', floorId: FLOOR, wallId, kind: 'door', offset, width: 800, height: 1100, sill: 0, hinge: end ? 'end' : 'start', swingSide: side ?? 'left', spec: { ...DOOR, type: 'pocket' } }))) },
  { weight: 4, arbitrary: fc.tuple(pick, point, point, fc.integer({ min: 0, max: 5 })).map(([n, a, b, what]): Step => (project) => {
    const roomId = choose(floorOf(project)?.rooms, n);
    const area = { kind: 'polygon' as const, points: [a, { x: a.x + 800, y: a.y }, { x: a.x + 800, y: a.y + 600 }, { x: a.x, y: a.y + 600 }] };
    const outline = n % 3 === 0 && roomId ? { kind: 'room' as const, roomId } : area;
    const element = [
      fresh.platform(outline), fresh.ceiling(outline), fresh.column(a), fresh.beam(a, b), { ...fresh.stair(a, 3000), turn: n % 2 ? 'left' as const : 'none' as const },
      { ...fresh.platform(area), steps: { side: n % 5, risers: 2, going: 250, width: null } },
    ][what];
    return element ? { type: 'element.add', floorId: FLOOR, element } : null;
  }) },
  { weight: 2, arbitrary: fc.tuple(fc.array(pick, { minLength: 1, maxLength: 3 }), point, fc.constantFrom(0, 90, 37)).map(([picks, to, degrees]): Step => (project) => {
    const chosen = [...new Set(picks.flatMap((n): ElementId[] => { const id = choose(floorOf(project)?.elements, n); return id ? [id] : []; }))];
    const [first] = chosen;
    if (!first) return null;
    if (picks.length === 3) return { type: 'element.delete', floorId: FLOOR, elementId: first };
    return { type: 'elements.transform', floorId: FLOOR, ids: chosen, by: { x: to.x - 4000, y: to.y - 4000 }, angle: (degrees * Math.PI) / 180, about: { x: 4000, y: 4000 } };
  }) },
  // Phase 9: items on the floor, ceilings, walls, in cut-outs and on each other
  { weight: 5, arbitrary: fc.tuple(pick, point, fc.constantFrom('floor' as const, 'ceiling' as const, 'wall' as const, 'opening' as const, 'item' as const, 'beam' as const), fc.integer({ min: 0, max: 3000 })).map(([n, at, on, along]): Step => (project) => {
    const floor = floorOf(project);
    const wallId = choose(floor?.walls, n);
    const openingId = choose(floor?.openings, n);
    const hostId = choose(floor?.elements, n);
    const beamId = choose(Object.fromEntries(Object.entries(floor?.elements ?? {}).filter(([, element]) => element.kind === 'beam')) as Floor['elements'], n);
    const place: Place | null = on === 'floor' ? { on, at, rotation: along % 360, height: 0 }
      : on === 'ceiling' ? { on, at, rotation: 0, drop: 0 }
      : on === 'wall' ? wallId ? { on, wallId, side: n % 2 ? 'left' : 'right', along, height: 900, gap: 0 } : null
      : on === 'opening' ? openingId ? { on, openingId, side: n % 2 ? 'left' : 'right', along: along % 600, height: 0 } : null
      : on === 'beam' ? beamId ? { on, beamId, side: n % 3 === 0 ? 'under' : n % 2 ? 'left' : 'right', along, height: 50 } : null
      : hostId ? { on, hostId, x: 100, y: 0, height: 0, rotation: 45 } : null;
    const spec = { form: 'table' as const, shape: 'round' as const, thickness: 30, legs: 'pedestal' as const };
    return place && { type: 'element.add', floorId: FLOOR, element: { kind: 'item', place, size: { width: 600, depth: 400, height: 500 }, spec, rests: false, finishes: {} } };
  }) },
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
