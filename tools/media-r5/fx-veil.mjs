// The dust and smoke between the lens and the hero (281, Kevin on the 280 lane's takes: "dust and smoke walls get a
// sightline-occluder bar"; s324's dust filled the frame about 4 of its 6.6 s, s335's smoke hid the hull at 3-4 s, and the
// bars passed both, since dust and smoke are no solids). The take's effects are replayed through the Studio's own
// cinematic recipes (src/fx/cinematicRecipes.ts, as cinematicFx.ts dispatches them: the muzzle blasts with their ground
// fan and hanging haze, the bursts' billow and smoke, the shockwaves' dust rings, the debris, the knockouts and the hulls'
// track dust), each normal-blended card kept with its birth, drift, drag, growth and fade as particles.ts draws it. A
// sightline's veil is the cards it passes through, each a soft disc facing the lens at its opacity then, composited:
// 1 - the product of what each lets through. The additive pools (fire, flash) light the frame and hide nothing; the
// wrecks' slow smoke columns and the ground fires (emitters) climb clear of the hull and are fx-cover.mjs's.
// (281, s335's refilm: its lower hull a ghost in smoke at 3-4 s on the frames while this read 0.05) A gun's shot also
// raises the game layer's own muzzle blast (effects.ts muzzleFlash -> blastRecipes.ts muzzleBlast, simulated media in
// volumeMedia.ts): the propellant cloud, the brake's lobes, and on loose ground (snow, sand) the dust sheet and the
// cloud round the hull's front. Those puffs are replayed too, through the recipe itself, and move, grow and fade by the
// volume layer's own law (its wind: the Studio's, studioWindOf; its near fade: from the puff's centre, by its size).
// (281, s335's second refilm) So is fx.destruction's media (effects.ts spawnDestruction on the blast tier), which a
// knockout and a large or medium explosion raise in the Studio: the fireball, a shell burst's ground skirt (dustSurge)
// or a kill's billows (killDust), and the column's first three puffs.
// Known gaps: a named munition's burst and a small one on the ground (groundBurst, craterEjecta) and the hulls' track
// skirts (trackSkirt) are not replayed yet, so a veil from those reads short. The ground under a muzzle or a burst is
// snow on SNOW_MAPS and soil elsewhere (the map's classifyTerrain is not in the world model).
// Pure: a scene and a world model in, the cards out (cached per scene).
import { debrisBurst, fireball, heBurst, muzzleBlast, shockwave, trackDustPacket } from '../../src/fx/cinematicRecipes.ts';
import { streamRng, streamSeed } from '../../src/fx/fxStreams.ts';
import { columnPuff, dustSurge, killDust, killFireball, muzzleBlast as mediaMuzzleBlast } from '../../src/fx/blastRecipes.ts';
import { cookOffChargeKg } from '../../src/sim/munitionBlast.ts';
import { loadCloudscapeLayers, skySurfaceWind } from '../../src/engine/cloudPresets.ts';
import { DEFAULT_SKY_PRESET } from '../../src/engine/sky.ts';
import { surfaceWindOf } from '../../src/fx/worldWind.ts';
import { studioCloudLayer } from '../../src/game/studioCloudIdentity.ts';
import { studioAuthoredSky } from '../../src/game/studioLightRuntime.ts';
import { getMapConfig } from '../../src/world/maps/index.ts';

// the cloud layer refines through the cloudscapes' chunk, as the page has it loaded when the Studio films
await loadCloudscapeLayers();
import { makeVolumePuff } from '../../src/fx/volumeMedia.ts';
import { sampleActorTrack } from '../../src/game/studioTimeline.ts';
import { hullOf } from './route-check.mjs';

