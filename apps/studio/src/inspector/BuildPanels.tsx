import { clearWidth, shapeRing, type DerivedWall } from '@house/geometry';
import {
  BUILDS, CLEAR_GLASS, blockedDoors, lengthText,
  type CutoutSpec, type DoorSpec, type DisplayUnit, type Floor, type GlassSpec, type Opening, type SingleCommand, type Wall, type WallBuild, type WindowSpec,
} from '@house/model';
import { DOOR_NAMES } from '../plan2d/newItems.ts';
import type { DoorType } from '@house/geometry';
import { CONSTRUCTIONS } from '../plan2d/ToolOptions.tsx';
import type { Editor } from '../plan2d/editor.ts';
import { Change, Choice, ColourField, LengthFact, LengthField, NumberField, Section, Tick } from './fields.tsx';

interface Shared { editor: Editor; floor: Floor; unit: DisplayUnit }

function GlassFields({ glass, unit, onChange }: { glass: GlassSpec; unit: DisplayUnit; onChange: (glass: GlassSpec) => string | null }) {
  return (
    <>
      <LengthField label="Glass thickness" value={glass.thickness} unit={unit} onCommit={(thickness) => onChange({ ...glass, thickness })} />
      <ColourField label="Glass tint" value={glass.tint} onCommit={(tint) => onChange({ ...glass, tint })} />
      <NumberField label="See-through (%)" value={Math.round(glass.transparency * 100)} from={0} to={100} onCommit={(percent) => onChange({ ...glass, transparency: percent / 100 })} />
    </>
  );
}

/** What a wall is made of, and whether it separates rooms. */
export function ConstructionSection({ editor, floor, unit, wall }: Shared & { wall: Wall }) {
  const { construction, frame, glass } = wall;
  const update = (change: Omit<Extract<SingleCommand, { type: 'wall.update' }>, 'type' | 'floorId' | 'wallId'>) => editor.runFromField({ type: 'wall.update', floorId: floor.id, wallId: wall.id, ...change });
  const set = (change: Partial<WallBuild>) => update({ build: { construction, frame, glass, ...change } });
  return (
    <Section title="Construction">
      <Choice label="Made of" value={construction} options={CONSTRUCTIONS} onChange={(next) => (next === construction ? null : update({ build: BUILDS[next] }))} />
      {construction === 'glass' && <Tick label="Frame around the glass" checked={frame !== null} onChange={(on) => set({ frame: on ? BUILDS.glass.frame : null })} />}
      {frame && (
        <>
          <div className="flex gap-3">
            <LengthField label="Post width" value={frame.post} unit={unit} onCommit={(post) => set({ frame: { ...frame, post } })} />
            <LengthField label="Rail width" value={frame.rail} unit={unit} onCommit={(rail) => set({ frame: { ...frame, rail } })} />
          </div>
          <LengthField label="Post spacing" value={frame.spacing} unit={unit} hint="The largest distance between posts. They are spread evenly." onCommit={(spacing) => set({ frame: { ...frame, spacing } })} />
          <ColourField label="Frame colour" value={frame.colour} onCommit={(colour) => set({ frame: { ...frame, colour } })} />
        </>
      )}
      {glass && <GlassFields glass={glass} unit={unit} onChange={(next) => set({ glass: next })} />}
      <Tick label="Separates rooms" checked={wall.dividesRooms} onChange={(dividesRooms) => update({ dividesRooms })} />
      {!wall.dividesRooms && <p className="text-sm text-ink-soft">This stands inside a room. The room keeps its shape, and its floor area leaves out what this covers.</p>}
    </Section>
  );
}

type Door = Extract<Opening, { kind: 'door' }>;
type Update = (change: { spec: DoorSpec | WindowSpec | CutoutSpec }) => string | null;
const HANDLES = [['lever', 'Lever'], ['knob', 'Knob'], ['pull', 'Pull bar'], ['none', 'None']] as const;
const HUNG: readonly DoorType[] = ['hinged', 'double', 'french', 'folding'];
/** How the end that a door turns on, or slides towards, is described. */
export const hingeLabel = (type: DoorType) => (type === 'sliding' || type === 'pocket' ? 'Slides towards' : type === 'folding' ? 'Folds towards' : 'Hinges');
export const hasHingeSide = (type: DoorType) => type !== 'double' && type !== 'french';

