import { expect, test, type Page } from '@playwright/test';
import { clickAt, createProject, drag, drawR1, saved, setField, storedProject, summary, tool, units } from './helpers.ts';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Properties' });
const view = (page: Page, name: string) => page.getByRole('group', { name: 'View', exact: true }).getByRole('button', { name, exact: true }).click();
const scene = (page: Page) => page.getByTestId('view3d').locator('canvas');
const wallView = (page: Page) => page.getByTestId('wall-view');
const press = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true }).click();
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const fact = (page: Page, label: string) => page.getByTestId('tile-count').getByText(label, { exact: true }).locator('xpath=following-sibling::*');

/** The 3D picture once it has stopped changing. */
async function still(page: Page) {
  // With four browsers drawing in software at once, opening takes about 3.5 s, and 1.7 s alone.
  await expect(scene(page)).toBeVisible({ timeout: 12_000 });
  let last = await scene(page).screenshot();
  for (let i = 0; i < 20; i += 1) {
    await page.waitForTimeout(100);
    const next = await scene(page).screenshot();
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error('The 3D view keeps changing');
}
/** Clicks down the middle of the 3D view until something of the wanted kind is selected. */
async function pickIn3d(page: Page, title: string) {
  const box = await scene(page).boundingBox();
  if (!box) throw new Error('no 3D view');
  for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.3], [0.5, 0.25], [0.5, 0.2], [0.5, 0.35], [0.3, 0.4], [0.25, 0.4], [0.7, 0.4], [0.75, 0.4], [0.5, 0.15], [0.2, 0.4], [0.8, 0.4]] as const) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    if (await panel(page).getByRole('heading', { name: title, exact: true, level: 2 }).isVisible()) return { x: box.x + box.width * fx, y: box.y + box.height * fy };
  }
  throw new Error(`Found no ${title} in 3D`);
}

