# House Studio: Product Requirements

Status: **approved 2026-12-27**, extended 2026-12-28 with the user's additions for later phases.

## 1. Purpose

House Studio is a desktop-first, browser-based tool for planning a house accurately and then designing its interior. A user draws or traces a floor plan to exact dimensions, and every other view (3D, elevation, tile layout, quantities) is calculated from that same plan.

It is an engineering tool. A number on screen is either calculated from the project model or entered by the user, and the interface makes clear which.

## 2. Users

| User | Needs |
| --- | --- |
| Homeowner planning a build or renovation | Trace an existing plan, get real dimensions, test layouts, estimate cost |
| Interior designer | Precise elevations, materials, tile layouts, furniture, client-ready views |
| Architect or draughtsperson at concept stage | Fast, exact 2D input, predictable geometry, export |

The first release assumes one user working locally in one browser. Real-time collaboration is out of scope.

### What sets it apart

House Studio aims for the ease of Planner 5D, the realism of Homestyler and the precision of professional tools. The main difference is **unrestricted, exact customisation without having to drag anything**: if the user knows a size or position, typing it is always enough.

## 3. Principles

1. **One model.** All views derive from one structured project model. No view holds its own copy of the geometry.
2. **Exact by default.** Any dimension can be typed. Snapping helps, and typed values always win. Dragging is never the only way to do something.
3. **Nothing fake.** A feature that does not work yet is not shown. There are no dead buttons, sample results or invented prices.
4. **Refuse clearly.** An edit that would break the model is rejected with a reason. The app never silently alters the user's dimensions to make an edit fit.
5. **Local first.** The core works offline with no account or API key.
6. **Work is safe.** Changes autosave, save status is truthful, and storage failures are reported.

## 4. Requirements

The phase for each requirement is defined in [ROADMAP.md](ROADMAP.md).

### 4.1 Projects and persistence

| ID | Requirement | Phase |
| --- | --- | --- |
| PR-1 | Dashboard lists projects with name, last-modified time and a thumbnail drawn from the real plan | 0; thumbnail in 1 |
| PR-2 | Create, open, rename, duplicate and delete projects; delete asks for confirmation | 0 |
| PR-3 | Autosave to local storage with visible saved / saving / failed status | 0 |
| PR-4 | Open a sample project as an ordinary, editable copy | 1 |
| PR-5 | Export and re-import a complete project file, including images | 1 (decision D3) |
| PR-6 | Named versions: save, preview, restore | 2 |
| PR-7 | Export plans, elevations and schedules (PDF, PNG, CSV) | 13 |

### 4.2 2D plan

| ID | Requirement | Phase |
| --- | --- | --- |
| PL-1 | Pan, zoom at cursor, zoom to fit | 1 |
| PL-2 | Draw connected walls as a chain, with length and angle typed while drawing | 1 |
| PL-3 | Draw a rectangular room in one gesture | 1 |
| PL-4 | Select, move and delete walls, vertices and openings | 1 |
| PL-5 | Edit wall length exactly, by centreline or by clear face-to-face length | 1 |
| PL-6 | Edit wall thickness and height | 1 |
| PL-7 | Place doors and windows on a wall; edit width, height, sill, position and door swing | 1 |
| PL-8 | Detect rooms from closed boundaries and show name, net area and perimeter | 1 |
| PL-9 | Rename a room; its identity survives ordinary geometry edits | 1 |
| PL-10 | Grid, and snapping to vertices, walls, alignment and angle, each toggleable | 1 |
| PL-11 | Live dimension labels for walls and openings | 1 |
| PL-12 | Undo and redo every model change; a drag is one step | 1 |
| PL-13 | Import a floor-plan image, calibrate it from a known distance, adjust opacity, lock, hide | 1 |
| PL-14 | Multiple floors, with the floor below shown as a ghost | 2 |

### 4.3 Measurement-based editing

| ID | Requirement | Phase |
| --- | --- | --- |
| ME-1 | Enter and show lengths in mm, cm, m, inches, and feet and inches | 3 |
| ME-2 | Create a room from typed length, width and ceiling height, with no drawing; it appears in 2D at once, and in 3D from Phase 4 | 3 |
| ME-3 | Create an irregular room from a list of wall lengths and angles, showing any closing gap | 3 |
| ME-4 | Every element can be created, sized and positioned by typing: X, Y, Z, rotation and elevation where they apply | 3, then each phase for its own elements |
| ME-5 | Enter a position relative to a wall, corner, room centre or another object | 3 |
| ME-6 | Edit dimension lines directly on the plan, and on elevations | 3; elevations in 5 |
| ME-7 | Measure and set exact spacing, alignment and clearance between elements | 3; furniture in 9 |

