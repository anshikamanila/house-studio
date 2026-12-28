import type { Item, SpecOf } from '@house/model';
import { drawerReach } from './storage.ts';
import { Maker, STYLES, type Build } from './solids.ts';

type Size = Item['size'];

export function buildBed({ rail, base, headboard }: SpecOf<'bed'>, { width, depth, height }: Size): Build {
  const make = new Maker({ frame: ['Frame', STYLES.wood], head: ['Headboard', STYLES.wood], slats: ['Slats', STYLES.pale], legs: ['Legs', STYLES.dark], front: ['Drawers', STYLES.wood], handle: ['Handles', STYLES.metal] });
  const [w, d] = [width / 2, depth / 2];
  const top = Math.min(rail, height);
  const thick = Math.min(30, width / 20);
  const head = headboard ? 40 : 0;
  // The mattress sinks in a little, so the sides stand above it.
  const lip = Math.min(height, top + 40);
  const low = base === 'legs' ? Math.max(0, top - 140) : 0;
  make.box('frame', [-w, -w + thick], [-d, d - head], [low, lip], 6);
  make.box('frame', [w - thick, w], [-d, d - head], [low, lip], 6);
  make.box('frame', [-w + thick, w - thick], [-d, -d + thick], [low, lip], 6);
  if (!headboard) make.box('frame', [-w + thick, w - thick], [d - thick, d], [low, lip], 6);
  if (headboard) make.box('head', [-w, w], [d - head, d], [low, height], 10);
  const count = Math.max(4, Math.round((depth - head) / 150));
  const step = (depth - head - 2 * thick) / count;
  for (let i = 0; i < count; i += 1) make.box('slats', [-w + thick, w - thick], [-d + thick + (i + 0.2) * step, -d + thick + (i + 0.8) * step], [top - 20, top]);
  if (base === 'legs') for (const x of [-w + 60, w - 60]) for (const y of [-d + 60, d - 60]) make.round('legs', 'z', [x, y, 0], low, 18, 25);
  if (base === 'drawers') {
    // Two on each long side.
    for (const side of [-1, 1]) {
      for (const at of [0, 1]) {
        const [y0, y1] = [-d + 60 + at * ((depth - 120) / 2) + 5, -d + 60 + (at + 1) * ((depth - 120) / 2) - 5];
        const [z0, z1] = [30, top - 30];
        const move = make.move({ name: `Drawer ${(side < 0 ? 0 : 2) + at + 1}`, how: { kind: 'slide', by: { x: side * drawerReach(w - thick), y: 0, z: 0 } }, front: { x0: y0, x1: y1, z0, z1 }, side: true });
        const x: [number, number] = side < 0 ? [-w - 4, -w] : [w, w + 4];
        make.box('front', x, [y0, y1], [z0, z1], undefined, move);
        make.round('handle', 'y', [side * (w + 24), (y0 + y1) / 2 - 60, (z0 + z1) / 2], 120, 6, undefined, move);
        for (const end of [-45, 45]) make.round('handle', 'x', [side < 0 ? -w - 24 : w + 4, (y0 + y1) / 2 + end, (z0 + z1) / 2], 20, 4, undefined, move);
      }
    }
  }
  return make.build();
}

export function buildSoft({ kind }: SpecOf<'soft'>, { width, depth, height }: Size): Build {
  const make = new Maker({ cover: ['Cover', kind === 'rug' ? STYLES.wool : kind === 'cushion' || kind === 'bolster' || kind === 'pouffe' ? STYLES.cloth : kind === 'duvet' ? STYLES.linen : STYLES.cotton], trim: ['Trim', kind === 'mattress' ? STYLES.linen : STYLES.cloth] });
  const [w, d] = [width / 2, depth / 2];
  const all: [[number, number], [number, number]] = [[-w, w], [-d, d]];
  switch (kind) {
    case 'mattress': {
      const edge = Math.min(12, height / 6);
      make.box('trim', [-w + 4, w - 4], [-d + 4, d - 4], [edge, height - edge], Math.min(50, height / 3));
      make.box('cover', ...all, [height * 0.62, height], Math.min(45, height * 0.18));
      make.box('cover', ...all, [0, height * 0.38], Math.min(45, height * 0.18));
      break;
    }
    case 'pillow':
    case 'cushion':
      make.box('cover', [-w, w], [-d, d], [height * 0.3, height * 0.7], height * 0.2);
      make.ball('cover', [0, 0, height / 2], w * 0.98, d * 0.98, height / 2);
      break;
    case 'bolster':
      make.round('cover', 'x', [-w, 0, Math.min(d, height / 2)], width, Math.min(d, height / 2));
      break;
    case 'duvet': make.box('cover', ...all, [0, height], height * 0.48); break;
    case 'rug':
      make.box('trim', ...all, [0, height * 0.8]);
      make.box('cover', [-w + Math.min(40, w / 6), w - Math.min(40, w / 6)], [-d + Math.min(40, d / 6), d - Math.min(40, d / 6)], [0, height]);
      break;
    case 'pouffe':
      make.round('cover', 'z', [0, 0, 0], height * 0.9, Math.min(w, d));
      make.ball('cover', [0, 0, height * 0.88], Math.min(w, d) * 0.98, Math.min(w, d) * 0.98, height * 0.12);
  }
  return make.build();
}

