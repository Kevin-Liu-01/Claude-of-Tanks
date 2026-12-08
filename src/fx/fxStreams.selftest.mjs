// fxStreams.selftest.mjs — (fx-seed-281) every game-layer effect draws from its own stream (fxStreams.ts), on the real
// headless runtime, read from the volume media it lays (the instance records the GPU draws):
// [1] a blast's draws are identical however many other effects drew before it: planted track dust, exhaust, a thruster's
//     jet and another kind's burst ahead of it leave its smoke unchanged to the bit; the control: one more burst of its
//     own entry ahead of it (its key's ordinal) changes it, so the reading sees a stream that moves.
// [2] two films of one take at different frame steps (1/60 s and 1/24 s, the hulls' dust every frame between) lay
//     identical blast media: the muzzle blast, the shell burst and its column's ticks match in every drawn field but the
//     birth stamp (each event fires on its frame), which stays within one frame step.
// [3] a media model replays an effect's draw from its key alone: blastRecipes' recipes on fxMediaRng(seed,
//     fxEffectKey(id, entry, 0)) lay exactly the bodies the runtime drew for the Studio effect `id`.
// [4] the census: every runtime method is classified once (FX_STREAM_ENTRIES), and a run through every effect entry,
//     the per-frame entries and the bus's events draws nothing with no scope open (strays 0).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { createFx } from './effects.ts';
import { FX_AMBIENT_STREAMS, FX_STREAM_ENTRIES, fxEffectKey, fxMediaRng, streamRng, streamSeed, FX_PART_SALT, fxStreamSeed } from './fxStreams.ts';
import { columnPuff, dustSurge, killFireball, muzzleBlast } from './blastRecipes.ts';
import { classifyTerrain } from './surfaceLooks.ts';
import { makeVolumePuff } from './volumeMedia.ts';
import { cookOffChargeKg } from '../sim/munitionBlast.ts';

const { createCanvas } = createRequire(import.meta.url)('@napi-rs/canvas');
globalThis.document ??= { createElement: () => createCanvas(1, 1) };
globalThis.window ??= {}; // composeExplosionMoment reads window.__FX_SKIP_DESTRUCTION

const SEED = 4242;
const ATTRS = ['aPB', 'aVL', 'aDY', 'aSZ', 'aCA', 'aCB', 'aFB', 'aHT'];
const heightField = { getHeightAt: () => 0, getNormalAt: () => new THREE.Vector3(0, 1, 0) };
const M = new THREE.Vector3(0, 2.2, 0); // the muzzle
const MDIR = new THREE.Vector3(0, 0, 1);
const P = new THREE.Vector3(30, 0, 40); // the shell burst
const FAR = new THREE.Vector3(900, 0, -900); // the planted consumers, far off every blast

function runtime(seed = SEED) {
  const scene = new THREE.Scene();
  // inside 90 m of the burst (no distance boost), past 14 m of the muzzle (its full near attenuation)
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.5, 5000);
  camera.position.set(15, 8, -40); camera.lookAt(15, 2, 20); camera.updateMatrixWorld(true);
  const fx = createFx({ scene, camera, renderer: null, anisotropy: 1, setupShadowMaterial: () => {}, releaseShadowMaterial: () => {} },
    heightField, { seed });
  scene.add(fx.group);
  fx.resetSeed(seed);
  return { fx, camera, step: (dt) => fx.update(dt, [], camera, () => null) };
}

/** The volume media bodies drawn now within `r` m (XZ) of `at`: 32 floats each (volumeMedia's record), sorted. */
function bodies(fx, at, r = 60) {
  const mesh = fx.group.getObjectByName('fx-volume-media')?.children?.[0];
  assert.ok(mesh, 'the headless runtime builds the volume media');
  const geo = mesh.geometry, n = geo.instanceCount, out = [];
  for (let i = 0; i < n; i++) {
    const rec = [];
    for (const name of ATTRS) { const a = geo.getAttribute(name).array; rec.push(a[i * 4], a[i * 4 + 1], a[i * 4 + 2], a[i * 4 + 3]); }
    if (Math.hypot(rec[0] - at.x, rec[2] - at.z) <= r) out.push(rec);
  }
  return out.sort((a, b) => { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k]; return 0; });
}
const withoutBirth = (list) => list.map((rec) => rec.filter((_, k) => k !== 3))
  .sort((a, b) => { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k]; return 0; });

const shellBurst = (fx) => fx.destruction(P.clone(), null, 'shot', null, { shellBurst: true });
const plant = (fx) => {
  for (let i = 0; i < 40; i++) fx.dust(FAR.clone().setX(900 + i), new THREE.Vector3(1, 0, 0), 1);
  for (let i = 0; i < 12; i++) fx.exhaust(FAR.clone().setY(1.2), 1, true);
  fx.thrusterJet(FAR.clone().setY(3), new THREE.Vector3(0, -1, 0), 1, new THREE.Vector3());
  fx.muzzleFlash(FAR.clone().setY(2), MDIR.clone(), 105);
};

