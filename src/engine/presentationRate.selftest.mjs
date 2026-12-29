// The drawn rate above 60 (fps-292): presentationRate.ts, its place in the frame loop and the counts that follow it
// (presentationCadence.ts), all on an injected clock. A simulated screen refreshes at its rate; a simulated machine takes
// `workMs` to draw a frame and hands the next callback the first refresh after it is done.
import assert from 'node:assert/strict';
import { AdaptiveQualityPolicy, windowJudgesPicture } from './adaptiveQualityPolicy.ts';
import { createFrameLoopScheduler, presentationFrameBudgetMs } from './frameLoopScheduler.ts';
import { createPresentationRate, drawsAboveBase, presentationRungs, PRESENTATION_BASE_FRAME_RATE, PRESENTATION_MAX_FRAME_RATE,
  RETURN_WAIT_S } from './presentationRate.ts';
import { cadenceBlend, cadenceFrames, cadenceKeep, presentationRatio, publishPresentationRatio } from './presentationCadence.ts';
import { createPresentationRatePreference, PRESENTATION_RATE_STORAGE_KEY } from './presentationRatePreference.ts';
import { createShadowRefreshScheduler } from './shadowRefresh.ts';
import { resolveTaaHistoryWeight, TAA_HISTORY_WEIGHT } from './temporalAA.ts';

const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a} against ${b}`);

/** The real scheduler over a simulated screen and machine. */
function machine({ hz, workMs = 2, wanted = true, allowed = true, gpuFrameMs, jitterMs = 0, onTick = () => {} }) {
  const m = { now: 0, hz, workMs, wanted, allowed, focused: true, ticks: [], ratios: [], changes: [], callbacks: 0 };
  let queued = null, id = 0, screenAt = 0, n = 0;
  const rate = createPresentationRate({ wanted: () => m.wanted, allowed: () => m.allowed, gpuFrameMs });
  const loop = createFrameLoopScheduler({
    tick: (at) => {
      m.ticks.push(at);
      m.ratios.push(presentationRatio());
      const cost = typeof m.workMs === 'function' ? m.workMs(at, m.ticks.length) : m.workMs;
      m.now += cost;
      onTick(at);
      loop.schedule();
    },
    isBootComplete: () => true,
    presentationRate: rate,
    requestFrame: (callback) => { queued = { id: ++id, callback }; return id; },
    cancelFrame: (key) => { if (queued?.id === key) queued = null; },
    now: () => m.now,
    setRecurring: () => 1, clearRecurring: () => {},
    documentState: { hidden: false, hasFocus: () => m.focused },
    inputTarget: { addEventListener() {}, removeEventListener() {} },
  });
  m.rate = rate;
  m.loop = loop;
  m.run = (seconds) => {
    const until = screenAt + seconds * 1000;
    while (screenAt < until) {
      screenAt += 1000 / m.hz;
      const at = screenAt + (jitterMs ? jitterMs * Math.sin(++n * 12.9898) : 0);
      if (m.now > at || !queued) { if (!queued) loop.schedule(); continue; } // still drawing the last frame: this refresh is missed
      m.now = at;
      const { callback } = queued;
      queued = null;
      m.callbacks++;
      const before = rate.state.rate;
      callback(at);
      if (rate.state.rate !== before) m.changes.push([at / 1000, before, rate.state.rate]);
    }
    return m;
  };
  m.since = (atMs) => m.ticks.filter((t) => t >= atMs);
  loop.schedule();
  return m;
}
const gaps = (ticks) => ticks.slice(1).map((t, i) => t - ticks[i]);
const fps = (ticks) => 1000 * (ticks.length - 1) / (ticks.at(-1) - ticks[0]);

assert.equal(PRESENTATION_BASE_FRAME_RATE, 60);
assert.equal(PRESENTATION_MAX_FRAME_RATE, 165);

// ---- the rungs: the screen's rate over whole refreshes, at 165 or under, down to 60
{
  const rates = (hz) => presentationRungs(hz).map((rung) => +rung.rate.toFixed(2));
  assert.deepEqual(rates(60), []);
  assert.deepEqual(rates(59.94), []);
  assert.deepEqual(rates(30), []);
  assert.deepEqual(rates(75), [75]);
  assert.deepEqual(rates(90), [90]);
  assert.deepEqual(rates(120), [120]);
  assert.deepEqual(rates(144), [144, 72]);
  assert.deepEqual(rates(165), [165, 82.5]);
  assert.deepEqual(rates(167), [167, 83.5], 'a 165 Hz panel that measures a hair over keeps its own rate');
  assert.deepEqual(rates(240), [120, 80]);
  assert.deepEqual(rates(360), [120, 90, 72]);
  for (const bad of [0, -1, NaN, Infinity]) assert.deepEqual(rates(bad), []);
}

// ---- a machine with room draws each screen's own rate, evenly, and never leaves it
for (const [hz, expected] of [[60, 60], [75, 75], [90, 90], [120, 120], [144, 144], [165, 165], [240, 120]]) {
  for (const jitterMs of [0, 0.4]) {
    const m = machine({ hz, jitterMs }).run(30);
    const steady = m.since(12000);
    near(fps(steady), expected, 0.2, `${hz} Hz draws ${expected}`);
    assert.equal(m.rate.state.falls, 0, `${hz} Hz: no fall`);
    const spread = gaps(steady);
    near(Math.max(...spread), 1000 / expected, 0.9 + jitterMs, `${hz} Hz: longest frame`);
    near(Math.min(...spread), 1000 / expected, 0.9 + jitterMs, `${hz} Hz: shortest frame, no double pace and no beat`);
    near(m.ratios.at(-1), expected / 60, 0.02, `${hz} Hz publishes its ratio during the tick`);
    assert.equal(presentationRatio(), 1, 'and only during the tick');
    assert.equal(m.changes.length, presentationRungs(hz).length, `${hz} Hz climbs one rung at a time, once each`);
  }
}

// ---- 60 exactly as before: the setting, a covered or resting phase, no owner at all
{
  const plain = [];
  {
    let queued = null;
    const loop = createFrameLoopScheduler({ tick: (t) => { plain.push(t); loop.schedule(); }, isBootComplete: () => true,
      requestFrame: (cb) => { queued = cb; return 1; }, cancelFrame() {}, now: () => 0, setRecurring: () => 1, clearRecurring() {},
      documentState: { hidden: false, hasFocus: () => true }, inputTarget: { addEventListener() {}, removeEventListener() {} } });
    loop.schedule();
    for (let i = 1; i <= 144 * 10; i++) { const cb = queued; queued = null; cb(i * 1000 / 144); }
  }
  for (const off of [{ wanted: false }, { allowed: false }]) {
    const m = machine({ hz: 144, workMs: 0, ...off }).run(10);
    assert.deepEqual(m.ticks.map((t) => +t.toFixed(6)), plain.map((t) => +t.toFixed(6)), `the 60 grid's own ticks: ${JSON.stringify(off)}`);
    assert.ok(m.ratios.every((ratio) => ratio === 1));
  }
}

