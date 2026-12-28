import { faceBase, faceHeight, openingRing, openingsOn, roomOnSide, surfacesOf } from '@house/finishes';
import { buildItem, flatView, modelOf, partsOf } from '@house/furniture';
import { besideRun, deriveFloor, dot, fromFace, inset, onFace, placeOnWall, subtract, wallRun, type Face, type Point, type WallRun } from '@house/geometry';
import { includes, planDrag, planSlide, slideItem, wallNumber, type Plan } from '@house/interaction';
import { membersOf, shelvesOf } from '@house/scene3d';
import { ceilingOf, elementsOf, formatLength, hostOf, itemBase, itemFrame, lengthText, nameOf, parseLength, stairHoles, type ElementId, type FaceRef, type Floor, type Item, type Opening, type OpeningId, type Project, type SingleCommand, type WallId } from '@house/model';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { useTheme } from '../app/theme.ts';
import { paintSurface } from '../materials/paint.ts';
import { textureOf, usePhotos } from '../materials/textures.ts';
import { readColours, type Colours } from '../plan2d/draw.ts';
import { isOpeningTool, type Editor } from '../plan2d/editor.ts';
import { newOpening, type OpeningKind, type ToolOptions } from '../plan2d/newItems.ts';
import { fitView, pan, toPlan, toScreen, zoomAt, type Size, type View } from '../plan2d/view.ts';
import { preferences } from '../state/preferences.ts';
import { EXAMPLE } from '../inspector/fields.tsx';
import { Button, ViewOptions } from '../ui/controls.tsx';

/** A length shown on the drawing. Positions run from the left end of the wall and up from the floor. */
interface Measure {
  key: string;
  label: string;
  from: Point;
  to: Point;
  /** Pixels away from the measured line: down for a level one, left for an upright one. */
  shift: number;
  /** The change that a typed length asks for, or null if it only informs. */
  change: ((value: number) => SingleCommand) | null;
}
interface Placed { opening: Opening; face: Face; u: number }
/** An item seen from the front, with its left edge and bottom. */
interface Stood { item: Item; u: number; z: number; /** From the wall to its front. */ out: number; side: Face['side'] }

const MARGIN = 96;

