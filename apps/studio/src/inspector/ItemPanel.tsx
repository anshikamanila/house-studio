import { CATEGORIES, issuesOf, modelOf, type Issue } from '@house/furniture';
import { fillSpace, putOn, sizeOn, spaceFor, supportFor, type Support } from '@house/interaction';
import { ELEMENT_NAMES, beamOf, hostOf, itemBase, lengthText, nameProblem, nameOf, type Floor, type Item, type Project, type SpecOf } from '@house/model';
import { useContext, useState } from 'react';
import { describeError } from '../app/services.ts';
import { keepItem } from '../library/store.ts';
import { ImagesContext } from '../materials/images.ts';
import type { Editor } from '../plan2d/editor.ts';
import { Button, Dialog, DialogActions, ErrorText } from '../ui/controls.tsx';
import { CabinetSection } from './CabinetSection.tsx';
import { Change, Choice, Fact, LengthFact, LengthField, NumberField, Section, TextField, Tick, type PanelProps } from './fields.tsx';

type Props = PanelProps & { item: Item; set: (item: Item) => string | null };

export function ItemDetails(props: Props) {
  const { editor, project, floor, item } = props;
  const [keeping, setKeeping] = useState(false);
  const { spec } = item;
  return (
    <>
      <Issues editor={editor} project={project} floor={floor} only={item.id} />
      <SizeSection {...props} />
      <SupportSection {...props} />
      <PlaceSection {...props} />
      {spec.form === 'storage' && <CabinetSection {...props} spec={spec} />}
      <FormSection {...props} />
      <Section title="My items">
        <p className="text-sm text-ink-soft">Keeps this size, make-up and finish in the library for every project.</p>
        <Button onClick={() => { setKeeping(true); }}>Keep in my items</Button>
      </Section>
      {keeping && <KeepDialog project={project} floor={floor} item={item} onClose={() => { setKeeping(false); }} onKept={() => { editor.setLibrary(true); }} />}
    </>
  );
}

const textOf = (issue: Issue, project: Project) => issue.message.replace(/\{(\d)\}/g, (_, at: string) => lengthText(Math.round(issue.lengths[Number(at)] ?? 0), project.settings.displayUnit));

/** What is in the way, for one item or the whole floor. */
export function Issues({ editor, project, floor, only }: { editor: Editor; project: Project; floor: Floor; only?: string }) {
  const issues = issuesOf(project, floor).filter((issue) => only === undefined || issue.ids.includes(only));
  if (issues.length === 0) return null;
  const choose = (issue: Issue) => {
    const [first] = issue.ids.filter((id) => floor.elements[id as keyof Floor['elements']]?.kind === 'item' && id !== only);
    if (first) editor.select({ kind: 'element', id: first as Item['id'] });
  };
  return (
    <Section title={issues.length === 1 ? '1 warning' : `${issues.length} warnings`}>
      <ul className="flex flex-col gap-2 text-sm">
        {issues.map((issue, index) => (
          <li key={index} className="border-l-2 border-danger pl-3">
            {only === undefined ? <button type="button" className="cursor-pointer text-left hover:underline" onClick={() => { choose(issue); }}>{textOf(issue, project)}</button> : textOf(issue, project)}
          </li>
        ))}
      </ul>
    </Section>
  );
}

const tidy = (mm: number) => Math.round(mm * 100) / 100;

function SizeSection({ project, floor, item, set }: Props) {
  const unit = project.settings.displayUnit;
  const model = modelOf(project, item.spec);
  const [together, setTogether] = useState(true);
  const { size } = item;
  const resize = (key: keyof Item['size']) => (value: number) => {
    if (value <= 0) return 'Enter a length greater than 0.';
    if (!model || !together) return set({ ...item, size: { ...size, [key]: value } });
    const k = value / size[key];
    return set({ ...item, size: { width: size.width * k, depth: size.depth * k, height: size.height * k, [key]: value } });
  };
  const space = item.spec.form === 'storage' ? spaceFor(floor, item) : null;
  return (
    <Section title="Size">
      <div className="flex gap-3">
        <LengthField label="Width" value={tidy(size.width)} unit={unit} onCommit={resize('width')} />
        <LengthField label="Depth" value={tidy(size.depth)} unit={unit} onCommit={resize('depth')} />
      </div>
      <LengthField label="Height" value={tidy(size.height)} unit={unit} onCommit={resize('height')} />
      {model && (
        <>
          <Tick label="Keep its proportions" checked={together} onChange={setTogether} />
          {(['width', 'depth', 'height'] as const).some((key) => Math.abs(size[key] - model.size[key]) > 0.01) && <Change onClick={() => set({ ...item, size: model.size })}>Back to its imported size</Change>}
        </>
      )}
      {space && Math.abs(space.width - size.width) > 0.5 && (
        <Change
          onClick={() => {
            const next = fillSpace(floor, item);
            return next ? set(next) : 'There is nothing on both sides to fit it between.';
          }}
        >
          Fill the {lengthText(tidy(space.width), unit)} beside it
        </Change>
      )}
    </Section>
  );
}

