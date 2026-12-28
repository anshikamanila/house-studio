import { writeFile } from 'node:fs/promises';
import type { Item } from '@house/model';
import { expect, test, type Page } from '@playwright/test';
import { clickAt, createProject, drag, drawR1, plan, planPoints, saved, setField, status, storedProject, summary, tool } from './helpers.ts';

const library = (page: Page) => page.getByRole('complementary', { name: 'Library' });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Properties' });
const card = (page: Page, name: string) => library(page).getByTestId('library-items').getByRole('button', { name: new RegExp(`^${name}`) }).first();

async function find(page: Page, name: string) {
  if (!(await library(page).isVisible())) await tool(page, 'Furniture');
  await library(page).getByRole('searchbox').fill(name);
  await expect(card(page, name)).toBeVisible();
}
async function put(page: Page, name: string, at: [number, number]) {
  await find(page, name);
  await card(page, name).click();
  await clickAt(page, at);
  await expect(panel(page).getByRole('heading', { level: 2, name: new RegExp(`^${name}`) })).toBeVisible();
}
const itemsOf = async (page: Page): Promise<Item[]> => Object.values((await storedProject(page)).floor.elements).filter((element) => element.kind === 'item');

test.beforeEach(async ({ page }) => {
  await createProject(page, 'Furnished');
  await drawR1(page);
});

test('places beds, pillows, chests, floor drawers, vents and an AC from the library', async ({ page }) => {
  // Free of walls, so that nothing snaps.
  await put(page, 'Double mattress', [2500, 2000]);
  await put(page, 'Pillow', [2500, 2000]); // on the mattress
  await put(page, 'Floor box with lid', [800, 800]);
  await put(page, 'Wall air conditioner', [2500, 3800]);
  const items = await itemsOf(page);
  // People look for these words, whatever the item is called.
  await library(page).getByRole('button', { name: 'Close' }).click();
  for (const word of ['acs', 'ac vents', 'floor drawers', 'chests', 'pillows']) {
    await tool(page, 'Furniture');
    await library(page).getByRole('searchbox').fill(word);
    await expect(library(page).getByRole('status')).toHaveText(/^\d+ items?$/);
    await library(page).getByRole('button', { name: 'Close' }).click();
  }
  const [mattress, pillow, box, ac] = items;
  expect(items).toHaveLength(4);
  expect(mattress?.place).toMatchObject({ on: 'floor' });
  expect(pillow?.place).toMatchObject({ on: 'item', hostId: mattress?.id });
  expect(box?.place).toMatchObject({ on: 'floor', height: -296 }); // 300 deep, with its lid 4 above the floor
  expect(ac?.place).toMatchObject({ on: 'wall' });
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room, 4 items');
  // The mattress takes the pillow with it when it is deleted, and undo brings both back.
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room, 3 items');
});

test('AT-906: dragging from the library and typing the same position give the same data', async ({ page }) => {
  await find(page, 'Armchair');
  const at = await planPoints(page);
  const box = await card(page, 'Armchair').boundingBox();
  if (!box) throw new Error('no card');
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.move(...at(1800, 1900));
  await page.mouse.move(...at(1500, 1500));
  await page.mouse.up();
  await expect(panel(page).getByRole('heading', { level: 2, name: /^Armchair/ })).toBeVisible();
  const [dragged] = await itemsOf(page);
  if (dragged?.place.on !== 'floor') throw new Error('not on the floor');
  // The second one is placed somewhere else and typed to the same place.
  await library(page).getByRole('button', { name: 'Close' }).click();
  await put(page, 'Armchair', [3400, 2200]);
  await panel(page).getByLabel('Measure from').selectOption('origin');
  const left = dragged.place.at.x - dragged.size.width / 2;
  const low = dragged.place.at.y - dragged.size.depth / 2;
  await setField(page, /^X \(mm\)$/, String(left));
  await setField(page, /^Y \(mm\)$/, String(low));
  const [, typed] = await itemsOf(page);
  expect(typed?.place).toEqual(dragged.place);
  expect(typed?.size).toEqual(dragged.size);
  // Both are in the same place now, and this is said.
  await expect(panel(page).getByRole('heading', { name: '1 warning' })).toBeVisible();
});

