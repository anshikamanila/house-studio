import { bay, buildItem, flatView, partsOf } from '@house/furniture';
import { layoutStorage, sectionAt, withSection, type Bay, type Section as Part } from '@house/geometry';
import { HANDLES, type Item, type SpecOf } from '@house/model';
import { useState } from 'react';
import { Change, Choice, LengthField, NumberField, Section, Tick, type PanelProps } from './fields.tsx';

const FILLS: readonly (readonly [Bay['fill'], string])[] = [['shelves', 'Shelves'], ['drawers', 'Drawers'], ['rail', 'Hanging rail'], ['open', 'Empty']];
const DOORS: readonly (readonly [Bay['door'], string])[] = [['none', 'None'], ['left', 'Hinged on the left'], ['right', 'Hinged on the right'], ['pair', 'Pair of doors'], ['lift', 'Lifts up'], ['sliding', 'Sliding doors']];
const FRONTS: readonly (readonly [SpecOf<'storage'>['front'], string])[] = [['flat', 'Flat'], ['framed', 'Framed'], ['glass', 'Glass'], ['slatted', 'Slatted']];
const HANDLE_NAMES: Record<(typeof HANDLES)[number], string> = { bar: 'Bars', knob: 'Knobs', cup: 'Cups', none: 'None, push to open' };
const DEEPEST = 6;

