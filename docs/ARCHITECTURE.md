# House Studio: Architecture

Status: **approved 2026-12-27**, extended 2026-12-28 for Phases 3 to 13.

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
  (Phase 1)           (Phase 4)            (Phase 5, 7, 8)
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
│       │   ├── editing/      selection toolbar, menu, bin, dialogs for typed rooms and shortcuts
│       │   ├── plan2d/       editor (tools), drawing, dimensions, input, view transform
│       │   ├── view3d/       the 3D view and walkthrough (`Stage` drives three.js), loaded only when opened
│       │   ├── wallview/     straight-on wall view
│       │   ├── materials/    drawn textures, painting finishes on a 2D canvas, material dialog
│       │   ├── state/        Zustand stores, autosave
│       │   └── ui/           shared controls
│       └── e2e/              Playwright tests
└── packages/
    ├── geometry/             pure maths; no dependencies except `earcut`
    ├── model/                schema, commands, history, migrations
    ├── interaction/          selection, edit plans and the action list, shared by every view
    ├── finishes/             starter materials, surfaces and their areas, tile layouts, quantities
    ├── furniture/            starter catalogue, items built from their values, clearance warnings
    ├── scene3d/              walls, surfaces and door parts as plain mesh data; walking and collision
    └── persistence/          repository interface and implementations
