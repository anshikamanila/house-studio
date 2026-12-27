import 'fake-indexeddb/auto';
import { copyProject, createProject, type Project } from '@house/model';
import { openDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IndexedDbRepository, MemoryRepository, type ProjectRepository } from './index.ts';

let serial = 0;
const unique = () => String((serial += 1));
const make = (name = 'House') => createProject({ name, now: new Date(0), unique });
const image = (text: string) => ({ id: 'asset_1' as const, mimeType: 'image/png', bytes: new TextEncoder().encode(text).buffer });
const read = async (repo: ProjectRepository, id: Project['id']) => {
  const asset = await repo.getAsset(id, 'asset_1');
  return asset && new TextDecoder().decode(asset.bytes);
};

let clock = 0;
const now = () => new Date((clock += 1000));

describe.each([
  ['memory', () => new MemoryRepository(now)],
  ['IndexedDB', () => new IndexedDbRepository(`test-${unique()}`, now)],
])('AT-011 repository contract: %s', (_name, create) => {
  let repo: ProjectRepository;
  beforeEach(() => {
    repo = create();
  });

  it('saves and loads an identical project', async () => {
    const project = make();
    expect(await repo.save(project, 0)).toEqual({ status: 'ok', revision: 1 });
    expect(await repo.load(project.id)).toEqual({ status: 'ok', project, revision: 1 });
  });

  it('reports a missing project', async () => {
    expect(await repo.load('project_none')).toEqual({ status: 'not-found' });
  });

  it('lists the most recently saved first, with current names', async () => {
    const [a, b] = [make('A'), make('B')];
    await repo.save(a, 0);
    await repo.save(b, 0);
    await repo.save({ ...a, name: 'A2' }, 1);
    expect((await repo.list()).map((item) => item.name)).toEqual(['A2', 'B']);
  });

  it('AT-007: refuses a save based on an old revision and keeps the stored version', async () => {
    const project = make();
    await repo.save(project, 0);
    await repo.save({ ...project, name: 'First tab' }, 1);
    expect(await repo.save({ ...project, name: 'Second tab' }, 1)).toEqual({ status: 'conflict', current: 2 });
    expect(await repo.load(project.id)).toMatchObject({ project: { name: 'First tab' }, revision: 2 });
  });

  it('lets only one of two simultaneous saves succeed', async () => {
    const project = make();
    await repo.save(project, 0);
    const results = await Promise.all([repo.save(project, 1), repo.save(project, 1)]);
    expect(results.map((result) => result.status).sort()).toEqual(['conflict', 'ok']);
  });

  it('does not bring back a project deleted elsewhere', async () => {
    const project = make();
    await repo.save(project, 0);
    await repo.remove(project.id);
    expect(await repo.save(project, 1)).toEqual({ status: 'conflict', current: null });
    expect(await repo.list()).toEqual([]);
  });

  it('AT-003, AT-004: copies images with a project and removes only its own', async () => {
    const original = make();
    await repo.save(original, 0);
    await repo.putAsset(original.id, image('plan'));
    const copy = copyProject(original, { name: 'Copy', now: new Date(0), unique });
    expect(await repo.saveCopy(copy, original.id)).toEqual({ status: 'ok', revision: 1 });
    await repo.save({ ...copy, name: 'Changed copy' }, 1);
    expect(await repo.load(original.id)).toMatchObject({ project: { name: 'House' } });
    await repo.remove(original.id);
    expect(await read(repo, original.id)).toBeNull();
    expect(await read(repo, copy.id)).toBe('plan');
  });
});

describe('IndexedDB failures', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('AT-006: reports a full disk, writes nothing, then succeeds on retry', async () => {
    const repo = new IndexedDbRepository(`test-${unique()}`);
    const project = make();
    await repo.save(project, 0);
    // Fails on the second write, so this also proves the first is undone.
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with an explicit `this` below
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: unknown) {
      if (this.name === 'summaries') throw new DOMException('full', 'QuotaExceededError');
      return put.call(this, value);
    });
    expect(await repo.save({ ...project, name: 'Lost' }, 1)).toEqual({ status: 'quota' });
    vi.restoreAllMocks();
    expect(await repo.load(project.id)).toMatchObject({ project: { name: 'House' }, revision: 1 });
    expect(await repo.save({ ...project, name: 'Kept' }, 1)).toEqual({ status: 'ok', revision: 2 });
  });

  it('AT-008: returns damaged and newer documents untouched', async () => {
    const name = `test-${unique()}`;
    const repo = new IndexedDbRepository(name);
    const project = make();
    await repo.save(project, 0);
    const db = await openDB(name);
    const damaged = { ...project, floors: 'gone' };
    await db.put('projects', { id: project.id, revision: 4, document: damaged });
    expect(await repo.load(project.id)).toMatchObject({ status: 'corrupt', raw: damaged });
    await db.put('projects', { id: project.id, revision: 4, document: { ...project, schemaVersion: 9 } });
    expect(await repo.load(project.id)).toMatchObject({ status: 'newer-version', version: 9 });
    expect(await db.get('projects', project.id)).toMatchObject({ revision: 4, document: { schemaVersion: 9 } });
    db.close();
  });
});
