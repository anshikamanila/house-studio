import { rgbOf } from '@house/finishes';
import type { AssetId, Material, Project, ProjectId } from '@house/model';
import type { StoredAsset } from '@house/persistence';
import { useEffect } from 'react';
import { create } from 'zustand';
import { repository } from '../app/services.ts';

const SIZE = 512;
/** Imported pictures, once loaded. */
export const usePhotos = create<{ canvases: Partial<Record<AssetId, HTMLCanvasElement>> }>(() => ({ canvases: {} }));

/** Loads the pictures that a project's materials use. */
export function useMaterialPhotos(projectId: ProjectId, project: Project, images: Map<AssetId, StoredAsset>) {
  const wanted = Object.values(project.materials).flatMap((material) => material.assetId ?? []).sort().join(' ');
  useEffect(() => {
    let cancelled = false;
    for (const id of wanted.split(' ').filter(Boolean) as AssetId[]) {
      if (usePhotos.getState().canvases[id]) continue;
      const load = async () => {
        const asset = images.get(id) ?? (await repository.getAsset(projectId, id));
        if (!asset) return;
        images.set(id, asset);
        const bitmap = await createImageBitmap(new Blob([asset.bytes], { type: asset.mimeType }));
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        if (!cancelled) usePhotos.setState(({ canvases }) => ({ canvases: { ...canvases, [id]: canvas } }));
      };
      load().catch(() => undefined); // the plain colour stands in for a picture that cannot be read
    }
    return () => { cancelled = true; };
  }, [projectId, wanted, images]);
}

const drawn = new Map<string, HTMLCanvasElement>();

/** One repeat of a material's look, or null if it is a plain colour. Boards are added when wood is not cut into tiles. */
export function textureOf(material: Material, boards: boolean): HTMLCanvasElement | null {
  if (material.look === 'plain') return null;
  if (material.look === 'photo') return (material.assetId && usePhotos.getState().canvases[material.assetId]) ?? null;
  const withBoards = boards && material.look === 'wood';
  const key = `${material.look} ${material.colour} ${withBoards}`;
  let canvas = drawn.get(key);
  if (!canvas) drawn.set(key, (canvas = draw(material.look, material.colour, withBoards)));
  return canvas;
}

/** Smooth noise that repeats after `period` cells, so that edges meet. */
function noise(period: number, seed: number) {
  const values = Array.from({ length: period * period }, (_, index) => {
    const value = Math.sin((index + 1) * 12.9898 + seed * 78.233) * 43758.5453;
    return value - Math.floor(value);
  });
  const at = (x: number, y: number) => values[(((y % period) + period) % period) * period + (((x % period) + period) % period)] ?? 0;
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (u: number, v: number) => {
    const [x, y] = [u * period, v * period];
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [ease(x - i), ease(y - j)];
    return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
  };
}

function draw(look: Material['look'], colour: string, boards: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const image = ctx.createImageData(SIZE, SIZE);
  const base = rgbOf(colour);
  const dark = (base[0] + base[1] + base[2]) / 3 < 90;
  const [broad, medium, fine, grain, warp] = [noise(4, 1), noise(16, 2), noise(128, 3), noise(64, 4), noise(6, 5)];
  /** The change in brightness at a point, from about -1 to 1. */
  const tone = (u: number, v: number): number => {
    switch (look) {
      case 'wood': {
        // Long fibres along the board, bent slightly by the slow noise.
        const bend = (warp(u, v) - 0.5) * 0.06;
        const fibre = noiseAcross(v + bend);
        return (fibre - 0.5) * 0.42 + (fine(u / 1, v) - 0.5) * 0.05 + (broad(u, v) - 0.5) * 0.16;
      }
      case 'marble': {
        const vein = Math.abs(Math.sin((u * 2 + v + (broad(u, v) - 0.5) * 1.6 + (medium(u, v) - 0.5) * 0.45) * Math.PI));
        const line = Math.max(0, 1 - vein * 9);
        return (dark ? 1 : -1) * line * (0.18 + 0.4 * broad(v, u)) + (broad(u, v) - 0.5) * 0.08;
      }
      case 'stone': return (broad(u, v) - 0.5) * 0.05 + (medium(u, v) - 0.5) * 0.06 + (fine(u, v) - 0.5) * 0.08;
      case 'concrete': return (broad(u, v) - 0.5) * 0.09 + (medium(u, v) - 0.5) * 0.06 + (fine(u, v) - 0.5) * 0.05;
      case 'fabric': return (Math.sin(u * Math.PI * 128) * Math.sin(v * Math.PI * 128)) * 0.1 + (fine(u, v) - 0.5) * 0.22;
      default: return (fine(u, v) - 0.5) * 0.04;
    }
  };
  const rows = Array.from({ length: SIZE }, (_, y) => {
    const v = y / SIZE;
    return grain(0.3, v) * 0.6 + fine(0.7, v) * 0.4;
  });
  function noiseAcross(v: number): number {
    const y = (((v % 1) + 1) % 1) * SIZE;
    const i = Math.floor(y);
    const t = y - i;
    return (rows[i] ?? 0) * (1 - t) + (rows[(i + 1) % SIZE] ?? 0) * t;
  }
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const factor = 1 + tone(x / SIZE, y / SIZE);
      const at = (y * SIZE + x) * 4;
      // Dark stone needs an added light vein: multiplying near-black would not show.
      const added = look === 'marble' && dark ? Math.max(0, factor - 1) * 260 : 0;
      for (let k = 0; k < 3; k += 1) image.data[at + k] = Math.max(0, Math.min(255, (base[k] ?? 0) * factor + added));
      image.data[at + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  if (look === 'terrazzo') chips(ctx, base);
  if (boards) boardLines(ctx);
  return canvas;
}

function chips(ctx: CanvasRenderingContext2D, base: [number, number, number]) {
  let seed = 7;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const tones = ['#8f8a82', '#b9a48c', '#6f7478', '#c98f73', '#ffffff', `rgb(${base.map((value) => Math.round(value * 0.8)).join(',')})`];
  for (let i = 0; i < 520; i += 1) {
    const [x, y, r] = [next() * SIZE, next() * SIZE, 2 + next() * 7];
    ctx.fillStyle = tones[Math.floor(next() * tones.length)] ?? '#888';
    const corners = Array.from({ length: 5 }, (_, k) => ({ a: (k / 5) * Math.PI * 2 + next() * 0.7, d: r * (0.6 + next() * 0.6) }));
    // Drawn again across each edge, so that the pattern repeats without a seam.
    for (const dx of [-SIZE, 0, SIZE]) {
      for (const dy of [-SIZE, 0, SIZE]) {
        if (x + dx < -10 || x + dx > SIZE + 10 || y + dy < -10 || y + dy > SIZE + 10) continue;
        ctx.beginPath();
        for (const { a, d } of corners) ctx.lineTo(x + dx + Math.cos(a) * d, y + dy + Math.sin(a) * d);
        ctx.fill();
      }
    }
  }
}

/** Six boards with staggered ends. */
function boardLines(ctx: CanvasRenderingContext2D) {
  const boards = 6;
  const height = SIZE / boards;
  for (let i = 0; i < boards; i += 1) {
    const end = ((i * 0.37) % 1) * SIZE;
    ctx.fillStyle = `rgba(${i % 2 ? '0,0,0' : '255,255,255'},${(0.03 + ((i * 0.31) % 0.07)).toFixed(3)})`;
    ctx.fillRect(0, i * height, SIZE, height);
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.fillRect(0, i * height, SIZE, 1.2);
    ctx.fillRect(end, i * height, 1.2, height);
  }
}
