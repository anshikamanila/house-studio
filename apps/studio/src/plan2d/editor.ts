import {
  EPS_LENGTH, MERGE_DISTANCE, along, boundsOf, centreOf, deriveFloor, distance, dot, insideRings, leftOf, nearest, nearestOnSegment, pixelToPlan, placeOnWall,
  planToPixel, snap, subtract, type Bounds, type Point, type SnapKind, type SnapResult,
} from '@house/geometry';
import {
  actionForKey, allItems, boundsOfItems, categoryOf, copyItems, exists, groupOf, includes, isJoined, itemsAt, itemsInBox, lockable, nextUnder, planAlign,
  cornersOf, dragItem, outlineOf, placeAt, slideItem, planCorner, planDelete, planDistribute, planDuplicate, planDuplicateBeside, planMove, planPaste, planTurn, toggle, turnable, wallsIn, withGroups,
  type ActionId, type Alignment, type Clip, type KeyPress, type Plan, type Segment, type Selection, type SelectionFilter,
} from '@house/interaction';
import { planAdding, type Definition } from '@house/furniture';
import {
  activeRooms, floorAbove, fresh, imageIn, parseLength, positionAlong, roomAt,
  type Command, type CommandError, type Element, type ElementId, type FaceRef, type Floor, type FloorId, type History, type NewElement, type OpeningId, type Outline, type Project, type RoomId, type SingleCommand, type Vertex, type WallId,
} from '@house/model';
import { createStore, type StoreApi } from 'zustand';
import type { Preferences } from '../state/preferences.ts';
import type { Session } from '../state/session.ts';
import { roomSegments, roomTarget, wallTarget, type Typed } from './targets.ts';
import { dimensionAt, type Dimension } from './dimensions.ts';
import { FIRST_OPTIONS, OPENING_TOOLS, newOpening, partitionOf, type NewOpening, type OpeningKind, type ToolOptions } from './newItems.ts';
import { fitView, pan, toPlan, toScreen, zoomAt, type Size, type View } from './view.ts';

export type Tool = 'select' | 'wall' | 'room' | 'door' | 'window' | 'cutout' | 'partition' | 'platform' | 'ceiling' | 'column' | 'beam' | 'stair' | 'item' | 'measure' | 'tiles' | 'paint' | 'calibrate';
/** What the main area shows. Selection and editing are shared by all of them. */
export type Mode = 'plan' | 'split' | '3d' | 'wall';
/** Tools that draw on the plan and need to see it. */
const PLAN_TOOLS: readonly Tool[] = ['wall', 'room', 'partition', 'platform', 'ceiling', 'column', 'beam', 'stair', 'measure', 'calibrate'];
export const isOpeningTool = (tool: Tool): tool is OpeningKind => (OPENING_TOOLS as readonly Tool[]).includes(tool);
const NO_OPENING: Readonly<Record<OpeningKind, string>> = { door: 'Click on a wall to place a door.', window: 'Click on a wall to place a window.', cutout: 'Click on a wall to place a cut-out.' };

/** Shapes drawn from one point to another. An area is the rectangle between two corners. */
type Shape = 'wall' | 'partition' | 'beam' | 'room' | 'area';
type Drawn = Extract<Draft, { from: Point; to: Point; kind: Shape | 'corners' }>;
/** Drawn by a width and a depth. The others are drawn by a length and an angle. */
const BOXES: readonly Drawn['kind'][] = ['room', 'area'];
export const isDrawn = (draft: Draft | null): draft is Drawn => draft !== null && 'from' in draft && draft.kind !== 'measure';
export const isBox = (draft: Drawn) => BOXES.includes(draft.kind);

export type Draft =
  | { kind: Shape; from: Point; to: Point }
  /** An outline drawn corner by corner. `from` is the last corner. */
  | { kind: 'corners'; points: Point[]; from: Point; to: Point }
  /** What a click would place. */
  | { kind: 'element'; element: NewElement }
  | { kind: 'opening'; wallId: WallId; offset: number; width: number }
  | { kind: 'measure'; from: Point; to: Point; done: boolean }
  | { kind: 'calibrate'; first: Point; second: Point | null }; // image pixels

/** Keys held during a pointer event. `mod` is Ctrl or Command, which suspends snapping. */
export interface Held { shift: boolean; alt: boolean; mod: boolean }
const NONE: Held = { shift: false, alt: false, mod: false };

/** What a press has started. It keeps the pointer until release. */
type Gesture = { startScreen: Point; start: Point; moved: boolean; command: Command | null } & (
  | { kind: 'items'; /** The item under the pointer, or null for the move handle. */ pressed: Selection | null; items: Selection[]; copy: boolean }
  | { kind: 'turn'; items: Selection[]; centre: Point }
  | { kind: 'corner'; items: Selection[]; id: ElementId; index: number }
  | { kind: 'box'; under: Selection | null }
);

/** A large change that is waiting for a yes. */
export interface Question { title: string; detail: string; action: string; commands: SingleCommand[]; summary: string }

export interface EditorState {
  /** The floor being shown and edited. */
  floorId: FloorId;
  tool: Tool;
  options: ToolOptions;
  /** What the Furniture tool places next. */
  held: Definition | null;
  /** How far it was turned by hand, in radians. Until then it turns with the wall it comes near. */
  turned: number;
  /** True while something is being dragged in from the library. */
  dropping: boolean;
  /** Whether the library is open. */
  library: boolean;
  selected: readonly Selection[];
  /** A selection box being drawn. Left to right takes what is inside; right to left, what it touches. */
  box: { from: Point; to: Point } | null;
  /** Where the right-click menu is open, on the screen. */
  menu: Point | null;
  /** The dimension on the plan whose number is being typed. */
  dimension: Dimension | null;
  /** What the pointer is over, when it changes the pointer's shape. */
  over: 'number' | 'move' | 'turn' | null;
  overBin: boolean;
  clip: Clip | null;
  question: Question | null;
  /** Says what was just deleted, until the project changes again. */
  message: { text: string; history: History } | null;
  mode: Mode;
  /** The side of a wall being looked at or finished. */
  face: FaceRef | null;
  /** Which properties are shown. */
  tab: 'size' | 'finish';
  /** Whether the finish panel should offer tiles or paint first. */
  finishKind: 'tiles' | 'paint';
  /** Goes up each time detailed editing is asked for. */
  detail: number;
  view: View;
  size: Size;
  pointer: Point | null;
  snapped: SnapResult | null;
  draft: Draft | null;
  /** Raw text of the two typed fields. */
  typed: [string, string];
  /** The project as it would be if the current drag ended now. */
  preview: Project | null;
  dragging: boolean;
  /** True if the drag is in a view that has no bin. */
  elsewhere: boolean;
  notice: { message: string; entityIds: string[] } | null;
}

