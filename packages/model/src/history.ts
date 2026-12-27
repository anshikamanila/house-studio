import { applyPatches, type Patch } from 'immer';
import type { Command } from './commands.ts';
import { execute } from './execute.ts';
import type { UniqueSource } from './ids.ts';
import type { CommandError } from './refusal.ts';
import type { Project } from './schema.ts';

export const HISTORY_LIMIT = 200;

interface Step {
  patches: Patch[];
  inverse: Patch[];
}

export interface History {
  readonly project: Project;
  readonly past: readonly Step[];
  readonly future: readonly Step[];
}

export const startHistory = (project: Project): History => ({ project, past: [], future: [] });

export type RunResult = { ok: true; history: History } | { ok: false; error: CommandError };

export function run(history: History, command: Command, unique: UniqueSource): RunResult {
  const result = execute(history.project, command, unique);
  if (!result.ok) return result;
  if (result.patches.length === 0) return { ok: true, history };
  const past = [...history.past, { patches: result.patches, inverse: result.inverse }].slice(-HISTORY_LIMIT);
  return { ok: true, history: { project: result.project, past, future: [] } };
}

export function undo(history: History): History {
  const step = history.past.at(-1);
  if (!step) return history;
  return {
    project: applyPatches(history.project, step.inverse),
    past: history.past.slice(0, -1),
    future: [step, ...history.future],
  };
}

export function redo(history: History): History {
  const [step, ...future] = history.future;
  if (!step) return history;
  return { project: applyPatches(history.project, step.patches), past: [...history.past, step], future };
}
