/**
 * blastRecipes.ts — explosions, strikes, muzzle blasts and burning columns built from simulated media
 * (destruction-fx lane, 2026-10-07).
 *
 * Every recipe composes a few big coherent media puffs (volumeMedia.ts) with the battle's additive light (flash,
 * fire, sparks, jets: particles.ts) and thrown pieces of the struck material (debrisChunks.ts). The variety keys on
 * the munition class and its charge (sim/munitionBlast.ts, the same catalog that prices the blast in the sim) and on
 * the surface (surfaceLooks.ts):
 *
 *   s = cbrt(charge kg)   — the blast's length scale (125 mm HE 1.5, 152 mm 1.9, the gunship's howitzer 2.7)
 *
 * A burst on the ground is, in order of what the eye reads:
 *   1. the FLASH (additive, two frames) and a short FIREBALL that cools to soot inside the media (explosives only);
 *   2. the dark EJECTA thrown up in a steep cone (dense dark media launched hard that stall and fall back) and the
 *      CHUNKS of the ground on ballistic arcs;
 *   3. one coherent DUST CLOUD: a few big media puffs born together in the burst's footprint that swell fast, slow,
 *      rise a little and drift downwind as one mass, darker while they still carry soil, drying to the dust colour;
 *   4. a low BASE SURGE running out along the ground;
 *   5. for explosives, a pale RESIDUE smoke that lingers over the crater.
 * A kinetic strike (AP, APFSDS, autocannon AP, small arms) has no flash and no fireball: a spurt of soil along the
 * ricochet line, chunks, a small dust puff, sparks on rock and metal.
 *
 * Recipes draw ONLY from the context's seeded stream (C.rand: the effect's own volume media stream, fxStreams.ts fxMediaRng) and
 * write through the context's scratch records: nothing allocates per call.
 */
import type { MunitionClass } from '../sim/destructionEvents.ts';
import type { VolumePuff } from './volumeMedia.ts';
import type { ChunkPiece, ChunkShape } from './debrisChunks.ts';
import {
  BLAST_RESIDUE, linearHex, PROPELLANT, SMOKE_AGED, SOOT, UNDER_SNOW_SOIL, type SurfaceKind,
} from './surfaceLooks.ts';
import type { StrikeLook } from './strikeLooks.ts';
import { trailSpacing } from './trailCadence.ts';
// (EF.12) the earth looks in the map's own ground colour
import { surfaceLook } from './mapPalette.ts';

type Rgb = readonly [number, number, number];
const TAU = Math.PI * 2;

/** The battle pools a recipe may add light with (particles.ts emit options, structurally). */
interface LightPuff {
  pos: [number, number, number]; vel: [number, number, number]; life: number; size0: number; size1: number;
  rot: number; rotVel: number; col0: [number, number, number]; col1: [number, number, number]; alpha: number;
  grav: number; birthOffset: number;
}
interface LightStreak {
  pos: [number, number, number]; vel: [number, number, number]; life: number; width: number; stretch: number;
  grav: number; col: [number, number, number]; alpha: number; seed: number; birthOffset: number;
}
/** An axis-oriented additive cone (particles.ts 'jet'): a shaped charge's jet, a backblast. */
interface LightJet {
  pos: [number, number, number]; axis: [number, number, number]; life: number; width: number; len0: number;
  len1: number; seed: number; col: [number, number, number]; alpha: number; birthOffset: number;
}

export interface BlastContext {
  /** the effect's own volume media stream (effects.ts mediaRand; fxStreams.ts fxMediaRng replays it) */
  rand(): number;
  groundY(x: number, z: number): number;
  media(p: VolumePuff): void;
  chunk(p: ChunkPiece): void;
  flash(o: LightPuff): void;
  fire(o: LightPuff): void;
  sparks(o: LightStreak): void;
  jet(o: LightJet): void;
  /** the pressure ring racing out over the ground (scale x the battle ring) */
  shockRing(x: number, z: number, scaleK: number, alphaK: number, ageS: number): void;
  /** pulse the pooled explosion light (peak x the battle's explosion peak) after delayS, over durS (default: the kill
   *  light's long decay), in its own hue (default: the kill light's orange) */
  lightPulse(x: number, y: number, z: number, peakK: number, delayS: number, durS?: number, hex?: number): void;
  /** the burst's light inside the media round it (volumeMedia glow sources): centre, radius m, peak, duration s */
  glow(x: number, y: number, z: number, radiusM: number, peak: number, durS: number, birthOffset: number): void;
  /** (ac130-fx-228 follow-up) a heavy burst's embers lighting its column at night only. Absent (captures, receipts): none. */
  ember?(x: number, y: number, z: number, radiusM: number, peak: number, durS: number, birthOffset: number): void;
  /** camera-distance size boost (1 inside ~90 m) so far blasts still read */
  distBoost(x: number, y: number, z: number): number;
  /** (the salvo governor) how crowded this burst's patch is with other bursts in the last second (0..1); it records this
   *  burst. Absent (captures, receipts): 0. */
  crowd?(x: number, z: number): number;
  /** 1 on desktop; the phone tier never builds this context */
  readonly tier: number;
  readonly m: VolumePuff;
  readonly k: ChunkPiece;
  readonly lp: LightPuff;
  readonly ls: LightStreak;
  readonly lj: LightJet;
}

const FLASH_WHITE: Rgb = [1, 0.96, 0.86];
const FLASH_ORANGE: Rgb = [1, 0.55, 0.16];
const FIRE_HOT: Rgb = [1, 0.84, 0.5];
const FIRE_DEEP: Rgb = [0.95, 0.32, 0.06];
const SPARK: Rgb = [1, 0.78, 0.45];
/** (round 7c: the ground under a burst lay red) a detonation's light is hotter than a burning hull's */
const BURST_LIGHT_HEX = 0xff9a52;
const _c: [number, number, number] = [0, 0, 0];

function mix3(a: Rgb, b: Rgb, t: number): Rgb {
  _c[0] = a[0] + (b[0] - a[0]) * t; _c[1] = a[1] + (b[1] - a[1]) * t; _c[2] = a[2] + (b[2] - a[2]) * t;
  return _c;
}
/** mix3 into a second scratch: for a call that blends two colours at once (mix3 twice would hand both the same one) */
const _d: [number, number, number] = [0, 0, 0];
function mix3b(a: Rgb, b: Rgb, t: number): Rgb {
  _d[0] = a[0] + (b[0] - a[0]) * t; _d[1] = a[1] + (b[1] - a[1]) * t; _d[2] = a[2] + (b[2] - a[2]) * t;
  return _d;
}
/** two more scratches for colours a recipe holds across its loops (a burst's smoke at birth and aged); each component is
 *  read before it is written, so a mix may take its own scratch as `a` */
const _e: [number, number, number] = [0, 0, 0];
const _f: [number, number, number] = [0, 0, 0];
const _g: [number, number, number] = [0, 0, 0];
const _h: [number, number, number] = [0, 0, 0];
const _col: [number, number, number] = [0, 0, 0];
/** (ac130-fx-228 r3, the r5 blind critic 4 at a matched 300 m: the gunship's 152 mm "too short, no column" — its smoke was
 *  there for seconds but too thin to read as a column through the steep lens) the gunship class's heavy rounds (the
 *  starburst on the ground; a heavy charge of HEAVY_COLUMN_MIN_KG and up on a hull) stand a denser column: more puffs, a
 *  fuller density, born darker with the charge's soot. Every other burst's smoke is unchanged. */
const HEAVY_COLUMN_N = 24, HEAVY_HULL_COLUMN_N = 18, HEAVY_COLUMN_DENSITY = 0.92, HEAVY_COLUMN_SOOT = 0.3, HEAVY_COLUMN_MIN_KG = 8;
/** (ac130-fx-228 follow-up, the coordinator: the night 152 mm column "fades within 1.5 s ... light it so it reads at night")
 *  the same heavy rounds' embers light their column from the burning ground at night (volumeMedia ember: the night level
 *  only): reaching EMBER_REACH_D of the fireball's width round a point EMBER_HEIGHT_D up it, for EMBER_S seconds */
const EMBER_PEAK = 0.35, EMBER_S = 4.5, EMBER_REACH_D = 1.8, EMBER_HEIGHT_D = 1.0;
function mixInto(out: [number, number, number], a: Rgb, b: Rgb, t: number): Rgb {
  out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}

// ---- record setters (each recipe sets every field group, so nothing carries over between emits) ----------------

function place(m: VolumePuff, x: number, y: number, z: number, birthOffset: number): void {
  m.x = x; m.y = y; m.z = z; m.birthOffset = birthOffset;
}
function move(m: VolumePuff, vx: number, vy: number, vz: number, drag: number, rise: number, windK: number, grav: number): void {
  m.vx = vx; m.vy = vy; m.vz = vz; m.drag = drag; m.rise = rise; m.windK = windK; m.grav = grav;
}
function shape(m: VolumePuff, life: number, size0: number, size1: number, growExp: number, R: () => number, spin = 0.12): void {
  m.life = life; m.size0 = size0; m.size1 = size1; m.growExp = growExp;
  m.rot = (R() - 0.5) * 0.7; m.spin = (R() - 0.5) * spin;
}
function look(m: VolumePuff, c0: Rgb, c1: Rgb, density: number, fadeIn: number, fadeOut: number): void {
  m.r0 = c0[0]; m.g0 = c0[1]; m.b0 = c0[2]; m.r1 = c1[0]; m.g1 = c1[1]; m.b1 = c1[2];
  m.density = density; m.fadeIn = fadeIn; m.fadeOut = fadeOut;
}
function book(m: VolumePuff, medium: 'billow' | 'burst', R: () => number, playSeconds: number, startFrame = 0): void {
  m.medium = medium; m.variant = Math.floor(R() * 4); m.mirror = R() < 0.5; m.playSeconds = playSeconds;
  m.startFrame = startFrame; m.aspect = 1;
}
/** A card wider than tall (a skirt of dust lying on the ground) or taller than wide (a jet of soil), held near level. */
function card(m: VolumePuff, aspect: number, R: () => number, tilt = 0.08): void {
  m.aspect = aspect; m.rot = (R() - 0.5) * tilt * 2; m.spin = (R() - 0.5) * 0.02;
}
function heat(m: VolumePuff, h: number, cool: number): void { m.heat = h; m.cool = cool; }

function lightPuff(C: BlastContext, pool: 'flash' | 'fire', x: number, y: number, z: number, vx: number, vy: number,
  vz: number, life: number, size0: number, size1: number, c0: Rgb, c1: Rgb, alpha: number, grav: number,
  birthOffset: number): void {
  const b = C.lp;
  b.pos[0] = x; b.pos[1] = y; b.pos[2] = z; b.vel[0] = vx; b.vel[1] = vy; b.vel[2] = vz;
  b.life = life; b.size0 = size0; b.size1 = size1; b.rot = C.rand() * TAU; b.rotVel = (C.rand() - 0.5) * 2;
  b.col0[0] = c0[0]; b.col0[1] = c0[1]; b.col0[2] = c0[2]; b.col1[0] = c1[0]; b.col1[1] = c1[1]; b.col1[2] = c1[2];
  b.alpha = alpha; b.grav = grav; b.birthOffset = birthOffset;
  if (pool === 'flash') C.flash(b); else C.fire(b);
}

function sparkSpray(C: BlastContext, x: number, y: number, z: number, nx: number, ny: number, nz: number, count: number,
  speed: number, cone: number, life: number, width: number, birthOffset: number, col: Rgb = SPARK, grav = -18): void {
  const s = C.ls;
  const R = C.rand;
  // a basis around the normal
  let ux = -nz, uy = 0, uz = nx;
  if (ux * ux + uz * uz < 1e-4) { ux = 1; uy = 0; uz = 0; }
  const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  const wx = ny * uz - nz * uy, wy = nz * ux - nx * uz, wz = nx * uy - ny * ux;
  for (let i = 0; i < count; i++) {
    const a = R() * TAU, t = R() * cone, st = Math.sin(t), ct = Math.cos(t);
    const v = speed * (0.45 + R() * 0.8);
    const dx = nx * ct + (ux * Math.cos(a) + wx * Math.sin(a)) * st;
    const dy = ny * ct + (uy * Math.cos(a) + wy * Math.sin(a)) * st;
    const dz = nz * ct + (uz * Math.cos(a) + wz * Math.sin(a)) * st;
    s.pos[0] = x; s.pos[1] = y; s.pos[2] = z;
    s.vel[0] = dx * v; s.vel[1] = dy * v; s.vel[2] = dz * v;
    s.life = life * (0.5 + R() * 0.8); s.width = width * (0.6 + R() * 0.8); s.stretch = 0.03;
    s.grav = grav; s.col[0] = col[0]; s.col[1] = col[1]; s.col[2] = col[2]; s.alpha = 0.5 + R() * 0.5;
    s.seed = R(); s.birthOffset = birthOffset - R() * 0.04;
    C.sparks(s);
  }
}

function chunk(C: BlastContext, shapeId: ChunkShape, x: number, y: number, z: number, vx: number, vy: number, vz: number,
  scale: number, col: Rgb, life: number, heatK: number, birthOffset: number): void {
  const k = C.k;
  const R = C.rand;
  k.shape = shapeId; k.x = x; k.y = y; k.z = z; k.birthOffset = birthOffset;
  k.vx = vx; k.vy = vy; k.vz = vz; k.life = life;
  k.ax = R() - 0.5; k.ay = R() - 0.5; k.az = R() - 0.5; k.spin = 6 + R() * 14;
  k.scale = scale; k.groundY = C.groundY(x, z); k.drag = 0.25;
  const tint = 0.8 + R() * 0.4;
  k.r = col[0] * tint; k.g = col[1] * tint; k.b = col[2] * tint; k.heat = heatK; k.seed = R();
  C.chunk(k);
}

// ---------------------------------------------------------------------------------------------------------------
// (FX lane 10-15, the owner's FX-05: "more variety of explosions ... esp from like the ac 130 and drones and missiles")
// each weapon's own signature over the burst its class and charge already draw — the flash's shape, what it throws, its
// smoke and (craterMarks.ts) the mark it leaves — so the gunship's shell, a drone's warhead and a tandem ATGM read apart
// from a tank's HE and from each other:
//   - the GUNSHIP'S HOWITZER (and its missile, and any heavy HE plunging in): a flat starburst of light racing out along
//     the ground, the soil thrown out in low radial rays, the casing's fragments streaking out near the horizontal, a cap
//     rolling out at the column's top; a rayed crater;
//   - a DRONE'S WARHEAD: a small sharp pop, then its battery's cells burning white in a crackle of little fires and white
//     sparks for most of a second, the frame's carbon arms and props thrown, a pale low smoke; a pocked scorch with a
//     melted black patch;
//   - a TANDEM ATGM: two flashes a beat apart (the precursor, then the main charge), the molten liner splashing back out
//     of the hole along the jet, the missile's fins and motor tube thrown back up its line, a cleaner white-grey spike;
//     the shaped charge's star.
// Tank HE keeps its dark earth fountain and grey-brown cloud. Everything draws from the context's seeded stream.
// ---------------------------------------------------------------------------------------------------------------

/** A tandem warhead's precursor fires this long before its main charge: two flashes, three frames apart. */
export const TANDEM_DELAY_S = 0.05;
/** a shaped charge's liner, molten copper */
const MOLTEN: Rgb = [1, 0.6, 0.28];
/** a drone battery's burning cells, white-hot, and the orange they cool to */
const LITHIUM: Rgb = [1, 0.93, 0.78];
const LITHIUM_COOL: Rgb = [1, 0.6, 0.3];
/** a heavy shell's casing fragments, hot */
const FRAG_HOT: Rgb = [1, 0.72, 0.42];
/** a drone's frame: carbon arms, props and plastic */
const CARBON: Rgb = [0.03, 0.03, 0.032];
/** a missile's olive airframe: its fins and its motor tube */
const MISSILE_SKIN: Rgb = [0.07, 0.075, 0.06];
/** the pale smoke of burning cells */
const BATTERY_SMOKE: Rgb = [0.5, 0.5, 0.49];

/** A tandem warhead's precursor: a small flash and a few molten sparks a beat before the main charge. */
function tandemPrecursor(C: BlastContext, x: number, y: number, z: number, size: number, dk: number, bo: number): void {
  lightPuff(C, 'flash', x, y, z, 0, 0.3, 0, 0.035, 0.3 * size * dk, 0.55 * size * dk, FLASH_WHITE, FLASH_ORANGE, 0.5, 0, bo);
  sparkSpray(C, x, y, z, 0, 1, 0, 6, 14, 1.2, 0.2, 0.02, bo, MOLTEN, -12);
}

/**
 * A missile's own remains at its strike: the molten liner splashing back out of the hole along the jet's axis
 * (ax, ay, az: out of the hole), the airframe's fins and its motor tube thrown back up that line.
 */
function missileRemains(C: BlastContext, x: number, y: number, z: number, ax: number, ay: number, az: number, s: number,
  dk: number, bo: number): void {
  const R = C.rand;
  sparkSpray(C, x, y + 0.2, z, ax, ay, az, 26, 26 * Math.sqrt(s), 0.4, 0.55, 0.024, bo, MOLTEN, -12);
  for (let i = 0; i < 5; i++) {
    const v = 4 + R() * 6;
    const sx = (R() - 0.5) * 0.9, sz = (R() - 0.5) * 0.9;
    chunk(C, i === 0 ? 'stone' : 'sheet', x + ax * 0.3, y + 0.4, z + az * 0.3, (ax + sx) * v, (Math.max(0.3, ay) + 0.5) * v,
      (az + sz) * v, (i === 0 ? 0.12 : 0.07 + R() * 0.05) * dk, MISSILE_SKIN, 16 + R() * 6, i === 0 ? 0.55 : 0.15,
      bo + 0.01 + R() * 0.02);
  }
}