export interface Editor {
  store: StoreApi<EditorState>;
  /** Shows another floor, keeping the view so that floors line up. */
  setFloor: (id: FloorId) => void;
  /** A viewer pans instead of drawing or selecting. */
  readOnly: boolean;
  /** Leaves out of the selection whatever is now hidden or filtered. */
  dropHidden: () => void;
  setTool: (tool: Tool) => void;
  setOptions: (change: Partial<ToolOptions>) => void;
  /** Takes something from the library, to be placed with a click or by letting go of it. */
  hold: (definition: Definition, dropping?: boolean) => void;
  turnHeld: (quarters: 1 | -1) => void;
  /** Shows what a click at a point of the plan would place, in every view. */
  tryHeld: (at: Point | null) => void;
  setLibrary: (open: boolean) => void;
  select: (...items: Selection[]) => void;
  resize: (size: Size) => void;
  fit: () => void;
  zoom: (factor: number, at?: Point) => void;
  panBy: (dx: number, dy: number) => void;
  pointerDown: (screen: Point, held?: Held) => void;
  pointerMove: (screen: Point, held?: Held) => void;
  pointerUp: (screen: Point, held?: Held) => void;
  pointerLeave: () => void;
  /** Opens the details of what the first click chose. */
  doubleClick: () => void;
  openMenu: (screen: Point) => void;
  closeMenu: () => void;
  setTyped: (index: 0 | 1, text: string) => void;
  /** Places what is being drawn using the typed values. Without any, it closes an outline or ends drawing. */
  submitTyped: () => void;
  calibrate: (text: string) => void;
  cancel: () => void;
  /** Leaves the current mode, one step at a time, and then clears the selection. */
  escape: () => void;
  act: (id: ActionId) => void;
  /** Runs the action for a key, if there is one that applies. */
  key: (press: KeyPress) => boolean;
  /** Moves the selection by a number of steps, for the arrow keys. */
  nudge: (x: number, y: number, held: Held) => void;
  /** Runs a plan made from typed values. Returns the reason if it was refused. */
  carry: (plan: Plan, selectNew?: boolean) => string | null;
  /** Adds a room from numbers. `inside` is the outline of the clear space it must end up with. */
  addRoom: (segments: Segment[], options: { thickness: number; height: number; area: number }) => string | null;
  ask: (question: Question) => void;
  answer: (yes: boolean) => void;
  commitDimension: (text: string) => string | null;
  closeDimension: () => void;
  /** The stored floor being edited. */
  current: () => Floor;
  setMode: (mode: Mode) => void;
  setTab: (tab: 'size' | 'finish') => void;
  /** Chooses one side of a wall. */
  setFace: (face: FaceRef) => void;
  /** Opens the straight-on view of a wall. */
  openWall: (face: FaceRef) => void;
  /** Places a door, window or cut-out from a view other than the plan. `middle` is measured from the wall's start. */
  addOpening: (face: FaceRef, middle: number, kind: OpeningKind) => string | null;
  /** Chooses what was clicked in 3D or in a wall view, using the current tool. */
  pick: (item: Selection | null, options: { shift: boolean; face?: FaceRef; middle?: number; at?: Point }) => void;
  /** Shows what a plan would do while something is dragged in another view, and then does it. */
  tryPlan: (plan: Plan | null) => void;
  run: (command: Command) => CommandError | null;
  /** Like `run`, for a field that shows the reason itself. What is in the way is still marked on the plan. */
  runFromField: (command: Command) => string | null;
  showNotice: (message: string) => void;
}

const TOLERANCE = 9; // pixels
const DRAG_START = 4; // pixels
const TURN_STEP = Math.PI / 12;
/** The bin's place, measured from the bottom right corner of the plan, in pixels. */
export const BIN = { right: 16, bottom: 16, width: 112, height: 64 };
const NO_SNAP: Record<SnapKind, boolean> = { vertex: false, wall: false, alignment: false, angle: false, grid: false };
const EMPTY_BOUNDS = { minX: 0, minY: 0, maxX: 12_000, maxY: 8000 };