/** What is inside a cabinet: bays that can be divided, each with its own shelves, drawers, rail and doors. */
export function CabinetSection({ item, spec, set, project }: PanelProps & { item: Item; spec: SpecOf<'storage'>; set: (item: Item) => string | null }) {
  const [path, setPath] = useState<readonly number[]>([]);
  const unit = project.settings.displayUnit;
  const { width, height } = item.size;
  const change = (next: Partial<SpecOf<'storage'>>) => set({ ...item, spec: { ...spec, ...next } });
  const { cells } = layoutStorage({ width, height, board: spec.board, plinth: spec.base.height, top: spec.top?.thickness ?? 0, gap: spec.gap, inside: spec.inside });
  // The bay may be gone after an undo.
  const at = Math.max(0, cells.findIndex((cell) => cell.path.join() === path.join()));
  const cell = cells[at];
  if (!cell) return null;
  const chosen = cell.bay;
  const here = cell.path;
  const up = here.slice(0, -1);
  const parent = here.length > 0 ? sectionAt(spec.inside, up) : null;
  const index = here.at(-1) ?? 0;
  const own = parent?.kind === 'split' ? parent.parts[index] : undefined;
  const setInside = (inside: Part) => change({ inside });
  const setBay = (next: Partial<Bay>) => setInside(withSection(spec.inside, here, () => ({ ...chosen, ...next })));
  const divide = (way: 'columns' | 'rows') => {
    const problem = parent?.kind === 'split' && parent.way === way
      ? setInside(withSection(spec.inside, up, (old) => (old.kind === 'split' ? { ...old, parts: [...old.parts.slice(0, index + 1), { size: null, section: chosen }, ...old.parts.slice(index + 1)] } : old)))
      : setInside(withSection(spec.inside, here, () => ({ kind: 'split', way, parts: [{ size: null, section: chosen }, { size: null, section: chosen }] })));
    if (!problem && !(parent?.kind === 'split' && parent.way === way)) setPath([...here, 0]);
    return problem;
  };
  const remove = () => {
    const problem = setInside(withSection(spec.inside, up, (old) => {
      if (old.kind !== 'split') return old;
      const parts = old.parts.filter((_, each) => each !== index);
      const [last] = parts;
      // What is left takes the space, so one of them has to have an automatic size.
      return parts.length === 1 && last ? last.section : { ...old, parts: parts.some((part) => part.size === null) ? parts : parts.map((part, each) => (each === 0 ? { ...part, size: null } : part)) };
    }));
    if (!problem) setPath([]);
    return problem;
  };
  const setSize = (size: number | null) => setInside(withSection(spec.inside, up, (old) => (old.kind === 'split' ? { ...old, parts: old.parts.map((part, each) => (each === index ? { ...part, size } : part)) } : old)));
  const looks = new Map(partsOf(project, item).map(({ key, standard }) => {
    const id = item.finishes[key];
    return [key, (id && project.materials[id]?.colour) ?? standard.colour] as const;
  }));
  const across = parent?.kind === 'split' && parent.way === 'columns';
  const clear = across ? cell.inside.x1 - cell.inside.x0 : cell.inside.z1 - cell.inside.z0;
  const fixed = own?.size ?? null;
  const percent = (value: number, all: number) => `${(value / all) * 100}%`;
  return (
    <>
      <Section title="Inside">
        <div role="group" aria-label="Bays, seen from the front" className="relative mx-auto max-h-64" style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(256 * width) / height}px)` }}>
          <svg aria-hidden viewBox={`${-width / 2} ${-height} ${width} ${height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
            {flatView(buildItem(item), 'front').map(({ part, ring }, each) => <polygon key={each} points={ring.map((p) => `${p.x},${-p.y}`).join(' ')} fill={looks.get(part) ?? '#f2f1ed'} stroke="#4a5058" strokeWidth={0.75} vectorEffect="non-scaling-stroke" />)}
          </svg>
          {cells.map(({ front, path: own }, each) => (
            <button
              key={own.join()} type="button" aria-label={`Bay ${each + 1}`} aria-pressed={each === at} onClick={() => { setPath(own); }}
              className={`absolute cursor-pointer ${each === at ? 'outline-2 -outline-offset-2 outline-accent' : 'hover:outline-1 hover:-outline-offset-1 hover:outline-accent'}`}
              style={{ left: percent(front.x0 + width / 2, width), top: percent(height - front.z1, height), width: percent(front.x1 - front.x0, width), height: percent(front.z1 - front.z0, height) }}
            />
          ))}
        </div>
        {cells.length > 1 && <p className="text-sm text-ink-soft">Bay {at + 1} of {cells.length}. Click another one to change it.</p>}
        <Choice label="Contents" value={chosen.fill} options={FILLS} onChange={(fill) => setBay({ fill, ...(fill === 'shelves' && chosen.shelves === 0 ? { shelves: 1 } : {}) })} />
        {chosen.fill === 'shelves' && <NumberField label="Number of shelves" value={chosen.shelves} from={0} to={30} whole onCommit={(shelves) => setBay({ shelves })} />}
        {chosen.fill === 'drawers' && (
          <>
            <NumberField label="Number of drawers" value={chosen.drawers.length} from={1} to={20} whole onCommit={(count) => setBay({ drawers: Array.from({ length: count }, (_, each) => chosen.drawers[each] ?? null) })} />
            {chosen.drawers.length > 1 && chosen.drawers.map((size, each) => (
              <Automatic
                key={`${here.join()} ${each}`} label={`Drawer ${each + 1} front height`} unit={unit} size={size} now={drawerNow(cell, spec.gap, each)}
                onCommit={(next) => setBay({ drawers: chosen.drawers.map((old, other) => (other === each ? next : old)) })}
              />
            ))}
          </>
        )}
        <Choice label="Door" value={chosen.door} options={DOORS} onChange={(door) => setBay({ door })} />
        {own && <Automatic key={here.join()} label={across ? 'Clear width of this bay' : 'Clear height of this bay'} unit={unit} size={fixed} now={clear} onCommit={setSize} />}
        <div className="flex flex-wrap gap-2">
          {here.length < DEEPEST && <Change disabled={parent?.kind === 'split' && parent.way === 'columns' && parent.parts.length >= 12} onClick={() => divide('columns')}>Split side by side</Change>}
          {here.length < DEEPEST && <Change disabled={parent?.kind === 'split' && parent.way === 'rows' && parent.parts.length >= 12} onClick={() => divide('rows')}>Split up and down</Change>}
          {own && <Change onClick={remove}>Remove this bay</Change>}
        </div>
        {cells.length > 1 && <Change variant="quiet" onClick={() => setInside(bay('shelves', { door: 'pair' }))}>Start again with one bay</Change>}
      </Section>
      <Section title="Cabinet">
        <Choice label="Doors and drawer fronts" value={spec.front} options={FRONTS} onChange={(front) => change({ front })} />
        <Choice label="Handles" value={spec.handle} options={HANDLES.map((each) => [each, HANDLE_NAMES[each]] as const)} onChange={(handle) => change({ handle })} />
        <Tick label="Has a lock" checked={spec.lock} onChange={(lock) => change({ lock })} />
        <Tick label="Has a back panel" checked={spec.back} onChange={(back) => change({ back })} />
        <div className="flex gap-3">
          <LengthField label="Board thickness" value={spec.board} unit={unit} onCommit={(board) => change({ board })} />
          <LengthField label="Gap at fronts" value={spec.gap} unit={unit} onCommit={(gap) => change({ gap })} />
        </div>
        <Choice label="Stands on" value={spec.base.height === 0 ? 'none' : spec.base.legs ? 'legs' : 'plinth'} options={[['none', 'Its bottom'], ['plinth', 'A plinth'], ['legs', 'Legs']]} onChange={(way) => change({ base: way === 'none' ? { height: 0, legs: false } : { height: spec.base.height || 100, legs: way === 'legs' } })} />
        {spec.base.height > 0 && <LengthField label={spec.base.legs ? 'Leg height' : 'Plinth height'} value={spec.base.height} unit={unit} onCommit={(high) => change({ base: { ...spec.base, height: high } })} />}
        <Tick label="Has a worktop" checked={spec.top !== null} onChange={(on) => change({ top: on ? { thickness: 30, overhang: 20 } : null })} />
        {spec.top && (
          <div className="flex gap-3">
            <LengthField label="Worktop thickness" value={spec.top.thickness} unit={unit} onCommit={(thickness) => change({ top: { overhang: spec.top?.overhang ?? 0, thickness } })} />
            <LengthField label="Worktop overhang" value={spec.top.overhang} unit={unit} onCommit={(overhang) => change({ top: { thickness: spec.top?.thickness ?? 30, overhang } })} />
          </div>
        )}
      </Section>
    </>
  );
}

function drawerNow(cell: { bay: Bay; inside: { z0: number; z1: number }; front: { z0: number; z1: number } }, gap: number, index: number): number {
  const { bay: own, inside, front } = cell;
  const area = own.door === 'none' ? front : inside;
  const known = own.drawers.reduce<number>((sum, size) => sum + (size ?? 0), 0);
  const open = own.drawers.filter((size) => size === null).length;
  return own.drawers[index] ?? Math.max(0, (area.z1 - area.z0 - gap * (own.drawers.length - 1) - known) / Math.max(1, open));
}

/** A size that is either typed or shares what is left. */
function Automatic({ label, unit, size, now, onCommit }: { label: string; unit: PanelProps['project']['settings']['displayUnit']; size: number | null; now: number; onCommit: (size: number | null) => string | null }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <div className="w-full"><LengthField label={label} value={Math.round(now * 100) / 100} unit={unit} {...(size === null ? { hint: 'Automatic. Type a size to fix it.' } : {})} onCommit={(next) => (next > 0 ? onCommit(next) : 'Enter a length greater than 0.')} /></div>
      {size !== null && <Change variant="quiet" className="text-action" onClick={() => onCommit(null)}>Make automatic</Change>}
    </div>
  );
}
