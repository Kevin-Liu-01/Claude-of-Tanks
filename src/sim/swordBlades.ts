/**
 * swordBlades.ts — Sword Tanks' blade law (sword-tanks-281; the moves sword-combos-283, owner 2026-12-08: "the goal
 * shouldnt be you swing your turret yourself, it should be clicking, aiming, do swipe and slash and heavy hit and other
 * move combinations"). Every hull carries one rigid blade out from the gun's trunnion where the barrel was. The turret
 * aims it (movement.ts updateSwordLay, which the client's prediction runs too); a press plays a move, an authored path
 * relative to that lay (swordMoves.ts, swordStances.ts), on a wrist at the trunnion. Only a move's active frames strike
 * or clash: a turret whipped with no move costs nothing.
 *
 * Hits are swept, never one overlap test (a fast stroke passes through a single collider). Each tick, `samples` points
 * along the blade are traced from where they were to where they are, in the struck hull's own frame: the previous points
 * are carried by the target's motion over the tick (M_B(t) · M_B(t−1)⁻¹), so two hulls closing at full boost cannot pass
 * through each other between ticks. The segments go through the shells' plate trace (armor.ts traceTank), so a hit knows
 * the plate, its face and the module the plate covers.
 *
 * The speed is the relative displacement over the tick, from the swept positions before any contact is resolved. Damage
 * is a share of the target's max hit points: baseShare · ((v − floor) / span)^exponent · the face · the move's power ·
 * the blade's own condition (its gun module), capped. One move strikes one hull once. A strike freezes the striking move a
 * moment (the hit-stop), knocks the pair apart along the stroke (momentum conserved), cuts short a target's move still in
 * its windup, and, criticals on, damages the module under the struck plate.
 *
 * Blade on blade: both swept blades are stepped together in sub-steps no longer than the clash distance, so crossing
 * blades cannot pass between ticks either. Two attacks clash (no damage, both moves end, both pay stamina); an attack into
 * a guard is parried (the attacker is staggered, the defender refunded and its next windup halved), unless the attack
 * breaks guards (the defender is staggered). A pair that meets deals nothing to each other that tick.
 *
 * Pure and DOM-free; both drivers call stepSwordBlades once a tick after the hulls' movement and contacts, in roster
 * order. Allocates only on an event.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { tankPoseFromState, traceTank, type ArmorModel, type ArmorPlateIntersection, type TankArmorPose } from './armor.ts';
import { hullDamageTaken, setModuleHp } from './damage.ts';
import { matrixRotationX, matrixRotationY, quaternionFromEuler } from './detRotation.ts';
import * as detMath from './detMath.ts';
import { shiftHullVelocityAlong } from './impact.ts';
import { bladeMount } from './bladeMount.ts';
import type { ModuleId } from './moduleCatalog.ts';
import {
  createSwordMoveState, currentMove, endMove, moveActive, spendStamina, stanceOf, stepSwordMoves,
  type SwordMoveState, type SwordMoveStep, landStreak, streakScale
} from './swordMoves.ts';
import type { BladeZone, SwordRules } from './swordRules.ts';



/** One hull's blade (the simulation's state: a checkpoint copies it whole). */
export interface BladeState {
  /** Seconds the blade's move and the turret stand still after a strike (the hit-stop). */
  stallS: number;
  /** Whether `prev` holds last tick's sweep (false on the first tick and after a respawn). */
  ready: boolean;
  /** Last tick's sample points, world, xyz interleaved, guard to tip. */
  prev: number[];
  /** Last tick's hull pose (the frame another hull's blade is swept in). */
  prevPose: [x: number, y: number, z: number, yaw: number, pitch: number, roll: number];
  /** Struck hull id -> the battle second this blade may strike it again. */
  rehit: Record<string, number>;
  /** Struck hull id -> the move (its serial) that struck it last: one move strikes one hull once. */
  struck: Record<string, number>;
  /** Clashed hull id -> the battle second the pair's clash cooling ends. */
  clash: Record<string, number>;
  /** The moves, the stance and the stamina (swordMoves.ts). */
  moves: SwordMoveState;
}

