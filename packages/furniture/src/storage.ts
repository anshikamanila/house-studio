import { drawerFronts, layoutStorage, type Cell, type Panel, type Section } from '@house/geometry';
import { storageShape, type Item, type SpecOf } from '@house/model';
import { Maker, STYLES, type Build } from './solids.ts';

const hasFronts = (section: Section): boolean => (section.kind === 'bay' ? section.door !== 'none' || section.fill === 'drawers' : section.parts.some((part) => hasFronts(part.section)));
/** How far a drawer comes out. It keeps a little of its length inside. */
export const drawerReach = (depth: number) => Math.max(depth * 0.5, depth - 50);

/** Every board, door, drawer, handle and leg of a cabinet. Handles stand in front of its size. */
export function buildStorage(spec: SpecOf<'storage'>, size: Item['size']): Build {
  const make = new Maker({
    body: ['Body', STYLES.wood], front: ['Doors and drawers', STYLES.wood], handle: ['Handles', STYLES.metal], top: ['Worktop', STYLES.stone], legs: ['Legs', STYLES.black],
    glass: ['Glass', STYLES.glass], rail: ['Hanging rail', STYLES.metal], lock: ['Locks', STYLES.metal],
  });
  const { body, cells, dividers } = layoutStorage(storageShape({ spec, size }));
  const { board, gap } = spec;
  const [w, d] = [size.width / 2, size.depth / 2];
  const face = hasFronts(spec.inside) ? Math.min(board, size.depth / 4) : 0;
  /** The front edge of the box, behind its doors. */
  const front = -d + face;
  const deep: [number, number] = [front, d - (spec.back ? Math.min(6, board) : 0)];
  const wide = (panel: Panel): [number, number] => [panel.x0, panel.x1];
  const tall = (panel: Panel): [number, number] => [panel.z0, panel.z1];

  make.box('body', [body.x0, body.x0 + board], [front, d], tall(body));
  make.box('body', [body.x1 - board, body.x1], [front, d], tall(body));
  make.box('body', [body.x0 + board, body.x1 - board], [front, d], [body.z0, body.z0 + board]);
  make.box('body', [body.x0 + board, body.x1 - board], [front, d], [body.z1 - board, body.z1]);
  for (const panel of dividers) make.box('body', wide(panel), deep, tall(panel));
  if (spec.back) make.box('body', [body.x0 + board, body.x1 - board], [deep[1], d], [body.z0 + board, body.z1 - board]);
  if (spec.top) make.box('top', [-w, w], [-d - spec.top.overhang, d], [size.height - spec.top.thickness, size.height]);
  if (spec.base.height > 0) {
    if (spec.base.legs) {
      const r = Math.min(20, size.width / 10, size.depth / 10);
      for (const x of [-w + 2.5 * r, w - 2.5 * r]) for (const y of [front + 2.5 * r, d - 2.5 * r]) make.round('legs', 'z', [x, y, 0], spec.base.height, r * 0.7, r);
    } else make.box('body', [-w, w], [Math.min(front + 40, d - 1), d], [0, spec.base.height]);
  }

  const handle = (panel: Panel, at: 'middle' | 'left' | 'right' | 'bottom', move: number) => {
    const [cx, cz] = [(panel.x0 + panel.x1) / 2, (panel.z0 + panel.z1) / 2];
    const inset = Math.min(45, (panel.x1 - panel.x0) / 4);
    const x = at === 'left' ? panel.x0 + inset : at === 'right' ? panel.x1 - inset : cx;
    // Handles of tall doors are within reach, wherever the cabinet stands.
    const z = at === 'bottom' ? panel.z0 + Math.min(45, (panel.z1 - panel.z0) / 4) : at === 'middle' ? cz : panel.z1 - panel.z0 > 1300 ? panel.z0 + 950 : cz;
    const upright = at === 'left' || at === 'right';
    if (spec.handle === 'bar') {
      const length = Math.min(160, (upright ? panel.z1 - panel.z0 : panel.x1 - panel.x0) * 0.5);
      if (upright) make.round('handle', 'z', [x, -d - 26, z - length / 2], length, 6, undefined, move);
      else make.round('handle', 'x', [x - length / 2, -d - 26, z], length, 6, undefined, move);
      for (const side of [-0.35, 0.35]) make.round('handle', 'y', [x + (upright ? 0 : side * length), -d - 26, z + (upright ? side * length : 0)], 26, 4, undefined, move);
    } else if (spec.handle === 'knob') make.round('handle', 'y', [x, -d - 26, z], 26, 15, 8, move);
    else if (spec.handle === 'cup') make.box('handle', [x - 45, x + 45], [-d - 24, -d], [z - 8, z + 22], 8, move);
    if (spec.lock) make.round('lock', 'y', [upright ? x : panel.x1 - inset, -d - 3, upright ? z - 110 : panel.z1 - Math.min(30, (panel.z1 - panel.z0) / 4)], 3, 8, undefined, move);
  };
  /** A door or drawer front in the chosen style. `y` is its outer face. */
  const leaf = (panel: Panel, y: number, move: number, thick = face) => {
    const { x0, x1, z0, z1 } = panel;
    const rim = Math.min(70, (x1 - x0) / 4, (z1 - z0) / 4);
    const back = y + thick;
    if (spec.front === 'flat') {
      make.box('front', [x0, x1], [y, back], [z0, z1], undefined, move);
      return;
    }
    if (spec.front === 'slatted') {
      make.box('front', [x0, x1], [y + thick * 0.6, back], [z0, z1], undefined, move);
      const count = Math.max(1, Math.min(60, Math.round((x1 - x0) / 32)));
      const step = (x1 - x0) / count;
      for (let i = 0; i < count; i += 1) make.box('front', [x0 + (i + 0.18) * step, x0 + (i + 0.82) * step], [y, y + thick * 0.6], [z0, z1], undefined, move);
      return;
    }
    make.box('front', [x0, x0 + rim], [y, back], [z0, z1], undefined, move);
    make.box('front', [x1 - rim, x1], [y, back], [z0, z1], undefined, move);
    make.box('front', [x0 + rim, x1 - rim], [y, back], [z0, z0 + rim], undefined, move);
    make.box('front', [x0 + rim, x1 - rim], [y, back], [z1 - rim, z1], undefined, move);
    make.box(spec.front === 'glass' ? 'glass' : 'front', [x0 + rim, x1 - rim], [y + thick * 0.4, y + thick * 0.75], [z0 + rim, z1 - rim], undefined, move);
  };

  const shelves = ({ inside, bay }: Cell, count: number) => {
    const height = (inside.z1 - inside.z0 - count * board) / (count + 1);
    if (height < 1) return;
    for (let i = 1; i <= count; i += 1) make.box('body', wide(inside), [deep[0] + (bay.door === 'none' ? 0 : 15), deep[1]], [inside.z0 + i * height + (i - 1) * board, inside.z0 + i * (height + board)]);
  };
  let drawer = 0;
  let door = 0;
  for (const cell of cells) {
    const { bay, inside, front: cover } = cell;
    if (bay.fill === 'shelves') shelves(cell, bay.shelves);
    if (bay.fill === 'rail') {
      make.round('rail', 'x', [inside.x0, (deep[0] + deep[1]) / 2, inside.z1 - 60], inside.x1 - inside.x0, 12);
      if (bay.shelves > 0) make.box('body', wide(inside), deep, [inside.z0 + 250, inside.z0 + 250 + board]);
    }
    if (bay.fill === 'drawers') {
      const behind = bay.door === 'none' ? 0 : face + 20;
      for (const panel of drawerFronts(cell, gap)) {
        drawer += 1;
        const length = deep[1] - deep[0] - 10 - behind;
        const move = make.move({ name: `Drawer ${drawer}`, how: { kind: 'slide', by: { x: 0, y: -drawerReach(length), z: 0 } }, front: panel });
        const y = -d + behind;
        if (behind === 0) leaf(panel, y, move);
        else make.box('front', wide(panel), [y, y + face], tall(panel), undefined, move);
        // The box behind the front, inside the clear space.
        const [x0, x1] = [Math.max(panel.x0, inside.x0) + 13, Math.min(panel.x1, inside.x1) - 13];
        const [z0, z1] = [Math.max(panel.z0, inside.z0) + 12, Math.min(panel.z1, inside.z1) - 25];
        const [y0, y1] = [y + face, y + face + length];
        const thin = Math.min(12, board);
        if (z1 - z0 > 30 && x1 - x0 > 60) {
          make.box('body', [x0, x0 + thin], [y0, y1], [z0, z1], undefined, move);
          make.box('body', [x1 - thin, x1], [y0, y1], [z0, z1], undefined, move);
          make.box('body', [x0 + thin, x1 - thin], [y1 - thin, y1], [z0, z1], undefined, move);
          make.box('body', [x0 + thin, x1 - thin], [y0, y1 - thin], [z0, z0 + thin], undefined, move);
        }
        if (behind === 0) handle(panel, 'middle', move);
      }
    }
    if (bay.door === 'none') continue;
    const middle = (cover.x0 + cover.x1) / 2;
    const swing = (panel: Panel, hinge: 'left' | 'right') => {
      door += 1;
      const move = make.move({ name: `Door ${door}`, how: { kind: 'turn', axis: 'z', at: { x: hinge === 'left' ? panel.x0 : panel.x1, y: -d, z: 0 }, angle: hinge === 'left' ? -90 : 90 }, front: panel });
      leaf(panel, -d, move);
      handle(panel, hinge === 'left' ? 'right' : 'left', move);
    };
    if (bay.door === 'left' || bay.door === 'right') swing(cover, bay.door);
    else if (bay.door === 'pair') {
      swing({ ...cover, x1: middle - gap / 2 }, 'left');
      swing({ ...cover, x0: middle + gap / 2 }, 'right');
    } else if (bay.door === 'lift') {
      door += 1;
      const move = make.move({ name: `Door ${door}`, how: { kind: 'turn', axis: 'x', at: { x: 0, y: -d, z: cover.z1 }, angle: -90 }, front: cover });
      leaf(cover, -d, move);
      handle(cover, 'bottom', move);
    } else {
      // Two doors that pass each other. The left one runs in front.
      const half = (cover.x1 - cover.x0) / 2 + 15;
      const left = { ...cover, x1: cover.x0 + half };
      const right = { ...cover, x0: cover.x1 - half };
      door += 2;
      leaf(left, -d, make.move({ name: `Door ${door - 1}`, how: { kind: 'slide', by: { x: half - 30, y: 0, z: 0 } }, front: left }), face / 2);
      leaf(right, -d + face / 2, make.move({ name: `Door ${door}`, how: { kind: 'slide', by: { x: 30 - half, y: 0, z: 0 } }, front: right }), face / 2);
    }
  }
  return make.build();
}