// ---- [1] a blast's draws do not depend on what drew before it ------------------------------------------------------
{
  const clean = runtime();
  shellBurst(clean.fx);
  clean.step(1 / 60);
  const a = bodies(clean.fx, P);
  assert.ok(a.length > 8, `the shell burst lays its media (${a.length} bodies)`);

  const planted = runtime();
  plant(planted.fx);
  shellBurst(planted.fx);
  planted.step(1 / 60);
  assert.ok(bodies(planted.fx, FAR, 80).length > 0, 'the plant drew: its own dust and smoke lie far off');
  assert.deepEqual(bodies(planted.fx, P), a, '[1] dust, exhaust, a jet and a muzzle blast drawn first leave the burst identical');

  const shifted = runtime();
  shellBurst(shifted.fx); // destruction#0, out of the reading
  shifted.fx.resetAll();
  shellBurst(shifted.fx); // destruction#1
  shifted.step(1 / 60);
  assert.notDeepEqual(bodies(shifted.fx, P), a, '[1] control: the burst\'s own stream moved (its ordinal), and the reading changes');

  const reseeded = runtime(SEED + 1);
  shellBurst(reseeded.fx);
  reseeded.step(1 / 60);
  assert.notDeepEqual(bodies(reseeded.fx, P), a, '[1] control: another scene seed draws another burst');
}

// ---- [2] two films of one take at different frame steps lay the same blast media ---------------------------------
function film(dt, untilS = 1.2) {
  const r = runtime();
  const events = [
    { t: 0.1, run: () => r.fx.keyed('fx1', () => r.fx.muzzleFlash(M.clone(), MDIR.clone(), 120)) },
    { t: 0.5, run: () => r.fx.keyed('fx2', () => shellBurst(r.fx)) },
  ];
  const frames = Math.round(untilS / dt);
  for (let f = 0; f <= frames; f++) {
    for (const e of events) if (!e.done && f * dt >= e.t - 1e-9) { e.run(); e.done = true; }
    // the hulls drive on every frame, far off: their dust draws once per frame, so a film at 1/24 s draws far less
    r.fx.dust(FAR.clone().setZ(-900 + f * 0.3), new THREE.Vector3(0, 0, 1), 1);
    if (f < frames) r.step(dt);
  }
  return { muzzle: bodies(r.fx, M, 20), burst: bodies(r.fx, P, 20) };
}
{
  const a = film(1 / 60), b = film(1 / 24);
  assert.ok(a.muzzle.length > 0 && a.burst.length > 8, '[2] both blasts are live at the reading');
  assert.deepEqual(withoutBirth(b.muzzle), withoutBirth(a.muzzle), '[2] the muzzle blast: the same bodies at 1/60 s and 1/24 s');
  assert.deepEqual(withoutBirth(b.burst), withoutBirth(a.burst), '[2] the burst and its column ticks: the same bodies at 1/60 s and 1/24 s');
}

// ---- [3] a media model replays an effect's draw from its key -------------------------------------------------------
function replayContext(key) {
  const laid = [];
  const noop = () => {};
  return {
    laid,
    C: {
      rand: fxMediaRng(SEED, key), groundY: () => 0, tier: 1, distBoost: () => 1,
      media: (p) => laid.push({ ...p }),
      chunk: noop, flash: noop, fire: noop, sparks: noop, jet: noop, shockRing: noop, lightPulse: noop, glow: noop,
      m: makeVolumePuff(), k: {}, lp: { pos: [0, 0, 0], vel: [0, 0, 0], col0: [0, 0, 0], col1: [0, 0, 0] },
      ls: { pos: [0, 0, 0], vel: [0, 0, 0], col: [0, 0, 0] }, lj: { pos: [0, 0, 0], axis: [0, 0, 0], col: [0, 0, 0] },
    },
  };
}
/** what of a puff the record holds as given (volumeMedia emit): position, velocity, life, motion, size, colour, fade */
const FIELDS = [[0, 'x'], [1, 'y'], [2, 'z'], [4, 'vx'], [5, 'vy'], [6, 'vz'], [7, 'life'], [8, 'drag'], [9, 'rise'], [10, 'windK'],
  [11, 'grav'], [12, 'size0'], [13, 'size1'], [14, 'growExp'], [15, 'rot'], [16, 'r0'], [17, 'g0'], [18, 'b0'], [19, 'density'],
  [20, 'r1'], [21, 'g1'], [22, 'b1'], [23, 'fadeIn'], [28, 'heat'], [29, 'cool'], [31, 'spin']];
