import type { RuntimeValue } from '../runtimeTypes.ts';
import { publishPresentationRatio } from './presentationCadence.ts';
import { PRESENTATION_BASE_FRAME_RATE, type PresentationRate } from './presentationRate.ts';

export const MAX_CALIBRATED_FRAME_BUDGET_MS = 34;

/**
 * The quality governor's budget: a frame of 60 a second, or longer on a slower screen. The frame loop may draw faster
 * (presentationRate.ts), and that is never a budget to cut the picture for: the rate falls back first.
 */
export function presentationFrameBudgetMs(observedCadenceMs: number): number {
  return Math.min(MAX_CALIBRATED_FRAME_BUDGET_MS,
    Math.max(1000 / PRESENTATION_BASE_FRAME_RATE, observedCadenceMs));
}

type FrameCallback = (timestampMs: number) => void;
type InputListener = () => void;

/** Diagnostic decisions only: 0 = admitted, 1 = rate limited, 2 = backgrounded. */
export type FrameLoopDecisionObserver = (
  sequence: number, rafMs: number, entryMs: number,
  deadlineBeforeMs: number, deadlineAfterMs: number, decision: 0 | 1 | 2,
  restartSequence: number, resetSequence: number,
) => void;

interface FrameLoopObservationState {
  active: boolean;
  callbacks: number;
  restartSequence: number;
  resetSequence: number;
  observerErrors: number;
  error: string | null;
  initialDeadlineMs: number;
  intervalMs: number;
  toleranceMs: number;
}

export interface FrameLoopObservation {
  readonly state: Readonly<FrameLoopObservationState>;
  dispose(): void;
}

interface ActiveFrameLoopObservation {
  observer: FrameLoopDecisionObserver;
  state: FrameLoopObservationState;
}

interface DocumentState {
  readonly hidden: boolean;
  hasFocus(): boolean;
  addEventListener?(type: 'visibilitychange', listener: InputListener): void;
  removeEventListener?(type: 'visibilitychange', listener: InputListener): void;
}

interface InputTarget {
  addEventListener(
    type: string,
    listener: InputListener,
    options?: AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: InputListener,
    options?: EventListenerOptions,
  ): void;
}

interface FrameLoopSchedulerOptions {
  tick: FrameCallback;
  isBootComplete(): boolean;
  /** True only while a visible phase has no frame-rate work to perform. */
  shouldUseIdleCadence?(): boolean;
  /** Retained network authority/transport work, never a presentation render. */
  hasBackgroundWork?(): boolean;
  backgroundTick?: ((timestampMs: number) => void) | null;
  /** Watchdog cadence for an otherwise event-driven visible phase. */
  idleIntervalMs?: number;
  /** The steady grid's rate, and the most drawn without a `presentationRate`. Simulation remains fixed-step. */
  maximumFrameRate?: number;
  /** (fps-292) Who may raise the drawn rate over the steady grid, on a faster screen (presentationRate.ts). */
  presentationRate?: PresentationRate | null;
  requestFrame?(callback: FrameCallback): number;
  cancelFrame?(id: number): void;
  /** Monotonic callback-entry clock in the same time origin as requestFrame timestamps. */
  now?(): number;
  setDelayed?(callback: () => void, delayMs: number): RuntimeValue;
  clearDelayed?(handle: RuntimeValue): void;
  setRecurring?(callback: () => void, intervalMs: number): RuntimeValue;
  clearRecurring?(handle: RuntimeValue): void;
  documentState?: DocumentState;
  inputTarget?: InputTarget;
}

interface FrameLoopScheduler {
  schedule(): void;
  restart(): void;
  /** Explicit QA attachment; storage and bounds belong to the observing tool. */
  observeAnimationDecisions(observer: FrameLoopDecisionObserver): FrameLoopObservation;
  /** Accepted network activity can service hidden authority without waiting for a throttled timer. */
  wakeBackground(): boolean;
  /**
   * Presentation ticks can run now (not disposed, not backgrounded: the focus rule below). A wait for a presented
   * frame counts its time only while this holds (2026-11-02 audit F2: the battle reveal's abandon ceiling).
   */
  readonly presenting: boolean;
  dispose(): void;
  readonly stats: {
    animationTicks: number;
    idleTicks: number;
    inputWakeups: number;
    frameRateLimitedCallbacks: number;
    backgroundSuspensions: number;
    backgroundTicks: number;
    backgroundActivityTicks: number;
    queued: 'animation' | 'idle' | 'none';
  };
}

// typing-keys: wake only: any input resumes the frame loop; acts on no key
const INPUT_EVENTS = Object.freeze([
  'pointerdown',
  'touchstart',
  'mousedown',
  'mouseup',
  'mousemove',
  'keydown',
  'keyup',
  'wheel',
]);

