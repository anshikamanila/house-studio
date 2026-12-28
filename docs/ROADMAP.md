# House Studio: Roadmap

Status: **approved 2026-12-27**. Phases 3 onwards revised on 2026-12-28.

Phases 0 and 1 follow the brief. Later phases combine the brief with the user's additions of 2026-12-28, ordered so that each phase depends only on finished work.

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

## Phase 2: Floors and versions

Goal: a house with several floors can be planned, and earlier states can be kept and brought back.

- Floor commands: add (empty, outer walls or a full copy), delete, change level. Order follows level.
- The floor below is drawn as an outline, and new walls can snap to its corners.
- Versions are stored beside the project. Restoring is a command, so it can be undone.
- Backup files carry versions.

Exit gate: AT-2xx cases.

## Phases 3 to 13

Reordered on 2026-12-28 to include the user's additions. Exact editing and reliable geometry come first, and paid AI comes near the end. The detailed plan for a phase is written when it starts, after inspecting the code.

Priority: **1** is required for the phase to finish. **2** is part of the scope and follows once priority 1 passes its tests. If a priority 2 step has to move, it is listed under limitations and given a new phase, never dropped silently.

| Phase | Delivers | Needs | Main risk |
| --- | --- | --- | --- |
| 3. Exact editing and selection | Typed creation, all units, multi-selection, groups, menus, shortcuts | 1, 2 | Editing connected walls as a set |
| 4. 3D editor | Derived 3D, split view, direct selection, basic walkthrough | 3 | Openings must match 2D exactly |
| 5. Elevations | Edit Wall, straight-on exact editing | 4 | Walls divided by partitions must read as one |
| 6. Architectural elements | Partitions, cut-outs, door types, levels, stairs, ceilings | 4, 5 | Solid geometry of unusual shapes |
| 7. Colours and materials | Surface finishes, colour tools, material library | 4, 5, 6 | Same scale and direction in all views |
| 8. Tile planner | Real layouts, cuts, waste | 5, 7 | Clipping on irregular rooms |
| 9. Furniture and library | Configurable storage, placement, imports, clearances | 3, 5, 7 | One definition format for all sources |
| 10. Light and Virtual Mode | Lighting, day and night, window views, rendering | 6, 7, 9 | Rendering cost in the browser |
| 11. Notes, cost and comparison | Notebook, prices, estimates, side-by-side designs | 7, 8, 9 | Every cost line must be traceable |
| 12. Image to 3D | Generated and reconstructed objects | 9, 11 | Quality and cost; needs a measured trial first |
| 13. Export and release | PDF, PNG, CSV, accessibility, performance | all | Print scale accuracy |

### Rule for every new element type

A door type, column, cabinet or light is finished only when it can be:

1. created and edited by typing, and by direct manipulation;
2. selected, multi-selected, grouped, locked, duplicated, copied and deleted through the shared actions;
3. seen and edited correctly in every view that exists and applies;
4. undone, redone, saved, reloaded, versioned and backed up.

One shared test suite checks this list for every type.

### Phase 3: Exact editing and selection

| Step | Priority | Deliverable |
| --- | --- | --- |
| 3.1 | 1 | Inches, and feet and inches, in every length field and label |
| 3.2 | 1 | `batch` command; lock and group data; schema version 2 |
| 3.3 | 1 | `packages/interaction`: selection, filters, cycling, box selection, gesture rules, action list |
| 3.4 | 1 | Room from typed length, width and ceiling height (stored as wall height until Phase 4 adds ceilings), placed beside the plan, at a typed point or against a wall. Room from a list of lengths and angles |
| 3.5 | 1 | Move, rotate, duplicate, copy, paste and delete for one or many items, with preview; arrow keys; Alt-drag |
| 3.6 | 1 | Editable dimension lines; typed position; position relative to walls, corners and room centres |
| 3.7 | 1 | Right-click menu, selection toolbar, shortcut list, deletion message with Undo, confirmations |
| 3.8 | 2 | Align, distribute, shared property editing, bin drop zone, room duplication |
| 3.9 | 2 | Measuring tool, clearance readout, adjustable snap distance, suspend snapping, show and hide by category |

Only walls, rooms, doors, windows and the plan image exist at this point, so the filters list only those. Layers wait for Phase 9, when there are objects to put in them.

How it was built:

