import type { Floor, Project } from '@house/model';
import { expect, type Page } from '@playwright/test';

export const row = (page: Page, name: string) => page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
export const status = (page: Page) => page.getByRole('banner').getByRole('status');
export const saved = (page: Page) => expect(status(page)).toHaveText('Saved');

export async function createProject(page: Page, name: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Project name').fill(name);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

export async function setField(page: Page, label: string | RegExp, value: string) {
  const field = page.getByLabel(label);
  await field.fill(value);
  await field.press('Enter');
}

export const units = (page: Page, name: string) => page.getByRole('group', { name: 'Units' }).getByRole('button', { name, exact: true }).click();

export const plan = (page: Page) => page.getByTestId('plan');
export const summary = (page: Page) => page.getByTestId('summary');
export const tool = (page: Page, name: string) => page.getByRole('navigation', { name: 'Drawing tools' }).getByRole('button', { name }).click();

/** Moves the pointer and returns the plan position the app reports there. */
export async function readPointer(page: Page, x: number, y: number): Promise<[number, number]> {
  await page.mouse.move(x, y);
  // The readout is updated on the next frame. Reading sooner can give the previous position, or none.
  await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
  await expect(page.getByTestId('pointer')).not.toBeEmpty();
  const numbers = (await page.getByTestId('pointer').textContent())?.match(/-?[\d.]+/g)?.map(Number);
  return [numbers?.[0] ?? NaN, numbers?.[1] ?? NaN];
}

/** Screen positions for plan positions, worked out from what the app itself reports under the pointer. */
export async function planPoints(page: Page) {
  const box = await plan(page).boundingBox();
  if (!box) throw new Error('The plan is not visible');
  const read = async (x: number, y: number) => {
    const [px, py] = await readPointer(page, x, y);
    return { x: px, y: py };
  };
  const [sx, sy] = [box.x + 60, box.y + 120];
  const [ex, ey] = [box.x + box.width - 60, box.y + box.height - 120];
  const a = await read(sx, sy);
  const b = await read(ex, ey);
  return (x: number, y: number): [number, number] => [sx + ((x - a.x) / (b.x - a.x)) * (ex - sx), sy + ((y - a.y) / (b.y - a.y)) * (ey - sy)];
}

export async function clickAt(page: Page, ...points: [number, number][]) {
  const at = await planPoints(page);
  for (const [x, y] of points) {
    const [sx, sy] = at(x, y);
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.up();
  }
}

export async function drag(page: Page, from: [number, number], to: [number, number], release = true) {
  const at = await planPoints(page);
  await page.mouse.move(...at(...from));
  await page.mouse.down();
  await page.mouse.move(...at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2));
  await page.mouse.move(...at(...to));
  if (release) await page.mouse.up();
}

/** Draws reference shape R1: 5000 x 4000 centreline, 4800 x 3800 clear. */
export async function drawR1(page: Page) {
  await tool(page, 'Room');
  await clickAt(page, [0, 0], [5000, 4000]);
  await expect(summary(page)).toHaveText('4 walls, 0 openings, 1 room');
  await tool(page, 'Select');
}

/** The open project as saved in the browser. */
export async function storedProject(page: Page): Promise<{ project: Project; floor: Floor }> {
  await saved(page);
  const id = page.url().split('/').at(-1) ?? '';
  const project = await page.evaluate(async (key) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('house-studio');
      request.onsuccess = () => { resolve(request.result); };
      request.onerror = () => { reject(new Error('open failed')); };
    });
    const record = await new Promise<{ document: unknown }>((resolve, reject) => {
      const request = db.transaction('projects').objectStore('projects').get(key);
      request.onsuccess = () => { resolve(request.result as { document: unknown }); };
      request.onerror = () => { reject(new Error('read failed')); };
    });
    db.close();
    return record.document;
  }, id) as Project;
  const floor = Object.values(project.floors)[0];
  if (!floor) throw new Error('no floor');
  return { project, floor };
}