/** One wall seen straight on, with everything on it at its real size. */
export function WallView({ editor, project, base, floor, face: active }: { editor: Editor; project: Project; base: Project; floor: Floor; face: FaceRef }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [moved, setMoved] = useState<{ key: string; view: View } | null>(null);
  const [pointer, setPointer] = useState<Point | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const press = useRef<{ screen: Point; at: Point; opening: Opening | null; item: Item | null; moved: boolean; view: View; plan: Plan | null } | null>(null);
  const selected = useStore(editor.store, (state) => state.selected);
  const tool = useStore(editor.store, (state) => state.tool);
  const options = useStore(editor.store, (state) => state.options);
  const tab = useStore(editor.store, (state) => state.tab);
  const snapGrid = useStore(preferences, (state) => state.snap.grid);
  const theme = useTheme((state) => state.theme);
  const photos = usePhotos((state) => state.canvases);
  const unit = project.settings.displayUnit;

  const { walls } = deriveFloor(floor);
  const run = useMemo(() => wallRun(walls, active.wallId, active.side), [walls, active]);
  const height = run ? Math.max(...run.faces.map(({ face }) => floor.walls[face.wall.id as WallId]?.height ?? 0)) : 0;
  const key = `${active.wallId} ${active.side} ${size.width} ${size.height}`;
  const fitted = run ? fitView({ minX: 0, minY: 0, maxX: run.length, maxY: height }, size, MARGIN) : { scale: 1, x: 0, y: 0 };
  const view = moved?.key === key ? moved.view : fitted;
  const setView = (next: View) => { setMoved({ key, view: next }); };

  const placed = useMemo(() => (run ? openingsIn(floor, run) : []), [floor, run]);
  const stood = useMemo(() => (run ? itemsIn(floor, run) : []), [floor, run]);
  const only = selected.length === 1 ? selected[0] : undefined;
  const chosenItem = only?.kind === 'element' ? stood.find(({ item }) => item.id === only.id) : undefined;
  const chosen = only?.kind === 'opening' ? placed.find(({ opening }) => opening.id === only.id) : undefined;
  const measures = useMemo(() => (run ? [...measure(floor, run, placed, chosen, active, height), ...(chosenItem ? measureItem(floor, run, chosenItem) : [])] : []), [floor, run, placed, chosen, chosenItem, active, height]);

  const nudgeView = useRef<(event: WheelEvent) => void>(() => undefined);
  useLayoutEffect(() => {
    nudgeView.current = (event) => {
      event.preventDefault();
      const { left, top } = (event.currentTarget as HTMLElement).getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) setView(zoomAt(view, { x: event.clientX - left, y: event.clientY - top }, Math.exp(-event.deltaY * 0.008)));
      else setView(pan(view, -event.deltaX, -event.deltaY));
    };
  });
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => { setSize({ width: element.clientWidth, height: element.clientHeight }); });
    observer.observe(element);
    const onWheel = (event: WheelEvent) => { nudgeView.current(event); };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer.disconnect();
      element.removeEventListener('wheel', onWheel);
    };
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- colours are read from the page, which changes with the theme
  const colours = useMemo(() => ({ ...readColours(), plaster: getComputedStyle(document.documentElement).getPropertyValue('--plaster').trim() }), [theme]);
  const ghost = run && pointer && isOpeningTool(tool) ? ghostAt(floor, run, toPlan(view, pointer), tool, options) : null;
  useLayoutEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx || !run || size.width === 0) return;
    const ratio = devicePixelRatio;
    element.width = size.width * ratio;
    element.height = size.height * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw(ctx, { project, floor, run, placed, stood, measures, view, size, colours, ghost, isChosen: (item) => includes(selected, item), active: tab === 'finish' ? active : null });
    // `photos` and the font have no other use here than to draw again.
  }, [project, floor, run, placed, stood, measures, view, size, colours, ghost, selected, active, tab, photos]);

  if (!run) return <p className="p-8">This side of the wall is covered by the walls that meet it. Choose another wall.</p>;

  const go = (step: 1 | -1) => {
    const next = besideRun(walls, run, step);
    const ids = [...walls.keys()] as WallId[];
    const fallback = ids[(ids.indexOf(active.wallId) + step + ids.length) % ids.length];
    if (next) editor.openWall({ wallId: next.wall.id as WallId, side: next.side });
    else if (fallback) editor.openWall({ wallId: fallback, side: active.side });
  };
  const roomId = roomOnSide(floor, run.faces[0]?.face.wall ?? never(), active.side);
  const openingAt = (at: Point) => placed.find(({ u, opening }) => at.x >= u && at.x <= u + opening.width && at.y >= opening.sill && at.y <= opening.sill + opening.height);
  // The nearest one to the viewer is drawn last.
  const itemAt = (at: Point) => stood.findLast(({ item, u, z }) => at.x >= u && at.x <= u + item.size.width && at.y >= z && at.y <= z + item.size.height);
  /** A point of the room just in front of the wall. */
  const before = (x: number): Point => ({ x: run.origin.x + run.direction.x * x + run.direction.y * 10, y: run.origin.y + run.direction.y * x - run.direction.x * 10 });
  const onRun = (at: Point) => at.x >= 0 && at.x <= run.length && at.y >= 0 && at.y <= height;
  const screenOf = (event: React.PointerEvent) => {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };

  return (
    <section aria-label="Wall view" className="flex h-full min-w-0 flex-col">
      <ViewOptions>
        <Button variant="quiet" className="h-8" onClick={() => { go(-1); }}>Wall to the left</Button>
        <h2 className="px-2 font-semibold whitespace-nowrap">Wall {wallNumber(floor, active.wallId)}, {roomId ? floor.rooms[roomId]?.name : 'outside'}</h2>
        <Button variant="quiet" className="h-8" onClick={() => { go(1); }}>Wall to the right</Button>
        <Button variant="quiet" className="h-8" onClick={() => { editor.openWall({ wallId: active.wallId, side: active.side === 'left' ? 'right' : 'left' }); }}>Other side</Button>
        <Button variant="quiet" className="ml-auto h-8" onClick={() => { setMoved(null); }}>Fit wall</Button>
        <Button className="h-8" onClick={() => { editor.setMode('3d'); }}>Back to 3D</Button>
      </ViewOptions>
      <div
        ref={box} data-testid="wall-view" className="relative min-h-0 flex-1 touch-none overflow-hidden bg-paper select-none"
        style={{ cursor: isOpeningTool(tool) ? 'crosshair' : tool === 'item' ? 'copy' : 'default' }}
        onPointerDown={(event) => {
          if (event.button > 1 || (event.target instanceof Element && event.target.closest('button, form'))) return;
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          setTyping(null);
          event.currentTarget.setPointerCapture(event.pointerId);
          const screen = screenOf(event);
          const at = toPlan(view, screen);
          const item = event.button === 0 && tool === 'select' ? itemAt(at)?.item ?? null : null;
          press.current = { screen, at, item, opening: event.button === 0 && tool === 'select' && !item ? openingAt(at)?.opening ?? null : null, moved: false, view, plan: null };
          if (event.button === 1) press.current.moved = true;
          else if (item && !event.shiftKey && !includes(selected, { kind: 'element', id: item.id })) editor.pick({ kind: 'element', id: item.id }, { shift: false });
          else if (press.current.opening && !event.shiftKey && !includes(selected, { kind: 'opening', id: press.current.opening.id })) editor.pick({ kind: 'opening', id: press.current.opening.id }, { shift: false });
        }}
        onPointerMove={(event) => {
          const screen = screenOf(event);
          setPointer(screen);
          const { current } = press;
          if (!current) {
            const at = toPlan(view, screen);
            if (tool === 'item') editor.tryHeld(onRun(at) ? before(at.x) : null);
            return;
          }
          const [dx, dy] = [screen.x - current.screen.x, screen.y - current.screen.y];
          if (!current.moved && Math.hypot(dx, dy) < 4) return;
          current.moved = true;
          if (!current.opening && !current.item) {
            setView(pan(current.view, dx, dy));
            return;
          }
          const grid = snapGrid && !event.metaKey && !event.ctrlKey ? base.settings.gridSpacing : null;
          const stored = base.floors[floor.id];
          if (!stored) return;
          if (current.item) {
            const [stands, seen] = [stored.elements[current.item.id], stood.find(({ item }) => item.id === current.item?.id)];
            if (stands?.kind !== 'item') return;
            current.plan = stands.place.on === 'wall' || stands.place.on === 'opening'
              ? { ok: true, commands: [{ type: 'element.set', floorId: floor.id, element: slideItem(stored, stands, (dx / view.scale) * (seen?.side === 'left' ? -1 : 1), -dy / view.scale, grid) }] }
              : planDrag(stored, [{ kind: 'element', id: stands.id }], { x: (run.direction.x * dx) / view.scale, y: (run.direction.y * dx) / view.scale }, grid);
            editor.tryPlan(current.plan);
            return;
          }
          if (!current.opening) return;
          const onSide = placed.find(({ opening }) => opening.id === current.opening?.id)?.face.side;
          current.plan = planSlide(stored, current.opening.id, (dx / view.scale) * (onSide === 'left' ? -1 : 1), -dy / view.scale, grid);
          editor.tryPlan(current.plan);
        }}
        onPointerUp={(event) => {
          const { current } = press;
          press.current = null;
          if (!current) {
            const at = toPlan(view, screenOf(event));
            if (editor.store.getState().dropping) editor.pick(null, { shift: false, ...(onRun(at) ? { at: before(at.x) } : {}) });
            return;
          }
          if (current.moved) {
            if (current.opening ?? current.item) {
              editor.tryPlan(null);
              if (current.plan) editor.carry(current.plan);
            }
            return;
          }
          const part = run.faces.find(({ from, face }) => current.at.x >= from && current.at.x <= from + face.length && current.at.y >= 0 && current.at.y <= height);
          const [item, hit] = [itemAt(current.at), openingAt(current.at)];
          if (tool === 'item') {
            if (part) editor.pick(null, { shift: event.shiftKey, at: before(current.at.x) });
            return;
          }
          if (item && !isOpeningTool(tool)) {
            editor.pick({ kind: 'element', id: item.item.id }, { shift: event.shiftKey });
            return;
          }
          if (!part) {
            editor.pick(null, { shift: event.shiftKey });
            return;
          }
          const face: FaceRef = { wallId: part.face.wall.id as WallId, side: part.face.side };
          editor.pick(hit ? { kind: 'opening', id: hit.opening.id } : { kind: 'wall', id: face.wallId }, { shift: event.shiftKey, face, middle: fromFace(part.face, current.at.x - part.from, 0) });
        }}
        onPointerCancel={() => {
          if (press.current?.opening ?? press.current?.item) editor.tryPlan(null);
          press.current = null;
        }}
        onPointerLeave={() => {
          setPointer(null);
          editor.tryHeld(null);
        }}
      >
        <canvas ref={canvas} role="img" aria-label={`Wall ${wallNumber(floor, active.wallId)}: ${placed.length} openings, ${stood.length} items`} className="absolute inset-0 h-full w-full" />
        {measures.map((each) => (
          <MeasureLabel
            key={each.key} measure={each} view={view} text={lengthText(lengthOf(each), unit)} raw={formatLength(lengthOf(each), unit)} example={EXAMPLE[unit]}
            open={typing === each.key} onOpen={() => { setTyping(each.key); }} onClose={() => { setTyping(null); }}
            onCommit={(text) => {
              const value = parseLength(text, unit);
              if (value === null || !each.change) return `Enter a length, such as ${EXAMPLE[unit]}.`;
              return editor.runFromField(each.change(value));
            }}
          />
        ))}
      </div>
    </section>
  );
}

