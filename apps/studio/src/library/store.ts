import { definitionFrom, isOwn, readDefinition, type Definition, type OwnDefinition } from '@house/furniture';
import { placingOf } from '@house/interaction';
import type { AssetId, Floor, Item, Project, ProjectId } from '@house/model';
import type { StoredAsset } from '@house/persistence';
import { create } from 'zustand';
import { describeError, library, repository, unique } from '../app/services.ts';
import { useModelScenes } from '../models/scenes.ts';
import type { Editor } from '../plan2d/editor.ts';

interface Own { definition: OwnDefinition; files: StoredAsset[] }
/** What the user made or imported, for use in every project. */
export const useLibrary = create<{ own: Own[]; damaged: number; problem: string | null }>(() => ({ own: [], damaged: 0, problem: null }));

export async function loadLibrary() {
  try {
    const entries = await library.list();
    const own = entries.flatMap(({ document, assets }): Own[] => {
      const definition = readDefinition(document);
      return definition && definition.assets.every((asset) => assets.some((each) => each.id === asset.id)) ? [{ definition, files: assets }] : [];
    });
    useLibrary.setState({ own, damaged: entries.length - own.length, problem: null });
  } catch (error) {
    useLibrary.setState({ problem: `Your own items could not be read (${describeError(error)}).` });
  }
}

/** Keeps something for every project. Rejects if the browser cannot store it. */
export async function keep(definition: OwnDefinition, files: StoredAsset[]) {
  await library.put({ id: definition.id, savedAt: new Date().toISOString(), document: definition, assets: files });
  useLibrary.setState(({ own }) => ({ own: [{ definition, files }, ...own.filter((each) => each.definition.id !== definition.id)] }));
}

export async function forget(id: string) {
  await library.remove(id);
  useLibrary.setState(({ own }) => ({ own: own.filter((each) => each.definition.id !== id) }));
}

/** Gives a project the files that something needs, and holds it ready to be placed. */
export function takeUp(editor: Editor, projectId: ProjectId, files: Map<AssetId, StoredAsset>, definition: Definition, dropping = false) {
  if (isOwn(definition)) {
    const needed = useLibrary.getState().own.find((each) => each.definition.id === definition.id)?.files ?? [];
    void giveFiles(projectId, files, needed).catch((error: unknown) => { editor.showNotice(`The files of ${definition.name} could not be stored (${describeError(error)}).`); });
  }
  editor.hold(definition, dropping);
}
export async function giveFiles(projectId: ProjectId, files: Map<AssetId, StoredAsset>, needed: readonly StoredAsset[]) {
  const missing = needed.filter((file) => !files.has(file.id));
  for (const file of missing) files.set(file.id, file); // before anything is awaited, so that it can be drawn at once
  await Promise.all(needed.map((file) => repository.putAsset(projectId, file)));
}

/** Keeps an item as it is now, with its finishes. */
export async function keepItem(project: Project, floor: Floor, item: Item, name: string, category: Definition['category'], files: Map<AssetId, StoredAsset>) {
  const { mount, at } = placingOf(floor, item);
  let picture: string | null = null;
  if (item.spec.form === 'model') {
    const asset = project.models[item.spec.modelId]?.assetId;
    const scene = asset && useModelScenes.getState().scenes[asset];
    if (scene) picture = (await import('../models/readModel.ts')).pictureOfModel(scene.clone(true));
  }
  const definition = definitionFrom(project, item, { id: `own_${unique()}`, name, category, mount, at }, picture);
  const found = await Promise.all(definition.assets.map(async ({ id }) => files.get(id) ?? (await repository.getAsset(project.id, id))));
  if (found.some((file) => !file)) throw new Error('a file that it uses is missing');
  await keep(definition, found.filter((file): file is StoredAsset => Boolean(file)));
}