/** Turns pointer and keyboard input into commands. Knows nothing about Konva or the DOM. */
export function createEditor(session: Session, preferences: StoreApi<Preferences>, readOnly = false): Editor {
  const project = () => session.store.getState().history.project;
  const firstFloor = groundFloor(project());
  const floorOf = (from: Project): Floor => {
    const floor = from.floors[get().floorId];
    if (!floor) throw new Error('The floor is missing.');
    return floor;
  };
  const floor = () => floorOf(project());

  const store = createStore<EditorState>(() => ({
    floorId: firstFloor,
    tool: 'select', options: FIRST_OPTIONS, held: null, turned: 0, dropping: false, library: false, selected: [], box: null, menu: null, dimension: null, over: null, overBin: false, clip: null, question: null, message: null, detail: 0, mode: 'plan', face: null, tab: 'size', finishKind: 'tiles', view: { scale: 0.08, x: 100, y: 700 }, size: { width: 0, height: 0 }, pointer: null, snapped: null,
    draft: null, typed: ['', ''], preview: null, dragging: false, elsewhere: false, notice: null,
  }));
  const { getState: get, setState: set } = store;
  let drag: Gesture | null = null;
  let held = NONE;
  /** The last plain click, so that another in the same place chooses the next item down. */
  let lastClick: { screen: Point; before: readonly Selection[] } | null = null;
  let pressed: Point | null = null; // screen position of a press that may become a drag-to-draw

  const tolerance = () => TOLERANCE / get().view.scale;
  const snapTolerance = () => preferences.getState().snapDistance / get().view.scale;
  const snaps = () => (held.mod ? NO_SNAP : preferences.getState().snap);
  const notice = (error: { message: string; entityIds: string[] } | null) => {
    set({ notice: error && { message: error.message, entityIds: error.entityIds } });
  };

  const run = (command: Command) => {
    const error = session.store.getState().run(command);
    notice(error);
    dropStaleSelection();
    return error;
  };

  function dropStaleSelection() {
    const { selected } = get();
    const current = floor();
    const allowed = filter();
    const kept = selected.filter((item) => exists(current, item) && allowed[categoryOf(current, item)]);
    if (kept.length !== selected.length) set({ selected: kept });
    const { face, mode } = get();
    if (face && !(face.wallId in current.walls)) set({ face: null, ...(mode === 'wall' ? { mode: '3d' } : {}) });
  }
  /** What can be selected: hidden items never can. */
  function filter(): SelectionFilter {
    const { select, show } = preferences.getState();
    return {
      walls: select.walls && show.walls, doors: select.doors && show.doors, windows: select.windows && show.windows,
      cutouts: select.cutouts && show.cutouts, elements: select.elements && show.elements, ceilings: select.ceilings && show.ceilings, furniture: select.furniture && show.furniture, services: select.services && show.services, rooms: select.rooms && show.rooms, image: select.image,
    };
  }
  // Undo and redo also change the project.
  session.store.subscribe((now, before) => {
    if (now.history === before.history) return;
    if (get().message && get().message?.history !== now.history) set({ message: null });
    if (get().dimension) set({ dimension: null });
    const next = floorToShow(before.history.project, now.history.project, get().floorId);
    if (next === get().floorId) dropStaleSelection();
    else editor.setFloor(next);
  });

  /** Corners of the floor below, while it is shown, so that walls can be drawn directly above others. */
  function cornersBelow(): Vertex[] {
    const below = preferences.getState().below ? floorBelow(project(), get().floorId) : null;
    return below ? Object.values(below.vertices) : [];
  }

  /** The side of a wall that has a room, so that a wall is first seen from inside. */
  function insideOf(wallId: WallId): FaceRef['side'] {
    const wall = deriveFloor(floor()).walls.get(wallId);
    return wall?.leftRoom ? 'left' : 'right';
  }
  /** The side of a wall that a point on the plan is on. Near the middle, the side with a room. */
  function sideAt(wallId: WallId, point: Point): FaceRef['side'] {
    const wall = deriveFloor(floor()).walls.get(wallId);
    const across = wall ? dot(subtract(point, wall.start), leftOf(wall.direction)) : 0;
    return !wall || Math.abs(across) < wall.thickness / 4 ? insideOf(wallId) : across > 0 ? 'left' : 'right';
  }

  function snapPoint(point: Point, options: { from?: Point | undefined; without?: ReadonlySet<string> } = {}): SnapResult {
    const current = floor();
    const derived = deriveFloor(current);
    const { without } = options;
    return snap({
      point,
      tolerance: snapTolerance(),
      vertices: [...Object.values(current.vertices).filter((vertex) => !without?.has(vertex.id)), ...cornersBelow()],
      walls: [...derived.walls.values()].filter((wall) => {
        const stored = current.walls[wall.id as WallId];
        return !without || (stored !== undefined && !without.has(stored.startId) && !without.has(stored.endId));
      }),
      gridSpacing: project().settings.gridSpacing,
      enabled: snaps(),
      from: options.from,
    });
  }

  /** Corners inside rooms and of elements. What stands in a room lines up with these, not with the middle of walls. */
  function snapInside(point: Point, options: { from?: Point | undefined; without?: ReadonlySet<string> } = {}): SnapResult {
    const current = floor();
    const corners = [
      ...[...activeRooms(current).values()].flatMap((room) => room.net.flat()),
      ...Object.values(current.elements).flatMap((element) => (options.without?.has(element.id) ? [] : anchorsOf(element))),
    ];
    return snap({
      point, tolerance: snapTolerance(), vertices: corners.map((corner, index) => ({ id: String(index), ...corner })), walls: [],
      gridSpacing: project().settings.gridSpacing, enabled: snaps(), from: options.from,
    });
  }
  const anchorsOf = (element: Element): readonly Point[] =>
    (element.kind === 'column' && element.section.type === 'round' ? [element.at] : 'outline' in element && element.outline.kind === 'room' ? [] : outlineOf(floor(), { kind: 'element', id: element.id }));

  /** Snaps the next point of what is being drawn. */
  function snapFor(kind: Drawn['kind'] | null, point: Point, from?: Point): SnapResult {
    const along = kind === null || BOXES.includes(kind) ? undefined : from;
    return kind === 'wall' || kind === 'room' || kind === 'partition' ? snapPoint(point, { from: along }) : snapInside(point, { from: along });
  }
  /** What the current tool draws from point to point, if it does. */
  function drawnBy(tool: Tool): Drawn['kind'] | null {
    if (tool === 'wall' || tool === 'room' || tool === 'partition' || tool === 'beam') return tool;
    if (tool !== 'platform' && tool !== 'ceiling') return null;
    const way = get().options[tool];
    return way === 'rectangle' ? 'area' : way === 'corners' ? 'corners' : null;
  }

  // ---- Drawing -------------------------------------------------------------

  /** Reads the typed fields. Returns null for a field that is empty, or an error if one cannot be read. */
  function readTyped(kind: Drawn['kind']): Typed | { error: string } {
    const unit = project().settings.displayUnit;
    const [a, b] = get().typed.map((text) => text.trim());
    const first = a ? parseLength(a, unit) : null;
    const box = BOXES.includes(kind);
    let second: number | null = null;
    if (b) second = box ? parseLength(b, unit) : /^[+-]?\d*\.?\d+$/.test(b) ? Number(b) : null;
    if ((a && (first === null || first <= 0)) || (b && box && (second === null || second <= 0))) return { error: 'Enter a length, such as 3000 or 3 m.' };
    if (b && second === null) return { error: 'Enter an angle in degrees, such as 90.' };
    return { first, second };
  }

  function drawTarget(draft: Drawn, pointer: Point): Point {
    const typed = readTyped(draft.kind);
    if ('error' in typed) return pointer;
    if (draft.kind === 'room') return roomTarget(floor(), draft.from, pointer, typed, project().settings.defaultWallThickness);
    if (draft.kind !== 'area') return wallTarget(draft.from, pointer, typed);
    const size = (from: number, to: number, wanted: number | null) => (wanted === null ? to : from + (to < from ? -wanted : wanted));
    return { x: size(draft.from.x, pointer.x, typed.first), y: size(draft.from.y, pointer.y, typed.second) };
  }

  /** Adds an element, chooses it and goes back to the Select tool. */
  function addElement(element: NewElement): boolean {
    const before = floor().elements;
    if (run({ type: 'element.add', floorId: get().floorId, element })) return false;
    const added = Object.values(floor().elements).filter((each) => !(each.id in before));
    set({ tool: 'select', draft: null, typed: ['', ''], snapped: null, tab: 'size', selected: added.map((each) => ({ kind: 'element', id: each.id })) });
    return true;
  }
  function addArea(outline: Outline) {
    addElement(get().tool === 'ceiling' ? fresh.ceiling(outline) : fresh.platform(outline));
  }
  function closeCorners({ points }: Extract<Draft, { kind: 'corners' }>) {
    if (points.length < 3) editor.showNotice('An area needs at least three corners.');
    else addArea({ kind: 'polygon', points });
  }
  /** What the column and stairs tools place at a point. */
  function elementAt(tool: 'column' | 'stair', at: Point): NewElement {
    if (tool === 'column') return fresh.column(at);
    const [current, above] = [floor(), floorAbove(project(), get().floorId)];
    return fresh.stair(at, above ? above.elevation - current.elevation : current.ceilingHeight);
  }

  // ---- Furniture -----------------------------------------------------------

  const HOLD_IT = 'Choose something in the library first.';
  /** How items look for walls and neighbours. A few pixels, but at least a hand's width. */
  const placing = () => ({ reach: Math.min(400, Math.max(100, snapTolerance())), snap: snaps().wall, grid: snaps().grid ? project().settings.gridSpacing : null });

  /** What placing the held thing at a point amounts to. */
  function heldAt(point: Point) {
    const { held: thing, turned, floorId } = get();
    if (!thing) return { message: HOLD_IT };
    const placed = placeAt(floor(), { ...thing, beams: thing.spec.form === 'vent' }, point, { ...placing(), angle: turned, turn: turned === 0 });
    if ('message' in placed) return placed;
    const size = placed.size ?? thing.size;
    return { commands: planAdding(project(), floorId, thing, placed.place, size), element: { kind: 'item' as const, place: placed.place, size, spec: thing.spec, rests: thing.rests, finishes: thing.finishes ?? {} } };
  }

  /** Places the held thing and chooses it. With `more`, another can be placed straight after. */
  function placeHeld(point: Point, more: boolean): boolean {
    const found = heldAt(point);
    set({ preview: null, dropping: false });
    if ('message' in found) {
      editor.showNotice(found.message);
      return false;
    }
    const before = floor().elements;
    if (run(asCommand(found.commands))) return false;
    const added = Object.values(floor().elements).filter((each) => !(each.id in before));
    // What came with it, such as the pillows on a bed, goes where it goes.
    const main = added.filter((each) => each.kind !== 'item' || each.place.on !== 'item' || each.place.hostId in before);
    set({ draft: null, snapped: null, tab: 'size', selected: main.map((each) => ({ kind: 'element', id: each.id })), ...(more ? {} : { tool: 'select', held: null, turned: 0 }) });
    return true;
  }

  function place(draft: Drawn, to: Point) {
    const { from: start } = draft;
    if (draft.kind === 'beam') {
      addElement(fresh.beam(start, to));
      return;
    }
    if (draft.kind === 'area') {
      addArea({ kind: 'polygon', points: [start, { x: to.x, y: start.y }, to, { x: start.x, y: to.y }] });
      return;
    }
    if (draft.kind === 'corners') {
      const [first] = draft.points;
      if (first && draft.points.length > 2 && distance(first, to) <= snapTolerance()) closeCorners(draft);
      else if (distance(start, to) > EPS_LENGTH) set({ draft: { kind: 'corners', points: [...draft.points, to], from: to, to }, typed: ['', ''] });
      return;
    }
    const { defaultWallThickness: thickness, defaultWallHeight: height } = project().settings;
    const segments = draft.kind === 'room' ? roomSegments(draft.from, to) : [{ from: draft.from, to }];
    const before = floor();
    const command: Command = { type: 'walls.add', floorId: before.id, segments, ...(draft.kind === 'partition' ? partitionOf(get().options) : { thickness, height }) };
    if (draft.kind === 'room') {
      const problem = checkTypedRoom(command, draft.from, to);
      if (problem) {
        notice({ message: problem, entityIds: [] });
        return;
      }
    }
    if (run(command)) return;
    // A chain ends when it reaches something that was already there.
    const ends = draft.kind === 'room' || isOnWall(before, to);
    const stored = nearest(Object.values(floor().vertices), (vertex) => distance(vertex, to), MERGE_DISTANCE);
    const from = stored ? { x: stored.x, y: stored.y } : to;
    set({ draft: ends ? null : { kind: draft.kind, from, to: from }, typed: ['', ''], snapped: null });
  }

  /** A typed room size must come out exactly, even next to existing walls. */
  function checkTypedRoom(command: Command, from: Point, to: Point): string | null {
    const typed = readTyped('room');
    if ('error' in typed || (typed.first === null && typed.second === null)) return null;
    const result = session.preview(command);
    if (!result.ok) return null; // the command itself reports the reason
    const centre = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const ring = deriveFloor(floorOf(result.project)).rooms.findLast((room) => insideRings(centre, room.net))?.net[0];
    const bounds = ring && boundsOf(ring);
    const matches = (size: number, wanted: number | null) => wanted === null || Math.abs(size - wanted) <= EPS_LENGTH;
    if (bounds && matches(bounds.maxX - bounds.minX, typed.first) && matches(bounds.maxY - bounds.minY, typed.second)) return null;
    return 'Existing walls change the size of this room. Draw it without typed sizes, then set the wall lengths.';
  }

  // ---- Openings ------------------------------------------------------------

  function openingUnder(point: Point, kind: OpeningKind) {
    const current = floor();
    const derived = deriveFloor(current);
    const wall = nearest([...derived.walls.values()], (each) => nearestOnSegment(point, each.start, each.end).gap - each.thickness / 2, tolerance());
    if (!wall) return null;
    const wallId = wall.id as WallId;
    const opening = newOpening(kind, get().options, wall.thickness, sideAt(wallId, point));
    const wanted = toGrid(positionAlong(wall, point) - opening.width / 2);
    return { wallId, opening, wanted, offset: placeOnWall(derived, wall.id, wanted, opening.width) };
  }

  /** Adds an opening, chooses it and goes back to the Select tool. */
  function placeOpening(wallId: WallId, kind: OpeningKind, offset: number, opening: NewOpening): CommandError | null {
    const before = floor().openings;
    const command = (hinge: 'start' | 'end'): Command => ({ type: 'opening.add', floorId: get().floorId, wallId, kind, offset: Math.max(0, offset), ...opening, ...(kind === 'door' ? { hinge } : {}) });
    // A pocket door slides into whichever side has the space.
    const pocket = kind === 'door' && get().options.door === 'pocket' && !session.preview(command('start')).ok && session.preview(command('end')).ok;
    const error = run(command(pocket ? 'end' : 'start'));
    const added = Object.values(floor().openings).find((each) => !(each.id in before));
    if (!error && added) set({ tool: 'select', selected: [{ kind: 'opening', id: added.id }], draft: null });
    return error;
  }

  const toGrid = (value: number) => {
    const { gridSpacing } = project().settings;
    return snaps().grid ? Math.round(value / gridSpacing) * gridSpacing : value;
  };

  // ---- Dragging ------------------------------------------------------------

  /** The command that a drag amounts to if it ends at `point`. */
  function dragCommand(gesture: Exclude<Gesture, { kind: 'box' }>, point: Point): { plan: Plan; snapped: SnapResult | null } {
    const current = floor();
    const { items, start } = gesture;
    if (gesture.kind === 'turn') {
      const angleOf = (at: Point) => Math.atan2(at.y - gesture.centre.y, at.x - gesture.centre.x);
      const angle = angleOf(point) - angleOf(start);
      return { plan: planTurn(current, items, snaps().angle ? Math.round(angle / TURN_STEP) * TURN_STEP : angle), snapped: null };
    }
    if (gesture.kind === 'corner') {
      const snapped = snapInside(point, { without: new Set([gesture.id]) });
      return { snapped, plan: planCorner(current, gesture.id, gesture.index, snapped.point) };
    }
    const derived = deriveFloor(current);
    const offset = subtract(point, start);
    const [only] = items;
    if (items.length === 1 && only && !gesture.copy) {
      const item = only.kind === 'element' ? current.elements[only.id] : undefined;
      if (item?.kind === 'item') {
        const dragged = dragItem(current, item, offset, placing());
        return { snapped: null, plan: 'message' in dragged ? { ok: false, message: dragged.message, entityIds: [item.id] } : single({ type: 'element.set', floorId: current.id, element: dragged.item }) };
      }
      if (only.kind === 'vertex') {
        const vertex = current.vertices[only.id];
        const snapped = vertex ? snapPoint({ x: vertex.x + offset.x, y: vertex.y + offset.y }, { without: new Set([only.id]) }) : null;
        return { snapped, plan: planMove(current, items, vertex && snapped ? subtract(snapped.point, vertex) : offset) };
      }
      const wall = only.kind === 'wall' ? derived.walls.get(only.id) : undefined;
      if (wall && isJoined(current, wall.id as WallId)) {
        const normal = leftOf(wall.direction);
        const sideways = snapSideways(wall.start, normal, dot(offset, normal));
        return { snapped: null, plan: single({ type: 'wall.move', floorId: current.id, wallId: wall.id as WallId, sideways }) };
      }
      const opening = only.kind === 'opening' ? derived.openings.get(only.id) : undefined;
      if (opening) {
        const wanted = toGrid(opening.offset + dot(offset, opening.wall.direction));
        const placed = placeOnWall(derived, opening.wall.id, wanted, opening.width, opening.id);
        return { snapped: null, plan: single({ type: 'opening.update', floorId: current.id, openingId: opening.id as OpeningId, offset: placed ?? opening.offset }) };
      }
      if (only.kind === 'image') return { snapped: null, plan: planMove(current, items, offset) };
    }
    // Several items keep their places relative to each other. The corner nearest the press does the snapping.
    const corners = new Set(wallsIn(current, items).flatMap((id) => [current.walls[id]?.startId, current.walls[id]?.endId]).filter((id) => id !== undefined));
    const anchor = nearest([...corners].flatMap((id) => current.vertices[id] ?? []), (vertex) => distance(vertex, start), Infinity);
    const elements = anchor ? [] : turnable(current, items);
    const corner = nearest(elements.flatMap(anchorsOf), (each) => distance(each, start), Infinity);
    const moving = new Set<string>(gesture.copy ? [] : elements.map((element) => element.id));
    const snapped = anchor ? snapPoint({ x: anchor.x + offset.x, y: anchor.y + offset.y }, gesture.copy ? {} : { without: corners })
      : corner ? snapInside({ x: corner.x + offset.x, y: corner.y + offset.y }, { without: moving }) : null;
    const held = anchor ?? corner;
    const by = held && snapped ? subtract(snapped.point, held) : { x: toGrid(offset.x), y: toGrid(offset.y) };
    return { snapped, plan: gesture.copy ? planDuplicate(current, items, by) : planMove(current, items, by) };
  }

  /** Lines a moving wall up with other corners, or puts it on the grid if it runs along an axis. */
  function snapSideways(start: Point, normal: Point, wanted: number): number {
    const enabled = snaps();
    if (enabled.alignment) {
      const levels = [...Object.values(floor().vertices), ...cornersBelow()].map((vertex) => dot(subtract(vertex, start), normal)).filter((level) => Math.abs(level) > EPS_LENGTH);
      const level = nearest(levels, (each) => Math.abs(each - wanted), snapTolerance());
      if (level !== undefined) return level;
    }
    if (!enabled.grid) return wanted;
    const moved = along(start, normal, wanted);
    if (Math.abs(normal.x) > 1 - 1e-9) return (toGrid(moved.x) - start.x) * Math.sign(normal.x);
    if (Math.abs(normal.y) > 1 - 1e-9) return (toGrid(moved.y) - start.y) * Math.sign(normal.y);
    return toGrid(wanted);
  }

  /** Everything under a point that can be selected, best choice first. */
  function under(point: Point): Selection[] {
    const current = floor();
    const allowed = filter();
    const items = itemsAt(current, point, tolerance(), allowed);
    const image = current.underlay;
    const meta = image && imageIn(project(), image.assetId);
    if (allowed.image && image?.visible && !image.locked && meta) {
      const pixel = planToPixel(image, point);
      if (pixel.x >= 0 && pixel.y >= 0 && pixel.x <= meta.pixelWidth && pixel.y <= meta.pixelHeight) items.push({ kind: 'image' });
    }
    return items;
  }

  function numberAt(screen: Point): Dimension | null {
    const [only, second] = get().selected;
    // Furniture against a wall lies under the wall's number, and a click there means the furniture. The number works again once its wall is chosen.
    const [top] = only?.kind === 'wall' ? [] : under(toPlan(get().view, screen));
    if (top?.kind === 'element' && floor().elements[top.id]?.kind === 'item') return null;
    return preferences.getState().dimensions ? dimensionAt(floor(), get().view, project().settings.displayUnit, screen, only?.kind === 'opening' && !second ? only.id : null) : null;
  }

  const overBin = (screen: Point) => {
    const { size } = get();
    const [x, y] = [size.width - BIN.right - screen.x, size.height - BIN.bottom - screen.y];
    return x >= 0 && y >= 0 && x <= BIN.width && y <= BIN.height;
  };

  // ---- Running plans -------------------------------------------------------

  /** Runs a plan as one undo step, and can select whatever it added. */
  function carry(plan: Plan, selectNew = false): CommandError | { message: string; entityIds: string[] } | null {
    if (!plan.ok) {
      notice(plan);
      return plan;
    }
    const before = floor();
    const { selected } = get();
    const error = run(asCommand(plan.commands));
    if (error || !selectNew) return error;
    const after = floor();
    const walls = (Object.keys(after.walls) as WallId[]).filter((id) => !(id in before.walls));
    const openings = Object.values(after.openings).filter((opening) => !(opening.id in before.openings) && !walls.includes(opening.wallId));
    const roomsBefore = activeRooms(before);
    const rooms = ([...activeRooms(after).keys()] as RoomId[]).filter((id) => !roomsBefore.has(id));
    const added: Selection[] = rooms.length > 0 && selected.every((item) => item.kind === 'room')
      ? rooms.map((id) => ({ kind: 'room', id }))
      : [
        ...walls.map((id): Selection => ({ kind: 'wall', id })), ...openings.map((opening): Selection => ({ kind: 'opening', id: opening.id })),
        ...Object.values(after.elements).filter((element) => !(element.id in before.elements)).map((element): Selection => ({ kind: 'element', id: element.id })),
      ];
    set({ selected: added });
    return null;
  }

  function remove(question: Pick<Question, 'commands' | 'summary'>) {
    if (run(asCommand(question.commands))) return;
    set({ message: { text: question.summary, history: session.store.getState().history } });
  }

  function deleteSelected() {
    const deletion = planDelete(floor(), get().selected);
    if (!('commands' in deletion)) notice({ message: deletion.message, entityIds: [] });
    else if (deletion.question) set({ question: { ...deletion.question, ...pickOf(deletion), action: 'Delete' } });
    else remove(deletion);
  }

  const context = () => ({ floor: floor(), selected: get().selected, canPaste: get().clip !== null });

  function act(id: ActionId) {
    const { selected, pointer, menu } = get();
    const current = floor();
    const unit = project().settings.displayUnit;
    set({ menu: null });
    const members = lockable(selected);
    const lock = (locked: boolean) => run({ type: 'items.lock', floorId: current.id, ids: members, locked });
    const [first] = selected;
    const door = first?.kind === 'opening' ? current.openings[first.id] : undefined;
    switch (id) {
      case 'edit': set({ tab: 'size', detail: get().detail + 1 }); return;
      case 'cut':
      case 'copy': {
        const clip = copyItems(current, selected);
        if (!clip) return;
        set({ clip });
        if (id === 'cut') deleteSelected();
        return;
      }
      case 'paste': {
        const { clip } = get();
        if (!clip) return;
        const at = menu ? toPlan(get().view, menu) : pointer;
        const wall = first?.kind === 'wall' ? first.id : at && itemsAt(current, at, tolerance(), { ...filter(), walls: true }).find((item) => item.kind === 'wall')?.id;
        const middle = centreOf(clip.bounds);
        const target = at && clip.fragment ? { x: middle.x + toGrid(at.x - middle.x), y: middle.y + toGrid(at.y - middle.y) } : at;
        carry(planPaste(current, clip, { at: first?.kind === 'wall' && !clip.fragment ? null : target, wallId: wall ?? null }, unit), true);
        return;
      }
      case 'duplicate': carry(planDuplicateBeside(current, selected, unit), true); return;
      case 'delete': deleteSelected(); return;
      case 'lock': lock(true); return;
      case 'unlock': lock(false); return;
      case 'group': run({ type: 'group.add', floorId: current.id, name: `Group ${Object.keys(current.groups).length + 1}`, members }); return;
      case 'ungroup': {
        const groups = new Set(selected.flatMap((item) => groupOf(current, item)?.id ?? []));
        run(asCommand([...groups].map((groupId) => ({ type: 'group.remove', floorId: current.id, groupId }))));
        return;
      }
      case 'turnLeft': carry(planTurn(current, selected, Math.PI / 2)); return;
      case 'turnRight': carry(planTurn(current, selected, -Math.PI / 2)); return;
      case 'flipHinge':
        if (door?.kind === 'door') run({ type: 'opening.update', floorId: current.id, openingId: door.id, hinge: door.hinge === 'start' ? 'end' : 'start' });
        return;
      case 'flipSwing':
        if (door?.kind === 'door') run({ type: 'opening.update', floorId: current.id, openingId: door.id, swingSide: door.swingSide === 'left' ? 'right' : 'left' });
        return;
      case 'spaceAcross': carry(planDistribute(current, selected, 'x')); return;
      case 'spaceUp': carry(planDistribute(current, selected, 'y')); return;
      case 'selectAll':
        if (get().tool !== 'select') editor.setTool('select');
        set({ selected: allItems(current, filter()) });
        return;
      default: carry(planAlign(current, selected, id.slice('align-'.length) as Alignment));
    }
  }

  const editor: Editor = {
    store,
    readOnly,
    dropHidden: dropStaleSelection,
    setFloor: (id) => {
      editor.cancel();
      set({ floorId: id, selected: [], face: null, ...(get().tool === 'calibrate' ? { tool: 'select' } : {}), ...(get().mode === 'wall' ? { mode: '3d' } : {}) });
    },
    run,
    runFromField: (command) => {
      const error = run(command);
      if (error) notice({ message: '', entityIds: error.entityIds });
      return error?.message ?? null;
    },
    setTool: (tool) => {
      editor.cancel();
      const { mode, face } = get();
      const finishing = tool === 'tiles' || tool === 'paint';
      if (PLAN_TOOLS.includes(tool) && (mode === '3d' || mode === 'wall')) set({ mode: 'plan' });
      const keep = tool === 'select' || finishing || (mode === 'wall' && face);
      set({ tool, notice: null, held: null, turned: 0, dropping: false, ...(tool === 'item' ? { library: true } : {}), ...(finishing ? { tab: 'finish', finishKind: tool } : {}), ...(finishing || tool === 'select' ? {} : { tab: 'size' }), ...(keep ? {} : { selected: [] }) });
    },
    hold: (definition, dropping = false) => {
      editor.setTool('item');
      set({ held: definition, dropping });
    },
    turnHeld: (quarters) => {
      const { draft, pointer, turned } = get();
      // From the way it stands now, so that the first press always turns it.
      const now = turned === 0 && draft?.kind === 'element' && draft.element.kind === 'item' && draft.element.place.on === 'floor' ? (draft.element.place.rotation * Math.PI) / 180 : turned;
      const next = now + (quarters * Math.PI) / 2;
      // A whole turn is not the same as not having been turned by hand.
      set({ turned: Math.abs(next) < 1e-9 ? Math.PI * 2 : next });
      if (draft && pointer) showHeld(pointer);
    },
    tryHeld: (at) => {
      if (get().tool !== 'item' || !get().held) return;
      const found = at && heldAt(at);
      const result = found && 'commands' in found ? session.preview(asCommand(found.commands)) : null;
      set({ preview: result?.ok ? result.project : null });
    },
    setLibrary: (library) => {
      if (!library && get().tool === 'item') editor.setTool('select');
      set({ library });
    },
    setOptions: (change) => {
      editor.cancel();
      set({ options: { ...get().options, ...change } });
    },
    select: (...items) => {
      const { mode, face } = get();
      const [only] = items;
      const wallId = only?.kind === 'wall' ? only.id : only?.kind === 'opening' ? floor().openings[only.id]?.wallId : undefined;
      // The straight-on view follows a wall chosen from a list.
      const follow = mode === 'wall' && items.length === 1 && wallId && wallId !== face?.wallId;
      set({ selected: items, notice: null, menu: null, dimension: null, ...(follow ? { face: { wallId, side: insideOf(wallId) } } : {}) });
    },
    current: floor,
    setMode: (mode) => {
      editor.cancel();
      const { tool, selected, face } = get();
      if (mode === 'wall') {
        const [only] = selected;
        const wallId = face?.wallId ?? (only?.kind === 'wall' ? only.id : only?.kind === 'opening' ? floor().openings[only.id]?.wallId : undefined) ?? (Object.keys(floor().walls) as WallId[])[0];
        if (!wallId) {
          editor.showNotice('Draw a wall first, then look at it here.');
          return;
        }
        editor.openWall(face?.wallId === wallId ? face : { wallId, side: insideOf(wallId) });
        return;
      }
      set({ mode, ...(mode === '3d' && PLAN_TOOLS.includes(tool) ? { tool: 'select' } : {}) });
    },
    setTab: (tab) => { set({ tab }); },
    setFace: (face) => { set({ face }); },
    openWall: (face) => {
      editor.cancel();
      const { selected, tool } = get();
      const [only] = selected;
      const element = only?.kind === 'element' ? floor().elements[only.id] : undefined;
      const host = only?.kind === 'opening' ? only.id : element?.kind === 'item' && element.place.on === 'opening' ? element.place.openingId : null;
      const onIt = selected.length === 1 && ((host !== null && floor().openings[host]?.wallId === face.wallId) || (element?.kind === 'item' && element.place.on === 'wall' && element.place.wallId === face.wallId));
      set({ mode: 'wall', face, ...(onIt ? {} : { selected: [{ kind: 'wall', id: face.wallId }] }), ...(PLAN_TOOLS.includes(tool) ? { tool: 'select' } : {}) });
    },
    addOpening: ({ wallId, side }, middle, kind) => {
      const opening = newOpening(kind, get().options, floor().walls[wallId]?.thickness, side);
      const wanted = toGrid(middle - opening.width / 2);
      return placeOpening(wallId, kind, placeOnWall(deriveFloor(floor()), wallId, wanted, opening.width) ?? wanted, opening)?.message ?? null;
    },
    pick: (item, { shift, face, middle, at }) => {
      const { tool, selected } = get();
      const current = floor();
      set({ notice: null, menu: null, dimension: null });
      if (tool === 'item') {
        if (at) placeHeld(at, shift);
        else editor.showNotice(HOLD_IT);
        return;
      }
      if (isOpeningTool(tool)) {
        if (face && middle !== undefined) editor.addOpening(face, middle, tool);
        else editor.showNotice(NO_OPENING[tool]);
        return;
      }
      const allowed = item && filter()[categoryOf(current, item)] ? item : null;
      const next = !allowed ? (shift ? [...selected] : []) : shift ? toggle(current, selected, allowed) : tool === 'select' ? withGroups(current, [allowed]) : [allowed];
      set({ selected: next, ...(face ? { face } : {}) });
    },
    tryPlan: (plan) => {
      if (!plan) {
        set({ preview: null, dragging: false, elsewhere: false, notice: null });
        return;
      }
      const result = plan.ok ? session.preview(asCommand(plan.commands)) : null;
      set({ dragging: true, elsewhere: true, preview: result?.ok ? result.project : null });
      if (!plan.ok) notice(plan);
      else notice(result && !result.ok ? result.error : null);
    },
    showNotice: (message) => { set({ notice: { message, entityIds: [] } }); },

    resize: (size) => {
      const first = get().size.width === 0;
      set({ size });
      if (first) editor.fit();
    },
    fit: () => {
      const current = floor();
      const drawn = Object.keys(current.walls).length + Object.keys(current.elements).length > 0 ? current : floorBelow(project(), current.id) ?? current;
      const points: Point[] = [
        ...[...deriveFloor(drawn).walls.values()].flatMap((wall) => wall.outline),
        ...Object.values(drawn.elements).flatMap((element) => outlineOf(drawn, { kind: 'element', id: element.id })),
      ];
      const image = current.underlay;
      const meta = image && imageIn(project(), image.assetId);
      if (image?.visible && meta) {
        for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) points.push(pixelToPlan(image, { x: x * meta.pixelWidth, y: y * meta.pixelHeight }));
      }
      set({ view: fitView(boundsOf(points) ?? EMPTY_BOUNDS, get().size) });
    },
    zoom: (factor, at) => {
      const { size, view } = get();
      set({ view: zoomAt(view, at ?? { x: size.width / 2, y: size.height / 2 }, factor), menu: null, dimension: null });
    },
    panBy: (dx, dy) => { set({ view: pan(get().view, dx, dy), menu: null, dimension: null }); },

    pointerDown: (screen, keys = NONE) => {
      held = keys;
      const state = get();
      const point = toPlan(state.view, screen);
      pressed = screen;
      set({ notice: null, menu: null, dimension: null });
      switch (state.tool) {
        case 'select': {
          const press = { startScreen: screen, start: point, moved: false, command: null };
          const corner = cornerHandles(floor(), state.selected, state.view).find(({ at }) => distance(screen, at) <= CORNER);
          if (corner) {
            drag = { ...press, start: corner.corner, kind: 'corner', items: [...state.selected], id: corner.id, index: corner.index };
            return;
          }
          const box = handles(floor(), state.selected, state.view);
          if (box && distance(screen, box.turn) <= HANDLE) {
            drag = { ...press, kind: 'turn', items: [...state.selected], centre: box.centre };
            return;
          }
          if (box && distance(screen, box.move) <= HANDLE) {
            drag = { ...press, kind: 'items', pressed: null, items: [...state.selected], copy: keys.alt };
            return;
          }
          const items = under(point);
          // Pressing any part of a larger selection moves all of it.
          const grabbed = state.selected.length > 1 ? items.find((item) => item.kind !== 'room' && includes(state.selected, item)) : undefined;
          const target = grabbed ?? items[0] ?? null;
          if (!target || target.kind === 'room') {
            drag = { ...press, kind: 'box', under: target };
            return;
          }
          const already = includes(state.selected, target);
          const chosen = already || keys.shift ? [...state.selected] : withGroups(floor(), [target]);
          if (!already && !keys.shift) set({ selected: chosen });
          lastClick = already ? lastClick : null;
          drag = { ...press, kind: 'items', pressed: target, items: chosen, copy: keys.alt };
          return;
        }
        case 'wall':
        case 'room':
        case 'partition':
        case 'beam':
        case 'platform':
        case 'ceiling': {
          const { draft } = state;
          const kind = drawnBy(state.tool);
          if (kind === null) {
            const roomId = roomAt(floor(), point);
            if (roomId) addArea({ kind: 'room', roomId });
            else editor.showNotice('Click inside a room to cover all of it.');
          } else if (isDrawn(draft)) {
            pressed = null;
            place(draft, drawTarget(draft, snapFor(draft.kind, point, draft.from).point));
          } else {
            const from = snapFor(kind, point).point;
            set({ draft: kind === 'corners' ? { kind, points: [from], from, to: from } : { kind, from, to: from }, typed: ['', ''] });
          }
          return;
        }
        case 'column':
        case 'stair':
          addElement(elementAt(state.tool, snapInside(point).point));
          return;
        case 'door':
        case 'window':
        case 'cutout': {
          const found = openingUnder(point, state.tool);
          if (found) placeOpening(found.wallId, state.tool, found.offset ?? found.wanted, found.opening);
          else editor.showNotice(NO_OPENING[state.tool]);
          return;
        }
        case 'tiles':
        case 'paint': {
          const target = under(point).find((item) => {
            if (item.kind === 'wall' || item.kind === 'room') return true;
            // Seen from above, a floor is what was meant and not the ceiling over it.
            if (item.kind === 'element') return state.tool === 'paint' ? floor().elements[item.id]?.kind !== 'ceiling' : floor().elements[item.id]?.kind === 'platform';
            return state.tool === 'paint' && item.kind === 'opening';
          });
          if (!target) editor.showNotice(state.tool === 'tiles' ? 'Click a room to tile its floor, or a wall to tile that side of it.' : 'Click a room, a wall, an opening, an item or an element to choose its finish.');
          else editor.pick(target, { shift: false, ...(target.kind === 'wall' ? { face: { wallId: target.id, side: sideAt(target.id, point) } } : {}) });
          return;
        }
        case 'item':
          if (state.held) placeHeld(point, keys.shift);
          else editor.showNotice(HOLD_IT);
          return;
        case 'measure': {
          const { draft } = state;
          const measuring = draft?.kind === 'measure' && !draft.done ? draft : null;
          const at = snapPoint(point, { from: measuring?.from }).point;
          set({ draft: measuring ? { ...measuring, to: at, done: true } : { kind: 'measure', from: at, to: at, done: false } });
          return;
        }
        case 'calibrate': {
          const image = floor().underlay;
          if (!image) return;
          const pixel = planToPixel(image, point);
          const { draft } = state;
          set({ draft: draft?.kind === 'calibrate' && !draft.second ? { ...draft, second: pixel } : { kind: 'calibrate', first: pixel, second: null } });
        }
      }
    },

    pointerMove: (screen, keys = NONE) => {
      held = keys;
      const state = get();
      const point = toPlan(state.view, screen);
      set({ pointer: point });

      if (drag) {
        if (!drag.moved && distance(screen, drag.startScreen) < DRAG_START) return;
        drag.moved = true;
        if (drag.kind === 'box') {
          set({ box: { from: drag.start, to: point } });
          return;
        }
        if (drag.items.length === 0) return;
        const binned = drag.kind === 'items' && overBin(screen);
        if (binned) {
          drag.command = null;
          set({ dragging: true, overBin: true, preview: null, snapped: null, notice: null });
          return;
        }
        const { plan, snapped } = dragCommand(drag, point);
        drag.command = plan.ok ? asCommand(plan.commands) : null;
        const result = drag.command && session.preview(drag.command);
        set({ dragging: true, overBin: false, snapped, preview: result?.ok ? result.project : null });
        if (!plan.ok) notice(plan);
        else notice(result && !result.ok ? result.error : null);
        return;
      }

      const { draft } = state;
      const kind = drawnBy(state.tool);
      if (kind) {
        const drawing = isDrawn(draft) ? draft : null;
        const snapped = snapFor(kind, point, drawing?.from);
        set({ snapped, ...(drawing ? { draft: { ...drawing, to: drawTarget(drawing, snapped.point) } } : {}) });
      } else if (state.tool === 'column' || state.tool === 'stair') {
        const snapped = snapInside(point);
        set({ snapped, draft: { kind: 'element', element: elementAt(state.tool, snapped.point) } });
      } else if (state.tool === 'item') {
        showHeld(point);
      } else if (isOpeningTool(state.tool)) {
        const found = openingUnder(point, state.tool);
        const offset = found?.offset ?? null;
        set({ draft: found && offset !== null ? { kind: 'opening', wallId: found.wallId, offset, width: found.opening.width } : null });
      } else if (state.tool === 'measure') {
        const measuring = draft?.kind === 'measure' && !draft.done ? draft : null;
        const snapped = snapPoint(point, { from: measuring?.from });
        set({ snapped, ...(measuring ? { draft: { ...measuring, to: snapped.point } } : {}) });
      } else if (state.tool === 'select') {
        const box = handles(floor(), state.selected, state.view);
        const corner = cornerHandles(floor(), state.selected, state.view).some(({ at }) => distance(screen, at) <= CORNER);
        const over = corner ? 'move' : box && distance(screen, box.turn) <= HANDLE ? 'turn' : box && distance(screen, box.move) <= HANDLE ? 'move' : numberAt(screen) ? 'number' : null;
        if (over !== state.over) set({ over });
      }
    },

    pointerUp: (screen, keys = NONE) => {
      held = keys;
      if (get().dropping) {
        placeHeld(toPlan(get().view, screen), false);
        return;
      }
      if (drag) {
        const gesture = drag;
        const { box, overBin: binned } = get();
        drag = null;
        set({ dragging: false, preview: null, snapped: null, box: null, overBin: false });
        if (!gesture.moved) {
          clickAt(screen, gesture, keys);
        } else if (gesture.kind === 'box') {
          if (box) selectBox(box, keys.shift);
        } else if (binned) {
          deleteSelected();
        } else if (gesture.command) {
          const { command } = gesture;
          const commands = command.type === 'batch' ? command.commands : [command];
          carry({ ok: true, commands }, gesture.kind === 'items' && gesture.copy);
        }
        return;
      }
      // Pressing, dragging and releasing draws in one gesture.
      const { draft } = get();
      if (pressed && isDrawn(draft) && distance(pressed, screen) > DRAG_START * 2) {
        place(draft, drawTarget(draft, snapFor(draft.kind, toPlan(get().view, screen), draft.from).point));
      }
      pressed = null;
    },

    pointerLeave: () => {
      if (!drag) set({ pointer: null, snapped: null, over: null, ...(get().draft?.kind === 'element' ? { draft: null } : {}) });
    },
    doubleClick: () => {
      if (get().tool !== 'select' || get().dimension) return;
      // The second click may have moved on to an item underneath.
      const items = lastClick?.before;
      set({ ...(items && items.length > 0 ? { selected: items } : {}), tab: 'size', detail: get().detail + 1 });
    },
    openMenu: (screen) => {
      editor.cancel();
      if (get().tool !== 'select') editor.setTool('select');
      const items = under(toPlan(get().view, screen));
      const { selected } = get();
      if (!items.some((item) => includes(selected, item))) set({ selected: items[0] ? withGroups(floor(), [items[0]]) : [] });
      set({ menu: screen });
    },
    closeMenu: () => { set({ menu: null }); },

    setTyped: (index, text) => {
      const typed: [string, string] = index === 0 ? [text, get().typed[1]] : [get().typed[0], text];
      set({ typed, notice: null });
      const { draft, pointer } = get();
      if (isDrawn(draft)) {
        const at = pointer ? snapFor(draft.kind, pointer, draft.from).point : draft.to;
        set({ draft: { ...draft, to: drawTarget(draft, at) } });
      }
    },
    submitTyped: () => {
      const { draft, typed } = get();
      if (!isDrawn(draft)) return;
      const values = readTyped(draft.kind);
      if ('error' in values) {
        editor.showNotice(values.error);
        return;
      }
      if (typed.every((text) => text.trim() === '')) {
        if (draft.kind === 'corners') closeCorners(draft);
        else editor.cancel();
        return;
      }
      place(draft, draft.to);
    },
    calibrate: (text) => {
      const { draft } = get();
      if (draft?.kind !== 'calibrate' || !draft.second) return;
      const length = parseLength(text, project().settings.displayUnit);
      if (length === null) {
        editor.showNotice('Enter a length, such as 3000 or 3 m.');
        return;
      }
      if (!run({ type: 'image.calibrate', floorId: get().floorId, first: draft.first, second: draft.second, distance: length })) {
        set({ draft: null, tool: 'select', selected: [{ kind: 'image' }] });
        editor.fit();
      }
    },

    cancel: () => {
      drag = null;
      pressed = null;
      set({ draft: null, preview: null, dragging: false, dropping: false, elsewhere: false, snapped: null, typed: ['', ''], notice: null, box: null, overBin: false, menu: null, dimension: null });
    },
    escape: () => {
      const { draft, tool, menu, dimension, message, notice: shown } = get();
      const busy = drag !== null || (draft !== null && draft.kind !== 'opening' && draft.kind !== 'element') || menu !== null || dimension !== null;
      editor.cancel();
      if (busy) return;
      if (tool !== 'select') editor.setTool('select');
      else if (message ?? shown) set({ message: null });
      else set({ selected: [] });
    },
    act,
    key: (press) => {
      const { tool, dragging, held: thing } = get();
      if (tool === 'item' && thing && press.shift && !press.mod && !press.alt && /^[<>,.]$/.test(press.key)) {
        editor.turnHeld(press.key === '<' || press.key === ',' ? 1 : -1);
        return true;
      }
      const action = dragging ? undefined : actionForKey(press, context());
      // Drawing tools have no selection, so only actions that do not need one apply to them.
      if (!action || (tool !== 'select' && get().draft)) return false;
      act(action.id);
      return true;
    },
    nudge: (x, y, keys) => {
      const { selected } = get();
      if (selected.length === 0 || drag) return;
      const step = keys.alt ? 1 : project().settings.gridSpacing * (keys.shift ? 10 : 1);
      const { mode, face } = get();
      const [only] = selected;
      const opening = selected.length === 1 && only?.kind === 'opening' ? floor().openings[only.id] : undefined;
      if (mode === 'wall' && face && opening) {
        // Seen from the left side, the wall runs from right to left.
        carry(single({
          type: 'opening.update', floorId: floor().id, openingId: opening.id,
          ...(x === 0 ? { sill: Math.max(0, opening.sill + y * step) } : { offset: Math.max(0, opening.offset + x * step * (face.side === 'left' ? -1 : 1)) }),
        }));
        return;
      }
      const element = selected.length === 1 && only?.kind === 'element' ? floor().elements[only.id] : undefined;
      if (mode === 'wall' && element?.kind === 'item' && (element.place.on === 'wall' || element.place.on === 'opening')) {
        carry(single({ type: 'element.set', floorId: floor().id, element: slideItem(floor(), element, x * step * (face?.side === 'left' ? -1 : 1), y * step, null) }));
        return;
      }
      carry(planMove(floor(), selected, { x: x * step, y: y * step }));
    },
    carry: (plan, selectNew) => carry(plan, selectNew)?.message ?? null,
    addRoom: (segments, { thickness, height, area }) => {
      const command: Command = { type: 'walls.add', floorId: get().floorId, segments, thickness, height };
      const known = new Set(activeRooms(floor()).keys());
      const added = (from: Project) => [...activeRooms(floorOf(from))].filter(([id]) => !known.has(id));
      const result = session.preview(command);
      if (!result.ok) return editor.runFromField(command);
      const [room, second] = added(result.project);
      const perimeter = segments.reduce((sum, { from, to }) => sum + distance(from, to), 0);
      if (!room || second || Math.abs(room[1].netArea - area) > EPS_LENGTH * perimeter) {
        return 'Walls already on the plan would change the size of this room. Choose another place for it.';
      }
      const error = editor.runFromField(command);
      if (error) return error;
      set({ tool: 'select', selected: added(project()).map(([id]) => ({ kind: 'room', id })) });
      editor.fit();
      return null;
    },
    ask: (question) => { set({ question }); },
    answer: (yes) => {
      const { question } = get();
      set({ question: null });
      if (yes && question) remove(question);
    },
    commitDimension: (text) => {
      const { dimension } = get();
      if (!dimension) return null;
      const unit = project().settings.displayUnit;
      const value = parseLength(text, unit);
      if (value === null) return 'Enter a length, such as 3000 or 3 m.';
      const error = editor.runFromField(dimension.command(value));
      if (!error) set({ dimension: null });
      return error;
    },
    closeDimension: () => { set({ dimension: null }); },
  };

  function showHeld(point: Point) {
    const found = heldAt(point);
    set({ snapped: null, draft: 'element' in found ? { kind: 'element', element: found.element } : null });
  }

  /** A press and release in one place: chooses, adds, removes, or goes to the next item down. */
  function clickAt(screen: Point, gesture: Gesture, keys: Held) {
    const current = floor();
    const { selected } = get();
    const pressed = gesture.kind === 'box' ? gesture.under : gesture.kind === 'items' ? gesture.pressed : null;
    if (gesture.kind === 'turn' || gesture.kind === 'corner' || (gesture.kind === 'items' && !pressed)) return;
    if (!keys.shift) {
      const dimension = numberAt(screen);
      if (dimension) {
        set({ dimension });
        return;
      }
    }
    if (keys.shift) {
      if (pressed) set({ selected: toggle(current, selected, pressed) });
      return;
    }
    const again = lastClick !== null && distance(lastClick.screen, screen) < DRAG_START;
    const items = under(gesture.start);
    const now = items.find((item) => includes(selected, item)) ?? null;
    const next = again && now ? nextUnder(items, now) : pressed;
    const chosen = next ? withGroups(current, [next]) : [];
    lastClick = { screen, before: again ? selected : chosen };
    set({ selected: chosen });
  }

  function selectBox({ from, to }: { from: Point; to: Point }, adding: boolean) {
    const current = floor();
    const bounds: Bounds = { minX: Math.min(from.x, to.x), maxX: Math.max(from.x, to.x), minY: Math.min(from.y, to.y), maxY: Math.max(from.y, to.y) };
    const found = withGroups(current, itemsInBox(current, bounds, to.x >= from.x ? 'inside' : 'touching', filter()));
    const kept = adding ? get().selected.filter((item) => item.kind !== 'vertex' && item.kind !== 'image' && !includes(found, item)) : [];
    set({ selected: [...kept, ...found] });
  }
  return editor;
}

