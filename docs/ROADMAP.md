# House Studio: Roadmap

Status: **approved 2026-12-27**.

Phases 0 and 1 follow the brief. The brief does not define later phases, so the split below is a proposal, ordered so that each phase depends only on finished work.

## Rules for every phase

Before starting: inspect the code, then update this file with the concrete plan.

A phase is finished only when all of these hold:

1. `npm run check` passes: type checking, lint, dependency boundaries, unit tests, production build.
2. `npm run test:e2e` passes against the production build.
3. The phase's cases in [ACCEPTANCE_TESTS.md](ACCEPTANCE_TESTS.md) pass, and earlier phases' cases still pass.
4. Each geometry-changing operation has been checked in every view that exists at that point.
5. Completed features and known limitations are recorded in the log below.

## Phase 0: Foundation

Goal: a project can be created, saved, closed and reopened without loss.

| Step | Deliverable |
| --- | --- |
| 0.1 | Workspace scaffold, strict TypeScript, lint, boundary checks, Vitest, Playwright, Tailwind tokens for both themes |
| 0.2 | `packages/model`: schema, validation, command pipeline, undo/redo, migration runner |
| 0.3 | `packages/persistence`: repository interface, IndexedDB and in-memory implementations sharing one contract test suite |
| 0.4 | Dashboard: create, open, rename, duplicate, delete |
| 0.5 | Workspace shell with autosave, save status and conflict handling |

Exit gate: AT-0xx cases.

## Phase 1: 2D geometry

Goal: an accurate plan can be drawn or traced, edited and trusted.

| Step | Deliverable |
| --- | --- |
| 1.1 | `packages/geometry`: vectors, intersection, tolerances, wall joins, face detection, offsets. Built and tested before any canvas work |
| 1.2 | Wall commands: add, split, move, resize, delete, join |
| 1.3 | Canvas: view transform, pan, zoom, grid, wall rendering, selection |
| 1.4 | Wall and rectangle tools, typed dimensions, snapping |
| 1.5 | Doors and windows |
| 1.6 | Room derivation, identity, labels, areas |
| 1.7 | Image import, calibration and tracing controls |
| 1.8 | Sample project, project file backup (D3), dashboard thumbnails |
| 1.9 | Hardening: property tests, performance measurement, browser tests |

Concrete plan, written after inspecting the Phase 0 code:

- `execute` gains an ID source, because splitting a wall creates entities. Room identity is updated as a second step inside the same command, so one undo covers both.
- Hit testing and snapping are pure functions in `geometry`. Konva draws, and receives no events.
- The canvas draws from `deriveFloor` in a few shapes, not one node per wall, to stay fast on large plans.
- `saveCopy` accepts images directly, which backup import and recovery from a deleted project both need.

Exit gate: AT-1xx cases, with the performance targets measured and recorded. **3D work does not start until this gate passes.**

## Later phases

| Phase | Scope | Main dependency or risk |
| --- | --- | --- |
| 2. Floors and versions | Floor management, ghost of floor below, named versions, restore | Restore must itself be undoable |
| 3. 3D | Derived 3D scene, split view, shared selection, walkthrough | Opening cut-outs must match 2D exactly |
| 4. Elevations | Wall selection in 3D, orthographic editing, wall-mounted objects | Continuous walls split by partitions need to read as one elevation |
| 5. Surfaces | Materials, colours, tile layouts, quantities | Tile clipping on non-rectangular rooms |
| 6. Furniture | Placement, clearances, parametric creation, four consistent views | Definition format must also serve Phase 9 |
| 7. Light and surroundings | Fixtures, daylight, window-specific exteriors | Rendering cost |
| 8. Notebook and cost | Contextual notes, references, catalogue, estimates | Every cost line must be traceable |
| 9. AI reconstruction | Provider interface, image to parametric furniture, manual fallback | Quality is uncertain; run a measured trial before building the interface |
| 10. Export and release | PDF, PNG and CSV export, accessibility audit, performance pass | Print scale accuracy |

Basic lighting needed to see the 3D scene arrives in Phase 3. Phase 7 adds user-controlled lighting.

## Log

| Date | Phase | Completed | Known limitations |
| --- | --- | --- | --- |
| 2026-12-27 | Planning | Six planning documents written and approved | |
| 2026-12-27 | 0 | Project model, commands, undo/redo, local storage, dashboard, project page with autosave, conflict handling, light and dark modes. AT-001 to AT-014 pass; browser tests pass in Chromium and WebKit | See below |
| 2026-12-27 | 1 | Walls, rooms, doors and windows drawn, edited and measured on a 2D canvas; typed dimensions, snapping, undo; image import with scale calibration; sample project, backup files, dashboard thumbnails. AT-101 to AT-166 pass; browser tests pass in Chromium and WebKit | See below |

### Phase 0 limitations

- The project page edits only the project name, display unit, floor name and floor level. The canvas and tool palette arrive in Phase 1.
- Undo history is lost when a project is closed, as designed.
- Projects exist only in the browser that made them until backup files arrive in Phase 1. The dashboard says so when the browser has not granted persistent storage.
- If a project with images is deleted in another tab, "Save as a copy" cannot recover the images. This matters once images can be imported, so step 1.7 must handle it.
- Firefox is supported but not covered by automated tests.

Backup files and image recovery were resolved in Phase 1.

### Phase 1 measurements (AT-164)

312 walls and 100 doors, on the development Mac:

| Measure | Result | Target |
| --- | --- | --- |
| Moving a corner, whole command | median 4.2 ms, 95th percentile 7.2 ms | under 50 ms |
| Frame time while dragging, zooming, panning and hovering | 95th percentile 16.7 ms (every frame on time at 60 Hz) | no missed frames |

Frame times were measured in headless Chromium at 1440 x 900. The browser caps frames at 60 Hz, so spare time per frame was not measured.

### Phase 1 limitations

- Walls are straight. Room dividers without a wall are not available.
- One floor per project. Floor management is Phase 2.
- Lengths are in mm, cm or m. Feet and inches were left out by decision D2.
- Plan images can be PNG, JPEG or WebP, not PDF, and cannot be rotated in the interface.
- Drawing needs a pointer. Existing walls, rooms and openings can be selected and edited by keyboard through the inspector.
- One item can be selected at a time. There is no copy and paste.
- Dimension labels can overlap in very small rooms. "Dimensions" in the bottom bar hides them.
- The layout is designed for 1280 x 720 and stays usable down to 720 x 600. Smaller windows show a notice.
- The main script is over Vite's 500 kB warning size. Splitting it should be considered when 3D adds Three.js.
- Undo history is still lost when a project is closed, and Firefox is still not covered by automated tests.

### After Phase 1

- Fixed: dialogs closed themselves on the development server, so New project, Rename and Delete did nothing there. The browser tests ran only against the production build. `dev-server.spec.ts` now covers the development server.
- The layout now fits windows down to 720 x 600. It was cut off below about 1280 wide.
- Colours reworked for contrast: charcoal frame, ivory panels, near-white drawing sheet.
