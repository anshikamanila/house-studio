import type { AssetId, ProjectId } from '@house/model';
import type { StoredAsset } from '@house/persistence';
import { useEffect, useState } from 'react';
import { repository } from '../app/services.ts';

type Loaded = { id: AssetId; bitmap: ImageBitmap | null };

/** Loads a stored image for drawing. `missing` is true if its data cannot be found or read. */
export function useImage(projectId: ProjectId, id: AssetId | undefined, images: Map<AssetId, StoredAsset>) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const load = async () => {
      const asset = images.get(id) ?? (await repository.getAsset(projectId, id));
      if (!asset) return null;
      images.set(id, asset);
      return createImageBitmap(new Blob([asset.bytes], { type: asset.mimeType }));
    };
    load().catch(() => null).then((bitmap) => {
      if (cancelled) bitmap?.close();
      else setLoaded({ id, bitmap });
    }, () => undefined);
    return () => { cancelled = true; };
  }, [projectId, id, images]);
  const current = loaded && loaded.id === id ? loaded : null;
  return { bitmap: current?.bitmap ?? null, missing: current !== null && current.bitmap === null };
}
