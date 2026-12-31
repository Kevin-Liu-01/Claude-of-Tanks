// (arch-22, T-tools-7) EASY backfill past a blocked timing head (tools/capture-backfill.mjs, asked by tools/capture-lock.mjs; the rule Main approved
// 2026-11-30). A render may pass a timing head that waits for a long hold only when its own hold is bounded (stopped at
// its cap) and ends before the head's reservation (the holders' latest start + cap), so the head starts no later than
// the holders' release plus one backfilled cap (and the stop's grace), on any trace. Two halves:
//   1. the real decision (backfillDecision) driven through seeded traces: with holders that end early the head's delay is
//      > 0 and within the bound; holders that run to their caps delay it not at all; without backfill the head starts at
//      the holders' release; an unbounded render, one whose cap ends past the reservation, one behind a second timing
//      ticket or past an unknown holder never passes;
//   2. real locks in tmpdir: a long render hold, a timing head waiting behind it, an unbounded render behind that (as an
//      older copy's would be) that never passes, and with-capture-lock --backfill's command, which passes, overruns, is
//      stopped at its cap and runs again at its place after the head; an older copy's lock (no owner record) allows no
//      backfill; and every grant's bound is recomputed from the hold log alone.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BACKFILL_END_GRACE_MS, backfillDecision } from './capture-backfill.mjs';
import { createCaptureLock, readHoldLogLines } from './capture-lock.mjs';
import { holdCommand } from './with-capture-lock.mjs';
import { NESTED_CHILD_LIMIT_S, runInCaptureHold } from './chain-lifecycle.mjs';
import { waitFor } from './receipt-wait.mjs';

// the lock reads these by name; a release round's COT_CAPTURE_PRIORITY would make the head a release ticket, which is never passed
for (const name of ['COT_SHOTS_HELD', 'COT_LANE_HOLD', 'COT_SHOTS_LOCK_CLASS', 'COT_SHOTS_LOCK_TIMEOUT_MS', 'COT_CAPTURE_PRIORITY']) delete process.env[name];
const MIN = 60_000, GRACE = BACKFILL_END_GRACE_MS, SLOTS = 2;

// ---- 1. the decision ----------------------------------------------------------------------------------------------------
const render = (capMs, extra = {}) => ({ lockClass: 'render', bounded: true, capMs, ...extra });
const timing = { lockClass: 'timing' };
const base = { now: 0, head: timing, between: [], holderEnds: [240 * MIN], freeSlots: 1 };
assert.equal(backfillDecision({ ...base, self: render(20 * MIN) }).pass, true, 'a bounded render that ends before the reservation passes');
assert.equal(backfillDecision({ ...base, self: { ...render(20 * MIN), bounded: false } }).why, 'not bounded', 'control: an unbounded render never passes');
assert.equal(backfillDecision({ ...base, self: render(240 * MIN - GRACE + 1) }).pass, false, 'control: a cap ending past the reservation does not pass');
assert.equal(backfillDecision({ ...base, self: render(240 * MIN - GRACE) }).pass, true, 'a cap ending at the reservation (grace included) passes');
assert.equal(backfillDecision({ ...base, between: [timing], self: render(MIN) }).pass, false, 'a second timing ticket between blocks');
assert.equal(backfillDecision({ ...base, holderEnds: null, self: render(MIN) }).pass, false, 'an unknown holder (an older copy\'s) allows none');
assert.equal(backfillDecision({ ...base, holderEnds: [], self: render(MIN) }).pass, false, 'nothing holds: the head goes, nobody passes it');
assert.equal(backfillDecision({ ...base, head: render(MIN), self: render(MIN) }).pass, false, 'a render head is the plain FIFO\'s');
assert.equal(backfillDecision({ ...base, head: { lockClass: 'legacy' }, self: render(MIN) }).pass, true, 'an older copy\'s exclusive head is passed alike');
assert.equal(backfillDecision({ ...base, head: { ...timing, priority: 'release' }, self: render(MIN) }).pass, false, 'a release ticket at the head is never passed');
assert.equal(backfillDecision({ ...base, between: [render(MIN)], self: render(MIN) }).pass, false, 'an eligible render queued earlier takes the one free slot');
assert.equal(backfillDecision({ ...base, between: [render(MIN, { bounded: false })], self: render(MIN) }).pass, true,
  'an unbounded render queued earlier cannot run before the head anyway: it does not hold the slot back');
assert.equal(backfillDecision({ ...base, between: [render(MIN)], self: render(MIN), freeSlots: 2 }).pass, true, 'two free slots: both pass');