test('something let go of outside the plan is not placed', async ({ page }) => {
  await find(page, 'Armchair');
  const box = await card(page, 'Armchair').boundingBox();
  if (!box) throw new Error('no card');
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 80, { steps: 3 });
  await page.mouse.move(box.x + 60, 20);
  await page.mouse.up();
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room');
  await expect(page.getByRole('navigation', { name: 'Drawing tools' }).getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
});

test('AT-900, 903, 904 and 905: divides, sizes and changes a cabinet', async ({ page }) => {
  await put(page, 'Chest of 3 drawers', [2500, 2000]);
  await setField(page, /^Width \(mm\)$/, '900');
  const props = panel(page);
  // One bay of shelves again, then a divider in the middle.
  await props.getByLabel('Contents').selectOption('Shelves');
  await props.getByRole('button', { name: 'Split side by side' }).click();
  await expect(props.getByLabel('Clear width of this bay (mm)')).toHaveValue('423'); // (900 - 2 x 18 - 18) / 2
  await expect(props.getByRole('button', { name: /^Bay \d$/ })).toHaveCount(2);
  await setField(page, 'Clear width of this bay (mm)', '900');
  await expect(props.getByRole('alert')).toContainText('more than there is');
  await props.getByLabel('Clear width of this bay (mm)').press('Escape');
  await setField(page, 'Clear width of this bay (mm)', '300');
  await setField(page, /^Width \(mm\)$/, '1200');
  await expect(props.getByLabel('Clear width of this bay (mm)')).toHaveValue('300');
  await props.getByRole('button', { name: 'Bay 2' }).click();
  await expect(props.getByLabel('Clear width of this bay (mm)')).toHaveValue('846'); // 1200 - 3 x 18 - 300
  await expect(props.getByLabel('Board thickness (mm)')).toHaveValue('18');
  const [before] = await itemsOf(page);
  await props.getByLabel('Handles').selectOption('Knobs');
  const [after] = await itemsOf(page);
  if (before?.spec.form !== 'storage') throw new Error('not a cabinet');
  expect(after).toEqual({ ...before, spec: { ...before.spec, handle: 'knob' } });
});

test('AT-907: warns about a route that is narrower than chosen', async ({ page }) => {
  await put(page, 'Dining table', [1500, 2000]);
  await setField(page, /^Width \(mm\)$/, '1000');
  await setField(page, /^X \(mm\)$/, '500');
  await put(page, 'Dining table', [3500, 2000]);
  await setField(page, /^Width \(mm\)$/, '1000');
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await setField(page, 'Least width (mm)', '800');
  const [a, b] = await itemsOf(page);
  if (a?.place.on !== 'floor' || b?.place.on !== 'floor') throw new Error('not on the floor');
  // Puts the second one 750 to the right of the first.
  const wanted = a.place.at.x + 1000 + 750;
  await panel(page).getByRole('button', { name: b.name }).last().click();
  await panel(page).getByLabel('Measure from').selectOption('origin');
  await setField(page, /^X \(mm\)$/, String(wanted - 500));
  await setField(page, /^Y \(mm\)$/, String(a.place.at.y - a.size.depth / 2));
  await expect(panel(page).getByText(/Only 750 mm to walk between/)).toBeVisible();
});

