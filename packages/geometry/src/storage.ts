/** One bay of a cabinet, or a space divided into several. Rows and drawers are listed from the top down, columns from the left. */
export type Section =
  | { kind: 'split'; way: 'columns' | 'rows'; parts: { size: number | null; section: Section }[] }
  | Bay;
export interface Bay {
  kind: 'bay';
  fill: 'open' | 'shelves' | 'drawers' | 'rail';
  /** How many shelves, evenly spaced. */
  shelves: number;
  /** Heights of drawer fronts. Null shares what is left. */
  drawers: (number | null)[];
  door: 'none' | 'left' | 'right' | 'pair' | 'lift' | 'sliding';
}

/** Upright, seen from the front. X runs from the middle to the right and Z up from the bottom. */
export interface Panel { x0: number; x1: number; z0: number; z1: number }
export interface Cell { bay: Bay; /** The clear space inside. */ inside: Panel; /** What its doors and drawers cover. */ front: Panel; path: number[] }
export interface StorageShape { width: number; height: number; board: number; plinth: number; /** The worktop's thickness, or 0. */ top: number; gap: number; inside: Section }
export interface StorageLayout {
  /** The box without its base and worktop. */
  body: Panel;
  cells: Cell[];
  dividers: Panel[];
  /** By how much fixed sizes are too large. Negative if every size is fixed and space is left over. */
  excess: number;
}

/** The narrowest space that is worth making. */
export const MIN_BAY = 20;

/** Divides a length between parts. Fixed sizes are kept, and the others share what is left equally. */
export function shares(total: number, gap: number, sizes: readonly (number | null)[]): { sizes: number[]; excess: number } {
  const fixed = sizes.reduce<number>((sum, size) => sum + (size ?? 0), 0);
  const open = sizes.filter((size) => size === null).length;
  const left = total - gap * (sizes.length - 1) - fixed;
  const share = open > 0 ? left / open : 0;
  return { sizes: sizes.map((size) => size ?? Math.max(0, share)), excess: open > 0 ? Math.max(0, MIN_BAY * open - left) : -left };
}

/** Panels, bays and fronts of a cabinet. */
export function layoutStorage({ width, height, board, plinth, top, gap, inside }: StorageShape): StorageLayout {
  const body: Panel = { x0: -width / 2, x1: width / 2, z0: plinth, z1: height - top };
  const result: StorageLayout = { body, cells: [], dividers: [], excess: 0 };
  const report = (excess: number) => { if (Math.abs(excess) > Math.abs(result.excess)) result.excess = excess; };
  report(Math.max(0, 2 * board + MIN_BAY - width, 2 * board + MIN_BAY - (body.z1 - body.z0)));
  const visit = (section: Section, clear: Panel, front: Panel, path: number[]) => {
    if (section.kind === 'bay') {
      result.cells.push({ bay: section, inside: clear, front, path });
      const area = section.door === 'none' ? front : clear;
      if (section.fill === 'drawers') report(shares(area.z1 - area.z0, gap, section.drawers).excess);
      return;
    }
    const across = section.way === 'columns';
    const { sizes, excess } = shares(across ? clear.x1 - clear.x0 : clear.z1 - clear.z0, board, section.parts.map((part) => part.size));
    report(excess);
    let at = across ? clear.x0 : clear.z1;
    section.parts.forEach((part, index) => {
      const size = sizes[index] ?? 0;
      const [first, last] = [index === 0, index === section.parts.length - 1];
      // Fronts meet in the middle of a divider, with half the gap on each side.
      const reach = (board - gap) / 2;
      const own: Panel = across ? { ...clear, x0: at, x1: at + size } : { ...clear, z0: at - size, z1: at };
      const cover: Panel = across
        ? { ...front, x0: first ? front.x0 : own.x0 - reach, x1: last ? front.x1 : own.x1 + reach }
        : { ...front, z0: last ? front.z0 : own.z0 - reach, z1: first ? front.z1 : own.z1 + reach };
      if (!last) result.dividers.push(across ? { ...clear, x0: own.x1, x1: own.x1 + board } : { ...clear, z0: own.z0 - board, z1: own.z0 });
      visit(part.section, own, cover, [...path, index]);
      at += across ? size + board : -(size + board);
    });
  };
  visit(inside, { x0: body.x0 + board, x1: body.x1 - board, z0: body.z0 + board, z1: body.z1 - board }, body, []);
  return result;
}

/** The fronts of the drawers in a bay, from the top down. */
export function drawerFronts({ bay, front, inside }: Cell, gap: number): Panel[] {
  // Behind a door, the drawers are inside the box.
  const area = bay.door === 'none' ? front : inside;
  let top = area.z1;
  return shares(area.z1 - area.z0, gap, bay.drawers).sizes.map((size) => {
    const panel = { ...area, z0: top - size, z1: top };
    top -= size + gap;
    return panel;
  });
}

/** Replaces the section at a place in the tree. */
export function withSection(section: Section, path: readonly number[], change: (old: Section) => Section): Section {
  const [index, ...rest] = path;
  if (index === undefined) return change(section);
  if (section.kind === 'bay') return section;
  return { ...section, parts: section.parts.map((part, at) => (at === index ? { ...part, section: withSection(part.section, rest, change) } : part)) };
}
export function sectionAt(section: Section, path: readonly number[]): Section | null {
  const [index, ...rest] = path;
  if (index === undefined) return section;
  const part = section.kind === 'split' ? section.parts[index] : undefined;
  return part ? sectionAt(part.section, rest) : null;
}