export function buildTable({ shape, thickness, legs }: SpecOf<'table'>, { width, depth, height }: Size): Build {
  const make = new Maker({ top: ['Top', STYLES.wood], legs: ['Legs', STYLES.wood] });
  const [w, d] = [width / 2, depth / 2];
  const under = Math.max(0, height - thickness);
  const r = Math.min(w, d);
  if (shape === 'round') make.round('top', 'z', [0, 0, under], height - under, r);
  else make.box('top', [-w, w], [-d, d], [under, height], Math.min(6, thickness / 4));
  if (legs === 'pedestal') {
    make.round('legs', 'z', [0, 0, 0], Math.min(25, under), Math.min(r * 0.6, 350));
    make.round('legs', 'z', [0, 0, 0], under, Math.min(45, r / 5));
  } else if (legs === 'sides') {
    make.box('legs', [-w, -w + thickness], [-d, d], [0, under]);
    make.box('legs', [w - thickness, w], [-d, d], [0, under]);
  } else {
    const leg = Math.min(30, r / 6);
    const [x, y] = shape === 'round' ? [r * 0.62, r * 0.62] : [w - leg * 1.6, d - leg * 1.6];
    for (const sx of [-x, x]) for (const sy of [-y, y]) make.round('legs', 'z', [sx, sy, 0], under, leg * 0.7, leg);
  }
  return make.build();
}

export function buildSeat({ kind, seat, places, longEnd }: SpecOf<'seat'>, { width, depth, height }: Size): Build {
  const soft = kind === 'sofa' || kind === 'corner' || kind === 'armchair';
  const make = new Maker({
    seat: ['Seat', soft || kind === 'office' ? STYLES.cloth : STYLES.wood], back: ['Back', soft || kind === 'office' ? STYLES.cloth : STYLES.wood],
    body: ['Body', STYLES.cloth], legs: ['Legs', kind === 'office' ? STYLES.metal : STYLES.dark],
  });
  const [w, d] = [width / 2, depth / 2];
  const top = Math.min(seat, height);
  if (soft) {
    const arm = Math.min(180, width / 6);
    const back = Math.min(220, depth / 4);
    const foot = Math.min(80, top / 4);
    // The long end of a corner sofa comes forward, and the rest is about as deep as an ordinary one.
    const reach = kind === 'corner' ? Math.max(depth * 0.4, Math.min(950, depth)) : depth;
    const front = d - reach;
    const half: [number, number] = longEnd === 'left' ? [-w, -w + Math.max(width / 3, arm * 3)] : [w - Math.max(width / 3, arm * 3), w];
    make.box('body', [-w, w], [front + 20, d], [foot, top - 130], 20);
    if (kind === 'corner') make.box('body', half, [-d, front + 40], [foot, top - 130], 20);
    make.box('back', [-w, w], [d - back, d], [foot, height], 50);
    const armTop = Math.min(height, top + 170);
    for (const side of [-1, 1]) {
      const long = kind === 'corner' && (side < 0) === (longEnd === 'left');
      const x: [number, number] = side < 0 ? [-w, -w + arm] : [w - arm, w];
      make.box('body', x, [long ? -d + depth * 0.35 : front, d], [foot, armTop], 45);
    }
    const [x0, x1] = [-w + arm, w - arm];
    const each = (x1 - x0) / places;
    for (let i = 0; i < places; i += 1) {
      const x: [number, number] = [x0 + i * each + 3, x0 + (i + 1) * each - 3];
      const isLong = kind === 'corner' && i === (longEnd === 'left' ? 0 : places - 1);
      make.box('seat', x, [isLong ? -d : front, d - back + 20], [top - 140, top], 45);
      make.box('back', [x[0] + 8, x[1] - 8], [d - back - 130, d - back + 30], [top - 10, height - 20], 55);
    }
    for (const x of [-w + 60, w - 60]) for (const y of [front + 70, d - 60]) make.round('legs', 'z', [x, y, 0], foot, 18, 24);
    return make.build();
  }
  if (kind === 'office') {
    make.box('seat', [-w * 0.8, w * 0.8], [-d * 0.8, d * 0.7], [top - 70, top], 30);
    make.box('back', [-w * 0.72, w * 0.72], [d * 0.7, d * 0.86], [top + 120, height], 30);
    make.box('legs', [-25, 25], [d * 0.72, d * 0.84], [top - 50, top + 140]);
    make.round('legs', 'z', [0, 0, 80], top - 150, 28);
    for (const [x0, x1, y0, y1] of [[-w * 0.9, w * 0.9, -20, 20], [-20, 20, -d * 0.9, d * 0.9]] as const) make.box('legs', [x0, x1], [y0, y1], [60, 90], 8);
    for (const [x, y] of [[-w * 0.85, 0], [w * 0.85, 0], [0, -d * 0.85], [0, d * 0.85]] as const) make.ball('legs', [x, y, 30], 30);
    return make.build();
  }
  const leg = Math.min(20, width / 14, depth / 10);
  if (kind === 'stool') make.round('seat', 'z', [0, 0, top - 35], 35, Math.min(w, d));
  else make.box('seat', [-w, w], [-d, d], [top - 35, top], 8);
  const inset = kind === 'stool' ? Math.min(w, d) * 0.62 : 0;
  const [x, y] = inset ? [inset, inset] : [w - leg * 1.4, d - leg * 1.4];
  const middles = kind === 'bench' && places > 2 ? [-x, 0, x] : [-x, x];
  for (const sx of middles) for (const sy of [-y, y]) make.round('legs', 'z', [sx, sy, 0], top - 35, leg * 0.7, leg);
  if (kind === 'stool') make.box('legs', [-x, x], [-6, 6], [top * 0.35, top * 0.35 + 14]);
  if (kind === 'chair' && height > top + 60) {
    for (const sx of [-x, x]) make.round('legs', 'z', [sx, y, top], height - top - 40, leg * 0.8);
    make.box('back', [-w, w], [d - 32, d - 8], [Math.max(top + 90, height - 220), height], 8);
  }
  return make.build();
}