/**
 * A drone's warhead set off its battery: the cells burn white for most of a second (a crackle of small fires and white
 * sparks round the strike), the frame's carbon arms and props are thrown (two motors glowing), and the cells' pale smoke
 * rises low. (nx, ny, nz): the surface's outward normal.
 */
function droneRemains(C: BlastContext, x: number, y: number, z: number, nx: number, ny: number, nz: number, dk: number,
  bo: number): void {
  const R = C.rand;
  const m = C.m;
  for (let i = 0; i < 9; i++) {
    const a = R() * TAU, r = 0.2 + R() * 1.1;
    lightPuff(C, 'fire', x + Math.cos(a) * r + nx * 0.2, y + 0.15 + R() * 0.3 + ny * 0.2, z + Math.sin(a) * r + nz * 0.2,
      (R() - 0.5) * 0.6, 0.6 + R() * 0.8, (R() - 0.5) * 0.6, 0.16 + R() * 0.2, 0.18 * dk, (0.35 + R() * 0.25) * dk,
      LITHIUM, LITHIUM_COOL, 0.85, 0.6, bo + 0.08 + R() * 0.85);
  }
  for (let k = 0; k < 3; k++) {
    sparkSpray(C, x + nx * 0.2, y + 0.2 + ny * 0.2, z + nz * 0.2, nx, ny, nz, 6, 7, 1.0, 0.35, 0.016, bo + 0.15 + 0.25 * k,
      LITHIUM, -9);
  }
  for (let i = 0; i < 10; i++) {
    const a = R() * TAU, up = 0.25 + R() * 0.5, v = 3 + R() * 6;
    chunk(C, i % 3 === 0 ? 'splinter' : 'sheet', x, y + 0.3, z, Math.cos(a) * (1 - up) * v + nx * 2, up * v + 1.5,
      Math.sin(a) * (1 - up) * v + nz * 2, (0.05 + R() * 0.08) * dk, CARBON, 14 + R() * 8, i < 2 ? 0.7 : 0, bo + R() * 0.03);
  }
  for (let i = 0; i < 3; i++) {
    place(m, x + (R() - 0.5) * 0.8 + nx * 0.3, y + 0.3 + ny * 0.3, z + (R() - 0.5) * 0.8 + nz * 0.3, bo + 0.2 + i * 0.25);
    move(m, (R() - 0.5) * 0.4, 0.5 + R() * 0.4, (R() - 0.5) * 0.4, 1.2, 0.5 + R() * 0.3, 0.9, 0);
    const life = 5 + R() * 2;
    shape(m, life, 0.4 * dk, (1.8 + R() * 0.8) * dk, 2.0, R);
    look(m, BATTERY_SMOKE, SMOKE_AGED, 0.4, 0.15, 0.5);
    book(m, 'billow', R, life);
    heat(m, 0, 1);
    C.media(m);
  }
}

/**
 * A heavy shell plunging into the ground (the gunship's howitzer and missile; heavy HE from above): a flat starburst of
 * light racing out along the ground, the casing's fragments streaking out near the horizontal, the soil thrown out in
 * low radial rays (three puffs a ray along one bearing), and, as the column stalls, a cap rolling out at its top. A
 * crowded patch (a barrage) throws fewer rays.
 */
function plungeStarburst(C: BlastContext, x: number, by: number, z: number, D: number, s: number, sq: number,
  vTop: number, ejecta: Rgb, heightK: number, smokeC0: Rgb, smokeAged: Rgb, dk: number, bo: number, crowd: number): void {
  const R = C.rand;
  const m = C.m;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + (R() - 0.5) * 0.5, v = 34 * sq;
    lightPuff(C, 'flash', x + Math.cos(a) * 0.25 * D, by + 0.2 + 0.1 * D, z + Math.sin(a) * 0.25 * D, Math.cos(a) * v, 0.5,
      Math.sin(a) * v, 0.07, 0.35 * D * dk, 0.7 * D * dk, FLASH_WHITE, FLASH_ORANGE, 0.5, 0, bo);
  }
  // the casing's fragments: six sprays round the strike, each about a bearing just over the horizontal
  const fragN = Math.round(5 + s);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + (R() - 0.5) * 0.6;
    sparkSpray(C, x, by + 0.5, z, Math.cos(a) * 0.98, 0.2, Math.sin(a) * 0.98, fragN, 62, 0.55, 0.4, 0.022, bo, FRAG_HOT, -9);
  }
  const rays = Math.max(4, Math.round(10 * (1 - 0.6 * crowd)));
  for (let k = 0; k < rays; k++) {
    const a = (k / rays) * TAU + (R() - 0.5) * 0.45;
    const tilt = 0.16 + 0.22 * R();
    for (let j = 0; j < 3; j++) {
      const v = (14 + 7 * j + 3 * R()) * Math.sqrt(sq) * heightK;
      place(m, x + Math.cos(a) * 0.3 * s, by + 0.25, z + Math.sin(a) * 0.3 * s, bo + 0.01 + 0.015 * j);
      move(m, Math.cos(a) * Math.cos(tilt) * v, Math.sin(tilt) * v + 2, Math.sin(a) * Math.cos(tilt) * v, 1.9, 0, 0.3, -9.8);
      const life = 1.2 + R() * 0.5;
      const size1 = (0.9 + 0.35 * j + R() * 0.4) * Math.pow(s, 0.8) * dk;
      shape(m, life, size1 * 0.35, size1, 2.6, R);
      const c0 = mixInto(_h, ejecta, SOOT, 0.25);
      look(m, c0, mix3(c0, smokeAged, 0.45), 1.0, 0.0, 0.55);
      book(m, 'burst', R, life, 1);
      heat(m, 0, 1);
      C.media(m);
    }
  }
  const capH = 0.38 * vTop;
  const capN = Math.max(3, Math.round(6 * (1 - 0.5 * crowd)));
  for (let i = 0; i < capN; i++) {
    const a = (i / capN) * TAU + (R() - 0.5) * 0.8;
    place(m, x + Math.cos(a) * 0.6 * s, by + capH * (0.85 + 0.25 * R()), z + Math.sin(a) * 0.6 * s, bo + 0.8 + R() * 0.4);
    const out = (2.6 + 1.4 * R()) * sq;
    move(m, Math.cos(a) * out, 0.5 + R() * 0.4, Math.sin(a) * out, 0.9, 0.35, 0.95, 0);
    const life = 10 + R() * 3;
    const size1 = (4.6 + 1.6 * R()) * s * dk;
    shape(m, life, size1 * 0.4, size1, 2.4, R);
    look(m, mix3b(smokeC0, SOOT, 0.2), smokeAged, 0.9, 0.08, 0.4);
    book(m, 'billow', R, life);
    heat(m, 0, 1);
    C.media(m);
  }
}

/** The blast's length scale from its charge: cbrt(kg), floored for the smallest explosive rounds. */
export function blastScale(chargeKg: number): number {
  return Math.max(0.3, Math.cbrt(Math.max(0, chargeKg)));
}

/** Explosive classes detonate (flash, fireball, residue); the rest strike. */
export function isExplosive(munition: MunitionClass): boolean {
  return munition !== 'small_arms' && munition !== 'autocannon_ap' && munition !== 'kinetic' && munition !== 'smoke';
}

// ---------------------------------------------------------------------------------------------------------------
// A burst on the ground
// ---------------------------------------------------------------------------------------------------------------

interface GroundBurstInput {
  x: number; y: number; z: number;
  munition: MunitionClass;
  chargeKg: number;
  surface: SurfaceKind;
  birthOffset?: number;
  /** the round's travel direction (unit) when known: a shaped charge's jet flashes back along it */
  dx?: number; dy?: number; dz?: number;
  /** (ac130-fx-228 r3) the earth only: no flash, fireball, light or fireball smoke (a heavy charge bursting on a hull that
   *  sits on this ground draws those itself, heavyHullBurst) — the fountain, the column, the clods, the dust and the ring */
  earthOnly?: boolean;
  /** (ac130-fx-228 r3) the patch's crowding the caller already recorded (its own burst counted once with the governor) */
  crowd?: number;
}

/**
 * An explosive burst on (or just above) the ground. Round 7 (wave 276: "the 1.2 kg FPV, the 3.4 kg ATGM and the 125 mm
 * HE look nearly identical", thrown soil "a vertical chain of separate brown balls", debris "flat unlit black squares",
 * "a ring of haystack puffs", "a flat orange glow wash on the ground for 800 ms"): each munition class has its own
 * birth, sized by its charge —
 *   - a shaped charge (FPV, ATGM, HEAT): a bright jet out of the hole and a sharp, narrow spike of dark smoke and fine
 *     soil driven up its line; it digs little and throws little dust;
 *   - HE: a dense dark fountain of earth in a cone;
 *   - the heavy rounds (152 mm, missiles, rockets): a big dark column, a shock ring, twice the earth.
 * The thrown soil is mostly real clods (lit, in the soil's colour, drawn out along their flight) that arc and fall back
 * within a second or two and lie where they land; the media are the fine soil, the smoke and the dust: many small
 * overlapping puffs filling the fountain (never a few stretched cards stacked up a column), one dust cloud, and a thin
 * ring racing out along the ground. The fireball is the charge's own (~3.9 kg^0.32 m across) and brief; its light lies on
 * the ground for ~0.2 s and glows inside the burst's own medium for a moment. Water bursts go to waterBurst.
 */
