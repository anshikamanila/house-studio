/** Each package may import only itself and the listed targets. See docs/ARCHITECTURE.md. */
const only = (name, allowed) => ({
  name: `${name}-imports`,
  severity: 'error',
  from: { path: `^packages/${name}/`, pathNot: '(\\.test|fuzz)\\.ts$' },
  to: { pathNot: [`^packages/${name}/`, ...allowed] },
});
const npm = (name) => `node_modules/${name}/`;

module.exports = {
  forbidden: [
    only('geometry', [npm('earcut')]),
    only('model', ['^packages/geometry/', npm('zod'), npm('immer')]),
    only('interaction', ['^packages/geometry/', '^packages/model/']),
    only('finishes', ['^packages/geometry/', '^packages/model/']),
    only('furniture', ['^packages/geometry/', '^packages/model/']),
    only('scene3d', ['^packages/geometry/', '^packages/model/', '^packages/finishes/', '^packages/furniture/']),
    only('persistence', ['^packages/model/', npm('idb')]),
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
    { name: 'packages-not-app', severity: 'error', from: { path: '^packages/' }, to: { path: '^apps/' } },
    { name: 'no-unresolvable', severity: 'error', from: {}, to: { couldNotResolve: true, pathNot: '\\.css$|^@fontsource' } },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'default', 'types'] },
  },
};
