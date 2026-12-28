import { findViolations } from './invariants.ts';
import { firstIssue } from './refusal.ts';
import { SCHEMA_VERSION, projectSchema, type Project } from './schema.ts';

type Document = Record<string, unknown>;
/** Upgrades a document from the version it is listed under to the next one. */
export type Migrations = Partial<Record<number, (document: Document) => Document>>;

const migrations: Migrations = {
  /** Version 2 added locks and groups. */
  1: (document) => {
    for (const floor of Object.values(document.floors as Record<string, Document>)) {
      for (const table of [floor.walls, floor.openings] as Record<string, Document>[]) {
        for (const entity of Object.values(table)) entity.locked = false;
      }
      floor.groups = {};
    }
    return document;
  },
  /** Version 3 added materials, finishes and ceiling heights. */
  2: (document) => {
    const bare = () => ({ finish: null, bands: [] });
    const standard = (document.settings as { defaultWallHeight: number }).defaultWallHeight;
    for (const floor of Object.values(document.floors as Record<string, Document>)) {
      const walls = Object.values(floor.walls as Record<string, Document>);
      // Until now the height of a room was the height of its walls.
      floor.ceilingHeight = walls.length > 0 ? Math.max(...walls.map((wall) => wall.height as number)) : standard;
      for (const wall of walls) Object.assign(wall, { left: bare(), right: bare() });
      for (const opening of Object.values(floor.openings as Record<string, Document>)) opening.materialId = null;
      for (const room of Object.values(floor.rooms as Record<string, Document>)) Object.assign(room, { floorFinish: null, ceilingFinish: null, ceilingHeight: null });
    }
    return { ...document, materials: {} };
  },
  /** Version 4 added wall construction, door and window details, cut-outs and elements. */
  3: (document) => {
    for (const floor of Object.values(document.floors as Record<string, Document>)) {
      for (const wall of Object.values(floor.walls as Record<string, Document>)) Object.assign(wall, { construction: 'solid', frame: null, glass: null, dividesRooms: true });
      for (const opening of Object.values(floor.openings as Record<string, Document>)) {
        // The same details that were drawn until now.
        opening.spec = opening.kind === 'door'
          ? { type: 'hinged', handle: 'lever', hinges: 3, lock: false }
          : { frame: 50, across: Math.max(1, Math.ceil((opening.width as number) / 1200)), up: 1, glass: { thickness: 6, tint: '#cfe0e6', transparency: 0.75 }, grille: null, shutter: null };
      }
      floor.elements = {};
    }
    return document;
  },
  /** Version 5 added furniture and other items, and imported models. */
  4: (document) => {
    (document.settings as Document).walkway = 600;
    return { ...document, models: {} };
  },
  /** Version 6 added items on beams and more kinds of decoration. What was stored before stays as it is. */
  5: (document) => document,
};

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
