import assert from 'node:assert/strict';
import {
  createFrameBudgetYielder,
  createOpaqueLoadingYielder,
  nextFrame,
  nextPaintFrame,
  onPaintStall,
  PAINT_WAIT_BUDGET_MS,
} from './frameScheduler.ts';
import { createBackgroundYielder } from './backgroundYield.ts';

async function withFrameHost({ animationFrame = true, taskScheduler = false,
  hidden = false, documentAvailable = true, frameError = null, listenerless = false } = {}, run) {
  const keys = ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout',
    'clearTimeout', 'scheduler', 'document'];
  const prior = new Map(keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const frames = [];
  const timers = [];
  const tasks = [];
  const cancelledFrames = [];
  const listeners = new Set();
  const paintDocument = listenerless ? { hidden } : {
    hidden,
    addEventListener(type, callback) { assert.equal(type, 'visibilitychange'); listeners.add(callback); },
    removeEventListener(type, callback) { assert.equal(type, 'visibilitychange'); listeners.delete(callback); },
  };
  const host = {
    document: documentAvailable ? paintDocument : undefined,
    requestAnimationFrame: animationFrame ? (callback) => {
      if (frameError) throw frameError;
      frames.push(callback); return frames.length;
    } : undefined,
    cancelAnimationFrame(id) { cancelledFrames.push(id); },
    setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length; },
    clearTimeout(id) { timers[id - 1].cancelled = true; },
    scheduler: taskScheduler ? { yield: () => new Promise((resolve, reject) => {
      tasks.push(Object.assign(resolve, { reject }));
    }) } : undefined,
  };
  try {
    for (const key of keys) Object.defineProperty(globalThis, key, {
      configurable: true, writable: true, value: host[key],
    });
    await run({ frames, timers, tasks, cancelledFrames, listeners,
      setHidden(value) { paintDocument.hidden = value; for (const callback of [...listeners]) callback(); } });
  } finally {
    for (const key of keys) {
      const descriptor = prior.get(key);
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

await withFrameHost({}, async ({ frames, timers }) => {
  const pending = nextFrame();
  frames[0]();
  await pending;
  assert.deepEqual(timers.map(({ delay }) => delay), [34],
    'the existing nextFrame remains an animation checkpoint without a new task delay');
});

await withFrameHost({}, async ({ frames, timers, cancelledFrames, listeners }) => {
  const events = [];
  let completions = 0;
  const pending = nextPaintFrame().then(() => {
    completions += 1;
    events.push('continuation');
  });
  assert.equal(frames.length, 1);
  assert.deepEqual(timers.map(({ delay }) => delay), [1000],
    'a visible paint wait has no 34ms success fallback');
  events.push('animation callback');
  frames[0]();
  await Promise.resolve();
  assert.equal(completions, 0, 'rAF and its microtasks cannot resume paint-sensitive work');
  assert.deepEqual(timers.map(({ delay }) => delay), [1000, 0]);
  assert.equal(timers[0].cancelled, true);
  assert.deepEqual(cancelledFrames, [1]);
  assert.equal(listeners.size, 0, 'the real frame releases every owned wait resource');
  events.push('rendering opportunity');
  timers.find(({ delay }) => delay === 0).callback();
  await pending;
  assert.deepEqual(events, ['animation callback', 'rendering opportunity', 'continuation']);
  timers.find(({ delay }) => delay === 1000).callback();
  frames[0]();
  await Promise.resolve();
  assert.equal(completions, 1, 'late frame/fallback callbacks cannot settle twice');
  assert.equal(timers.length, 2, 'late callbacks cannot queue another post-frame task');
});

for (const options of [
  { animationFrame: false }, { hidden: true }, { documentAvailable: false },
]) {
  await withFrameHost(options, async ({ frames, timers, listeners }) => {
    let completed = false;
    const pending = nextPaintFrame().then(() => { completed = true; });
    assert.deepEqual(timers.map(({ delay }) => delay), [34],
      'only hidden, no-document or no-rAF hosts retain the bounded fallback');
    timers[0].callback();
    await Promise.resolve();
    assert.equal(completed, false, 'fallback still crosses a task boundary before continuation');
    timers.find(({ delay }) => delay === 0).callback();
    await pending;
    assert.equal(completed, true, 'hidden documents do not wait indefinitely for rAF');
    assert.equal(timers[0].cancelled, true);
    assert.equal(listeners.size, 0);
    frames[0]?.();
    await Promise.resolve();
    assert.equal(timers.length, 2, 'a late hidden-frame callback cannot schedule extra work');
  });
}

await withFrameHost({ taskScheduler: true }, async ({ frames, timers, tasks }) => {
  let completed = false;
  const pending = nextPaintFrame().then(() => { completed = true; });
  frames[0]();
  await Promise.resolve();
  assert.equal(completed, false);
  assert.equal(tasks.length, 1, 'the native task scheduler supplies the post-frame boundary when available');
  assert.deepEqual(timers.map(({ delay }) => delay), [1000], 'no redundant timer task is scheduled');
  tasks[0]();
  await pending;
  assert.equal(completed, true);
});

// Entry resilience (2026-09-25): a visible deadline used to reject the wait, which failed the whole entry on a
// busy GPU. The first miss extends the wait by one budget and reports it; the second reports again and continues.
await withFrameHost({}, async ({ frames, timers, cancelledFrames, listeners }) => {
  const stalls = [];
  const unsubscribe = onPaintStall((event) => stalls.push(event));
  let completed = false;
  const pending = nextPaintFrame().then(() => { completed = true; });
  assert.equal(PAINT_WAIT_BUDGET_MS, 1000);
  timers[0].callback();
  await Promise.resolve();
  assert.equal(completed, false, 'the first missed budget does not settle the wait');
  assert.deepEqual(stalls, [{ phase: 'extended', waitedMs: 1000 }], 'the first miss is reported as an extension');
  assert.deepEqual(timers.map(({ delay }) => delay), [1000, 1000], 'the wait is re-armed for exactly one more budget');
  assert.equal(listeners.size, 1, 'the extended wait keeps its visibility listener');
  frames[0]();
  await Promise.resolve();
  assert.equal(completed, false, 'the real frame still crosses the post-frame task before continuing');
  timers.find(({ delay }) => delay === 0).callback();
  await pending;
  assert.equal(completed, true, 'a frame arriving inside the extension completes the wait normally');
  assert.equal(timers[1].cancelled, true);
  assert.deepEqual(cancelledFrames, [1]);
  assert.equal(listeners.size, 0);
  assert.equal(stalls.length, 1, 'a frame inside the extension is not reported as a stall');
  unsubscribe();
});

await withFrameHost({}, async ({ frames, timers, cancelledFrames, listeners }) => {
  const stalls = [];
  const unsubscribe = onPaintStall((event) => stalls.push(event));
  let completed = false;
  const pending = nextPaintFrame().then(() => { completed = true; });
  timers[0].callback();
  timers[1].callback();
  await Promise.resolve();
  assert.deepEqual(stalls, [{ phase: 'extended', waitedMs: 1000 }, { phase: 'continued', waitedMs: 2000 }],
    'a second missed budget is reported as a continuation');
  assert.equal(completed, false, 'continuation still crosses a task boundary');
  assert.deepEqual(timers.map(({ delay }) => delay), [1000, 1000, 0]);
  timers[2].callback();
  await pending;
  assert.equal(completed, true, 'loading continues without the frame instead of failing');
  assert.deepEqual(cancelledFrames, [1]);
  assert.equal(listeners.size, 0);
  frames[0](); timers[0].callback(); timers[1].callback();
  await Promise.resolve();
  assert.equal(timers.length, 3, 'late frame/deadline callbacks cannot schedule heavy continuation twice');
  unsubscribe();
});

await withFrameHost({}, async ({ timers }) => {
  const unsubscribe = onPaintStall(() => { throw new Error('observer failure'); });
  let completed = false;
  const pending = nextPaintFrame().then(() => { completed = true; });
  timers[0].callback();
  timers[1].callback();
  await Promise.resolve();
  timers.find(({ delay }) => delay === 0).callback();
  await pending;
  assert.equal(completed, true, 'a throwing stall observer never breaks the wait');
  unsubscribe();
});

await withFrameHost({}, async ({ frames, timers, cancelledFrames, listeners, setHidden }) => {
  let complete = false;
  const pending = nextPaintFrame().then(() => { complete = true; });
  setHidden(true);
  await Promise.resolve();
  assert.equal(complete, false, 'hidden transition still leaves the current task before continuing');
  assert.equal(listeners.size, 0);
  assert.deepEqual(cancelledFrames, [1]);
  assert.equal(timers[0].cancelled, true);
  assert.deepEqual(timers.map(({ delay }) => delay), [1000, 0]);
  timers[1].callback(); await pending;
  frames[0](); timers[0].callback();
  await Promise.resolve();
  assert.equal(timers.length, 2, 'late visibility/frame/deadline work cannot revive a settled wait');
});

await withFrameHost({ hidden: true }, async ({ frames, timers, setHidden, listeners }) => {
  const pending = nextPaintFrame();
  assert.equal(timers[0].delay, 34);
  setHidden(false);
  assert.equal(timers[0].cancelled, true);
  assert.equal(timers[1].delay, 1000, 'becoming visible replaces the hidden-only fallback');
  timers[0].callback(); await Promise.resolve();
  assert.equal(listeners.size, 1, 'an obsolete hidden timer cannot reject the new visible wait');
  setHidden(false);
  assert.equal(timers.length, 2, 'duplicate visibility events cannot extend the visible deadline');
  frames[0](); await Promise.resolve();
  assert.equal(timers[1].cancelled, true);
  assert.equal(listeners.size, 0);
  timers[2].callback(); await pending;
});

await withFrameHost({ taskScheduler: true }, async ({ frames, tasks, timers, listeners }) => {
  const expected = new Error('task owner aborted');
  const pending = nextPaintFrame();
  const rejected = assert.rejects(pending, error => error === expected);
  frames[0](); await Promise.resolve();
  tasks[0].reject(expected); await rejected;
  assert.equal(timers[0].cancelled, true);
  assert.equal(listeners.size, 0, 'task failure cannot leak the completed frame wait');
});

{
  const expected = new Error('rAF unavailable');
  await withFrameHost({ frameError: expected }, async ({ timers, listeners }) => {
    await assert.rejects(nextPaintFrame(), error => error === expected);
    assert.equal(timers[0].cancelled, true);
    assert.equal(listeners.size, 0, 'a native setup error also releases partial ownership');
    assert.equal(timers.length, 1, 'setup failure cannot enter the task continuation');
  });
}

// (arch-38, Main 2026-12-03) a page stand-in with no listener methods (battleRestartReset's, under load): the setup's own
// error is what the wait reports. Planted: the old cleanup, run from the setup's catch, threw again on the missing
// removeEventListener and replaced it.
await withFrameHost({ listenerless: true }, async ({ timers }) => {
  await assert.rejects(nextPaintFrame(), (error) => error instanceof TypeError && /addEventListener/.test(error.message) && !/removeEventListener/.test(error.message),
    'a document without listener methods: the wait reports the setup\'s own error, not one from its cleanup');
  assert.ok(timers.every((timer) => timer.cancelled), 'and its cleanup still ran (no timer left armed)');
});

// Exercise the opaque default itself: injected frame ports below intentionally
// bypass it and cannot prove whether real rAF microtasks resume loading work.
await withFrameHost({ taskScheduler: true }, async ({ frames, tasks, timers, listeners }) => {
  let clock = 0, completed = false;
  const yieldWork = createOpaqueLoadingYielder(12, 80, { now: () => clock });
  clock = 80;
  const pending = yieldWork().then(() => { completed = true; });
  clock = 90;
  frames[0]();
  // Drain the frame resolver and its caller continuation in their real order.
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(completed, false, 'opaque default cannot resume in the rAF microtask checkpoint');
  assert.equal(tasks.length, 1);
  assert.equal(timers[0].cancelled, true);
  assert.equal(listeners.size, 0);
  clock = 130;
  tasks[0](); await pending;
  assert.equal(completed, true);

  clock = 141;
  await yieldWork();
  assert.equal(tasks.length, 1, 'slice budget starts at post-frame task completion, not rAF time');
  clock = 142;
  const budget = yieldWork();
  assert.equal(tasks.length, 2);
  tasks[1](); await budget;
  clock = 209;
  const beforePaint = yieldWork();
  assert.equal(frames.length, 1, 'paint interval also starts at post-frame task completion');
  assert.equal(tasks.length, 3);
  tasks[2](); await beforePaint;
  clock = 210;
  const duePaint = yieldWork();
  assert.equal(frames.length, 2, 'overdue paint still wins over a fresh one-millisecond task slice');
  frames[1](); await Promise.resolve();
  tasks[3](); await duePaint;
});

await withFrameHost({ taskScheduler: true }, async ({ frames, tasks, timers }) => {
  let clock = 0, overridden = 0;
  const taskOnly = createOpaqueLoadingYielder(12, Infinity, { now: () => clock });
  clock = 10000;
  const budget = taskOnly();
  assert.equal(tasks.length, 1);
  tasks[0](); await budget;
  const forced = taskOnly(true);
  tasks[1](); await forced;
  assert.equal(frames.length, 0, 'Infinity remains task-only, even at forced checkpoints');
  assert.equal(timers.length, 0);

  const custom = createOpaqueLoadingYielder(12, 80,
    { now: () => clock, yieldFrame: async () => { overridden++; } });
  clock += 80;
  await custom();
  assert.equal(overridden, 1);
  assert.equal(tasks.length, 2, 'explicit frame ports retain their exact supplied contract');
  assert.equal(frames.length, 0);

  const visible = createFrameBudgetYielder(12, { now: () => clock });
  clock += 12;
  const visiblePending = visible();
  frames[0](); await visiblePending;
  assert.equal(tasks.length, 2, 'visible work still resumes at nextFrame without a following task');
  assert.deepEqual(timers.map(({ delay }) => delay), [34]);
});

{
  await withFrameHost({ taskScheduler: true }, async ({ frames, tasks, timers, cancelledFrames, listeners }) => {
    let clock = 0;
    const yieldWork = createOpaqueLoadingYielder(12, 80, { now: () => clock });
    const expected = new Error('post-frame task rejected');
    clock = 80;
    const pending = yieldWork();
    const rejected = assert.rejects(pending, error => error === expected);
    frames[0](); await Promise.resolve();
    tasks[0].reject(expected);
    await rejected;
    assert.equal(timers[0].cancelled, true);
    assert.deepEqual(cancelledFrames, [1]);
    assert.equal(listeners.size, 0);
    const count = tasks.length;
    frames[0](); timers[0].callback(); await Promise.resolve();
    assert.equal(tasks.length, count, 'failed waits cannot restart via stale callbacks');
    const retry = yieldWork();
    assert.equal(frames.length, 2, 'failed default frame/task leaves both deadlines unsatisfied');
    frames[1](); await Promise.resolve();
    tasks.at(-1)(); await retry;
  });
  // 2026-09-25: a visible deadline inside the opaque yielder extends once and then continues the loading slice.
  await withFrameHost({ taskScheduler: true }, async ({ frames, tasks, timers }) => {
    let clock = 0, completed = false;
    const yieldWork = createOpaqueLoadingYielder(12, 80, { now: () => clock });
    clock = 80;
    const pending = yieldWork().then(() => { completed = true; });
    timers[0].callback();
    timers[1].callback();
    await Promise.resolve();
    assert.equal(completed, false);
    assert.equal(tasks.length, 1, 'the continued wait still crosses the post-frame task');
    tasks[0](); await pending;
    assert.equal(completed, true, 'covered loading continues after two missed paint budgets');
    assert.equal(frames.length, 1);
  });
}

for (const hidden of [true, false]) {
  await withFrameHost({ hidden, taskScheduler: true }, async ({ frames, tasks, timers,
    cancelledFrames, listeners, setHidden }) => {
    let clock = 0, completed = false;
    const yieldWork = createOpaqueLoadingYielder(12, 80, { now: () => clock });
    clock = 80;
    const pending = yieldWork().then(() => { completed = true; });
    if (hidden) { assert.equal(timers[0].delay, 34); timers[0].callback(); }
    else setHidden(true);
    await Promise.resolve();
    assert.equal(completed, false, 'hidden fallback still crosses a task boundary');
    assert.equal(listeners.size, 0);
    assert.equal(timers[0].cancelled, true);
    assert.deepEqual(cancelledFrames, [1]);
    tasks[0](); await pending;
    assert.equal(completed, true);
    frames[0](); timers[0].callback(); await Promise.resolve();
    assert.equal(tasks.length, 1, 'hidden cleanup prevents duplicate continuation tasks');
  });
}

let now = 0;
let frameYields = 0;
let taskYields = 0;
const options = {
  now: () => now,
  yieldFrame: async () => { frameYields++; now += 1; },
  yieldTask: async () => { taskYields++; now += 1; },
};

const visibleYield = createFrameBudgetYielder(12, options);
await visibleYield();
assert.equal(frameYields, 0, 'visible work stays in its initial frame budget');
now = 12;
await visibleYield();
assert.equal(frameYields, 1, 'visible work yields on the budget boundary');
await visibleYield(true);
assert.equal(frameYields, 2, 'forced visible checkpoints always request the injected frame port');

now = 0;
frameYields = 0;
taskYields = 0;
const coveredYield = createOpaqueLoadingYielder(12, 80, options);
now = 12;
await coveredYield();
assert.equal(taskYields, 1, 'covered work normally yields only its task');
assert.equal(frameYields, 0);
now = 80;
await coveredYield();
assert.equal(frameYields, 1, 'covered work periodically requests its injected progress-frame port');
now = 81;
await coveredYield(true);
assert.equal(taskYields, 2, 'forced checkpoints still avoid unnecessary paints');

{
  let clock = 0;
  let taskDelay = 66;
  const frames = [];
  const tasks = [];
  const yieldWork = createOpaqueLoadingYielder(24, 80, {
    now: () => clock,
    yieldFrame: async () => { frames.push(clock); clock += 17; },
    yieldTask: async () => { tasks.push(clock); clock += taskDelay; },
  });
  await yieldWork();
  clock = 23;
  await yieldWork();
  assert.deepEqual([tasks, frames], [[], []], 'cheap checkpoints preserve the initial work budget');

  clock = 24;
  await yieldWork();
  assert.equal(clock, 90, 'other work may consume wall time while the task yield is pending');
  assert.deepEqual(tasks, [24]);
  assert.deepEqual(frames, []);
  await yieldWork();
  assert.deepEqual(frames, [90],
    'an overdue paint wins even when task completion just reset the slice budget');
  assert.equal(clock, 107);

  taskDelay = 0;
  await yieldWork();
  clock = 130;
  await yieldWork();
  assert.deepEqual(tasks, [24], 'frame completion starts a fresh cheap-work budget');
  clock = 131;
  await yieldWork();
  assert.deepEqual(tasks, [24, 131], 'the fresh task budget expires at its exact boundary');
  clock = 186;
  await yieldWork();
  assert.deepEqual(frames, [90], 'the next paint deadline starts at frame completion, not request time');
  clock = 187;
  await yieldWork();
  assert.deepEqual(frames, [90, 187], 'the exact paint deadline bypasses a one-millisecond-old slice');
  assert.equal(clock, 204);

  await yieldWork(true);
  assert.deepEqual(tasks, [24, 131, 186, 204], 'force still yields a task before the paint deadline');
  clock = 284;
  await yieldWork(true);
  assert.deepEqual(frames, [90, 187, 284], 'force still selects a frame once the paint deadline is due');
}

for (const kind of ['task', 'frame']) {
  let clock = 0;
  const calls = [];
  const expected = new Error(`${kind} yield failed`);
  let failure = expected;
  const perform = async selected => {
    calls.push(selected);
    if (failure) throw failure;
  };
  const yieldWork = createOpaqueLoadingYielder(12, 80, {
    now: () => clock,
    yieldFrame: () => perform('frame'),
    yieldTask: () => perform('task'),
  });
  clock = kind === 'frame' ? 80 : 12;
  await assert.rejects(yieldWork(), error => error === expected,
    `${kind} rejection must reach the construction owner unchanged`);
  assert.deepEqual(calls, [kind]);
  failure = null;
  await yieldWork();
  assert.deepEqual(calls, [kind, kind], 'a failed yield does not pretend its deadline was serviced');
}

// (battle-spikes-253; nav-perf's phone census) background work behind the live Garage: a slice ends at its budget or
// when input is pending; a press, seen in the capture phase, holds the next slice until the press's paint (its animation
// callback and the task after it); the work resumes as a task, never inside the animation callback
await withFrameHost({}, async ({ frames, timers }) => {
  const presses = {};
  const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  globalThis.window = { addEventListener(type, callback, options) { presses[type] = { callback, options }; } };
  const priorNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let inputWaiting = false;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { scheduling: { isInputPending: () => inputWaiting } } });
  try {
    let clock = 0;
    const yieldWork = createBackgroundYielder(4, { now: () => clock });
    assert.equal(presses.pointerdown?.options.capture, true, 'a pointerdown is seen in the capture phase');
    assert.equal(presses.keydown?.options.capture, true, 'and a keydown');
    await yieldWork();
    assert.equal(timers.length + frames.length, 0, 'under its budget with nothing pending a slice goes on');
    clock = 4;
    let resumed = false;
    let pending = yieldWork().then(() => { resumed = true; });
    await flush();
    assert.equal(frames.length, 0, 'the work resumes as a task, not in an animation callback');
    assert.equal(timers.length, 1);
    timers[0].ran = true; timers[0].callback(); await pending; assert.equal(resumed, true);
    // a press: the next slice waits for the press's paint
    presses.pointerdown.callback();
    resumed = false;
    pending = yieldWork().then(() => { resumed = true; });
    await flush();
    assert.equal(resumed, false, 'a press holds background work');
    assert.equal(frames.length, 1, 'until its animation callback');
    frames[0](); await flush();
    assert.equal(resumed, false, 'and the task after its paint');
    const paintTask = timers.find((timer) => timer.delay === 0 && !timer.cancelled && !timer.ran);
    paintTask.ran = true; paintTask.callback(); await flush();
    const resumeTask = timers.findLast((timer) => timer.delay === 0 && !timer.ran);
    assert.ok(resumeTask, 'then it resumes as a task');
    resumeTask.ran = true; resumeTask.callback(); await pending;
    assert.equal(resumed, true);
    // input waiting behind the task ends a slice early, inside its budget
    inputWaiting = true;
    const before = timers.length;
    pending = yieldWork();
    await flush();
    assert.equal(timers.length, before + 1, 'pending input ends the slice');
    timers.at(-1).callback(); await pending;
  } finally {
    delete globalThis.window;
    if (priorNavigator) Object.defineProperty(globalThis, 'navigator', priorNavigator); else delete globalThis.navigator;
  }
});

