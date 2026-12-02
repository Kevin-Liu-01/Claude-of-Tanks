// module-boundaries.selftest.mjs — the layer and cycle rules hold on the tree, against their shrink-only pin, and each
// check catches a seeded violation (tools/module-boundaries.mjs, docs/architecture/adr/0001-module-boundaries.md).
// It also keeps one import reader: no other module resolves import specifiers on its own (tools/static-import-closure.mjs).
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { RULES, layerEdges, moduleBoundaryViolations, runtimeGraph, staticCycles } from './module-boundaries.mjs';
import { ROOT_DIRS as GRAPH_ROOT_DIRS } from './changed-only/graph.mjs';
import { collectSelftestInputs, SELFTEST_ROOT_DIRS } from './selftest-inputs.mjs';
import { resolveInputPath } from './static-import-closure.mjs';

const root = resolve(import.meta.dirname, '..');

// 1. The tree: no cycle or layer edge outside the pin, and no stale pin line.
const graph = runtimeGraph({ root });
const tree = moduleBoundaryViolations({ graph });
assert.deepEqual(tree.violations, [], `module boundaries:\n${tree.violations.join('\n')}`);
assert.ok(graph.size > 2000, `the runtime graph lists the page, the services and the Workers (${graph.size} modules)`);

// 2. Seeded through the reader: real modules with planted sources (the resolver needs files that exist).
const seeded = {
  'src/sim/matchRuleset.ts': "import './damage.ts';\nimport type { T } from '../ui/hud.ts';\nexport const a = () => import('../ui/i18n.ts');\n",
  'src/sim/damage.ts': "export { a } from './matchRuleset.ts';\n",
  'src/fx/effects.ts': "import '../app/combatWarmComposition.ts';\nimport '../lazy/lazyChunk.ts';\nimport '../battleScope.ts';\nimport '../../tools/static-import-closure.mjs';\n",
  // a build-time chapter may use tools/; a shipped module may not import the chapter
  'src/docs/chapters/modes.ts': "import '../../../tools/static-import-closure.mjs';\n",
  'src/ui/hud.ts': "import '../docs/chapters/index.ts';\n",
  // the beacon imports only within src/entry
  'src/entry/telemetry.ts': "import './telemetrySchema.ts';\nimport '../ui/i18n.ts';\n",
  // the reconnect leaf imports nothing
  'src/reconnectBackoff.ts': "import { DEFAULT_BACKPRESSURE } from './mp/transport/transport.ts';\n",
  // (arch-28) the battle's lifetime imports nothing; every layer, the renderer included, may import it
  'src/battleScope.ts': "import { transitionAppPhase } from './game/appLifecycle.ts';\n",
  // (arch-29) the one HTML escaper imports nothing
  'src/htmlEscape.ts': "import { uiIconSVG } from './ui/uiIcons.ts';\n",
  // the lazy-chunk policy imports only within src/lazy; every layer may import it
  'src/lazy/lazyChunk.ts': "import './lazyImportRetry.ts';\nimport '../ui/i18n.ts';\n",
};
const seededGraph = runtimeGraph({ root, files: Object.keys(seeded), read: (file) => seeded[file] });
assert.deepEqual(staticCycles(seededGraph), [['src/sim/damage.ts', 'src/sim/matchRuleset.ts']], 'a static import loop is a cycle');
const seededEdges = layerEdges(seededGraph);
assert.deepEqual(seededEdges.get('foundation-layers-import-no-shell'), [
  'src/fx/effects.ts -> src/app/combatWarmComposition.ts',
  'src/sim/matchRuleset.ts -> src/ui/i18n.ts',
], 'a lazy import counts for layers; a type-only import does not; the lazy-chunk and battle-scope leaves are open to the foundation');
assert.deepEqual(seededEdges.get('runtime-imports-no-tools'), ['src/fx/effects.ts -> tools/static-import-closure.mjs'],
  'a build-time chapter may import tools/');
