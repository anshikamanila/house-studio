import { deriveFloor, type DerivedRoom, type DerivedWall } from '@house/geometry';
import {
  activeRooms, canJoinAt, displayUnitSchema, planLengthChange,
  type Command, type DisplayUnit, type Floor, type OpeningId, type RoomId, type VertexId, type WallEnd, type WallId, type WallMeasure,
} from '@house/model';
import { useId, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { exists, showLength, type Editor, type Selection } from '../plan2d/editor.ts';
import { Button, CommitField, inputClass } from '../ui/controls.tsx';
import { LengthField, type PanelProps } from './fields.tsx';
import { ImagePanel } from './ImagePanel.tsx';

export function Inspector({ imageMissing, onImport, ...props }: PanelProps & { imageMissing: boolean; onImport: (file: File) => Promise<void> }) {
  const { editor, floor } = props;
  const stored = useStore(editor.store, (state) => state.selection);
  const selection = stored && exists(floor, stored) ? stored : null;
  return (
    <aside aria-label="Properties" className="w-[264px] shrink-0 lg:w-[320px] overflow-y-auto border-l border-rule bg-sheet p-4 lg:p-5">
      {selection && (
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{TITLES[selection.kind]}</h2>
          <Button variant="quiet" className="-mr-3" onClick={() => { editor.select(null); }}>Close</Button>
        </div>
      )}
      <Panel key={`${floor.id} ${selection ? `${selection.kind} ${'id' in selection ? selection.id : ''}` : 'plan'}`} {...props} selection={selection} imageMissing={imageMissing} onImport={onImport} />
    </aside>
  );
}

const TITLES: Record<Selection['kind'], string> = { wall: 'Wall', vertex: 'Corner', opening: 'Opening', room: 'Room', image: 'Plan image' };

function Panel({ selection, imageMissing, onImport, ...props }: PanelProps & { selection: Selection | null; imageMissing: boolean; onImport: (file: File) => Promise<void> }) {
  switch (selection?.kind) {
    case 'wall': return <WallPanel {...props} id={selection.id} />;
    case 'vertex': return <CornerPanel {...props} id={selection.id} />;
    case 'opening': return <OpeningPanel {...props} id={selection.id} />;
    case 'room': return <RoomPanel {...props} id={selection.id} />;
    case 'image': return <ImagePanel {...props} missing={imageMissing} onImport={onImport} />;
    case undefined: return <PlanPanel {...props} imageMissing={imageMissing} onImport={onImport} />;
  }
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-4 border-t border-rule py-5 first:border-0 first:pt-0">
    <h3 className="font-semibold">{title}</h3>
    {children}
  </section>
);

const committer = (editor: Editor) => (command: Command) => editor.runFromField(command);
/** Derived lengths carry rounding noise far below storage precision. */
const tidy = (mm: number) => Math.round(mm * 100) / 100;

function WallPanel({ editor, project, floor, id }: PanelProps & { id: WallId }) {
  const [fixed, setFixed] = useState<WallEnd>('start');
  const groupName = useId();
  const stored = floor.walls[id];
  const wall = deriveFloor(floor).walls.get(id);
  if (!stored || !wall) return null;
  const unit = project.settings.displayUnit;
  const run = committer(editor);
  const { square } = planLengthChange(floor, id, fixed);
  const setLength = (measure: WallMeasure) => (length: number) => run({ type: 'wall.setLength', floorId: floor.id, wallId: id, measure, length, fixed });
  const sides = clearSides(wall, floor);
  const openings = Object.values(floor.openings).filter((opening) => opening.wallId === id);

  return (
    <>
      <Section title="Length">
        {square
          ? sides.map(({ measure, length, label }) => <LengthField key={measure} label={label} value={tidy(length)} unit={unit} onCommit={setLength(measure)} />)
          : sides.map(({ measure, length, label }) => <Fact key={measure} label={label} value={`${showLength(length, unit)} ${unit}`} />)}
        <LengthField label="Centreline length" value={tidy(wall.centreLength)} unit={unit} onCommit={setLength('centre')} />
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-ink-soft">End that stays in place</legend>
          <div className="flex gap-5">
            {([['start', 'End A'], ['end', 'End B']] as const).map(([value, label]) => (
              <label key={value} className="flex cursor-pointer items-center gap-2">
                <input type="radio" className="h-4 w-4 accent-action" name={groupName} checked={fixed === value} onChange={() => { setFixed(value); }} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        {!square && <p className="text-sm">Walls here meet at angles, so a new length moves one corner and changes the angles beside it.</p>}
      </Section>
      <Section title="Wall">
        <LengthField label="Thickness" value={stored.thickness} unit={unit} onCommit={(thickness) => run({ type: 'wall.update', floorId: floor.id, wallId: id, thickness })} />
        <LengthField label="Height" value={stored.height} unit={unit} onCommit={(height) => run({ type: 'wall.update', floorId: floor.id, wallId: id, height })} />
        <LengthField
          label="Move sideways by" value={0} unit={unit}
          hint="Positive moves it to the left, looking from A to B."
          onCommit={(sideways) => run({ type: 'wall.move', floorId: floor.id, wallId: id, sideways })}
        />
      </Section>
      {openings.length > 0 && (
        <Section title="Doors and windows">
          <ul className="-mx-3">
            {openings.map((opening) => (
              <EntityButton key={opening.id} onClick={() => { editor.select({ kind: 'opening', id: opening.id }); }}>
                {opening.kind === 'door' ? 'Door' : 'Window'}, {showLength(opening.width, unit)} {unit} wide
              </EntityButton>
            ))}
          </ul>
        </Section>
      )}
      <Button variant="danger" onClick={() => { editor.deleteSelection(); }}>Delete wall</Button>
    </>
  );
}

function clearSides(wall: DerivedWall, floor: Floor) {
  const nameOf = (room: DerivedRoom | null) => {
    if (!room || room.tooNarrow) return null;
    const id = [...activeRooms(floor)].find(([, each]) => each === room)?.[0];
    return (id && floor.rooms[id]?.name) ?? 'this side';
  };
  return ([['left', wall.leftLength, nameOf(wall.leftRoom)], ['right', wall.rightLength, nameOf(wall.rightRoom)]] as const)
    .flatMap(([measure, length, room]) => (room === null ? [] : [{ measure, length, label: `Clear length in ${room}` }]));
}

function CornerPanel({ editor, project, floor, id }: PanelProps & { id: VertexId }) {
  const vertex = floor.vertices[id];
  if (!vertex) return null;
  const unit = project.settings.displayUnit;
  const run = committer(editor);
  const move = (to: { x: number; y: number }) => run({ type: 'vertex.move', floorId: floor.id, vertexId: id, to });
  const walls = Object.values(floor.walls).filter((wall) => wall.startId === id || wall.endId === id);
  return (
    <>
      <Section title="Position">
        <LengthField label="X" value={vertex.x} unit={unit} onCommit={(x) => move({ x, y: vertex.y })} />
        <LengthField label="Y" value={vertex.y} unit={unit} onCommit={(y) => move({ x: vertex.x, y })} />
      </Section>
      <Section title="Walls that meet here">
        <ul className="-mx-3">{walls.map((wall) => <WallButton key={wall.id} editor={editor} floor={floor} id={wall.id} unit={unit} />)}</ul>
        {canJoinAt(floor, id) && <Button onClick={() => { editor.run({ type: 'vertex.join', floorId: floor.id, vertexId: id }); }}>Join into one wall</Button>}
      </Section>
    </>
  );
}

function OpeningPanel({ editor, project, floor, id }: PanelProps & { id: OpeningId }) {
  const opening = floor.openings[id];
  const wall = deriveFloor(floor).openings.get(id)?.wall;
  if (!opening || !wall) return null;
  const unit = project.settings.displayUnit;
  const run = committer(editor);
  const update = (change: Partial<Omit<Extract<Command, { type: 'opening.update' }>, 'type' | 'floorId' | 'openingId'>>) =>
    run({ type: 'opening.update', floorId: floor.id, openingId: id, ...change });
  const kind = opening.kind === 'door' ? 'door' : 'window';
  return (
    <>
      <Section title={opening.kind === 'door' ? 'Door' : 'Window'}>
        <LengthField label="Width" value={opening.width} unit={unit} onCommit={(width) => update({ width })} />
        <LengthField label="Height" value={opening.height} unit={unit} onCommit={(height) => update({ height })} />
        <LengthField label={opening.kind === 'door' ? 'Threshold height' : 'Sill height'} value={opening.sill} unit={unit} onCommit={(sill) => update({ sill })} />
        <LengthField
          label="Distance from end A" value={opening.offset} unit={unit}
          hint={`Along the wall’s centreline. This wall allows ${showLength(wall.usable.from, unit)} to ${showLength(wall.usable.to - opening.width, unit)} ${unit}.`}
          onCommit={(offset) => update({ offset })}
        />
      </Section>
      {opening.kind === 'door' && (
        <Section title="Swing">
          <Choice label="Hinges" value={opening.hinge} options={[['start', 'Nearer end A'], ['end', 'Nearer end B']]} onChange={(hinge) => { update({ hinge }); }} />
          <Choice label="Opens towards" value={opening.swingSide} options={[['left', 'Left, looking from A to B'], ['right', 'Right, looking from A to B']]} onChange={(swingSide) => { update({ swingSide }); }} />
        </Section>
      )}
      <div className="flex gap-2">
        <Button onClick={() => { editor.select({ kind: 'wall', id: opening.wallId }); }}>Select wall</Button>
        <Button variant="danger" onClick={() => { editor.deleteSelection(); }}>Delete {kind}</Button>
      </div>
    </>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <label className="block text-sm font-medium text-ink-soft">
      <span className="mb-1.5 block">{label}</span>
      <select
        className={`${inputClass} text-[15px] font-normal`}
        value={value}
        onChange={(event) => {
          const chosen = options.find(([each]) => each === event.target.value);
          if (chosen) onChange(chosen[0]);
        }}
      >
        {options.map(([each, name]) => <option key={each} value={each}>{name}</option>)}
      </select>
    </label>
  );
}

function RoomPanel({ editor, project, floor, id }: PanelProps & { id: RoomId }) {
  const record = floor.rooms[id];
  const room = activeRooms(floor).get(id);
  if (!record || !room) return null;
  const unit = project.settings.displayUnit;
  return (
    <>
      <Section title="Name">
        <CommitField label="Room name" value={record.name} onCommit={(name) => committer(editor)({ type: 'room.rename', floorId: floor.id, roomId: id, name })} />
      </Section>
      <Section title="Measurements">
        <dl className="flex flex-col gap-2">
          <Fact label="Net area" value={`${(room.netArea / 1e6).toFixed(2)} m²`} />
          <Fact label="Net perimeter" value={`${showLength(room.netPerimeter, unit)} ${unit}`} />
          <Fact label="Centreline area" value={`${(room.centreArea / 1e6).toFixed(2)} m²`} />
        </dl>
        <p className="text-sm text-ink-soft">Net values are measured inside the wall faces and include doorways in the perimeter.</p>
      </Section>
      <Section title="Walls around it">
        <ul className="-mx-3">{room.boundary.map((wallId) => <WallButton key={wallId} editor={editor} floor={floor} id={wallId as WallId} unit={unit} />)}</ul>
      </Section>
    </>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div className="flex justify-between gap-3"><dt className="text-ink-soft">{label}</dt><dd className="font-medium">{value}</dd></div>
);

const EntityButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <li><button type="button" onClick={onClick} className="w-full cursor-pointer rounded px-3 py-1.5 text-left hover:bg-hover">{children}</button></li>
);

function WallButton({ editor, floor, id, unit }: { editor: Editor; floor: Floor; id: WallId; unit: DisplayUnit }) {
  const number = Object.keys(floor.walls).indexOf(id) + 1;
  const length = deriveFloor(floor).walls.get(id)?.centreLength ?? 0;
  return <EntityButton onClick={() => { editor.select({ kind: 'wall', id }); }}>Wall {number}, centreline {showLength(length, unit)} {unit}</EntityButton>;
}

const UNIT_NAMES: Record<DisplayUnit, string> = { mm: 'Millimetres (mm)', cm: 'Centimetres (cm)', m: 'Metres (m)' };
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });

function PlanPanel({ editor, project, floor, imageMissing, onImport }: PanelProps & { imageMissing: boolean; onImport: (file: File) => Promise<void> }) {
  const run = committer(editor);
  const { settings } = project;
  const unit = settings.displayUnit;
  const rooms = [...activeRooms(floor)];
  const walls = Object.keys(floor.walls) as WallId[];
  return (
    <>
      {rooms.length > 0 && (
        <Section title="Rooms">
          <ul className="-mx-3">
            {rooms.map(([id, room]) => (
              <EntityButton key={id} onClick={() => { editor.select({ kind: 'room', id }); }}>{floor.rooms[id]?.name}, {(room.netArea / 1e6).toFixed(2)} m²</EntityButton>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Floor">
        <CommitField label="Floor name" value={floor.name} onCommit={(name) => run({ type: 'floor.rename', floorId: floor.id, name })} />
        <LengthField label="Floor level" value={floor.elevation} unit={unit} hint="Height of the finished floor above the project’s zero level." onCommit={(elevation) => run({ type: 'floor.setElevation', floorId: floor.id, elevation })} />
        {project.floorOrder.length > 1 && <Button variant="danger" onClick={() => { editor.run({ type: 'floor.delete', floorId: floor.id }); }}>Delete floor</Button>}
      </Section>
      <Section title="Plan image">
        <ImagePanel editor={editor} project={project} floor={floor} missing={imageMissing} onImport={onImport} />
      </Section>
      <Section title="New walls and grid">
        <LengthField label="Wall thickness" value={settings.defaultWallThickness} unit={unit} onCommit={(wallThickness) => run({ type: 'project.setDefaults', wallThickness })} />
        <LengthField label="Wall height" value={settings.defaultWallHeight} unit={unit} onCommit={(wallHeight) => run({ type: 'project.setDefaults', wallHeight })} />
        <LengthField label="Grid spacing" value={settings.gridSpacing} unit={unit} onCommit={(gridSpacing) => run({ type: 'project.setDefaults', gridSpacing })} />
      </Section>
      <Section title="Project">
        <CommitField label="Project name" value={project.name} onCommit={(name) => run({ type: 'project.rename', name })} />
        <Choice label="Show lengths in" value={unit} options={displayUnitSchema.options.map((each) => [each, UNIT_NAMES[each]])} onChange={(each) => { run({ type: 'project.setDisplayUnit', unit: each }); }} />
        <p className="text-sm text-ink-soft">Created {date.format(new Date(project.createdAt))}</p>
      </Section>
      {walls.length > 0 && (
        <Section title="All walls">
          <ul className="-mx-3">{walls.map((id) => <WallButton key={id} editor={editor} floor={floor} id={id} unit={unit} />)}</ul>
        </Section>
      )}
    </>
  );
}
