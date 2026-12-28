/** AT-335: how long one step of dragging takes for 512 selected items. Run with: node tests/tools/measure-move.ts */
import { deriveFloor } from '@house/geometry';
import { allItems, planMove } from '@house/interaction';
import { execute } from '@house/model';
import { largePlan } from './large-plan.ts';

const { project, unique } = largePlan(200);
const floor = Object.values(project.floors)[0];
if (!floor) throw new Error('no floor');
const items = allItems(floor, { walls: true, doors: true, windows: true, cutouts: true, elements: true, ceilings: true, furniture: true, services: true, rooms: true, image: true });

for (const [name, chosen] of [['all items', items], ['a third of them', items.slice(0, 170)]] as const) {
  const times: number[] = [];
  for (let step = 1; step <= 60; step += 1) {
    const started = performance.now();
    const plan = planMove(floor, chosen, { x: step * 3, y: step * 2 });
    if (!plan.ok) throw new Error(plan.message);
    const result = execute(project, { type: 'batch', commands: plan.commands }, unique);
    if (result.ok) for (const each of Object.values(result.project.floors)) deriveFloor(each);
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  console.log(`${chosen.length} items (${name}): median ${times[30]?.toFixed(1)} ms, p95 ${times[57]?.toFixed(1)} ms`);
}
