import { readFile } from 'node:fs/promises';
import { deriveFloor } from '@house/geometry';
import { expect, test, type Page } from '@playwright/test';
import { readPointer, clickAt, createProject, drag, drawR1, plan, planPoints, row, saved, setField, storedProject, summary, tool } from './helpers.ts';

const inspector = (page: Page) => page.getByRole('complementary', { name: 'Properties' });
const notice = (page: Page) => page.getByRole('main').getByRole('alert');
const netAreas = async (page: Page) => deriveFloor((await storedProject(page)).floor).rooms.map((room) => Number((room.netArea / 1e6).toFixed(4)));

/** Makes a real PNG in the page, so no binary fixture is needed. */
async function makePng(page: Page, width: number, height: number): Promise<Buffer> {
  const base64 = await page.evaluate(([w, h]) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = 8;
    ctx.strokeRect(100, 100, w - 200, h - 200);
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  }, [width, height] as const);
  return Buffer.from(base64, 'base64');
}
const importPlan = (page: Page, buffer: Buffer, name = 'plan.png', mimeType = 'image/png') =>
  page.getByLabel('Import plan image').setInputFiles({ name, mimeType, buffer });

test.describe('drawing', () => {
  test('AT-102: a closed chain of walls makes a room', async ({ page }) => {
    await createProject(page, 'Chain');
    await tool(page, 'Wall');
    await clickAt(page, [0, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 0]);
    await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room');
    expect(await netAreas(page)).toEqual([18.24]);
  });

  test('AT-101, AT-143: typed length and angle are exact while snapping is on', async ({ page }) => {
    await createProject(page, 'Typed');
    await tool(page, 'Wall');
    await clickAt(page, [0, 0]);
    await page.mouse.move(...(await planPoints(page))(3000, 40));
    await page.keyboard.type('3000');
    await expect(page.getByLabel('Centreline length (mm)')).toHaveValue('3000');
    await page.keyboard.press('Tab');
    await page.keyboard.type('30');
    await page.keyboard.press('Enter');
    await expect(summary(page)).toContainText('1 wall,');
    const { floor } = await storedProject(page);
    expect(Object.values(floor.vertices).map(({ x, y }) => [x, y])).toEqual([[0, 0], [2598.076, 1500]]);
  });

  test('AT-103: a room with typed clear size', async ({ page }) => {
    await createProject(page, 'Room');
    await tool(page, 'Room');
    await clickAt(page, [0, 0], [3000, 3000]); // an ordinary room first, to prove the next is separate
    await clickAt(page, [6000, 0]);
    await page.mouse.move(...(await planPoints(page))(8000, 2000));
    await page.getByLabel('Clear width (mm)').fill('4800');
    await page.getByLabel('Clear depth (mm)').fill('3.8 m');
    await page.getByRole('button', { name: 'Add room', exact: true }).click();
    await expect(summary(page)).toHaveText('8 walls, 0 openings, 2 rooms');
    expect(await netAreas(page)).toEqual([18.24, 7.84]);
  });

  test('AT-108, AT-110: partitions split walls, and rooms share them', async ({ page }) => {
    await createProject(page, 'Split');
    await drawR1(page);
    await tool(page, 'Wall');
    await clickAt(page, [3000, 0], [3000, 4000]);
    await expect(summary(page)).toHaveText('7 walls, 0 openings, 2 rooms');
    await tool(page, 'Room');
    await clickAt(page, [5000, 0], [8000, 4000]);
    await expect(summary(page)).toHaveText('10 walls, 0 openings, 3 rooms');
  });

  test('AT-145: Escape stops drawing without leaving a trace', async ({ page }) => {
    await createProject(page, 'Escape');
    await tool(page, 'Wall');
    await clickAt(page, [0, 0]);
    await page.mouse.move(...(await planPoints(page))(3000, 0));
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Centreline length (mm)')).toBeHidden();
    await drawR1(page);
    await drag(page, [2500, 0], [2500, -1000], false);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await netAreas(page)).toEqual([18.24]);
  });
});