/**
 * Owns the browser frame clock and hidden-pane recovery policy.
 *
 * Every path funnels through the same tick callback and timestamp latch, while
 * the queued-rAF bit guarantees that recovery input cannot create a second
 * live render loop when animation frames resume.
 */
export function createFrameLoopScheduler({
  tick,
  isBootComplete,
  shouldUseIdleCadence = () => false,
  hasBackgroundWork = () => false,
  backgroundTick = null,
  idleIntervalMs = 1000,
  maximumFrameRate = PRESENTATION_BASE_FRAME_RATE,
  presentationRate = null,
  requestFrame = (callback) => requestAnimationFrame(callback),
  cancelFrame = (id) => cancelAnimationFrame(id),
  now = () => performance.now(),
  setDelayed = (callback, delayMs) => setTimeout(callback, delayMs),
  clearDelayed = (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  setRecurring = (callback, intervalMs) => setInterval(callback, intervalMs),
  clearRecurring = (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
  documentState = document,
  inputTarget = window,
}: FrameLoopSchedulerOptions): FrameLoopScheduler {
  let lastTickWallMs = -Infinity;
  let frameQueued = false;
  let frameId: number | null = null;
  let idleHandle: RuntimeValue = null;
  let disposed = false;
  let backgroundSuspended = false;
  let nextAnimationTickMs = -Infinity;
  let lastBackgroundTickMs = -Infinity;
  let backgroundTickRunning = false;
  let lastAnimationEntryMs = -Infinity;
  let diagnostic: ActiveFrameLoopObservation | null = null;
  const idleDelayMs = Math.max(100, Math.min(5000, idleIntervalMs));
  const animationIntervalMs = Number.isFinite(maximumFrameRate) && maximumFrameRate > 0
    ? 1000 / Math.min(240, maximumFrameRate)
    : 0;
  // Browser callback entry can land just before the nominal deadline. Admit
  // bounded early jitter instead of missing that display slot and then
  // catching up on the next one. Keep the absolute deadline grid below: a
  // timestamp-relative reset would under-deliver on 75/90/144 Hz displays.
  // At 60 Hz, 1.5 ms still rejects the intermediate 120 Hz callback; the
  // proportional bound keeps other configured caps equally conservative.
  const animationToleranceMs = animationIntervalMs > 0
    ? Math.min(1.5, animationIntervalMs * 0.1)
    : 0;
  const stats = {
    animationTicks: 0,
    idleTicks: 0,
    inputWakeups: 0,
    frameRateLimitedCallbacks: 0,
    backgroundSuspensions: 0,
    backgroundTicks: 0,
    backgroundActivityTicks: 0,
    queued: 'none' as 'animation' | 'idle' | 'none',
  };

  const observeAnimationDecisions = (observer: FrameLoopDecisionObserver): FrameLoopObservation => {
    if (disposed) throw new Error('Frame scheduler is disposed');
    if (diagnostic) throw new Error('Frame scheduler already has a decision observer');
    if (typeof observer !== 'function') throw new TypeError('A decision observer must be a function');
    const owned: ActiveFrameLoopObservation = { observer, state: {
      active: true, callbacks: 0, restartSequence: 0, resetSequence: 0,
      observerErrors: 0, error: null, initialDeadlineMs: nextAnimationTickMs,
      intervalMs: animationIntervalMs, toleranceMs: animationToleranceMs,
    } };
    diagnostic = owned;
    return {
      state: owned.state,
      dispose() {
        owned.state.active = false;
        if (diagnostic === owned) diagnostic = null;
      },
    };
  };

  const recordDecision = (owned: ActiveFrameLoopObservation, rafMs: number,
    entryMs: number, deadlineBeforeMs: number, decision: 0 | 1 | 2) => {
    if (diagnostic !== owned) return;
    const state = owned.state;
    state.callbacks++;
    try {
      owned.observer(state.callbacks, rafMs, entryMs, deadlineBeforeMs,
        nextAnimationTickMs, decision, state.restartSequence, state.resetSequence);
    } catch {
      // An engineering observer must never break/retry a gameplay tick. Keep
      // a bounded failure receipt without inspecting an arbitrary thrown value.
      state.observerErrors++;
      state.error = 'Frame scheduler decision observer threw';
      state.active = false;
      if (diagnostic === owned) diagnostic = null;
    }
  };

  // Focus is the reliable discriminator for this app: embedded Codex panes
  // can report `hidden` while they are visibly focused, whereas an occluded
  // browser window can remain `visible` after the user switches apps. In both
  // ordinary tab switches and window blur, no presentation work is useful.
  // (2026-11-02 audit R3, decided: kept) a visible but unfocused window is backgrounded on purpose. A solo battle's sim
  // advances only with presented ticks, so clicking away pauses it (drawing there would run the sim unattended); an
  // occluded window reports `visible`; a network seat keeps its transport/authority backgroundTick (20 Hz while
  // visible, frameLoopScheduler.selftest). Watching on a second, unfocused screen is therefore not supported.
  const isBackgrounded = () => !documentState.hasFocus();

  const runTick = (timestampMs: number, wallMs = now()) => {
    lastTickWallMs = wallMs;
    tick(timestampMs);
  };

  const animationAdmissionTime = (rafMs: number, entryMs: number): number => {
    // A callback cannot enter before its own RAF timestamp, or move the
    // monotonic entry clock backwards. Reject incompatible injected clocks
    // without inventing a maximum native callback delay or rebasing time.
    if (!Number.isFinite(entryMs) || entryMs < rafMs || entryMs < lastAnimationEntryMs) return rafMs;
    lastAnimationEntryMs = entryMs;
    return entryMs;
  };

  const runBackgroundTick = (force = false): boolean => {
    if (disposed || !isBootComplete() || !isBackgrounded() ||
        !backgroundTick || !hasBackgroundWork()) return false;
    const timestampMs = now();
    if (backgroundTickRunning || !Number.isFinite(timestampMs) ||
        (!force && timestampMs - lastBackgroundTickMs < 1000 / 60 - 1e-6)) return false;
    lastBackgroundTickMs = timestampMs;
    backgroundTickRunning = true;
    // This port must not render or update visuals. Browsers can still throttle
    // or freeze timers; the network owner bounds elapsed time on resumption.
    try {
      backgroundTick(timestampMs);
      stats.backgroundTicks += 1;
    } finally { backgroundTickRunning = false; }
    return true;
  };

  const scheduleAnimation = () => {
    if (disposed || frameQueued) return;
    if (isBackgrounded()) {
      if (!backgroundSuspended) stats.backgroundSuspensions += 1;
      backgroundSuspended = true;
      nextAnimationTickMs = -Infinity;
      presentationRate?.interrupted();
      if (diagnostic) diagnostic.state.resetSequence++;
      return;
    }
    frameQueued = true;
    stats.queued = 'animation';
    frameId = requestFrame((timestampMs) => {
      // Eligibility uses when this callback actually begins, not the earlier
      // shared RAF timestamp. The simulation and absolute deadline grid below
      // retain that original RAF timestamp; the observer retains the raw clock.
      const observation = diagnostic;
      const entryMs = now();
      const deadlineBeforeMs = nextAnimationTickMs;
      frameId = null;
      frameQueued = false;
      stats.queued = 'none';
      if (isBackgrounded()) {
        if (!backgroundSuspended) stats.backgroundSuspensions += 1;
        backgroundSuspended = true;
        nextAnimationTickMs = -Infinity;
        presentationRate?.interrupted();
        if (diagnostic) diagnostic.state.resetSequence++;
        if (observation) recordDecision(observation, timestampMs, entryMs, deadlineBeforeMs, 2);
        return;
      }
      backgroundSuspended = false;
      const admissionMs = animationAdmissionTime(timestampMs, entryMs);
      // (fps-292) every callback measures the screen, a rejected one too; a change of rate starts its grid here
      if (presentationRate?.callback(timestampMs)) nextAnimationTickMs = -Infinity;
      const raised = presentationRate !== null && presentationRate.ratio > 1;
      if (raised ? !presentationRate!.admits(timestampMs) : animationIntervalMs > 0 &&
          admissionMs + animationToleranceMs < nextAnimationTickMs) {
        stats.frameRateLimitedCallbacks += 1;
        if (observation) recordDecision(observation, timestampMs, entryMs, deadlineBeforeMs, 1);
        scheduleAnimation();
        return;
      }
      if (raised) nextAnimationTickMs = timestampMs + presentationRate!.frameMs;
      else if (animationIntervalMs > 0) {
        if (!Number.isFinite(nextAnimationTickMs)) {
          nextAnimationTickMs = timestampMs + animationIntervalMs;
        } else {
          const behindMs = timestampMs - nextAnimationTickMs;
          const intervals = behindMs >= 0
            ? Math.floor(behindMs / animationIntervalMs) + 1
            : 1;
          nextAnimationTickMs += intervals * animationIntervalMs;
        }
      }
      stats.animationTicks += 1;
      if (observation) recordDecision(observation, timestampMs, entryMs, deadlineBeforeMs, 0);
      if (!presentationRate) { runTick(timestampMs, admissionMs); return; }
      // what counts frames reads the drawn rate for the length of this tick only (presentationCadence.ts)
      publishPresentationRatio(presentationRate.ratio);
      try { runTick(timestampMs, admissionMs); } finally { publishPresentationRatio(1); }
      presentationRate.drawn(timestampMs, now() - entryMs);
    });
  };

  const schedule = () => {
    if (disposed || frameQueued) return;
    if (!shouldUseIdleCadence()) {
      scheduleAnimation();
      return;
    }
    frameQueued = true;
    presentationRate?.interrupted();
    stats.queued = 'idle';
    idleHandle = setDelayed(() => {
      idleHandle = null;
      frameQueued = false;
      stats.queued = 'none';
      stats.idleTicks += 1;
      runTick(now());
    }, idleDelayMs);
  };

  const cancelQueued = () => {
    if (frameId !== null) cancelFrame(frameId);
    if (idleHandle !== null) clearDelayed(idleHandle);
    frameId = null;
    idleHandle = null;
    frameQueued = false;
    stats.queued = 'none';
  };

  const restart = () => {
    if (disposed) return;
    cancelQueued();
    nextAnimationTickMs = -Infinity;
    presentationRate?.interrupted();
    if (diagnostic) {
      diagnostic.state.restartSequence++;
      diagnostic.state.resetSequence++;
    }
    // A wake is always immediate. The resulting tick chooses idle cadence
    // again only after input/phase owners have had a chance to mutate state.
    scheduleAnimation();
  };

  const rescueFromTimer = () => {
    if (!isBootComplete()) return;
    syncRescueInterval();
    if (runBackgroundTick()) return;
    const timestampMs = now();
    if (timestampMs - lastTickWallMs > 200 &&
        documentState.hasFocus() && documentState.hidden) {
      backgroundSuspended = false;
      runTick(timestampMs);
    }
  };

  const rescueFromInput = () => {
    if (!isBootComplete()) return;
    if (idleHandle !== null) {
      stats.inputWakeups += 1;
      restart();
    }
    if (!documentState.hidden) return;
    if (!documentState.hasFocus()) return;
    backgroundSuspended = false;
    const timestampMs = now();
    if (timestampMs - lastTickWallMs > 100) runTick(timestampMs);
  };

  const onVisibilityChange = () => {
    if (disposed) return;
    if (isBackgrounded()) {
      if (!backgroundSuspended) stats.backgroundSuspensions += 1;
      backgroundSuspended = true;
      nextAnimationTickMs = -Infinity;
      presentationRate?.interrupted();
      if (diagnostic) diagnostic.state.resetSequence++;
      cancelQueued();
      runBackgroundTick(true);
      syncRescueInterval();
      return;
    }
    backgroundSuspended = false;
    syncRescueInterval();
    restart();
  };

  const onWindowBlur = () => {
    if (disposed) return;
    if (!backgroundSuspended) stats.backgroundSuspensions += 1;
    backgroundSuspended = true;
    nextAnimationTickMs = -Infinity;
    presentationRate?.interrupted();
    if (diagnostic) diagnostic.state.resetSequence++;
    cancelQueued();
    runBackgroundTick(true);
    syncRescueInterval();
  };

  const onWindowFocus = () => {
    if (disposed) return;
    backgroundSuspended = false;
    syncRescueInterval();
    restart();
  };

  let timerIntervalMs = 100;
  let timerHandle = setRecurring(rescueFromTimer, timerIntervalMs);
  function syncRescueInterval(): void {
    const intervalMs = backgroundTick && isBackgrounded() && hasBackgroundWork() ? 50 : 100;
    if (intervalMs === timerIntervalMs) return;
    clearRecurring(timerHandle);
    timerIntervalMs = intervalMs;
    timerHandle = setRecurring(rescueFromTimer, timerIntervalMs);
  }
  const passiveOptions = { passive: true } as const;
  for (const eventName of INPUT_EVENTS) {
    inputTarget.addEventListener(eventName, rescueFromInput, passiveOptions);
  }
  inputTarget.addEventListener('blur', onWindowBlur);
  inputTarget.addEventListener('focus', onWindowFocus);
  documentState.addEventListener?.('visibilitychange', onVisibilityChange);

  return {
    schedule,
    restart,
    observeAnimationDecisions,
    wakeBackground() {
      const serviced = runBackgroundTick();
      if (serviced) stats.backgroundActivityTicks++;
      return serviced;
    },
    get presenting() { return !disposed && !isBackgrounded(); },
    stats,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (diagnostic) diagnostic.state.active = false;
      diagnostic = null;
      cancelQueued();
      clearRecurring(timerHandle);
      documentState.removeEventListener?.('visibilitychange', onVisibilityChange);
      for (const eventName of INPUT_EVENTS) {
        inputTarget.removeEventListener(eventName, rescueFromInput);
      }
      inputTarget.removeEventListener('blur', onWindowBlur);
      inputTarget.removeEventListener('focus', onWindowFocus);
    },
  };
}
