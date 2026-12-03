/**
 * A remote entity's row as the client draws it (pose-continuity-282): the sample a row decodes to, and the one
 * continuation of a row past its own time that the client's interpolator draws (interpolation.ts) and the host's
 * interest tiers judge a held row by (server/match/interestTiers.ts). Its own module so the host Worker carries no
 * interpolator, predictor or wire barrel (src/mp/host/hostFleet.selftest.mjs), as authorityRow.ts is.
 */
import { ENTITY_FLAGS, RELOAD_KIND_NAMES } from '../wire/constants.ts';
import { dequantizeAngle, dequantizePosition, dequantizeReloadS, dequantizeUnitComponent, dequantizeVelocity } from '../wire/quantize.ts';
import type { EntityRow } from '../wire/messages.ts';
import { BODY_PHASE_ROW_FLAGS, RIGID_PHASE_ROW_FLAGS } from './hullBodyRow.ts';

/** One presented entity in SI units (metres, m/s, radians, seconds). */
export interface EntitySample {
  auxiliaryJson?: string;
  entityId: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  turretYaw: number;
  gunPitch: number;
  hp: number;
  maxHp: number;
  reloadS: number;
  reloadTotalS: number;
  reloadKind: string;
  gunReloadS: number;
  gunReloadTotalS: number;
  gunReloadKind: string;
  magazineRounds: number;
  magazineCapacity: number;
  shellSlot: number;
  ammo0: number;
  ammo1: number;
  ammo2: number;
  flags: number;
  eraSpent: readonly number[];
  /**
   * A wreck's turret body (physics lane, wire 5): present, the turret frame's world pose (m, unit quaternion) and
   * whether it sleeps. Blended between two rows that both carry one (position linear, rotation on the short arc).
   */
  wreckBody: boolean;
  wbx: number; wby: number; wbz: number;
  wbqx: number; wbqy: number; wbqz: number; wbqw: number;
  wreckBodyAsleep: boolean;
  /** True when this sample was produced from a single frame (no pair to blend, or a discontinuity). */
  snapped: boolean;
}

/** The render delay's range and the extrapolation cap, in snapshot intervals (the defaults every client draws with; the
 *  host's interest tiers bound what a viewer can draw by them, server/match/interestTiers.ts drawHorizonTicks). */
export const INTERP_MIN_DELAY_INTERVALS = 2;
export const INTERP_MAX_DELAY_INTERVALS = 4;
export const INTERP_MAX_EXTRAPOLATION_INTERVALS = 1;

const TELEPORT_FLOOR_M = 8;
const TELEPORT_SPEED_MULTIPLIER = 3;
const CONTINUED_ANGLES = ['yaw', 'pitch', 'roll', 'turretYaw', 'gunPitch'] as const;

