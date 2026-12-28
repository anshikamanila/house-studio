import { boundsOf, type Point } from '@house/geometry';
import { boundsOfItems, planDuplicate, planMove, planTurn, references, turnable, wallsIn, type Selection } from '@house/interaction';
import { activeRooms, type Floor } from '@house/model';
import { useState } from 'react';
import { CommitField } from '../ui/controls.tsx';
import { Choice, LengthField, PairForm, Section, type PanelProps } from './fields.tsx';

/** The point that a typed position refers to, and what it is called. */
function anchorOf(floor: Floor, items: readonly Selection[]): { at: Point; name: string } | null {
  const [only] = items;
  if (items.length === 1 && only?.kind === 'vertex') {
    const vertex = floor.vertices[only.id];
    return vertex ? { at: vertex, name: 'this corner' } : null;
  }
  if (items.length === 1 && only?.kind === 'room') {
    const box = boundsOf(activeRooms(floor).get(only.id)?.net[0] ?? []);
    return box && { at: { x: box.minX, y: box.minY }, name: 'the room’s bottom left inside corner' };
  }
  const box = boundsOfItems(floor, items);
  return box && { at: { x: box.minX, y: box.minY }, name: 'the bottom left of the selection' };
}

/** Moves, copies and turns by typed values. The same plans run as when dragging. */
export function PositionSection({ editor, project, floor, items }: PanelProps & { items: readonly Selection[] }) {
  const [key, setKey] = useState('origin');
  const unit = project.settings.displayUnit;
  const anchor = anchorOf(floor, items);
  const places = references(floor, items);
  const from = places.find((place) => place.key === key) ?? places[0];
  if (!anchor || !from) return null;
  const move = (x: number, y: number) => editor.carry(planMove(floor, items, { x, y }));
  const canTurn = wallsIn(floor, items).length + turnable(floor, items).length > 0;
  return (
    <Section title="Position">
      <Choice label="Measure from" value={from.key} options={places.map((place) => [place.key, place.name] as const)} onChange={setKey} />
      <div className="flex gap-3">
        <LengthField label="X" value={anchor.at.x - from.at.x} unit={unit} onCommit={(x) => move(from.at.x + x - anchor.at.x, 0)} />
        <LengthField label="Y" value={anchor.at.y - from.at.y} unit={unit} onCommit={(y) => move(0, from.at.y + y - anchor.at.y)} />
      </div>
      <p className="text-sm text-ink-soft">This is the distance to {anchor.name}. It is measured now and is not kept if the other item moves.</p>
      <PairForm
        labels={['Right by', 'Up by']} unit={unit}
        actions={[
          { name: 'Move', run: move },
          ...(items[0]?.kind === 'vertex' ? [] : [{ name: 'Duplicate', run: (x: number, y: number) => editor.carry(planDuplicate(floor, items, { x, y }), true) }]),
        ]}
      />
      {canTurn && (
        <CommitField
          label="Turn by (degrees)" value="0" hint="Positive turns it to the left."
          onCommit={(text) => {
            const angle = Number(text.replace('°', ''));
            if (text.trim() === '' || !Number.isFinite(angle)) return 'Enter an angle in degrees, such as 90.';
            return editor.carry(planTurn(floor, items, (angle * Math.PI) / 180));
          }}
        />
      )}
    </Section>
  );
}