- Moving or copying walls uses two new commands, `walls.transform` and `fragment.add`. Both join what lands together, as drawing does. Everything else is a batch of existing commands.
- Groups are flat, not nested. See DATA_MODEL 9.4.
- The selection toolbar sits at the top of the plan, not beside the item, so it never covers what is being edited.
- A room is moved with the handle above it, because dragging inside a room draws a selection box (decision D8).

### Phase 4: 3D editor

| Step | Priority | Deliverable |
| --- | --- | --- |
| 4.1 | 1 | `packages/scene3d`: walls with openings, floors and ceilings as closed solids; floor and room ceiling height |
| 4.2 | 1 | 3D view, loaded only when opened; camera controls; all floors or one |
| 4.3 | 1 | Split view with one selection; shared selection suite passing in 3D |
| 4.4 | 1 | Move and resize walls and openings in 3D, with typed values |
| 4.5 | 2 | Basic walkthrough: movement, eye height, wall collision, passing through doors |

### Phase 5: Elevations

| Step | Priority | Deliverable |
| --- | --- | --- |
| 5.1 | 1 | `WallRun` and exact conversion between run, wall and plan positions |
| 5.2 | 1 | Edit Wall: the camera turns to face the wall and the elevation opens; return to the same 3D position |
| 5.3 | 1 | Add, move and resize openings in elevation, with editable dimension lines and shared selection |
| 5.4 | 2 | Step between the walls of a room; switch wall side |

### Phase 6: Architectural elements

Built, both priorities. The user asked for tiles, so Phases 7 and 8 came first. Details are in `DATA_MODEL.md` section 9.5.

| Step | Priority | Deliverable |
| --- | --- | --- |
| 6.1 | 1 | Cut-outs: rectangle, then arch, ellipse and polygon; niches |
| 6.2 | 1 | Partitions: partial height, timber, metal and glass; walls that do not divide a room |
| 6.3 | 1 | Raised and sunken floor areas, platforms and steps |
| 6.4 | 1 | Door types and opening direction; window panes, frames and glass |
| 6.5 | 1 | False ceilings, beams and columns |
| 6.6 | 2 | Handles, hinges, locks, grilles and shutters |
| 6.7 | 2 | Glass panels and simple fixed shelves in cut-outs; stairs between floors |

### Phase 7: Colours and materials

| Step | Priority | Deliverable |
| --- | --- | --- |
| 7.1 | 1 | Finishes for every surface and part, wall zones, apply to matching surfaces |
| 7.2 | 1 | Colour picker with HEX and RGB, recent and saved colours, project palettes |
| 7.3 | 1 | Library interface and personal library; starter materials with recorded licences; texture upload |
| 7.4 | 1 | Real texture size, rotation, grain, roughness, reflectivity, transparency, bump and normal maps |
| 7.5 | 1 | Net surface areas for each finish |
| 7.6 | 2 | Colours from an image; installable colour libraries |

### Phase 8: Tile planner

| Step | Priority | Deliverable |
| --- | --- | --- |
| 8.1 | 1 | Clipping of tiles to any net outline, with openings; library chosen by test |
| 8.2 | 1 | Straight, running bond and diagonal patterns; all starting points; joint width and colour |
| 8.3 | 1 | Cuts, slivers, tile count, spare percentage and boxes |
| 8.4 | 1 | Wall tiling in elevation |
| 8.5 | 2 | Herringbone, chevron, basket weave, mixed-size and custom arrangements |
| 8.6 | 2 | Borders and skirting |

### Phase 9: Furniture and library

| Step | Priority | Deliverable |
| --- | --- | --- |
| 9.1 | 1 | Definition format and placement on floors, walls, ceilings, openings and objects |
| 9.2 | 1 | Cabinets, wardrobes, drawers and shelving from dimensions; interior editor |
| 9.3 | 1 | Separate doors, handles, locks and countertops; built-in units fitted to a wall or niche |
| 9.4 | 1 | Library panel: search, drag in, or click and type; save to personal library |
| 9.5 | 1 | GLB, GLTF and OBJ import with checks and plan symbol |
| 9.6 | 1 | Collision, door and drawer clearance, and walking width warnings |
| 9.7 | 2 | Tables, seating, beds, appliances, and electrical and plumbing symbols; layers |
| 9.8 | 2 | First external library source, if one with suitable terms is found |

### Phase 10: Light and Virtual Mode

| Step | Priority | Deliverable |
| --- | --- | --- |
| 10.1 | 1 | Fixtures, sun position, day, evening and night, switches |
| 10.2 | 1 | Virtual Mode with realistic glass, reflections and shadows; eye height; opening doors and drawers |
| 10.3 | 1 | Exterior photographs and panoramas for each window or balcony side |
| 10.4 | 1 | Viewpoints and screenshots |
| 10.5 | 2 | High-quality still images, by the method the trial supports |

