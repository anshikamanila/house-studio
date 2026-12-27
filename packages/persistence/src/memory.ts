import { readProject, type AssetId, type Project, type ProjectId } from '@house/model';
import {
  newestFirst, summarise, type LoadResult, type ProjectRecord, type ProjectRepository, type ProjectSummary,
  type SaveResult, type StoredAsset,
} from './repository.ts';

/** Keeps projects in memory only. For tests. */
export class MemoryRepository implements ProjectRepository {
  readonly records = new Map<ProjectId, ProjectRecord>();
  private readonly summaries = new Map<ProjectId, ProjectSummary>();
  private readonly assets = new Map<ProjectId, Map<AssetId, StoredAsset & { storedAt: number }>>();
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

  async saveCopy(copy: Project, images: ProjectId | StoredAsset[]): Promise<SaveResult> {
    const result = await this.save(copy, 0);
    if (result.status !== 'ok') return result;
    const assets = typeof images === 'string' ? [...(this.assets.get(images)?.values() ?? [])] : images;
    for (const asset of assets) await this.putAsset(copy.id, asset);
    return result;
  }

  remove(id: ProjectId): Promise<void> {
    this.records.delete(id);
    this.summaries.delete(id);
    this.assets.delete(id);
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
    for (const asset of assets?.values() ?? []) {
      if (!keep.includes(asset.id) && asset.storedAt < before.getTime()) assets?.delete(asset.id);
    }
    return Promise.resolve();
  }
}
