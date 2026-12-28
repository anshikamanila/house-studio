import type { Material } from '@house/model';
import { useEffect, useRef } from 'react';
import { textureOf, usePhotos } from './textures.ts';

/** A small sample of a material. An empty one is crossed out. */
export function Swatch({ material, large = false, fill = false }: { material: Material | undefined; large?: boolean; fill?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const photo = usePhotos((state) => (material?.assetId ? state.canvases[material.assetId] : undefined));
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !material) return;
    ctx.fillStyle = material.colour;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const texture = textureOf(material, false);
    if (texture) ctx.drawImage(texture, 0, 0, texture.width / 2, texture.height / 2, 0, 0, canvas.width, canvas.height);
  }, [material, photo]);
  const size = fill ? 'h-full w-full' : large ? 'h-12 w-12' : 'h-6 w-6';
  if (!material) return <svg aria-hidden viewBox="0 0 24 24" className={`${size} shrink-0 rounded-sm border border-control-line stroke-control-line`}><path d="M0 24 24 0" /></svg>;
  return <canvas ref={ref} aria-hidden width={64} height={64} className={`${size} block shrink-0 rounded-sm border border-control-line`} />;
}
