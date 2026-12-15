// The bot's shell-slot probe rules (ifv-balance-286, Kevin 12-14: the balance range "fires like bots"). The controller
// (game/ai.ts runProbes/applyProbeResult) and the balance range (vehicles/balanceSimulation.ts rangeShellSlot) call these and
// only these, so the range's slot choice cannot drift from a bot's. aiProbeSlot.selftest.mjs holds them to the inline
// code they replaced. A simulation leaf (like botGunLane.ts), so the range below the drivers may import it. Pure: no
// controller state; scratch results are noted where they are returned.
import type { Vector3 } from 'three';
import type { queryAimArmor } from './armor.ts';
import { isHeClass, type DamageShellSpec } from './damage.ts';
import * as detMath from './detMath.ts';

/**
 * Aim-zone probe candidates as [heightFraction, lateralFraction] of the target's
 * height/width. Easy aims center mass; hard probes lower glacis, turret, and
 * side offsets via queryAimArmor and picks the best estimatePenRatio.
 */
export const PROBE_SETS: readonly (readonly (readonly [number, number])[])[] = [
  [[0.48, 0]],
  [[0.48, 0], [0.28, 0]],
  [[0.48, 0], [0.28, 0], [0.72, 0], [0.5, 0.28], [0.5, -0.28], [0.32, 0.28], [0.32, -0.28]],
];

export const PROBE_INTERVAL_S = 0.55;  // weak-spot + shell-slot probe cadence
export const EYE_FRAC = 0.85;          // eye/turret-top height as fraction of heightM
const PEN_GATE_RATIO_NEAR = 1.0;           // the gate ratio at point-blank range: the historical 0.9 answered the
const PEN_GATE_RATIO_FAR = 1.15;           // penetration roll, not the lay — even at 76 m the tier's 0.47 m error
const PEN_GATE_NEAR_M = 80;                // lands a round priced on a 0.9-1.0 lower-front strip on the glacis
const PEN_GATE_FAR_M = 320;                // beside it (Polders seed 2: eleven of thirteen HEAT rounds non-pens)
const HE_SPLASH_WORTH_HP = 80;             // an HE fallback round must be worth this much surface burst
const HE_ARMOR_ABSORB_PER_MM = 1.1;        // damage.ts HE_ARMOR_ABSORB (the surface-burst law)

function clamp(x: number, lo: number, hi: number): number { return x < lo ? lo : x > hi ? hi : x; }

/** The magazine's HE-class slot, or its last slot when it carries none. */
export function findHeShellSlot(spec: { readonly gun: { readonly shells: readonly ({ readonly type: string } | undefined)[] } }): number {
  for (let slot = 0; slot < spec.gun.shells.length; slot++) {
    const shell = spec.gun.shells[slot];
    if (shell && isHeClass(shell.type)) return slot;
  }
  return spec.gun.shells.length - 1;
}

/**
 * Round 62 pacing: the ratio a zone needs for the gate to open grows with range. At point-blank the shell
 * lands where the probe looked; at 300 m the tier's persistent error (σ ≈ 6 mrad on the normal tier: 1.8 m)
 * lands it on the plate beside the probed one, and a 0.9-1.0 zone there is a coin toss the rack cannot afford
 * (Saltwind seed 0: ratio 0.86-0.90 on the M1A2's lower front, every round a non-pen).
 */
export function penGateRatio(distance: number): number {
  const t = clamp((distance - PEN_GATE_NEAR_M) / (PEN_GATE_FAR_M - PEN_GATE_NEAR_M), 0, 1);
  return PEN_GATE_RATIO_NEAR + (PEN_GATE_RATIO_FAR - PEN_GATE_RATIO_NEAR) * t;
}

/** One slot's score on one candidate zone: the pen ratio (capped), less a step per slot past the standard round and a
 *  little per unit of lateral offset, so the standard round on centre mass wins a tie. */
export function probeCandidateScore(ratio: number, slot: number, lateralFraction: number): number {
  return Math.min(ratio, 1.6) - slot * 0.08 - Math.abs(lateralFraction) * 0.02;
}

/**
 * Round 62 pacing: what an HE-class round is worth as a SURFACE BURST on a zone (damage.ts applyHeSurfaceBurst: half the
 * roll minus the armour stack's absorption). Urban seed 2's bots put ten HE rounds into turret cheeks and mantlets for
 * nothing; a round that bursts for less than HE_SPLASH_WORTH_HP is kept for a side, a roof or a track.
 */
