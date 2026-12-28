# House Studio

Browser-based architectural planning and interior design application. Desktop first, local first.

**Current state: Phases 0 to 9 (plan, floors, versions, exact editing, 3D, wall view, architectural elements, finishes, tiles, furniture and library) are built. Phase 10 (light and Virtual Mode) is next.** Items can also hang from bare ceilings and attach to beams. The log in `docs/ROADMAP.md` lists known limitations.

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
9. `floorOrder` always runs from lowest to highest level, and no two floors share a level.
10. An edit that breaks an invariant is refused with a typed reason. Never adjust the user's dimensions silently.
11. The core works offline without API keys.
12. New elements are stored as editable parameters. Only imported or generated models are stored as meshes.
13. Anything that can be dragged can also be typed, and both issue the same command.
14. Every new element type passes the shared checklist in `docs/ROADMAP.md` ("Rule for every new element type").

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
- `packages/model`: schema, `defaults.ts` for new items, `elements.ts` for platforms, ceilings, columns, beams and stairs, commands, wall topology, room identity, history, reading stored files
- `packages/interaction`: selection, edit plans (move, copy, align, delete), typed rooms, and the one action list. Every view must use it
- `packages/finishes`: starter materials, surfaces and areas, tile layouts, quantities. Start at `surfaces.ts`
- `packages/furniture`: the starter catalogue, items built from their values, warnings, personal definitions. Start at `buildItem` in `build.ts`
- `packages/scene3d`: walls, surfaces, door and window parts, platforms, ceilings, columns, beams and stairs as mesh data; walking and collision
- `packages/persistence`: repository interface, IndexedDB and in-memory versions, backup files, image checks
- `apps/studio/src/plan2d`: `editor.ts` (tools, no DOM), `draw.ts` (canvas drawing), `PlanCanvas.tsx` (input), `newItems.ts` and `ToolOptions.tsx` (what a tool places next)
- `apps/studio/src/plan2d/dimensions.ts`: numbers on the plan and the commands they run
- `apps/studio/src/editing`: selection toolbar, menu, bin, typed-room and shortcut dialogs
- `apps/studio/src/view3d`: `Stage.ts` (the only three.js code), `View3D.tsx`
- `apps/studio/src/wallview`: the straight-on wall view
- `apps/studio/src/materials`: drawn textures and painting finishes on 2D canvases
- `apps/studio/src/inspector`: property panels; `FinishPanel.tsx` for colours and tiles, `BuildPanels.tsx` for walls and openings, `ElementPanel.tsx` for the rest
- `apps/studio/src/library`: library panel, import dialog, personal items; `apps/studio/src/models`: reading GLB, glTF and OBJ files
- `apps/studio/src/state`: open-project session and autosave
- `apps/studio/e2e`: browser tests; `helpers.ts` draws by plan coordinates and reads saved data
- `tests/tools/large-plan.ts`: 312 walls and 100 doors, for measuring speed; `measure-move.ts` times moving 512 items; `measure-3d.ts` times 3D

## Conventions

- npm workspaces. TypeScript strict, pinned to 6.0.x until `typescript-eslint` supports 7.
- Plan axes are +X right and +Y up. The flip to screen coordinates happens only in `ViewTransform`.
- Palette: Clean neutral (greys, blue accent), chosen by the user on 2026-12-28. Use theme tokens, not raw colours. Accent is for selection and the active tool.
- Interface text is plain and specific. Errors say what blocked the action and what to do.
