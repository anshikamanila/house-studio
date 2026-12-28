import {
  add, deriveFloor, distance, doorLeaves, faceOf, insidePoint, leftOf, midpoint, pixelToPlan, scale, subtract, unit,
  type DerivedFloor, type DerivedOpening, type Point,
} from '@house/geometry';
import { boundsOfItems, categoryOf, exists, outlineOf, type Selection } from '@house/interaction';
import { buildItem, flatView, fromBelow, issuesOf, modelOf, partsOf, solidRings } from '@house/furniture';
import {
  activeRooms, areaText, ceilingOf, clearHeight, footprintOf, fresh, imageIn, itemBase, itemFrame, lengthText, outOf, showLength, stairHoles, stairOf, stepsOf, undersideOf,
  type DisplayUnit, type Element, type ElementId, type Floor, type Item, type NewElement, type OpeningId, type Project, type VertexId, type WallId,
} from '@house/model';
import { surfacesOf } from '@house/finishes';
import { paintSurface } from '../materials/paint.ts';
import type { Preferences } from '../state/preferences.ts';
import { dimensionsOf, spacesBeside } from './dimensions.ts';
import { cornerHandles, floorBelow, handles, type Draft, type EditorState } from './editor.ts';
import type { ToolOptions } from './newItems.ts';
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
  /** Marks what is in the way. */
  warnings: boolean;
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
  const holes = stairHoles(scene.project, floor.id);
  const finishes = scene.finishes ? surfacesOf(floor, holes) : [];
  if (scene.show.rooms) for (const surface of finishes) if (surface.on === 'floor') paintSurface(ctx, view, scene.project, floor, surface);
  if (scene.below) drawBelow(ctx, view, scene.below, colours);
  if (scene.show.elements) drawArrivals(ctx, scene);
  const elements = Object.values(floor.elements).filter((element) => {
    const category = categoryOf(floor, { kind: 'element', id: element.id });
    return category === 'image' || scene.show[category];
  });
  const items = fromBelow(floor, elements.filter((element) => element.kind === 'item'));
  for (const element of elements) if (element.kind === 'platform' || element.kind === 'stair') drawElement(ctx, scene, element);

  // A plan is cut at about the height of a person's chest, so lower walls are seen from above.
  const low = (id: string) => (floor.walls[id as WallId]?.height ?? Infinity) <= PLAN_CUT;
  const glass = (id: string) => floor.walls[id as WallId]?.construction === 'glass';
  if (scene.show.walls) for (const wall of derived.walls.values()) if (low(wall.id) || glass(wall.id)) drawLight(ctx, scene, wall.outline, glass(wall.id) ? [wall.start, wall.end] : null);
  ctx.beginPath();
  for (const wall of derived.walls.values()) if (!low(wall.id) && !glass(wall.id)) trace(ctx, view, wall.outline);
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
    if (scene.show[OPENING_SHOWN[floor.openings[opening.id as OpeningId]?.kind ?? 'window']]) drawOpening(ctx, scene, opening);
  }
  for (const item of items) if (!hangs(item)) drawItem(ctx, scene, item);
  for (const element of elements) if (element.kind !== 'platform' && element.kind !== 'stair' && element.kind !== 'item') drawElement(ctx, scene, element);
  for (const item of items) if (hangs(item)) drawItem(ctx, scene, item);
  if (scene.dimensions) drawDimensions(ctx, scene);
  if (scene.show.rooms) drawRoomLabels(ctx, scene, derived);
  drawItemNames(ctx, scene, items);
  if (scene.warnings) for (const { at } of issuesOf(scene.project, floor)) drawWarning(ctx, toScreen(view, at), colours);
}

const PLAN_CUT = 1200;
const BEAM_WIDTH = fresh.beam({ x: 0, y: 0 }, { x: 1, y: 0 }).width;
const OPENING_SHOWN = { door: 'doors', window: 'windows', cutout: 'cutouts' } as const;

/** A wall that is seen from above or through: an outline, with a line for glass. */
function drawLight(ctx: Context, { view, colours }: Scene, outline: readonly Point[], middle: readonly Point[] | null) {
  ctx.beginPath();
  trace(ctx, view, outline);
  ctx.fillStyle = colours.sheet;
  ctx.fill();
  ctx.strokeStyle = colours.wall;
  ctx.lineWidth = 1.25;
  ctx.stroke();
  if (middle) line(ctx, view, middle);
}

