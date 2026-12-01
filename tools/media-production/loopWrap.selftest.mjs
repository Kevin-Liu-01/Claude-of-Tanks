// The hover loops' seamless wrap (loopWrap.mjs). Control: a take whose emitter runs on its own clock (period 1.3 s, not
// the loop's 6 s) fails the 1.5x wrap bar as a plain 6 s take; the same world through the run-in and dissolve passes.
// A static world is an identity, and output frame 0 is a rendered frame untouched.
import assert from 'node:assert/strict';
import { WRAP, blendBytes, clockDrift, composeLoop, takeFrames, wrapPlan, wrapStep } from './loopWrap.mjs';

const W = 48, H = 27, FPS = 30;
const background = Uint8Array.from({ length: W * H }, (_, i) => 60 + ((i * 2654435761) >>> 0) % 90);
/** A frame at world time t (s): the textured ground and, if `emitter`, a bright 4x4 puff drifting on a 1.3 s clock
 *  (about a pixel a frame, so every in-loop step moves; 6 s is no multiple of 1.3 s). */
function frameAt(t, emitter = true) {
  const f = Uint8Array.from(background);
  if (emitter) {
    const x0 = Math.floor(5 + 38 * ((t / 1.3) % 1)), y0 = 11;
    for (let y = y0; y < y0 + 4; y++) for (let x = x0; x < x0 + 4; x++) f[y * W + x] = 250;
  }
  return f;
}

for (const dissolveMs of [1000, 500]) {
  const plan = wrapPlan({ dissolveMs });
  const runIn = WRAP.runInMs * FPS / 1000;
  assert.equal(plan.length, 180); assert.equal(takeFrames(plan), runIn + 180);
  assert.equal(plan[0].src, runIn); assert.equal(plan[0].blend, undefined, 'output frame 0 is never blended');
  assert.equal(plan.at(-1).blend, runIn - 1); assert.equal(plan.at(-1).weight, 1, 'the last output frame is the run-in frame before frame 0');
  const dissolve = dissolveMs * FPS / 1000;
  assert.equal(plan.filter(row => row.blend !== undefined).length, dissolve);
  for (const row of plan) if (row.blend !== undefined) assert.equal(row.src - row.blend, 180, 'the blend is one period earlier');

  const rendered = Array.from({ length: takeFrames(plan) }, (_, j) => frameAt(j / FPS));
  // control: the plain 6 s take (frames 0..179) seams at its wrap
  const raw = wrapStep(rendered.slice(0, 180));
  assert.ok(!raw.pass && raw.ratio > 1.5, `control: a free-running emitter fails the wrap bar raw (ratio ${raw.ratio.toFixed(2)})`);
  const out = composeLoop(rendered, plan);
  const fixed = wrapStep(out);
  assert.ok(fixed.pass, `through the dissolve it passes (ratio ${fixed.ratio.toFixed(2)})`);
  assert.equal(out[0], rendered[runIn], 'output frame 0 is the rendered frame itself (byte-identical)');
  assert.ok(clockDrift(rendered, plan) > 1, 'the census sees the emitter');

  const still = Array.from({ length: takeFrames(plan) }, () => frameAt(0, false));
  const outStill = composeLoop(still, plan);
  assert.ok(outStill.every(f => f.every((v, i) => v === background[i])), 'a static world is an identity');
  assert.equal(clockDrift(still, plan), 0, 'the census sees nothing on a static world');
}
assert.deepEqual([...blendBytes(Uint8Array.of(0, 100, 255), Uint8Array.of(255, 100, 0), 0.5)], [128, 100, 128]);
assert.throws(() => wrapPlan({ dissolveMs: 2000 }), /run-in/);
assert.ok([500, 1000].includes(WRAP.dissolveMs));
console.log(`loopWrap selftest: control fails raw, passes through the ${WRAP.dissolveMs} ms dissolve; frame 0 untouched; static identity`);
