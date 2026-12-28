import { enablePatches, produceWithPatches, type Patch } from 'immer';
import { applyCommand, commandSchema, dropUnusedModels, tidyGroups, type Command } from './commands.ts';
import { tidyOrigins } from './finishes.ts';
import { tidyItems } from './items.ts';
import type { UniqueSource } from './ids.ts';
import { findViolations } from './invariants.ts';
import { Refusal, firstIssue, type CommandError } from './refusal.ts';
import { reconcileRooms } from './rooms.ts';
import { projectSchema, type Floor, type Project, type Wall } from './schema.ts';
import { buildOf, nameOf } from './topology.ts';

enablePatches();

export type ExecuteResult =
  | { ok: true; project: Project; patches: Patch[]; inverse: Patch[] }
  | { ok: false; error: CommandError };

/** The only way to change a project. Either the whole command applies, or nothing changes. */
export function execute(project: Project, command: Command, unique: UniqueSource): ExecuteResult {
  const parsed = commandSchema.safeParse(command);
  if (!parsed.success) return refuse('invalid-command', firstIssue(parsed.error));

  const lineage = new Map<string, string>();
  let edited: readonly [Project, Patch[], Patch[]];
  try {
    edited = produceWithPatches(project, (draft) => {
      applyCommand(draft, parsed.data, { unique, lineage });
      for (const floor of Object.values(draft.floors)) for (const id of tidyItems(floor)) Reflect.deleteProperty(floor.elements, id);
      dropUnusedModels(draft);
      for (const floor of Object.values(draft.floors)) if (Object.keys(floor.groups).length > 0) tidyGroups(floor, lineage);
      for (const floor of Object.values(draft.floors)) tidyOrigins(floor, lineage);
    });
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, error: error.detail };
    throw error;
  }
  const [next, patches, inverse] = edited;
  if (patches.length === 0) return { ok: true, project, patches: [], inverse: [] };

  const shape = projectSchema.safeParse(next);
  if (!shape.success) return refuse('invalid-value', firstIssue(shape.error));
  const violation = findViolations(next)[0];
  if (violation) return refuse('invariant', violation.message, violation.entityIds);

  const locked = isRestore(parsed.data) ? null : lockedChange(project, next);
  if (locked) return refuse('blocked', locked.message, locked.entityIds);

  // A restored version brings its own room records, already matched.
  if (isRestore(parsed.data)) return { ok: true, project: next, patches, inverse };

  // Room identity is part of the same change, so that one undo restores both.
  const [matched, roomPatches, roomInverse] = produceWithPatches(next, (draft) => {
    for (const after of Object.values(next.floors)) {
      const before = project.floors[after.id] ?? { ...after, vertices: {}, walls: {}, openings: {}, rooms: {}, elements: {}, groups: {} };
      if (!wallsDiffer(before, after)) continue;
      const floor = draft.floors[after.id];
      if (!floor) continue;
      floor.rooms = reconcileRooms(before, after, lineage, unique);
      // What covers a whole room goes with the room.
      const orphans = Object.values(after.elements).filter((element) => 'outline' in element && element.outline.kind === 'room' && !(element.outline.roomId in floor.rooms));
      for (const { id } of orphans) Reflect.deleteProperty(floor.elements, id);
      if (orphans.length > 0) tidyGroups(floor, lineage);
    }
  });
  // A room that has grown can bring its platform or ceiling up against another one.
  const late = matched === next ? undefined : findViolations(matched)[0];
  if (late) return refuse('invariant', late.message, late.entityIds);
  return { ok: true, project: matched, patches: [...patches, ...roomPatches], inverse: [...roomInverse, ...inverse] };
}

const isRestore = (command: Command) => command.type === 'project.restore' || (command.type === 'batch' && command.commands.some((each) => each.type === 'project.restore'));

/** Finds a locked item that would change, even through something attached to it. An opening is locked to its place on its wall. */
function lockedChange(before: Project, after: Project): { message: string; entityIds: string[] } | null {
  for (const old of Object.values(before.floors)) {
    const now = after.floors[old.id];
    if (now === old) continue;
    for (const wall of Object.values(old.walls)) {
      const next = now?.walls[wall.id];
      if (!wall.locked || next?.locked === false || (now && next && sameWall(old, wall, now, next))) continue;
      return { message: 'This would change a locked wall. Unlock it first.', entityIds: [wall.id] };
    }
    for (const opening of Object.values(old.openings)) {
      const next = now?.openings[opening.id];
      if (!opening.locked || next === opening || next?.locked === false) continue;
      if (next && JSON.stringify({ ...next }) === JSON.stringify({ ...opening })) continue;
      return { message: `This would change a locked ${nameOf(opening)}. Unlock it first.`, entityIds: [opening.id] };
    }
    for (const element of Object.values(old.elements)) {
      const next = now?.elements[element.id];
      if (!element.locked || next === element || next?.locked === false) continue;
      if (next && JSON.stringify(next) === JSON.stringify(element)) continue;
      return { message: `${element.name} is locked. Unlock it first.`, entityIds: [element.id] };
    }
  }
  return null;
}

function sameWall(before: Floor, a: Wall, after: Floor, b: Wall): boolean {
  if (a.thickness !== b.thickness || a.height !== b.height || JSON.stringify([a.left, a.right, buildOf(a)]) !== JSON.stringify([b.left, b.right, buildOf(b)])) return false;
  return ([[a.startId, b.startId], [a.endId, b.endId]] as const).every(([from, to]) => {
    const [p, q] = [before.vertices[from], after.vertices[to]];
    return p !== undefined && q !== undefined && p.x === q.x && p.y === q.y;
  });
}

const wallsDiffer = (a: Floor, b: Floor) => a.walls !== b.walls || a.vertices !== b.vertices;
const refuse = (code: CommandError['code'], message: string, entityIds: string[] = []): ExecuteResult => ({ ok: false, error: { code, message, entityIds } });
