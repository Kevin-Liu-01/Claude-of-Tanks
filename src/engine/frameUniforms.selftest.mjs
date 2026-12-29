// frameUniforms.selftest: a value that holds still through a render call goes to each program once in that call, and every
// draw still finds in its program exactly what three's own loop would have left there. three's real uniform class runs on
// a recording GL: values that change between render calls, shadow passes, a render inside a draw hook, two cameras in one
// frame, a program linked mid-battle, a lost and restored context, a material with its own value under a shared name, a
// renderer without the wrap. A name written between draws put on the list is caught. The cascade splits, an array
// a material, go by their numbers. Then the install in createRenderer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { WebGLUniforms } from 'three/src/renderers/webgl/WebGLUniforms.js';
import { FRAME_UNIFORMS, installFrameUniforms, uploadFrameUniforms } from './frameUniforms.ts';

const threeUpload = WebGLUniforms.upload;
const FLOAT = 0x1406, VEC2 = 0x8b50, VEC3 = 0x8b51, VEC4 = 0x8b52, MAT4 = 0x8b5c;
const ACTIVE = [
  { name: 'opacity', type: FLOAT, size: 1 }, { name: 'uBurnO', type: VEC3, size: 1 },
  { name: 'directionalShadowMatrix[0]', type: MAT4, size: 2 }, { name: 'uCrHull[0]', type: VEC4, size: 3 },
  { name: 'pointLights[0].position', type: VEC3, size: 1 }, { name: 'pointLights[0].color', type: VEC3, size: 1 },
  { name: 'uVehGround', type: VEC4, size: 1 }, { name: 'CSM_cascades[0]', type: VEC2, size: 3 },
];

/** A GL that keeps what each location last took and counts the sends. */
function recordingGl() {
  const gl = { ACTIVE_UNIFORMS: 1, sends: 0, state: new Map(), at: new Map(),
    getProgramParameter: () => ACTIVE.length, getActiveUniform: (_p, i) => ACTIVE[i],
    getUniformLocation: (program, name) => `${program}:${name}` };
  const keep = (at, data) => { gl.sends++; gl.state.set(at, Array.from(data));
    const name = at.slice(at.indexOf(':') + 1); gl.at.set(name, (gl.at.get(name) ?? 0) + 1); };
  gl.uniform1f = (at, x) => keep(at, [x]);
  gl.uniform3f = (at, x, y, z) => keep(at, [x, y, z]);
  gl.uniform4f = (at, x, y, z, w) => keep(at, [x, y, z, w]);
  gl.uniform2fv = keep; gl.uniform3fv = keep; gl.uniform4fv = keep;
  gl.uniformMatrix4fv = (at, _t, data) => keep(at, data);
  return gl;
}

/** What a draw must find in its program: the material's values now, by location. */
function expected(program, u) {
  const flat = (list) => list.flatMap((x) => x.toArray());
  return { [`${program}:opacity`]: [u.opacity.value], [`${program}:uBurnO`]: u.uBurnO.value.toArray(),
    [`${program}:directionalShadowMatrix[0]`]: flat(u.directionalShadowMatrix.value), [`${program}:uCrHull[0]`]: flat(u.uCrHull.value),
    [`${program}:pointLights[0].position`]: u.pointLights.value[0].position.toArray(),
    [`${program}:pointLights[0].color`]: u.pointLights.value[0].color.toArray(),
    [`${program}:uVehGround`]: u.uVehGround.value.toArray(), [`${program}:CSM_cascades[0]`]: flat(u.CSM_cascades.value) };
}

