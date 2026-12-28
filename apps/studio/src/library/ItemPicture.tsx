import { STYLES, buildItem, isOwn, pictureOf, type Definition } from '@house/furniture';
import { memo } from 'react';

const channel = (colour: string, at: number) => parseInt(colour.slice(at, at + 2), 16);
const shaded = (colour: string, shade: number) => `rgb(${[1, 3, 5].map((at) => Math.round(channel(colour, at) * (0.55 + 0.45 * shade))).join(' ')})`;

/** A small picture of an item, from the same parts as in 3D. */
export const ItemPicture = memo(function ItemPicture({ definition, className = 'h-20 w-full' }: { definition: Definition; className?: string }) {
  if (isOwn(definition) && definition.picture) return <img src={definition.picture} alt="" draggable={false} className={`${className} object-contain`} />;
  const build = buildItem(definition);
  const faces = pictureOf(build);
  const all = faces.flatMap((face) => face.points);
  if (all.length === 0) return <svg aria-hidden viewBox="0 0 24 24" className={`${className} fill-none stroke-ink-soft`}><path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8" /></svg>;
  const [xs, ys] = [all.map((p) => p.x), all.map((p) => p.y)];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const edge = Math.max(x1 - x0, y1 - y0) * 0.03;
  const colours = new Map(build.parts.map(({ key, standard }) => {
    const id = definition.finishes?.[key];
    const own = id && isOwn(definition) ? definition.materials.find((material) => material.id === id) : undefined;
    return [key, own?.colour ?? standard.colour] as const;
  }));
  return (
    <svg aria-hidden viewBox={`${x0 - edge} ${y0 - edge} ${x1 - x0 + 2 * edge} ${y1 - y0 + 2 * edge}`} className={className} strokeLinejoin="round">
      {faces.map(({ part, points, shade }, index) => (
        <polygon key={index} points={points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} fill={shaded(colours.get(part) ?? STYLES.wood.colour, shade)} stroke="#4a5058" strokeWidth={0.6} vectorEffect="non-scaling-stroke" fillOpacity={part === 'glass' ? 0.5 : 1} />
      ))}
    </svg>
  );
});