/** The normal-blended pools and their drag (particles.ts puffMaterial; the cinematic companion's). */
const DRAG = { smoke: 0.9, billow: 1.4, psmoke: 0.9, dust: 1.4, screen: 0.35 };
/** cinematicFx.ts CINEMATIC_NEAR_FADE_M: a card within 3 m of the lens is not drawn, one past 10 m is drawn whole. */
const NEAR_FADE_M = [3, 10];
/** The battlefields whose ground is snow (cinematicFx.ts world.tone: track surface 3), where dust settles as powder. */
const SNOW_MAPS = new Set(['winter', 'alpine', 'whiteout']);
/** cinematicFx.ts track dust: a packet every 0.42 m of track, on the 60 Hz grid. */
const TRACK_SPACING_M = 0.42, TRACK_TICK_S = 1 / 60;
const TONE = { light: [0.6, 0.55, 0.48], dark: [0.4, 0.36, 0.3], snow: false, wet: false };
/** The volume media's near fade (volumeMedia.ts uNearFade: from the puff's centre, from 0.8 m + a quarter of its size
 *  to 3.4 m + 0.6 of it) and their shear. */
const MEDIA_NEAR = [0.8, 3.4], MEDIA_SHEAR_K = 0.03;
/**
 * A volume card's coverage across its face (281, s320: the old 1 - q² soft disc gave each card half again its drawn
 * footprint, so a puff beside the sightline near the lens read as a veil the frames do not show): the flipbook's own
 * coverage (public/fx/vol-media-a.webp's alpha, tools/fx-volume-bake.mjs), each medium's 64 frames averaged, in ten
 * rings from the centre (0) to the tile's edge (1). Re-measured by the lane probe atlas-cov.py when the bake changes.
 */
const MEDIA_COVERAGE = {
  billow: [0.999, 0.999, 0.998, 0.991, 0.948, 0.794, 0.471, 0.152, 0.025, 0.001],
  burst: [0.98, 0.976, 0.963, 0.926, 0.808, 0.559, 0.299, 0.114, 0.029, 0.001],
};
/** The shader's coverage of a volume card at radius q (0..1) with its fade-out k (volumeMedia.ts's fragment: the
 *  erosion from the thin edges inward, and a billow's softer rim, cov^1.6 under the noisy falloff at its mean). */
function mediaCover(med, q, k) {
  const t = MEDIA_COVERAGE[med] ?? MEDIA_COVERAGE.burst, x = Math.max(0, Math.min(9, q * 10 - 0.5)), i = Math.floor(x);
  const cov = t[i] + (t[Math.min(9, i + 1)] - t[i]) * (x - i);
  const covE = Math.max(0, Math.min(1, (cov - 0.8 * k) / Math.max(1 - 0.8 * k, 0.05)));
  return (med === 'billow' ? Math.pow(covE, 1.6) * (1 - smooth(0.58, 1.02, q)) : covE) * (1 - k * k);
}
/**
 * A cinematic puff's opacity across its card (281, s320's near-lens diagnostic: the page's own cards, read through the old
 * 1 - q² disc, gave twice the veil the captures measured): the sprite's alpha as particles.ts's normal fragment draws
 * it, tex^(1 + 1.2 t) on the flipbook frame of its age t, its thin rim (tex < 0.9) cut by the seeded noise (expected over
 * the noise), in ten rings from the centre (0) to the tile's edge (1), at t = 0.1, 0.3, 0.5, 0.7, 0.9; per sprite
 * (public/fx/particles-*.png). Re-measured by the lane probe sprite-cov.py when a sprite changes.
 */
