import type { Item, UnitKind } from '@house/model';
import { Maker, STYLES, type Build } from './solids.ts';

type Draw = (make: Maker, size: { w: number; d: number; h: number; width: number; depth: number }) => void;

/** Things with a fixed design. `w` and `d` are half the width and depth, and the front is at -d. */
const UNITS: Record<UnitKind, Draw> = {
  'ac-split': (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d, d], [h * 0.12, h], Math.min(40, h / 5));
    make.box('body', [-w + 10, w - 10], [-d * 0.6, d], [0, h * 0.3], 15);
    make.box('grille', [-w + 40, w - 40], [-d * 0.95, -d * 0.55], [h * 0.05, h * 0.1]);
    make.box('grille', [-w + 40, w - 40], [-d * 0.4, d * 0.7], [h - 1, h + 0.5]);
    make.box('light', [w - 90, w - 70], [-d - 1, -d + 4], [h * 0.35, h * 0.35 + 6]);
  },
  'ac-cassette': (make, { w, d, h }) => {
    make.box('grille', [-w * 0.86, w * 0.86], [-d * 0.86, d * 0.86], [h * 0.12, h]);
    make.box('body', [-w, w], [-d, d], [0, h * 0.12], 8);
    make.box('grille', [-w * 0.5, w * 0.5], [-d * 0.5, d * 0.5], [-3, 0]);
    for (const side of [-1, 1]) {
      make.box('grille', [-w * 0.6, w * 0.6], side < 0 ? [-d * 0.82, -d * 0.68] : [d * 0.68, d * 0.82], [-3, 0]);
      make.box('grille', side < 0 ? [-w * 0.82, -w * 0.68] : [w * 0.68, w * 0.82], [-d * 0.6, d * 0.6], [-3, 0]);
    }
  },
  'ac-floor': (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d, d], [0, h], 20);
    for (let i = 0; i < 6; i += 1) make.box('grille', [-w * 0.8, w * 0.8], [-d - 2, -d + 6], [h * 0.76 + i * h * 0.03, h * 0.76 + i * h * 0.03 + h * 0.014]);
    make.box('grille', [-w * 0.8, w * 0.8], [-d - 1, -d + 4], [h * 0.06, h * 0.28]);
  },
  'ac-portable': (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d, d], [40, h], 45);
    make.box('grille', [-w * 0.75, w * 0.75], [-d - 1, -d + 8], [h * 0.76, h * 0.9]);
    make.round('grille', 'y', [0, d - 5, h * 0.55], 45, Math.min(70, w * 0.5));
    for (const x of [-w * 0.7, w * 0.7]) for (const y of [-d * 0.7, d * 0.7]) make.ball('grille', [x, y, 22], 22);
  },
  'ac-window': (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d, d], [0, h], 8);
    make.box('grille', [-w * 0.9, w * 0.55], [-d - 2, -d + 4], [h * 0.12, h * 0.88]);
    for (let i = 0; i < 7; i += 1) make.box('body', [-w * 0.88, w * 0.53], [-d - 5, -d], [h * (0.18 + i * 0.1), h * (0.18 + i * 0.1) + 4]);
    make.round('grille', 'y', [w * 0.77, -d - 12, h * 0.6], 12, Math.min(18, w * 0.12));
  },
  'ac-outdoor': (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d, d], [30, h], 8);
    const r = Math.min(h * 0.4, w * 0.6);
    make.round('grille', 'y', [-w * 0.25, -d - 8, h / 2 + 15], 10, r);
    for (const part of [0.75, 0.5, 0.25]) make.round(part === 0.5 ? 'body' : 'grille', 'y', [-w * 0.25, -d - 8 - (1 - part) * 8, h / 2 + 15], 4, r * part);
    for (const x of [-w * 0.75, w * 0.75]) make.box('grille', [x - 25, x + 25], [-d, d], [0, 30]);
  },
  duct: (make, { w, d, h }) => { make.box('metal', [-w, w], [-d, d], [0, h]); },
  radiator: (make, { w, d, h, width }) => {
    const count = Math.max(2, Math.round(width / 60));
    const step = width / count;
    for (let i = 0; i < count; i += 1) make.box('body', [-w + i * step + step * 0.1, -w + (i + 1) * step - step * 0.1], [-d, d * 0.5], [0, h], Math.min(15, step / 4));
    for (const z of [h * 0.08, h * 0.86]) make.box('body', [-w + 5, w - 5], [-d * 0.6, d * 0.2], [z, z + h * 0.06]);
    make.round('metal', 'z', [w - 15, d * 0.6, 0], Math.min(40, h / 8), 8);
  },
  'fan-ceiling': (make, { w, d, h }) => {
    make.round('metal', 'z', [0, 0, h * 0.4], h * 0.6, 14);
    make.round('body', 'z', [0, 0, h * 0.12], h * 0.32, 95, 70);
    make.round('body', 'z', [0, 0, h * 0.9], h * 0.1, 45, 65);
    make.box('blades', [-w, w], [-65, 65], [h * 0.24, h * 0.24 + 8], 3);
    make.box('blades', [-65, 65], [-d, d], [h * 0.24, h * 0.24 + 8], 3);
  },
  'fan-standing': (make, { w, d, h }) => {
    const r = Math.min(w, h / 5);
    make.round('body', 'z', [0, 0, 0], 25, Math.min(w, d) * 0.85);
    make.round('metal', 'z', [0, 0, 25], h - r - 25, 14);
    make.round('grille', 'y', [0, -d * 0.5, h - r], d * 0.5, r);
    make.round('body', 'y', [0, -d * 0.5 - 6, h - r], 8, r * 0.28);
  },
  purifier: (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d, d], [0, h], 35);
    for (let i = 0; i < 8; i += 1) make.box('grille', [-w * 0.7, w * 0.7], [-d - 1, -d + 3], [h * (0.12 + i * 0.05), h * (0.12 + i * 0.05) + 5]);
    make.box('grille', [-w * 0.6, w * 0.6], [-d * 0.6, d * 0.6], [h - 2, h + 1]);
  },
  'water-heater': (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d, d], [40, h], Math.min(w, d) * 0.6);
    for (const x of [-w * 0.4, w * 0.4]) make.round('metal', 'z', [x, d * 0.3, 0], 45, 10);
  },

  fridge: (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d + 45, d], [0, h], 6);
    const split = h * 0.36;
    door(make, 'front', [-w, w], [30, split - 3], -d, 45, 'left', 'Freezer door');
    door(make, 'front', [-w, w], [split + 3, h], -d, 45, 'left', 'Fridge door');
  },
  'fridge-double': (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d + 50, d], [0, h], 6);
    const split = h * 0.38;
    door(make, 'front', [-w, -2], [split, h], -d, 50, 'left', 'Left door');
    door(make, 'front', [2, w], [split, h], -d, 50, 'right', 'Right door');
    door(make, 'front', [-w, -2], [30, split - 6], -d, 50, 'left', 'Lower left door');
    door(make, 'front', [2, w], [30, split - 6], -d, 50, 'right', 'Lower right door');
  },
  oven: (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d + 20, d], [0, h]);
    make.box('front', [-w, w], [-d, -d + 20], [h * 0.82, h]);
    for (const x of [-0.7, -0.45, 0.45, 0.7]) make.round('metal', 'y', [x * w, -d - 18, h * 0.91], 18, 16);
    const move = make.move({ name: 'Oven door', how: { kind: 'turn', axis: 'x', at: { x: 0, y: -d, z: 0 }, angle: 90 }, front: { x0: -w, x1: w, z0: 0, z1: h * 0.8 } });
    make.box('front', [-w, w], [-d, -d + 20], [0, h * 0.8], undefined, move);
    make.box('glass', [-w * 0.75, w * 0.75], [-d - 2, -d], [h * 0.14, h * 0.6], undefined, move);
    make.round('metal', 'x', [-w * 0.8, -d - 35, h * 0.72], w * 1.6, 8, undefined, move);
  },
  hob: (make, { w, d, h }) => {
    make.box('glass', [-w, w], [-d, d], [0, h], 3);
    for (const [x, y, r] of [[-0.48, 0.45, 0.2], [0.48, 0.45, 0.26], [-0.48, -0.4, 0.26], [0.48, -0.4, 0.2]] as const) make.round('metal', 'z', [x * w, y * d, h], 1.5, r * w * 1.4);
  },
  hood: (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d, d], [0, h * 0.14], 4);
    make.box('body', [-w * 0.75, w * 0.75], [-d * 0.6, d], [h * 0.14, h * 0.22]);
    make.box('body', [-Math.min(140, w * 0.5), Math.min(140, w * 0.5)], [d - Math.min(260, d * 1.6), d], [h * 0.22, h]);
    make.box('grille', [-w * 0.9, w * 0.9], [-d * 0.85, d * 0.85], [-2, 0]);
  },
  dishwasher: (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d + 25, d], [0, h]);
    make.box('grille', [-w, w], [-d + 24, -d + 26], [0, 90]);
    const move = make.move({ name: 'Dishwasher door', how: { kind: 'turn', axis: 'x', at: { x: 0, y: -d, z: 100 }, angle: 90 }, front: { x0: -w, x1: w, z0: 100, z1: h } });
    make.box('front', [-w, w], [-d, -d + 25], [100, h], undefined, move);
    make.round('metal', 'x', [-w * 0.75, -d - 30, h - 70], w * 1.5, 8, undefined, move);
  },
  washer: (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d, d], [0, h], 10);
    make.box('grille', [-w * 0.9, w * 0.9], [-d - 1.5, -d], [h * 0.86, h * 0.96]);
    const r = Math.min(w * 0.6, h * 0.25);
    const move = make.move({ name: 'Washer door', how: { kind: 'turn', axis: 'z', at: { x: -r, y: -d, z: 0 }, angle: -90 }, front: { x0: -r, x1: r, z0: h * 0.45 - r, z1: h * 0.45 + r } });
    make.round('metal', 'y', [0, -d - 18, h * 0.45], 18, r, undefined, move);
    make.round('glass', 'y', [0, -d - 26, h * 0.45], 10, r * 0.75, undefined, move);
  },
  microwave: (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d + 15, d], [0, h], 6);
    door(make, 'glass', [-w, w * 0.5], [0, h], -d, 15, 'left', 'Microwave door');
    make.box('grille', [w * 0.5 + 2, w], [-d, -d + 15], [0, h]);
  },
  tv: (make, { w, d, h }) => {
    make.box('grille', [-w, w], [-d + 6, d], [0, h], 4);
    make.box('screen', [-w + 6, w - 6], [-d, -d + 6], [8, h - 6]);
  },

  basin: (make, { w, d, h }) => { bowl(make, 'body', w, d, 0, h, 25); tap(make, d - 45, h); },
  sink: (make, { w, d, h }) => { bowl(make, 'metal', w, d, 0, h, 12); tap(make, d - 35, h); },
  toilet: (make, { w, d, h }) => {
    const seat = Math.min(h * 0.55, 430);
    make.box('body', [-w, w], [d - 180, d], [seat - 40, h], 25);
    make.box('body', [-w * 0.6, w * 0.6], [-d * 0.4, d - 20], [0, seat - 60], 40);
    make.ball('body', [0, -d * 0.2, seat - 90], w * 0.95, d * 0.78, 90);
    make.box('seat', [-w * 0.95, w * 0.95], [-d, d - 185], [seat - 45, seat], 22);
    make.round('metal', 'z', [0, d - 90, h], 6, 22);
  },
  bath: (make, { w, d, h }) => { bowl(make, 'body', w, d, 0, h, Math.min(70, d / 5)); make.round('metal', 'z', [w - 60, 0, h], 90, 12); make.round('metal', 'x', [w - 180, 0, h + 85], 125, 10); },
  shower: (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d, d], [0, 40], 6);
    make.round('metal', 'z', [0, 0, 40], 2, 45);
    make.box('glass', [-w, w], [-d, -d + 8], [40, h]);
    make.box('glass', [-w, -w + 8], [-d + 8, d], [40, h]);
    make.round('metal', 'z', [w * 0.4, d - 40, 900], Math.max(0, h - 950), 10);
    make.round('metal', 'z', [w * 0.4, d - 200, h - 70], 14, 100);
    make.round('metal', 'y', [w * 0.4, d - 200, h - 50], 165, 9);
  },
  mirror: (make, { w, d, h }) => { make.box('frame', [-w, w], [-d + 2, d], [0, h], 3); make.box('mirror', [-w + 12, w - 12], [-d, -d + 2], [12, h - 12]); },
  picture: (make, { w, d, h }) => {
    make.box('frame', [-w, w], [-d + 4, d], [0, h]);
    make.box('body', [-w + 20, w - 20], [-d + 2, -d + 4], [20, h - 20]);
    make.box('seat', [-w * 0.6, w * 0.6], [-d, -d + 2], [h * 0.22, h * 0.78]);
  },
  curtain: (make, { w, d, h, width }) => {
    make.round('metal', 'x', [-w, 0, h - 20], width, 14);
    for (const side of [-1, 1]) {
      const span = w * 0.42;
      const folds = Math.max(3, Math.round(span / 90));
      const step = span / folds;
      for (let i = 0; i < folds; i += 1) make.round('seat', 'z', [side < 0 ? -w + (i + 0.5) * step : w - (i + 0.5) * step, i % 2 === 0 ? -d * 0.15 : d * 0.15, 0], h - 35, Math.min(step * 0.62, d * 0.8));
    }
  },
  plant: (make, { w, d, h }) => {
    const r = Math.min(w, d);
    const pot = Math.min(h * 0.3, r * 1.3);
    make.round('pot', 'z', [0, 0, 0], pot, r * 0.45, r * 0.6);
    make.round('stem', 'z', [0, 0, pot], (h - pot) * 0.6, Math.max(6, r * 0.05));
    for (const [x, y, z, k] of [[0, 0, 0.82, 0.62], [-0.42, 0.2, 0.58, 0.5], [0.4, -0.2, 0.64, 0.5], [0.1, 0.42, 0.5, 0.48], [-0.1, -0.42, 0.52, 0.48]] as const) make.ball('leaves', [x * r, y * r, pot + (h - pot) * z], r * k, r * k, (h - pot) * 0.18);
  },
  'floor-hatch': (make, { w, d, h }) => {
    const lid = Math.min(24, h / 4);
    make.box('body', [-w, -w + 15], [-d, d], [0, h - lid]);
    make.box('body', [w - 15, w], [-d, d], [0, h - lid]);
    make.box('body', [-w + 15, w - 15], [-d, -d + 15], [0, h - lid]);
    make.box('body', [-w + 15, w - 15], [d - 15, d], [0, h - lid]);
    make.box('body', [-w + 15, w - 15], [-d + 15, d - 15], [0, 12]);
    const move = make.move({ name: 'Lid', how: { kind: 'turn', axis: 'x', at: { x: 0, y: d, z: h }, angle: -90 }, front: { x0: -w, x1: w, z0: h, z1: h } });
    make.box('front', [-w, w], [-d, d], [h - lid, h], undefined, move);
    make.box('metal', [-45, 45], [-d + 45, -d + 65], [h, h + 2], undefined, move);
  },

  'lamp-floor': (make, { w, d, h }) => {
    const r = Math.min(w, d);
    make.round('metal', 'z', [0, 0, 0], 20, r * 0.7);
    make.round('metal', 'z', [0, 0, 20], h * 0.8, 10);
    make.round('shade', 'z', [0, 0, h * 0.8], h * 0.2, r, r * 0.7);
  },
  'lamp-table': (make, { w, d, h }) => {
    const r = Math.min(w, d);
    make.round('metal', 'z', [0, 0, 0], h * 0.55, r * 0.4, r * 0.18);
    make.round('shade', 'z', [0, 0, h * 0.5], h * 0.5, r, r * 0.7);
  },
  pendant: (make, { w, d, h }) => {
    const r = Math.min(w, d);
    make.round('metal', 'z', [0, 0, h - 20], 20, 45);
    make.round('metal', 'z', [0, 0, h * 0.3], h * 0.7 - 20, 3);
    make.round('shade', 'z', [0, 0, 0], Math.min(h * 0.4, r * 1.3), r, r * 0.35);
  },
  downlight: (make, { w, d, h }) => { const r = Math.min(w, d); make.round('body', 'z', [0, 0, 0], h * 0.2, r); make.round('shade', 'z', [0, 0, -1], h * 0.2, r * 0.7); make.round('metal', 'z', [0, 0, h * 0.2], h * 0.8, r * 0.75); },
  'wall-light': (make, { w, d, h }) => { make.box('metal', [-w * 0.35, w * 0.35], [d - 15, d], [h * 0.25, h * 0.75], 4); make.round('metal', 'y', [0, 0, h / 2], d - 10, 7); make.round('shade', 'z', [0, -d + Math.min(w, d), 0], h, Math.min(w, d)); },
  socket: (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d, d], [0, h], 3);
    const count = Math.max(1, Math.round(w / h));
    for (let i = 0; i < count; i += 1) {
      const x = -w + ((i + 0.5) * 2 * w) / count;
      for (const [dx, dz] of [[-11, 0], [11, 0], [0, 14]] as const) make.round('grille', 'y', [x + dx, -d - 0.5, h / 2 + dz], 1, 3.5);
    }
  },
  switch: (make, { w, d, h }) => { make.box('body', [-w, w], [-d + 3, d], [0, h], 3); make.box('body', [-w * 0.55, w * 0.55], [-d, -d + 3], [h * 0.2, h * 0.8], 1); make.box('grille', [-w * 0.55, w * 0.55], [-d - 0.3, -d], [h * 0.495, h * 0.505]); },
  data: (make, { w, d, h }) => { make.box('body', [-w, w], [-d, d], [0, h], 3); for (const x of [-0.35, 0.35]) make.box('grille', [x * w - 8, x * w + 8], [-d - 0.5, -d], [h * 0.4, h * 0.6]); },
  'light-point': (make, { w, d, h }) => { make.round('body', 'z', [0, 0, 0], h, Math.min(w, d)); },
  water: (make, { w, d, h }) => { make.round('body', 'y', [0, d - 8, h / 2], 8, Math.min(w, h / 2)); make.round('metal', 'y', [0, -d, h / 2], d * 2 - 8, Math.min(12, w * 0.4)); },
  drain: (make, { w, d, h }) => {
    make.box('metal', [-w, w], [-d, d], [0, h]);
    for (let i = 0; i < 5; i += 1) make.box('grille', [-w * 0.75, w * 0.75], [d * (-0.7 + i * 0.32), d * (-0.7 + i * 0.32) + d * 0.12], [h, h + 0.6]);
  },
  // ---- Decoration ----------------------------------------------------------

  vase: (make, { w, d, h }) => { vase(make, Math.min(w, d), h); },
  flowers: (make, { w, d, h }) => {
    const r = Math.min(w, d);
    vase(make, r * 0.55, h * 0.45);
    for (let i = 0; i < 7; i += 1) {
      const [x, y] = [Math.cos(i * 0.9) * r * (i === 0 ? 0 : 0.6), Math.sin(i * 0.9) * r * (i === 0 ? 0 : 0.6)];
      const top = h * (i === 0 ? 0.9 : 0.72 + (i % 3) * 0.06);
      make.round('stem', 'z', [x * 0.55, y * 0.55, h * 0.4], top - h * 0.4, 2.5);
      make.ball('flower', [x, y, top], r * 0.3, r * 0.3, h * 0.08);
    }
    for (const [x, y] of [[-0.45, 0.35], [0.45, -0.35]] as const) make.ball('leaves', [x * r, y * r, h * 0.56], r * 0.34, r * 0.18, h * 0.07);
  },
  'dried-stems': (make, { w, d, h }) => {
    const r = Math.min(w, d);
    vase(make, r * 0.6, h * 0.35);
    for (let i = 0; i < 8; i += 1) {
      const [x, y] = [Math.cos(i * 0.8) * r * 0.75, Math.sin(i * 0.8) * r * 0.75];
      make.round('stem', 'z', [x * 0.3, y * 0.3, h * 0.33], h * 0.4, 2);
      make.ball('dried', [x * 0.7, y * 0.7, h * (0.8 + (i % 2) * 0.05)], r * 0.13, r * 0.13, h * 0.13);
    }
  },
  candle: (make, { w, d, h }) => { candle(make, 0, 0, Math.min(w, d), h); },
  candles: (make, { w, d, h }) => {
    const r = Math.min(w / 3, d);
    make.box('metal', [-w, w], [-d, d], [0, 6], 3);
    candle(make, -w + r, 0, r * 0.8, h, 6);
    candle(make, 0, 0, r * 0.8, h * 0.62, 6);
    candle(make, w - r, 0, r * 0.8, h * 0.8, 6);
  },
  books: (make, { w, d, h, width }) => {
    const count = Math.max(3, Math.round(width / 32));
    const step = width / count;
    for (let i = 0; i < count; i += 1) {
      const tall = h * (1 - ((i * 7) % 5) * 0.06);
      make.box(BOOKS[(i * 5) % 3] ?? 'book1', [-w + i * step + 0.5, -w + (i + 1) * step - 0.5], [-d + ((i * 3) % 4) * d * 0.06, d], [0, tall], 2);
    }
  },
  'book-stack': (make, { w, d, h }) => {
    const step = h / 4;
    for (let i = 0; i < 4; i += 1) {
      const by = [0, 0.05, 0.12, 0.2][i] ?? 0;
      make.box(BOOKS[i % 3] ?? 'book1', [-w * (1 - by), w * (1 - by * 0.6)], [-d * (1 - by), d * (1 - by * 0.5)], [i * step, (i + 1) * step - 0.5], 2);
    }
  },
  clock: (make, { w, d, h }) => {
    const r = Math.min(w, h / 2);
    const z = h / 2;
    make.round('frame', 'y', [0, -d * 0.6, z], d * 1.6, r);
    make.round('body', 'y', [0, -d * 0.8, z], d * 0.3, r * 0.92);
    for (let i = 0; i < 12; i += 1) {
      const [x, y] = [Math.sin((i * Math.PI) / 6) * r * 0.78, Math.cos((i * Math.PI) / 6) * r * 0.78];
      make.round('grille', 'y', [x, -d * 0.9, z + y], d * 0.12, r * (i % 3 === 0 ? 0.045 : 0.025));
    }
    make.box('grille', [-r * 0.025, r * 0.025], [-d, -d * 0.88], [z, z + r * 0.66]);
    make.box('grille', [0, r * 0.46], [-d, -d * 0.88], [z - r * 0.03, z + r * 0.03]);
  },
  sculpture: (make, { w, d, h }) => {
    const r = Math.min(w, d);
    make.box('grille', [-r * 0.8, r * 0.8], [-r * 0.8, r * 0.8], [0, h * 0.1], 3);
    make.ball('body', [0, 0, h * 0.32], r * 0.85, r * 0.7, h * 0.22);
    make.ball('body', [r * 0.12, 0, h * 0.62], r * 0.62, r * 0.55, h * 0.17);
    make.ball('body', [-r * 0.08, 0, h * 0.86], r * 0.42, r * 0.4, h * 0.14);
  },
  bust: (make, { w, d, h }) => {
    const r = Math.min(w, d);
    make.box('body', [-r * 0.6, r * 0.6], [-r * 0.6, r * 0.6], [0, h * 0.16], 4);
    make.round('body', 'z', [0, 0, h * 0.16], h * 0.08, r * 0.35, r * 0.5);
    make.ball('body', [0, 0, h * 0.36], w, d * 0.62, h * 0.15);
    make.round('body', 'z', [0, 0, h * 0.44], h * 0.2, r * 0.3, r * 0.26);
    make.ball('body', [0, 0, h * 0.78], r * 0.5, r * 0.6, h * 0.22);
    make.ball('body', [0, -r * 0.58, h * 0.76], r * 0.09, r * 0.14, h * 0.05);
  },
  bowl: (make, { w, d, h }) => {
    const r = Math.min(w, d);
    make.round('vessel', 'z', [0, 0, 0], h * 0.12, r * 0.4);
    make.round('vessel', 'z', [0, 0, h * 0.12], h * 0.63, r * 0.45, r);
    for (const [x, y, k] of [[-0.35, 0.1, 0], [0.32, 0.22, 1], [0.05, -0.38, 2], [0, 0.05, 0]] as const) make.ball(k === 1 ? 'fruit2' : 'fruit', [x * r, y * r, h * 0.76], r * 0.3, r * 0.3, Math.min(h * 0.24, r * 0.3));
  },
  tray: (make, { w, d, h }) => {
    const rim = Math.min(10, w / 8, d / 8);
    make.box('wood', [-w, w], [-d, d], [0, h * 0.3], 2);
    make.box('wood', [-w, w], [-d, -d + rim], [h * 0.3, h]);
    make.box('wood', [-w, w], [d - rim, d], [h * 0.3, h]);
    make.box('wood', [-w, -w + rim], [-d + rim, d - rim], [h * 0.3, h]);
    make.box('wood', [w - rim, w], [-d + rim, d - rim], [h * 0.3, h]);
  },
  basket: (make, { w, d, h }) => {
    const r = Math.min(w, d);
    const rows = 9;
    for (let i = 0; i < rows; i += 1) make.round('weave', 'z', [0, 0, (i * h * 0.9) / rows], (h * 0.9) / rows - 1, r * (0.8 + (0.17 * i) / rows) * (i % 2 ? 0.985 : 1));
    make.round('fabric', 'z', [0, 0, h * 0.9 - 1], 3, r * 0.9);
    for (const side of [-1, 1]) make.box('weave', [side * r * 0.96 - 6, side * r * 0.96 + 6], [-r * 0.25, r * 0.25], [h * 0.86, h], 5);
  },
  lantern: (make, { w, d, h }) => {
    make.box('grille', [-w, w], [-d, d], [0, h * 0.06]);
    for (const x of [-1, 1]) for (const y of [-1, 1]) make.box('grille', x < 0 ? [-w, -w * 0.88] : [w * 0.88, w], y < 0 ? [-d, -d * 0.88] : [d * 0.88, d], [h * 0.06, h * 0.72]);
    make.box('glass', [-w * 0.92, w * 0.92], [-d * 0.92, d * 0.92], [h * 0.06, h * 0.72]);
    candle(make, 0, 0, Math.min(w, d) * 0.35, h * 0.45, h * 0.06);
    make.box('grille', [-w, w], [-d, d], [h * 0.72, h * 0.78]);
    make.round('grille', 'z', [0, 0, h * 0.78], h * 0.12, Math.min(w, d) * 0.9, Math.min(w, d) * 0.25);
    make.round('grille', 'x', [-w * 0.3, 0, h * 0.95], w * 0.6, 4);
  },
  'photo-frame': (make, { w, d, h }) => {
    make.box('frame', [-w, w], [-d, -d + 14], [0, h], 2);
    make.box('body', [-w * 0.88, w * 0.88], [-d - 1, -d], [h * 0.08, h * 0.92]);
    make.box('seat', [-w * 0.68, w * 0.68], [-d - 2, -d - 1], [h * 0.2, h * 0.8]);
    make.box('frame', [-w * 0.15, w * 0.15], [-d + 14, d], [0, h * 0.08]);
  },
  globe: (make, { w, d, h }) => {
    const r = Math.min(w, d, h * 0.42);
    make.round('wood', 'z', [0, 0, 0], h * 0.05, r * 0.65);
    make.round('gold', 'z', [0, 0, h * 0.05], Math.max(1, h - 2 * r - h * 0.05), 6);
    make.ball('sea', [0, 0, h - r], r * 0.94);
    for (const [x, y, z] of [[-0.45, -0.62, 0.25], [0.4, -0.68, -0.15], [0.55, 0.5, 0.3], [-0.5, 0.6, -0.2]] as const) make.ball('leaves', [x * r, y * r, h - r + z * r], r * 0.36, r * 0.36, r * 0.4);
  },
  'record-player': (make, { w, d, h }) => {
    make.box('wood', [-w, w], [-d, d], [0, h * 0.55], 6);
    make.round('metal', 'z', [-w * 0.15, 0, h * 0.55], h * 0.08, Math.min(w, d) * 0.8);
    make.round('grille', 'z', [-w * 0.15, 0, h * 0.63], 4, Math.min(w, d) * 0.76);
    make.round('fruit2', 'z', [-w * 0.15, 0, h * 0.63 + 4], 1, Math.min(w, d) * 0.25);
    make.round('metal', 'z', [w * 0.75, d * 0.6, h * 0.55], h * 0.3, 14);
    make.box('metal', [w * 0.75 - 4, w * 0.75 + 4], [-d * 0.4, d * 0.6], [h * 0.78, h * 0.84]);
  },

  gallery: (make, { w, d, h }) => {
    // Seven pictures that leave the same gap everywhere, as parts of the whole.
    for (const [x0, x1, z0, z1, k] of [[0, 0.3, 0.52, 1, 0], [0, 0.3, 0, 0.47, 1], [0.34, 0.66, 0.36, 1, 2], [0.34, 0.66, 0, 0.31, 0], [0.7, 1, 0.68, 1, 1], [0.7, 1, 0.3, 0.63, 2], [0.7, 1, 0, 0.25, 0]] as const) {
      const [xa, xb, za, zb] = [-w + x0 * 2 * w, -w + x1 * 2 * w, z0 * h, z1 * h];
      const rim = Math.min(12, (xb - xa) / 10);
      make.box('frame', [xa, xb], [-d + 3, d], [za, zb]);
      make.box('body', [xa + rim, xb - rim], [-d + 1, -d + 3], [za + rim, zb - rim]);
      make.box(['seat', 'art2', 'art3'][k] ?? 'seat', [xa + rim * 3.2, xb - rim * 3.2], [-d, -d + 1], [za + rim * 3.2, zb - rim * 3.2]);
    }
  },
  'mirror-round': (make, { w, d, h }) => { const r = Math.min(w, h / 2); make.round('gold', 'y', [0, -d + 3, h / 2], 2 * d - 3, r); make.round('mirror', 'y', [0, -d, h / 2], 3, r - 12); },
  'mirror-arch': (make, { w, d, h }) => {
    const spring = Math.max(1, h - w);
    make.round('gold', 'y', [0, -d + 3, spring], 2 * d - 3, w);
    make.box('gold', [-w, w], [-d + 3, d], [0, spring]);
    make.round('mirror', 'y', [0, -d, spring], 3, w - 14);
    make.box('mirror', [-w + 14, w - 14], [-d, -d + 3], [14, spring]);
  },
  'wall-hanging': (make, { w, d, h, width }) => {
    make.round('wood', 'x', [-w, 0, h - 14], width, 12);
    const strands = Math.max(7, Math.round(width / 28) | 1);
    const step = (width * 0.86) / strands;
    for (let i = 0; i < strands; i += 1) {
      const x = -w * 0.86 + (i + 0.5) * step;
      // Longest in the middle, so that it ends in a point.
      const low = h * 0.55 * (Math.abs(i - (strands - 1) / 2) / ((strands - 1) / 2));
      make.round('fabric', 'z', [x, 0, low], h - 14 - low, Math.min(step * 0.42, d));
      make.ball('fabric', [x, 0, Math.max(low, 8) + h * 0.32 * (1 - low / h)], step * 0.5, Math.min(step * 0.5, d), step * 0.5);
    }
  },
  'slat-panel': (make, { w, d, h, width }) => {
    make.box('grille', [-w, w], [d - 9, d], [0, h]);
    const count = Math.max(2, Math.round(width / 40));
    const step = width / count;
    for (let i = 0; i < count; i += 1) make.box('wood', [-w + i * step + step * 0.16, -w + (i + 1) * step - step * 0.16], [-d, d - 9], [0, h]);
  },
  wreath: (make, { w, d, h }) => {
    const r = Math.min(w, h / 2) * 0.78;
    for (let i = 0; i < 18; i += 1) {
      const a = (i * Math.PI) / 9;
      make.ball('leaves', [Math.cos(a) * r, 0, h / 2 + Math.sin(a) * r], r * 0.26, d * 0.85, r * 0.26);
      if (i % 3 === 0) make.ball('fruit2', [Math.cos(a) * r, -d * 0.8, h / 2 + Math.sin(a) * r], r * 0.07);
    }
  },
  plates: (make, { w, d, h }) => {
    for (const [x, z, k, part] of [[-0.55, 0.7, 0.5, 'body'], [0.4, 0.76, 0.42, 'art2'], [0.6, 0.32, 0.36, 'body'], [-0.12, 0.26, 0.46, 'art3']] as const) {
      const r = Math.min(w, h / 2) * k;
      make.round(part, 'y', [x * (w - r), -d * 0.4, r + z * (h - 2 * r)], d * 1.4, r * 0.7, r * 0.5);
      make.round(part, 'y', [x * (w - r), -d, r + z * (h - 2 * r)], d * 0.6, r, r * 0.7);
    }
  },
  bunting: (make, { w, d, h, width }) => {
    make.round('stem', 'x', [-w, 0, h - 5], width, 2.5);
    const count = Math.max(3, Math.round(width / 180));
    const step = width / count;
    for (let i = 0; i < count; i += 1) {
      const x = -w + (i + 0.5) * step;
      // A pennant that narrows downwards.
      for (let j = 0; j < 6; j += 1) make.box(['fruit2', 'art2', 'gold'][i % 3] ?? 'gold', [x - step * 0.4 * (1 - j / 6), x + step * 0.4 * (1 - j / 6)], [-Math.min(d, 2), Math.min(d, 2)], [(h - 5) * (1 - (j + 1) / 6), (h - 5) * (1 - j / 6)]);
    }
  },

  'hanging-plant': (make, { w, d, h }) => {
    const r = Math.min(w, d);
    make.round('metal', 'z', [0, 0, h - 12], 12, 25);
    for (const [x, y] of [[0.42, 0], [-0.21, 0.36], [-0.21, -0.36]] as const) make.round('stem', 'z', [x * r, y * r, h * 0.42], h * 0.58 - 12, 2);
    make.round('pot', 'z', [0, 0, h * 0.26], h * 0.18, r * 0.34, r * 0.52);
    make.ball('leaves', [0, 0, h * 0.47], r * 0.7, r * 0.7, h * 0.07);
    for (let i = 0; i < 7; i += 1) {
      const [x, y] = [Math.cos(i * 0.9) * r * 0.66, Math.sin(i * 0.9) * r * 0.66];
      const low = h * (0.02 + (i % 3) * 0.08);
      make.ball('leaves', [x, y, (low + h * 0.44) / 2], r * 0.18, r * 0.18, (h * 0.44 - low) / 2);
    }
  },
  'paper-lantern': (make, { w, d, h }) => {
    const r = Math.min(w, d);
    make.round('metal', 'z', [0, 0, h - 20], 20, 45);
    make.round('metal', 'z', [0, 0, Math.min(h - 21, r * 1.9)], Math.max(1, h - 20 - r * 1.9), 3);
    make.ball('shade', [0, 0, Math.min(r, h / 2)], r, r, Math.min(r, h / 2));
  },
  chandelier: (make, { w, d, h }) => {
    const r = Math.min(w, d);
    make.round('gold', 'z', [0, 0, h - 25], 25, 60);
    make.round('gold', 'z', [0, 0, h * 0.2], h * 0.8 - 25, 7);
    make.ball('gold', [0, 0, h * 0.2], r * 0.12, r * 0.12, h * 0.07);
    make.round('gold', 'x', [-r * 0.86, 0, h * 0.22], r * 1.72, 6);
    make.round('gold', 'y', [0, -r * 0.86, h * 0.22], r * 1.72, 6);
    for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      make.round('gold', 'z', [x * r * 0.86, y * r * 0.86, h * 0.2], h * 0.08, r * 0.09);
      make.round('shade', 'z', [x * r * 0.86, y * r * 0.86, h * 0.28], h * 0.2, r * 0.14, r * 0.09);
    }
  },
  'string-lights': (make, { w, d, h, width }) => {
    const count = Math.max(4, Math.round(width / 220));
    const step = width / count;
    const sag = (x: number) => h * 0.3 + h * 0.65 * (x / w) ** 2;
    for (let i = 0; i < count * 2; i += 1) {
      const x = -w + (i * step) / 2;
      make.round('stem', 'x', [x, 0, sag(x + step / 4)], step / 2, 2.5);
    }
    for (let i = 0; i < count; i += 1) { const x = -w + (i + 0.5) * step; make.ball('shade', [x, 0, sag(x) - h * 0.14], Math.min(28, d, step * 0.3), Math.min(28, d, step * 0.3), h * 0.14); }
  },
  mobile: (make, { w, d, h }) => {
    make.round('stem', 'z', [0, 0, h * 0.7], h * 0.3, 2);
    make.round('wood', 'x', [-w * 0.85, 0, h * 0.7], w * 1.7, 5);
    make.round('wood', 'y', [0, -d * 0.85, h * 0.7], d * 1.7, 5);
    for (const [x, y, z, part] of [[-0.85, 0, 0.2, 'fruit2'], [0.85, 0, 0.35, 'art2'], [0, -0.85, 0.1, 'gold'], [0, 0.85, 0.28, 'fabric']] as const) {
      make.round('stem', 'z', [x * w, y * d, h * z], h * (0.7 - z), 1.5);
      make.ball(part, [x * w, y * d, h * z], Math.min(w, d) * 0.14, Math.min(w, d) * 0.14, Math.min(h * 0.09, w * 0.14));
    }
  },
  'track-light': (make, { w, d, h, width }) => {
    make.box('grille', [-w, w], [-Math.min(d, 18), Math.min(d, 18)], [h - 20, h]);
    const count = Math.max(2, Math.round(width / 400));
    const r = Math.min(d, 38);
    for (let i = 0; i < count; i += 1) {
      const x = -w + ((i + 0.5) * width) / count;
      make.round('grille', 'z', [x, 0, h * 0.6], h * 0.4 - 20, 6);
      make.round('grille', 'z', [x, 0, h * 0.06], h * 0.56, r, r * 0.8);
      make.round('shade', 'z', [x, 0, 0], h * 0.06, r * 0.85);
    }
  },

  'rug-round': (make, { w, d, h }) => { const r = Math.min(w, d); make.round('trim', 'z', [0, 0, 0], h * 0.8, r); make.round('wool', 'z', [0, 0, 0], h, r * 0.93); },
  screen: (make, { w, d, h, width }) => {
    const count = Math.max(3, Math.round(width / 450));
    const step = width / count;
    for (let i = 0; i < count; i += 1) {
      const [x0, x1] = [-w + i * step, -w + (i + 1) * step];
      // Every other panel stands behind the last, where the hinges are.
      const y: [number, number] = i % 2 ? [0, Math.min(28, d)] : [-Math.min(28, d), 0];
      make.box('fabric', [x0 + 30, x1 - 30], [y[0] + (y[1] - y[0]) * 0.35, y[1] - (y[1] - y[0]) * 0.35], [60, h - 40]);
      for (const x of [[x0, x0 + 30], [x1 - 30, x1]] as [number, number][]) make.box('wood', x, y, [0, h]);
      for (const z of [[30, 60], [h * 0.62, h * 0.62 + 25], [h - 40, h]] as [number, number][]) make.box('wood', [x0 + 30, x1 - 30], y, z);
      if (i > 0) for (const z of [0.2, 0.8]) make.box('metal', [x0 - 10, x0 + 4], [-6, 6], [h * z, h * z + 60]);
    }
  },
  fireplace: (make, { w, d, h }) => {
    const leg = w * 0.32;
    make.box('body', [-w, -w + leg], [-d + 30, d], [0, h - 60]);
    make.box('body', [w - leg, w], [-d + 30, d], [0, h - 60]);
    make.box('body', [-w + leg, w - leg], [-d + 30, d], [h * 0.68, h - 60]);
    make.box('body', [-w - 20, w + 20], [-d, d], [h - 60, h], 6);
    make.box('grille', [-w + leg, w - leg], [d - 30, d], [0, h * 0.68]);
    make.box('grille', [-w + leg, w - leg], [-d + 30, d - 30], [0, 25]);
    for (const [x, y] of [[0, -0.1], [0, 0.3]] as const) make.round('wood', 'x', [-w * 0.42 + x, y * d, 65], w * 0.84, 38);
    for (const [x, k] of [[-0.3, 0.75], [0, 1], [0.28, 0.7]] as const) make.ball('flame', [x * w, d * 0.1, 95 + h * 0.13 * k], w * 0.1, d * 0.16, h * 0.15 * k);
  },
  cactus: (make, { w, d, h }) => {
    const r = Math.min(w, d);
    const pot = Math.min(h * 0.28, r * 1.3);
    make.round('pot', 'z', [0, 0, 0], pot, r * 0.55, r * 0.72);
    make.ball('leaves', [0, 0, pot + (h - pot) * 0.48], r * 0.36, r * 0.36, (h - pot) * 0.52);
    for (const [side, z] of [[-1, 0.42], [1, 0.58]] as const) {
      make.round('leaves', 'x', [side < 0 ? -r * 0.75 : 0, 0, pot + (h - pot) * z], r * 0.75, r * 0.16);
      make.ball('leaves', [side * r * 0.75, 0, pot + (h - pot) * (z + 0.13)], r * 0.19, r * 0.19, (h - pot) * 0.18);
    }
  },
  'coat-stand': (make, { w, d, h }) => {
    make.round('wood', 'z', [0, 0, 0], h, 20, 14);
    make.round('wood', 'x', [-w, 0, 18], w * 2, 18);
    make.round('wood', 'y', [0, -d, 18], d * 2, 18);
    for (const z of [0.82, 0.92]) {
      make.round('wood', 'x', [-w * 0.75, 0, h * z], w * 1.5, 9);
      make.round('wood', 'y', [0, -d * 0.75, h * (z - 0.04)], d * 1.5, 9);
      for (const side of [-1, 1]) { make.ball('wood', [side * w * 0.75, 0, h * z + 8], 16); make.ball('wood', [0, side * d * 0.75, h * (z - 0.04) + 8], 16); }
    }
  },
  'umbrella-stand': (make, { w, d, h }) => {
    const r = Math.min(w, d);
    make.round('vessel', 'z', [0, 0, 0], h * 0.62, r * 0.85, r);
    for (const [x, y, part] of [[-0.35, 0.2, 'fruit2'], [0.3, 0.3, 'grille'], [0.05, -0.4, 'art2']] as const) {
      make.round(part, 'z', [x * r, y * r, h * 0.62], h * 0.2, r * 0.2, r * 0.06);
      make.round('wood', 'z', [x * r, y * r, h * 0.82], h * 0.18, 9);
    }
  },
  aquarium: (make, { w, d, h }) => {
    make.box('grille', [-w, w], [-d, d], [0, h * 0.05]);
    make.box('stem', [-w + 6, w - 6], [-d + 6, d - 6], [h * 0.05, h * 0.14]);
    make.box('water', [-w + 6, w - 6], [-d + 6, d - 6], [h * 0.14, h * 0.86]);
    for (const [x, y, k] of [[-0.7, 0.3, 0.55], [-0.5, -0.2, 0.35], [0.62, 0.2, 0.6], [0.78, -0.3, 0.3]] as const) make.ball('leaves', [x * w, y * d, h * (0.14 + k * 0.45)], w * 0.05, w * 0.05, h * k * 0.45);
    for (const [x, y, z] of [[-0.15, -0.3, 0.6], [0.2, 0.1, 0.45], [0.4, -0.25, 0.7]] as const) make.ball('fruit', [x * w, y * d, h * z], w * 0.05, w * 0.018, h * 0.04);
    make.box('glass', [-w, w], [-d, d], [h * 0.05, h * 0.95]);
    make.box('grille', [-w, w], [-d, d], [h * 0.95, h]);
  },
  piano: (make, { w, d, h }) => {
    const keys = h * 0.56;
    make.box('grille', [-w, w], [d * 0.1, d], [0, h - 25], 4);
    make.box('grille', [-w, w], [0, d], [h - 25, h], 6);
    make.box('grille', [-w, w], [-d * 0.75, d * 0.1], [keys - 60, keys]);
    make.box('body', [-w + 60, w - 60], [-d * 0.72, -d * 0.1], [keys, keys + 12]);
    const step = (2 * w - 120) / 52;
    for (let i = 0; i < 51; i += 1) if (![2, 6].includes(i % 7)) make.box('grille', [-w + 60 + (i + 0.7) * step, -w + 60 + (i + 1.3) * step], [-d * 0.42, -d * 0.1], [keys + 12, keys + 22]);
    for (const side of [-1, 1]) make.box('grille', side < 0 ? [-w, -w + 55] : [w - 55, w], [-d * 0.75, d * 0.1], [0, keys + 25], 4);
    make.box('grille', [-w * 0.4, w * 0.4], [-d * 0.02, d * 0.1], [h * 0.68, h * 0.84]);
    for (const x of [-60, 0, 60]) make.box('gold', [x - 12, x + 12], [-d * 0.15, d * 0.1], [40, 50]);
  },
  'christmas-tree': (make, { w, d, h }) => {
    const r = Math.min(w, d);
    make.round('pot', 'z', [0, 0, 0], h * 0.08, r * 0.35);
    make.round('stem', 'z', [0, 0, h * 0.08], h * 0.08, r * 0.09);
    for (const [z, k] of [[0.14, 1], [0.34, 0.76], [0.54, 0.52], [0.72, 0.32]] as const) make.round('leaves', 'z', [0, 0, h * z], h * 0.25, r * k, r * k * 0.18);
    for (let i = 0; i < 14; i += 1) {
      const z = 0.2 + (i % 4) * 0.19;
      const out = r * ([0.86, 0.64, 0.42, 0.26][i % 4] ?? 0);
      make.ball(i % 2 ? 'fruit2' : 'gold', [Math.cos(i * 1.7) * out, Math.sin(i * 1.7) * out, h * z], r * 0.055);
    }
    make.ball('light', [0, 0, h * 0.98], r * 0.08, r * 0.08, h * 0.02);
  },
  throw: (make, { w, d, h }) => {
    make.box('fabric', [-w, w], [-d + 25, d - 25], [0, h], h * 0.4);
    const count = Math.max(6, Math.round((2 * w) / 45));
    for (let i = 0; i < count; i += 1) for (const y of [-d, d - 26]) make.round('fabric', 'y', [-w + ((i + 0.5) * 2 * w) / count, y, h * 0.3], 26, Math.min(4, h * 0.3));
  },
  blind: (make, { w, d, h }) => {
    make.box('body', [-w, w], [-d, d], [h - Math.min(80, h / 4), h], 6);
    make.box('fabric', [-w + 15, w - 15], [-2, 2], [18, h - Math.min(80, h / 4)]);
    make.box('body', [-w + 15, w - 15], [-9, 9], [0, 18], 3);
  },
};

