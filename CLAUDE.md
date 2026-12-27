# House Studio

Browser-based architectural planning and interior design application. Desktop first, local first.

**Current state: Phases 0 and 1 (2D geometry) are complete. Phase 2 (floors and versions) is next.** The log in `docs/ROADMAP.md` lists known limitations.

## Read first

- `docs/ROADMAP.md`: current phase, exit gates, log
- `docs/DATA_MODEL.md`: entities, invariants, geometry rules
- `docs/ARCHITECTURE.md`: structure, dependency rules, command pipeline
- `docs/ACCEPTANCE_TESTS.md`: what "done" means
- `docs/PRD.md`: scope and decisions

If code and documents disagree, stop and resolve it. Do not let them drift.

## Rules that must hold

1. There is one canonical project model. Konva nodes and Three.js meshes are outputs and are never read as project data.
2. Every project change goes through `execute(project, command, unique)`. No other code changes a project.
3. Lengths are millimetres. Convert units only when displaying or parsing input.
4. Entity IDs are stable. Openings reference a host wall and use wall-local coordinates.
5. Rooms are derived from closed boundaries. Never store a room's polygon or area as data.
6. Use the shared tolerance module. No local epsilon values.
7. Views use derived geometry from `packages/geometry`. No view calculates a wall corner itself.
8. Packages never import React, Konva, Three.js, Zustand or browser APIs. `persistence` may use IndexedDB.
9. An edit that breaks an invariant is refused with a typed reason. Never adjust the user's dimensions silently.
10. The core works offline without API keys.

## No fake functionality

Do not add controls that do nothing, "coming soon" items, hardcoded results or invented prices. Leave an unfinished feature out of the interface. Label estimated or inferred values as such.

## Working method

- One phase at a time. Inspect the code and update `docs/ROADMAP.md` before starting.
- Build and test geometry before the interface that uses it.
- Work out expected test values by hand. Do not paste program output into assertions.
- A bug fix starts with a failing test.
- A stored-data change needs a schema version increase, a migration and a migration test.
- After a phase, run every check, test in a real browser, and record results and limitations in the roadmap log. Fix regressions before moving on.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server on port 5180 |
| `npm run check` | Types, lint, dependency boundaries, unit tests, production build |
| `npm run test` | Unit and property tests |
| `npm run test:e2e` | Playwright against the production build |

## Where things are

- `packages/geometry`: tolerances, wall joins, room detection, snapping, hit testing. Start at `deriveFloor` in `floor.ts`
- `packages/model`: schema, commands, wall topology, room identity, history, reading stored files
- `packages/persistence`: repository interface, IndexedDB and in-memory versions, backup files, image checks
- `apps/studio/src/plan2d`: `editor.ts` (tools, no DOM), `draw.ts` (canvas drawing), `PlanCanvas.tsx` (input)
- `apps/studio/src/inspector`: property panels
- `apps/studio/src/state`: open-project session and autosave
- `apps/studio/e2e`: browser tests; `helpers.ts` draws by plan coordinates and reads saved data
- `tests/tools/large-plan.ts`: 312 walls and 100 doors, for measuring speed

## Conventions

- npm workspaces. TypeScript strict, pinned to 6.0.x until `typescript-eslint` supports 7.
- Plan axes are +X right and +Y up. The flip to screen coordinates happens only in `ViewTransform`.
- Palette: charcoal, warm ivory, muted olive, champagne gold. Use theme tokens, not raw colours. Gold is for selection and the active tool.
- Interface text is plain and specific. Errors say what blocked the action and what to do.
