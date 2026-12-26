// nanGuards.selftest.mjs — the finite guards on the temporal and lighting paths that could carry a NaN from frame to
// frame (2026-10-19, black-screen-228 RC6). Not the owner's frame (Apple Metal did not persist an injected NaN), but each
// was one max/clamp away from an opaque black sky or a poisoned lit fragment:
//  - the temporal AO EMA (post.ts): finite input, history and output, and a reset frame seeds from the current AO alone
//    (mix(NaN, now, 1) is NaN, which no seed used to escape);
//  - the combat flash light (effects.ts): a pulse at a non-finite place never moves the light, its peak and intensity
//    stay finite (Math.max(1, NaN) is NaN).
// Each guard is pinned in its shipped source and its select is evaluated under both NaN semantics GLSL allows.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const [post, effects] = await Promise.all([read('./post.ts'), read('../fx/effects.ts')]);

// the select every guard uses (all(lessThan(abs(x), vec4(6e4))), component by component: a max over the components would let
// a maxNum GPU drop the NaN): comparisons with NaN are false (also under fast math), so a NaN or Inf takes the default
const finite = (v) => Math.abs(v) < 6.0e4;
const SEMANTICS = {
  propagate: { max: (a, b) => (Number.isNaN(a) || Number.isNaN(b) ? NaN : Math.max(a, b)), min: (a, b) => (Number.isNaN(a) || Number.isNaN(b) ? NaN : Math.min(a, b)) },
  maxnum: { max: (a, b) => (Number.isNaN(a) ? b : Number.isNaN(b) ? a : Math.max(a, b)), min: (a, b) => (Number.isNaN(a) ? b : Number.isNaN(b) ? a : Math.min(a, b)) },
};

{
  // the temporal AO EMA
  const ema = post.slice(post.indexOf('uniform sampler2D tNow, tPrev, tDepth;'), post.indexOf('depthTest: false', post.indexOf('uniform sampler2D tNow, tPrev, tDepth;')));
  assert.match(ema, /bool fin\(vec4 c\) \{ return all\(lessThan\(abs\(c\), vec4\(6e4\)\)\); \}/, 'component-wise: a NaN fails its own compare');
  assert.match(ema, /vec4 now = texture2D\(tNow, vUv\);\s*if \(!fin\(now\)\) now = vec4\(1\.0\);/, 'a non-finite AO texel is no occlusion');
  assert.match(ema, /vec3 ao = k >= 1\.0 \|\| !fin\(historySample\) \? now\.rgb : mix\(hist, now\.rgb, k\);/, 'a reset frame seeds from now alone');
  assert.match(ema, /gl_FragColor = fin\(vec4\(ao, depth\)\) \? vec4\(ao, depth\) : vec4\(1, 1, 1, depth\);/);
  const mix = (x, y, a) => x * (1 - a) + y * a;
  for (const [name, s] of Object.entries(SEMANTICS)) {
    const resolve = (nowAo, historyAo, k) => {
      const now = finite(nowAo) ? nowAo : 1;
      const hist = s.max(s.min(historyAo, now + 0.1), now - 0.2); // the rectification clamps (NaN under propagate)
      const ao = k >= 1 || !finite(historyAo) ? now : mix(hist, now, k);
      return finite(ao) ? ao : 1;
    };
    assert.equal(resolve(0.6, NaN, 1), 0.6, `${name}: a seed frame over a NaN history is the current AO (mix(NaN, now, 1) was NaN)`);
    assert.equal(resolve(0.6, NaN, 0.1), 0.6, `${name}: a NaN history is never blended`);
    assert.equal(resolve(NaN, 0.5, 0.1), resolve(1, 0.5, 0.1), `${name}: a NaN input is no occlusion`);
    assert.ok(Math.abs(resolve(0.6, 0.5, 0.25) - mix(0.5, 0.6, 0.25)) < 1e-9, `${name}: finite frames blend as before`);
  }
}

{
  // the combat flash light
  const flash = effects.slice(effects.indexOf('  function flashLight('), effects.indexOf('  // --- tracer instanced mesh'));
  assert.match(flash, /if \(!\(Number\.isFinite\(pos\.x\) && Number\.isFinite\(pos\.y\) && Number\.isFinite\(pos\.z\)\)\) return(?: false)?;\s*state\.light\.position\.copy\(pos\);/,
    'a pulse at a non-finite place never moves the light');
  assert.match(flash, /const ground = groundY\(pos\.x, pos\.z\);\s*const h = Number\.isFinite\(ground\) \? Math\.max\(1, pos\.y - ground\) : 1;/,
    'a non-finite ground height never reaches the peak cap');
  assert.match(flash, /state\.peak = Number\.isFinite\(peak\) \? peak : 0;/);
  const apply = effects.slice(effects.indexOf('  function applyLight('), effects.indexOf('  function flashLight('));
  assert.match(apply, /state\.light\.intensity = Number\.isFinite\(v\) \? v : 0;/, 'the light intensity stays finite');
  assert.ok(Number.isNaN(Math.max(1, NaN)), 'the trap the guard closes: Math.max(1, NaN) is NaN');
  // (round 8 Y6, s4-05) the pulse's carry (the light's motion while it burns, applyLight) has one writer: flashLight, after
  // the guard above, and finite itself. carryLight, a second writer its callers ran even when the guard refused the pulse,
  // left another gun's burning pulse sliding along the new shooter's motion, or at a NaN place from a turning shooter's NaN
  // swing, every frame after and past a battle reset (effectAttachments.selftest drives both on the real runtime)
  const flashBody = flash.slice(0, flash.indexOf('\n  }\n'));
  const guardAt = flashBody.indexOf('if (!(Number.isFinite(pos.x)');
  for (const write of ['state.origin.copy(pos);', 'state.carry.set(', 'state.bornAt = ']) {
    assert.ok(guardAt > 0 && flashBody.indexOf(write) > guardAt, `flashLight writes ${write} only after the finite guard`);
  }
  assert.match(flashBody, /state\.carry\.set\(Number\.isFinite\(vel\[0\]\) \? vel\[0\] \* MUZZLE_LIGHT_CARRY : 0, Number\.isFinite\(vel\[1\]\) \? vel\[1\] \* MUZZLE_LIGHT_CARRY : 0,\s*Number\.isFinite\(vel\[2\]\) \? vel\[2\] \* MUZZLE_LIGHT_CARRY : 0\);/,
    'a non-finite velocity carries nothing');
  assert.doesNotMatch(effects, /carryLight\(/, 'no second writer of the carry');
  assert.equal((effects.match(/\bstate\.carry\.set\(/g) ?? []).length, 1, 'flashLight is the only pulse that sets a light state\'s carry');
  assert.match(effects, /for \(const st of lightStates\) \{ st\.bornAt = -1e9; st\.light\.intensity = 0; st\.carry\.set\(0, 0, 0\); \}/,
    'a battle reset ends every pulse and its carry');
  assert.match(apply, /if \(age < state\.dur && \(c\.x !== 0 \|\| c\.y !== 0 \|\| c\.z !== 0\)\) \{/, 'only a burning pulse moves its light');
}

console.log('nanGuards.selftest: the AO EMA (input, history, seed, output) and the flash light (its one pulse writer) carry finite values only');
