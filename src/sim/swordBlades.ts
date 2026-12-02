/**
 * swordBlades.ts — Sword Tanks' one mechanism (sword-tanks-281; owner 2026-12-02: "make a game mode thats like the tanks
 * have swords and fight like dynamic sword tanks"). Every hull carries one rigid blade on its turret ring, laid where the
 * crew aims at the mode's one traverse rate, out from the gun's trunnion where the barrel was. Nothing animates a swing: the stroke is the blade's traverse plus the hull's
 * motion, and a hit costs what the blade's speed against the struck surface says.
 *
 * Hits are swept, never one overlap test (melee games trace points along the blade from their last positions because a
 * fast stroke passes through a single collider). Each tick, `samples` points along the blade are traced from where they
 * were to where they are, in the struck hull's own frame: the previous points are carried by the target's motion over
 * the tick (M_B(t) · M_B(t−1)⁻¹), so the segment is the blade's motion RELATIVE to the hull, and two hulls closing at full
 * boost cannot pass through each other between ticks. The segments go through the shells' plate trace (armor.ts
 * traceTank), so a hit knows the plate and the face it struck.
 *
 * The speed is the relative displacement over the tick, taken from the swept positions before any contact is resolved.
 * Damage is a share of the target's max hit points: baseShare · ((v − floor) / span)² · the struck face's factor, capped.
 * A blade that tracks its target (no relative motion) costs nothing. A strike stalls the striking blade, knocks the
 * pair apart along the stroke (momentum conserved), and that blade cannot strike that hull again for `rehitS`.
 *
 * Blade on blade is a clash: both swept blades are stepped together in sub-steps no longer than the clash distance, so
 * crossing blades cannot pass between ticks either. A clash deals nothing: both blades stall and rebound, the hulls are
 * shoved apart, and the pair's strikes are void that tick. That is the guard.
 *
 * Pure and DOM-free; both drivers call stepSwordBlades once a tick after the hulls' contacts, in roster order.
 * Allocates only on a hit or a clash (the event).
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { tankPoseFromState, traceTank, type ArmorModel, type ArmorPlateIntersection, type TankArmorPose } from './armor.ts';
import { hullDamageTaken } from './damage.ts';
import { matrixRotationX, matrixRotationY, quaternionFromEuler } from './detRotation.ts';
import * as detMath from './detMath.ts';
import { shiftHullVelocityAlong } from './impact.ts';

/** The mode's blade (MatchRuleset.sword). */
export interface SwordRules {
  /** From the gun's trunnion (where the barrel was) to the tip (m), the same on every hull. */
  readonly lengthM: number;
  /** Where the traced blade starts, out from the trunnion (m): the crossguard at the mantlet face. */
  readonly guardM: number;
  /** Points traced along the exposed blade, guard to tip. */
  readonly samples: number;
  /** The blade's traverse (°/s), the same on every hull whatever its turret's own. */
  readonly traverseDegS: number;
  /** The blade's elevation rate (°/s) and its limits (°). */
  readonly pitchDegS: number;
  readonly pitchMinDeg: number;
  readonly pitchMaxDeg: number;
  /** Relative speed below which a contact costs nothing (m/s), and the span over it to `baseShare`. */
  readonly floorMps: number;
  readonly spanMps: number;
  /** Share of max hit points a strike at floor + span costs on a side, and the cap on one strike. */
  readonly baseShare: number;
  readonly maxShare: number;
  /** The struck face's factor. */
  readonly zones: Readonly<Record<BladeZone, number>>;
  /** A struck or clashed blade stands still this long (s). */
  readonly stallS: number;
  /** One blade strikes one hull once in this long (s). */
  readonly rehitS: number;
  /** Two blades closer than this (m) clash; a pair clashes once in `clashCooldownS`. */
  readonly clashM: number;
  readonly clashCooldownS: number;
  /** A clash throws each blade back this far (°) and shoves the hulls apart at this speed (m/s), split by mass. */
  readonly clashReboundDeg: number;
  readonly clashShoveMps: number;
  /** Share of the strike's relative speed the struck hull takes as a shove (momentum conserved with the striker). */
  readonly knockShare: number;
  /** A sample that moved further than this in a tick (a respawn, a teleport) starts the blade's sweep afresh (m). */
  readonly maxSweepM: number;
}