const never = (): never => { throw new Error('A wall has no face.'); };
const lengthOf = ({ from, to }: Measure) => Math.round(Math.hypot(to.x - from.x, to.y - from.y) * 100) / 100;
const upright = ({ from, to }: Measure) => Math.abs(to.x - from.x) < Math.abs(to.y - from.y);

function openingsIn(floor: Floor, run: WallRun): Placed[] {
  return run.faces.flatMap(({ face, from }) => openingsOn(floor, face.wall.id).filter((opening) => opening.kind !== 'cutout' || !opening.spec.niche || opening.spec.niche.side === face.side).map((opening) => ({ opening, face, u: from + onFace(face, opening.offset, opening.width) }))).sort((a, b) => a.u - b.u);
}

/** Items that hang on this side, stand in its niches, have their backs to it, or stand on one of those. */
function itemsIn(floor: Floor, run: WallRun): Stood[] {
  const found = new Map<string, Stood>();
  const openings = new Set<string>(openingsIn(floor, run).map(({ opening }) => opening.id));
  const back = { x: -run.direction.y, y: run.direction.x };
  const visit = (item: Item, depth = 0): boolean => {
    if (found.has(item.id)) return true;
    const frame = itemFrame(floor, item);
    if (!frame || depth > 20) return false;
    const from = subtract(frame.at, run.origin);
    const [middle, away] = [dot(from, run.direction), -dot(from, back)];
    const straight = Math.cos(frame.angle) * run.direction.x + Math.sin(frame.angle) * run.direction.y > 0.999;
    if (!straight || middle < 0 || middle > run.length) return false;
    const { place, size } = item;
    const host = hostOf(floor, item);
    const here = place.on === 'wall' ? run.faces.some(({ face }) => face.wall.id === place.wallId && face.side === place.side)
      : place.on === 'opening' ? openings.has(place.openingId)
        : host ? visit(host, depth + 1) : Math.abs(away - size.depth / 2) < 60;
    const side = run.faces.find(({ face, from: start }) => middle >= start && middle <= start + face.length)?.face.side ?? run.faces[0]?.face.side;
    if (here && side) found.set(item.id, { item, u: middle - size.width / 2, z: itemBase(floor, item), out: away + size.depth / 2, side });
    return here;
  };
  for (const item of elementsOf(floor, 'item')) visit(item);
  return [...found.values()].sort((a, b) => a.out - b.out);
}

