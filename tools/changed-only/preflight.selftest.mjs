// (arch-21, T-tools-6) The regen chain's preflight (tools/changed-only/preflight.mjs) on a real git work tree: a planned
// step's git-ignored input that is absent is a problem naming the path and the steps; the same miss on a step that runs
// without the file (`stamp`) is reported, never dropped; a present file is listed; a root that is no work tree has nothing
// git-ignored. The chain end to end (refused before any step, --check included) is tools/changed-only/chain.selftest.mjs.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkInputs, describe, gitIgnored, plannedInputs, report } from './preflight.mjs';

const base = mkdtempSync(join(tmpdir(), 'cot-preflight-'));
const root = join(base, 'tree');
const put = (dir, rel, text) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
try {
  mkdirSync(root);
  execFileSync('git', ['init', '-q'], { cwd: root });
  put(root, '.gitignore', 'scratch-in/\n');
  put(root, 'tools/gen-fills.mjs', '');
  put(root, 'scratch-in/a.bin', 'A');
  put(root, 'scratch-in/o1.bin', 'O1');
  const state = {
    steps: {
      fills: { toolFiles: ['tools/gen-fills.mjs', 'scratch-in/a.bin', 'node_modules/x/index.js'], foreignTables: [] },
      lenient: { toolFiles: ['scratch-in/o1.bin', 'scratch-in/o2.bin'], foreignTables: [] },
      plain: { toolFiles: ['tools/gen-fills.mjs'], foreignTables: [] },
    },
    world: { steps: { collision: { toolFiles: ['tools/gen-fills.mjs'], mapFiles: { m1: ['scratch-in/m1.bin'], m2: [] } } } },
  };
  const fills = { name: 'fills' }, lenient = { name: 'lenient', stamp: () => null }, plain = { name: 'plain' };
  const collision = { name: 'collision', universe: 'maps' };
  const asked = [];
  const spy = (dir, paths, options) => { asked.push(...paths); return gitIgnored(dir, paths, options); };
  const plan = (steps) => plannedInputs({ root, state, plan: steps, ignored: spy });
  const check = (inputs, seen) => checkInputs({ root, inputs, seen });

  // ---- the input set: the graph's files the work tree ignores; node_modules never asked
  const planned = await plan([{ definition: fills, ids: ['t72'] }]);
  assert.equal(planned.workTree, true);
  assert.deepEqual([...planned.inputs.keys()], ['scratch-in/a.bin'], 'a tracked tool file is no input here');
  assert.ok(!asked.some((path) => path.startsWith('node_modules/')), 'node_modules is the toolchain\'s, never asked of git');
  assert.deepEqual([...(await plan([{ definition: collision, ids: ['m2'] }])).inputs.keys()], [], 'a world step: only its planned maps\' files');
  assert.deepEqual([...(await plan([{ definition: collision, ids: null }])).inputs.keys()], ['scratch-in/m1.bin'], 'a world step on every map');

  // ---- control: present passes and is listed; a plan that names no ignored file checks nothing
  const pass = check((await plan([{ definition: fills, ids: ['t72'] }])).inputs);
  assert.deepEqual([pass.problems, pass.present.map((line) => line.path)], [[], ['scratch-in/a.bin']], 'control: the file present passes');
  assert.ok(report(pass, root).some((line) => line.includes('present') && line.includes('scratch-in/a.bin')), 'the present file is in the report');
  const none = check((await plan([{ definition: plain, ids: null }])).inputs);
  assert.deepEqual([none.problems, none.present, none.tolerated], [[], [], []], 'control: no ignored input, nothing checked');

  // ---- absent: a problem naming the path and the step
  rmSync(join(root, 'scratch-in/a.bin'));
  const absent = check((await plan([{ definition: fills, ids: ['t72'] }])).inputs);
  assert.deepEqual(absent.problems.map(({ path, kind, steps }) => [path, kind, steps]), [['scratch-in/a.bin', 'absent', ['fills']]], 'the absent input is a problem');
  assert.equal(describe(absent.problems[0]), 'scratch-in/a.bin absent (needed by fills)');
  assert.ok(report(absent, root).some((line) => line === 'preflight: PROBLEM: scratch-in/a.bin absent (needed by fills)'), 'and reported');
  put(root, 'scratch-in/a.bin', 'A');

  // ---- a step that runs without the file: its miss is reported, never failed, never dropped
  const tolerant = check((await plan([{ definition: lenient, ids: null }])).inputs);
  assert.deepEqual([tolerant.problems, tolerant.tolerated.map(({ path, kind }) => [path, kind])], [[], [['scratch-in/o2.bin', 'absent']]],
    'the tolerant step\'s miss is tolerated');
  assert.ok(report(tolerant, root).some((line) => line.includes('tolerated') && line.includes('scratch-in/o2.bin')), 'and reported');
  const both = check((await plan([{ definition: lenient, ids: null }, { definition: { name: 'strict', stamp: undefined }, ids: null }])).inputs);
  assert.deepEqual(both.problems, [], 'a step that does not name the file adds no need for it');
  state.steps.strict = { toolFiles: ['scratch-in/o2.bin'], foreignTables: [] };
  const shared = check((await plan([{ definition: lenient, ids: null }, { definition: { name: 'strict' }, ids: null }])).inputs);
  assert.deepEqual(shared.problems.map(({ path, steps }) => [path, steps]), [['scratch-in/o2.bin', ['lenient', 'strict']]],
    'one strict step that needs a file makes its miss a problem, whoever else tolerates it');

  // ---- what one chain settled is not looked at again
  const seen = new Map();
  check((await plan([{ definition: fills, ids: null }])).inputs, seen);
  rmSync(join(root, 'scratch-in/a.bin'));
  assert.deepEqual(check((await plan([{ definition: fills, ids: null }])).inputs, seen).problems, [], 'a later step\'s check reuses the chain\'s outcomes');
  assert.equal(check((await plan([{ definition: fills, ids: null }])).inputs).problems.length, 1, 'control: a fresh check sees the miss');

  // ---- a root that is no git work tree: nothing is git-ignored, and the report says so
  const loose = join(base, 'loose');
  mkdirSync(loose);
  assert.equal(await gitIgnored(loose, ['scratch-in/a.bin']), null);
  const outside = await plannedInputs({ root: loose, state, plan: [{ definition: fills, ids: null }] });
  assert.deepEqual([outside.workTree, outside.inputs.size], [false, 0]);
  assert.match(report(checkInputs({ root: loose, inputs: outside.inputs, workTree: false }), loose)[0], /no git work tree/);
} finally {
  rmSync(base, { recursive: true, force: true });
}

console.log('preflight.selftest: PASS (absent inputs fail naming path and steps; a tolerant step\'s miss reported; present listed; '
  + 'a chain looks once; no work tree, nothing ignored)');
