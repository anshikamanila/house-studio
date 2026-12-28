import * as fc from 'fast-check';
import { BARE_FACE } from './schema.ts';
import { describe, expect, it } from 'vitest';
import {
  DOOR, SOLID, windowSpec, HISTORY_LIMIT, copyName, copyProject, createProject, findViolations, formatLength, parseLength,
  readProject, redo, run as runCommand, startHistory, undo, upgrade, execute as executeCommand, type Command, type FloorId, type Project,
} from './index.ts';

const counter = () => {
  let n = 0;
  return () => String((n += 1));
};
const ids = counter();
const run = (history: Parameters<typeof runCommand>[0], next: Command) => runCommand(history, next, ids);
const execute = (project: Project, next: Command) => executeCommand(project, next, ids);
const now = new Date('2026-01-02T03:04:05.000Z');
const make = () => createProject({ name: 'Test house', now, unique: counter() });
const FLOOR: FloorId = 'floor_1';

/** One wall with a door, built as a stored document rather than through commands. */
function withWall(): Project {
  const project = structuredClone(make());
  const floor = project.floors[FLOOR];
  if (!floor) throw new Error('missing floor');
  floor.vertices = { vertex_a: { id: 'vertex_a', x: 0, y: 0 }, vertex_b: { id: 'vertex_b', x: 5000, y: 0 } };
  floor.walls = { wall_a: { id: 'wall_a', startId: 'vertex_a', endId: 'vertex_b', thickness: 200, height: 2700, locked: false, ...SOLID, dividesRooms: true, left: BARE_FACE, right: BARE_FACE } };
  floor.openings = {
    opening_a: { id: 'opening_a', wallId: 'wall_a', kind: 'door', offset: 500, width: 900, height: 2100, sill: 0, locked: false, materialId: null, hinge: 'start', swingSide: 'left', spec: DOOR },
  };
  return project;
}

describe('execute', () => {
  it('applies a command without touching the original', () => {
    const before = make();
    const result = execute(before, { type: 'project.rename', name: '  New name ' });
    expect(result.ok && result.project.name).toBe('New name');
    expect(before.name).toBe('Test house');
  });

  it('rounds lengths to storage precision', () => {
    const result = execute(make(), { type: 'floor.setElevation', floorId: FLOOR, elevation: 2800.00049 });
    expect(result.ok && result.project.floors[FLOOR]?.elevation).toBe(2800);
  });

  it.each<[string, Command, string]>([
    ['blank name', { type: 'project.rename', name: '   ' }, 'invalid-value'],
    ['long name', { type: 'floor.rename', floorId: FLOOR, name: 'x'.repeat(121) }, 'invalid-value'],
    ['missing floor', { type: 'floor.rename', floorId: 'floor_missing', name: 'A' }, 'not-found'],
    ['out of range', { type: 'floor.setElevation', floorId: FLOOR, elevation: 500_001 }, 'invalid-value'],
    ['not finite', { type: 'floor.setElevation', floorId: FLOOR, elevation: Number.NaN }, 'invalid-command'],
  ])('AT-010: rejects %s and adds no undo step', (_name, command, code) => {
    const history = startHistory(make());
    const result = run(history, command);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe(code);
    expect(history.project).toEqual(make());
    expect(history.past).toHaveLength(0);
  });

  it('treats a change to the same value as no change', () => {
    const history = startHistory(make());
    const result = run(history, { type: 'project.rename', name: 'Test house' });
    expect(result.ok && result.history).toBe(history);
  });
});

const command: fc.Arbitrary<Command> = fc.oneof(
  fc.record({ type: fc.constant('project.rename' as const), name: fc.string({ maxLength: 130 }) }),
  fc.record({ type: fc.constant('project.setDisplayUnit' as const), unit: fc.constantFrom('mm' as const, 'cm' as const, 'm' as const) }),
  fc.record({ type: fc.constant('floor.rename' as const), floorId: fc.constantFrom(FLOOR, 'floor_missing' as const), name: fc.string({ maxLength: 130 }) }),
  fc.record({ type: fc.constant('floor.setElevation' as const), floorId: fc.constant(FLOOR), elevation: fc.double({ min: -600_000, max: 600_000 }) }),
);

describe('history', () => {
  it('AT-009: undo and redo restore exact states for any command sequence', async () => {
    await fc.assert(
      fc.property(fc.array(command, { maxLength: 60 }), (commands) => {
        let history = startHistory(make());
        const states = [history.project];
        for (const next of commands) {
          const result = run(history, next);
          if (!result.ok || result.history === history) continue;
          history = result.history;
          states.push(history.project);
          expect(readProject(history.project)).toEqual({ status: 'ok', project: history.project });
        }
        for (const state of states.slice(0, -1).reverse()) {
          history = undo(history);
          expect(history.project).toEqual(state);
        }
        expect(undo(history)).toBe(history);
        for (const state of states.slice(1)) {
          history = redo(history);
          expect(history.project).toEqual(state);
        }
        expect(redo(history)).toBe(history);
      }),
    );
  });

  it('drops redo steps after a new change, and limits its length', () => {
    let history = startHistory(make());
    for (let i = 0; i < HISTORY_LIMIT + 5; i += 1) {
      const result = run(history, { type: 'project.rename', name: `Name ${i}` });
      if (result.ok) history = result.history;
    }
    expect(history.past).toHaveLength(HISTORY_LIMIT);
    history = undo(history);
    expect(history.future).toHaveLength(1);
    const result = run(history, { type: 'project.rename', name: 'Branch' });
    expect(result.ok && result.history.future).toEqual([]);
  });
});

