import { CATALOGUE, buildItem } from '@house/furniture';
import { describe, expect, it } from 'vitest';
import { itemMeshes, measureSolid, type Mesh } from './index.ts';

const reach = (meshes: Map<string, Mesh>, axis: 0 | 1 | 2) => {
  const all = [...meshes.values()].flatMap(({ positions }) => positions.filter((_, i) => i % 3 === axis));
  return [Math.min(...all), Math.max(...all)] as const;
};

describe('meshes of items', () => {
  it.each(CATALOGUE.map((each) => [each.name, each] as const))('%s: closed bodies that face outwards', (_name, definition) => {
    for (const mesh of itemMeshes(buildItem(definition), { doors: 0.5, drawers: 1 }).values()) {
      expect(mesh.positions.every(Number.isFinite)).toBe(true);
      expect(mesh.normals.every(Number.isFinite)).toBe(true);
      expect(mesh.uvs.length / 2).toBe(mesh.positions.length / 3);
      const { volume, open } = measureSolid(mesh);
      expect(Math.abs(open)).toBeLessThan(1e-3); // rounding only
      expect(volume).toBeGreaterThan(0);
    }
  });
  it('a box is as large as its item, with its front towards the viewer', () => {
    const meshes = itemMeshes(buildItem({ spec: { form: 'table', shape: 'rectangle', thickness: 30, legs: 'four' }, size: { width: 1000, depth: 500, height: 700 } }));
    expect(reach(meshes, 0)).toEqual([-500, 500]);
    expect(reach(meshes, 1)).toEqual([0, 700]);
    expect(reach(meshes, 2)).toEqual([-250, 250]);
  });
  it('an open drawer comes forwards, which is towards positive z in the scene', () => {
    const drawer = CATALOGUE.find(({ id }) => id === 'chest-3');
    if (!drawer) throw new Error('no chest');
    const [shut, open] = [0, 1].map((drawers) => reach(itemMeshes(buildItem(drawer), { doors: 0, drawers }), 2)[1]);
    expect((open ?? 0) - (shut ?? 0)).toBeGreaterThan(200);
  });
});
