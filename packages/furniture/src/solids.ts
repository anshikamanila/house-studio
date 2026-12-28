export interface Spot { x: number; y: number; z: number }
/** A simple body in an item's own directions: X to the right as seen from the front, Y to the back, Z up from its bottom. */
export type Solid =
  | { shape: 'box'; x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; /** The radius of softened edges. */ round?: number }
  /** A cylinder or cone from `at` along an axis. */
  | { shape: 'round'; axis: 'x' | 'y' | 'z'; at: Spot; length: number; r: number; end?: number }
  | { shape: 'ball'; at: Spot; rx: number; ry: number; rz: number };

export interface Style { colour: string; roughness: number; metalness: number; /** 1 is solid. */ opacity: number }
const style = (colour: string, roughness = 0.7, metalness = 0, opacity = 1): Style => ({ colour, roughness, metalness, opacity });
/** What parts look like until a finish is chosen. */
export const STYLES = {
  wood: style('#c9a57c', 0.6), pale: style('#ddccb2', 0.65), dark: style('#5b4636', 0.55), white: style('#f2f1ed', 0.5), metal: style('#8d9297', 0.35, 0.8), black: style('#2b2d30', 0.5),
  steel: style('#c3c7ca', 0.35, 0.7), glass: style('#cfe0e6', 0.08, 0, 0.35), mirror: style('#dfe8ec', 0.05, 0.9), screen: style('#15171a', 0.2), linen: style('#e6e1d6', 1), cotton: style('#fbfaf6', 1),
  cloth: style('#8f979c', 1), clay: style('#b1765a', 0.9), leaf: style('#5d7f56', 0.9), ceramic: style('#f7f7f4', 0.15), stone: style('#d9d6cf', 0.3), light: style('#fff3d6', 0.6), copper: style('#b87b55', 0.35, 0.7),
  brass: style('#b9975b', 0.35, 0.75), stoneware: style('#c9c2b4', 0.75), sage: style('#8c9a86', 0.85), blush: style('#d2a596', 0.9), berry: style('#a5443f', 0.7), orange: style('#d98b45', 0.7), sea: style('#6f93a6', 0.5),
  water: style('#a9cfd8', 0.1, 0, 0.45), flame: style('#ffb84d', 0.5), weave: style('#b99b6b', 0.95),
  grille: style('#e9eae8', 0.55), dim: style('#4a4e53', 0.8), wool: style('#c6bcab', 1),
} satisfies Record<string, Style>;

export interface PartInfo { key: string; name: string; standard: Style }
/** How something opens. */
export interface Move {
  name: string;
  /** A drawer slides by `by`. A door or lid turns by `angle` degrees about a line through `at`. */
  how: { kind: 'slide'; by: Spot } | { kind: 'turn'; axis: 'x' | 'z'; at: Spot; angle: number };
  /** The front of what moves, which is where it reaches from. */
  front: { x0: number; x1: number; z0: number; z1: number };
  /** True if that front is on a side of the item, where x0 and x1 are distances from front to back. */
  side?: true;
}
export interface Piece { part: string; solid: Solid; /** Its place in the list of moves. */ move?: number }
export interface Build { parts: PartInfo[]; pieces: Piece[]; moves: Move[] }

/** Collects the pieces of an item, and each part the first time it is used. */
export class Maker {
  readonly parts: PartInfo[] = [];
  readonly pieces: Piece[] = [];
  readonly moves: Move[] = [];
  private readonly known: Record<string, [string, Style]>;

  constructor(known: Record<string, [string, Style]>) {
    this.known = known;
  }

  add(part: string, solid: Solid, move?: number) {
    if (!this.parts.some((each) => each.key === part)) {
      const [name, standard] = this.known[part] ?? [part, STYLES.wood];
      this.parts.push({ key: part, name, standard });
    }
    this.pieces.push({ part, solid, ...(move === undefined ? {} : { move }) });
  }
  box(part: string, x: readonly [number, number], y: readonly [number, number], z: readonly [number, number], round?: number, move?: number) {
    if (x[1] - x[0] < 0.01 || y[1] - y[0] < 0.01 || z[1] - z[0] < 0.01) return;
    this.add(part, { shape: 'box', x0: x[0], x1: x[1], y0: y[0], y1: y[1], z0: z[0], z1: z[1], ...(round ? { round } : {}) }, move);
  }
  round(part: string, axis: 'x' | 'y' | 'z', at: [number, number, number], length: number, r: number, end?: number, move?: number) {
    if (length < 0.01 || r < 0.01) return;
    this.add(part, { shape: 'round', axis, at: { x: at[0], y: at[1], z: at[2] }, length, r, ...(end === undefined ? {} : { end }) }, move);
  }
  ball(part: string, at: [number, number, number], rx: number, ry = rx, rz = rx) {
    this.add(part, { shape: 'ball', at: { x: at[0], y: at[1], z: at[2] }, rx, ry, rz });
  }
  move(move: Move) {
    return this.moves.push(move) - 1;
  }
  build(): Build {
    return { parts: this.parts, pieces: this.pieces, moves: this.moves };
  }
}
