// receipt-wait.mjs — waits in receipts bounded by the time the receipt had, not by wall time (arch-38, Main 2026-12-02:
// the load class; tools/wall-clock-census.mjs lists the receipts still judged by wall time). A receipt's wait for an
// event (a session state, a child's line, a promise) used to fail after a fixed number of wall seconds, so on a shared
// machine (load 80-600 on 18 cores) it failed when the machine withheld the CPU, not when the product hung.
//
// Here a budget counts only the time this thread had: wall time minus the starvation the meter measured in the span
// (tools/starvation-meter.mjs: between two samples, wall beyond CPU and the sampling period is time the thread was
// runnable and did not run). An idle wait (the thread sleeping on its own timer while nothing happens) is time it had,
// so a real hang still runs out its budget and fails. Past `hardCapMs` of wall with the budget not yet spent, the machine
// withheld it: the verdict is STARVED (tools/selftest-verdict.mjs, exit 75), which the runner neither counts red nor
// caches as a pass. The limit the meter names applies: a synchronous block in the code under test also reads as
// starvation, so a receipt that must catch blocking calls keeps its own measure.
// First-party tooling: Kevin B. Liu.
import { createStarvationMeter } from './starvation-meter.mjs';
import { SELFTEST_STARVED_EXIT } from './selftest-verdict.mjs';

/**
 * The wall cap for a budget: STARVED past it (a starved machine is not given forever). Ten times the budget, at least two
 * minutes over it and at most half an hour over it (the arch-38 review: a 600 s watchdog held a starved receipt 100 min,
 * and the runner has no outer bound).
 */
export const hardCapFor = (budgetMs) => Math.max(budgetMs + 120_000, Math.min(10 * budgetMs, budgetMs + 1_800_000));

/**
 * A clock that tells the time a thread had: `now()` (wall ms) and `hadSince(fromMs)` (wall since then minus the measured
 * starvation in the span). The sampler runs on an unref'd interval, so it never keeps a receipt alive. `meter` is a seam
 * for receipts that drive the samples by hand (createStarvationMeter's `now` and `cpuNow`).
 * It samples every 50 ms: the meter grants an idle thread at most its period per sample, so at 5 ms an idle wait's late
 * wake-ups read as starvation (45 ms late credited a tenth of the wall) and a real hang ran into STARVED (the arch-38
 * review).
 */
export function createReceiptClock({ periodMs = 50, meter = null, now = () => performance.now(), autoSample = true } = {}) {
  const owned = meter ?? createStarvationMeter({ periodMs, now });
  let timer = null, users = 0;
  return {
    meter: owned,
    now,
    /** Start sampling (counted: each start() is matched by a stop()). */
    start() {
      if (users++ === 0 && autoSample) {
        owned.sample();
        timer = setInterval(() => owned.sample(), periodMs);
        timer.unref?.();
      }
    },
    stop() {
      if (users > 0 && --users === 0 && timer) { clearInterval(timer); timer = null; }
    },
    hadSince(fromMs) {
      // the newest stretch first: after a stall the wait's timer may fire before the sampler's (the arch-38 review)
      if (timer) owned.sample();
      const at = now();
      return Math.max(0, at - fromMs - owned.starvedIn(fromMs, at));
    },
  };
}

let shared = null;
const sharedClock = () => (shared ??= createReceiptClock());

/** The error a wait throws when the machine, not the product, ran it out (its `exitCode` is the STARVED verdict). */
export class StarvedError extends Error {
  constructor(message) { super(message); this.name = 'StarvedError'; this.exitCode = SELFTEST_STARVED_EXIT; }
}

// A StarvedError a receipt does not catch (a wait at its top level) ends the process STARVED, not red: the monitor sees
// every uncaught error before Node's own handling and leaves any other error to it (exit 1 with its stack).
process.on('uncaughtExceptionMonitor', (error) => {
  if (error instanceof StarvedError) { console.error(`STARVED: ${error.message}`); process.exit(SELFTEST_STARVED_EXIT); }
});

/** End the process STARVED when `error` is a StarvedError (a receipt's top-level catch, or the default for watchdog). */
export function exitIfStarved(error, { log = console.error } = {}) {
  if (!(error instanceof StarvedError)) return false;
  log(`STARVED: ${error.message}`);
  process.exit(SELFTEST_STARVED_EXIT);
}

/**
 * Wait until `predicate()` is truthy (it may return a promise), polling every `pollMs`. Rejects with a timeout once the
 * receipt had `budgetMs` without it, or with a StarvedError once `hardCapMs` of wall passed with less than that had.
 */