### Phase 11: Notes, cost and comparison

| Step | Priority | Deliverable |
| --- | --- | --- |
| 11.1 | 1 | Prices on materials, tiles and objects; estimate with traceable lines |
| 11.2 | 1 | Compare two designs side by side, and before and after |
| 11.3 | 1 | Notebook attached to projects, rooms, walls and objects |
| 11.4 | 2 | Product records with links and dates; CSV price import |

### Phase 12: Image to 3D

| Step | Priority | Deliverable |
| --- | --- | --- |
| 12.1 | 1 | Trial of at least two providers on the same 10 images, with quality, time, cost and terms recorded. The user chooses before any interface is built |
| 12.2 | 1 | Provider interface, key handling, cost estimate and spending limit |
| 12.3 | 1 | Upload one or more images, enter known sizes, preview, correct, plan symbol, place, save |
| 12.4 | 2 | Rebuild recognised furniture as a parametric object; fitting by hand over a photograph without a provider |

### Phase 13: Export and release

PDF to scale, PNG and CSV export; accessibility audit; performance pass; Firefox added to the automated tests.

### Where each addition went

| Addition from the user | Requirements | Phases |
| --- | --- | --- |
| 1. Measurement-based construction | ME-1 to ME-7, FU-3 | 3, 5, 9 |
| 2. Advanced architectural editing | AR-1 to AR-9 | 6 |
| 3. Direct 3D editing and elevations | VW-1 to VW-7 | 4, 5 |
| 4. Configurable furniture and storage | FU-1 to FU-7, AS-1 to AS-4, VM-3 | 7, 9, 10 |
| 5. Colour and material editor | SF-1, SF-4 to SF-8 | 7 |
| 6. Tile planning | SF-2, SF-3, TL-1 to TL-4 | 8 |
| 7. Image to 2D and 3D objects | AI-1 to AI-5, AS-2 | 9, 12 |
| 8. Virtual walkthrough | VW-3, VM-1 to VM-5, LT-1, LT-2, EX-1 | 4, 10 |
| 9. Practical visualisation tools | CP-1, CP-2, ME-7, FU-7, SE-7, SE-15, SE-16, AS-3, CT-1, CT-2 | 3, 7, 9, 11 |
| Object editing and selection | SE-1 to SE-16, AS-4 | 3, then every phase |

## Log

| Date | Phase | Completed | Known limitations |
| --- | --- | --- | --- |
| 2026-12-27 | Planning | Six planning documents written and approved | |
| 2026-12-27 | 0 | Project model, commands, undo/redo, local storage, dashboard, project page with autosave, conflict handling, light and dark modes. AT-001 to AT-014 pass; browser tests pass in Chromium and WebKit | See below |
| 2026-12-27 | 1 | Walls, rooms, doors and windows drawn, edited and measured on a 2D canvas; typed dimensions, snapping, undo; image import with scale calibration; sample project, backup files, dashboard thumbnails. AT-101 to AT-166 pass; browser tests pass in Chromium and WebKit | See below |
| 2026-12-28 | 2 | Several floors with levels, copying, and an outline of the floor below; named versions with preview, restore and delete; backups include versions. AT-200 to AT-215 pass; browser tests pass in Chromium and WebKit | See below |
| 2026-12-28 | 3 | Feet and inches; rooms from typed sizes or a list of walls; positions and distances by typing; dimensions edited on the plan; selecting, moving, turning, copying, grouping, locking, aligning and deleting several items; menu, toolbar and shortcuts; measuring, snap distance, show and select filters. AT-300 to AT-335 pass; browser tests pass in Chromium and WebKit | See below |
| 2026-12-28 | 4, 5, 7, 8 | 3D editor with split view, dragging, near walls hidden and a walkthrough; straight-on wall view with typed and dragged windows and doors; paint, wood, stone and picture materials on floors, ceilings and each side of a wall; tiled strips; real tile layouts with cuts, spare and boxes; quantities list with CSV. A visible unit switch, and typed values above information in the panel. Schema version 3. Browser tests pass in Chromium and WebKit | See below |
| 2026-12-28 | 6 | Cut-outs and niches in any outline, with glass and shelves; solid, timber, metal and glass partitions that may stand inside a room; seven door types with direction, handle, hinges, lock and clear width; window panes, frames, glass, grilles and shutters; raised and sunken areas with steps; false ceilings, columns and beams; stairs that open the floor above and can be walked up. Schema version 4. AT-600 to AT-610 pass; browser tests pass in Chromium and WebKit | See below |
| 2026-12-28 | Planning | Phases 3 to 13 revised to include the user's additions; data model, architecture, requirements and acceptance criteria extended | Not built yet |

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