/** The lowest floor at or above the zero level, or the highest one if all are below it. */
function groundFloor(project: Project): FloorId {
  const id = project.floorOrder.find((each) => (project.floors[each]?.elevation ?? 0) >= 0) ?? project.floorOrder.at(-1);
  if (!id) throw new Error('The project has no floor.');
  return id;
}

export function floorBelow(project: Project, id: FloorId): Floor | null {
  const below = project.floorOrder[project.floorOrder.indexOf(id) - 1];
  return (below && project.floors[below]) ?? null;
}

/** Follows the change: a new floor, or the one floor that an undo or redo altered. */
function floorToShow(before: Project, after: Project, shown: FloorId): FloorId {
  if (!after.floors[shown]) {
    const index = Math.max(0, before.floorOrder.indexOf(shown) - 1);
    return after.floorOrder[Math.min(index, after.floorOrder.length - 1)] ?? groundFloor(after);
  }
  const changed = after.floorOrder.filter((id) => after.floors[id] !== before.floors[id]);
  const [only] = changed;
  return only && changed.length === 1 ? only : shown;
}

function isOnWall(floor: Floor, point: Point): boolean {
  return [...deriveFloor(floor).walls.values()].some((wall) => nearestOnSegment(point, wall.start, wall.end).gap <= MERGE_DISTANCE);
}

