import { useId, useState } from 'react';
import { Button } from '../ui/controls.tsx';
import { FilePicker } from '../ui/FilePicker.tsx';
import { LengthField, type PanelProps } from './fields.tsx';

export function ImagePanel({ editor, project, floor, missing, onImport }: PanelProps & { missing: boolean; onImport: (file: File) => Promise<void> }) {
  const image = floor.underlay;
  const meta = image && project.assets[image.assetId];
  const [opacity, setOpacity] = useState<number | null>(null);
  const opacityId = useId();
  if (!image || !meta) {
    return (
      <>
        <p className="text-sm text-ink-soft">Import a floor plan to trace over. PNG, JPEG or WebP, up to 25 MB.</p>
        <FilePicker label="Import plan image" onPick={onImport} />
      </>
    );
  }
  const unit = project.settings.displayUnit;
  const update = (change: { opacity?: number; visible?: boolean; locked?: boolean; origin?: { x: number; y: number } }) =>
    editor.runFromField({ type: 'image.update', floorId: floor.id, ...change });
  const applyOpacity = () => {
    if (opacity !== null) update({ opacity });
    setOpacity(null);
  };
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="font-medium break-words">{meta.fileName}</p>
        {missing && <p role="alert" className="text-sm text-danger">The image data is missing from this browser. Remove the image and import it again.</p>}
        <p className={image.calibrated ? 'text-sm text-ink-soft' : 'text-sm font-medium text-danger'}>
          {image.calibrated ? `To scale: 1 pixel is ${Number(image.mmPerPixel.toFixed(3))} mm` : 'Not to scale'}
        </p>
      </div>
      <Button variant={image.calibrated ? 'outline' : 'primary'} onClick={() => { editor.setTool('calibrate'); }}>{image.calibrated ? 'Set scale again' : 'Set scale'}</Button>
      <div>
        <label htmlFor={opacityId} className="mb-1.5 block text-sm font-medium text-ink-soft">Opacity</label>
        <input
          id={opacityId} type="range" min={0.1} max={1} step={0.05} className="w-full accent-action" value={opacity ?? image.opacity}
          onChange={(event) => { setOpacity(Number(event.target.value)); }}
          onPointerUp={applyOpacity} onKeyUp={applyOpacity} onBlur={applyOpacity}
        />
      </div>
      <div className="flex gap-5">
        {([['visible', 'Show image'], ['locked', 'Lock position']] as const).map(([key, label]) => (
          <label key={key} className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-action" checked={image[key]} onChange={(event) => { update({ [key]: event.target.checked }); }} />
            {label}
          </label>
        ))}
      </div>
      {!image.locked && (
        <div className="grid grid-cols-2 gap-3">
          <LengthField label="Left" value={image.origin.x} unit={unit} onCommit={(x) => update({ origin: { x, y: image.origin.y } })} />
          <LengthField label="Top" value={image.origin.y} unit={unit} onCommit={(y) => update({ origin: { x: image.origin.x, y } })} />
        </div>
      )}
      <Button variant="danger" onClick={() => { editor.run({ type: 'image.remove', floorId: floor.id }); }}>Remove image</Button>
    </div>
  );
}