export type BladeZone = 'front' | 'side' | 'rear' | 'roof';

/** One hull's blade (the simulation's state: a checkpoint copies it whole). */
export interface BladeState {
  /** Hull-relative yaw and elevation (rad). */
  yaw: number;
  pitch: number;
  /** The yaw rate the last step moved at (rad/s). */
  yawRate: number;
  /** Seconds the blade stands still after a strike or a clash. */
  stallS: number;
  /** Whether `prev` holds last tick's sweep (false on the first tick and after a respawn). */
  ready: boolean;
  /** Last tick's sample points, world, xyz interleaved, guard to tip. */
  prev: number[];
  /** Last tick's hull pose (the frame another hull's blade is swept in). */
  prevPose: [x: number, y: number, z: number, yaw: number, pitch: number, roll: number];
  /** Struck hull id -> the battle second its strike cooling ends. */
  rehit: Record<string, number>;
  /** Clashed hull id -> the battle second the pair's clash cooling ends. */
  clash: Record<string, number>;
}

/** The slice of a hull the blades read and write (both drivers' entities satisfy it). */
export interface BladeHull {
  id: string;
  team: string;
  modeActive?: boolean;
  blade?: BladeState | null;
  input: { aimPoint?: Vector3 | null };
  spec: { weightTons: number; armor?: ArmorModel | null; turretless?: boolean };
  state: Parameters<typeof tankPoseFromState>[0] & { speed: number; _spring: { recoilVX: number; recoilVZ: number } };
  combat: Parameters<typeof hullDamageTaken>[0] & { hp: number; maxHp: number; destroyed: boolean };
}

export interface BladeStrike {
  kind: 'strike';
  attackerId: string;
  targetId: string;
  /** Hit points lost (after the mode's damage-taken scale) and the share of max hit points the stroke priced. */
  damage: number;
  share: number;
  zone: BladeZone;
  plate: string;
  /** The blade's speed against the struck surface (m/s). */
  speedMps: number;
  x: number; y: number; z: number;
  /** The strike destroyed the target. */
  killed: boolean;
}

export interface BladeClash {
  kind: 'clash';
  aId: string;
  bId: string;
  /** The closing speed of the two blades where they met (m/s). */
  speedMps: number;
  x: number; y: number; z: number;
}

export type BladeEvent = BladeStrike | BladeClash;

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

/** A fresh blade, laid along the turret. */
export function createBladeState(rules: SwordRules, turretYaw = 0): BladeState {
  return {
    yaw: turretYaw, pitch: 0, yawRate: 0, stallS: 0, ready: false,
    prev: new Array<number>(rules.samples * 3).fill(0), prevPose: [0, 0, 0, 0, 0, 0], rehit: {}, clash: {},
  };
}

function wrapPi(a: number): number {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a < -Math.PI) a += TAU;
  return a;
}

// ── frames ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const _euler = new Euler();
const _quat = new Quaternion();
const _one = new Vector3(1, 1, 1);
const _pos = new Vector3();
const _blade = new Matrix4();
const _mA = new Matrix4();
const _mB = new Matrix4();
const _v = new Vector3();

/** The hull's world matrix at a pose (armor.ts buildFrames' mapping: 'YXZ', x = −pitch, y = yaw, z = roll). */
function hullMatrix(out: Matrix4, x: number, y: number, z: number, yaw: number, pitch: number, roll: number): Matrix4 {
  _euler.set(-pitch, yaw, roll, 'YXZ');
  quaternionFromEuler(_quat, _euler);
  return out.compose(_pos.set(x, y, z), _quat, _one);
}

/**
 * Where a hull's blade turns (hull frame, m): the turret's pivot and, from it, the gun's trunnion, where the barrel was.
 * A turretless hull (a casemate: its gun is built into the hull, its pivot inside it) has a post on its roof instead:
 * the pivot over the armour's turret pivot at the hull's top (its highest hull plate), the trunnion `ROOF_POST_M` above.
 * The drawn blade reads the same mount (fx/swordBladeModel.ts), so what is drawn is what strikes.
 */