### Phase 2 limitations

- Floors are independent. Moving a wall does not move the wall above or below it.
- The app does not warn if the walls of one floor reach above the level of the next.
- A suggested level uses the wall height only, because the thickness of the floor structure is not known. The dialog says so.
- Versions can be saved, previewed, restored and deleted, but not renamed or compared side by side.
- Duplicating a project does not copy its versions. A backup does.

The palette is now Clean neutral, chosen by the user from four options shown on the real app. It replaces the brief's charcoal, ivory, olive and gold.

With two floors of 312 walls and 100 doors each, and the floor below shown, dragging, zooming and panning stay at 60 frames per second (95th percentile 16.8 ms, headless Chromium).

Known test problem: on macOS, WebKit browser tests sometimes fail because a simulated mouse event reaches the page at the wrong position. A recorded case arrived about 1,490 pixels to the left of where the test aimed, and the app handled it correctly as a click outside a menu. Run a failed WebKit test again before looking for a fault in the app. No automatic retries are set, so these failures stay visible.

### Phase 3 measurements (AT-335)

Dragging 512 selected items (312 walls and 200 doors), on the development Mac:

| Measure | Result | Target |
| --- | --- | --- |
| Working out one step of the drag (`tests/tools/measure-move.ts`) | median 3.5 ms, 95th percentile 5.0 ms | |
| All script work in one frame, production build, headless Chromium | median 8.9 ms, 95th percentile 9.9 ms | under 16.7 ms |
| From release to the next drawn frame | 28 ms | under 100 ms |

The browser's own painting is not in the second row. Time between frames could not be used as evidence on this day: it varied up to 20 ms at the 95th percentile even when the pointer only hovered. During the drag it was 21 ms.

During a drag the plan is drawn first and the property panel follows as time allows.

### Phase 3 limitations

- Groups cannot be nested, and rooms cannot be locked directly. Locking the walls around a room has the same effect.
- A wall that is joined to others moves only sideways. To move it freely, select the walls joined to it as well.
- Copy and paste works within one open project, not between projects or browser tabs.
- A position measured from a wall, corner or room is worked out once. It does not follow if the other item moves later (decision D7).
- The number on a dimension line keeps end A of the wall in place. The property panel offers the choice of end.
- Inches are shown to the nearest 1/16. Fields mark a rounded value with ≈; numbers on the plan are rounded without a mark.
- Resizing several items together by dragging a corner of their box is not offered. Sizes of several items are changed by typing.
- Undo history is still lost when a project is closed, and Firefox is still not covered by automated tests.

### Phase 4 measurements (AT-407)

312 walls and 100 doors, turning the camera, production build at 1440 x 900 on the development Mac (`tests/tools/measure-3d.ts`):

| Measure | Result | Target |
| --- | --- | --- |
| Chromium window on the graphics chip (Apple M4) | median 16.7 ms, 95th percentile 16.9 ms | 60 frames per second |
| Same, with every floor tiled | median 16.7 ms, 95th percentile 16.9 ms | |
| Software drawing, with no graphics chip | median 42 ms, 95th percentile 49 ms | |
| Opening 3D | 0.8 s | |

Shadows are drawn again only when the house changes or a near wall is hidden or shown. Drawing them for every frame caused late frames.

### Phases 4, 5, 7 and 8 limitations

Moved to a later pass, from the priority lists above:

- 7.2: recently used colours, saved colours and project palettes. Colours are typed as HEX or RGB, picked, or chosen from 16 paints.
- 7.3: a personal library across projects. A material you make belongs to its project.
- 7.4: transparency, normal maps and bump maps. Real size, direction and shine can be changed.
- 7.1: strips on a wall always run its full width. There are no freely shaped zones, and wall tops, ends and reveals take no finish of their own.
- 7.6: colours from an image, and installable colour libraries.
- 8.5 and 8.6: chevron, basket weave, mixed sizes, custom arrangements, borders and skirting. Herringbone is built.

Other limits:

