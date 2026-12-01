// (arch-21, T-tools-6) The regen chain's preflight (tools/changed-only/preflight.mjs) on a real git work tree: a planned
// step's git-ignored input that is absent or not its pinned bytes is a problem naming the path, both hashes and the
// canonical store's copy; the same miss on a step that runs without the file (`stamp`) is reported, never dropped; an
// unpinned file need only exist and is listed; an input a tool opens for some ids only is needed only when they run; a
// root that is no work tree has nothing git-ignored. The chain end to end (refused before any step, --check included) is
// tools/changed-only/chain.selftest.mjs. And the Barak source's sha has one owner (tools/barak-source-openings.mjs).
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { BARAK_SOURCE_CONFIGURATION } from '../barak-source-openings.mjs';
import { ORACLE_PINS } from '../oracle-pins.mjs';
import { checkInputs, describe, gitIgnored, ID_SCOPED, pinOf, plannedInputs, report, storeOf } from './preflight.mjs';

const sha = (text) => createHash('sha256').update(text).digest('hex');
const base = mkdtempSync(join(tmpdir(), 'cot-preflight-'));
const root = join(base, 'tree'), store = join(base, 'store');
const put = (dir, rel, text) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
try {
  mkdirSync(root);
  execFileSync('git', ['init', '-q'], { cwd: root });
  put(root, '.gitignore', 'public/models/\nscratch-in/\n');
  put(root, 'tools/gen-fills.mjs', '');
  put(root, 'public/models/a.glb', 'A');
  put(root, 'public/models/o1.glb', 'O1');
  put(root, 'public/models/loose.glb', 'L');
  put(root, 'scratch-in/data.json', '{}');
  put(store, 'a.glb', 'A');
  const pins = { '/models/a.glb': { sha256: sha('A') }, '/models/o1.glb': { sha256: sha('O1') }, '/models/o2.glb': { sha256: sha('O2') },
    '/models/barak.glb': { sha256: sha('B') } };
  const state = {
    steps: {
      fills: { toolFiles: ['tools/gen-fills.mjs', 'public/models/a.glb', 'public/models/barak.glb', 'node_modules/x/index.js'], foreignTables: [] },
      gate: { toolFiles: ['public/models/o1.glb', 'public/models/o2.glb'], foreignTables: [] },
      probe: { toolFiles: ['scratch-in/data.json', 'public/models/loose.glb'], foreignTables: [] },
      plain: { toolFiles: ['tools/gen-fills.mjs'], foreignTables: [] },
    },
    world: { steps: { collision: { toolFiles: ['tools/gen-fills.mjs'], mapFiles: { m1: ['public/models/m1.glb'], m2: [] } } } },
  };
  const fills = { name: 'fills' }, gate = { name: 'gate', stamp: () => null }, probe = { name: 'probe' }, plain = { name: 'plain' };
  const collision = { name: 'collision', universe: 'maps' };
  const scoped = { 'public/models/barak.glb': ['barak'] };
  const asked = [];
  const spy = (dir, paths, options) => { asked.push(...paths); return gitIgnored(dir, paths, options); };
  const plan = (steps) => plannedInputs({ root, state, plan: steps, scoped, ignored: spy });
  const check = (inputs, seen) => checkInputs({ root, inputs, pins, store, seen });

  // ---- the input set: the graph's files the work tree ignores; node_modules never asked; id-scoped inputs only for their ids
  const planned = await plan([{ definition: fills, ids: ['t72'] }]);
  assert.equal(planned.workTree, true);
  assert.deepEqual([...planned.inputs.keys()], ['public/models/a.glb'], 'a tracked tool file is no input here; the Barak-like source is scoped to its id');
  assert.ok(!asked.some((path) => path.startsWith('node_modules/')), 'node_modules is the toolchain\'s, never asked of git');
  assert.deepEqual([...(await plan([{ definition: fills, ids: ['barak'] }])).inputs.keys()], ['public/models/a.glb', 'public/models/barak.glb'], 'scoped: needed when its id runs');
  assert.deepEqual([...(await plan([{ definition: fills, ids: null }])).inputs.keys()], ['public/models/a.glb', 'public/models/barak.glb'], 'scoped: needed on a whole-fleet run');
  assert.deepEqual([...(await plan([{ definition: collision, ids: ['m2'] }])).inputs.keys()], [], 'a world step: only its planned maps\' files');
  assert.deepEqual([...(await plan([{ definition: collision, ids: null }])).inputs.keys()], ['public/models/m1.glb'], 'a world step on every map');

  // ---- (3) control: present and pinned passes; a plan that names no ignored file checks nothing
  const pass = check((await plan([{ definition: fills, ids: ['t72'] }])).inputs);
  assert.deepEqual([pass.problems, pass.verified.map((line) => line.path), pass.hashed.files], [[], ['public/models/a.glb'], 1], 'control: the file present passes');
  const none = check((await plan([{ definition: plain, ids: null }])).inputs);
  assert.deepEqual([none.problems, none.verified, none.unpinned, none.tolerated, none.hashed.files], [[], [], [], [], 0], 'control: no ignored input, nothing checked');

  // ---- (1) absent: a problem naming the path, the step and the store's copy
  rmSync(join(root, 'public/models/a.glb'));
  const absent = check((await plan([{ definition: fills, ids: ['t72'] }])).inputs);
  assert.deepEqual(absent.problems.map(({ path, kind, steps }) => [path, kind, steps]), [['public/models/a.glb', 'absent', ['fills']]], '(1) the absent GLB is a problem');
  const absentLine = describe(absent.problems[0], root);
  assert.ok(absentLine.includes('public/models/a.glb absent (needed by fills)') && absentLine.includes(`cp '${join(store, 'a.glb')}'`),
    `(1) the line names the path, the step and the store's copy: ${absentLine}`);

  // ---- (2) altered bytes: a problem naming both hashes
  put(root, 'public/models/a.glb', 'A, edited');
  const altered = check((await plan([{ definition: fills, ids: ['t72'] }])).inputs);
  assert.deepEqual(altered.problems.map(({ kind }) => kind), ['mismatch'], '(2) altered bytes are a problem');
  const alteredLine = describe(altered.problems[0], root);
  assert.ok(alteredLine.includes(sha('A, edited')) && alteredLine.includes(sha('A')), `(2) both hashes named: ${alteredLine}`);
  put(root, 'public/models/a.glb', 'A');

  // ---- (5) a git-ignored input outside public/models: absent fails too, outside the store's scope; present and unpinned is listed
  rmSync(join(root, 'scratch-in/data.json'));
  const nonModel = check((await plan([{ definition: probe, ids: null }])).inputs);
  assert.deepEqual(nonModel.problems.map(({ path, kind }) => [path, kind]), [['scratch-in/data.json', 'absent']], '(5) a non-model ignored input that is absent fails');
  assert.ok(describe(nonModel.problems[0], root).includes('outside the canonical store\'s scope'), '(5) no store path is invented for it');
  assert.deepEqual(nonModel.unpinned.map((line) => line.path), ['public/models/loose.glb'], 'an unpinned file need only exist, and is listed');
  assert.ok(report(nonModel, root).some((line) => line.includes('unpinned') && line.includes('public/models/loose.glb')), 'the unpinned file is in the report');

  // ---- (6) a step that runs without the file: its miss is reported, never failed, never dropped
  const tolerant = check((await plan([{ definition: gate, ids: null }])).inputs);
  assert.deepEqual([tolerant.problems, tolerant.tolerated.map(({ path, kind }) => [path, kind])], [[], [['public/models/o2.glb', 'absent']]],
    '(6) the tolerant step\'s miss is tolerated');
  assert.ok(report(tolerant, root).some((line) => line.includes('tolerated') && line.includes('public/models/o2.glb')), '(6) and reported');
  const both = check((await plan([{ definition: gate, ids: null }, { definition: { name: 'strict', stamp: undefined }, ids: null }])).inputs);
  assert.deepEqual(both.problems, [], 'a step that does not name the file adds no need for it');
  state.steps.strict = { toolFiles: ['public/models/o2.glb'], foreignTables: [] };
  const shared = check((await plan([{ definition: gate, ids: null }, { definition: { name: 'strict' }, ids: null }])).inputs);
  assert.deepEqual(shared.problems.map(({ path, steps }) => [path, steps]), [['public/models/o2.glb', ['gate', 'strict']]],
    'one strict step that needs a file makes its miss a problem, whoever else tolerates it');

  // ---- what one chain settled is not hashed again
  const seen = new Map();
  assert.equal(check((await plan([{ definition: fills, ids: ['barak'] }])).inputs, seen).hashed.files, 1, 'the first check hashes (the absent barak.glb hashes nothing)');
  assert.equal(check((await plan([{ definition: fills, ids: ['barak'] }])).inputs, seen).hashed.files, 0, 'a later step\'s check reuses the chain\'s outcomes');

  // ---- a root that is no git work tree: nothing is git-ignored, and the report says so
  const loose = join(base, 'loose');
  mkdirSync(loose);
  assert.equal(await gitIgnored(loose, ['public/models/a.glb']), null);
  const outside = await plannedInputs({ root: loose, state, plan: [{ definition: fills, ids: null }] });
  assert.deepEqual([outside.workTree, outside.inputs.size], [false, 0]);
  assert.match(report(checkInputs({ root: loose, inputs: outside.inputs, workTree: false }), loose)[0], /no git work tree/);
} finally {
  rmSync(base, { recursive: true, force: true });
}

