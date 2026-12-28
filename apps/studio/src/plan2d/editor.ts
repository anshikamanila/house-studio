import {
  EPS_LENGTH, MERGE_DISTANCE, along, boundsOf, deriveFloor, distance, dot, hitTest, insideRings, leftOf, nearest, nearestOnSegment, pixelToPlan, placeOnWall,
  planToPixel, snap, subtract, type Point, type SnapResult,
} from '@house/geometry';
import {
  activeRooms, formatLength, parseLength, positionAlong,
  type Command, type CommandError, type Floor, type FloorId, type OpeningId, type Project, type RoomId, type Vertex, type VertexId, type WallId,
} from '@house/model';
import { createStore, type StoreApi } from 'zustand';
import type { Preferences } from '../state/preferences.ts';
import type { Session } from '../state/session.ts';
import { roomSegments, roomTarget, wallTarget, type Typed } from './targets.ts';
import { fitView, pan, toPlan, zoomAt, type Size, type View } from './view.ts';

export type Tool = 'select' | 'wall' | 'room' | 'door' | 'window' | 'calibrate';
export type Selection =
  | { kind: 'wall'; id: WallId }
  | { kind: 'vertex'; id: VertexId }
  | { kind: 'opening'; id: OpeningId }
  | { kind: 'room'; id: RoomId }
  | { kind: 'image' };

export type Draft =
  | { kind: 'wall' | 'room'; from: Point; to: Point }
  | { kind: 'opening'; wallId: WallId; offset: number; width: number }
  | { kind: 'calibrate'; first: Point; second: Point | null }; // image pixels

type DragTarget = Exclude<Selection, { kind: 'room' }>;
interface Drag {
  target: DragTarget;
  startScreen: Point;
  start: Point;
  moved: boolean;
  command: Command | null;
}

export interface EditorState {
  /** The floor being shown and edited. */
  floorId: FloorId;
  tool: Tool;
  selection: Selection | null;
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
  notice: { message: string; entityIds: string[] } | null;
}

export interface Editor {
  store: StoreApi<EditorState>;
  /** Shows another floor, keeping the view so that floors line up. */
  setFloor: (id: FloorId) => void;
  /** A viewer pans instead of drawing or selecting. */
  readOnly: boolean;
  setTool: (tool: Tool) => void;
  select: (selection: Selection | null) => void;
  resize: (size: Size) => void;
  fit: () => void;
  zoom: (factor: number, at?: Point) => void;
  panBy: (dx: number, dy: number) => void;
  pointerDown: (screen: Point) => void;
  pointerMove: (screen: Point) => void;
  pointerUp: (screen: Point) => void;
  pointerLeave: () => void;
  setTyped: (index: 0 | 1, text: string) => void;
  /** Places the wall or room using the typed values, or ends drawing if there are none. */
  submitTyped: () => void;
  calibrate: (text: string) => void;
  cancel: () => void;
  deleteSelection: () => void;
  run: (command: Command) => CommandError | null;
  /** Like `run`, for a field that shows the reason itself. What is in the way is still marked on the plan. */
  runFromField: (command: Command) => string | null;
  showNotice: (message: string) => void;
}

