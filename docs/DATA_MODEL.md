# House Studio: Data Model and Geometry Rules

Status: **approved 2026-12-27**, section 9 extended 2026-12-28. Types are shown as a specification. The schema in `packages/model/src/schema.ts` matches it.

## 1. Units, axes and precision

| Topic | Rule |
| --- | --- |
| Length | Millimetres, stored as numbers. Display units never reach the model |
| Angle | Radians in geometry code, degrees in the interface; anticlockwise from +X |
| Plan axes | +X right, +Y up on the page |
| Height | +Z up, measured from the project datum |
| Three.js mapping | plan (x, y, z) becomes scene (x, z, −y), in metres |
| Stored precision | Coordinates and dimensions are rounded to 0.001 mm. Scale factors and rotations are not rounded |
| Extent | Coordinates stay within ±500 m |

Whole-millimetre storage was rejected. A 3000 mm wall at 30° ends at (2598.076, 1500), and rounding to whole millimetres would make its length wrong by up to about 0.7 mm.

Tolerances live in one module and no other code may define its own:

| Name | Value | Use |
| --- | --- | --- |
| `STORE_STEP` | 0.001 mm | Storage rounding |
| `EPS_LENGTH` | 0.01 mm | Treating lengths or points as equal |
| `MERGE_DISTANCE` | 1 mm | Joining a new endpoint to an existing vertex or wall |
| `MIN_WALL_LENGTH` | 10 mm | Shortest wall |
| `MIN_WALL_ANGLE` | 5° | Smallest angle between two walls at a vertex |

## 2. Entities

```ts
interface Project {
  schemaVersion: number;
  id: ProjectId;
  name: string;
  createdAt: string;              // ISO 8601
  settings: {
    displayUnit: 'mm' | 'cm' | 'm' | 'in' | 'ft-in';
    defaultWallThickness: number;
    defaultWallHeight: number;
    gridSpacing: number;
  };
  floorOrder: FloorId[];          // lowest first
  floors: Record<FloorId, Floor>;
  assets: Record<AssetId, AssetMeta>;   // image data is stored separately
  materials: Record<MaterialId, Material>; // every material the project uses, copied in
}

interface Floor {
  id: FloorId;
  name: string;
  elevation: number;              // finished floor level above datum
  vertices: Record<VertexId, Vertex>;
  walls: Record<WallId, Wall>;
  openings: Record<OpeningId, Opening>;
  rooms: Record<RoomId, RoomRecord>;
  groups: Record<GroupId, Group>;
  underlay: Underlay | null;
}

interface Vertex { id: VertexId; x: number; y: number }

interface Wall {
  id: WallId;
  startId: VertexId;
  endId: VertexId;
  thickness: number;              // centred on the start-end line
  height: number;
  locked: boolean;
}

interface OpeningBase {
  id: OpeningId;
  wallId: WallId;                 // host wall
  offset: number;                 // wall start to near edge, along the centreline
  width: number;
  height: number;
  sill: number;                   // above floor level; 0 for a door by default
  locked: boolean;
}
interface Door extends OpeningBase {
  kind: 'door';
  hinge: 'start' | 'end';
  swingSide: 'left' | 'right';
}
interface Window extends OpeningBase { kind: 'window' }
type Opening = Door | Window;

interface RoomRecord {
  id: RoomId;
  name: string;
  boundary: WallId[];             // walls at the last match
  anchor: { x: number; y: number }; // interior point at the last match
}

interface Group {                 // a flat list; positions stay with the members
  id: GroupId;
  name: string;
  members: (WallId | OpeningId)[];
}

interface Underlay {
  assetId: AssetId;
  origin: { x: number; y: number }; // plan position of the image's top-left pixel
  mmPerPixel: number;
  rotation: number;
  calibrated: boolean;
  opacity: number;
  visible: boolean;
  locked: boolean;
}

interface AssetMeta {
  id: AssetId; fileName: string; mimeType: string;
  pixelWidth: number; pixelHeight: number; byteSize: number;
}
```

IDs are a type prefix plus a random UUID, such as `wall_3f2a…`. They are never reused or derived from position. The ID generator is passed in, so tests are repeatable.

Room area, perimeter and polygons are not stored. They are calculated.

The save revision and last-changed time belong to the stored record, not the project. Only commands change a project, and saving is not a command.

## 3. Invariants

Checked after every command and on every load.

