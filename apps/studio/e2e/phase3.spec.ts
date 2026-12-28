import { expect, test, type Page } from '@playwright/test';
import { clickAt, createProject, drag, drawR1, plan, planPoints, setField, storedProject, summary, tool, units } from './helpers.ts';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const panel = (page: Page) => page.getByRole('complementary', { name: 'Properties' });
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selection' });
const menu = (page: Page) => page.getByRole('menu', { name: 'Actions' });
const net = (page: Page) => panel(page).getByText('Net area').locator('xpath=following-sibling::*');
const offsets = async (page: Page) => Object.values((await storedProject(page)).floor.openings).map((opening) => opening.offset);
/** Places an opening with its middle at a point, then leaves it selected. */
const place = async (page: Page, kind: 'Door' | 'Window', x: number, y: number) => {
  await tool(page, kind);
  await clickAt(page, [x, y]);
};
/** Clicks somewhere that has nothing under it. */
const clear = (page: Page) => page.keyboard.press('Escape');
const at = async (page: Page, x: number, y: number) => (await planPoints(page))(x, y);

test('AT-301: a room from typed feet, without touching the plan', async ({ page }) => {
  await createProject(page, 'Feet');
  await units(page, 'Feet and inches');
  await page.getByRole('button', { name: 'Add room by size' }).click();
  await page.getByLabel(/^Room length/).fill('14');
  await page.getByLabel(/^Room width/).fill("12'");
  await page.getByLabel(/^Thickness of walls/).fill('200 mm');
  await page.getByRole('button', { name: 'Add room', exact: true }).click();
  await expect(net(page)).toHaveText('168.00 ft²');
  const { floor } = await storedProject(page);
  const xs = Object.values(floor.vertices).map((vertex) => vertex.x);
  const ys = Object.values(floor.vertices).map((vertex) => vertex.y);
  expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(4467.2, 3);
  expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(3857.6, 3);
});

test('AT-302: changing the unit and visiting every field changes nothing', async ({ page }) => {
  await createProject(page, 'Units');
  await drawR1(page);
  const wall = await at(page, 2500, 0); // the pointer readout changes with the unit
  await page.mouse.click(...wall);
  const before = (await storedProject(page)).floor;
  for (const label of ['Feet and inches', 'Inches', 'Centimetres', 'Metres', 'Millimetres']) {
    await panel(page).getByRole('button', { name: 'Close' }).click();
    await units(page, label);
    await page.mouse.click(...wall);
    const fields = panel(page).locator('input:not([type=radio])');
    for (let i = 0; i < await fields.count(); i += 1) {
      await fields.nth(i).focus();
      await page.keyboard.press('Enter');
    }
    await expect(panel(page).getByRole('alert')).toHaveCount(0);
  }
  expect((await storedProject(page)).floor).toEqual(before);
});