describe('readProject', () => {
  it('accepts valid documents after a JSON round trip', () => {
    const project = withWall();
    expect(readProject(JSON.parse(JSON.stringify(project)))).toEqual({ status: 'ok', project });
  });

  it('AT-008: refuses newer versions and damaged documents', () => {
    expect(readProject({ ...make(), schemaVersion: 99 })).toEqual({ status: 'newer-version', version: 99 });
    for (const bad of [null, 'text', [], {}, { schemaVersion: 1 }, { ...make(), extra: 1 }]) {
      expect(readProject(bad).status).toBe('corrupt');
    }
  });

  it('upgrades step by step without changing the input', () => {
    const input = { schemaVersion: 1, a: 1 };
    const steps = { 1: (d: Record<string, unknown>) => ({ ...d, b: 2 }), 2: (d: Record<string, unknown>) => ({ ...d, c: d.b }) };
    expect(upgrade(input, steps, 3)).toEqual({ status: 'ok', document: { schemaVersion: 3, a: 1, b: 2, c: 2 } });
    expect(input).toEqual({ schemaVersion: 1, a: 1 });
    expect(upgrade(input, {}, 2).status).toBe('corrupt');
  });
});

describe('invariants', () => {
  const edit = (change: (floor: NonNullable<Project['floors'][FloorId]>) => void) => {
    const project = withWall();
    const floor = project.floors[FLOOR];
    if (floor) change(floor);
    return findViolations(project).map((violation) => violation.message);
  };

  it('accepts the valid fixture', () => {
    expect(findViolations(withWall())).toEqual([]);
  });

  it.each<[string, Parameters<typeof edit>[0], RegExp]>([
    ['missing corner', (f) => { delete f.vertices.vertex_b; }, /missing corner/],
    ['unused corner', (f) => { f.vertices.vertex_c = { id: 'vertex_c', x: 1, y: 1 }; }, /not used/],
    ['short wall', (f) => { f.vertices.vertex_b = { id: 'vertex_b', x: 5, y: 0 }; }, /shorter/],
    ['duplicate wall', (f) => { f.walls.wall_b = { id: 'wall_b', startId: 'vertex_b', endId: 'vertex_a', thickness: 100, height: 2700, locked: false, ...SOLID, dividesRooms: true, left: BARE_FACE, right: BARE_FACE }; }, /same corners/],
    ['missing host wall', (f) => { f.walls = {}; f.vertices = {}; }, /missing wall/],
    ['opening too tall', (f) => { f.openings.opening_b = { id: 'opening_b', wallId: 'wall_a', kind: 'window', offset: 2000, width: 1000, height: 1800, sill: 1000, locked: false, materialId: null, spec: windowSpec(1000) }; }, /higher/],
    ['overlapping openings', (f) => { f.openings.opening_b = { id: 'opening_b', wallId: 'wall_a', kind: 'window', offset: 1399, width: 1000, height: 1200, sill: 900, locked: false, materialId: null, spec: windowSpec(1000) }; }, /overlap/],
    ['missing image', (f) => { f.underlay = { assetId: 'asset_x', origin: { x: 0, y: 0 }, mmPerPixel: 1, rotation: 0, calibrated: false, opacity: 1, visible: true, locked: false }; }, /missing file/],
    ['wrong key', (f) => { f.rooms.room_a = { id: 'room_b', name: 'A', floorFinish: null, ceilingFinish: null, ceilingHeight: null, boundary: [], anchor: { x: 0, y: 0 } }; }, /wrong ID/],
  ])('reports: %s', (_name, change, message) => {
    expect(edit(change).some((text) => message.test(text))).toBe(true);
  });
});

describe('copying', () => {
  it('changes only the ID, name and creation date', () => {
    const original = withWall();
    const copy = copyProject(original, { name: 'Copy', now: new Date(0), unique: () => 'new' });
    expect(copy).toEqual({ ...original, id: 'project_new', name: 'Copy', createdAt: '1970-01-01T00:00:00.000Z' });
  });
  it('keeps long names within the limit', () => {
    expect(copyName('House', 120)).toBe('House (copy)');
    expect(copyName('x'.repeat(120), 120)).toHaveLength(120);
  });
});

describe('units', () => {
  it.each([['2700', 'mm', 2700], ['2.7 m', 'mm', 2700], ['-15cm', 'm', -150], ['.5', 'm', 500], ['2.8', 'm', 2800]] as const)(
    'reads %s in %s', (text, unit, expected) => { expect(parseLength(text, unit)).toBe(expected); },
  );
  it.each(['', 'abc', '2,800', '1 yd', '1e3', '--2'])('refuses "%s"', (text) => {
    expect(parseLength(text, 'mm')).toBeNull();
  });
  it('shows and re-reads any stored length exactly', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: -500_000_000, max: 500_000_000 }), fc.constantFrom('mm' as const, 'cm' as const, 'm' as const), (steps, unit) => {
        const mm = steps / 1000;
        expect(parseLength(formatLength(mm, unit), unit)).toBe(mm === 0 ? 0 : mm);
      }),
    );
  });
});
