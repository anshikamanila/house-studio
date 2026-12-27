import { readProject, type Project, type ReadResult } from '@house/model';
import { MAX_IMAGE_BYTES, imageType } from './images.ts';
import type { StoredAsset } from './repository.ts';

const FORMAT = 'housestudio';
const VERSION = 1;
export const BACKUP_EXTENSION = '.housestudio';

/** One JSON document holding the project and its images. */
export function writeBackup(project: Project, images: StoredAsset[]): string {
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    project,
    images: images.map(({ id, mimeType, bytes }) => ({ id, mimeType, data: toBase64(new Uint8Array(bytes)) })),
  });
}

export type BackupResult = { status: 'ok'; project: Project; images: StoredAsset[] } | Exclude<ReadResult, { status: 'ok' }>;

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

  const given = Array.isArray(file.images) ? file.images.filter(isRecord) : [];
  const images: StoredAsset[] = [];
  for (const { id, fileName } of Object.values(read.project.assets)) {
    const entry = given.find((each) => each.id === id);
    const bytes = typeof entry?.data === 'string' ? fromBase64(entry.data) : null;
    const mimeType = bytes && imageType(bytes);
    if (!bytes || !mimeType || bytes.length > MAX_IMAGE_BYTES) return corrupt(`The image "${fileName}" is missing or damaged.`);
    images.push({ id, mimeType, bytes: bytes.buffer });
  }
  return { status: 'ok', project: read.project, images };
}

const corrupt = (reason: string): BackupResult => ({ status: 'corrupt', reason });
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
