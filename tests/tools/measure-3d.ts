/**
 * AT-407: frame times and script time while the camera turns around 312 walls and 100 doors.
 * Add --tiles for a tiled floor in every room, and --window to use the graphics chip instead of software drawing.
 * Start `npm run build && npm run preview` first, then run: node tests/tools/measure-3d.ts
 */
import { writeBackup } from '@house/persistence';
import { execute, type RoomId } from '@house/model';
import { chromium } from '@playwright/test';
import { STARTERS, newTiling } from '@house/finishes';
import { largePlan } from './large-plan.ts';

const plan = largePlan(100);
let { project } = plan;
const floor = Object.values(project.floors)[0];
const material = STARTERS[0];
if (!floor || !material) throw new Error('nothing to measure');
if (process.argv.includes('--tiles')) {
  const surfaces = Object.keys(floor.rooms).map((id) => ({ on: 'floor' as const, roomId: id as RoomId }));
  const done = execute(project, {
    type: 'batch', commands: [{ type: 'material.set', material }, { type: 'finish.set', floorId: floor.id, surfaces, finish: newTiling(material.id, 'floor') }],
  }, plan.unique);
  if (!done.ok) throw new Error(done.error.message);
  ({ project } = done);
}

const browser = await chromium.launch({ headless: !process.argv.includes('--window') });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, baseURL: process.env.URL ?? 'http://localhost:4173' });
await page.goto('/');
await page.getByLabel('Import backup').setInputFiles({ name: 'x.housestudio', mimeType: 'application/json', buffer: Buffer.from(writeBackup(project, [])) });
await page.waitForTimeout(1500);
if (!page.url().includes('project')) await page.getByRole('link', { name: /Large plan/ }).first().click();
const opened = Date.now();
await page.getByRole('group', { name: 'View', exact: true }).getByRole('button', { name: '3D', exact: true }).click();
await page.getByTestId('view3d').locator('canvas').waitFor();
console.log(`3D shown after ${Date.now() - opened} ms`);
await page.waitForTimeout(1500);
console.log(await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  return info ? String(gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown renderer';
}));
await page.evaluate(() => {
  const times: number[] = [];
  Object.assign(window, { times });
  let last = performance.now();
  const next = () => { const now = performance.now(); times.push(now - last); last = now; requestAnimationFrame(next); };
  requestAnimationFrame(next);
});
const box = await page.getByTestId('view3d').locator('canvas').boundingBox();
if (!box) throw new Error('no canvas');
const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
const report = async (name: string) => {
  const times = await page.evaluate(() => (window as unknown as { times: number[] }).times.splice(0));
  const sorted = times.slice(2).sort((a, b) => a - b);
  const at = (part: number) => sorted[Math.floor(sorted.length * part)]?.toFixed(1);
  console.log(`${name}: ${sorted.length} frames, median ${at(0.5)} ms, p95 ${at(0.95)} ms, longest ${sorted.at(-1)?.toFixed(1)} ms`);
};
await page.waitForTimeout(3000);
await report('still');
await page.mouse.move(x, y);
await page.mouse.down({ button: 'right' });
for (let step = 0; step < 300; step += 1) { await page.mouse.move(x + 200 * Math.sin(step / 25), y + 40 * Math.sin(step / 40)); await page.waitForTimeout(12); }
await page.mouse.up({ button: 'right' });
await report('turning');
await browser.close();