const CINE_COVERAGE = {
  smoke: [
    [0.837, 0.793, 0.634, 0.462, 0.304, 0.191, 0.126, 0.074, 0.024, 0.001],
    [0.782, 0.727, 0.542, 0.374, 0.221, 0.121, 0.059, 0.023, 0.005, 0],
    [0.715, 0.635, 0.465, 0.282, 0.139, 0.068, 0.027, 0.005, 0, 0],
    [0.629, 0.569, 0.424, 0.195, 0.075, 0.029, 0.01, 0.001, 0, 0],
    [0.53, 0.537, 0.381, 0.149, 0.039, 0.011, 0.002, 0, 0, 0],
  ],
  fire: [
    [0.722, 0.679, 0.59, 0.496, 0.366, 0.241, 0.144, 0.069, 0.014, 0],
    [0.622, 0.582, 0.481, 0.371, 0.266, 0.157, 0.074, 0.021, 0.001, 0],
    [0.571, 0.517, 0.4, 0.276, 0.164, 0.08, 0.032, 0.006, 0, 0],
    [0.523, 0.514, 0.381, 0.23, 0.089, 0.028, 0.008, 0.001, 0, 0],
    [0.519, 0.512, 0.393, 0.175, 0.047, 0.009, 0.001, 0, 0, 0],
  ],
  prop: [
    [0.782, 0.674, 0.568, 0.458, 0.349, 0.239, 0.152, 0.082, 0.027, 0.001],
    [0.731, 0.61, 0.484, 0.345, 0.241, 0.163, 0.094, 0.038, 0.007, 0],
    [0.587, 0.616, 0.45, 0.254, 0.148, 0.089, 0.049, 0.016, 0.002, 0],
    [0.496, 0.605, 0.43, 0.195, 0.093, 0.044, 0.018, 0.005, 0, 0],
    [0.568, 0.544, 0.361, 0.158, 0.056, 0.02, 0.006, 0.001, 0, 0],
  ],
  dust: [
    [0.929, 0.913, 0.84, 0.589, 0.389, 0.243, 0.15, 0.075, 0.015, 0],
    [0.844, 0.851, 0.804, 0.599, 0.33, 0.167, 0.082, 0.034, 0.005, 0],
    [0.706, 0.753, 0.755, 0.579, 0.328, 0.122, 0.038, 0.009, 0.001, 0],
    [0.574, 0.641, 0.708, 0.555, 0.294, 0.103, 0.023, 0.002, 0, 0],
    [0.652, 0.574, 0.622, 0.515, 0.248, 0.079, 0.018, 0.002, 0, 0],
  ],
};
/** Each cinematic pool's sprite (particles.ts createParticleSystem: billow on the fire sheet, psmoke and screen on prop). */
const CINE_SPRITE = { smoke: 'smoke', billow: 'fire', psmoke: 'prop', screen: 'prop', dust: 'dust' };
function cineCover(pool, q, u) {
  const tb = CINE_COVERAGE[CINE_SPRITE[pool] ?? 'smoke'], row = (r) => { const x = Math.max(0, Math.min(9, q * 10 - 0.5)), i = Math.floor(x); return r[i] + (r[Math.min(9, i + 1)] - r[i]) * (x - i); };
  const y = Math.max(0, Math.min(4, (u - 0.1) / 0.2)), j = Math.floor(y), a = row(tb[j]), b = row(tb[Math.min(4, j + 1)]);
  return a + (b - a) * (y - j);
}
/**
 * The media's wind in the Studio, per map (m/s, world xz), through the Studio's own functions, as studioWind.selftest
 * reads a scene once sky.ts has applied its preset: worldWind.ts's rule (surfaceWindOf) over the ground wind the sky
 * publishes (cloudPresets.ts skySurfaceWind: the map's scene wind at the surface, the trees' sway) and the cloud layer
 * the Studio pins to its map's authored sky (studioLightRuntime.ts studioAuthoredSky, studioCloudIdentity.ts
 * studioCloudLayer). (281, s335's second refilm: its muzzle blast rolled back from the lens over the hull for 3.1-4.5 s,
 * which the fixed lean 1.6, 0.55 the model had kept, blowing the other way, read as 0.17.) Takes filmed before
 * studio-wind-281 drifted on the legacy wind (the authored sun's azimuth + 90°: 205° on winter); judging an older take's
 * frames needs the wind it was filmed in (veil-calibration.json keeps each film's wind).
 */