export interface BladeMount {
  readonly pivot: readonly [number, number, number];
  readonly trunnion: readonly [number, number, number];
  readonly roofPost: boolean;
}
export const ROOF_POST_M = 0.3;
const _mounts = new WeakMap<ArmorModel, BladeMount>();
const NO_ARMOR_MOUNT: BladeMount = Object.freeze({ pivot: [0, 1.5, 0] as const, trunnion: [0, 0.25, 0.5] as const, roofPost: false });
export function bladeMount(armor: ArmorModel | null | undefined): BladeMount {
  if (!armor) return NO_ARMOR_MOUNT;
  let mount = _mounts.get(armor);
  if (mount) return mount;
  const tp = armor.turretPivot ?? [0, 1.5, 0], gp = armor.gunPivot ?? [0, 0, 0];
  if (armor.turretless) {
    let top = tp[1] ?? 1.5;
    for (const plate of armor.hullPlates ?? []) for (const v of plate.verts) top = Math.max(top, v[1]);
    mount = Object.freeze({ pivot: [tp[0] ?? 0, top, tp[2] ?? 0] as const, trunnion: [0, ROOF_POST_M, 0] as const, roofPost: true });
  } else {
    mount = Object.freeze({ pivot: [tp[0] ?? 0, tp[1] ?? 0, tp[2] ?? 0] as const,
      trunnion: [gp[0] ?? 0, gp[1] ?? 0, gp[2] ?? 0] as const, roofPost: false });
  }
  _mounts.set(armor, mount);
  return mount;
}

/** The blade's frame: hull · T(pivot) · Ry(yaw) · T(trunnion) · Rx(−pitch) (bladeMount); the blade runs along its +Z. */
function bladeMatrix(out: Matrix4, hull: BladeHull, blade: BladeState): Matrix4 {
  const s = hull.state;
  hullMatrix(out, s.pos.x, s.pos.y, s.pos.z, s.yaw, s.visualPitch, s.visualRoll);
  const { pivot, trunnion } = bladeMount(hull.spec.armor);
  matrixRotationY(_mA, blade.yaw);
  _mA.setPosition(pivot[0], pivot[1], pivot[2]);
  out.multiply(_mA);
  matrixRotationX(_mA, -blade.pitch);
  _mA.setPosition(trunnion[0], trunnion[1], trunnion[2]);
  return out.multiply(_mA);
}

/** The blade's sample points, world, guard to tip, into `out` (xyz interleaved). */
export function bladeSamples(hull: BladeHull, blade: BladeState, rules: SwordRules, out: number[]): number[] {
  bladeMatrix(_blade, hull, blade);
  const n = rules.samples;
  for (let i = 0; i < n; i++) {
    const along = rules.guardM + (rules.lengthM - rules.guardM) * (n > 1 ? i / (n - 1) : 1);
    _v.set(0, 0, along).applyMatrix4(_blade);
    out[i * 3] = _v.x; out[i * 3 + 1] = _v.y; out[i * 3 + 2] = _v.z;
  }
  return out;
}

// ── aim ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Lay the blade toward the hull's aim point at the mode's rates; a stalled blade stands still. */
export function stepBladeAim(hull: BladeHull, blade: BladeState, rules: SwordRules, dt: number): void {
  const before = blade.yaw;
  blade.stallS = Math.max(0, blade.stallS - dt);
  const aim = hull.input.aimPoint;
  if (aim && blade.stallS <= 0) {
    const s = hull.state;
    const dx = aim.x - s.pos.x, dz = aim.z - s.pos.z;
    const want = wrapPi(detMath.atan2(dx, dz) - s.yaw);
    const step = rules.traverseDegS * DEG * dt;
    const diff = wrapPi(want - blade.yaw);
    blade.yaw = wrapPi(blade.yaw + Math.max(-step, Math.min(step, diff)));
    const flat = Math.sqrt(dx * dx + dz * dz);
    const { pivot, trunnion } = bladeMount(hull.spec.armor);
    const wantPitch = Math.max(rules.pitchMinDeg * DEG, Math.min(rules.pitchMaxDeg * DEG,
      detMath.atan2(aim.y - (s.pos.y + pivot[1] + trunnion[1]), Math.max(flat, 1e-6)) - s.visualPitch));
    const pitchStep = rules.pitchDegS * DEG * dt;
    blade.pitch += Math.max(-pitchStep, Math.min(pitchStep, wantPitch - blade.pitch));
  }
  blade.yawRate = dt > 0 ? wrapPi(blade.yaw - before) / dt : 0;
}