const SUPPORTS: readonly (readonly [Support, string])[] = [['floor', 'The floor or furniture'], ['wall', 'The nearest wall'], ['ceiling', 'The ceiling'], ['beam', 'The nearest beam']];

/** Anything can be hung or put anywhere, also things that usually go somewhere else. */
function SupportSection({ floor, item, set }: Props) {
  const now = supportFor(item);
  return (
    <Section title="Attached to">
      <Choice
        label="It is on" value={now ?? 'other'} options={[...(now ? [] : [['other', item.place.on === 'item' ? 'Other furniture' : 'A cut-out'] as const]), ...SUPPORTS]}
        onChange={(to) => {
          if (to === 'other') return null;
          const next = putOn(floor, item, to);
          return 'message' in next ? next.message : set(next.item);
        }}
      />
    </Section>
  );
}

function PlaceSection({ editor, project, floor, item, set }: Props) {
  const unit = project.settings.displayUnit;
  const { place } = item;
  const angle = (rotation: number) => ((Math.round(rotation * 100) / 100) % 360 + 360) % 360;
  const turning = (rotation: number, change: (rotation: number) => string | null) => <NumberField label="Turned to the left (degrees)" value={angle(rotation)} from={0} to={360} onCommit={(value) => change(value % 360)} />;
  const base = itemBase(floor, item);
  switch (place.on) {
    case 'floor': return (
      <Section title="Height and direction">
        <LengthField label="Above the floor" value={place.height} unit={unit} hint="Below zero is let into the floor or a platform." onCommit={(height) => set({ ...item, place: { ...place, height } })} />
        {turning(place.rotation, (rotation) => set({ ...item, place: { ...place, rotation } }))}
      </Section>
    );
    case 'ceiling': return (
      <Section title="On the ceiling">
        <LengthField label="Below the ceiling" value={place.drop} unit={unit} hint="Below zero is let into the ceiling." onCommit={(drop) => set({ ...item, place: { ...place, drop } })} />
        <dl><LengthFact label="Clear height below it" value={tidy(base)} unit={unit} /></dl>
        {turning(place.rotation, (rotation) => set({ ...item, place: { ...place, rotation } }))}
      </Section>
    );
    case 'wall': return (
      <Section title="On the wall">
        <LengthField label="Height above the floor" value={place.height} unit={unit} hint="To its lower edge." onCommit={(height) => set({ ...item, place: { ...place, height } })} />
        <LengthField label="Its middle from end A" value={tidy(place.along)} unit={unit} hint="Along the wall’s centreline." onCommit={(along) => set({ ...item, place: { ...place, along } })} />
        <LengthField label="Gap to the wall" value={place.gap} unit={unit} onCommit={(gap) => set({ ...item, place: { ...place, gap } })} />
        <dl><LengthFact label="Upper edge" value={tidy(base + item.size.height)} unit={unit} /></dl>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => { editor.openWall({ wallId: place.wallId, side: place.side }); }}>Look straight at it</Button>
          <Change onClick={() => set({ ...item, place: { ...place, side: place.side === 'left' ? 'right' : 'left' } })}>Move to the other side</Change>
        </div>
      </Section>
    );
    case 'beam': {
      const beam = beamOf(floor, item);
      const under = place.side === 'under';
      return (
        <Section title={`On ${beam?.name ?? ELEMENT_NAMES.beam}`}>
          <Choice
            label="Side of the beam" value={place.side} options={[['left', 'Left, seen from its start'], ['right', 'Right, seen from its start'], ['under', 'Underneath']]}
            onChange={(side) => {
              if ((side === 'under') === under) return set({ ...item, place: { ...place, side } });
              const size = sizeOn(side === 'under' ? 'ceiling' : 'beam', item.spec, item.size);
              return set({ ...item, size, place: { ...place, side, height: side === 'under' ? 0 : Math.round(((beam?.depth ?? size.height) - size.height) / 2) } });
            }}
          />
          <LengthField label="Its middle from the beam’s start" value={tidy(place.along)} unit={unit} onCommit={(along) => set({ ...item, place: { ...place, along } })} />
          <LengthField label={under ? 'Below the beam' : 'Above the beam’s lower edge'} value={place.height} unit={unit} hint={under ? 'Below zero is let into the beam.' : 'To its own lower edge.'} onCommit={(height) => set({ ...item, place: { ...place, height } })} />
          <dl><LengthFact label="Height above the floor" value={tidy(base)} unit={unit} /></dl>
          {beam && <Button onClick={() => { editor.select({ kind: 'element', id: beam.id }); }}>Select {beam.name}</Button>}
        </Section>
      );
    }
    case 'opening': {
      const opening = floor.openings[place.openingId];
      return (
        <Section title={`In the ${opening ? nameOf(opening) : 'opening'}`}>
          <LengthField label="Height above its bottom" value={place.height} unit={unit} onCommit={(height) => set({ ...item, place: { ...place, height } })} />
          <LengthField label="Its middle from the edge nearest end A" value={tidy(place.along)} unit={unit} onCommit={(along) => set({ ...item, place: { ...place, along } })} />
        </Section>
      );
    }
    case 'item': {
      const host = hostOf(floor, item);
      const move = (change: Partial<typeof place>) => set({ ...item, place: { ...place, ...change } });
      return (
        <Section title={`On ${host?.name ?? ELEMENT_NAMES.item}`}>
          <div className="flex gap-3">
            <LengthField label="Right of its middle" value={tidy(place.x)} unit={unit} onCommit={(x) => move({ x })} />
            <LengthField label="Behind its middle" value={tidy(place.y)} unit={unit} onCommit={(y) => move({ y })} />
          </div>
          <LengthField label="Above its surface" value={place.height} unit={unit} onCommit={(height) => move({ height })} />
          {turning(place.rotation, (rotation) => move({ rotation }))}
          <div className="flex flex-wrap gap-2">
            {host && <Button onClick={() => { editor.select({ kind: 'element', id: host.id }); }}>Select {host.name}</Button>}
          </div>
        </Section>
      );
    }
  }
}

