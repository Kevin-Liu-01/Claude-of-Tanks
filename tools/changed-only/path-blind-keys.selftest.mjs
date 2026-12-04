// Path-blind regen keys (T-graph-3, arch-18): a changed-only key holds what a file computes, not where it lies
// (graph.mjs rowsOf `pathBlind`, code-tokens.mjs). arch-15 moved three lazy-chunk modules from src/app to src/lazy, and
// every step re-keyed on all 313 ids and 33 maps for no output byte. Pass rule (BACKLOG T-graph-3, Main 2026-11-30):
//   1. a pure move and a rename key nothing (that move, replayed on this tree, and a rename);
//   2. controls: a constant changed in a fleet-core file keys every id that loads it; an import re-pointed between two
//      core files keys them; moving a module that reads its own location keys its steps; a comment keys nothing, but a
//      bundler annotation (`@__PURE__` and its kin) is a token: removing one from a core file keys every id;
//   and under 279's keys (path and bytes) the move, the rename and the comment key every id, as arch-15 did.
// Also: the token stream equals the TypeScript parser's own leaves on every module a key holds; a fixture tree shows a
// swap of two files a tool reads by name, or of two imported modules' contents, moves the key; the re-key from 279's keys
// carries every current row over. Rule 3 (a window of main commits) is a lane run, not this receipt. Reads the rows once;
// builds nothing. First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript-compiler-api';
import { codeTokens, codeTokenStream, selfLocated } from './code-tokens.mjs';
import { computeState, emptyManifest, KEYS_279, readRows, recordStep, refreshComponents, rekeyManifest, resolveChanged } from './fingerprint.mjs';
import { createGraph, ROOT_DIRS } from './graph.mjs';
import { resolveInputPath } from '../static-import-closure.mjs';
import { STEPS as STEP_DEFS } from './steps.mjs';

const root = resolve(import.meta.dirname, '../..');
const same = (a, b, file = 'a.ts') => codeTokens(a, file).l1 === codeTokens(b, file).l1;

// ---- 1. the token stream (code-tokens.mjs)
assert.ok(same('const a = 1; // note\n', 'const  a=1;\n/* other */'), 'whitespace and comments are no tokens');
assert.ok(!same('const a = f();', 'const a = /* @__PURE__ */ f();'), 'a @__PURE__ annotation is a token');
assert.ok(!same('const a = f();', 'const a = /*#__PURE__*/ f();'), 'so is #__PURE__');
assert.ok(!same('function f() {}', '/* #__NO_SIDE_EFFECTS__ */ function f() {}'), 'and #__NO_SIDE_EFFECTS__');
assert.ok(!same('import(x);', 'import(/* @vite-ignore */ x);'), 'and @vite-ignore');
assert.ok(same('const a = f(); /* see init__ */', 'const a = f();'), 'a comment that only holds underscores is no annotation');
assert.ok(!same('function f() { return x; }', 'function f() { return\nx; }'), 'a line break automatic semicolon insertion reads is kept');
assert.ok(same('a();\n// note\n\nb();', 'a();\nb();'), 'a run of line breaks is one');
assert.ok(!same('const r = /a\\/\\/b/;', 'const r = /a\\/\\/c/;'), 'a regular expression is one token (its // is no comment)');
assert.ok(!same('const t = `x ${a} // y`;', 'const t = `x ${a} // z`;'), 'a template keeps its text');
assert.ok(!same("import { a } from './x.ts';", "import type { a } from './x.ts';"), 'a type-only import differs from a value import');
const moved = [codeTokens("import { a } from './x.ts';\nexport * from '../y.ts';\nconst w = new URL('./graph.mjs', import.meta.url);\n", 'a.ts'),
  codeTokens("import { a } from '../lazy/x.ts';\nexport * from '../../y.ts';\nconst w = new URL('../changed-only/graph.mjs', import.meta.url);\n", 'a.ts')];
assert.equal(moved[0].l1, moved[1].l1, 'import specifiers are slots');
assert.deepEqual(moved[1].specs, ['../lazy/x.ts', '../../y.ts', '../changed-only/graph.mjs'], 'filled in slot order');
assert.deepEqual(codeTokens("const m = await import('./m.ts'); const r = require('./r.cjs');", 'a.mjs').specs, ['./m.ts', './r.cjs']);
const page = (spec, markup = '<p>x</p>') => codeTokens(`<html>${markup}<script type="module">\nimport '${spec}'; // a\n</script></html>`, 'p.html');
assert.equal(page('/src/app/x.ts').l1, page('/src/lazy/x.ts').l1, 'a page\'s inline module scripts are read as code');
assert.notEqual(page('/src/x.ts').l1, page('/src/x.ts', '<p>y</p>').l1, 'and its markup byte for byte');
assert.equal(codeTokens('const a = ;', 'a.ts'), null, 'a module the parser refuses keeps its path row');
for (const text of ['const u = import.meta.url;', 'const d = import.meta.dirname;', 'const d = __dirname;', 'const c = process.cwd();']) {
  assert.ok(selfLocated(text), `reads its own location: ${text}`);
}
assert.ok(!selfLocated("const w = new Worker(new URL('./graph.mjs', import.meta.url));"), 'a Worker URL is a slot, not a location read');

