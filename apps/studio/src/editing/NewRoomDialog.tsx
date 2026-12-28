import { MERGE_DISTANCE, boundsOf, offsetOutline, type Leg, type Point } from '@house/geometry';
import { checkLegs, outlineWalls, rectangleWalls, references, wallNumber, type Place } from '@house/interaction';
import { UNIT_LABELS, formatLength, lengthText, parseLength, type Floor, type Project, type WallId } from '@house/model';
import { useState } from 'react';
import { Choice, EXAMPLE, TextField } from '../inspector/fields.tsx';
import type { Editor } from '../plan2d/editor.ts';
import { Button, Dialog, DialogActions, ErrorText, inputClass } from '../ui/controls.tsx';

interface Props { editor: Editor; project: Project; floor: Floor }

export function NewRoomButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => { props.editor.cancel(); setOpen(true); }}>Add room by size</Button>
      {open && <NewRoomDialog {...props} onClose={() => { setOpen(false); }} />}
    </>
  );
}

type Shape = 'rectangle' | 'list';
type PlaceKind = Place['at'];
interface Row { length: string; angle: string }
const areaOf = (ring: readonly Point[]) => ring.reduce((sum, p, index) => {
  const q = ring[(index + 1) % ring.length] ?? p;
  return sum + (p.x * q.y - q.x * p.y) / 2;
}, 0);