```

Created when their phase begins, not as empty stubs: `packages/ai` (12). The personal library is part of `persistence` (`library.ts`), in a database of its own, so no `library` package was needed. Quantities and tiles were planned as packages of their own. They became part of `finishes`, because both start from the same surfaces.

### Dependency rules

| Package | May import |
| --- | --- |
| geometry | earcut |
| model | geometry, zod, immer |
| persistence | model, idb |
| interaction, finishes, furniture | geometry, model |
| scene3d | geometry, model, finishes, furniture |
| ai | model, furniture |
| apps/studio | everything |

No package may import React, Konva, Three.js or Zustand. `dependency-cruiser` enforces this in `npm run check`, and the geometry and model packages compile without the DOM type library, so browser APIs fail type checking there.

## 3. Technology choices

Versions were checked against the npm registry on 2026-12-27.

| Area | Choice | Reason |
| --- | --- | --- |
| Package manager | npm workspaces | npm 11 is installed; pnpm is not, and nothing here needs it |
| Language | TypeScript **6.0.3**, strict | `typescript-eslint` 8.77 supports TypeScript below 6.1 only, so the current 7.1 release would lose type-aware lint. Revisit when it adds support |
| UI | React 19.3, Vite 8, Tailwind 4 | As briefed |
| 3D | three.js 0.188, driven by one plain class, `Stage` | React Three Fiber was in the brief. It was tried and removed: the scene is rebuilt from the project per entity and redrawn on demand, which needs no component tree |
| 2D | Konva 10, react-konva 19 | As briefed |
| State | Zustand 5 | As briefed |
| Immutable updates | Immer | Produces forward and inverse patches, which gives undo without hand-written inverses |
| Validation | Zod 4 | Checks files and stored data at runtime |
| Storage | IndexedDB through `idb` | Small typed wrapper. The repository interface hides it |
| Tests | Vitest, fast-check, fake-indexeddb, Playwright | Unit, property-based, storage and browser tests |

Wall joins, face detection and offsets are written in-house: the operations are small, and we need control over tolerance and entity identity. General polygon clipping, was not needed for tiles: every tile is convex, so `geometry/tiles.ts` clips it against convex parts of the surface. Cut-outs in Phase 6 may still need a library.

## 4. State

Three kinds of state are kept apart:

| Kind | Examples | Persisted | Undoable |
| --- | --- | --- | --- |
| Project | walls, openings, room names, image calibration | Yes | Yes |
| Preferences | theme, grid visibility, snap toggles | Yes, separately | No |
| Session | active tool, selection, viewport, drag preview | No | No |

Selection holds entity IDs only and is pruned when an entity disappears. The floor being shown is session state. It follows undo and redo to the floor they change.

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

### Changing many things at once

`batch { commands }` (Phase 3) applies several commands to one draft and checks the result once. It succeeds or fails as a whole and is one undo step. Moving, duplicating, aligning, distributing, restyling and deleting a selection are all batches of ordinary commands, so none of them has its own way to change a project. A shared property edit contains only the field the user changed, so other individual values are kept.

Some batches are only valid as a whole. Moving two connected walls passes through a state that would be refused halfway, which is why invariants are checked at the end.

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

## 7a. Selection and direct editing in every view

`packages/interaction` holds selection and editing, so that the 2D plan and later views share them. Each view supplies two things: what is under a point, and what is inside a box. Everything else is shared.

| Shared | Supplied by each view |
| --- | --- |
| Selection, filters, cycling through overlaps, groups, locks | Hit list at a point, nearest first; entities in a box |
| Move, rotate, resize, duplicate, align, distribute, delete | Conversion between screen and model positions; allowed directions |
| Snapping, typed values, preview, commit as one command | Drawing of highlights, handles and guides |
| Action list for the menu, toolbar and shortcuts | Where the menu opens |

- **Plans.** An edit such as move, turn, duplicate, align or delete is worked out as a plan: a list of ordinary commands, or a reason why not. Dragging, typing, arrow keys and menus run the same plan as one `batch`. The 2D editor still turns pointer positions into those plans and does the snapping; Phase 4 should share more of this only where the 3D view needs it.
- **Copies** are stored as fragments: walls, openings, room names and groups without IDs. A fragment can be placed any number of times, on any floor.
- **Dimensions on the plan** come from one list (`plan2d/dimensions.ts`) that is used for drawing, for clicking, and for the command that a typed number runs.
- **One action list.** Each action has a name, a shortcut, a rule for when it applies and a command. The right-click menu, the toolbar above the plan, the keyboard and the shortcut list all read it, so they cannot disagree.
- **Gesture ownership.** A press belongs to one gesture until release. Pressing an item or handle edits, and the camera cannot move. Pressing empty space draws a selection box. Space-drag, middle-drag and two-finger scroll move the view. In 3D, orbiting uses right-drag or its own tool.
- **Click or drag.** Moving less than 4 pixels is a click, so clicking never nudges an item. The hit area is at least 8 pixels from the pointer for small items, and the nearest one wins.
- **Highlights** are outlines. They never tint a surface, so materials stay visible.
- **3D picking** uses the mesh only to find an entity ID and surface. Positions are then calculated from the model.

## 7b. 3D, elevation and walkthrough

- `scene3d` turns derived geometry into plain vertex data. Only changed entities are rebuilt.
- `Stage` is the only code that touches three.js. It draws a frame when something changes, not all the time. The camera place is kept for each open project, so leaving 3D and coming back shows the same view.
- `areasOf` in `finishes` decides which part of each floor and ceiling is left after platforms, steps, columns, stairs and stair openings. Finishes, quantities and 3D all start from it.
- `walk` returns the floor, position and level of a person, so stairs and steps are ordinary walking. `Stage` tells the editor when the floor changes.
- What a tool will place next is kept in the editor's `options` (`plan2d/newItems.ts`), and is chosen in `ToolOptions.tsx`.
- `WallRun` groups connected walls in one line that share a face, so a wall divided by partitions reads as one elevation. Its coordinates convert exactly to each wall's own u.
- Elevation is a 2D canvas with an orthographic transform, not a 3D view with a fixed camera. It uses the same shared selection code and exact measurements as the plan. The 3D camera turns to face the wall first, then the elevation replaces it. The interface calls it the wall view.
- 2D Plan, 3D Editor and Virtual Mode are three modes of one open project. Virtual Mode does not edit the design. It may open doors, switch lights and save viewpoints.
- Finishes are painted by one function on every 2D canvas (`materials/paint.ts`) and by `surfaceMesh` in 3D. Both take their pieces from `layoutOf`, so a cut tile is the same everywhere.
- Real-time views use Three.js physically based materials. High-quality stills are a separate job that reads the same scene. Phase 10 measures a path tracer in the browser before any paid render service is considered.

## 8. Persistence

```ts
interface ProjectRepository {
  list(): Promise<ProjectSummary[]>;
  load(id): Promise<LoadResult>;                   // ok | not-found | corrupt | newer-version
  save(project, expectedRevision): Promise<SaveResult>; // ok | conflict | quota | failed
  saveCopy(copy, images, versions?): Promise<SaveResult>; // new project; images from a project or given directly
  remove(id): Promise<void>;
  putAsset(projectId, asset): Promise<void>;
  getAsset(projectId, assetId): Promise<StoredAsset | null>;
  pruneAssets(projectId, keep, before): Promise<void>; // removes unused images stored before a date
  listVersions(projectId): Promise<VersionSummary[]>;
  saveVersion(projectId, version): Promise<VersionResult>; // ok | not-found | quota | failed
  getVersion(projectId, versionId): Promise<StoredVersion | null>;
  removeVersion(projectId, versionId): Promise<void>;
}
```

- **Autosave** runs 500 ms after the last change, and is also attempted when the tab is hidden. "Saved" is shown only after the transaction completes. Closing the tab with unsaved work triggers the browser's warning.
- **Two tabs**: each save states the revision it is based on. A mismatch is a conflict: the user chooses to reload or save a copy. Nothing is overwritten silently.
- **Migrations**: files carry a schema version and are upgraded step by step on load. The original is kept until the upgraded copy has been saved. A file from a newer version is refused, not guessed at.
- **Images** are stored as bytes, separate from the project document. Images with no remaining reference are removed at project load, not during editing, so undo still works. Only those stored more than a day ago are removed, because another tab may still be using a newer one.
- **Versions** are whole project documents stored beside the project, not inside it. Restoring one is the `project.restore` command, so it is checked, upgraded and undoable like any other change. A preview uses the same canvas with a read-only editor. Images used by any version are kept.
- **Leaving** a project saves it first. If that fails, the user is asked before anything is lost.
- **Eviction**: the app requests persistent storage and reports when the browser declines.

A server backend can later implement the same interface.

## 9. External providers

AI, catalogue and price providers sit behind interfaces and are absent by default. A feature that needs a provider is not shown until one is configured. Provider output is untrusted input: it is schema-checked, and changes the project only through commands. API keys will not be embedded in the client bundle; Phase 12 must settle where they live.

### Library sources (interface from Phase 7)

```ts
interface LibrarySource {
  id: string; name: string; licence: string;
  search(query, filters, page): Promise<{ items: LibraryItem[]; next: string | null }>;
  get(itemId): Promise<LibraryDefinition>;
}
```

Built-in items, the personal library and outside providers all implement it. Results are paged and nothing assumes a fixed list, so the library can grow without changes to the interface. The licence and source of each item are kept when it is placed.

**Pantone.** Pantone's colour data is proprietary and is not included. The app supports named colour libraries as data files, and shows Pantone search only when a licensed library is installed. On-screen colours are approximations, and the interface says so.

### Image to 3D, on a small budget

- Off unless the user configures a provider. The core never calls one.
- Providers are interchangeable behind `ObjectGenerator { estimate(input), start(input), status(job), result(job) }`.
- The cost estimate is shown before each paid request, and a monthly limit set by the user is enforced. Results are saved, so nothing is paid for twice.
- The key is held by a small local or hosted helper, never by the web page.
- Generated models enter through the same checks as an imported GLB file.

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
| Splitting walls at junctions complicates elevations | A derived `WallRun` groups collinear connected walls into one face for Phase 5 |
| Selection behaves differently in each view | Shared `interaction` package built in Phase 3, before 3D, with one test suite run against every view |
| Cut-outs, niches and frames make unreliable 3D solids | Walls are built from their face polygons with holes, not by subtracting solids. Volume and closed-surface tests run on each result |
| Scope is large | Each phase is usable on its own, and has must-have steps that come before its optional ones |
| Imported and generated models are heavy | Size and triangle limits on import, simplified copies for distant views, shared copies for repeated items |
| Paid services cost more than expected | Estimate before each request, user-set limit, results saved |
| Konva slows on large plans | Measured at the Phase 1 gate against stated targets |
| Curved walls requested later | Would affect joins, faces and openings. Geometry consumers use outlines, not raw endpoints, which limits the spread |
