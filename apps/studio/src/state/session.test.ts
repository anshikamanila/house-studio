import { createProject, type Project } from '@house/model';
import { MemoryRepository, type SaveResult } from '@house/persistence';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseRoute } from '../app/router.ts';
import { AUTOSAVE_DELAY } from './autosave.ts';
import { openSession } from './session.ts';

const make = () => createProject({ name: 'House', now: new Date(0), unique: () => '1' });
const rename = (name: string) => ({ type: 'project.rename', name }) as const;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

async function open() {
  const repo = new MemoryRepository();
  const project = make();
  await repo.save(project, 0);
  const save = vi.spyOn(repo, 'save');
  const session = openSession(repo, { project, revision: 1 }, () => 'x');
  const storedName = async () => {
    const result = await repo.load(project.id);
    return result.status === 'ok' ? result.project.name : result.status;
  };
  return { repo, save, session, storedName, state: () => session.store.getState() };
}

describe('session', () => {
  it('AT-005: groups quick changes into one save and only then reports saved', async () => {
    const { save, state, storedName } = await open();
    state().run(rename('A'));
    state().run(rename('B'));
    expect(state().save.state).toBe('pending');
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(save).toHaveBeenCalledTimes(1);
    expect(state().save.state).toBe('saved');
    expect(await storedName()).toBe('B');
  });

  it('saves a change made while an earlier save is running', async () => {
    const { save, state, session, storedName, repo } = await open();
    let release = () => {};
    save.mockImplementationOnce(async (project: Project, revision: number): Promise<SaveResult> => {
      await new Promise<void>((resolve) => { release = resolve; });
      return repo.save(project, revision);
    });
    state().run(rename('A'));
    const flushed = session.autosave.flush();
    expect(state().save.state).toBe('saving');
    state().run(rename('B'));
    release();
    await flushed;
    expect(state().save.state).toBe('saved');
    expect(await storedName()).toBe('B');
  });

  it('AT-006: keeps work after a failure and saves it on retry', async () => {
    const { save, state, session, storedName } = await open();
    save.mockResolvedValueOnce({ status: 'quota' });
    state().run(rename('A'));
    await session.autosave.flush();
    expect(state().save).toEqual({ state: 'failed', problem: { status: 'quota' } });
    expect(state().history.project.name).toBe('A');
    expect(session.autosave.hasUnsavedChanges).toBe(true);
    await session.autosave.flush();
    expect(state().save.state).toBe('saved');
    expect(await storedName()).toBe('A');
  });

  it('AT-007: stops saving after a conflict and keeps both versions', async () => {
    const { repo, save, state, session, storedName } = await open();
    await repo.save({ ...make(), name: 'Other tab' }, 1);
    state().run(rename('Mine'));
    await session.autosave.flush();
    expect(state().save).toEqual({ state: 'conflict', current: 2 });
    save.mockClear();
    state().run(rename('Mine again'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY * 4);
    expect(save).not.toHaveBeenCalled();
    expect(await storedName()).toBe('Other tab');
    expect(state().history.project.name).toBe('Mine again');
  });

  it('saves the result of undo and redo', async () => {
    const { state, session, storedName } = await open();
    state().run(rename('A'));
    await session.autosave.flush();
    state().undo();
    await session.autosave.flush();
    expect(await storedName()).toBe('House');
    state().redo();
    await session.autosave.flush();
    expect(await storedName()).toBe('A');
  });

  it('returns the reason for a refused command and saves nothing', async () => {
    const { state, session } = await open();
    expect(state().run(rename(' '))?.message).toBe('Enter a name.');
    expect(session.autosave.hasUnsavedChanges).toBe(false);
  });
});

it('reads routes', () => {
  expect(parseRoute('')).toEqual({ page: 'dashboard' });
  expect(parseRoute('#/project/project_1')).toEqual({ page: 'project', id: 'project_1' });
  expect(parseRoute('#/project/other')).toEqual({ page: 'unknown' });
  expect(parseRoute('#/nope')).toEqual({ page: 'unknown' });
});
