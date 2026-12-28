import {
  add, deriveFloor, distance, faceOf, leftOf, midpoint, pixelToPlan, scale, subtract, unit,
  type DerivedFloor, type DerivedOpening, type Point,
} from '@house/geometry';
import { boundsOfItems, exists, outlineOf, type Selection } from '@house/interaction';
import { activeRooms, areaText, lengthText, showLength, type DisplayUnit, type Floor, type OpeningId, type Project, type VertexId } from '@house/model';
import { surfacesOf } from '@house/finishes';
import { paintSurface } from '../materials/paint.ts';
import type { Preferences } from '../state/preferences.ts';
import { dimensionsOf, spacesBeside } from './dimensions.ts';
import { handles, type Draft, type EditorState } from './editor.ts';
import { clearSize } from './targets.ts';
import { toPlan, toScreen, type Size, type View } from './view.ts';

type Context = CanvasRenderingContext2D;
export interface Colours {
  sheet: string; ink: string; soft: string; wall: string; grid: string; gridMajor: string; room: string; below: string; belowLine: string; accent: string; danger: string; action: string;
}

export function readColours(): Colours {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(`--${name}`).trim();
  return {
    sheet: read('paper'), ink: read('ink'), soft: read('ink-soft'), wall: read('wall'), grid: read('grid'), gridMajor: read('grid-major'),
    room: read('room'), below: read('below'), belowLine: read('below-line'), accent: read('accent'), danger: read('danger'), action: read('action'),
  };
}

const FONT = "'Hanken Grotesk Variable', system-ui, sans-serif";

export interface Scene {
  project: Project;
  floor: Floor;
  /** The floor below, if it is to be shown as an outline. */
  below: Floor | null;
  view: View;
  size: Size;
  colours: Colours;
  image: CanvasImageSource | null;
  grid: boolean;
  dimensions: boolean;
  finishes: boolean;
  show: Preferences['show'];
}

/** Draws the plan itself. Every shape comes from deriveFloor. */
export function drawPlan(ctx: Context, scene: Scene) {
  const { floor, view, colours } = scene;
  const derived = deriveFloor(floor);
  if (floor.underlay?.visible && scene.image) drawImage(ctx, scene, scene.image);
  if (scene.grid) drawGrid(ctx, scene);

  ctx.fillStyle = colours.room;
  ctx.globalAlpha = 0.55;
  for (const room of derived.rooms) {
    if (room.tooNarrow || !scene.show.rooms) continue;
    ctx.beginPath();
    for (const ring of room.net) trace(ctx, view, ring);
    ctx.fill('evenodd');
  }
  ctx.globalAlpha = 1;
  const finishes = scene.finishes ? surfacesOf(floor) : [];
  if (scene.show.rooms) for (const surface of finishes) if (surface.on === 'floor') paintSurface(ctx, view, scene.project, floor, surface);
  if (scene.below) drawBelow(ctx, view, scene.below, colours);

  ctx.beginPath();
  for (const wall of derived.walls.values()) trace(ctx, view, wall.outline);
  ctx.fillStyle = colours.wall;
  if (scene.show.walls) ctx.fill();
  ctx.strokeStyle = colours.wall; // covers hairline seams between neighbouring outlines
  ctx.lineWidth = 0.75;
  if (scene.show.walls) ctx.stroke();

  // A wall shows the colour of each finished side along its edge.
  if (scene.show.walls) {
    ctx.lineWidth = Math.min(4, Math.max(2, 40 * view.scale));
    for (const surface of finishes) {
      for (const ref of surface.on === 'wall' ? surface.refs : []) {
        const wall = ref.on === 'wall' ? derived.walls.get(ref.wallId) : undefined;
        if (!wall || ref.on !== 'wall') continue;
        const face = faceOf(wall, ref.side);
        ctx.strokeStyle = scene.project.materials[surface.finish.materialId]?.colour ?? colours.wall;
        line(ctx, view, [face.origin, add(face.origin, scale(face.direction, face.length))]);
      }
    }
  }

  for (const opening of derived.openings.values()) {
    if (scene.show[floor.openings[opening.id as OpeningId]?.kind === 'door' ? 'doors' : 'windows']) drawOpening(ctx, scene, opening);
  }
  if (scene.dimensions) drawDimensions(ctx, scene);
  if (scene.show.rooms) drawRoomLabels(ctx, scene, derived);
}