/** Stairs that come up through this floor, seen from above. */
function drawArrivals(ctx: Context, { project, floor, view, colours }: Scene) {
  const below = floorBelow(project, floor.id);
  if (!below) return;
  const gap = floor.elevation - below.elevation;
  for (const element of Object.values(below.elements)) {
    if (element.kind !== 'stair' || Math.abs(element.rise - gap) > 1) continue;
    const { treads, outline } = stairOf(element);
    ctx.beginPath();
    trace(ctx, view, outline);
    ctx.fillStyle = colours.sheet;
    ctx.fill();
    ctx.strokeStyle = colours.soft;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (const tread of treads) trace(ctx, view, tread.ring);
    ctx.stroke();
    ctx.strokeStyle = colours.wall;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    trace(ctx, view, outline);
    ctx.stroke();
  }
}

/** An element as an architect draws it: solid if it is cut or seen from above, dashed if it is overhead. */
function drawElement(ctx: Context, scene: Scene, shape: Element | NewElement, colour?: string) {
  const { floor, view, colours, project } = scene;
  const element: Element = 'id' in shape ? shape : { ...shape, id: 'element_new', name: '', locked: false };
  if (element.kind === 'item') {
    drawItem(ctx, scene, element, colour);
    return;
  }
  const outline = footprintOf(floor, element);
  if (outline.length < 3) return;
  const drawn = colour ?? colours.wall;
  const length = (mm: number) => lengthText(mm, project.settings.displayUnit);
  const label = (content: string, at: Point) => { text(ctx, content, toScreen(view, at), { colour: colour ?? colours.soft, halo: colours.sheet }); };
  const middle = () => insidePoint(outline);
  ctx.strokeStyle = drawn;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  trace(ctx, view, outline);
  switch (element.kind) {
    case 'platform': {
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = element.height > 0 ? colours.sheet : colours.below;
      if (!element.finish) ctx.fill();
      ctx.restore();
      ctx.stroke();
      for (const step of stepsOf(element)) {
        ctx.beginPath();
        trace(ctx, view, step.ring);
        ctx.stroke();
      }
      // The label of a room that is covered as a whole stands in the middle, so this goes below it.
      const at = middle();
      label(`${element.height > 0 ? '+' : '−'}${length(Math.abs(element.height))}`, element.outline.kind === 'room' ? { x: at.x, y: at.y - 44 / view.scale } : at);
      return;
    }
    case 'ceiling':
      ctx.setLineDash([8, 5]);
      ctx.strokeStyle = colour ?? colours.soft;
      ctx.stroke();
      ctx.setLineDash([]);
      if (element.outline.kind === 'polygon') label(`Ceiling ${length(undersideOf(floor, element))}`, middle());
      return;
    case 'beam':
      ctx.setLineDash([8, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    case 'column':
      ctx.fillStyle = element.base < PLAN_CUT ? drawn : colours.sheet;
      ctx.fill();
      ctx.stroke();
      return;
    case 'stair': {
      const { treads, line: way, riser } = stairOf(element);
      ctx.fillStyle = colours.sheet;
      ctx.fill();
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      for (const tread of treads) trace(ctx, view, tread.ring);
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      trace(ctx, view, outline);
      ctx.stroke();
      // An arrow shows the way up.
      ctx.lineWidth = 1.25;
      line(ctx, view, way);
      const [before, end] = [way.at(-2), way.at(-1)];
      const [start] = way;
      if (!before || !end || !start) return;
      const back = scale(unit(subtract(before, end)), 9 / view.scale);
      const side = scale(leftOf(back), 0.6);
      line(ctx, view, [add(end, add(back, side)), end, add(end, subtract(back, side))]);
      const ahead = unit(subtract(way[1] ?? end, start));
      const words = `Up ${element.risers} × ${length(riser)}`;
      ctx.font = `500 12px ${FONT}`;
      const wide = ctx.measureText(words).width + 8;
      if (distance(start, end) * view.scale < wide + 30) return;
      const place = add(start, scale(ahead, ((Math.abs(ahead.x) * wide + Math.abs(ahead.y) * 18) / 2 + 4) / view.scale));
      const on = toScreen(view, place);
      ctx.fillStyle = colours.sheet;
      ctx.fillRect(on.x - wide / 2, on.y - 9, wide, 18);
      label(words, place);
    }
  }
}

const LINE = '#4a5058';
/** Items whose parts would be too small to tell apart are drawn as their outline. */
const DETAIL = 16; // pixels

const hangs = ({ place }: Item) => place.on === 'ceiling' || place.on === 'beam';

/** Furniture and services from above, from the same parts as in 3D. What hangs overhead is dashed. */
function drawItem(ctx: Context, { floor, view, project, colours, finishes }: Scene, item: Item, colour?: string) {
  const frame = itemFrame(floor, item);
  if (!frame) return;
  const model = modelOf(project, item.spec);
  const ring = (points: readonly Point[]) => points.map((p) => outOf(frame, p));
  const overhead = hangs(item) || itemBase(floor, item) >= PLAN_CUT;
  const outlines = solidRings(item, model);
  const small = Math.max(item.size.width, item.size.depth) * view.scale < DETAIL;
  const looks = new Map(partsOf(project, item).map(({ key, standard }) => {
    const own = item.finishes[key];
    return [key, (own && project.materials[own]?.colour) ?? standard.colour] as const;
  }));
  ctx.save();
  if (overhead) ctx.setLineDash([5, 4]);
  ctx.strokeStyle = colour ?? (overhead || !finishes ? colours.soft : LINE);
  ctx.lineWidth = 0.75;
  const parts = small || model ? [] : flatView(buildItem(item), item.place.on === 'ceiling' || (item.place.on === 'beam' && item.place.side === 'under') ? 'below' : 'above');
  if (parts.length === 0) {
    ctx.beginPath();
    for (const each of outlines) trace(ctx, view, ring(each));
    ctx.fillStyle = finishes ? [...looks.values()][0] ?? colours.sheet : colours.sheet;
    if (!overhead) ctx.fill();
  }
  for (const { part, ring: shape } of parts) {
    ctx.beginPath();
    trace(ctx, view, ring(shape));
    if (!overhead) {
      ctx.fillStyle = finishes ? looks.get(part) ?? colours.sheet : colours.sheet;
      ctx.globalAlpha = part === 'glass' ? 0.5 : 1;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.stroke();
  }
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  if (parts.length === 0 || item.spec.form !== 'soft') for (const each of outlines) trace(ctx, view, ring(each));
  if (!colour || parts.length === 0) ctx.stroke();
  else {
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}

/** Names of the larger things on the floor, where there is room for them. */
function drawItemNames(ctx: Context, { floor, view, colours, show }: Scene, items: readonly Item[]) {
  const rooms = show.rooms ? [...activeRooms(floor).values()].map((room) => toScreen(view, room.label)) : [];
  ctx.font = `500 12px ${FONT}`;
  for (const item of items) {
    if (item.place.on !== 'floor' || item.size.height < 60) continue;
    const frame = itemFrame(floor, item);
    if (!frame) continue;
    const turned = Math.abs(Math.sin(frame.angle)) > 0.7;
    const [across, up] = (turned ? [item.size.depth, item.size.width] : [item.size.width, item.size.depth]).map((mm) => mm * view.scale);
    const name = item.name.replace(/ 1$/, '');
    const wide = ctx.measureText(name).width;
    const at = toScreen(view, frame.at);
    if ((across ?? 0) < wide + 10 || (up ?? 0) < 20 || rooms.some((label) => Math.abs(label.x - at.x) < wide / 2 + 50 && Math.abs(label.y - at.y) < 34)) continue;
    text(ctx, name, at, { colour: colours.ink, halo: colours.sheet });
  }
}

/** A small triangle where something is in the way. What it is about is in the panel. */
function drawWarning(ctx: Context, { x, y }: Point, colours: Colours) {
  ctx.beginPath();
  ctx.moveTo(x, y - 9);
  ctx.lineTo(x + 9, y + 7);
  ctx.lineTo(x - 9, y + 7);
  ctx.closePath();
  ctx.fillStyle = colours.sheet;
  ctx.fill();
  ctx.strokeStyle = colours.danger;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.fillStyle = colours.danger;
  ctx.fillRect(x - 1, y - 3.5, 2, 5);
  ctx.fillRect(x - 1, y + 3, 2, 2);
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
  const meta = underlay && imageIn(project, underlay.assetId);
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
  const { wall } = opening;
  const left = leftOf(wall.direction);
  const at = ({ x, y }: Point) => add(add(wall.start, scale(wall.direction, stored.offset + x)), scale(left, y));
  const half = wall.thickness / 2;
  if (stored.kind === 'cutout') {
    const { niche, glass } = stored.spec;
    if (niche) {
      // The wall goes on behind a niche.
      const [front, back] = niche.side === 'left' ? [half, half - niche.depth] : [-half, niche.depth - half];
      ctx.fillStyle = colours.wall;
      ctx.fill();
      ctx.beginPath();
      trace(ctx, view, [at({ x: 0, y: front }), at({ x: stored.width, y: front }), at({ x: stored.width, y: back }), at({ x: 0, y: back })]);
      ctx.fillStyle = colours.sheet;
      ctx.fill();
      ctx.stroke();
      return;
    }
    // Dashed where the opening is wholly above the height at which the plan is cut.
    if (stored.sill >= PLAN_CUT) ctx.setLineDash([5, 4]);
    line(ctx, view, [leftNear, leftFar]);
    line(ctx, view, [rightNear, rightFar]);
    ctx.setLineDash([]);
    line(ctx, view, [leftNear, rightNear]);
    line(ctx, view, [leftFar, rightFar]);
    if (glass) line(ctx, view, [midpoint(leftNear, rightNear), midpoint(leftFar, rightFar)]);
    return;
  }
  line(ctx, view, [leftNear, rightNear]);
  line(ctx, view, [leftFar, rightFar]);
  const { width, height, hinge, swingSide: side, spec } = stored;
  // Every leaf stands fully open, as in 3D, and a thin line shows the path of one that turns.
  for (const leaf of doorLeaves({ type: spec.type, width, height, hinge, side, thickness: wall.thickness }, 1)) {
    ctx.beginPath();
    trace(ctx, view, leaf.corners.map(at));
    ctx.fillStyle = colours.sheet;
    ctx.lineWidth = 1;
    if (spec.type === 'pocket') {
      ctx.save();
      ctx.strokeStyle = colours.sheet; // inside the wall
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.restore();
      line(ctx, view, [at({ x: 0, y: 0 }), at({ x: width, y: 0 })]);
      continue;
    }
    ctx.fill();
    ctx.stroke();
    if (spec.type === 'french') line(ctx, view, [leaf.from, leaf.to].map(at));
    if (spec.type === 'sliding') {
      ctx.save();
      ctx.setLineDash([4, 3]);
      const across = side === 'left' ? half + 30 : -half - 30;
      line(ctx, view, [at({ x: 0, y: across }), at({ x: width, y: across })]);
      ctx.restore();
    }
    ctx.lineWidth = 0.75;
    if (leaf.swing.length > 0) line(ctx, view, leaf.swing.map(at));
  }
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

function drawRoomLabels(ctx: Context, scene: Scene, derived: DerivedFloor) {
  const { project, floor, view, colours } = scene;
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
    const clear = clearHeight(floor, id);
    if (clear < ceilingOf(floor, id) && scene.show.ceilings) text(ctx, `Ceiling ${lengthText(clear, project.settings.displayUnit)}`, { x: at.x, y: at.y + 26 }, { colour: colours.soft, halo: colours.sheet });
  }
  for (const room of derived.rooms) {
    if (room.tooNarrow) text(ctx, 'Walls overlap', toScreen(view, room.label), { colour: colours.danger, halo: colours.sheet });
  }
}

const SNAPPING: readonly EditorState['tool'][] = ['wall', 'room', 'partition', 'platform', 'ceiling', 'column', 'beam', 'stair', 'measure'];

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
  if (snapped && (state.dragging || SNAPPING.includes(state.tool))) {
    ctx.strokeStyle = colours.accent;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    for (const guide of snapped.guides) line(ctx, view, [guide, snapped.point]);
    ctx.setLineDash([]);
    marker(ctx, toScreen(view, snapped.point), snapped.kind === 'vertex' ? 6 : 4, colours.accent, colours.sheet);
  }
  if (draft) drawDraft(ctx, scene, derived, draft, unitName, state.options);
}

/** The shared outline of a room or several items, with handles to move and turn them. */
function drawHandles(ctx: Context, { floor, view, colours }: Scene, { selected }: EditorState) {
  for (const { at } of cornerHandles(floor, selected, view)) marker(ctx, at, 6, colours.accent, colours.sheet);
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
  else if (id in floor.elements) trace(ctx, view, outlineOf(floor, { kind: 'element', id: id as ElementId }));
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
    const meta = floor.underlay && imageIn(project, floor.underlay.assetId);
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
  const element = selection.kind === 'element' ? floor.elements[selection.id] : undefined;
  if (element?.kind === 'beam') sideLength(ctx, scene, element.from, element.to);
  else if (element && 'outline' in element && element.outline.kind === 'polygon') {
    const { points } = element.outline;
    points.forEach((point, index) => { sideLength(ctx, scene, point, points[(index + 1) % points.length] ?? point); });
  }
  const wall = selection.kind === 'wall' ? derived.walls.get(selection.id) : selection.kind === 'opening' ? derived.openings.get(selection.id)?.wall : undefined;
  if (!wall) return;
  // The inspector refers to wall ends by these letters.
  for (const [letter, end] of [['A', wall.start], ['B', wall.end]] as const) {
    const p = toScreen(view, end);
    marker(ctx, p, 9, colours.accent, colours.sheet);
    text(ctx, letter, { x: p.x, y: p.y + 0.5 }, { colour: colours.ink, halo: colours.sheet, size: 11, weight: 700 });
  }
}

/** The length of one side, beside it. Outlines run anticlockwise, so their inside is on the left. */
function sideLength(ctx: Context, { view, colours, project }: Scene, a: Point, b: Point) {
  if (distance(a, b) * view.scale < 45) return;
  const at = toScreen(view, midpoint(a, b));
  const out = leftOf(unit(subtract(a, b)));
  text(ctx, showLength(distance(a, b), project.settings.displayUnit), { x: at.x + out.x * 14, y: at.y - out.y * 14 }, { colour: colours.accent, halo: colours.sheet, weight: 600 });
}

function drawDraft(ctx: Context, scene: Scene, derived: DerivedFloor, draft: Draft, unitName: DisplayUnit, { partition }: ToolOptions) {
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
  if (draft.kind === 'element') {
    ctx.globalAlpha = 0.7;
    drawElement(ctx, scene, draft.element, colours.accent);
    ctx.globalAlpha = 1;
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
  if (draft.kind === 'corners') {
    line(ctx, view, [...draft.points, to]);
    draft.points.forEach((point, index) => { marker(ctx, toScreen(view, point), index === 0 && draft.points.length > 2 ? 7 : 4, colours.accent, colours.sheet); });
    sideLength(ctx, scene, to, from);
    return;
  }
  if (distance(from, to) < 1) return;
  if (draft.kind === 'area') {
    ctx.beginPath();
    trace(ctx, view, [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }]);
    ctx.stroke();
    text(ctx, `${showLength(Math.abs(to.x - from.x), unitName)} × ${showLength(Math.abs(to.y - from.y), unitName)}`, toScreen(view, midpoint(from, to)), { colour: colours.ink, halo: colours.sheet, size: 13, weight: 600 });
    return;
  }
  const thickness = draft.kind === 'partition' ? partition.thickness : draft.kind === 'beam' ? BEAM_WIDTH : project.settings.defaultWallThickness;
  if (draft.kind !== 'room') {
    const direction = unit(subtract(to, from));
    const side = scale(leftOf(direction), thickness / 2);
    ctx.beginPath();
    trace(ctx, view, [add(from, side), add(to, side), subtract(to, side), subtract(from, side)]);
    ctx.stroke();
    const middle = toScreen(view, midpoint(from, to));
    text(ctx, `${draft.kind === 'beam' ? '' : 'CL '}${showLength(distance(from, to), unitName)}`, { x: middle.x, y: middle.y - 20 }, { colour: colours.ink, halo: colours.sheet, size: 13, weight: 600 });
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

