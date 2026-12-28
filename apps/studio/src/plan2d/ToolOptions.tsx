import type { DisplayUnit, WallBuild } from '@house/model';
import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import { Check, Segments } from '../ui/controls.tsx';
import { LengthField } from '../inspector/fields.tsx';
import { isDrawn, type Editor } from './editor.ts';
import { DOOR_NAMES, type AreaWay, type ToolOptions as Options } from './newItems.ts';
import type { DoorType } from '@house/geometry';

const DOORS = Object.entries(DOOR_NAMES) as [DoorType, string][];
const SHAPES: readonly (readonly [Options['cutout']['shape'], string])[] = [['rectangle', 'Rectangle'], ['arch', 'Arch'], ['ellipse', 'Ellipse']];
export const CONSTRUCTIONS: readonly (readonly [WallBuild['construction'], string])[] = [['solid', 'Solid'], ['timber', 'Timber'], ['metal', 'Metal'], ['glass', 'Glass']];
const WAYS: readonly (readonly [AreaWay, string])[] = [['rectangle', 'Rectangle'], ['corners', 'Corner by corner'], ['room', 'Whole room']];

/** Choices for what the current tool is about to place. */
export function ToolOptions({ editor, unit }: { editor: Editor; unit: DisplayUnit }) {
  const tool = useStore(editor.store, (state) => state.tool);
  const options = useStore(editor.store, (state) => state.options);
  const mode = useStore(editor.store, (state) => state.mode);
  const drawing = useStore(editor.store, (state) => isDrawn(state.draft));
  const content = drawing ? null : contentFor();
  if (!content) return null;
  const place = { plan: 'top-3 left-1/2 max-w-[calc(100%-1.5rem)]', split: 'top-3 left-1/4 max-w-[calc(50%-1.5rem)]', '3d': 'top-[calc(var(--view-options,44px)+12px)] left-1/2 max-w-[calc(100%-1.5rem)]', wall: 'top-[calc(var(--view-options,44px)+12px)] left-1/2 max-w-[calc(100%-1.5rem)]' }[mode];
  return (
    <div role="group" aria-label="Tool options" className={`absolute ${place} flex w-max -translate-x-1/2 flex-wrap items-end justify-center gap-2 rounded-md border border-control-line bg-sheet p-1.5`}>
      {content}
    </div>
  );

  function contentFor(): ReactNode {
    const { cutout, partition } = options;
    switch (tool) {
      case 'door': return <Segments label="Door type" value={options.door} options={DOORS} onChange={(door) => { editor.setOptions({ door }); }} />;
      case 'cutout': return (
        <>
          <Segments label="Shape" value={cutout.shape} options={SHAPES} onChange={(shape) => { editor.setOptions({ cutout: { ...cutout, shape } }); }} />
          <Segments label="Depth" value={cutout.niche ? 'niche' : 'through'} options={[['through', 'Right through'], ['niche', 'Niche']]} onChange={(value) => { editor.setOptions({ cutout: { ...cutout, niche: value === 'niche' } }); }} />
        </>
      );
      case 'partition': {
        const set = (change: Partial<typeof partition>) => {
          editor.setOptions({ partition: { ...partition, ...change } });
          return null;
        };
        const size = (key: 'height' | 'thickness') => (value: number) => (value > 0 ? set({ [key]: value }) : 'Enter a length greater than 0.');
        return (
          <>
            <Segments label="Construction" value={partition.construction} options={CONSTRUCTIONS} onChange={(construction) => { set({ construction }); }} />
            <div className="w-32"><LengthField label="Height" value={partition.height} unit={unit} onCommit={size('height')} /></div>
            <div className="w-32"><LengthField label="Thickness" value={partition.thickness} unit={unit} onCommit={size('thickness')} /></div>
            <Check label="Separates rooms" checked={partition.dividesRooms} onChange={(dividesRooms) => { set({ dividesRooms }); }} />
          </>
        );
      }
      case 'platform':
      case 'ceiling': return <Segments label="Area" value={options[tool]} options={WAYS} onChange={(way) => { editor.setOptions({ [tool]: way }); }} />;
      default: return null;
    }
  }
}
