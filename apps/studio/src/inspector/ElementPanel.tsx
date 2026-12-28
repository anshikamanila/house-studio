import { cellsArea, distance, dot, subtract, triangulate, unit as unitOf, type Point } from '@house/geometry';
import { isRectangle, turnable } from '@house/interaction';
import {
  areaRings, areaText, beamTop, ceilingOver, clearHeight, columnTop, floorAbove, lengthText, roomAt, stairOf, undersideOf,
  type Element, type ElementId, type ElementOf, type Outline,
} from '@house/model';
import { Button, CommitField } from '../ui/controls.tsx';
import { Change, Choice, Fact, LengthFact, LengthField, NumberField, Section, Tick, type PanelProps } from './fields.tsx';
import { ItemDetails } from './ItemPanel.tsx';
import { PositionSection } from './PositionSection.tsx';

type Props<K extends Element['kind']> = PanelProps & { element: ElementOf<K>; set: (element: Element) => string | null };

export function ElementPanel({ id, ...props }: PanelProps & { id: ElementId }) {
  const { editor, floor } = props;
  const element = floor.elements[id];
  if (!element) return null;
  const set = (next: Element) => editor.runFromField({ type: 'element.set', floorId: floor.id, element: next });
  const items = [{ kind: 'element' as const, id }];
  return (
    <>
      {details()}
      {turnable(floor, items).length > 0 && <PositionSection {...props} items={items} />}
      <Section title="Name">
        <CommitField label="Name" value={element.name} onCommit={(name) => set({ ...element, name })} />
      </Section>
      <Button variant="danger" onClick={() => { editor.act('delete'); }}>Delete {NOUNS[element.kind]}</Button>
    </>
  );
  function details() {
    if (!element) return null;
    switch (element.kind) {
      case 'platform': return <PlatformDetails {...props} element={element} set={set} />;
      case 'ceiling': return <CeilingDetails {...props} element={element} set={set} />;
      case 'column': return <ColumnDetails {...props} element={element} set={set} />;
      case 'beam': return <BeamDetails {...props} element={element} set={set} />;
      case 'item': return <ItemDetails {...props} item={element} set={set} />;
      case 'stair': return <StairDetails {...props} element={element} set={set} />;
    }
  }
}
const NOUNS: Readonly<Record<Element['kind'], string>> = { platform: 'platform', ceiling: 'ceiling', column: 'column', beam: 'beam', stair: 'stairs', item: 'item' };
const tidy = (mm: number) => Math.round(mm * 100) / 100;

/** The size of an outline, typed for a rectangle, and its area. */
function AreaFields({ project, floor, outline, onChange }: PanelProps & { outline: Outline; onChange: (outline: Outline) => string | null }) {
  const unit = project.settings.displayUnit;
  const rings = areaRings(floor, outline);
  const area = <dl><Fact label="Area" value={rings ? areaText(cellsArea(triangulate(rings)), unit) : 'Its room is open'} /></dl>;
  if (outline.kind === 'room') return <><p className="text-sm">Covers all of {floor.rooms[outline.roomId]?.name ?? 'its room'} and follows its shape.</p>{area}</>;
  const { points } = outline;
  const [a, b, , d] = points;
  if (!a || !b || !d || !isRectangle(points)) return <><p className="text-sm text-ink-soft">Drag the corners on the plan to change the shape.</p>{area}</>;
  // The side that runs more across the plan is its width.
  const [u, v] = [unitOf(subtract(b, a)), unitOf(subtract(d, a))];
  const [along, up] = [distance(a, b), distance(a, d)];
  const resize = (first: number, second: number) => {
    if (first <= 0 || second <= 0) return 'Enter a length greater than 0.';
    const at = (x: number, y: number): Point => ({ x: a.x + u.x * x + v.x * y, y: a.y + u.y * x + v.y * y });
    return onChange({ kind: 'polygon', points: [a, at(first, 0), at(first, second), at(0, second)] });
  };
  const level = Math.abs(dot(u, { x: 1, y: 0 })) >= Math.SQRT1_2;
  const fields = [
    <LengthField key="along" label={level ? 'Width' : 'Depth'} value={tidy(along)} unit={unit} onCommit={(value) => resize(value, up)} />,
    <LengthField key="up" label={level ? 'Depth' : 'Width'} value={tidy(up)} unit={unit} onCommit={(value) => resize(along, value)} />,
  ];
  return <><div className="flex gap-3">{level ? fields : fields.reverse()}</div>{area}</>;
}

