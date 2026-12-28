import {
  PAINTS, STARTERS, TILE_SIZES, bestCentring, ceramic, countTiles, layoutOf, newTiling, paint, plainFinish, rgbOf, roomFaces, roomOnSide, sameRef, surfacesOf, type Surface,
} from '@house/finishes';
import { partsOf } from '@house/furniture';
import { deriveFloor } from '@house/geometry';
import { wallNumber, type Selection } from '@house/interaction';
import {
  areaText, finishOf, lengthText, stairHoles,
  type FaceRef, type Finish, type Floor, type Item, type Material, type Project, type SingleCommand, type SurfaceRef, type Tiling, type WallId,
} from '@house/model';
import { useState } from 'react';
import { useStore } from 'zustand';
import { AddPicture, MaterialDialog } from '../materials/MaterialDialog.tsx';
import { Swatch } from '../materials/Swatch.tsx';
import type { Editor } from '../plan2d/editor.ts';
import { Button, CommitField, Segments } from '../ui/controls.tsx';
import { Choice, ColourField, Fact, LengthField, Section, type PanelProps } from './fields.tsx';

export const canFinish = (items: readonly Selection[]) =>
  items.length > 0 && (items.every((item) => item.kind === 'room') || items.every((item) => item.kind === 'wall') || items.every((item) => item.kind === 'opening') || items.every((item) => item.kind === 'element'));

type RoomPart = 'floor' | 'ceiling' | 'walls';

/** Chooses what the finish goes on, and then the finish. */
export function FinishPanel({ items, ...props }: PanelProps & { items: readonly Selection[] }) {
  const { editor, floor } = props;
  const [part, setPart] = useState<RoomPart>('floor');
  const chosenFace = useStore(editor.store, (state) => state.face);
  const [outside, setOutside] = useState(false);
  const [first] = items;
  if (!first || !canFinish(items)) return null;

  if (first.kind === 'room') {
    const rooms = items.flatMap((item) => (item.kind === 'room' ? [item.id] : []));
    const refs: SurfaceRef[] = part === 'walls'
      ? rooms.flatMap((id) => roomFaces(floor, id)).map((face) => ({ on: 'wall', ...face }))
      : rooms.map((roomId) => ({ on: part, roomId }));
    return (
      <>
        <Section title="Surface">
          <Segments label="Surface" fill value={part} options={[['floor', 'Floor'], ['walls', 'All walls'], ['ceiling', 'Ceiling']]} onChange={setPart} />
          {part === 'ceiling' && <p className="text-sm text-ink-soft">You can see ceilings with Walk inside in the 3D view.</p>}
        </Section>
        <FinishEditor key={part} {...props} refs={refs} on={part === 'walls' ? 'wall' : 'floor'} />
      </>
    );
  }
  if (first.kind === 'opening') {
    const refs = items.flatMap((item): SurfaceRef[] => (item.kind === 'opening' ? [{ on: 'opening', openingId: item.id }] : []));
    const inside = items.some((item) => item.kind === 'opening' && floor.openings[item.id]?.kind === 'cutout');
    return <FinishEditor {...props} refs={refs} on="opening" {...(inside ? { note: 'For a cut-out, this covers its inside, its shelves and any frame.' } : {})} />;
  }
  if (first.kind === 'element') {
    const elements = items.flatMap((item) => (item.kind === 'element' ? floor.elements[item.id] ?? [] : []));
    const pieces = elements.filter((element) => element.kind === 'item');
    if (pieces.length > 0) return pieces.length === elements.length ? <ItemFinish {...props} items={pieces} /> : <p className="text-sm">Choose only furniture, or only parts of the building, to give them a finish.</p>;
    const refs = elements.map((element): SurfaceRef => ({ on: 'element', elementId: element.id }));
    // Only flat areas can be tiled.
    const areas = elements.every((element) => 'outline' in element);
    return <FinishEditor {...props} refs={refs} on={areas ? 'floor' : 'opening'} {...(areas ? { note: 'Without a finish of its own, it takes the one of its room.' } : {})} />;
  }
  if (first.kind !== 'wall') return null;

  if (items.length > 1) {
    const faces = items.flatMap((item) => (item.kind === 'wall' ? (['left', 'right'] as const).map((side) => ({ wallId: item.id, side })) : []));
    const refs = faces.filter((face) => (roomOf(floor, face) === null) === outside).map((face): SurfaceRef => ({ on: 'wall', ...face }));
    return (
      <>
        <Section title="Sides">
          <Segments label="Sides" fill value={outside ? 'out' : 'in'} options={[['in', 'Facing rooms'], ['out', 'Facing outside']]} onChange={(value) => { setOutside(value === 'out'); }} />
        </Section>
        {refs.length > 0 ? <FinishEditor key={String(outside)} {...props} refs={refs} on="wall" /> : <p className="text-sm text-ink-soft">None of these walls has such a side.</p>}
      </>
    );
  }

  const inner = roomOf(floor, { wallId: first.id, side: 'left' }) ? 'left' : 'right';
  const face: FaceRef = chosenFace?.wallId === first.id ? chosenFace : { wallId: first.id, side: inner };
  return <WallFinish key={`${face.wallId} ${face.side}`} {...props} face={face} />;
}

