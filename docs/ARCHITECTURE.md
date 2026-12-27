# House Studio: Architecture

Status: **approved 2026-12-27**.

## 1. Overview

```
 user input ──> tool (2D today; 3D, elevation later)
                   │ command (plain data)
                   ▼
          packages/model: execute(project, command, unique)
          apply > round > check > update room identity
                   │ new immutable Project + undo patches,
                   │ or a typed error and no change
                   ▼
               Zustand store ───────> autosave > ProjectRepository
                   │
                   ▼
     packages/geometry: derived floor geometry (memoised)
       │                  │                   │
       ▼                  ▼                   ▼
   Konva 2D          Three.js 3D         elevation, quantities
  (Phase 1)           (Phase 3)            (Phase 4, 5)
```

Data flows one way. Konva nodes and Three.js meshes are outputs. They are never read back to learn where something is.

## 2. Repository structure

```
house-studio/
├── CLAUDE.md
├── docs/
├── apps/
│   └── studio/               React application
│       ├── src/
│       │   ├── app/          routing, theme, error boundary
│       │   ├── dashboard/
│       │   ├── workspace/    page layout, tool palette, view bar
│       │   ├── inspector/    property panels
│       │   ├── plan2d/       editor (tools), drawing, input, view transform
│       │   ├── state/        Zustand stores, autosave
│       │   └── ui/           shared controls
│       └── e2e/              Playwright tests
└── packages/
    ├── geometry/             pure maths; no dependencies
    ├── model/                schema, commands, history, migrations
    └── persistence/          repository interface and implementations
```

Created when their phase begins, not as empty stubs: `packages/scene3d` (Phase 3), `packages/tiles` and `packages/quantities` (5), `packages/furniture` (6), `packages/ai` (9). `scene3d` holds pure mesh-data builders; the React Three Fiber components stay in the app.

### Dependency rules

| Package | May import |
| --- | --- |
| geometry | nothing |
| model | geometry, zod, immer |
| persistence | model, idb |
| scene3d, tiles, furniture, quantities | geometry, model |
| apps/studio | everything |

No package may import React, Konva, Three.js or Zustand. `dependency-cruiser` enforces this in `npm run check`, and the geometry and model packages compile without the DOM type library, so browser APIs fail type checking there.

## 3. Technology choices

Versions were checked against the npm registry on 2026-12-27.

| Area | Choice | Reason |
| --- | --- | --- |
| Package manager | npm workspaces | npm 11 is installed; pnpm is not, and nothing here needs it |
| Language | TypeScript **6.0.3**, strict | `typescript-eslint` 8.77 supports TypeScript below 6.1 only, so the current 7.1 release would lose type-aware lint. Revisit when it adds support |
| UI | React 19.3, Vite 8, Tailwind 4 | As briefed. React Three Fiber 9.8 accepts React below 19.4, so React is held at 19.3 |
| 2D | Konva 10, react-konva 19 | As briefed |
| State | Zustand 5 | As briefed |
| Immutable updates | Immer | Produces forward and inverse patches, which gives undo without hand-written inverses |
| Validation | Zod 4 | Checks files and stored data at runtime |
| Storage | IndexedDB through `idb` | Small typed wrapper. The repository interface hides it |
| Tests | Vitest, fast-check, fake-indexeddb, Playwright | Unit, property-based, storage and browser tests |

Wall joins, face detection and offsets are written in-house: the operations are small, and we need control over tolerance and entity identity. General polygon clipping, needed for tiles in Phase 5, will use a tested library chosen then.

## 4. State

Three kinds of state are kept apart:

| Kind | Examples | Persisted | Undoable |
| --- | --- | --- | --- |
| Project | walls, openings, room names, image calibration | Yes | Yes |
| Preferences | theme, grid visibility, snap toggles | Yes, separately | No |
| Session | active tool, selection, viewport, drag preview | No | No |

Selection holds entity IDs only and is pruned when an entity disappears.

## 5. Commands and history

Every project change is a command: serialisable data passed to `execute(project, command, unique)`. `unique` supplies IDs for entities the command creates, so tests are repeatable. This is the only write path for all tools, the inspector, later 3D and elevation editing, and tests.

The pipeline runs in order:

1. **Apply** the change to an Immer draft.
2. **Round** coordinates to the storage precision.
3. **Connect**: where a newly drawn wall touches or crosses existing walls, split them and share a vertex.
4. **Check** every invariant in [DATA_MODEL.md](DATA_MODEL.md).
5. **Update room identity** by matching detected boundaries to stored room records.
6. **Return** the new project and patches, or a typed error with the IDs involved and no change.