function PlatformDetails({ element, set, ...props }: Props<'platform'>) {
  const { floor, project } = props;
  const unit = project.settings.displayUnit;
  const { outline, steps, height } = element;
  const [from, to] = outline.kind === 'polygon' && steps ? [outline.points[steps.side], outline.points[(steps.side + 1) % outline.points.length]] : [];
  const sideLength = from && to ? tidy(distance(from, to)) : 0;
  const sides = outline.kind === 'polygon' ? outline.points.map((a, index, all) => [String(index), `Side ${index + 1}, ${lengthText(distance(a, all[(index + 1) % all.length] ?? a), unit)}`] as const) : [];
  return (
    <>
      <Section title={height > 0 ? 'Raised floor' : 'Sunken floor'}>
        <LengthField label="Height" value={height} unit={unit} hint="Above the floor. Below zero for a sunken area, such as -400." onCommit={(value) => set({ ...element, height: value })} />
        <AreaFields {...props} outline={outline} onChange={(next) => set({ ...element, outline: next })} />
        <dl><LengthFact label="Room height above it" value={ceilingOver(floor, outline) - height} unit={unit} /></dl>
      </Section>
      {outline.kind === 'polygon' && (
        <Section title="Steps">
          <Tick
            label={height > 0 ? 'Steps up to it' : 'Steps down into it'} checked={steps !== null}
            onChange={(on) => set({ ...element, steps: on ? { side: 0, risers: Math.max(2, Math.round(Math.abs(height) / 160)), going: 280, width: null } : null })}
          />
          {steps && (
            <>
              <Choice label="Along" value={String(steps.side)} options={sides} onChange={(side) => set({ ...element, steps: { ...steps, side: Number(side) } })} />
              <div className="flex gap-3">
                <NumberField label="Risers" value={steps.risers} from={1} to={100} whole onCommit={(risers) => set({ ...element, steps: { ...steps, risers } })} />
                <LengthField label="Going" value={steps.going} unit={unit} onCommit={(going) => set({ ...element, steps: { ...steps, going } })} />
              </div>
              <LengthField label="Steps width" value={steps.width ?? sideLength} unit={unit} hint={steps.width === null ? 'The whole side.' : 'In the middle of the side.'} onCommit={(width) => set({ ...element, steps: { ...steps, width } })} />
              {steps.width !== null && <Change onClick={() => set({ ...element, steps: { ...steps, width: null } })}>Use the whole side</Change>}
              <dl><LengthFact label="Height of each riser" value={Math.round((Math.abs(height) / steps.risers) * 10) / 10} unit={unit} /></dl>
            </>
          )}
        </Section>
      )}
    </>
  );
}

function CeilingDetails({ element, set, ...props }: Props<'ceiling'>) {
  const { floor, project } = props;
  const unit = project.settings.displayUnit;
  const full = ceilingOver(floor, element.outline);
  return (
    <Section title="False ceiling">
      <LengthField label="Drop" value={element.drop} unit={unit} hint={`Down from the ceiling at ${lengthText(full, unit)}.`} onCommit={(drop) => set({ ...element, drop })} />
      <LengthField label="Clear height below" value={undersideOf(floor, element)} unit={unit} onCommit={(height) => (height >= full ? `Enter a height below ${lengthText(full, unit)}.` : set({ ...element, drop: full - height }))} />
      <LengthField label="Panel thickness" value={element.thickness} unit={unit} onCommit={(thickness) => set({ ...element, thickness })} />
      <AreaFields {...props} outline={element.outline} onChange={(outline) => set({ ...element, outline })} />
    </Section>
  );
}

function ColumnDetails({ element, set, project, floor }: Props<'column'>) {
  const unit = project.settings.displayUnit;
  const { section, height, base } = element;
  const own = columnTop(floor, element) - base;
  return (
    <Section title="Column">
      <Choice
        label="Section" value={section.type} options={[['rectangle', 'Rectangle'], ['round', 'Round']]}
        onChange={(type) => {
          if (type === section.type) return null;
          return set({ ...element, section: section.type === 'round' ? { type: 'rectangle', width: section.diameter, depth: section.diameter } : { type: 'round', diameter: section.width } });
        }}
      />
      {section.type === 'round'
        ? <LengthField label="Diameter" value={section.diameter} unit={unit} onCommit={(diameter) => set({ ...element, section: { ...section, diameter } })} />
        : (
          <div className="flex gap-3">
            <LengthField label="Width" value={section.width} unit={unit} onCommit={(width) => set({ ...element, section: { ...section, width } })} />
            <LengthField label="Depth" value={section.depth} unit={unit} onCommit={(depth) => set({ ...element, section: { ...section, depth } })} />
          </div>
        )}
      <LengthField label="Starts at" value={base} unit={unit} hint="Height above the floor." onCommit={(value) => set({ ...element, base: value })} />
      <Tick label="Up to the ceiling" checked={height === null} onChange={(on) => set({ ...element, height: on ? null : own })} />
      {height === null ? <dl><LengthFact label="Height" value={own} unit={unit} /></dl> : <LengthField label="Height" value={height} unit={unit} onCommit={(value) => set({ ...element, height: value })} />}
      <p className="text-sm text-ink-soft">For layout only. An engineer must size anything that carries load.</p>
    </Section>
  );
}

