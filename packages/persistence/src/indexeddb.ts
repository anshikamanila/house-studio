import { readProject, type AssetId, type Project, type ProjectId } from '@house/model';
import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
import {
  newestFirst, summarise, type LoadResult, type ProjectRecord, type ProjectRepository, type ProjectSummary,
  type SaveResult, type StoredAsset,
} from './repository.ts';

interface Schema extends DBSchema {
  projects: { key: ProjectId; value: ProjectRecord };
  summaries: { key: ProjectId; value: ProjectSummary };
  assets: {
    key: [ProjectId, AssetId];
    value: StoredAsset & { projectId: ProjectId; storedAt: number };
    indexes: { byProject: ProjectId };
  };
}
type Store = 'projects' | 'summaries' | 'assets';
type WriteTransaction = IDBPTransaction<Schema, Store[], 'readwrite'>;

export const DATABASE_NAME = 'house-studio';
const DATABASE_VERSION = 1;

export class IndexedDbRepository implements ProjectRepository {
  private connection: Promise<IDBPDatabase<Schema>> | null = null;
  private readonly name: string;
  private readonly now: () => Date;

  constructor(name = DATABASE_NAME, now: () => Date = () => new Date()) {
    this.name = name;
    this.now = now;
  }

  async list(): Promise<ProjectSummary[]> {
    const db = await this.open();
    return (await db.getAll('summaries')).sort(newestFirst);
  }

  async load(id: ProjectId): Promise<LoadResult> {
    const db = await this.open();
    const record = await db.get('projects', id);
    if (!record) return { status: 'not-found' };
    const result = readProject(record.document);
    return result.status === 'ok' ? { ...result, revision: record.revision } : { ...result, raw: record.document };
  }

  save(project: Project, expectedRevision: number): Promise<SaveResult> {
    return this.write((tx) => this.store(tx, project, expectedRevision));
  }

  saveCopy(copy: Project, images: ProjectId | StoredAsset[]): Promise<SaveResult> {
    return this.write(async (tx) => {
      const result = await this.store(tx, copy, 0);
      if (result.status !== 'ok') return result;
      const assets = tx.objectStore('assets');
      const found = typeof images === 'string' ? await assets.index('byProject').getAll(images) : images;
      for (const { id, mimeType, bytes } of found) {
        await assets.put({ id, mimeType, bytes, projectId: copy.id, storedAt: this.now().getTime() });
      }
      return result;
    });
  }

  async remove(id: ProjectId): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(['projects', 'summaries', 'assets'], 'readwrite');
    const assets = tx.objectStore('assets');
    const keys = await assets.index('byProject').getAllKeys(id);
    await Promise.all([
      tx.objectStore('projects').delete(id),
      tx.objectStore('summaries').delete(id),
      ...keys.map((key) => assets.delete(key)),
      tx.done,
    ]);
  }

  async putAsset(projectId: ProjectId, asset: StoredAsset): Promise<void> {
    const db = await this.open();
    await db.put('assets', { ...asset, projectId, storedAt: this.now().getTime() });
  }

  async getAsset(projectId: ProjectId, id: AssetId): Promise<StoredAsset | null> {
    const db = await this.open();
    const found = await db.get('assets', [projectId, id]);
    return found ? { id: found.id, mimeType: found.mimeType, bytes: found.bytes } : null;
  }

  async pruneAssets(projectId: ProjectId, keep: AssetId[], before: Date): Promise<void> {
    const db = await this.open();
    const tx = db.transaction('assets', 'readwrite');
    for await (const cursor of tx.store.index('byProject').iterate(projectId)) {
      if (!keep.includes(cursor.value.id) && cursor.value.storedAt < before.getTime()) await cursor.delete();
    }
    await tx.done;
  }

  /** The revision check and both writes share one transaction, so two tabs cannot interleave. */
  private async store(tx: WriteTransaction, project: Project, expectedRevision: number): Promise<SaveResult> {
    const projects = tx.objectStore('projects');
    const current = (await projects.get(project.id))?.revision ?? null;
    if ((current ?? 0) !== expectedRevision) return { status: 'conflict', current };
    const revision = expectedRevision + 1;
    await projects.put({ id: project.id, revision, document: project });
    await tx.objectStore('summaries').put(summarise(project, this.now()));
    return { status: 'ok', revision };
  }

  /** Reports success only once the transaction has completed. Any failure undoes the whole transaction. */
  private async write(work: (tx: WriteTransaction) => Promise<SaveResult>): Promise<SaveResult> {
    let tx: WriteTransaction | undefined;
    try {
      const db = await this.open();
      tx = db.transaction(['projects', 'summaries', 'assets'], 'readwrite');
      const result = await work(tx);
      await tx.done;
      return result;
    } catch (error) {
      if (tx) {
        tx.done.catch(() => undefined); // the failure is already being reported
        try {
          tx.abort();
        } catch {
          // The browser had already ended the transaction.
        }
      }
      if (error instanceof Error && error.name === 'QuotaExceededError') return { status: 'quota' };
      return { status: 'failed', reason: error instanceof Error ? error.message : String(error) };
    }
  }

  private open(): Promise<IDBPDatabase<Schema>> {
    const reset = () => {
      this.connection = null;
    };
    this.connection ??= openDB<Schema>(this.name, DATABASE_VERSION, {
      upgrade(db) {
        db.createObjectStore('projects', { keyPath: 'id' });
        db.createObjectStore('summaries', { keyPath: 'id' });
        db.createObjectStore('assets', { keyPath: ['projectId', 'id'] }).createIndex('byProject', 'projectId');
      },
      // Lets a newer version of the app in another tab upgrade the database.
      blocking(_current, _next, event) {
        (event.target as IDBDatabase).close();
        reset();
      },
      terminated: reset,
    }).catch((error: unknown) => {
      reset(); // so that a later attempt can succeed
      throw error;
    });
    return this.connection;
  }
}