/** Each part of an item has its own finish. Several items show the parts that they all have. */
function ItemFinish({ items, ...props }: PanelProps & { items: readonly Item[] }) {
  const { project, floor } = props;
  const lists = items.map((item) => partsOf(project, item));
  const parts = (lists[0] ?? []).filter(({ key }) => lists.every((list) => list.some((each) => each.key === key)));
  const [chosen, setChosen] = useState<string | null>(null);
  const part = parts.find(({ key }) => key === chosen) ?? parts[0];
  if (!part) return <p className="text-sm">These items have no parts in common. Choose one of them.</p>;
  const [first] = items;
  const swatch = (key: string, colour: string) => {
    const id = first?.finishes[key];
    return (id && project.materials[id]) ?? paint(colour);
  };
  return (
    <>
      <Section title="Part">
        <ul className="flex flex-col gap-1">
          {parts.map(({ key, name, standard }) => (
            <li key={key}>
              <button
                type="button" aria-pressed={key === part.key} onClick={() => { setChosen(key); }}
                className={`flex w-full cursor-pointer items-center gap-2 rounded border px-2 py-1.5 text-left text-sm font-medium ${key === part.key ? 'border-accent' : 'border-transparent hover:bg-hover'}`}
              >
                <Swatch material={swatch(key, standard.colour)} />{name}
              </button>
            </li>
          ))}
        </ul>
      </Section>
      <FinishEditor key={part.key} {...props} refs={items.filter((item) => item.id in floor.elements).map((item): SurfaceRef => ({ on: 'element', elementId: item.id, part: part.key }))} on="opening" />
    </>
  );
}

function roomOf(floor: Floor, { wallId, side }: FaceRef) {
  const wall = deriveFloor(floor).walls.get(wallId);
  return wall ? roomOnSide(floor, wall, side) : null;
}

