import { readFile } from 'node:fs/promises';
import { deriveFloor } from '@house/geometry';
import { expect, test, type Page } from '@playwright/test';
import { clickAt, createProject, drag, drawR1, plan, row, saved, setField, storedProject, summary, tool } from './helpers.ts';

const floors = (page: Page) => page.getByRole('main').getByRole('group', { name: 'Floors' });
const shownFloor = (page: Page) => floors(page).getByRole('button', { pressed: true });
const stored = async (page: Page) => (await storedProject(page)).project;
const areaOf = async (page: Page, index: number) => {
  const project = await stored(page);
  const floor = project.floors[project.floorOrder[index] ?? 'floor_none'];
  return floor ? deriveFloor(floor).rooms.map((room) => Number((room.netArea / 1e6).toFixed(4))) : null;
};
async function addFloor(page: Page, start?: RegExp, position?: RegExp) {
  await page.getByRole('button', { name: 'Add floor' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add floor' });
  if (position) await dialog.getByLabel(position).check();
  if (start) await dialog.getByLabel(start).check();
  await dialog.getByRole('button', { name: 'Add floor' }).click();
  await expect(dialog).toBeHidden();
}
const versions = (page: Page) => page.getByRole('dialog', { name: 'Versions' });
async function saveVersion(page: Page, name: string) {
  await page.getByRole('button', { name: 'Versions' }).click();
  await versions(page).getByLabel('Save the current plan as').fill(name);
  await versions(page).getByRole('button', { name: 'Save version' }).click();
  await expect(versions(page).getByRole('listitem').filter({ hasText: name })).toBeVisible();
}

test('AT-200, AT-202, AT-205: add floors, edit one, and undo follows the change', async ({ page }) => {
  await createProject(page, 'Two floors');
  await drawR1(page);
  await addFloor(page, /^Outer walls/);
  await expect(shownFloor(page)).toHaveText('First floor');
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room');
  await expect(page.getByLabel('Floor level (mm)')).toHaveValue('2700');

  await drag(page, [5000, 2000], [6000, 2000]);
  await page.getByRole('button', { name: 'Close' }).click();
  expect([await areaOf(page, 0), await areaOf(page, 1)]).toEqual([[18.24], [22.04]]);

  await floors(page).getByRole('button', { name: 'Ground floor' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(shownFloor(page)).toHaveText('First floor');
  expect(await areaOf(page, 1)).toEqual([18.24]);

  await addFloor(page, /^An empty floor/, /^Below Ground floor/);
  await expect(floors(page).getByRole('button')).toHaveText(['Basement', 'Ground floor', 'First floor']);
  await expect(plan(page)).toHaveAttribute('aria-label', 'Basement plan: 0 walls, 0 openings, 0 rooms');
  await saved(page);
  await page.reload();
  await expect(floors(page).getByRole('button')).toHaveText(['Basement', 'Ground floor', 'First floor']);
  await expect(shownFloor(page)).toHaveText('Ground floor');
});

test('AT-201, AT-204: levels cannot clash, and a floor can be deleted and brought back', async ({ page }) => {
  await createProject(page, 'Levels');
  await expect(page.getByRole('button', { name: 'Delete floor' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add floor' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add floor' });
  await dialog.getByLabel('Level (mm)').fill('0');
  await dialog.getByRole('button', { name: 'Add floor' }).click();
  await expect(dialog.getByText('Ground floor and First floor would be at the same level.')).toBeVisible();
  await dialog.getByLabel('Level (mm)').fill('3 m');
  await dialog.getByRole('button', { name: 'Add floor' }).click();
  await setField(page, 'Floor level (mm)', '-3000');
  await expect(floors(page).getByRole('button')).toHaveText(['First floor', 'Ground floor']);
  await page.getByRole('button', { name: 'Delete floor' }).click();
  await page.getByRole('dialog', { name: 'Delete First floor?' }).getByRole('button', { name: 'Delete floor' }).click();
  await expect(floors(page).getByRole('button')).toHaveText(['Ground floor']);
  await page.getByRole('status').filter({ hasText: 'Deleted First floor' }).getByRole('button', { name: 'Undo' }).click();
  await expect(floors(page).getByRole('button')).toHaveText(['First floor', 'Ground floor']);
});

test('AT-206: walls snap to the floor below, which can be hidden', async ({ page }) => {
  await createProject(page, 'Ghost');
  await expect(page.getByLabel('Floor below')).toHaveCount(0);
  await tool(page, 'Room');
  await clickAt(page, [0, 0], [5000, 4000]);
  await addFloor(page, /^An empty floor/);
  for (const name of ['Grid', 'Alignment', 'Walls']) {
    await page.getByRole('button', { name: 'Snapping' }).click();
    await page.getByRole('group', { name: 'Snap to' }).getByLabel(name).uncheck();
    await page.keyboard.press('Escape');
  }
  const picture = () => plan(page).screenshot();
  await tool(page, 'Select');
  const withGhost = await picture();
  await page.getByLabel('Floor below').uncheck();
  expect((await picture()).equals(withGhost)).toBe(false);
  await page.getByLabel('Floor below').check();
  await tool(page, 'Wall');
  await clickAt(page, [30, 40], [5030, 30]);
  await page.keyboard.press('Escape');
  const project = await stored(page);
  const upper = project.floors[project.floorOrder[1] ?? 'floor_none'];
  expect(Object.values(upper?.vertices ?? {}).map(({ x, y }) => [x, y])).toEqual([[0, 0], [5000, 0]]);
});

test('AT-210, AT-211: save a version, preview it, restore it, undo the restore', async ({ page }) => {
  await createProject(page, 'Versions');
  await drawR1(page);
  await saveVersion(page, 'Small');
  await versions(page).getByRole('button', { name: 'Close' }).click();
  await addFloor(page, /^Everything/);
  await setField(page, 'Project name', 'Bigger');
  const changed = await stored(page);

  await page.getByRole('button', { name: 'Versions' }).click();
  await versions(page).getByRole('button', { name: 'Preview Small' }).click();
  const preview = page.getByRole('dialog', { name: 'Small' });
  const canvas = preview.getByRole('img', { name: 'Ground floor plan: 4 walls, 0 openings, 1 room' });
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no preview');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2);
  await page.mouse.up();
  await page.keyboard.press('Delete');
  expect(await stored(page)).toEqual(changed); // looking at a version changes nothing

  await preview.getByRole('button', { name: 'Restore this version' }).click();
  await expect(preview).toBeHidden();
  await expect(floors(page).getByRole('button')).toHaveText(['Ground floor']);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bigger');
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await stored(page)).toEqual(changed);

  await page.reload();
  await page.getByRole('button', { name: 'Versions' }).click();
  await expect(versions(page).getByRole('listitem')).toHaveCount(2);
  await expect(versions(page).getByText('Before restoring Small')).toBeVisible();
  await versions(page).getByRole('button', { name: 'Delete Small' }).click();
  await versions(page).getByRole('button', { name: 'Keep' }).click();
  await versions(page).getByRole('button', { name: 'Delete Small' }).click();
  await versions(page).getByRole('button', { name: 'Delete version' }).click();
  await expect(versions(page).getByRole('listitem')).toHaveCount(1);
});

test('AT-214: a backup carries floors and versions to a new project', async ({ page }) => {
  await createProject(page, 'Carry');
  await drawR1(page);
  await saveVersion(page, 'One floor');
  await versions(page).getByRole('button', { name: 'Close' }).click();
  await addFloor(page, /^Outer walls/);
  await saved(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  const waiting = page.waitForEvent('download');
  await row(page, 'Carry').getByRole('button', { name: 'Back up' }).click();
  const file = await readFile(await (await waiting).path());
  await row(page, 'Carry').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete project' }).click();
  await expect(page.getByText('No projects yet.')).toBeVisible();
  await page.getByLabel('Import backup').setInputFiles({ name: 'x.housestudio', mimeType: 'application/json', buffer: file });
  await expect(floors(page).getByRole('button')).toHaveText(['Ground floor', 'First floor']);
  await page.getByRole('button', { name: 'Versions' }).click();
  await versions(page).getByRole('button', { name: 'Preview One floor' }).click();
  await page.getByRole('button', { name: 'Restore this version' }).click();
  await expect(floors(page).getByRole('button')).toHaveText(['Ground floor']);
});
