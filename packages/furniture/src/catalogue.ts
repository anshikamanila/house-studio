import type { Bay, Section } from '@house/geometry';
import type { Item, ItemSpec, MaterialId, SpecOf, UnitKind } from '@house/model';

export const CATEGORIES = ['Beds and bedding', 'Storage', 'Seating', 'Tables', 'Kitchen and laundry', 'Bathroom', 'Air and heating', 'Lighting', 'Electrics and plumbing', 'Decoration', 'Imported'] as const;
export type Category = (typeof CATEGORIES)[number];
/** What an item is put on. A platform drawer goes into the side of a raised area, and an inset item into the floor. */
export type Mount = 'floor' | 'wall' | 'ceiling' | 'beam' | 'platform' | 'inset';

export interface Definition {
  id: string;
  name: string;
  category: Category;
  /** Other words that people look for. */
  words: string;
  mount: Mount;
  /** The height of the bottom above the floor for a wall item, or how far below the ceiling the top is. */
  at: number;
  size: Item['size'];
  spec: ItemSpec;
  rests: boolean;
  finishes?: Record<string, MaterialId>;
  /** Things that come with it, on top of it. Positions are from its middle, to its right and towards its back. */
  with?: { id: string; x: number; y: number }[];
}

// ---- Cabinets --------------------------------------------------------------

export const bay = (fill: Bay['fill'] = 'open', more: Partial<Bay> = {}): Bay => ({ kind: 'bay', fill, shelves: 1, drawers: [null], door: 'none', ...more });
const drawers = (...sizes: (number | null)[]) => bay('drawers', { drawers: sizes });
const equal = (count: number) => drawers(...Array.from({ length: count }, () => null));
const shelves = (count: number, door: Bay['door'] = 'none') => bay('shelves', { shelves: count, door });
const split = (way: 'columns' | 'rows', ...parts: (Section | [number, Section])[]): Section => ({ kind: 'split', way, parts: parts.map((part) => (Array.isArray(part) ? { size: part[0], section: part[1] } : { size: null, section: part })) });

export const storage = (inside: Section, more: Partial<Omit<SpecOf<'storage'>, 'form' | 'inside'>> = {}): SpecOf<'storage'> => ({
  form: 'storage', board: 18, back: true, base: { height: 0, legs: false }, top: null, front: 'flat', gap: 3, handle: 'bar', lock: false, inside, ...more,
});
const KITCHEN = { base: { height: 100, legs: false }, top: { thickness: 30, overhang: 20 } };
const LEGS = { base: { height: 120, legs: true } };
const PLINTH = { base: { height: 60, legs: false } };

type Entry = [id: string, name: string, size: [width: number, depth: number, height: number], spec: ItemSpec, words?: string, more?: Partial<Pick<Definition, 'mount' | 'at' | 'rests' | 'with'>>];
const list = (category: Category, base: Partial<Pick<Definition, 'mount' | 'at' | 'rests'>>, entries: Entry[]): Definition[] =>
  entries.map(([id, name, [width, depth, height], spec, words = '', more]) => ({ id, name, category, words, mount: 'floor', at: 0, rests: false, size: { width, depth, height }, spec, ...base, ...more }));

const bed = (base: SpecOf<'bed'>['base'], headboard = true, rail = 280): ItemSpec => ({ form: 'bed', rail, base, headboard });
const soft = (kind: SpecOf<'soft'>['kind']): ItemSpec => ({ form: 'soft', kind });
const table = (shape: 'rectangle' | 'round' = 'rectangle', legs: SpecOf<'table'>['legs'] = 'four', thickness = 28): ItemSpec => ({ form: 'table', shape, thickness, legs });
const seat = (kind: SpecOf<'seat'>['kind'], height = 450, places = 1): ItemSpec => ({ form: 'seat', kind, seat: height, places, longEnd: 'right' });
const vent = (louvre: SpecOf<'vent'>['louvre'], flow: 'supply' | 'return' = 'supply', spacing = 20): ItemSpec => ({ form: 'vent', louvre, spacing, flow });
const unit = (kind: UnitKind): ItemSpec => ({ form: 'unit', kind });

