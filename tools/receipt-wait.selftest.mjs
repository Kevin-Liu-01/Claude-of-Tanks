// receipt-wait.selftest.mjs — waits bounded by the time the receipt had (tools/receipt-wait.mjs, arch-38).
// Pass rules, written before measuring (~/cot-lanes/arch-governance/r38/PASS-RULES.md W1, W2):
// W1 driven by hand (the meter's seams): a wait whose wall runs 10x its budget while the thread is starved does not
//    expire; an idle wait expires at its budget; a predicate met in time resolves; past the hard cap with the budget not
//    had, the verdict is STARVED (exit code 75), never a timeout.
// W2 under the starver (tools/receipt-starver.mjs: the fixture's own process group stopped 250 ms of every 300 ms): a
//    fixture waiting on a 200 ms timer chain with a 600 ms wall deadline (the old copy-pasted waitFor) fails; the same
//    fixture on receipt-wait passes, and passes with no starver; a fixture whose event never comes fails on receipt-wait
//    too (a hang is still red). The old form's quiet run is printed, not judged: at load it fails on its own (the class).
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { budgetedSync } from './changed-only/childBudget.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createStarvationMeter } from './starvation-meter.mjs';
import { createReceiptClock, hardCapFor, holdsWithin, outcomeWithin, settles, StarvedError, waitFor, watchdog, within } from './receipt-wait.mjs';
import { SELFTEST_STARVED_EXIT } from './selftest-verdict.mjs';

// ---- W1, by hand: wall `t` and thread CPU `c` advance only when the test says so -----------------------------------
function handClock() {
  let t = 0, c = 0;
  const meter = createStarvationMeter({ periodMs: 5, now: () => t, cpuNow: () => c });
  const clock = createReceiptClock({ meter, now: () => t, autoSample: false });
  meter.sample();
  /** Pass `ms` of wall: `cpu` of it run, the thread idle or starved for the rest, sampled every `step` ms. */
  const pass = (ms, { starved = false, step = 5 } = {}) => {
    for (let done = 0; done < ms; done += step) {
      t += step;
      // a starved step: the 5 ms timer fires 95 ms late (20x the wall); an idle step: on time (idle up to the period)
      if (starved) t += 95;
      c += 0.01;
      meter.sample();
    }
  };
  return { clock, pass, now: () => t };
}