/** One line describing the plan, for the status bar and screen readers. */
export function describePlan(floor: Floor): string {
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const items = Object.values(floor.elements).filter((element) => element.kind === 'item').length;
  const elements = Object.keys(floor.elements).length - items;
  return [
    count(Object.keys(floor.walls).length, 'wall'),
    count(Object.keys(floor.openings).length, 'opening'),
    count(activeRooms(floor).size, 'room'),
    ...(elements > 0 ? [count(elements, 'element')] : []),
    ...(items > 0 ? [count(items, 'item')] : []),
  ].join(', ');
}

export const asCommand = (commands: SingleCommand[]): Command => {
  const [only] = commands;
  return only && commands.length === 1 ? only : { type: 'batch', commands };
};
const single = (command: SingleCommand): Plan => ({ ok: true, commands: [command] });
const pickOf = ({ commands, summary }: Pick<Question, 'commands' | 'summary'>) => ({ commands, summary });

export const HANDLE = 14; // pixels
const CORNER = 9;
/** Handles on the corners of one chosen element, on the screen. */
export function cornerHandles(floor: Floor, selected: readonly Selection[], view: View): { id: ElementId; index: number; corner: Point; at: Point }[] {
  const [only] = selected;
  const element = only?.kind === 'element' && selected.length === 1 ? floor.elements[only.id] : undefined;
  return element && !element.locked ? cornersOf(element).map((corner, index) => ({ id: element.id, index, corner, at: toScreen(view, corner) })) : [];
}
/** Places for the move and turn handles above a room, an element or several items, on the screen. */
export function handles(floor: Floor, selected: readonly Selection[], view: View): { move: Point; turn: Point; centre: Point } | null {
  const [only] = selected;
  if (!only || (selected.length === 1 && only.kind !== 'room' && !(only.kind === 'element' && turnable(floor, selected).length > 0))) return null;
  const box = boundsOfItems(floor, selected);
  if (!box) return null;
  const top = toScreen(view, { x: (box.minX + box.maxX) / 2, y: box.maxY });
  return { move: { x: top.x - 18, y: top.y - 26 }, turn: { x: top.x + 18, y: top.y - 26 }, centre: centreOf(box) };
}

/** The question asked before a floor is deleted. */
export function floorQuestion(floor: Floor): Question {
  return {
    title: `Delete ${floor.name}?`, detail: `This deletes the floor and everything on it: ${describePlan(floor)}. You can undo this until you close the project.`,
    action: 'Delete floor', commands: [{ type: 'floor.delete', floorId: floor.id }], summary: `Deleted ${floor.name}`,
  };
}