export function buildVent({ louvre, spacing }: SpecOf<'vent'>, { width, depth, height }: Size): Build {
  const make = new Maker({ frame: ['Frame', STYLES.grille], blades: ['Blades', STYLES.grille], inside: ['Inside', STYLES.dim] });
  const [w, d] = [width / 2, depth / 2];
  // A vent on a ceiling lies flat, so its face is its underside. One on a wall faces forwards.
  const flat = height < Math.min(width, depth) / 2;
  const [u, v] = flat ? [w, d] : [w, height / 2];
  const deep = flat ? height : depth;
  const rim = Math.min(25, u / 4, v / 4);
  /** A box in the face: `n` runs from the face, 0, to the back. */
  const box = (part: string, x: [number, number], y: [number, number], n: [number, number]) => {
    if (flat) make.box(part, x, y, n);
    else make.box(part, x, [-d + n[0], -d + n[1]], [y[0] + v, y[1] + v]);
  };
  if (louvre === 'round') {
    const r = Math.min(u, v);
    for (const [part, size, from, to] of [['inside', 0.96, 0.6, 1], ['frame', 1, 0.75, 1], ['blades', 0.62, 0.3, 0.45], ['blades', 0.32, 0, 0.25]] as const) {
      if (flat) make.round(part, 'z', [0, 0, from * deep], (to - from) * deep, r * size);
      else make.round(part, 'y', [0, -d + from * deep, v], (to - from) * deep, r * size);
    }
    return make.build();
  }
  // The same from both sides, so that it can face down from a ceiling or up from a floor.
  box('inside', [-u + rim, u - rim], [-v + rim, v - rim], [deep * 0.46, deep * 0.54]);
  box('frame', [-u, -u + rim], [-v, v], [0, deep]);
  box('frame', [u - rim, u], [-v, v], [0, deep]);
  box('frame', [-u + rim, u - rim], [-v, -v + rim], [0, deep]);
  box('frame', [-u + rim, u - rim], [v - rim, v], [0, deep]);
  const blades = (length: number, put: (from: number, to: number) => void) => {
    const count = Math.max(1, Math.min(80, Math.round(length / spacing)));
    const step = length / count;
    for (let i = 0; i < count; i += 1) put(-length / 2 + (i + 0.35) * step, -length / 2 + (i + 0.65) * step);
  };
  if (louvre !== 'upright') blades(2 * (v - rim), (from, to) => { for (const n of [[deep * 0.08, deep * 0.44], [deep * 0.56, deep * 0.92]] as [number, number][]) box('blades', [-u + rim, u - rim], [from, to], n); });
  if (louvre !== 'level') blades(2 * (u - rim), (from, to) => { for (const n of [[deep * 0.14, deep * 0.45], [deep * 0.55, deep * 0.86]] as [number, number][]) box('blades', [from, to], [-v + rim, v - rim], n); });
  return make.build();
}
