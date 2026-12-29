import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript-compiler-api';
import * as THREE from 'three';
import { mulberry32 } from './particles.ts';
import { waterContactMaskAt } from '../world/waterContactMask.ts';
import { createTrailCadence, TRAIL_CONTINUITY, TRAIL_MAX_BIRTHS, trailSpacing } from './trailCadence.ts';

const source = readFileSync(new URL('./effects.ts', import.meta.url), 'utf8');
const tree = ts.createSourceFile('effects.ts', source, ts.ScriptTarget.Latest, true);
function named(name) {
  let found;
  const visit = node => {
    if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.name?.getText(tree) === name) {
      assert.equal(found, undefined, `unique ${name}`); found = node;
    }
    ts.forEachChild(node, visit);
  };
  visit(tree); assert.ok(found, `actual production ${name}`);
  return found;
}
function body(name) { return named(name).body.getText(tree); }
function functions(names) { return names.map(name => named(name).getText(tree)).join('\n'); }
function compile(code, bindings) {
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(bindings), js)(...Object.values(bindings));
}

// The predecessor dispatch (before dust-sheets-283): one body set per call, behind dust()'s coin toss. It is this
// receipt's control: the continuity law below rejects it.
const oldDust = `{
  if (intensity <= 0.02) return;
  const waterMask = heightField?.getWaterMaskAt?.(pos.x, pos.z) ?? 0;
  if (waterMask > 0.02) { emitWetTrackDust(pos, dir, intensity, waterMask); return; }
  if (intensity > 0.08 && !frozen) stampTrackPrint(pos, dir);
  const groundType = heightField?.getGroundType?.(pos.x, pos.z) ?? 'medium';
  const surfaceMultiplier = drySurfaceMultiplier(groundType);
  if (rng() > intensity * 0.85 * surfaceMultiplier) return;
  const gy = groundY(pos.x, pos.z);
  updateDustCameraCaps(pos);
  updateDryDustColors(groundType);
  const sizeVariation = 0.6 + rng() * 0.8;
  const alphaVariation = 0.55 + rng() * 0.65;
  emitTrackKick(pos, dir, intensity, groundType, gy);
  emitDryTrackWake(pos, dir, intensity, groundType, gy, surfaceMultiplier, sizeVariation, alphaVariation);
  if (groundType !== 'hard' && intensity > 0.28) emitUpperTrackWake(pos, dir, intensity, gy);
}`;

