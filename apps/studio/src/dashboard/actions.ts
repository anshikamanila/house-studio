import { MAX_NAME_LENGTH, copyName, copyProject, createProject, execute, type ProjectId } from '@house/model';
import type { LoadResult } from '@house/persistence';
import { describeError, describeSaveProblem, repository, unique } from '../app/services.ts';

type Outcome<T> = { ok: true; value: T } | { ok: false; message: string };

async function attempt<T>(work: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
  try {
    return await work();
  } catch (error) {
    return { ok: false, message: `The browser's storage did not respond (${describeError(error)}).` };
  }
}

const unreadable = (result: Exclude<LoadResult, { status: 'ok' }>): Outcome<never> => ({
  ok: false,
  message: result.status === 'not-found'
    ? 'This project was already deleted, probably in another tab.'
    : 'This project cannot be read. Open it to see why.',
});

export const createNew = (name: string) => attempt<ProjectId>(async () => {
  const project = createProject({ name, now: new Date(), unique });
  const result = await repository.save(project, 0);
  return result.status === 'ok' ? { ok: true, value: project.id } : { ok: false, message: describeSaveProblem(result) };
});

export const rename = (id: ProjectId, name: string) => attempt<null>(async () => {
  const loaded = await repository.load(id);
  if (loaded.status !== 'ok') return unreadable(loaded);
  const changed = execute(loaded.project, { type: 'project.rename', name });
  if (!changed.ok) return { ok: false, message: changed.error.message };
  if (changed.project === loaded.project) return { ok: true, value: null };
  const result = await repository.save(changed.project, loaded.revision);
  return result.status === 'ok' ? { ok: true, value: null } : { ok: false, message: describeSaveProblem(result) };
});

export const duplicate = (id: ProjectId) => attempt<string>(async () => {
  const loaded = await repository.load(id);
  if (loaded.status !== 'ok') return unreadable(loaded);
  const copy = copyProject(loaded.project, { name: copyName(loaded.project.name, MAX_NAME_LENGTH), now: new Date(), unique });
  const result = await repository.saveCopy(copy, id);
  return result.status === 'ok' ? { ok: true, value: copy.name } : { ok: false, message: describeSaveProblem(result) };
});

export const remove = (id: ProjectId) => attempt<null>(async () => {
  await repository.remove(id);
  return { ok: true, value: null };
});