export function heSurfaceBurst(
  shell: Pick<DamageShellSpec, 'dmg'>,
  info: NonNullable<ReturnType<typeof queryAimArmor>>,
): number {
  let stackMm = 0;
  const layers = info.layers;
  if (layers.length) {
    for (let i = 0; i < layers.length; i++) stackMm += layers[i].plate.physicalMm || 0;
  } else {
    stackMm = info.plate.physicalMm || 0;
  }
  return 0.5 * (shell.dmg || 0) - HE_ARMOR_ABSORB_PER_MM * stackMm;
}

/** A probe pass reads a slot with rounds in it, skipping one still reloading while another weapon is ready to fire. */
export function probeReadsSlot(hasAmmo: boolean, reloadS: number, readyWeapon: boolean): boolean {
  return hasAmmo && !(readyWeapon && reloadS > 1e-3);
}

/** The probe stops at the standard round when it already clears the gate with margin (the later slots are not read). */
export function probeStopsOnSlotZero(bestRatio: number, bestSlot: number, distance: number): boolean {
  return bestRatio >= Math.max(1.05, penGateRatio(distance)) && bestSlot === 0;
}

/** The slot a finished probe pass chooses, and whether the pen gate opened (scratch: read before the next call). */
const _probedSlot = { slot: 0, gateOpen: false, heWorth: false };
export function chooseProbedShellSlot(
  shells: readonly { type: string }[],
  heSlot: number,
  best: { readonly score: number; readonly ratio: number; readonly slot: number },
  heBurstBest: number,
  distance: number,
  slotHasAmmo: (slot: number) => boolean,
  firstAvailableSlot: () => number,
): Readonly<typeof _probedSlot> {
  if (best.ratio >= penGateRatio(distance)) {
    _probedSlot.slot = best.slot;
    _probedSlot.gateOpen = true;
    _probedSlot.heWorth = false;
    return _probedSlot;
  }
  // The HE fallback is a REAL HE round that would burst for something on the zone the probe saw; a magazine
  // without one (findHeShellSlot answers the last slot) or a burst the armour would absorb keeps the gate shut
  // and lets the closed-gate flank and the press change the geometry instead.
  const heWorth = heSlot >= 0 && isHeClass(shells[heSlot]?.type ?? '') && slotHasAmmo(heSlot)
    && heBurstBest >= HE_SPLASH_WORTH_HP;
  let slot = heWorth ? heSlot : (best.score > -Infinity ? best.slot : firstAvailableSlot());
  if (!slotHasAmmo(slot)) slot = firstAvailableSlot();
  _probedSlot.slot = slot;
  _probedSlot.gateOpen = false;
  _probedSlot.heWorth = heWorth;
  return _probedSlot;
}

/** The unit axis across the line of fire, on the ground plane: a zone's lateral offset runs along it. */
export function probeLateralAxis(
  source: { readonly x: number; readonly z: number },
  target: { readonly x: number; readonly z: number },
  out: { x: number; z: number },
): { x: number; z: number } {
  const lateralX = target.z - source.z;
  const lateralZ = -(target.x - source.x);
  const lateralLength = detMath.hypot(lateralX, lateralZ) || 1;
  out.x = lateralX / lateralLength;
  out.z = lateralZ / lateralLength;
  return out;
}

/** A probe zone's point on the target: a height fraction of its height above its origin, a lateral fraction of its width. */
export function probeZonePoint(
  out: Vector3,
  targetPosition: { readonly x: number; readonly y: number; readonly z: number },
  targetDims: { readonly heightM: number; readonly widthM: number },
  lateral: { readonly x: number; readonly z: number },
  heightFraction: number,
  lateralFraction: number,
): Vector3 {
  return out.set(
    targetPosition.x + lateral.x * lateralFraction * targetDims.widthM,
    targetPosition.y + heightFraction * targetDims.heightM,
    targetPosition.z + lateral.z * lateralFraction * targetDims.widthM,
  );
}

/** The probe's sight line from the eye to a zone point: sets eye and the unit direction, answers the distance. */
export function probeZoneRay(
  eye: Vector3,
  direction: Vector3,
  source: { readonly x: number; readonly y: number; readonly z: number },
  eyeHeightM: number,
  point: { readonly x: number; readonly y: number; readonly z: number },
): number {
  eye.set(source.x, source.y + eyeHeightM, source.z);
  direction.set(point.x - source.x, point.y - eye.y, point.z - source.z);
  const distance = direction.length();
  if (distance >= 1e-3) direction.multiplyScalar(1 / distance);
  return distance;
}
