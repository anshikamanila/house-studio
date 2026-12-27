import { add, distance, scale, subtract, type Point } from './vec.ts';

export interface ImagePlacement {
  /** Plan position of the image's top-left corner. */
  readonly origin: Point;
  readonly mmPerPixel: number;
  /** Anticlockwise, in radians. */
  readonly rotation: number;
}

/** Image pixels run right and down; the plan runs right and up. */
const pixelOffset = ({ mmPerPixel, rotation }: Omit<ImagePlacement, 'origin'>, pixel: Point): Point => {
  const x = pixel.x * mmPerPixel;
  const y = -pixel.y * mmPerPixel;
  return { x: x * Math.cos(rotation) - y * Math.sin(rotation), y: x * Math.sin(rotation) + y * Math.cos(rotation) };
};

export const pixelToPlan = (image: ImagePlacement, pixel: Point): Point => add(image.origin, pixelOffset(image, pixel));

export function planToPixel(image: ImagePlacement, point: Point): Point {
  const { x, y } = scale(subtract(point, image.origin), 1 / image.mmPerPixel);
  const cos = Math.cos(-image.rotation);
  const sin = Math.sin(-image.rotation);
  return { x: x * cos - y * sin, y: -(x * sin + y * cos) };
}

/** Scales the image so that two pixels are `realDistance` apart, keeping the first where it is on the plan. */
export function calibrate(image: ImagePlacement, first: Point, second: Point, realDistance: number): ImagePlacement {
  const mmPerPixel = realDistance / distance(first, second);
  const fixed = pixelToPlan(image, first);
  return { ...image, mmPerPixel, origin: subtract(fixed, pixelOffset({ mmPerPixel, rotation: image.rotation }, first)) };
}