export function shortestAngleDelta(from: number, to: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

export function createEntitySample(entityId = 0): EntitySample {
  return {
    entityId, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, gunPitch: 0,
    hp: 0, maxHp: 1, reloadS: 0, reloadTotalS: 0, reloadKind: 'ready', gunReloadS: 0, gunReloadTotalS: 0,
    gunReloadKind: 'ready', magazineRounds: 0, magazineCapacity: 0, shellSlot: 0, ammo0: 0, ammo1: 0, ammo2: 0,
    flags: 0, eraSpent: [], wreckBody: false, wbx: 0, wby: 0, wbz: 0, wbqx: 0, wbqy: 0, wbqz: 0, wbqw: 1,
    wreckBodyAsleep: false, snapped: true,
  };
}

/** Dequantize one row into a sample (velocity from speed along yaw + vertical speed). */
export function decodeRow(row: EntityRow, out: EntitySample): EntitySample {
  out.entityId = row.entityId;
  out.x = dequantizePosition(row.x);
  out.y = dequantizePosition(row.y);
  out.z = dequantizePosition(row.z);
  const yaw = dequantizeAngle(row.yaw);
  const speed = dequantizeVelocity(row.speed);
  out.vx = Math.sin(yaw) * speed;
  out.vz = Math.cos(yaw) * speed;
  out.vy = dequantizeVelocity(row.verticalSpeed);
  out.yaw = yaw;
  out.pitch = dequantizeAngle(row.pitch);
  out.roll = dequantizeAngle(row.roll);
  out.turretYaw = dequantizeAngle(row.turretYaw);
  out.gunPitch = dequantizeAngle(row.gunPitch);
  out.hp = row.hp;
  out.maxHp = row.maxHp;
  out.reloadS = dequantizeReloadS(row.reload);
  out.reloadTotalS = dequantizeReloadS(row.reloadTotal);
  out.reloadKind = RELOAD_KIND_NAMES[row.reloadKind] ?? 'ready';
  out.gunReloadS = dequantizeReloadS(row.gunReload);
  out.gunReloadTotalS = dequantizeReloadS(row.gunReloadTotal);
  out.gunReloadKind = RELOAD_KIND_NAMES[row.gunReloadKind] ?? 'ready';
  out.magazineRounds = row.magazineRounds;
  out.magazineCapacity = row.magazineCapacity;
  out.shellSlot = row.shellSlot;
  out.ammo0 = row.ammo0;
  out.ammo1 = row.ammo1;
  out.ammo2 = row.ammo2;
  out.flags = row.flags;
  out.auxiliaryJson = row.auxiliaryJson || '';
  out.eraSpent = row.eraSpent;
  const body = row.wreckBody;
  out.wreckBody = !!body;
  if (body) {
    out.wbx = dequantizePosition(body.x); out.wby = dequantizePosition(body.y); out.wbz = dequantizePosition(body.z);
    let qx = dequantizeUnitComponent(body.qx), qy = dequantizeUnitComponent(body.qy);
    let qz = dequantizeUnitComponent(body.qz), qw = dequantizeUnitComponent(body.qw);
    const n = 1 / (Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1);
    qx *= n; qy *= n; qz *= n; qw *= n;
    out.wbqx = qx; out.wbqy = qy; out.wbqz = qz; out.wbqw = qw;
    out.wreckBodyAsleep = body.asleep;
  }
  out.snapped = true;
  return out;
}

/** Same life and no teleport between two rows: interpolation is meaningful. */
export function continuousPose(previous: EntityRow, current: EntityRow, durationS: number): boolean {
  if ((previous.flags ^ current.flags) & ENTITY_FLAGS.DESTROYED) return false;
  return noTeleport(previous, current, durationS);
}

/** No teleport between two rows: the distance between them is one the hull could have covered (a death between them included). */
function noTeleport(previous: EntityRow, current: EntityRow, durationS: number): boolean {
  const distanceM = Math.hypot(current.x - previous.x, current.y - previous.y, current.z - previous.z) / 1000;
  const speedMps = Math.max(
    Math.hypot(previous.speed, previous.verticalSpeed), Math.hypot(current.speed, current.verticalSpeed),
  ) / 100;
  return distanceM <= Math.max(TELEPORT_FLOOR_M, speedMps * Math.max(0, durationS) * TELEPORT_SPEED_MULTIPLIER);
}

/**
 * The pose a client draws for `row` `extraS` past its own time, its predecessor `previousRow` `durationS` earlier (null:
 * none in the buffer): along the row's velocity, the height along the observed secant while grounded, the last short-arc
 * angular motion for at most one observed interval. Returns whether the pair is continuous (else the sample snaps).
 * (pose-continuity-282) The one continuation: the client's interpolator draws with it and the host's interest tiers
 * (server/match/interestTiers.ts heldRowDiverged) refresh a held row when what it draws has left the entity's true pose.
 */
export function continueRowPose(row: EntityRow, previousRow: EntityRow | null, durationS: number, extraS: number,
  out: EntitySample, scratch: EntitySample): boolean {
  decodeRow(row, out);
  const continuous = !!previousRow && durationS > 0 && continuousPose(previousRow, row, durationS);
  out.snapped = !continuous;
  if (extraS <= 0) return continuous;
  if (row.flags & ENTITY_FLAGS.DESTROYED) {
    // (pose-continuity-282 part 3) A wreck slides on along what its rows show it doing: the secant from its previous
    // wreck row, never faster than the row's own speed where the row has one. Frozen, a wreck sliding between far rows was drawn stopped and
    // jumped a row's distance at each; along the row's speed alone, a wreck at rest with a stale speed would creep.
    // (its predecessor may be the live hull's last row: the death flips the life, not the motion)
    out.vy = 0;
    if (!previousRow || !(durationS > 0) || !noTeleport(previousRow, row, durationS)) { out.vx = out.vz = 0; return continuous; }
    let vx = (row.x - previousRow.x) / 1000 / durationS, vz = (row.z - previousRow.z) / 1000 / durationS;
    const secant = Math.hypot(vx, vz), rowSpeed = Math.hypot(out.vx, out.vz);
    // (a wreck's row may carry no speed while it slides, pushed or settling: there the secant alone; 282 part 4)
    if (rowSpeed > 0 && secant > rowSpeed) { const scale = rowSpeed / secant; vx *= scale; vz *= scale; }
    out.vx = vx; out.vz = vz;
    out.x += vx * extraS;
    out.z += vz * extraS;
    return continuous;
  }
  out.x += out.vx * extraS;
  out.z += out.vz * extraS;
  // A grounded chassis follows its support: continue the height only along the observed secant.
  if (row.flags & ENTITY_FLAGS.AIRBORNE) out.y += out.vy * extraS;
  else if (continuous && previousRow) {
    const slope = (row.y - previousRow.y) / 1000 / durationS;
    const vy = slope * out.vy > 0 ? Math.sign(slope) * Math.min(Math.abs(out.vy), 3 * Math.abs(slope)) : 0;
    out.vy = vy;
    out.y += vy * extraS;
  } else out.vy = 0;
  out.reloadS = Math.max(0, out.reloadS - extraS);
  out.gunReloadS = Math.max(0, out.gunReloadS - extraS);
  // Continue the last short-arc angular motion for at most one observed interval: never in the rigid phase (a plain
  // tumble included: wire 10's TUMBLING, round 2 U14), nor across a change of ground contact or body phase.
  if (continuous && previousRow && !(row.flags & RIGID_PHASE_ROW_FLAGS) &&
      !((previousRow.flags ^ row.flags) & BODY_PHASE_ROW_FLAGS)) {
    const fraction = Math.min(1, extraS / durationS);
    const a = decodeRow(previousRow, scratch);
    for (const key of CONTINUED_ANGLES) out[key] += shortestAngleDelta(a[key], out[key]) * fraction;
  }
  return continuous;
}