const TOLERANCE = 9; // pixels
const DRAG_START = 3; // pixels
export const OPENING_DEFAULTS = {
  door: { width: 900, height: 2100, sill: 0 },
  window: { width: 1200, height: 1200, sill: 900 },
};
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
    tool: 'select', selection: null, view: { scale: 0.08, x: 100, y: 700 }, size: { width: 0, height: 0 }, pointer: null, snapped: null,
    draft: null, typed: ['', ''], preview: null, dragging: false, notice: null,
  }));
  const { getState: get, setState: set } = store;
  let drag: Drag | null = null;
  let pressed: Point | null = null; // screen position of a press that may become a drag-to-draw

  const tolerance = () => TOLERANCE / get().view.scale;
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
    const { selection } = get();
    if (selection && !exists(floor(), selection)) set({ selection: null });
  }
  // Undo and redo also change the project.
  session.store.subscribe((now, before) => {
    if (now.history === before.history) return;
    const next = floorToShow(before.history.project, now.history.project, get().floorId);
    if (next === get().floorId) dropStaleSelection();
    else editor.setFloor(next);
  });

  /** Corners of the floor below, while it is shown, so that walls can be drawn directly above others. */
  function cornersBelow(): Vertex[] {
    const below = preferences.getState().below ? floorBelow(project(), get().floorId) : null;
    return below ? Object.values(below.vertices) : [];
  }

  function snapPoint(point: Point, options: { from?: Point | undefined; without?: VertexId } = {}): SnapResult {
    const current = floor();
    const derived = deriveFloor(current);
    const { without } = options;
    return snap({
      point,
      tolerance: tolerance(),
      vertices: [...Object.values(current.vertices).filter((vertex) => vertex.id !== without), ...cornersBelow()],
      walls: [...derived.walls.values()].filter((wall) => {
        const stored = current.walls[wall.id as WallId];
        return !without || (stored?.startId !== without && stored?.endId !== without);
      }),
      gridSpacing: project().settings.gridSpacing,
      enabled: preferences.getState().snap,
      from: options.from,
    });
  }

  // ---- Drawing -------------------------------------------------------------

  /** Reads the typed fields. Returns null for a field that is empty, or an error if one cannot be read. */
  function readTyped(kind: 'wall' | 'room'): Typed | { error: string } {
    const unit = project().settings.displayUnit;
    const [a, b] = get().typed.map((text) => text.trim());
    const first = a ? parseLength(a, unit) : null;
    let second: number | null = null;
    if (b) second = kind === 'room' ? parseLength(b, unit) : /^[+-]?\d*\.?\d+$/.test(b) ? Number(b) : null;
    if ((a && (first === null || first <= 0)) || (b && kind === 'room' && (second === null || second <= 0))) return { error: 'Enter a length, such as 3000 or 3 m.' };
    if (b && second === null) return { error: 'Enter an angle in degrees, such as 90.' };
    return { first, second };
  }

  function drawTarget(draft: Extract<Draft, { kind: 'wall' | 'room' }>, pointer: Point): Point {
    const typed = readTyped(draft.kind);
    if ('error' in typed) return pointer;
    return draft.kind === 'wall'
      ? wallTarget(draft.from, pointer, typed)
      : roomTarget(floor(), draft.from, pointer, typed, project().settings.defaultWallThickness);
  }

  function place(draft: Extract<Draft, { kind: 'wall' | 'room' }>, to: Point) {
    const { defaultWallThickness: thickness, defaultWallHeight: height } = project().settings;
    const segments = draft.kind === 'wall' ? [{ from: draft.from, to }] : roomSegments(draft.from, to);
    const before = floor();
    const command: Command = { type: 'walls.add', floorId: before.id, segments, thickness, height };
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
    set({ draft: ends ? null : { kind: 'wall', from, to: from }, typed: ['', ''], snapped: null });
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

  function openingUnder(point: Point, kind: 'door' | 'window') {
    const current = floor();
    const derived = deriveFloor(current);
    const wall = nearest([...derived.walls.values()], (each) => nearestOnSegment(point, each.start, each.end).gap - each.thickness / 2, tolerance());
    if (!wall) return null;
    const { width } = OPENING_DEFAULTS[kind];
    const wanted = toGrid(positionAlong(wall, point) - width / 2);
    return { wallId: wall.id as WallId, width, wanted, offset: placeOnWall(derived, wall.id, wanted, width) };
  }

  const toGrid = (value: number) => {
    const { gridSpacing } = project().settings;
    return preferences.getState().snap.grid ? Math.round(value / gridSpacing) * gridSpacing : value;
  };

  // ---- Dragging ------------------------------------------------------------

  function dragCommand({ target, start }: Drag, point: Point): { command: Command; snapped: SnapResult | null } | null {
    const current = floor();
    const derived = deriveFloor(current);
    const offset = subtract(point, start);
    switch (target.kind) {
      case 'vertex': {
        const vertex = current.vertices[target.id];
        if (!vertex) return null;
        const snapped = snapPoint({ x: vertex.x + offset.x, y: vertex.y + offset.y }, { without: target.id });
        return { snapped, command: { type: 'vertex.move', floorId: current.id, vertexId: target.id, to: snapped.point } };
      }
      case 'wall': {
        const wall = derived.walls.get(target.id);
        if (!wall) return null;
        const normal = leftOf(wall.direction);
        return { snapped: null, command: { type: 'wall.move', floorId: current.id, wallId: target.id, sideways: snapSideways(wall.start, normal, dot(offset, normal)) } };
      }
      case 'opening': {
        const opening = derived.openings.get(target.id);
        if (!opening) return null;
        const wanted = toGrid(opening.offset + dot(offset, opening.wall.direction));
        const placed = placeOnWall(derived, opening.wall.id, wanted, opening.width, target.id);
        return { snapped: null, command: { type: 'opening.update', floorId: current.id, openingId: target.id, offset: placed ?? opening.offset } };
      }
      case 'image':
        if (!current.underlay) return null;
        return {
          snapped: null,
          command: { type: 'image.update', floorId: current.id, origin: { x: current.underlay.origin.x + offset.x, y: current.underlay.origin.y + offset.y } },
        };
    }
  }

  /** Lines a moving wall up with other corners, or puts it on the grid if it runs along an axis. */
  function snapSideways(start: Point, normal: Point, wanted: number): number {
    const { snap: enabled } = preferences.getState();
    if (enabled.alignment) {
      const levels = [...Object.values(floor().vertices), ...cornersBelow()].map((vertex) => dot(subtract(vertex, start), normal)).filter((level) => Math.abs(level) > EPS_LENGTH);
      const level = nearest(levels, (each) => Math.abs(each - wanted), tolerance());
      if (level !== undefined) return level;
    }
    if (!enabled.grid) return wanted;
    const moved = along(start, normal, wanted);
    if (Math.abs(normal.x) > 1 - 1e-9) return (toGrid(moved.x) - start.x) * Math.sign(normal.x);
    if (Math.abs(normal.y) > 1 - 1e-9) return (toGrid(moved.y) - start.y) * Math.sign(normal.y);
    return toGrid(wanted);
  }

  function pick(point: Point): Selection | null {
    const current = floor();
    const derived = deriveFloor(current);
    const hit = hitTest(current, derived, point, tolerance());
    if (hit?.kind === 'vertex') return { kind: 'vertex', id: hit.id as VertexId };
    if (hit?.kind === 'opening') return { kind: 'opening', id: hit.id as OpeningId };
    if (hit?.kind === 'wall') return { kind: 'wall', id: hit.id as WallId };
    const room = [...activeRooms(current)].find(([, each]) => insideRings(point, each.net));
    if (room) return { kind: 'room', id: room[0] };
    const image = current.underlay;
    const meta = image && project().assets[image.assetId];
    if (image?.visible && !image.locked && meta) {
      const pixel = planToPixel(image, point);
      if (pixel.x >= 0 && pixel.y >= 0 && pixel.x <= meta.pixelWidth && pixel.y <= meta.pixelHeight) return { kind: 'image' };
    }
    return null;
  }

  const editor: Editor = {
    store,
    readOnly,
    setFloor: (id) => {
      editor.cancel();
      set({ floorId: id, selection: null, ...(get().tool === 'calibrate' ? { tool: 'select' } : {}) });
    },
    run,
    runFromField: (command) => {
      const error = run(command);
      if (error) notice({ message: '', entityIds: error.entityIds });
      return error?.message ?? null;
    },
    setTool: (tool) => {
      editor.cancel();
      set({ tool, notice: null, ...(tool === 'select' ? {} : { selection: null }) });
    },
    select: (selection) => { set({ selection, notice: null }); },
    showNotice: (message) => { set({ notice: { message, entityIds: [] } }); },

    resize: (size) => {
      const first = get().size.width === 0;
      set({ size });
      if (first) editor.fit();
    },
    fit: () => {
      const current = floor();
      const drawn = Object.keys(current.walls).length > 0 ? current : floorBelow(project(), current.id) ?? current;
      const points: Point[] = [...deriveFloor(drawn).walls.values()].flatMap((wall) => wall.outline);
      const image = current.underlay;
      const meta = image && project().assets[image.assetId];
      if (image?.visible && meta) {
        for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) points.push(pixelToPlan(image, { x: x * meta.pixelWidth, y: y * meta.pixelHeight }));
      }
      set({ view: fitView(boundsOf(points) ?? EMPTY_BOUNDS, get().size) });
    },
    zoom: (factor, at) => {
      const { size, view } = get();
      set({ view: zoomAt(view, at ?? { x: size.width / 2, y: size.height / 2 }, factor) });
    },
    panBy: (dx, dy) => { set({ view: pan(get().view, dx, dy) }); },

    pointerDown: (screen) => {
      const state = get();
      const point = toPlan(state.view, screen);
      pressed = screen;
      set({ notice: null });
      switch (state.tool) {
        case 'select': {
          const target = pick(point);
          set({ selection: target });
          drag = target && target.kind !== 'room' ? { target, startScreen: screen, start: point, moved: false, command: null } : null;
          return;
        }
        case 'wall':
        case 'room': {
          const { draft } = state;
          if (draft?.kind === state.tool) {
            pressed = null;
            place(draft, drawTarget(draft, snapPoint(point, { from: draft.kind === 'wall' ? draft.from : undefined }).point));
          } else {
            const from = snapPoint(point).point;
            set({ draft: { kind: state.tool, from, to: from }, typed: ['', ''] });
          }
          return;
        }
        case 'door':
        case 'window': {
          const kind = state.tool;
          const found = openingUnder(point, kind);
          if (!found) {
            editor.showNotice(`Click on a wall to place a ${kind}.`);
            return;
          }
          const before = new Set(Object.keys(floor().openings));
          const error = run({ type: 'opening.add', floorId: get().floorId, wallId: found.wallId, kind, offset: Math.max(0, found.offset ?? found.wanted), ...OPENING_DEFAULTS[kind] });
          const added = Object.values(floor().openings).find((opening) => !before.has(opening.id));
          if (!error && added) set({ tool: 'select', selection: { kind: 'opening', id: added.id }, draft: null });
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

    pointerMove: (screen) => {
      const state = get();
      const point = toPlan(state.view, screen);
      set({ pointer: point });

      if (drag) {
        if (!drag.moved && distance(screen, drag.startScreen) < DRAG_START) return;
        drag.moved = true;
        const next = dragCommand(drag, point);
        if (!next) return;
        drag.command = next.command;
        const result = session.preview(next.command);
        set({ dragging: true, snapped: next.snapped, preview: result.ok ? result.project : null });
        notice(result.ok ? null : result.error);
        return;
      }

      const { draft } = state;
      if (state.tool === 'wall' || state.tool === 'room') {
        const drawing = draft?.kind === state.tool ? draft : null;
        const snapped = snapPoint(point, { from: drawing?.kind === 'wall' ? drawing.from : undefined });
        set({ snapped, ...(drawing ? { draft: { ...drawing, to: drawTarget(drawing, snapped.point) } } : {}) });
      } else if (state.tool === 'door' || state.tool === 'window') {
        const found = openingUnder(point, state.tool);
        const offset = found?.offset ?? null;
        set({ draft: found && offset !== null ? { kind: 'opening', wallId: found.wallId, offset, width: found.width } : null });
      }
    },

    pointerUp: (screen) => {
      if (drag) {
        const { moved, command } = drag;
        drag = null;
        set({ dragging: false, preview: null, snapped: null });
        if (moved && command) run(command);
        return;
      }
      // Pressing, dragging and releasing draws in one gesture.
      const { draft } = get();
      if (pressed && (draft?.kind === 'wall' || draft?.kind === 'room') && distance(pressed, screen) > DRAG_START * 2) {
        const point = toPlan(get().view, screen);
        place(draft, drawTarget(draft, snapPoint(point, { from: draft.kind === 'wall' ? draft.from : undefined }).point));
      }
      pressed = null;
    },

    pointerLeave: () => {
      if (!drag) set({ pointer: null, snapped: null });
    },

    setTyped: (index, text) => {
      const typed: [string, string] = index === 0 ? [text, get().typed[1]] : [get().typed[0], text];
      set({ typed, notice: null });
      const { draft, pointer } = get();
      if (draft?.kind === 'wall' || draft?.kind === 'room') {
        const at = pointer ? snapPoint(pointer, { from: draft.kind === 'wall' ? draft.from : undefined }).point : draft.to;
        set({ draft: { ...draft, to: drawTarget(draft, at) } });
      }
    },
    submitTyped: () => {
      const { draft, typed } = get();
      if (draft?.kind !== 'wall' && draft?.kind !== 'room') return;
      const values = readTyped(draft.kind);
      if ('error' in values) {
        editor.showNotice(values.error);
        return;
      }
      if (typed.every((text) => text.trim() === '')) {
        editor.cancel();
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
        set({ draft: null, tool: 'select', selection: { kind: 'image' } });
        editor.fit();
      }
    },

    cancel: () => {
      drag = null;
      pressed = null;
      set({ draft: null, preview: null, dragging: false, snapped: null, typed: ['', ''], notice: null });
    },
    deleteSelection: () => {
      const { selection } = get();
      switch (selection?.kind) {
        case 'wall':
          run({ type: 'wall.delete', floorId: get().floorId, wallId: selection.id });
          return;
        case 'opening':
          run({ type: 'opening.delete', floorId: get().floorId, openingId: selection.id });
          return;
        case 'vertex':
          run({ type: 'vertex.join', floorId: get().floorId, vertexId: selection.id });
          return;
        case 'room':
          editor.showNotice('A room exists because walls enclose it. Delete a wall to open it.');
          return;
        case 'image':
          run({ type: 'image.remove', floorId: get().floorId });
          return;
        case undefined:
      }
    },
  };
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

export function exists(floor: Floor, selection: Selection): boolean {
  switch (selection.kind) {
    case 'wall': return selection.id in floor.walls;
    case 'vertex': return selection.id in floor.vertices;
    case 'opening': return selection.id in floor.openings;
    case 'room': return activeRooms(floor).has(selection.id);
    case 'image': return floor.underlay !== null;
  }
}

/** One line describing the plan, for the status bar and screen readers. */
export function describePlan(floor: Floor): string {
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  return [
    count(Object.keys(floor.walls).length, 'wall'),
    count(Object.keys(floor.openings).length, 'opening'),
    count(activeRooms(floor).size, 'room'),
  ].join(', ');
}

/** A length for reading, to 0.1 mm. Editable fields use formatLength, which hides nothing. */
export const showLength = (mm: number, unit: Project['settings']['displayUnit']) => formatLength(Math.round(mm * 10) / 10, unit);