const wall = (at: number) => ({ mount: 'wall' as const, at });
const ceiling = (at = 0) => ({ mount: 'ceiling' as const, at });
const BEAM = { mount: 'beam' as const };
const REST = { rests: true };

export const CATALOGUE: readonly Definition[] = [
  ...list('Beds and bedding', {}, [
    ['bed-single', 'Single bed', [960, 2060, 900], bed('legs'), 'frame'],
    ['bed-small-double', 'Small double bed', [1260, 2060, 950], bed('legs'), 'frame queen'],
    ['bed-double', 'Double bed', [1410, 2060, 1000], bed('legs'), 'frame'],
    ['bed-king', 'King bed', [1560, 2160, 1050], bed('legs'), 'frame'],
    ['bed-super-king', 'Super king bed', [1860, 2160, 1050], bed('legs'), 'frame'],
    ['bed-drawers', 'Bed with drawers', [1410, 2060, 1000], bed('drawers', true, 360), 'storage divan double'],
    ['bed-low', 'Low platform bed', [1700, 2160, 220], bed('panel', false, 180), 'japanese futon tatami'],
    ['bed-made-single', 'Single bed, made up', [960, 2060, 900], bed('legs'), 'mattress pillow duvet set', { with: [{ id: 'mattress-single', x: 0, y: -20 }, { id: 'pillow', x: 0, y: 720 }] }],
    ['bed-made-double', 'Double bed, made up', [1410, 2060, 1000], bed('legs'), 'mattress pillows duvet set', { with: [{ id: 'mattress-double', x: 0, y: -20 }, { id: 'pillow', x: -330, y: 720 }, { id: 'pillow', x: 330, y: 720 }] }],
    ['bed-made-king', 'King bed, made up', [1560, 2160, 1050], bed('legs'), 'mattress pillows duvet set', { with: [{ id: 'mattress-king', x: 0, y: -20 }, { id: 'pillow', x: -370, y: 770 }, { id: 'pillow', x: 370, y: 770 }] }],
    ['cot', 'Cot bed', [760, 1450, 850], bed('legs', true, 420), 'baby crib nursery'],
    ['mattress-single', 'Single mattress', [900, 2000, 220], soft('mattress'), '', REST],
    ['mattress-small-double', 'Small double mattress', [1200, 2000, 240], soft('mattress'), 'queen', REST],
    ['mattress-double', 'Double mattress', [1350, 2000, 240], soft('mattress'), '', REST],
    ['mattress-king', 'King mattress', [1500, 2100, 260], soft('mattress'), '', REST],
    ['mattress-super-king', 'Super king mattress', [1800, 2100, 260], soft('mattress'), '', REST],
    ['mattress-cot', 'Cot mattress', [700, 1400, 100], soft('mattress'), 'baby', REST],
    ['mattress-floor', 'Floor mattress', [1400, 2000, 100], soft('mattress'), 'futon shikibuton', REST],
    ['topper', 'Mattress topper', [1350, 2000, 50], soft('mattress'), '', REST],
    ['pillow', 'Pillow', [600, 400, 130], soft('pillow'), '', REST],
    ['pillow-large', 'Large pillow', [750, 500, 150], soft('pillow'), '', REST],
    ['bolster', 'Bolster', [900, 200, 200], soft('bolster'), 'long pillow', REST],
    ['duvet', 'Duvet', [1400, 1300, 90], soft('duvet'), 'quilt comforter blanket', REST],
  ]),
  ...list('Storage', {}, [
    ['chest-3', 'Chest of 3 drawers', [800, 450, 750], storage(equal(3), PLINTH), 'dresser drawers bedroom'],
    ['chest-4', 'Chest of 4 drawers', [800, 450, 1000], storage(equal(4), PLINTH), 'dresser tallboy'],
    ['chest-5', 'Tall chest of 5 drawers', [600, 450, 1200], storage(equal(5), PLINTH), 'tallboy dresser'],
    ['chest-6', 'Wide chest of 6 drawers', [1400, 480, 780], storage(split('columns', equal(3), equal(3)), PLINTH), 'dresser sideboard'],
    ['drawers-small', 'Small set of drawers', [400, 500, 600], storage(equal(3)), 'pedestal desk under', { rests: false }],
    ['drawer-single', 'Single drawer', [600, 450, 180], storage(equal(1)), 'one box', REST],
    ['drawers-desktop', 'Desktop drawers', [300, 250, 250], storage(equal(3), { handle: 'knob', board: 9 }), 'small box organiser', REST],
    ['drawer-bed', 'Under-bed drawer', [900, 600, 200], storage(equal(1), { board: 15, handle: 'cup' }), 'rolling box'],
    ['drawer-platform', 'Drawer in a platform', [900, 700, 150], storage(equal(1), { board: 12, handle: 'none' }), 'floor drawer raised step tatami storage', { mount: 'platform' }],
    ['drawer-platform-pair', 'Two drawers in a platform', [1200, 700, 300], storage(split('columns', equal(1), equal(1)), { board: 15, handle: 'cup' }), 'floor drawers raised step storage', { mount: 'platform' }],
    ['floor-box', 'Floor box with lid', [600, 600, 300], unit('floor-hatch'), 'floor drawer hatch underfloor storage trapdoor cellar', { mount: 'inset' }],
    ['floor-box-long', 'Long floor box with lid', [1200, 600, 350], unit('floor-hatch'), 'floor drawer hatch underfloor storage trapdoor', { mount: 'inset' }],
    ['blanket-chest', 'Blanket chest', [1100, 480, 500], storage(bay('open', { door: 'lift' }), { ...PLINTH, front: 'framed', handle: 'none', lock: true }), 'trunk box ottoman treasure'],
    ['wardrobe-2', 'Wardrobe with 2 doors', [1000, 600, 2100], storage(bay('rail', { door: 'pair' }), PLINTH), 'closet clothes'],
    ['wardrobe-3', 'Wardrobe with drawers', [1500, 600, 2200], storage(split('columns', [900, bay('rail', { door: 'pair' })], split('rows', shelves(3, 'left'), [600, equal(3)])), PLINTH), 'closet clothes'],
    ['wardrobe-sliding', 'Sliding-door wardrobe', [2000, 650, 2200], storage(bay('rail', { door: 'sliding' }), { ...PLINTH, handle: 'none' }), 'closet clothes'],
    ['wardrobe-open', 'Open wardrobe', [1200, 550, 2000], storage(split('columns', bay('rail', { shelves: 0 }), [400, shelves(5)])), 'closet clothes rail'],
    ['bedside', 'Bedside table', [450, 400, 520], storage(split('rows', [160, equal(1)], bay()), LEGS), 'nightstand'],
    ['bedside-2', 'Bedside with 2 drawers', [450, 400, 550], storage(equal(2), LEGS), 'nightstand'],
    ['bookcase', 'Bookcase', [800, 300, 2000], storage(shelves(5), PLINTH), 'shelves shelving'],
    ['bookcase-low', 'Low bookcase', [1200, 320, 850], storage(split('columns', shelves(2), shelves(2)), PLINTH), 'shelves shelving'],
    ['cube-shelf', 'Cube shelves', [1470, 390, 1470], storage(split('columns', shelves(3), shelves(3), shelves(3), shelves(3))), 'shelving unit grid'],
    ['shelf-wall', 'Wall shelf', [900, 220, 30], table('rectangle', 'sides', 30), 'floating shelf', wall(1400)],
    ['shelf-box', 'Wall box shelf', [900, 250, 300], storage(bay()), 'floating', wall(1300)],
    ['sideboard', 'Sideboard', [1600, 450, 750], storage(split('columns', shelves(1, 'left'), equal(3), shelves(1, 'right')), LEGS), 'credenza buffet'],
    ['media-unit', 'TV unit', [1800, 420, 480], storage(split('columns', equal(1), bay('shelves', { shelves: 1 }), equal(1)), LEGS), 'television media stand'],
    ['display', 'Glass display cabinet', [900, 400, 1900], storage(shelves(4, 'pair'), { ...PLINTH, front: 'glass', lock: true }), 'vitrine'],
    ['shoe', 'Shoe cabinet', [800, 300, 1100], storage(shelves(5, 'pair'), PLINTH), 'hall entrance'],
    ['filing', 'Filing cabinet', [460, 620, 1020], storage(equal(3), { lock: true, board: 12, handle: 'cup' }), 'office drawers'],
  ]),
  ...list('Seating', {}, [
    ['chair', 'Dining chair', [450, 500, 820], seat('chair'), ''],
    ['chair-office', 'Office chair', [640, 640, 1050], seat('office', 480), 'desk swivel'],
    ['stool', 'Stool', [360, 360, 450], seat('stool'), ''],
    ['stool-bar', 'Bar stool', [380, 380, 720], seat('stool', 720), 'counter kitchen'],
    ['bench', 'Bench', [1200, 360, 450], seat('bench', 450, 3), 'hall dining'],
    ['armchair', 'Armchair', [850, 850, 800], seat('armchair', 430), ''],
    ['sofa-2', 'Two-seat sofa', [1600, 900, 800], seat('sofa', 430, 2), 'couch settee'],
    ['sofa-3', 'Three-seat sofa', [2200, 950, 800], seat('sofa', 430, 3), 'couch settee'],
    ['sofa-corner', 'Corner sofa', [2600, 1650, 800], seat('corner', 430, 3), 'couch l-shaped sectional chaise'],
    ['pouffe', 'Pouffe', [500, 500, 400], soft('pouffe'), 'footstool ottoman'],
    ['floor-cushion', 'Floor cushion', [600, 600, 150], soft('cushion'), 'zabuton', REST],
  ]),
  ...list('Tables', {}, [
    ['table-dining-4', 'Dining table for 4', [1200, 800, 750], table(), ''],
    ['table-dining-6', 'Dining table for 6', [1800, 900, 750], table(), ''],
    ['table-round', 'Round dining table', [1100, 1100, 750], table('round', 'pedestal'), ''],
    ['table-coffee', 'Coffee table', [1100, 600, 400], table(), 'low'],
    ['table-coffee-round', 'Round coffee table', [800, 800, 380], table('round'), 'low'],
    ['table-side', 'Side table', [450, 450, 500], table('round', 'pedestal', 20), 'lamp'],
    ['table-console', 'Console table', [1200, 350, 780], table('rectangle', 'sides', 36), 'hall'],
    ['desk', 'Desk', [1400, 700, 740], table('rectangle', 'sides', 28), 'work office'],
    ['desk-small', 'Small desk', [1000, 550, 740], table(), 'work office'],
    ['table-low', 'Low floor table', [900, 900, 330], table(), 'kotatsu chabudai'],
  ]),
  ...list('Kitchen and laundry', {}, [
    ['base-cabinet', 'Base cabinet', [600, 580, 900], storage(shelves(1, 'left'), KITCHEN), 'kitchen cupboard counter'],
    ['base-cabinet-double', 'Double base cabinet', [900, 580, 900], storage(shelves(1, 'pair'), KITCHEN), 'kitchen cupboard counter'],
    ['base-drawers', 'Base cabinet with drawers', [600, 580, 900], storage(drawers(140, null, null), KITCHEN), 'kitchen cutlery counter'],
    ['base-sink', 'Sink cabinet', [800, 580, 900], storage(bay('open', { door: 'pair' }), KITCHEN), 'kitchen cupboard', { with: [{ id: 'sink', x: 0, y: 0 }] }],
    ['wall-cabinet', 'Wall cabinet', [600, 330, 720], storage(shelves(2, 'left')), 'kitchen cupboard upper', wall(1450)],
    ['wall-cabinet-double', 'Double wall cabinet', [900, 330, 720], storage(shelves(2, 'pair')), 'kitchen cupboard upper', wall(1450)],
    ['wall-cabinet-lift', 'Lift-up wall cabinet', [900, 330, 400], storage(bay('open', { door: 'lift' })), 'kitchen cupboard upper', wall(1770)],
    ['tall-cabinet', 'Larder cabinet', [600, 580, 2150], storage(split('rows', shelves(3, 'left'), [760, shelves(1, 'left')]), { base: { height: 100, legs: false } }), 'kitchen pantry tall'],
    ['island', 'Kitchen island', [1800, 900, 900], storage(split('columns', equal(3), shelves(1, 'pair'), equal(3)), KITCHEN), 'counter'],
    ['sink', 'Kitchen sink', [560, 460, 180], unit('sink'), 'basin', REST],
    ['fridge', 'Fridge-freezer', [600, 650, 1850], unit('fridge'), 'refrigerator'],
    ['fridge-double', 'Double fridge-freezer', [910, 720, 1780], unit('fridge-double'), 'refrigerator american'],
    ['oven', 'Oven', [595, 560, 595], unit('oven'), 'cooker'],
    ['hob', 'Hob', [590, 520, 10], unit('hob'), 'cooktop stove induction', REST],
    ['hood', 'Cooker hood', [600, 480, 700], unit('hood'), 'extractor', wall(1600)],
    ['dishwasher', 'Dishwasher', [598, 580, 820], unit('dishwasher'), ''],
    ['washer', 'Washing machine', [600, 600, 850], unit('washer'), 'laundry'],
    ['dryer', 'Tumble dryer', [600, 620, 850], unit('washer'), 'laundry'],
    ['microwave', 'Microwave', [480, 360, 280], unit('microwave'), '', REST],
  ]),
  ...list('Bathroom', {}, [
    ['basin', 'Wall basin', [550, 420, 150], unit('basin'), 'sink', wall(700)],
    ['basin-top', 'Countertop basin', [450, 380, 130], unit('basin'), 'sink', REST],
    ['vanity', 'Vanity unit', [800, 460, 700], storage(equal(2), { top: { thickness: 20, overhang: 0 } }), 'basin sink cabinet', { with: [{ id: 'basin-top', x: 0, y: 0 }] }],
    ['toilet', 'Toilet', [370, 660, 780], unit('toilet'), 'wc'],
    ['bath', 'Bath', [1700, 750, 560], unit('bath'), 'tub'],
    ['shower', 'Shower', [900, 900, 2050], unit('shower'), 'enclosure'],
    ['mirror', 'Mirror', [600, 25, 900], unit('mirror'), '', wall(1050)],
    ['mirror-tall', 'Full-length mirror', [500, 30, 1600], unit('mirror'), '', wall(200)],
    ['mirror-cabinet', 'Mirror cabinet', [600, 150, 700], storage(shelves(2, 'pair'), { board: 15, handle: 'none' }), 'medicine', wall(1150)],
    ['towel-radiator', 'Towel radiator', [500, 100, 1200], unit('radiator'), 'rail heater', wall(400)],
  ]),
  ...list('Air and heating', {}, [
    ['ac-split', 'Wall air conditioner', [850, 210, 290], unit('ac-split'), 'ac split indoor cooling', wall(2150)],
    ['ac-split-large', 'Large wall air conditioner', [1100, 240, 330], unit('ac-split'), 'ac split indoor cooling', wall(2100)],
    ['ac-cassette', 'Ceiling air conditioner', [840, 840, 250], unit('ac-cassette'), 'ac cassette four way', ceiling(-215)],
    ['ac-cassette-small', 'Small ceiling air conditioner', [600, 600, 250], unit('ac-cassette'), 'ac cassette compact', ceiling(-215)],
    ['ac-floor', 'Floor-standing air conditioner', [550, 350, 1800], unit('ac-floor'), 'ac tower column'],
    ['ac-portable', 'Portable air conditioner', [400, 370, 750], unit('ac-portable'), 'ac mobile'],
    ['ac-window', 'Window air conditioner', [600, 450, 400], unit('ac-window'), 'ac', wall(900)],
    ['ac-outdoor', 'Outdoor air-conditioning unit', [800, 300, 620], unit('ac-outdoor'), 'ac condenser compressor'],
    ['vent-ceiling', 'Square ceiling AC vent', [600, 600, 20], vent('grid', 'supply', 60), 'air diffuser grille duct', ceiling()],
    ['vent-ceiling-small', 'Small ceiling AC vent', [300, 300, 20], vent('level'), 'air diffuser grille duct', ceiling()],
    ['vent-slot', 'Slot AC vent', [1200, 100, 20], vent('level', 'supply', 25), 'linear air diffuser ceiling', ceiling()],
    ['vent-round', 'Round ceiling vent', [200, 200, 35], vent('round'), 'air extract bathroom', ceiling()],
    ['vent-return', 'Return-air grille', [600, 40, 400], vent('level', 'return', 25), 'ac vent duct', wall(150)],
    ['vent-wall', 'Wall AC vent', [400, 40, 200], vent('level'), 'air grille duct supply', wall(2200)],
    ['vent-beam', 'Beam AC vent', [600, 30, 150], vent('level', 'supply', 20), 'air grille duct supply bulkhead soffit side', BEAM],
    ['vent-beam-long', 'Long beam AC vent', [1200, 30, 150], vent('level', 'supply', 20), 'air grille duct supply bulkhead soffit linear slot side', BEAM],
    ['vent-beam-return', 'Beam return-air grille', [900, 30, 200], vent('level', 'return', 25), 'ac vent duct bulkhead soffit side', BEAM],
    ['vent-floor', 'Floor vent', [300, 120, 8], vent('upright', 'supply', 15), 'air register duct'],
    ['duct', 'Air duct', [1500, 250, 200], unit('duct'), 'ac ventilation trunking', ceiling()],
    ['fan-ceiling', 'Ceiling fan', [1300, 1300, 380], unit('fan-ceiling'), '', ceiling()],
    ['fan-standing', 'Standing fan', [420, 400, 1250], unit('fan-standing'), ''],
    ['purifier', 'Air purifier', [350, 250, 600], unit('purifier'), ''],
    ['radiator', 'Radiator', [1000, 100, 600], unit('radiator'), 'heater', wall(150)],
    ['water-heater', 'Water heater', [450, 450, 800], unit('water-heater'), 'boiler geyser', wall(1500)],
  ]),
  ...list('Lighting', {}, [
    ['pendant', 'Pendant lamp', [400, 400, 900], unit('pendant'), 'light', ceiling()],
    ['downlight', 'Downlight', [90, 90, 90], unit('downlight'), 'spot light recessed', ceiling(-72)],
    ['wall-light', 'Wall light', [160, 200, 220], unit('wall-light'), 'sconce lamp', wall(1650)],
    ['lamp-floor', 'Floor lamp', [400, 400, 1600], unit('lamp-floor'), 'light standing'],
    ['lamp-table', 'Table lamp', [280, 280, 450], unit('lamp-table'), 'light bedside', REST],
    ['chandelier', 'Chandelier', [800, 800, 700], unit('chandelier'), 'light pendant hanging', ceiling()],
    ['paper-lantern', 'Paper lantern', [500, 500, 800], unit('paper-lantern'), 'light pendant shade globe hanging', ceiling()],
    ['track-light', 'Track lights', [1200, 90, 200], unit('track-light'), 'spot light rail ceiling', ceiling()],
    ['string-lights', 'String lights', [3000, 60, 300], unit('string-lights'), 'fairy festoon light hanging', ceiling()],
    ['candle', 'Candle', [80, 80, 130], unit('candle'), 'light', REST],
    ['candles', 'Three candles on a tray', [330, 110, 200], unit('candles'), 'light set', REST],
    ['lantern', 'Lantern', [180, 180, 360], unit('lantern'), 'light candle', REST],
  ]),
  ...list('Electrics and plumbing', {}, [
    ['socket', 'Socket', [86, 12, 86], unit('socket'), 'outlet plug power electrical', wall(300)],
    ['socket-double', 'Double socket', [146, 12, 86], unit('socket'), 'outlet plug power electrical', wall(300)],
    ['socket-counter', 'Worktop socket', [146, 12, 86], unit('socket'), 'outlet plug power electrical kitchen', wall(1100)],
    ['switch', 'Light switch', [86, 12, 86], unit('switch'), 'electrical', wall(1100)],
    ['data', 'Data socket', [86, 12, 86], unit('data'), 'network internet ethernet tv', wall(300)],
    ['light-point', 'Ceiling light point', [100, 100, 40], unit('light-point'), 'electrical', ceiling()],
    ['water', 'Water point', [70, 60, 70], unit('water'), 'pipe supply plumbing', wall(550)],
    ['drain', 'Floor drain', [150, 150, 20], unit('drain'), 'gully plumbing', { mount: 'inset' }],
  ]),
  ...list('Decoration', {}, [
    ['tv', 'TV, 55 inch', [1230, 60, 710], unit('tv'), 'television screen', wall(950)],
    ['tv-stand', 'TV on a stand, 43 inch', [960, 60, 560], unit('tv'), 'television screen monitor', REST],
    ['rug', 'Rug', [2000, 3000, 12], soft('rug'), 'carpet'],
    ['rug-small', 'Small rug', [800, 1500, 12], soft('rug'), 'carpet mat runner'],
    ['cushion', 'Cushion', [450, 450, 140], soft('cushion'), 'pillow sofa', REST],
    ['plant', 'Large plant', [700, 700, 1500], unit('plant'), 'tree pot'],
    ['plant-small', 'Small plant', [250, 250, 350], unit('plant'), 'pot', REST],
    ['picture', 'Picture', [600, 30, 800], unit('picture'), 'frame art', wall(1250)],
    ['curtain', 'Curtains', [1800, 120, 2300], unit('curtain'), 'drapes window', wall(20)],
    ['curtain-ceiling', 'Ceiling-hung curtains', [2400, 120, 2660], unit('curtain'), 'drapes window divider', ceiling()],
    ['blind', 'Roller blind', [1200, 80, 1300], unit('blind'), 'window shade', wall(900)],
    ['vase', 'Vase', [180, 180, 300], unit('vase'), 'pot ornament', REST],
    ['vase-tall', 'Tall floor vase', [280, 280, 700], unit('vase'), 'pot ornament'],
    ['flowers', 'Vase of flowers', [300, 300, 480], unit('flowers'), 'bouquet roses', REST],
    ['dried-stems', 'Vase of dried stems', [320, 320, 800], unit('dried-stems'), 'pampas grass', REST],
    ['cactus', 'Cactus', [260, 260, 500], unit('cactus'), 'plant pot succulent', REST],
    ['hanging-plant', 'Hanging plant', [450, 450, 900], unit('hanging-plant'), 'pot trailing ivy planter', ceiling()],
    ['books', 'Row of books', [500, 170, 250], unit('books'), 'shelf', REST],
    ['book-stack', 'Stack of books', [260, 190, 130], unit('book-stack'), 'coffee table', REST],
    ['photo-frame', 'Photo frame', [150, 90, 200], unit('photo-frame'), 'picture', REST],
    ['sculpture', 'Abstract sculpture', [180, 180, 420], unit('sculpture'), 'ornament statue art', REST],
    ['bust', 'Bust', [280, 220, 420], unit('bust'), 'statue sculpture head', REST],
    ['fruit-bowl', 'Fruit bowl', [320, 320, 150], unit('bowl'), 'kitchen', REST],
    ['tray', 'Tray', [450, 300, 45], unit('tray'), 'serving coffee table', REST],
    ['globe', 'Globe', [300, 300, 420], unit('globe'), 'world map', REST],
    ['record-player', 'Record player', [430, 350, 140], unit('record-player'), 'turntable vinyl music', REST],
    ['basket', 'Woven basket', [420, 420, 380], unit('basket'), 'laundry storage blanket'],
    ['throw', 'Throw', [1000, 700, 35], unit('throw'), 'blanket bed sofa', REST],
    ['clock', 'Wall clock', [350, 45, 350], unit('clock'), 'time', wall(1700)],
    ['clock-large', 'Large wall clock', [700, 50, 700], unit('clock'), 'time', wall(1500)],
    ['picture-wide', 'Wide picture', [1200, 30, 700], unit('picture'), 'frame art landscape', wall(1300)],
    ['picture-small', 'Small picture', [300, 25, 400], unit('picture'), 'frame art', wall(1400)],
    ['gallery', 'Gallery wall', [1600, 30, 1100], unit('gallery'), 'pictures frames set art', wall(1050)],
    ['mirror-round', 'Round mirror', [700, 30, 700], unit('mirror-round'), '', wall(1200)],
    ['mirror-arch', 'Arched mirror', [700, 35, 1600], unit('mirror-arch'), 'full length', wall(150)],
    ['wall-hanging', 'Woven wall hanging', [700, 40, 1000], unit('wall-hanging'), 'macrame tapestry boho', wall(1100)],
    ['slat-panel', 'Slatted wood panel', [1200, 40, 2700], unit('slat-panel'), 'wall cladding feature acoustic', wall(0)],
    ['plates', 'Wall plates', [900, 40, 700], unit('plates'), 'dishes ceramic', wall(1300)],
    ['wreath', 'Wreath', [450, 90, 450], unit('wreath'), 'christmas door', wall(1450)],
    ['bunting', 'Bunting', [2500, 10, 220], unit('bunting'), 'party flags garland banner', wall(2150)],
    ['mobile', 'Hanging mobile', [600, 600, 700], unit('mobile'), 'nursery baby', ceiling()],
    ['rug-round', 'Round rug', [1800, 1800, 12], unit('rug-round'), 'carpet circular'],
    ['rug-runner', 'Hall runner', [700, 2600, 12], soft('rug'), 'carpet rug corridor'],
    ['screen', 'Folding screen', [1800, 60, 1750], unit('screen'), 'room divider partition'],
    ['fireplace', 'Fireplace', [1400, 350, 1150], unit('fireplace'), 'mantelpiece hearth'],
    ['coat-stand', 'Coat stand', [500, 500, 1800], unit('coat-stand'), 'hat rack hall'],
    ['umbrella-stand', 'Umbrella stand', [250, 250, 800], unit('umbrella-stand'), 'hall'],
    ['aquarium', 'Fish tank', [800, 350, 450], unit('aquarium'), 'aquarium', REST],
    ['piano', 'Upright piano', [1480, 620, 1220], unit('piano'), 'music keyboard'],
    ['christmas-tree', 'Christmas tree', [1100, 1100, 1900], unit('christmas-tree'), 'holiday'],
  ]),
];

export const definitionOf = (id: string) => CATALOGUE.find((each) => each.id === id);

/** Everything a definition can be found by, in one lower-case line. */
const lines = new WeakMap<Definition, string>();
const lineOf = (item: Definition) => {
  let line = lines.get(item);
  if (!line) lines.set(item, (line = ` ${item.name} ${item.words} ${item.category}`.toLowerCase()));
  return line;
};
/** Items with every word that was typed. Those whose name starts with the search come first. */
export function searchLibrary<D extends Definition>(items: readonly D[], text: string, category: Category | null): D[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean).map((word) => (word.length > 2 ? word.replace(/s$/, '') : word));
  const [first] = words;
  const found = items.filter((item) => (category === null || item.category === category) && words.every((word) => lineOf(item).includes(` ${word}`)));
  if (!first) return found;
  const rank = (item: D) => (item.name.toLowerCase().startsWith(first) ? 0 : ` ${item.name}`.toLowerCase().includes(` ${first}`) ? 1 : 2);
  return found.map((item) => ({ item, at: rank(item) })).sort((a, b) => a.at - b.at).map(({ item }) => item);
}