let programs = 0;
/** The part of WebGLRenderer the module meets: info, properties, renderBufferDirect (three's upload by its class static). */
function fakeRenderer({ wrapped = true } = {}) {
  const renderer = { info: { render: { frame: 0 } }, wrong: 0, draws: 0, gl: recordingGl() };
  const link = () => { const uniforms = new WebGLUniforms(renderer.gl, ++programs); return { id: programs, getUniforms: () => uniforms }; };
  const fresh = () => { const map = new WeakMap(); return { get: (m) => { if (!map.has(m)) map.set(m, {}); return map.get(m); } }; };
  renderer.properties = fresh();
  renderer.shared = new Map();
  renderer.renderBufferDirect = function (_camera, _scene, _geometry, material) {
    const held = this.properties.get(material);
    if (!held.currentProgram) {
      if (!this.shared.has(material.key)) this.shared.set(material.key, link());
      held.currentProgram = this.shared.get(material.key);
    }
    const program = held.currentProgram;
    WebGLUniforms.upload(this.gl, WebGLUniforms.seqWithValue(program.getUniforms().seq, material.uniforms), material.uniforms, null);
    this.draws++;
    for (const [at, value] of Object.entries(expected(program.id, material.uniforms))) {
      const got = this.gl.state.get(at);
      if (!got || got.length !== value.length || value.some((x, i) => Math.fround(x) !== Math.fround(got[i]))) this.wrong++;
    }
  };
  renderer.lose = () => { // three's restore: new info, properties and programs
    renderer.info = { render: { frame: 0 } }; renderer.properties = fresh(); renderer.shared = new Map(); renderer.gl.state.clear();
  };
  if (wrapped) installFrameUniforms(renderer);
  return renderer;
}

let seed = 292;
const rand = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
const vec4 = () => new THREE.Vector4(rand(), rand(), rand(), rand());
const vec3 = () => new THREE.Vector3(rand(), rand(), rand());
const moveMatrix = (m) => m.makeTranslation(rand(), rand(), rand());

/** Scene-wide values, tanks with their own burn and dents, and materials over a few programs, as the game shares them. */
function world(tanks = 4) {
  const lights = { directionalShadowMatrix: { value: [new THREE.Matrix4(), new THREE.Matrix4()] },
    pointLights: { value: [{ position: vec3(), color: vec3() }] }, uVehGround: { value: vec4() } };
  const materials = [], own = [], breaks = [0, 30, 89, 320];
  const splits = () => [0, 1, 2].map((i) => new THREE.Vector2(breaks[i], breaks[i + 1]));
  for (let t = 0; t < tanks; t++) {
    const tank = { uBurnO: { value: vec3() }, uCrHull: { value: [vec4(), vec4(), vec4()] } };
    own.push(tank);
    for (let k = 0; k < 6; k++) materials.push({ key: k % 3, tank: t, uniforms: { ...lights, ...tank, opacity: { value: rand() }, CSM_cascades: { value: splits() } } });
  }
  const step = () => { // the game's writes, between render calls, in place
    lights.directionalShadowMatrix.value.forEach(moveMatrix);
    lights.pointLights.value[0].position.copy(vec3());
    for (const tank of own) { tank.uBurnO.value.copy(vec3()); tank.uCrHull.value[1].copy(vec4()); }
  };
  const split = (at) => { breaks[1] = at; for (const m of materials) m.uniforms.CSM_cascades.value.forEach((v, i) => v.set(breaks[i], breaks[i + 1])); };
  return { lights, materials, own, step, split };
}
const scene = { name: 'scene' }, depthScene = { name: 'other' }, eye = { name: 'eye' }, sight = { name: 'sight' }, sun = { name: 'sun' };
const render = (r, list, camera, inScene = scene, hook = null) => {
  r.info.render.frame++;
  list.forEach((m, i) => { hook?.(m, i); r.renderBufferDirect(camera, inScene, null, m, null, null); });
};

const caseOf = (run, options) => {
  WebGLUniforms.upload = threeUpload;
  const r = fakeRenderer(options);
  run(r, world());
  assert.ok(r.draws > 0);
  return r;
};

