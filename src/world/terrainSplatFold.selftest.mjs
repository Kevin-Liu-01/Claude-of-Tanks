// terrainSplatFold.ts (2026-10-12, the perf stream; ground-290): the terrain program's map-constant uniforms fold into
// GLSL constants of exactly their values, every float and vector uniform is listed as constant or live, nothing in the
// game writes a constant one after the compile, and the program key follows the folded values. The material's own wiring
// is checked on a compiled material in roadSurfaceShader.selftest.mjs.
import assert from 'node:assert/strict';
import { readFileSync, globSync } from 'node:fs';
import * as THREE from 'three';
import { terrainSourceText } from './terrainSourceText.mjs';
import { SPLAT_FOLD_UNIFORMS, SPLAT_LIVE_UNIFORMS, foldSplatUniforms, glslFloat, splatFoldEnabled, splatFoldLiteral, splatFoldNames, splatFoldSignature } from './terrainSplatFold.ts';
import { perMapSplatProgram } from './terrainSplatProgram.ts';

const terrain = terrainSourceText();
const landUse = readFileSync(new URL('./landUse.ts', import.meta.url), 'utf8');
const fragStart = terrain.indexOf('const SPLAT_COMMON_FRAG = /* glsl */`');
const fragEnd = terrain.indexOf('\n`;', fragStart);
assert.ok(fragStart > 0 && fragEnd > fragStart, 'terrain.ts carries SPLAT_COMMON_FRAG');
const luStart = landUse.indexOf('export const LAND_USE_GLSL = /* glsl */`');
const luEnd = landUse.indexOf('\n`;', luStart);
const source = terrain.slice(fragStart, fragEnd).replace('${LAND_USE_GLSL}', landUse.slice(luStart, luEnd));