1. Every reference points to an existing entity on the same floor.
2. Every vertex is used by at least one wall.
3. A wall has two different vertices and is at least `MIN_WALL_LENGTH` long.
4. No two walls join the same pair of vertices.
5. Walls meet only at shared vertices. They never cross or overlap.
6. Two walls at a vertex are at least `MIN_WALL_ANGLE` apart.
7. An opening fits within the usable length of its host wall, meaning the part covered by **both** faces after corner joins.
8. Openings on one wall do not overlap.
9. An opening's sill is at least 0, and its sill plus height does not exceed the wall height.
10. Thickness, height and width are positive, and all numbers are finite.
11. `floorOrder` lists every floor once, from lowest to highest level. No two floors share a level.
12. Every member of a group is a wall or opening on the same floor, and no item is in two groups.
13. Every finish refers to a material in the project.
14. Tiled strips on one side of a wall do not overlap.

Rules 15 to 20 cover architectural elements and are marked in `invariants.ts`. Phase 9 added:

21. An item's host exists and has room for it, and no item stands on itself. The middle of an item on a beam lies within the beam's length.
22. The fixed sizes inside a cabinet fit, and leave nothing over when every size is fixed.
23. Every imported model that an item uses is in the project.

A command that would break an invariant fails and changes nothing. A stored file that breaks one opens as "corrupt" with the reason and can still be downloaded.

## 4. Walls

### Reference line and lengths

Vertices lie on the wall **centreline**. The left side is on the left when looking from start to end. Each wall reports three lengths:

- **Centreline**: distance between vertices.
- **Left face** and **right face**: length of each face after corner joins.

The inspector calls a face length "clear length" when that face bounds a room. The interface always labels which length it is showing.

Default meaning of a typed length (decision D1):

- Rectangle tool and inspector: clear length, where the wall bounds a room.
- Chained wall tool: centreline, because the corners that define a clear length do not exist yet. The input label says so.

### Changing a length

The user picks which end stays fixed; the start is the default. The far end moves along the wall's direction, and connected geometry follows:

1. Begin with the moving vertex.
2. From each moved vertex, follow walls that are **not** parallel to the movement. Their other ends move too.
3. Walls parallel to the movement stretch or shorten, which stops the spread.

A rectangle therefore stays a rectangle: lengthening the bottom moves the whole right side and stretches the top. Where a partition divides a wall, lengthening one part moves the partition and shortens the other part; the overall size stays the same.

If the spread reaches the fixed end, as in a triangle, only the single vertex moves and neighbouring walls change angle. The interface says so before applying. In that case only the centreline length can be edited, because the face length depends on the changing corner angle.

Openings keep their distance from the end of their wall that did not move.

### Joins

At each vertex, walls are sorted by angle and adjacent faces are extended until they meet. The same function produces wall outlines and room polygons, so they always share edges.

- A free end is cut square at the vertex.
- Collinear walls of different thickness meet with a step.
- Where a corner point would be further than four times the thicker wall's thickness from the vertex, the join is cut flat.

### Connecting, splitting and deleting

- A wall drawn onto another wall's middle splits it. The part containing the original start keeps the ID, and the other part gets a new one. Openings move to the part that contains them and keep their IDs.
- A split that would cut through an opening is refused, naming the opening.
- Drawing across a wall splits both. Drawing along an existing wall adds only the missing parts, so a new room can share a wall.
- A **move** that would make walls cross is refused. Dropping a vertex on another vertex merges them; dropping one on a wall joins it there.
- Deleting a wall deletes its openings and any vertex left unused. Remaining collinear pieces are not joined automatically; a Join command does that when the thicknesses and heights match.

### Copying a floor

A new floor can start empty, with everything from another floor, or with its outer walls only. An outer wall has a room on exactly one side. The pieces left where partitions met an outer wall are joined again. Copies get new IDs, so floors are independent afterwards. A plan image is never copied.

## 5. Openings and wall coordinates

Anything on a wall uses wall-local coordinates:

- **u**: along the centreline from the start vertex.
- **v**: up from the floor level.
- **n**: out from the centreline, positive on the left.

An opening covers `u` from `offset` to `offset + width`, and `v` from `sill` to `sill + height`, through the full thickness. Moving or rotating a wall moves its openings without changing their data. Wall-mounted objects will use the same coordinates plus a side.

While dragging, an opening is held within its valid range. A typed value outside the range is refused, and the allowed range is shown.

## 6. Rooms

### Detection