function BeamDetails({ element, set, project, floor }: Props<'beam'>) {
  const unit = project.settings.displayUnit;
  const top = beamTop(floor, element);
  const { from, to } = element;
  const direction = unitOf(subtract(to, from));
  return (
    <Section title="Beam">
      <LengthField
        label="Length" value={tidy(distance(from, to))} unit={unit} hint="The end where drawing started stays in place."
        onCommit={(length) => (length <= 0 ? 'Enter a length greater than 0.' : set({ ...element, to: { x: from.x + direction.x * length, y: from.y + direction.y * length } }))}
      />
      <div className="flex gap-3">
        <LengthField label="Width" value={element.width} unit={unit} onCommit={(width) => set({ ...element, width })} />
        <LengthField label="Depth" value={element.depth} unit={unit} onCommit={(depth) => set({ ...element, depth })} />
      </div>
      <Tick label="Against the ceiling" checked={element.top === null} onChange={(on) => set({ ...element, top: on ? null : top })} />
      <LengthField label="Clear height below" value={top - element.depth} unit={unit} onCommit={(height) => set({ ...element, top: height + element.depth })} />
      <p className="text-sm text-ink-soft">For layout only. An engineer must size anything that carries load.</p>
    </Section>
  );
}

function StairDetails({ element, set, project, floor }: Props<'stair'>) {
  const unit = project.settings.displayUnit;
  const { treads, riser, length } = stairOf(element);
  const above = floorAbove(project, floor.id);
  const gap = above && above.elevation - floor.elevation;
  const reaches = gap !== null && Math.abs(element.rise - gap) < 0.5;
  const room = roomAt(floor, element.at);
  return (
    <>
      <Section title="Stairs">
        <LengthField label="Total rise" value={element.rise} unit={unit} onCommit={(rise) => set({ ...element, rise })} />
        {above && gap !== null && (reaches
          ? <p className="text-sm">Reaches {above.name} and makes an opening in its floor.</p>
          : <Change onClick={() => set({ ...element, rise: gap })}>Reach {above.name} at {lengthText(gap, unit)}</Change>)}
        {!above && <p className="text-sm text-ink-soft">There is no floor above yet. Stairs open the floor that they reach.</p>}
        <div className="flex gap-3">
          <NumberField label="Risers" value={element.risers} from={2} to={100} whole onCommit={(risers) => set({ ...element, risers })} />
          <LengthField label="Going" value={element.going} unit={unit} onCommit={(going) => set({ ...element, going })} />
        </div>
        <LengthField label="Width" value={element.width} unit={unit} onCommit={(width) => set({ ...element, width })} />
        <dl className="flex flex-col gap-2">
          <LengthFact label="Height of each riser" value={Math.round(riser * 10) / 10} unit={unit} />
          <Fact label="Treads" value={String(treads.length)} />
          <LengthFact label="Length along the way up" value={length} unit={unit} />
          {room && <LengthFact label="Room height" value={clearHeight(floor, room)} unit={unit} />}
        </dl>
        <p className="text-sm text-ink-soft">Check riser, going and headroom against your local building rules.</p>
      </Section>
      <Section title="Layout">
        <Choice label="Turn" value={element.turn} options={[['none', 'Straight'], ['left', 'Quarter turn to the left'], ['right', 'Quarter turn to the right']]} onChange={(turn) => set({ ...element, turn, after: Math.min(element.after, Math.max(1, element.risers - 3)) })} />
        {element.turn !== 'none' && <NumberField label="Steps before the landing" value={element.after} from={1} to={Math.max(1, element.risers - 3)} whole onCommit={(after) => set({ ...element, after })} />}
        <Choice label="Underneath" value={element.style} options={[['solid', 'Solid'], ['open', 'Open, treads only']]} onChange={(style) => set({ ...element, style })} />
      </Section>
    </>
  );
}