// ---- turning the setting off, and a blur, take effect at once
{
  const m = machine({ hz: 120 }).run(10);
  near(m.rate.state.rate, 120, 0.1, 'climbed');
  m.wanted = false;
  const from = m.now;
  m.run(3);
  near(fps(m.since(from + 50)), 60, 0.5, 'off is 60 at the next frame');
  assert.equal(m.rate.state.falls, 0, 'and no fall');
  const b = machine({ hz: 120 }).run(10);
  b.focused = false;
  const drawn = b.ticks.length;
  b.run(5);
  assert.equal(b.ticks.length, drawn, 'an unfocused window draws nothing, as before');
}

// ---- too slow for the screen: down one rung, or to 60, within about two seconds, and it settles
// (15 ms on a 144 Hz screen is three refreshes, 48 a second, and 14 ms on a 90 Hz one two, 45: the old loop drew the same)
for (const [hz, workMs, expected, drawnFps = expected] of [[120, 11, 60], [144, 9, 72], [165, 9, 82.5], [144, 15, 60, 48], [240, 10, 80],
  [90, 14, 60, 45]]) {
  // the first ten seconds are light (a countdown), then the battle costs `workMs` a frame
  const m = machine({ hz, workMs: (at) => (at < 10000 ? 2 : workMs) }).run(9.9);
  assert.ok(m.rate.state.rate > expected, `${hz} Hz climbed first`);
  m.run(110);
  const settledBy = m.changes.find(([, , to]) => Math.abs(to - expected) < 1)[0];
  assert.ok(settledBy < 13.5, `${hz} Hz at ${workMs} ms reached ${expected} by ${settledBy} s`);
  near(fps(m.since(20000)), drawnFps, 1.5, `${hz} Hz at ${workMs} ms settles at ${expected}`);
  assert.ok(m.changes.length <= presentationRungs(hz).length + 3, `${hz} Hz at ${workMs} ms does not hop: ${JSON.stringify(m.changes)}`);
}

