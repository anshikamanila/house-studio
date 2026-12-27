import 'fake-indexeddb/auto';
import { copyProject, createProject, createSample, execute, type Project } from '@house/model';
import { openDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IndexedDbRepository, MemoryRepository, imageType, readBackup, writeBackup, type ProjectRepository } from './index.ts';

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

  it('stores a new project with images given directly', async () => {
    const project = make();
    await repo.saveCopy(project, [image('direct')]);
    expect(await read(repo, project.id)).toBe('direct');
  });

  it('prunes only unused images older than the limit', async () => {
    const project = make();
    await repo.putAsset(project.id, image('plan'));
    await repo.pruneAssets(project.id, [], new Date(0));
    expect(await read(repo, project.id)).toBe('plan');
    await repo.pruneAssets(project.id, ['asset_1'], new Date(1e12));
    expect(await read(repo, project.id)).toBe('plan');
    await repo.pruneAssets(project.id, [], new Date(1e12));
    expect(await read(repo, project.id)).toBeNull();
  });

  it('lists a drawing of the plan', async () => {
    await repo.save(createSample({ now: new Date(0), unique }), 0);
    expect((await repo.list())[0]?.thumbnail?.walls).toMatch(/^M/);
  });
});

describe('backup files', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 250]);
  const withImage = () => {
    const sample = createSample({ now: new Date(0), unique });
    const floorId = sample.floorOrder[0] ?? 'floor_none';
    const asset = { id: 'asset_1', fileName: 'plan.png', mimeType: 'image/png', pixelWidth: 10, pixelHeight: 10, byteSize: PNG.length } as const;
    const result = execute(sample, { type: 'image.set', floorId, asset, origin: { x: 0, y: 0 }, mmPerPixel: 5 }, unique);
    if (!result.ok) throw new Error(result.error.message);
    return { project: result.project, images: [{ id: asset.id, mimeType: asset.mimeType, bytes: PNG.buffer }] };
  };

  it('AT-163: restores the same project and images', () => {
    const { project, images } = withImage();
    const read = readBackup(writeBackup(project, images));
    expect(read.status).toBe('ok');
    if (read.status !== 'ok') return;
    expect(read.project).toEqual(project);
    expect(read.images.map((each) => ({ ...each, bytes: [...new Uint8Array(each.bytes)] }))).toEqual([{ id: 'asset_1', mimeType: 'image/png', bytes: [...PNG] }]);
  });

  it('refuses files that are not complete backups', () => {
    const { project, images } = withImage();
    const good = JSON.parse(writeBackup(project, images)) as { images: { data: string }[] };
    const first = good.images[0];
    const bad = [
      'not json', '[]', '{}', JSON.stringify(project), JSON.stringify({ ...good, images: [] }),
      JSON.stringify({ ...good, images: [{ ...first, data: '***' }] }), JSON.stringify({ ...good, images: [{ ...first, data: btoa('GIF89a') }] }),
      JSON.stringify({ ...good, project: { ...project, floors: {} } }),
    ];
    for (const text of bad) expect(readBackup(text).status, text.slice(0, 60)).toBe('corrupt');
    expect(readBackup(JSON.stringify({ ...good, version: 2 })).status).toBe('newer-version');
    expect(readBackup(JSON.stringify({ ...good, project: { ...project, schemaVersion: 7 } })).status).toBe('newer-version');
  });

  it('recognises images by content', () => {
    expect(imageType(PNG)).toBe('image/png');
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(imageType(new TextEncoder().encode('RIFF1234WEBPVP8 '))).toBe('image/webp');
    expect(imageType(new TextEncoder().encode('GIF89a'))).toBeNull();
    expect(imageType(new TextEncoder().encode('<svg xmlns='))).toBeNull();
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