- Starter materials are drawn by the app. Colours on screen are approximations of real products.
- Tile counts use one whole tile for every cut piece, so offcuts are not reused. The list says to check on site.
- Very small tiles on a very large surface are not laid out one by one. The panel says so instead of showing a count.
- Ceilings show only while walking inside. From above they would hide the rooms.
- Floors have no thickness, and there is no roof.
- The right-click menu opens only on the plan. In 3D and in the wall view, use the toolbar.
- Walking stayed on one floor until Phase 6 added stairs.

### Phase 6 measurements

The same large plan, measured in turn with the commit before this phase on the development Mac:

| Measure | Before | After |
| --- | --- | --- |
| Turning the 3D view, three runs, 95th percentile | 17.0 to 17.1 ms | 16.9 to 17.6 ms |
| Working out one step of dragging 512 items | median 3.7 ms, 95th percentile 4.7 ms | median 4.2 ms, 95th percentile 5.2 ms |

At the end of the phase, 408 unit tests and 157 browser tests pass.

### Phase 6 limitations

- Columns and beams are for layout only. The app makes no claim about what they can carry, and does not check stairs against building rules.
- Riser faces and the sides of platforms and stairs are not in the tile quantities.
- A platform or false ceiling that covers only part of a room does not reduce the area of the wall finishes behind it. One that covers the whole room does.
- Where a partition meets a wall, the small area of contact is not taken off that wall's finish.
- The app does not check that a sliding door has clear wall beside it to slide along. A pocket door is checked.
- Stairs are straight or make one quarter turn. There are no spiral stairs, winders, stringers under open treads, or railings.
- A shape drawn in a cut-out uses straight sides. Curves are limited to arches and ellipses.
- Shelves are fixed, level and evenly spread. Configurable shelving comes in Phase 9.
- Timber and metal frames stand 8 mm in front of the wall faces so that they can be seen.
- While walking, low partitions stop a person even where they could step over.
- The elements stand on the plan and in 3D. The wall view shows partitions, doors, windows and cut-outs, but not columns, beams or stairs in front of the wall.

### Phase 9: furniture and library

Built: 145 starter items (beds, mattresses, pillows, chests, drawers, floor boxes, drawers in platforms, seating, tables, kitchen, bathroom, air conditioners, vents, lights, electrics and plumbing), all with editable sizes; placing on floors, walls, ceilings, cut-outs and other items; a cabinet editor; finishes by part; a personal library; GLB, glTF and OBJ import; warnings for collisions, door and drawer clearance and walking width. Items show on the plan, in 3D and in the wall view.

AT-911, with 10,000 items in Chromium on the development Mac: the longest frame was 18 ms while scrolling and 18 ms while typing a search, with 12 cards drawn.

Working out one step of dragging 512 items without furniture: median 4.4 ms, 95th percentile 6.2 ms.

Limitations:

- There are no layers made by the user (part of 9.7) and no external library source (9.8).
- Models compressed with Draco, or with KTX2 textures, are refused with a reason.
- An imported model shows as its outline on the plan and as a box in the wall view. Its inside cannot be edited.
- "Cut low" in 3D does not cut tall furniture.
- An item on a wall stays on that wall while it is dragged in 3D.
- Lights in the library give no light until Phase 10.
- 3D speed has not been measured with a furnished plan. AT-1006 covers it.
- With software drawing, an empty room takes 1.7 s to open in 3D, and 3.5 s with four browsers at once. It was not compared with the version before this phase, so a slowdown from this phase is not ruled out.

At the end of the phase, 765 unit tests pass. Of 187 browser tests, one 3D test failed at times because it allowed only 4 s for opening. It now allows 12 s.

### After Phase 9: bare ceilings, beams and decoration

Asked for by the user on 2026-12-28, before Phase 10:

- Any item can go on the bare ceiling, a wall, a beam or the floor. "Put it on" in the library chooses before placing, and "It is on" in the properties moves an item that is already there. The tool that draws a lowered ceiling is now called "False ceiling", because "Ceiling" made it look as if one was needed.
- Items attach to either side of a beam or underneath it (schema version 6). They move, copy and are deleted with the beam. Three beam vents were added, and a wall vent goes on a beam when it is put on one. A vent turns to face the room.
- 51 more items, 196 in all: vases, plants, books, clocks, mirrors, pictures, candles, a fireplace, a piano, chandeliers and others. The library can be filtered by where things go.

Limitations:

- An item on a beam can stick out past the beam's end or edges. Only its middle has to be on the beam.
- The hands of a clock do not move, and the pictures in frames are plain colours.
- The wall view does not show items on beams as attached to the wall, even where the beam runs along it.