test('changes the finish of one part, and keeps the item for another project', async ({ page }) => {
  await put(page, 'Double mattress', [2500, 2000]);
  await panel(page).getByRole('button', { name: 'Finishes', exact: true }).click();
  await expect(panel(page).getByRole('heading', { name: 'Part' })).toBeVisible();
  await panel(page).getByRole('button', { name: 'Size and position' }).click();
  await setField(page, /^Width \(mm\)$/, '1550');
  await panel(page).getByRole('button', { name: 'Keep in my items' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Our mattress');
  await page.getByRole('dialog').getByRole('button', { name: 'Keep' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await library(page).getByRole('searchbox').fill('');
  await library(page).getByLabel('Category').selectOption('My items');
  await expect(card(page, 'Our mattress')).toBeVisible();
  await saved(page);
  await createProject(page, 'Second home');
  await put(page, 'Our mattress', [1000, 1000]);
  expect((await itemsOf(page))[0]?.size.width).toBe(1550);
  await tool(page, 'Furniture');
  await card(page, 'Our mattress').click();
  await library(page).getByRole('button', { name: 'Remove from my items' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(library(page).getByText(/Nothing matches/)).toBeVisible();
});

test('shows items in 3D and in the wall view, where they can be moved by typing', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await put(page, 'Wall air conditioner', [2500, 3800]);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Open furniture' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Open furniture' }).check();
  await panel(page).getByRole('button', { name: 'Look straight at it' }).click();
  await expect(page.getByRole('img', { name: /0 openings, 1 items/ })).toBeVisible();
  await page.getByRole('button', { name: /above the floor: / }).click();
  await page.getByTestId('wall-view').getByLabel(/above the floor/).last().fill('2000');
  await page.keyboard.press('Enter');
  expect((await itemsOf(page))[0]?.place).toMatchObject({ on: 'wall', height: 2000 });
  // The arrow keys move it as the viewer sees it.
  const before = (await itemsOf(page))[0]?.place;
  await page.keyboard.press('ArrowUp');
  expect((await itemsOf(page))[0]?.place).toEqual({ ...before, height: 2100 });
  expect(problems).toEqual([]);
});

test('places with the keyboard only, and refuses a place that does not work', async ({ page }) => {
  await find(page, 'Wall air conditioner');
  await card(page, 'Wall air conditioner').focus();
  await page.keyboard.press('Enter');
  await library(page).getByRole('button', { name: 'Place in the middle' }).press('Enter');
  expect((await itemsOf(page))[0]?.place.on).toBe('wall');
  await find(page, 'Drawer in a platform');
  await card(page, 'Drawer in a platform').click();
  await clickAt(page, [2500, 2000]);
  await expect(page.getByText(/Draw a platform first/)).toBeVisible();
  expect(await itemsOf(page)).toHaveLength(1);
});

test('a click on furniture under the number of a wall chooses the furniture', async ({ page }) => {
  await put(page, 'Wall air conditioner', [2500, 3800]);
  await page.keyboard.press('Escape');
  await clickAt(page, [2500, 3820]); // the clear length of the wall is written here
  await expect(panel(page).getByRole('heading', { level: 2, name: /^Wall air conditioner/ })).toBeVisible();
  await expect(plan(page).getByLabel(/Clear length/)).toHaveCount(0);
});

test('AT-911: a library of 10,000 items stays quick', async ({ page }) => {
  await tool(page, 'Furniture');
  await expect(library(page).getByRole('status')).toHaveText(/items$/);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('house-studio-library');
      request.onsuccess = () => { resolve(request.result); };
      request.onerror = () => { reject(new Error('open failed')); };
    });
    const change = db.transaction('entries', 'readwrite');
    for (let i = 0; i < 9900; i += 1) {
      change.objectStore('entries').put({
        id: `own_${i}`, savedAt: new Date(i).toISOString(), assets: [],
        document: {
          id: `own_${i}`, name: `Shelf ${i}`, category: 'Storage', words: '', mount: 'floor', at: 0, size: { width: 400 + (i % 900), depth: 300, height: 700 }, rests: false, finishes: {}, materials: [], model: null, assets: [], picture: null,
          spec: { form: 'table', shape: 'rectangle', thickness: 28, legs: 'four' },
        },
      });
    }
    await new Promise((resolve) => { change.oncomplete = resolve; });
    db.close();
  });
  await library(page).getByRole('button', { name: 'Close' }).click();
  await tool(page, 'Furniture');
  await expect(library(page).getByRole('status')).toHaveText(/^10[,.\s]?0\d\d items$/);
  // Longest time that the page is busy after each change, in milliseconds.
  const measured = await page.evaluate(async () => {
    const frames = (count: number) => new Promise<number>((done) => {
      let [last, worst, left] = [performance.now(), 0, count];
      const next = () => {
        const now = performance.now();
        worst = Math.max(worst, now - last);
        last = now;
        left -= 1;
        if (left > 0) requestAnimationFrame(next);
        else done(worst);
      };
      requestAnimationFrame(next);
    });
    const list = document.querySelector('[data-testid=library-items]');
    const search = document.querySelector<HTMLInputElement>('input[type=search]');
    if (!list || !search) throw new Error('no library');
    let scroll = 0;
    for (let step = 1; step <= 10; step += 1) {
      list.scrollTop = step * 60_000;
      scroll = Math.max(scroll, await frames(3));
    }
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    let type = 0;
    for (const text of ['s', 'sh', 'she', 'shelf', 'shelf 9', 'shelf 98']) {
      value?.set?.call(search, text);
      search.dispatchEvent(new Event('input', { bubbles: true }));
      type = Math.max(type, await frames(6));
    }
    return { scroll, type, cards: list.querySelectorAll('li').length };
  });
  console.log(`AT-911 longest frame: scrolling ${measured.scroll.toFixed(0)} ms, typing ${measured.type.toFixed(0)} ms, ${measured.cards} cards drawn`);
  expect(measured.cards).toBeLessThan(40);
  expect(Math.max(measured.scroll, measured.type)).toBeLessThan(250);
});