### 4.4 Selection and direct editing

These apply to the plan from Phase 3, to 3D from Phase 4 and to elevations from Phase 5, and to each new kind of element in the phase that adds it.

| ID | Requirement | Phase |
| --- | --- | --- |
| SE-1 | Click selects. Shift-click adds or removes. Double-click opens detailed editing and never deletes. Escape leaves the mode, then clears the selection | 3 |
| SE-2 | Drag over empty space or a room floor for a selection box; Ctrl/Cmd+A selects everything the filters allow | 3 |
| SE-3 | Cycle through overlapping items; filter selection by category | 3 |
| SE-4 | Highlights are clear and do not cover materials; selection is the same in every view | 3, 4, 5 |
| SE-5 | Move, rotate, duplicate and delete several items together, with one shared box and handles | 3 |
| SE-6 | Align left, right, centre, top or bottom; distribute with equal gaps | 3 |
| SE-7 | Group and ungroup, keeping relative positions; lock and unlock; layers | 3; layers in 9 |
| SE-8 | Edit shared properties, materials and colours without overwriting other individual values | 3; finishes in 7 |
| SE-9 | Delete by Delete or Backspace, right-click, toolbar button, or dropping on a visible bin | 3 |
| SE-10 | Duplicate with Ctrl/Cmd+D or Alt-drag; copy and paste, including into other rooms and floors | 3 |
| SE-11 | Deletion shows what was removed, with Undo. Confirmation only for a whole room, a wall that bounds a room or carries openings, a floor, or more than 10 items | 3 |
| SE-12 | Right-click menu and a small toolbar show the actions that apply; common ones first | 3 |
| SE-13 | Move by arrow keys: one grid step, 1 mm with Alt, ten steps with Shift | 3 |
| SE-14 | Shortcuts shown beside their actions and in a searchable list | 3 |
| SE-15 | Hold a key to suspend snapping; adjustable snap distance and alignment guides | 3 |
| SE-16 | Show and hide architecture, furniture, lighting, electrical and plumbing | 3 for what exists, then as each arrives |

### 4.5 3D and elevations

| ID | Requirement | Phase |
| --- | --- | --- |
| VW-1 | 3D view derived from the model, with walls, openings, floors and ceilings | 4 |
| VW-2 | Split view: selection and edits stay in sync between 2D and 3D | 4 |
| VW-3 | First-person walkthrough with wall collision and door openings | 4 basic, 10 full |
| VW-4 | Select a wall in 3D and choose Edit Wall: the camera turns to face it and its straight-on elevation opens | 5 |
| VW-5 | Edit openings and wall-mounted objects in elevation using exact wall-local coordinates | 5; objects as they arrive |
| VW-6 | Select and edit walls, floors, ceilings, openings and objects directly in 3D | 4, then as each arrives |
| VW-7 | Return from elevation to the same 3D position with changes shown | 5 |

### 4.6 Architectural elements

| ID | Requirement | Phase |
| --- | --- | --- |
| AR-1 | Solid, partial-height, timber, metal and glass partitions; height and thickness set per wall | 6 |
| AR-2 | Cut-outs of any size in walls and partitions: rectangle, arch, ellipse or polygon; through, or as a niche | 6 |
| AR-3 | Put windows, glass panels and shelves into cut-outs | 6; configurable shelving in 9 |
| AR-4 | Hinged, double, French, sliding, folding, pivot and pocket doors, with opening direction | 6 |
| AR-5 | Configurable windows, frames, glass thickness, tint and transparency | 6 |
| AR-6 | Handles, hinges, locks, grilles and shutters | 6 |
| AR-7 | Raise or lower parts of a floor: platforms, split levels, sunken seating | 6 |
| AR-8 | Steps and stairs with equal risers, including between floors | 6 |
| AR-9 | False ceilings, beams and columns | 6 |

### 4.7 Colours, materials and tiles