// values that change between render calls: right at every draw, and far fewer sends than three's
const frames = (r, w) => { for (let f = 0; f < 6; f++) { w.step(); render(r, w.materials, eye); } };
seed = 292; const plain = caseOf(frames, { wrapped: false });
assert.equal(plain.wrong, 0, "the model agrees with three's own loop");
seed = 292; const kept = caseOf(frames);
assert.equal(WebGLUniforms.upload, uploadFrameUniforms, 'the first draw puts the rule in place, from the drawn program');
assert.equal(kept.wrong, 0, 'values written between render calls reach every draw');
// 6 render calls, 24 materials over 3 programs, 4 tanks
const sent = (r, name) => r.gl.at.get(name);
assert.deepEqual([sent(plain, 'directionalShadowMatrix[0]'), sent(kept, 'directionalShadowMatrix[0]')], [6 * 24, 6 * 3 + 1],
  'a scene-wide array: once a program a render call, not once a material (one more: the first draw of all is three\'s own)');
assert.deepEqual([sent(plain, 'uCrHull[0]'), sent(kept, 'uCrHull[0]')], [6 * 24, 6 * 3 * 4 + 1], "a tank's array: once a program a tank");
assert.deepEqual([sent(plain, 'CSM_cascades[0]'), sent(kept, 'CSM_cascades[0]')], [6 * 24, 3 + 1], "the splits: once a program while they stand still");
assert.equal(sent(kept, 'opacity'), sent(plain, 'opacity'), 'the rest as three sends it');

const cases = {
  'shadow passes before the colour draws': (r, w) => {
    for (let f = 0; f < 4; f++) {
      w.step(); r.info.render.frame++;
      for (const m of w.materials) r.renderBufferDirect(sun, null, null, m, null, null);
      w.lights.directionalShadowMatrix.value.forEach(moveMatrix); // three writes them in the shadow pass
      for (const m of w.materials) r.renderBufferDirect(eye, scene, null, m, null, null);
    }
  },
  'a render inside a draw hook': (r, w) => {
    for (let f = 0; f < 4; f++) {
      w.step();
      render(r, w.materials, eye, scene, (_m, i) => {
        if (i !== 7) return;
        const before = w.lights.directionalShadowMatrix.value.map((m) => m.clone());
        w.lights.directionalShadowMatrix.value.forEach(moveMatrix);
        render(r, w.materials.slice(0, 9), sight, depthScene);
        w.lights.directionalShadowMatrix.value.forEach((m, k) => m.copy(before[k])); // the outer call's values come back
      });
    }
  },
  'the same camera and scene rendered inside a draw hook': (r, w) => {
    render(r, w.materials, eye, scene, (_m, i) => { if (i === 5) { w.step(); render(r, w.materials.slice(0, 9), eye); } });
  },
  'two cameras in one frame': (r, w) => {
    for (let f = 0; f < 4; f++) { w.step(); render(r, w.materials, eye); w.lights.pointLights.value[0].position.copy(vec3()); render(r, w.materials, sight); }
  },
  'a program linked mid-battle': (r, w) => {
    render(r, w.materials, eye);
    w.materials.forEach((m, i) => { if (i % 5 === 0) { m.key = 50; r.properties.get(m).currentProgram = undefined; } });
    for (let f = 0; f < 3; f++) { w.step(); render(r, w.materials, eye); }
  },
  'a program linked in the middle of a render call': (r, w) => {
    render(r, w.materials, eye, scene, (m, i) => { if (i === 11) { m.key = 60; r.properties.get(m).currentProgram = undefined; } });
  },
  'a lost and restored context': (r, w) => {
    render(r, w.materials, eye);
    r.lose(); // the new frame count meets the old one: same frame, camera and scene
    render(r, w.materials, eye);
    w.step(); render(r, w.materials, eye);
  },
  'a context lost before the first draw': (r, w) => { r.lose(); render(r, w.materials, eye); },
  'a material with its own value under a shared name': (r, w) => {
    w.materials[3].uniforms = { ...w.materials[3].uniforms, directionalShadowMatrix: { value: [moveMatrix(new THREE.Matrix4()), new THREE.Matrix4()] } };
    w.materials[8].uniforms = { ...w.materials[8].uniforms, uBurnO: { value: vec3() } };
    for (let f = 0; f < 3; f++) { w.step(); render(r, w.materials, eye); }
  },
  'a value object replaced between draws': (r, w) => {
    render(r, w.materials, eye, scene, (_m, i) => { if (i % 4 === 0) w.own[1].uCrHull.value = [vec4(), vec4(), vec4()]; });
  },
  'cascade splits that move, and one material with its own': (r, w) => {
    w.materials[5].uniforms.CSM_cascades = { value: [new THREE.Vector2(0, 9), new THREE.Vector2(9, 99), new THREE.Vector2(99, 700)] };
    for (let f = 0; f < 4; f++) { w.step(); render(r, w.materials, eye); if (f === 1) w.split(44); }
  },
  'cascade splits written in place between draws': (r, w) => {
    render(r, w.materials, eye, scene, (m, i) => { if (i % 3 === 0) m.uniforms.CSM_cascades.value[0].y = i; });
  },
  'an unlisted value written before each draw': (r, w) => {
    render(r, w.materials, eye, scene, () => w.lights.uVehGround.value.copy(vec4()));
  },
};
for (const [name, run] of Object.entries(cases)) assert.equal(caseOf(run).wrong, 0, name);