// ── geometry ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Squared distance between segments p0-p1 and q0-q1 (Ericson, Real-Time Collision Detection 5.1.9), its witness on p. */
function segmentDistanceSq(
  p0x: number, p0y: number, p0z: number, p1x: number, p1y: number, p1z: number,
  q0x: number, q0y: number, q0z: number, q1x: number, q1y: number, q1z: number,
  witness: Vector3,
): number {
  const d1x = p1x - p0x, d1y = p1y - p0y, d1z = p1z - p0z;
  const d2x = q1x - q0x, d2y = q1y - q0y, d2z = q1z - q0z;
  const rx = p0x - q0x, ry = p0y - q0y, rz = p0z - q0z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s = 0, t = 0;
  if (a <= 1e-12 && e <= 1e-12) { s = 0; t = 0; }
  else if (a <= 1e-12) { s = 0; t = Math.max(0, Math.min(1, f / e)); }
  else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-12) { t = 0; s = Math.max(0, Math.min(1, -c / a)); }
    else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z, denom = a * e - b * b;
      s = denom > 1e-12 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / a)); }
      else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (b - c) / a)); }
    }
  }
  const cx = p0x + d1x * s, cy = p0y + d1y * s, cz = p0z + d1z * s;
  const kx = q0x + d2x * t, ky = q0y + d2y * t, kz = q0z + d2z * t;
  witness.set(cx, cy, cz);
  return (cx - kx) ** 2 + (cy - ky) ** 2 + (cz - kz) ** 2;
}

/** The struck face from the plate's outward normal in the hull's frame. */
function zoneOf(hit: ArmorPlateIntersection, hullYaw: number, hullPitch: number, hullRoll: number): BladeZone {
  hullMatrix(_mA, 0, 0, 0, hullYaw, hullPitch, hullRoll);
  _mB.copy(_mA).invert();
  _v.copy(hit.normal).applyMatrix4(_mB);
  if (_v.y > 0.7) return 'roof';
  const flat = Math.sqrt(_v.x * _v.x + _v.z * _v.z);
  if (_v.z > 0.7071 * flat) return 'front';
  if (_v.z < -0.7071 * flat) return 'rear';
  return 'side';
}

/** The strike's share of max hit points at a relative speed on a face (0 under the floor). */
export function bladeShare(rules: SwordRules, speedMps: number, zone: BladeZone): number {
  if (!(speedMps > rules.floorMps)) return 0;
  const over = (speedMps - rules.floorMps) / rules.spanMps;
  return Math.min(rules.maxShare, rules.baseShare * over * over * rules.zones[zone]);
}

// ── the step ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const _cur = new Map<BladeHull, number[]>();
const _clashed = new Set<string>();
const _pose: TankArmorPose = { pos: new Vector3(), yaw: 0, pitch: 0, roll: 0, turretYaw: 0, gunPitch: 0 };
const _carry = new Matrix4();
const _from = new Vector3();
const _to = new Vector3();
const _w = new Vector3();

const live = (h: BladeHull): boolean => h.modeActive !== false && !h.combat.destroyed;
const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** M_B(t) · M_B(t−1)⁻¹: carries a point fixed to B's last pose to where B's motion took it. */
function carryFor(target: BladeHull, out: Matrix4): Matrix4 {
  const b = target.blade!;
  const s = target.state;
  if (!b.ready) return out.identity();
  const p = b.prevPose;
  hullMatrix(_mB, p[0], p[1], p[2], p[3], p[4], p[5]).invert();
  hullMatrix(out, s.pos.x, s.pos.y, s.pos.z, s.yaw, s.visualPitch, s.visualRoll);
  return out.multiply(_mB);
}

function shove(a: BladeHull, b: BladeHull, nx: number, nz: number, speedMps: number): void {
  const mA = a.spec.weightTons > 0 ? a.spec.weightTons : 40, mB = b.spec.weightTons > 0 ? b.spec.weightTons : 40;
  shiftHullVelocityAlong(b.state, nx, nz, speedMps * mA / (mA + mB));
  shiftHullVelocityAlong(a.state, nx, nz, -speedMps * mB / (mA + mB));
}

/**
 * One tick of every blade: lay each at its aim, then clashes, then strikes, then remember this tick's sweep. `hulls` in
 * roster order; events are appended to `out` in a fixed order (clash pairs by roster, strikes by attacker then target).
 */
