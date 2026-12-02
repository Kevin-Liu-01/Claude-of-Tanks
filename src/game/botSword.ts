/**
 * botSword.ts — how a bot fights in Sword Tanks (sword-tanks-281; the design's bot section): close on the target's flank
 * or stern, lunge (Turbo) when lined up at lunge range, swing the blade through it, and guard against a blade sweeping in.
 *
 * Stateless: every choice is a function of the two hulls and the brain's clock, so a migrated brain (game/ai.ts BotBrain)
 * swings as the old host's did with nothing more to carry. The swing is the aim thrown `swingDeg` past the target one way
 * then the other on a `swingPeriodS` clock (phased per bot): the turret (the blade's lay, sim/movement.ts updateSwordLay)
 * chases it at the mode's full rate, so the blade crosses the target at speed each half period; a blade held on the
 * target would cost it nothing (sim/swordBlades.ts). The skill (0 easy .. 1 hard) slows the swing and narrows the guard.
 */
import type { Vector3 } from 'three';
import * as detMath from '../sim/detMath.ts';

export const BOT_SWORD = Object.freeze({
  /** Inside this (centre to centre, a target in sight) the sword drive takes the hull from the hunt: a gun's engagement
   *  stands off and fires, which a blade cannot (the probe: engaged bots stood at 100-200 m). */
  engageM: 250,
  /** ... and stands within this of the hull's own height: a target up a cliff or down a gorge is the routed hunt's
   *  (a straight drive at it from Cliffbridge's gorge floor never climbed out: a T-90 below its foes for six minutes). */
  levelM: 6,
  /** The point the drive closes on: this far from the target's centre, on the near side turned toward its stern. */
  flankM: 6.4,
  rearBias: 0.8,
  /** The drive's pace: `paceGain` per metre to the flank point, between the close and the run pace (m/s). */
  closePaceMps: 6,
  runPaceMps: 40,
  paceGain: 0.7,
  /** The swing: the aim this far past the target each way, a there-and-back in this period at full skill. */
  swingDeg: 70,
  swingPeriodS: 1.6,
  /** Extra period at no skill (an easy bot's slower swing). */
  swingSlackS: 0.8,
  /** Inside this the blade swings; outside it tracks the target (no stroke to waste). */
  swingInM: 13,
  /** Turbo's lunge, a thrust: lined up within `lungeConeDeg` of the bow, the blade laid forward within `lungeBladeDeg`,
   *  this far from the target (a lunge from further rammed: 11 ram kills to 14 blade kills in the probe). */
  lungeMinM: 8,
  lungeMaxM: 16,
  lungeConeDeg: 12,
  lungeBladeDeg: 20,
  /** The guard is a hard bot's (a guard at every skill turned 3 strikes in 4 into clashes: the bot-match probe). */
  guardSkill: 0.9,
  /** The guard: an enemy this close whose blade sweeps toward the hull within `guardConeDeg` at `guardRateRadS` or faster. */
  guardM: 12,
  guardConeDeg: 55,
  guardRateRadS: 1,
  /** A guard is laid this far out along the enemy's blade (its middle), at the blade's height over the hull. */
  guardAlongM: 2.8,
  guardHeightM: 1.9,
  /** The stroke's height over the target's ground: its hull, under the turret. */
  strikeHeightM: 1.0,
});

export interface SwordBotHull {
  id: string;
  state: {
    pos: Vector3;
    yaw: number;
    turretYaw: number;
    turretYawRate?: number;
    speed: number;
  };
}