// ---- a load only the raised rate shows (the GPU's, invisible in the frame's own work): each return waits twice as long
{
  let m = null;
  m = machine({ hz: 120, workMs: 2, gpuFrameMs: () => null });
  const real = m.run;
  // the machine misses every other refresh whenever it draws over 60, though its main thread is idle
  m.workMs = () => (m.rate.state.rate > 60 ? 12 : 2);
  real(300);
  const climbs = m.changes.filter(([, from, to]) => to > from).map(([at]) => at);
  const waits = climbs.slice(1).map((at, i) => at - climbs[i]);
  assert.ok(climbs.length <= 6, `few tries in five minutes: ${climbs.length}`);
  near(waits[0], RETURN_WAIT_S + 1.5, 2.5, 'the first return after the wait');
  for (let i = 1; i < waits.length; i++) assert.ok(waits[i] > waits[i - 1] * 1.6, `each wait about doubles: ${waits}`);
  assert.ok(fps(m.since(60000)) < 63, 'the machine spends its time at 60');
  // and with a GPU time that says the shorter frame cannot hold, it waits longer still
  const doubted = machine({ hz: 120, gpuFrameMs: () => 11 });
  doubted.workMs = () => (doubted.rate.state.rate > 60 ? 12 : 2);
  doubted.run(300);
  assert.ok(doubted.rate.state.climbs < m.rate.state.climbs, 'a long GPU time asks for a longer wait');
}

// ---- a load that ends: back up after the wait, and it stays
{
  const m = machine({ hz: 144, workMs: (at) => (at > 10000 && at < 20000 ? 15 : 2) }).run(80);
  near(fps(m.since(60000)), 144, 0.5, 'the screen\'s rate again');
  const back = m.changes.find(([at, from, to]) => at > 20 && to > 140);
  assert.ok(back[0] >= 20 + RETURN_WAIT_S, `never before the clean stretch: ${back[0]} s`);
}

// ---- a lone hitch, and a missed refresh now and then, are not a missed rate
{
  const m = machine({ hz: 120, workMs: (at, n) => (n % 400 === 0 ? 90 : n % 25 === 0 ? 10 : 2) }).run(60);
  assert.equal(m.rate.state.falls, 0);
  assert.equal(m.rate.state.rate > 119, true);
}

// ---- a phase that rests at 60 (a pause) comes back to the rate it held; a raised rate survives no new screen
{
  const m = machine({ hz: 120 }).run(10);
  m.allowed = false; m.run(5);
  assert.equal(m.rate.state.rate, 60);
  m.allowed = true;
  const from = m.now;
  m.run(1);
  near(fps(m.since(from + 30)), 120, 2, 'at once, no climb');
  m.hz = 60; m.run(30);
  assert.equal(m.rate.state.rate, 60, 'a 60 Hz screen after a 120 Hz one');
  near(fps(m.since(m.now - 20000)), 60, 0.3, 'and it stays there');
  m.hz = 144; m.run(60);
  near(m.rate.state.rate, 144, 0.5, 'a faster screen is found again');
}

// ---- the counts: unchanged at 60, the same a second above it
{
  assert.equal(cadenceFrames(2), 2); assert.equal(cadenceKeep(0.9), 0.9); assert.equal(cadenceBlend(0.45), 0.45);
  for (const rate of [72, 82.5, 90, 120, 144, 165]) {
    publishPresentationRatio(rate / 60);
    try {
      for (const n of [4, 8, 12, 30, 60]) near(rate / cadenceFrames(n), 60 / n, 60 / n * 0.1, `${n} frames at ${rate}`);
      // over one second a decayed value keeps what it kept at 60
      near(cadenceKeep(0.9) ** (rate / 6), 0.9 ** 10, 1e-9, `the history of a tenth of a second at ${rate}`);
      near((1 - cadenceBlend(0.45)) ** (rate / 10), 0.55 ** 6, 1e-9, `the ease of a tenth of a second at ${rate}`);
      near(resolveTaaHistoryWeight(0, false) ** (rate / 60), TAA_HISTORY_WEIGHT, 1e-9, `the anti-aliasing history at ${rate}`);
    } finally { publishPresentationRatio(1); }
  }
  for (const [ratio, frames] of [[1, 60], [2, 120]]) {
    publishPresentationRatio(ratio);
    try {
      const shadows = createShadowRefreshScheduler(4);
      let outer = 0, inner = 0;
      for (let i = 0; i < frames; i++) { const mask = shadows.step(1 / frames); if (mask & 8) outer++; if (mask & 1) inner++; }
      assert.equal(outer, 30, `the outer shadow map 30 times a second at ${frames}`);
      assert.equal(inner, frames, 'the inner ones with every drawn frame');
    } finally { publishPresentationRatio(1); }
  }
  publishPresentationRatio(0.5); assert.equal(presentationRatio(), 1, 'a slow rate never asks for more work a frame');
  publishPresentationRatio(NaN); assert.equal(presentationRatio(), 1);
}