export function groundBurst(C: BlastContext, I: GroundBurstInput): void {
  if (I.surface === 'water') { waterBurst(C, I); return; }
  const L = surfaceLook(I.surface);
  const R = C.rand;
  const m = C.m;
  // (FX-05) a tandem ATGM's main charge a beat after its precursor
  const tandem = I.munition === 'atgm';
  const bo0 = I.birthOffset ?? 0;
  const bo = bo0 + (tandem ? TANDEM_DELAY_S : 0);
  const kg = Math.max(0.05, I.chargeKg);
  const s = blastScale(kg);
  const sq = Math.sqrt(s);
  const gy = C.groundY(I.x, I.z);
  const by = Math.max(I.y, gy);
  const dk = C.distBoost(I.x, by, I.z);
  const shaped = I.munition === 'heat' || I.munition === 'atgm' || I.munition === 'drone_fpv';
  const fpv = I.munition === 'drone_fpv';
  const heavy = I.munition === 'howitzer' || I.munition === 'missile' || I.munition === 'rocket';
  const thermobaric = I.munition === 'rocket';
  const hard = I.surface === 'rock' || I.surface === 'concrete' || I.surface === 'metal';
  // (FX-05) the gunship's howitzer and missile, and any heavy HE plunging in from above: the starburst
  const plunge = I.dy !== undefined && (I.dy ?? 0) < -0.55;
  const starburst = !I.earthOnly && (I.munition === 'howitzer' || I.munition === 'missile') && (kg >= 8 || plunge);
  const dustK = L.dustK * (shaped ? 0.6 : 1);
  // the fireball's width: an open-air TNT fireball is ~3.9 kg^0.32 m across (the drone's 1.2 kg ~4 m, the 125 mm's
  // 3.5 kg ~5.8 m, the gunship's 20 kg ~10 m); a shaped charge's explosive drives its jet, its ball is smaller
  const D = 3.9 * Math.pow(kg, 0.32) * (shaped ? 0.7 : 1) * (thermobaric ? 1.35 : 1);
  if (tandem) tandemPrecursor(C, I.x, by + 0.25 * D, I.z, D, dk, bo0);
  if (heavy || s >= 1.6) C.shockRing(I.x, I.z, 0.5 + 0.38 * s, Math.min(1.3, 0.55 + 0.28 * s), Math.max(0, -bo));

  // 1. the flash and the fireball. (fx 8, the blind critics after 7d/7e: "a hard white sprite birth flash over a flat
  // orange ground disc that still glows at 0.5 s"; DVIDS 954922: the charge's dome is white-hot on the event frame,
  // full and orange a frame later, and by +0.3 s only an orange heart is left inside grey smoke) the dome IS the
  // fireball medium: born white-hot at most of the charge's width, cooling to an orange heart within two frames and to
  // soot inside a third. The additive flash is only the air's glow round the dome — soft, dim, gone within a frame —
  // and the additive fire is a few small tongues at the heart (never a sprite pair over the dome)
  if (!I.earthOnly) lightPuff(C, 'flash', I.x, by + 0.45 * D, I.z, 0, 0.6, 0, 0.07, 1.0 * D * dk, 1.45 * D * dk, FLASH_WHITE,
    FLASH_ORANGE, 0.42, 0, bo);
  const fireN = I.earthOnly ? 0 : shaped ? 1 : heavy ? 3 : 2;
  for (let i = 0; i < fireN; i++) {
    const a = R() * TAU, v = (1.5 + R() * 2) * sq;
    lightPuff(C, 'fire', I.x + Math.cos(a) * 0.08 * D, by + 0.3 * D, I.z + Math.sin(a) * 0.08 * D,
      Math.cos(a) * v, v * 0.8 + 1, Math.sin(a) * v, 0.12 + R() * 0.05, 0.2 * D * dk, (0.38 + R() * 0.1) * D * dk,
      FIRE_DEEP, FIRE_DEEP, 0.55, 1.5, bo + 0.01);
  }
  const ballN = I.earthOnly ? 0 : thermobaric ? 5 : heavy ? 4 : shaped ? 2 : 3;
  // (fx 8) the fireball's own soot is the burst's smoke, not a brown ball of soil beside it
  const ballC0: Rgb = SOOT;
  for (let i = 0; i < ballN; i++) {
    const a = R() * TAU;
    place(m, I.x + Math.cos(a) * 0.1 * D, by + (0.22 + 0.16 * R()) * D, I.z + Math.sin(a) * 0.1 * D, bo - 0.01);
    move(m, Math.cos(a) * 0.8 * D, (0.8 + R() * 0.6) * D * (shaped ? 1.4 : 1), Math.sin(a) * 0.8 * D, 3.4,
      thermobaric ? 1.6 : 0.55, 0.5, 0);
    const life = thermobaric ? 3.0 + R() * 0.6 : 1.5 + R() * 0.5;
    // born near its full width: the dome is full on the event frame and a frame later
    shape(m, life, 0.62 * D * dk, (0.95 + 0.2 * R()) * D * dk, 5, R);
    look(m, ballC0, mix3(ballC0, SMOKE_AGED, 0.35), 0.95, 0.0, 0.5);
    book(m, 'billow', R, life);
    // white-hot on the event frame (the blackbody ramp's top), an orange heart at +0.1 s, soot by +0.3 s; the
    // thermobaric rocket's ball rolls on
    // (HE look v2: "nothing peach or orange after ~0.3 s except embers") the thermobaric ball's heat no longer rolls on
    // for a second and a half: an orange heart to ~0.3 s like every other burst's
    heat(m, thermobaric ? 1.45 : 1.55, thermobaric ? 6 : shaped ? 11 : heavy ? 7 : 9);
    C.media(m);
  }
  // the light: on the ground for a moment (a bright ground takes far less of it) and inside the burst's own medium for
  // a moment — (fx 8) brief and dim enough that no orange disc stands on the ground or over the sheet after the flash
  const albedoK = I.surface === 'snow' ? 0.3 : I.surface === 'sand' ? 0.5 : hard ? 0.6 : 1;
  if (!I.earthOnly) {
    C.lightPulse(I.x, by + 0.6 * D, I.z, Math.min(0.45, 0.15 + 0.09 * s) * albedoK, 0, heavy ? 0.2 : shaped ? 0.1 : 0.13,
      BURST_LIGHT_HEX);
    C.glow(I.x, by + 0.45 * D, I.z, 0.9 * D, heavy ? 0.6 : shaped ? 0.4 : 0.5, heavy ? 0.24 : shaped ? 0.12 : 0.16, bo);
    if (starburst) C.ember?.(I.x, by + EMBER_HEIGHT_D * D, I.z, EMBER_REACH_D * D * dk, EMBER_PEAK, EMBER_S, bo);
  }

  // 1b. (round 7c, DVIDS 954922: by +0.3 s the fireball is inside its own smoke, a lobed grey-brown cloud that keeps
  // climbing on its heat for seconds, leaning downwind and thinning; b8a's stopped as a tan haystack on the ground) the
  // explosive's smoke: puffs born out of the cooling fireball and driven up by its heat, the upper ones faster so the
  // cloud stretches into a lobed column, each glowing a moment at its heart
  // (7d: separate blue-grey lobes from ~2.4 s) more, smaller puffs overlapping into one lobed mass
  // (the salvo governor, the EF.03 cost: a 24-rocket salvo's clouds cost +1.4 ms presented at its peak) a burst landing in
  // a 25 m cell that already took two in the same second pools its cloud into the salvo's: up to 70 % fewer bodies, each
  // up to 35 % larger and a quarter shorter-lived, so the salvo's smoke keeps its mass with far fewer overlapping cards;
  // a lone burst (and a pair) is untouched. Decided by burst count, never by frame time.
  const crowd = I.crowd ?? (C.crowd ? C.crowd(I.x, I.z) : 0);
  const smokeN = I.earthOnly ? 0 : Math.max(3, Math.round((starburst ? HEAVY_COLUMN_N : thermobaric || heavy ? 16 : shaped ? 6 : 14)
    * (1 - 0.7 * crowd)));
  const crowdSize = 1 + 0.35 * crowd, crowdLife = 1 - 0.25 * crowd;
  // (on snow, the dark soil it throws from under the snow: HE on snow is dark smoke over white powder)
  const snowy = I.surface === 'snow';
  const soilC = snowy ? UNDER_SNOW_SOIL : L.ejecta;
  // (wave 293 and the critics after 7d/7e: "the HE cloud splitting into brown balls and separate blue-grey balls") ONE
  // palette for every smoke puff of the burst — the explosive's, the column's fine soil, the shaped charge's spike —
  // born a dark grey-brown (the explosive's grey residue with the soil in it) and ageing to one warm grey
  // (fx 8i, wave 334a, both critics: "the caramel cloud never greys or thins") the soil's share is a tint, not the body:
  // the explosive's grey residue carries it, and it ages to a neutral grey (DVIDS 954922's cloud is grey by +2 s)
  // (fx 8j, the wave builder at 354b's pack: 8i's cloud "dark brown-black with blue-grey fringes at 2.4-8.4 s"; DVIDS
  // 954922's cloud is a mid grey, lighter than the treeline, its darkest at the core) the explosive's grey residue is
  // the body and the soot only darkens it: born a dark mid grey, ageing to a light grey; the dark heart is the
  // fireball's own soot and the earth column's soil inside it
  // (FX-05) a drone's small warhead leaves a paler grey puff and a tandem ATGM's octol a cleaner grey column than a gun's
  // shaped charge (still the dark smoke out of a fireball: volumeMedia.selftest's law)
  const smokeC0: Rgb = fpv ? mixInto(_e, mixInto(_e, SOOT, BLAST_RESIDUE, 0.85), soilC, 0.06)
    : tandem ? mixInto(_e, mixInto(_e, SOOT, BLAST_RESIDUE, 0.78), soilC, 0.1)
    : shaped || thermobaric ? mixInto(_e, mixInto(_e, SOOT, BLAST_RESIDUE, 0.45), soilC, 0.12)
    : mixInto(_e, mixInto(_e, BLAST_RESIDUE, SOOT, 0.25), soilC, 0.12);
  let smokeAged: Rgb = snowy ? mixInto(_f, SMOKE_AGED, soilC, 0.12)
    : mixInto(_f, SMOKE_AGED, L.dust, 0.08);
  // (HE look v2, the coordinator: "overlapping bursts must not merge into one big orange blob ... have pooled bodies take
  // the dust look rather than the fire look") a pooled burst's cloud (the governor's fewer, larger bodies) is the ground's
  // own dust thrown up by the salvo, not the explosive's dark smoke: up to 70 % of the way to the earth look
  let cloudC0: Rgb = smokeC0;
  if (crowd > 0) {
    cloudC0 = mixInto(_g, smokeC0, mixInto(_h, L.ejecta, L.dust, 0.55), 0.7 * crowd);
    smokeAged = mixInto(_f, smokeAged, L.dust, 0.7 * crowd);
  }
  for (let i = 0; i < smokeN; i++) {
    const u = (i + R()) / smokeN;
    const a = R() * TAU, r = R() * 0.3 * D;
    place(m, I.x + Math.cos(a) * r, by + (0.2 + 0.5 * u) * D, I.z + Math.sin(a) * r, bo + 0.04 + 0.1 * u);
    const lift = (2.2 + 2.4 * u) * sq * (heavy ? 1.3 : 1) * (shaped ? 0.8 : 1);
    // (wave 293) it billows outward as it climbs, not up a chimney; (fx 8) wider, so the lobes swell into one mass
    const out = (2.0 + 2.6 * R()) * sq;
    // (fx 8: the split) every puff climbs at nearly one rate and takes one share of the wind, so the cloud rises and
    // leans as one lobed mass through +4 s instead of its upper puffs sailing off downwind as a second cloud
    move(m, Math.cos(a) * out, lift, Math.sin(a) * out, 1.3, (0.42 + 0.14 * u) * Math.sqrt(sq), 0.85, 0);
    // (DVIDS 954922: still a thin grey cloud drifting high at +7 s) it thins out over ten seconds or so
    const life = (9 + 4 * R()) * (heavy ? 1.3 : 1) * (shaped ? 0.8 : 1) * crowdLife;
    // (wave 293 and fx 8: the real cloud has grown about eight-fold in area by +2 s) born at a third of the fireball's
    // width and swelling fast: most of its growth in its first two seconds
    shape(m, life, 0.4 * D * dk, (1.6 + 0.4 * u + 0.35 * R()) * D * dk * crowdSize, 6, R);
    // (fx 8i: "never thins") its erosion starts at a third of its life (~3-4 s), so the cloud thins as it climbs
    // (8j) a body you see into at its edges, not a wall: a little thinner
    look(m, starburst ? mixInto(_col, cloudC0, SOOT, HEAVY_COLUMN_SOOT) : cloudC0, smokeAged, starburst ? HEAVY_COLUMN_DENSITY : 0.78,
      0.0, 0.33);
    book(m, 'billow', R, life);
    heat(m, 0.3, 4.5);
    C.media(m);
  }

  // 2a. a shaped charge's spike: the jet flashes out of the hole it drilled (back along the round's line; straight up when
  // the line is unknown), and dark smoke and fine soil are driven up that line in a tight cone — many small puffs
  // launched together at continuous speeds, so they fill one narrow column from the ground to its top and stall there
  if (shaped) {
    let ax = 0, ay = 1, az = 0;
    if (I.dx !== undefined) {
      const jl = Math.hypot(I.dx ?? 0, I.dy ?? 0, I.dz ?? 0) || 1;
      ax = -(I.dx ?? 0) / jl; ay = Math.abs((I.dy ?? 0) / jl) * 0.6 + 0.4; az = -(I.dz ?? 0) / jl;
      const al = Math.hypot(ax, ay, az) || 1;
      ax /= al; ay /= al; az /= al;
    }
    const j = C.lj;
    j.pos[0] = I.x; j.pos[1] = by + 0.15; j.pos[2] = I.z;
    j.axis[0] = ax; j.axis[1] = ay; j.axis[2] = az;
    j.life = 0.14; j.width = (fpv ? 0.35 : 0.5) * s * dk; j.len0 = 0.8; j.len1 = (fpv ? 5 : 8) * s * dk; j.seed = R();
    j.col[0] = 1; j.col[1] = 0.92; j.col[2] = 0.7; j.alpha = 1; j.birthOffset = bo;
    C.jet(j);
    // (FX-05) the tandem ATGM's liner splashing back out of its hole along the jet, its airframe thrown back up its line
    if (tandem) missileRemains(C, I.x, by, I.z, ax, ay, az, s, dk, bo);
    // the spike rises nearly straight up, leaning a little back along the round's line (the jet's flash is the line)
    ax *= 0.3; az *= 0.3; ay = 1;
    const sl = Math.hypot(ax, ay, az);
    ax /= sl; ay /= sl; az /= sl;
    // a basis round the spike's axis
    let ux = -az, uz = ax, uy = 0;
    if (ux * ux + uz * uz < 1e-4) { ux = 1; uz = 0; }
    const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const wx = ay * uz - az * uy, wy = az * ux - ax * uz, wz = ax * uy - ay * ux;
    // (b8: a chain of separate grey balls) bigger puffs, launched closer in speed, overlap from the ground to the top
    // (round 7c, b8a: still a string of beads) twice as many, larger: their dark hearts merge into one jet
    // (fx 8, the critics after 7d/7e: "the ATGM plume a rigid narrow column of stacked brown lumps") the jet still drives
    // the spike up a narrow line, but it is a turbulent plume: its puffs are born spread across the hole and staggered
    // over the first tenth of a second (never one stack launched on one beat), swell fast so their union is one
    // ragged body within a second, lean off with the wind as they stall, and the column's top spreads out
    const spikeN = fpv ? 14 : 20;
    const vMax = (fpv ? 22 : 30) * sq * L.heightK;
    for (let i = 0; i < spikeN; i++) {
      const u = (i + R()) / spikeN;
      const tilt = R() * 0.09, az2 = R() * TAU, st = Math.sin(tilt), ct = Math.cos(tilt);
      const dxs = ax * ct + (ux * Math.cos(az2) + wx * Math.sin(az2)) * st;
      const dys = ay * ct + (uy * Math.cos(az2) + wy * Math.sin(az2)) * st;
      const dzs = az * ct + (uz * Math.cos(az2) + wz * Math.sin(az2)) * st;
      const v = vMax * (0.42 + 0.58 * u) * (0.9 + 0.2 * R());
      const off = (0.35 + 0.5 * u) * s;
      place(m, I.x + (R() - 0.5) * off, by + 0.25 + R() * 0.4, I.z + (R() - 0.5) * off, bo + R() * 0.1);
      move(m, dxs * v, dys * v, dzs * v, 2.8, 0.3, 0.9, -2.5);
      // (wave 293: "a man's width across that stops growing") it keeps swelling all its life, most of it early
      const life = 5.0 + R() * 2.0;
      const size1 = (2.8 + 2.0 * u + R() * 0.8) * s * dk;
      shape(m, life, size1 * 0.32, size1, 2.2, R);
      // dense enough that no sky shows through (b8: thin puffs read blue-grey); the burst's one grey-brown
      look(m, mix3b(smokeC0, L.ejecta, 0.15 + 0.2 * R()), smokeAged, 1.0, 0.0, 0.55);
      book(m, 'burst', R, life, 1);
      heat(m, i < 2 ? 0.5 : 0, 6);
      C.media(m);
    }
    // the top of the column spreads as it stalls: a few soft lobes born up the spike, rolling out sideways and leaning
    // off downwind, so the plume ends in a ragged crown rather than its last lump
    const crownN = fpv ? 3 : 4;
    const crownH = (fpv ? 4.5 : 7.5) * sq * L.heightK;
    for (let i = 0; i < crownN; i++) {
      const a = (i / crownN) * TAU + (R() - 0.5) * 1.2;
      place(m, I.x + ax * crownH * 0.5, by + crownH * (0.75 + 0.3 * R()), I.z + az * crownH * 0.5, bo + 0.25 + R() * 0.2);
      const out = (1.6 + R() * 1.4) * sq;
      move(m, Math.cos(a) * out, 0.6 + R() * 0.6, Math.sin(a) * out, 1.2, 0.35, 0.95, 0);
      const life = 6.0 + R() * 2.0;
      const size1 = (4.2 + R() * 1.6) * s * dk;
      shape(m, life, size1 * 0.35, size1, 2.6, R);
      // (fx 8i, wave 334a: "a blue-grey ball hanging off it") dense enough that no sky shows through, born dark
      look(m, mix3b(smokeC0, L.ejecta, 0.15), smokeAged, 1.0, 0.1, 0.45);
      book(m, 'billow', R, life);
      heat(m, 0, 1);
      C.media(m);
    }
    // (fx 8i, wave 334a: "still a rigid narrow totem of stacked brown balls at 0.7-1.4 s ... never becomes one turbulent
    // widening plume") the sheath: soft billows born up the column as the spike passes each height (its puffs reach h at
    // t = -ln(1 - h / H) / k, H = vMax / k), already a body as wide as the spike and rolling out sideways, so the lumps
    // merge into one ragged column that widens with height and with time
    const sheathN = fpv ? 6 : 9;
    const kS = 2.8, Hs = vMax / kS;
    for (let i = 0; i < sheathN; i++) {
      const u = (i + 0.3 + 0.4 * R()) / sheathN;
      const h = u * 0.82 * Hs;
      const tH = -Math.log(Math.max(0.05, 1 - h / Hs)) / kS;
      const a = R() * TAU;
      place(m, I.x + ax * h * 0.3 + Math.cos(a) * 0.3, by + 0.25 + h, I.z + az * h * 0.3 + Math.sin(a) * 0.3, bo + tH);
      const out = (1.4 + 1.6 * R()) * sq * (0.6 + 0.6 * u);
      move(m, Math.cos(a) * out, 0.4 + R() * 0.4, Math.sin(a) * out, 1.1, 0.25 + 0.15 * u, 0.95, 0);
      const life = 5.5 + R() * 2.0;
      const size1 = (3.2 + 2.2 * u + R() * 0.8) * s * dk;
      shape(m, life, size1 * 0.45, size1, 3.0, R);
      look(m, mix3b(smokeC0, L.ejecta, 0.2 + 0.15 * R()), smokeAged, 0.92, 0.06, 0.4);
      book(m, 'billow', R, life);
      heat(m, 0, 1);
      C.media(m);
    }
    // the burnt liner and the explosive's smoke at its foot: dark grey-black, low and dense
    for (let i = 0; i < 2; i++) {
      const a = R() * TAU;
      place(m, I.x + Math.cos(a) * 0.3, by + 0.5, I.z + Math.sin(a) * 0.3, bo + 0.02);
      // (fx 8) it rises and leans with the rest of the burst's smoke, in its one palette
      move(m, Math.cos(a) * 1.4, 1.6 + R(), Math.sin(a) * 1.4, 1.8, (0.42 + 0.14 * R()) * Math.sqrt(sq), 0.85, 0);
      const life = 5.0 + R() * 2.0;
      shape(m, life, 0.8 * s * dk, (3.0 + R() * 1.0) * s * dk, 2.0, R);
      look(m, SOOT, smokeAged, 0.85, 0.0, 0.45);
      book(m, 'billow', R, life);
      heat(m, 0.5, 4.0);
      C.media(m);
    }
    // the drone's warhead throws its fragments
    if (fpv) sparkSpray(C, I.x, by + 0.4, I.z, 0, 1, 0, 26, 24, 1.3, 0.35, 0.022, bo);
    // (FX-05) and its battery burns, its frame thrown
    if (fpv) droneRemains(C, I.x, by, I.z, 0, 1, 0, dk, bo);
  }

  // 2b. the earth: a dense dark fountain in a cone (HE ~20°, the heavy rounds wider and far taller) — many small puffs of
  // fine soil launched together at continuous speeds, so they fill the fountain from the ground up, arc over and fall
  // back into the cloud within about two seconds
  const vTop = 20 * Math.pow(s, 0.6) * L.heightK * (heavy ? 1.35 : 1);
  if (!shaped) {
    // (b8: still a spray of separate brown balls) the core: a dense dark jet of big puffs driven up a tight cone (~10°)
    // together, swelling fast, so their union is one column from the ground to its top; the spray round it: smaller
    // puffs thrown wider (to ~25°) that arc over and fall back
    const kEarth = Math.min(1.2, 0.5 + 0.5 * L.chunkK + 0.3 * (L.dustK - 1));
    // (fx 8, the critics after 7d/7e: "no dense dark earth column with arcing clods") more of the core, tighter, the
    // soil darkened by the explosive's soot, and it falls back into the burst's own grey-brown rather than drying to tan
    const coreN = Math.round((13 + 7 * s) * (heavy ? 1.4 : 1) * kEarth);
    for (let i = 0; i < coreN; i++) {
      const u = (i + R()) / coreN;
      const a = R() * TAU, tilt = 0.14 * Math.sqrt(R());
      const v = vTop * (0.35 + 0.65 * u);
      const st = Math.sin(tilt), ct = Math.cos(tilt);
      place(m, I.x + (R() - 0.5) * 0.4 * s, by + 0.4, I.z + (R() - 0.5) * 0.4 * s, bo + R() * 0.02);
      // (fx 8i, wave 334a: "no dark earth column (only black chips)") less drag: the core stands up out of the cloud
      move(m, Math.cos(a) * st * v, ct * v, Math.sin(a) * st * v, 1.15, 0, 0.35, -9.8);
      const life = 1.7 + R() * 0.7 + (heavy ? 0.4 : 0);
      const size1 = (1.9 + 1.2 * u + R() * 0.6) * Math.pow(s, 0.85) * dk * (heavy ? 1.2 : 1);
      shape(m, life, size1 * 0.45, size1, 3.2, R);
      const soil = I.surface === 'snow' && i % 2 === 0 ? UNDER_SNOW_SOIL : L.ejecta;
      const c0 = snowy ? soil : mix3b(soil, SOOT, 0.3);
      look(m, c0, mix3(c0, smokeAged, 0.4), 1.0, 0.0, 0.6);
      book(m, 'burst', R, life, 1);
      heat(m, 0, 1);
      C.media(m);
    }
    const sprayN = Math.round((8 + 5 * s) * (heavy ? 1.4 : 1) * kEarth);
    for (let i = 0; i < sprayN; i++) {
      const a = R() * TAU, tilt = 0.2 + 0.25 * Math.sqrt(R());
      const v = vTop * (0.3 + 0.5 * R());
      const st = Math.sin(tilt), ct = Math.cos(tilt);
      place(m, I.x + (R() - 0.5) * 0.4 * s, by + 0.35, I.z + (R() - 0.5) * 0.4 * s, bo + R() * 0.03);
      move(m, Math.cos(a) * st * v, ct * v, Math.sin(a) * st * v, 1.5, 0, 0.35, -9.8);
      const life = 1.3 + R() * 0.6;
      const size1 = (0.9 + R() * 0.6) * s * dk;
      shape(m, life, size1 * 0.4, size1, 2.6, R);
      const soil = I.surface === 'snow' && i % 2 === 0 ? UNDER_SNOW_SOIL : L.ejecta;
      const c0 = snowy ? soil : mix3b(soil, SOOT, 0.2);
      look(m, c0, mix3(c0, smokeAged, 0.4), 1.0, 0.0, 0.6);
      book(m, 'burst', R, life, 1);
      heat(m, 0, 1);
      C.media(m);
    }
    // the fine soil left standing where the earth passed, up the column's height (fx 8: never at its foot — the critics
    // after 7d/7e still saw "tan haystack dust mounds" there): the column's body it rises out of and falls back into,
    // in the burst's one grey-brown, drifting with the cloud
    const colTop = 0.3 * vTop;
    const pillarN = heavy ? 3 : 2;
    for (let i = 0; i < pillarN; i++) {
      const h = (0.3 + 0.35 * (i + R() * 0.5) / pillarN) * colTop;
      place(m, I.x + (R() - 0.5) * 0.6 * s, by + h, I.z + (R() - 0.5) * 0.6 * s, bo + 0.15 + R() * 0.15);
      move(m, (R() - 0.5) * 0.6, 0.6 + R() * 0.6, (R() - 0.5) * 0.6, 1.4, 0.2, 0.85, 0);
      const life = (4.2 + R() * 1.5) * L.hang;
      const size1 = (1.9 + 0.7 * R()) * s * dk * (heavy ? 1.3 : 1);
      shape(m, life, size1 * 0.5, size1, 2.2, R);
      look(m, mix3(smokeC0, L.ejecta, 0.3), smokeAged, Math.min(0.5, 0.3 * dustK + 0.15), 0.15, 0.45);
      book(m, 'burst', R, life, 3);
      heat(m, 0, 1);
      C.media(m);
    }
    // (round 7c, b8a: the column was gone at 2 s and a haystack stayed) when its earth falls back the column leaves its
    // fine soil standing along its height: grey-brown smoke that drifts off downwind and thins
    const colSmokeN = heavy ? 4 : 3;
    for (let i = 0; i < colSmokeN; i++) {
      const h = (0.35 + 0.5 * (i + R() * 0.6) / colSmokeN) * colTop;
      place(m, I.x + (R() - 0.5) * 0.8 * s, by + h, I.z + (R() - 0.5) * 0.8 * s, bo + 0.3 + R() * 0.25);
      // (fx 8: the split) it climbs and leans with the explosive's smoke, so the two are one cloud
      move(m, (R() - 0.5) * 0.8, 0.5 + R() * 0.5, (R() - 0.5) * 0.8, 1.2, (0.42 + 0.14 * R()) * Math.sqrt(sq), 0.85, 0);
      const life = (7 + R() * 2.5) * L.hang * (heavy ? 1.2 : 1);
      const size1 = (2.6 + 0.9 * R()) * s * dk * (heavy ? 1.3 : 1);
      shape(m, life, size1 * 0.4, size1, 2.6, R);
      const soil = I.surface === 'snow' && i % 2 === 0 ? UNDER_SNOW_SOIL : smokeC0;
      look(m, mix3(soil, smokeAged, 0.25), smokeAged, 0.8, 0.12, 0.5);
      book(m, 'billow', R, life);
      heat(m, 0, 1);
      C.media(m);
    }
  }

  // 2b'. (FX-05) the gunship's plunging shell: its starburst, fragments, rays and cap
  if (starburst) plungeStarburst(C, I.x, by, I.z, D, s, sq, vTop, L.ejecta, L.heightK, smokeC0, smokeAged, dk, bo, crowd);

  // 2c. the clods: lumps of the ground itself, lit and in its colour, drawn out along their flight; most are thrown low
  // and fall back within a second or two, a few go high; they lie where they land (~20 s) and settle into the ground
  if (L.chunkK > 0) {
    const shapeId: ChunkShape = I.surface === 'rock' || I.surface === 'concrete' ? 'stone' : 'clod';
    const n = Math.round((shaped ? (fpv ? 26 : 40) : (70 + 45 * s) * (heavy ? 1.5 : 1)) * L.chunkK);
    const vC = 15 * Math.pow(s, 0.4) * L.heightK;
    const coneC = shaped ? 0.25 : heavy ? 0.6 : 0.55;
    for (let i = 0; i < n; i++) {
      const a = R() * TAU, tilt = coneC * Math.pow(R(), 0.7);
      // (fx 8: "no ... arcing clods") one in eleven is a big lump thrown high on a long arc out of the column, clear of
      // the cloud, where the eye follows it over and down
      // (a shaped charge digs little: its few big lumps stay low)
      const big = R() < (shaped ? 0.04 : 0.09);
      const high = big && !shaped;
      const v = vC * (high ? 0.75 + 0.45 * R() : 0.25 + 0.75 * Math.pow(R(), 2.2));
      const sc = (high ? 0.18 + R() * 0.18 : big ? 0.16 + R() * 0.14 : 0.04 + Math.pow(R(), 2.2) * 0.16) * sq
        * L.chunkScale * dk;
      const soil = I.surface === 'snow' && i % 3 === 0;
      chunk(C, shapeId, I.x + (R() - 0.5) * 0.5 * s, by + 0.3, I.z + (R() - 0.5) * 0.5 * s,
        Math.cos(a) * Math.sin(tilt) * v, Math.cos(tilt) * v + 1, Math.sin(a) * Math.sin(tilt) * v,
        sc, soil ? UNDER_SNOW_SOIL : L.chunk, 14 + R() * 10, 0, bo + R() * 0.03);
    }
  }

  // 3. the dust the blast raised over its footprint: a thin sheet lying along the ground, racing out well past the
  // fireball, stalling and lingering for seconds while it drifts downwind and thins (wave 276: the dust that ages and
  // drifts reads). (fx 8: after 7d/7e the critics still saw "tan haystack dust mounds"; DVIDS 954922's dust is a pale
  // sheet hugging the ground, wider than the cloud by +2 s and still lying there at +4 s) the sheet's cards are short —
  // a metre or three tall — and three to four times as wide, centred low so the ground's soft depth fade swallows their
  // lower half: nothing stands up off the ground as a mound
  const sheetN = Math.round(7 + 2 * s);
  const hazeC1 = mix3b(mix3b(L.ejecta, L.dust, 0.5), SMOKE_AGED, 0.35);
  for (let i = 0; i < sheetN; i++) {
    const a = (i / sheetN) * TAU + (R() - 0.5) * (TAU / sheetN) * 1.4, r = (0.4 + 0.8 * R()) * s;
    const size1 = (1.3 + R() * 0.6) * s * Math.sqrt(dustK) * dk * (heavy ? 1.25 : 1);
    // (fx 8i, wave 334a: "a crisp hard-rimmed tan doughnut painted on the soil that never spreads past its 1.0 s width.
    // No low airborne dust sheet") it stands a little off the ground and keeps running out and drifting for seconds
    // (light drag: ~10-16 m of travel) instead of stalling at the ring's width
    place(m, I.x + Math.cos(a) * r, by + 0.28 * size1, I.z + Math.sin(a) * r, bo + 0.03 + R() * 0.08);
    const v = (5 + 3 * R()) * sq;
    move(m, Math.cos(a) * v, 0.2 + R() * 0.15, Math.sin(a) * v, 0.6, 0.04 + R() * 0.02, 1.0, 0);
    const life = (5 + R() * 2.5) * Math.min(1.2, sq) * L.hang;
    shape(m, life, size1 * 0.4, size1, 2.0, R);
    look(m, mix3(L.ejecta, L.dust, 0.45), hazeC1, Math.min(0.3, 0.18 * dustK + 0.08), 0.05, 0.4);
    book(m, 'billow', R, life);
    card(m, 3.4 + R() * 0.8, R, 0.05);
    heat(m, 0, 1);
    C.media(m);
  }

  // 4. the ring: the blast wave throws the surface dust out along the ground as one thin ring that races out, stalls a
  // few metres out and thins away in two seconds — many low, wide, overlapping cards, never a row of mounds
  const ringN = Math.round((shaped ? 14 : 18 + 4 * s) * Math.sqrt(L.dustK));
  const ringV = (shaped ? 13 : 11.5) * sq;
  for (let i = 0; i < ringN; i++) {
    const a = (i / ringN) * TAU + (R() - 0.5) * (TAU / ringN);
    const v = ringV * (0.8 + R() * 0.4);
    place(m, I.x + Math.cos(a) * 0.5 * s, by + 0.2 * sq, I.z + Math.sin(a) * 0.5 * s, bo + 0.01 + R() * 0.03);
    move(m, Math.cos(a) * v, 0.3 + R() * 0.2, Math.sin(a) * v, 3.2, 0.05, 0.8, 0);
    // (round 7c, DVIDS 954922: the sheet still lies along the ground at +2 s) it hangs ~2-3 s
    const life = (2.2 + R() * 1.0) * (shaped ? 0.85 : 1) * Math.max(0.7, L.hang);
    const size1 = (1.6 + R() * 0.8) * s * Math.sqrt(L.dustK) * dk * (shaped ? 0.75 : 1);
    shape(m, life, size1 * 0.3, size1, 1.8, R);
    look(m, mix3(L.ejecta, L.dust, 0.5), mix3b(mix3b(L.ejecta, L.dust, 0.6), SMOKE_AGED, 0.3),
      Math.min(0.32, 0.19 * L.dustK + 0.07) * (shaped ? 0.8 : 1), 0.0, 0.35);
    // (wave 293: "a crisp rim") the soft-edged medium
    book(m, 'billow', R, life * 1.2, 2);
    card(m, 3.0 + R() * 0.8, R, 0.04);
    heat(m, 0, 1);
    C.media(m);
  }

  // 5. a hard ground keeps a little pale smoke over the strike (soil, sand and snow bury it in their own dust: wave 276's
  // "translucent blue-grey sphere" was this puff floating up out of the cloud)
  if (hard) {
    const a = R() * TAU;
    place(m, I.x + Math.cos(a) * 0.4 * s, by + 0.8 * s, I.z + Math.sin(a) * 0.4 * s, bo + 0.15);
    move(m, Math.cos(a) * 0.6, 1.0 + R() * 0.6, Math.sin(a) * 0.6, 1.2, 0.3, 1, 0);
    const life = 5 + R() * 2;
    shape(m, life, 1.4 * s * dk, (4.5 + R() * 1.5) * s * dk, 1.8, R);
    look(m, mix3(BLAST_RESIDUE, L.dust, 0.5), L.dust, 0.4, 0.3, 0.4);
    book(m, 'billow', R, life, 8);
    heat(m, 0, 1);
    C.media(m);
  }
  if (L.sparks > 0) sparkSpray(C, I.x, by + 0.3, I.z, 0, 1, 0, Math.round(10 * L.sparks), 15, 1.0, 0.45, 0.028, bo);
}

