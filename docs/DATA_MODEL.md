# House Studio: Data Model and Geometry Rules

Status: **approved 2026-12-27**. Types are shown as a specification. The schema in `packages/model/src/schema.ts` matches it.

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
    displayUnit: 'mm' | 'cm' | 'm';
    defaultWallThickness: number;
    defaultWallHeight: number;
    gridSpacing: number;
  };
  floorOrder: FloorId[];          // lowest first
  floors: Record<FloorId, Floor>;
  assets: Record<AssetId, AssetMeta>;   // image data is stored separately
}

interface Floor {
  id: FloorId;
  name: string;
  elevation: number;              // finished floor level above datum
  vertices: Record<VertexId, Vertex>;
  walls: Record<WallId, Wall>;
  openings: Record<OpeningId, Opening>;
  rooms: Record<RoomId, RoomRecord>;
  underlay: Underlay | null;
}

interface Vertex { id: VertexId; x: number; y: number }

interface Wall {
  id: WallId;
  startId: VertexId;
  endId: VertexId;
  thickness: number;              // centred on the start-end line
  height: number;
}

interface OpeningBase {
  id: OpeningId;
  wallId: WallId;                 // host wall
  offset: number;                 // wall start to near edge, along the centreline
  width: number;
  height: number;
  sill: number;                   // above floor level; 0 for a door by default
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

## 5. Openings and wall coordinates

Anything on a wall uses wall-local coordinates:

- **u**: along the centreline from the start vertex.
- **v**: up from the floor level.
- **n**: out from the centreline, positive on the left.

An opening covers `u` from `offset` to `offset + width`, and `v` from `sill` to `sill + height`, through the full thickness. Moving or rotating a wall moves its openings without changing their data. Wall-mounted objects in Phase 4 use the same coordinates plus a side.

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

A project and its summary are written in one transaction. Preferences such as the theme are kept in `localStorage`, because they must be known before the first paint. Duplicating a project creates a new project ID and copies its images under it. IDs inside the project stay the same, since they only need to be unique within it.

The `.housestudio` backup file is a single JSON document containing the project and its images as base64, checked fully before import. An import always creates a new project.

## 9. Later additions

These extend the model through migrations, without changing the entities above: surface finishes keyed by wall ID and side, wall-mounted objects, furniture definitions and instances, lights, window exteriors, notes attached to entity IDs, catalogue items and stairs linking floors.
