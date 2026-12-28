import { spanOf } from '@house/interaction';
import { UNIT_LABELS, lengthText, type DisplayUnit } from '@house/model';
import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { Button, inputClass } from '../ui/controls.tsx';
import { isBox, isDrawn, type Editor } from './editor.ts';

const ADD = { wall: 'Add wall', partition: 'Add partition', beam: 'Add beam', room: 'Add room', area: 'Add area', corners: 'Add corner' };

/** Exact values for the shape being drawn. Typing a digit while drawing goes straight to the first field. */
export function DrawPanel({ editor, unit }: { editor: Editor; unit: DisplayUnit }) {
  const draft = useStore(editor.store, (state) => state.draft);
  const typed = useStore(editor.store, (state) => state.typed);
  const first = useRef<HTMLInputElement>(null);
  const drawing = isDrawn(draft);

  useEffect(() => {
    if (!drawing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || !/^[\d.]$/.test(event.key)) return;
      if (event.target instanceof Element && event.target.closest('input, select, textarea, dialog')) return;
      event.preventDefault();
      first.current?.focus();
      editor.setTyped(0, event.key);
    };
    addEventListener('keydown', onKey);
    return () => { removeEventListener('keydown', onKey); };
  }, [drawing, editor]);

  if (draft?.kind === 'calibrate' && draft.second) return <CalibratePanel editor={editor} unit={unit} />;
  if (draft?.kind === 'measure') {
    const { length, across, up } = spanOf(draft.from, draft.to);
    return (
      <p role="status" data-testid="measure" className="pointer-events-none absolute top-4 left-1/2 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap gap-x-5 rounded-md border border-control-line bg-sheet px-4 py-2">
        <strong className="font-semibold">{lengthText(length, unit)}</strong><span>Across {lengthText(across, unit)}</span><span>Up {lengthText(up, unit)}</span>
      </p>
    );
  }
  if (!drawing) return null;
  const clear = draft.kind === 'room' ? ['Clear width', 'Clear depth'] : ['Width', 'Depth'];
  const labels = isBox(draft) ? clear.map((name) => `${name} (${UNIT_LABELS[unit]})`) : [`${draft.kind === 'wall' || draft.kind === 'partition' ? 'Centreline length' : 'Length'} (${UNIT_LABELS[unit]})`, 'Angle (degrees)'];
  const empty = typed.every((text) => text.trim() === '');
  return (
    <form
      className="absolute top-4 left-1/2 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-end gap-3 rounded-md border border-control-line bg-sheet p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        editor.submitTyped();
      }}
    >
      {([0, 1] as const).map((index) => (
        <label key={index} className="w-36 text-sm font-medium text-ink-soft">
          <span className="mb-1 block">{labels[index]}</span>
          <input
            ref={index === 0 ? first : undefined}
            className={inputClass}
            autoComplete="off"
            value={typed[index]}
            onChange={(event) => { editor.setTyped(index, event.target.value); }}
          />
        </label>
      ))}
      <Button variant="primary" type="submit" disabled={empty && !(draft.kind === 'corners' && draft.points.length > 2)}>{draft.kind === 'corners' && empty ? 'Finish area' : ADD[draft.kind]}</Button>
      <Button variant="quiet" onClick={() => { editor.cancel(); }}>Stop</Button>
    </form>
  );
}

function CalibratePanel({ editor, unit }: { editor: Editor; unit: DisplayUnit }) {
  const [text, setText] = useState('');
  return (
    <form
      className="absolute top-4 left-1/2 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-end gap-3 rounded-md border border-control-line bg-sheet p-3"
      onSubmit={(event) => {
        event.preventDefault();
        editor.calibrate(text);
      }}
    >
      <label className="w-56 text-sm font-medium text-ink-soft">
        <span className="mb-1 block">Real distance between points ({UNIT_LABELS[unit]})</span>
        <input autoFocus autoComplete="off" className={inputClass} value={text} onChange={(event) => { setText(event.target.value); }} />
      </label>
      <Button variant="primary" type="submit" disabled={text.trim() === ''}>Apply scale</Button>
    </form>
  );
}
