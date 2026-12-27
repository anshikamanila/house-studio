# House Studio: Product Requirements

Status: **approved 2026-12-27**.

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

## 3. Principles

1. **One model.** All views derive from one structured project model. No view holds its own copy of the geometry.
2. **Exact by default.** Any dimension can be typed. Snapping helps, and typed values always win.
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
| PR-7 | Export plans, elevations and schedules (PDF, PNG, CSV) | 10 |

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

### 4.3 3D and elevations

| ID | Requirement | Phase |
| --- | --- | --- |
| VW-1 | 3D view derived from the model, with walls, openings, floors and ceilings | 3 |
| VW-2 | Split view: selection and edits stay in sync between 2D and 3D | 3 |
| VW-3 | First-person walkthrough with wall collision and door openings | 3 |
| VW-4 | Click a 3D wall to open its orthographic elevation | 4 |
| VW-5 | Edit openings and wall-mounted objects in elevation using exact wall-local coordinates | 4 |

### 4.4 Surfaces, furniture and light

| ID | Requirement | Phase |
| --- | --- | --- |
| SF-1 | Assign materials and colours to individual wall faces, floors and ceilings | 5 |
| SF-2 | Parametric tile layouts: size, joint, pattern, rotation, origin, with real cut pieces | 5 |
| SF-3 | Quantities (area, tile count, waste, skirting) calculated from geometry | 5 |
| FU-1 | Place, move and rotate furniture, with collision and clearance warnings | 6 |
| FU-2 | Create parametric furniture; top, front, side and perspective views come from one definition | 6 |
| LT-1 | Place light fixtures; daylight from site orientation, date and time | 7 |
| EX-1 | Give each window its own exterior photograph, seen with parallax from inside | 7 |

### 4.5 Notes, products and AI

| ID | Requirement | Phase |
| --- | --- | --- |
| NB-1 | Collapsible notebook; notes and references attach to a project, room, wall or object | 8 |
| CT-1 | Product catalogue with user-entered or imported price, source link and date | 8 |
| CT-2 | Cost estimate combining quantities and prices, with every line traceable to its inputs | 8 |
| AI-1 | Reconstruct furniture from one user-supplied image as an editable parametric model | 9 |

## 5. Known limits on what can be promised

- **Single-image reconstruction is an interpretation.** One photograph does not show an object's back or its absolute size. The user must supply at least one real dimension, parts that were not visible are marked as inferred, and the result is editable. Consistent views are guaranteed because all four render from the same parametric definition, not because the original has been recovered.
- **Pinterest images are supplied by the user** as a file or paste. The app does not scrape Pinterest.
- **It must work without an API key.** Without an AI provider, the user can still build from the image manually: choose a furniture type and fit its parameters over the photograph. Automatic reconstruction appears only when a provider is configured.
- **Prices are never invented.** They are entered by the user or supplied by a real provider, and carry a source and date.
- **Not a compliance or structural tool.** The app makes no claim about building codes or load-bearing capacity.

## 6. Interface

Workspace regions: top project toolbar, left tool palette, central canvas, right properties inspector, bottom view controls, collapsible notebook. A region or view mode appears in the phase that makes it work. Phase 1 therefore ships with the 2D mode only, and without the 3D, split and elevation switches or the notebook.

Palette: charcoal, warm ivory, muted olive, champagne gold, with light and dark modes. The frame (top bar, tools, dashboard side) is charcoal in both modes, panels are ivory, and the drawing sheet is the lightest surface in light mode. Gold marks selection and the active tool only, so it keeps its meaning. Dimensions use tabular figures. Text contrast meets WCAG 2.2 AA in both modes, and colour is never the only signal.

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

## 8. Out of scope

Collaboration, user accounts, mobile editing, structural or energy analysis, BIM authoring (IFC/Revit), curved walls and sloped roofs. Curved walls and roofs can be reconsidered after Phase 5; see the architecture notes for what they would affect.

## 9. Decisions

Approved on 2026-12-27.

| ID | Question | Decision |
| --- | --- | --- |
| D1 | What does a typed wall length mean? | Clear face-to-face length for walls that bound a room, with centreline also available. Walls drawn one at a time use centreline until the room closes. |
| D2 | Feet and inches in Phase 1? | No. mm, cm and m only. Storage is millimetres either way. |
| D3 | Project backup files in Phase 1? | Yes. Browsers can evict local data, so a user needs a way to keep a copy. |
| D4 | What if an edit would push a door outside its wall? | Refuse it, and name the door that blocks it. |