function wrapPi(a: number): number {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** A bot's swing phase offset (0..1) from its id: the pack does not swing in step. */
export function swingPhase(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return ((hash >>> 0) % 1000) / 1000;
}

/** The drive onto the target's flank: throttle and steer (positive steer turns the hull's yaw up). */
export function swordDrive(bot: SwordBotHull, target: SwordBotHull, out: { throttle: number; steer: number; brake: boolean }): void {
  const s = bot.state, t = target.state;
  let vx = s.pos.x - t.pos.x, vz = s.pos.z - t.pos.z;
  const away = detMath.hypot(vx, vz) || 1;
  vx /= away; vz /= away;
  // the near side turned toward the stern (the stern's factor is the dearest: sim/swordBlades.ts zones)
  const bx = vx - BOT_SWORD.rearBias * detMath.sin(t.yaw), bz = vz - BOT_SWORD.rearBias * detMath.cos(t.yaw);
  const blen = detMath.hypot(bx, bz) || 1;
  const px = t.pos.x + BOT_SWORD.flankM * bx / blen, pz = t.pos.z + BOT_SWORD.flankM * bz / blen;
  const dx = px - s.pos.x, dz = pz - s.pos.z, dist = detMath.hypot(dx, dz);
  const error = wrapPi(detMath.atan2(dx, dz) - s.yaw);
  out.steer = Math.max(-1, Math.min(1, error * 2.5));
  // run in, then slow to a pace the hull can turn round the flank at (a joust at 20 m/s passes in half a second and
  // swings wide), keeping way on (a standing hull is the one struck)
  const pace = Math.max(BOT_SWORD.closePaceMps, Math.min(BOT_SWORD.runPaceMps, dist * BOT_SWORD.paceGain))
    * (Math.abs(error) > 1.2 ? 0.6 : 1);
  out.throttle = s.speed > pace + 2 ? 0 : 1;
  out.brake = s.speed > pace + 5;
}

/**
 * Where the blade is laid this tick: the guard on an enemy blade sweeping in, else the swing through the target inside
 * `swingInM`, else the target itself. `skill` 0..1. Writes `out` (the aim point).
 */
export function swordAim(bot: SwordBotHull, target: SwordBotHull, timeS: number, skill: number, out: Vector3,
  targetGroundY: number): 'guard' | 'swing' | 'track' {
  const s = bot.state, t = target.state;
  const dx = t.pos.x - s.pos.x, dz = t.pos.z - s.pos.z, dist = detMath.hypot(dx, dz);
  const toTarget = detMath.atan2(dx, dz);
  // the guard: the enemy's blade turning toward this hull
  if (skill >= BOT_SWORD.guardSkill && dist < BOT_SWORD.guardM) {
    const bladeYaw = t.yaw + t.turretYaw;
    const offset = wrapPi(detMath.atan2(-dx, -dz) - bladeYaw);
    const rate = t.turretYawRate ?? 0;
    const cone = BOT_SWORD.guardConeDeg * Math.PI / 180 * skill;
    if (Math.abs(offset) < cone && Math.abs(rate) >= BOT_SWORD.guardRateRadS && Math.sign(rate) === Math.sign(offset)) {
      out.set(t.pos.x + BOT_SWORD.guardAlongM * detMath.sin(bladeYaw), t.pos.y + BOT_SWORD.guardHeightM,
        t.pos.z + BOT_SWORD.guardAlongM * detMath.cos(bladeYaw));
      return 'guard';
    }
  }
  if (dist > BOT_SWORD.swingInM) {
    out.set(t.pos.x, targetGroundY + BOT_SWORD.strikeHeightM, t.pos.z);
    return 'track';
  }
  const period = BOT_SWORD.swingPeriodS + (1 - skill) * BOT_SWORD.swingSlackS;
  const phase = timeS / period + swingPhase(bot.id);
  const side = phase - Math.floor(phase) < 0.5 ? 1 : -1;
  const bearing = toTarget + side * BOT_SWORD.swingDeg * Math.PI / 180;
  const reach = Math.max(dist, 4);
  out.set(s.pos.x + reach * detMath.sin(bearing), targetGroundY + BOT_SWORD.strikeHeightM, s.pos.z + reach * detMath.cos(bearing));
  return 'swing';
}

/** Turbo's lunge is due: the target at lunge range dead ahead of the bow (the caller checks Turbo's cooldown). */
export function swordLungeDue(bot: SwordBotHull, target: SwordBotHull): boolean {
  const s = bot.state, t = target.state;
  const dx = t.pos.x - s.pos.x, dz = t.pos.z - s.pos.z, dist = detMath.hypot(dx, dz);
  if (dist < BOT_SWORD.lungeMinM || dist > BOT_SWORD.lungeMaxM) return false;
  return Math.abs(wrapPi(detMath.atan2(dx, dz) - s.yaw)) <= BOT_SWORD.lungeConeDeg * Math.PI / 180
    && Math.abs(wrapPi(s.turretYaw)) <= BOT_SWORD.lungeBladeDeg * Math.PI / 180 && s.speed > 2;
}
