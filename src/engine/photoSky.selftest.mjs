// photoSky.selftest — the photographed sky (288; photoSky.ts), pinned without a GPU:
// - where a photo stands: its own sun at the map's sun, its horizon and zenith kept, and no fold on the way up, for every
//   photo a map shows at every hour (the shipped GLSL, run by the subset evaluator);
// - what the horizon's melt, the clear-blue mask and the night's level make of a texel;
// - its loading: one job a photo, never a rejection, a bounded wait, the clear sky until it lands and after a failure,
//   the last one asked shown, a lost context asked again, and the photo off the dome while the environment bakes;
// - the clouds' shade on the ground: published where the sky casts one, dropped where it casts none, moving with the wind.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PHOTO_SKIES, photoSkyFor } from './photoSkyCatalog.ts';
import { PHOTO_SKY_GAIN, PHOTO_SKY_GLSL, PHOTO_SKY_WAIT_MS, PhotoSky, createPhotoSkyUniforms } from './photoSky.ts';
import { createCloudShadeUniforms } from './cloudShadeMap.ts';
import { battleTimePreset } from './battleAtmosphereRuntime.ts';
import { BATTLE_TIMES } from './battleWeatherPolicy.ts';
import { DEFAULT_SKY_PRESET } from './sky.ts';
import { closingBrace, parseGlsl, runGlslFunction } from '../world/glslSubset.test-support.mjs';
import { getMapConfig } from '../world/maps/index.ts';
import { MAP_IDS } from '../world/maps/mapIds.ts';
import { mapAuthoredSky } from '../world/mapAuthoredSky.ts';

const DEG = Math.PI / 180;
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
const body = (signature) => {
  const at = PHOTO_SKY_GLSL.indexOf(signature);
  assert.ok(at >= 0, `the chunk has ${signature}`);
  const open = PHOTO_SKY_GLSL.indexOf('{', at);
  return parseGlsl(PHOTO_SKY_GLSL.slice(open + 1, closingBrace(PHOTO_SKY_GLSL, open)));
};
const trig = { asin: Math.asin, acos: Math.acos, atan: (y, x) => Math.atan2(y, x) };
const uvOf = body('vec2 photoUv( vec3 d, vec3 sun ) {');
const photoUv = (d, sun, uPhotoSky) => runGlslFunction(uvOf, { d, sun, uPhotoSky }, trig, new Set());
const direction = (elDeg, azDeg) => [Math.sin(azDeg * DEG) * Math.cos(elDeg * DEG), Math.sin(elDeg * DEG), Math.cos(azDeg * DEG) * Math.cos(elDeg * DEG)];

// ---- a renderer that draws nothing, the page's fetch and decoder, and a sky over them
const pages = { fetched: [], hold: null, fail: false };
globalThis.fetch = async (url) => {
  pages.fetched.push(url);
  if (pages.hold) await pages.hold;
  if (pages.fail) return { ok: false, status: 503 };
  return { ok: true, blob: async () => ({ url }) };
};
let bitmaps = 0;
globalThis.createImageBitmap = async (blob) => {
  bitmaps++;
  const half = blob.url.includes('/half/');
  return { width: half ? 4096 : 8192, height: half ? 1024 : 2048, close() { bitmaps--; } };
};
const warnings = [];
console.warn = (...args) => warnings.push(args.join(' '));
function rig({ half = false, sunEl = 40, maxTextureSize = 16384 } = {}) {
  const draws = [];
  let bound = null;
  const renderer = {
    info: {}, capabilities: { maxTextureSize }, autoClear: true, toneMapping: THREE.AgXToneMapping, xr: { enabled: false },
    getRenderTarget: () => bound, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    setRenderTarget: (t) => { bound = t; }, render: (mesh) => { draws.push({ pass: mesh.material.name, into: bound?.texture.name }); },
  };
  const scene = new THREE.Scene();
  scene.userData.cloudShadeUniforms = createCloudShadeUniforms();
  const sunDir = new THREE.Vector3(...direction(sunEl, 115));
  let landed = 0;
  const sky = new PhotoSky(renderer, scene, sunDir, () => half, () => { landed++; });
  const wanting = (id, extra = {}) => ({ id, windDeg: 0, windMs: 6, night: 0, baseM: 1200, shade: 1, ...extra });
  return { renderer, scene, sunDir, sky, draws, wanting, get landed() { return landed; }, on: () => sky.uniforms.uPhotoSky.value.w };
}
const turns = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise((resolve) => setImmediate(resolve)); };