test.describe('editing', () => {
  test('AT-104, AT-105, AT-161: length edits reach the canvas, inspector, room and saved data', async ({ page }) => {
    await createProject(page, 'Lengths');
    await drawR1(page);
    await clickAt(page, [2500, 0]);
    await expect(inspector(page).getByLabel('Clear length in Room 1 (mm)')).toHaveValue('4800');
    await setField(page, 'Centreline length (mm)', '6000');
    await expect(inspector(page).getByLabel('Clear length in Room 1 (mm)')).toHaveValue('5800');
    expect(await netAreas(page)).toEqual([22.04]);

    await setField(page, 'Clear length in Room 1 (mm)', '5000');
    await expect(inspector(page).getByLabel('Centreline length (mm)')).toHaveValue('5200');
    expect(await netAreas(page)).toEqual([19]);
    await clickAt(page, [2500, 2000]);
    await expect(inspector(page).getByText('19.00 m²')).toBeVisible();
    await expect(plan(page)).toHaveAttribute('aria-label', 'Ground floor plan: 4 walls, 0 openings, 1 room');
    // The wall that moved is now where the canvas shows it.
    await clickAt(page, [5200, 2000]);
    await expect(inspector(page).getByRole('heading', { name: 'Wall', level: 2 })).toBeVisible();
  });

  test('AT-107: a triangle warns that angles change', async ({ page }) => {
    await createProject(page, 'Triangle');
    await tool(page, 'Wall');
    await clickAt(page, [0, 0], [4000, 0], [0, 3000], [0, 0]);
    await tool(page, 'Select');
    await clickAt(page, [2000, 0]);
    await expect(inspector(page).getByText('changes the angles beside it')).toBeVisible();
    await expect(inspector(page).getByLabel(/^Clear length/)).toHaveCount(0);
    await setField(page, 'Centreline length (mm)', '5000');
    const { floor } = await storedProject(page);
    expect(Object.values(floor.vertices).map(({ x, y }) => `${x},${y}`).sort()).toEqual(['0,0', '0,3000', '5000,0']);
  });

  test('AT-144: dragging a wall is one undo step', async ({ page }) => {
    await createProject(page, 'Drag');
    await drawR1(page);
    await drag(page, [5000, 2000], [6000, 2000], false);
    await expect(inspector(page).getByText('End that stays in place')).toBeVisible();
    await page.mouse.up();
    expect(await netAreas(page)).toEqual([22.04]);
    await page.getByRole('button', { name: 'Undo' }).click();
    expect(await netAreas(page)).toEqual([18.24]);
    await page.getByRole('button', { name: 'Redo' }).click();
    expect(await netAreas(page)).toEqual([22.04]);
  });

  test('AT-111: a move that crosses walls is refused with a reason', async ({ page }) => {
    await createProject(page, 'Cross');
    await drawR1(page);
    await tool(page, 'Wall');
    await clickAt(page, [3000, 0], [3000, 4000]);
    await tool(page, 'Select');
    const before = (await storedProject(page)).floor;
    await drag(page, [0, 0], [4000, 1500]);
    await expect(notice(page)).toContainText(/cross|sharp/);
    expect((await storedProject(page)).floor).toEqual(before);
  });

  test('AT-113, AT-134: delete a wall, redraw it, and the room name returns', async ({ page }) => {
    await createProject(page, 'Names');
    await drawR1(page);
    await clickAt(page, [2500, 2000]);
    await setField(page, 'Room name', 'Study');
    await clickAt(page, [2500, 0]);
    await page.keyboard.press('Delete');
    await expect(page.getByRole('dialog', { name: 'Delete 1 wall?' })).toContainText('Study will no longer be enclosed.');
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(summary(page)).toHaveText('3 walls, 0 openings, 0 rooms');
    await tool(page, 'Wall');
    await clickAt(page, [0, 0], [5000, 0]);
    await tool(page, 'Select');
    await expect(inspector(page).getByRole('button', { name: 'Study, 18.24 m²' })).toBeVisible();
  });

  test('AT-132, AT-133: a room keeps its name when resized or split', async ({ page }) => {
    await createProject(page, 'Identity');
    await drawR1(page);
    await clickAt(page, [2500, 2000]);
    await setField(page, 'Room name', 'Kitchen');
    await drag(page, [5000, 2000], [6000, 2000]);
    await tool(page, 'Wall');
    await clickAt(page, [4000, 0], [4000, 4000]);
    await tool(page, 'Select');
    await expect(inspector(page).getByRole('button', { name: /^Kitchen, / })).toBeVisible();
    await expect(inspector(page).getByRole('button', { name: /^Room 1, / })).toBeVisible();
  });
});

