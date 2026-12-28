import { readProject, type AssetId, type Project, type ProjectId } from '@house/model';
import {
  assetsIn, newestFirst, newestVersionFirst, summarise, summariseVersion, type LoadResult, type ProjectRecord, type ProjectRepository, type ProjectSummary,
  type SaveResult, type StoredAsset, type StoredVersion, type VersionId, type VersionResult, type VersionSummary,
} from './repository.ts';

/** Keeps projects in memory only. For tests. */
export class MemoryRepository implements ProjectRepository {
  readonly records = new Map<ProjectId, ProjectRecord>();
  private readonly summaries = new Map<ProjectId, ProjectSummary>();
  private readonly assets = new Map<ProjectId, Map<AssetId, StoredAsset & { storedAt: number }>>();
  private readonly versions = new Map<ProjectId, Map<VersionId, StoredVersion>>();
  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  list(): Promise<ProjectSummary[]> {
    return Promise.resolve([...this.summaries.values()].sort(newestFirst));
  }

  load(id: ProjectId): Promise<LoadResult> {
    const record = this.records.get(id);
    if (!record) return Promise.resolve({ status: 'not-found' });
    const result = readProject(record.document);
    return Promise.resolve(
      result.status === 'ok' ? { ...result, revision: record.revision } : { ...result, raw: record.document },
    );
  }

  save(project: Project, expectedRevision: number): Promise<SaveResult> {
    const current = this.records.get(project.id)?.revision ?? null;
    if ((current ?? 0) !== expectedRevision) return Promise.resolve({ status: 'conflict', current });
    const revision = expectedRevision + 1;
    this.records.set(project.id, { id: project.id, revision, document: structuredClone(project) });
    this.summaries.set(project.id, summarise(project, this.now()));
    return Promise.resolve({ status: 'ok', revision });
  }

  async saveCopy(copy: Project, images: ProjectId | StoredAsset[], versions: StoredVersion[] = []): Promise<SaveResult> {
    const result = await this.save(copy, 0);
    if (result.status !== 'ok') return result;
    const assets = typeof images === 'string' ? [...(this.assets.get(images)?.values() ?? [])] : images;
    for (const asset of assets) await this.putAsset(copy.id, asset);
    for (const version of versions) await this.saveVersion(copy.id, version);
    return result;
  }

  remove(id: ProjectId): Promise<void> {
    this.records.delete(id);
    this.summaries.delete(id);
    this.assets.delete(id);
    this.versions.delete(id);
    return Promise.resolve();
  }

  putAsset(projectId: ProjectId, asset: StoredAsset): Promise<void> {
    const assets = this.assets.get(projectId) ?? new Map<AssetId, StoredAsset & { storedAt: number }>();
    assets.set(asset.id, { ...structuredClone(asset), storedAt: this.now().getTime() });
    this.assets.set(projectId, assets);
    return Promise.resolve();
  }

  getAsset(projectId: ProjectId, id: AssetId): Promise<StoredAsset | null> {
    const found = this.assets.get(projectId)?.get(id);
    return Promise.resolve(found ? { id: found.id, mimeType: found.mimeType, bytes: found.bytes } : null);
  }

  pruneAssets(projectId: ProjectId, keep: AssetId[], before: Date): Promise<void> {
    const assets = this.assets.get(projectId);
    const used = new Set<string>([...keep, ...[...(this.versions.get(projectId)?.values() ?? [])].flatMap((each) => assetsIn(each.document))]);
    for (const asset of assets?.values() ?? []) {
      if (!used.has(asset.id) && asset.storedAt < before.getTime()) assets?.delete(asset.id);
    }
    return Promise.resolve();
  }

  listVersions(projectId: ProjectId): Promise<VersionSummary[]> {
    return Promise.resolve([...(this.versions.get(projectId)?.values() ?? [])].map(summariseVersion).sort(newestVersionFirst));
  }

  saveVersion(projectId: ProjectId, version: StoredVersion): Promise<VersionResult> {
    if (!this.records.has(projectId)) return Promise.resolve({ status: 'not-found' });
    const versions = this.versions.get(projectId) ?? new Map<VersionId, StoredVersion>();
    versions.set(version.id, structuredClone(version));
    this.versions.set(projectId, versions);
    return Promise.resolve({ status: 'ok' });
  }

  getVersion(projectId: ProjectId, id: VersionId): Promise<StoredVersion | null> {
    return Promise.resolve(structuredClone(this.versions.get(projectId)?.get(id) ?? null));
  }

  removeVersion(projectId: ProjectId, id: VersionId): Promise<void> {
    this.versions.get(projectId)?.delete(id);
    return Promise.resolve();
  }
}