// ---- 1. where a photo stands, for every photo a map shows at every hour
let stands = 0, steepest = 0;
for (const id of MAP_IDS) {
  const authored = { ...DEFAULT_SKY_PRESET, ...mapAuthoredSky(getMapConfig(id)) };
  for (const time of BATTLE_TIMES) {
    const preset = battleTimePreset(authored, time === 'day' ? null : time), photo = photoSkyFor(preset);
    if (!photo) continue;
    const r = rig({ sunEl: preset.sunElevationDeg });
    await r.sky.load(photo);
    r.sky.show(r.wanting(photo));
    const place = r.sky.uniforms.uPhotoSky.value.toArray(), spec = PHOTO_SKIES[photo], at = `${id} at ${time} (${photo})`;
    const sun = r.sunDir.toArray();
    const [u, v] = photoUv(sun, sun, place);
    near(u, spec.sunAz / 360, 1e-6, `${at}: the photo's sun at the map's azimuth`);
    near(v * 90, spec.sunEl, 0.05, `${at}: and at its height`);
    // the horizon and the zenith stay where they are, away from the sun and under it; the way up never folds back
    for (const away of [0, 20, 60, 180]) {
      const [, foot] = photoUv(direction(0, 115 + away), sun, place);
      near(foot, 0, 1e-6, `${at}: the horizon ${away} degrees from the sun`);
      let last = 0;
      for (let el = 1; el <= 90; el++) {
        const [, up] = photoUv(direction(el, 115 + away), sun, place);
        assert.ok(up >= last - 1e-9, `${at}: ${el} degrees up, ${away} from the sun: the photo folds back (${last} to ${up})`);
        steepest = Math.max(steepest, (up - last) * 90);
        last = up;
      }
    }
    // the photo turns once round, the other way to the game's azimuth
    const [u90] = photoUv(direction(0, 115 + 90), sun, place);
    near(((u - u90) % 1 + 1) % 1, 0.25, 1e-6, `${at}: a quarter turn of the game is a quarter of the photo`);
    stands++;
  }
}
assert.ok(stands >= 90, `the maps' photos stood (${stands})`);

// ---- 2. the melt, the mask, the night
{
  const melt = body('float photoMelt( float y ) {'), clear = body('float photoClearOf( vec3 photo ) {'), lit = body('vec3 photoLit( vec3 photo, float level, float night, float clear ) {');
  const uniforms = Object.fromEntries(Object.entries(createPhotoSkyUniforms()).filter(([, u]) => u.value?.toArray).map(([k, u]) => [k, u.value.toArray()]));
  const run = (chunk, vars) => runGlslFunction(chunk, { ...uniforms, ...vars }, trig, new Set());
  assert.ok(run(melt, { y: 0 }) > 0.85 && run(melt, { y: 0 }) < 1, 'the horizon is the haze, nearly whole');
  assert.ok(run(melt, { y: Math.sin(20 * DEG) }) < 0.01, 'and none of it 20 degrees up');
  assert.equal(run(clear, { photo: [0.2, 0.4, 0.8] }), 1, 'a deep blue is clear');
  assert.equal(run(clear, { photo: [0.9, 0.95, 1.0] }), 0, 'a white cloud is not');
  assert.equal(run(clear, { photo: [0.4, 0.41, 0.43] }), 0, 'nor a grey one');
  const day = run(lit, { photo: [1, 1, 1], level: 0.5, night: 0, clear: 0 });
  for (const c of day) near(c, 0.5 * PHOTO_SKY_GAIN, 1e-9, 'by day the photo at the atmosphere\'s level');
  const night = run(lit, { photo: [1, 0.8, 0.6], level: 0.5, night: 1, clear: 0 });
  assert.ok(night[2] > night[0], 'by night a warm cloud goes cold');
}

