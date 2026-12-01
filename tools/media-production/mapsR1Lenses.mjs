// The battlefield picker's saved lenses (public/media/maps-r1; docs/MEDIA-PRODUCTION.md). One JSON per map in
// maps-r1-lenses/<MapId>.json holds the card's lens: the camera (absolute world pos and lookAt, vertical fov, roll), the
// hour and seed, the ground height under the lens, and the loop's direction. The card still renders from that lens and
// the 6 s hover loop is derived from it here, so a re-render on a later world films the same picture.
//
// (map-landmarks-280, 2026-11-30: the 251 lenses (2026-10-26) were never saved, so the 280 re-render had to fit each one
// back from its old still. Saving them as data, with the loop as code, keeps that from happening again.)
//
// The loop rule (ca43e58319, 251): from the card lens, swing `swingDeg` about the card's subject (the lookAt) and back on
// a cosine ease, pushing in `pushIn` of the subject distance at the far end of the swing; the lens keeps its height above
// the ground and its lookAt; 6.0 s at 30 fps. Its first and last poses are its lens, so the loop has no seam. A lens
// whose 251 loop swung another angle keeps it as loop.swingDeg (Ruinspires: 6, c92911d06e, so a near tower does not sweep
// the frame); the fit measures every loop's angle and records it in loop.measured. On 251
// some loops opened on a framing of their own (verdant's is wider than its card): such a lens keeps that start as
// loop.camera (with its loop.groundY), and the loop swings from there; without one the loop opens on the card lens.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAP_IDS } from '../../src/world/maps/catalog.ts';
import { WRAP } from './loopWrap.mjs';

export const LENS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'maps-r1-lenses');
export const LOOP = Object.freeze({ durationMs: 6000, fps: 30, swingDeg: 16, pushIn: 0.05, keyMs: 250, width: 960, height: 540 });
/** The loop's take: a run-in (loopWrap.mjs) then the loop; shot time minus the run-in is the loop's phase. The storyboard
 *  runs one key past the take so the take's last frames sit in an unclamped spline segment. */
export const TAKE_MS = WRAP.runInMs + LOOP.durationMs;
export const STORYBOARD_MS = TAKE_MS + LOOP.keyMs;
export const STILL_FX_MS = 2000;

const vec3 = (value) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

/** The fit check (the geometry bar, re-registered 2026-11-30): a fitted lens's card fit has at least `points` inliers at
 *  an RMS of at most `rms1920` px at 1920. */
export const FIT_BAR = Object.freeze({ points: 6, rms1920: 2.0 });

/** How a lens was made, from its provenance: 'fitted' (fitted to the 251 card still and passing FIT_BAR) or 'new' (a
 *  lens someone chose instead, recorded as provenance.newLens {by, date, reason}). A new lens is not held to the fit bar,
 *  because nothing was fitted; it must say who chose it, when and why, so no lens skips the fit check unnamed. Throws with
 *  the reason when a lens is neither. (Moon, 2026-12-01: Kevin chose a new lens; the station moved in round 278.) */
export function lensOrigin(lens) {
  const p = lens?.provenance;
  if (p?.newLens) {
    const n = p.newLens;
    if (![n.by, n.date, n.reason].every(v => typeof v === 'string' && v.trim())) throw Error('new lens without by, date and reason');
    return 'new';
  }
  const card = p?.card;
  if (!(card?.points >= FIT_BAR.points && card?.rms1920 <= FIT_BAR.rms1920)) {
    throw Error(`not a new lens, and its card fit fails the fit bar (${card?.points} points, RMS ${card?.rms1920})`);
  }
  return 'fitted';
}

/** Throws unless `lens` is a well-formed lens for `id`. */
export function validateLens(lens, id) {
  const why = [];
  if (lens?.map !== id) why.push(`map is ${lens?.map}, not ${id}`);
  if (typeof lens?.hour !== 'string') why.push('no hour');
  if (!Number.isInteger(lens?.seed)) why.push('no seed');
  const c = lens?.camera;
  if (!vec3(c?.pos) || !vec3(c?.lookAt)) why.push('camera pos/lookAt');
  if (!(c?.fov >= 10 && c?.fov <= 120)) why.push('fov');
  if (!Number.isFinite(c?.rollDeg)) why.push('rollDeg');
  if (!Number.isFinite(lens?.groundY)) why.push('groundY');
  if (vec3(c?.pos) && Number.isFinite(lens?.groundY) && !(c.pos[1] > lens.groundY)) why.push('lens below its ground');
  if (![1, -1].includes(lens?.loop?.direction)) why.push('loop.direction');
  if (!Number.isFinite(lens?.loop?.offsetDeg ?? 0)) why.push('loop.offsetDeg');
  const swing = lens?.loop?.swingDeg;
  if (swing !== undefined && !(Number.isFinite(swing) && swing > 0 && swing <= 30)) why.push('loop.swingDeg');
  if (vec3(c?.pos) && vec3(c?.lookAt) && Math.hypot(c.pos[0] - c.lookAt[0], c.pos[2] - c.lookAt[2]) < 1) why.push('no horizontal subject distance');
  const lc = lens?.loop?.camera;
  if (lc !== undefined) {
    if (!vec3(lc?.pos) || !vec3(lc?.lookAt) || !(lc?.fov >= 10 && lc?.fov <= 120) || !Number.isFinite(lc?.rollDeg)) why.push('loop.camera');
    else if (!Number.isFinite(lens.loop.groundY) || !(lc.pos[1] > lens.loop.groundY)) why.push('loop.groundY');
    else if (Math.hypot(lc.pos[0] - lc.lookAt[0], lc.pos[2] - lc.lookAt[2]) < 1) why.push('loop: no horizontal subject distance');
  }
  try { lensOrigin(lens); } catch (error) { why.push(error.message); }
  if (why.length) throw Error(`maps-r1 lens ${id}: ${why.join('; ')}`);
  return lens;
}

