import { deriveFloor, type DerivedRoom, type DerivedWall } from '@house/geometry';
import { clearanceOnWall, elementsIn, exists, facingWalls, isLocked, roomSize, wallNumber, type RoomSide, type Selection } from '@house/interaction';
import {
  ELEMENT_NAMES, activeRooms, areaText, canJoinAt, ceilingOf, clearHeight, lengthText, nameOf, planLengthChange,
  type Command, type DisplayUnit, type Element, type Floor, type OpeningId, type RoomId, type VertexId, type WallEnd, type WallId, type WallMeasure,
} from '@house/model';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { NewRoomButton } from '../editing/NewRoomDialog.tsx';
import { floorQuestion, type Editor } from '../plan2d/editor.ts';
import { Button, CommitField, Segments } from '../ui/controls.tsx';
import { Choice, Fact, LengthFact, LengthField, Section, UnitSwitch, type PanelProps } from './fields.tsx';
import { ConstructionSection, CutoutSection, DoorSection, WindowSection, hasHingeSide, hingeLabel } from './BuildPanels.tsx';
import { ElementPanel } from './ElementPanel.tsx';
import { FinishPanel, canFinish } from './FinishPanel.tsx';
import { ImagePanel } from './ImagePanel.tsx';
import { Issues, WalkwaySection } from './ItemPanel.tsx';
import { PositionSection } from './PositionSection.tsx';
import { SeveralPanel } from './SeveralPanel.tsx';

export function Inspector({ imageMissing, onImport, ...props }: PanelProps & { imageMissing: boolean; onImport: (file: File) => Promise<void> }) {
  const { editor, floor } = props;
  const stored = useStore(editor.store, (state) => state.selected);
  const tab = useStore(editor.store, (state) => state.tab);
  const detail = useStore(editor.store, (state) => state.detail);
  const library = useStore(editor.store, (state) => state.library);
  const panel = useRef<HTMLElement>(null);
  const shownDetail = useRef(detail);
  const selected = stored.filter((item) => exists(floor, item));
  const [only] = selected;
  const finishable = canFinish(selected);
  const selection = selected.length === 1 ? only ?? null : null;
  // Double-clicking an item, or choosing Edit details, goes to its first field.
  useEffect(() => {
    if (detail === shownDetail.current) return;
    shownDetail.current = detail;
    const field = panel.current?.querySelector<HTMLInputElement>('input:not([type=radio], [type=checkbox])');
    field?.focus();
    field?.select();
  }, [detail]);
  return (
    <aside ref={panel} aria-label="Properties" className={`${library ? 'max-[1000px]:hidden' : ''} w-[264px] shrink-0 lg:w-[320px] overflow-y-auto border-l border-rule bg-sheet p-4 lg:p-5`}>
      <UnitSwitch editor={editor} unit={props.project.settings.displayUnit} />
      {only && (
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{selection ? titleOf(floor, selection) : `${selected.length} items`}</h2>
          <Button variant="quiet" className="-mr-3" onClick={() => { editor.select(); }}>Close</Button>
        </div>
      )}
      {selection && isLocked(floor, selection) && <p className="mb-4 text-sm">This is locked. Unlock it to make changes.</p>}
      {finishable && <div className="mb-5"><Segments label="Properties" fill value={tab} options={[['size', 'Size and position'], ['finish', 'Finishes']]} onChange={editor.setTab} /></div>}
      {finishable && tab === 'finish'
        ? <FinishPanel key={`finish ${floor.id} ${selected.map((item) => ('id' in item ? item.id : '')).join(' ')}`} {...props} items={selected} />
        : selected.length > 1
        ? <SeveralPanel key={selected.map((item) => ('id' in item ? item.id : '')).join(' ')} {...props} items={selected} />
        : <Panel key={`${floor.id} ${selection ? `${selection.kind} ${'id' in selection ? selection.id : ''}` : 'plan'}`} {...props} selection={selection} imageMissing={imageMissing} onImport={onImport} />}
    </aside>
  );
}

function titleOf(floor: Floor, item: Selection): string {
  if (item.kind === 'element') {
    const element = floor.elements[item.id];
    return element?.kind === 'item' ? element.name : ELEMENT_NAMES[element?.kind ?? 'platform'];
  }
  return item.kind === 'opening' && floor.openings[item.id]?.kind === 'cutout' ? 'Cut-out' : TITLES[item.kind];
}
const TITLES: Record<Exclude<Selection['kind'], 'element'>, string> = { wall: 'Wall', vertex: 'Corner', opening: 'Opening', room: 'Room', image: 'Plan image' };

