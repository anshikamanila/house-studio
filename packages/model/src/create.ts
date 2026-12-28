import type { FloorId, ProjectId, UniqueSource } from './ids.ts';
import { SCHEMA_VERSION, nameSchema, type Project } from './schema.ts';

export function createProject(input: { name: string; now: Date; unique: UniqueSource }): Project {
  const floorId: FloorId = `floor_${input.unique()}`;
  return {
    schemaVersion: SCHEMA_VERSION,
    id: `project_${input.unique()}`,
    name: nameSchema.parse(input.name),
    createdAt: input.now.toISOString(),
    settings: { displayUnit: 'mm', defaultWallThickness: 200, defaultWallHeight: 2700, gridSpacing: 100, walkway: 600 },
    floorOrder: [floorId],
    floors: {
      [floorId]: {
        id: floorId,
        name: 'Ground floor',
        elevation: 0,
        ceilingHeight: 2700,
        vertices: {},
        walls: {},
        openings: {},
        rooms: {},
        elements: {},
        groups: {},
        underlay: null,
      },
    },
    assets: {},
    materials: {},
    models: {},
  };
}

/** Copies a project under a new ID. IDs inside it stay the same, since they only need to be unique within it. */
export function copyProject(project: Project, input: { name: string; now: Date; unique: UniqueSource }): Project {
  const id: ProjectId = `project_${input.unique()}`;
  return { ...project, id, name: nameSchema.parse(input.name), createdAt: input.now.toISOString() };
}

/** Adds a suffix while keeping the name within the length limit. */
export function copyName(name: string, maxLength: number): string {
  const suffix = ' (copy)';
  return name.slice(0, maxLength - suffix.length).trimEnd() + suffix;
}