function WallFinish({ face, ...props }: PanelProps & { face: FaceRef }) {
  const { editor, project, floor } = props;
  const [bandId, setBandId] = useState<string | null>(null);
  const wall = floor.walls[face.wallId];
  if (!wall) return null;
  if (wall.construction === 'glass') return <p className="text-sm">A glass wall has a tint instead of a finish. Set it under Size and position.</p>;
  const unit = project.settings.displayUnit;
  const nameOf = (side: FaceRef['side']) => {
    const id = roomOf(floor, { ...face, side });
    return (id && floor.rooms[id]?.name) ?? 'Outside';
  };
  const bands = [...wall[face.side].bands].sort((a, b) => b.bottom - a.bottom);
  const band = bands.find((each) => each.id === bandId);
  const roomId = roomOf(floor, face);
  const main: SurfaceRef = { on: 'wall', ...face };
  const own = finishOf(floor, main);
  const others = roomId ? roomFaces(floor, roomId).filter((each) => each.wallId !== face.wallId || each.side !== face.side) : [];
  const addStrip = () => {
    const known = new Set(bands.map((each) => each.id));
    // Above the highest strip, or at worktop height.
    const top = bands[0] ? bands[0].bottom + bands[0].height : 900;
    const error = editor.run({
      type: 'batch',
      commands: [
        ...adding(project, tileMaterial),
        { type: 'band.add', floorId: floor.id, faces: [face], bottom: top, height: Math.max(100, Math.min(600, wall.height - top)), finish: newTiling(tileMaterial.id, 'wall') },
      ],
    });
    if (error) return;
    const stored = editor.current().walls[face.wallId]?.[face.side].bands.find((each) => !known.has(each.id));
    setBandId(stored?.id ?? null);
  };
  return (
    <>
      <Section title="Side of the wall">
        <div className="flex gap-2">
          {(['left', 'right'] as const).map((side) => (
            <button
              key={side} type="button" aria-pressed={side === face.side} onClick={() => { editor.setFace({ ...face, side }); }}
              className={`min-w-0 flex-1 cursor-pointer truncate rounded border px-3 py-1.5 font-medium ${side === face.side ? 'border-accent text-accent' : 'border-control-line bg-paper hover:bg-hover'}`}
            >
              {nameOf(side)}
            </button>
          ))}
        </div>
        <Button onClick={() => { editor.openWall(face); }}>Look straight at this side</Button>
      </Section>
      <Section title="Strips">
        <ul className="flex flex-col gap-1">
          {[{ id: null, label: bands.length > 0 ? 'Rest of the wall' : 'Whole wall', finish: own }, ...bands.map((each) => ({ id: each.id, label: `Strip from ${lengthText(each.bottom, unit)} to ${lengthText(each.bottom + each.height, unit)}`, finish: each.finish }))].map(({ id, label, finish }) => (
            <li key={id ?? 'main'}>
              <button
                type="button" aria-pressed={(band?.id ?? null) === id} onClick={() => { setBandId(id); }}
                className={`flex w-full cursor-pointer items-center gap-2 rounded border px-2 py-1.5 text-left text-sm font-medium ${(band?.id ?? null) === id ? 'border-accent' : 'border-transparent hover:bg-hover'}`}
              >
                <Swatch material={finish ? project.materials[finish.materialId] : undefined} />{label}
              </button>
            </li>
          ))}
        </ul>
        {band && (
          <>
            <div className="flex gap-3">
              <LengthField label="Starts at" value={band.bottom} unit={unit} onCommit={(bottom) => editor.runFromField({ type: 'band.update', floorId: floor.id, face, bandId: band.id, bottom })} />
              <LengthField label="Strip height" value={band.height} unit={unit} onCommit={(height) => editor.runFromField({ type: 'band.update', floorId: floor.id, face, bandId: band.id, height })} />
            </div>
            <Button variant="danger" onClick={() => { editor.run({ type: 'band.remove', floorId: floor.id, face, bandId: band.id }); }}>Remove strip</Button>
          </>
        )}
        <Button onClick={addStrip}>Add tiled strip</Button>
        <p className="text-sm text-ink-soft">A strip runs the whole width of this side, such as tiles above a worktop.</p>
      </Section>
      <FinishEditor key={band?.id ?? 'main'} {...props} refs={[band ? { on: 'band', ...face, bandId: band.id } : main]} on="wall" />
      {!band && own && others.length > 0 && (
        <Section title="Other walls">
          <Button onClick={() => { editor.run({ type: 'finish.set', floorId: floor.id, surfaces: others.map((each) => ({ on: 'wall', ...each })), finish: own }); }}>Use on every wall of this room</Button>
        </Section>
      )}
    </>
  );
}

const byName = (name: string) => STARTERS.find((material) => material.id === `material_starter-${name}`) ?? paint('#ffffff');
const tileMaterial = byName('ceramic-white');
/** A material joins the project the first time it is used. */
const adding = (project: Project, material: Material): SingleCommand[] => (project.materials[material.id] ? [] : [{ type: 'material.set', material }]);

type Kind = 'none' | 'material' | 'tiles';