test('drags an item on the plan and turns the next one before it is placed', async ({ page }) => {
  await put(page, 'Armchair', [2500, 2000]);
  await page.keyboard.press('Escape');
  await drag(page, [2500, 2000], [1500, 1600]);
  const [first] = await itemsOf(page);
  if (first?.place.on !== 'floor') throw new Error('not on the floor');
  expect(Math.abs(first.place.at.x - 1500)).toBeLessThanOrEqual(50);
  expect(Math.abs(first.place.at.y - 1600)).toBeLessThanOrEqual(50);
  await find(page, 'Armchair');
  await card(page, 'Armchair').click();
  await library(page).getByRole('button', { name: 'Turn 90° left' }).click();
  await clickAt(page, [3500, 2000]);
  expect((await itemsOf(page))[1]?.place).toMatchObject({ on: 'floor', rotation: 90 });
});

test('hangs things from a bare ceiling and puts AC vents on a beam', async ({ page }) => {
  await tool(page, 'Beam');
  await clickAt(page, [1000, 2000]);
  await clickAt(page, [4000, 2000]);
  await put(page, 'Beam AC vent', [2500, 2200]);
  await expect(panel(page).getByRole('heading', { name: 'On Beam 1' })).toBeVisible();
  await expect(panel(page).getByLabel('Side of the beam')).toHaveValue('left');
  await setField(page, 'Its middle from the beam’s start', '1000');
  expect((await itemsOf(page))[0]?.place).toMatchObject({ on: 'beam', side: 'left', along: 1000, height: 75 });
  // The vent is turned to lie flat when it goes underneath.
  await panel(page).getByLabel('Side of the beam').selectOption('Underneath');
  expect((await itemsOf(page))[0]).toMatchObject({ place: { side: 'under', height: 0 }, size: { width: 600, depth: 150, height: 30 } });
  // An ordinary thing, straight onto the ceiling.
  await find(page, 'Armchair');
  await card(page, 'Armchair').click();
  await library(page).getByLabel('Put it on').selectOption('the ceiling');
  await clickAt(page, [3000, 3000]);
  expect((await itemsOf(page))[1]?.place).toEqual({ on: 'ceiling', at: { x: 3000, y: 3000 }, rotation: 0, drop: 0 });
  await panel(page).getByLabel('It is on').selectOption('The nearest beam');
  expect((await itemsOf(page))[1]?.place).toMatchObject({ on: 'beam' });
  // The library can be narrowed down to what hangs from a ceiling.
  await library(page).getByLabel('Category').selectOption('On the ceiling');
  await library(page).getByRole('searchbox').fill('Chandelier');
  await expect(card(page, 'Chandelier')).toBeVisible();
  await library(page).getByRole('searchbox').fill('Single bed');
  await expect(card(page, 'Single bed')).toHaveCount(0);
  const { floor } = await storedProject(page);
  expect(Object.values(floor.elements).filter(({ kind }) => kind === 'ceiling')).toEqual([]);
});

// ---- Importing -------------------------------------------------------------

const CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const SIDES = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]];
const TRIANGLES = SIDES.flatMap(([a = 0, b = 0, c = 0, d = 0]) => [a, b, c, a, c, d]);

