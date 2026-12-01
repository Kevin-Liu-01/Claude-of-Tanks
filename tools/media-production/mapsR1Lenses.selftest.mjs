// The battlefield picker's saved lenses (mapsR1Lenses.mjs): every MapId has a lens file, the hover loop is derived from it
// (the card pose at both ends, the 16 degree cosine swing and 5% push-in at the far end, height above ground kept), and a
// control with one lens removed fails.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAP_IDS } from '../../src/world/maps/catalog.ts';
import { LOOP, STORYBOARD_MS, TAKE_MS, lensOrigin, loopKeys, loopPose, loopScene, readLens, requireLenses, stillScene, validateLens } from './mapsR1Lenses.mjs';
import { WRAP } from './loopWrap.mjs';
import { normalizeStoryboard, sampleCameraRail } from '../../src/game/studioTimeline.ts';

const lensFor = (map, over = {}) => ({ map, hour: 'day', seed: 5000, groundY: 10,
  camera: { pos: [100, 40, 0], lookAt: [0, 12, 0], fov: 42, rollDeg: 0 }, loop: { direction: 1, offsetDeg: 0 },
  provenance: { card: { points: 400, rms1920: 0.9 }, newLens: false }, ...over });
const close = (a, b, why, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${why}: ${a} vs ${b}`);

// the loop is the lens's: both ends the card pose, the far end swung 16 degrees and pushed in 5%, height kept
{
  const lens = lensFor('verdant');
  const [start, mid, end] = [0, LOOP.durationMs / 2, LOOP.durationMs].map(t => loopPose(lens, t));
  for (const pose of [start, end]) {
    close(pose.pos[0], 100, 'end x'); close(pose.pos[2], 0, 'end z'); close(pose.pos[1], 30, 'height above ground');
  }
  const d = Math.hypot(mid.pos[0], mid.pos[2]);
  close(d, 100 * (1 - LOOP.pushIn), 'push-in at the far end', 1e-9);
  close(Math.atan2(mid.pos[2], mid.pos[0]) * 180 / Math.PI, LOOP.swingDeg, 'swing at the far end', 1e-9);
  close(mid.pos[1], 30, 'height above ground kept through the swing');
  assert.deepEqual(mid.lookAt, lens.camera.lookAt, 'the subject holds');
  const back = loopPose({ ...lens, loop: { direction: -1 } }, 3000);
  close(Math.atan2(back.pos[2], back.pos[0]) * 180 / Math.PI, -LOOP.swingDeg, 'direction -1', 1e-9);
  const keys = loopKeys(lens);
  assert.ok(keys.length <= 32, 'within the storyboard shot cap'); assert.equal(keys.at(-1).tMs, STORYBOARD_MS);
  const scene = loopScene(lens, keys.map(() => 7));
  const at = (tMs) => scene.storyboard.shots.find(shot => shot.tMs === tMs);
  assert.deepEqual(at(WRAP.runInMs).pos, lens.camera.pos, 'the loop opens on the card lens after the run-in');
  assert.deepEqual(at(TAKE_MS).pos, lens.camera.pos, 'and one period later is on it again: no seam');
  for (const shot of scene.storyboard.shots) if (shot.tMs + LOOP.durationMs <= TAKE_MS) {
    assert.deepEqual(shot.pos, at(shot.tMs + LOOP.durationMs).pos, `the camera one period later is the same (${shot.tMs} ms)`);
  }
  // through the Studio's own rail sampler: every frame a dissolve can blend (shot time >= run-in - 1 s) has the camera of
  // the frame one period later, to the millimetre
  const board = normalizeStoryboard(scene.storyboard);
  assert.equal(board.shots.length, scene.storyboard.shots.length, 'no key dropped by the normalizer');
  for (let frame = (WRAP.runInMs - 1000) * 30 / 1000; frame < WRAP.runInMs * 30 / 1000; frame++) {
    const a = {}, b = {}, t = frame * 1000 / 30;
    sampleCameraRail(board.shots, t, a); sampleCameraRail(board.shots, t + LOOP.durationMs, b);
    for (const k of ['x', 'y', 'z', 'lookX', 'lookY', 'lookZ', 'fov']) close(a[k], b[k], `${k} at ${t.toFixed(1)} ms vs one period later`, 1e-3);
  }
  close(at(WRAP.runInMs + 3000).pos[1], 7 + 30, 'a mid key sits its height above its own ground');
  assert.equal(scene.storyboard.durationMs, STORYBOARD_MS); assert.equal(scene.film.fps, 30);
  assert.ok(JSON.stringify(stillScene(lens).camera) === JSON.stringify({ pos: lens.camera.pos, lookAt: lens.camera.lookAt, fov: 42, rollDeg: 0 }),
    'the still films the card lens');
  assert.throws(() => loopScene(lens, [1, 2]), /ground heights/);
  // a loop with its own opening lens swings from it, not from the card
  const own = { ...lens, loop: { direction: -1, camera: { pos: [0, 50, 200], lookAt: [0, 12, 0], fov: 46, rollDeg: 0 }, groundY: 20 } };
  validateLens(own, 'verdant');
  const ownScene = loopScene(own, loopKeys(own).map(() => 20));
  assert.deepEqual(ownScene.storyboard.shots.find(shot => shot.tMs === WRAP.runInMs).pos, [0, 50, 200]);
  assert.deepEqual(ownScene.storyboard.shots.find(shot => shot.tMs === TAKE_MS).pos, [0, 50, 200]);
  assert.equal(ownScene.camera.fov, 46); assert.deepEqual(stillScene(own).camera.pos, lens.camera.pos, 'the card keeps its own lens');
  close(loopPose(own, 3000).pos[1], 30, 'the loop keeps its own lens height above its ground');
  assert.throws(() => validateLens({ ...own, loop: { ...own.loop, groundY: 60 } }, 'verdant'), /loop.groundY/);
  // a lens with its own swing angle swings that far (Ruinspires' 6 degrees), and an absurd one is refused
  const six = { ...lens, loop: { direction: -1, swingDeg: 6 } };
  validateLens(six, 'verdant');
  close(Math.atan2(loopPose(six, 3000).pos[2], loopPose(six, 3000).pos[0]) * 180 / Math.PI, -6, 'loop.swingDeg 6', 1e-9);
  assert.throws(() => validateLens({ ...lens, loop: { direction: 1, swingDeg: 90 } }, 'verdant'), /loop.swingDeg/);
  assert.throws(() => validateLens(lensFor('desert'), 'verdant'), /map is desert/);
  assert.throws(() => validateLens(lensFor('verdant', { groundY: 50 }), 'verdant'), /below its ground/);
}

// requireLenses: a full set passes; control: the same set with one lens removed fails and names it
{
  const dir = mkdtempSync(join(tmpdir(), 'cot-maps-r1-lenses-'));
  try {
    const ids = ['verdant', 'desert', 'winter'];
    for (const id of ids) writeFileSync(join(dir, `${id}.json`), JSON.stringify(lensFor(id)));
    assert.equal(requireLenses(ids, dir).length, 3);
    unlinkSync(join(dir, 'desert.json'));
    assert.throws(() => requireLenses(ids, dir), /lens desert: no /, 'control: one lens removed fails');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// the fit check: a fitted lens passes the fit bar; a new lens names who chose it, when and why; anything else is refused
{
  assert.equal(lensOrigin(lensFor('verdant')), 'fitted');
  const fitted = (card) => lensFor('verdant', { provenance: { card, newLens: false } });
  assert.throws(() => validateLens(fitted({ points: 400, rms1920: 2.4 }), 'verdant'), /fails the fit bar/, 'control: RMS over the bar');
  assert.throws(() => validateLens(fitted({ points: 5, rms1920: 0.5 }), 'verdant'), /fails the fit bar/, 'control: too few points');
  assert.throws(() => validateLens(lensFor('verdant', { provenance: undefined }), 'verdant'), /fails the fit bar/, 'control: no provenance');
  const chosen = { by: 'Kevin', date: '2026-12-01', reason: 'the station moved' };
  assert.equal(lensOrigin(lensFor('verdant', { provenance: { newLens: chosen } })), 'new', 'a new lens is not held to the fit bar');
  assert.throws(() => validateLens(lensFor('verdant', { provenance: { newLens: true } }), 'verdant'), /without by, date and reason/,
    'control: a bare newLens flag is not a reason');
  assert.throws(() => validateLens(lensFor('verdant', { provenance: { newLens: { ...chosen, reason: ' ' } } }), 'verdant'), /reason/);
}

// the real set: every MapId has a lens, and every lens derives its loop
const lenses = requireLenses(MAP_IDS);
const newLenses = lenses.filter(lens => lensOrigin(lens) === 'new').map(lens => lens.map);
assert.deepEqual(newLenses, ['moon'], 'moon is the one new lens (Kevin, 2026-12-01); every other lens is fitted');
for (const lens of lenses) {
  const scene = loopScene(lens, loopKeys(lens).map(() => lens.groundY));
  assert.deepEqual(scene.storyboard.shots.find(shot => shot.tMs === WRAP.runInMs).pos, (readLens(lens.map).loop.camera ?? lens.camera).pos);
}
console.log(`mapsR1Lenses selftest: ${lenses.length} lenses (${lenses.length - newLenses.length} fitted, new: ${newLenses.join(', ')}), loops derived; one-removed, off-bar and unnamed-new-lens controls fail`);
