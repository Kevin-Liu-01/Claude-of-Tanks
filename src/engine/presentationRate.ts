/**
 * presentationRate.ts — which rate the frame loop draws at: a steady 60, or the screen's. Copyright © 2026 Kevin B. Liu.
 *
 * (fps-292; Kevin, 2026-12-28: "we can go above 60 fps yes") The frame loop held every screen to 60. This owner lets a
 * machine that has the room draw at the screen's own rate, up to 165, and holds it to 60 otherwise:
 *  - THE SCREEN is measured from the browser's own callbacks, the ones the 60 grid turns away included.
 *  - EVEN SPACING: a rung is the screen's rate over a whole number of its refreshes (144: 144, 72; 165: 165, 82.5;
 *    240: 120, 80). Any other rate would alternate short and long frames. Under the lowest rung is the 60 grid, as before.
 *  - UP one rung at a time, only after clean one-second windows whose frame work fits the next rung's shorter frame.
 *  - DOWN on missed refreshes, within about two seconds, to the next rung the machine did reach. The quality governor
 *    (post.ts) takes no cut while a rung above 60 is drawn: the rate goes first. A lone hitch is not a missed rate.
 *  - BACK UP to a rung that fell only past a clean stretch that doubles with every fall from it and halves with every
 *    minute it holds, so a machine near an edge settles under it instead of changing rate.
 * The simulation never sees any of it: it steps at 60 from elapsed time (battleFrameRuntime.ts). Pure: every time is
 * handed in.
 */

export const PRESENTATION_BASE_FRAME_RATE = 60;
export const PRESENTATION_MAX_FRAME_RATE = 165;

/** A screen's rate counts as a whole multiple of the limit within this share (a 165 Hz panel measures up to 167). */
const LIMIT_TOLERANCE = 0.05;
/** A rung less than this over 60 is not worth leaving the 60 grid for. */
const WORTHWHILE_RATIO = 1.1;
const WINDOW_MS = 1000;
/** Clean windows before a climb to a rung that never fell. */
export const FIRST_CLIMB_WINDOWS = 2;
/** After a rung falls: the clean seconds before the climb back to it, and the most they grow to. */
export const RETURN_WAIT_S = 15;
export const RETURN_WAIT_MAX_S = 480;
/** Holding this long halves the wait again. */
const HELD_WELL_S = 60;
/** A drawn frame longer than this many target frames missed its refresh. */
const MISS_AT = 1.5;
const BASE_FRAME_MS = 1000 / PRESENTATION_BASE_FRAME_RATE;
const BASE_MISS_MS = BASE_FRAME_MS * MISS_AT;
/** Two windows running over this share of missed frames fall; one over the severe share falls at once. */
export const MISS_SHARE = 0.1;
export const MISS_SHARE_SEVERE = 0.3;
/** The most missed frames a clean window may hold. */
const CLEAN_MISS_SHARE = 0.03;
/** The frame's main-thread work (its ninth decile) must fit this share of the shorter frame. */
export const WORK_HEADROOM = 0.65;
/** A GPU time over the shorter frame asks for this many times the wait (a GPU at rest clocks down and reads long). */
const GPU_DOUBT = 4;
/** Longer gaps are a load, a compile or a tab: no evidence about the rate either way. */
const HITCH_MS = 250;
/** Time after a change of rate or a restart that is not judged. */
const SETTLE_MS = 400;
const SCREEN_SAMPLES = 90;
const SCREEN_MINIMUM_SAMPLES = 30;
const WINDOW_FRAMES = 256;

export interface PresentationRateOptions {
  /** The player's choice (presentationRatePreference.ts): false holds 60. */
  wanted(): boolean;
  /** The phase draws live motion worth more than 60 (drawsAboveBase); false returns to 60 with no fall counted. */
  allowed(): boolean;
  /** The last sampled GPU time of a frame, or null without the timer. */
  gpuFrameMs?(): number | null;
}

export interface PresentationRateState {
  /** The rate drawn at: 60, or the rung's. */
  rate: number;
  /** The measured screen, or null before enough callbacks. */
  screenHz: number | null;
  climbs: number;
  falls: number;
  /** Clean seconds asked before the climb back to the rung that fell last. */
  waitS: number;
}

export interface PresentationRate {
  readonly state: Readonly<PresentationRateState>;
  /** The drawn rate over 60; 1 while the 60 grid owns admission. */
  readonly ratio: number;
  /** The drawn frame's length at the raised rate, or 0 on the 60 grid. */
  readonly frameMs: number;
  /** Every animation callback, drawn or turned away; true when the rate changed. */
  callback(rafMs: number): boolean;
  /** At the raised rate: whether this callback's refresh is the next one to draw. */
  admits(rafMs: number): boolean;
  /** A drawn frame, with the main-thread time it took. */
  drawn(rafMs: number, workMs: number): void;
  /** The callbacks stopped (a blur, a wake, a sleeping Garage): the next gap is no evidence. */
  interrupted(): void;
}

