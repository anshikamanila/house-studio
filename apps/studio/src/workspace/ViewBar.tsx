import type { SnapKind } from '@house/geometry';
import { CATEGORIES, type Category } from '@house/interaction';
import { showLength, type DisplayUnit, type Floor } from '@house/model';
import { useId } from 'react';
import { useStore } from 'zustand';
import { describePlan, type Editor } from '../plan2d/editor.ts';
import { showShortcut } from '../editing/shortcut.ts';
import { drawingScale } from '../plan2d/view.ts';
import { SNAP_DISTANCE, preferences } from '../state/preferences.ts';
import { Button, Check } from '../ui/controls.tsx';

const NAMES: Record<Category, string> = { walls: 'Walls', doors: 'Doors', windows: 'Windows', cutouts: 'Cut-outs', elements: 'Platforms, columns, beams and stairs', ceilings: 'False ceilings', furniture: 'Furniture', services: 'Air conditioning, lighting and services', rooms: 'Rooms', image: 'Plan image' };
const SNAPS: [SnapKind, string][] = [['vertex', 'Corners'], ['wall', 'Walls'], ['alignment', 'Alignment'], ['angle', '15° angles'], ['grid', 'Grid']];

export function ViewBar({ editor, floor, hasBelow, unit }: { editor: Editor; floor: Floor; hasBelow: boolean; unit: DisplayUnit }) {
  const view = useStore(editor.store, (state) => state.view);
  const pointer = useStore(editor.store, (state) => state.pointer);
  const mode = useStore(editor.store, (state) => state.mode);
  const onPlan = mode === 'plan' || mode === 'split';
  const { finishes, grid, dimensions, below, warnings, snap, snapDistance, show, select } = useStore(preferences);
  const itemMenu = useId();
  const hasItems = Object.values(floor.elements).some((element) => element.kind === 'item');
  const limited = [...Object.values(show), ...Object.values(select)].includes(false);
  const snapMenu = useId();
  return (
    <footer className="flex h-12 shrink-0 items-center gap-1 border-t border-rule bg-sheet px-3 text-sm whitespace-nowrap">
      {onPlan && (
        <>
          <Button variant="quiet" aria-label="Zoom out" onClick={() => { editor.zoom(1 / 1.25); }}>−</Button>
          <span className="w-14 text-center" title="Drawing scale on a standard screen">1:{drawingScale(view)}</span>
          <Button variant="quiet" aria-label="Zoom in" onClick={() => { editor.zoom(1.25); }}>+</Button>
          <Button variant="quiet" onClick={() => { editor.fit(); }}>Fit plan</Button>
          <span aria-hidden className="mx-2 h-5 w-px bg-rule" />
          <Check label="Grid" checked={grid} onChange={(value) => { preferences.setState({ grid: value }); }} />
          <Check label="Dimensions" checked={dimensions} onChange={(value) => { preferences.setState({ dimensions: value }); }} />
          <Check label="Finishes" checked={finishes} onChange={(value) => { preferences.setState({ finishes: value }); }} />
          {hasItems && <Check label="Warnings" checked={warnings} onChange={(value) => { preferences.setState({ warnings: value }); }} />}
          {hasBelow && <Check label="Floor below" checked={below} onChange={(value) => { preferences.setState({ below: value }); }} />}
        </>
      )}
      <button type="button" popoverTarget={snapMenu} className="h-9 cursor-pointer rounded px-3 font-medium hover:bg-hover">Snapping</button>
      <div id={snapMenu} popover="auto" className="snap-menu rounded-md border border-control-line bg-sheet p-3 text-ink">
        <fieldset className="flex flex-col">
          <legend className="px-3 pb-1 font-medium">Snap to</legend>
          {SNAPS.map(([kind, label]) => (
            <Check key={kind} label={label} checked={snap[kind]} onChange={(value) => { preferences.setState({ snap: { ...snap, [kind]: value } }); }} />
          ))}
        </fieldset>
        <label className="mt-1 block px-3 pb-1 font-medium">
          Snap within {snapDistance} pixels
          <input
            type="range" min={SNAP_DISTANCE.min} max={SNAP_DISTANCE.max} step={1} className="mt-1.5 block w-full accent-action" value={snapDistance}
            onChange={(event) => { preferences.setState({ snapDistance: Number(event.target.value) }); }}
          />
        </label>
        <p className="w-56 px-3 pt-1 whitespace-normal text-ink-soft">Hold {showShortcut('Mod')} while dragging to turn snapping off.</p>
      </div>
      <button type="button" popoverTarget={itemMenu} className="h-9 cursor-pointer rounded px-3 font-medium hover:bg-hover">{limited ? 'Items (limited)' : 'Items'}</button>
      <div id={itemMenu} popover="auto" className="snap-menu rounded-md border border-control-line bg-sheet p-4 text-ink">
        <table>
          <thead><tr className="text-left"><th className="pr-8 pb-1 font-medium" /><th className="pr-6 pb-1 font-medium">Show</th><th className="pb-1 font-medium">Select</th></tr></thead>
          <tbody>
            {CATEGORIES.map((category) => (
              <tr key={category} className="h-8">
                <th className="pr-8 text-left font-medium">{NAMES[category]}</th>
                <td>
                  {category !== 'image' && (
                    <input
                      type="checkbox" aria-label={`Show ${NAMES[category].toLowerCase()}`} className="h-4 w-4 accent-action" checked={show[category]}
                      onChange={(event) => { preferences.setState({ show: { ...show, [category]: event.target.checked } }); }}
                    />
                  )}
                </td>
                <td>
                  <input
                    type="checkbox" aria-label={`Select ${NAMES[category].toLowerCase()}`} className="h-4 w-4 accent-action"
                    checked={select[category] && (category === 'image' || show[category])} disabled={category !== 'image' && !show[category]}
                    onChange={(event) => { preferences.setState({ select: { ...select, [category]: event.target.checked } }); }}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ml-auto hidden min-w-0 truncate text-ink-soft lg:block" data-testid="summary">{describePlan(floor)}</p>
      <p className="ml-auto min-w-0 truncate text-right lg:ml-0 lg:w-48 lg:shrink-0 text-ink-soft" data-testid="pointer">{pointer && `X ${showLength(pointer.x, unit)}  Y ${showLength(pointer.y, unit)}`}</p>
    </footer>
  );
}
