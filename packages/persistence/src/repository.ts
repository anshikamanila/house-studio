import { drawThumbnail, type AssetId, type Project, type ProjectId, type ReadResult, type Thumbnail } from '@house/model';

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

/** Storage for projects. Reads reject on storage failure; saves report it as a result. */
export interface ProjectRepository {
  /** Most recently changed first. */
  list(): Promise<ProjectSummary[]>;
  load(id: ProjectId): Promise<LoadResult>;
  /** `expectedRevision` is the revision the change is based on, or 0 for a new project. */
  save(project: Project, expectedRevision: number): Promise<SaveResult>;
  /** Stores a new project together with its images, copied from another project or given directly. */
  saveCopy(copy: Project, images: ProjectId | StoredAsset[]): Promise<SaveResult>;
  /** Removes a project and its images. */
  remove(id: ProjectId): Promise<void>;
  putAsset(projectId: ProjectId, asset: StoredAsset): Promise<void>;
  getAsset(projectId: ProjectId, id: AssetId): Promise<StoredAsset | null>;
  /**
   * Removes images the project no longer uses. Only images stored before `before` are removed, because
   * another tab may have added one that its project does not mention yet.
   */
  pruneAssets(projectId: ProjectId, keep: AssetId[], before: Date): Promise<void>;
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