// ---------------------------------------------------------------------------------------------------------------
// A kinetic strike on the ground (AP, APFSDS, autocannon AP, small arms)
// ---------------------------------------------------------------------------------------------------------------

interface StrikeInput {
  x: number; y: number; z: number;
  /** the shell's travel direction (unit), when known; the spurt kicks forward along it */
  dx: number; dy: number; dz: number;
  caliberMm: number;
  munition: MunitionClass;
  surface: SurfaceKind;
  /** (impact-materials-269) the round met the ground at a glancing angle (sim/shellSurface.ts grazes) and skipped on */
  graze?: boolean;
  birthOffset?: number;
}

export function kineticStrike(C: BlastContext, I: StrikeInput): void {
  const L = surfaceLook(I.surface);
  const R = C.rand;
  const m = C.m;
  const bo = I.birthOffset ?? 0;
  const gy = C.groundY(I.x, I.z);
  const by = Math.max(I.y, gy);
  const small = I.munition === 'small_arms';
  // size by calibre: a 12.7 mm round kicks a fist of dust, a 30 mm a bucket, a 120 mm rod a spray of soil
  // (round 4: a 12.7 mm burst on Verdant's dirt was invisible at 18 m: a heavy bullet's spurt stands half a metre)
  const s = small ? 0.34 : I.munition === 'autocannon_ap' ? 0.45 : Math.max(0.6, I.caliberMm / 120);
  const dk = C.distBoost(I.x, by, I.z);
  // the spurt leaves along the ricochet line: forward along the shot, thrown up off the ground
  let fx = I.dx, fz = I.dz;
  const fl = Math.hypot(fx, fz);
  if (fl > 1e-3) { fx /= fl; fz /= fl; } else { fx = 0; fz = 0; }
  if (I.graze && fl > 1e-3) { grazeSpray(C, I, fx, fz, by, s, small, dk, bo); return; }
  if (I.surface === 'water') { splash(C, I.x, by, I.z, s, bo); return; }
  // a spray of soil standing up along the ricochet line (tall, narrow, overlapping: round 3's round spurts read as a
  // row of small balls)
  const spurtN = small ? 2 : Math.round(2 + s * 2);
  for (let i = 0; i < spurtN; i++) {
    const fwd = 0.35 + R() * 0.5;
    const v = (small ? 5 : 9 + R() * 6) * Math.sqrt(s) * L.heightK;
    place(m, I.x + fx * 0.15 * i, by + 0.1, I.z + fz * 0.15 * i, bo + R() * 0.02);
    move(m, (fx * fwd + (R() - 0.5) * 0.4) * v, v * (0.8 + R() * 0.4), (fz * fwd + (R() - 0.5) * 0.4) * v, 2.6, 0.1, 0.6, -5);
    shape(m, (small ? 0.8 : 1.6) + R() * 0.6, 0.35 * s * dk, (1.6 + R() * 0.6) * s * dk * Math.sqrt(L.dustK), 2.2, R);
    look(m, i === 0 ? L.ejecta : mix3(L.ejecta, L.dust, 0.5), L.dust, 0.9, 0.0, 0.4);
    book(m, 'burst', R, 2.2, 3);
    card(m, 0.55 + R() * 0.15, R, 0.15);
    heat(m, 0, 1);
    C.media(m);
  }
  // a little hanging dust where it struck
  place(m, I.x, by + 0.3 * s, I.z, bo + 0.05);
  move(m, fx * 1.2, 0.8, fz * 1.2, 1.4, 0.2, 0.9, 0);
  shape(m, (small ? 1.6 : 3.2) + R(), 0.5 * s * dk, (small ? 1.2 : 2.6) * s * dk * Math.sqrt(L.dustK), 2.4, R);
  look(m, mix3(L.ejecta, L.dust, 0.6), L.dust, 0.6, 0.05, 0.35);
  book(m, 'burst', R, 3.5, 4);
  heat(m, 0, 1);
  C.media(m);
  if (L.chunkK > 0 && !small) {
    const shapeId: ChunkShape = I.surface === 'rock' || I.surface === 'concrete' ? 'stone' : 'clod';
    const n = Math.round((3 + 5 * s) * L.chunkK);
    for (let i = 0; i < n; i++) {
      const a = R() * TAU, v = (4 + R() * 8) * Math.sqrt(s);
      chunk(C, shapeId, I.x, by + 0.15, I.z, (Math.cos(a) * 0.6 + fx) * v * 0.7, (0.6 + R() * 0.8) * v,
        (Math.sin(a) * 0.6 + fz) * v * 0.7, (0.04 + R() * 0.08) * s * L.chunkScale + 0.02, L.chunk, 10 + R() * 6, 0, bo);
    }
  }
  if (L.sparks > 0) sparkSpray(C, I.x, by + 0.1, I.z, fx * 0.5, 0.85, fz * 0.5, Math.round((small ? 3 : 8) * L.sparks),
    small ? 9 : 16, 0.8, 0.35, small ? 0.016 : 0.026, bo);
}

/**
 * A skip, not a plunge (impact-materials-269): a round that grazes the ground at a few degrees flies on, and the ground
 * it touched sprays forward and low along its path for a furrow's length, a fan of that ground's own spray (earth, sand,
 * snow, mud, water) wider than tall; no fountain stands up. Clods and stone sparks skim forward with it.
 */
function grazeSpray(C: BlastContext, I: StrikeInput, fx: number, fz: number, by: number, s: number, small: boolean,
  dk: number, bo: number): void {
  const L = surfaceLook(I.surface);
  const R = C.rand;
  const m = C.m;
  const n = small ? 2 : Math.round(3 + s * 2);
  for (let i = 0; i < n; i++) {
    const v = (small ? 6 : 12 + R() * 6) * Math.sqrt(s) * L.heightK;
    const side = (R() - 0.5) * 0.5;
    place(m, I.x + fx * 0.5 * i, by + 0.05, I.z + fz * 0.5 * i, bo + i * 0.012);
    move(m, (fx + fz * side) * v * (0.8 + R() * 0.4), v * (0.16 + R() * 0.12), (fz - fx * side) * v * (0.8 + R() * 0.4),
      2.4, 0.1, 0.6, -5);
    shape(m, (small ? 0.8 : 1.4) + R() * 0.6, 0.3 * s * dk, (1.4 + R() * 0.6) * s * dk * Math.sqrt(L.dustK), 2.2, R);
    look(m, i === 0 ? L.ejecta : mix3(L.ejecta, L.dust, 0.5), L.dust, 0.85, 0.0, 0.4);
    book(m, 'burst', R, 2.0, 3);
    card(m, 1.7 + R() * 0.5, R, 0.06);
    heat(m, 0, 1);
    C.media(m);
  }
  // a low haze along the furrow
  place(m, I.x + fx * 0.8 * n * 0.5, by + 0.2 * s, I.z + fz * 0.8 * n * 0.5, bo + 0.05);
  move(m, fx * 2.0, 0.4, fz * 2.0, 1.4, 0.2, 0.9, 0);
  shape(m, (small ? 1.4 : 2.8) + R(), 0.5 * s * dk, (small ? 1.1 : 2.4) * s * dk * Math.sqrt(L.dustK), 2.4, R);
  look(m, mix3(L.ejecta, L.dust, 0.6), L.dust, 0.5, 0.05, 0.35);
  book(m, 'burst', R, 3.0, 4);
  card(m, 2.2, R, 0.04);
  heat(m, 0, 1);
  C.media(m);
  if (L.chunkK > 0 && !small) {
    const shapeId: ChunkShape = I.surface === 'rock' || I.surface === 'concrete' ? 'stone' : 'clod';
    const k = Math.round((2 + 3 * s) * L.chunkK);
    for (let i = 0; i < k; i++) {
      const v = (6 + R() * 8) * Math.sqrt(s);
      chunk(C, shapeId, I.x, by + 0.1, I.z, (fx + (R() - 0.5) * 0.5) * v, (0.25 + R() * 0.3) * v, (fz + (R() - 0.5) * 0.5) * v,
        (0.04 + R() * 0.07) * s * L.chunkScale + 0.02, L.chunk, 10 + R() * 6, 0, bo);
    }
  }
  if (L.sparks > 0) sparkSpray(C, I.x, by + 0.08, I.z, fx * 0.9, 0.3, fz * 0.9, Math.round((small ? 3 : 8) * L.sparks),
    small ? 10 : 18, 0.45, 0.3, small ? 0.016 : 0.026, bo);
}