export function DoorSection({ floor, unit, door, wall, update }: Shared & { door: Door; wall: DerivedWall; update: Update }) {
  const { spec } = door;
  const set = (change: Partial<DoorSpec>) => update({ spec: { ...spec, ...change } });
  const clear = clearWidth({ type: spec.type, width: door.width, height: door.height, hinge: door.hinge, side: door.swingSide, thickness: wall.thickness });
  const blocked = blockedDoors(floor).find((each) => each.openingId === door.id);
  const platform = blocked && floor.elements[blocked.elementId];
  return (
    <Section title="Door type">
      <Choice label="Type" value={spec.type} options={Object.entries(DOOR_NAMES) as [DoorType, string][]} onChange={(type) => set({ type })} />
      <dl><LengthFact label="Clear width when open" value={Math.round(clear * 10) / 10} unit={unit} /></dl>
      {platform?.kind === 'platform' && (
        <p className="text-sm font-medium text-danger">{platform.name} is {lengthText(platform.height, unit)} high and stands in front of this door. Raise the threshold, or move the platform.</p>
      )}
      <Choice label="Handle" value={spec.handle} options={HANDLES} onChange={(handle) => set({ handle })} />
      {HUNG.includes(spec.type) && <NumberField label="Hinges on each leaf" value={spec.hinges} from={2} to={6} whole onCommit={(hinges) => set({ hinges })} />}
      <Tick label="Lock" checked={spec.lock} onChange={(lock) => set({ lock })} />
    </Section>
  );
}

export function WindowSection({ unit, spec, update }: { unit: DisplayUnit; spec: WindowSpec; update: Update }) {
  const set = (change: Partial<WindowSpec>) => update({ spec: { ...spec, ...change } });
  const { grille, shutter } = spec;
  return (
    <>
      <Section title="Frame and glass">
        <LengthField label="Frame width" value={spec.frame} unit={unit} onCommit={(frame) => set({ frame })} />
        <div className="flex gap-3">
          <NumberField label="Panes across" value={spec.across} from={1} to={40} whole onCommit={(across) => set({ across })} />
          <NumberField label="Panes up" value={spec.up} from={1} to={40} whole onCommit={(up) => set({ up })} />
        </div>
        <GlassFields glass={spec.glass} unit={unit} onChange={(glass) => set({ glass })} />
      </Section>
      <Section title="Grille and shutters">
        <Choice
          label="Grille" value={grille?.pattern ?? 'none'} options={[['none', 'None'], ['upright', 'Upright bars'], ['crossed', 'Crossed bars']]}
          onChange={(pattern) => set({ grille: pattern === 'none' ? null : { pattern, spacing: grille?.spacing ?? 120 } })}
        />
        {grille && <LengthField label="Bar spacing" value={grille.spacing} unit={unit} onCommit={(spacing) => set({ grille: { ...grille, spacing } })} />}
        <Choice
          label="Shutters" value={shutter?.type ?? 'none'} options={[['none', 'None'], ['hinged', 'Hinged pair'], ['roller', 'Roller']]}
          onChange={(type) => set({ shutter: type === 'none' ? null : { type, open: shutter?.open ?? true } })}
        />
        {shutter && <Tick label="Shutters open" checked={shutter.open} onChange={(open) => set({ shutter: { ...shutter, open } })} />}
      </Section>
    </>
  );
}

type Shape = CutoutSpec['shape'];
/** A plain start for an outline of one's own: a gable. */
const GABLE = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0.6 }, { x: 0.5, y: 1 }, { x: 0, y: 0.6 }];