| ID | Requirement | Phase |
| --- | --- | --- |
| SF-1 | Assign materials and colours to individual wall faces, floors, ceilings and every other surface or object part, or to all matching surfaces | 7 |
| SF-3 | Quantities (area, tile count, waste, skirting) calculated from geometry | 7; tiles in 8 |
| SF-4 | Colour picker with HEX and RGB, recent colours, saved colours and project palettes | 7 |
| SF-5 | Take colours from an uploaded image | 7 |
| SF-6 | Searchable named colour libraries; Pantone only with a licensed library installed | 7 |
| SF-7 | Wood, veneer, laminate, marble, stone, concrete, plaster, wallpaper, fabric, leather, glass and metal, in a library with no fixed limit | 7 |
| SF-8 | Upload textures; set real size, rotation, grain direction, roughness, gloss, reflectivity, transparency, bump and normal maps | 7 |
| SF-2 | Parametric tile layouts for floors and walls: size, joint width and colour, pattern, rotation, origin, with real cut pieces | 8 |
| TL-1 | Start from a centred tile, a centred joint, any edge, a chosen wall or a typed point | 8 |
| TL-2 | Straight, running bond, herringbone, chevron, diagonal, basket weave, mixed-size and custom arrangements | 8 |
| TL-3 | Borders and skirting | 8 |
| TL-4 | Show edge cuts, highlight narrow slivers, estimate tiles to buy and waste | 8 |

### 4.8 Furniture, storage and the asset library

| ID | Requirement | Phase |
| --- | --- | --- |
| FU-1 | Place, move and rotate furniture, with collision and clearance warnings | 9 |
| FU-2 | Create parametric furniture; top, front, side and perspective views come from one definition | 9 |
| FU-3 | Generate cabinets, wardrobes, drawers and shelving from dimensions, including built-in units | 9 |
| FU-4 | Add, remove and resize drawers, shelves, dividers and organisers | 9 |
| FU-5 | Choose doors, shutters, handles, knobs, locks and opening method | 9 |
| FU-6 | Edit body, doors, handles and countertop separately | 9 |
| FU-7 | Warn when a door or drawer cannot open fully, and when a walking route is too narrow | 9 |
| AS-1 | One library interface for built-in, personal and external sources | 7 for materials, 9 for objects |
| AS-2 | Import GLB, GLTF and OBJ, with unit, direction and scale checks and an automatic plan symbol | 9 |
| AS-3 | Save customised objects and materials to a personal library | 7, 9 |
| AS-4 | Place from the library by dragging, or by clicking and typing size and position | 9 |

### 4.9 Light and Virtual Mode

| ID | Requirement | Phase |
| --- | --- | --- |
| LT-1 | Place light fixtures; daylight from site orientation, date and time | 10 |
| LT-2 | Day, evening and night; switch lights on and off | 10 |
| EX-1 | Give each window, or balcony side, its own exterior photograph or panorama, seen with parallax from inside | 10 |
| VM-1 | Three separate modes: 2D Plan, 3D Editor and Virtual Mode | 4, completed in 10 |
| VM-2 | Adjustable eye height; realistic glass, reflections, textures and shadows | 10 |
| VM-3 | Open doors and drawers while walking | 10 |
| VM-4 | Screenshots and saved viewpoints | 10 |
| VM-5 | Separate high-quality still images | 10 |

### 4.10 Notes, products and comparison

| ID | Requirement | Phase |
| --- | --- | --- |
| NB-1 | Collapsible notebook; notes and references attach to a project, room, wall or object | 11 |
| CT-1 | Product catalogue with user-entered or imported price, source link and date | 11 |
| CT-2 | Cost estimate combining quantities and prices, with every line traceable to its inputs | 11 |
| CP-1 | Duplicate a room | 3 |
| CP-2 | Keep alternative designs and compare them side by side, or before and after with a slider | 11 |

### 4.11 AI

| ID | Requirement | Phase |
| --- | --- | --- |
| AI-1 | Reconstruct furniture from user-supplied images as an editable parametric model where the type is recognised | 12 |
| AI-2 | Otherwise generate a textured 3D model of furniture, doors, handles or other objects from one or more images | 12 |
| AI-3 | Enter known dimensions; preview, then correct geometry, scale and materials | 12 |
| AI-4 | Create the plan symbol, place the object and save it to the personal library | 12 |
| AI-5 | Interchangeable providers, cost shown before each request, and a spending limit | 12 |

## 5. Known limits on what can be promised