function FinishEditor({ editor, project, floor, refs, on, note }: PanelProps & { refs: SurfaceRef[]; on: 'floor' | 'wall' | 'opening'; note?: string }) {
  const wanted = useStore(editor.store, (state) => state.finishKind);
  const [picking, setPicking] = useState<Kind | null>(null);
  const finishes = refs.map((ref) => finishOf(floor, ref));
  const same = finishes.every((finish) => JSON.stringify(finish) === JSON.stringify(finishes[0]));
  const finish = same ? finishes[0] ?? null : null;
  const kind: Kind = finish ? (finish.kind === 'tiles' ? 'tiles' : 'material') : picking ?? (on === 'opening' ? 'material' : wanted === 'tiles' ? 'tiles' : 'material');
  const material = finish ? project.materials[finish.materialId] : undefined;
  const bandOnly = refs[0]?.on === 'band';

  const set = (next: Finish | null, added?: Material) =>
    editor.runFromField({ type: 'batch', commands: [...(added ? adding(project, added) : []), { type: 'finish.set', floorId: floor.id, surfaces: refs, finish: next }] });
  const choose = (next: Material) => {
    const { finishKind } = editor.store.getState();
    if (finish) set({ ...finish, materialId: next.id }, next);
    else if (kind === 'tiles' || (finishKind === 'tiles' && picking === null && on !== 'opening')) set(newTiling(next.id, on === 'wall' ? 'wall' : 'floor'), next);
    else set(plainFinish(next.id), next);
  };
  const setKind = (next: Kind) => {
    setPicking(next);
    if (next === 'none') set(null);
    else if (next === 'material' && finish?.kind === 'tiles') set(plainFinish(finish.materialId));
    else if (next === 'tiles' && finish?.kind !== 'tiles') {
      // Paint is not sold as tiles, so a plain white tile takes its place.
      const base = material && material.category !== 'paint' && material.category !== 'fabric' ? material : tileMaterial;
      set(newTiling(base.id, on === 'wall' ? 'wall' : 'floor'), base);
    }
  };
  const options: [Kind, string][] = [['none', on === 'opening' ? 'Standard' : 'None'], ['material', 'Material'], ['tiles', 'Tiles']];
  const allowed = options.filter(([each]) => (each !== 'tiles' || on !== 'opening') && (each !== 'none' || !bandOnly));

  return (
    <>
      <Section title="Finish">
        <Segments label="Finish" fill value={finish ? kind : same && !picking ? 'none' : picking} options={allowed} onChange={setKind} />
        {note && <p className="text-sm text-ink-soft">{note}</p>}
        {!same && <p className="text-sm">These have different finishes. A choice here applies to all of them.</p>}
        {!finish && kind !== 'none' && <p className="text-sm text-ink-soft">{kind === 'tiles' ? 'Choose a tile below, or press Tiles to start with a white one.' : 'Choose a material or a colour below.'}</p>}
      </Section>
      {finish?.kind === 'tiles' && <TileSettings editor={editor} project={project} floor={floor} refs={refs} tiling={finish} on={on === 'wall' ? 'wall' : 'floor'} set={(next) => set(next)} />}
      <MaterialPicker editor={editor} project={project} current={material} tiles={kind === 'tiles'} onPick={choose} />
      {finish?.kind === 'material' && material && material.look !== 'plain' && (
        <Section title="Direction">
          <DegreesField value={finish.rotation} onCommit={(rotation) => set({ ...finish, rotation })} />
        </Section>
      )}
    </>
  );
}

function DegreesField({ value, onCommit }: { value: number; onCommit: (degrees: number) => string | null }) {
  return (
    <div className="flex items-end gap-2">
      <CommitField
        label="Rotation (degrees)" value={String(value)}
        onCommit={(text) => {
          const degrees = Number(text.replace('°', '').trim());
          return text.trim() === '' || !Number.isFinite(degrees) || Math.abs(degrees) > 360 ? 'Enter an angle from -360 to 360.' : onCommit(degrees);
        }}
      />
      {[0, 45, 90].map((degrees) => <Button key={degrees} className="px-2" aria-label={`Rotate to ${degrees} degrees`} onClick={() => { onCommit(degrees); }}>{degrees}°</Button>)}
    </div>
  );
}

