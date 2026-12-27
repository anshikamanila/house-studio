import { enablePatches, produceWithPatches, type Patch } from 'immer';
import { applyCommand, commandSchema, type Command, type CommandError } from './commands.ts';
import { findViolations } from './invariants.ts';
import { projectSchema, type Project } from './schema.ts';

enablePatches();

export type ExecuteResult =
  | { ok: true; project: Project; patches: Patch[]; inverse: Patch[] }
  | { ok: false; error: CommandError };

/** The only way to change a project. Either the whole command applies, or nothing changes. */
export function execute(project: Project, command: Command): ExecuteResult {
  const parsed = commandSchema.safeParse(command);
  if (!parsed.success) {
    return { ok: false, error: { code: 'invalid-command', message: firstIssue(parsed.error), entityIds: [] } };
  }

  let error: CommandError | undefined;
  const [next, patches, inverse] = produceWithPatches(project, (draft) => {
    error = applyCommand(draft, parsed.data);
  });
  if (error) return { ok: false, error };
  if (next === project || patches.length === 0) return { ok: true, project, patches: [], inverse: [] };

  const shape = projectSchema.safeParse(next);
  if (!shape.success) {
    return { ok: false, error: { code: 'invalid-value', message: firstIssue(shape.error), entityIds: [] } };
  }
  const violation = findViolations(next)[0];
  if (violation) return { ok: false, error: { code: 'invariant', ...violation } };
  return { ok: true, project: next, patches, inverse };
}

export function firstIssue(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  const issue = error.issues[0];
  if (!issue) return 'Unknown problem.';
  const path = issue.path.map(String).join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}