export function readLens(id, dir = LENS_DIR) {
  const path = join(dir, `${id}.json`);
  if (!existsSync(path)) throw Error(`maps-r1 lens ${id}: no ${path}`);
  return validateLens(JSON.parse(readFileSync(path, 'utf8')), id);
}

/** Every map has a valid lens (the picker shows every MapId); throws naming each one that does not. */
export function requireLenses(ids = MAP_IDS, dir = LENS_DIR) {
  const failed = [];
  for (const id of ids) try { readLens(id, dir); } catch (error) { failed.push(error.message); }
  if (failed.length) throw Error(`maps-r1 lenses missing or invalid:\n${failed.join('\n')}`);
  return ids.map(id => readLens(id, dir));
}

/** The card still's Studio scene. */
export function stillScene(lens) {
  const { pos, lookAt, fov, rollDeg } = lens.camera;
  return { map: lens.map, timeOfDay: lens.hour, seed: lens.seed, actors: [], effects: [], fxTime: STILL_FX_MS, timeScale: 0,
    camera: { pos: [...pos], lookAt: [...lookAt], fov, rollDeg } };
}

const ease = (t) => (1 - Math.cos(2 * Math.PI * t)) / 2;

/** The loop's pose at `tMs`: pos as [x, height above ground, z] (resolve y on the world's ground), lookAt absolute. */
/** The lens the loop swings from: loop.camera when the lens has one, else the card's. */
export function loopLens(lens) {
  return lens.loop.camera ? { camera: lens.loop.camera, groundY: lens.loop.groundY } : { camera: lens.camera, groundY: lens.groundY };
}

export function loopPose(lens, tMs) {
  const start = loopLens(lens);
  const { pos, lookAt, fov, rollDeg } = start.camera;
  const e = ease(((tMs % LOOP.durationMs) + LOOP.durationMs) % LOOP.durationMs / LOOP.durationMs);
  const angle = ((lens.loop.offsetDeg ?? 0) + lens.loop.direction * (lens.loop.swingDeg ?? LOOP.swingDeg) * e) * Math.PI / 180;
  const dx = pos[0] - lookAt[0], dz = pos[2] - lookAt[2], scale = 1 - LOOP.pushIn * e;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return { tMs, pos: [lookAt[0] + (dx * cos - dz * sin) * scale, pos[1] - start.groundY, lookAt[2] + (dx * sin + dz * cos) * scale],
    lookAt: [...lookAt], fov, rollDeg };
}

/** The loop's spline keys, LOOP.keys of them over LOOP.durationMs (first and last the same pose). */
/** The take's spline keys every LOOP.keyMs over STORYBOARD_MS (tMs is shot time; the pose is the loop's at tMs - run-in). */
export function loopKeys(lens) {
  return Array.from({ length: STORYBOARD_MS / LOOP.keyMs + 1 }, (_, i) => {
    const tMs = i * LOOP.keyMs;
    return { ...loopPose(lens, tMs - WRAP.runInMs), tMs, phaseMs: (((tMs - WRAP.runInMs) % LOOP.durationMs) + LOOP.durationMs) % LOOP.durationMs };
  });
}

/** The loop's Studio scene, given each key's ground height (`groundYs[i]` under loopKeys(lens)[i].pos). */
export function loopScene(lens, groundYs) {
  const keys = loopKeys(lens);
  if (!Array.isArray(groundYs) || groundYs.length !== keys.length || !groundYs.every(Number.isFinite)) {
    throw Error(`maps-r1 loop ${lens.map}: ${keys.length} ground heights needed`);
  }
  // the keys at phase 0 (the loop's first frame, and one period later) are the loop's lens exactly (its own ground)
  const start = loopLens(lens).camera;
  const shots = keys.map((key, i) => ({ id: `loop-${i}`, tMs: key.tMs, transition: 'spline', fov: key.fov, rollDeg: key.rollDeg,
    lookAt: key.lookAt, pos: key.phaseMs === 0 ? [...start.pos] : [key.pos[0], groundYs[i] + key.pos[1], key.pos[2]] }));
  return { ...stillScene(lens), camera: { pos: [...start.pos], lookAt: [...start.lookAt], fov: start.fov, rollDeg: start.rollDeg }, fxTime: 0,
    storyboard: { version: 2, durationMs: STORYBOARD_MS, shots, cameraCues: [], actorTracks: [] }, film: { fps: LOOP.fps } };
}
