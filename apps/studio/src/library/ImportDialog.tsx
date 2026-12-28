import type { OwnDefinition } from '@house/furniture';
import { lengthText, nameProblem, type DisplayUnit } from '@house/model';
import { useMemo, useState } from 'react';
import { describeError, unique } from '../app/services.ts';
import type { ModelUnit, RawModel, Setting } from '../models/readModel.ts';
import { Button, Check, Dialog, DialogActions, ErrorText, Segments } from '../ui/controls.tsx';
import { FilePicker } from '../ui/FilePicker.tsx';
import { Choice, TextField } from '../inspector/fields.tsx';
import { keep } from './store.ts';

type Reader = typeof import('../models/readModel.ts');
const UNITS: readonly (readonly [ModelUnit, string])[] = [['mm', 'Millimetres'], ['cm', 'Centimetres'], ['m', 'Metres'], ['in', 'Inches']];
const MOUNTS = [['floor', 'The floor or furniture'], ['wall', 'A wall'], ['ceiling', 'The ceiling']] as const;

/** Brings in a model file, sets it upright at its real size, and keeps it for every project. */
export function ImportDialog({ unit, onClose, onReady }: { unit: DisplayUnit; onClose: () => void; onReady: (definition: OwnDefinition) => void }) {
  const [loaded, setLoaded] = useState<{ reader: Reader; raw: RawModel } | null>(null);
  const [setting, setSetting] = useState<Setting>({ unit: 'm', up: 'y', turns: 0 });
  const [name, setName] = useState('');
  const [mount, setMount] = useState<(typeof MOUNTS)[number][0]>('floor');
  const [rests, setRests] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const size = useMemo(() => loaded?.reader.sizeOf(loaded.raw, setting), [loaded, setting]);
  const picture = useMemo(() => loaded?.reader.previewOf(loaded.raw, setting), [loaded, setting]);
  const read = async (files: File[]) => {
    setBusy(true);
    setError(null);
    try {
      const reader = await import('../models/readModel.ts');
      const result = await reader.readModelFiles(files);
      if (result.ok) {
        const first: Setting = { unit: result.model.unit, up: 'y', turns: 0 };
        setLoaded({ reader, raw: result.model });
        setSetting(first);
        setName(result.model.name);
        setRests(reader.sizeOf(result.model, first).width < 500);
      } else setError(result.message);
    } catch (reason) {
      setError(`The model could not be read (${describeError(reason)}).`);
    }
    setBusy(false);
  };
  const add = async () => {
    if (!loaded || !size) return;
    const problem = nameProblem(name);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    try {
      const result = await loaded.reader.finishModel(loaded.raw, setting, name.trim());
      if (!result.ok) {
        setError(result.message);
        setBusy(false);
        return;
      }
      const { model, meta, asset, picture: small } = result;
      const definition: OwnDefinition = {
        id: `own_${unique()}`, name: name.trim(), category: 'Imported', words: 'model', mount, at: mount === 'wall' ? 1000 : 0, size: model.size, spec: { form: 'model', modelId: model.id }, rests: mount === 'floor' && rests,
        finishes: {}, materials: [], model, assets: [meta], picture: small,
      };
      await keep(definition, [asset]);
      onReady(definition);
      onClose();
    } catch (reason) {
      setError(`The model could not be stored (${describeError(reason)}).`);
      setBusy(false);
    }
  };
  return (
    <Dialog title="Import a 3D model" wide={loaded !== null} onClose={onClose}>
      {!loaded && (
        <>
          <p className="mb-4">Choose a GLB, glTF or OBJ file. If the model has separate files for its data, materials or pictures, choose them together with it.</p>
          <FilePicker label={busy ? 'Reading…' : 'Choose files'} accept=".glb,.gltf,.bin,.obj,.mtl,.png,.jpg,.jpeg,.webp" multiple onPick={(_, all) => read(all)} />
          <p className="mt-3 text-sm text-ink-soft">The files stay on your computer.</p>
        </>
      )}
      {loaded && size && (
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <div className="grid h-56 place-items-center rounded border border-rule bg-paper">{picture ? <img src={picture} alt="How the model will stand, from the front" className="max-h-52 max-w-full" /> : <p className="p-4 text-sm">No preview, because this browser cannot show 3D.</p>}</div>
            <p className="mt-3"><span className="font-semibold">{lengthText(size.width, unit)}</span> wide, <span className="font-semibold">{lengthText(size.depth, unit)}</span> deep and <span className="font-semibold">{lengthText(size.height, unit)}</span> high</p>
            <p className="mt-1 text-sm text-ink-soft">{loaded.raw.triangles.toLocaleString()} triangles{loaded.raw.triangles > loaded.reader.MANY_TRIANGLES ? '. This is a lot, and may make the 3D view slow.' : ''}</p>
            {loaded.raw.missing.length > 0 && <p className="mt-2 text-sm">These pictures were not chosen, so those parts stay plain: {loaded.raw.missing.join(', ')}.</p>}
          </div>
          <div className="flex flex-col gap-4">
            <div className="flex"><TextField label="Name" value={name} onChange={setName} /></div>
            <div>
              <Choice label="Unit of the file" value={setting.unit} options={UNITS} onChange={(next) => { setSetting({ ...setting, unit: next }); }} />
              <p className="mt-1.5 text-sm text-ink-soft">{loaded.raw.known ? 'This kind of file is meant to be in metres. Change it if the size is wrong.' : 'The file does not say, so this is a guess. Check the size.'}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Segments label="Which way is up" value={setting.up} options={[['y', 'Upright'], ['z', 'Lay down']]} onChange={(up) => { setSetting({ ...setting, up }); }} />
              <Button onClick={() => { setSetting({ ...setting, turns: (setting.turns + 1) % 4 }); }}>Turn 90°</Button>
            </div>
            <Choice label="Goes on" value={mount} options={MOUNTS} onChange={setMount} />
            {mount === 'floor' && <Check label="Can stand on tables and cabinets" checked={rests} onChange={setRests} />}
          </div>
        </div>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      <DialogActions>
        <Button variant="quiet" onClick={onClose}>Cancel</Button>
        {loaded && <Button variant="primary" disabled={busy} onClick={() => void add()}>{busy ? 'Adding…' : 'Add to my items'}</Button>}
      </DialogActions>
    </Dialog>
  );
}