// ---- the setting: the screen's rate on a desktop, 60 on a phone or tablet, the player's word over both
{
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const make = (desktop) => createPresentationRatePreference(() => storage, () => desktop);
  assert.equal(make(true).get(), 'match');
  assert.equal(make(false).get(), '60');
  assert.equal(store.size, 0, 'a default is not saved');
  const phone = make(false);
  phone.set('match');
  assert.equal(phone.get(), 'match');
  assert.equal(store.get(PRESENTATION_RATE_STORAGE_KEY), 'match');
  assert.equal(make(false).get(), 'match', 'and is kept');
  phone.reset();
  assert.equal(phone.get(), '60');
  assert.equal(store.size, 0);
  store.set(PRESENTATION_RATE_STORAGE_KEY, 'nonsense');
  assert.equal(make(true).get(), 'match');
  const blocked = createPresentationRatePreference(() => { throw new Error('blocked'); }, () => true);
  blocked.set('60');
  assert.equal(blocked.get(), '60', 'a blocked storage keeps the session\'s choice');
}

// ---- picture quality never falls because the higher rate was tried: the same machine, the same load, the governor's own
// windows (post.ts dynGovern: 1.5 s, the 60 budget, an EMA equal in time), at "Match screen" and at "60"
{
  function governed({ hz, workMs, wanted, ruled = true }) {
    const policy = new AdaptiveQualityPolicy(1);
    const seen = { lowest: 1, trim: 0, tierDowns: 0, unjudged: 0 };
    let last = null, clock = 0, decided = 0, ema = 0, frames = 0, misses = 0, raised = false;
    const budget = presentationFrameBudgetMs(1000 / hz);
    machine({ hz, workMs, wanted, onTick: (at) => {
      if (last === null) { last = at; return; }
      const ms = at - last;
      last = at;
      if (ms > 250) return;
      clock += ms / 1000;
      if (clock < 2) { decided = clock; return; }
      ema = ema === 0 ? ms : ema + (ms - ema) * cadenceBlend(0.06);
      frames++;
      if (presentationRatio() > 1) raised = true;
      if (ms > budget * 1.12) misses++;
      if (clock - decided < 1.5 || frames < 30) return;
      const missRatio = misses / frames, fps = frames / (clock - decided);
      const judged = windowJudgesPicture(raised, missRatio, fps);
      frames = misses = 0; decided = clock; raised = false;
      if (!judged) { seen.unjudged++; if (ruled) { ema = 0; return; } }
      const action = policy.evaluate({ clockSeconds: clock, frameEmaMs: ema, frameBudgetMs: budget, missedFrameRatio: missRatio,
        achievedFps: ruled ? Math.min(fps, 60) : fps, dynamicScaleFloor: 0.75, maximumTrim: 3, mayRaiseTier: false, gpuFrameMs: null });
      if (action === 'tier-down') seen.tierDowns++;
      seen.lowest = Math.min(seen.lowest, policy.dynamicScale);
      seen.trim = Math.max(seen.trim, policy.performanceTrim);
    } }).run(60);
    return seen;
  }
  const loads = {
    light: () => 4, 'just over a 120 Hz frame': () => 9, 'just under a 60 Hz frame': () => 15.5,
    'one frame in five heavy': (_, n) => (n % 5 === 0 ? 15 : 5), 'one in four heavy': (_, n) => (n % 4 === 0 ? 16 : 7),
    'a fight every ten seconds': (at) => (at % 10000 < 3000 ? 14 : 5), 'a slow machine': () => 24,
  };
  for (const hz of [60, 75, 90, 120, 144, 165, 240]) {
    for (const [name, workMs] of Object.entries(loads)) {
      const at60 = governed({ hz, workMs, wanted: false }), match = governed({ hz, workMs, wanted: true });
      assert.ok(match.lowest >= at60.lowest && match.trim <= at60.trim && match.tierDowns <= at60.tierDowns,
        `${hz} Hz, ${name}: the picture at Match screen ${JSON.stringify(match)} is never under the one at 60 ${JSON.stringify(at60)}`);
    }
  }
  // the control: judged like any other window, a fight that ends the higher rate cuts a picture the machine holds at 60
  const fight = { hz: 120, workMs: loads['a fight every ten seconds'], wanted: true };
  assert.equal(governed(fight).lowest, 1);
  assert.ok(governed({ ...fight, ruled: false }).lowest < 1, 'the rule is what holds the picture');
}

// ---- what may be drawn above 60: a live battle, and the Garage while its camera moves
assert.equal(drawsAboveBase('battle', false, false), true);
assert.equal(drawsAboveBase('battle', true, true), false, 'a paused or covered battle holds 60');
assert.equal(drawsAboveBase('garage', false, true), true);
assert.equal(drawsAboveBase('garage', false, false), false, 'a resting Garage holds 60');
assert.equal(drawsAboveBase('results', false, true), false);

console.log('presentationRate: rungs, even pacing at 60 to 240 Hz, falls, returns, counts and the setting pass');