// ---- 1b. seeded traces: the head's start with and without backfill ------------------------------------------------------
function rng(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }
/** One trace: holders (render slots, { start, cap, end }), a timing head, renders queued behind it ({ capMs, run, bounded }).
 *  A backfilled render is stopped at its cap (it ends by its cap + a stop of at most the grace). Returns the head's start. */
function headStart(trace, { backfill, decide = backfillDecision }) {
  const holders = trace.holders.map((holder) => ({ ...holder }));
  const queue = trace.renders.map((ticket, index) => ({ ...ticket, index }));
  const granted = [];
  for (let t = 0; t <= 24 * 60 * MIN; t += 15_000) {
    const live = holders.filter((holder) => holder.end > t);
    if (!live.length) return { start: t, granted };
    if (!backfill) continue;
    for (const ticket of [...queue]) {
      const decision = decide({ now: t, head: timing, between: queue.slice(0, queue.indexOf(ticket)), self: ticket,
        holderEnds: holders.filter((holder) => holder.end > t).map((holder) => holder.start + holder.cap),
        freeSlots: SLOTS - holders.filter((holder) => holder.end > t).length });
      if (!decision.pass) continue;
      const end = t + Math.min(ticket.run, ticket.capMs + ticket.stop);
      holders.push({ start: t, cap: ticket.capMs, end });
      granted.push({ at: t, cap: ticket.capMs, end, reservation: decision.reservation });
      queue.splice(queue.indexOf(ticket), 1);
    }
  }
  throw new Error('trace never started its head');
}
const draw = rng(0x22a7);
let delayed = 0, worst = 0, toCap = 0;
for (let n = 0; n < 400; n++) {
  const cap = (30 + Math.floor(draw() * 210)) * MIN, ranToCap = n % 4 === 0;
  const end = ranToCap ? cap : Math.floor(draw() * cap);
  const trace = { holders: [{ start: 0, cap, end }],
    renders: Array.from({ length: 1 + Math.floor(draw() * 5) }, () => ({ lockClass: 'render', capMs: (1 + Math.floor(draw() * 20)) * MIN,
      run: Math.floor(draw() * 45 * MIN), bounded: draw() < 0.8, stop: Math.floor(draw() * GRACE) })) };
  const plain = headStart(trace, { backfill: false }), filled = headStart(trace, { backfill: true });
  assert.equal(plain.start, Math.ceil(end / 15_000) * 15_000, 'no backfill: the head starts as the holders release');
  const delay = filled.start - plain.start, bound = Math.max(0, ...filled.granted.map((grant) => grant.cap)) + GRACE;
  assert.ok(delay >= 0 && delay <= bound, `trace ${n}: the head's delay ${delay / MIN} min is within one backfilled cap and the grace (${bound / MIN} min)`);
  for (const grant of filled.granted) assert.ok(grant.at + grant.cap + GRACE <= grant.reservation, `trace ${n}: every grant ends by its reservation`);
  if (ranToCap) { toCap++; assert.equal(delay, 0, `trace ${n}: holders that run to their caps: the head is not delayed at all`); }
  if (delay > 0) delayed++;
  worst = Math.max(worst, delay);
}
assert.ok(delayed > 0, 'control: holders that end early do delay the head on some traces (the bound is a real bound, not equality)');
// mutant: a decision that ignores the reservation chains renders past the holder's early end, and the head starves
const careless = (args) => backfillDecision({ ...args, holderEnds: args.holderEnds?.length ? [Infinity] : args.holderEnds });
const chain = { holders: [{ start: 0, cap: 240 * MIN, end: 50 * MIN }],
  renders: Array.from({ length: 8 }, () => ({ lockClass: 'render', capMs: 20 * MIN, run: 4 * 60 * MIN, bounded: true, stop: 0 })) };
const kept = headStart(chain, { backfill: true }), mutant = headStart(chain, { backfill: true, decide: careless });
assert.ok(kept.start - 50 * MIN <= 20 * MIN + GRACE, `the real rule on the chain trace: ${(kept.start - 50 * MIN) / MIN} min past the release`);
assert.ok(mutant.start - 50 * MIN > 20 * MIN + GRACE, `mutant: without the reservation test the head waits ${(mutant.start - 50 * MIN) / MIN} min past the release`);

// ---- 2. real locks ------------------------------------------------------------------------------------------------------
const dir = mkdtempSync(join(tmpdir(), 'cot-capture-backfill-'));
const quiet = () => {};
const make = (name, extra = {}) => createCaptureLock({ lockDir: join(dir, `${name}.lock`), queueDir: join(dir, `${name}.queue`),
  logFile: join(dir, `${name}.log`), log: quiet, ticketRefreshMs: 200, ...extra });