const SOFT: readonly (readonly [SpecOf<'soft'>['kind'], string])[] = [['mattress', 'Mattress'], ['pillow', 'Pillow'], ['cushion', 'Cushion'], ['bolster', 'Bolster'], ['duvet', 'Duvet'], ['rug', 'Rug'], ['pouffe', 'Pouffe']];
const SEATS: readonly (readonly [SpecOf<'seat'>['kind'], string])[] = [['chair', 'Chair'], ['office', 'Office chair'], ['stool', 'Stool'], ['armchair', 'Armchair'], ['sofa', 'Sofa'], ['corner', 'Corner sofa'], ['bench', 'Bench']];

/** What only this kind of item has. */
function FormSection({ project, item, set }: Props) {
  const unit = project.settings.displayUnit;
  const { spec } = item;
  const change = (next: Item['spec']) => set({ ...item, spec: next });
  switch (spec.form) {
    case 'bed': return (
      <Section title="Bed">
        <LengthField label="Mattress lies at" value={spec.rail} unit={unit} onCommit={(rail) => change({ ...spec, rail })} />
        <Choice label="Base" value={spec.base} options={[['legs', 'Legs'], ['panel', 'Closed panels'], ['drawers', 'Drawers underneath']]} onChange={(base) => change({ ...spec, base })} />
        <Tick label="Has a headboard" checked={spec.headboard} onChange={(headboard) => change({ ...spec, headboard })} />
      </Section>
    );
    case 'soft': return <Section title="Shape"><Choice label="Kind" value={spec.kind} options={SOFT} onChange={(kind) => change({ ...spec, kind })} /></Section>;
    case 'table': return (
      <Section title="Table">
        <Choice label="Top" value={spec.shape} options={[['rectangle', 'Rectangle'], ['round', 'Round']]} onChange={(shape) => change({ ...spec, shape })} />
        <LengthField label="Top thickness" value={spec.thickness} unit={unit} onCommit={(thickness) => change({ ...spec, thickness })} />
        <Choice label="Stands on" value={spec.legs} options={[['four', 'Four legs'], ['pedestal', 'One foot in the middle'], ['sides', 'Panels at the sides']]} onChange={(legs) => change({ ...spec, legs })} />
      </Section>
    );
    case 'seat': return (
      <Section title="Seat">
        <Choice label="Kind" value={spec.kind} options={SEATS} onChange={(kind) => change({ ...spec, kind })} />
        <LengthField label="Seat height" value={spec.seat} unit={unit} onCommit={(seat) => change({ ...spec, seat })} />
        {(spec.kind === 'sofa' || spec.kind === 'corner' || spec.kind === 'bench') && <NumberField label="Places" value={spec.places} from={1} to={12} whole onCommit={(places) => change({ ...spec, places })} />}
        {spec.kind === 'corner' && <Choice label="Long end, seen from the front" value={spec.longEnd} options={[['left', 'Left'], ['right', 'Right']]} onChange={(longEnd) => change({ ...spec, longEnd })} />}
      </Section>
    );
    case 'vent': return (
      <Section title="Vent">
        <Choice label="Slats" value={spec.louvre} options={[['level', 'Level'], ['upright', 'Upright'], ['grid', 'Grid'], ['round', 'Round rings']]} onChange={(louvre) => change({ ...spec, louvre })} />
        <LengthField label="Slat spacing" value={spec.spacing} unit={unit} onCommit={(spacing) => change({ ...spec, spacing })} />
        <Choice label="Air" value={spec.flow} options={[['supply', 'Comes into the room'], ['return', 'Leaves the room']]} onChange={(flow) => change({ ...spec, flow })} />
        <p className="text-sm text-ink-soft">For layout only. An installer must size ducts and vents.</p>
      </Section>
    );
    case 'model': {
      const model = modelOf(project, spec);
      const asset = model && project.assets[model.assetId];
      return <Section title="Imported model"><dl className="flex flex-col gap-2"><Fact label="Triangles" value={asset && 'triangles' in asset ? asset.triangles.toLocaleString() : 'Unknown'} /><Fact label="Parts" value={String(model?.parts.length ?? 0)} /></dl></Section>;
    }
    default: return null;
  }
}