test.describe('doors and windows', () => {
  test('AT-122, AT-125, AT-128: place, edit, refuse and reload', async ({ page }) => {
    await createProject(page, 'Doors');
    await drawR1(page);
    await tool(page, 'Door');
    await clickAt(page, [1550, 0]);
    await expect(inspector(page).getByLabel('Distance from end A (mm)')).toHaveValue('1100');
    await setField(page, 'Distance from end A (mm)', '99');
    await expect(inspector(page).getByText('A door would not fit in its wall.')).toBeVisible();
    await setField(page, 'Distance from end A (mm)', '100');
    await inspector(page).getByRole('combobox', { name: 'Hinges' }).selectOption('Nearer end B');
    await inspector(page).getByLabel('Opens towards').selectOption('Right, looking from A to B');

    await tool(page, 'Window');
    await clickAt(page, [3000, 0]);
    await setField(page, 'Distance from end A (mm)', '900');
    await expect(inspector(page).getByText('Two openings would overlap.')).toBeVisible();
    await page.keyboard.press('Escape');

    await drag(page, [4200, 0], [4200, -1000]);
    await saved(page);
    await page.reload();
    await expect(summary(page)).toHaveText('4 walls, 2 openings, 1 room');
    const { floor } = await storedProject(page);
    expect(Object.values(floor.openings).find((opening) => opening.kind === 'door')).toMatchObject({ offset: 100, hinge: 'end', swingSide: 'right' });
    expect(Object.values(floor.vertices).map((vertex) => vertex.y).sort()).toEqual([-1000, -1000, 4000, 4000]);
  });

  test('AT-126: a partition cannot cut through a door', async ({ page }) => {
    await createProject(page, 'Blocked');
    await drawR1(page);
    await tool(page, 'Door');
    await clickAt(page, [2500, 0]);
    await tool(page, 'Wall');
    await clickAt(page, [2500, 4000], [2500, 0]);
    await expect(notice(page)).toHaveText('A door is in the way. Move or delete it first.');
    await expect(summary(page)).toHaveText('4 walls, 1 opening, 1 room');
  });
});

test.describe('view', () => {
  test('AT-140: zoom keeps the point under the pointer', async ({ page }) => {
    await createProject(page, 'Zoom');
    const box = await plan(page).boundingBox();
    if (!box) throw new Error('no plan');
    const before = await readPointer(page, box.x + 300, box.y + 200);
    const scaleBefore = await page.getByTitle('Drawing scale on a standard screen').textContent();
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -200);
    await page.keyboard.up('Control');
    await expect(page.getByTitle('Drawing scale on a standard screen')).not.toHaveText(scaleBefore ?? '');
    await page.mouse.move(box.x + 301, box.y + 200);
    const after = await readPointer(page, box.x + 300, box.y + 200);
    expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeLessThan(5);
  });

  test('AT-142: grid snapping can be turned off, and the choice is kept', async ({ page }) => {
    await createProject(page, 'Snap');
    await page.getByRole('button', { name: 'Snapping' }).click();
    for (const name of ['Corners', 'Walls', 'Alignment', '15° angles', 'Grid']) await page.getByRole('group', { name: 'Snap to' }).getByLabel(name).uncheck();
    await page.keyboard.press('Escape');
    await page.reload();
    await tool(page, 'Wall');
    await clickAt(page, [1037, 1041], [4063, 1055]);
    const { floor } = await storedProject(page);
    expect(Object.values(floor.vertices).some(({ x, y }) => x % 100 !== 0 && y % 100 !== 0)).toBe(true);
  });
});

