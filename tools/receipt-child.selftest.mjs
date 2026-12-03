// receipt-child.selftest.mjs — a receipt's child bounded by its tree's CPU, in spawnSync's shape (tools/receipt-child.mjs,
// arch-38). Pass rules, written before measuring (~/cot-lanes/arch-governance/r38/PASS-RULES.md RC1-RC3):
// RC1 the shape: a child's exit status, stdout and stderr come back as spawnSync's did; a wall `timeout` is refused.
// RC2 a hang is still red: a child spinning past its CPU budget (also one run with an empty PATH), and an idle
//     one past its hang cap, end with status 1 and the verdict on stderr.
// RC3 the class: a child that needs 0.4 s of CPU, run under the starver (tools/receipt-starver.mjs: its group stopped
//     250 ms of every 300 ms), passes on a 5 s CPU budget; planted, the same child on spawnSync's 1 s wall timeout fails.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { spawnBudgeted } from './receipt-child.mjs';

const node = process.execPath;
// RC1
const shaped = spawnBudgeted(node, ['-e', "process.stdout.write('out'); process.stderr.write('err'); process.exit(3)"], { encoding: 'utf8', budgetS: 30 });
assert.deepEqual([shaped.status, shaped.stdout, shaped.stderr], [3, 'out', 'err'], 'RC1: status, stdout and stderr pass through');
assert.equal(spawnBudgeted(node, ['-e', ''], { encoding: 'utf8', budgetS: 30 }).status, 0, 'RC1: a clean exit is 0');
assert.throws(() => spawnBudgeted(node, ['-e', ''], { budgetS: 30, timeout: 1000 }), /not a wall timeout/, 'RC1: a wall timeout is refused');

// RC2
const spun = spawnBudgeted(node, ['-e', 'for (;;) {}'], { encoding: 'utf8', budgetS: 1, hangS: 600, pollMs: 200, graceMs: 500 });
assert.equal(spun.status, 1, 'RC2: a child spinning past its CPU budget is stopped, status 1');
assert.match(spun.stderr, /CPU budget 1 s spent/, 'RC2: the budget verdict is on stderr');
const idle = spawnBudgeted(node, ['-e', 'setTimeout(() => {}, 600_000)'], { encoding: 'utf8', budgetS: 60, hangS: 2, pollMs: 200 });
assert.equal(idle.status, 1, 'RC2: an idle child past its hang cap is stopped, status 1');
assert.match(idle.stderr, /no CPU progress/, 'RC2: the hang verdict is on stderr');
// a hermetic child (PATH empty; unset falls back to the system path): the runner still reads its tree (ps by its path)
// and stops it (planted, a bare ps: every sample failed and the spinner ran on past 20 s)
const hermetic = spawnBudgeted(node, ['-e', 'for (;;) {}'], { encoding: 'utf8', budgetS: 1, hangS: 600, pollMs: 200, graceMs: 500, env: { PATH: '' } });
assert.equal(hermetic.status, 1, `RC2: a spinner run with an empty PATH is stopped too (${hermetic.stderr})`);

// RC3
const starver = resolve(import.meta.dirname, 'receipt-starver.mjs');
const work = 'const end = process.cpuUsage().user + 400_000; while (process.cpuUsage().user < end) {} console.log("done")';
const starved = [starver, '--run=50', '--stop=250', '--', node, '-e', work];
const budgeted = spawnBudgeted(node, starved, { encoding: 'utf8', budgetS: 5, pollMs: 200 });
assert.equal(budgeted.status, 0, `RC3: starved, the child passes on its CPU budget (${budgeted.stderr})`);
const walled = spawnSync(node, starved, { encoding: 'utf8', timeout: 1000 });
assert.notEqual(walled.status, 0, 'RC3 planted: the same starved child fails a 1 s wall timeout');

console.log('receipt-child.selftest: PASS (RC1 spawnSync\'s shape, a wall timeout refused; RC2 a spinner past its budget and an idle child '
  + 'past its hang cap stopped; RC3 a starved child passes on its CPU budget and fails a 1 s wall timeout)');