{
  const hand = handClock();
  let polls = 0;
  // starved: each 5 ms poll costs 100 ms of wall, 95 of them withheld: 5 s had takes 100 s of wall
  await assert.rejects(waitFor(() => false, { label: 'never', budgetMs: 5000, hardCapMs: 200_000, clock: hand.clock,
    sleep: async () => { polls++; hand.pass(5, { starved: true }); } }), /timeout: never/, 'W1: a starved wait still runs out its budget once it had it');
  assert.ok(hand.now() > 10 * 5000, `W1: the starved wait outlived 10x its budget in wall (${hand.now()} ms of wall, ${polls} polls) before expiring`);
}
{
  const hand = handClock();
  await assert.rejects(waitFor(() => false, { label: 'idle', budgetMs: 1000, clock: hand.clock, sleep: async () => hand.pass(10) }),
    /timeout: idle/, 'W1: an idle wait expires at its budget');
  assert.ok(hand.now() < 1100, `W1: the idle wait expired near its budget (${hand.now()} ms of wall)`);
}
{
  const hand = handClock();
  let polls = 0;
  await waitFor(() => polls >= 3, { budgetMs: 1000, clock: hand.clock, sleep: async () => { polls++; hand.pass(10); } });
  assert.equal(polls, 3, 'W1: a predicate met in time resolves');
}
{
  const hand = handClock();
  await assert.rejects(waitFor(() => false, { label: 'starved', budgetMs: 5000, hardCapMs: 20_000, clock: hand.clock,
    sleep: async () => hand.pass(5, { starved: true }) }), (error) => error instanceof StarvedError && error.exitCode === SELFTEST_STARVED_EXIT,
  'W1: past the hard cap with the budget not had, the verdict is STARVED');
}
{
  // holdsWithin's quiet false is for a wait that ran out its time; starved past the cap it is STARVED, never false
  const hand = handClock();
  await assert.rejects(holdsWithin(() => false, 5000, { hardCapMs: 20_000, clock: hand.clock, sleep: async () => hand.pass(5, { starved: true }) }),
    StarvedError, 'W1: holdsWithin starved past the hard cap is STARVED, not a quiet false');
  const late = handClock();
  await assert.rejects(outcomeWithin(new Promise(() => {}), 5000, { hardCapMs: 20_000, clock: late.clock, sleep: async () => late.pass(5, { starved: true }) }),
    StarvedError, 'W1: outcomeWithin starved past the hard cap is STARVED, never a quiet pending');
}
{
  // (the arch-38 review) an idle hang on a loaded machine: each 10 ms poll wakes 45 ms late. Sampled every 50 ms (the
  // clock's period) the meter credits most of the wall and the hang is red; planted, sampled every 5 ms it read nine
  // tenths of the wall as starvation and the same hang ran into STARVED.
  const lateIdle = (periodMs) => {
    let t = 0, c = 0;
    const meter = createStarvationMeter({ periodMs, now: () => t, cpuNow: () => c });
    meter.sample();
    const clock = createReceiptClock({ meter, now: () => t, autoSample: false });
    return waitFor(() => false, { label: 'late idle', budgetMs: 20_000, clock, sleep: async () => { t += 55; c += 0.01; meter.sample(); } });
  };
  await assert.rejects(lateIdle(50), (error) => !(error instanceof StarvedError) && /timeout: late idle/.test(error.message),
    'W1: an idle hang whose wake-ups run 45 ms late is red on the 50 ms clock');
  await assert.rejects(lateIdle(5), StarvedError, 'W1 planted: on a 5 ms clock the same hang read as STARVED');
}
{
  // settles and within on the real clock: a promise that settles in time, one that never does
  assert.equal(await settles(new Promise((done) => setTimeout(done, 20)), 2000), true, 'settles: a promise settling in time');
  assert.equal(await settles(new Promise(() => {}), 100), false, 'settles: one that never settles, after its budget');
  let steps = 0;
  assert.equal(await holdsWithin(() => ++steps >= 3, 2000, { pollMs: 1 }), true, 'holdsWithin: a predicate that comes true (it may step its work)');
  assert.equal(await holdsWithin(() => false, 100), false, 'holdsWithin: one that never does, quietly false after its budget');
  assert.deepEqual(await outcomeWithin(Promise.resolve(3), 1000), { state: 'resolved', value: 3 }, 'outcomeWithin: resolved, with its value');
  assert.equal((await outcomeWithin(Promise.reject(new Error('no')), 1000)).state, 'rejected', 'outcomeWithin: rejected');
  assert.deepEqual(await outcomeWithin(new Promise(() => {}), 50), { state: 'pending' }, 'outcomeWithin: pending after its budget');
  // answered in the settling turn, as the race it replaces was: a receipt's next promise, rejected meanwhile, has its
  // handler attached before the loop turns (polled a millisecond later, workerClients' second promise went unhandled)
  const unhandled = [];
  const note = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', note);
  const first = Promise.reject(new Error('first')), second = Promise.reject(new Error('second'));
  await outcomeWithin(first, 20); await outcomeWithin(second, 20);
  await new Promise((done) => setTimeout(done, 20));
  process.off('unhandledRejection', note);
  assert.deepEqual(unhandled, [], 'outcomeWithin answers a settled promise in its own turn');
  assert.equal(await within(Promise.resolve(7), 1000), 7, 'within: the value');
  await assert.rejects(within(new Promise(() => {}), 100, { label: 'never' }), /timeout: never/, 'within: a timeout');
  await assert.rejects(within(Promise.reject(undefined), 1000), (reason) => reason === undefined, 'within: a rejection with a falsy reason is a rejection');
  // the hard cap: ten times the budget, at least 2 min and at most 30 min over it
  assert.deepEqual([hardCapFor(8000), hardCapFor(60_000), hardCapFor(600_000)], [128_000, 600_000, 2_400_000], 'hardCapFor: bounded both ways');
  // watchdog: a hang (idle) fires onExpire near its budget; stop() ends it
  // (the watchdog's own timer is unref'd, as it must be in a receipt; this test's 3 s fallback keeps the loop alive)
  const expired = await new Promise((done) => {
    const fallback = setTimeout(() => done(null), 3000);
    watchdog(150, (verdict) => { clearTimeout(fallback); done(verdict); }, { checkMs: 10 });
  });
  assert.ok(expired && expired.had > 150, 'watchdog: an idle receipt runs out its budget');
  let fired = false;
  watchdog(100, () => { fired = true; }, { checkMs: 10 }).stop();
  await new Promise((done) => setTimeout(done, 250));
  assert.equal(fired, false, 'watchdog: stop() ends it');
}