// (battle-spikes-253) a background-priority task that never runs (a covered load keeping the thread busy) never stalls
// the work: it resumes after the bounded wait
await withFrameHost({}, async ({ timers }) => {
  const priorScheduler = Object.getOwnPropertyDescriptor(globalThis, 'scheduler');
  const posted = [];
  Object.defineProperty(globalThis, 'scheduler', { configurable: true, writable: true,
    value: { postTask(_callback, options) { posted.push(options.priority); return new Promise(() => {}); } } });
  try {
    let clock = 0;
    const yieldWork = createBackgroundYielder(4, { now: () => clock });
    clock = 4;
    let resumed = false;
    const pending = yieldWork().then(() => { resumed = true; });
    for (let i = 0; i < 12; i++) await Promise.resolve();
    assert.deepEqual(posted, ['background'], 'the work asks for a background-priority task');
    const bound = timers.find((timer) => timer.delay === 50);
    assert.ok(bound, 'with a bounded wait beside it');
    assert.equal(resumed, false);
    bound.callback(); await pending;
    assert.equal(resumed, true, 'the bound resumes the work when the background task never runs');
  } finally {
    if (priorScheduler) Object.defineProperty(globalThis, 'scheduler', priorScheduler); else delete globalThis.scheduler;
  }
});

console.log('[frameScheduler] all tests passed');