/**
 * The ground a tank's running gear carries, struck off it (impact-materials-269): a hit on a track, a road wheel or the
 * rubber skirt over them throws the earth, sand, snow or mud caked on it (a splash where it wades), out along the part's
 * face and falling: a puff of that ground's dust and a few clods, by `k` (1 a track's caked load, strikeLooks.ts).
 */
export function partSpray(C: BlastContext, I: {
  x: number; y: number; z: number; nx: number; ny: number; nz: number; caliberMm: number; surface: SurfaceKind; k: number;
  birthOffset?: number;
}): void {
  const L = surfaceLook(I.surface);
  const R = C.rand;
  const m = C.m;
  const bo = I.birthOffset ?? 0;
  const s = Math.max(0.3, Math.min(1.4, I.caliberMm / 120));
  const sq = Math.sqrt(s);
  const dk = C.distBoost(I.x, I.y, I.z);
  const nl = Math.hypot(I.nx, I.ny, I.nz) || 1;
  const nx = I.nx / nl, ny = I.ny / nl, nz = I.nz / nl;
  const puffs = Math.max(1, Math.round((1 + 2 * s) * I.k));
  for (let i = 0; i < puffs; i++) {
    const v = (3 + R() * 3) * sq;
    place(m, I.x + nx * 0.2, I.y + ny * 0.2, I.z + nz * 0.2, bo + R() * 0.02);
    move(m, nx * v + (R() - 0.5) * 1.2, ny * v + 0.4, nz * v + (R() - 0.5) * 1.2, 3, 0.1, 0.8, -3);
    const life = 1.0 + R() * 0.6;
    shape(m, life, 0.2 * s * dk, (0.8 + R() * 0.4) * s * dk * Math.sqrt(L.dustK), 2.2, R);
    look(m, mix3(L.ejecta, L.dust, 0.35), L.dust, 0.75, 0.0, 0.4);
    book(m, 'burst', R, life, 2);
    heat(m, 0, 1);
    C.media(m);
  }
  if (L.chunkK > 0) {
    const n = Math.round((2 + 4 * s) * I.k * L.chunkK);
    for (let i = 0; i < n; i++) {
      const v = (4 + R() * 5) * sq;
      chunk(C, 'clod', I.x + nx * 0.05, I.y + ny * 0.05, I.z + nz * 0.05, nx * v + (R() - 0.5) * 2, ny * v + 1.5,
        nz * v + (R() - 0.5) * 2, (0.03 + R() * 0.04) * sq * L.chunkScale + 0.015, L.chunk, 8 + R() * 4, 0, bo);
    }
  }
}