const PATTERNS: readonly (readonly [Tiling['pattern'], string])[] = [['grid', 'Straight grid'], ['half', 'Brick, half offset'], ['third', 'Brick, one third offset'], ['herringbone', 'Herringbone']];

function TileSettings({ editor, project, floor, refs, tiling, on, set }: PanelProps & { refs: SurfaceRef[]; tiling: Tiling; on: 'floor' | 'wall'; set: (tiling: Tiling) => string | null }) {
  const unit = project.settings.displayUnit;
  const { origin } = tiling;
  const surfaces = surfacesOf(floor, stairHoles(project, floor.id)).filter((surface) => refs.some((ref) => surface.refs.some((each) => sameRef(each, ref))));
  const [ref] = refs;
  const room = ref && (ref.on === 'floor' || ref.on === 'ceiling') ? floor.rooms[ref.roomId] : undefined;
  const preset = TILE_SIZES.find((each) => each.width === tiling.width && each.height === tiling.height);
  const percent = (label: string, value: number, key: 'sparePercent') => (
    <CommitField
      label={label} value={String(value)}
      onCommit={(text) => {
        const number = Number(text.replace('%', '').trim());
        return text.trim() === '' || !(number >= 0 && number <= 100) ? 'Enter a number from 0 to 100.' : set({ ...tiling, [key]: number });
      }}
    />
  );
  return (
    <>
      <Section title="Tile size and joint">
        <Choice
          label="Common sizes" value={preset ? `${preset.width} ${preset.height}` : 'own'}
          options={[...TILE_SIZES.map((each) => [`${each.width} ${each.height}`, `${each.name}, ${lengthText(each.width, unit)} × ${lengthText(each.height, unit)}`] as const), ...(preset ? [] : [['own', 'Your own size'] as const])]}
          onChange={(value) => {
            const next = TILE_SIZES.find((each) => `${each.width} ${each.height}` === value);
            if (next) set({ ...tiling, width: next.width, height: next.height });
          }}
        />
        <div className="flex gap-3">
          <LengthField label="Tile width" value={tiling.width} unit={unit} onCommit={(width) => set({ ...tiling, width })} />
          <LengthField label="Tile height" value={tiling.height} unit={unit} onCommit={(height) => set({ ...tiling, height })} />
        </div>
        <LengthField label="Joint width" value={tiling.joint.width} unit={unit} onCommit={(width) => set({ ...tiling, joint: { ...tiling.joint, width } })} />
        <ColourField label="Joint colour" value={tiling.joint.colour} onCommit={(colour) => set({ ...tiling, joint: { ...tiling.joint, colour } })} />
      </Section>
      <Section title="Layout">
        <Choice label="Pattern" value={tiling.pattern} options={PATTERNS} onChange={(pattern) => set({ ...tiling, pattern })} />
        <DegreesField value={tiling.rotation} onCommit={(rotation) => set({ ...tiling, rotation })} />
        <Choice
          label="Start from" value={origin.at}
          options={[['surface', on === 'floor' ? 'An edge or the middle of the room' : 'An edge or the middle of the wall'], ['point', 'An exact point'], ...(room ? [['wall', 'A chosen wall'] as const] : [])]}
          onChange={(at) => {
            const [wall] = room?.boundary ?? [];
            if (at === 'surface') set({ ...tiling, origin: { at, x: 'tile', y: 'tile' } });
            else if (at === 'point') set({ ...tiling, origin: { at, x: 0, y: 0 } });
            else if (wall) set({ ...tiling, origin: { at, wallId: wall } });
          }}
        />
        {origin.at === 'surface' && (
          <>
            <Choice label="Across" value={origin.x} options={[['left', 'Whole tile at the left'], ['right', 'Whole tile at the right'], ['tile', 'Tile in the middle'], ['joint', 'Joint in the middle']]} onChange={(x) => set({ ...tiling, origin: { ...origin, x } })} />
            <Choice label={on === 'floor' ? 'Up the plan' : 'Upwards'} value={origin.y} options={[['bottom', 'Whole tile at the bottom'], ['top', 'Whole tile at the top'], ['tile', 'Tile in the middle'], ['joint', 'Joint in the middle']]} onChange={(y) => set({ ...tiling, origin: { ...origin, y } })} />
          </>
        )}
        {origin.at === 'point' && (
          <>
            <div className="flex gap-3">
              <LengthField label="From the left" value={origin.x} unit={unit} onCommit={(x) => set({ ...tiling, origin: { ...origin, x } })} />
              <LengthField label="From the bottom" value={origin.y} unit={unit} onCommit={(y) => set({ ...tiling, origin: { ...origin, y } })} />
            </div>
            <p className="text-sm text-ink-soft">The lower left corner of the first tile.</p>
          </>
        )}
        {origin.at === 'wall' && room && (
          <Choice label="Wall" value={origin.wallId} options={room.boundary.map((id): [WallId, string] => [id, `Wall ${wallNumber(floor, id)}`])} onChange={(wallId) => set({ ...tiling, origin: { at: 'wall', wallId } })} />
        )}
      </Section>
      <TilesNeeded editor={editor} project={project} floor={floor} surfaces={surfaces} tiling={tiling} set={set}>
        <LengthField label="Mark cuts narrower than" value={tiling.sliverLimit} unit={unit} onCommit={(sliverLimit) => set({ ...tiling, sliverLimit })} />
        <div className="flex gap-3">
          {percent('Spare tiles (%)', tiling.sparePercent, 'sparePercent')}
          <CommitField
            label="Tiles in a box" value={tiling.boxSize === null ? '' : String(tiling.boxSize)} placeholder="Not set"
            onCommit={(text) => {
              if (text.trim() === '') return set({ ...tiling, boxSize: null });
              const number = Number(text);
              return Number.isInteger(number) && number >= 1 && number <= 10_000 ? set({ ...tiling, boxSize: number }) : 'Enter a whole number, such as 6.';
            }}
          />
        </div>
      </TilesNeeded>
    </>
  );
}

