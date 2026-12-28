import { CATALOGUE, CATEGORIES, isOwn, searchLibrary, type Category, type Definition, type Mount } from '@house/furniture';
import { deriveFloor, leftOf, type Point } from '@house/geometry';
import { sizeOn, type Support } from '@house/interaction';
import { activeRooms, elementsOf, lengthText, type DisplayUnit, type Floor, type ProjectId, type WallId } from '@house/model';
import { useContext, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { describeError } from '../app/services.ts';
import { ImagesContext } from '../materials/images.ts';
import type { Editor } from '../plan2d/editor.ts';
import { toPlan } from '../plan2d/view.ts';
import { Button, Dialog, DialogActions, ErrorText, inputClass } from '../ui/controls.tsx';
import { ImportDialog } from './ImportDialog.tsx';
import { ItemPicture } from './ItemPicture.tsx';
import { forget, loadLibrary, takeUp, useLibrary } from './store.ts';

const ROW = 148; // pixels
const COLUMNS = 2;
const DRAG_START = 6; // pixels
type Filter = Category | 'all' | 'own' | Mount;
const GOES: readonly (readonly [Mount, string])[] = [['ceiling', 'On the ceiling'], ['beam', 'On a beam'], ['wall', 'On a wall'], ['floor', 'On the floor or furniture'], ['inset', 'In the floor'], ['platform', 'In a platform']];
const isMount = (filter: Filter): filter is Mount => GOES.some(([mount]) => mount === filter);
const PUT: readonly (readonly [Support, string])[] = [['floor', 'the floor or furniture'], ['wall', 'a wall'], ['ceiling', 'the ceiling'], ['beam', 'a beam']];

/** Everything that can be placed. A click takes an item up, and dragging puts it straight where it goes. */
export function LibraryPanel({ editor, projectId, unit }: { editor: Editor; projectId: ProjectId; unit: DisplayUnit }) {
  const files = useContext(ImagesContext);
  const held = useStore(editor.store, (state) => state.held);
  const { own, damaged, problem } = useLibrary();
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [importing, setImporting] = useState(false);
  const [removing, setRemoving] = useState<Definition | null>(null);
  const wanted = useDeferredValue(text);
  const id = useId();
  useEffect(() => { void loadLibrary(); }, []);
  const found = useMemo(() => {
    const mine: Definition[] = own.map((each) => each.definition);
    const all = filter === 'own' ? mine : [...mine, ...CATALOGUE];
    if (isMount(filter)) return searchLibrary(all.filter((each) => each.mount === filter || (filter === 'beam' && each.mount === 'ceiling' && each.spec.form === 'vent')), wanted, null);
    return searchLibrary(all, wanted, filter === 'all' || filter === 'own' ? null : filter);
  }, [own, wanted, filter]);
  return (
    <aside aria-label="Library" className="flex w-[248px] shrink-0 flex-col border-r border-rule bg-sheet">
      <div className="flex items-center justify-between pt-3 pr-2 pl-4">
        <h2 className="text-lg font-semibold">Library</h2>
        <Button variant="quiet" onClick={() => { editor.setLibrary(false); }}>Close</Button>
      </div>
      <div className="flex flex-col gap-2 border-b border-rule px-4 pt-1 pb-3">
        <label htmlFor={id} className="sr-only">Search the library</label>
        <input id={id} type="search" autoComplete="off" placeholder="Search, such as mattress" className={inputClass} value={text} onChange={(event) => { setText(event.target.value); }} />
        <select aria-label="Category" className={`${inputClass} text-[15px]`} value={filter} onChange={(event) => { setFilter(event.target.value as Filter); }}>
          <option value="all">Everything</option>
          <option value="own">My items</option>
          <optgroup label="Kind">{CATEGORIES.map((category) => <option key={category}>{category}</option>)}</optgroup>
          <optgroup label="Where it goes">{GOES.map(([mount, name]) => <option key={mount} value={mount}>{name}</option>)}</optgroup>
        </select>
      </div>
      <p role="status" className="px-4 pt-2 text-sm text-ink-soft">{found.length === 0 ? emptyText(filter, wanted) : `${found.length.toLocaleString()} ${found.length === 1 ? 'item' : 'items'}`}</p>
      {problem && <div className="px-4"><ErrorText>{problem}</ErrorText></div>}
      {damaged > 0 && <div className="px-4"><ErrorText>{damaged === 1 ? 'One of your items is damaged and is not shown.' : `${damaged} of your items are damaged and are not shown.`}</ErrorText></div>}
      <Cards key={`${filter} ${wanted}`} items={found} unit={unit} held={held} onTake={(item, dropping) => { takeUp(editor, projectId, files, item, dropping); }} onLetGo={() => { if (editor.store.getState().dropping) editor.setTool('select'); }} />
      {held ? (
        <div className="flex flex-col gap-2 border-t border-rule p-3">
          <p className="px-1 text-sm"><span className="font-semibold">{held.name}</span><span className="text-ink-soft"> is ready. {PLACES[held.mount]}</span></p>
          {PUT.some(([to]) => to === held.mount) && (
            <label className="flex items-center gap-2 px-1 text-sm">
              <span className="shrink-0">Put it on</span>
              <select
                className={`${inputClass} text-[15px]`} value={held.mount}
                onChange={(event) => {
                  const to = PUT.find(([each]) => each === event.target.value)?.[0];
                  if (to) editor.hold({ ...held, mount: to, at: to === 'wall' ? 1200 : 0, size: sizeOn(to, held.spec, held.size) });
                }}
              >
                {PUT.map(([to, name]) => <option key={to} value={to}>{name}</option>)}
              </select>
            </label>
          )}
          <div className="flex gap-1.5">
            <Button className="flex-1" onClick={() => { editor.pick(null, { shift: false, at: middleFor(editor, held) }); }}>Place in the middle</Button>
            <Button aria-label="Turn 90° left" title="Turn 90° left (Shift+,)" className="w-9 !px-0" onClick={() => { editor.turnHeld(1); }}><Turn /></Button>
            <Button aria-label="Turn 90° right" title="Turn 90° right (Shift+.)" className="w-9 !px-0" onClick={() => { editor.turnHeld(-1); }}><Turn right /></Button>
          </div>
          {isOwn(held) && <Button variant="danger" onClick={() => { setRemoving(held); }}>Remove from my items</Button>}
        </div>
      ) : <div className="border-t border-rule p-3"><Button className="w-full" onClick={() => { setImporting(true); }}>Import a 3D model</Button></div>}
      {importing && <ImportDialog unit={unit} onClose={() => { setImporting(false); }} onReady={(definition) => { takeUp(editor, projectId, files, definition); }} />}
      {removing && <RemoveDialog definition={removing} onClose={() => { setRemoving(null); }} onRemoved={() => { editor.setTool('select'); }} />}
    </aside>
  );
}
const PLACES: Record<Definition['mount'], string> = {
  floor: 'Click where it goes.', wall: 'Click near a wall.', ceiling: 'Click where it goes. It hangs from the ceiling above, or from a beam if there is one.', beam: 'Click on or beside a beam.', platform: 'Click at the side of a raised platform.', inset: 'Click where it goes into the floor.',
};
const emptyText = (filter: Filter, text: string) =>
  (text.trim() ? `Nothing matches “${text.trim()}”. Try another word or category.`
    : filter === 'own' ? 'Nothing here yet. Select an item on the plan and choose Keep in my items, or import a 3D model.' : 'Nothing here yet. Import a 3D model.');

const Turn = ({ right = false }: { right?: boolean }) => (
  <svg aria-hidden viewBox="0 0 20 20" className={`mx-auto h-5 w-5 fill-none stroke-current ${right ? '-scale-x-100' : ''}`} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9.500a6 6 0 1 1 2 5M4 4.500v5h5" /></svg>
);

/** Only the rows in view are drawn, so that thousands of items stay quick. */
function Cards({ items, unit, held, onTake, onLetGo }: { items: readonly Definition[]; unit: DisplayUnit; held: Definition | null; onTake: (item: Definition, dropping: boolean) => void; onLetGo: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [{ top, height }, setSpan] = useState({ top: 0, height: 600 });
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => { setSpan((span) => ({ ...span, height: element.clientHeight })); });
    observer.observe(element);
    return () => { observer.disconnect(); };
  }, []);
  const rows = Math.ceil(items.length / COLUMNS);
  const first = Math.max(0, Math.floor(top / ROW) - 1);
  const last = Math.min(rows, Math.ceil((top + height) / ROW) + 1);
  const begin = (item: Definition) => (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    // A finger would otherwise keep sending everything to the card.
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const from = { x: event.clientX, y: event.clientY };
    let taken = false;
    const move = (next: PointerEvent) => {
      if (taken || Math.hypot(next.clientX - from.x, next.clientY - from.y) < DRAG_START) return;
      taken = true;
      onTake(item, true);
    };
    const stop = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
      if (taken) onLetGo(); // a view that it was dropped on has placed it by now
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
  };
  return (
    <div ref={box} data-testid="library-items" tabIndex={-1} className="relative min-h-0 flex-1 overflow-y-auto" onScroll={(event) => { const { scrollTop } = event.currentTarget; setSpan((span) => ({ ...span, top: scrollTop })); }}>
      <ul style={{ height: rows * ROW }} className="relative">
        {items.slice(first * COLUMNS, last * COLUMNS).map((item, index) => {
          const at = first * COLUMNS + index;
          const { width, depth, height: tall } = item.size;
          return (
            <li key={item.id} aria-setsize={items.length} aria-posinset={at + 1} className="absolute p-1" style={{ top: Math.floor(at / COLUMNS) * ROW, left: `calc(8px + ${at % COLUMNS} * (50% - 8px))`, width: 'calc(50% - 8px)', height: ROW }}>
              <button
                type="button" aria-pressed={held?.id === item.id} title={`${item.name}, ${sizeText([width, depth, tall], unit)}`} onPointerDown={begin(item)} onClick={() => { onTake(item, false); }} onDragStart={(event) => { event.preventDefault(); }}
                className={`flex h-full w-full cursor-grab touch-pan-y flex-col rounded border p-1.5 text-left select-none ${held?.id === item.id ? 'border-accent bg-hover' : 'border-transparent hover:bg-hover'}`}
              >
                <ItemPicture definition={item} className="h-[68px] w-full shrink-0" />
                <span className="mt-1 line-clamp-2 text-[13px] leading-tight font-medium">{item.name}</span>
                <span className="mt-auto truncate text-[11.5px] tracking-tight text-ink-soft">{sizeText([width, depth, tall], unit)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
/** With the unit once, at the end, where the unit allows it. */
function sizeText(lengths: number[], unit: DisplayUnit) {
  const all = lengths.map((length) => lengthText(length, unit));
  const suffix = unit === 'mm' || unit === 'cm' || unit === 'm' ? ` ${unit}` : '';
  return all.map((text, index) => (suffix && index < all.length - 1 && text.endsWith(suffix) ? text.slice(0, -suffix.length) : text)).join('×');
}

/** Where an item goes that is placed with a button and not with the pointer. */
function middleFor(editor: Editor, { mount }: Definition): Point {
  const { mode, view, size, face } = editor.store.getState();
  const floor = editor.current();
  const seen = toPlan(view, { x: size.width / 2, y: size.height / 2 });
  const rooms = [...activeRooms(floor).values()].sort((a, b) => b.netArea - a.netArea);
  if (mount === 'wall' || mode === 'wall') {
    const found = wallSpot(floor, face?.wallId ?? (rooms[0]?.boundary[0] as WallId | undefined), face?.side ?? null);
    if (found) return found;
  }
  if (mount === 'beam') {
    const [beam] = elementsOf(floor, 'beam');
    if (beam) return { x: (beam.from.x + beam.to.x) / 2, y: (beam.from.y + beam.to.y) / 2 };
  }
  if (mount === 'platform') {
    const outline = elementsOf(floor, 'platform').find((each) => each.outline.kind === 'polygon' && each.height > 0)?.outline;
    const [a, b] = outline?.kind === 'polygon' ? outline.points : [];
    if (a && b) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  return mode === '3d' ? rooms[0]?.label ?? { x: 0, y: 0 } : seen;
}
function wallSpot(floor: Floor, id: WallId | undefined, side: 'left' | 'right' | null): Point | null {
  const wall = id && deriveFloor(floor).walls.get(id);
  if (!wall) return null;
  const out = leftOf(wall.direction);
  const by = ((side ?? (wall.leftRoom ? 'left' : 'right')) === 'left' ? 1 : -1) * (wall.thickness / 2 + 10);
  return { x: (wall.start.x + wall.end.x) / 2 + out.x * by, y: (wall.start.y + wall.end.y) / 2 + out.y * by };
}

function RemoveDialog({ definition, onClose, onRemoved }: { definition: Definition; onClose: () => void; onRemoved: () => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog title={`Remove ${definition.name} from your items?`} onClose={onClose}>
      <p>You can no longer place it in a project. Projects that already use it keep it.</p>
      {error && <ErrorText>{error}</ErrorText>}
      <DialogActions>
        <Button variant="quiet" onClick={onClose}>Cancel</Button>
        <Button
          variant="danger"
          onClick={() => {
            forget(definition.id).then(() => {
              onRemoved();
              onClose();
            }, (reason: unknown) => { setError(`It could not be removed (${describeError(reason)}).`); });
          }}
        >
          Remove
        </Button>
      </DialogActions>
    </Dialog>
  );
}