test('AT-800, 802 and 804: tile a floor from the Tiles tool, count it and resize the room', async ({ page }) => {
  await createProject(page, 'Tiles');
  await drawR1(page);
  await tool(page, 'Tiles');
  await clickAt(page, [2500, 1000]);
  await panel(page).getByRole('button', { name: 'Limestone' }).click();
  await setField(page, /^Tile width/, '597');
  await setField(page, /^Tile height/, '597');
  await setField(page, 'Tiles in a box', '6');
  await expect(fact(page, 'Whole tiles')).toHaveText('35');
  await expect(fact(page, 'Cut tiles')).toHaveText('28');
  await expect(fact(page, 'Tiles with 10% spare')).toHaveText('70');
  await expect(fact(page, 'Boxes')).toHaveText('12');
  // Two measurements of the same tile in other units
  await units(page, 'Centimetres');
  await expect(panel(page).getByLabel('Tile width (cm)')).toHaveValue('59.7');
  await units(page, 'Millimetres');
  // Joints in the middle leave narrow cuts, which are pointed out and can be avoided.
  await panel(page).getByLabel('Across').selectOption({ label: 'Joint in the middle' });
  await panel(page).getByLabel('Up the plan').selectOption({ label: 'Joint in the middle' });
  await expect(panel(page).getByText('16 cut pieces are narrower than 200 mm.')).toBeVisible();
  await press(page, 'Centre for fewer narrow cuts');
  await expect(panel(page).getByLabel('Up the plan')).toHaveValue('tile');
  await panel(page).getByLabel('Across').selectOption({ label: 'Tile in the middle' });
  await press(page, 'Size and position');
  await setField(page, /^Width/, '5400');
  await press(page, 'Finishes');
  await expect(fact(page, 'Whole tiles')).toHaveText('45');
  await saved(page);
  await page.reload();
  await tool(page, 'Tiles');
  await clickAt(page, [2500, 1000]);
  await expect(fact(page, 'Whole tiles')).toHaveText('45');
  await page.getByRole('button', { name: 'Materials', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('cell', { name: 'Limestone' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download as CSV' }).click();
  expect((await download).suggestedFilename()).toBe('Tiles materials.csv');
});

test('AT-403 and 404: 2D and 3D share the selection and every change', async ({ page }) => {
  await createProject(page, 'Both');
  await drawR1(page);
  await view(page, 'Plan and 3D');
  const before = await still(page);
  await page.getByRole('button', { name: 'Fit plan' }).click();
  await clickAt(page, [2500, 0]);
  await expect(panel(page).getByRole('heading', { name: 'Wall', exact: true }).first()).toBeVisible();
  expect((await still(page)).equals(before)).toBe(false); // outlined in 3D too
  await page.keyboard.press('Escape');
  expect((await still(page)).equals(before)).toBe(true);
  await pickIn3d(page, 'Room');
  await setField(page, /^Width/, '3000');
  expect((await still(page)).equals(before)).toBe(false);
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${mod}+z`);
  expect((await still(page)).equals(before)).toBe(true);
});

test('AT-405: dragging a wall in 3D is one undo step and leaves the camera alone', async ({ page }) => {
  await createProject(page, 'Drag');
  await drawR1(page);
  await view(page, '3D');
  const before = await still(page);
  const { floor } = await storedProject(page);
  const at = await pickIn3d(page, 'Wall');
  const chosen = await still(page);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x - 30, at.y - 40, { steps: 4 });
  await page.mouse.move(at.x - 60, at.y - 80, { steps: 4 });
  await expect(page.getByTestId('bin')).toHaveCount(0); // there is no bin in this view
  await page.mouse.up();
  const moved = (await storedProject(page)).floor;
  expect(moved.vertices).not.toEqual(floor.vertices);
  for (const { x, y } of Object.values(moved.vertices)) expect([x % 100, y % 100].map(Math.abs)).toEqual([0, 0]);
  await page.keyboard.press(`${mod}+z`);
  expect((await still(page)).equals(chosen)).toBe(true);
  expect((await storedProject(page)).floor.vertices).toEqual(floor.vertices);
  await page.keyboard.press('Escape');
  expect((await still(page)).equals(before)).toBe(true);
});

test('AT-406: walk inside, stop at the wall and return to the same camera', async ({ page }) => {
  await createProject(page, 'Walk');
  await drawR1(page);
  // Something to see: close to a blank wall every step looks the same.
  await tool(page, 'Window');
  await clickAt(page, [5000, 2000]);
  await page.keyboard.press('Escape');
  await view(page, '3D');
  const before = await still(page);
  await page.getByRole('button', { name: 'Walk inside' }).click();
  const first = await still(page);
  await page.keyboard.down('w');
  await page.waitForTimeout(400);
  await page.keyboard.up('w');
  const nearer = await still(page);
  expect(nearer.equals(first)).toBe(false);
  await page.keyboard.down('w');
  await page.waitForTimeout(2500);
  const stopped = await still(page); // still held down, but the wall is in the way
  await page.keyboard.up('w');
  expect(stopped.equals(nearer)).toBe(false);
  await expect(page.getByRole('navigation', { name: 'Drawing tools' }).getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true'); // W did not choose the Wall tool
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Walk inside' })).toBeVisible();
  expect((await still(page)).equals(before)).toBe(true);
});

test('AT-500, 502 and 504: look straight at a wall, set a window exactly, and return', async ({ page }) => {
  await createProject(page, 'Straight');
  await drawR1(page);
  await view(page, '3D');
  const before = await still(page);
  await view(page, 'Plan');
  await clickAt(page, [2500, 4000]);
  await view(page, 'Wall');
  await expect(wallView(page).getByRole('button', { name: 'Clear length of the wall: 4800 mm' })).toBeVisible();
  await tool(page, 'Window');
  const box = await wallView(page).boundingBox();
  if (!box) throw new Error('no wall view');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(panel(page).getByRole('heading', { name: 'Opening', exact: true })).toBeVisible();
  const type = async (label: RegExp, value: string) => {
    await wallView(page).getByRole('button', { name: label }).click();
    await wallView(page).getByRole('textbox').fill(value);
    await page.keyboard.press('Enter');
    await expect(wallView(page).getByRole('textbox')).toHaveCount(0);
  };
  await type(/^Space left of the window/, '750');
  await type(/^Height above the floor/, '1000');
  await type(/^Height of the window/, '1100');
  await type(/^Width of the window/, '1500');
  await expect(wallView(page).getByRole('button', { name: 'Space left of the window: 750 mm' })).toBeVisible();
  const stored = async () => Object.values((await storedProject(page)).floor.openings)[0];
  expect(await stored()).toMatchObject({ sill: 1000, height: 1100, width: 1500 });
  // Dragging it moves it in both directions, on the grid.
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const first = await stored();
  await page.mouse.move(middle.x - 100, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x - 60, middle.y - 20, { steps: 4 });
  await page.mouse.up();
  const dragged = await stored();
  expect(dragged?.offset).not.toBe(first?.offset);
  await page.keyboard.press(`${mod}+z`);
  expect(await stored()).toEqual(first);
  // AT-503: the other side is a mirror image. Its left space is what is right of the window here.
  await page.getByRole('button', { name: 'Other side' }).click();
  await expect(wallView(page).getByRole('button', { name: /^Width of the window: 1500 mm/ })).toBeVisible();
  expect(await stored()).toEqual(first);
  await page.getByRole('button', { name: 'Other side' }).click();
  await page.getByRole('button', { name: 'Wall to the right' }).click();
  await expect(wallView(page).getByRole('button', { name: 'Clear length of the wall: 3800 mm' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to 3D' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${mod}+z`);
  for (let i = 0; i < 4; i += 1) await page.keyboard.press(`${mod}+z`);
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room');
  await page.keyboard.press('Escape');
  expect((await still(page)).equals(before)).toBe(true);
});

test('AT-700, 703 and 705: paint one side, by HEX, then every wall; add a tiled strip', async ({ page }) => {
  await createProject(page, 'Paint');
  await drawR1(page);
  await tool(page, 'Finishes');
  await clickAt(page, [2500, 0]);
  await setField(page, /^Your own colour$/, '#1560CC');
  await expect(panel(page).getByText('#1560CC, RGB 21, 96, 204')).toBeVisible();
  let { floor } = await storedProject(page);
  const painted = () => Object.values(floor.walls).flatMap((wall) => [wall.left.finish, wall.right.finish]).filter((finish) => finish?.materialId === 'material_paint-1560cc').length;
  expect(painted()).toBe(1);
  await press(page, 'Use on every wall of this room');
  ({ floor } = await storedProject(page));
  expect(painted()).toBe(4);
  await press(page, 'Add tiled strip');
  await setField(page, /^Starts at/, '850');
  await setField(page, /^Strip height/, '500');
  await expect(panel(page).getByRole('button', { name: 'Strip from 850 mm to 1350 mm' })).toBeVisible();
  // 4800 x 500 with 300 tiles and 2 mm joints, from the floor of the strip: 15 whole across, one whole row.
  await expect(fact(page, 'Area')).toHaveText('2.40 m²');
  await saved(page);
  await page.reload();
  ({ floor } = await storedProject(page));
  expect(painted()).toBe(4);
  expect(Object.values(floor.walls).flatMap((wall) => [...wall.left.bands, ...wall.right.bands])).toMatchObject([{ bottom: 850, height: 500, finish: { kind: 'tiles' } }]);
});

test('AT-706: a picture becomes a material, and stays after a reload', async ({ page }) => {
  await createProject(page, 'Picture');
  await drawR1(page);
  await tool(page, 'Finishes');
  await clickAt(page, [2500, 1000]);
  const bytes = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 80;
    canvas.height = 40;
    const ctx = canvas.getContext('2d');
    if (ctx) { ctx.fillStyle = '#c04020'; ctx.fillRect(0, 0, 80, 40); }
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  });
  await panel(page).getByLabel('Add a picture of a material').setInputFiles({ name: 'Red tile.png', mimeType: 'image/png', buffer: Buffer.from(bytes, 'base64') });
  await expect(panel(page).getByText('Your picture')).toBeVisible();
  await press(page, 'Edit');
  await page.getByLabel(/^Pattern width/).fill('30 cm');
  await page.getByRole('button', { name: 'Save everywhere' }).click();
  await saved(page);
  await page.reload();
  const { project } = await storedProject(page);
  expect(Object.values(project.materials).find((material) => material.look === 'photo')).toMatchObject({ name: 'Red tile', repeat: { width: 300, height: 300 }, colour: '#c04020' });
  await tool(page, 'Finishes');
  await clickAt(page, [2500, 1000]);
  await expect(panel(page).getByRole('button', { name: 'Red tile' }).first()).toHaveAttribute('aria-pressed', 'true');
});

test('AT-708: several rooms take one floor, and a door takes a colour', async ({ page }) => {
  await createProject(page, 'Several');
  await drawR1(page);
  await tool(page, 'Wall');
  await clickAt(page, [2000, 0], [2000, 4000]);
  await page.keyboard.press('Escape');
  await tool(page, 'Select');
  await expect(summary(page)).toHaveText('7 walls, 0 openings, 2 rooms');
  await clickAt(page, [1000, 1000]);
  await page.keyboard.down('Shift');
  await clickAt(page, [3500, 1000]);
  await page.keyboard.up('Shift');
  await press(page, 'Finishes');
  await panel(page).getByRole('group', { name: 'Finish', exact: true }).getByRole('button', { name: 'Material', exact: true }).click();
  await press(page, 'Walnut');
  const { floor } = await storedProject(page);
  expect(Object.values(floor.rooms).map((room) => room.floorFinish?.materialId)).toEqual(['material_starter-walnut', 'material_starter-walnut']);
  await page.keyboard.press('Escape');
  await tool(page, 'Door');
  await clickAt(page, [3500, 0]);
  await press(page, 'Finishes');
  await press(page, 'Walnut');
  expect(Object.values((await storedProject(page)).floor.openings)[0]?.materialId).toBe('material_starter-walnut');
});

test('a wall dragged beside a tiled room keeps the plan and the panel together', async ({ page }) => {
  await createProject(page, 'Live');
  await drawR1(page);
  await tool(page, 'Tiles');
  await clickAt(page, [2500, 1000]);
  await panel(page).getByRole('group', { name: 'Finish', exact: true }).getByRole('button', { name: 'Tiles' }).click();
  const area = await fact(page, 'Area').textContent();
  await tool(page, 'Select');
  await page.keyboard.press('Escape');
  await drag(page, [5000, 2000], [6000, 2000]);
  await tool(page, 'Tiles');
  await clickAt(page, [2500, 1000]);
  await expect(fact(page, 'Area')).not.toHaveText(area ?? '');
});

test('in a small window nothing covers the 3D controls or cuts off the tools', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 600 });
  await createProject(page, 'Small');
  await drawR1(page);
  await tool(page, 'Finishes');
  await clickAt(page, [2500, 1000]);
  await view(page, '3D');
  await expect(page.getByRole('toolbar', { name: 'Selection' })).toBeVisible();
  await page.getByRole('button', { name: 'Walk inside' }).click(); // fails if the toolbar lies over it
  await expect(page.getByRole('button', { name: 'Leave walk' })).toBeVisible();
  await expect(page.getByText('Click a room to')).toBeHidden();
});
