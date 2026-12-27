import type { Bounds, Point } from '@house/geometry';

/** Maps plan millimetres (Y up) to screen pixels (Y down). The only place the flip happens. */
export interface View {
  /** Screen pixels per millimetre. */
  readonly scale: number;
  /** Screen position of the plan's origin. */
  readonly x: number;
  readonly y: number;
}
export interface Size {
  readonly width: number;
  readonly height: number;
}

const MIN_SCALE = 0.0005;
const MAX_SCALE = 5;

export const toScreen = (view: View, p: Point): Point => ({ x: view.x + p.x * view.scale, y: view.y - p.y * view.scale });
export const toPlan = (view: View, p: Point): Point => ({ x: (p.x - view.x) / view.scale, y: (view.y - p.y) / view.scale });

export const pan = (view: View, dx: number, dy: number): View => ({ ...view, x: view.x + dx, y: view.y + dy });

/** Zooms while keeping the plan point under `at` in place. */
export function zoomAt(view: View, at: Point, factor: number): View {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor));
  const k = scale / view.scale;
  return { scale, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k };
}

export function fitView(bounds: Bounds, size: Size, margin = 70): View {
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE,
    Math.min(Math.max(50, size.width - 2 * margin) / width, Math.max(50, size.height - 2 * margin) / height)));
  return {
    scale,
    x: size.width / 2 - ((bounds.minX + bounds.maxX) / 2) * scale,
    y: size.height / 2 + ((bounds.minY + bounds.maxY) / 2) * scale,
  };
}

/** The drawing scale on a standard 96 pixels-per-inch screen, as in 1:50. */
export const drawingScale = (view: View) => Math.round(96 / 25.4 / view.scale);