// ---- 2. a fixture tree: what the rows bind
const fixture = mkdtempSync(join(tmpdir(), 'cot-path-blind-'));
const put = (file, text) => { mkdirSync(dirname(join(fixture, file)), { recursive: true }); writeFileSync(join(fixture, file), text); };
put('src/a.ts', "import { b } from './b.ts';\nimport { c } from './c.ts';\nexport const a = b + c;\n");
put('src/b.ts', 'export const b = 1;\n');
put('src/c.ts', 'export const c = 2;\n');
put('tools/t.mjs', "import { readFileSync } from 'node:fs';\nimport { a } from '../src/a.ts';\nexport const t = a + readFileSync('src/one.json', 'utf8') + readFileSync('src/two.json', 'utf8');\n");
put('src/one.json', '{"v":1}\n');
put('src/two.json', '{"v":2}\n');
const fixtureRows = (overlay = {}, roots = ['tools/t.mjs']) => {
  const graph = createGraph({ root: fixture, cacheDir: join(fixture, '.cache'), overlay });
  const members = graph.closure(roots).files;
  return graph.rowsOf(members, { pathBlind: true });
};
const at = (file) => readFileSync(join(fixture, file), 'utf8');
const plain = fixtureRows();
assert.ok(plain.some((row) => row.startsWith('file:src/one.json:')), 'a file a tool reads by name keeps its path row');
assert.ok(plain.filter((row) => row.startsWith('code:')).length === 4, 'the modules reached through imports are keyed by their code');
assert.deepEqual(fixtureRows({ 'src/b.ts': null, 'src/lib/b.ts': at('src/b.ts'),
  'src/a.ts': at('src/a.ts').replace("'./b.ts'", "'./lib/b.ts'") }), plain, 'a move keys nothing');
assert.notDeepEqual(fixtureRows({ 'src/one.json': at('src/two.json'), 'src/two.json': at('src/one.json') }), plain,
  'a swap of two files a tool reads by name moves the key');
assert.notDeepEqual(fixtureRows({ 'src/b.ts': at('src/c.ts'), 'src/c.ts': at('src/b.ts') }), plain,
  'a swap of two imported modules\' contents moves the key (each slot holds its target\'s code)');
assert.notDeepEqual(fixtureRows({ 'src/a.ts': at('src/a.ts').replace("from './b.ts'", "from './c.ts'").replace("from './c.ts';\nexport", "from './b.ts';\nexport") }),
  plain, 'an import re-pointed between two members moves the key');
assert.deepEqual(fixtureRows({ 'src/b.ts': `${at('src/b.ts')}// note\n` }), plain, 'a comment keys nothing');
put('tools/here.mjs', "export const here = import.meta.dirname;\n");
put('tools/u.mjs', "import { here } from './here.mjs';\nexport const u = here;\n");
const located = fixtureRows({}, ['tools/u.mjs']);
assert.ok(located.some((row) => row.startsWith('file:tools/here.mjs:')), 'a module that reads its own location keeps its path row');
assert.notDeepEqual(fixtureRows({ 'tools/here.mjs': null, 'tools/lib/here.mjs': at('tools/here.mjs'),
  'tools/u.mjs': at('tools/u.mjs').replace("'./here.mjs'", "'./lib/here.mjs'") }, ['tools/u.mjs']), located, 'so moving it moves the key');
rmSync(fixture, { recursive: true, force: true });