function TilesNeeded({ project, floor, surfaces, tiling, set, children }: PanelProps & { surfaces: Surface[]; tiling: Tiling; set: (tiling: Tiling) => string | null; children: React.ReactNode }) {
  const unit = project.settings.displayUnit;
  const layouts = surfaces.map((surface) => ({ surface, layout: layoutOf(floor, surface) }));
  if (layouts.some(({ layout }) => layout?.tooMany)) {
    return <Section title="Tiles needed"><p className="text-sm">These tiles are too small to lay out one by one on a surface this large. The colour is shown without joints.</p></Section>;
  }
  const counts = layouts.flatMap(({ surface, layout }) => (layout ? countTiles(surface, layout) ?? [] : []));
  const sum = (read: (count: (typeof counts)[number]) => number) => counts.reduce((total, count) => total + read(count), 0);
  const cuts = counts.flatMap((count) => count.smallest ?? []);
  const slivers = sum((count) => count.slivers);
  // Boxes are counted for everything together, as they would be bought.
  const withSpare = counts.length === 0 ? 0 : countTiles(surfaces[0] ?? emptySurface(tiling), { whole: sum((count) => count.whole), cut: sum((count) => count.cut), slivers, smallest: null });
  const [only] = surfaces;
  const better = slivers > 0 && surfaces.length === 1 && only && tiling.origin.at === 'surface' ? bestCentring(only) : null;
  return (
    <Section title="Tiles needed">
      <dl className="flex flex-col gap-2" data-testid="tile-count">
        <Fact label="Area" value={areaText(surfaces.reduce((total, surface) => total + surface.area, 0), unit)} />
        <Fact label="Whole tiles" value={String(sum((count) => count.whole))} />
        <Fact label="Cut tiles" value={String(sum((count) => count.cut))} />
        {cuts.length > 0 && <Fact label="Narrowest cut" value={lengthText(Math.min(...cuts), unit)} />}
        {withSpare !== 0 && withSpare && <Fact label={`Tiles with ${tiling.sparePercent}% spare`} value={String(withSpare.withSpare)} />}
        {withSpare !== 0 && withSpare?.boxes != null && <Fact label="Boxes" value={String(withSpare.boxes)} />}
      </dl>
      {slivers > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-danger">{slivers === 1 ? '1 cut piece is' : `${slivers} cut pieces are`} narrower than {lengthText(tiling.sliverLimit, unit)}.</p>
          {better && tiling.origin.at === 'surface' && (better.x !== tiling.origin.x || better.y !== tiling.origin.y) && (
            <Button onClick={() => { set({ ...tiling, origin: { at: 'surface', ...better } }); }}>Centre for fewer narrow cuts</Button>
          )}
        </div>
      )}
      {children}
      <p className="text-sm text-ink-soft">Worked out from your drawing, with one whole tile for every cut piece. Doors and windows are left out.</p>
    </Section>
  );
}
const emptySurface = (finish: Tiling): Surface => ({ key: '', on: 'floor', refs: [], finish, cells: [], area: 0, wall: null, level: 0, roomId: null });