const asDrawn = (list) => list.map((p) => FIELDS.map(([, f]) => Math.fround(p[f])))
  .sort((a, b) => { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k]; return 0; });
const drawnFields = (list) => list.map((rec) => FIELDS.map(([k]) => rec[k]))
  .sort((a, b) => { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k]; return 0; });
/** the replay's bodies alive at `t` s after the spawn (volumeMedia: born and not yet past its life) */
const aliveAt = (laid, t) => laid.filter((p) => p.life > 0 && t - p.birthOffset >= 0 && t - p.birthOffset <= p.life);
{
  const r = runtime();
  r.fx.keyed('fx1', () => r.fx.muzzleFlash(M.clone(), MDIR.clone(), 120));
  r.fx.keyed('fx2', () => shellBurst(r.fx));
  const t0 = 1 / 60;
  r.step(t0);

  const muzzle = replayContext(fxEffectKey('fx1', 'muzzleFlash', 0));
  muzzleBlast(muzzle.C, { x: M.x, y: M.y, z: M.z, dx: MDIR.x, dy: MDIR.y, dz: MDIR.z, caliberMm: 120,
    surface: classifyTerrain(heightField, M.x, M.z), birthOffset: 0, nearAtt: 1, carry: [0, 0, 0] });
  assert.ok(aliveAt(muzzle.laid, t0).length > 4, '[3] the muzzle blast lays media at once');
  assert.deepEqual(drawnFields(bodies(r.fx, M, 20)), asDrawn(aliveAt(muzzle.laid, t0)),
    '[3] the muzzle blast, replayed from fx1\'s key, is the one drawn');

  // effects.ts spawnDestruction's media for a shell burst (cause 'shot', shellBurst): its fireball, its ground skirt,
  // the column's first three bodies, in that order on its media stream (the column's ticks are its own fork)
  const burst = replayContext(fxEffectKey('fx2', 'destruction', 0));
  const C = burst.C;
  killFireball(C, P.x, 1.2, P.z, 'burst', 0);
  dustSurge(C, P.x, 0, P.z, 0.65 * Math.cbrt(cookOffChargeKg(55)), classifyTerrain(heightField, P.x, P.z), 0);
  for (let i = 0; i < 3; i++) columnPuff(C, P.x, 0, P.z, 1, 1.3, 0.7 + i * 0.45 + C.rand() * 0.3);
  assert.ok(aliveAt(burst.laid, t0).length > 0, '[3] the shell burst lays media at once');
  assert.deepEqual(drawnFields(bodies(r.fx, P, 20)), asDrawn(aliveAt(burst.laid, t0)),
    '[3] the shell burst at once, replayed from fx2\'s key, is the one drawn');
  // at 2 s every replayed body still alive (the column's first three among them) is drawn, beside the column's ticks
  const t1 = 2;
  for (let f = 1; f < Math.round(t1 * 60); f++) r.step(1 / 60);
  const drawn = new Set(drawnFields(bodies(r.fx, P, 20)).map((rec) => rec.join()));
  const later = asDrawn(aliveAt(burst.laid, t1));
  assert.ok(later.length >= 3, '[3] the column\'s first bodies are alive at 2 s');
  assert.ok(later.every((rec) => drawn.has(rec.join())), '[3] every replayed body alive at 2 s is drawn');
}
{
  // a Studio `fire` effect: its gun's round raises the muzzle blast through the bus's shell:fired (studio.ts fireActorGun)
  const r = runtime();
  const handlers = new Map();
  r.fx.bindBus({ on(n, f) { (handlers.get(n) ?? handlers.set(n, []).get(n)).push(f); return () => {}; }, off() {} });
  r.fx.keyed('fx3', () => { for (const f of handlers.get('shell:fired') ?? []) f({ shellId: -101, shooterId: 'none', isPlayer: false,
    shellType: 'APFSDS', shellName: '120 mm APFSDS', caliberMm: 120, muzzlePos: [M.x, M.y, M.z], dir: [MDIR.x, MDIR.y, MDIR.z] }); });
  const t0 = 1 / 60;
  r.step(t0);
  const fired = replayContext(fxEffectKey('fx3', 'shell:fired', 0));
  muzzleBlast(fired.C, { x: M.x, y: M.y, z: M.z, dx: MDIR.x, dy: MDIR.y, dz: MDIR.z, caliberMm: 120,
    surface: classifyTerrain(heightField, M.x, M.z), birthOffset: 0, nearAtt: 1, carry: [0, 0, 0] });
  assert.ok(aliveAt(fired.laid, t0).length > 0, '[3] the fired round\'s muzzle blast lays media at once');
  assert.deepEqual(drawnFields(bodies(r.fx, M, 20)), asDrawn(aliveAt(fired.laid, t0)),
    '[3] a Studio fire effect\'s muzzle blast, replayed from fx3:shell:fired, is the one drawn');
}