// ---- 3. the real fleet: every key's members, and the token stream against the parser's leaves on each
const rows = readRows(root, process.env);
const graph = createGraph({ root });
const collect = new Set();
computeState({ root, rows, graph, collect });
const KIND = { '.ts': ts.ScriptKind.TS, '.mts': ts.ScriptKind.TS, '.tsx': ts.ScriptKind.TSX };
let checked = 0;
for (const file of [...collect].sort()) {
  const info = graph.codeInfo(file);
  if (!info?.code || file.endsWith('.html')) continue;
  const text = graph.readText(file);
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, KIND[file.slice(file.lastIndexOf('.'))] ?? ts.ScriptKind.JS);
  const leaves = [];
  const walk = (node) => {
    if (ts.isJSDoc(node)) return;
    const children = node.getChildren(source);
    if (!children.length) { const leaf = node.getText(source); if (leaf && node.kind !== ts.SyntaxKind.EndOfFileToken) leaves.push(leaf); return; }
    children.forEach(walk);
  };
  walk(source);
  const stream = codeTokenStream(text, file);
  let slot = 0;
  const mine = stream.parts.filter((part) => part !== '\n' && !part.startsWith('/*'))
    .map((part) => (part === '\u0001' ? { spec: stream.specs[slot++] } : part));
  const at = mine.findIndex((part, i) => (typeof part === 'string' ? part !== leaves[i] : leaves[i]?.slice(1, -1) !== part.spec));
  assert.ok(at === -1 && mine.length === leaves.length, `${relative(root, file)}: the token stream leaves the parser's leaves at ${at}`);
  checked++;
}
assert.ok(checked > 1000, `the token check runs on the keys' modules (${checked})`);
const located2 = [...collect].filter((file) => graph.codeInfo(file)?.selfLocated).map((file) => relative(root, file)).sort();

// ---- 4. replays on this tree (graph.mjs overlay: a path the tree lacks adds a file, null deletes one)
const STATES = { now: undefined, then: KEYS_279 };
const base = { now: computeState({ root, rows }), then: computeState({ root, rows, config: KEYS_279 }) };
const ALL = base.now.ids.length, MAPS = base.now.world.ids.length;
const STEPS = Object.keys(base.now.steps), WORLD = Object.keys(base.now.world.steps);
const due = (overlay, formula = 'now') => {
  const before = base[formula], after = computeState({ root, rows, config: STATES[formula], graph: createGraph({ root, overlay }) });
  return Object.fromEntries([...STEPS.map((name) => [name, before.ids.filter((id) => before.inKey(name, id) !== after.inKey(name, id)).length]),
    ...WORLD.map((name) => [name, before.world.ids.filter((map) => before.world.inKey(name, map) !== after.world.inKey(name, map)).length])]);
};
const every = (n, names = [...STEPS, ...WORLD]) => Object.fromEntries(names.map((name) => [name, name.startsWith('wreck') || WORLD.includes(name) ? (n && MAPS) : n]));
// (281) a rows-keyed step (keys: 'rows', arch-30) keys its tool's own closure and its tables, never the fleet core
const ROWS = STEP_DEFS.filter((step) => step.keys === 'rows').map((step) => step.name);
const core = () => ({ ...every(ALL), ...every(0, ROWS) });
const text = (file) => readFileSync(resolve(root, file), 'utf8');

/** Move files (repository paths) and rewrite every key member's import of them: what a pure move commit does. */
function moveOverlay(moves) {
  const to = new Map(Object.entries(moves).map(([from, dest]) => [resolve(root, from), resolve(root, dest)]));
  const overlay = {};
  const respec = (from, spec, target) => {
    if (spec.startsWith('/')) return `/${relative(root, target)}`;
    const next = relative(dirname(from), target);
    return next.startsWith('.') ? next : `./${next}`;
  };
  const rewrite = (file, place) => {
    const code = graph.codeInfo(file)?.code;
    let source = text(relative(root, file));
    for (const spec of code?.specs ?? []) {
      const target = resolveInputPath(root, file, spec, { required: true, rootDirs: ROOT_DIRS });
      if (!target) continue;
      const dest = to.get(target) ?? target;
      if (dest === target && place === file) continue;
      const next = respec(place, spec, dest);
      if (next !== spec) source = source.split(`'${spec}'`).join(`'${next}'`).split(`"${spec}"`).join(`"${next}"`);
    }
    return source;
  };
  for (const file of collect) if (!to.has(file) && graph.codeInfo(file)?.code) {
    const source = rewrite(file, file);
    if (source !== text(relative(root, file))) overlay[relative(root, file)] = source;
  }
  for (const [from, dest] of to) { overlay[relative(root, from)] = null; overlay[relative(root, dest)] = rewrite(from, dest); }
  return overlay;
}

// 1. arch-15's move, replayed backwards on this tree: the three lazy-chunk modules back to src/app
const back = moveOverlay({ 'src/lazy/lazyChunk.ts': 'src/app/lazyChunk.ts', 'src/lazy/lazyImportRetry.ts': 'src/app/lazyImportRetry.ts',
  'src/lazy/lazyRuntimeOwner.ts': 'src/app/lazyRuntimeOwner.ts' });
