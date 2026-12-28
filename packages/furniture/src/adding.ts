import {
  assetSchema, canCarry, itemSpecSchema, materialSchema, modelSchema, nameProblem,
  type AssetMeta, type FloorId, type Fragment, type Item, type ItemModel, type Material, type NewElement, type Place, type Project, type SingleCommand,
} from '@house/model';
import { CATEGORIES, definitionOf, type Definition } from './catalogue.ts';

/** Something that a person made or imported and kept, with everything it needs in another project. */
export interface OwnDefinition extends Definition {
  materials: Material[];
  model: ItemModel | null;
  /** The pictures and the model file that it uses. */
  assets: AssetMeta[];
  /** A small picture, as a data URL. Items that are drawn from their parts do not need one. */
  picture: string | null;
}
export const isOwn = (definition: Definition): definition is OwnDefinition => 'materials' in definition;

/** The element that a definition becomes at a place. */
export const elementFrom = ({ size, spec, rests, finishes }: Definition, place: Place): Extract<NewElement, { kind: 'item' }> => ({ kind: 'item', place, size, spec, rests, finishes: finishes ?? {} });

/** The commands that add an item with everything that belongs to it, as one step. */
export function planAdding(project: Project, floorId: FloorId, definition: Definition, place: Place, size: Item['size'] = definition.size): SingleCommand[] {
  const commands: SingleCommand[] = [];
  if (isOwn(definition)) {
    for (const material of definition.materials) {
      const asset = definition.assets.find((each) => each.id === material.assetId);
      if (!project.materials[material.id]) commands.push({ type: 'material.set', material, ...(asset ? { asset } : {}) });
    }
    const { model } = definition;
    const asset = model && definition.assets.find((each) => each.id === model.assetId);
    if (model && asset && !project.models[model.id]) commands.push({ type: 'model.set', model, asset });
  }
  const element = { ...elementFrom(definition, place), size };
  const extra = (definition.with ?? []).flatMap(({ id, x, y }) => {
    const found = definitionOf(id);
    return found ? [{ definition: found, x, y }] : [];
  });
  if (extra.length === 0) return [...commands, { type: 'element.add', floorId, element, name: definition.name }];
  // Each thing goes on the last one below it that can carry it: a pillow on the mattress, and the mattress on the bed.
  const placed: { item: Item; x: number; y: number }[] = [{ item: { ...element, id: 'element_0', name: definition.name, locked: false }, x: 0, y: 0 }];
  for (const { definition: own, x, y } of extra) {
    const host = placed.findLast((each) => canCarry(each.item) && Math.abs(x - each.x) < each.item.size.width / 2 && Math.abs(y - each.y) < each.item.size.depth / 2);
    if (!host) continue;
    const on: Place = { on: 'item', hostId: host.item.id, x: x - host.x, y: y - host.y, height: 0, rotation: 0 };
    placed.push({ item: { ...elementFrom(own, on), id: `element_${placed.length}`, name: own.name, locked: false }, x, y });
  }
  const fragment: Fragment = { walls: [], openings: [], rooms: [], groups: [], elements: placed.map(({ item }) => item) };
  return [...commands, { type: 'fragment.add', floorId, fragment, by: { x: 0, y: 0 } }];
}

/** Something to keep, taken from an item of a project. */
export function definitionFrom(project: Project, item: Item, own: Pick<Definition, 'id' | 'name' | 'category' | 'mount' | 'at'>, picture: string | null = null): OwnDefinition {
  const materials = [...new Set(Object.values(item.finishes))].flatMap((id) => project.materials[id] ?? []);
  const model = item.spec.form === 'model' ? project.models[item.spec.modelId] ?? null : null;
  const assets = [...materials.flatMap((material) => material.assetId ?? []), ...(model ? [model.assetId] : [])].flatMap((id) => project.assets[id] ?? []);
  return { ...own, words: '', size: item.size, spec: item.spec, rests: item.rests, finishes: item.finishes, materials, model, assets, picture };
}

const MOUNTS = ['floor', 'wall', 'ceiling', 'beam', 'platform', 'inset'] as const;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const lists = <T>(value: unknown, read: (each: unknown) => T | null): T[] | null => {
  if (!Array.isArray(value)) return null;
  const all = value.map(read);
  return all.some((each) => each === null) ? null : (all as T[]);
};

/** Reads what was stored. Null if it is damaged. */
export function readDefinition(value: unknown): OwnDefinition | null {
  if (!isRecord(value)) return null;
  const { id, name, category, words, mount, at, size, spec, rests, finishes, materials, model, assets, picture } = value;
  const read = itemSpecSchema.safeParse(spec);
  const [ownMaterials, ownAssets] = [
    lists(materials, (each) => materialSchema.safeParse(each).data ?? null), lists(assets, (each) => assetSchema.safeParse(each).data ?? null),
  ];
  const ownModel = model === null ? null : modelSchema.safeParse(model).data;
  const [kind, way] = [CATEGORIES.find((each) => each === category), MOUNTS.find((each) => each === mount)];
  const length = (key: string) => (isRecord(size) && typeof size[key] === 'number' && Number.isFinite(size[key]) && size[key] > 0 ? size[key] : null);
  const [width, depth, height] = [length('width'), length('depth'), length('height')];
  if (typeof id !== 'string' || typeof name !== 'string' || nameProblem(name) || !kind || !way || typeof at !== 'number' || !read.success || width === null || depth === null || height === null) return null;
  if (!ownMaterials || !ownAssets || ownModel === undefined || (read.data.form === 'model' && ownModel?.id !== read.data.modelId)) return null;
  const known = new Set<string>(ownMaterials.map((material) => material.id));
  const used = isRecord(finishes) ? Object.entries(finishes).filter(([, material]) => typeof material === 'string' && known.has(material)) : [];
  return {
    id, name, category: kind, words: typeof words === 'string' ? words : '', mount: way, at, size: { width, depth, height }, spec: read.data, rests: rests === true,
    finishes: Object.fromEntries(used) as Record<string, Material['id']>, materials: ownMaterials, model: ownModel, assets: ownAssets, picture: typeof picture === 'string' && picture.startsWith('data:image/') ? picture : null,
  };
}
