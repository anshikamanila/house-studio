/** The only place tolerances are defined. All lengths are millimetres. */
export const STORE_STEP = 0.001;
export const EPS_LENGTH = 0.01;
/** How far a drawn curve may stray from the true one. */
export const EPS_CURVE = 0.5;
export const MERGE_DISTANCE = 1;
export const MIN_WALL_LENGTH = 10;
export const MIN_WALL_ANGLE = (5 * Math.PI) / 180;
/** Coordinates stay within this distance of the origin on each axis. */
export const MAX_COORDINATE = 500_000;

/** Rounds a length or coordinate to storage precision. */
export function roundToStore(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return rounded === 0 ? 0 : rounded; // avoids storing -0
}

export function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPS_LENGTH;
}