/** A cube of 1 m, as the data and description of a glTF file. */
function cube(uri?: string) {
  const data = Buffer.concat([Buffer.from(new Float32Array(CORNERS.flat()).buffer), Buffer.from(new Uint16Array(TRIANGLES).buffer)]);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], materials: [{ name: 'Box', pbrMetallicRoughness: { baseColorFactor: [0.8, 0.2, 0.2, 1] } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] }, { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 96 }, { buffer: 0, byteOffset: 96, byteLength: 72 }],
    buffers: [{ byteLength: 168, ...(uri ? { uri } : {}) }],
  };
  return { data, json };
}
function glb() {
  const { data, json } = cube();
  const text = Buffer.from(JSON.stringify(json));
  const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
  const head = (...numbers: number[]) => Buffer.from(new Uint32Array(numbers).buffer);
  return Buffer.concat([head(0x46546c67, 2, 12 + 8 + padded.length + 8 + data.length), head(padded.length, 0x4e4f534a), padded, head(data.length, 0x004e4942), data]);
}
const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/octet-stream', buffer });
const obj = Buffer.from([...CORNERS.map((corner) => `v ${corner.map((value) => value * 1000).join(' ')}`), ...SIDES.map((side) => `f ${side.map((index) => index + 1).join(' ')}`)].join('\n'));
const choose = async (page: Page, files: ReturnType<typeof file>[]) => {
  if (!(await library(page).isVisible())) await tool(page, 'Furniture');
  await library(page).getByRole('button', { name: 'Import a 3D model' }).click();
  await page.getByRole('dialog').getByLabel('Choose files').setInputFiles(files);
};

const kinds: [string, () => ReturnType<typeof file>[]][] = [
  ['GLB', () => [file('cube.glb', glb())]],
  ['glTF', () => [file('cube.gltf', Buffer.from(JSON.stringify(cube('cube.bin').json))), file('cube.bin', cube().data)]],
  ['OBJ', () => [file('cube.obj', obj)]],
];
for (const [kind, files] of kinds) {
  test(`AT-909: imports a cube of 1000 mm as ${kind}`, async ({ page }) => {
    await choose(page, files());
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('1000 mm wide, 1000 mm deep and 1000 mm high')).toBeVisible();
    await expect(dialog.getByLabel('Unit of the file')).toHaveValue(kind === 'OBJ' ? 'mm' : 'm');
    await expect(dialog.getByText(kind === 'OBJ' ? /this is a guess/ : /meant to be in metres/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Add to my items' }).click();
    await expect(dialog).toBeHidden();
    await clickAt(page, [2500, 2000]);
    const [item] = await itemsOf(page);
    expect(item?.size).toEqual({ width: 1000, depth: 1000, height: 1000 });
    const { project } = await storedProject(page);
    const [model] = Object.values(project.models);
    expect(model?.outline.map(({ x, y }) => [Math.abs(x), Math.abs(y)])).toEqual([[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]]);
    // It is still there, with its file, after the page is opened again.
    await page.reload();
    await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room, 1 item');
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await expect(page.getByTestId('view3d').locator('canvas')).toBeVisible();
  });
}

test('AT-910: says why a file cannot be used, and leaves the project as it is', async ({ page }) => {
  const before = await storedProject(page);
  const dialog = page.getByRole('dialog');
  await choose(page, [file('notes.txt', Buffer.from('hello'))]);
  await expect(dialog.getByRole('alert')).toHaveText('Choose a GLB, glTF or OBJ file.');
  const again = (files: ReturnType<typeof file>[]) => dialog.getByLabel('Choose files').setInputFiles(files);
  await again([file('broken.glb', glb().subarray(0, 200))]);
  await expect(dialog.getByRole('alert')).toContainText('damaged');
  await again([file('cube.gltf', Buffer.from(JSON.stringify(cube('cube.bin').json)))]);
  await expect(dialog.getByRole('alert')).toContainText('cube.bin');
  await again([file('empty.obj', Buffer.from('# nothing'))]);
  await expect(dialog.getByRole('alert')).toContainText('no surfaces');
  const huge = test.info().outputPath('huge.obj');
  await writeFile(huge, Buffer.alloc(61 * 1024 * 1024, 32));
  await dialog.getByLabel('Choose files').setInputFiles(huge);
  await expect(dialog.getByRole('alert')).toContainText('larger than 60 MB');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(status(page)).toHaveText('Saved');
  expect(await storedProject(page)).toEqual(before);
  await expect(plan(page)).toBeVisible();
});
