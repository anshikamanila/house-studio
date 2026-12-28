import { MAX_NAME_LENGTH, copyName, copyProject, createProject, createSample, execute, readProject, type Project, type ProjectId } from '@house/model';
import { BACKUP_EXTENSION, readBackup, writeBackup, type LoadResult, type StoredAsset, type StoredVersion } from '@house/persistence';
import { downloadFile } from '../app/download.ts';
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

export const createNew = (name: string) => store(createProject({ name, now: new Date(), unique }), []);
export const openSample = () => store(createSample({ now: new Date(), unique }), []);

const store = (project: Project, images: StoredAsset[], versions: StoredVersion[] = []) => attempt<ProjectId>(async () => {
  const result = await repository.saveCopy(project, images, versions);
  return result.status === 'ok' ? { ok: true, value: project.id } : { ok: false, message: describeSaveProblem(result) };
});

export const rename = (id: ProjectId, name: string) => attempt<null>(async () => {
  const loaded = await repository.load(id);
  if (loaded.status !== 'ok') return unreadable(loaded);
  const changed = execute(loaded.project, { type: 'project.rename', name }, unique);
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

/** Saves a project, its versions and its images as one file. */
export const backUp = (id: ProjectId) => attempt<string>(async () => {
  const loaded = await repository.load(id);
  if (loaded.status !== 'ok') return unreadable(loaded);
  const versions: StoredVersion[] = [];
  const assets = { ...loaded.project.assets };
  for (const { id: versionId, name } of await repository.listVersions(id)) {
    const version = await repository.getVersion(id, versionId);
    const read = version && readProject(version.document);
    if (read?.status !== 'ok') return { ok: false, message: `The saved version “${name}” is damaged, so a complete backup cannot be made. Open the project and delete that version first.` };
    versions.push(version as StoredVersion);
    Object.assign(assets, read.project.assets);
  }
  const images: StoredAsset[] = [];
  for (const asset of Object.values(assets)) {
    const found = await repository.getAsset(id, asset.id);
    if (!found) return { ok: false, message: `The image “${asset.fileName}” is missing, so a complete backup cannot be made. Open the project and remove the image, or the version that uses it, first.` };
    images.push(found);
  }
  const fileName = `${loaded.project.name.replace(/[^\p{L}\p{N} _()-]+/gu, '-').trim() || 'project'}${BACKUP_EXTENSION}`;
  downloadFile(fileName, writeBackup(loaded.project, images, versions));
  return { ok: true, value: fileName };
});

/** Adds the project in a backup file as a new project. Existing projects are never replaced. */
export const importBackup = async (file: File) => {
  const read = readBackup(await file.text());
  if (read.status === 'corrupt') return { ok: false, message: `This backup cannot be imported. ${read.reason}` } as const;
  if (read.status === 'newer-version') return { ok: false, message: 'This backup was made by a newer version of House Studio.' } as const;
  const { project } = read;
  return store({ ...project, id: `project_${unique()}` }, read.images, read.versions);
};
