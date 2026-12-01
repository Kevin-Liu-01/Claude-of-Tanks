// A seamless wrap for the battlefield picker's hover loops (maps-r1; mapsR1Lenses.mjs): periodic output by construction.
//
// The world runs on clocks of its own during a film (the Studio's advanceFx for smoke, fire and particles, the wind time,
// water and cloud shaders), so a 6 s take's last frame does not match its first wherever something moves on its own
// (251's foundry loop: its wrap step 2.54x its median step). Rather than making every engine clock periodic, the loop
// job films a run-in before the loop (the camera path is periodic, so a frame and the frame one period earlier share
// the camera exactly) and dissolves the loop's last frames into the run-in frames one period before them. The last
// output frame is then the run-in's last frame, one step before the first output frame: whatever an emitter's clock
// does, the wrap is one ordinary step. Output frame 0 is a rendered frame untouched, and on a static world the dissolve
// blends identical frames (an identity).
//
// (map-landmarks-280, 2026-11-30, Main's ruling: uniform for every map, one dissolve length chosen from foundry and
// winter and written here, not tuned per map.)

// The run-in is 1.5 s so a dissolve (at most 1 s) takes no frame from the take's first spline segment, whose clamped
// neighbour bends the camera off the periodic path (the closing segment has a key past the take's end for the same reason).
export const WRAP = Object.freeze({ runInMs: 1500, dissolveMs: 1000 });

/**
 * The output frames of a loop of `frames` frames at `fps` from a take of runIn + frames rendered frames: for output k,
 * `src` is the rendered frame it shows and, in the dissolve, `blend` the rendered frame one period earlier and
 * `weight` its share (reaching 1 on the last frame).
 */
export function wrapPlan({ frames = 180, fps = 30, runInMs = WRAP.runInMs, dissolveMs = WRAP.dissolveMs } = {}) {
  const runIn = Math.round(runInMs * fps / 1000), dissolve = Math.round(dissolveMs * fps / 1000);
  if (!(Number.isInteger(frames) && frames > 0) || !(dissolve >= 1 && dissolve <= runIn && dissolve < frames)) {
    throw RangeError(`wrapPlan: a dissolve of ${dissolve} frames needs a run-in of at least that (${runIn}) inside ${frames} frames`);
  }
  return Array.from({ length: frames }, (_, k) => {
    const src = runIn + k, d = k - (frames - dissolve);
    return d < 0 ? { out: k, src } : { out: k, src, blend: src - frames, weight: (d + 1) / dissolve };
  });
}

/** Rendered frames a plan needs: run-in + frames. */
export const takeFrames = (plan) => plan.at(-1).src + 1;

/** out = a * (1 - w) + b * w, rounded, over byte arrays of equal length (RGB, gray: any channel layout). */
export function blendBytes(a, b, w, out = new Uint8Array(a.length)) {
  if (a.length !== b.length) throw RangeError('blendBytes: frames differ in size');
  for (let i = 0; i < a.length; i++) out[i] = Math.round(a[i] + (b[i] - a[i]) * w);
  return out;
}

/** The output frames of `plan` from rendered frames (byte arrays); a frame outside the dissolve is the same array. */
export function composeLoop(rendered, plan) {
  return plan.map(row => row.blend === undefined ? rendered[row.src] : blendBytes(rendered[row.src], rendered[row.blend], row.weight));
}

const meanAbs = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };

/**
 * The wrap bar (the pass rule, item 3): the wrap step (last frame to first) against the median in-loop step, as mean
 * absolute difference over gray frames. Passes at ratio <= 1.5.
 */
export function wrapStep(frames, bar = 1.5) {
  const steps = [];
  for (let i = 1; i < frames.length; i++) steps.push(meanAbs(frames[i - 1], frames[i]));
  const sorted = [...steps].sort((x, y) => x - y);
  const median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  const wrap = meanAbs(frames.at(-1), frames[0]);
  const ratio = median > 0 ? wrap / median : (wrap > 0 ? Infinity : 0);
  return { wrap, median, maxStep: Math.max(...steps), ratio, pass: ratio <= bar };
}

/**
 * The emitter census: under the identical camera one period apart (rendered frame j and j + frames, j in the run-in),
 * everything that differs is the world's own clock. Mean absolute difference over gray frames, averaged over the run-in.
 */
export function clockDrift(rendered, plan) {
  const runIn = plan[0].src, period = plan.length;
  let total = 0;
  for (let j = 0; j < runIn; j++) total += meanAbs(rendered[j], rendered[j + period]);
  return total / runIn;
}
