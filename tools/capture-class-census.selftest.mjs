// capture-class-census.selftest.mjs — capture-hold callers name their lock class (tools/capture-class-census.mjs, arch-38;
// Main 2026-12-03). Pass rules, written before the census ran (~/cot-lanes/arch-governance/r38/PASS-RULES.md CC1-CC3):
// CC1 a hold call with no `lockClass` in its arguments is found (each of the four holds), one that names it is not, and a
//     function's own definition is no call.
// CC2 the ledger equals the census and only shrinks: planted, a new file holding unnamed is undeclared, a declared one
//     gaining an unnamed call grew, and a file that named its classes must lower its row.
// CC3 the fix it came for holds: tank-regen-changed's GPU holds name 'render' and it is in no ledger row. Planted, the
//     regen as it stood before (its two runInCaptureHold calls unnamed) is found twice.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { census, detect, ledgerDrift, readLedger } from './capture-class-census.mjs';

const root = resolve(import.meta.dirname, '..');
const fns = (text) => detect(text).map((call) => call.fn);

// CC1
for (const fn of ['runInCaptureHold', 'withCaptureHold', 'runWarmHold', 'openCaptureHold']) {
  assert.deepEqual(fns(`await ${fn}(work, { label: 'shots', bounded: true });`), [fn], `CC1: an unnamed ${fn} is found (the default is exclusive timing)`);
  assert.deepEqual(fns(`await ${fn}(work, {\n  label: 'shots',\n  lockClass: 'render',\n});`), [], `CC1: ${fn} naming its class is not`);
}
assert.deepEqual(fns('export async function runInCaptureHold(work, { lockClass = null } = {}) {}\nfunction openCaptureHold(options) {}'), [],
  'CC1: a definition is no call');
assert.deepEqual(fns("const hold = await openCaptureHold({ lock, label: 'a', fn: (x) => g(x) });"), ['openCaptureHold'],
  'CC1: a call\'s arguments run to its own closing parenthesis (nested calls inside them included)');

// CC2
const found = census(root);
const ledger = readLedger(root);
assert.deepEqual(ledgerDrift(found, ledger), { undeclared: [], grew: [], shrank: [], gone: [] },
  'CC2: every unnamed hold call is declared (node tools/capture-class-census.mjs --check names the difference)');
const someFile = Object.keys(ledger.callers)[0];
assert.deepEqual(ledgerDrift({ ...found, 'tools/new-shots.mjs': 1 }, ledger).undeclared, ['tools/new-shots.mjs'], 'CC2 planted: a new unnamed holder is undeclared');
assert.deepEqual(ledgerDrift({ ...found, [someFile]: found[someFile] + 1 }, ledger).grew, [someFile], 'CC2 planted: a declared file gaining an unnamed call grew');
const named = { ...found };
delete named[someFile];
assert.deepEqual(ledgerDrift(named, ledger).gone, [someFile], 'CC2 planted: a file that named its classes must leave the ledger');

// CC3
assert.ok(!('tools/tank-regen-changed.mjs' in ledger.callers) && !('tools/tank-regen-changed.mjs' in found), 'CC3: the regen names its holds\' class');
assert.match(readFileSync(resolve(root, 'tools/tank-regen-changed.mjs'), 'utf8'), /const GPU_STEP_LOCK_CLASS = 'render';/, 'CC3: its GPU steps hold as renders');
// the regen's two holds as they stood at 704b929706 (embedded: the file changes as it is fixed)
const before = [
  '    const run = await runInCaptureHold(async (env, { secondsLeft }) => {',
  '      return runChild([step.tool, ...step.flags], { niced: false, timeoutS: secondsLeft(), env });',
  '    }, { label: `regen ${step.name}-${index + 1}`, baseEnv: childEnv, log, bounded: true });',
  '    return runInCaptureHold((env, { secondsLeft }) => runChild(runArgs, { niced: false, timeoutS: secondsLeft(), label, env }), { bounded: true, label: `regen ${label}`, baseEnv: childEnv, log });',
].join('\n');
assert.deepEqual(fns(before), ['runInCaptureHold', 'runInCaptureHold'], 'CC3 planted: the regen as it stood (its holds unnamed, so timing) is found twice');

const total = Object.values(found).reduce((sum, count) => sum + count, 0);
console.log(`capture-class-census.selftest: PASS (${total} unnamed hold calls in ${Object.keys(found).length} files, declared and shrinking; `
  + 'each hold found unnamed and passed named; planted: a new, a grown and a named file caught; the regen\'s old unnamed holds found)');