1. Treat walls as a graph and trace every enclosed face.
2. Discard the outer face of each connected group of walls.
3. Where one group lies inside another's face, subtract it as a hole.
4. Offset each boundary by half of each wall's thickness, using the join function, to get the **net polygon**.

Walls that end inside a room do not divide it, but their footprint is subtracted from net area. A boundary too narrow to leave a net area is reported as a warning, not as a room.

Reported values: **net area** and **net perimeter** (inside wall faces, ignoring doors), and **centreline area**, all labelled. Net perimeter includes the faces of holes and freestanding walls.

### Identity

Boundaries are derived, but a name and later a floor finish belong to the user. A `RoomRecord` carries them, and is matched again after each command:

1. Score each detected room against each record by shared boundary walls, counting both parts of a split wall as the original. A pair counts only if the room contains the record's anchor or shares at least half of the record's walls.
2. Assign best scores first. Ties go to the room containing the record's anchor, then to the larger area, then to the record whose room was larger before, then to the lower ID.
3. An unmatched detected room gets a new record with a default name such as "Room 3".
4. An unmatched record is kept but inactive if the user named it. If the boundary closes again, the name returns. A record that still has its default name is removed.

| Case | Result |
| --- | --- |
| Wall moved or resized | Same room |
| Room split by a partition | The part containing the anchor keeps the identity when scores tie; the other is new |
| Two rooms merged | The better match keeps its identity; the other becomes inactive |
| Boundary opened, then closed | Name returns |
| Undo | Exactly the previous state, because identity is part of the change |

Open-plan areas with no wall between them are one room. Virtual room dividers are not in Phase 1.

## 7. Image calibration

The user picks two points on the image and enters the real distance:

`mmPerPixel = real distance / pixel distance`

The first point stays in place on the plan, and the image scales around it. Points closer than 20 pixels are refused as too imprecise. Existing walls do not change when an image is recalibrated. Until calibration, the image is marked "Not to scale".

Accepted files: PNG, JPEG and WebP, up to 25 MB and 50 megapixels. PDF is not supported in Phase 1; the user can export a page as an image.

## 8. Storage

IndexedDB database `house-studio`:

| Store | Key | Contents |
| --- | --- | --- |
| `projects` | project ID | Project document and its revision |
| `summaries` | project ID | Name, dates, thumbnail; lets the dashboard load quickly |
| `assets` | project ID and asset ID | Image bytes and type |
| `versions` | project ID and version ID | Name, date and a whole project document. Added in database version 2 (Phase 2) |

A project and its summary are written in one transaction. Preferences such as the theme are kept in `localStorage`, because they must be known before the first paint. Duplicating a project creates a new project ID and copies its images under it. IDs inside the project stay the same, since they only need to be unique within it.

Duplicating a project does not copy its versions. Restoring a version replaces everything except the project's ID, creation date and name.

The `.housestudio` backup file is a single JSON document containing the project, its versions, and the images either uses as base64, checked fully before import. File version 2 added versions; version 1 files still import. An import always creates a new project.

## 9. Planned additions

Everything above, and the parts below marked as built, describe the code today. The rest is the agreed design for later phases. Each phase adds its part with a schema version, a migration and a migration test, and then moves the text into the sections above. Field names may change when a phase starts; the rules may not change without updating this file.

### 9.1 Rules for every new element

1. **Parametric first.** Walls, openings, floor regions, stairs, ceilings, cabinets and tile layouts are stored as the values the user can edit. Meshes, cut tiles, panel sizes and dimension lines are calculated from them and never stored. The only stored meshes are imported or generated models (9.7).
2. **One transform.** Every placed item uses the placement in 9.3. No view keeps its own position.
3. **Numbers are enough.** Every stored value has a numeric input. Handles and dragging issue the same commands as typing.
4. **Refuse, do not adjust.** Invariants apply to the new elements as they do to walls.
5. **References use IDs.** If the target is deleted, the command either deletes the dependent item in the same step or refuses. It never leaves a broken reference.

### 9.2 Units (built in Phase 3)

`displayUnit` gains `in` and `ft-in`. Storage stays in millimetres: 1 in = 25.4 mm and 1 ft = 304.8 mm exactly. Any length field accepts any unit whatever the display unit is: `4.2 m`, `420cm`, `14 ft`, `14' 6 1/2"`, `174.5 in`. A number without a unit uses the display unit, and in `ft-in` a bare number means feet. Inches are shown to the nearest 1/16. When that is not exact the value is marked `≈`, and leaving the field untouched never changes the stored length. Areas show m² or ft² to match.