assert.deepEqual(seededEdges.get('shipped-imports-no-build-time'), ['src/ui/hud.ts -> src/docs/chapters/index.ts']);
assert.deepEqual(seededEdges.get('telemetry-beacon-is-a-leaf'), ['src/entry/telemetry.ts -> src/ui/i18n.ts']);
assert.deepEqual(seededEdges.get('reconnect-backoff-is-a-leaf'), ['src/reconnectBackoff.ts -> src/mp/transport/transport.ts']);
assert.deepEqual(seededEdges.get('battle-scope-is-a-leaf'), ['src/battleScope.ts -> src/game/appLifecycle.ts']);
assert.deepEqual(seededEdges.get('html-escape-is-a-leaf'), ['src/htmlEscape.ts -> src/ui/uiIcons.ts']);
assert.deepEqual(seededEdges.get('lazy-chunk-policy-is-a-leaf'), ['src/lazy/lazyChunk.ts -> src/ui/i18n.ts'], 'within src/lazy is free');
const seededResult = moduleBoundaryViolations({ graph: seededGraph, pinnedCycles: [], pinnedEdges: {} });
assert.equal(seededResult.violations.length, 10, `cycle + nine layer edges:\n${seededResult.violations.join('\n')}`);
assert.ok(seededResult.violations[0].startsWith('import cycle (static imports): src/sim/damage.ts <-> src/sim/matchRuleset.ts'));

// A relative import naming no file is reported, not dropped.
const unresolved = runtimeGraph({ root, files: ['src/sim/matchRuleset.ts'], read: () => "import './noSuchModule.mjs';\n" });
assert.deepEqual(moduleBoundaryViolations({ graph: unresolved, pinnedCycles: [], pinnedEdges: {} }).violations,
  ['unresolved import (no file): src/sim/matchRuleset.ts -> ./noSuchModule.mjs']);

// A lazy loop is not an evaluation cycle.
const lazyLoop = new Map([['src/a.ts', [{ to: 'src/b.ts', kind: 'lazy' }]], ['src/b.ts', [{ to: 'src/a.ts', kind: 'static' }]]]);
assert.deepEqual(staticCycles(lazyLoop), []);

// 3. The pin only shrinks: a pinned cycle or edge that no longer exists fails, and so does a pin for an unknown rule.
const stale = moduleBoundaryViolations({
  graph: new Map([['src/sim/x.ts', []]]),
  pinnedCycles: [['src/sim/x.ts', 'src/sim/y.ts']],
  pinnedEdges: { 'foundation-layers-import-no-shell': ['src/sim/x.ts -> src/ui/i18n.ts'], 'no-such-rule': [] },
});
assert.deepEqual(stale.violations, [
  'pinned import cycle no longer exists as pinned (update the pin): src/sim/x.ts <-> src/sim/y.ts',
  'pinned foundation-layers-import-no-shell edge no longer exists (unpin it): src/sim/x.ts -> src/ui/i18n.ts',
  'pin names an unknown rule: no-such-rule',
]);
// A pinned cycle that grows is a new cycle and its old pin is stale.
const grown = new Map([
  ['src/sim/x.ts', [{ to: 'src/sim/y.ts', kind: 'static' }]], ['src/sim/y.ts', [{ to: 'src/sim/z.ts', kind: 'static' }]],
  ['src/sim/z.ts', [{ to: 'src/sim/x.ts', kind: 'static' }]],
]);
assert.equal(moduleBoundaryViolations({ graph: grown, pinnedCycles: [['src/sim/x.ts', 'src/sim/y.ts']], pinnedEdges: {} }).violations.length, 2);
for (const rule of RULES) assert.ok(rule.why && rule.from.length && rule.to.length, `rule ${rule.id} states its scope and reason`);

// 4. One import reader: no module outside tools/static-import-closure.mjs resolves specifiers itself (the pin emptied when
// T-graph-2 moved the receipt cache's and the changed-only graph's twin resolvers there as resolveInputPath, arch-16).
const RESOLVER_RE = /(?:function|const|let)\s+resolve(?:\w*Specifier|Relative\w*)\b/;
assert.ok(RESOLVER_RE.test('  const resolveSpecifier = (from, value, required = false) => {'), 'the census sees a twin (planted)');
const scanned = execFileSync('git', ['ls-files', 'tools', 'src', 'server', 'api', 'cloudflare', 'scripts'], { cwd: root, encoding: 'utf8' }).split('\n')
  .filter((file) => /\.(?:[cm]?[jt]s)$/.test(file) && file !== 'tools/static-import-closure.mjs' && file !== 'tools/module-boundaries.selftest.mjs');
