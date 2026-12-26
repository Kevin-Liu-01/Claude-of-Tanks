// The far earth's cloud shade is the aerial pass's (the mountains lane, 2026-10-05; horizonPanorama.ts AERIAL_CLOUD_SHADE_GLSL).
// Titan Gorge's far earth took patches up to a third darker under its dense overcast, whose clouds cast no shadows of their
// own: post.ts multiplies every geometry pixel by its world-anchored cloud shade after the haze, so the far earth divides
// its screen horizon by the same factor first. post.ts keeps the noise and the shade inline, so the shell carries a copy;
// this receipt runs both through one GLSL-subset evaluator on positions across the noise lattice and four shade depths, and
// fails the build on any difference. (288: the copy of the marched layer's composite went with the layer; the far earth's
// horizon is the published sky lookup, which carries the photographed sky: photoSky.selftest.mjs.)
//   node src/world/horizonPanoramaClouds.selftest.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createHorizonPanorama } from './horizonPanorama.ts';
import { closingBrace, parseGlsl, runGlsl, runGlslFunction } from './glslSubset.test-support.mjs';

/** The body of the function opened by `signature` in `text` (braces matched past comments). */
function functionBody(text, signature, label) {
  const at = text.indexOf(signature);
  assert.ok(at >= 0 && text.indexOf(signature, at + 1) < 0, `${label}: one ${signature}`);
  const open = text.indexOf('{', at + signature.length - 1);
  const close = closingBrace(text, open);
  assert.ok(close > open, `${label}: ${signature} closes`);
  return text.slice(open + 1, close);
}

const post = readFileSync(new URL('../engine/post.ts', import.meta.url), 'utf8');
const handle = createHorizonPanorama({ ringEdge: (() => {
  const n = 431, rows = 3, positions = new Float32Array(n * rows * 3), heights = new Float32Array(n * rows);
  for (let row = 0; row < rows; row++) for (let c = 0; c < n; c++) {
    const a = (c / n) * Math.PI * 2, r = 1000 + row * 160, i = row * n + c;
    positions[i * 3] = Math.cos(a) * r; positions[i * 3 + 2] = Math.sin(a) * r;
    heights[i] = positions[i * 3 + 1] = 40 + row * 10;
  }
  return { columns: n, positions, heights };
})(), sun: [0.3, 0.6, 0.2], gains: { ambient: 0.8, sunGain: 1.4 }, fogDensity: 0.0003 });
const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader };
handle.mesh.material.onBeforeCompile(shader);
const frag = shader.fragmentShader;

let shadeRuns = 0, shaded = 0;
{
  const hazeAt = post.indexOf('texel.rgb = texel.rgb * trans + hazeCol * ( 1.0 - trans );');
  const blockAt = post.indexOf('        if ( uCloudShade > 0.003 ) {', hazeAt);
  // (2026-10-05: 4000 → 4500 chars for the middle distances' knob call, post.ts hazeMiddle)
  assert.ok(hazeAt > 0 && blockAt > hazeAt && blockAt - hazeAt < 4500, 'post.ts shades geometry by its cloud shade after the haze');
  const postBlock = parseGlsl(post.slice(blockAt, closingBrace(post, post.indexOf('{', blockAt)) + 1));
  const postHash = parseGlsl(functionBody(post, '    float vhash( vec2 p ) {', 'post.ts'));
  const postNoise = parseGlsl(functionBody(post, '    float vnoise( vec2 p ) {', 'post.ts'));
  const shellHash = parseGlsl(functionBody(frag, 'float vhash( vec2 p ) {', 'the shell'));
  const shellNoise = parseGlsl(functionBody(frag, 'float vnoise( vec2 p ) {', 'the shell'));
  const shellShade = parseGlsl(functionBody(frag, 'float panoCloudShade( vec2 cp ) {', 'the shell'));
  const taken = { post: new Set(), shell: new Set() };
  const noiseOf = (hash, noise, set) => {
    const vhash = (p) => runGlslFunction(hash, { p }, {}, set);
    return { vnoise: (p) => runGlslFunction(noise, { p }, { vhash }, set) };
  };
  for (const uCloudShade of [0, 0.002, 0.22, 0.3]) {
    for (let x = -2700; x <= 2700; x += 337) for (let z = -2650; z <= 2650; z += 419) {
      const texel = runGlsl(postBlock, { uCloudShade, uCamPos: [x, 300, z], ray: [0, 0, 0], rayT: 0, texel: [1, 1, 1, 1] }, noiseOf(postHash, postNoise, taken.post), taken.post).texel;
      const shell = runGlslFunction(shellShade, { cp: [x, z], uCloudShade }, noiseOf(shellHash, shellNoise, taken.shell), taken.shell);
      assert.ok(texel[0] === texel[1] && texel[1] === texel[2], 'post.ts shades the three channels alike');
      assert.equal(shell, texel[0], `shade ${uCloudShade} at (${x}, ${z}): the shell's shade is the aerial pass's (${shell} vs ${texel[0]})`);
      if (shell < 0.99) shaded++;
      shadeRuns++;
    }
  }
  assert.ok(taken.post.has('0:true') && taken.post.has('0:false') && taken.shell.has('0:true') && taken.shell.has('0:false'), 'the shade ran on and off');
  assert.ok(shaded > shadeRuns / 10, `the noise shaded some of the positions (${shaded} of ${shadeRuns})`);
  // (2026-10-05, the skies lane: both fade by the light model's overcast — none under a closed deck)
  assert.ok(post.includes('aerial.uniforms.uCloudShade.value = (scene.userData.cloudShadeAmp ?? CLOUD_SHADE_DEFAULT)\n      * (1 - Math.min(1, Math.max(0, (scene.userData.lightModel as { overcast?: number } | undefined)?.overcast ?? 0)));')
    && post.includes('const CLOUD_SHADE_DEFAULT = 0.22;')
    && readFileSync(new URL('./horizonPanorama.ts', import.meta.url), 'utf8').includes("const deck = Math.min(1, Math.max(0, (scene.userData.lightModel as { overcast?: number } | undefined)?.overcast ?? 0));\n    air.uCloudShade.value = (typeof shade === 'number' && Number.isFinite(shade) ? shade : 0.22) * (1 - deck);"),
    'the shell reads the shade the aerial pass reads (the published depth, else its 0.22, faded alike by the overcast)');
  assert.ok(frag.includes('screen /= max(panoCloudShade(vPanoWorld.xz), 0.05);')
    && frag.indexOf('screen /= max(panoCloudShade(vPanoWorld.xz), 0.05);') < frag.indexOf('inScatter = max((screen - aerialT * (1.0 - Tp)) / max(Tp, vec3(0.05)), vec3(0.0));'),
    'the far earth takes the shade out of its screen horizon, at its own place, before the aerial pass\'s compensation');
}
console.log(`horizonPanoramaClouds.selftest: the far earth takes the aerial pass's cloud shade out of its horizon with the pass's own noise and shade (${shadeRuns} positions, ${shaded} shaded) PASS`);