const BOOKS = ['book1', 'book2', 'book3'] as const;
function vase(make: Maker, r: number, h: number) {
  make.round('vessel', 'z', [0, 0, 0], h * 0.42, r * 0.55, r);
  make.round('vessel', 'z', [0, 0, h * 0.42], h * 0.38, r, r * 0.42);
  make.round('vessel', 'z', [0, 0, h * 0.8], h * 0.2, r * 0.42, r * 0.58);
}
function candle(make: Maker, x: number, y: number, r: number, h: number, z = 0) {
  make.round('wax', 'z', [x, y, z], (h - z) * 0.88, r);
  make.round('stem', 'z', [x, y, z + (h - z) * 0.88], (h - z) * 0.03, 1);
  make.ball('flame', [x, y, z + (h - z) * 0.95], Math.min(6, r * 0.3), Math.min(6, r * 0.3), (h - z) * 0.05);
}

function door(make: Maker, part: string, x: [number, number], z: [number, number], y: number, thick: number, hinge: 'left' | 'right', name: string) {
  const move = make.move({ name, how: { kind: 'turn', axis: 'z', at: { x: hinge === 'left' ? x[0] : x[1], y, z: 0 }, angle: hinge === 'left' ? -90 : 90 }, front: { x0: x[0], x1: x[1], z0: z[0], z1: z[1] } });
  make.box(part, x, [y, y + thick], z, 6, move);
  const at = hinge === 'left' ? x[1] - 40 : x[0] + 40;
  make.round('metal', 'z', [at, y - 28, z[0] + (z[1] - z[0]) * 0.3], (z[1] - z[0]) * 0.4, 8, undefined, move);
}
function bowl(make: Maker, part: string, w: number, d: number, low: number, high: number, rim: number) {
  make.box(part, [-w, -w + rim], [-d, d], [low, high], 6);
  make.box(part, [w - rim, w], [-d, d], [low, high], 6);
  make.box(part, [-w + rim, w - rim], [-d, -d + rim], [low, high], 6);
  make.box(part, [-w + rim, w - rim], [d - rim * 2, d], [low, high], 6);
  make.box(part, [-w + rim, w - rim], [-d + rim, d - rim * 2], [low, low + (high - low) * 0.25]);
  make.round('metal', 'z', [0, 0, low + (high - low) * 0.25], 2, 22);
}
function tap(make: Maker, y: number, z: number) {
  make.round('metal', 'z', [0, y, z], 170, 12);
  make.round('metal', 'y', [0, y - 130, z + 160], 135, 10);
  make.round('metal', 'x', [12, y, z + 60], 45, 6);
}

