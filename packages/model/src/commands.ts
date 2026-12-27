import { MAX_COORDINATE, roundToStore } from '@house/geometry';
import type { Draft } from 'immer';
import { z } from 'zod';
import { floorId } from './ids.ts';
import { MAX_NAME_LENGTH, displayUnitSchema, type Project } from './schema.ts';

/** Commands are plain data. This schema is also the check applied to untrusted callers. */
export const commandSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('project.rename'), name: z.string() }),
  z.strictObject({ type: z.literal('project.setDisplayUnit'), unit: displayUnitSchema }),
  z.strictObject({ type: z.literal('floor.rename'), floorId, name: z.string() }),
  z.strictObject({ type: z.literal('floor.setElevation'), floorId, elevation: z.number() }),
]);
export type Command = z.infer<typeof commandSchema>;

export type CommandErrorCode = 'invalid-command' | 'not-found' | 'invalid-value' | 'invariant';
export interface CommandError {
  code: CommandErrorCode;
  message: string;
  entityIds: string[];
}

/** Changes the draft, or returns an error. Rounding happens here; checks run afterwards in execute. */
export function applyCommand(draft: Draft<Project>, command: Command): CommandError | undefined {
  switch (command.type) {
    case 'project.rename': {
      const error = checkName(command.name);
      if (error) return error;
      draft.name = command.name.trim();
      return undefined;
    }
    case 'project.setDisplayUnit':
      draft.settings.displayUnit = command.unit;
      return undefined;
    case 'floor.rename':
    case 'floor.setElevation': {
      const floor = draft.floors[command.floorId];
      if (!floor) return { code: 'not-found', message: 'That floor no longer exists.', entityIds: [command.floorId] };
      if (command.type === 'floor.rename') {
        const error = checkName(command.name);
        if (error) return error;
        floor.name = command.name.trim();
      } else {
        if (Math.abs(command.elevation) > MAX_COORDINATE) return invalid('Enter a level between -500 m and 500 m.');
        floor.elevation = roundToStore(command.elevation);
      }
      return undefined;
    }
  }
}

const invalid = (message: string): CommandError => ({ code: 'invalid-value', message, entityIds: [] });

/** Returns an error if a project or floor name cannot be used. */
export function checkName(name: string): CommandError | undefined {
  const length = name.trim().length;
  if (length === 0) return invalid('Enter a name.');
  if (length > MAX_NAME_LENGTH) return invalid(`Use ${MAX_NAME_LENGTH} characters or fewer.`);
  return undefined;
}