test('AT-303 and 304: a room from a list of walls', async ({ page }) => {
  await createProject(page, 'List');
  await page.getByRole('button', { name: 'Add room by size' }).click();
  await page.getByLabel('Shape').selectOption({ label: 'List of walls and angles' });
  await page.getByRole('button', { name: 'Add wall' }).click();
  await page.getByRole('button', { name: 'Add wall' }).click();
  for (const [index, length] of [6000, 3000, 3000, 2000, 3000, 4980].entries()) await page.getByLabel(`Length of wall ${index + 1}`).fill(String(length));
  await page.getByLabel('Angle after wall 3').fill('90');
  await page.getByLabel('Angle after wall 3').fill('270');
  await page.getByLabel('Lengths are measured').selectOption({ label: 'Along the middle of the walls' });
  await expect(page.getByText('Closing gap: 20 mm')).toBeVisible();
  await page.getByRole('button', { name: 'Add room', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('20 mm from the start');
  await expect(summary(page)).toHaveText('0 walls, 0 openings, 0 rooms');
  await page.getByLabel('Length of wall 6').fill('5000');
  await page.getByRole('button', { name: 'Add room', exact: true }).click();
  await expect(net(page)).toHaveText('21.84 m²');
});

test('AT-305: typing over a dimension on the plan', async ({ page }) => {
  await createProject(page, 'Dimension');
  await drawR1(page);
  // The bottom wall's clear length sits 11 pixels above its inside face, which is at y = 100.
  const [x, y] = await at(page, 2500, 100);
  await page.mouse.click(x, y - 11);
  const field = page.getByLabel('Clear length (mm)');
  await expect(field).toHaveValue('4800');
  await field.fill('5 m');
  await field.press('Enter');
  await expect(field).toHaveCount(0);
  await clickAt(page, [2000, 2500]);
  await expect(net(page)).toHaveText('19.00 m²');
});

test('AT-306: centring a window, and setting its distance from a corner', async ({ page }) => {
  await createProject(page, 'Window');
  await drawR1(page);
  await place(page, 'Window', 1500, 0);
  await page.getByRole('button', { name: 'Centre on wall' }).click();
  expect(await offsets(page)).toEqual([1900]);
  await setField(page, /^Towards end A/, '600');
  expect(await offsets(page)).toEqual([700]);
});

test('AT-310: click, Shift-click, double-click and Escape', async ({ page }) => {
  await createProject(page, 'Select');
  await drawR1(page);
  await page.getByLabel('Dimensions').uncheck();
  await clickAt(page, [2500, 0]);
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Wall');
  await page.keyboard.down('Shift');
  await clickAt(page, [2500, 4000]);
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('2 items');
  await clickAt(page, [2500, 0]);
  await page.keyboard.up('Shift');
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Wall');
  const [x, y] = await at(page, 5000, 2000);
  await page.mouse.dblclick(x, y);
  await expect(panel(page).getByLabel(/^Clear length in/)).toBeFocused();
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room');
  await page.keyboard.press('Escape');
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Wall');
  await page.keyboard.press('Escape');
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveCount(0);
});

test('AT-311 to 312: selection boxes, filters and select all', async ({ page }) => {
  await createProject(page, 'Box');
  await drawR1(page);
  await place(page, 'Window', 1500, 0);
  await place(page, 'Door', 3500, 0);
  await clear(page);
  await drag(page, [-400, -400], [5400, 800]);
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('3 items');
  await drag(page, [5400, 800], [-400, -400]);
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('5 items');
  await page.getByRole('button', { name: 'Items', exact: true }).click();
  for (const name of ['Select walls', 'Select doors', 'Select rooms']) await page.getByLabel(name).uncheck();
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${mod}+a`);
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Opening');
  await expect(panel(page).getByLabel(/^Sill height/)).toHaveValue('900');
  await expect(page.getByRole('button', { name: 'Items (limited)' })).toBeVisible();
});

test('AT-321: duplicating a room by a typed distance', async ({ page }) => {
  await createProject(page, 'Duplicate');
  await drawR1(page);
  await clickAt(page, [2000, 2500]);
  await page.getByLabel(/^Right by/).fill('6000');
  await panel(page).getByRole('button', { name: 'Duplicate' }).click();
  await expect(summary(page)).toHaveText('8 walls, 0 openings, 2 rooms');
  await expect(net(page)).toHaveText('18.24 m²');
  await page.getByRole('button', { name: 'Undo' }).first().click();
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room');
});

test('AT-322 and 324: spacing windows evenly, and changing walls together', async ({ page }) => {
  await createProject(page, 'Together');
  await drawR1(page);
  for (const [x, offset] of [[700, 100], [1700, 900], [4300, 3000]] as const) {
    await place(page, 'Window', x, 0);
    await setField(page, /^Width \(mm\)$/, '600');
    await setField(page, 'Distance from end A (mm)', String(offset));
    await clear(page);
  }
  await drag(page, [-400, -400], [5400, 800]);
  await clickAt(page, [-1000, -1000]);
  await page.getByRole('button', { name: 'Items', exact: true }).click();
  await page.getByLabel('Select walls').uncheck();
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${mod}+a`);
  await panel(page).getByRole('button', { name: 'Space evenly across' }).click();
  expect((await offsets(page)).sort((a, b) => a - b)).toEqual([100, 1550, 3000]);

  await clear(page);
  await page.getByRole('button', { name: 'Items (limited)' }).click();
  await page.getByLabel('Select walls').check();
  await page.getByLabel('Select windows').uncheck();
  await page.keyboard.press('Escape');
  await clickAt(page, [2500, 4000]);
  await setField(page, 'Height (mm)', '1200');
  await page.keyboard.press(`${mod}+a`);
  await expect(panel(page).getByLabel('Height (mm)', { exact: true })).toHaveAttribute('placeholder', 'Mixed');
  await setField(page, 'Thickness (mm)', '100');
  const walls = Object.values((await storedProject(page)).floor.walls);
  expect(walls.map((wall) => wall.thickness)).toEqual([100, 100, 100, 100]);
  expect(walls.map((wall) => wall.height).sort()).toEqual([1200, 2700, 2700, 2700]);
});

test('AT-323 and 325: groups and locks', async ({ page }) => {
  await createProject(page, 'Groups');
  await drawR1(page);
  await clickAt(page, [2500, 0]);
  await page.keyboard.press('l');
  await expect(panel(page).getByText('This is locked.')).toBeVisible();
  await drag(page, [5000, 2000], [5600, 2000]);
  await expect(page.getByText('This would change a locked wall. Unlock it first.')).toBeVisible();
  await clickAt(page, [2500, 0]);
  await bar(page).getByRole('button', { name: 'Unlock' }).click();
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.press(`${mod}+g`);
  await clear(page);
  await clickAt(page, [5000, 1200]);
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('4 items');
  await setField(page, 'Group name', 'Shell');
  await page.keyboard.press(`${mod}+Shift+G`);
  await expect(panel(page).getByLabel('Group name')).toHaveCount(0);
  expect((await storedProject(page)).floor.groups).toEqual({});
});

test('AT-330: every way to delete does the same, with Undo', async ({ page }) => {
  await createProject(page, 'Delete');
  await drawR1(page);
  await place(page, 'Window', 2500, 0);
  const ways = [
    () => page.keyboard.press('Delete'),
    () => page.keyboard.press('Backspace'),
    () => bar(page).getByRole('button', { name: 'Delete' }).click(),
    async () => {
      const [x, y] = await at(page, 2500, 0);
      await page.mouse.click(x, y, { button: 'right' });
      await menu(page).getByRole('menuitem', { name: 'Delete' }).click();
    },
    async () => {
      const box = await plan(page).boundingBox();
      if (!box) throw new Error('no plan');
      await page.mouse.move(...await at(page, 2500, 0));
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 200, box.y + box.height - 100);
      await expect(page.getByTestId('bin')).toBeVisible();
      await page.mouse.move(box.x + box.width - 60, box.y + box.height - 40);
      await page.mouse.up();
    },
  ];
  for (const way of ways) {
    await clear(page);
    await clear(page);
    await clickAt(page, [2500, 0]);
    await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Opening');
    await way();
    await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room');
    const message = page.getByRole('status').filter({ hasText: 'Deleted 1 window' });
    await message.getByRole('button', { name: 'Undo' }).click();
    await expect(summary(page)).toHaveText('4 walls, 1 opening, 1 room');
    await expect(message).toHaveCount(0);
  }
});