/** The slice of a hull the blades read and write (both drivers' entities satisfy it). */
export interface BladeHull {
  id: string;
  team: string;
  modeActive?: boolean;
  blade?: BladeState | null;
  spec: { weightTons: number; armor?: ArmorModel | null };
  /** The stance slot the controls ask for (raw 0..2; the shells' rack never clamps it). */
  input?: { stanceSlot?: number; shellSlot?: number; throttle?: number } | null;
  /** The turret's yaw and the gun's pitch are the blade's lay (hull-relative, rad); the yaw rate the last step turned at. */
  state: Parameters<typeof tankPoseFromState>[0] & { speed: number; turretYawRate: number;
    _spring: { recoilVX: number; recoilVZ: number } };
  combat: Parameters<typeof hullDamageTaken>[0] & { hp: number; maxHp: number; destroyed: boolean;
    modeCriticalDamage?: boolean;
    modules?: Partial<Record<ModuleId, { hp: number; maxHp: number; state: string }>>;
    reload?: { t: number; totalS: number };
    fire?: { burning: boolean; ticksLeft: number; tickTimer: number } };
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
  /** The move that struck: its stance, its name and its chain step (0 the opener). */
  stance: string;
  move: string;
  step: number;
  /** The attacker's hit streak this strike priced at (0 the first; SwordRules.streak): the raw count, never capped (it
   *  can read 6 or more); its effects (damage, hit-stop, the look in fx/swordStreakLook.ts) clamp at the cap, 5. */
  streak: number;
  /** The module the strike damaged (criticals on), and its stage after, or null. */
  module: ModuleId | null;
  moduleState: string | null;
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

/** An attack into a guard: parried (the attacker staggered), or the guard broken (the defender staggered). */
export interface BladeParry {
  kind: 'parry';
  attackerId: string;
  defenderId: string;
  broken: boolean;
  x: number; y: number; z: number;
}

/** A move started (the presentation plays its path from `timeS`), or a press refused. */
export interface BladeMoveEvent {
  kind: 'move';
  id: string;
  stance: number;
  move: number;
  step: number;
  /** Its windup this time (a chain after a landed strike, a riposte: shorter than authored). */
  windupS: number;
  timeS: number;
}
export interface BladeRefusal {
  kind: 'refused';
  id: string;
  reason: 'stamina' | 'stagger' | 'swap';
}

export type BladeEvent = BladeStrike | BladeClash | BladeParry | BladeMoveEvent | BladeRefusal;

const DEG = Math.PI / 180;

/** A fresh blade (no sweep yet), at full stamina in the first stance. */
export function createBladeState(rules: SwordRules): BladeState {
  return {
    stallS: 0, ready: false,
    prev: new Array<number>(rules.samples * 3).fill(0), prevPose: [0, 0, 0, 0, 0, 0], rehit: {}, struck: {}, clash: {},
    moves: createSwordMoveState(rules),
  };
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
 * The blade's frame: hull · T(pivot) · Ry(turretYaw + moveYaw) · T(trunnion) · Rx(−(gunPitch + movePitch)) (bladeMount):
 * a move swings the whole turret and tilts the gun along its path (owner 2026-12-08: "swings should turn turret for me
 * when i click ... swinging my turret and gun angle"), the lay is the aim's; the blade runs along +Z, slid out by the
 * move's reach.
 */
function bladeMatrix(out: Matrix4, hull: BladeHull): Matrix4 {
  const s = hull.state;
  hullMatrix(out, s.pos.x, s.pos.y, s.pos.z, s.yaw, s.visualPitch, s.visualRoll);
  const { pivot, trunnion } = bladeMount(hull.spec.armor);
  const moves = hull.blade?.moves;
  matrixRotationY(_mA, s.turretYaw + (moves ? moves.yaw * DEG : 0));
  _mA.setPosition(pivot[0], pivot[1], pivot[2]);
  out.multiply(_mA);
  matrixRotationX(_mA, -(s.gunPitch + (moves ? moves.pitch * DEG : 0)));
  _mA.setPosition(trunnion[0], trunnion[1], trunnion[2]);
  out.multiply(_mA);
  return out;
}

/** The blade's sample points, world, guard to tip, into `out` (xyz interleaved). */
export function bladeSamples(hull: BladeHull, rules: SwordRules, out: number[]): number[] {
  bladeMatrix(_blade, hull);
  const n = rules.samples;
  const reach = hull.blade?.moves.reach ?? 0;
  for (let i = 0; i < n; i++) {
    const along = rules.guardM + (rules.lengthM - rules.guardM) * (n > 1 ? i / (n - 1) : 1) + reach;
    _v.set(0, 0, along).applyMatrix4(_blade);
    out[i * 3] = _v.x; out[i * 3 + 1] = _v.y; out[i * 3 + 2] = _v.z;
  }
  return out;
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

/** The strike's share of max hit points at a relative speed on a face for a move of `power` (0 under the floor). */
export function bladeShare(rules: SwordRules, speedMps: number, zone: BladeZone, power = 1): number {
  if (!(speedMps > rules.floorMps) || !(power > 0)) return 0;
  const over = (speedMps - rules.floorMps) / rules.spanMps;
  const scaled = rules.speedExponent === 1 ? over : detMath.pow(over, rules.speedExponent);
  return Math.min(rules.maxShare, rules.baseShare * scaled * rules.zones[zone] * power);
}

/** The blade's own condition: its gun module (the blade's root at the mantlet) yellow or red blunts it. */
function bladeCondition(hull: BladeHull): number {
  const gun = hull.combat.modules?.gun?.state;
  return gun === 'red' ? 0.5 : gun === 'yellow' ? 0.75 : 1;
}

/** The engine's share of the stamina's regen. */
function regenScale(hull: BladeHull, rules: SwordRules): number {
  const engine = hull.combat.modules?.engine?.state;
  return engine === 'red' ? rules.stamina.engineRed : engine === 'yellow' ? rules.stamina.engineYellow : 1;
}

/**
 * The module a strike reaches: the struck plate's own (a track's skirt, the mantlet), else by the face: the stern the
 * engine, a turret plate its ring, a side or the glacis low (the lower third of the hull's height) the near track.
 */
function strikeModule(target: BladeHull, hit: ArmorPlateIntersection, zone: BladeZone): ModuleId | null {
  const modules = target.combat.modules;
  if (!modules) return null;
  const link = hit.plate.moduleLink;
  if (link && modules[link]) return link;
  const armor = target.spec.armor;
  if (armor?.turretPlates?.includes(hit.plate)) return modules.turretRing ? 'turretRing' : null;
  if (zone === 'rear') return modules.engine ? 'engine' : null;
  if (zone === 'roof') return null;
  // the point in the hull's frame: low and to one side reaches that side's running gear
  const s = target.state;
  hullMatrix(_mA, s.pos.x, s.pos.y, s.pos.z, s.yaw, s.visualPitch, s.visualRoll);
  _mB.copy(_mA).invert();
  _v.copy(hit.point).applyMatrix4(_mB);
  const top = armorTopY(armor);
  if (_v.y > top / 3) return null;
  const side: ModuleId = _v.x >= 0 ? 'trackL' : 'trackR';
  return modules[side] ? side : null;
}

const _tops = new WeakMap<ArmorModel, number>();
function armorTopY(armor: ArmorModel | null | undefined): number {
  if (!armor) return 2;
  let top = _tops.get(armor);
  if (top !== undefined) return top;
  top = 0;
  for (const plate of armor.hullPlates ?? []) for (const v of plate.verts) top = Math.max(top, v[1]);
  if (!(top > 0)) top = 2;
  _tops.set(armor, top);
  return top;
}

/** A strike's damage to the module it reached: `moduleShare` × the strike's share of the module's hit points. An engine
 *  or a fuel tank a strike puts out of action catches fire. Criticals off (Turbo Ball's law), nothing. */
function damageModule(target: BladeHull, module: ModuleId, share: number, rules: SwordRules): string | null {
  if (target.combat.modeCriticalDamage === false) return null;
  const m = target.combat.modules?.[module];
  if (!m || m.hp <= 0) return null;
  const state = setModuleHp(m as Parameters<typeof setModuleHp>[0], m.hp - m.maxHp * Math.min(1, share * rules.moduleShare));
  const fire = target.combat.fire;
  if (state === 'red' && fire && (module === 'engine' || module === 'fuelTank') && !fire.burning) {
    fire.burning = true; fire.ticksLeft = rules.fireTicks; fire.tickTimer = 0;
  }
  return state;
}

/** Stamina shown where the reload was ("the reloads being stamina"): the seconds to a full bar over a full refill's. */
function staminaReload(hull: BladeHull, rules: SwordRules): void {
  const reload = hull.combat.reload, moves = hull.blade?.moves;
  if (!reload || !moves) return;
  const total = rules.stamina.max / rules.stamina.regenPerS;
  reload.totalS = total;
  reload.t = Math.max(0, (rules.stamina.max - moves.stamina) / rules.stamina.regenPerS + moves.regenDelayS);
}

// ── the step ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const _cur = new Map<BladeHull, number[]>();
const _met = new Set<string>();
const _pose: TankArmorPose = { pos: new Vector3(), yaw: 0, pitch: 0, roll: 0, turretYaw: 0, gunPitch: 0 };
const _carry = new Matrix4();
const _from = new Vector3();
const _to = new Vector3();
const _w = new Vector3();
const _step: SwordMoveStep = { started: -1, startedStep: 0, refused: null };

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

/** What a blade is this tick where blades meet: an attack in its active frames, a guard in its, or nothing solid. */
function solid(rules: SwordRules, blade: BladeState): 'attack' | 'guard' | null {
  if (!moveActive(rules, blade.moves)) return null;
  return currentMove(rules, blade.moves)!.guard ? 'guard' : 'attack';
}

/** An attack meets a guard: parried (the attacker staggered, the defender's stamina part refunded and its next move a
 *  riposte), or, a guard-breaking move, the guard broken (the defender staggered, the attack plays on). */
function parry(rules: SwordRules, attacker: BladeHull, defender: BladeHull, x: number, y: number, z: number): BladeParry {
  const atk = attacker.blade!.moves, def = defender.blade!.moves;
  const broken = currentMove(rules, atk)!.breaksGuard === true;
  if (broken) {
    endMove(def);
    def.staggerS = rules.staggerS;
    def.streak = 0;
  } else {
    atk.streak = 0;
    endMove(atk);
    atk.staggerS = rules.staggerS;
    endMove(def);
    def.stamina = Math.min(rules.stamina.max, def.stamina + rules.parryRefund);
    def.riposte = true;
  }
  return { kind: 'parry', attackerId: attacker.id, defenderId: defender.id, broken, x, y, z };
}

/**
 * One tick of every blade: its moves (the press, the clock, the pose, the stamina), then where blades meet, then the
 * strikes, then remember this tick's sweep. `hulls` in roster order; events are appended to `out` in a fixed order (moves
 * and refusals by roster, meetings by roster pair, strikes by attacker then target).
 */
export function stepSwordBlades(hulls: readonly BladeHull[], rules: SwordRules, timeS: number, dt: number,
  out: BladeEvent[]): BladeEvent[] {
  _cur.clear();
  _met.clear();
  const n = rules.samples;
  for (const hull of hulls) {
    if (!live(hull)) {
      // a wreck's blade: no sweep, no move; it comes back with its respawn at full stamina
      if (hull.blade) {
        const m = hull.blade.moves;
        hull.blade.ready = false; hull.blade.stallS = 0;
        endMove(m);
        m.press = 0; m.stamina = rules.stamina.max; m.regenDelayS = 0; m.staggerS = 0; m.swapS = 0;
        m.yaw = 0; m.pitch = 0; m.reach = 0; m.roll = 0; m.commit = false; m.landed = false; m.riposte = false;
        m.streak = 0; m.streakS = 0;
      }
      continue;
    }
    const blade = hull.blade ??= createBladeState(rules);
    const stalled = blade.stallS > 0;
    blade.stallS = Math.max(0, blade.stallS - dt);
    // the seat's request (the authority's input stage keeps it raw), else the slot on its controls (the page's seat)
    const slot = hull.input?.stanceSlot ?? hull.input?.shellSlot ?? blade.moves.stance;
    stepSwordMoves(rules, blade.moves, slot, stalled, regenScale(hull, rules), dt, _step);
    if (_step.started >= 0) {
      out.push({ kind: 'move', id: hull.id, stance: blade.moves.stance, move: _step.started, step: _step.startedStep,
        windupS: blade.moves.windupS, timeS });
    }
    if (_step.refused) out.push({ kind: 'refused', id: hull.id, reason: _step.refused });
    staminaReload(hull, rules);
    const cur = bladeSamples(hull, rules, new Array<number>(n * 3));
    // a respawn or a teleport: no sweep from where the hull was
    if (blade.ready) {
      for (let i = 0; i < n * 3; i += 3) {
        if ((cur[i]! - blade.prev[i]!) ** 2 + (cur[i + 1]! - blade.prev[i + 1]!) ** 2 + (cur[i + 2]! - blade.prev[i + 2]!) ** 2
          > rules.maxSweepM ** 2) { blade.ready = false; break; }
      }
    }
    _cur.set(hull, cur);
  }

  // where blades meet: both swept blades stepped together, sub-steps no longer than the clash distance
  for (let i = 0; i < hulls.length; i++) {
    const a = hulls[i]!, curA = _cur.get(a), bladeA = a.blade;
    if (!curA || !bladeA?.ready) continue;
    for (let j = i + 1; j < hulls.length; j++) {
      const b = hulls[j]!, curB = _cur.get(b), bladeB = b.blade;
      if (!curB || !bladeB?.ready || a.team === b.team) continue;
      const kindA = solid(rules, bladeA), kindB = solid(rules, bladeB);
      // two guards, or a blade that is no move's, pass through each other
      if (!kindA || !kindB || (kindA === 'guard' && kindB === 'guard')) continue;
      if ((bladeA.clash[b.id] ?? -Infinity) > timeS) continue;
      const pa = bladeA.prev, pb = bladeB.prev, t0 = 0, t1 = (n - 1) * 3;
      const travel = Math.max(
        detMath.hypot(curA[t0]! - pa[t0]!, curA[t0 + 1]! - pa[t0 + 1]!, curA[t0 + 2]! - pa[t0 + 2]!),
        detMath.hypot(curA[t1]! - pa[t1]!, curA[t1 + 1]! - pa[t1 + 1]!, curA[t1 + 2]! - pa[t1 + 2]!))
        + Math.max(
          detMath.hypot(curB[t0]! - pb[t0]!, curB[t0 + 1]! - pb[t0 + 1]!, curB[t0 + 2]! - pb[t0 + 2]!),
          detMath.hypot(curB[t1]! - pb[t1]!, curB[t1 + 1]! - pb[t1 + 1]!, curB[t1 + 2]! - pb[t1 + 2]!));
      // broad phase: the tips' reach
      const reach = 2 * (rules.lengthM + 3) + travel + rules.clashM;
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
        bladeA.clash[b.id] = bladeB.clash[a.id] = timeS + rules.clashCooldownS;
        const dx = b.state.pos.x - a.state.pos.x, dz = b.state.pos.z - a.state.pos.z, len = detMath.hypot(dx, dz);
        if (len > 1e-6) shove(a, b, dx / len, dz / len, rules.clashShoveMps);
        _met.add(pairKey(a.id, b.id));
        if (kindA === 'attack' && kindB === 'attack') {
          const speedMps = detMath.hypot(
            (curA[t1]! - pa[t1]!) - (curB[t1]! - pb[t1]!), (curA[t1 + 1]! - pa[t1 + 1]!) - (curB[t1 + 1]! - pb[t1 + 1]!),
            (curA[t1 + 2]! - pa[t1 + 2]!) - (curB[t1 + 2]! - pb[t1 + 2]!)) / dt;
          for (const blade of [bladeA, bladeB]) {
            blade.moves.streak = 0;
            endMove(blade.moves);
            spendStamina(rules, blade.moves, rules.clashCost);
            blade.stallS = rules.stallS;
          }
          out.push({ kind: 'clash', aId: a.id, bId: b.id, speedMps, x: _w.x, y: _w.y, z: _w.z });
        } else {
          const [attacker, defender] = kindA === 'attack' ? [a, b] : [b, a];
          out.push(parry(rules, attacker, defender, _w.x, _w.y, _w.z));
        }
        break;
      }
    }
  }

  // strikes: each sample's sweep in the target's frame through the plate trace, an attack's active frames only
  for (const a of hulls) {
    const curA = _cur.get(a), bladeA = a.blade;
    if (!curA || !bladeA?.ready || solid(rules, bladeA) !== 'attack') continue;
    const moveA = currentMove(rules, bladeA.moves)!;
    for (const b of hulls) {
      if (b === a || a.team === b.team || !_cur.has(b) || b.combat.destroyed) continue;
      if (bladeA.struck[b.id] === bladeA.moves.serial) continue;
      if ((bladeA.rehit[b.id] ?? -Infinity) > timeS || _met.has(pairKey(a.id, b.id))) continue;
      const armor = b.spec.armor;
      if (!armor) continue;
      const reach = rules.lengthM + 3 + (armor.boundingRadiusM ?? 6) + rules.maxSweepM;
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
        const fx = _to.x - _from.x, fz = _to.z - _from.z, flat = detMath.hypot(fx, fz);
        bestNx = flat > 1e-6 ? fx / flat : 0; bestNz = flat > 1e-6 ? fz / flat : 0;
      }
      if (!best || bestI < 0) continue;
      // the guard's window: the target's guard up and the attacker on the side it faces parries what would strike
      if (b.blade && solid(rules, b.blade) === 'guard') {
        const lay = b.state.yaw + b.state.turretYaw;
        const off = detMath.atan2(a.state.pos.x - b.state.pos.x, a.state.pos.z - b.state.pos.z) - lay;
        if (Math.abs(detMath.atan2(detMath.sin(off), detMath.cos(off))) <= rules.guardConeDeg * Math.PI / 180) {
          _met.add(pairKey(a.id, b.id));
          out.push(parry(rules, a, b, best.point.x, best.point.y, best.point.z));
          continue;
        }
      }
      const zone = zoneOf(best, b.state.yaw, b.state.visualPitch, b.state.visualRoll);
      // the hit streak (SwordRules.streak): the strikes landed in a row before this one scale it, before the cap
      const before = bladeA.moves.streakS <= rules.streak.windowS ? bladeA.moves.streak : 0;
      const share = bladeShare(rules, bestSpeed, zone, moveA.power * bladeCondition(a) * streakScale(rules, before));
      if (share <= 0) continue;
      const streak = landStreak(rules, bladeA.moves);
      if (b.blade) b.blade.moves.streak = 0;
      const damage = Math.min(b.combat.hp, hullDamageTaken(b.combat, share * b.combat.maxHp));
      b.combat.hp = Math.max(0, b.combat.hp - damage);
      const killed = b.combat.hp <= 0;
      if (killed) b.combat.destroyed = true;
      const module = killed ? null : strikeModule(b, best, zone);
      const moduleState = module ? damageModule(b, module, share, rules) : null;
      bladeA.rehit[b.id] = timeS + rules.rehitS;
      bladeA.struck[b.id] = bladeA.moves.serial;
      bladeA.stallS = rules.stallS * streakScale(rules, streak, rules.streak.stallStep);
      bladeA.moves.landed = true;
      // a target still in its windup flinches: its move is cut short
      const bm = b.blade?.moves;
      if (bm && bm.move >= 0 && share >= rules.flinchShare && bm.moveT < bm.windupS) endMove(bm);
      shove(a, b, bestNx, bestNz, rules.knockShare * bestSpeed);
      out.push({
        kind: 'strike', attackerId: a.id, targetId: b.id, damage, share, zone, plate: best.plate.name,
        speedMps: bestSpeed, stance: stanceOf(rules, bladeA.moves).name, move: moveA.name, step: bladeA.moves.step, streak,
        module: moduleState ? module : null, moduleState, x: best.point.x, y: best.point.y, z: best.point.z, killed,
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