const PICTURES = new Set<UnitKind>(['picture', 'photo-frame', 'gallery']);
const DARK = new Set<UnitKind>(['piano', 'clock', 'lantern', 'track-light', 'fireplace', 'sculpture', 'slat-panel', 'record-player', 'aquarium', 'umbrella-stand']);

export function buildUnit(kind: UnitKind, { width, depth, height }: Item['size']): Build {
  const white = kind === 'fridge' || kind === 'fridge-double' || kind === 'oven' || kind === 'dishwasher' || kind === 'hood' ? STYLES.steel : STYLES.white;
  const make = new Maker({
    body: ['Body', kind === 'basin' || kind === 'toilet' || kind === 'bath' || kind === 'shower' ? STYLES.ceramic : kind === 'floor-hatch' ? STYLES.pale : white],
    front: [kind === 'floor-hatch' ? 'Lid' : 'Front', kind === 'floor-hatch' ? STYLES.wood : white], metal: ['Metal parts', STYLES.metal], grille: [kind === 'tv' || kind === 'piano' ? 'Case' : DARK.has(kind) ? 'Dark parts' : 'Grilles and openings', DARK.has(kind) ? STYLES.black : STYLES.dim],
    glass: ['Glass', kind === 'hob' || kind === 'oven' || kind === 'microwave' ? STYLES.screen : STYLES.glass], blades: ['Blades', STYLES.wood], screen: ['Screen', STYLES.screen], mirror: ['Mirror', STYLES.mirror],
    frame: ['Frame', STYLES.dark], seat: [kind === 'curtain' ? 'Curtains' : PICTURES.has(kind) ? 'Picture' : 'Seat', kind === 'curtain' ? STYLES.linen : PICTURES.has(kind) ? STYLES.cloth : STYLES.ceramic],
    pot: ['Pot', STYLES.clay], stem: ['Stem', STYLES.dark], leaves: ['Leaves', STYLES.leaf], shade: ['Shade', STYLES.light], light: ['Light', STYLES.light],
    vessel: [kind === 'bowl' ? 'Bowl' : kind === 'umbrella-stand' ? 'Stand' : 'Vase', STYLES.stoneware], flower: ['Flowers', STYLES.blush], dried: ['Dried stems', STYLES.pale], wax: ['Candle', STYLES.cotton], flame: ['Flame', STYLES.flame],
    book1: ['Books, first colour', STYLES.sage], book2: ['Books, second colour', STYLES.linen], book3: ['Books, third colour', STYLES.clay], wood: ['Wood', STYLES.wood], gold: ['Brass', STYLES.brass], weave: ['Basket', STYLES.weave],
    fabric: [kind === 'mobile' ? 'White shape' : 'Fabric', STYLES.linen], fruit: [kind === 'aquarium' ? 'Fish' : 'Fruit', STYLES.orange], fruit2: ['Red parts', STYLES.berry], sea: ['Sea', STYLES.sea], water: ['Water', STYLES.water],
    art2: ['Second colour', STYLES.sage], art3: ['Third colour', STYLES.blush], wool: ['Rug', STYLES.wool], trim: ['Edge', STYLES.cloth],
  });
  UNITS[kind](make, { w: width / 2, d: depth / 2, h: height, width, depth });
  return make.build();
}