/** The place and size of an item on the wall, which can all be typed. */
function measureItem(floor: Floor, run: WallRun, { item, u, z, side }: Stood): Measure[] {
  const { size, place, name } = item;
  /** The same item, further to the viewer's right and up. */
  const moved = (by: number, up = 0): Item => {
    const along = by * (side === 'left' ? -1 : 1);
    if (place.on === 'wall') return { ...item, place: { ...place, along: place.along + along, height: place.height + up } };
    if (place.on === 'opening') return { ...item, place: { ...place, along: place.along + along, height: place.height + up } };
    if (place.on === 'floor') return { ...item, place: { ...place, at: { x: place.at.x + run.direction.x * by, y: place.at.y + run.direction.y * by }, height: place.height + up } };
    return item;
  };
  const set = (element: Item): SingleCommand => ({ type: 'element.set', floorId: floor.id, element });
  const free = place.on === 'wall' || place.on === 'opening' || place.on === 'floor';
  const [middle, top] = [u + size.width / 2, z + size.height];
  const all: Measure[] = [
    { key: 'item before', label: `Space left of ${name}`, from: { x: 0, y: z }, to: { x: u, y: z }, shift: 0, change: free ? (value) => set(moved(value - u)) : null },
    { key: 'item width', label: `Width of ${name}`, from: { x: u, y: top }, to: { x: u + size.width, y: top }, shift: -14, change: free ? (width) => set({ ...moved((width - size.width) / 2), size: { ...size, width } }) : null },
    { key: 'item after', label: `Space right of ${name}`, from: { x: u + size.width, y: z }, to: { x: run.length, y: z }, shift: 0, change: free ? (value) => set(moved(run.length - value - u - size.width)) : null },
    { key: 'item base', label: `${name} above the floor`, from: { x: middle, y: 0 }, to: { x: middle, y: z }, shift: 0, change: place.on === 'wall' || place.on === 'opening' ? (value) => set(moved(0, value - z)) : null },
    { key: 'item height', label: `Height of ${name}`, from: { x: u + size.width, y: z }, to: { x: u + size.width, y: top }, shift: -26, change: free ? (height) => set({ ...item, size: { ...size, height } }) : null },
  ];
  return all.filter(({ from, to }) => Math.hypot(to.x - from.x, to.y - from.y) > 0.5);
}