// ---- 3. the loading
{
  const r = rig();
  // ahead of its preset: loaded, not shown; the preset shows it at once
  await r.sky.load('sunflowers');
  assert.deepEqual(pages.fetched.splice(0).slice(-1), ['/textures/sky/sunflowers.webp']);
  assert.deepEqual(r.draws.map((d) => d.pass), ['photo-sky-split', 'photo-sky-split', 'photo-sky-low'], 'the luma, the chroma and the small copy');
  assert.deepEqual([r.on(), r.sky.current, r.landed], [0, null, 0]);
  r.sky.show(r.wanting('sunflowers'));
  assert.deepEqual([r.on(), r.sky.current, r.sky.settled], [1, 'sunflowers', true], 'shown with its preset');
  await r.sky.load('sunflowers');
  assert.equal(pages.fetched.length, 0, 'a shown photo is not asked again');
  // the environment bakes a sky with no photo on it, and the photo returns even when the bake throws
  assert.equal(r.sky.without(() => r.on()), 0);
  assert.throws(() => r.sky.without(() => { throw new Error('bake'); }), /bake/);
  assert.equal(r.on(), 1, 'the photo is back');
  // a preset ahead of its photo: the clear sky until it lands, then the photo, and the rig hears of it
  let open; pages.hold = new Promise((resolve) => { open = resolve; });
  r.sky.show(r.wanting('snow_field'));
  assert.deepEqual([r.on(), r.sky.current, r.sky.settled], [0, null, false], 'the clear sky meanwhile');
  const both = Promise.all([r.sky.ready(), r.sky.load('snow_field')]);
  await turns();
  open(); await both; pages.hold = null;
  assert.equal(pages.fetched.splice(0).length, 1, 'two askers, one download');
  assert.deepEqual([r.on(), r.sky.current, r.landed], [1, 'snow_field', 1]);
  // the last one asked shows, whichever lands first
  const slow = []; pages.hold = new Promise((resolve) => { slow.push(resolve); });
  r.sky.show(r.wanting('clarens_midday')); const first = r.sky.ready();
  r.sky.show(r.wanting('kloppenheim_06')); const second = r.sky.ready();
  await turns(); slow[0](); await Promise.all([first, second]); await turns(); pages.hold = null;
  assert.equal(r.sky.current, 'kloppenheim_06', 'the preset\'s own photo');
  // a failure: no rejection, the clear sky, settled, and the next preset's ask tries again
  pages.fail = true;
  r.sky.show(r.wanting('waterkloof_farm'));
  await r.sky.ready();
  assert.deepEqual([r.on(), r.sky.settled], [0, true], 'a photo that fails leaves the clear sky');
  assert.equal(warnings.filter((w) => w.includes('HTTP 503')).length, 1, 'said once');
  pages.fail = false;
  await r.sky.load('waterkloof_farm');
  assert.equal(r.sky.current, 'waterkloof_farm', 'asked again, shown');
  // no photo: a space map's sky
  r.sky.show(r.wanting(null));
  assert.deepEqual([r.on(), r.sky.current, r.sky.settled], [0, null, true]);
  await r.sky.load(null);
  assert.equal(bitmaps, 0, 'every decoded image is closed');
}
{
  // a wait that ends: a covered entry never hangs on a transfer
  const r = rig();
  let open; pages.hold = new Promise((resolve) => { open = resolve; });
  await r.sky.load('sunflowers', 5);
  assert.equal(r.sky.current, null, 'the wait ended with the transfer still out');
  assert.ok(PHOTO_SKY_WAIT_MS >= 8000 && PHOTO_SKY_WAIT_MS <= 15000, 'the shipped wait');
  open(); pages.hold = null; await turns();
}
{
  // the half copies: a low tier's, and a GPU that cannot hold 8192
  pages.fetched.length = 0;
  await rig({ half: true }).sky.load('sunflowers');
  await rig({ maxTextureSize: 4096 }).sky.load('sunflowers');
  assert.deepEqual(pages.fetched.splice(0), ['/textures/sky/half/sunflowers.webp', '/textures/sky/half/sunflowers.webp']);
}
{
  // a restored context lost the photo: the clear sky at once, the photo asked again
  const r = rig();
  await r.sky.load('sunflowers'); r.sky.show(r.wanting('sunflowers'));
  pages.fetched.length = 0;
  r.renderer.info = {};
  r.sky.beforeSceneRender(0.016);
  assert.equal(r.on(), 0, 'nothing of the lost context is drawn');
  await new Promise((resolve) => { setTimeout(resolve, 600); }); await turns();
  assert.deepEqual([pages.fetched.length, r.sky.current], [1, 'sunflowers'], 'and it comes back');
}

// ---- 4. the clouds' shade on the ground, and the drift's clock
{
  const r = rig(), shared = r.scene.userData.cloudShadeUniforms;
  await r.sky.load('sunflowers'); r.sky.show(r.wanting('sunflowers', { windDeg: 90, windMs: 6 }));
  r.draws.length = 0;
  for (let i = 0; i < 8; i++) r.sky.beforeSceneRender(1 / 60);
  assert.equal(r.draws.filter((d) => d.pass === 'photo-sky-shade').length, 2, 'the shade map every fourth frame');
  assert.deepEqual([shared.uCotCloudShade.value.w, shared.uCotCloudSun.value.w], [1, 1200], 'published at the cloud base');
  assert.ok(r.sky.cloudShade === shared, 'and the far ranges read the same map');
  const flow = r.sky.uniforms.uPhotoFlow.value, before = flow.z;
  assert.ok(Math.abs(flow.x) < 1e-9 && flow.y > 0, 'the drift along the wind (90 degrees: +Z)');
  r.sky.beforeSceneRender(0.2);
  assert.ok(flow.z > before, 'and moving');
  r.sky.beforeSceneRender(0);
  const held = flow.z; r.sky.beforeSceneRender(0);
  assert.equal(flow.z, held, 'a paused frame holds it');
  r.sky.setTime(30); r.sky.beforeSceneRender(0); const at30 = flow.z;
  r.sky.beforeSceneRender(5); r.sky.setTime(30); r.sky.beforeSceneRender(0);
  assert.equal(flow.z, at30, 'a film\'s instant is its timeline\'s');
  r.sky.show(r.wanting('sunflowers', { shade: 0 }));
  r.sky.beforeSceneRender(1 / 60);
  assert.equal(shared.uCotCloudShade.value.w, 0, 'a night or a closed deck casts none');
  assert.equal(r.sky.cloudShade, null);
}

console.log(`photoSky.selftest: ${stands} skies stand with their suns on the map's (at most ${steepest.toFixed(2)} photo degrees a degree up, no fold); the melt, the mask and the moonlight; one download a photo, never a rejection; the shade and the drift PASS`);
