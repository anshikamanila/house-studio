import type { DisplayUnit, Floor, FloorId, Project } from '@house/model';
import { MAX_NAME_LENGTH, UNIT_LABELS, formatLength, parseLength } from '@house/model';
import { useState } from 'react';
import { useStore } from 'zustand';
import type { Editor, Mode } from '../plan2d/editor.ts';
import { Button, Dialog, DialogActions, ErrorText, Segments, inputClass } from '../ui/controls.tsx';

const MODES: readonly (readonly [Mode, string])[] = [['plan', 'Plan'], ['split', 'Plan and 3D'], ['3d', '3D'], ['wall', 'Wall']];

/** Switches between floors, lowest first, and adds new ones. */
export function FloorBar({ editor, project, floorId }: { editor: Editor; project: Project; floorId: FloorId }) {
  const [adding, setAdding] = useState(false);
  const mode = useStore(editor.store, (state) => state.mode);
  return (
    <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-1 border-b border-rule bg-sheet px-2 py-1">
      <FloorTabs project={project} floorId={floorId} onSelect={editor.setFloor} />
      <Button variant="quiet" onClick={() => { editor.cancel(); setAdding(true); }}>Add floor</Button>
      <div className="ml-auto shrink-0"><Segments label="View" value={mode} options={MODES} onChange={editor.setMode} /></div>
      {adding && <AddFloorDialog editor={editor} project={project} onClose={() => { setAdding(false); }} />}
    </div>
  );
}

export function FloorTabs({ project, floorId, onSelect }: { project: Project; floorId: FloorId; onSelect: (id: FloorId) => void }) {
  return (
    <div role="group" aria-label="Floors" className="flex min-w-24 gap-1 overflow-x-auto p-1">
      {project.floorOrder.map((id) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === floorId}
          onClick={() => { onSelect(id); }}
          className={`h-8 max-w-48 shrink-0 cursor-pointer truncate rounded border px-3 font-medium ${id === floorId ? 'border-control-line bg-paper' : 'border-transparent text-ink-soft hover:bg-hover'}`}
        >
          {project.floors[id]?.name}
        </button>
      ))}
    </div>
  );
}

type Side = 'above' | 'below';
type Start = 'outer' | 'all' | 'empty';
const ORDINALS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'];

/** A new floor goes above the highest or below the lowest. Any other level can be typed. */
function suggest(project: Project, side: Side): { beside: Floor | undefined; name: string; level: number } {
  const floors = project.floorOrder.flatMap((id) => project.floors[id] ?? []);
  const beside = side === 'above' ? floors.at(-1) : floors[0];
  const storey = side === 'above' ? tallestWall(beside) ?? project.settings.defaultWallHeight : project.settings.defaultWallHeight;
  const count = floors.filter((floor) => (side === 'above' ? floor.elevation > 0 : floor.elevation < 0)).length;
  const ordinal = ORDINALS[count];
  const name = side === 'above' ? (ordinal ? `${ordinal} floor` : `Floor ${count + 1}`) : count === 0 ? 'Basement' : `Basement ${count + 1}`;
  return { beside, name, level: (beside?.elevation ?? 0) + (side === 'above' ? storey : -storey) };
}

function tallestWall(floor: Floor | undefined): number | null {
  const heights = Object.values(floor?.walls ?? {}).map((wall) => wall.height);
  return heights.length > 0 ? Math.max(...heights) : null;
}

function AddFloorDialog({ editor, project, onClose }: { editor: Editor; project: Project; onClose: () => void }) {
  const unit: DisplayUnit = project.settings.displayUnit;
  const [side, setSide] = useState<Side>('above');
  const { beside, name, level } = suggest(project, side);
  const hasWalls = tallestWall(beside) !== null;
  const [typedName, setTypedName] = useState<string | null>(null);
  const [typedLevel, setTypedLevel] = useState<string | null>(null);
  const [start, setStart] = useState<Start>('outer');
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const elevation = typedLevel === null ? level : parseLength(typedLevel, unit);
    if (elevation === null) {
      setError('Enter a level, such as 2900 or 2.9 m.');
      return;
    }
    const copy = beside && hasWalls && start !== 'empty' ? { from: beside.id, what: start } : null;
    const problem = editor.runFromField({ type: 'floor.add', name: typedName ?? name, elevation, copy });
    if (problem) setError(problem);
    else onClose();
  };
  const choose = (next: Side) => {
    setSide(next);
    setTypedName(null);
    setTypedLevel(null);
    setError(null);
  };
  const lowest = project.floors[project.floorOrder[0] ?? 'floor_none']?.name;
  const highest = project.floors[project.floorOrder.at(-1) ?? 'floor_none']?.name;

  return (
    <Dialog title="Add floor" onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <Radios legend="Position" value={side} onChange={choose} options={[['above', `Above ${highest ?? ''}`], ['below', `Below ${lowest ?? ''}`]]} />
        <label className="text-sm font-medium text-ink-soft">
          <span className="mb-1.5 block">Name</span>
          <input autoFocus autoComplete="off" maxLength={MAX_NAME_LENGTH} className={inputClass} value={typedName ?? name} onFocus={(event) => { event.target.select(); }} onChange={(event) => { setTypedName(event.target.value); }} />
        </label>
        <div>
          <label className="text-sm font-medium text-ink-soft">
            <span className="mb-1.5 block">Level ({UNIT_LABELS[unit]})</span>
            <input autoComplete="off" className={inputClass} value={typedLevel ?? formatLength(level, unit)} onChange={(event) => { setTypedLevel(event.target.value); }} />
          </label>
          <p className="mt-1.5 text-sm text-ink-soft">
            {side === 'above' ? 'Suggested from the wall height below. Add the thickness of the floor structure if you know it.' : 'Suggested from your default wall height. Subtract the thickness of the floor structure if you know it.'}
          </p>
        </div>
        {hasWalls && beside && (
          <Radios
            legend="Start with" value={start} onChange={setStart}
            options={[['outer', `Outer walls of ${beside.name}`], ['all', `Everything on ${beside.name}, except its plan image`], ['empty', 'An empty floor']]}
          />
        )}
        {error && <ErrorText>{error}</ErrorText>}
        <div className="-mt-4">
          <DialogActions>
            <Button variant="quiet" onClick={onClose}>Cancel</Button>
            <Button variant="primary" type="submit">Add floor</Button>
          </DialogActions>
        </div>
      </form>
    </Dialog>
  );
}

function Radios<T extends string>({ legend, value, options, onChange }: { legend: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink-soft">{legend}</legend>
      {options.map(([each, label]) => (
        <label key={each} className="flex cursor-pointer items-center gap-2 py-1">
          <input type="radio" name={legend} className="h-4 w-4 accent-action" checked={each === value} onChange={() => { onChange(each); }} />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