### 9.3 Placement (Phases 4 to 9)

As built in Phase 9, `placeSchema` in `schema.ts` is the exact form. Positions are of the item's middle. The names below are from the plan: `u` became `along`, `v` and `elevation` became `height`, and `object` became `item`.

```ts
type Placement =
  | { on: 'floor';   x; y; elevation; rotation }          // elevation above the finished floor at that point
  | { on: 'wall';    wallId; side: 'left' | 'right'; u; v; gap; rotation }  // section 5 coordinates
  | { on: 'ceiling'; x; y; drop; rotation }              // the bare ceiling, or a false ceiling below it
  | { on: 'beam'; beamId; side: 'left' | 'right' | 'under'; along; height }  // schema version 6
  | { on: 'opening'; openingId; u; v; n; rotation }       // shelf in a niche, panel in a cut-out
  | { on: 'object';  objectId; slot; x; y; z; rotation }  // lamp on a table
```

- On a side of a beam, `height` is from the beam's lower edge up to the item's lower edge. Underneath, it is from there down to the item's top. `along` is from the beam's start to the item's middle.
- An item is on a beam, wall or ceiling because of its placement, not its kind. Any item can be put on any of them.
- The interface shows X, Y and Z for all of them. For items on a wall it also shows distance along the wall and height.
- Items on a wall, opening or object move with their host, and their stored values do not change.
- Positioning **relative to** a wall, corner, room centre or another object is a way of entering a position. The result is stored as an absolute position on the host. It is not a lasting constraint, because constraints between free objects need a solver and can conflict. To keep an item attached to something, host it there.
- An item over a raised or sunken floor region takes its elevation from that region's surface.

### 9.4 Groups and locks (built in Phase 3), layers (not built)

```ts
interface Layer { id; name; visible: boolean; locked: boolean }
```

- An item is in one group at most, and groups are not nested. Grouping an item that is already in a group takes it out of the old one. This replaces the nested design planned earlier, which no requirement asks for.
- A group left with fewer than two members is removed. If a wall in a group is divided, both pieces stay in it.
- A group stores no transform. Moving it moves its members in one command, so relative positions are exact.
- Walls and openings have `locked`; objects will too. A command that would change a locked item, **including indirectly**, is refused and names it. A wall counts as changed if an end, its thickness or its height changes. An opening is locked to its place on its wall, so it may move with the wall. Restoring a version ignores locks.
- Built-in categories (architecture, furniture, lighting, electrical, plumbing, annotations) come from the entity type. User layers are for objects. Hiding affects display and selection, never quantities or cost.

### 9.5 Architectural elements (Phase 6, schema version 4)

**Walls and partitions.** A partition is a wall, so joins, rooms and openings keep working.

```ts
interface Wall { …; construction: 'solid' | 'timber' | 'metal' | 'glass'; dividesRooms: boolean;
                 frame: { post; rail; spacing; colour } | null; glass: GlassSpec | null }
interface GlassSpec { thickness: number; tint: Hex; transparency: number }   // 0 to 1
```

- Timber and metal walls have a frame. A glass wall has glass and may have a frame. A solid wall has neither.
- A wall with `dividesRooms: false` is left out when rooms are found. Its footprint is subtracted from the net area of the room it stands in. The walls it meets run past it, and it stops at their faces.
- A glass wall takes no finishes and holds no niches or pocket doors.

**Openings.** Each kind has its own `spec`. `offset`, `width`, `height` and `sill` stay shared.

```ts
door:   { type: 'hinged' | 'double' | 'french' | 'sliding' | 'folding' | 'pivot' | 'pocket'; handle; hinges; lock }
window: { frame; across; up; glass: GlassSpec; grille: { pattern; spacing } | null; shutter: { type; open } | null }
cutout: { shape; niche: { side; depth } | null; glass: GlassSpec | null; frame; shelves: { count; thickness } | null }
shape:  { type: 'rectangle' | 'arch' | 'ellipse' } | { type: 'polygon'; points }
```

- Polygon points are fractions of the width and height, from the lower corner nearest the wall's start. The shape therefore always fits its box and keeps its form when resized.
- An arch is a half ellipse as wide as the opening. Its rise is half the width, or the whole height if that is less.
- `hinge` is the end a leaf turns on, slides towards or folds towards. `swingSide` is the side it opens to.
- When a wall is turned round, hinge, side, niche side and polygon are all mirrored, so nothing moves on the plan.
- Clear width is what is left between the frames when every leaf is fully open. Plan, 3D and the panel all read `doorLeaves`.