// ---- W2, fixtures under the starver -----------------------------------------------------------------------------------
const dir = mkdtempSync(join(tmpdir(), 'cot-receipt-wait-'));
let quietOld = null;
try {
  const helper = pathToFileURL(resolve(import.meta.dirname, 'receipt-wait.mjs')).href;
  // the event: twenty 10 ms timers in a chain (about 200 ms of wall on a quiet machine)
  const event = 'let ticks = 0; const tick = () => { if (++ticks < 20) setTimeout(tick, 10); }; setTimeout(tick, 10);';
  const fixture = (name, body) => { const file = join(dir, name); writeFileSync(file, `${body}\n`); return file; };
  const oldForm = fixture('old.mjs', [event,
    'const started = Date.now();',
    "while (ticks < 20) { if (Date.now() - started > 600) { console.error('timeout'); process.exit(1); } await new Promise((r) => setTimeout(r, 5)); }",
    "console.log('ok');"].join('\n'));
  const newForm = fixture('new.mjs', [`import { waitFor, exitIfStarved } from '${helper}';`, event,
    "try { await waitFor(() => ticks >= 20, { label: 'the ticks', budgetMs: 600, pollMs: 5 }); } catch (error) { exitIfStarved(error); console.error(error.message); process.exit(1); }",
    "console.log('ok');"].join('\n'));
  const hang = fixture('hang.mjs', [`import { waitFor, exitIfStarved } from '${helper}';`,
    "try { await waitFor(() => false, { label: 'never', budgetMs: 600, pollMs: 5 }); } catch (error) { exitIfStarved(error); console.error(error.message); process.exit(1); }"].join('\n'));
  const starver = resolve(import.meta.dirname, 'receipt-starver.mjs');
  // each run bounded by its tree's CPU (childBudget), not by wall time: the starved runs take long walls by design
  const run = (file, starved) => {
    try {
      budgetedSync(process.execPath, starved ? [starver, '--run=50', '--stop=250', '--', process.execPath, file] : [file],
        { budgetS: 60, hangS: 120, encoding: 'utf8', stdio: 'pipe' });
      return 0;
    } catch (error) {
      return error.status ?? 1;
    }
  };
  // the old form's own quiet run is the class itself: on this shared machine it fails with no starver at load ~130
  // (2026-12-02), so only its result is printed; the receipt-wait form must pass quiet at any load
  quietOld = run(oldForm, false);
  assert.equal(run(newForm, false), 0, 'W2: with no starver the receipt-wait form passes');
  assert.equal(run(oldForm, true), 1, 'W2 control: under the starver the wall-clock wait fails');
  assert.equal(run(newForm, true), 0, 'W2: under the starver the wait on the time it had passes');
  assert.equal(run(hang, false), 1, 'W2: an event that never comes still fails (a hang is red)');
  // a StarvedError left uncaught at a receipt's top level is the STARVED verdict; any other error stays red
  const starvedTop = fixture('starved-top.mjs', [`import { StarvedError } from '${helper}';`, "await Promise.reject(new StarvedError('withheld'));"].join('\n'));
  const redTop = fixture('red-top.mjs', [`import '${helper}';`, "await Promise.reject(new Error('broken'));"].join('\n'));
  assert.deepEqual([run(starvedTop, false), run(redTop, false)], [SELFTEST_STARVED_EXIT, 1], 'an uncaught StarvedError exits 75, any other error 1');
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log('receipt-wait.selftest: PASS (W1 a starved wait outlives 10x its budget and still expires once had, an idle one expires at its '
  + `budget, STARVED past the hard cap; W2 under the starver the wall-clock form fails and receipt-wait passes, a hang still fails; `
  + `the wall-clock form quiet: ${quietOld === 0 ? 'passed' : `failed (exit ${quietOld}) at load ${loadavg()[0].toFixed(0)}`})`);
