import {
  add, deriveFloor, distance, leftOf, midpoint, pixelToPlan, scale, subtract, unit,
  type DerivedFloor, type DerivedOpening, type DerivedWall, type Point,
} from '@house/geometry';
import { activeRooms, type DisplayUnit, type Floor, type OpeningId, type Project, type VertexId } from '@house/model';
import type { Draft, EditorState, Selection } from './editor.ts';
import { showLength } from './editor.ts';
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
    if (room.tooNarrow) continue;
    ctx.beginPath();
    for (const ring of room.net) trace(ctx, view, ring);
    ctx.fill('evenodd');
  }
  ctx.globalAlpha = 1;
  if (scene.below) drawBelow(ctx, view, scene.below, colours);

  ctx.beginPath();
  for (const wall of derived.walls.values()) trace(ctx, view, wall.outline);
  ctx.fillStyle = colours.wall;
  ctx.fill();
  ctx.strokeStyle = colours.wall; // covers hairline seams between neighbouring outlines
  ctx.lineWidth = 0.75;
  ctx.stroke();

  for (const opening of derived.openings.values()) drawOpening(ctx, scene, opening);
  if (scene.dimensions) drawDimensions(ctx, scene, derived);
  drawRoomLabels(ctx, scene, derived);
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

/** Text beside a wall, `gap` pixels from its face, turned to read along it. */
function besideWall(ctx: Context, view: View, wall: DerivedWall, at: Point, side: 1 | -1, gap: number, content: string, colour: string, halo: string) {
  const normal = scale(leftOf(wall.direction), side);
  const edge = toScreen(view, add(at, scale(normal, wall.thickness / 2)));
  let angle = Math.atan2(-wall.direction.y, wall.direction.x);
  if (angle > Math.PI / 2 - 1e-6) angle -= Math.PI;
  if (angle <= -Math.PI / 2 - 1e-6) angle += Math.PI;
  text(ctx, content, { x: edge.x + normal.x * gap, y: edge.y - normal.y * gap }, { colour, halo, angle });
}

function drawDimensions(ctx: Context, { project, view, colours }: Scene, derived: DerivedFloor) {
  const unitName = project.settings.displayUnit;
  for (const wall of derived.walls.values()) {
    if (wall.centreLength * view.scale < 55) continue;
    const middle = midpoint(wall.start, wall.end);
    const inLeft = wall.leftRoom && !wall.leftRoom.tooNarrow;
    const inRight = wall.rightRoom && !wall.rightRoom.tooNarrow;
    // Inside a room the clear length is shown. A wall with no room shows its centreline length, marked CL.
    if (inLeft) besideWall(ctx, view, wall, middle, 1, 11, showLength(wall.leftLength, unitName), colours.soft, colours.sheet);
    if (inRight) besideWall(ctx, view, wall, middle, -1, 11, showLength(wall.rightLength, unitName), colours.soft, colours.sheet);
    if (!inLeft && !inRight) besideWall(ctx, view, wall, middle, 1, 11, `CL ${showLength(wall.centreLength, unitName)}`, colours.soft, colours.sheet);
  }
  for (const opening of derived.openings.values()) {
    if (opening.width * view.scale < 40) continue;
    const { wall } = opening;
    const side = wall.leftRoom && !wall.rightRoom ? -1 : 1;
    // Inside a room, sit beyond the row that holds the wall's clear length.
    const gap = (side === 1 ? wall.leftRoom : wall.rightRoom) ? 27 : 11;
    besideWall(ctx, view, wall, add(wall.start, scale(wall.direction, opening.offset + opening.width / 2)), side, gap, showLength(opening.width, unitName), colours.action, colours.sheet);
  }
}

function drawRoomLabels(ctx: Context, { floor, view, colours }: Scene, derived: DerivedFloor) {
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
    text(ctx, `${(room.netArea / 1e6).toFixed(2)} m²`, { x: at.x, y: at.y + 9 }, { colour: colours.soft, halo: colours.sheet, size: 13 });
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
  if (state.selection) drawSelection(ctx, scene, derived, state.selection);

  const { snapped, draft } = state;
  if (snapped && (state.dragging || state.tool === 'wall' || state.tool === 'room')) {
    ctx.strokeStyle = colours.accent;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    for (const guide of snapped.guides) line(ctx, view, [guide, snapped.point]);
    ctx.setLineDash([]);
    marker(ctx, toScreen(view, snapped.point), snapped.kind === 'vertex' ? 6 : 4, colours.accent, colours.sheet);
  }
  if (draft) drawDraft(ctx, scene, derived, draft, unitName);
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

