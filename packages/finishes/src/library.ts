import type { Finish, Material, MaterialId, Tiling } from '@house/model';

type Starter = Omit<Material, 'id' | 'assetId' | 'metalness' | 'repeat' | 'roughness'> & Partial<Pick<Material, 'roughness' | 'repeat'>>;
const make = (key: string, starter: Starter): Material => ({
  roughness: 0.85, repeat: { width: 1000, height: 1000 }, ...starter, id: `material_starter-${key}`, assetId: null, metalness: 0,
});

/**
 * Starter materials. The app draws every one of them itself, so none needs a licence.
 * Colours are approximate and are not matched to any manufacturer's product.
 */
export const STARTERS: readonly Material[] = [
  make('oak', { name: 'Oak', category: 'wood', look: 'wood', colour: '#c8a27a', roughness: 0.6, repeat: { width: 2000, height: 1000 } }),
  make('ash', { name: 'Pale ash', category: 'wood', look: 'wood', colour: '#dccbb0', roughness: 0.65, repeat: { width: 2000, height: 1000 } }),
  make('walnut', { name: 'Walnut', category: 'wood', look: 'wood', colour: '#6f4c35', roughness: 0.55, repeat: { width: 2000, height: 1000 } }),
  make('smoked', { name: 'Smoked oak', category: 'wood', look: 'wood', colour: '#4b3b30', roughness: 0.6, repeat: { width: 2000, height: 1000 } }),
  make('marble', { name: 'White marble', category: 'stone', look: 'marble', colour: '#eeedea', roughness: 0.25, repeat: { width: 1600, height: 1600 } }),
  make('black-marble', { name: 'Black marble', category: 'stone', look: 'marble', colour: '#26272a', roughness: 0.2, repeat: { width: 1600, height: 1600 } }),
  make('limestone', { name: 'Limestone', category: 'stone', look: 'stone', colour: '#d8cfbf', roughness: 0.7, repeat: { width: 1200, height: 1200 } }),
  make('slate', { name: 'Slate', category: 'stone', look: 'stone', colour: '#50565b', roughness: 0.75, repeat: { width: 1200, height: 1200 } }),
  make('terrazzo', { name: 'Terrazzo', category: 'stone', look: 'terrazzo', colour: '#e6e2da', roughness: 0.4, repeat: { width: 600, height: 600 } }),
  make('ceramic-white', { name: 'White ceramic', category: 'ceramic', look: 'plain', colour: '#f4f4f1', roughness: 0.18 }),
  make('ceramic-sage', { name: 'Sage ceramic', category: 'ceramic', look: 'plain', colour: '#9fb0a0', roughness: 0.2 }),
  make('ceramic-blue', { name: 'Deep blue ceramic', category: 'ceramic', look: 'plain', colour: '#2f4a66', roughness: 0.18 }),
  make('ceramic-black', { name: 'Black ceramic', category: 'ceramic', look: 'plain', colour: '#232527', roughness: 0.3 }),
  make('terracotta', { name: 'Terracotta', category: 'ceramic', look: 'stone', colour: '#b8694a', roughness: 0.85, repeat: { width: 900, height: 900 } }),
  make('concrete', { name: 'Concrete', category: 'concrete', look: 'concrete', colour: '#a9aaa8', roughness: 0.8, repeat: { width: 2400, height: 2400 } }),
  make('microcement', { name: 'Warm microcement', category: 'concrete', look: 'concrete', colour: '#c9bfb2', roughness: 0.7, repeat: { width: 2400, height: 2400 } }),
  make('wool', { name: 'Wool carpet', category: 'fabric', look: 'fabric', colour: '#b9b2a6', roughness: 1, repeat: { width: 300, height: 300 } }),
  make('charcoal-carpet', { name: 'Charcoal carpet', category: 'fabric', look: 'fabric', colour: '#4a4c50', roughness: 1, repeat: { width: 300, height: 300 } }),
];

const PAINT_NAMES: [string, string][] = [
  ['#ffffff', 'White'], ['#f3efe6', 'Soft white'], ['#e4ddd0', 'Oat'], ['#cfc6b8', 'Stone'], ['#b7b9b6', 'Mist grey'], ['#8b9094', 'Mid grey'],
  ['#4c5257', 'Charcoal'], ['#c9d3c8', 'Pale sage'], ['#7f8f7c', 'Olive green'], ['#3d5246', 'Forest green'], ['#c5d3dc', 'Pale blue'], ['#5f7f95', 'Slate blue'],
  ['#26394d', 'Navy'], ['#e8c9b8', 'Plaster pink'], ['#b8634a', 'Brick red'], ['#e2b65c', 'Ochre'],
];

/** A paint is known by its colour, so the same colour is never added twice. */
export function paint(colour: string): Material {
  const value = colour.toLowerCase();
  const name = PAINT_NAMES.find(([each]) => each === value)?.[1] ?? value.toUpperCase();
  return { id: `material_paint-${value.slice(1)}`, name, category: 'paint', look: 'plain', colour: value, assetId: null, repeat: { width: 1000, height: 1000 }, roughness: 0.92, metalness: 0 };
}
export const PAINTS: readonly Material[] = PAINT_NAMES.map(([colour]) => paint(colour));

/** Accepts #1560CC, 1560cc, #16c or 21, 96, 204. */
export function parseColour(text: string): string | null {
  const plain = text.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{6}$/.test(plain)) return `#${plain}`;
  if (/^[0-9a-f]{3}$/.test(plain)) return `#${plain.replace(/./g, '$&$&')}`;
  const parts = /^(?:rgb\()?\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*\)?$/.exec(plain)?.slice(1).map(Number);
  if (!parts || parts.some((part) => part > 255)) return null;
  return `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}
export const rgbOf = (colour: string): [number, number, number] => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)) as [number, number, number];

export const plainFinish = (materialId: MaterialId, rotation = 0): Finish => ({ kind: 'material', materialId, rotation });

/** Common tile sizes, in millimetres. */
export const TILE_SIZES: readonly { name: string; width: number; height: number }[] = [
  { name: 'Small square', width: 100, height: 100 }, { name: 'Metro', width: 200, height: 100 }, { name: 'Square', width: 300, height: 300 },
  { name: 'Rectangle', width: 600, height: 300 }, { name: 'Large square', width: 600, height: 600 }, { name: 'Large format', width: 1200, height: 600 },
  { name: 'Plank', width: 1200, height: 200 }, { name: 'Parquet block', width: 600, height: 120 },
];

export const newTiling = (materialId: MaterialId, on: 'floor' | 'wall'): Tiling => ({
  kind: 'tiles', materialId, ...(on === 'floor' ? { width: 600, height: 600 } : { width: 300, height: 300 }),
  joint: { width: on === 'floor' ? 3 : 2, colour: '#b9b9b4' }, pattern: 'grid', rotation: 0,
  origin: { at: 'surface', x: 'tile', y: on === 'floor' ? 'tile' : 'bottom' }, sliverLimit: on === 'floor' ? 200 : 100, sparePercent: 10, boxSize: null,
});

/** A glazed tile in any colour. */
export const ceramic = (colour: string): Material => ({ ...paint(colour), id: `material_ceramic-${colour.slice(1).toLowerCase()}`, name: `Ceramic ${colour.toUpperCase()}`, category: 'ceramic', roughness: 0.2 });
/** These are named after their colour, so the colour itself must not be edited. */
export const hasFixedColour = (id: MaterialId) => /^material_(paint|ceramic)-/.test(id);