test.describe('plan image', () => {
  test('AT-150, AT-152: import, set scale, trace and reload', async ({ page }) => {
    await createProject(page, 'Trace');
    await importPlan(page, await makePng(page, 1000, 800));
    await expect(inspector(page).getByText('Not to scale')).toBeVisible();
    // The drawn rectangle's top edge runs from pixel (100, 100) to (900, 100). Say it is 8 m.
    const { floor: before } = await storedProject(page);
    const image = before.underlay;
    if (!image) throw new Error('no image');
    const pixel = (x: number, y: number): [number, number] => [image.origin.x + x * image.mmPerPixel, image.origin.y - y * image.mmPerPixel];
    await clickAt(page, pixel(100, 100), pixel(900, 100));
    await page.getByLabel(/^Real distance between points/).fill('8 m');
    await page.getByRole('button', { name: 'Apply scale' }).click();
    await expect(inspector(page).getByText(/^To scale/)).toBeVisible();

    const { floor } = await storedProject(page);
    const scaled = floor.underlay;
    if (!scaled) throw new Error('no image');
    expect(Math.abs(scaled.mmPerPixel - 10)).toBeLessThan(0.05); // clicks land on whole screen pixels
    const at = (x: number, y: number): [number, number] => [scaled.origin.x + x * scaled.mmPerPixel, scaled.origin.y - y * scaled.mmPerPixel];
    await tool(page, 'Room');
    await clickAt(page, at(100, 700), at(900, 100));
    await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room');
    await tool(page, 'Select');
    await saved(page);
    await page.reload();
    await expect(inspector(page).getByText('plan.png')).toBeVisible();
    await expect(inspector(page).getByText('missing')).toHaveCount(0);
    const { floor: after } = await storedProject(page);
    expect(after.underlay).toEqual(scaled);
    const [width] = deriveFloor(after).walls.values();
    expect(Math.abs((width?.centreLength ?? 0) - 8000)).toBeLessThanOrEqual(100); // one grid step
  });

  test('AT-154: unsuitable files are refused and nothing changes', async ({ page }) => {
    await createProject(page, 'Bad files');
    await importPlan(page, Buffer.from('GIF89a'), 'fake.png');
    await expect(notice(page)).toContainText('Choose a PNG, JPEG or WebP image.');
    await importPlan(page, (await makePng(page, 50, 50)).subarray(0, 40), 'cut.png');
    await expect(notice(page)).toContainText('damaged');
    await importPlan(page, Buffer.alloc(25 * 1024 * 1024 + 1), 'big.png');
    await expect(notice(page)).toContainText('larger than 25 MB');
    expect((await storedProject(page)).project.assets).toEqual({});
  });

  test('AT-003, AT-004, AT-163: images follow duplicates and backups', async ({ page }) => {
    await createProject(page, 'With image');
    await drawR1(page);
    await importPlan(page, await makePng(page, 400, 300));
    await expect(inspector(page).getByText('plan.png')).toBeVisible();
    const original = await storedProject(page);
    await page.getByRole('link', { name: 'Projects' }).click();
    await row(page, 'With image').getByRole('button', { name: 'Duplicate' }).click();
    const waiting = page.waitForEvent('download');
    await row(page, 'With image').getByRole('button', { name: 'Back up' }).click();
    const download = await waiting;
    expect(download.suggestedFilename()).toBe('With image.housestudio');
    const file = await readFile(await download.path());

    await row(page, 'With image').getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete project' }).click();
    await expect(row(page, 'With image')).toHaveCount(0);
    await row(page, 'With image (copy)').getByRole('link').click();
    await expect(inspector(page).getByText('plan.png')).toBeVisible();
    await expect(inspector(page).getByText('image data is missing')).toHaveCount(0);

    await page.getByRole('link', { name: 'Projects' }).click();
    await page.getByLabel('Import backup').setInputFiles({ name: 'x.housestudio', mimeType: 'application/json', buffer: file });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('With image');
    const restored = await storedProject(page);
    expect({ ...restored.project, id: '' }).toEqual({ ...original.project, id: '' });
    await expect(inspector(page).getByText('image data is missing')).toHaveCount(0);

    await page.getByRole('link', { name: 'Projects' }).click();
    await page.getByLabel('Import backup').setInputFiles({ name: 'x.housestudio', mimeType: 'application/json', buffer: Buffer.from('{}') });
    await expect(page.getByText('This is not a House Studio backup file.')).toBeVisible();
  });

  test('a copy saved after deletion in another tab keeps its image', async ({ page, context }) => {
    await createProject(page, 'Rescue');
    await importPlan(page, await makePng(page, 400, 300));
    await expect(inspector(page).getByText('plan.png')).toBeVisible();
    await saved(page);
    const other = await context.newPage();
    await other.goto('/');
    await row(other, 'Rescue').getByRole('button', { name: 'Delete' }).click();
    await other.getByRole('button', { name: 'Delete project' }).click();
    await expect(other.getByText('No projects yet.')).toBeVisible();
    await inspector(page).getByLabel('Lock position').check();
    await page.getByRole('button', { name: 'Save as a copy' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rescue (copy)');
    await page.reload();
    await expect(inspector(page).getByText('plan.png')).toBeVisible();
    await expect(inspector(page).getByText('image data is missing')).toHaveCount(0);
  });
});

test('AT-162: the sample is an ordinary project, and new each time', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sample' }).click();
  await expect(summary(page)).toHaveText('13 walls, 9 openings, 4 rooms');
  await inspector(page).getByRole('button', { name: /^Bedroom/ }).click();
  await setField(page, 'Room name', 'Guest room');
  await saved(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'Open sample' }).click();
  await expect(inspector(page).getByRole('button', { name: /^Bedroom/ })).toBeVisible();
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('link', { name: 'Sample garden flat' })).toHaveCount(2);
});

test('AT-165: everything works offline once loaded', async ({ page, context }) => {
  await createProject(page, 'Offline');
  await context.setOffline(true);
  await drawR1(page);
  await tool(page, 'Door');
  await clickAt(page, [2500, 0]);
  await inspector(page).getByRole('button', { name: 'Close' }).click();
  await importPlan(page, await makePng(page, 300, 200));
  await saved(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'Open sample' }).click();
  await expect(summary(page)).toContainText('4 rooms');
  await context.setOffline(false);
});

test('at 740 x 830 every control is on screen, and drawing works', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 830 });
  const nothingCutOff = async () => {
    const cut = await page.evaluate(() => [...document.querySelectorAll('button, input, a, select')]
      .filter((each) => each.checkVisibility() && (each.getBoundingClientRect().right > innerWidth || each.getBoundingClientRect().left < 0))
      .map((each) => each.textContent));
    expect(cut).toEqual([]);
  };
  await createProject(page, 'Narrow');
  await nothingCutOff();
  await drawR1(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(row(page, 'Narrow')).toBeVisible();
  await nothingCutOff();
});