function splash(C: BlastContext, x: number, y: number, z: number, s: number, bo: number): void {
  const L = surfaceLook('water');
  const R = C.rand;
  const m = C.m;
  const dk = C.distBoost(x, y, z);
  const n = Math.max(1, Math.round(1 + 2 * s));
  for (let i = 0; i < n; i++) {
    place(m, x + (R() - 0.5) * 0.3 * s, y + 0.1, z + (R() - 0.5) * 0.3 * s, bo + R() * 0.03);
    move(m, (R() - 0.5) * 1.5, (7 + R() * 5) * Math.sqrt(s), (R() - 0.5) * 1.5, 1.4, 0, 0.3, -9.8);
    shape(m, 1.0 + R() * 0.4, 0.3 * s * dk, (1.3 + R() * 0.5) * s * dk, 2, R);
    look(m, L.ejecta, L.dust, 0.85, 0.0, 0.5);
    book(m, 'burst', R, 1.8, 2);
    heat(m, 0, 1);
    C.media(m);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// On armour: a round bursting on a hull, and the fragments of a burst striking the hulls around it
// ---------------------------------------------------------------------------------------------------------------

interface PlateBurstInput {
  x: number; y: number; z: number;
  /** the struck plate's outward normal */
  nx: number; ny: number; nz: number;
  munition: MunitionClass;
  chargeKg: number;
  /** the ground under the burst (its dust when the burst is low), null when it is high */
  ground: SurfaceKind | null;
  birthOffset?: number;
  /** (aircraft-hit-fire-278) a burst on an aircraft in flight: the heavy path whatever the munition (the fireball a crew
   *  reads from the ground at a few hundred metres), its smoke thinning out aloft in seconds (nothing stays at the point
   *  the aircraft has left) */
  aloft?: boolean;
}

/**
 * An explosive round bursting on a hull (HE, HESH, HEAT, ATGM, FPV, missiles): the flash, a fireball that cools to
 * residue smoke thrown off the plate, fragments sparking off it, and the ground's dust when the burst sits low.
 */
export function plateBurst(C: BlastContext, I: PlateBurstInput): void {
  const R = C.rand;
  const m = C.m;
  // (FX-05) each weapon's own: a tandem ATGM's two flashes, liner and airframe; a drone's burning battery and frame; the
  // gunship's heavy shell's fragments
  const tandem = I.munition === 'atgm', fpv = I.munition === 'drone_fpv';
  const heavyHit = I.munition === 'howitzer' || I.munition === 'missile' || I.aloft === true;
  const bo0 = I.birthOffset ?? 0;
  const bo = bo0 + (tandem ? TANDEM_DELAY_S : 0);
  const s = blastScale(I.chargeKg);
  const dk = C.distBoost(I.x, I.y, I.z);
  const nl = Math.hypot(I.nx, I.ny, I.nz) || 1;
  const nx = I.nx / nl, ny = I.ny / nl, nz = I.nz / nl;
  if (tandem) tandemPrecursor(C, I.x + nx * 0.3, I.y + ny * 0.3, I.z + nz * 0.3, 1.6 * s, dk, bo0);
  // (the combat review: "the hit flash blooms the hero to pure white for several frames") a smaller, dimmer flash
  // (the bloom's share capped), gone in two or three frames
  lightPuff(C, 'flash', I.x + nx * 0.3, I.y + ny * 0.3, I.z + nz * 0.3, nx, ny + 0.5, nz, 0.045, 1.0 * s * dk,
    2.3 * s * dk, FLASH_WHITE, FLASH_ORANGE, 0.65, 0, bo);
  if (heavyHit) { heavyHullBurst(C, I, nx, ny, nz, dk, bo); return; }
  const fireN = Math.round(3 + s);
  for (let i = 0; i < fireN; i++) {
    const v = (3 + R() * 5) * s;
    lightPuff(C, 'fire', I.x + nx * 0.4, I.y + ny * 0.4, I.z + nz * 0.4,
      (nx + (R() - 0.5) * 1.2) * v, (ny + 0.4 + R() * 0.5) * v, (nz + (R() - 0.5) * 1.2) * v,
      0.13 + R() * 0.12, 0.8 * s * dk, (2.0 + R()) * s * dk, FIRE_HOT, FIRE_DEEP, 0.9, 1.5, bo);
  }
  const ballN = 2 + (s > 1.6 ? 1 : 0);
  for (let i = 0; i < ballN; i++) {
    place(m, I.x + nx * 0.6 * s, I.y + ny * 0.6 * s + 0.2, I.z + nz * 0.6 * s, bo - 0.02);
    move(m, (nx + (R() - 0.5) * 0.8) * 3 * s, (ny * 3 + 2 + R() * 2) * s, (nz + (R() - 0.5) * 0.8) * 3 * s, 2.2, 1.2, 0.6, 0);
    shape(m, 2.6 + R() * 0.8, 1.0 * s * dk, (3.6 + R()) * s * dk, 2.6, R);
    // (FX-05) a shaped warhead's cleaner smoke (a drone's, a tandem ATGM's) a lighter grey than a shell's residue
    look(m, tandem || fpv ? mixInto(_h, BLAST_RESIDUE, PROPELLANT, 0.45) : BLAST_RESIDUE, mix3(BLAST_RESIDUE, PROPELLANT, 0.3),
      0.85, 0.0, 0.45);
    book(m, 'billow', R, 3.2);
    heat(m, 1.35, 4.2);
    C.media(m);
  }
  sparkSpray(C, I.x, I.y, I.z, nx, ny, nz, Math.round(14 + 8 * s), 20 * Math.sqrt(s), 1.2, 0.45, 0.026, bo);
  if (tandem) missileRemains(C, I.x, I.y, I.z, nx, ny, nz, s, dk, bo);
  if (fpv) droneRemains(C, I.x, I.y, I.z, nx, ny, nz, dk, bo);
  if (heavyHit) sparkSpray(C, I.x, I.y, I.z, nx, ny, nz, Math.round(24 + 6 * s), 55, 1.4, 0.35, 0.022, bo, FRAG_HOT, -9);
  // (fx 8, the killcam critics after 7d/7e: "a flat salmon wash over the tank at 0.6-1.8 s") the hit's light is the
  // flash's, gone in a quarter second in the burst's warm hue — it took the kill light's 1.9 s orange decay at full peak,
  // 1.5 m over the hull it struck
  C.lightPulse(I.x + nx, I.y + 1.5, I.z + nz, Math.min(0.7, 0.3 + 0.2 * s), 0, 0.25, BURST_LIGHT_HEX);
  if (I.ground) dustSurge(C, I.x, C.groundY(I.x, I.z), I.z, Math.max(0.8, s * 0.8), I.ground, bo + 0.02);
}

/**
 * (ac130-fx-228 r2, the motion critic: the gunship's Hellfire on a hull "only a white flash and pale grey dust", its
 * 152 mm "a small white flash and tan dust" where the same shell on the ground stands a large fireball, and at night the
 * hull burst's fire "flat orange petal sprites") a heavy charge (the howitzer's shell, a missile's warhead) bursting on a
 * hull is the full detonation the ground burst draws, the plate only tilting it: the dome of fireball medium born white-
 * hot at most of the charge's width and cooling to an orange heart inside its own soot within a third of a second, a few
 * small tongues of fire at its heart (never broad additive cards), the light glowing inside the medium for a moment, the
 * fragments sparking off the plate, and the lobed smoke climbing on its heat, leaning downwind and thinning; the ground's
 * dust and shock ring when the hull sits on it.
 */
function heavyHullBurst(C: BlastContext, I: PlateBurstInput, nx: number, ny: number, nz: number, dk: number,
  bo: number): void {
  const R = C.rand;
  const m = C.m;
  const kg = Math.max(0.3, I.chargeKg);
  const s = blastScale(kg);
  const sq = Math.sqrt(s);
  // the fireball's width, the ground burst's (~3.9 kg^0.32 m: the howitzer's ~7 m, the Hellfire's ~8 m)
  const D = 3.9 * Math.pow(kg, 0.32);
  // its centre thrown a little off the plate and up (the hull takes the lower half of the dome)
  const cx = I.x + nx * 0.2 * D, cy = I.y + Math.max(0.15, ny) * 0.25 * D + 0.3, cz = I.z + nz * 0.2 * D;
  for (let i = 0; i < 3; i++) {
    const a = R() * TAU, v = (1.5 + R() * 2) * sq;
    lightPuff(C, 'fire', cx + Math.cos(a) * 0.08 * D, cy, cz + Math.sin(a) * 0.08 * D,
      Math.cos(a) * v + nx * v, v * 0.8 + 1, Math.sin(a) * v + nz * v, 0.12 + R() * 0.05, 0.2 * D * dk,
      (0.38 + R() * 0.1) * D * dk, FIRE_DEEP, FIRE_DEEP, 0.55, 1.5, bo + 0.01);
  }
  for (let i = 0; i < 4; i++) {
    const a = R() * TAU;
    place(m, cx + Math.cos(a) * 0.1 * D, cy + 0.12 * R() * D, cz + Math.sin(a) * 0.1 * D, bo - 0.01);
    move(m, Math.cos(a) * 0.8 * D + nx * 0.6 * D, (0.8 + R() * 0.6) * D, Math.sin(a) * 0.8 * D + nz * 0.6 * D, 3.4, 0.55,
      0.5, 0);
    const life = 1.5 + R() * 0.5;
    shape(m, life, 0.62 * D * dk, (0.95 + 0.2 * R()) * D * dk, 5, R);
    look(m, SOOT, mix3(SOOT, SMOKE_AGED, 0.35), 0.95, 0.0, 0.5);
    book(m, 'billow', R, life);
    heat(m, 1.55, 7);
    C.media(m);
  }
  C.lightPulse(cx, cy + 0.3 * D, cz, Math.min(0.45, 0.15 + 0.09 * s), 0, 0.2, BURST_LIGHT_HEX);
  C.glow(cx, cy + 0.2 * D, cz, 0.9 * D, 0.6, 0.24, bo);
  if (kg >= HEAVY_COLUMN_MIN_KG) C.ember?.(cx, cy + EMBER_HEIGHT_D * D, cz, EMBER_REACH_D * D * dk, EMBER_PEAK, EMBER_S, bo);
  // the casing's (or the warhead's) fragments off the plate
  sparkSpray(C, I.x, I.y, I.z, nx, ny, nz, Math.round(14 + 8 * s), 20 * Math.sqrt(s), 1.2, 0.45, 0.026, bo);
  sparkSpray(C, I.x, I.y, I.z, nx, ny, nz, Math.round(24 + 6 * s), 55, 1.4, 0.35, 0.022, bo, FRAG_HOT, -9);
  // the smoke: born out of the cooling fireball, climbing on its heat into one lobed mass (the ground burst's palette)
  const crowd = C.crowd ? C.crowd(I.x, I.z) : 0;
  const column = kg >= HEAVY_COLUMN_MIN_KG;
  const smokeN = Math.max(3, Math.round((column ? HEAVY_HULL_COLUMN_N : 12) * (1 - 0.7 * crowd)));
  const smokeC0 = column ? mixInto(_e, mixInto(_col, BLAST_RESIDUE, SOOT, 0.3), SOOT, HEAVY_COLUMN_SOOT) : mixInto(_e, BLAST_RESIDUE, SOOT, 0.3);
  for (let i = 0; i < smokeN; i++) {
    const u = (i + R()) / smokeN;
    const a = R() * TAU, r = R() * 0.3 * D;
    place(m, cx + Math.cos(a) * r, cy + 0.4 * u * D, cz + Math.sin(a) * r, bo + 0.04 + 0.1 * u);
    const out = (2.0 + 2.6 * R()) * sq;
    move(m, Math.cos(a) * out, (2.2 + 2.4 * u) * sq * 1.3, Math.sin(a) * out, 1.3, (0.42 + 0.14 * u) * Math.sqrt(sq), 0.85, 0);
    const life = (9 + 4 * R()) * 1.2 * (1 - 0.25 * crowd) * (I.aloft ? AIRBURST_SMOKE_K : 1);
    shape(m, life, 0.4 * D * dk, (1.5 + 0.4 * u + 0.35 * R()) * D * dk * (1 + 0.35 * crowd), 6, R);
    look(m, smokeC0, SMOKE_AGED, column ? HEAVY_COLUMN_DENSITY : 0.78, 0.0, 0.33);
    book(m, 'billow', R, life);
    heat(m, 0.3, 4.5);
    C.media(m);
  }
  // (ac130-fx-228 r3, the r5 blind critic: the gunship's 152 mm on a hull "undersized ... gone by f6" against the same
  // shell on the ground, and no hot signature in the infrared lens; measured: 41 media bodies, the largest 28.7 m, where
  // the ground burst draws 182 and 45.6 m) a hull sitting on the ground takes the burst a metre or two above it: the
  // charge still throws the ground's earth — the heavy round's fountain and column, its clods, the dust sheet and the
  // ring — at HULL_EARTH_SHARE of the charge (the plate takes the rest), round the hull's own fireball and smoke
  // (the engineering critic's m1-m3) the earth only: no second flash, starburst or light, and the patch's crowding counted
  // once; a light warhead (a 0.6 kg SAM) keeps the dust surge and the ring
  if (I.ground && kg >= HULL_EARTH_MIN_KG) {
    groundBurst(C, { x: I.x, y: C.groundY(I.x, I.z), z: I.z, munition: I.munition, chargeKg: kg * HULL_EARTH_SHARE,
      surface: I.ground, birthOffset: bo, earthOnly: true, crowd });
  } else if (I.ground) {
    C.shockRing(I.x, I.z, 0.5 + 0.38 * s, Math.min(1.3, 0.55 + 0.28 * s), Math.max(0, -bo));
    dustSurge(C, I.x, C.groundY(I.x, I.z), I.z, Math.max(0.8, s * 0.8), I.ground, bo + 0.02);
  }
}
/** (aircraft-hit-fire-278) an airburst's smoke lives this share of a hull burst's (10.8-15.6 s -> 3.8-5.5 s): the wind
 *  aloft takes it, and a hit on an aircraft leaves nothing standing where the aircraft was */
const AIRBURST_SMOKE_K = 0.35;
/** (ac130-fx-228 r3) the share of a heavy hull burst's charge that throws the ground's earth round the hull */
const HULL_EARTH_SHARE = 0.6;
/** (ac130-fx-228 r3) the least charge (kg) whose hull burst throws the ground's earth, and reaches it from a roof
 *  (effects.ts): the howitzers' and the 152 mm missiles' shells, never a light SAM's warhead */
export const HULL_EARTH_MIN_KG = 4;

/** The kinetic results on armour that armorHit draws (the battle's shell:hit kinds; HE and shaped charges are plateBurst). */
export type ArmorHitKind = 'pen' | 'nonpen' | 'ricochet' | 'spaced' | 'era';

interface ArmorHitInput {
  x: number; y: number; z: number;
  /** the struck plate's outward normal */
  nx: number; ny: number; nz: number;
  caliberMm: number;
  kind: ArmorHitKind;
  /** (impact-materials-269) what was struck (strikeLooks.ts): its chips and face puff; absent, the kind's steel */
  look?: StrikeLook;
  birthOffset?: number;
}

/** ERA cassettes' dark olive steel. */
const ERA_CASE: Rgb = [0.05, 0.055, 0.035];

/**
 * A kinetic round's hit on armour, past the additive pop and sparks the caller draws (owner 2026-10-08: every effect on
 * the media layer): a penetration drives a dark jet of spall and pulverised armour out of the hole along the plate's
 * normal, which stalls within a couple of metres and drifts off thinning, rings the hole with a thin armour-dust ring in
 * the plate's plane, and throws lit steel chips that fall and lie; a non-penetration leaves a pale puff of paint and
 * dust; a ricochet a faint scuff; spaced armour a grey puff and torn sheet; an ERA cassette a dark blast and its
 * fragments. Sized by the calibre (120 mm: 1).
 */
export function armorHit(C: BlastContext, I: ArmorHitInput): void {
  const R = C.rand;
  const m = C.m;
  const bo = I.birthOffset ?? 0;
  const s = Math.max(0.3, Math.min(1.6, I.caliberMm / 120));
  const sq = Math.sqrt(s);
  const dk = C.distBoost(I.x, I.y, I.z);
  const nl = Math.hypot(I.nx, I.ny, I.nz) || 1;
  const nx = I.nx / nl, ny = I.ny / nl, nz = I.nz / nl;
  // a basis in the plate's plane
  let ux = -nz, uy = 0, uz = nx;
  if (ux * ux + uz * uz < 1e-4) { ux = 1; uy = 0; uz = 0; }
  const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  const wx = ny * uz - nz * uy, wy = nz * ux - nx * uz, wz = nx * uy - ny * ux;
  // a direction in a cone of half-angle `cone` round the normal
  let dx = 0, dy = 0, dz = 0;
  const coneDir = (cone: number): void => {
    const a = R() * TAU, t = cone * Math.sqrt(R()), st = Math.sin(t), ct = Math.cos(t);
    dx = nx * ct + (ux * Math.cos(a) + wx * Math.sin(a)) * st;
    dy = ny * ct + (uy * Math.cos(a) + wy * Math.sin(a)) * st;
    dz = nz * ct + (uz * Math.cos(a) + wz * Math.sin(a)) * st;
  };
  const puffs = (n: number, cone: number, v0: number, v1: number, life0: number, life1: number, size1: number,
    c0: Rgb, c1: Rgb, density: number, hot: number): void => {
    for (let i = 0; i < n; i++) {
      coneDir(cone);
      const v = (v0 + (v1 - v0) * R()) * sq;
      place(m, I.x + nx * 0.15, I.y + ny * 0.15, I.z + nz * 0.15, bo + R() * 0.02);
      // driven out hard, stalled within a couple of metres by the air, then a little lift and the wind
      move(m, dx * v, dy * v + 0.3, dz * v, 4.5, 0.3, 0.8, 0);
      const life = life0 + (life1 - life0) * R();
      shape(m, life, 0.25 * s * dk, size1 * (0.8 + 0.4 * R()) * s * dk, 2.6, R);
      look(m, c0, c1, density, 0.0, 0.45);
      book(m, 'burst', R, life);
      heat(m, i < hot ? 0.5 : 0, 8);
      C.media(m);
    }
  };
  // the struck material's chips and face (strikeLooks.ts): torn rubber, canvas and kit, a wreck's scale; nothing hot
  // where no steel was struck
  const struck = I.look ?? null;
  const steelStruck = !struck || struck.sparks > 0;
  const chipK = struck ? struck.chipK : 1;
  const face0 = struck?.puff ? linearHex(struck.puff[0]) : null, face1 = struck?.puff ? linearHex(struck.puff[1]) : null;
  const chips = (n: number, cone: number, v0: number, v1: number, size: number, col: Rgb, hot: number,
    shapeA: ChunkShape, shapeB: ChunkShape): void => {
    const own = struck?.chips ?? null;
    const count = chipK === 1 ? n : Math.round(n * chipK);
    const warm = steelStruck ? hot : 0;
    for (let i = 0; i < count; i++) {
      coneDir(cone);
      const v = v0 + (v1 - v0) * R();
      const piece = own ? own[i % 2] : null;
      chunk(C, piece ? piece.shape : i % 2 === 0 ? shapeA : shapeB, I.x + nx * 0.05, I.y + ny * 0.05, I.z + nz * 0.05,
        dx * v, dy * v + 2, dz * v, size * (0.6 + 0.8 * R()) * sq * dk, piece ? piece.col : col, 8 + R() * 5,
        i < warm ? 0.9 : steelStruck ? 0.25 * R() : 0, bo + R() * 0.02);
    }
  };
  const darkSpall: Rgb = [SOOT[0] * 1.1, SOOT[1] * 1.1, SOOT[2] * 1.1];
  switch (I.kind) {
    case 'pen': {
      // the jet of spall and armour dust out of the hole, dark at its heart
      puffs(7, 0.24, 8, 15, 1.6, 2.4, 1.1, darkSpall, mix3(SMOKE_AGED, SOOT, 0.35), 0.85, 2);
      // the thin armour-dust ring round the hole, in the plate's plane
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + (R() - 0.5) * 0.8;
        const rx = ux * Math.cos(a) + wx * Math.sin(a), ry = uy * Math.cos(a) + wy * Math.sin(a);
        const rz = uz * Math.cos(a) + wz * Math.sin(a);
        const v = (3 + 2.5 * R()) * sq;
        place(m, I.x + rx * 0.25 + nx * 0.1, I.y + ry * 0.25 + ny * 0.1, I.z + rz * 0.25 + nz * 0.1, bo + 0.01);
        move(m, rx * v + nx * 0.6, ry * v + ny * 0.6 + 0.3, rz * v + nz * 0.6, 3.5, 0.2, 0.9, 0);
        const life = 1.0 + 0.6 * R();
        shape(m, life, 0.2 * s * dk, (0.8 + 0.4 * R()) * s * dk, 2.2, R);
        look(m, mix3(SMOKE_AGED, BLAST_RESIDUE, 0.4), SMOKE_AGED, 0.35, 0.0, 0.4);
        book(m, 'burst', R, life, 2);
        heat(m, 0, 1);
        C.media(m);
      }
      chips(6, 0.45, 9, 18, 0.07, STEEL, 2, 'shard', 'sheet');
      break;
    }
    case 'nonpen':
      // paint, scale and dust knocked off the face
      puffs(2, 0.5, 3, 5, 1.1, 1.5, 0.8, face0 ?? mix3(SMOKE_AGED, BLAST_RESIDUE, 0.3), face1 ?? SMOKE_AGED, 0.5, 0);
      chips(2, 0.7, 5, 10, 0.04, STEEL, 0, 'shard', 'shard');
      break;
    case 'ricochet':
      puffs(1, 0.6, 2, 3, 0.8, 1.1, 0.6, face0 ?? SMOKE_AGED, face1 ?? SMOKE_AGED, 0.35, 0);
      // a glance off rubber, canvas or a burnt hull tears a little of it away
      if (struck?.chips) chips(2, 0.7, 4, 9, 0.05, STEEL, 0, 'shard', 'shard');
      break;
    case 'spaced':
      puffs(2, 0.4, 4, 7, 1.3, 1.8, 0.9, face0 ?? BLAST_RESIDUE, face1 ?? mix3(BLAST_RESIDUE, SMOKE_AGED, 0.5), 0.55, steelStruck ? 1 : 0);
      chips(3, 0.6, 6, 12, 0.08, STEEL, 1, 'sheet', 'sheet');
      break;
    case 'era':
      // the cassette's charge: a dark blast thrown off the plate, its fragments
      puffs(4, 0.35, 6, 12, 2.0, 3.0, 1.7, SOOT, mix3(SOOT, SMOKE_AGED, 0.45), 0.9, 2);
      chips(6, 0.6, 10, 18, 0.12, ERA_CASE, 3, 'sheet', 'brick');
      break;
  }
}

/** Fragments of a nearby burst striking a hull: a few sparks and a puff of paint and dust off the plate. */
export function fragmentStrike(C: BlastContext, x: number, y: number, z: number, nx: number, ny: number, nz: number,
  bo = 0): void {
  const R = C.rand;
  const m = C.m;
  const dk = C.distBoost(x, y, z);
  sparkSpray(C, x, y, z, nx, ny, nz, 6, 12, 1.1, 0.3, 0.02, bo);
  place(m, x + nx * 0.2, y + ny * 0.2, z + nz * 0.2, bo);
  move(m, nx * 1.5, ny * 1.5 + 0.6, nz * 1.5, 2, 0.3, 0.8, 0);
  shape(m, 1.6 + R() * 0.6, 0.3 * dk, 1.4 * dk, 2.2, R);
  look(m, BLAST_RESIDUE, mix3(BLAST_RESIDUE, PROPELLANT, 0.5), 0.55, 0.0, 0.4);
  book(m, 'burst', R, 2.4, 4);
  heat(m, 0, 1);
  C.media(m);
}

// ---------------------------------------------------------------------------------------------------------------
// Water
// ---------------------------------------------------------------------------------------------------------------

export function waterBurst(C: BlastContext, I: GroundBurstInput): void {
  const L = surfaceLook('water');
  const R = C.rand;
  const m = C.m;
  const bo = I.birthOffset ?? 0;
  const s = blastScale(I.chargeKg);
  const sq = Math.sqrt(s);
  const wy = I.y;
  const dk = C.distBoost(I.x, wy, I.z);
  lightPuff(C, 'flash', I.x, wy + 0.5 * s, I.z, 0, 0.5, 0, 0.06, 1.2 * s * dk, 3.2 * s * dk, FLASH_WHITE, FLASH_ORANGE, 0.8, 0, bo);
  // (fx 8) a flash's quarter second in the burst's hue (it took the kill light's 1.9 s orange decay)
  C.lightPulse(I.x, wy + 2 * s, I.z, Math.min(0.6, 0.3 + 0.15 * s), 0, 0.25, BURST_LIGHT_HEX);
  // the column (round 8, DVIDS 930318: white jets driven up together in under a second into one tall narrow column that
  // falls back as a curtain over seconds; ours was four to six big round balls): many smaller puffs launched together
  // at continuous speeds up a tight cone, so their union fills the column from the water to its top, then falls back
  const vTop = 26 * sq;
  const colN = Math.round(14 + 6 * s);
  for (let i = 0; i < colN; i++) {
    const u = (i + R()) / colN;
    const a = R() * TAU, tilt = 0.12 * Math.sqrt(R()), v = vTop * (0.35 + 0.65 * u);
    place(m, I.x + (R() - 0.5) * 0.5 * s, wy + 0.3, I.z + (R() - 0.5) * 0.5 * s, bo + R() * 0.03);
    move(m, Math.cos(a) * Math.sin(tilt) * v, Math.cos(tilt) * v, Math.sin(a) * Math.sin(tilt) * v, 1.2, 0, 0.3, -9.8);
    const life = 2.2 + R() * 1.0;
    shape(m, life, 0.5 * s * dk, (1.3 + 0.9 * u + 0.3 * R()) * s * dk, 2.6, R);
    look(m, L.ejecta, L.dust, 0.92, 0.0, 0.5);
    book(m, 'burst', R, life, 1);
    heat(m, 0, 1);
    C.media(m);
  }
  // its spiky crown: thin fast jets thrown a little wider
  const spikeN = Math.round(6 + 3 * s);
  for (let i = 0; i < spikeN; i++) {
    const a = R() * TAU, tilt = 0.08 + 0.17 * R(), v = vTop * (0.85 + 0.25 * R());
    place(m, I.x + (R() - 0.5) * 0.4 * s, wy + 0.3, I.z + (R() - 0.5) * 0.4 * s, bo + R() * 0.03);
    move(m, Math.cos(a) * Math.sin(tilt) * v, Math.cos(tilt) * v, Math.sin(a) * Math.sin(tilt) * v, 1.0, 0, 0.3, -9.8);
    const life = 1.8 + R() * 0.7;
    shape(m, life, 0.3 * s * dk, (0.7 + 0.3 * R()) * s * dk, 2.4, R);
    look(m, L.ejecta, L.dust, 0.85, 0.0, 0.5);
    book(m, 'burst', R, life, 1);
    heat(m, 0, 1);
    C.media(m);
  }
  // the surge over the surface and the mist the column leaves
  const surgeN = Math.round(4 + 2 * s);
  for (let i = 0; i < surgeN; i++) {
    const a = (i / surgeN) * TAU + (R() - 0.5) * 0.5, v = (6 + R() * 4) * sq;
    place(m, I.x + Math.cos(a) * 0.6 * s, wy + 0.4, I.z + Math.sin(a) * 0.6 * s, bo + R() * 0.05);
    move(m, Math.cos(a) * v, 0.5 + R() * 0.5, Math.sin(a) * v, 2.6, 0.15, 1.0, 0);
    shape(m, 3 + R(), 0.9 * s * dk, (3.8 + R() * 1.2) * s * dk, 2.2, R);
    look(m, L.dust, L.dust, 0.55, 0.03, 0.4);
    book(m, 'burst', R, 3.2, 1);
    heat(m, 0, 1);
    C.media(m);
  }
  const mistN = Math.round(2 + s);
  for (let i = 0; i < mistN; i++) {
    const a = R() * TAU, r = R() * 1.4 * s;
    place(m, I.x + Math.cos(a) * r, wy + 1.0 + R() * 2.0 * s, I.z + Math.sin(a) * r, bo + 0.5 + R() * 0.4);
    move(m, Math.cos(a) * 0.6, 0.3, Math.sin(a) * 0.6, 1.0, 0.25, 1.2, 0);
    shape(m, 4.5 + R() * 1.5, 2.0 * s * dk, (6 + R() * 2) * s * dk, 1.4, R);
    look(m, L.dust, L.dust, 0.32, 0.3, 0.3);
    book(m, 'burst', R, 4.5, 10);
    heat(m, 0, 1);
    C.media(m);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The muzzle: propellant smoke and the dust the blast lifts off the ground
// ---------------------------------------------------------------------------------------------------------------

interface MuzzleInput {
  x: number; y: number; z: number;
  dx: number; dy: number; dz: number;
  caliberMm: number;
  /** the ground under the muzzle (null: no dust) */
  surface: SurfaceKind | null;
  birthOffset?: number;
  /** 0..1: a scoped own-gun shot keeps the gas off the lens */
  nearAtt?: number;
  /**
   * the velocity (m/s) the gas is born with: a moving muzzle's (EFFECT_ATTACHMENT_POLICY.muzzleSmoke), which the gas's
   * own drag (4.2-4.5 /s, at least MUZZLE_SMOKE_CARRY_DRAG_MIN) sheds so it trails the hull; the ground's dust stays
   */
  carry?: Readonly<ArrayLike<number>>;
}

export function muzzleBlast(C: BlastContext, I: MuzzleInput): void {
  const R = C.rand;
  const m = C.m;
  const bo = I.birthOffset ?? 0;
  const s = Math.max(0.35, Math.min(1.6, I.caliberMm / 120));
  const att = I.nearAtt ?? 1;
  const cx = I.carry ? I.carry[0] : 0, cy = I.carry ? I.carry[1] : 0, cz = I.carry ? I.carry[2] : 0;
  // propellant gas: thrown out of the bore, it stops a few metres out and swells into a pale cloud that drifts off
  // (round 4: three to five puffs spaced along the bore read as a row of cotton balls; the gas is one cloud: more,
  // smaller, overlapping puffs strung continuously along the throw, spreading sideways, wider than tall, thinner)
  const gasN = Math.round(6 + 3 * s);
  for (let i = 0; i < gasN; i++) {
    const along = (i + R() * 0.9) / gasN;
    const v = (8 + 26 * (1 - along) * (1 - along)) * s;
    const side = (R() - 0.5) * 0.5;
    // a puff born after the shot leaves from where the moving muzzle is then
    const late = R() * 0.03;
    place(m, I.x + I.dx * 0.4 + cx * late, I.y + I.dy * 0.4 + cy * late, I.z + I.dz * 0.4 + cz * late, bo + late);
    move(m, I.dx * v + side * I.dz * v + cx, I.dy * v + (R() - 0.3) * 1.4 + cy, I.dz * v - side * I.dx * v + cz, 4.2, 0.4, 0.9, 0);
    shape(m, 2.2 + R() * 1.4, 0.5 * s, (1.8 + 1.8 * along + R() * 0.8) * s, 2.8, R);
    look(m, PROPELLANT, PROPELLANT, 0.42 * att, 0.0, 0.3);
    book(m, 'billow', R, 3.4, 6);
    card(m, 1.2 + R() * 0.4, R, 0.3);
    heat(m, i < 2 ? 0.9 : 0.4, 9);
    C.media(m);
  }
  // the brake's side jets leave two lobes beside the muzzle
  for (let sgn = -1; sgn <= 1; sgn += 2) {
    const lx = I.dz * sgn, lz = -I.dx * sgn;
    place(m, I.x, I.y, I.z, bo);
    move(m, lx * 9 * s + I.dx * 2 + cx, 0.6 + cy, lz * 9 * s + I.dz * 2 + cz, 4.5, 0.3, 0.9, 0);
    shape(m, 2.2 + R(), 0.5 * s, (1.8 + R() * 0.6) * s, 2.8, R);
    look(m, PROPELLANT, PROPELLANT, 0.45 * att, 0.0, 0.35);
    book(m, 'billow', R, 3.0, 6);
    heat(m, 0.5, 10);
    C.media(m);
  }
  // ground dust: the blast wave lifts the surface under and ahead of the muzzle
  if (I.surface) {
    const L = surfaceLook(I.surface);
    const gy = C.groundY(I.x, I.z);
    const hAbove = I.y - gy;
    const k = L.blastDust * Math.max(0, 1 - Math.max(0, hAbove - 1.6) / 2.4) * s;
    if (k > 0.05) {
      // (round 2: a few tall opaque puffs stood in a row of tan balls for three seconds; the blast lifts a low, wide,
      // thin sheet that rolls out and settles)
      const n = Math.round(5 + 5 * Math.min(1.3, k));
      for (let i = 0; i < n; i++) {
        // mostly ahead of the bore, some to the sides
        const a = Math.atan2(I.dz, I.dx) + (R() - 0.5) * 2.6;
        const r = 1.0 + R() * 3.0;
        const v = (5 + R() * 6) * Math.sqrt(k);
        const px = I.x + Math.cos(a) * r + I.dx * 1.5, pz = I.z + Math.sin(a) * r + I.dz * 1.5;
        place(m, px, C.groundY(px, pz) + 0.45, pz, bo + 0.02 + R() * 0.06);
        move(m, Math.cos(a) * v, 0.6 + R() * 0.7, Math.sin(a) * v, 2.6, 0.12, 1.0, 0);
        shape(m, (1.8 + R() * 1.2) * L.hang, 0.6, (2.0 + R() * 1.2) * Math.min(1.4, 0.6 + k), 2.2, R);
        // (round 4: a flat beige plate on the ground) a thin, roiling sheet a metre or two high
        look(m, L.dust, L.dust, Math.min(0.4, 0.14 + 0.18 * k) * att, 0.06, 0.3);
        book(m, 'burst', R, 3.0, 4);
        card(m, 1.4 + R() * 0.5, R, 0.12);
        heat(m, 0, 1);
        C.media(m);
      }
      // (round 8, DVIDS 883259: an Abrams firing on sand raises a grey-tan cloud round the whole hull that climbs to three
      // or four times its height in three seconds and rolls on; DVIDS 966637: an M777 on grass, a brown cloud ahead of the
      // muzzle that is a faint haze by +2.4 s) on dry ground the blast also raises a cloud round the muzzle's ground point
      // and the hull's front that climbs and rolls out downwind, by the ground's blast dust (sand most, dirt a little)
      const dry = k - 0.6;
      if (dry > 0) {
        const cn = Math.round(2 + 5 * Math.min(1.2, dry));
        const heading = Math.atan2(I.dz, I.dx);
        for (let i = 0; i < cn; i++) {
          const a = heading + (R() - 0.5) * 3.8;
          const r = 1.0 + R() * 3.0;
          const back = (R() - 0.3) * 2.5;
          const px = I.x + Math.cos(a) * r - I.dx * back, pz = I.z + Math.sin(a) * r - I.dz * back;
          place(m, px, C.groundY(px, pz) + 0.6, pz, bo + 0.04 + R() * 0.2);
          const v = (2.5 + 3 * R()) * Math.sqrt(k);
          move(m, Math.cos(a) * v, 0.8 + 0.8 * R(), Math.sin(a) * v, 1.6, (0.35 + 0.35 * R()) * Math.min(1.5, k), 1.0, 0);
          const life = (2 + 4 * Math.min(1.2, dry) + 1.5 * R()) * L.hang;
          const size1 = (3.2 + 2 * R()) * Math.min(1.6, k) * Math.sqrt(s);
          shape(m, life, 1.2, size1, 1.9, R);
          look(m, mix3(L.dust, L.ejecta, 0.2), L.dust, Math.min(0.55, 0.22 + 0.2 * k) * att, 0.08, 0.45);
          book(m, 'burst', R, life, 3);
          card(m, 1.1 + R() * 0.3, R, 0.2);
          heat(m, 0, 1);
          C.media(m);
        }
      }
    }
  }
}

// EF.01 (the owner, 2026-10-12: the dust "separated into little clouds ... instead of being continuous"): a track's skirt
// is raised every trackSkirtSpacing() metres of its travel (trailCadence), born at SKIRT_BORN of its full size, wide
// (SKIRT_ASPECT0..+SKIRT_ASPECT_SPAN), the burst flipbook's visible core ~SKIRT_CORE of the card. The ground sets how
// dense the dust is (k) and only a little how big (k^0.25): light grass dust is a thinner veil, not a string of smaller
// balls.
// dust-sheets-283 (the owner, 2026-12-08: "a bunch of individual round clouds with gaps between when they spawn"): EF.01
// spaced the bodies against the card's WIDTH (2.2-2.7 m at speed against a 1.0-1.6 m tall core), which only overlaps
// seen side-on; from behind, the length of the track projects onto the core's height and every spacing was a gap, the
// newest body up to 2.7 m behind the hull. The spacing is now the trails' one law (trailCadence.trailSpacing) on the
// newborn core's height, about 3.5 times as many bodies, each a thinner veil (SKIRT_THIN) and shorter-lived
// (SKIRT_HANG) so the trail keeps its density, its length and the fleet's skirt budget.
const SKIRT_SIZE0 = 2.3, SKIRT_SIZE_SPAN = 1.0, SKIRT_BORN = 0.6, SKIRT_ASPECT0 = 2.4, SKIRT_ASPECT_SPAN = 0.8;
const SKIRT_CORE = 0.7, SKIRT_THIN = 0.55, SKIRT_HANG = 1;
function skirtScale(intensity: number, k: number, dk: number): number {
  return (0.7 + 0.6 * intensity) * Math.pow(Math.max(0.05, k), 0.25) * dk;
}

// (dust-sheets-283, D4b) continuity is a property of the screen: past SKIRT_SCREEN_NEAR_M from the camera a newborn body
// keeps the drawn size it has there (it grows with the distance), so a far hull's trail stays as continuous on screen
// while it lays fewer, larger bodies, and the skirt budget goes to the trails near the camera. The 14v14 desert opening
// (every hull on the move at once) refused 316 births of the trails within 60 m of the camera while the bodies kept
// their size to 90 m.
const SKIRT_SCREEN_NEAR_M = 50;
/** A skirt body's growth with its distance from the camera (m): 1 near, the distance over SKIRT_SCREEN_NEAR_M beyond. */
export function trackSkirtReach(camDistM: number): number {
  return Math.max(1, camDistM / SKIRT_SCREEN_NEAR_M);
}

/** The even spacing (m) between one track's skirt bodies: the trails' continuity law (trailSpacing) on the visible core
 *  of the smallest newborn body (its height: the card's narrow side). `dk`: the bodies' growth (trackSkirtReach times the
 *  caller's crowding spread), the same factor trackSkirt sizes them by. */
export function trackSkirtSpacing(intensity: number, k: number, dk: number): number {
  return trailSpacing(SKIRT_SIZE0 * skirtScale(intensity, k, dk) * SKIRT_BORN * SKIRT_CORE);
}

/**
 * A moving hull's trailing dust skirt (one body; the caller spaces them by travel, trackSkirtSpacing): low, wide cards
 * of the ground's own dust left behind the track, rolling out and up a little and drifting off with the wind, scaled by
 * the speed (`intensity` 0..1) and the ground (`k`: heavy on sand, light on grass). Wet ground and snow take none (their
 * spray and powder are the battle's). Returns the body's life (s): the caller retires its count of live bodies by it.
 */
export function trackSkirt(C: BlastContext, x: number, gy: number, z: number, dx: number, dz: number, intensity: number,
  surface: SurfaceKind, k: number, bo: number, grow = 1): number {
  const L = surfaceLook(surface);
  const R = C.rand;
  const m = C.m;
  // `grow`: the caller's size factor, trackSkirtSpacing's same (trackSkirtReach with the camera distance, times its
  // crowding spread: bigger bodies at a wider spacing)
  const dk = grow;
  const dl = Math.hypot(dx, dz) || 1;
  const fx = dx / dl, fz = dz / dl;
  const back = 0.6 + R() * 1.0;
  // born at its trail's place (the track's contact): the newest body lies within one trail spacing of the hull, so the
  // trail starts at the track (dust-sheets-283: 0.4 m further back, plus a spacing, left a gap behind the hull)
  place(m, x + (R() - 0.5) * 0.6, gy + 0.35 + R() * 0.25, z + (R() - 0.5) * 0.6, bo);
  // left behind: no forward speed, a slow roll back, out and up, then the wind
  move(m, -fx * back + (R() - 0.5) * 0.8, 0.25 + R() * 0.35, -fz * back + (R() - 0.5) * 0.8, 1.5, 0.06 + R() * 0.08, 1.0, 0);
  // (EF.01) a shorter hang than the sparse bodies had: the trail is laid four times as densely
  const life = (2.8 + R() * 1.8) * (0.7 + 0.5 * intensity) * L.hang * SKIRT_HANG;
  const size1 = (SKIRT_SIZE0 + R() * SKIRT_SIZE_SPAN) * skirtScale(intensity, k, dk);
  shape(m, life, size1 * SKIRT_BORN, size1, 2.0, R);
  // neighbours overlap (1.7x from birth, more as the bodies grow): each is a thin veil
  look(m, mix3(L.ejecta, L.dust, 0.65), L.dust, Math.min(0.42, (0.12 + 0.17 * intensity) * k) * SKIRT_THIN, 0.15, 0.4);
  book(m, 'burst', R, life, 4);
  // a skirt lies wide and low
  card(m, SKIRT_ASPECT0 + R() * SKIRT_ASPECT_SPAN, R, 0.05);
  heat(m, 0, 1);
  C.media(m);
  return life;
}

/** A low dust surge driven out along the ground from under a blast (a hull cooking off, a wall coming down). */
export function dustSurge(C: BlastContext, x: number, y: number, z: number, s: number, surface: SurfaceKind,
  bo: number): void {
  const L = surfaceLook(surface === 'water' ? 'soil' : surface);
  const R = C.rand;
  const m = C.m;
  const sq = Math.sqrt(s);
  const dk = C.distBoost(x, y, z);
  // a continuous skirt of wide, flat cards close to the ground (round 2's ring of round puffs read as a row of balls)
  const n = Math.round((8 + 3 * s) * Math.sqrt(L.dustK));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + (R() - 0.5) * 0.7;
    const v = (5 + R() * 5) * sq;
    place(m, x + Math.cos(a) * 1.2 * s, y + 0.35, z + Math.sin(a) * 1.2 * s, bo + R() * 0.06);
    move(m, Math.cos(a) * v, 0.3 + R() * 0.3, Math.sin(a) * v, 2.6, 0.08, 0.9, 0);
    shape(m, (4.5 + R() * 2) * Math.min(1.5, sq), 0.9 * s * dk, (2.6 + R() * 1.2) * s * Math.sqrt(L.dustK) * dk, 2.2, R);
    look(m, mix3(L.ejecta, L.dust, 0.65), L.dust, Math.min(0.7, 0.42 * L.dustK + 0.12), 0.05, 0.4);
    book(m, 'burst', R, 3.8, 1);
    card(m, 2.0 + R() * 0.8, R, 0.06);
    heat(m, 0, 1);
    C.media(m);
  }
}

/**
 * (fx 8o, wave 356's critics on a kill: "a flat, lingering dust sheet at 3-4 s") the dust a hull's death throws off the
 * ground round it: puffs kicked out from under the hull's skirts that stall, rise and roll up into billows as they swell,
 * holding to nearly half their lives and gone within three to five seconds; round cards in the turbulent medium, never the
 * wide flat skirt a ground burst lays (dustSurge). (fx 8s, the w6p film: 8o's dust read as nothing — seven faint, small,
 * dark puffs that ended under the hull) out past the hull's sides, tan, dense enough to read, a cook-off's a full ring.
 * `s` the push: ~0.8 a plain kill, ~1.6 an ammunition cook-off.
 */
export function killDust(C: BlastContext, x: number, y: number, z: number, s: number, surface: SurfaceKind,
  bo: number): void {
  const L = surfaceLook(surface === 'water' ? 'soil' : surface);
  const R = C.rand;
  const m = C.m;
  const sq = Math.sqrt(s);
  const dk = C.distBoost(x, y, z);
  const n = Math.round((6 + 4 * s) * Math.sqrt(L.dustK));
  // (HE look v2, the coordinator: "the snow-dust puffs read as flat white cotton ... eroded, low, fast-settling") powder
  // thrown off snow stays low, small, faint and short, and settles instead of billowing up
  const snow = surface === 'snow';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + (R() - 0.5) * 0.7;
    // (fx 9, wave 405: "flat tan cutouts with jagged, star-shaped edges, pressed onto the hull side at hull height; it
    // should billow up off the ground around the tracks") born at the ground just outside the tracks, small, rising as it
    // swells, in the smooth medium (a ball that develops lobes), fading in: billows climbing off the ground round the hull
    const r0 = (2.0 + R() * 0.6) * sq, v = (2.0 + R() * 3.0) * sq;
    place(m, x + Math.cos(a) * r0, y + 0.12 + R() * 0.15, z + Math.sin(a) * r0, bo + R() * 0.1);
    move(m, Math.cos(a) * v, snow ? 0.5 + R() * 0.4 : 1.4 + R() * 1.0, Math.sin(a) * v, snow ? 2.6 : 2.0,
      snow ? 0.05 : 0.6 + R() * 0.3, 0.9, snow ? -0.6 : 0);
    const life = (2.8 + R() * 1.2) * Math.min(1.3, sq) * (snow ? 0.5 : 1);
    shape(m, life, 0.5 * sq * dk, (3.0 + R() * 1.6) * sq * Math.sqrt(L.dustK) * dk * (snow ? 0.65 : 1), 2.0, R);
    look(m, mix3(L.ejecta, L.dust, 0.78), L.dust, Math.min(0.55, 0.38 * L.dustK + 0.14) * (snow ? 0.7 : 1), 0.12, 0.45);
    book(m, 'burst', R, life * 1.2);
    card(m, 1.0 + R() * 0.2, R, 0.06);
    heat(m, 0, 1);
    C.media(m);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Fire: a hull's fireball, a burning column's tick, a smouldering wreck
// ---------------------------------------------------------------------------------------------------------------

/** How a hull died, for its death fire: an ammunition cook-off, a plain kill (no ammunition explosion), a burn-out; or
 *  the Studio's stand-in shell burst on open ground ('burst': the blast every non-rack kill had before fx 8o). */
export type KillFireKind = 'ammorack' | 'shot' | 'fire' | 'burst';

/**
 * A hull's death fireball, cooling into the column's first soot. An ammunition cook-off's is the big one (bigger,
 * taller, more of everything); a burn-out's a middling flare. (fx 8o, wave 356's critics on a plain kill: "far too big for
 * a kill without an ammunition explosion: a fireball wider than the tank swallows the turret") a plain kill's is a short
 * flash of burning fuel and propellant venting from the hull, about the hull's own width, gone to soot within a second,
 * its smoke climbing steadily rather than towering; and every kill's flash lights the media round the hull from inside
 * (a glow with distance falloff), never a flat disc.
 */
export function killFireball(C: BlastContext, x: number, y: number, z: number, kind: KillFireKind, bo: number): void {
  const R = C.rand;
  const m = C.m;
  const rack = kind === 'ammorack', plain = kind === 'shot';
  // (wave 266: the fireball barely outgrew the hull, one smooth brown ball whose billows froze after ~2 s) a fireball
  // well past the hull's size, rolling up and out in lobes of different sizes; it burns out within a second or so into
  // black soot, which keeps churning (each flipbook plays its whole life) as it climbs into the column
  // (the coordinator, media's combat review 10-13: "kill fireballs read as clusters of round orange cotton balls ... many
  // times the size of the tank, filling 30-50 % of the frame; the kill hides its own subject") a smaller fire at the hull
  const S = rack ? 1.25 : plain ? 0.55 : kind === 'fire' ? 0.85 : 1.0;
  const dk = C.distBoost(x, y, z);
  // the flash inside the fire: the media round the hull lit from within, falling off with the distance from its heart
  C.glow(x, y + 0.4, z, (rack ? 6.5 : plain ? 3.2 : 4.5) * dk, rack ? 1.6 : plain ? 1.0 : 1.2, rack ? 0.7 : plain ? 0.45 : 0.6, bo);
  // 0. (fx 9, wave 405 on the cook-off: "a smooth peach balloon, with no white-hot core, sooty skin or turbulence") the
  //    cook-off's white-hot heart: two short, small puffs at the hull's centre, hotter than the lobes (the ramp's pale
  //    yellow at their cores), gone within half a second
  if (rack) {
    for (let i = 0; i < 2; i++) {
      place(m, x + (R() - 0.5) * 0.8, y + 0.3 + R() * 0.5, z + (R() - 0.5) * 0.8, bo - R() * 0.02);
      move(m, (R() - 0.5) * 1.5, 2.5 + R() * 2.0, (R() - 0.5) * 1.5, 2.0, 1.5, 0.3, 0);
      // (the combat review: "a fast, bright core that collapses within about 0.3 s") a third of a second
      const life = 0.26 + R() * 0.08;
      shape(m, life, 1.2 * dk, (2.6 + R() * 1.0) * S * 0.6 * dk, 2.2, R);
      look(m, SOOT, SOOT, 0.95, 0.0, 0.35);
      book(m, 'burst', R, life);
      heat(m, 1.5 + R() * 0.05, 4.5);
      C.media(m);
    }
  }
  // 1. the fire: lobes swelling fast out of the hull, hot at the heart, burnt out to soot by ~1.5 s (a plain kill's
  //    by ~0.6 s)
  // (the combat review: "repeated soft spheres ... the shape must break up rather than read as a stack of spheres; the fire
  // must stay mostly at the hull, the tank readable through it") more, smaller lobes held low round the hull, each
  // starting mid-billow and spinning (turbulent from the first frame), a little translucent, their heat gone within
  // about 0.3 s so the fire collapses into dark, turbulent smoke climbing off the hull
  const n = rack ? 10 : plain ? 4 : 7;
  for (let i = 0; i < n; i++) {
    // (fx 8, the killcam critics after 7d/7e: "black smoke hanging in front of the camera instead of climbing away")
    // the lobes are driven up more than out — a fireball climbs on its own heat — so nothing thrown sideways stalls
    // round a close camera
    const a = (i / n) * TAU + (R() - 0.5) * 1.2, b = 0.3 + R() * 0.7, v = (1.5 + R() * 2.5) * S;
    place(m, x + (R() - 0.5) * 1.6, y + (R() - 0.35) * 1.0, z + (R() - 0.5) * 1.6, bo - R() * 0.03);
    move(m, Math.cos(a) * Math.sin(b) * v, (4.0 + R() * 3.5) * S, Math.sin(a) * Math.sin(b) * v, 2.0, 3.2 * S, 0.6, 0);
    // lobes of different sizes, so their union is lumpy rather than one smooth ball
    const size1 = (3.2 + R() * 3.0) * S * dk;
    const life = plain ? 1.6 + R() * 0.8 : 2.6 + R() * 1.2;
    shape(m, life, size1 * 0.45, size1, 4, R);
    look(m, SOOT, mix3(SOOT, SMOKE_AGED, 0.2), 0.86, 0.0, 0.5);
    // (fx 9: "no turbulence") every kill's lobes start mid-billow — developed, turbulent shapes from their first frame,
    // never a smooth balloon — each at its own stage, and roll; every flipbook still plays its whole life
    book(m, 'billow', R, life, 8 + Math.floor(R() * 18));
    m.spin = (R() - 0.5) * 0.6;
    // orange-yellow at the heart (round 4 and b5: never white), and gone fast: the heat falls to a fifth within about
    // 0.3 s (cool 6; a plain kill's 7), so the orange is the kill's first beat, not its body
    heat(m, (plain ? 1.05 : 1.15) + R() * 0.15, plain ? 7.0 : 6.0);
    C.media(m);
  }
  // 1b. (fx 9: "no sooty skin") a cook-off's sooty skin: dark, faintly glowing smoke torn off the fireball's outside in
  //     its first fifth of a second, thrown out and up with the lobes so the orange body swells inside a soot shell
  if (rack) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + (R() - 0.5) * 0.9;
      place(m, x + Math.cos(a) * 0.8 * S, y + 0.8 + R() * 1.2, z + Math.sin(a) * 0.8 * S, bo + 0.05 + R() * 0.1);
      move(m, Math.cos(a) * (3 + R() * 2) * S, (3.5 + R() * 2.5) * S, Math.sin(a) * (3 + R() * 2) * S, 1.6, 2.8 * S, 0.7, 0);
      const life = 2.2 + R() * 0.8;
      shape(m, life, 2.0 * S * dk, (5.0 + R() * 2.5) * S * dk, 3.0, R);
      look(m, SOOT, mix3(SOOT, SMOKE_AGED, 0.25), 0.9, 0.05, 0.45);
      book(m, 'billow', R, life, 10 + Math.floor(R() * 20));
      heat(m, 0.3, 3.5);
      C.media(m);
    }
  }
  // 2. the soot: black smoke rolling out of the top of the fire over the first second, climbing and spreading
  const sn = rack ? 6 : plain ? 2 : 4;
  for (let i = 0; i < sn; i++) {
    const a = R() * TAU;
    place(m, x + (R() - 0.5) * 2.0, y + 1.5 + R() * 2.0 * S, z + (R() - 0.5) * 2.0, bo + 0.2 + i * (0.6 / sn) + R() * 0.1);
    // (fx 8) it climbs away hard and leans off with the wind: a column going up out of the frame, not a pall hanging
    // round the camera; (fx 8o) a plain kill's climbs steadily out of the hull: smoke, not a towering cloud
    move(m, Math.cos(a) * 1.2 * S, (5 + R() * 3) * S, Math.sin(a) * 1.2 * S, 1.2, plain ? 2.4 + R() * 0.8 : 4.2 + R() * 1.4, 1.0, 0);
    const size1 = (6.5 + R() * 4.5) * S * dk;
    const life = plain ? 4 + R() * 2 : 6 + R() * 3;
    shape(m, life, size1 * 0.35, size1, 2.2, R);
    look(m, SOOT, mix3(SOOT, SMOKE_AGED, 0.3), 0.9, 0.15, 0.55);
    book(m, 'billow', R, life);
    heat(m, 0.5, 3.0);
    C.media(m);
  }
  // 3. the hull's own pieces thrown out of the fire (round 7b, wave m2: "no debris"): hot fragments of plate and fittings,
  // glowing as they fly, cooling as they fall, lying round the wreck
  const fragN = rack ? 22 : plain ? 5 : 14;
  for (let i = 0; i < fragN; i++) {
    const a = R() * TAU, up = 0.35 + R() * 0.6, v = (6 + R() * 12) * S;
    chunk(C, i % 3 === 0 ? 'sheet' : 'stone', x + (R() - 0.5) * 1.2, y + 0.8 + R(), z + (R() - 0.5) * 1.2,
      Math.cos(a) * (1 - up) * v, up * v + 2, Math.sin(a) * (1 - up) * v,
      (plain ? 0.08 + Math.pow(R(), 2) * 0.16 : 0.12 + Math.pow(R(), 2) * 0.35), STEEL, 16 + R() * 8, 0.85 + R() * 0.15,
      bo + R() * 0.05);
  }
}

const EXHAUST_DIESEL: Rgb = [0.044, 0.04, 0.036];
const EXHAUST_DIESEL_AGED: Rgb = [0.16, 0.155, 0.148];
const EXHAUST_TURBINE: Rgb = [0.26, 0.255, 0.24];

/**
 * An engine's exhaust (round 7b, wave m2: "engine smoke rising as straight chimney columns"): a puff born at the stack
 * with the hull's own motion plus the gas's exit (back off the deck and up), which drag hands over to the wind as it
 * rises; under way the plume streams back off the deck and bends with the wind, at rest it leans downwind, and it swells,
 * thins and tears apart within a few seconds (the media's shear, eddies and torn rims). A diesel's is grey-brown and
 * denser, a turbine's a pale thin haze. `vx/vz` the hull's velocity, `fx/fz` its forward (unit).
 */
export function exhaustPuff(C: BlastContext, x: number, y: number, z: number, vx: number, vz: number, fx: number, fz: number,
  intensity: number, sooty: boolean, bo: number): void {
  const R = C.rand;
  const m = C.m;
  const dk = C.distBoost(x, y, z);
  // EF.01: under way the gas leaves the stack into the hull's wake, already spread (born wider, a card stretched across
  // the frame) and torn apart sooner; the caller lays the puffs exhaustSpacing() apart so they join into one streak. At
  // rest (sq 0) the puff is round 7b's to the last draw.
  const sq = exhaustSpeedK(Math.hypot(vx, vz));
  const exit = 1.2 + R() * 0.8 + intensity * 0.8;
  place(m, x + (R() - 0.5) * 0.2, y + 0.15, z + (R() - 0.5) * 0.2, bo - R() * 0.03);
  move(m, vx * 0.85 - fx * exit + (R() - 0.5) * 0.4, 0.9 + R() * 0.6 + intensity * 0.8, vz * 0.85 - fz * exit + (R() - 0.5) * 0.4,
    1.5, 0.45 + R() * 0.35, 1.15, 0);
  const life = (sooty ? 2.6 + R() * 1.4 : 1.6 + R() * 0.9) * (1 - EXHAUST_TEAR_K * sq);
  const size1 = (sooty ? 2.2 + R() * 1.2 : 1.6 + R() * 0.8) * (0.7 + 0.5 * intensity) * dk;
  shape(m, life, EXHAUST_BORN * dk * (1 + EXHAUST_BORN_K * sq), size1, 1.7, R);
  if (sooty) look(m, EXHAUST_DIESEL, EXHAUST_DIESEL_AGED, Math.min(0.62, 0.3 + 0.28 * intensity) * (1 - EXHAUST_THIN_K * sq), 0.05, 0.6);
  else look(m, EXHAUST_TURBINE, EXHAUST_TURBINE, (0.1 + 0.12 * intensity) * (1 - EXHAUST_THIN_K * sq), 0.08, 0.6);
  book(m, 'billow', R, life);
  if (sq > 0) m.aspect = 1 + EXHAUST_ASPECT_K * sq;
  heat(m, 0, 1);
  C.media(m);
}

// EF.01: the exhaust under way (exhaustPuff and exhaustSpacing share these): full effect from EXHAUST_FULL_MPS
const EXHAUST_FULL_MPS = 10, EXHAUST_BORN = 0.35, EXHAUST_BORN_K = 1.6, EXHAUST_ASPECT_K = 1.0, EXHAUST_TEAR_K = 0.35;
const EXHAUST_THIN_K = 0.25, EXHAUST_CORE = 0.65;
function exhaustSpeedK(speedMps: number): number {
  return speedMps > 0.05 ? Math.min(1, speedMps / EXHAUST_FULL_MPS) : 0;
}

/** The even spacing (m) of a running hull's exhaust puffs along its travel: a newborn puff's visible core (born width x
 *  the billow's core) reaches its neighbour, so the plume is one streak under way (the caller's rest rate rules at a
 *  stand). */
export function exhaustSpacing(speedMps: number, dk: number): number {
  const sq = exhaustSpeedK(speedMps);
  return EXHAUST_BORN * dk * (1 + EXHAUST_BORN_K * sq) * (1 + EXHAUST_ASPECT_K * sq) * EXHAUST_CORE;
}

const STEEL: Rgb = [0.055, 0.053, 0.05];

/** One tick of a burning hull's column (stage 1 fresh .. 0 burnt out; scale = the column's own x distance boost). */
export function columnPuff(C: BlastContext, x: number, y: number, z: number, stage: number, scale: number, bo: number): void {
  const R = C.rand;
  const m = C.m;
  const a = R() * TAU, r = R() * 0.6 * scale;
  place(m, x + Math.cos(a) * r, y + 1.0 + R() * 0.8, z + Math.sin(a) * r, bo);
  // (round 3: round 2's column stood 15 m tall and stopped like a sausage) each puff lives long, keeps swelling as it
  // climbs and thins from the middle of its life, so the column widens, greys and fades into the sky
  // (wave 266: still a tube of one width, of same-sized puffs, ending at one height) each body's size, life, climb and
  // wind pick-up vary, and now and then the fire gulps a bigger, denser one: the column swells and pinches, ends at a
  // ragged height, and its bodies take the wind slowly (low drag), so it bends over downwind as it rises
  const gulp = R() < 0.22;
  // (fx 8h, the killcam critics: "black smoke hanging in front of the camera instead of climbing away") the fire drives
  // its smoke up hard out of the hull (a hot plume leaves at several m/s) and each body starts narrower and swells more
  // slowly, so the column is a few metres wide at the deck and widens with height — it climbs out of a close camera's
  // frame instead of standing round it as a pall
  move(m, Math.cos(a) * 0.6, 3.2 + R() * 1.6, Math.sin(a) * 0.6, 0.28 + R() * 0.12,
    (1.8 + 1.3 * stage) * (0.75 + R() * 0.5), 0.7 + R() * 0.5, 0);
  const size1 = (9 + R() * 9) * scale * (gulp ? 1.45 : 1);
  const life = 10 + R() * 9;
  shape(m, life, Math.max(1.4 * scale, size1 * 0.12), size1, 1.25, R);
  // fresh smoke is black; it greys as it rises, cools and thins (and the whole column greys as the fire burns out)
  // (b5: at 12-18 s the column's crown had aged to a sunlit tan-brown) it stays a dark grey well up the column
  const crown = mix3(SOOT, SMOKE_AGED, 0.3 + 0.35 * (1 - stage));
  look(m, stage > 0.5 ? SOOT : mix3(SOOT, SMOKE_AGED, 0.3), crown,
    Math.min(0.95, (0.5 + 0.3 * stage) * (gulp ? 1.2 : 0.85 + R() * 0.3)), 0.2, 0.35 + R() * 0.3);
  book(m, 'billow', R, life * (0.85 + R() * 0.3));
  heat(m, 0.55 * stage, 2.4);
  C.media(m);
}

/** A smouldering wreck after its fire: thin grey smoke that rises slowly and drifts. */
export function smolderPuff(C: BlastContext, x: number, y: number, z: number, k: number, bo: number): void {
  const R = C.rand;
  const m = C.m;
  place(m, x + (R() - 0.5) * 1.4, y + 1.2 + R() * 0.6, z + (R() - 0.5) * 1.4, bo);
  move(m, (R() - 0.5) * 0.4, 0.8 + R() * 0.6, (R() - 0.5) * 0.4, 0.9, 0.9 + R() * 0.3, 1, 0);
  shape(m, 7 + R() * 3, 1.0 + R() * 0.4, 5 + R() * 2, 1.4, R);
  look(m, BLAST_RESIDUE, mix3(BLAST_RESIDUE, PROPELLANT, 0.5), 0.12 + 0.22 * k, 0.5, 0.4);
  book(m, 'billow', R, 8, 12);
  heat(m, 0, 1);
  C.media(m);
}

// ---------------------------------------------------------------------------------------------------------------
// A crater's own ejecta (crater-render-spec §D: live events only)
// ---------------------------------------------------------------------------------------------------------------

/**
 * The clods a dug crater throws out of its bowl, landing on its rim and blanket between R and 1.6 R (each one aimed
 * so it comes to rest on the deformed ground where it lands: `heightAt` is base + the overlay), where they lie ~20 s
 * and settle in (round 7: its ring of rim dust cards read as "haystack puffs"; the burst's own ring is the one ring). The burst itself (its flash, its cloud, its surge) is the munition's own, drawn from the same
 * tick's blast; this is the ground's part. Never for a settled crater.
 */
export function craterEjecta(C: BlastContext, x: number, z: number, radiusM: number, surface: SurfaceKind,
  heightAt: (x: number, z: number) => number, bo: number): void {
  const L = surfaceLook(surface === 'water' ? 'soil' : surface);
  const R = C.rand;
  const k = C.k;
  const y0 = heightAt(x, z) + 0.2;
  const n = Math.round((10 + 6 * radiusM) * Math.max(0.4, L.chunkK));
  const shapeId: ChunkShape = surface === 'rock' || surface === 'concrete' ? 'stone' : 'clod';
  const drag = 0.25;
  for (let i = 0; i < n; i++) {
    const a = R() * TAU;
    const d = radiusM * (1 + 0.6 * Math.sqrt(R()));
    const lx = x + Math.cos(a) * d, lz = z + Math.sin(a) * d;
    const land = heightAt(lx, lz);
    const T = 0.55 + R() * 0.55 + 0.08 * radiusM;
    const s = (1 - Math.exp(-drag * T)) / drag;
    const soil = surface === 'snow' && i % 3 === 0;
    k.shape = shapeId; k.x = x + Math.cos(a) * 0.3 * radiusM; k.y = y0; k.z = z + Math.sin(a) * 0.3 * radiusM; k.birthOffset = bo + R() * 0.05;
    k.vx = (lx - k.x) / s; k.vz = (lz - k.z) / s; k.vy = (land - y0 + 4.9 * T * T) / s; k.life = T + 16 + R() * 8;
    k.ax = R() - 0.5; k.ay = R() - 0.5; k.az = R() - 0.5; k.spin = 5 + R() * 10;
    k.scale = (0.08 + Math.pow(R(), 2) * 0.28) * Math.sqrt(radiusM / 1.6) * L.chunkScale; k.groundY = land; k.drag = drag;
    const col = soil ? UNDER_SNOW_SOIL : L.chunk;
    const tint = 0.8 + R() * 0.4;
    k.r = col[0] * tint; k.g = col[1] * tint; k.b = col[2] * tint; k.heat = 0; k.seed = R();
    C.chunk(k);
  }
}
