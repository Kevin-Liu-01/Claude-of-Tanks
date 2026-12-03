// capture-hold-ready.selftest.mjs — a warm page's ready wait (tools/capture-hold.mjs, arch-38; Main 2026-12-02, the
// photo-mode-gauntlet wait that ran out its 900 s holding the render lock at load 40-88 on 280.2's live smoke).
// Pass rules, written before measuring (~/cot-lanes/arch-governance/r38/PASS-RULES.md, G1-G3):
// G1 the verdict: a timeout is STARVED when the page had under READY_CPU_FLOOR_S of CPU while the machine withheld at
//    least READY_STARVED_SHARE of the span; a page that had more CPU, or that idled on a quiet machine, is red.
// G2 end to end, a fake page whose ready never comes (its CPU read as CDP ThreadTime): an idle one, and one whose tasks
//    took wall but little CPU, run under the starver (tools/receipt-starver.mjs) exit
//    STARVED (75); a busy one (its CPU climbs) is red quiet or starved; the idle one with no starver is red or STARVED,
//    never a pass (on this shared machine the load itself may withhold the share). Planted: without the STARVED branch
//    the starved idle page is red.
// G3 a re-warm inside the hold gets at most the cap's time left (the lock's heldCapMs); with under 30 s left it is not
//    started; a lock that names no cap leaves the record's own wait.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { budgetedSync } from './changed-only/childBudget.mjs';
import { READY_CPU_FLOOR_S, READY_STARVED_SHARE, readyTimeoutVerdict, runWarmHold } from './capture-hold.mjs';
import { SELFTEST_STARVED_EXIT } from './selftest-verdict.mjs';

// G1
assert.ok(readyTimeoutVerdict({ pageCpuS: 2, wallS: 900, starvedS: 400 }), 'G1: little page CPU while the machine withheld 44 %: STARVED');
assert.equal(readyTimeoutVerdict({ pageCpuS: 2, wallS: 900, starvedS: 5 }), null, 'G1: little page CPU on a quiet machine: a stuck page, red');
assert.equal(readyTimeoutVerdict({ pageCpuS: READY_CPU_FLOOR_S + 1, wallS: 900, starvedS: 600 }), null, 'G1: a page that had its CPU and is not ready: red');
assert.equal(readyTimeoutVerdict({ pageCpuS: null, wallS: 900, starvedS: 600 }), null, 'G1: a page that cannot say its CPU: red');
assert.ok(readyTimeoutVerdict({ pageCpuS: 0, wallS: 100, starvedS: 100 * READY_STARVED_SHARE }), 'G1: the share is inclusive');

// G2
const dir = mkdtempSync(join(tmpdir(), 'cot-ready-wait-'));
try {
  const hold = pathToFileURL(resolve(import.meta.dirname, 'capture-hold.mjs')).href;
  /** A page whose ready never comes; `cpuStepS`: the main-thread CPU (CDP ThreadTime) it reports more at each read;
   *  `taskStepS`: the time in tasks (page.metrics()'s TaskDuration, wall in tasks) it reports more. */
  const fixtureFor = (name, cpuStepS, taskStepS = cpuStepS) => { const file = join(dir, name); writeFileSync(file, [
    `import { warmPage } from '${hold}';`,
    'const page = {',
    '  async setViewport() {}, async evaluateOnNewDocument() {}, async goto() {}, async evaluate() {},',
    `  cpu: 0, task: 0, async metrics() { this.task += ${taskStepS}; return { TaskDuration: this.task }; },`,
    `  async createCDPSession() { const page = this; return { async send(method) { if (method !== 'Performance.getMetrics') return {}; page.cpu += ${cpuStepS}; return { metrics: [{ name: 'ThreadTime', value: page.cpu }] }; } }; },`,
    "  waitForFunction(_ready, { timeout }) { return new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('Waiting failed: timeout exceeded'), { name: 'TimeoutError' })), timeout)); },",
    '};',
    "await warmPage({ newPage: async () => page }, 'http://fixture.test/', { ready: 'window.__GAME_READY === true', readyTimeoutMs: 2000 });",
  ].join('\n')); return file; };
  const idle = fixtureFor('never-ready-idle.mjs', 0.25), busy = fixtureFor('never-ready-busy.mjs', 50);
  // a starved page busy in its tasks: wall in tasks climbs, its thread's CPU does not (the review's case: read from
  // TaskDuration, it was red)
  const taskBound = fixtureFor('never-ready-starved-tasks.mjs', 0.25, 50);
  const starver = resolve(import.meta.dirname, 'receipt-starver.mjs');
  const run = (fixture, starved) => {
    try {
      budgetedSync(process.execPath, starved ? [starver, '--run=50', '--stop=250', '--', process.execPath, fixture] : [fixture],
        { budgetS: 60, hangS: 120, encoding: 'utf8', stdio: 'pipe' });
      return 0;
    } catch (error) {
      return error.status ?? 1;
    }
  };
  assert.equal(run(idle, true), SELFTEST_STARVED_EXIT, 'G2: starved, an idle page\'s wait is STARVED');
  assert.equal(run(taskBound, true), SELFTEST_STARVED_EXIT, 'G2: starved, a page whose tasks took wall but little CPU is STARVED (its CPU is ThreadTime, not TaskDuration)');
  // a page that had its CPU (50 s more at the timeout than at the start) is red at any load, starved or not
  assert.deepEqual([run(busy, false), run(busy, true)], [1, 1], 'G2: a page that had its CPU and is not ready is red, quiet or starved');
  // the idle page run with no starver is red on a quiet machine; on this shared one (load 100-300) the machine may itself
  // withhold the share, and STARVED is then the right verdict: either, never a pass
  const quietIdle = run(idle, false);
  assert.ok(quietIdle === 1 || quietIdle === SELFTEST_STARVED_EXIT, `G2: the idle page with no starver is red or STARVED, never a pass (${quietIdle})`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// G3: a fake lock that names its cap, a page lost at the thaw
async function rewarmAt(heldCapMs) {
  const calls = [];
  const lock = {
    async acquire(_ms, { prepare }) { return prepare(); },
    refresh() { return true; },
    release() { return true; },
    ...(heldCapMs === undefined ? {} : { get heldCapMs() { return heldCapMs; } }),
  };
  const page = { name: 'a' };
  await runWarmHold({ lock, log: () => {}, maxFrozenMinutes: 0, freeze: async () => 'session', thaw: async () => {},
    check: async () => ({ ok: false, why: 'Execution context was destroyed' }), rewarm: async (_page, options) => { calls.push(options); },
    warm: async () => ({ pages: [page] }), shoot: async () => {} });
  return calls;
}
const capped = await rewarmAt(20 * 60_000);
assert.equal(capped.length, 1, 'G3 setup: the lost page is re-warmed');
assert.ok(capped[0].readyTimeoutMs > 19 * 60_000 && capped[0].readyTimeoutMs <= 20 * 60_000, `G3: its ready wait is the cap's time left (${capped[0].readyTimeoutMs} ms)`);
assert.deepEqual(await rewarmAt(10_000), [], 'G3: with under 30 s of the cap left it is not started');
assert.deepEqual(await rewarmAt(undefined), [{}], 'G3: a lock that names no cap leaves the record\'s own wait');

console.log(`capture-hold-ready.selftest: PASS (G1 STARVED under ${READY_CPU_FLOOR_S} s of page CPU with ${READY_STARVED_SHARE * 100} % withheld, `
  + 'red otherwise; G2 a never-ready idle page is STARVED starved, a busy one red at any load; G3 an in-hold re-warm gets the cap\'s time left)');