// needsUpdate === false is three's "leave it": not sent, and not taken for sent
{
  const r = caseOf((r, w) => {
    const m = { key: 0, uniforms: { ...w.materials[0].uniforms } };
    render(r, [m], eye);
    m.uniforms.uBurnO = { value: vec3(), needsUpdate: false };
    render(r, [m], eye);
    assert.equal(r.wrong, 1, 'three leaves the old value');
    m.uniforms.uBurnO.needsUpdate = true;
    r.renderBufferDirect(eye, scene, null, m, null, null); // the same render call
  });
  assert.equal(r.wrong, 1, 'and it is sent once three asks for it');
}

// a renderer without the wrap, under the replaced class: three's behaviour
{
  const r = fakeRenderer({ wrapped: false }), w = world();
  WebGLUniforms.upload = uploadFrameUniforms;
  render(r, w.materials, eye, scene, () => { w.step(); });
  assert.equal(r.wrong, 0, 'an unwrapped renderer sends everything');
}

// broken on purpose: a per-draw value on the list, and a listed value written between two draws, are both caught
{
  const run = cases['an unlisted value written before each draw'];
  FRAME_UNIFORMS.add('uVehGround');
  try { assert.ok(caseOf(run).wrong > 0, 'a per-draw value on the list shows as a wrong draw'); } finally { FRAME_UNIFORMS.delete('uVehGround'); }
  assert.ok(caseOf((r, w) => render(r, w.materials, eye, scene, () => w.step())).wrong > 0, 'listed values written between draws show');
  // the same object with new numbers, once, in the middle of one render call: the rule goes by the object, so the list must not hold such a name
  assert.ok(caseOf((r, w) => render(r, w.materials, eye, scene, (_m, i) => { if (i === 4) w.own[0].uBurnO.value.x += 1; })).wrong > 0,
    'one in-place write in a render call shows');
}
// what the game writes per draw, or rebuilds at each read, stays off the list; so does every texture
for (const name of ['uVehGround', 'uVehUp', 'uFarParts', 'uApZones', 'directionalShadowMap', 'pointShadowMap', 'spotShadowMap', 'envMap']) {
  assert.ok(!FRAME_UNIFORMS.has(name), `${name} is not a frame uniform`);
}
WebGLUniforms.upload = threeUpload;

// createRenderer installs it, after the draw router and the opaque order
assert.match(readFileSync(new URL('./renderer.ts', import.meta.url), 'utf8'),
  /installOpaqueProgramOrder\(renderer\);\s*\n(?:\s*\/\/[^\n]*\n)*\s*installFrameUniforms\(renderer\);/, 'createRenderer installs the rule');

console.log(`frameUniforms.selftest: ${Object.keys(cases).length + 1} cases right at every draw, ${kept.gl.sends} sends against three's ${plain.gl.sends}; a per-draw value on the list, writes between draws and one in-place write are caught; the cascade splits go by their numbers; installed by createRenderer PASS`);
