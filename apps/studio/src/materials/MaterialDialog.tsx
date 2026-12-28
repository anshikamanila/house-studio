import { hasFixedColour, parseColour } from '@house/finishes';
import { materialUsed, parseLength, UNIT_LABELS, formatLength, type Material, type Project } from '@house/model';
import { useContext, useState } from 'react';
import { describeError, repository, unique } from '../app/services.ts';
import { readImageFile } from '../plan2d/importImage.ts';
import type { Editor } from '../plan2d/editor.ts';
import { FilePicker } from '../ui/FilePicker.tsx';
import { Button, Dialog, DialogActions, ErrorText, inputClass } from '../ui/controls.tsx';
import { ImagesContext } from './images.ts';
import { Swatch } from './Swatch.tsx';

/** Changes a material everywhere it is used, or saves the changes as another material. */
export function MaterialDialog({ editor, project, material, onCopy, onClose }: { editor: Editor; project: Project; material: Material; onCopy: (material: Material) => void; onClose: () => void }) {
  const unit = project.settings.displayUnit;
  const [name, setName] = useState(material.name);
  const [colour, setColour] = useState(material.colour.toUpperCase());
  const [width, setWidth] = useState(formatLength(material.repeat.width, unit));
  const [height, setHeight] = useState(formatLength(material.repeat.height, unit));
  const [shine, setShine] = useState(Math.round((1 - material.roughness) * 100));
  const [error, setError] = useState<string | null>(null);
  const fixed = hasFixedColour(material.id);
  const patterned = material.look !== 'plain';

  const read = (): Material | null => {
    const tone = parseColour(colour);
    const [w, h] = [parseLength(width, unit), parseLength(height, unit)];
    if (!tone) setError('Enter a colour, such as #B8694A or 184, 105, 74.');
    else if (w === null || h === null || w <= 0 || h <= 0) setError('Enter the real size of the pattern, such as 600 mm.');
    else return { ...material, name, colour: tone, repeat: { width: w, height: h }, roughness: Math.round(100 - shine) / 100 };
    return null;
  };
  const save = () => {
    const next = read();
    const problem = next && editor.runFromField({ type: 'material.set', material: next });
    if (problem) setError(problem);
    else if (next) onClose();
  };
  const field = (label: string, value: string, change: (text: string) => void) => (
    <label className="block min-w-0 flex-1 text-sm font-medium text-ink-soft">
      <span className="mb-1.5 block">{label}</span>
      <input autoComplete="off" className={inputClass} value={value} onChange={(event) => { change(event.target.value); }} />
    </label>
  );
  return (
    <Dialog title="Edit material" onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); save(); }}>
        <div className="flex items-end gap-3"><Swatch material={{ ...material, colour: parseColour(colour) ?? material.colour }} large />{field('Name', name, setName)}</div>
        {!fixed && material.look !== 'photo' && field('Colour, as HEX or RGB', colour, setColour)}
        {fixed && <p className="text-sm text-ink-soft">To change this colour, choose another one in the panel.</p>}
        {patterned && (
          <div className="flex gap-3">
            {field(`Pattern width (${UNIT_LABELS[unit]})`, width, setWidth)}
            {field(`Pattern height (${UNIT_LABELS[unit]})`, height, setHeight)}
          </div>
        )}
        {patterned && <p className="-mt-2 text-sm text-ink-soft">The real size that the pattern covers before it repeats.</p>}
        <label className="block text-sm font-medium text-ink-soft">Shine {shine}%
          <input type="range" min={0} max={100} className="mt-1.5 block w-full accent-action" value={shine} onChange={(event) => { setShine(Number(event.target.value)); }} />
        </label>
        {error && <ErrorText>{error}</ErrorText>}
        <DialogActions>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          {!fixed && (
            <Button
              onClick={() => {
                const next = read();
                if (!next) return;
                onCopy({ ...next, id: `material_${unique()}`, name: next.name === material.name ? `${next.name.slice(0, 90)} 2` : next.name });
                onClose();
              }}
            >
              Save as new
            </Button>
          )}
          <Button variant="primary" type="submit">Save everywhere</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** Turns a photo, such as a picture of a tile, into a material. */
export function AddPicture({ editor, project, onAdded }: { editor: Editor; project: Project; onAdded: (material: Material) => void }) {
  const images = useContext(ImagesContext);
  const unused = Object.values(project.materials).filter((material) => material.look === 'photo' && !materialUsed(project, material.id));
  const add = async (file: File) => {
    try {
      const result = await readImageFile(file);
      if (!result.ok) {
        editor.showNotice(result.message);
        return;
      }
      const { meta, asset } = result;
      await repository.putAsset(project.id, asset);
      images.set(asset.id, asset);
      const material: Material = {
        id: `material_${unique()}`, name: file.name.replace(/\.[^.]+$/, '').slice(0, 90) || 'Picture', category: 'photo', look: 'photo', colour: await averageColour(asset.bytes, asset.mimeType), assetId: asset.id,
        repeat: { width: 600, height: Math.max(1, Math.round((600 * meta.pixelHeight) / meta.pixelWidth)) }, roughness: 0.6, metalness: 0,
      };
      if (!editor.run({ type: 'material.set', material, asset: meta })) onAdded(material);
    } catch (error) {
      editor.showNotice(`The picture could not be stored (${describeError(error)}).`);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <FilePicker label="Add a picture of a material" onPick={add} />
      <p className="text-sm text-ink-soft">The picture stays in this project on your computer. Set the real size it covers with Edit.</p>
      {unused.map((material) => <Button key={material.id} variant="danger" onClick={() => { editor.run({ type: 'material.remove', materialId: material.id }); }}>Remove {material.name}</Button>)}
    </div>
  );
}

/** Stands in for the picture where there is no room to show it. */
async function averageColour(bytes: ArrayBuffer, type: string): Promise<string> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type }), { resizeWidth: 1, resizeHeight: 1, resizeQuality: 'high' });
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d');
  ctx?.drawImage(bitmap, 0, 0);
  bitmap.close();
  const [r = 176, g = 176, b = 176] = ctx?.getImageData(0, 0, 1, 1).data ?? [];
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}