// (arch-38) bounded by the time this receipt had, not by wall time (tools/receipt-wait.mjs)
const until = (test, ms, what) => waitFor(test, { label: what, budgetMs: ms, pollMs: 50 });
try {
  // a long render hold (a whole-fleet regen at its raised cap), a timing head behind it
  const holder = make('q');
  await holder.acquire(5_000, { lockClass: 'render', holdCapMinutes: 10 });
  const head = make('q'), unbounded = make('q');
  const order = [];
  const headDone = head.acquire(60_000, { lockClass: 'timing' }).then(() => { order.push('head'); });
  await until(() => head.lastTicket, 5_000, 'the head queues');
  // an unbounded render behind the head (as every older copy's is): it never passes
  const unboundedDone = unbounded.acquire(60_000, { lockClass: 'render' }).then(() => { order.push('unbounded'); });
  await until(() => unbounded.lastTicket, 5_000, 'the unbounded render queues');
  // with-capture-lock --backfill: a 3 s base cap; its first run overruns (20 s: a failed run leaves no process long), its second ends at once
  const marker = join(dir, 'ran-once'), grandchildPid = join(dir, 'grandchild.pid');
  // its first run starts a renderer of its own (a grandchild in its process group) and overruns
  const script = `const fs=require('fs'),cp=require('child_process');if(!fs.existsSync(${JSON.stringify(marker)})){fs.writeFileSync(${JSON.stringify(marker)},'1');`
    + `const g=cp.spawn(process.execPath,['-e','setTimeout(()=>{},20000)'],{stdio:'ignore'});fs.writeFileSync(${JSON.stringify(grandchildPid)},String(g.pid));setTimeout(()=>{},20000);}`;
  const filler = make('q', { holdCapMs: 3_000 });
  const lines = [];
  const fillerDone = holdCommand({ command: process.execPath, args: ['-e', script], lockClass: 'render', backfill: true, label: 'filler' },
    { lock: filler, log: (line) => lines.push(line), stdio: 'ignore' }).then((code) => { order.push('filler'); return code; });
  // (arch-38, Main's K5 ruling) the reason, not the time: holdCommand logs this line only for a hold its cap stopped after
  // a backfill (error.backfillStopped), never for a command that ran out its own 20 s; the elapsed bound is dropped
  await until(() => lines.some((line) => /stopped at its cap after a backfill/.test(line)), 15_000, 'the filler passes, overruns and is stopped at its cap');
  assert.deepEqual([head.held, unbounded.held], [false, false], 'control: the head still waits and the unbounded render never passed it');
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const grandchild = Number(readFileSync(grandchildPid, 'utf8'));
  await until(() => !alive(grandchild), 5_000, `the cut command's own child (pid ${grandchild}) is stopped with it: its process group`);
  // the holder ends early (well before its 10-min reservation): the head goes next, then the renders behind it in order
  holder.release();
  await headDone;
  assert.deepEqual(order, ['head'], 'the head goes first once the holder leaves: the cut filler re-ran at its place, behind it');
  head.release();
  await Promise.all([unboundedDone, fillerDone]);
  unbounded.release();
  assert.equal(await fillerDone, 0, 'the filler ran again at its place and finished');
  assert.ok(existsSync(marker), 'its first run did start');

  // the bound from the log alone: each grant passed a waiting head and ends by that head's reservation
  const { lines: logLines } = readHoldLogLines([join(dir, 'q.log')], []);
  const events = logLines.map((line) => JSON.parse(line));
  const grants = events.filter((event) => event.e === 'backfill');
  assert.equal(grants.length, 1, 'one backfill grant logged');
  const grant = grants[0], headHold = events.find((event) => event.e === 'hold' && event.ticket === grant.passed);
  assert.ok(headHold, 'the grant names the head it passed, and the head\'s own hold is in the log');
  // the reservation rebuilt from the holder's own hold line (its grant time and cap), not from what the grant logged
  const holderHold = events.find((event) => event.e === 'hold' && event.capMs === 10 * MIN);
  const reservation = Date.parse(holderHold.at) + holderHold.capMs;
  assert.ok(Math.abs(grant.headReservation - reservation) < 2_000, `the logged reservation is the holder's start + cap (${grant.headReservation - reservation} ms)`);
  assert.ok(grant.grantAt + grant.capMs + BACKFILL_END_GRACE_MS <= reservation, 'the grant\'s cap and grace end by that reservation');
  // and the head held as soon as the last holder ahead of it left: its delay is that of the holders' actual release
  // (the cut command's rerun re-enters at the same ticket, its place: only the releases before the head's hold count)
  const released = events.filter((event) => event.e === 'release' && (event.ticket === holderHold.ticket || event.ticket === grant.ticket)
    && Date.parse(event.at) <= Date.parse(headHold.at));
  const lastRelease = Math.max(...released.map((event) => Date.parse(event.at)));
  assert.equal(released.length, 2, 'the holder\'s and the backfilled hold\'s releases are logged');
  assert.ok(Date.parse(headHold.at) - lastRelease <= 5_000 && Date.parse(headHold.at) - lastRelease >= 0,
    `the head held within 5 s of the last release ahead of it (${Date.parse(headHold.at) - lastRelease} ms)`);
  assert.ok(events.some((event) => event.e === 'backfill-stop' && event.ticket === grant.ticket), 'the stop at its cap is logged');
  assert.ok(events.some((event) => event.e === 'hold' && event.backfill === true && event.ticket === grant.ticket), 'the grant\'s hold line says backfill');

  // a holder whose record carries no cap (an older or foreign member), with a slot free: no end is known, nothing passes.
  // Its positive control first: the same holder with its cap, and a 3 s bounded render passes it.
  const capless = make('nul');
  await capless.acquire(5_000, { lockClass: 'render', holdCapMinutes: 10 });
  const caplessHead = make('nul');
  const caplessHeadWait = caplessHead.acquire(4_000, { lockClass: 'timing' }).catch(() => 'timeout');
  await until(() => caplessHead.lastTicket, 5_000, 'the head queues behind the holder');
  const withCap = make('nul', { holdCapMs: 3_000 });
  assert.equal(await withCap.acquire(1_500, { lockClass: 'render', bounded: true }).then(() => 'held', () => 'timeout'), 'held',
    'positive control: with the holder\'s cap known, a 3 s bounded render passes the head');
  withCap.release();
  const slotFile = join(dir, 'nul.lock', readdirSync(join(dir, 'nul.lock')).find((name) => /^slot-\d+\.holder$/.test(name)));
  const [first, json] = readFileSync(slotFile, 'utf8').split('\n');
  const record = JSON.parse(json); delete record.capMs;
  writeFileSync(slotFile, `${first}\n${JSON.stringify(record)}\n`);
  const caplessFill = await make('nul', { holdCapMs: 3_000 }).acquire(1_500, { lockClass: 'render', bounded: true }).then(() => 'held', () => 'timeout');
  assert.equal(caplessFill, 'timeout', 'control: a holder with no known cap allows no backfill, though a slot is free');
  await caplessHeadWait;
  capless.release();

  // the chain's chunk holds: what is left of the cap, and in a nested hold (no cap of its own) the fixed 20 minutes
  let left = null;
  await runInCaptureHold((env, { secondsLeft }) => { left = secondsLeft(); }, { lock: make('own'), bounded: true });
  assert.ok(left >= 1_190 && left <= 1_200, `a chunk's child limit is what is left of its 20-min cap (${left} s)`);
  const parent = make('nest');
  await parent.acquire(5_000, { lockClass: 'render' });
  const saved = { ...process.env };
  Object.assign(process.env, parent.nestedEnv());
  try {
    await runInCaptureHold((env, { secondsLeft }) => { left = secondsLeft(); }, { lock: make('nest'), bounded: true });
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  }
  parent.release();
  assert.equal(left, NESTED_CHILD_LIMIT_S, `nested (the chain under with-capture-lock): the child keeps its fixed limit (${left} s), never 1 s`);

  // an older copy's lock (a directory with no owner record): no holder's end is known, so nothing passes its head
  mkdirSync(join(dir, 'old.lock'));
  writeFileSync(join(dir, 'old.lock', 'pid.holder'), `${process.pid}\n`);
  const oldHead = make('old'), oldFiller = make('old');
  const oldHeadWait = oldHead.acquire(1_500, { lockClass: 'timing' }).catch(() => 'timeout');
  await until(() => oldHead.lastTicket, 5_000, 'the head queues behind the older copy\'s lock');
  const oldFill = await oldFiller.acquire(1_500, { lockClass: 'render', bounded: true }).then(() => 'held', () => 'timeout');
  assert.deepEqual([oldFill, await oldHeadWait], ['timeout', 'timeout'], 'control: behind an older copy\'s hold a bounded render does not pass');
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`capture-backfill.selftest: PASS (400 traces: ${delayed} delayed, worst ${(worst / MIN).toFixed(1)} min, ${toCap} run to cap undelayed; `
  + 'unbounded and over-long never pass; a real --backfill command stopped at its cap and re-run at its place after the head; bound read back from the log)');