const resolvers = scanned.filter((file) => RESOLVER_RE.test(readFileSync(resolve(root, file), 'utf8')));
assert.deepEqual(resolvers, [], 'resolve import specifiers with resolveImportSpecifier or resolveInputPath from tools/static-import-closure.mjs, not a new resolver');

// 5. resolveInputPath answers as the twins did. The old body is frozen here as the oracle and run over every receipt's
// collected inputs, under both callers' root lists, required and not; a planted oracle without the .mjs candidate differs.
const isPath = (kind) => (path) => { try { return statSync(path)[kind](); } catch { return false; } };
const [isFile, isDir] = [isPath('isFile'), isPath('isDirectory')];
const CANDIDATES = [(path) => `${path}.ts`, (path) => `${path}.mjs`, (path) => `${path}.js`, (path) => join(path, 'index.ts'), (path) => join(path, 'index.mjs')];
const twin = (rootDir, rootDirs, candidates = CANDIDATES) => (from, value, required) => {
  const specifierPath = (specifier) => {
    if (specifier.startsWith('./') || specifier.startsWith('../')) return resolve(dirname(from), specifier);
    if (specifier.startsWith('/')) return rootDirs.has(specifier.split('/')[1]) ? resolve(rootDir, specifier.slice(1)) : null;
    return rootDirs.has(specifier.split('/')[0]) || (!specifier.includes('/') && extname(specifier)) ? resolve(rootDir, specifier) : null;
  };
  if (!value || value.startsWith('node:') || value.startsWith('http') || value.includes('\n')) return null;
  const path = specifierPath(value.split(/[?#]/, 1)[0]);
  if (!path || !(path === rootDir || path.startsWith(rootDir + sep)) || path === rootDir) return null;
  if (isFile(path) || isDir(path)) return path;
  if (!extname(path)) for (const candidate of candidates.map((name) => name(path))) if (isFile(candidate)) return candidate;
  return required || extname(path) ? path : null;
};
const receipts = execFileSync('git', ['ls-files', '*.selftest.mjs'], { cwd: root, encoding: 'utf8' }).trim().split('\n');
// a value answers the same from every file in one directory, so each (directory, value) pair is asked once
const asked = new Map();
for (const receipt of receipts) {
  const from = resolve(root, receipt);
  const inputs = collectSelftestInputs(readFileSync(from, 'utf8'), from);
  for (const value of [...inputs.specifiers, ...inputs.imports]) asked.set(`${dirname(from)}\0${value}`, [from, value, receipt]);
}
let compared = 0;
const drift = [];
for (const rootDirs of [new Set(SELFTEST_ROOT_DIRS), GRAPH_ROOT_DIRS]) {
  const oracle = twin(root, rootDirs);
  for (const [from, value, receipt] of asked.values()) for (const required of [false, true]) {
    compared++;
    const got = resolveInputPath(root, from, value, { required, rootDirs });
    if (got !== oracle(from, value, required)) drift.push(`${receipt}: ${value} (required ${required})`);
  }
}
assert.deepEqual(drift.slice(0, 10), [], `resolveInputPath differs from the twins (${drift.length})`);
assert.ok(compared > 5000, `the parity runs on the receipts' inputs (${compared} values)`);
const probe = [join(root, 'x'), './tools/run-selftests', false];
assert.equal(resolveInputPath(root, probe[0], probe[1], { rootDirs: GRAPH_ROOT_DIRS }), join(root, 'tools/run-selftests.mjs'));
assert.notEqual(twin(root, GRAPH_ROOT_DIRS, CANDIDATES.filter((_, index) => index !== 1))(...probe), join(root, 'tools/run-selftests.mjs'),
  'a planted oracle without the .mjs candidate differs');

const edgeCount = [...tree.edges.values()].reduce((sum, lines) => sum + lines.length, 0);
console.log(`module-boundaries.selftest: ${graph.size} runtime modules; ${tree.cycles.length} pinned cycles and ${edgeCount} pinned layer `
  + `edges (shrink-only), none new; ${RULES.length} layer rules; seeded cycle, layer, stale-pin, unresolved and resolver checks caught; `
  + `resolveInputPath matches the twins on ${compared} receipt inputs`);