- **Single-image reconstruction is an interpretation.** One photograph does not show an object's back or its absolute size. The user must supply at least one real dimension, parts that were not visible are marked as inferred, and the result is editable. Consistent views are guaranteed because all four render from the same parametric definition, not because the original has been recovered.
- **Generated meshes are less editable than parametric furniture.** They can be scaled, corrected, recoloured by part and placed. Their drawers and shelves cannot be reconfigured unless the object was rebuilt as a parametric type.
- **Pantone colours need a licence.** The data is proprietary, so the app ships without it and accepts a licensed library. Colours on screen are approximations.
- **Browser rendering has limits.** Virtual Mode aims for convincing real-time results. Accurate light bounces and reflections come from separate still images.
- **Relative positions are an input method.** "600 mm from this wall" places the item there. It does not keep it there if the wall later moves, unless the item is mounted on that wall.
- **Pinterest images are supplied by the user** as a file or paste. The app does not scrape Pinterest.
- **It must work without an API key.** Without an AI provider, the user can still build from the image manually: choose a furniture type and fit its parameters over the photograph. Automatic reconstruction appears only when a provider is configured.
- **Prices are never invented.** They are entered by the user or supplied by a real provider, and carry a source and date.
- **Not a compliance or structural tool.** The app makes no claim about building codes or load-bearing capacity.

## 6. Interface

Workspace regions: top project toolbar, left tool palette, central canvas, right properties inspector, bottom view controls, collapsible notebook. A region or view mode appears in the phase that makes it work. Phase 1 therefore ships with the 2D mode only, and without the 3D, split and elevation switches or the notebook.

Palette: Clean neutral, chosen on 2026-12-28 in place of the brief's charcoal, ivory, olive and gold. White and grey surfaces with near-black actions, in light and dark modes. Blue marks selection and the active tool only, so it keeps its meaning. Dimensions use tabular figures. Text contrast meets WCAG 2.2 AA in both modes, and colour is never the only signal.

Every control outside the canvas works from the keyboard. On the canvas, any selected entity can be edited fully through the inspector.

The layout is designed for 1280 × 720 and larger, and stays usable down to 720 × 600. Smaller windows show a notice.

## 7. Quality targets

These are targets to be measured, not current results.

| Area | Target |
| --- | --- |
| Dimensional accuracy | Stored length within 0.01 mm of the typed value |
| Drag responsiveness | 95th-percentile frame under 16.7 ms with 300 walls and 100 openings |
| Command commit | Under 50 ms on the same project, including room detection |
| Autosave | Written within 1 s of the last change |
| Browsers | Current Chrome, Edge, Safari and Firefox; automated tests cover Chromium and WebKit |

These are targets for later phases:

| Area | Target | Phase |
| --- | --- | --- |
| Large selections | 500 selected items move with a 95th-percentile frame under 16.7 ms, and commit in under 100 ms | 3 |
| 3D editor | 60 frames per second on the 312-wall test plan | 4 |
| Virtual Mode | At least 30 frames per second on a furnished three-bedroom sample | 10 |

## 8. Out of scope

Collaboration, user accounts, mobile editing, structural or energy analysis, BIM authoring (IFC/Revit), curved walls and sloped roofs. Curved walls and roofs can be reconsidered after Phase 6; see the architecture notes for what they would affect.

## 9. Decisions

Approved on 2026-12-27.

| ID | Question | Decision |
| --- | --- | --- |
| D1 | What does a typed wall length mean? | Clear face-to-face length for walls that bound a room, with centreline also available. Walls drawn one at a time use centreline until the room closes. |
| D2 | Feet and inches in Phase 1? | No. mm, cm and m only. Storage is millimetres either way. Replaced by D5. |
| D3 | Project backup files in Phase 1? | Yes. Browsers can evict local data, so a user needs a way to keep a copy. |
| D4 | What if an edit would push a door outside its wall? | Refuse it, and name the door that blocks it. |

Added on 2026-12-28, from the user's additions. D5 is the user's requirement. The others are design choices made to carry the additions out, and can be changed before their phase starts.

| ID | Question | Decision |
| --- | --- | --- |
| D5 | Which units? | mm, cm, m, inches, and feet and inches, in every length field. Storage stays in millimetres. |
| D6 | What comes first? | Numeric editing and selection, before 3D. Every later view reuses them. |
| D7 | Do relative positions stay linked? | No. They set a position once. Mounting an item on a wall or object links it. |
| D8 | What does dragging inside a room do with the Select tool? | It draws a selection box. Clicking selects the room. Dragging left to right selects what is fully inside, and right to left selects what it touches. |
| D9 | What does deleting a room delete? | Its walls and their openings, except walls shared with another room, and later its contents. Always confirmed with a list. |
| D10 | Can Virtual Mode edit the design? | No. It opens doors, switches lights and saves viewpoints. |
| D11 | How are alternatives stored? | As versions, extended with side-by-side comparison. There is no second copy system. |
| D12 | How are generated objects stored? | As parametric furniture when the type is recognised, otherwise as an approximate mesh, labelled as such. |
