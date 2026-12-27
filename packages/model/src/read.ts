import { firstIssue } from './execute.ts';
import { findViolations } from './invariants.ts';
import { SCHEMA_VERSION, projectSchema, type Project } from './schema.ts';

type Document = Record<string, unknown>;
/** Upgrades a document from the version it is listed under to the next one. */
export type Migrations = Partial<Record<number, (document: Document) => Document>>;

/** Version 1 is the first schema, so there is nothing to upgrade yet. */
const migrations: Migrations = {};

export type ReadResult =
  | { status: 'ok'; project: Project }
  | { status: 'corrupt'; reason: string }
  | { status: 'newer-version'; version: number };

/** Upgrades and fully checks a stored or imported document. Never changes its input. */
export function readProject(raw: unknown): ReadResult {
  const upgraded = upgrade(raw, migrations, SCHEMA_VERSION);
  if (upgraded.status !== 'ok') return upgraded;
  const parsed = projectSchema.safeParse(upgraded.document);
  if (!parsed.success) return { status: 'corrupt', reason: firstIssue(parsed.error) };
  const violation = findViolations(parsed.data)[0];
  if (violation) return { status: 'corrupt', reason: violation.message };
  return { status: 'ok', project: parsed.data };
}

export function upgrade(
  raw: unknown,
  steps: Migrations,
  target: number,
): { status: 'ok'; document: Document } | Exclude<ReadResult, { status: 'ok' }> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { status: 'corrupt', reason: 'The file does not contain a project.' };
  }
  let document = structuredCopy(raw as Document);
  const version = document.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { status: 'corrupt', reason: 'The file version is missing or invalid.' };
  }
  if (version > target) return { status: 'newer-version', version };
  for (let from = version; from < target; from += 1) {
    const step = steps[from];
    if (!step) return { status: 'corrupt', reason: `Version ${from} files cannot be upgraded.` };
    try {
      document = { ...step(document), schemaVersion: from + 1 };
    } catch {
      return { status: 'corrupt', reason: `Upgrading from version ${from} failed.` };
    }
  }
  return { status: 'ok', document };
}

/** Project documents are JSON by definition, so a JSON round trip is an exact deep copy. */
const structuredCopy = (document: Document) => JSON.parse(JSON.stringify(document)) as Document;