assert.ok(Object.keys(back).length > 10, `the move rewrites its importers (${Object.keys(back).length} files)`);
assert.deepEqual(due(back), every(0), 'arch-15\'s move keys nothing');
assert.deepEqual(due(back, 'then'), every(ALL), 'control: under 279\'s keys it keys every id and every map, as arch-15 did');
const renamed = moveOverlay({ 'src/lazy/lazyChunk.ts': 'src/lazy/lazyChunkPolicy.ts' });
assert.deepEqual(due(renamed), every(0), 'a rename keys nothing');
assert.deepEqual(due(renamed, 'then'), every(ALL), 'control: under 279\'s keys every id');

// 2. controls
const LAZY = 'src/lazy/lazyChunk.ts';
assert.ok(base.now.partition.core.includes(LAZY), `${LAZY} is in the fleet core`);
const comment = { [LAZY]: `${text(LAZY)}\n// a note, nothing more\n` };
assert.deepEqual(due(comment), every(0), 'a comment keys nothing');
assert.deepEqual(due(comment, 'then'), every(ALL), 'control: under 279\'s keys every id');
const MATERIALS = 'src/vehicles/materials.ts';
const constant = text(MATERIALS).replace('export const ARMOR_PAINT_SET_SLOTS = 64;', 'export const ARMOR_PAINT_SET_SLOTS = 65;');
assert.notEqual(constant, text(MATERIALS), `${MATERIALS}: ARMOR_PAINT_SET_SLOTS`);
assert.deepEqual(due({ [MATERIALS]: constant }), core(), 'a constant in a fleet-core file keys every id that loads it (the core: all; a rows step none)');
const call = 'createLazyChunk(';
const lazyUser = base.now.partition.core.find((file) => file !== LAZY && /\.ts$/.test(file) && text(file).includes(`= ${call}`));
assert.ok(lazyUser, 'a core file that assigns a lazy chunk');
const annotated = { [lazyUser]: text(lazyUser).replace(`= ${call}`, `= /* @__PURE__ */ ${call}`) };
const unannotated = computeState({ root, rows, graph: createGraph({ root, overlay: annotated }) });
assert.deepEqual(STEPS.map((name) => base.now.ids.filter((id) => unannotated.inKey(name, id) !== base.now.inKey(name, id)).length), STEPS.map((name) => (ROWS.includes(name) ? 0 : ALL)),
  `removing a @__PURE__ annotation from ${lazyUser} keys every id (a rows step none)`);
const interior = 'src/vehicles/interiorFills.ts';
const repointed = text(interior).replace("from './interiorFillSurface.ts'", "from './fleetManifest.ts'");
assert.ok(repointed !== text(interior) && base.now.partition.core.includes('src/vehicles/fleetManifest.ts'), 'two core files');
assert.deepEqual(due({ [interior]: repointed }), core(), 'an import re-pointed between two core files keys every id (a rows step none)');
const PATHS = 'tools/media-r5/paths.mjs';
assert.ok(located2.includes(PATHS), `${PATHS} reads its own location`);
const readers = STEPS.filter((name) => base.now.steps[name].toolFiles.includes(PATHS));
assert.ok(readers.length, `a step reads ${PATHS}`);
assert.deepEqual(due(moveOverlay({ [PATHS]: 'tools/media-r5/lib/paths.mjs' })),
  { ...every(0), ...Object.fromEntries(readers.map((name) => [name, ALL])) }, `moving it keys its steps (${readers.join(', ')})`);

// ---- 5. the re-key: a table current under 279's keys carries over whole
const table = emptyManifest();
for (const view of [base.then, base.then.world]) for (const name of Object.keys(view.steps)) {
  recordStep(table, name, null, Object.fromEntries(view.ids.map((id) => [id, view.inKey(name, id)])), view);
}
refreshComponents(table, base.then);
const report = rekeyManifest(table, base.then, base.now);
// (281) a rows step carries nothing from 279's keys, which keyed it with its builders: it is due on every id (its bootstrap)
assert.ok(Object.entries(report).every(([name, { left }]) => left === (ROWS.includes(name) ? ALL : 0)), `the re-key from 279's keys leaves nothing due but the rows steps: ${JSON.stringify(report)}`);
const left = { ...resolveChanged(base.now, table), ...resolveChanged(base.now.world, table) };
assert.deepEqual(Object.entries(left).filter(([, entry]) => entry.ids.length).map(([name]) => name), ROWS, 'and resolves only the rows steps');

console.log(`changed-only path-blind-keys.selftest: PASS (arch-15's move and a rename key nothing, 279's keys ${ALL} ids and ${MAPS} maps; `
  + `${checked} modules token for token; ${located2.length} key members read their own location and keep path rows: ${located2.join(', ')})`);