export function stepSwordBlades(hulls: readonly BladeHull[], rules: SwordRules, timeS: number, dt: number,
  out: BladeEvent[]): BladeEvent[] {
  _cur.clear();
  _clashed.clear();
  const n = rules.samples;
  for (const hull of hulls) {
    if (!live(hull)) { if (hull.blade) hull.blade.ready = false; continue; }
    const blade = hull.blade ??= createBladeState(rules, hull.state.turretYaw);
    stepBladeAim(hull, blade, rules, dt);
    const cur = bladeSamples(hull, blade, rules, new Array<number>(n * 3));
    // a respawn or a teleport: no sweep from where the hull was
    if (blade.ready) {
      for (let i = 0; i < n * 3; i += 3) {
        if ((cur[i]! - blade.prev[i]!) ** 2 + (cur[i + 1]! - blade.prev[i + 1]!) ** 2 + (cur[i + 2]! - blade.prev[i + 2]!) ** 2
          > rules.maxSweepM ** 2) { blade.ready = false; break; }
      }
    }
    _cur.set(hull, cur);
  }

  // clashes: both blades stepped together, sub-steps no longer than the clash distance
  for (let i = 0; i < hulls.length; i++) {
    const a = hulls[i]!, curA = _cur.get(a), bladeA = a.blade;
    if (!curA || !bladeA?.ready) continue;
    for (let j = i + 1; j < hulls.length; j++) {
      const b = hulls[j]!, curB = _cur.get(b), bladeB = b.blade;
      if (!curB || !bladeB?.ready || a.team === b.team) continue;
      if ((bladeA.clash[b.id] ?? -Infinity) > timeS) continue;
      const pa = bladeA.prev, pb = bladeB.prev, t0 = 0, t1 = (n - 1) * 3;
      const travel = Math.max(
        Math.hypot(curA[t0]! - pa[t0]!, curA[t0 + 1]! - pa[t0 + 1]!, curA[t0 + 2]! - pa[t0 + 2]!),
        Math.hypot(curA[t1]! - pa[t1]!, curA[t1 + 1]! - pa[t1 + 1]!, curA[t1 + 2]! - pa[t1 + 2]!))
        + Math.max(
          Math.hypot(curB[t0]! - pb[t0]!, curB[t0 + 1]! - pb[t0 + 1]!, curB[t0 + 2]! - pb[t0 + 2]!),
          Math.hypot(curB[t1]! - pb[t1]!, curB[t1 + 1]! - pb[t1 + 1]!, curB[t1 + 2]! - pb[t1 + 2]!));
      // broad phase: the tips' reach
      const reach = 2 * rules.lengthM + travel + rules.clashM;
      if ((a.state.pos.x - b.state.pos.x) ** 2 + (a.state.pos.z - b.state.pos.z) ** 2 > reach * reach) continue;
      const steps = Math.max(1, Math.min(64, Math.ceil(travel / rules.clashM)));
      const lerp = (p: number[], c: number[], k: number, f: number): number => p[k]! + (c[k]! - p[k]!) * f;
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        const d2 = segmentDistanceSq(
          lerp(pa, curA, t0, f), lerp(pa, curA, t0 + 1, f), lerp(pa, curA, t0 + 2, f),
          lerp(pa, curA, t1, f), lerp(pa, curA, t1 + 1, f), lerp(pa, curA, t1 + 2, f),
          lerp(pb, curB, t0, f), lerp(pb, curB, t0 + 1, f), lerp(pb, curB, t0 + 2, f),
          lerp(pb, curB, t1, f), lerp(pb, curB, t1 + 1, f), lerp(pb, curB, t1 + 2, f), _w);
        if (d2 > rules.clashM * rules.clashM) continue;
        const speedMps = Math.hypot(
          (curA[t1]! - pa[t1]!) - (curB[t1]! - pb[t1]!), (curA[t1 + 1]! - pa[t1 + 1]!) - (curB[t1 + 1]! - pb[t1 + 1]!),
          (curA[t1 + 2]! - pa[t1 + 2]!) - (curB[t1 + 2]! - pb[t1 + 2]!)) / dt;
        const rebound = rules.clashReboundDeg * DEG;
        bladeA.yaw = wrapPi(bladeA.yaw - Math.sign(bladeA.yawRate) * rebound);
        bladeB.yaw = wrapPi(bladeB.yaw - Math.sign(bladeB.yawRate) * rebound);
        bladeA.stallS = bladeB.stallS = rules.stallS;
        bladeA.clash[b.id] = bladeB.clash[a.id] = timeS + rules.clashCooldownS;
        const dx = b.state.pos.x - a.state.pos.x, dz = b.state.pos.z - a.state.pos.z, len = Math.hypot(dx, dz);
        if (len > 1e-6) shove(a, b, dx / len, dz / len, rules.clashShoveMps);
        _clashed.add(pairKey(a.id, b.id));
        out.push({ kind: 'clash', aId: a.id, bId: b.id, speedMps, x: _w.x, y: _w.y, z: _w.z });
        break;
      }
    }
  }

  // strikes: each sample's sweep in the target's frame through the plate trace
  for (const a of hulls) {
    const curA = _cur.get(a), bladeA = a.blade;
    if (!curA || !bladeA?.ready) continue;
    for (const b of hulls) {
      if (b === a || a.team === b.team || !_cur.has(b) || b.combat.destroyed) continue;
      if ((bladeA.rehit[b.id] ?? -Infinity) > timeS || _clashed.has(pairKey(a.id, b.id))) continue;
      const armor = b.spec.armor;
      if (!armor) continue;
      const reach = rules.lengthM + (armor.boundingRadiusM ?? 6) + rules.maxSweepM;
      if ((a.state.pos.x - b.state.pos.x) ** 2 + (a.state.pos.z - b.state.pos.z) ** 2 > reach * reach) continue;
      carryFor(b, _carry);
      tankPoseFromState(b.state, _pose);
      let best: ArmorPlateIntersection | null = null, bestT = Infinity, bestI = -1, bestSpeed = 0, bestNx = 0, bestNz = 0;
      for (let i = n - 1; i >= 0; i--) {
        const k = i * 3;
        _from.set(bladeA.prev[k]!, bladeA.prev[k + 1]!, bladeA.prev[k + 2]!).applyMatrix4(_carry);
        _to.set(curA[k]!, curA[k + 1]!, curA[k + 2]!);
        const sweep = _from.distanceTo(_to);
        if (sweep < 1e-6) continue;
        const hits = traceTank(_from, _to, _pose, armor, (b.combat as { eraSpent?: ReadonlySet<string> }).eraSpent);
        let hit: ArmorPlateIntersection | null = null;
        for (const h of hits) if (h.kind === 'plate') { hit = h; break; }
        if (!hit || hit.t >= bestT) continue;
        best = hit; bestT = hit.t; bestI = i; bestSpeed = sweep / dt;
        const fx = _to.x - _from.x, fz = _to.z - _from.z, flat = Math.hypot(fx, fz);
        bestNx = flat > 1e-6 ? fx / flat : 0; bestNz = flat > 1e-6 ? fz / flat : 0;
      }
      if (!best || bestI < 0) continue;
      const zone = zoneOf(best, b.state.yaw, b.state.visualPitch, b.state.visualRoll);
      const share = bladeShare(rules, bestSpeed, zone);
      if (share <= 0) continue;
      const damage = Math.min(b.combat.hp, hullDamageTaken(b.combat, share * b.combat.maxHp));
      b.combat.hp = Math.max(0, b.combat.hp - damage);
      const killed = b.combat.hp <= 0;
      if (killed) b.combat.destroyed = true;
      bladeA.rehit[b.id] = timeS + rules.rehitS;
      bladeA.stallS = rules.stallS;
      shove(a, b, bestNx, bestNz, rules.knockShare * bestSpeed);
      out.push({
        kind: 'strike', attackerId: a.id, targetId: b.id, damage, share, zone, plate: best.plate.name,
        speedMps: bestSpeed, x: best.point.x, y: best.point.y, z: best.point.z, killed,
      });
    }
  }

  // remember this tick's sweep and pose
  for (const [hull, cur] of _cur) {
    const blade = hull.blade!;
    for (let i = 0; i < cur.length; i++) blade.prev[i] = cur[i]!;
    const s = hull.state;
    const p = blade.prevPose;
    p[0] = s.pos.x; p[1] = s.pos.y; p[2] = s.pos.z; p[3] = s.yaw; p[4] = s.visualPitch; p[5] = s.visualRoll;
    blade.ready = true;
  }
  _cur.clear();
  return out;
}