export async function waitFor(predicate, { label = 'the condition', budgetMs, pollMs = 10, hardCapMs = hardCapFor(budgetMs), clock = sharedClock(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  if (!(budgetMs > 0)) throw new TypeError('waitFor: budgetMs must be a positive number of ms');
  clock.start();
  const from = clock.now();
  try {
    for (;;) {
      if (await predicate()) return;
      const had = clock.hadSince(from), wall = clock.now() - from;
      if (had > budgetMs) throw new Error(`timeout: ${label} (${Math.round(had)} ms had of a ${budgetMs} ms budget; ${Math.round(wall)} ms of wall)`);
      if (wall > hardCapMs) throw new StarvedError(`${label}: ${Math.round(wall)} ms of wall, only ${Math.round(had)} ms had (budget ${budgetMs} ms)`);
      await sleep(pollMs);
    }
  } finally {
    clock.stop();
  }
}

/** Whether `promise` settles within `budgetMs` had (true), or not (false); STARVED past the hard cap. */
export async function settles(promise, budgetMs, options = {}) {
  let done = false;
  Promise.resolve(promise).then(() => { done = true; }, () => { done = true; });
  try {
    await waitFor(() => done, { label: 'the promise settling', budgetMs, ...options });
    return true;
  } catch (error) {
    if (error instanceof StarvedError) throw error;
    return false;
  }
}

/**
 * Whether `predicate()` comes true within `budgetMs` had (true), or not (false): a bounded wait that only ends, the
 * assertions after it judging (the copy-pasted `for (const end = now() + cap; !done() && now() < end;) await sleep()`).
 * STARVED past the hard cap, never a quiet false. `predicate` may step the work it waits on (it is called once per poll).
 */
export async function holdsWithin(predicate, budgetMs, options = {}) {
  try {
    await waitFor(predicate, { label: 'the condition', budgetMs, ...options });
    return true;
  } catch (error) {
    if (error instanceof StarvedError) throw error;
    return false;
  }
}

/**
 * Where `promise` stands once it settles or the receipt had `budgetMs`: { state: 'resolved', value }, { state: 'rejected',
 * error } or { state: 'pending' } (the copy-pasted `Promise.race([promise, sleep-then-resolve('pending')])`, a receipt
 * asserting that something settles, or that it does not yet). STARVED past the hard cap, never a quiet 'pending'.
 */
export function outcomeWithin(promise, budgetMs, options = {}) {
  // settled: answered in the settling turn, as the race was (a poll's turn later, a receipt's next promise could reject
  // before its handler is attached: workerClients); the poll only answers pending, or STARVED
  let done = false;
  const settled = Promise.resolve(promise).then((value) => ({ state: 'resolved', value }), (error) => ({ state: 'rejected', error }));
  settled.then(() => { done = true; });
  const timedOut = holdsWithin(() => done, budgetMs, { pollMs: 1, ...options }).then(() => ({ state: 'pending' }));
  return Promise.race([settled, timedOut]);
}

/** `promise`'s value, or a rejection once the receipt had `budgetMs` without it settling (STARVED past the hard cap). */
export async function within(promise, budgetMs, { label = 'the promise', ...options } = {}) {
  let outcome = null;
  Promise.resolve(promise).then((value) => { outcome = { value }; }, (error) => { outcome = { error }; });
  await waitFor(() => outcome !== null, { label, budgetMs, ...options });
  if ('error' in outcome) throw outcome.error; // a rejection with a falsy reason is still a rejection
  return outcome.value;
}

/**
 * A whole-receipt guard: `onExpire({ had, wall })` once the receipt had `budgetMs` (a hang, red), or the process exits
 * STARVED once `hardCapMs` of wall passed first. `stop()` ends it. Checked every `checkMs` on an unref'd timer.
 */
export function watchdog(budgetMs, onExpire, { checkMs = 250, hardCapMs = hardCapFor(budgetMs), clock = sharedClock(), onStarved = null } = {}) {
  clock.start();
  const from = clock.now();
  const timer = setInterval(() => {
    const had = clock.hadSince(from), wall = clock.now() - from;
    if (had > budgetMs) { stop(); onExpire({ had, wall }); }
    else if (wall > hardCapMs) {
      stop();
      const error = new StarvedError(`watchdog: ${Math.round(wall)} ms of wall, only ${Math.round(had)} ms had (budget ${budgetMs} ms)`);
      if (onStarved) onStarved(error); else exitIfStarved(error);
    }
  }, checkMs);
  timer.unref?.();
  let stopped = false;
  function stop() { if (stopped) return; stopped = true; clearInterval(timer); clock.stop(); }
  return { stop };
}
