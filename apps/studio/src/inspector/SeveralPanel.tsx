import { gapBetween } from '@house/geometry';
import { actionsFor, groupOf, isLocked, outlineOf, unitCount, type Selection } from '@house/interaction';
import type { Opening, SingleCommand, Wall } from '@house/model';
import { Button, CommitField } from '../ui/controls.tsx';
import { LengthFact, LengthField, Section, type PanelProps } from './fields.tsx';
import { PositionSection } from './PositionSection.tsx';

const shared = <T,>(items: readonly T[], read: (item: T) => number): number | null => {
  const [first] = items;
  return first !== undefined && items.every((item) => read(item) === read(first)) ? read(first) : null;
};

/** Properties that several items have in common. A change writes only the field that was typed. */
export function SeveralPanel({ items, ...props }: PanelProps & { items: readonly Selection[] }) {
  const { editor, project, floor } = props;
  const unit = project.settings.displayUnit;
  const walls = items.flatMap((item): Wall[] => [item.kind === 'wall' ? floor.walls[item.id] : undefined].filter((wall) => wall !== undefined));
  const openings = items.flatMap((item): Opening[] => [item.kind === 'opening' ? floor.openings[item.id] : undefined].filter((opening) => opening !== undefined));
  const carry = (commands: SingleCommand[]) => editor.carry({ ok: true, commands });
  const setWalls = (change: { thickness?: number; height?: number }) => carry(walls.map((wall) => ({ type: 'wall.update', floorId: floor.id, wallId: wall.id, ...change })));
  const setOpenings = (change: { width?: number; height?: number; sill?: number }) =>
    carry(openings.map((opening) => ({ type: 'opening.update', floorId: floor.id, openingId: opening.id, ...change })));

  const [first, second] = items;
  const group = first && groupOf(floor, first);
  const wholeGroup = group && items.every((item) => groupOf(floor, item) === group) ? group : null;
  const spacing = actionsFor({ floor, selected: items, canPaste: false }).filter((action) => action.section === 'space');
  const gap = first && second && items.length === 2 ? gapBetween(outlineOf(floor, first), outlineOf(floor, second)) : null;
  return (
    <>
      {items.some((item) => isLocked(floor, item)) && <p className="mb-4 text-sm">Some of these are locked. Unlock them to make changes.</p>}
      {wholeGroup && (
        <Section title="Group">
          <CommitField label="Group name" value={wholeGroup.name} onCommit={(name) => editor.runFromField({ type: 'group.rename', floorId: floor.id, groupId: wholeGroup.id, name })} />
        </Section>
      )}
      {walls.length > 0 && (
        <Section title={walls.length === 1 ? '1 wall' : `${walls.length} walls`}>
          <LengthField label="Thickness" value={shared(walls, (wall) => wall.thickness)} unit={unit} onCommit={(thickness) => setWalls({ thickness })} />
          <LengthField label="Height" value={shared(walls, (wall) => wall.height)} unit={unit} onCommit={(height) => setWalls({ height })} />
        </Section>
      )}
      {openings.length > 0 && (
        <Section title={openings.some((opening) => opening.kind === 'cutout') ? `${openings.length} ${openings.length === 1 ? 'opening' : 'openings'}` : openings.length === 1 ? '1 door or window' : `${openings.length} doors and windows`}>
          <LengthField label="Width" value={shared(openings, (opening) => opening.width)} unit={unit} onCommit={(width) => setOpenings({ width })} />
          <LengthField label="Opening height" value={shared(openings, (opening) => opening.height)} unit={unit} onCommit={(height) => setOpenings({ height })} />
          <LengthField label="Sill height" value={shared(openings, (opening) => opening.sill)} unit={unit} onCommit={(sill) => setOpenings({ sill })} />
        </Section>
      )}
      <PositionSection {...props} items={items} />
      {(gap ?? spacing.length > 0) && (
        <Section title="Spacing">
          {gap && <dl><LengthFact label="Clear gap between them" value={gap.gap} unit={unit} /></dl>}
          {unitCount(floor, items) > 1 && (
            <div className="grid grid-cols-2 gap-2">
              {spacing.map((action) => <Button key={action.id} className="px-2 text-sm" onClick={() => { editor.act(action.id); }}>{action.name}</Button>)}
            </div>
          )}
        </Section>
      )}
      <Button variant="danger" onClick={() => { editor.act('delete'); }}>Delete all {items.length}</Button>
    </>
  );
}
