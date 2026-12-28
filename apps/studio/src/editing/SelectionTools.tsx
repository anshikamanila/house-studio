import { actionsFor, type Action, type ActionContext } from '@house/interaction';
import { UNIT_LABELS, formatLength, type Floor, type Project } from '@house/model';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { BIN, type Editor } from '../plan2d/editor.ts';
import { CHOOSING } from '../plan2d/newItems.ts';
import { Button, Dialog, DialogActions, ErrorText, inputClass } from '../ui/controls.tsx';
import { showShortcut } from './shortcut.ts';

/** Everything that appears over the plan while items are being edited. */
export function SelectionTools({ editor, project, floor }: { editor: Editor; project: Project; floor: Floor }) {
  const selected = useStore(editor.store, (state) => state.selected);
  const clip = useStore(editor.store, (state) => state.clip);
  const menu = useStore(editor.store, (state) => state.menu);
  const dimension = useStore(editor.store, (state) => state.dimension);
  const dragging = useStore(editor.store, (state) => state.dragging || state.box !== null);
  // The choices of the current tool take the same place.
  const choosing = useStore(editor.store, (state) => CHOOSING.includes(state.tool));
  const context: ActionContext = { floor, selected, canPaste: clip !== null };
  return (
    <>
      {selected.length > 0 && !dragging && !choosing && <Toolbar editor={editor} context={context} />}
      {dragging && <Bin editor={editor} />}
      {menu && <ActionMenu key={`${menu.x} ${menu.y}`} editor={editor} context={context} at={menu} />}
      {dimension && (
        <DimensionField
          key={`${dimension.id} ${dimension.name}`} editor={editor} at={dimension.at}
          label={`${dimension.name} (${UNIT_LABELS[project.settings.displayUnit]})`} value={formatLength(Math.round(dimension.value * 100) / 100, project.settings.displayUnit)}
        />
      )}
      <QuestionDialog editor={editor} />
    </>
  );
}

function Toolbar({ editor, context }: { editor: Editor; context: ActionContext }) {
  const box = useRef<HTMLDivElement>(null);
  // The 3D and wall views have a row of their own controls at the top.
  const mode = useStore(editor.store, (state) => state.mode);
  const place = { plan: 'top-3 left-1/2', split: 'top-3 left-1/4 !max-w-[calc(50%-1.5rem)]', '3d': 'top-[calc(var(--view-options,44px)+12px)] left-1/2', wall: 'top-[calc(var(--view-options,44px)+12px)] left-1/2' }[mode];
  return (
    <div ref={box} role="toolbar" aria-label="Selection" className={`absolute ${place} flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap justify-center rounded-md border border-control-line bg-sheet p-1 text-sm`}>
      {actionsFor(context).filter((action) => action.common).map((action) => (
        <Button
          key={action.name} variant="quiet" className={`h-8 px-2.5 ${action.id === 'delete' ? 'text-danger' : ''}`}
          title={action.shortcut && showShortcut(action.shortcut)} onClick={() => { editor.act(action.id); }}
        >
          {action.name}
        </Button>
      ))}
      <Button
        variant="quiet" className="h-8 px-2.5" aria-haspopup="menu"
        onClick={() => {
          const { offsetLeft = 0, offsetTop = 0, offsetWidth = 0, offsetHeight = 0 } = box.current ?? {};
          // The toolbar is centred with a transform, which offsetLeft leaves out.
          editor.store.setState({ menu: { x: offsetLeft + offsetWidth / 2 - 120, y: offsetTop + offsetHeight + 4 } });
        }}
      >
        More
      </Button>
    </div>
  );
}

const SECTIONS: Action['section'][] = ['main', 'change', 'arrange', 'space', 'general'];