/** A rate to draw at: the screen's over `refreshes` whole refreshes. */
export interface PresentationRung { readonly rate: number; readonly refreshes: number }

/** A screen's rungs above 60, the fastest first; none where 60 is all it has to give. */
export function presentationRungs(screenHz: number): PresentationRung[] {
  const rungs: PresentationRung[] = [];
  if (!Number.isFinite(screenHz) || screenHz <= 0) return rungs;
  let refreshes = Math.max(1, Math.ceil(screenHz / PRESENTATION_MAX_FRAME_RATE - LIMIT_TOLERANCE));
  for (; screenHz / refreshes >= PRESENTATION_BASE_FRAME_RATE * WORTHWHILE_RATIO; refreshes++) {
    rungs.push({ rate: screenHz / refreshes, refreshes });
  }
  return rungs;
}

/** Live battle frames, and the Garage only while its camera moves: a covered, paused or resting picture holds 60. */
export function drawsAboveBase(phase: string, battleHeld: boolean, garageCameraMoving: boolean): boolean {
  return phase === 'battle' ? !battleHeld : phase === 'garage' && garageCameraMoving;
}

export function createPresentationRate({ wanted, allowed, gpuFrameMs = () => null }: PresentationRateOptions): PresentationRate {
  const state: PresentationRateState = { rate: PRESENTATION_BASE_FRAME_RATE, screenHz: null, climbs: 0, falls: 0, waitS: 0 };
  /** The rung drawn at; null on the 60 grid. */
  let rung: PresentationRung | null = null;
  let refreshMs = 0;
  let frameMs = 0;
  /** The gap over which a drawn frame missed its turn. On the 60 grid of a 75 or 90 Hz screen one frame in a few waits a
   *  whole refresh longer by design, so that wait is no miss (measureScreen). */
  let missMs = BASE_MISS_MS;
  let baseMissMs = BASE_MISS_MS;
  let lastCallbackMs = -Infinity;
  let lastDrawnMs = -Infinity;
  let settleUntilMs = -Infinity;
  // the screen: the last callbacks' spacing
  const spacing = new Float64Array(SCREEN_SAMPLES);
  const spacingSorted = new Float64Array(SCREEN_SAMPLES);
  let spacingCount = 0;
  let spacingAt = 0;
  // the window being judged
  const work = new Float64Array(WINDOW_FRAMES);
  const workSorted = new Float64Array(WINDOW_FRAMES);
  let windowStartMs = -Infinity;
  let frames = 0;
  let missed = 0;
  let badWindows = 0;
  let cleanS = 0;
  let heldS = 0;
  /** The clean seconds each fallen rung asks before it is tried again, by its refresh count. */
  const waits = new Map<number, number>();
  /** The rung held when the phase left it: it comes back with the phase, without a new climb. */
  let proven = 0;

  const resetWindow = (nowMs: number): void => { windowStartMs = nowMs; frames = 0; missed = 0; };

  const change = (next: PresentationRung | null, nowMs: number): void => {
    rung = next;
    state.rate = next ? next.rate : PRESENTATION_BASE_FRAME_RATE;
    frameMs = next ? 1000 / next.rate : 0;
    refreshMs = next ? frameMs / next.refreshes : 0;
    missMs = next ? frameMs * MISS_AT : baseMissMs;
    settleUntilMs = nowMs + SETTLE_MS;
    badWindows = 0;
    cleanS = 0;
    heldS = 0;
    resetWindow(settleUntilMs);
  };

  const measureScreen = (): void => {
    if (spacingCount < SCREEN_MINIMUM_SAMPLES) return;
    spacingSorted.set(spacing.subarray(0, spacingCount));
    const sorted = spacingSorted.subarray(0, spacingCount).sort();
    // a busy frame skips refreshes, so the short spacings are the screen's; their mean undoes a browser's rounding to 1 ms
    const short = sorted[Math.floor(spacingCount * 0.1)] * 1.4;
    let sum = 0;
    let count = 0;
    for (const value of sorted) { if (value > short) break; sum += value; count++; }
    state.screenHz = 1000 * count / sum;
    const refresh = sum / count;
    baseMissMs = Math.max(BASE_MISS_MS, (Math.ceil(BASE_FRAME_MS / refresh - LIMIT_TOLERANCE) + 0.5) * refresh);
    if (!rung) missMs = baseMissMs;
  };

  const workFits = (targetMs: number): boolean => {
    const count = Math.min(frames, WINDOW_FRAMES);
    workSorted.set(work.subarray(0, count));
    return workSorted.subarray(0, count).sort()[Math.floor((count - 1) * 0.9)] <= targetMs * WORK_HEADROOM;
  };

  /** The rung above the one drawn at, on the screen as measured at 60 (a raised rate's own misses would hide it). */
  const rungAbove = (): PresentationRung | null => {
    if (rung) return rung.refreshes > 1 ? presentationRungs(1000 / refreshMs).find((next) => next.refreshes === rung!.refreshes - 1) ?? null : null;
    return presentationRungs(state.screenHz ?? 0).at(-1) ?? null;
  };

  /** One clean-enough window: the climb to the next rung once the stretch it asks for has run. */
  const judgeClimb = (nowMs: number, windowS: number): boolean => {
    const next = rungAbove();
    if (!next || missed / frames > CLEAN_MISS_SHARE || !workFits(1000 / next.rate)) { cleanS = 0; return false; }
    cleanS += windowS;
    const wait = waits.get(next.refreshes);
    if (wait === undefined) {
      if (cleanS < FIRST_CLIMB_WINDOWS * WINDOW_MS / 1000) return false;
    } else {
      const gpu = gpuFrameMs();
      if (cleanS < wait * (gpu !== null && gpu > 1000 / next.rate ? GPU_DOUBT : 1)) return false;
    }
    state.climbs++;
    change(next, nowMs);
    return true;
  };

  /** One window over 60: the fall once the rung is not held, to the next one the window's own rate reached. */
  const judgeFall = (nowMs: number, windowS: number): boolean => {
    const held = rung!;
    const share = missed / frames;
    badWindows = share > MISS_SHARE ? badWindows + 1 : 0;
    if (share <= MISS_SHARE_SEVERE && badWindows < 2) {
      heldS += windowS;
      if (heldS >= HELD_WELL_S) {
        heldS = 0;
        const wait = waits.get(held.refreshes);
        if (wait !== undefined) waits.set(held.refreshes, Math.max(RETURN_WAIT_S, wait / 2));
      }
      return false;
    }
    const reached = frames / windowS;
    let next: PresentationRung | null = null;
    for (const lower of presentationRungs(1000 / refreshMs)) {
      if (lower.refreshes < held.refreshes) continue;
      if (lower.refreshes > held.refreshes && lower.rate <= reached * 1.05) { next = lower; break; }
      const wait = waits.get(lower.refreshes);
      state.waitS = wait === undefined ? RETURN_WAIT_S : Math.min(RETURN_WAIT_MAX_S, wait * 2);
      waits.set(lower.refreshes, state.waitS);
    }
    state.falls++;
    proven = 0;
    change(next, nowMs);
    return true;
  };

  return {
    state,
    get ratio() { return state.rate / PRESENTATION_BASE_FRAME_RATE; },
    get frameMs() { return frameMs; },
    callback(rafMs) {
      const gap = rafMs - lastCallbackMs;
      lastCallbackMs = rafMs;
      if (gap > 0 && gap < HITCH_MS) {
        spacing[spacingAt] = gap;
        spacingAt = (spacingAt + 1) % SCREEN_SAMPLES;
        if (spacingCount < SCREEN_SAMPLES) spacingCount++;
      }
      if (!wanted() || !allowed()) {
        cleanS = 0;
        if (!wanted()) proven = 0;
        if (!rung) { resetWindow(rafMs); return false; }
        if (wanted()) proven = rung.refreshes;
        change(null, rafMs);
        return true;
      }
      if (!rung && proven) {
        const back = presentationRungs(state.screenHz ?? 0).find((next) => next.refreshes === proven);
        proven = 0;
        if (back) { change(back, rafMs); return true; }
      }
      if (!Number.isFinite(windowStartMs)) resetWindow(rafMs);
      if (rafMs - windowStartMs < WINDOW_MS || frames === 0) return false;
      measureScreen();
      // the window moved to a faster screen: the callbacks outrun the refreshes this rung was cut from
      if (rung && state.screenHz !== null && 1000 / state.screenHz < refreshMs * 0.8) { change(null, rafMs); return true; }
      const windowS = (rafMs - windowStartMs) / 1000;
      const changed = (rung !== null && judgeFall(rafMs, windowS)) || judgeClimb(rafMs, windowS);
      if (!changed) resetWindow(rafMs);
      return changed;
    },
    // from the last DRAWN refresh, never a free-running grid: a grid a hair off the screen's own rate would drift through
    // its refreshes and drop or double one each time round
    admits(rafMs) { return rafMs - lastDrawnMs >= frameMs - refreshMs * 0.5; },
    drawn(rafMs, workMs) {
      const gap = rafMs - lastDrawnMs;
      lastDrawnMs = rafMs;
      if (rafMs < settleUntilMs || !(gap > 0)) return;
      if (gap >= HITCH_MS) { resetWindow(rafMs); return; }
      work[frames % WINDOW_FRAMES] = workMs;
      frames++;
      if (gap > missMs) missed++;
    },
    interrupted() {
      lastCallbackMs = -Infinity;
      lastDrawnMs = -Infinity;
      windowStartMs = -Infinity;
      frames = 0;
      missed = 0;
      badWindows = 0;
    },
  };
}
