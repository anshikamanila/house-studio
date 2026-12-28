import { nameProblem, readProject, type Project, type ReadResult } from '@house/model';
import { MAX_IMAGE_BYTES, MAX_MODEL_BYTES, MODEL_TYPE, imageType, isModelFile } from './images.ts';
import type { StoredAsset, StoredVersion } from './repository.ts';

const FORMAT = 'housestudio';
/** Version 2 added saved versions. Version 1 files have none. */
const VERSION = 2;
export const BACKUP_EXTENSION = '.housestudio';

/** One JSON document holding the project, its saved versions, and the images and models either uses. */
export function writeBackup(project: Project, images: StoredAsset[], versions: StoredVersion[] = []): string {
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    project,
    versions,
    images: images.map(({ id, mimeType, bytes }) => ({ id, mimeType, data: toBase64(new Uint8Array(bytes)) })),
  });
}

export type BackupResult = { status: 'ok'; project: Project; images: StoredAsset[]; versions: StoredVersion[] } | Exclude<ReadResult, { status: 'ok' }>;

/** Checks the whole file. Nothing is returned unless every part is usable. */
export function readBackup(text: string): BackupResult {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return corrupt('This is not a House Studio backup file.');
  }
  if (!isRecord(file) || file.format !== FORMAT || typeof file.version !== 'number') return corrupt('This is not a House Studio backup file.');
  if (file.version > VERSION) return { status: 'newer-version', version: file.version };
  const read = readProject(file.project);
  if (read.status !== 'ok') return read;

  const versions: StoredVersion[] = [];
  const assets = { ...read.project.assets };
  for (const entry of Array.isArray(file.versions) ? file.versions : []) {
    const version = readVersion(entry);
    const inside = readProject(version?.document);
    if (inside.status === 'newer-version') return inside;
    if (!version || inside.status === 'corrupt') return corrupt(`The saved version "${version?.name ?? 'unknown'}" is damaged.`);
    versions.push(version);
    Object.assign(assets, inside.project.assets);
  }

  const given = Array.isArray(file.images) ? file.images.filter(isRecord) : [];
  const images: StoredAsset[] = [];
  for (const { id, fileName, mimeType: wanted } of Object.values(assets)) {
    const entry = given.find((each) => each.id === id);
    const bytes = typeof entry?.data === 'string' ? fromBase64(entry.data) : null;
    const model = wanted === MODEL_TYPE;
    const mimeType = bytes && (model ? isModelFile(bytes) && MODEL_TYPE : imageType(bytes));
    if (!bytes || !mimeType || bytes.length > (model ? MAX_MODEL_BYTES : MAX_IMAGE_BYTES)) return corrupt(`The ${model ? 'model' : 'image'} "${fileName}" is missing or damaged.`);
    images.push({ id, mimeType, bytes: bytes.buffer });
  }
  return { status: 'ok', project: read.project, images, versions };
}

const corrupt = (reason: string): BackupResult => ({ status: 'corrupt', reason });
function readVersion(entry: unknown): StoredVersion | null {
  if (!isRecord(entry)) return null;
  const { id, name, createdAt, document } = entry;
  if (typeof id !== 'string' || !id.startsWith('version_') || typeof name !== 'string' || nameProblem(name)) return null;
  if (typeof createdAt !== 'string' || Number.isNaN(Date.parse(createdAt))) return null;
  return { id: id as StoredVersion['id'], name, createdAt, document };
}
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000; // a larger call could exceed the argument limit
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}