function ActionMenu({ editor, context, at }: { editor: Editor; context: ActionContext; at: { x: number; y: number } }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(at);
  const actions = actionsFor(context);
  useLayoutEffect(() => {
    const menu = ref.current;
    const parent = menu?.offsetParent;
    if (!menu || !parent) return;
    // Stay inside the plan.
    setPlace({ x: Math.max(4, Math.min(at.x, parent.clientWidth - menu.offsetWidth - 4)), y: Math.max(4, Math.min(at.y, parent.clientHeight - menu.offsetHeight - 4)) });
    menu.querySelector('button')?.focus();
  }, [at]);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) editor.closeMenu();
    };
    addEventListener('pointerdown', close, true);
    return () => { removeEventListener('pointerdown', close, true); };
  }, [editor]);
  return (
    <div
      ref={ref} role="menu" aria-label="Actions" tabIndex={-1} style={{ left: place.x, top: place.y }}
      className="absolute z-10 max-h-[calc(100%-8px)] w-60 overflow-y-auto rounded-md border border-control-line bg-sheet p-1"
      onContextMenu={(event) => { event.preventDefault(); }}
      onKeyDown={(event) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (event.key === 'Tab') editor.closeMenu();
        if (step === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        const items = [...event.currentTarget.querySelectorAll('button')];
        const now = items.findIndex((item) => item === document.activeElement);
        items[(now + step + items.length) % items.length]?.focus();
      }}
    >
      {SECTIONS.map((section) => actions.filter((action) => action.section === section)).filter((group) => group.length > 0).map((group) => (
        <div key={group[0]?.section} role="group" className="border-t border-rule py-1 first:border-0">
          {group.map((action) => (
            <button
              key={action.name} type="button" role="menuitem" onClick={() => { editor.act(action.id); }}
              className={`flex w-full cursor-pointer items-center justify-between gap-4 rounded px-3 py-1.5 text-left hover:bg-hover ${action.id === 'delete' ? 'text-danger' : ''}`}
            >
              {action.name}
              {action.shortcut && <span aria-hidden className="text-sm text-ink-soft">{showShortcut(action.shortcut)}</span>}
            </button>
          ))}
        </div>
      ))}
      {actions.length === 0 && <p className="px-3 py-1.5 text-sm text-ink-soft">Nothing here to change yet.</p>}
    </div>
  );
}

/** Appears while something is being dragged. Dropping on it deletes, with the same questions as any other way. */
function Bin({ editor }: { editor: Editor }) {
  const over = useStore(editor.store, (state) => state.overBin);
  const box = useStore(editor.store, (state) => state.box !== null);
  const kind = useStore(editor.store, (state) => state.selected[0]?.kind);
  const elsewhere = useStore(editor.store, (state) => state.elsewhere);
  if (box || elsewhere || kind === 'vertex' || kind === 'image') return null;
  return (
    <div
      data-testid="bin" style={BIN}
      className={`pointer-events-none absolute flex items-center justify-center rounded-md border-2 border-dashed border-danger font-medium ${over ? 'bg-danger text-paper' : 'bg-sheet text-danger'}`}
    >
      {over ? 'Release' : 'Delete'}
    </div>
  );
}

function DimensionField({ editor, at, label, value }: { editor: Editor; at: { x: number; y: number }; label: string; value: string }) {
  const [text, setText] = useState(value);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="absolute z-10 w-44 -translate-x-1/2 -translate-y-1/2 rounded-md border border-accent bg-sheet p-2"
      style={{ left: at.x, top: at.y }}
      onSubmit={(event) => {
        event.preventDefault();
        if (text === value) editor.closeDimension();
        else setError(editor.commitDimension(text));
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        editor.closeDimension();
      }}
    >
      <label className="text-sm font-medium text-ink-soft">
        <span className="mb-1 block">{label}</span>
        <input
          autoFocus autoComplete="off" className={inputClass} value={text} aria-invalid={error !== null}
          onFocus={(event) => { event.target.select(); }} onChange={(event) => { setText(event.target.value); }}
        />
      </label>
      {error && <ErrorText>{error}</ErrorText>}
    </form>
  );
}

function QuestionDialog({ editor }: { editor: Editor }) {
  const question = useStore(editor.store, (state) => state.question);
  if (!question) return null;
  return (
    <Dialog title={question.title} onClose={() => { editor.answer(false); }}>
      <p>{question.detail}</p>
      <DialogActions>
        <Button variant="quiet" onClick={() => { editor.answer(false); }}>Cancel</Button>
        <Button variant="danger" autoFocus onClick={() => { editor.answer(true); }}>{question.action}</Button>
      </DialogActions>
    </Dialog>
  );
}
