// (arch-26) The regen chain's dependent writes (tools/changed-only/dependents.mjs): a dependent that declares `hold` writes
// inside a capture hold of that class, bounded (its child limited to what is left of the hold's cap); one that does not
// writes as a niced CPU child, as every dependent did. The chain's table declares the garage display atlas, which launches
// Chrome, with a render hold, after the icons step it samples. Fakes stand in for the runners: no lock is taken.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { runDependentWrite } from './dependents.mjs';
import { DEPENDENTS } from './steps.mjs';

const calls = [];
const runChild = async (argv, options) => { calls.push({ kind: 'child', argv, options }); return { code: 0, out: 'x.out' }; };
const runInCaptureHold = async (work, options) => {
  calls.push({ kind: 'hold', options });
  return work({ HELD: '1' }, { secondsLeft: () => 1190 });
};
const deps = { runChild, runInCaptureHold, childEnv: { BASE: '1' }, log: () => {} };

// a dependent with a render hold: its write runs inside the hold, of that class, bounded, its child timed by the hold
await runDependentWrite({ name: 'atlas', tool: 'tools/atlas.mjs', write: ['--go'], hold: 'render' }, deps);
assert.deepEqual(calls.map((call) => call.kind), ['hold', 'child'], 'the write runs inside a capture hold');
assert.deepEqual([calls[0].options.lockClass, calls[0].options.bounded, calls[0].options.label], ['render', true, 'regen atlas'], 'a render hold, bounded');
assert.deepEqual([calls[1].argv, calls[1].options.niced, calls[1].options.timeoutS, calls[1].options.env], [['tools/atlas.mjs', '--go'], false, 1190, { HELD: '1' }],
  'its child runs un-niced under the hold\'s environment, limited to what is left of the cap');

// control: a dependent without one writes as a niced CPU child, no hold
calls.length = 0;
await runDependentWrite({ name: 'docs', tool: 'tools/docs.mjs', write: ['--write'] }, deps);
assert.deepEqual([calls.map((call) => call.kind), calls[0].options.niced, calls[0].options.timeoutS], [['child'], true, 900], 'control: no hold, a niced CPU child');

// (tank-photos-281) a dependent that renders through holds of its own: no outer hold, un-niced, on its wall-clock limit
calls.length = 0;
await runDependentWrite({ name: 'pictures', tool: 'tools/pictures.mjs', write: ['--write'], renders: true, timeoutS: 21600 }, deps);
assert.deepEqual([calls.map((call) => call.kind), calls[0].options.niced, calls[0].options.timeoutS], [['child'], false, 21600],
  'a renders dependent: no outer hold, an un-niced child on its own wall-clock limit (the CPU watchdog would stop it queued)');

// the chain's table: the atlas follows the icons step under a render hold; the other dependents take none
const atlas = DEPENDENTS.find((entry) => entry.name === 'garageAtlas');
assert.deepEqual([atlas?.after, atlas?.hold, atlas?.check], [['icons'], 'render', ['--check', '--strict']], 'the garage atlas follows icons, strict, under a render hold');
assert.deepEqual(DEPENDENTS.filter((entry) => entry.hold).map((entry) => entry.name), ['garageAtlas'], 'only the atlas renders');

console.log('dependents.selftest: PASS (a render dependent writes in a bounded render hold; a renders dependent un-niced on its wall-clock limit; the others as niced CPU children; the atlas follows icons)');