const windCache = new Map();
export function studioWindOf(mapId) {
  if (!windCache.has(mapId)) {
    let config = null;
    try { config = getMapConfig(mapId); } catch { /* no config: worldWind.ts's fallback */ }
    const authored = config ? studioAuthoredSky({ mapId, group: null, config }) : null;
    const wind = surfaceWindOf(authored ? { surfaceWind: skySurfaceWind({ ...DEFAULT_SKY_PRESET, ...authored }),
      volumetricClouds: { currentPreset: studioCloudLayer(authored) } } : null, { x: 0, z: 0 });
    windCache.set(mapId, [wind.x, wind.z]);
  }
  return windCache.get(mapId);
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** An actor's pose at tMs: { x, z, yaw, turret, gun } (its track, else where it stands). */
function poseOf(scene, name, tMs, pose = {}) {
  const keys = scene.storyboard?.actorTracks?.find((t) => t.actor === name)?.keys, a = scene.actors.find((x) => x.name === name);
  if (keys?.length && sampleActorTrack(keys, tMs, pose)) return { x: pose.x, z: pose.z, yaw: (pose.facingDeg ?? 0) * Math.PI / 180, turret: pose.turretDeg ?? 0, gun: pose.gunDeg ?? 0, a };
  return a ? { x: a.pos[0], z: a.pos[1], yaw: (a.facingDeg ?? 0) * Math.PI / 180, turret: a.turretDeg ?? 0, gun: a.gunDeg ?? 0, a } : null;
}

const cache = new WeakMap();
/**
 * The take's occluding cards: [{ pool, b (birth, s), x, y, z, vx, vy, vz, k (drag), g (gravity), life, s0, s1, a }].
 * `trackDust` (the Studio's cinematic default) adds the hulls' wakes.
 */
export function fxCards(scene, model, { trackDust = true } = {}) {
  if (cache.has(scene)) return cache.get(scene);
  const cards = [], snow = SNOW_MAPS.has(scene.map), seed = Number(scene.meta?.seed ?? scene.seed ?? 0) || 0, wind = studioWindOf(scene.map);
  let base = 0, by = null;
  const sink = {
    puff(pool, o) {
      const k = DRAG[pool];
      if (k == null || !(o.alpha > 0)) return;
      cards.push({ pool, b: base + o.birthOffset, x: o.pos[0], y: o.pos[1], z: o.pos[2], vx: o.vel[0] + (o.carry?.[0] ?? 0), vy: o.vel[1] + (o.carry?.[1] ?? 0), vz: o.vel[2] + (o.carry?.[2] ?? 0),
        k, g: o.grav, life: o.life, s0: o.size0, s1: Math.abs(o.size1), a: Math.abs(o.alpha), by });
    },
    streak() {}, chunk() {}, jet() {},
  };
  const world = {
    groundY: (x, z) => model.heightAt(x, z),
    water: (x, z) => model.wetAt?.(x, z) ?? 0,
    tone: (x, z, out) => Object.assign(out, TONE, { snow }),
  };
  const night = scene.meta?.time === 'night' ? 1 : 0;
  const ctxFor = (id, salt) => ({ sink, world, env: { night, nowS: 0 }, rng: streamRng(streamSeed(seed, id, salt)), shift: 0,
    pulse() {}, addEmitter() {}, scorch() {}, shockRing() {} });
  // the game layer's blast context: its media puffs kept as cards (vol), its light, sparks and chunks hide nothing
  const noop = () => {};
  const blastCtx = (id) => {
    const rng = streamRng(streamSeed(seed, id, 21));
    return { rand: rng, groundY: (x, z) => model.heightAt(x, z), tier: 1, distBoost: () => 1,
      m: makeVolumePuff(), k: {}, lp: { pos: [0, 0, 0], vel: [0, 0, 0] }, ls: { pos: [0, 0, 0], vel: [0, 0, 0] }, lj: { pos: [0, 0, 0], vel: [0, 0, 0] },
      chunk: noop, flash: noop, fire: noop, sparks: noop, jet: noop, shockRing: noop, lightPulse: noop, glow: noop,
      media(m) {
        if (!(m.density > 0)) return;
        // (effects.ts's media sink: a billow born under 1.5 m over the ground is a low body)
        cards.push({ vol: 1, wind, med: m.medium, low: m.medium === 'billow' && m.y - model.heightAt(m.x, m.z) < 1.5, pool: 'media', b: base + m.birthOffset, x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz, k: m.drag,
          rise: m.rise, windK: m.windK, g: m.grav, life: m.life, s0: m.size0, s1: m.size1, ge: m.growExp, a: m.density,
          fi: m.fadeIn, fo: m.fadeOut, by });
      } };
  };
  // effects.ts spawnDestruction's media (the blast tier): the fireball, a shell burst's ground skirt (dustSurge) or a
  // kill's billows (killDust), and the column's first three puffs; the column's later ticks climb clear (fx-cover.mjs's)
  const destructionMedia = (C, x, gy, z, cause, shellBurst) => {
    const rack = cause === 'ammorack', burn = cause === 'fire', plain = cause === 'shot' && !shellBurst, surface = snow ? 'snow' : 'soil';
    killFireball(C, x, gy + 1.2, z, rack ? 'ammorack' : burn ? 'fire' : plain ? 'shot' : 'burst', 0);
    if (shellBurst) dustSurge(C, x, gy, z, 0.65 * Math.cbrt(cookOffChargeKg(55)), surface, 0);
    else killDust(C, x, gy, z, rack ? 0.65 * Math.cbrt(cookOffChargeKg(55)) : burn ? 0.6 : 0.8, surface, 0);
    for (let i = 0; i < 3; i++) columnPuff(C, x, gy, z, 1, burn ? 1.45 : 1.3, 0.7 + i * 0.45 + C.rand() * 0.3);
  };
  // the Studio names an unnamed effect fx<n> in time order (take-bars.mjs's census): its seed's id
  let seq = 1;
  const named = [...(scene.effects ?? [])].sort((a, b) => (a.tMs ?? 0) - (b.tMs ?? 0)).map((e) => {
    const id = e.id || `fx${seq++}`, m = /^fx(\d+)$/.exec(id);
    if (m) seq = Math.max(seq, Number(m[1]) + 1);
    return [id, e];
  });
  const xzOf = (e) => (Array.isArray(e.at) ? (e.at.length >= 3 ? [e.at[0], e.at[2]] : [e.at[0], e.at[1]]) : null);
  for (const [id, e] of named) {
    base = (e.tMs ?? 0) / 1000;
    by = `${e.actor ? `${e.actor}'s ` : ''}${e.type} at ${e.tMs} ms`;
    const p = e.params ?? {};
    if (e.type === 'fire' && e.actor) {
      // the muzzle as lens-check.mjs places it: the hull's reach along the gun from the trunnion (80 % of its height)
      const q = poseOf(scene, e.actor, e.tMs);
      if (!q) continue;
      // (a muzzle blast's dust scales with the gun's calibre: hull-dims.json's fifth column)
      const [hl, , reach = hl + 2.4, heightM = 2.4, caliber = 120] = hullOf(q.a.id), gy = (model.supportAt ?? model.heightAt)(q.x, q.z);
      const yaw = q.yaw + q.turret * Math.PI / 180, pitch = q.gun * Math.PI / 180;
      const dir = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
      const mx = q.x + dir[0] * reach, my = gy + heightM * 0.8 + dir[1] * reach, mz = q.z + dir[2] * reach;
      muzzleBlast(ctxFor(id, 1), mx, my, mz, dir[0], dir[1], dir[2], p.caliberMm ?? caliber);
      // the game layer's (effects.ts: surface by classifyTerrain, nearAtt 1 off the scope)
      mediaMuzzleBlast(blastCtx(id), { x: mx, y: my, z: mz, dx: dir[0], dy: dir[1], dz: dir[2], caliberMm: p.caliberMm ?? caliber,
        surface: snow ? 'snow' : 'soil', birthOffset: 0, nearAtt: 1 });
    } else if (e.type === 'explosion') {
      const at = xzOf(e) ?? (e.actor ? [poseOf(scene, e.actor, e.tMs)?.x, poseOf(scene, e.actor, e.tMs)?.z] : null);
      if (!at || at[0] == null) continue;
      const ctx = ctxFor(id, 4), gy = model.heightAt(at[0], at[1]), y = gy + 0.6, size = p.size ?? 'large', ammunition = p.cause !== 'shot';
      // the game layer's (studio.ts fireExplosion: past a small one, and short of a named munition's blast,
      // fx.destruction at the point; a shell's burst on open ground is a shellBurst)
      if (size !== 'small' && typeof p.munition !== 'string') {
        destructionMedia(blastCtx(id), at[0], gy, at[1], size === 'medium' ? 'shot' : (p.cause || 'ammorack'), p.cause === 'shot');
      }
      if (size === 'small') { heBurst(ctx, at[0], at[1], 1.0, 0, 0.6); continue; }
      if (size === 'medium') { fireball(ctx, at[0], y + 0.6, at[1], { scale: 0.75, smoke: 0.8 }); debrisBurst(ctx, at[0], y + 0.8, at[1], 14, 16, 0.6, 0.9); continue; }
      if (size === 'large') {
        fireball(ctx, at[0], y + 0.8, at[1], ammunition ? { scale: 1.15, smoke: 1.1, rise: 1.15 } : { scale: 1.0, smoke: 1.2, rise: 0.6, cool: 0.5 });
        debrisBurst(ctx, at[0], y + 1, at[1], 26, 20, 0.7, 1);
        continue;
      }
      fireball(ctx, at[0], y + 1, at[1], ammunition ? { scale: 2.3, smoke: 1.6, rise: 1.6 } : { scale: 2.0, smoke: 1.7, rise: 0.8, cool: 0.55 });
      if (ammunition) fireball(ctx, at[0], y + 6, at[1], { scale: 1.5, smoke: 1.2, rise: 2.2, ground: false, delayS: 0.35 });
      debrisBurst(ctx, at[0], y + 1.5, at[1], 44, 28, 0.75, 1.5, 0.8);
      shockwave(ctx, at[0], at[1], 34, 1.5);
    } else if (e.type === 'tank_kill' && e.actor) {
      const q = poseOf(scene, e.actor, e.tMs);
      if (!q) continue;
      const ctx = ctxFor(id, 5), cause = p.cause ?? 'ammorack', rack = cause !== 'shot' && cause !== 'fire', burn = cause === 'fire';
      const y = (model.supportAt ?? model.heightAt)(q.x, q.z) + (hullOf(q.a.id)[3] ?? 2.4) * 0.55;
      fireball(ctx, q.x, y + 0.6, q.z, { scale: rack ? 1.15 : burn ? 0.65 : 0.85, smoke: rack ? 1.15 : 0.9, rise: rack ? 1.2 : 1 });
      // the game layer's (studio.ts fireTankKill: fx.destruction over the hull's centre)
      destructionMedia(blastCtx(id), q.x, (model.supportAt ?? model.heightAt)(q.x, q.z), q.z, cause, false);
      debrisBurst(ctx, q.x, y + 0.4, q.z, rack ? 30 : burn ? 6 : 18, rack ? 22 : 16, 0.65, 1);
    } else if (e.type === 'debris') {
      const at = xzOf(e) ?? (e.actor ? (({ x, z }) => [x, z])(poseOf(scene, e.actor, e.tMs) ?? { x: null }) : null);
      if (!at || at[0] == null) continue;
      debrisBurst(ctxFor(id, 12), at[0], model.heightAt(at[0], at[1]) + 0.6, at[1], p.count ?? 20, p.speedMps ?? 14, p.hot ?? 0.4, p.scale ?? 1);
    } else if (e.type === 'shockwave') {
      const at = xzOf(e);
      if (at) shockwave(ctxFor(id, 13), at[0], at[1], p.radiusM ?? 20, p.strength ?? 1);
    } else if (e.type === 'dust') {
      const q = e.actor ? poseOf(scene, e.actor, e.tMs) : null, at = q ? [q.x, q.z] : xzOf(e);
      if (!at) continue;
      const ctx = ctxFor(id, 7), a = (p.dirDeg || 0) * Math.PI / 180, count = Math.max(0, Math.min(80, Number(p.count ?? 10) || 0));
      for (let i = 0; i < Math.max(1, Math.round(count / 3)); i++) {
        trackDustPacket(ctx, at[0] + (ctx.rng() - 0.5) * 2, at[1] + (ctx.rng() - 0.5) * 2, Math.sin(a), Math.cos(a), 6 + (p.intensity ?? 1) * 8, 1.3, -ctx.rng() * 0.2);
      }
    } else if (e.type === 'barrage' && Array.isArray(e.at)) {
      const ctx = ctxFor(id, 6), [cx, cz] = xzOf(e), count = Math.max(1, Math.min(12, p.count ?? 5)), radius = p.radiusM ?? 10, size = p.size ?? 'mixed';
      const seedA = (p.seedDeg || 23) * Math.PI / 180, durS = p.durationS ?? 3;
      for (let i = 0; i < count; i++) {
        const ang = seedA + (i / count) * Math.PI * 2, d = radius * (0.3 + 0.7 * (((i * 37) % 10) / 10));
        const x = cx + Math.sin(ang) * d, z = cz + Math.cos(ang) * d, medium = size === 'medium' || (size === 'mixed' && i % 3 === 0);
        const delay = count > 1 ? (i / (count - 1)) * durS * (0.75 + ctx.rng() * 0.5) : 0;
        heBurst(ctx, x, z, medium ? 1.35 : 1.0, delay, medium ? 1 : 0.5);
        if (medium) fireball(ctx, x, model.heightAt(x, z) + 1.2, z, { scale: 0.55, smoke: 0.5, delayS: delay + 0.02, ground: false });
      }
    }
  }
  // the hulls' track dust (cinematicFx.ts trackDustEmitter): a packet from each track's rear every 0.42 m of travel
  if (trackDust) {
    const dur = (scene.storyboard?.durationMs ?? 0) / 1000;
    for (const tr of scene.storyboard?.actorTracks ?? []) {
      const a = scene.actors.find((x) => x.name === tr.actor);
      if (!a || !tr.keys?.length) continue;
      const [hl, hw] = hullOf(a.id), ctx = ctxFor(`track:${a.name}`, 7), pose = {};
      by = `${a.name}'s track dust`;
      let prev = null, acc = 0;
      for (let k = 0; k * TRACK_TICK_S <= dur; k++) {
        const t = k * TRACK_TICK_S;
        if (!sampleActorTrack(tr.keys, t * 1000, pose)) { prev = null; continue; }
        const yaw = (pose.facingDeg ?? 0) * Math.PI / 180;
        if (!prev) { prev = { x: pose.x, z: pose.z, yaw }; continue; }
        const dx = pose.x - prev.x, dz = pose.z - prev.z, step = Math.hypot(dx, dz);
        acc += step + Math.abs(Math.atan2(Math.sin(yaw - prev.yaw), Math.cos(yaw - prev.yaw))) * hw;
        const fx = Math.sin(yaw), fz = Math.cos(yaw), fwd = dx * fx + dz * fz >= 0 ? 1 : -1, mx = fx * fwd, mz = fz * fwd;
        base = t;
        while (acc >= TRACK_SPACING_M) {
          acc -= TRACK_SPACING_M;
          for (let side = -1; side <= 1; side += 2) {
            trackDustPacket(ctx, pose.x + fz * side * hw * 0.82 - mx * hl * 0.92, pose.z - fx * side * hw * 0.82 - mz * hl * 0.92, mx, mz, step / TRACK_TICK_S, 1, 0);
            ctx.rng();
          }
        }
        prev = { x: pose.x, z: pose.z, yaw };
      }
    }
  }
  cache.set(scene, cards);
  return cards;
}

/** The cards alive at tS, each placed and sized: [{ x, y, z, r, a }] (a: its opacity at its centre, before the lens fade). */
export function cardsAt(cards, tS, out = []) {
  out.length = 0;
  for (const c of cards) {
    const age = tS - c.b;
    if (age <= 0 || age >= c.life) continue;
    if (c.vol) {
      // volumeMedia.ts's law: toward the wind (by windK) and the rise, drag k; the shear; size on its grow curve; the
      // density in over fadeIn s and eroded from fadeOut of its life
      const u = age / c.life, k = Math.max(c.k, 1e-3), s = (1 - Math.exp(-k * age)) / k;
      const wind = c.wind, tx = wind[0] * c.windK, tz = wind[1] * c.windK;
      const y = c.y + c.rise * age + (c.vy - c.rise) * s + 0.5 * c.g * age * age, up = Math.max(0, y - c.y) * MEDIA_SHEAR_K * age * c.windK;
      const size = c.s0 + (c.s1 - c.s0) * (1 - Math.pow(1 - u, Math.max(c.ge, 0.3)));
      // the fade-out (fk) erodes the coverage in veilOn, as the shader does
      const a = c.a * (c.fi > 0 ? smooth(0, c.fi, age) : 1), fk = smooth(c.fo, 1, u);
      if (a * (1 - fk * fk) < 0.01) continue;
      out.push({ x: c.x + tx * age + (c.vx - tx) * s + wind[0] * up, y, z: c.z + tz * age + (c.vz - tz) * s + wind[1] * up,
        r: size / 2, a, k: fk, med: c.med, pool: c.pool, by: c.by, low: c.low, near: [MEDIA_NEAR[0] + 0.25 * size, MEDIA_NEAR[1] + 0.6 * size] });
      continue;
    }
    const u = age / c.life, s = c.k > 1e-4 ? (1 - Math.exp(-c.k * age)) / c.k : age;
    const a = c.a * smooth(0, 0.12, u) * (1 - smooth(0.5, 1, u));
    if (a < 0.01) continue;
    out.push({ x: c.x + c.vx * s, y: c.y + c.vy * s + 0.5 * c.g * age * age, z: c.z + c.vz * s, r: (c.s0 + (c.s1 - c.s0) * u) / 2, a, u, pool: c.pool, by: c.by });
  }
  return out;
}

/**
 * The veil on a sightline from `eye` to `p` ([x, y, z]): 1 - what the cards between them let through. A card counts
 * where its disc, facing the lens, crosses the line short of `p` by `skipNearM` or more (the hull's own dust round its
 * tracks and the blast at its own muzzle are part of it); its opacity falls from its centre to its rim (the soft card)
 * and with the lens's near fade at its corners.
 */
export function veilOn(alive, eye, p, { skipNearM = 1.5, fovDeg = 40 } = {}) {
  const d = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], L = Math.hypot(...d) || 1, f = d.map((v) => v / L);
  const tanHalf = Math.tan(fovDeg * Math.PI / 360);
  let through = 1;
  for (const c of alive) {
    const w = [c.x - eye[0], c.y - eye[1], c.z - eye[2]], along = w[0] * f[0] + w[1] * f[1] + w[2] * f[2];
    if (along <= 0 || along >= L - skipNearM) continue;
    const off = Math.hypot(w[0] - f[0] * along, w[1] - f[1] * along, w[2] - f[2] * along);
    if (off >= c.r) continue;
    // the lens fade is a vertex's (particles.ts nearFade(wpos) at each corner of the card, interpolated across it): a
    // card metres wide beside the lens keeps its corners past the fade and is drawn nearly whole
    const corner = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2] + 2 * c.r * c.r);
    // (a volume puff fades by its centre's distance, against its own size: volumeMedia.ts)
    const fade = c.near ? smooth(c.near[0], c.near[1], Math.hypot(...w)) : smooth(NEAR_FADE_M[0], NEAR_FADE_M[1], corner);
    // (volumeMedia.ts `big`) a low body that fills much of the screen within 12-18 m of the lens thins hard: its radius
    // over the view's half height, at its depth
    const big = c.low ? smooth(0.15, 0.45, c.r / (tanHalf * Math.max(along, 0.5))) * (1 - smooth(12, 18, Math.hypot(...w))) : 0;
    const q = off / c.r, cover = c.a * (c.near ? mediaCover(c.med, q, c.k) : cineCover(c.pool, q, c.u)) * fade * (1 - 0.75 * big);
    through *= 1 - Math.min(0.98, cover);
    if (through < 0.01) break;
  }
  return 1 - through;
}