// ---- [4] the census --------------------------------------------------------------------------------------------------
{
  const r = runtime();
  const listed = [...FX_STREAM_ENTRIES.effects, ...Object.keys(FX_STREAM_ENTRIES.ambient), ...FX_STREAM_ENTRIES.quiet];
  assert.equal(new Set(listed).size, listed.length, '[4] no method is listed twice');
  assert.deepEqual([...Object.keys(r.fx)].sort(), [...listed].sort(), '[4] every runtime method is classified, and only those');
  assert.ok(Object.values(FX_STREAM_ENTRIES.ambient).every((s) => FX_AMBIENT_STREAMS.includes(s)), '[4] each ambient entry names its stream');
  const handlers = new Map();
  const bus = { on(n, f) { (handlers.get(n) ?? handlers.set(n, []).get(n)).push(f); return () => {}; }, off() {},
    emit(n, p) { for (const f of handlers.get(n) ?? []) f(p); } };
  r.fx.bindBus(bus);
  plant(r.fx);
  r.fx.impact('pen', new THREE.Vector3(5, 1, 5), new THREE.Vector3(0, 1, 0), 120);
  r.fx.vehicleCollision(new THREE.Vector3(6, 1, 5), new THREE.Vector3(1, 0, 0), 8);
  r.fx.loosePropHit(new THREE.Vector3(7, 0, 5), new THREE.Vector3(1, 0, 0));
  r.fx.propCrush(new THREE.Vector3(8, 0, 5), new THREE.Vector3(1, 0, 0));
  r.fx.propBreak('vehicleburn', new THREE.Vector3(9, 0, 5), new THREE.Vector3(1, 0, 0), 1.5);
  r.fx.airframeBurst(new THREE.Vector3(10, 30, 5), new THREE.Vector3(0, 1, 0), 120);
  r.fx.destruction(new THREE.Vector3(-20, 0, 10), null, 'ammorack', 't9');
  r.fx.composeFiringMoment({ muzzlePos: M.clone(), dir: MDIR.clone(), caliberMm: 120, tracerType: 'AP', ageS: 0.05 });
  r.fx.composeExplosionMoment({ pos: new THREE.Vector3(-30, 0, 10), ageS: 0.6 });
  bus.emit('shell:fired', { shellId: 'g1', shooterId: 'a', pos: [0, 2, 0], muzzlePos: [0, 2, 0], dir: [0, 0, 1], shellType: 'HE',
    caliberMm: 125, munition: 'he', chargeKg: 3.4 });
  bus.emit('shell:hit', { shellId: 'g1', attackerId: 'a', targetId: 't1', kind: 'he_pen', damage: 200, pos: [0, 1.5, 40],
    normal: [0, 0, -1], caliberMm: 125, shellType: 'HE', destroyed: false });
  bus.emit('shell:expired', { shellId: 'g2', pos: [12, 0, 60], hitTerrain: true, munition: 'he', chargeKg: 3.4, caliberMm: 125, shellType: 'HE' });
  bus.emit('tank:fire', { id: 't1', burning: true });
  for (let i = 0; i < 240; i++) r.step(1 / 60); // timers, columns, the pending hull burst, smoulder
  const debug = r.fx.getStreamDebug();
  assert.equal(debug.depth, 0, '[4] every scope closed');
  assert.equal(debug.strays, 0, '[4] no draw outside a stream scope (a new entry must open one: FX_STREAM_ENTRIES)');
  assert.ok(debug.ordinals.destruction >= 1 && debug.ordinals['shell:expired'] >= 1, '[4] battle effects are keyed by their entry\'s ordinal');
}

// ---- the streams themselves ------------------------------------------------------------------------------------------
{
  // the media stream a model builds is the runtime's mulberry32 on the effect's media seed
  const a = fxMediaRng(SEED, 'fx1:muzzleFlash'), b = streamRng(streamSeed(SEED, 'fx1:muzzleFlash', FX_PART_SALT[1]));
  for (let i = 0; i < 8; i++) assert.equal(a(), b());
  assert.notEqual(fxStreamSeed(SEED, 'fx1:muzzleFlash', 0), fxStreamSeed(SEED, 'fx1:muzzleFlash', 1), 'sprites and media are apart');
  assert.equal(fxEffectKey('fx3', 'destruction', 0), 'fx3:destruction');
  assert.equal(fxEffectKey('fx3', 'destruction', 2), 'fx3:destruction#2');
  assert.equal(fxEffectKey(null, 'shell:fired', 7), 'shell:fired#7');
}

console.log('fxStreams.selftest: each effect draws its own stream: planted draws leave a burst unchanged, 1/60 and 1/24 s films '
  + 'lay the same blast media, fxMediaRng replays a Studio effect\'s draw, no stray draws');