**Elements.** Everything that stands apart from walls is in `Floor.elements`, one table with one union. Selecting, moving, copying, grouping, locking and deleting are written once.

```ts
type Element = { id; name; locked } & (
  | { kind: 'platform'; outline: Outline; height; steps: { side; risers; going; width } | null; finish }
  | { kind: 'ceiling';  outline: Outline; drop; thickness; finish }
  | { kind: 'column'; at; rotation; section: { type: 'rectangle'; width; depth } | { type: 'round'; diameter }; base; height | null; materialId }
  | { kind: 'beam'; from; to; width; depth; top | null; materialId }
  | { kind: 'stair'; at; rotation; width; risers; going; rise; turn: 'none' | 'left' | 'right'; after; style; materialId })
type Outline = { kind: 'room'; roomId } | { kind: 'polygon'; points }
```

- A platform's `height` is relative to the floor level and negative if it is sunken. A null `finish` takes the room's.
- A polygon is something the user drew. It is not a stored copy of a room. An outline that names a room follows that room, and goes when the room's record goes.
- Riser height is never stored. It is the rise divided by the number of risers, so risers are equal and add up.
- A stair whose rise equals the distance to the floor above cuts a hole of its own footprint there. The hole is derived.
- A null column height or beam top means the ceiling.
- The underside of a false ceiling is `drop` below the ceiling, and its thickness goes upwards from there.
- Columns and platforms are subtracted from the room's floor finish. The app makes no structural claims.

**Added invariants**

15. A niche is shallower than its wall. (Openings never share a stretch of wall, so opposite niches cannot meet.)
16. A pocket door has clear wall beside it at least as long as its leaf, and a wall at least 80 thick.
17. Outlines are simple polygons. Platforms do not overlap each other, nor do false ceilings, and neither crosses a wall that divides rooms.
18. A false ceiling is no thicker than its drop and leaves some height beneath it.
19. Steps belong to a drawn platform and refer to one of its sides. A turning stair has at least one step before and after its landing.
20. Frame and glass match the wall's construction.

### 9.6 Finishes, materials and tiles

**Built (schema version 3).** `packages/model/src/schema.ts` is the exact definition.

- A `Finish` is either a material with a rotation, or a tiling: material, tile size, joint width and colour, pattern, rotation, origin rule, spare and box size.
- Each wall has a `left` and a `right` face. A face has a finish and a list of strips (`bands`), each with a start height, a height and a finish. A strip runs the whole width of the face.
- A room record has a floor finish, a ceiling finish and its own ceiling height, or null to use the floor's ceiling height.
- An opening has a `materialId` for its leaf or frame.
- A null finish means bare. Dividing or copying a wall keeps its finishes. Turning a room turns the grain with it.
- The origin is a rule. The 'point' origin is measured from the lower left of the surface.
- A picture used as a material is an ordinary project asset.

**Planned.** The design below also covers later parts: other surfaces, freely shaped zones, transparency, custom arrangements, borders and skirting.


```ts
type SurfaceRef =
  | { wall: WallId; side: 'left' | 'right' | 'top' | 'end'; zone?: ZoneId }
  | { room: RoomId } | { ceiling: RoomId } | { region: RegionId; part: 'top' | 'edge' }
  | { opening: OpeningId; part: 'reveal' | 'frame' | 'leaf' | 'glass' | 'hardware' }
  | { object: ObjectId; part: PartId };
interface Finish { materialId; scale; rotation; offset }
interface Material { id; name; category; colour; maps: { colour?, normal?, bump?, roughness? }; tileSize: { width; height };
                     roughness; metalness; reflectivity; opacity; transmission; bumpStrength; grain: 0 | 90 | null; source }
interface PaletteColour { id; name; value: string /* sRGB hex */; reference: { library; code } | null }
```

- Finishes attach to entity IDs, so they follow geometry edits. When a wall is split, both parts keep the finish. A floor or ceiling finish belongs to the room record and follows the identity rules in section 6.
- `tileSize` is the real size of the texture in millimetres. A material therefore has the same scale in every view.
- A wall face can have zones, which are rectangles or polygons in (u, v). Zones on one face do not overlap.
- Materials used in a project are copied into it. The project still opens if the library entry is changed or removed.