export function CutoutSection({ unit, cutout, thickness, update }: { unit: DisplayUnit; cutout: Extract<Opening, { kind: 'cutout' }>; thickness: number; update: Update }) {
  const { spec, width, height } = cutout;
  const { shape, niche, glass, shelves } = spec;
  const set = (change: Partial<CutoutSpec>) => update({ spec: { ...spec, ...change } });
  const setShape = (type: Shape['type']) => {
    if (type === shape.type) return null;
    // From an arch or ellipse the corners would be a hundred points, so only a rectangle keeps its own.
    return set({ shape: type === 'polygon' ? { type, points: GABLE } : { type } });
  };
  const points = shape.type === 'polygon' ? shape.points : [];
  const setPoints = (next: { x: number; y: number }[]) => set({ shape: { type: 'polygon', points: next } });
  const move = (index: number, axis: 'x' | 'y', size: number) => (value: number) =>
    (value < 0 || value > size ? `Enter a length from 0 to ${lengthText(size, unit)}.` : setPoints(points.map((point, each) => (each === index ? { ...point, [axis]: value / size } : point))));
  const add = () => {
    // Halfway along the last side.
    const [last, first] = [points.at(-1), points[0]];
    return last && first ? setPoints([...points, { x: (last.x + first.x) / 2, y: (last.y + first.y) / 2 }]) : null;
  };
  const gap = shelves ? (height - shelves.count * shelves.thickness) / (shelves.count + 1) : 0;
  return (
    <>
      <Section title="Shape">
        <Outline shape={shape} width={width} height={height} />
        <Choice label="Outline" value={shape.type} options={[['rectangle', 'Rectangle'], ['arch', 'Arch'], ['ellipse', 'Ellipse'], ['polygon', 'Corners of your own']]} onChange={setShape} />
        {shape.type === 'polygon' && (
          <>
            <p className="text-sm text-ink-soft">Distances along the wall from the edge nearer end A, and up from the bottom.</p>
            <ol className="flex flex-col gap-3">
              {points.map((point, index) => (
                <li key={index} className="flex items-end gap-2">
                  <LengthField label={`Corner ${index + 1} along`} value={point.x * width} unit={unit} onCommit={move(index, 'x', width)} />
                  <LengthField label={`Corner ${index + 1} up`} value={point.y * height} unit={unit} onCommit={move(index, 'y', height)} />
                  <Change variant="quiet" className="px-2" aria-label={`Remove corner ${index + 1}`} disabled={points.length <= 3} onClick={() => setPoints(points.filter((_, each) => each !== index))}>×</Change>
                </li>
              ))}
            </ol>
            <Change onClick={add}>Add corner</Change>
          </>
        )}
      </Section>
      <Section title="Depth">
        <Choice
          label="Goes" value={niche?.side ?? 'through'} options={[['through', 'Right through the wall'], ['left', 'Niche on the left, from A to B'], ['right', 'Niche on the right, from A to B']]}
          onChange={(side) => set({ niche: side === 'through' ? null : { side, depth: niche?.depth ?? Math.round(thickness / 2) } })}
        />
        {niche && <LengthField label="Niche depth" value={niche.depth} unit={unit} hint={`Leaves ${lengthText(thickness - niche.depth, unit)} of wall behind it.`} onCommit={(depth) => set({ niche: { ...niche, depth } })} />}
      </Section>
      <Section title="Glass and shelves">
        <Tick label="Glass panel" checked={glass !== null} onChange={(on) => set(on ? { glass: CLEAR_GLASS, frame: 40 } : { glass: null, frame: 0 })} />
        {glass && (
          <>
            <GlassFields glass={glass} unit={unit} onChange={(next) => set({ glass: next })} />
            <LengthField label="Frame width" value={spec.frame} unit={unit} hint="0 for no frame." onCommit={(frame) => set({ frame })} />
          </>
        )}
        <Tick label="Shelves" checked={shelves !== null} onChange={(on) => set({ shelves: on ? { count: 2, thickness: 25 } : null })} />
        {shelves && (
          <>
            <div className="flex gap-3">
              <NumberField label="Number" value={shelves.count} from={1} to={30} whole onCommit={(count) => set({ shelves: { ...shelves, count } })} />
              <LengthField label="Shelf thickness" value={shelves.thickness} unit={unit} onCommit={(value) => set({ shelves: { ...shelves, thickness: value } })} />
            </div>
            {gap > 0
              ? <dl><LengthFact label="Clear height between shelves" value={Math.round(gap * 10) / 10} unit={unit} /></dl>
              : <p className="text-sm font-medium text-danger">These shelves do not fit in the height, so none are shown.</p>}
          </>
        )}
      </Section>
    </>
  );
}

function Outline({ shape, width, height }: { shape: Shape; width: number; height: number }) {
  const pad = Math.max(width, height) * 0.04;
  return (
    <svg role="img" aria-label="Outline of the cut-out" viewBox={`${-pad} ${-pad} ${width + 2 * pad} ${height + 2 * pad}`} className="h-28 w-full rounded border border-rule bg-paper">
      <polygon points={shapeRing(shape, width, height).map(({ x, y }) => `${x},${height - y}`).join(' ')} className="fill-hover stroke-ink" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
