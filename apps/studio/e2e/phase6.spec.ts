import type { ElementOf } from '@house/model';
import { expect, test, type Page } from '@playwright/test';
import { clickAt, createProject, drag, drawR1, plan, saved, setField, storedProject, summary, tool } from './helpers.ts';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Properties' });
const view = (page: Page, name: string) => page.getByRole('group', { name: 'View', exact: true }).getByRole('button', { name, exact: true }).click();
const scene = (page: Page) => page.getByTestId('view3d').locator('canvas');
const option = (page: Page, name: string) => page.getByRole('group', { name: 'Tool options' }).getByRole('button', { name, exact: true }).click();
const press = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true }).click();
const fact = (page: Page, label: string) => panel(page).getByText(label, { exact: true }).locator('xpath=following-sibling::*').first();
const title = (page: Page, name: string) => expect(panel(page).getByRole('heading', { name, exact: true, level: 2 })).toBeVisible();

/** A picture once it has stopped changing. */
async function still(page: Page, target = scene(page)) {
  await expect(target).toBeVisible();
  let last = await target.screenshot();
  for (let i = 0; i < 20; i += 1) {
    await page.waitForTimeout(100);
    const next = await target.screenshot();
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error('The view keeps changing');
}
const the = <K extends 'platform' | 'ceiling' | 'column' | 'beam' | 'stair'>(floor: Awaited<ReturnType<typeof storedProject>>['floor'], kind: K) =>
  Object.values(floor.elements).find((element): element is ElementOf<K> => element.kind === kind);

test('AT-603: a low partition stands in a room without dividing it', async ({ page }) => {
  await createProject(page, 'Partition');
  await drawR1(page);
  await tool(page, 'Partition');
  await clickAt(page, [2500, 0], [2500, 4000]);
  await page.keyboard.press('Escape');
  await tool(page, 'Select');
  await clickAt(page, [1000, 1000]);
  await title(page, 'Room');
  // 4.8 x 3.8 less 3.8 x 0.1
  await expect(panel(page).getByText('17.86 m²').first()).toBeVisible();
  const { floor } = await storedProject(page);
  expect(Object.values(floor.walls).filter((wall) => !wall.dividesRooms)).toMatchObject([{ height: 1200, thickness: 100, construction: 'timber' }]);
  // Making it separate rooms gives two.
  await clickAt(page, [2500, 2000]);
  await panel(page).getByLabel('Separates rooms').check();
  await expect(summary(page)).toContainText('2 rooms');
  await page.getByRole('banner').getByRole('button', { name: 'Undo' }).click();
  await expect(summary(page)).toContainText('1 room');
});

test('AT-604: a glass partition shows its tint and frame in 3D and keeps them', async ({ page }) => {
  await createProject(page, 'Glass');
  await drawR1(page);
  await tool(page, 'Partition');
  await option(page, 'Glass');
  await clickAt(page, [2500, 0], [2500, 4000]);
  await page.keyboard.press('Escape');
  await tool(page, 'Select');
  await clickAt(page, [2500, 2000]);
  await view(page, '3D');
  const first = await still(page);
  await setField(page, /^Glass tint$/, '#2f7d5b');
  await setField(page, 'See-through (%)', '40');
  const tinted = await still(page);
  expect(tinted.equals(first)).toBe(false);
  await setField(page, /^Post width/, '120');
  const framed = await still(page);
  expect(framed.equals(tinted)).toBe(false);
  await setField(page, /^Glass thickness/, '12');
  await saved(page);
  await page.reload();
  await view(page, 'Plan');
  await clickAt(page, [2500, 2000]);
  await expect(panel(page).getByLabel('Glass tint', { exact: true })).toHaveValue('#2F7D5B');
  await expect(panel(page).getByLabel(/^Glass thickness/)).toHaveValue('12');
  await expect(panel(page).getByLabel(/^Post width/)).toHaveValue('120');
});

test('AT-605: every door type is drawn on the plan and in 3D, with its clear width', async ({ page }) => {
  await createProject(page, 'Doors');
  await drawR1(page);
  await tool(page, 'Door');
  await clickAt(page, [2500, 4000]); // the far wall, which 3D does not hide
  await expect(fact(page, 'Clear width when open')).toHaveText(/mm$/);
  const type = panel(page).getByRole('combobox', { name: 'Type', exact: true });
  await view(page, 'Plan and 3D');
  const seen: Buffer[] = [];
  const drawn: Buffer[] = [];
  for (const name of ['Hinged', 'French', 'Sliding', 'Folding', 'Pivot', 'Pocket']) {
    await type.selectOption({ label: name });
    await expect(panel(page).getByRole('alert')).toHaveCount(0);
    seen.push(await still(page));
    drawn.push(await still(page, plan(page)));
  }
  for (const pictures of [seen, drawn]) for (let i = 1; i < pictures.length; i += 1) expect(pictures[i]?.equals(pictures[i - 1] ?? Buffer.alloc(0)), `type ${i}`).toBe(false);
  // A pocket door slides away completely: 900 less a frame of 50 on each side.
  await expect(fact(page, 'Clear width when open')).toHaveText('800 mm');
  // Its other direction
  await panel(page).getByLabel('Slides towards').selectOption('end');
  expect((await still(page, plan(page))).equals(drawn.at(-1) ?? Buffer.alloc(0))).toBe(false);
  // Wide enough to leave no room for the pocket beside it
  await setField(page, /^Width/, '1500');
  await expect(panel(page).getByRole('alert')).toContainText('mm');
  const { floor } = await storedProject(page);
  expect(Object.values(floor.openings)).toMatchObject([{ kind: 'door', width: 900, hinge: 'end', spec: { type: 'pocket' } }]);
});

test('AT-600 and 602: cut a niche and an arch, and see a niche from its own side only', async ({ page }) => {
  await createProject(page, 'Cut-outs');
  await drawR1(page);
  await tool(page, 'Cut-out');
  await option(page, 'Ellipse');
  await option(page, 'Niche');
  await clickAt(page, [2500, 0]);
  await title(page, 'Cut-out');
  await panel(page).getByLabel('Shelves', { exact: true }).check();
  await expect(fact(page, 'Clear height between shelves')).toHaveText(/^183\.3 mm$/); // (600 - 2 x 25) / 3
  await setField(page, /^Niche depth/, '200');
  await expect(panel(page).getByRole('alert')).toHaveText(/must be shallower than its wall/); // as deep as the wall
  await setField(page, /^Niche depth/, '120');
  await expect(page.getByText('Leaves 80 mm of wall behind it.')).toBeVisible();
  await panel(page).getByRole('combobox', { name: 'Outline', exact: true }).selectOption('polygon');
  await setField(page, /^Corner 4 up/, '500');
  const { floor } = await storedProject(page);
  const [cutout] = Object.values(floor.openings);
  if (cutout?.kind !== 'cutout' || cutout.spec.shape.type !== 'polygon') throw new Error('no outline of its own');
  expect(cutout.spec).toMatchObject({ niche: { depth: 120 }, shelves: { count: 2, thickness: 25 } });
  expect(cutout.spec.shape.points[3]?.y).toBeCloseTo(500 / 600, 6);
  await view(page, 'Wall');
  const own = await still(page, page.getByTestId('wall-view').locator('canvas').first());
  await page.getByRole('button', { name: 'Other side' }).click();
  expect((await still(page, page.getByTestId('wall-view').locator('canvas').first())).equals(own)).toBe(false);
});

test('AT-607: raise part of a floor and add equal steps', async ({ page }) => {
  await createProject(page, 'Platform');
  await drawR1(page);
  await tool(page, 'Platform');
  await drag(page, [1000, 1500], [2500, 3000]);
  await title(page, 'Platform');
  await setField(page, /^Width/, '2000');
  await setField(page, /^Depth/, '1800');
  await setField(page, /^Height/, '450');
  await expect(fact(page, 'Area')).toHaveText('3.60 m²');
  await panel(page).getByLabel('Steps up to it').check();
  await setField(page, 'Risers', '3');
  await expect(fact(page, 'Height of each riser')).toHaveText('150 mm');
  const { floor } = await storedProject(page);
  expect(the(floor, 'platform')).toMatchObject({ height: 450, steps: { risers: 3 } });
  await clickAt(page, [4500, 500]);
  await title(page, 'Room');
  await expect(panel(page).getByText('18.24 m²').first()).toBeVisible();
  // Below zero makes it a sunken area.
  await clickAt(page, [2000, 2500]);
  await view(page, '3D');
  const raised = await still(page);
  await setField(page, /^Height/, '-400');
  await expect(panel(page).getByRole('heading', { name: 'Sunken floor' })).toBeVisible();
  expect((await still(page)).equals(raised)).toBe(false);
});

test('AT-610: a false ceiling lowers the clear height, and shows in 3D when asked for', async ({ page }) => {
  await createProject(page, 'Ceiling');
  await drawR1(page);
  await tool(page, 'False ceiling');
  await clickAt(page, [2500, 1000]);
  await title(page, 'False ceiling');
  await expect(panel(page).getByLabel(/^Clear height below/)).toHaveValue('2500'); // 2700 less a drop of 200
  await tool(page, 'Select');
  await clickAt(page, [1000, 800]);
  await title(page, 'Room');
  await expect(fact(page, 'Clear height')).toHaveText('2500 mm');
  await page.keyboard.press('Escape');
  await view(page, '3D');
  const without = await still(page);
  await page.getByRole('checkbox', { name: 'False ceilings', exact: true }).check();
  expect((await still(page)).equals(without)).toBe(false);
});

test('AT-609: stairs reach the floor above, open it, and can be walked up', async ({ page }) => {
  await createProject(page, 'Stairs');
  await drawR1(page);
  await page.getByRole('button', { name: 'Add floor' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /^Add/ }).click();
  await page.getByRole('button', { name: 'Ground floor', exact: true }).click();
  await tool(page, 'Stairs');
  await clickAt(page, [900, 550]); // along the near wall, 100 to 1000 across
  await title(page, 'Stairs');
  await expect(panel(page).getByText(/^Reaches .* and makes an opening in its floor\.$/)).toBeVisible();
  const { project, floor } = await storedProject(page);
  const above = project.floors[project.floorOrder[1] ?? ''  as never];
  const stair = the(floor, 'stair');
  expect(stair?.rise).toBe((above?.elevation ?? 0) - floor.elevation);
  await expect(fact(page, 'Height of each riser')).toHaveText(`${Math.round(((stair?.rise ?? 0) / (stair?.risers ?? 1)) * 10) / 10} mm`);
  await setField(page, 'Risers', '1');
  await expect(panel(page).getByText('Enter a whole number from 2 to 100.')).toBeVisible();
  // The walker faces along the room, so back and then right leads to the foot of the stairs, and ahead leads up
  await view(page, '3D');
  await still(page);
  await page.getByRole('button', { name: 'Walk inside' }).click();
  await expect(page.getByText('Walk onto stairs to change floor.')).toBeVisible();
  const floorButton = (name: string) => page.getByRole('group', { name: 'Floors' }).getByRole('button', { name, exact: true });
  await expect(floorButton('Ground floor')).toHaveAttribute('aria-pressed', 'true');
  for (const key of ['s', 'd']) {
    await page.keyboard.down(key);
    await page.waitForTimeout(2000);
    await page.keyboard.up(key);
  }
  await page.keyboard.down('w');
  await expect(floorButton(above?.name ?? '')).toHaveAttribute('aria-pressed', 'true', { timeout: 8000 });
  await page.keyboard.up('w');
  await expect(page.getByRole('button', { name: 'Leave walk' })).toBeVisible(); // still walking, one floor up
});

test('columns, beams, stairs and platforms follow the shared editing actions', async ({ page }) => {
  await createProject(page, 'Shared');
  await drawR1(page);
  await tool(page, 'Column');
  await clickAt(page, [1500, 1500]);
  await tool(page, 'Beam');
  await clickAt(page, [100, 3000], [4900, 3000]);
  await tool(page, 'Select');
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room, 2 elements');
  await clickAt(page, [1500, 1500]);
  await title(page, 'Column');
  await setField(page, /^X/, '2000');
  const column = () => storedProject(page).then(({ floor }) => the(floor, 'column'));
  expect((await column())?.at.x).toBeCloseTo(2150, 3); // the left side of a 300 column is at 2000
  await panel(page).getByLabel('Section').selectOption('round');
  await press(page, 'Finishes');
  await panel(page).getByRole('button', { name: 'Oak', exact: true }).click();
  expect((await column())?.materialId).not.toBeNull();
  await page.keyboard.press('Delete');
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room, 1 element');
  await page.getByRole('banner').getByRole('button', { name: 'Undo' }).click();
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room, 2 elements');
  await saved(page);
  await page.reload();
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room, 2 elements');
});

test('a platform can be drawn corner by corner and reshaped by a corner', async ({ page }) => {
  await createProject(page, 'Corners');
  await drawR1(page);
  await tool(page, 'Platform');
  await option(page, 'Corner by corner');
  await clickAt(page, [1000, 1000], [3000, 1000], [3000, 2000], [2000, 3000]);
  await page.getByRole('button', { name: 'Finish area' }).click();
  await title(page, 'Platform');
  // A 2000 x 1000 strip and a triangle above it, by the shoelace rule: 3 000 000
  const points = () => storedProject(page).then(({ floor }) => {
    const platform = the(floor, 'platform');
    return platform?.outline.kind === 'polygon' ? platform.outline.points : [];
  });
  expect(await points()).toHaveLength(4);
  await tool(page, 'Select');
  await drag(page, [3000, 1000], [4000, 1000]);
  await expect.poll(async () => Math.max(...(await points()).map((p) => p.x))).toBeGreaterThan(3900);
});

test('a choice that is refused says why and changes nothing', async ({ page }) => {
  await createProject(page, 'Refused');
  await drawR1(page);
  await tool(page, 'Platform');
  await clickAt(page, [500, 500], [2500, 2500]); // steps on its lower side would run through the wall
  await setField(page, /^Height/, '450');
  await panel(page).getByLabel('Steps up to it').click();
  await expect(panel(page).getByRole('alert')).not.toBeEmpty();
  await expect(panel(page).getByLabel('Steps up to it')).not.toBeChecked();
  await tool(page, 'Door');
  await clickAt(page, [1000, 4000]);
  const type = panel(page).getByRole('combobox', { name: 'Type', exact: true });
  await setField(page, /^Width \(mm\)$/, '1200');
  await setField(page, 'Distance from end A (mm)', '500'); // too little to slide 1200 towards end A
  await type.selectOption('pocket');
  await expect(panel(page).getByRole('alert')).toContainText('mm');
  await expect(type).toHaveValue('hinged');
});