function measure(floor: Floor, run: WallRun, placed: Placed[], chosen: Placed | undefined, active: FaceRef, height: number): Measure[] {
  const floorId = floor.id;
  const result: Measure[] = [];
  const add = (key: string, label: string, from: Point, to: Point, shift: number, change: Measure['change']) => {
    if (Math.hypot(to.x - from.x, to.y - from.y) > 0.5) result.push({ key, label, from, to, shift, change });
  };
  /** Moves an opening so that it is `by` further to the viewer's right. */
  const slide = ({ opening, face }: Placed, by: number): SingleCommand => ({ type: 'opening.update', floorId, openingId: opening.id, offset: opening.offset + by * (face.side === 'left' ? -1 : 1) });
  let at = 0;
  for (const each of placed) {
    const { opening, u } = each;
    const from = at;
    add(`before ${opening.id}`, `Space left of the ${nameOf(opening)}`, { x: from, y: 0 }, { x: u, y: 0 }, 26, (value) => slide(each, value - (u - from)));
    add(`width ${opening.id}`, `Width of the ${nameOf(opening)}`, { x: u, y: 0 }, { x: u + opening.width, y: 0 }, 26, (width) => ({
      // The left edge stays where the viewer sees it.
      type: 'opening.update', floorId, openingId: opening.id, width, ...(each.face.side === 'left' ? { offset: opening.offset + opening.width - width } : {}),
    }));
    at = u + opening.width;
  }
  const last = placed.at(-1);
  if (last) add('after', 'Space to the right end', { x: at, y: 0 }, { x: run.length, y: 0 }, 26, (value) => slide(last, run.length - at - value));
  const [sole] = run.faces;
  add('length', 'Clear length of the wall', { x: 0, y: 0 }, { x: run.length, y: 0 }, last ? 56 : 26, run.faces.length === 1 && sole
    ? (length) => ({ type: 'wall.setLength', floorId, wallId: active.wallId, measure: active.side, length, fixed: active.side === 'left' ? 'end' : 'start' }) : null);

  const part = run.faces.find(({ face }) => face.wall.id === active.wallId) ?? sole;
  const own = floor.walls[active.wallId];
  if (part && own) {
    add('height', 'Height of the wall', { x: 0, y: 0 }, { x: 0, y: own.height }, 30, (value) => ({ type: 'wall.update', floorId, wallId: own.id, height: value }));
    const roomId = roomOnSide(floor, part.face.wall, part.face.side);
    if (roomId && ceilingOf(floor, roomId) < own.height) {
      add('ceiling', 'Ceiling height', { x: 0, y: 0 }, { x: 0, y: ceilingOf(floor, roomId) }, 64, (value) => ({ type: 'room.setCeiling', floorId, roomId, height: value }));
    }
    let level = 0;
    for (const band of [...own[active.side].bands].sort((a, b) => a.bottom - b.bottom)) {
      add(`under ${band.id}`, 'Height of the strip above the floor or the strip below', { x: run.length, y: level }, { x: run.length, y: band.bottom }, -30, ((below) => (value: number) => ({ type: 'band.update', floorId, face: active, bandId: band.id, bottom: below + value }))(level));
      add(`strip ${band.id}`, 'Height of the strip', { x: run.length, y: band.bottom }, { x: run.length, y: band.bottom + band.height }, -30, (value) => ({ type: 'band.update', floorId, face: active, bandId: band.id, height: value }));
      level = band.bottom + band.height;
    }
  }
  if (chosen) {
    const { opening, u } = chosen;
    const x = u + opening.width / 2;
    const top = opening.sill + opening.height;
    const set = (change: { sill?: number; height?: number }): SingleCommand => ({ type: 'opening.update', floorId, openingId: opening.id, ...change });
    add('sill', 'Height above the floor', { x, y: 0 }, { x, y: opening.sill }, 0, (sill) => set({ sill }));
    add('tall', `Height of the ${nameOf(opening)}`, { x, y: opening.sill }, { x, y: top }, 0, (value) => set({ height: value }));
    add('above', 'Space above', { x, y: top }, { x, y: height }, 0, opening.kind !== 'door' ? (value) => set({ sill: height - value - opening.height }) : null);
  }
  return result;
}

function ghostAt(floor: Floor, run: WallRun, at: Point, kind: OpeningKind, options: ToolOptions) {
  const part = run.faces.find(({ from, face }) => at.x >= from && at.x <= from + face.length);
  if (!part) return null;
  const { width, height, sill } = newOpening(kind, options);
  const offset = placeOnWall(deriveFloor(floor), part.face.wall.id, fromFace(part.face, at.x - part.from, 0) - width / 2, width);
  return offset === null ? null : { u: part.from + onFace(part.face, offset, width), width, height, sill };
}

function screenPlace(measure: Measure, view: View) {
  const [a, b] = [toScreen(view, measure.from), toScreen(view, measure.to)];
  return upright(measure)
    ? { a: { x: a.x - measure.shift, y: a.y }, b: { x: b.x - measure.shift, y: b.y } }
    : { a: { x: a.x, y: a.y + measure.shift }, b: { x: b.x, y: b.y + measure.shift } };
}