Undo applies inverse patches. History is limited to 200 steps and lasts for the session. A drag updates a session-only preview and issues one command on release, so it is one undo step. The preview runs the same pipeline without committing, so what the user sees is what they get, including a rejection.

## 6. Derived geometry

`deriveFloor(floor)`, in `geometry`, returns wall outlines, joins, room polygons, dimensions and opening shapes. Geometry declares its own minimal input types, which the model's `Floor` satisfies, so it does not depend on the model. The function is pure, and cached by the floor object's identity, which works because updates are immutable.

2D, 3D, elevation and quantities all consume this result. No view computes a wall corner itself. This is what makes synchronisation testable: a test can compare the output each view draws with one derived source.

Derived data is not saved. The dashboard thumbnail is the exception: it is a cache, regenerated on save, and never read as data.

## 7. 2D canvas

- One pure `ViewTransform` converts between plan millimetres and screen pixels. The model's Y axis points up and the screen's points down; the flip happens only here.
- Two Konva layers. The plan layer draws image, grid, rooms, walls, openings, dimensions and labels, in that order. The interaction layer draws selection, guides and the shape being drawn. Pointer moves redraw only the interaction layer; a drag preview redraws both.
- Each layer is one shape that draws from `deriveFloor`, not a node per wall. Konva receives no events: hit testing is a function in `geometry`.
- The editor (`plan2d/editor.ts`) holds the tools as state machines that take pointer positions and emit commands. It uses no DOM or Konva and is unit tested directly.
- Snapping is a pure function in `geometry`. The caller converts a pixel tolerance to millimetres. Priority: vertex, wall point, alignment, angle, grid. A typed value bypasses snapping.
- Canvas content is invisible to the DOM. The status bar and inspector mirror the selection as text, for accessibility and testing.

## 8. Persistence

```ts
interface ProjectRepository {
  list(): Promise<ProjectSummary[]>;
  load(id): Promise<LoadResult>;                   // ok | not-found | corrupt | newer-version
  save(project, expectedRevision): Promise<SaveResult>; // ok | conflict | quota | failed
  saveCopy(copy, images): Promise<SaveResult>;     // new project; images from a project or given directly
  remove(id): Promise<void>;
  putAsset(projectId, asset): Promise<void>;
  getAsset(projectId, assetId): Promise<StoredAsset | null>;
  pruneAssets(projectId, keep, before): Promise<void>; // removes unused images stored before a date
}
```

- **Autosave** runs 500 ms after the last change, and is also attempted when the tab is hidden. "Saved" is shown only after the transaction completes. Closing the tab with unsaved work triggers the browser's warning.
- **Two tabs**: each save states the revision it is based on. A mismatch is a conflict: the user chooses to reload or save a copy. Nothing is overwritten silently.
- **Migrations**: files carry a schema version and are upgraded step by step on load. The original is kept until the upgraded copy has been saved. A file from a newer version is refused, not guessed at.
- **Images** are stored as bytes, separate from the project document. Images with no remaining reference are removed at project load, not during editing, so undo still works. Only those stored more than a day ago are removed, because another tab may still be using a newer one.
- **Leaving** a project saves it first. If that fails, the user is asked before anything is lost.
- **Eviction**: the app requests persistent storage and reports when the browser declines.

A server backend can later implement the same interface.

## 9. External providers

AI, catalogue and price providers sit behind interfaces and are absent by default. A feature that needs a provider is not shown until one is configured. Provider output is untrusted input: it is schema-checked, and changes the project only through commands. API keys will not be embedded in the client bundle; Phase 9 must settle where they live.

## 10. Testing

| Level | Covers |
| --- | --- |
| Unit | Geometry against hand-calculated values; each command's success and rejection cases |
| Property | Random command sequences keep all invariants; undo all then redo all restores identical state |
| Contract | The same suite runs against every repository implementation |
| Browser | Real pointer and keyboard input on the production build, then assertions on saved project data and visible text |

Browser tests read a project the way a user would keep it: from IndexedDB after "Saved" appears. No test-only hook ships in production.

## 11. Main risks

| Risk | Response |
| --- | --- |
| Floating-point failures in joins and room detection | One tolerance module, rounded storage, property tests, geometry built before UI |
| Room names lost when walls change | Explicit identity rules in the data model, with a test for each case |
| Splitting walls at junctions complicates elevations | A derived `WallRun` groups collinear connected walls into one face for Phase 4 |
| Konva slows on large plans | Measured at the Phase 1 gate against stated targets |
| Curved walls requested later | Would affect joins, faces and openings. Geometry consumers use outlines, not raw endpoints, which limits the spread |
