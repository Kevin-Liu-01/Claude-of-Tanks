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
// volume layer's own law (its wind: worldWind.ts's fixed lean; its near fade: from the puff's centre, by its size).
// Known gaps: the game layer's other media are not replayed yet — a knockout's (effects.ts destruction: killFireball,
// killDust, dustSurge), a burst's on the ground (groundBurst, craterEjecta) and the hulls' track skirts (trackSkirt) —
// so a veil from those reads short; the lane takes' frames still separate on the muzzle blasts alone (281). The ground
// under a muzzle is snow on SNOW_MAPS and soil elsewhere (the map's classifyTerrain is not in the world model).
// Pure: a scene and a world model in, the cards out (cached per scene).
import { cineRng, cineSeed, debrisBurst, fireball, heBurst, muzzleBlast, shockwave, trackDustPacket } from '../../src/fx/cinematicRecipes.ts';
import { muzzleBlast as mediaMuzzleBlast } from '../../src/fx/blastRecipes.ts';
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
/** The volume media's wind (worldWind.ts FALLBACK_X/Z, m/s) and its near fade (volumeMedia.ts uNearFade: from the
 *  puff's centre, from 0.8 m + a quarter of its size to 3.4 m + 0.6 of it). */
const MEDIA_WIND = [1.6, 0.55], MEDIA_NEAR = [0.8, 3.4], MEDIA_SHEAR_K = 0.03;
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
  const cards = [], snow = SNOW_MAPS.has(scene.map), seed = Number(scene.meta?.seed ?? scene.seed ?? 0) || 0;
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
  const ctxFor = (id, salt) => ({ sink, world, env: { night, nowS: 0 }, rng: cineRng(cineSeed(seed, id, salt)), shift: 0,
    pulse() {}, addEmitter() {}, scorch() {}, shockRing() {} });
  // the game layer's blast context: its media puffs kept as cards (vol), its light, sparks and chunks hide nothing
  const noop = () => {};
  const blastCtx = (id) => {
    const rng = cineRng(cineSeed(seed, id, 21));
    return { rand: rng, groundY: (x, z) => model.heightAt(x, z), tier: 1, distBoost: () => 1,
      m: makeVolumePuff(), k: {}, lp: { pos: [0, 0, 0], vel: [0, 0, 0] }, ls: { pos: [0, 0, 0], vel: [0, 0, 0] }, lj: { pos: [0, 0, 0], vel: [0, 0, 0] },
      chunk: noop, flash: noop, fire: noop, sparks: noop, jet: noop, shockRing: noop, lightPulse: noop, glow: noop,
      media(m) {
        if (!(m.density > 0)) return;
        cards.push({ vol: 1, pool: 'media', b: base + m.birthOffset, x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz, k: m.drag,
          rise: m.rise, windK: m.windK, g: m.grav, life: m.life, s0: m.size0, s1: m.size1, ge: m.growExp, a: m.density,
          fi: m.fadeIn, fo: m.fadeOut, by });
      } };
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
      const tx = MEDIA_WIND[0] * c.windK, tz = MEDIA_WIND[1] * c.windK;
      const y = c.y + c.rise * age + (c.vy - c.rise) * s + 0.5 * c.g * age * age, up = Math.max(0, y - c.y) * MEDIA_SHEAR_K * age * c.windK;
      const size = c.s0 + (c.s1 - c.s0) * (1 - Math.pow(1 - u, Math.max(c.ge, 0.3)));
      const a = c.a * (c.fi > 0 ? smooth(0, c.fi, age) : 1) * (1 - smooth(c.fo, 1, u));
      if (a < 0.01) continue;
      out.push({ x: c.x + tx * age + (c.vx - tx) * s + MEDIA_WIND[0] * up, y, z: c.z + tz * age + (c.vz - tz) * s + MEDIA_WIND[1] * up,
        r: size / 2, a, pool: c.pool, by: c.by, near: [MEDIA_NEAR[0] + 0.25 * size, MEDIA_NEAR[1] + 0.6 * size] });
      continue;
    }
    const u = age / c.life, s = c.k > 1e-4 ? (1 - Math.exp(-c.k * age)) / c.k : age;
    const a = c.a * smooth(0, 0.12, u) * (1 - smooth(0.5, 1, u));
    if (a < 0.01) continue;
    out.push({ x: c.x + c.vx * s, y: c.y + c.vy * s + 0.5 * c.g * age * age, z: c.z + c.vz * s, r: (c.s0 + (c.s1 - c.s0) * u) / 2, a, pool: c.pool, by: c.by });
  }
  return out;
}

/**
 * The veil on a sightline from `eye` to `p` ([x, y, z]): 1 - what the cards between them let through. A card counts
 * where its disc, facing the lens, crosses the line short of `p` by `skipNearM` or more (the hull's own dust round its
 * tracks and the blast at its own muzzle are part of it); its opacity falls from its centre to its rim (the soft card)
 * and with the lens's near fade at its corners.
 */
export function veilOn(alive, eye, p, { skipNearM = 1.5 } = {}) {
  const d = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], L = Math.hypot(...d) || 1, f = d.map((v) => v / L);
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
    const q = off / c.r, cover = c.a * (1 - q * q) * fade;
    through *= 1 - Math.min(0.98, cover);
    if (through < 0.01) break;
  }
  return 1 - through;
}
