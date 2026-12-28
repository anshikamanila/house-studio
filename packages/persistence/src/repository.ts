import { drawThumbnail, readProject, type AssetId, type Project, type ProjectId, type ReadResult, type Thumbnail } from '@house/model';

export interface ProjectSummary {
  id: ProjectId;
  name: string;
  createdAt: string;
  updatedAt: string;
  floorCount: number;
  /** Missing from summaries saved before Phase 1. */
  thumbnail?: Thumbnail | null;
}

export type LoadResult =
  | { status: 'ok'; project: Project; revision: number }
  | { status: 'not-found' }
  | (Exclude<ReadResult, { status: 'ok' }> & { raw: unknown });

export type SaveResult =
  | { status: 'ok'; revision: number }
  /** Someone else saved or deleted the project first. `current` is null if it was deleted. */
  | { status: 'conflict'; current: number | null }
  | { status: 'quota' }
  | { status: 'failed'; reason: string };

export interface StoredAsset {
  id: AssetId;
  mimeType: string;
  bytes: ArrayBuffer;
}

export type VersionId = `version_${string}`;

/** A named copy of a whole project at one moment. Its images stay with the project. */
export interface StoredVersion {
  id: VersionId;
  name: string;
  createdAt: string;
  document: unknown;
}
export type VersionSummary = Omit<StoredVersion, 'document'> & { floorCount: number; thumbnail: Thumbnail | null };

export type VersionResult = { status: 'ok' } | { status: 'not-found' } | Extract<SaveResult, { status: 'quota' | 'failed' }>;

/** Storage for projects. Reads reject on storage failure; saves report it as a result. */
export interface ProjectRepository {
  /** Most recently changed first. */
  list(): Promise<ProjectSummary[]>;
  load(id: ProjectId): Promise<LoadResult>;
  /** `expectedRevision` is the revision the change is based on, or 0 for a new project. */
  save(project: Project, expectedRevision: number): Promise<SaveResult>;
  /** Stores a new project together with its images, copied from another project or given directly, and any versions. */
  saveCopy(copy: Project, images: ProjectId | StoredAsset[], versions?: StoredVersion[]): Promise<SaveResult>;
  /** Removes a project, its images and its versions. */
  remove(id: ProjectId): Promise<void>;
  putAsset(projectId: ProjectId, asset: StoredAsset): Promise<void>;
  getAsset(projectId: ProjectId, id: AssetId): Promise<StoredAsset | null>;
  /**
   * Removes images that neither the project nor any of its versions uses. Only images stored before `before` are removed, because
   * another tab may have added one that its project does not mention yet.
   */
  pruneAssets(projectId: ProjectId, keep: AssetId[], before: Date): Promise<void>;

  /** Newest first. */
  listVersions(projectId: ProjectId): Promise<VersionSummary[]>;
  /** Reports 'not-found' if the project itself has been deleted. */
  saveVersion(projectId: ProjectId, version: StoredVersion): Promise<VersionResult>;
  getVersion(projectId: ProjectId, id: VersionId): Promise<StoredVersion | null>;
  removeVersion(projectId: ProjectId, id: VersionId): Promise<void>;
}

export interface ProjectRecord {
  id: ProjectId;
  revision: number;
  document: unknown;
}

export function summarise(project: Project, now: Date): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: now.toISOString(),
    floorCount: project.floorOrder.length,
    thumbnail: drawThumbnail(project),
  };
}

export const newestFirst = (a: ProjectSummary, b: ProjectSummary) => b.updatedAt.localeCompare(a.updatedAt);

export function summariseVersion({ id, name, createdAt, document }: StoredVersion): VersionSummary {
  const read = readProject(document);
  const project = read.status === 'ok' ? read.project : null; // a damaged one is still listed; opening it says why
  return { id, name, createdAt, floorCount: project?.floorOrder.length ?? 0, thumbnail: project && drawThumbnail(project) };
}

export const newestVersionFirst = (a: VersionSummary, b: VersionSummary) => b.createdAt.localeCompare(a.createdAt);

/** The images a stored document mentions, even if the document cannot be fully read. */
export function assetsIn(document: unknown): string[] {
  if (typeof document !== 'object' || document === null || !('assets' in document)) return [];
  return typeof document.assets === 'object' && document.assets !== null ? Object.keys(document.assets) : [];
}
