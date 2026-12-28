import type { AssetId, Project, ProjectId } from '@house/model';
import type { StoredAsset } from '@house/persistence';
import { useEffect } from 'react';
import type { Group } from 'three';
import { create } from 'zustand';
import { repository } from '../app/services.ts';

/** Imported models that are ready to be drawn, by their file. `null` could not be read. */
export const useModelScenes = create<{ scenes: Record<AssetId, Group | null> }>(() => ({ scenes: {} }));

/** Reads the model files that a project uses. A box stands in for a model until its file is ready. */
export function useModelFiles(projectId: ProjectId, project: Project, files: Map<AssetId, StoredAsset>) {
  const wanted = Object.values(project.models).map((model) => model.assetId).sort().join(' ');
  useEffect(() => {
    let cancelled = false;
    for (const id of wanted.split(' ').filter(Boolean) as AssetId[]) {
      if (useModelScenes.getState().scenes[id]) continue;
      const load = async () => {
        const asset = files.get(id) ?? (await repository.getAsset(projectId, id));
        if (!asset) throw new Error('The file is missing.');
        files.set(id, asset);
        const { readStoredModel } = await import('./readModel.ts');
        return readStoredModel(asset.bytes);
      };
      load().catch(() => null).then((scene) => {
        if (!cancelled) useModelScenes.setState(({ scenes }) => ({ scenes: { ...scenes, [id]: scene } }));
      }, () => undefined);
    }
    return () => { cancelled = true; };
  }, [projectId, wanted, files]);
}