function Panel({ selection, imageMissing, onImport, ...props }: PanelProps & { selection: Selection | null; imageMissing: boolean; onImport: (file: File) => Promise<void> }) {
  switch (selection?.kind) {
    case 'wall': return <WallPanel {...props} id={selection.id} />;
    case 'vertex': return <CornerPanel {...props} id={selection.id} />;
    case 'opening': return <OpeningPanel {...props} id={selection.id} />;
    case 'element': return <ElementPanel {...props} id={selection.id} />;
    case 'room': return <RoomPanel {...props} id={selection.id} />;
    case 'image': return <ImagePanel {...props} missing={imageMissing} onImport={onImport} />;
    case undefined: return <PlanPanel {...props} imageMissing={imageMissing} onImport={onImport} />;
  }
}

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
  const facing = facingWalls(floor, id).slice(0, 4);

  return (
    <>
      <Section title="Length">
        {square
          ? sides.map(({ measure, length, label }) => <LengthField key={measure} label={label} value={tidy(length)} unit={unit} onCommit={setLength(measure)} />)
          : sides.map(({ measure, length, label }) => <LengthFact key={measure} label={label} value={length} unit={unit} />)}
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
      <PositionSection editor={editor} project={project} floor={floor} items={[{ kind: 'wall', id }]} />
      <Section title="Wall">
        <LengthField label="Thickness" value={stored.thickness} unit={unit} onCommit={(thickness) => run({ type: 'wall.update', floorId: floor.id, wallId: id, thickness })} />
        <LengthField label="Height" value={stored.height} unit={unit} onCommit={(height) => run({ type: 'wall.update', floorId: floor.id, wallId: id, height })} />
        <LengthField
          label="Move sideways by" value={0} unit={unit}
          hint="Positive moves it to the left, looking from A to B."
          onCommit={(sideways) => run({ type: 'wall.move', floorId: floor.id, wallId: id, sideways })}
        />
      </Section>
      <ConstructionSection editor={editor} floor={floor} unit={unit} wall={stored} />
      {facing.length > 0 && (
        <Section title="Clear distance to facing walls">
          {facing.map(({ id: other, gap, side }) => (
            <LengthField
              key={other} label={`To wall ${wallNumber(floor, other)}, ${side === 1 ? 'left' : 'right'}`} value={tidy(gap)} unit={unit}
              onCommit={(wanted) => run({ type: 'wall.move', floorId: floor.id, wallId: id, sideways: (gap - wanted) * side })}
            />
          ))}
          <p className="text-sm text-ink-soft">Between the faces of the walls. This wall moves and the other one stays.</p>
        </Section>
      )}
      {openings.length > 0 && (
        <Section title={openings.some((opening) => opening.kind === 'cutout') ? 'Doors, windows and cut-outs' : 'Doors and windows'}>
          <ul className="-mx-3">
            {openings.map((opening) => (
              <EntityButton key={opening.id} onClick={() => { editor.select({ kind: 'opening', id: opening.id }); }}>
                {capital(nameOf(opening))}, {lengthText(opening.width, unit)} wide
              </EntityButton>
            ))}
          </ul>
        </Section>
      )}
      <Button variant="danger" onClick={() => { editor.act('delete'); }}>Delete wall</Button>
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
  const walls = Object.values(floor.walls).filter((wall) => wall.startId === id || wall.endId === id);
  return (
    <>
      <PositionSection editor={editor} project={project} floor={floor} items={[{ kind: 'vertex', id }]} />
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
  const space = clearanceOnWall(floor, id);
  return (
    <>
      <Section title={capital(nameOf(opening))}>
        <LengthField label="Width" value={opening.width} unit={unit} onCommit={(width) => update({ width })} />
        <LengthField label="Height" value={opening.height} unit={unit} onCommit={(height) => update({ height })} />
        <LengthField label={opening.kind === 'door' ? 'Threshold height' : opening.kind === 'window' ? 'Sill height' : 'Height above the floor'} value={opening.sill} unit={unit} onCommit={(sill) => update({ sill })} />
        <LengthField
          label="Distance from end A" value={opening.offset} unit={unit}
          hint={`Along the wall’s centreline. This wall allows ${lengthText(wall.usable.from, unit)} to ${lengthText(wall.usable.to - opening.width, unit)}.`}
          onCommit={(offset) => update({ offset })}
        />
      </Section>
      {opening.kind === 'door' && <DoorSection editor={editor} floor={floor} unit={unit} door={opening} wall={wall} update={update} />}
      {space && (
        <Section title="Clear space beside it">
          <LengthField label="Towards end A" value={tidy(space.before)} unit={unit} onCommit={(value) => update({ offset: opening.offset - space.before + value })} />
          <LengthField label="Towards end B" value={tidy(space.after)} unit={unit} onCommit={(value) => update({ offset: opening.offset + space.after - value })} />
          <p className="text-sm text-ink-soft">Up to the inside corner, or to the next opening.</p>
          <Button onClick={() => { editor.run({ type: 'opening.update', floorId: floor.id, openingId: id, offset: (wall.usable.from + wall.usable.to - opening.width) / 2 }); }}>Centre on wall</Button>
        </Section>
      )}
      {opening.kind === 'door' && (
        <Section title="Swing">
          {hasHingeSide(opening.spec.type) && <Choice label={hingeLabel(opening.spec.type)} value={opening.hinge} options={[['start', 'Nearer end A'], ['end', 'Nearer end B']]} onChange={(hinge) => update({ hinge })} />}
          <Choice label="Opens towards" value={opening.swingSide} options={[['left', 'Left, looking from A to B'], ['right', 'Right, looking from A to B']]} onChange={(swingSide) => update({ swingSide })} />
        </Section>
      )}
      {opening.kind === 'window' && <WindowSection unit={unit} spec={opening.spec} update={update} />}
      {opening.kind === 'cutout' && <CutoutSection unit={unit} cutout={opening} thickness={wall.thickness} update={update} />}
      <div className="flex gap-2">
        <Button onClick={() => { editor.select({ kind: 'wall', id: opening.wallId }); }}>Select wall</Button>
        <Button variant="danger" onClick={() => { editor.act('delete'); }}>Delete {nameOf(opening)}</Button>
      </div>
    </>
  );
}

function RoomPanel({ editor, project, floor, id }: PanelProps & { id: RoomId }) {
  const record = floor.rooms[id];
  const room = activeRooms(floor).get(id);
  if (!record || !room) return null;
  const unit = project.settings.displayUnit;
  const size = roomSize(floor, id);
  const resize = (side: RoomSide) => (wanted: number) =>
    committer(editor)({ type: 'wall.move', floorId: floor.id, wallId: side.wallId, sideways: (wanted - side.size) * side.outwards });
  return (
    <>
      <Section title="Size">
        {size ? (
          <div className="flex gap-3">
            <LengthField label="Width" value={tidy(size.width.size)} unit={unit} onCommit={resize(size.width)} />
            <LengthField label="Depth" value={tidy(size.depth.size)} unit={unit} onCommit={resize(size.depth)} />
          </div>
        ) : <p className="text-sm text-ink-soft">This room is not a plain rectangle. Set its size through the walls listed below.</p>}
        {size && <p className="text-sm text-ink-soft">Clear size inside the walls. The right or upper wall moves.</p>}
        <CeilingField editor={editor} project={project} floor={floor} id={id} />
        <CommitField label="Room name" value={record.name} onCommit={(name) => committer(editor)({ type: 'room.rename', floorId: floor.id, roomId: id, name })} />
      </Section>
      <PositionSection editor={editor} project={project} floor={floor} items={[{ kind: 'room', id }]} />
      <Section title="Measurements">
        <dl className="flex flex-col gap-2">
          <Fact label="Net area" value={areaText(room.netArea, unit)} />
          <LengthFact label="Net perimeter" value={room.netPerimeter} unit={unit} />
          <Fact label="Centreline area" value={areaText(room.centreArea, unit)} />
          {clearHeight(floor, id) < ceilingOf(floor, id) && <LengthFact label="Clear height" value={clearHeight(floor, id)} unit={unit} />}
        </dl>
        <p className="text-sm text-ink-soft">Net values are measured inside the wall faces and include doorways in the perimeter.</p>
      </Section>
      <ElementList title="In this room" editor={editor} elements={elementsIn(floor, [{ kind: 'room', id }])} />
      <Section title="Walls around it">
        <ul className="-mx-3">{room.boundary.map((wallId) => <WallButton key={wallId} editor={editor} floor={floor} id={wallId as WallId} unit={unit} />)}</ul>
      </Section>
      <Button variant="danger" onClick={() => { editor.act('delete'); }}>Delete room</Button>
    </>
  );
}

/** A room uses its floor's ceiling height until it has one of its own. */
function CeilingField({ editor, project, floor, id }: PanelProps & { id: RoomId }) {
  const own = floor.rooms[id]?.ceilingHeight ?? null;
  const unit = project.settings.displayUnit;
  const set = (height: number | null) => committer(editor)({ type: 'room.setCeiling', floorId: floor.id, roomId: id, height });
  return (
    <div className="flex flex-col gap-2">
      <LengthField label="Ceiling height" value={own ?? floor.ceilingHeight} unit={unit} hint={own === null ? 'The same as the rest of this floor.' : 'Only for this room.'} onCommit={set} />
      {own !== null && <Button onClick={() => { set(null); }}>Use the floor’s height of {lengthText(floor.ceilingHeight, unit)}</Button>}
    </div>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function ElementList({ title, editor, elements }: { title: string; editor: Editor; elements: readonly Element[] }) {
  if (elements.length === 0) return null;
  return (
    <Section title={title}>
      <ul className="-mx-3">{elements.map((element) => <EntityButton key={element.id} onClick={() => { editor.select({ kind: 'element', id: element.id }); }}>{element.name}</EntityButton>)}</ul>
    </Section>
  );
}

const EntityButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <li><button type="button" onClick={onClick} className="w-full cursor-pointer rounded px-3 py-1.5 text-left hover:bg-hover">{children}</button></li>
);

function WallButton({ editor, floor, id, unit }: { editor: Editor; floor: Floor; id: WallId; unit: DisplayUnit }) {
  const length = deriveFloor(floor).walls.get(id)?.centreLength ?? 0;
  return <EntityButton onClick={() => { editor.select({ kind: 'wall', id }); }}>Wall {wallNumber(floor, id)}, centreline {lengthText(length, unit)}</EntityButton>;
}

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });

