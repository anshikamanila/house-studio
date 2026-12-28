import type { SnapKind } from '@house/geometry';
import type { DisplayUnit, Floor } from '@house/model';
import { useId } from 'react';
import { useStore } from 'zustand';
import { describePlan, showLength, type Editor } from '../plan2d/editor.ts';
import { drawingScale } from '../plan2d/view.ts';
import { preferences } from '../state/preferences.ts';
import { Button } from '../ui/controls.tsx';

const SNAPS: [SnapKind, string][] = [['vertex', 'Corners'], ['wall', 'Walls'], ['alignment', 'Alignment'], ['angle', '15° angles'], ['grid', 'Grid']];

export function ViewBar({ editor, floor, hasBelow, unit }: { editor: Editor; floor: Floor; hasBelow: boolean; unit: DisplayUnit }) {
  const view = useStore(editor.store, (state) => state.view);
  const pointer = useStore(editor.store, (state) => state.pointer);
  const { grid, dimensions, below, snap } = useStore(preferences);
  const snapMenu = useId();
  return (
    <footer className="flex h-12 shrink-0 items-center gap-1 border-t border-rule bg-sheet px-3 text-sm whitespace-nowrap">
      <Button variant="quiet" aria-label="Zoom out" onClick={() => { editor.zoom(1 / 1.25); }}>−</Button>
      <span className="w-14 text-center" title="Drawing scale on a standard screen">1:{drawingScale(view)}</span>
      <Button variant="quiet" aria-label="Zoom in" onClick={() => { editor.zoom(1.25); }}>+</Button>
      <Button variant="quiet" onClick={() => { editor.fit(); }}>Fit plan</Button>
      <span aria-hidden className="mx-2 h-5 w-px bg-rule" />
      <Check label="Grid" checked={grid} onChange={(value) => { preferences.setState({ grid: value }); }} />
      <Check label="Dimensions" checked={dimensions} onChange={(value) => { preferences.setState({ dimensions: value }); }} />
      {hasBelow && <Check label="Floor below" checked={below} onChange={(value) => { preferences.setState({ below: value }); }} />}
      <button type="button" popoverTarget={snapMenu} className="h-9 cursor-pointer rounded px-3 font-medium hover:bg-hover">Snapping</button>
      <div id={snapMenu} popover="auto" className="snap-menu rounded-md border border-control-line bg-sheet p-3 text-ink">
        <fieldset className="flex flex-col">
          <legend className="px-3 pb-1 font-medium">Snap to</legend>
          {SNAPS.map(([kind, label]) => (
            <Check key={kind} label={label} checked={snap[kind]} onChange={(value) => { preferences.setState({ snap: { ...snap, [kind]: value } }); }} />
          ))}
        </fieldset>
      </div>
      <p className="ml-auto hidden min-w-0 truncate text-ink-soft lg:block" data-testid="summary">{describePlan(floor)}</p>
      <p className="ml-auto min-w-0 truncate text-right lg:ml-0 lg:w-48 lg:shrink-0 text-ink-soft" data-testid="pointer">{pointer && `X ${showLength(pointer.x, unit)}  Y ${showLength(pointer.y, unit)}`}</p>
    </footer>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex h-9 cursor-pointer items-center gap-2 rounded px-3 font-medium hover:bg-hover">
      <input type="checkbox" className="h-4 w-4 accent-action" checked={checked} onChange={(event) => { onChange(event.target.checked); }} />
      {label}
    </label>
  );
}