function NewRoomDialog({ editor, project, floor, onClose }: Props & { onClose: () => void }) {
  const unit = project.settings.displayUnit;
  const [shape, setShape] = useState<Shape>('rectangle');
  const [size, setSize] = useState({ length: '', width: '' });
  const [rows, setRows] = useState<Row[]>(Array.from({ length: 4 }, () => ({ length: '', angle: '90' })));
  const [measured, setMeasured] = useState<'inside' | 'centre'>('inside');
  const [closeUp, setCloseUp] = useState(false);
  const [height, setHeight] = useState(formatLength(project.settings.defaultWallHeight, unit));
  const [thickness, setThickness] = useState(formatLength(project.settings.defaultWallThickness, unit));
  const [placeKind, setPlaceKind] = useState<PlaceKind>('beside');
  const [from, setFrom] = useState('origin');
  const [point, setPoint] = useState({ x: '', y: '' });
  const walls = Object.keys(floor.walls) as WallId[];
  const [wallId, setWallId] = useState<WallId | undefined>(walls[0]);
  const [error, setError] = useState<string | null>(null);
  const places = references(floor);

  const positive = (text: string) => {
    const value = parseLength(text, unit);
    return value !== null && value > 0 ? value : null;
  };
  const legs = rows.map((row, index): Leg | { length: null } | undefined => {
    if (closeUp && index === rows.length - 1) return { length: null };
    const [length, angle] = [positive(row.length), Number(row.angle)];
    return length !== null && row.angle.trim() !== '' && angle > 0 && angle < 360 ? { length, angle } : undefined;
  });
  const complete = legs.every((leg) => leg !== undefined);
  const checked = complete ? checkLegs(legs, MERGE_DISTANCE) : null;

  const readPlace = (): Place | string => {
    if (placeKind === 'beside') return { at: 'beside' };
    if (placeKind === 'wall') return wallId ? { at: 'wall', wallId } : 'Choose a wall.';
    const base = places.find((place) => place.key === from)?.at ?? { x: 0, y: 0 };
    const [x, y] = [point.x, point.y].map((text) => (text.trim() === '' ? 0 : parseLength(text, unit)));
    return typeof x === 'number' && typeof y === 'number' ? { at: 'point', x: base.x + x, y: base.y + y } : `Enter the position as lengths, such as ${EXAMPLE[unit]}.`;
  };

  const submit = (): string | null => {
    const [tall, thick] = [positive(height), positive(thickness)];
    if (tall === null || thick === null) return 'Enter a ceiling height and a wall thickness.';
    const place = readPlace();
    if (typeof place === 'string') return place;
    if (shape === 'rectangle') {
      const [width, depth] = [positive(size.length), positive(size.width)];
      if (width === null || depth === null) return `Enter a length and a width, such as ${EXAMPLE[unit]}.`;
      const segments = rectangleWalls(floor, { width, depth }, thick, place);
      return typeof segments === 'string' ? segments : editor.addRoom(segments, { thickness: thick, height: tall, area: width * depth });
    }
    if (!checked) return 'Enter a length for every wall, and an angle between 0 and 360 degrees.';
    if (checked.problem === 'open') return `The last wall ends ${lengthText(checked.gap, unit)} from the start. Check the lengths and angles.`;
    if (checked.problem) return checked.problem;
    if (place.at === 'wall') return 'Choose another place for this room.';
    const segments = outlineWalls(floor, checked.points, measured, thick, place);
    if (typeof segments === 'string') return segments;
    const inside = measured === 'inside' ? checked.points : offsetOutline(checked.points, -thick / 2);
    return editor.addRoom(segments, { thickness: thick, height: tall, area: inside ? areaOf(inside) : 0 });
  };

  const setRow = (index: number, change: Partial<Row>) => { setRows(rows.map((row, each) => (each === index ? { ...row, ...change } : row))); };
  const u = UNIT_LABELS[unit];
  const placeOptions: [PlaceKind, string][] = [['beside', 'Beside the plan'], ['point', 'At a position'], ...(shape === 'rectangle' && walls.length > 0 ? [['wall', 'Against a wall'] as [PlaceKind, string]] : [])];
  return (
    <Dialog title="Add room by size" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const problem = submit();
          setError(problem);
          if (!problem) onClose();
        }}
      >
        <Choice
          label="Shape" value={shape} options={[['rectangle', 'Rectangle'], ['list', 'List of walls and angles']]}
          onChange={(next) => { setShape(next); setError(null); if (placeKind === 'wall') setPlaceKind('beside'); }}
        />
        {shape === 'rectangle' ? (
          <div className="flex gap-3">
            <TextField autoFocus label={`Room length (${u})`} value={size.length} onChange={(length) => { setSize({ ...size, length }); }} />
            <TextField label={`Room width (${u})`} value={size.width} onChange={(width) => { setSize({ ...size, width }); }} />
          </div>
        ) : (
          <>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-ink-soft"><th className="w-8 font-medium">Wall</th><th className="pb-1 pl-2 font-medium">Length ({u})</th><th className="pb-1 pl-2 font-medium">Inside angle after it</th><th /></tr></thead>
              <tbody>
                {rows.map((row, index) => {
                  const last = closeUp && index === rows.length - 1;
                  return (
                    <tr key={index}>
                      <td className="py-1">{index + 1}</td>
                      {last ? <td colSpan={2} className="py-1 pl-2 text-ink-soft">Runs back to the start</td> : (
                        <>
                          <td className="py-1 pl-2"><input aria-label={`Length of wall ${index + 1}`} autoComplete="off" className={inputClass} value={row.length} onChange={(event) => { setRow(index, { length: event.target.value }); }} /></td>
                          <td className="py-1 pl-2"><input aria-label={`Angle after wall ${index + 1}`} autoComplete="off" className={inputClass} value={row.angle} onChange={(event) => { setRow(index, { angle: event.target.value }); }} /></td>
                        </>
                      )}
                      <td className="w-20 pl-1">{rows.length > 3 && <Button variant="quiet" className="px-2" aria-label={`Remove wall ${index + 1}`} onClick={() => { setRows(rows.filter((_, each) => each !== index)); }}>Remove</Button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="flex items-center justify-between gap-3">
              <Button onClick={() => { setRows([...rows, { length: '', angle: '90' }]); }}>Add wall</Button>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-action" checked={closeUp} onChange={(event) => { setCloseUp(event.target.checked); }} />
                Work out the last wall
              </label>
            </div>
            {checked && <Outline points={checked.problem === 'open' ? [...checked.points, checked.end] : checked.points} open={checked.problem === 'open'} caption={checked.problem === 'open' ? `Closing gap: ${lengthText(checked.gap, unit)}` : 'The walls close.'} />}
            <Choice label="Lengths are measured" value={measured} options={[['inside', 'Along the inside faces'], ['centre', 'Along the middle of the walls']]} onChange={setMeasured} />
          </>
        )}
        <div className="flex gap-3">
          <TextField label={`Ceiling height (${u})`} value={height} onChange={setHeight} />
          <TextField label={`Thickness of walls (${u})`} value={thickness} onChange={setThickness} />
        </div>
        <Choice label="Place it" value={placeKind} options={placeOptions} onChange={setPlaceKind} />
        {placeKind === 'point' && (
          <>
            <Choice label="Measure from" value={from} options={places.map((place) => [place.key, place.name] as const)} onChange={setFrom} />
            <div className="flex gap-3">
              <TextField label={`Right by (${u})`} value={point.x} onChange={(x) => { setPoint({ ...point, x }); }} />
              <TextField label={`Up by (${u})`} value={point.y} onChange={(y) => { setPoint({ ...point, y }); }} />
            </div>
            <p className="-mt-2 text-sm text-ink-soft">This places the room’s bottom left inside corner.</p>
          </>
        )}
        {placeKind === 'wall' && wallId && (
          <Choice label="Wall" value={wallId} options={walls.map((id) => [id, `Wall ${wallNumber(floor, id)}`] as const)} onChange={setWallId} />
        )}
        <p className="text-sm text-ink-soft">The ceiling height is stored as the height of the walls.</p>
        {error && <ErrorText>{error}</ErrorText>}
        <div className="-mt-4">
          <DialogActions>
            <Button variant="quiet" onClick={onClose}>Cancel</Button>
            <Button variant="primary" type="submit">Add room</Button>
          </DialogActions>
        </div>
      </form>
    </Dialog>
  );
}

function Outline({ points, open, caption }: { points: readonly Point[]; open: boolean; caption: string }) {
  const box = boundsOf(points);
  if (!box) return null;
  const pad = Math.max(box.maxX - box.minX, box.maxY - box.minY) * 0.05 + 1;
  const path = points.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'}${x} ${-y}`).join('');
  return (
    <figure>
      <svg role="img" aria-label="Outline of the room" className="h-32 w-full" viewBox={`${box.minX - pad} ${-box.maxY - pad} ${box.maxX - box.minX + 2 * pad} ${box.maxY - box.minY + 2 * pad}`}>
        <path d={open ? path : `${path}Z`} className={open ? 'fill-none stroke-danger' : 'fill-room stroke-wall'} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className={`mt-1 text-sm ${open ? 'font-medium text-danger' : 'text-ink-soft'}`}>{caption}</figcaption>
    </figure>
  );
}