const GROUPS: readonly { name: string; test: (material: Material) => boolean }[] = [
  { name: 'Wood', test: (material) => material.category === 'wood' },
  { name: 'Stone', test: (material) => material.category === 'stone' },
  { name: 'Ceramic', test: (material) => material.category === 'ceramic' },
  { name: 'Concrete', test: (material) => material.category === 'concrete' },
  { name: 'Fabric', test: (material) => material.category === 'fabric' },
];

function MaterialPicker({ editor, project, current, tiles, onPick }: { editor: Editor; project: Project; current: Material | undefined; tiles: boolean; onPick: (material: Material) => void }) {
  const [editing, setEditing] = useState(false);
  const known = new Set([...STARTERS, ...PAINTS].map((material) => material.id));
  const own = Object.values(project.materials).filter((material) => !known.has(material.id));
  const groups = [
    ...(own.length > 0 ? [{ name: 'Your own', list: own }] : []),
    ...GROUPS.filter((group) => !tiles || (group.name !== 'Fabric')).map((group) => ({ name: group.name, list: STARTERS.filter(group.test) })),
    ...(tiles ? [] : [{ name: 'Paint', list: PAINTS }]),
  ];
  const custom = (colour: string) => {
    onPick(tiles ? ceramic(colour) : paint(colour));
    return null;
  };
  return (
    <Section title={tiles ? 'Tile material' : 'Material'}>
      {current && (
        <div className="flex items-center gap-3">
          <Swatch material={current} large />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{current.name}</p>
            <p className="text-sm text-ink-soft">{current.look === 'photo' ? 'Your picture' : `${current.colour.toUpperCase()}, RGB ${rgbOf(current.colour).join(', ')}`}</p>
          </div>
          <Button className="px-2.5" onClick={() => { setEditing(true); }}>Edit</Button>
        </div>
      )}
      <ColourField label="Your own colour" value={current?.look === 'plain' ? current.colour : '#ffffff'} onCommit={custom} />
      {groups.map(({ name, list }) => (
        <div key={name}>
          <h4 className="mb-1.5 text-sm font-medium text-ink-soft">{name}</h4>
          <div className="grid grid-cols-6 gap-1.5">
            {list.map((material) => (
              <button
                key={material.id} type="button" aria-label={material.name} title={material.name} aria-pressed={material.id === current?.id} onClick={() => { onPick(material); }}
                className={`aspect-square cursor-pointer rounded border-2 p-0.5 ${material.id === current?.id ? 'border-accent' : 'border-transparent hover:border-control-line'}`}
              >
                <Swatch material={project.materials[material.id] ?? material} fill />
              </button>
            ))}
          </div>
        </div>
      ))}
      <AddPicture editor={editor} project={project} onAdded={onPick} />
      <p className="text-sm text-ink-soft">Colours on a screen are approximate. Check a real sample before you buy.</p>
      {editing && current && <MaterialDialog editor={editor} project={project} material={current} onCopy={onPick} onClose={() => { setEditing(false); }} />}
    </Section>
  );
}