test('AT-331: asks before deleting a room, and says what goes', async ({ page }) => {
  await createProject(page, 'Ask');
  await drawR1(page);
  await clickAt(page, [2000, 2500]);
  await page.keyboard.press('Delete');
  const dialog = page.getByRole('dialog', { name: 'Delete Room 1?' });
  await expect(dialog).toContainText('This deletes 4 walls.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room');
  await page.keyboard.press('Delete');
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(summary(page)).toHaveText('0 walls, 0 openings, 0 rooms');
});

test('AT-333: copy and paste, and a wall that is too short', async ({ page }) => {
  await createProject(page, 'Paste');
  await drawR1(page);
  await place(page, 'Door', 2500, 0);
  await page.keyboard.press(`${mod}+c`);
  await clickAt(page, [2500, 4000]);
  await page.keyboard.press(`${mod}+v`);
  await expect(summary(page)).toHaveText('4 walls, 2 openings, 1 room');
  await tool(page, 'Wall');
  await clickAt(page, [6500, 1000]);
  await page.keyboard.type('700');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await panel(page).getByRole('button', { name: /^Wall 5/ }).click();
  await page.keyboard.press(`${mod}+v`);
  await expect(page.getByText('700 mm of usable length')).toBeVisible();
});

test('AT-334: the menu, toolbar and shortcut list agree', async ({ page }) => {
  await createProject(page, 'Lists');
  await drawR1(page);
  await place(page, 'Door', 2500, 0);
  await bar(page).getByRole('button', { name: 'More' }).click();
  const inMenu = await menu(page).getByRole('menuitem').evaluateAll((items) => items.map((item) => item.firstChild?.textContent ?? ''));
  await page.keyboard.press('ArrowDown');
  await expect(menu(page).getByRole('menuitem').nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect(bar(page)).toBeVisible();
  const inBar = await bar(page).getByRole('button').allTextContents();
  expect(inMenu).toEqual(expect.arrayContaining(inBar.filter((name) => name !== 'More')));
  await page.keyboard.press('?');
  const list = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  for (const name of inMenu) await expect(list.locator('dt').getByText(name, { exact: true })).toBeVisible();
  await list.getByLabel('Search').fill('hinge');
  await expect(list.locator('dt')).toHaveText(['Swap hinge side']);
  await list.getByRole('button', { name: 'Close' }).click();
  await page.keyboard.press('h');
  expect(Object.values((await storedProject(page)).floor.openings)).toMatchObject([{ hinge: 'end' }]);
});

test('AT-X5: arrow keys, turning, reload, undo and versions keep exact data', async ({ page }) => {
  await createProject(page, 'Round trip');
  await drawR1(page);
  await place(page, 'Door', 2500, 0);
  const before = (await storedProject(page)).floor;
  await clear(page);
  await clickAt(page, [2000, 2500]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Alt+ArrowUp');
  await page.keyboard.press('Shift+<');
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.press(`${mod}+g`);
  const after = (await storedProject(page)).floor;
  expect(after).not.toEqual(before);
  const undo = page.getByRole('button', { name: 'Undo' }).first();
  for (let i = 0; i < 4; i += 1) await undo.click();
  expect((await storedProject(page)).floor).toEqual(before);
  for (let i = 0; i < 4; i += 1) await page.getByRole('button', { name: 'Redo' }).click();
  expect((await storedProject(page)).floor).toEqual(after);

  const versions = page.getByRole('dialog', { name: 'Versions' });
  await page.getByRole('button', { name: 'Versions' }).click();
  await versions.getByLabel('Save the current plan as').fill('Turned');
  await versions.getByRole('button', { name: 'Save version' }).click();
  await expect(versions.getByRole('listitem').filter({ hasText: 'Turned' })).toBeVisible();
  await versions.getByRole('button', { name: 'Close' }).click();
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.press('Delete');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(summary(page)).toHaveText('0 walls, 0 openings, 0 rooms');
  await page.getByRole('button', { name: 'Versions' }).click();
  await versions.getByRole('button', { name: /Preview/ }).first().click();
  await page.getByRole('button', { name: 'Restore this version' }).click();
  await expect(summary(page)).toHaveText('4 walls, 1 opening, 1 room');
  expect((await storedProject(page)).floor).toEqual(after);
  await page.reload();
  await expect(summary(page)).toHaveText('4 walls, 1 opening, 1 room');
  expect((await storedProject(page)).floor).toEqual(after);
});

test('measures between corners', async ({ page }) => {
  await createProject(page, 'Measure');
  await drawR1(page);
  await tool(page, 'Measure');
  await clickAt(page, [0, 0], [5000, 4000]);
  // The diagonal of 5000 by 4000.
  await expect(page.getByTestId('measure')).toHaveText('6403.1 mmAcross 5000 mmUp 4000 mm');
});