function PlanPanel({ editor, project, floor, imageMissing, onImport }: PanelProps & { imageMissing: boolean; onImport: (file: File) => Promise<void> }) {
  const run = committer(editor);
  const { settings } = project;
  const unit = settings.displayUnit;
  const rooms = [...activeRooms(floor)];
  const walls = Object.keys(floor.walls) as WallId[];
  return (
    <>
      <Issues editor={editor} project={project} floor={floor} />
      <Section title="Rooms">
        <NewRoomButton editor={editor} project={project} floor={floor} />
        {rooms.length > 0 && (
          <ul className="-mx-3">
            {rooms.map(([id, room]) => (
              <EntityButton key={id} onClick={() => { editor.select({ kind: 'room', id }); }}>{floor.rooms[id]?.name}, {areaText(room.netArea, unit)}</EntityButton>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Floor">
        <CommitField label="Floor name" value={floor.name} onCommit={(name) => run({ type: 'floor.rename', floorId: floor.id, name })} />
        <LengthField label="Floor level" value={floor.elevation} unit={unit} hint="Height of the finished floor above the project’s zero level." onCommit={(elevation) => run({ type: 'floor.setElevation', floorId: floor.id, elevation })} />
        <LengthField label="Ceiling height" value={floor.ceilingHeight} unit={unit} hint="For every room that has no height of its own. Walls keep their height." onCommit={(height) => run({ type: 'floor.setCeiling', floorId: floor.id, height })} />
        {project.floorOrder.length > 1 && <Button variant="danger" onClick={() => { editor.ask(floorQuestion(floor)); }}>Delete floor</Button>}
      </Section>
      <Section title="Plan image">
        <ImagePanel editor={editor} project={project} floor={floor} missing={imageMissing} onImport={onImport} />
      </Section>
      <Section title="New walls and grid">
        <LengthField label="Wall thickness" value={settings.defaultWallThickness} unit={unit} onCommit={(wallThickness) => run({ type: 'project.setDefaults', wallThickness })} />
        <LengthField label="Wall height" value={settings.defaultWallHeight} unit={unit} onCommit={(wallHeight) => run({ type: 'project.setDefaults', wallHeight })} />
        <LengthField label="Grid spacing" value={settings.gridSpacing} unit={unit} onCommit={(gridSpacing) => run({ type: 'project.setDefaults', gridSpacing })} />
      </Section>
      <WalkwaySection editor={editor} project={project} />
      <Section title="Project">
        <CommitField label="Project name" value={project.name} onCommit={(name) => run({ type: 'project.rename', name })} />
        <p className="text-sm text-ink-soft">Created {date.format(new Date(project.createdAt))}</p>
      </Section>
      <ElementList title="Platforms, ceilings, columns, beams and stairs" editor={editor} elements={Object.values(floor.elements).filter((element) => element.kind !== 'item')} />
      <ElementList title="Furniture and services" editor={editor} elements={Object.values(floor.elements).filter((element) => element.kind === 'item')} />
      {walls.length > 0 && (
        <Section title="All walls">
          <ul className="-mx-3">{walls.map((id) => <WallButton key={id} editor={editor} floor={floor} id={id} unit={unit} />)}</ul>
        </Section>
      )}
    </>
  );
}