// 1. Every listed uniform is declared once in the program as a float or a vector (the list cannot name a sampler, an
//    array or a uniform the shader no longer has).
const declared = new Map();
for (const m of source.matchAll(/\buniform (float|vec2|vec3|vec4|sampler2D|int) ([^;]+);/g)) {
  for (const raw of m[2].split(',')) declared.set(raw.trim().replace(/\[.*$/, ''), raw.includes('[') ? `${m[1]}[]` : m[1]);
}
for (const name of SPLAT_FOLD_UNIFORMS) {
  assert.ok(/^(float|vec[234])$/.test(declared.get(name) ?? ''), `${name} is a float or vector uniform of the splat program (${declared.get(name)})`);
}
// and every other float or vector uniform is on the live list with its writer: a new uniform joins one of the two
for (const [name, type] of declared) {
  if (!/^(float|vec[234])$/.test(type)) continue;
  assert.notEqual(SPLAT_FOLD_UNIFORMS.includes(name), name in SPLAT_LIVE_UNIFORMS,
    `${name} is either a map constant (SPLAT_FOLD_UNIFORMS) or live (SPLAT_LIVE_UNIFORMS), never both or neither`);
}
for (const name of Object.keys(SPLAT_LIVE_UNIFORMS)) assert.ok(declared.has(name), `${name} is a uniform of the program`);
// a term the terrain build sets after the material exists folds only on a map whose splat never sets it
assert.deepEqual(splatFoldNames({}).slice(SPLAT_FOLD_UNIFORMS.length), ['uFormation', 'uFormationLow', 'uFormationUp', 'uRingCap']);
assert.deepEqual(splatFoldNames({ formation: { atFrac: 0.4 }, ringCaprockM: 0 }), [...SPLAT_FOLD_UNIFORMS]);

// 2. Only the material's own assignments set the folded uniforms: no other game source touches a uniform of that name
//    (`.name`, `['name']`), and terrain.ts never writes one's value.
const writers = globSync('src/**/*.ts', { cwd: new URL('../../', import.meta.url) })
  .filter((file) => !/world[\\/]terrain(SplatFold)?\.ts$/.test(file))
  .map((file) => [file, readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')]);
for (const name of SPLAT_FOLD_UNIFORMS) {
  assert.doesNotMatch(terrain, new RegExp(`\\.${name}\\.value\\b`), `terrain.ts never writes ${name} after its compile`);
  for (const [file, text] of writers) {
    if (!text.includes(name)) continue;
    assert.doesNotMatch(text, new RegExp(`(\\.|\\?\\.|\\[['"])${name}\\b`), `${file} touches the splat's folded uniform ${name}`);
  }
}

// 3. The literals round-trip to the float32 a uniform upload of the same double carries.
for (const v of [0, -0, 1, -1, 0.1, 1 / 3, 2.6, 1e-7, 123456.789, 1e9, 0.000123, Math.PI, -0.0625]) {
  const text = glslFloat(v);
  assert.match(text, /^-?(\d+\.\d*|\d+(\.\d*)?e[+-]?\d+)$/, `${v} prints as a GLSL float literal (${text})`);
  assert.ok(Object.is(Math.fround(Number(text)), Math.fround(v)), `${text} is ${v} as a float32`);
}
assert.throws(() => glslFloat(NaN));
assert.deepEqual(splatFoldLiteral(new THREE.Vector4(0, 1, 2.5, -0.25)), ['vec4', 'vec4(0.0, 1.0, 2.5, -0.25)']);
assert.deepEqual(splatFoldLiteral(new THREE.Vector3(1.16, 1.08, 0.76)), ['vec3', 'vec3(1.16, 1.08, 0.76)']);
assert.deepEqual(splatFoldLiteral(new THREE.Vector2(0.4, 0.78)), ['vec2', 'vec2(0.4, 0.78)']);
assert.deepEqual(splatFoldLiteral(new THREE.Color(0.5, 0.25, 1)), ['vec3', 'vec3(0.5, 0.25, 1.0)']);
assert.equal(splatFoldLiteral(new THREE.Texture()), null, 'a sampler never folds');
assert.equal(splatFoldLiteral([1, 2]), null, 'an array never folds');

// 4. The fold rewrites exactly the listed declarations, keeps the rest of a shared declaration and leaves the code alone.
const uniforms = {};
for (const name of SPLAT_FOLD_UNIFORMS) {
  const type = declared.get(name);
  uniforms[name] = { value: type === 'float' ? 0.5 : type === 'vec2' ? new THREE.Vector2(1, 2) : type === 'vec3' ? new THREE.Vector3(1, 2, 3) : new THREE.Vector4(1, 2, 3, 4) };
}
uniforms.uRoadTex = { value: 0.25 };
uniforms.uGroundTime = { value: 3 }; // live: must stay a uniform
const { source: folded, folded: names } = foldSplatUniforms(source, uniforms);
assert.deepEqual([...names].sort(), [...SPLAT_FOLD_UNIFORMS].sort(), 'every listed uniform folds');
assert.match(folded, /^const float uRoadTex = 0\.25;$/m);
assert.match(folded, /^uniform float uGroundTime;/m, 'a live uniform stays');
assert.match(folded, /^uniform float uTownWear|const float uTownWear = 0\.5;/m);
assert.doesNotMatch(folded, new RegExp(`^\\s*uniform (float|vec[234]) [^;]*\\b(${SPLAT_FOLD_UNIFORMS.join('|')})\\b`, 'm'),
  'no folded name is still declared a uniform');
const strip = (text) => text.replace(/^[ \t]*(uniform|const) [^;]+;[^\n]*$/gm, '').replace(/^\s*$/gm, '');
assert.equal(strip(folded), strip(source), 'the program\'s code is untouched: only declarations change');
const partial = foldSplatUniforms('uniform float uMicroAmp, uStrata, uRoadTex;\nuniform float uGroundTime;', { uStrata: { value: 0 }, uRoadTex: { value: 1 } });
assert.equal(partial.source, 'uniform float uMicroAmp;\nconst float uStrata = 0.0;\nconst float uRoadTex = 1.0;\nuniform float uGroundTime;');

// 5. The key follows the values: two maps with different terms never share a folded program; equal values share it.
const a = splatFoldSignature({ uSea: { value: 0 }, uStrata: { value: 0.5 } });
const b = splatFoldSignature({ uSea: { value: 1 }, uStrata: { value: 0.5 } });
const c = splatFoldSignature({ uStrata: { value: 0.5 }, uSea: { value: 0 } });
assert.notEqual(a, b);
assert.equal(a, c);

// 6. The lab switch.
globalThis.__COT_SPLAT_FOLD = false;
assert.equal(splatFoldEnabled(), false, 'a lab tool can keep the uniforms live');
delete globalThis.__COT_SPLAT_FOLD;
assert.equal(splatFoldEnabled(), true);

// 7. The wiring: the key reads the values without compiling and leaves the material's own handles alone; a compile
//    assigns, writes, folds and prunes; with the switch off it is the written source under the plain key.
const wired = (sea) => {
  const mat = new THREE.MeshStandardMaterial();
  mat.userData.splatUniforms = 'mine';
  const program = perMapSplatProgram(mat, { formation: {} }, (shader) => {
    mat.userData.splatUniforms = shader.uniforms; mat.userData.sunDirUniform = {};
    shader.uniforms.uSea = { value: sea }; shader.uniforms.uGroundTime = { value: 7 };
  });
  assert.deepEqual(mat.userData, { splatUniforms: 'mine' });
  const shader = { uniforms: {}, fragmentShader: '' };
  program.compiled((s) => { s.fragmentShader = 'uniform float uSea, uGroundTime;\nvoid main() {\n  if (uSea > 0.5) { discard; }\n}'; })(shader);
  assert.equal(mat.userData.splatUniforms, shader.uniforms);
  return { key: program.key(), source: shader.fragmentShader };
};
const land = wired(0), sea = wired(1);
assert.equal(land.key, wired(0).key);
assert.notEqual(land.key, sea.key);
assert.ok(land.source.includes('const float uSea = 0.0;') && land.source.includes('uniform float uGroundTime;') && !land.source.includes('discard'));
assert.ok(sea.source.includes('discard'));
globalThis.__COT_SPLAT_FOLD = false;
assert.deepEqual([wired(0).key, wired(0).source.includes('const')], ['', false]);
delete globalThis.__COT_SPLAT_FOLD;

console.log(`terrainSplatFold.selftest: ${SPLAT_FOLD_UNIFORMS.length} map-constant uniforms fold to exact constants; code untouched; key follows values`);
