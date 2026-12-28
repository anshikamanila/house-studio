import type { Point } from './vec.ts';

/** The minimum geometry needs to know. The project model's entities satisfy these shapes. */
export interface VertexShape extends Point {
  readonly id: string;
}
export interface WallShape {
  readonly id: string;
  readonly startId: string;
  readonly endId: string;
  readonly thickness: number;
  /** False for a low partition that stands inside a room. */
  readonly dividesRooms?: boolean;
}
export interface OpeningShape {
  readonly id: string;
  readonly wallId: string;
  readonly offset: number;
  readonly width: number;
}
export type Table<T> = Readonly<Record<string, T>>;
export interface WallGraph {
  readonly vertices: Table<VertexShape>;
  readonly walls: Table<WallShape>;
}
export interface FloorShape extends WallGraph {
  readonly openings: Table<OpeningShape>;
}