// ---- the real tables: the pin key is the page path, the store mirrors public/models, and the Barak sha has one owner
assert.equal(pinOf(BARAK_SOURCE_CONFIGURATION.source.path), BARAK_SOURCE_CONFIGURATION.source.sha256, 'oracle-pins reads the Barak pin from its owner');
assert.equal(storeOf('public/models/community-candidates/x.glb', '/s'), '/s/community-candidates/x.glb');
assert.equal(storeOf('scratch-in/x.json', '/s'), null);
const pinsText = readFileSync(resolve(import.meta.dirname, '../oracle-pins.mjs'), 'utf8');
assert.ok(!pinsText.includes(BARAK_SOURCE_CONFIGURATION.source.sha256), 'tools/oracle-pins.mjs holds no copy of the Barak sha (its owner is barak-source-openings.mjs)');
assert.deepEqual(Object.keys(ID_SCOPED), [BARAK_SOURCE_CONFIGURATION.source.path], 'the one id-scoped input is the Barak source');
assert.ok(Object.values(ORACLE_PINS).every((entry) => /^[0-9a-f]{64}$/.test(entry.sha256)), 'every pin is a sha256');

console.log('preflight.selftest: PASS (absent and altered inputs fail naming path, hashes and store; a tolerant step\'s miss reported; '
  + 'unpinned listed; id-scoped; non-model inputs; no work tree, nothing ignored; one Barak sha)');
