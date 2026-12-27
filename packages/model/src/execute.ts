import { enablePatches, produceWithPatches, type Patch } from 'immer';
import { applyCommand, commandSchema, type Command } from './commands.ts';
import type { UniqueSource } from './ids.ts';
import { findViolations } from './invariants.ts';
import { Refusal, type CommandError } from './refusal.ts';
import { reconcileRooms } from './rooms.ts';
import { projectSchema, type Floor, type Project } from './schema.ts';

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

  // Room identity is part of the same change, so that one undo restores both.
  const [matched, roomPatches, roomInverse] = produceWithPatches(next, (draft) => {
    for (const after of Object.values(next.floors)) {
      const before = project.floors[after.id];
      if (!before || !wallsDiffer(before, after)) continue;
      const floor = draft.floors[after.id];
      if (floor) floor.rooms = reconcileRooms(before, after, lineage, unique);
    }
  });
  return { ok: true, project: matched, patches: [...patches, ...roomPatches], inverse: [...roomInverse, ...inverse] };
}

const wallsDiffer = (a: Floor, b: Floor) => a.walls !== b.walls || a.vertices !== b.vertices;
const refuse = (code: CommandError['code'], message: string, entityIds: string[] = []): ExecuteResult => ({ ok: false, error: { code, message, entityIds } });

export function firstIssue(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  const issue = error.issues[0];
  if (!issue) return 'Unknown problem.';
  const path = issue.path.map(String).join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}