function KeepDialog({ project, floor, item, onClose, onKept }: { project: Project; floor: Floor; item: Item; onClose: () => void; onKept: () => void }) {
  const files = useContext(ImagesContext);
  const [name, setName] = useState(item.name.replace(/ \d+$/, ''));
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>(FORMS[item.spec.form] ?? 'Decoration');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const problem = nameProblem(name);
    if (problem) {
      setError(problem);
      return;
    }
    try {
      await keepItem(project, floor, item, name.trim(), category, files);
      onKept();
      onClose();
    } catch (reason) {
      setError(`It could not be kept (${describeError(reason)}).`);
    }
  };
  return (
    <Dialog title="Keep in my items" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="flex flex-col gap-4">
          <TextField label="Name" value={name} onChange={setName} autoFocus />
          <Choice label="Category" value={category} options={CATEGORIES.map((each) => [each, each] as const)} onChange={setCategory} />
        </div>
        {error && <ErrorText>{error}</ErrorText>}
        <DialogActions>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit">Keep</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
const FORMS: Partial<Record<Item['spec']['form'], (typeof CATEGORIES)[number]>> = { storage: 'Storage', bed: 'Beds and bedding', soft: 'Beds and bedding', table: 'Tables', seat: 'Seating', vent: 'Air and heating', model: 'Imported' };

/** How much room people need to walk. The user decides, because rules differ. */
export function WalkwaySection({ editor, project }: { editor: Editor; project: Project }) {
  const { walkway, displayUnit } = project.settings;
  const set = (value: number | null) => editor.runFromField({ type: 'project.setDefaults', walkway: value });
  return (
    <Section title="Room to walk">
      <Tick label="Warn about narrow routes" checked={walkway !== null} onChange={(on) => set(on ? 600 : null)} />
      {walkway !== null && <LengthField label="Least width" value={walkway} unit={displayUnit} hint="Your own choice. Gaps under 40 cm do not count as routes." onCommit={set} />}
    </Section>
  );
}