```ts
interface TileLayout { id; surface: SurfaceRef; tiles: TileSpec[];        // width, height, thickness, material
  joint: { width; colour }; pattern: PatternId; rotation;
  origin: { at: 'centre'; put: 'tile' | 'joint' } | { at: 'edge'; edge: 'left' | 'right' | 'top' | 'bottom' }
        | { at: 'wall'; wallId } | { at: 'point'; x; y };
  arrangement: Placement2D[] | null;                                      // custom arrangement only
  border: BorderSpec | null; skirting: SkirtingSpec | null; sliverLimit: number; spare: number }
```

The origin is stored as a rule, so a centred layout stays centred when the room changes. Tile positions, cuts, slivers and counts are calculated. A sliver is a cut piece narrower than `sliverLimit`, which starts at one third of the tile's shorter side.

### 9.7 Objects and the asset library (built in Phase 9, schema version 5)

As built, an object is an element of kind `item`: `{ place, size, spec, rests, finishes }`. `itemSpecSchema` in `schema.ts` is the exact form. Parts, plan symbols and 3D shapes are worked out by `buildItem` and never stored. An imported model is stored once in `project.models`, with its file in the assets. Version 4 files are upgraded with no models and a walking width of 600. The interfaces below are the original plan.

```ts
interface PlacedObject { id; name; definition: DefinitionRef; parameters; placement: Placement;
                         partFinishes; layerId; locked }
type Definition =
  | { kind: 'parametric'; type: 'cabinet' | 'wardrobe' | 'shelving' | 'table' | …; version; parameters }
  | { kind: 'mesh'; assetId; size: { width; depth; height }; parts: MeshPart[]; planOutline;
      origin: 'import' | 'generated' | 'provider'; approximate: boolean }
```

**Parametric storage furniture** is a tree, not a fixed model:

```ts
interface Cabinet { width; depth; height; board; back; plinth; countertop: CountertopSpec | null; interior: Section; fronts: FrontSpec }
type Section = { split: 'rows' | 'columns'; divider: number; children: { size: number | 'share'; section: Section }[] }
             | { fill: 'open' | 'shelves' | 'drawers' | 'rail' | 'organiser'; … }
```

- Fixed sizes are kept exactly, and `share` children divide what is left equally. If the fixed sizes do not fit, the edit is refused and says by how much.
- Body, doors, drawers, handles, locks and countertop are separate parts with their own finish and price. Moving parts state how they move (hinge line or slide, and limit), which Phase 10 uses to open them.
- **Mesh objects** can be resized, recoloured by part and placed. Their internal construction cannot be edited, and the interface says so. The plan symbol is the outline seen from above, calculated from the mesh once and stored as part of the definition.
- GLB is the stored mesh format. GLTF and OBJ are converted on import, and the user confirms the unit and up direction, because OBJ files state neither.

**Library.** Every item, whether built in, personal or from a provider, comes through one interface (see the architecture notes). Placing an item copies its definition into the project with a source reference, so projects work offline and never depend on a library.

### 9.8 Light, views and design comparison (Phases 10 and 11)

- `Light { type, placement, colourTemperature, lumens, on }`, and `Site { latitude, longitude, north }` in the project settings.
- `ExteriorView { host: OpeningId | { wall; side }, assetId, kind: 'photo' | 'panorama', heading, distance, eyeHeight }`. The wall form is for balconies with a railing or low wall. One view per host.
- `Viewpoint { id, name, floorId, position, direction, fieldOfView }`.
- How far a door or drawer is open during a walkthrough is session state, not project data.
- Design alternatives use the version store from Phase 2. Comparing never changes either design.
- `Price { amount, currency, per: 'item' | 'm2' | 'm' | 'box', source, date }` belongs to a material, tile or definition. Totals are calculated.

### 9.9 Storage changes

Schema version 2 (Phase 3) added `locked` to walls and openings and `groups` to floors. Version 1 files are upgraded when read, with nothing locked and no groups.

Schema version 3 added materials, finishes, wall faces, ceiling heights and opening materials. Older files are upgraded with every surface bare. A floor's ceiling height starts as its tallest wall, or the default wall height if it has none.

Schema version 6 added items on beams and more kinds of decoration. Version 5 files are upgraded with nothing changed.

| Change | Phase |
| --- | --- |
| `library` store, outside projects, for personal colours, materials, objects and imported models | 7 |
| Mesh files in the existing `assets` store, with their own size limits | 9 |
| Backup files include every definition, material and mesh the project uses | 7, 9 |
| Separate backup of the personal library | 9 |
