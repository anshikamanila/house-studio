import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it('AT-012: importing React from a core package fails the boundary check', () => {
  const root = resolve(import.meta.dirname, '..');
  const run = spawnSync(
    process.execPath,
    [resolve(root, 'node_modules/dependency-cruiser/bin/dependency-cruiser.mjs'), 'packages', '--config', resolve(root, '.dependency-cruiser.cjs')],
    { cwd: resolve(root, 'tests/boundary-fixture'), encoding: 'utf8' },
  );
  expect(run.status).not.toBe(0);
  expect(run.stdout).toContain('geometry-imports');
}, 30_000);
