import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { StoredAsset } from './repository.ts';

/** Something kept for use in every project. The document is checked by whoever reads it. */
export interface LibraryEntry { id: string; savedAt: string; document: unknown; assets: StoredAsset[] }

/** The user's own furniture and imported models, apart from any project. */
export interface LibraryRepository {
  /** Newest first. */
  list(): Promise<LibraryEntry[]>;
  /** Rejects if it cannot be stored. */
  put(entry: LibraryEntry): Promise<void>;
  remove(id: string): Promise<void>;
}

const newest = (a: LibraryEntry, b: LibraryEntry) => b.savedAt.localeCompare(a.savedAt);

interface Schema extends DBSchema { entries: { key: string; value: LibraryEntry } }
export const LIBRARY_NAME = 'house-studio-library';

/** A database of its own, so that it does not depend on the version of the one for projects. */
export class IndexedDbLibrary implements LibraryRepository {
  private connection: Promise<IDBPDatabase<Schema>> | null = null;
  private readonly name: string;

  constructor(name = LIBRARY_NAME) {
    this.name = name;
  }
  async list(): Promise<LibraryEntry[]> {
    return (await (await this.open()).getAll('entries')).sort(newest);
  }
  async put(entry: LibraryEntry): Promise<void> {
    await (await this.open()).put('entries', entry);
  }
  async remove(id: string): Promise<void> {
    await (await this.open()).delete('entries', id);
  }
  private open(): Promise<IDBPDatabase<Schema>> {
    const reset = () => { this.connection = null; };
    this.connection ??= openDB<Schema>(this.name, 1, {
      upgrade(db) { db.createObjectStore('entries', { keyPath: 'id' }); },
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

/** Keeps the library in memory only. For tests. */
export class MemoryLibrary implements LibraryRepository {
  private readonly entries = new Map<string, LibraryEntry>();
  list(): Promise<LibraryEntry[]> {
    return Promise.resolve([...this.entries.values()].map((entry) => structuredClone(entry)).sort(newest));
  }
  put(entry: LibraryEntry): Promise<void> {
    this.entries.set(entry.id, structuredClone(entry));
    return Promise.resolve();
  }
  remove(id: string): Promise<void> {
    this.entries.delete(id);
    return Promise.resolve();
  }
}