/** A faint, dashed outline that cannot be mistaken for walls on this floor. */
function drawBelow(ctx: Context, view: View, below: Floor, colours: Colours) {
  ctx.beginPath();
  for (const wall of deriveFloor(below).walls.values()) trace(ctx, view, wall.outline);
  ctx.save();
  ctx.strokeStyle = colours.belowLine;
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.stroke();
  ctx.fillStyle = colours.below; // filling afterwards hides the lines between joined walls
  ctx.fill();
  ctx.restore();
}

function trace(ctx: Context, view: View, ring: readonly Point[], close = true) {
  ring.forEach((point, index) => {
    const p = toScreen(view, point);
    if (index === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  if (close) ctx.closePath();
}

function line(ctx: Context, view: View, points: readonly Point[]) {
  ctx.beginPath();
  trace(ctx, view, points, false);
  ctx.stroke();
}

function drawImage(ctx: Context, { floor, view, project }: Scene, image: CanvasImageSource) {
  const { underlay } = floor;
  const meta = underlay && project.assets[underlay.assetId];
  if (!meta) return;
  const corner = toScreen(view, pixelToPlan(underlay, { x: 0, y: 0 }));
  const size = underlay.mmPerPixel * view.scale;
  ctx.save();
  ctx.globalAlpha = underlay.opacity;
  ctx.translate(corner.x, corner.y);
  ctx.rotate(-underlay.rotation);
  ctx.drawImage(image, 0, 0, meta.pixelWidth * size, meta.pixelHeight * size);
  ctx.restore();
}

function drawGrid(ctx: Context, { project, view, size, colours }: Scene) {
  // Skip lines that would be too close together to read.
  let spacing = project.settings.gridSpacing;
  while (spacing * view.scale < 9) spacing *= spacing * view.scale < 1.8 ? 10 : 5;
  const a = toPlan(view, { x: 0, y: size.height });
  const b = toPlan(view, { x: size.width, y: 0 });
  ctx.lineWidth = 1;
  for (const major of [false, true]) {
    const step = major ? spacing * 10 : spacing;
    ctx.strokeStyle = major ? colours.gridMajor : colours.grid;
    ctx.beginPath();
    for (let i = Math.ceil(a.x / step); i * step <= b.x; i += 1) {
      const x = Math.round(toScreen(view, { x: i * step, y: 0 }).x) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size.height);
    }
    for (let i = Math.ceil(a.y / step); i * step <= b.y; i += 1) {
      const y = Math.round(toScreen(view, { x: 0, y: i * step }).y) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(size.width, y);
    }
    ctx.stroke();
  }
}

function drawOpening(ctx: Context, { floor, view, colours }: Scene, opening: DerivedOpening) {
  const stored = floor.openings[opening.id as OpeningId];
  if (!stored) return;
  const { leftNear, leftFar, rightNear, rightFar } = opening;
  ctx.beginPath();
  trace(ctx, view, [leftNear, leftFar, rightFar, rightNear]);
  ctx.fillStyle = colours.sheet;
  ctx.fill();
  ctx.strokeStyle = colours.wall;
  ctx.lineWidth = 1;
  if (stored.kind === 'window') {
    ctx.stroke();
    line(ctx, view, [midpoint(leftNear, rightNear), midpoint(leftFar, rightFar)]);
    return;
  }
  line(ctx, view, [leftNear, rightNear]);
  line(ctx, view, [leftFar, rightFar]);
  // The leaf stands open at a right angle, and an arc shows its path to the other side.
  const [near, far] = stored.swingSide === 'left' ? [leftNear, leftFar] : [rightNear, rightFar];
  const [hinge, latch] = stored.hinge === 'start' ? [near, far] : [far, near];
  const out = scale(leftOf(opening.wall.direction), stored.swingSide === 'left' ? 1 : -1);
  const closed = unit(subtract(latch, hinge));
  const arc = Array.from({ length: 17 }, (_, index) => {
    const angle = (index / 16) * (Math.PI / 2);
    return add(hinge, add(scale(out, Math.cos(angle) * opening.width), scale(closed, Math.sin(angle) * opening.width)));
  });
  ctx.lineWidth = 1.75;
  line(ctx, view, [hinge, arc[0] ?? hinge]);
  ctx.lineWidth = 0.75;
  line(ctx, view, arc);
}

function text(ctx: Context, content: string, at: Point, options: { colour: string; halo: string; size?: number; weight?: number; angle?: number }) {
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(options.angle ?? 0);
  ctx.font = `${options.weight ?? 500} ${options.size ?? 12}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = options.halo;
  ctx.strokeText(content, 0, 0);
  ctx.fillStyle = options.colour;
  ctx.fillText(content, 0, 0);
  ctx.restore();
}

function drawDimensions(ctx: Context, { project, floor, view, colours }: Scene) {
  for (const { text: content, at, angle, kind } of dimensionsOf(floor, view, project.settings.displayUnit)) {
    text(ctx, content, at, { colour: kind === 'opening' ? colours.action : colours.soft, halo: colours.sheet, angle });
  }
}

function drawRoomLabels(ctx: Context, { project, floor, view, colours }: Scene, derived: DerivedFloor) {
  for (const [id, room] of activeRooms(floor)) {
    const at = toScreen(view, room.label);
    const box = room.net[0] ?? [];
    const width = (Math.max(...box.map((p) => p.x)) - Math.min(...box.map((p) => p.x))) * view.scale;
    if (width < 60) continue;
    const name = floor.rooms[id]?.name ?? '';
    ctx.font = `600 14px ${FONT}`;
    let shown = name;
    while (shown.length > 1 && ctx.measureText(shown === name ? shown : `${shown}…`).width > width - 12) shown = shown.slice(0, -1);
    text(ctx, shown === name ? name : `${shown.trimEnd()}…`, { x: at.x, y: at.y - 9 }, { colour: colours.ink, halo: colours.sheet, size: 14, weight: 600 });
    text(ctx, areaText(room.netArea, project.settings.displayUnit), { x: at.x, y: at.y + 9 }, { colour: colours.soft, halo: colours.sheet, size: 13 });
  }
  for (const room of derived.rooms) {
    if (room.tooNarrow) text(ctx, 'Walls overlap', toScreen(view, room.label), { colour: colours.danger, halo: colours.sheet });
  }
}

/** Draws what belongs to the current interaction: selection, guides, and the shape being drawn. */
export function drawOverlay(ctx: Context, scene: Scene, state: EditorState) {
  const { floor, view, colours, project } = scene;
  const derived = deriveFloor(floor);
  const unitName = project.settings.displayUnit;
  for (const id of state.notice?.entityIds ?? []) outlineEntity(ctx, scene, derived, id, colours.danger);
  const chosen = state.selected.filter((item) => exists(floor, item));
  const [sole] = chosen;
  if (sole && chosen.length === 1) drawSelection(ctx, scene, derived, sole);
  else if (sole) {
    // One path for all of them: hundreds of separate strokes are slow to paint.
    ctx.beginPath();
    for (const item of chosen) {
      if (item.kind === 'room') for (const ring of activeRooms(floor).get(item.id)?.net ?? []) trace(ctx, view, ring);
      else trace(ctx, view, outlineOf(floor, item));
    }
    ctx.strokeStyle = colours.accent;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  // Shows which side of the wall the finishes panel is about.
  const side = state.tab === 'finish' && chosen.length === 1 && sole?.kind === 'wall' && state.face?.wallId === sole.id ? derived.walls.get(sole.id) : undefined;
  if (side && state.face) {
    const face = faceOf(side, state.face.side);
    ctx.strokeStyle = colours.accent;
    ctx.lineWidth = 6;
    line(ctx, view, [face.origin, add(face.origin, scale(face.direction, face.length))]);
  }
  if (!state.dragging && state.tool === 'select') drawHandles(ctx, scene, state);
  const [only, second] = state.selected;
  if (only?.kind === 'opening' && !second) {
    for (const { text: content, at, angle } of spacesBeside(floor, only.id, view, unitName)) text(ctx, content, at, { colour: colours.accent, halo: colours.sheet, angle, weight: 600 });
  }
  if (state.box) drawBox(ctx, scene, state.box);

  const { snapped, draft } = state;
  if (snapped && (state.dragging || state.tool === 'wall' || state.tool === 'room' || state.tool === 'measure')) {
    ctx.strokeStyle = colours.accent;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    for (const guide of snapped.guides) line(ctx, view, [guide, snapped.point]);
    ctx.setLineDash([]);
    marker(ctx, toScreen(view, snapped.point), snapped.kind === 'vertex' ? 6 : 4, colours.accent, colours.sheet);
  }
  if (draft) drawDraft(ctx, scene, derived, draft, unitName);
}

/** The shared outline of a room or several items, with handles to move and turn them. */
function drawHandles(ctx: Context, { floor, view, colours }: Scene, { selected }: EditorState) {
  const at = handles(floor, selected, view);
  const box = at && boundsOfItems(floor, selected);
  if (!box) return;
  const [a, b] = [toScreen(view, { x: box.minX, y: box.maxY }), toScreen(view, { x: box.maxX, y: box.minY })];
  ctx.strokeStyle = colours.accent;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(a.x - 5, a.y - 5, b.x - a.x + 10, b.y - a.y + 10);
  ctx.setLineDash([]);
  for (const [centre, icon] of [[at.move, MOVE_ICON], [at.turn, TURN_ICON]] as const) {
    marker(ctx, centre, 13, colours.accent, colours.sheet);
    ctx.save();
    ctx.translate(centre.x, centre.y);
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke(new Path2D(icon));
    ctx.restore();
  }
}
const MOVE_ICON = 'M0-7V7M-7 0H7M-2-5 0-7 2-5M-2 5 0 7 2 5M-5-2-7 0-5 2M5-2 7 0 5 2';
const TURN_ICON = 'M5-3A6 6 0 1 0 6 1M5.5-7V-2.5H1';

function drawBox(ctx: Context, { view, colours }: Scene, { from, to }: { from: Point; to: Point }) {
  const [a, b] = [toScreen(view, from), toScreen(view, to)];
  ctx.strokeStyle = colours.accent;
  ctx.fillStyle = colours.accent;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.08;
  ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.globalAlpha = 1;
  // A dashed edge means that touching is enough.
  if (to.x < from.x) ctx.setLineDash([5, 4]);
  ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.setLineDash([]);
}

function marker(ctx: Context, at: Point, radius: number, colour: string, fill: string) {
  ctx.beginPath();
  ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function outlineEntity(ctx: Context, { floor, view }: Scene, derived: DerivedFloor, id: string, colour: string) {
  const opening = derived.openings.get(id);
  const wall = derived.walls.get(id);
  const vertex = floor.vertices[id as VertexId];
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  if (opening) trace(ctx, view, [opening.leftNear, opening.leftFar, opening.rightFar, opening.rightNear]);
  else if (wall) trace(ctx, view, wall.outline);
  else if (vertex) {
    const p = toScreen(view, vertex);
    ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
  }
  ctx.stroke();
}

function drawSelection(ctx: Context, scene: Scene, derived: DerivedFloor, selection: Selection) {
  const { floor, view, colours, project } = scene;
  if (selection.kind === 'room') {
    const room = activeRooms(floor).get(selection.id);
    ctx.beginPath();
    for (const ring of room?.net ?? []) trace(ctx, view, ring);
    ctx.strokeStyle = colours.accent;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    return;
  }
  if (selection.kind === 'image') {
    const meta = floor.underlay && project.assets[floor.underlay.assetId];
    if (!floor.underlay || !meta) return;
    const { underlay } = floor;
    ctx.beginPath();
    trace(ctx, view, ([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([x, y]) => pixelToPlan(underlay, { x: x * meta.pixelWidth, y: y * meta.pixelHeight })));
    ctx.strokeStyle = colours.accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    return;
  }
  outlineEntity(ctx, scene, derived, selection.id, colours.accent);
  const wall = selection.kind === 'wall' ? derived.walls.get(selection.id) : selection.kind === 'opening' ? derived.openings.get(selection.id)?.wall : undefined;
  if (!wall) return;
  // The inspector refers to wall ends by these letters.
  for (const [letter, end] of [['A', wall.start], ['B', wall.end]] as const) {
    const p = toScreen(view, end);
    marker(ctx, p, 9, colours.accent, colours.sheet);
    text(ctx, letter, { x: p.x, y: p.y + 0.5 }, { colour: colours.ink, halo: colours.sheet, size: 11, weight: 700 });
  }
}

function drawDraft(ctx: Context, scene: Scene, derived: DerivedFloor, draft: Draft, unitName: DisplayUnit) {
  const { view, colours, floor, project } = scene;
  ctx.strokeStyle = colours.accent;
  ctx.lineWidth = 2;
  if (draft.kind === 'opening') {
    const wall = derived.walls.get(draft.wallId);
    if (!wall) return;
    const side = scale(leftOf(wall.direction), wall.thickness / 2);
    const near = add(wall.start, scale(wall.direction, draft.offset));
    const far = add(near, scale(wall.direction, draft.width));
    ctx.beginPath();
    trace(ctx, view, [add(near, side), add(far, side), subtract(far, side), subtract(near, side)]);
    ctx.fillStyle = colours.sheet;
    ctx.fill();
    ctx.stroke();
    return;
  }
  if (draft.kind === 'calibrate') {
    if (!floor.underlay) return;
    const first = pixelToPlan(floor.underlay, draft.first);
    if (draft.second) {
      const second = pixelToPlan(floor.underlay, draft.second);
      line(ctx, view, [first, second]);
      marker(ctx, toScreen(view, second), 5, colours.accent, colours.sheet);
    }
    marker(ctx, toScreen(view, first), 5, colours.accent, colours.sheet);
    return;
  }
  const { from, to } = draft;
  if (draft.kind === 'measure') {
    line(ctx, view, [from, to]);
    for (const end of [from, to]) marker(ctx, toScreen(view, end), 4, colours.accent, colours.sheet);
    if (distance(from, to) < 1) return;
    const middle = toScreen(view, midpoint(from, to));
    text(ctx, lengthText(distance(from, to), unitName), { x: middle.x, y: middle.y - 16 }, { colour: colours.ink, halo: colours.sheet, size: 14, weight: 700 });
    return;
  }
  const { defaultWallThickness: thickness } = project.settings;
  if (distance(from, to) < 1) return;
  if (draft.kind === 'wall') {
    const direction = unit(subtract(to, from));
    const side = scale(leftOf(direction), thickness / 2);
    ctx.beginPath();
    trace(ctx, view, [add(from, side), add(to, side), subtract(to, side), subtract(from, side)]);
    ctx.stroke();
    const middle = toScreen(view, midpoint(from, to));
    text(ctx, `CL ${showLength(distance(from, to), unitName)}`, { x: middle.x, y: middle.y - 20 }, { colour: colours.ink, halo: colours.sheet, size: 13, weight: 600 });
    return;
  }
  const [x0, x1] = [Math.min(from.x, to.x), Math.max(from.x, to.x)];
  const [y0, y1] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
  for (const inset of [thickness / 2, -thickness / 2]) {
    if (x1 - x0 < 2 * inset || y1 - y0 < 2 * inset) continue;
    ctx.beginPath();
    trace(ctx, view, [
      { x: x0 + inset, y: y0 + inset }, { x: x1 - inset, y: y0 + inset }, { x: x1 - inset, y: y1 - inset }, { x: x0 + inset, y: y1 - inset },
    ]);
    ctx.stroke();
  }
  const clear = clearSize(floor, from, to, thickness);
  if (clear.width > 0 && clear.depth > 0) {
    text(ctx, `${showLength(clear.width, unitName)} × ${showLength(clear.depth, unitName)} clear`, toScreen(view, midpoint(from, to)), { colour: colours.ink, halo: colours.sheet, size: 13, weight: 600 });
  }
}