function MeasureLabel({ measure: item, view, text, raw, example, open, onOpen, onClose, onCommit }: {
  measure: Measure; view: View; text: string; raw: string; example: string; open: boolean; onOpen: () => void; onClose: () => void; onCommit: (text: string) => string | null;
}) {
  const [draft, setDraft] = useState(raw);
  const [error, setError] = useState<string | null>(null);
  const { a, b } = screenPlace(item, view);
  const room = Math.hypot(b.x - a.x, b.y - a.y);
  const needed = upright(item) ? 24 : text.length * 7 + 12;
  if (room < needed && !open) return null; // the same value is in the properties panel
  const style = { left: (a.x + b.x) / 2, top: (a.y + b.y) / 2 };
  const place = 'absolute -translate-x-1/2 -translate-y-1/2';
  if (!open) {
    return item.change
      ? <button type="button" aria-label={`${item.label}: ${text}`} title={item.label} style={style} onClick={() => { setDraft(raw); setError(null); onOpen(); }} className={`${place} cursor-text rounded-sm bg-paper px-1 text-[13px] font-medium whitespace-nowrap hover:bg-hover hover:text-accent`}>{text}</button>
      : <span title={item.label} style={style} className={`${place} bg-paper px-1 text-[13px] whitespace-nowrap text-ink-soft`}>{text}</span>;
  }
  return (
    <form
      style={style} className={`${place} z-10 w-44 rounded-md border border-accent bg-sheet p-2`}
      onSubmit={(event) => {
        event.preventDefault();
        const problem = draft === raw ? null : onCommit(draft);
        setError(problem);
        if (!problem) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
    >
      <label className="text-sm font-medium text-ink-soft">
        <span className="mb-1 block">{item.label}</span>
        <input autoFocus autoComplete="off" placeholder={example} aria-invalid={error !== null} className="h-9 w-full rounded border border-control-line bg-paper px-2.5 text-ink" value={draft} onFocus={(event) => { event.target.select(); }} onChange={(event) => { setDraft(event.target.value); }} />
      </label>
      {error && <p role="alert" className="mt-1.5 text-sm text-danger">{error}</p>}
    </form>
  );
}

function draw(ctx: CanvasRenderingContext2D, { project, floor, run, placed, stood, measures, view, size, colours, ghost, isChosen, active }: {
  project: Project; floor: Floor; run: WallRun; placed: Placed[]; stood: Stood[]; measures: Measure[]; view: View; size: Size; colours: Colours & { plaster: string };
  ghost: { u: number; width: number; height: number; sill: number } | null; isChosen: (item: { kind: 'wall'; id: WallId } | { kind: 'opening'; id: OpeningId } | { kind: 'element'; id: ElementId }) => boolean; active: FaceRef | null;
}) {
  ctx.clearRect(0, 0, size.width, size.height);
  const rect = (x0: number, y0: number, x1: number, y1: number): [number, number, number, number] => {
    const [a, b] = [toScreen(view, { x: x0, y: y1 }), toScreen(view, { x: x1, y: y0 })];
    return [a.x, a.y, b.x - a.x, b.y - a.y];
  };
  const line = (a: Point, b: Point) => {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };
  for (const { face, from } of run.faces) {
    const stored = floor.walls[face.wall.id as WallId];
    ctx.fillStyle = stored?.glass?.tint ?? colours.plaster;
    ctx.fillRect(...rect(from, 0, from + face.length, stored?.height ?? 0));
  }
  for (const surface of surfacesOf(floor, stairHoles(project, floor.id))) {
    const here = surface.refs.some((ref) => 'wallId' in ref && run.faces.some(({ face }) => face.wall.id === ref.wallId && face.side === ref.side));
    if (here) paintSurface(ctx, view, project, floor, surface);
  }
  for (const { face, from } of run.faces) {
    const stored = floor.walls[face.wall.id as WallId];
    const height = stored?.height ?? 0;
    const visible = faceHeight(floor, face.wall, face.side);
    const base = Math.min(height, faceBase(floor, face.wall, face.side));
    if (stored?.frame) {
      ctx.fillStyle = stored.frame.colour;
      for (const { x0, x1, y0, y1 } of membersOf(stored.frame, face.length, stored.glass ? 0 : base, height)) ctx.fillRect(...rect(from + x0, y0, from + x1, y1));
    }
    if (base > 0) {
      // Behind a platform that covers the whole room.
      ctx.fillStyle = colours.below;
      ctx.fillRect(...rect(from, 0, from + face.length, base));
      ctx.strokeStyle = colours.soft;
      ctx.lineWidth = 1.5;
      line(toScreen(view, { x: from, y: base }), toScreen(view, { x: from + face.length, y: base }));
    }
    if (visible < height) {
      // Above the ceiling nothing can be seen from this room.
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = colours.below;
      ctx.fillRect(...rect(from, visible, from + face.length, height));
      ctx.globalAlpha = 1;
      ctx.strokeStyle = colours.soft;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      line(toScreen(view, { x: from, y: visible }), toScreen(view, { x: from + face.length, y: visible }));
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = colours.wall;
    ctx.lineWidth = 1;
    ctx.strokeRect(...rect(from, 0, from + face.length, height));
    const wallId = face.wall.id as WallId;
    if (isChosen({ kind: 'wall', id: wallId }) || (active?.wallId === wallId && active.side === face.side)) {
      ctx.strokeStyle = colours.accent;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(...rect(from, 0, from + face.length, height));
    }
  }
  for (const { opening, face, u } of placed) {
    drawOpening(ctx, view, project, floor, colours.plaster, { opening, face, u });
    if (isChosen({ kind: 'opening', id: opening.id })) {
      ctx.strokeStyle = colours.accent;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(...rect(u, opening.sill, u + opening.width, opening.sill + opening.height));
    }
  }
  for (const { item, u, z } of stood) {
    drawFront(ctx, view, project, item, u, z);
    if (!isChosen({ kind: 'element', id: item.id })) continue;
    ctx.strokeStyle = colours.accent;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(...rect(u, z, u + item.size.width, z + item.size.height));
  }
  if (ghost) {
    ctx.strokeStyle = colours.accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(...rect(ghost.u, ghost.sill, ghost.u + ghost.width, ghost.sill + ghost.height));
    ctx.setLineDash([]);
  }
  ctx.strokeStyle = colours.wall;
  ctx.lineWidth = 3;
  line(toScreen(view, { x: -300, y: 0 }), toScreen(view, { x: run.length + 300, y: 0 }));

  ctx.strokeStyle = colours.soft;
  ctx.lineWidth = 1;
  for (const each of measures) {
    const { a, b } = screenPlace(each, view);
    line(a, b);
    for (const end of [a, b]) {
      if (upright(each)) line({ x: end.x - 5, y: end.y }, { x: end.x + 5, y: end.y });
      else line({ x: end.x, y: end.y - 5 }, { x: end.x, y: end.y + 5 });
    }
  }
}

const LINE = '#5a6068';

/** An item from the front, from the same parts as in 3D. An imported model has no parts, so it is drawn as its box. */
function drawFront(ctx: CanvasRenderingContext2D, view: View, project: Project, item: Item, u: number, z: number) {
  const { width, height } = item.size;
  const looks = new Map(partsOf(project, item).map(({ key, standard }) => {
    const id = item.finishes[key];
    return [key, { colour: (id && project.materials[id]?.colour) ?? standard.colour, opacity: id ? 1 : standard.opacity }] as const;
  }));
  const pieces = modelOf(project, item.spec)
    ? [{ part: [...looks.keys()][0] ?? '', ring: [{ x: -width / 2, y: 0 }, { x: width / 2, y: 0 }, { x: width / 2, y: height }, { x: -width / 2, y: height }] }]
    : flatView(buildItem(item), 'front');
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 0.75;
  for (const { part, ring } of pieces) {
    ctx.beginPath();
    for (const p of ring) {
      const at = toScreen(view, { x: u + width / 2 + p.x, y: z + p.y });
      ctx.lineTo(at.x, at.y);
    }
    ctx.closePath();
    const look = looks.get(part);
    ctx.globalAlpha = Math.max(0.4, look?.opacity ?? 1);
    ctx.fillStyle = look?.colour ?? '#f2f1ed';
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
  }
}

/** A door, window or cut-out as it looks from this side when it is closed. */
function drawOpening(ctx: CanvasRenderingContext2D, view: View, project: Project, floor: Floor, plaster: string, { opening, face, u }: Placed) {
  const material = opening.materialId ? project.materials[opening.materialId] : undefined;
  const corner = toScreen(view, { x: u, y: opening.sill + opening.height });
  const mirrored = face.side === 'left';
  /** From distances along the wall and heights to the screen. */
  const place = ({ x, y }: Point) => toScreen(view, { x: mirrored ? u + opening.width - (x - opening.offset) : u + x - opening.offset, y });
  const path = (...rings: (readonly Point[])[]) => {
    ctx.beginPath();
    for (const ring of rings) {
      ring.forEach((point, index) => {
        const p = place(point);
        if (index === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
    }
  };
  /** A rectangle in distances from the near edge and heights above the sill. */
  const box = (x0: number, y0: number, x1: number, y1: number) => {
    const [a, b] = [place({ x: opening.offset + x0, y: opening.sill + y0 }), place({ x: opening.offset + x1, y: opening.sill + y1 })];
    ctx.beginPath();
    ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  };
  const look = (plain: string): string | CanvasPattern => {
    const canvas = material && textureOf(material, false);
    const pattern = canvas && ctx.createPattern(canvas, 'repeat');
    if (!canvas || !pattern) return material?.colour ?? plain;
    pattern.setTransform(new DOMMatrix([view.scale, 0, 0, view.scale, corner.x, corner.y]).scale(material.repeat.width / canvas.width, material.repeat.height / canvas.height));
    return pattern;
  };
  const paint = (fill: string | CanvasPattern, line = true) => {
    ctx.fillStyle = fill;
    ctx.fill();
    if (line) ctx.stroke();
  };
  const { width, height } = opening;
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;

  if (opening.kind === 'cutout') {
    const { niche, glass, frame, shelves } = opening.spec;
    const ring = openingRing(opening);
    path(ring);
    paint(niche ? look(plaster) : '#d9dee3');
    if (niche) paint('rgba(0, 0, 0, 0.12)');
    if (shelves) {
      for (const { from, to, bottom, top } of shelvesOf(opening, ring)) {
        path([{ x: from, y: bottom }, { x: to, y: bottom }, { x: to, y: top }, { x: from, y: top }]);
        paint(look('#f4f3ef'));
      }
    }
    if (!glass) return;
    const inner = frame > 0 ? inset(ring, frame) : null;
    ctx.save();
    ctx.globalAlpha = Math.max(0.15, 1 - glass.transparency);
    path(inner ?? ring);
    paint(glass.tint);
    ctx.restore();
    if (!inner) return;
    path(ring, inner);
    ctx.fillStyle = look('#f2f1ed');
    ctx.fill('evenodd');
    ctx.stroke();
    return;
  }

  box(0, 0, width, height);
  paint(opening.kind === 'window' ? look('#f2f1ed') : '#f2f1ed');
  if (opening.kind === 'window') {
    const { spec } = opening;
    const edge = Math.min(spec.frame, width / 5, height / 5);
    const [w, h] = [(width - 2 * edge) / spec.across, (height - 2 * edge) / spec.up];
    const [upright, level] = [Math.min(edge, w / 2) / 2, Math.min(edge, h / 2) / 2];
    for (let i = 0; i < spec.across; i += 1) {
      for (let j = 0; j < spec.up; j += 1) {
        box(edge + i * w + (i > 0 ? upright : 0), edge + j * h + (j > 0 ? level : 0), edge + (i + 1) * w - (i < spec.across - 1 ? upright : 0), edge + (j + 1) * h - (j < spec.up - 1 ? level : 0));
        paint(spec.glass.tint);
      }
    }
    const { grille, shutter } = spec;
    if (grille) {
      const [columns, rows] = [Math.max(1, Math.floor(width / grille.spacing)), Math.max(1, Math.floor(height / grille.spacing))];
      ctx.beginPath();
      const stroke = (a: Point, b: Point) => {
        const [p, q] = [place({ x: opening.offset + a.x, y: opening.sill + a.y }), place({ x: opening.offset + b.x, y: opening.sill + b.y })];
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
      };
      for (let i = 1; i < columns; i += 1) stroke({ x: (width * i) / columns, y: 0 }, { x: (width * i) / columns, y: height });
      for (let j = 1; j < rows && grille.pattern === 'crossed'; j += 1) stroke({ x: 0, y: (height * j) / rows }, { x: width, y: (height * j) / rows });
      ctx.lineWidth = Math.max(1, 14 * view.scale);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    // Shutters hang on the outside.
    if (!shutter || roomOnSide(floor, face.wall, face.side)) return;
    const leaves = shutter.type === 'roller' ? [[0, width]] : shutter.open ? [[-width / 2, 0], [width, width * 1.5]] : [[0, width / 2], [width / 2, width]];
    for (const [from, to] of leaves) {
      if (shutter.type === 'roller') box(0, shutter.open ? height : 0, width, height + 180);
      else box(from ?? 0, 0, to ?? 0, height);
      paint(look('#f4f3ef'));
    }
    return;
  }

  const { spec, hinge } = opening;
  const edge = Math.min(50, width / 5, height / 5);
  const clear = width - 2 * edge;
  const pair = spec.type === 'double' || spec.type === 'french' || spec.type === 'folding';
  const leaves = pair ? [[edge, width / 2], [width / 2, width - edge]] as const : [[edge, width - edge]] as const;
  const at = Math.min(1000, height / 2);
  leaves.forEach(([from, to], index) => {
    box(from, 0, to, height - edge);
    paint(look('#f4f3ef'));
    if (spec.type === 'french') {
      const stile = Math.min(90, clear / 10);
      box(from + stile, stile * 2, to - stile, height - edge - stile);
      paint('#cfe0e6');
    }
    // Away from the hinges. Where two leaves meet, both have a handle, and a folding door has one at its free end.
    const latchAtEnd = pair && spec.type !== 'folding' ? index === 0 : hinge === 'start';
    if (spec.type === 'folding' && (index === 1) !== (hinge === 'start')) return;
    const x = latchAtEnd ? to - 60 : from + 60;
    const inwards = latchAtEnd ? -1 : 1;
    ctx.fillStyle = LINE;
    if (spec.handle === 'lever') box(x, at - 10, x + inwards * 110, at + 10);
    else if (spec.handle === 'knob') box(x - 25, at - 25, x + 25, at + 25);
    else if (spec.handle === 'pull') box(x - 11, at - 200, x + 11, at + 200);
    if (spec.handle !== 'none') ctx.fill();
    if (!spec.lock) return;
    box(x - 17, at - 130, x + 17, at - 70);
    ctx.fill();
  });
  // The rail of a sliding door is on the side that it slides on.
  if (spec.type === 'sliding' && opening.swingSide === face.side) {
    box(hinge === 'start' ? -width : 0, height + 25, hinge === 'start' ? width : 2 * width, height + 65);
    paint('#8c8f92');
  }
}
