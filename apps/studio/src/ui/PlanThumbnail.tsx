import type { Thumbnail } from '@house/model';

export function PlanThumbnail({ thumbnail }: { thumbnail: Thumbnail }) {
  return (
    <svg aria-hidden viewBox={thumbnail.viewBox} className="h-16 w-24 bg-paper">
      <path d={thumbnail.walls} className="fill-wall" />
      <path d={thumbnail.openings} className="fill-paper" />
    </svg>
  );
}