// the trail kinds and the dust flipbook's drawn core, as production declares them
const [, TRAIL_DUST, TRAIL_POWDER] = source.match(/const TRAIL_DUST = (\d+), TRAIL_POWDER = (\d+);/).map(Number);
const DUST_SPRITE_CORE = Number(source.match(/const DUST_SPRITE_CORE = ([0-9.]+);/)[1]);
const [, DUST_POOL_DRAG, TRAIL_FORMED] = source.match(/const DUST_POOL_DRAG = ([0-9.]+), TRAIL_FORMED = ([0-9.]+);/).map(Number);
// a trail puff is born formed: its set-back origin assumes the dust pool's own drag
assert.equal(Number(readFileSync(new URL('./particles.ts', import.meta.url), 'utf8')
  .match(/puffMaterial\(dustTex, 'smoke', ([0-9.]+),/)[1]), DUST_POOL_DRAG, 'bornFormed uses the dust pool drag');
/** Where a puff stands when it shows (its age at the trail's lay: TRAIL_FORMED of its life), particleDisplace's law. */
function shownAt(puff) {
  const lead = TRAIL_FORMED * puff.life, k = DUST_POOL_DRAG, s = (1 - Math.exp(-k * lead)) / k;
  return [puff.pos[0] + puff.vel[0] * s, puff.pos[1] + puff.vel[1] * s + 0.5 * puff.grav * lead * lead, puff.pos[2] + puff.vel[2] * s];
}
const recipes = functions(['col3', 'drySurfaceMultiplier', 'updateDustCameraCaps', 'updateDryDustColors',
  'emitTrackKick', 'emitDryTrackWake', 'emitUpperTrackWake', 'emitTrackPowder', 'dryBornSize', 'powderBornSize', 'bornFormed']);
function recipeFixture(surface, ground, method = body('dust'), freeze = false, water = 0, media = false) {
  const emitted = [], marks = [], owners = new Set(), skirts = [], births = [];
  const clock = { t: 0 };
  const trails = createTrailCadence(32);
  // the fixture's trails record every birth they hand out (kind, place), for the spacing law
  const fxTrails = {
    get births() { return trails.births; },
    step(kind, x, z, now, spacing, restS, cap) {
      const n = trails.step(kind, x, z, now, spacing, restS, cap);
      if (n > 0) births.push({ kind, places: Array.from({ length: n }, (_, i) => trails.births[i * 3 + 1]), at: emitted.length });
      return n;
    },
  };
  const context = {
    // destruction-fx: the media tier's track skirt (null blast: the battle's sprite path, as before)
    blast: media ? {} : null, mediaTrackSkirt: (p, d, intensity, g, s) => skirts.push({ intensity, ground: g, surface: s }),
    THREE, waterContactMaskAt, rng: mulberry32(7919), frozen: freeze, groundY: () => -3.25,
    // The current dust method requires contact with the actual water surface. The fixture's contact sits ON the
    // ground it declares (pos.y = groundY) with a zero sheet depth.
    heightField: { getGroundType: () => ground, getWaterMaskAt: () => water, getTrackSurfaceAt: () => surface,
      getWaterDepthAt: () => 0, getHeightAt: () => -3.25 },
    engineCtx: { camera: null }, _camV: new THREE.Vector3(), _c0: new THREE.Color(),
    COLUMN_WIND_X: .82, COLUMN_WIND_Z: .28,
    // (EF.12) no map ground set: the dry table's own colours
    mapTintHex: (hex) => hex,
    _puffO: { pos: [0, 0, 0], vel: [0, 0, 0], col0: [0, 0, 0], col1: [0, 0, 0] },
    _debO: { pos: [0, 0, 0], vel: [0, 0, 0], axis: [0, 0, 0] },
    particles: { getTime: () => clock.t,
      emit: (pool, options) => { owners.add(options); emitted.push({ pool, ...structuredClone(options) }); } },
    stampTrackPrint: (pos, dir, wet = false, type = 0) => marks.push({ wet, type }),
    emitWetTrackDust: () => marks.push('wet-route'),
    fxTrails, trailSpacing, TRAIL_MAX_BIRTHS, TRAIL_DUST, TRAIL_POWDER, DUST_SPRITE_CORE, _trailP: new THREE.Vector3(),
    DUST_POOL_DRAG, TRAIL_FORMED,
  };
  const api = compile(`let dustSizeCap=1, dustAlphaCap=1, dustColor0=0, dustColor1=0, dustAdmit=1, trailAgeS=0;
    ${recipes}
    function dust(pos,dir,intensity) ${method}
    return {dust, tail:()=>rng()};`, context);
  return { ...api, emitted, marks, owners, skirts, births, clock };
}
const pos = new THREE.Vector3(12, 4, -8), dir = new THREE.Vector3(.6, 0, .8);

/**
 * One track driven along +z at `speed` (m/s), its dust() called on the battle runtime's cadence (one call every
 * lerp(0.70, 0.45, intensity) m of travel), 60 frames/s. Returns the fixture after `metres`.
 */
function driveTrack(fixture, { speed, intensity, metres = 40 }) {
  const call = 0.70 + (0.45 - 0.70) * intensity;
  const p = new THREE.Vector3(4, -3.25, 0), forward = new THREE.Vector3(0, 0, 1);
  let acc = 0;
  while (p.z < metres) {
    fixture.clock.t += 1 / 60; p.z += speed / 60;
    acc = Math.min(call * 2, acc + speed / 60);
    if (acc < call) continue;
    acc -= call;
    const at = fixture.emitted.length;
    fixture.dust(p, forward, intensity);
    (fixture.calls ??= []).push({ z: p.z, at });
  }
  return fixture;
}

/**
 * dust-sheets-283 (the owner, 2026-12-08: "a bunch of individual round clouds with gaps between when they spawn"): the
 * continuity law on the pooled track dust. Every body set is laid on its track's trail, the trail's births lie no
 * further apart than TRAIL_CONTINUITY of the drawn born diameter of every body laid there (DUST_SPRITE_CORE of its
 * size0), and no call is dropped (no coin toss): the births cover the whole drive.
 */
function verifyContinuity(method, surface, ground, intensity, label) {
  const fixture = driveTrack(recipeFixture(surface, ground, method), { speed: 18 * intensity, intensity });
  const dustPuffs = fixture.emitted.filter((e) => e.pool === 'dust');
  assert.ok(dustPuffs.length > 0, `${label}: dust laid`);
  // where each puff was laid: a step's bodies are laid in birth order, the same set at each birth (a dispatch with no
  // trail, the predecessor, lays its set at the call; a call that laid nothing is no place)
  const places = [];
  if (!fixture.births.length) {
    fixture.calls.forEach((c, k) => {
      const laid = fixture.emitted.slice(c.at, fixture.calls[k + 1]?.at ?? fixture.emitted.length).filter((e) => e.pool === 'dust');
      if (laid.length) places.push({ z: c.z, laid });
    });
  }
  fixture.births.forEach((step, k) => {
    const end = fixture.births[k + 1]?.at ?? fixture.emitted.length;
    // (a kick's debris chunk is the debris pool's, on its own draw: the dust bodies are the set)
    const laid = fixture.emitted.slice(step.at, end).filter((e) => e.pool === 'dust');
    const per = laid.length / step.places.length;
    assert.ok(Number.isInteger(per) && per > 0, `${label}: every birth lays its bodies`);
    step.places.forEach((z, i) => places.push({ z, laid: laid.slice(i * per, (i + 1) * per) }));
  });
  let worst = 0;
  for (let i = 1; i < places.length; i++) {
    const gap = places[i].z - places[i - 1].z;
    for (const puff of places[i - 1].laid) {
      const core = DUST_SPRITE_CORE * puff.size0;
      worst = Math.max(worst, gap / core);
      assert.ok(gap <= TRAIL_CONTINUITY * core + 1e-3, `${label}: birth ${i} lies ${gap.toFixed(4)} m on (core ${core.toFixed(4)} m, law ${(TRAIL_CONTINUITY * core).toFixed(4)})`);
    }
  }
  // no dropped call: the trail runs from the first call to within one spacing of the last
  const span = places.at(-1).z - places[0].z;
  assert.ok(span >= 40 - 6 - 1.5, `${label}: the trail covers the drive (${span.toFixed(1)} m)`);
  return worst;
}
for (const [surface, ground] of [[0, 'hard'], [0, 'medium'], [0, 'soft'], [2, 'medium'], [2, 'soft'], [3, 'medium']]) {
  for (const intensity of [0.1, 0.4, 0.8, 1]) {
    verifyContinuity(body('dust'), surface, ground, intensity, `surface ${surface} ${ground} at ${intensity}`);
  }
}
// the control: the predecessor's coin toss and its per-call bodies fail the law
assert.throws(() => verifyContinuity(oldDust, 0, 'medium', 0.4, 'predecessor'), assert.AssertionError,
  'the coin-tossed predecessor breaks the trail');

// the coin tosses' rates live on as alpha: a kick with every body (its old one-in-two rate its alpha), the dispatch's
// admission on every pooled body, and the paved street's grit share kept
{
  const lo = driveTrack(recipeFixture(0, 'medium'), { speed: 3.6, intensity: 0.2 });
  const kicks = lo.emitted.filter((e) => e.pool === 'dust' && e.grav === -1.2);
  const wakes = lo.emitted.filter((e) => e.pool === 'dust' && e.grav === -0.10);
  assert.equal(kicks.length, wakes.length, 'a kick with every wake body');
  const admit = Math.min(1, 0.2 * 0.85 * 1.9);
  for (const k of kicks) assert.ok(Math.abs(k.alpha - (0.28 + 0.28 * 0.2) * 0.45 * admit) < 1e-6, 'kick alpha = its rate x the admission');
  const hi = driveTrack(recipeFixture(0, 'medium'), { speed: 14.4, intensity: 0.8 });
  const hk = hi.emitted.filter((e) => e.pool === 'dust' && e.grav === -1.2);
  for (const k of hk) assert.ok(Math.abs(k.alpha - (0.28 + 0.28 * 0.8) * 0.45) < 1e-6, 'a full admission at speed');
}

function verifyPowder(method = body('dust')) {
  for (const surface of [2, 3]) {
    const fixture = recipeFixture(surface, 'medium', method);
    for (let i = 0; i < 96; i++) { fixture.clock.t += 1 / 30; fixture.dust(new THREE.Vector3(pos.x, pos.y, pos.z + i * 0.5), dir, 1); }
    assert.ok(fixture.emitted.length > 96, 'the contact powder is a trail, a puff every trail spacing');
    assert.ok(fixture.emitted.every((e) => e.pool === 'dust'), 'no extra pool emission');
    assert.equal(fixture.owners.size, 1, 'same shared scratch, no per-event options allocation');
    assert.ok(fixture.marks.every(mark => mark.type === surface && !mark.wet));
    for (const puff of fixture.emitted) {
      assert.ok(Math.abs(shownAt(puff)[1] - -3.13) < 1e-6, 'shows at the ground, not hull-center height');
      assert.ok(Math.abs(puff.birthOffset + TRAIL_FORMED * puff.life) < 0.2, 'born formed: aged past the pool\'s alpha-in');
      assert.ok(puff.life <= .74 && puff.size1 <= 1.26 && puff.alpha <= .22, 'low restrained contact puff');
      assert.ok(puff.size1 > puff.size0, 'a powder puff grows from its birth');
      assert.ok(puff.vel[1] <= 1.15 && puff.grav < 0);
      assert.deepEqual(puff.col0, new THREE.Color(surface === 3 ? 0xdde4e8 : 0xc7b38d).toArray(),
        'snow powder and sand grains retain distinct actual linear palettes');
    }
    const paused = recipeFixture(surface, 'medium', method, true); paused.dust(pos, dir, 1);
    assert.equal(paused.emitted.length + paused.marks.length, 0, 'paused contact cannot accumulate');
    // 2026-09-24 (round 61): the wet contact rides ON the water it reports — the current method keeps a track more
    // than 0.6 m above the water surface (a bridge deck) dry, and the shared `pos` stands 7 m over the fixture ground
    const wet = recipeFixture(surface, 'medium', method, false, .3); wet.dust(new THREE.Vector3(pos.x, -3.25, pos.z), dir, 1);
    assert.deepEqual(wet.marks, ['wet-route'], 'liquid routing has priority');
    assert.equal(wet.emitted.length, 0);
  }
}
verifyPowder();

// destruction-fx (wave 265's weathering critics): on the media tier a moving hull on sand trails its media skirt over
// the contact powder; wet ground and snow keep their spray and powder, and take no skirt.
// EF.01 (the owner, 2026-10-12: the dust "used to look more uniform ... continuous. like how it was before"): on dry
// earth the media tier draws the continuous wake, no skirt (deploy 208's skirt there, 07512bb07, had replaced it with
// separate clouds)
{
  for (const ground of ['hard', 'medium']) {
    const earth = driveTrack(recipeFixture(0, ground, body('dust'), false, 0, true), { speed: 12, intensity: 0.7 });
    assert.equal(earth.skirts.length, 0, `${ground} earth: no media skirt`);
    assert.ok(earth.emitted.length > 0, `${ground} earth on the media tier: the sprite wake`);
  }
  const sand = recipeFixture(2, 'medium', body('dust'), false, 0, true);
  for (let i = 0; i < 24; i++) { sand.clock.t += 1 / 30; sand.dust(new THREE.Vector3(pos.x, pos.y, pos.z + i * 0.5), dir, 1); }
  assert.ok(sand.skirts.length === 24 && sand.emitted.length > 0, 'sand: the skirt (every call) and the contact powder');
  for (const [surface, ground] of [[3, 'medium'], [0, 'soft']]) {
    const none = recipeFixture(surface, ground, body('dust'), false, 0, true);
    for (let i = 0; i < 24; i++) none.dust(pos, dir, 1);
    assert.equal(none.skirts.length, 0, `${surface === 3 ? 'snow' : 'wet ground'} takes no skirt`);
  }
  const paused = recipeFixture(0, 'medium', body('dust'), true, 0, true);
  paused.dust(pos, dir, 1);
  assert.equal(paused.skirts.length, 0, 'a paused contact raises no skirt');
}

// Actual ring writer uses the same four vertices/attribute and old water flag.
function verifyPrints() {
  const attr = size => new THREE.Float32BufferAttribute(new Float32Array(size), 1);
  let time = 7;
  const bindings = { MAX_PRINTS: 96, PRINT_DUR: 12, WATER_WAKE_DUR: 6.2,
    printCenters: new Float32Array(192).fill(1e9),
    printPos: attr(1152), printBirth: attr(384), printSurface: attr(384),
    groundY: (x, z) => x * .01 + z * .02, particles: { getTime: () => time },
    heightField: { getWaterDepthAt: () => .58 } };
  const stamp = compile(`let printCursor=0; ${functions(['stampTrackPrint'])} return stampTrackPrint;`, bindings);
  const arrays = [bindings.printPos.array, bindings.printBirth.array, bindings.printSurface.array];
  for (let i = 0; i < 120; i++) {
    const type = i % 4, origin = new THREE.Vector3(i * 3, 20, 4);
    stamp(origin, dir, type === 1, type === 1 ? 0 : type);
    const slot = i % 96;
    for (let k = 0; k < 4; k++) {
      assert.equal(bindings.printSurface.array[slot * 4 + k], type);
      assert.equal(bindings.printBirth.array[slot * 4 + k], 7);
      const at = slot * 12 + k * 3, x = arrays[0][at], z = arrays[0][at + 2];
      assert.ok(Math.abs(arrays[0][at + 1] - bindings.groundY(x, z) - (type === 1 ? .645 : .035)) < 1e-5);
    }
  }
  [bindings.printPos, bindings.printBirth, bindings.printSurface].forEach((attr, i) => {
    assert.equal(attr.array, arrays[i], 'ring never replaces its retained buffers');
  });
  const repeat = new THREE.Vector3(700, 0, 0);
  stamp(repeat, dir, false, 3);
  const dryVersion = bindings.printBirth.version;
  time = 12; stamp(repeat, dir, false, 3);
  assert.equal(bindings.printBirth.version, dryVersion, 'snow retains the full 12-second dry-print duration');
  time = 19.1; stamp(repeat, dir, false, 3);
  assert.equal(bindings.printBirth.version, dryVersion + 1, 'expired dry contact can be stamped again');
  repeat.x += 3; stamp(repeat, dir, true);
  const wetVersion = bindings.printBirth.version;
  time = 24.7; stamp(repeat, dir, true);
  assert.equal(bindings.printBirth.version, wetVersion);
  time = 26; stamp(repeat, dir, true);
  assert.equal(bindings.printBirth.version, wetVersion + 1, 'water alone expires at 6.2 seconds');
  bindings.heightField.getWaterSurfaceHeightAt = (x, z) => bindings.groundY(x, z) + .23;
  repeat.x = 710; stamp(repeat, dir, true);
  const visibleSlot = bindings.printCenters.findIndex((x, i) => i % 2 === 0 && x === 710) / 2;
  assert.ok(visibleSlot >= 0);
  for (let k = 0; k < 4; k++) {
    const at = visibleSlot * 12 + k * 3, x = arrays[0][at], z = arrays[0][at + 2];
    assert.ok(Math.abs(arrays[0][at + 1] - bindings.groundY(x, z) - .295) < 1e-5,
      'wet corners use the rendered surface even when authored depth differs');
  }
  const reset = body('resetAll');
  for (const statement of ['printBirth.array.fill(-1e9);', 'printSurface.array.fill(0);',
    'printCenters.fill(1e9);', 'printCursor = 0;']) assert.ok(reset.includes(statement));
}
verifyPrints();
const waterAssignment = source.match(/vWater = ([^;]+);/)[1];
const waterFlag = new Function('aSurface', `return ${waterAssignment};`);
assert.deepEqual([0, 1, 2, 3].map(waterFlag), [0, 1, 0, 0], 'powder never inherits water duration/strength');
assert.throws(() => assert.deepEqual([0, 1, 2, 3], [0, 1, 0, 0]), assert.AssertionError);
assert.match(source, /float duration = mix\(\$\{PRINT_DUR.toFixed\(1\)\}, \$\{WATER_WAKE_DUR.toFixed\(1\)\}, vWater\)/);
assert.match(source, /const hw = water \? 0\.52 : 0\.30;/);
assert.match(source, /const hl = water \? 1\.10 : 0\.62;/);
assert.match(source, /if \(vSurface > 1\.5\) color = vSurface > 2\.5/);
assert.match(source, /const MAX_PRINTS = 96;/);
const particles = readFileSync(new URL('./particles.ts', import.meta.url), 'utf8');
assert.match(particles, /dust:\s*1024/);
const powderNode = named('emitTrackPowder');
const rejectAllocation = node => {
  assert.ok(!ts.isNewExpression(node) && !ts.isObjectLiteralExpression(node)
    && !ts.isArrayLiteralExpression(node), 'new contact recipe has no per-event heap allocation');
  ts.forEachChild(node, rejectAllocation);
};
rejectAllocation(powderNode);
console.log('trackContact.selftest: actual dry dispatch/recipes on the continuity law (no coin toss, births within 0.6 of the drawn core; the predecessor rejected), low powder, ring cap and water isolation pass');
