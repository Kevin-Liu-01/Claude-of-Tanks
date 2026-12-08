import { movementDispersionFactor } from './movementDispersion.ts';
import { mechanicalGunPitchFloor, minimumMechanicalGunPitch } from './gunPitchLimits.ts';
import type { GunPitchByYawCurve } from './gunPitchLimits.ts';
import { usesLauncherMuzzles, type LauncherMuzzle } from './launcherPolicy.ts';
import { floorShotShare, type GunAutoloader } from './fireCycleFloor.ts';
/**
 * movement.ts — pure-logic tank movement, attitude, turret/gun kinematics and
 * dispersion bloom. Implements docs/history/research/movement-physics.md §2–§8 and §10
 * under the interface locked in docs/ARCHITECTURE.md §3.4.
 *
 * Conventions (ARCHITECTURE §1.1): meters / seconds / radians, +Y up,
 * forwardAxis(yaw) = [sin(yaw), 0, cos(yaw)], rightAxis(yaw) = [cos(yaw), 0, -sin(yaw)],
 * yaw = 0 faces +Z, positive pitch = nose up.
 * ROLL SIGN (locked by the renderer): every consumer composes the pose as
 * rotation.set(-visualPitch, yaw, visualRoll, 'YXZ') (tankFactory syncFromState,
 * armor buildFrames, damage.ts, killcam) — under that composition POSITIVE roll
 * lifts the RIGHT side (worldY of a hull-local point = pos.y
 * + x·sin(roll)·cos(pitch) + z·sin(pitch)). The r5 terrain-contact gate traced
 * one track buried ~1 m while the other floated at rest to the old fit using
 * the opposite ("right side down") sign: the hull leaned INTO every side slope.
 *
 * No rendering, no DOM, no top-level side effects — runs under plain node.
 */

import { Euler, Quaternion, Vector3 } from 'three';
import { BOOST_BURN_S, BOOST_NOZZLES, boostNozzleFor, canTankBoost, tankAirborne } from './hullFlight.ts';
import {
  BOOST_SPIN_CAP, boostShove, boostThrusters, createBoostThrusters, createHullThrustState, hullThrustFrame, hullToWorld,
  type HullThrustFrame, type HullThrustState,
} from './hullThrusters.ts';
import { quaternionFromEuler, applyAxisAngle } from './detRotation.ts';
import { HULL_STEP_UP_M } from '../world/collision.ts';
import { CLIFF_GRADE,
  DRIVE_ACCEL_PER_HPT as K_ACCEL,
  GRAVITY_MPS2 as GRAVITY,
  TERRAIN_MARGIN_EPS,
  driveGroundTypeAt,
  trackGripMargin,
  trackSlideCoefficient,
  uphillDriveMargin,
} from './terrainMobility.ts';
import type { TerrainMobilitySpec } from './terrainMobility.ts';
import { STANDARD_PHYSICS, type AirSpinRules, type RulesetPhysics } from './matchRuleset.ts';
import { tankContactRect, tankMassCenterOffsetM } from './tankContactShape.ts';
import { publishedTrackContact } from './trackContact.ts';

import * as detMath from './detMath.ts';
import {
  enterHullTumble, finishHullRighting, hullBodyMode, resetHullBodyMode, setHullGrounded, settleHullOnTracks,
  updateHullOverturn,
} from './hullBodyMode.ts';
type Vec3Tuple = readonly [number, number, number];
type HeightSampler = (x: number, z: number) => number;

export interface MovementGunSpec {
  shells?: readonly {name?: string; guided?: boolean; launcherTubes?: number}[];
  fixedLaunchCanisters?: boolean;
  launcherMuzzles?: readonly LauncherMuzzle[];
  aimTimeS: number;
  baseAccuracy: number;
  caliberMm: number;
  reloadS: number;
  /** a rotary gun's autoloader: its rounds shake the hull by their share of a floor cycle (fireRecoil) */
  autoloader?: GunAutoloader | null;
  bloom: {
    move: number;
    hullRot: number;
    turret: number;
    afterShot: number;
  };
}

export interface MovementArmorSpec {
  /** The tracks' measured ground contact (trackContact.ts), published by finalizeCombatAnatomy. */
  trackContact?: import('./trackContact.ts').TrackContactReceipt | null;
  turretless?: boolean;
  boundingRadiusM?: number;
  turretPivot?: Vec3Tuple | number[];
  gunPivot?: Vec3Tuple | number[];
  gunBarrel?: { lengthM: number };
  bodyContactPoints?: {
    hull?: number[];
    turret?: number[];
  };
}

export interface MovementSpec extends TerrainMobilitySpec {
  dims: {
    hullLengthM: number;
    widthM: number;
    heightM: number;
  };
  gun: MovementGunSpec;
  armor?: MovementArmorSpec;
  enginePowerHp: number;
  weightTons: number;
  terrainResistance: Readonly<Record<string, number>> & {
    hard: number;
    medium: number;
  };
  topSpeedKmh: number;
  reverseSpeedKmh: number;
  hullTraverseDegS: number;
  turretTraverseDegS: number;
  gunPitchDegS: number;
  gunDepressionDeg: number;
  gunPitchByYawDeg?: GunPitchByYawCurve;
  gunElevationDeg: number;
  gunArcDeg?: number;
  pivotStyle?: 'neutral' | 'pivot' | string;
  role?: string;
  hydropneumaticAim?: {
    noseDownDeg?: number;
    noseUpDeg?: number;
    rateDegS?: number;
    compressionM?: number;
  };
  /** The running gear's track width (m): the springs bear on the track's centre line, half of it in from its outer edge. */
  visual?: { trackWidthM?: number };
}

interface MovementModuleState {
  state?: string;
}

export interface MovementCombatState {
  destroyed?: boolean;
  modules?: Record<string, MovementModuleState | undefined>;
  crew?: Record<string, boolean | undefined>;
  equipMults?: {
    traverse?: number;
    turret?: number;
    aimTime?: number;
    bloom?: number;
    /** Engine power (2026-10-26: a Governor Override's burst, sim/consumableRules.ts; on the wire as VIEWER_EQUIPMENT). */
    power?: number;
  };
}

interface MovementDebuffs {
  immobile: boolean;
  /** Destroyed hull: no drive, no brakes — locked tracks skid to rest, airborne momentum is kept. */
  wreck: boolean;
  powerMult: number;
  accelMult: number;
  traverseMult: number;
  turretMult: number;
  aimTimeMult: number;
  gunYellow: boolean;
  bloomMult: number;
}

interface AttitudeSpringState {
  pitch: number;
  roll: number;
  pitchV: number;
  rollV: number;
  recoilVX: number;
  recoilVZ: number;
}

interface RockState {
  p: number;
  r: number;
  pv: number;
  rv: number;
}

/**
 * The suspension rock, and the share of its pitch that is weight transfer (`d`, the dive or squat, with its rate). Of
 * that share, `c` (with its rate) is what the bump stops took when the travel ran out under the dive (limitDiveToTravel):
 * drawn, as the stops' compression, and returned over their spring, but no part of the dive the travel holds.
 */
interface SuspensionRockState extends RockState {
  d: number;
  dv: number;
  c: number;
  cv: number;
}

interface RideState {
  y: number;
  v: number;
  supportY: number;
  groundV: number;
  grounded: boolean;
  airTime: number;
  /** Rebounds since the hull last left the ground (telemetry for the bounce receipts and probes). */
  bounces: number;
  /** The rebound a landing's springs owe the hull, returned as they extend (m/s over the ground's rate; 0: none). */
  rebound: number;
  /** 1 while the springs absorb a landing on the tracks (the landing stroke: compression and the return to the seat), at
   * the landing damping; 2 while the hull overshoots its seat after it (past its static sag the springs are unloaded,
   * so the overshoot rises and falls at its own gravity); 0 otherwise. */
  stroke: number;
  /** Height the solver gave the ride (support that rose under it faster than the hull's own travel over a climbable
   * grade explains) that it has not yet come down from: a fall from it is not a fall the hull made (the fall-damage
   * ledger; it prices nothing else). */
  solverLift: number;
}

interface RigidBodyState {
  tumbling: boolean;
  landingBlendS: number;
  dynamicSupport: boolean;
  autoRighting: boolean;
  /** Set by the tank contact pass (tankBodyContacts.ts) while the hull rests on another hull's roof: the root height
   * the ride stands at, its ground for the next step (NaN otherwise). */
  restSupportY: number;
  /** The ends at which the last support solve stood the hull on a body contact (appendBodyContact; 1 its front half, 2 its
   * rear): those keep resting on one within BODY_REST_BAND_M (keepBodyRest). */
  bodyRest: number;
}

export interface MovementContactGeometry {
  halfLenM: number;
  halfWidM: number;
  zCenterM: number;
  bottomYM?: number | null;
  panYM?: number | null;
  endRise?: {
    dzM: number;
    frontM: number;
    rearM: number;
  } | null;
  /** The ground run where the solve's run differs from it (sim/trackContact.ts publishedTrackContact): for reference. */
  ground?: {
    halfLenM: number;
    zCenterM: number;
    endRise: { dzM: number; frontM: number; rearM: number };
  } | null;
}

interface SupportCache {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** The seat: where the track's springs carry the hull (trackSpringSeat), at most TRACK_SEAT_SINK_M under `top`. */
  y: number;
  /** The highest track contact: the hull's ground for launches, landings and the drooped-track line. */
  top: number;
  floorY: number;
  rigid: boolean;
  cg: MovementContactGeometry | null | undefined;
}

interface GunLaySolution {
  horizontalDistance: number;
  worldPitch: number;
  turretYaw: number;
  gunPitch: number;
}

export interface SupportSamples {
  halfLength: number;
  centerZ: number;
  lineCount: number;
  step: number;
  cosYaw: number;
  sinYaw: number;
  cosNegPitch: number;
  sinNegPitch: number;
  cosRoll: number;
  sinRoll: number;
  sinPitch: number;
  cosPitch: number;
  fitSinPitch: number;
  fitCosPitch: number;
  fitSinRoll: number;
  fitCosRoll: number;
  worldX: number;
  worldZ: number;
  worldY: number;
  zHalf: number;
  sumHeightZ: number;
  sumZZ: number;
  sumLeft: number;
  sumRight: number;
  sideCount: number;
  outerMax: number;
  /** Hull-local x and z of the outer-line sample that sets outerMax (the contact the support rests on). */
  outerX: number;
  outerZ: number;
  settleDeficitSum: number;
  deficitCount: number;
  deepestZ: number;
  settleOuterMax: number;
  frontMax: number;
  frontZ: number;
  rearMax: number;
  rearZ: number;
  fanMax: number;
  bellyMax: number;
  panY: number | null;
  /** Outer-line samples recorded for the contact-aware fit (_fitZ/_fitX/_fitH/_fitD). */
  fitCount: number;
  /** The highest body contact (an end guard, or a box corner on a structure) the fit records, -Infinity for none: one
   * the hull rests on above its tracks (round 8; see appendBodyContact). */
  bodyTop: number;
  /** How far under the tracks' support a body contact may still join the fit: BODY_REST_BAND_M while the hull rested on one. */
  bodyBand: number;
  /** The ends with a body contact over the tracks' support this step (1 front half, 2 rear; keepBodyRest). */
  bodyEnds: number;
  /** Track-contact stations the springs carry (_bedD/_bedX/_bedZ: the outer pair and the wheel-run fan lines). */
  bedCount: number;
  /** The highest track-end (idler and sprocket wrap) deficit: hull-fixed, never carried by a spring. */
  wrapMax: number;
  /** Innermost |x| of a loaded wheel-run fan sample per side (Infinity when that side's fan lines all hang). */
  fanTouchLeftX: number;
  fanTouchRightX: number;
  /** Wheel-run fan and belly samples recorded for groundIsPlanar's crest test (_innerX/_innerZ/_innerH). */
  innerCount: number;
  /** Signed hull-local x of the leftmost and rightmost belly sample whose ground carries the hull's floor (read at the
   * tracks' level, within the droop's reach of their contact): +Infinity and -Infinity for none. */
  bellyTouchMinX: number;
  bellyTouchMaxX: number;
  /** The outer lines' track-bottom height over the root at the rendered attitude (sampleOuterTrackLines). */
  bottomLift: number;
}

interface DriveStep {
  grounded: boolean;
  throttle: number;
  steer: number;
  braking: boolean;
  ground: string;
  resistance: number;
  hardResistance: number;
  forwardX: number;
  forwardZ: number;
  rightX: number;
  rightZ: number;
  terrainPitch: number;
  topSpeed: number;
  reverseSpeed: number;
  speedMultiplier: number;
  gravityScale: number;
  /** Ruleset landing rebound (matchRuleset.ts physics.restitution / bounceMinMps). */
  restitution: number;
  bounceMin: number;
  bounceMaxHeight: number;
  airAngularDrag: number;
  airAngularSpeedMax: number;
  /** A launched hull's run-speed ceiling past the drivetrain's (RulesetPhysics.launchCeilingMps); 0: none. */
  launchCeiling: number;
  /** The face under the tracks is steeper than they hold: no drive, no brake, the hull slides. */
  gripLost: boolean;
  traverseMax: number;
  gunArc: number;
  acceleration: number;
  baseRate: number;
  brakeCap: number;
  brakeRate: number;
  speedLimit: number;
  targetSpeed: number;
  rate: number;
  spoolTarget: number;
}

export interface TankState {
  modeScale?: number;
  /** Independent roof station pose, shared by firing and its damage volume. */
  roofGunYaw?: number;
  roofGunPitch?: number;
  pos: Vector3;
  yaw: number;
  speed: number;
  verticalSpeed: number;
  grounded: boolean;
  landingImpactMps: number;
  /** The part of this step's landing the hull fell (landingImpactMps less the solver's lift, by energy): fall damage. */
  fallImpactMps: number;
  slopeBlocked: boolean;
  yawRate: number;
  visualPitch: number;
  visualRoll: number;
  overturned: boolean;
  rolloverCountdownS: number;
  turretYaw: number;
  gunPitch: number;
  turretYawRate: number;
  aimPoint: Vector3;
  bloomF: number;
  trackScroll: { l: number; r: number };
  atGunLimit: boolean;
  gunLimitSpec: boolean;
  suspensionAim: boolean;
  suspensionAimPitch: number;
  impactMps: number;
  /** What absorbed impactMps this tick: IMPACT_SOURCE_NONE / _CLIFF (the terrain wall probe) / _COLLIDER (the
   * integration's pushback — the integration knows whether that was a hard obstacle or another hull). */
  impactSource: number;
  /** Unit world-XZ direction the blocking contact pushed the hull (zero when nothing pushed). */
  impactNx: number;
  impactNz: number;
  _spring: AttitudeSpringState;
  _prevSpeed: number;
  _spool: number;
  /** Terrain plane fit: pitch/roll drive the attitude spring (pitch includes the two-point settle); fitPitch is the
   * pure least-squares slope the next tick's settle residuals are measured against. tipPitch/tipRoll (rad/s²) are the
   * gravity torque of a centre of mass that overhangs the loaded contacts (physics lane, 2026-10-03; 0 when supported). */
  _terr: { pitch: number; roll: number; fitPitch: number; tipPitch: number; tipRoll: number };
  _fanYield: number;
  _perch: number;
  _gunLimitHoldS: number;
  _autoTraverse: number;
  _swayEst: number;
  _susp: SuspensionRockState;
  /** The posture a hull holds over its planted tracks on a grade (physics lane round 5, holdTransferAngles): its pitch and
   * roll as drawn (rad) and their rates. It is part of the hull's attitude (visualPitch and visualRoll are the attitude
   * spring plus it and `_holdSeat`), so the armour, the bores and launch mouths, the aim solves and the renderer all read
   * one attitude; the support solve seats the tracks without it. */
  _hold: RockState;
  /** The held posture off a whole-track seat (an edge, a crest, a trench): the tracks are seated at it, and it relaxes at
   * the rock's rate while the hold builds again over planted tracks. Part of the hull's attitude like the hold. */
  _holdSeat: RockState;
  _ride: RideState;
  _body: RigidBodyState;
  _rollover: { elapsedS: number; expired: boolean };
  /** Boosts (thrust-boosts-279; hullThrusters.ts): the nozzle the flight last fired (BOOST_NOZZLES; 0: none since the
   * ground), which also marks a boosted flight (its spin cap lifted, its drift held, its turn about the centre of mass),
   * and the seconds its burn has left (0: none burning). Part of the integrator: the prediction checkpoint (version 12)
   * and a migrated host carry both. */
  _boostNozzle: number;
  _boostBurnS: number;
  /** The flight's boosts spent (AirSpinRules.charges; Turbo's aside): the ground clears them. The prediction checkpoint
   * (version 12, flag bits 13-15) carries them. */
  _boostsUsed: number;
  /** The burn this step (hullThrusters.ts HullThrustState): the nozzle firing and the share of its thrust applied.
   *  Derived each step from the burn's state, never read back by the step: the renderer draws the plumes from it. */
  _thrust: HullThrustState;
  _groundType: string;
  _debuff: MovementDebuffs;
  _sup: SupportCache;
}

export interface MovementInput {
  auxiliaryBits?: number;
  throttle?: number;
  steer?: number;
  brake?: boolean;
  aimPoint?: Vector3 | null;
  /** Hold the current articulated turret/gun/hydraulic lay while sight aim moves. */
  aimLocked?: boolean;
}

/**
 * The track contact the solve reads: the spec's published receipt (trackContact.ts: the same on the host, its Worker, the
 * client's prediction, the torture matrix, the Studio and solo play), else none: a synthetic test hull on the default
 * support line. (Before 275 a caller's stamped contact stood in for a missing receipt: solo play's drawn model's, which
 * every playable tank's receipt outranked anyway.)
 */
function trackContactOf(entity: MovementEntity): MovementContactGeometry | null {
  return publishedTrackContact(entity.spec);
}

export interface MovementEntity {
  spec: MovementSpec;
  state: TankState;
  input: MovementInput;
  combat?: MovementCombatState | null;
  modeSpeedMultiplier?: number;
  /** Ruleset gravity scale (sim/matchRuleset.ts): airborne hulls and the slope pull scale by it. */
  modeGravityScale?: number;
  /** Ruleset impact physics (sim/matchRuleset.ts): the landing rebound; absent = the whole-game block. */
  modePhysics?: RulesetPhysics | null;
  rigidGear?: boolean;
  /** The mode's boosts (sim/matchRuleset.ts AirSpinRules): the shove each nozzle's burn delivers and the climb cap
   *  (thrust-boosts-279). The press is the action step's; the burn is this step's, so the client's prediction carries the
   *  rules too. */
  modeAirSpin?: AirSpinRules | null;
  /** Sword Tanks (sword-tanks-281): the turret carries the blade and lays at the mode's rates, all the way round on any
   *  hull; the client's prediction carries the lay too, so its own blade turns as the authority's does. */
  modeSword?: SwordLay | null;
  /** The blade's hit-stop after a strike (sim/swordBlades.ts): the turret stands still while it runs; and its moves'
   *  commitment (sim/swordMoves.ts: a move from its start to its active frames' end, or a stagger), which slows the aim. */
  blade?: { readonly stallS: number; readonly moves?: { readonly commit: boolean } | null } | null;
  /**
   * The pace (m/s) a hull that is moved for it rather than driven travels at, for its climb onto an edge (EDGE_CLIMB_*):
   * the Studio poses its actors along their tracks and steps the movement at speed 0 for their ground; without it they
   * would climb at a parked hull's pace. Absent: the hull's own speed.
   */
  climbPaceMps?: number;
}

export interface MovementHeightField {
  getHeightAt: HeightSampler;
  getHeightAtFast?: HeightSampler;
  getContactHeightAt?: HeightSampler;
  /** The terrain's contact surface alone, without the structure tops a support field adds (the terrain-wall rule reads
   * it: a structure is a floor or a wall by the standing rule, not by its grade). */
  getTerrainContactHeightAt?: HeightSampler;
  getGroundType(x: number, z: number): string;
  getDriveGroundType?(x: number, z: number): string;
  /** A support field's count of reads a record's top answered (structureSupport.ts recordReads; EDGE_CLIMB_*). */
  readonly recordReads?: number;
  /** Whether the hull this field was begun for stands on a roof's deck (structureSupport.ts StandingDecks). */
  readonly standingDeck?: boolean;
  /** Where a top's outline crosses under the hull's box (structureSupport.ts topEdgeStationsIn; structureBoxSupportY). */
  topEdgeStations?(quad: ArrayLike<number>, out: Float64Array, max: number): number;
  /** A field on the WebAssembly kernels samples a hull's outer track lines and support fan itself (world/wasmWorldKernels.ts):
   * the samples sampleOuterTrackLines and sampleSupportFan would take, the same values, written into the job. */
  sampleSupportLines?(job: SupportLineJob): void;
}

/** One hull's outer lines and fan for a field that samples them (MovementHeightField.sampleSupportLines): the samples
 * as resetSupportSamples began them, the contact's track ends, the reach and track-line contexts (beginReachableGround,
 * beginReachableTrackGround), and the station arrays the fit reads. */
export interface SupportLineJob {
  samples: SupportSamples;
  endRise: MovementContactGeometry['endRise'] | null;
  halfWidth: number;
  gearBottomY: number;
  rigidGear: boolean;
  refY: number;
  rootX: number;
  rootZ: number;
  lineY: number;
  risePerM: number;
  trackSinRoll: number;
  forwardX: number;
  forwardZ: number;
  fitZ: Float64Array;
  fitX: Float64Array;
  fitH: Float64Array;
  fitD: Float64Array;
  bedX: Float64Array;
  bedZ: Float64Array;
  bedD: Float64Array;
  innerX: Float64Array;
  innerZ: Float64Array;
  innerH: Float64Array;
}

export type MovementCollisionResolver = (
  position: Vector3,
  radiusM: number,
  outPush: Vector3,
) => boolean;

export interface MovementShellSpec {
  guided?: boolean;
  reloadS?: number;
}

/** Fixed simulation step in seconds (ARCHITECTURE §1.1). */
export const SIM_DT = 1 / 60;
/** Locked-track skid of a destroyed hull (dirt, ~0.45 g): a 12 m/s wreck slides about 16 m in 2.7 s. */
const WRECK_SKID_DECEL_MPS2 = 4.5;

// ---------------------------------------------------------------------------
// Tuning constants (movement-physics doc §3–§6, values locked by ARCHITECTURE §3.4)
// ---------------------------------------------------------------------------
// K_ACCEL 0.16 gave a good 0-30 km/h surge but a lazy top half (r-crit: the
// 22.5 hp/t Abrams needed ~3 s for 43→60 km/h and never reached its 67 limit
// in 6.5 s). 0.20/0.72 fixed the top half but made the launch arcade-hot
// (r4 crit: 0-30 in 1.74 s vs the 2.2-2.8 s WoT-medium band). 0.17/0.65 +
// the SPOOL_S torque ramp below lands flat-sim 0-30 ≈ 2.0 s (~2.2 s on live
// rough ground) while 43→60 stays well under 2 s (the r-crit authority
// requirement — verified by scratchpad/gf-r4-tune.mjs).
// r7 (round critique MINOR: firm-ground launch still hot — live 0-30 in
// 2.04 s on the M1A2): 0.17 → 0.165 with SPOOL_FLOOR 0.25 → 0.22 and
// SPOOL_S 1.05 → 1.2 lands module-measured flat HARD 2.20 s / MEDIUM 2.42 s
// (scratchpad/gf-r7-tune.mjs) while 43→60 stays 1.37/1.53 s — both launch
// cases inside/at the WoT band edges, top-half authority untouched.
const C_DRAG = 0.65;             // quadratic drag fraction — asymptotic crawl to v_max (§3)
// Engine torque spool (r4 crit "initial surge a touch hot"): drive force ramps
// from SPOOL_FLOOR to 1 over SPOOL_S when the throttle opens, so a 60-ton
// launch reads heavy (tracks bite, hull squats, THEN it surges) without
// materially changing 0-40 times.
// r3 retune (r2 critique + task #216: 0.35/0.25 measured 0-30 km/h = 1.85 s
// LIVE on flat medium — arcade-hot vs the locked 2.2-2.4 s WoT-medium band).
// The ramp is now QUADRATIC (spool² — torque builds in the back half, reads
// as the turbine spooling while the tracks hook up) with floor 0.25 over
// 1.05 s: module-measured flat-medium 0-30 = 2.25 s on the M1A2 (22.5 hp/t,
// R=0.8), 43→60 untouched at 1.50 s (< 2 s r-crit authority requirement) —
// a plain floor/ramp tweak saturates at ~2.0 s because the linear spool is
// spent after S seconds, hence the curve change. The slower decay
// (0.45 s) keeps sub-half-second throttle blips (serpentine, tap-brake) from
// dumping the spool — only a real stop/reversal relaunches heavy; wall
// impacts still zero it explicitly (impact hard-stop below).
const SPOOL_S = 1.2;             // s to full drive torque from a standing start
const SPOOL_FLOOR = 0.22;        // torque fraction available instantly
const SPOOL_DECAY_S = 0.45;      // s for the spool to unwind at closed throttle
const BRAKE_MULT = 3.0;          // softer service-brake force; avoids snap-stops
// Brake decel cap scales with specific power (weight class): a 12 hp/t heavy
// caps near 7 m/s² and coasts visibly longer than a 25+ hp/t light/MBT at 9.
// cap = clamp(BRAKE_CAP_BASE + BRAKE_CAP_PER_HPT × hp/t, BRAKE_CAP_MIN, BRAKE_CAP_MAX)
const BRAKE_CAP_BASE = 3.5;      // m/s²
const BRAKE_CAP_PER_HPT = 0.20;  // m/s² per hp/t
const BRAKE_CAP_MIN = 4.5;       // m/s² — even the heaviest sluggard stops eventually
const BRAKE_CAP_MAX = 7.5;       // m/s² — ~2.4 s stop from 65 km/h
const BRAKE_DIVE_MULT = 0.78;    // visual pitch/suspension response while shedding speed
const COAST_MULT = 1.75;         // rolling-friction decel ≈ 0.5 × brake when W is released
const TURN_SPEED_LOSS = 0.35;    // target-speed fraction lost in a full-rate turn
// r4 crit: the three turn penalties STACKED (0.35 target scale + 0.5 power
// divert + 0.15/s direct bleed + full-force over-target drag) shed 73→33.6
// km/h in 1.7 s — WoT fast mediums carry ~60-65% through a sweeping turn.
// The target-scale bleed stays the dominant term (research doc §4); the
// direct bleed drops to 0.08/s AND fades out below ~half top speed so
// mid-speed serpentining stays fluid, and the pull-down onto a turn-bled
// target uses TURN_OVER_RATE × drive force instead of full engine braking.
const TURN_DIRECT_BLEED = 0.08;  // per-second multiplicative speed loss at full-rate turn (§4)
const TURN_BLEED_FADE_LO = 0.45; // × top speed — direct bleed is zero below this
const TURN_BLEED_FADE_HI = 0.75; // × top speed — full direct bleed above this
const TURN_OVER_RATE = 0.45;     // × drive accel used to scrub down to a TURN-bled target
const TURN_POWER_DIVERT = 0.5;   // drive-accel fraction diverted to the tracks at full-rate turn
// Hull-traverse reduction at speed. The research doc's traverse formula (§4)
// scales only by terrain resistance — WoT tanks hold near-nominal yaw rate
// while moving — so this stays SMALL and QUADRATIC: ~nominal through the
// mid band, only the last ~20% of the speed band widens turns (r-crit: the
// linear 0.4 cut the M1A2 to ~22°/s of its 44°/s spec at 60+ km/h).
const TRAVERSE_SPEED_SCALE = 0.2;// hull traverse reduction fraction at top speed (× speedFrac²)
const DOWNHILL_BONUS_CAP = 0.25; // up to +25% v_target downhill
// r4 (round critique: "heavy-tank standing start on a grade reads dead"): an
// open throttle on a grade with positive engine/grip margin must always win the
// tug-of-war with gravity, however slowly — a WoT Tiger on a 12-17° grass
// slope visibly pulls away at 8-12 km/h, while here SPOOL_FLOOR × accel
// (Tiger I: 0.25 × 1.9 ≈ 0.47 m/s²) lost to the near-stationary full-gravity
// share (~2.5 m/s² at 15°) and the hull sat inert for seconds (live probe:
// 6.6 km/h peak in 3.2 s). Two coordinated changes (see the gravity block):
// the "tracks not hooked up yet" full-gravity share now fades with the
// engine spool (spooled drivetrain = tracks turning = hooked), and the NET
// per-tick accel toward an open-throttle target is floored at this value so
// low hp/t tanks always creep forward on any grade the spec can climb. The
// floor never adds speed past vTarget (slope/turn-scaled), so flat-ground
// 0-30 tuning and the turn-bleed regimes are untouched (their net accel is
// far above it).
const CLIMB_CREEP_MPS2 = 0.25;   // min net accel toward an open-throttle target
const OVERSPEED_CAP = 1.2;       // absolute speed ceiling: 1.2 × transmission limit
const YAW_SPOOL_S = 0.15;        // track spool-up time toward target yaw rate
const NEUTRAL_TURN_MULT = 0.95;  // Pc term of the wiki traverse formula
const PIVOT_OFFSET_M = 1.2;      // locked-track orbit offset for 'pivot' style turns
const PIVOT_SPEED_EPS = 0.1;     // m/s — below this a stationary pivot turn engages
const HALF_WID_FRAC = 0.5;       // contact-line half-width = 0.5 × widthM (track outer edge)
// Terrain-contact support solve (r5 hard gate): the hull pose is resolved so
// that NO point along either track contact line renders below the heightfield.
// Line half-length 0.45 × hullLengthM matches the rendered track bottom run
// for PROCEDURAL gear (tankFactory places idler/sprocket at ~±0.45 L; the
// arcs curve up past them).
// r7 TERRAIN-CONTACT HARD GATE (float side, round critique CRITICAL): swapped
// visuals do NOT share that layout — the swapped Abrams' rendered track
// bottom runs only ±2.3 m (0.29 L) with the tracks curling up past ±2.5 m,
// so a 0.45 L support line held the tank up on ~1.25 m of PHANTOM contact
// beyond each real track end: on WoT-typical rolling ground the lowest
// rendered vertex rode a MEDIAN 20-21 cm above the heightfield (53-69 cm
// peaks at speed) and PARKED hovering 21 cm — photographed daylight under
// the whole wheel run on desert. r7 therefore had state.ts scan the swapped
// visual's low band (vertices within 5 cm of min-Y, exactly like the r7
// probe) and publish the measured geometry for the solve's line half-length,
// half-width and longitudinal center.
// Physics lane round 8: every playable tank now publishes that receipt on its spec (trackContact.ts), measured on the
// built model, and the solve reads it wherever it runs (trackContactOf; since 275 the only footprint: no hull carries the
// drawn model's). The 0.45 L / 0.5 W fractions below are the
// fallback for a synthetic test hull only: the fleet's measured flat runs are 0.23-0.39 of the hull's length either side
// of a centre up to 0.9 m off the root, the hulls' tracks 0.69-1.06 of their half-width out.
const SUPPORT_LEN_FRAC = 0.45;   // support line half-length = 0.45 × hullLengthM
const SUPPORT_SPACING_M = 0.35;  // max gap between contact samples along a line
const SUPPORT_MAX_N = 24;        // per-line sample cap (Maus-length hulls)
// r5 terrain-contact hard gate (round critique): the solve sampled ONLY the
// two outer track-edge lines (±0.5 × width). Terrain bumps cresting BETWEEN
// them — under the road wheels (xc ≈ 0.6–0.8 × hw) and the hull belly — were
// never resolved: parked on an open meadow the worst visible vertex sat
// -16.0 cm below the heightfield (a settled wheel rim -18.3 cm) while the two
// sampled lines held a perfect +1.0…+1.5 cm all run. The solve now samples a
// LATERAL FAN of longitudinal lines per side covering the whole track width,
// plus a hull-belly guard pair at the ground-clearance height:
//   ×hw   yOff  covers
//   1.00  0     track outer edge + skirts (the original pair — also the fit)
//   0.80  0     track centerline / road-wheel run
//   0.63  0     track inner edge (roster range 0.47–0.65 × hw)
//   0.32  0.34  hull belly (guard: every roster hull bottom is ≥ 0.40 m —
//   0.00  0.34  fires only on knife crests that would otherwise clip the pan)
// The added lines are support-only (the plane FIT stays on the outer pair —
// identical feel on smooth ground) and sample at 2× coarser longitudinal
// spacing: lateral crests vary slowly along z, and the fan costs ~2.4× the
// old two-line pass instead of 4×.
const SUPPORT_FAN = [
  { f: 0.80, yOff: 0 },
  { f: 0.63, yOff: 0 },
  { f: 0.32, yOff: 0.34 },
  { f: 0.00, yOff: 0.34 },
];
// r3 fan yield (selftest levitation, round critique): the yOff=0 wheel-run
// fan lines are SOFT supports. On a rough contact patch their allowed lift
// over the track-edge contact shrinks by (roughness − FREE), where roughness
// = outer-line max deficit − mean yOff=0 deficit (the critique's "spread
// between max and mean contact deficit"). The yield is capped so the terrain
// left proud under a wheel line never exceeds what the renderer's per-wheel
// conform layer absorbs (tankFactory: one-to-one ground travel, +0.30 m,
// band + link pads follow the wheels) — the rendered-vertex burial gate
// holds by construction. Smooth/planar patches (roughness < FREE: every
// live-map case, incl. the r5 parked-meadow wheel-rim evidence) keep the
// full hard clamp — bit-identical behavior to r5 there.
const FAN_YIELD_FREE_M = 0.10;   // roughness below this: fan lines stay hard
const FAN_YIELD_MAX_M = 0.30;    // max softening — conform absorbs ≤ 0.35 m
// Yield OPENS rate-limited (m/s): the renderer's per-wheel conform spring
// (tankFactory, 0.55/frame ease) is what bridges the yielded terrain, and
// handing it a step lets a wheel rim lag transiently into the ground (drive
// probe: −3.1 cm spike at 47 km/h). Slew-limited opening keeps the conform
// target inside what the ease tracks per frame; CLOSING stays instant — a
// rising clamp is always burial-safe.
// r4-fix: 0.6 → 0.35. The slew is SIM-time but the conform ease is per
// RENDERED frame — on a frame-starved page (or a low-fps player machine)
// main.ts batches up to MAX_SIM_STEPS ticks per frame, so at 0.6 m/s the
// yield could step 3-4× further per frame than the ease was budgeted for
// (contention drive probe: −5…−6 cm wheel-rim transients at sim/wall 0.28
// that never appear at real-time pacing). Halving the rate keeps the
// per-frame conform step in budget through 2-tick frames; on smooth->rough
// transitions the clamp simply stays hard ~0.2 s longer, which is the safe
// direction.
const FAN_YIELD_OPEN_MPS = 0.35;
// r3 two-point settle authority (see the fit block): max pitch correction the
// rigid-body settling may add on top of the LSQ plane per tick's target. On
// ordinary ground the deficit spread keeps ΔP a few milliradians — the clamp
// only engages on extreme single-tip cantilevers (plunging off a crest into a
// trough), where a large, fast rotation IS the physical motion.
const SETTLE_CLAMP_RAD = 0.09;
// r5 PERCH boost (selftest egg-crate levitation, round critique): when the
// settle asks for MORE rotation than the clamp allows, the hull is balancing
// on a single line-END contact — a knife-crest perch. Diagnosed on the failing
// selftest tick: front-left line end in true contact (+3.3 cm = margins) while
// every other contact sample hung ≥ 7 cm, the raw settle ratio ~0.33 rad vs
// the 0.09 clamp, and the 3 Hz attitude spring lagging the (clamped) target.
// Raising the clamp alone over-rotates the λ8/A1.5 sine case airborne — the
// physical fix is RATE, not authority: a hull tipping about one end carries
// the full gravitational moment, so the PITCH spring stiffens (ω up to
// ×(1+PERCH_W_BOOST)) and goes critically damped (ζ→1, ground reaction is
// dissipative — tip onto the second contact and STOP, no underdamped
// bounce-back float) while the perch persists. state._perch is the smoothed
// 0..1 factor: raw settle excess over the clamp, a PERCH_ATTACK_S attack, ~0.3 s
// release. Exactly zero on ordinary ground (raw settle inside the clamp), so
// smooth-map feel is untouched.
const PERCH_W_BOOST = 1.0;       // pitch spring ω multiplier at full perch (×2)
const PERCH_RELEASE_S = 0.3;     // s for the perch factor to decay after touchdown
// s for the perch factor to rise to a new request (physics 268, the trench lip's chatter): taken at once, the boost
// doubled the spring's rate and critically damped it in one step while the fit's target stepped as a lip or crest left
// the contacts, and the spring's rate kicked by 1.3 rad/s in that step (the M3 Bradley over an assault trench's far crest:
// rendered jerk 8276 rad/s³). Over three steps the stiffening is reached within 50 ms, its rate change spread across them.
// Only a hull travelling (faster than TIP_TRAVEL_MPS) steps its fit by its travel; one at rest takes a perch at once, as it
// always has: a hull seating where it spawned settles on the same steps (matchHost.selftest's idle T-90AM on Verdant's slope
// kept settling a wire step past the migration keyframe under the attack).
const PERCH_ATTACK_S = 0.05;
// The dominant float term during a perch is NOT the main spring but the susp
// ROCK MIRROR: its terrain-delta target pins at the ±SUSP_P_CLAMP and the
// render amplification can still add several degrees of COSMETIC nose-dive
// beyond the two-contact pose (diagnosed at the failing selftest
// tick: spring −0.084 rad vs susp contribution −0.136 rad). The solve then
// must float the whole patch to keep the dove pose clear. Physically a hull
// hanging off one line end has NO loaded bogies to chatter — the cosmetic
// layer yields to the rigid-body tip: the terrain-delta target fades with
// perch and the stored displacement bleeds off at PERCH_SUSP_BLEED (τ ≈ 80 ms
// at full perch). tankFactory renders state._susp directly (sim is the single
// authority since r5), so the gate reaches the screen with zero divergence.
const PERCH_SUSP_BLEED = 12;     // 1/s displacement bleed rate at full perch
// Contact margin: the solved plane rides this far above the highest contact
// sample. Covers (a) the sub-sample terrain bulge between support points and
// (b) the bounded phase error between this sim-tick susp mirror and the
// renderer's per-frame integration at non-60 fps — while staying under the
// track link pads, which hang ~1–2 cm below the hull-local contact plane.
// r3: 0.015 → 0.017 — pairs with the ATT bump below; the live drive gate at
// 50 km/h over 19 m relief brushed −3.0 cm (instantaneous, conform-lag class,
// r6 measured −2.4 for the same class) and the extra base margin buys it back.
const SUPPORT_MARGIN_M = 0.017;
// r6 hard-gate headroom: the margin GROWS with the rendered attitude. The
// track link pads hang 1–2 cm below the hull-local contact plane by design,
// and at combined attitude extremes they approached the 3 cm burial gate
// (-2.4 cm transient at 24° pitch with -17° roll — 60% of the gate). Up to
// +SUPPORT_MARGIN_ATT_M is blended in linearly, saturating at
// |pitch|+|roll| = SUPPORT_MARGIN_ATT_RAD; exactly zero cost on flat ground.
// r3: 0.010 → 0.014 — the drive probe's rendered-vertex scan brushed −3.1 cm
// once at 47 km/h on 19° attitude swings (conform-lag transient); the extra
// attitude-scaled headroom costs nothing on flat ground.
// r4-fix: 0.014 → 0.017 — the corrected (interleave-aware) vertex gate saw a
// −3.2 cm single-scan transient at 57 km/h on 27°/39° combined swings; one
// more attitude-scaled step keeps the worst conform-lag class inside the
// −3 cm gate. Still exactly zero cost on flat ground.
const SUPPORT_MARGIN_ATT_M = 0.017;
const SUPPORT_MARGIN_ATT_RAD = 35 * (Math.PI / 180);
// Closed armor-shell contact is rigid and does not need the track solver's
// attitude/transient insurance. Keep only a sub-centimetre interpolation
// allowance so an overturned hull visibly rests on its real roof/side rather
// than hovering above an invisible dimensions box.
const RIGID_BODY_MARGIN_M = 0.008;
// Physics lane (2026-10-03): the hull's own nose and tail. The solve seats the track lines; the armour beyond them (a
// glacis lip, a stern plate, a casemate's lower nose) was checked only while the hull tumbled, so a hull pitched into
// a trench's far wall or down onto a bank buried its nose up to 0.9 m. The lowest shell point of each end, per side and
// at the centre line, is a rigid floor every tick: up to six extra samples (round 8: up to 24 on a hull that publishes
// its track contact, END_GUARD_LEANS), never binding on ground the tracks rest on.
const END_GUARD_SPAN_FRAC = 0.4;      // shell points further than this × hull length from the centre are end points
const END_GUARD_MIN_Y_M = 0.15;       // a guard sits clear of the track line (never part of the flat-ground seat)
const END_GUARD_SIDE_X_M = 0.3;       // lateral bins: left of −x, centre, right of +x
const END_GUARD_LEAN = 0.5;           // tan ≈ 27°: the pitch at which a guard is chosen to touch first
// Round 8 (track-contact parity): on the tracks the drawn model has, a hull's nose and tail reach 0.9-1.5 m past its
// tracks, and the band of shell past them meets the ground at every pitch from a bank's foot to a trench's far wall. A
// hull that publishes its track contact keeps the guards of each end beyond its tracks' flat run, chosen at each of
// these pitches (tan 14, 27, 45 and 63 degrees): the E-100's glacis lip 4.27 m out and its stern band at -3.48 m were
// not guards, and went 0.45 m and 0.18 m into the far walls and banks they met.
const END_GUARD_LEANS: readonly number[] = Object.freeze([0.25, END_GUARD_LEAN, 1, 2]);
const END_GUARD_LEAN_ONLY: readonly number[] = Object.freeze([END_GUARD_LEAN]);
/** The box corners' height over the track line on a structure (structureBoxSupportY), as an end guard's least. */
const BOX_CORNER_LIFT_M = END_GUARD_MIN_Y_M;
/** Ground this far over the terrain under a box corner is a structure's top (the support field's, not the terrain's). */
const BOX_TOP_MIN_M = 0.05;
/** How far back toward the root a body contact reads the ground's rise to it (bodyContactSupport's face test). */
const BODY_FACE_BACK_M = 0.3;
// Vertical ride dynamics. The support solve below computes the minimum safe
// chassis height, but assigning pos.y to that value every fixed tick made the
// whole vehicle trace the heightfield like a rigid magnet. Keep the support
// value as a hard compression floor, then let the sprung mass follow it with
// bounded droop. Procedural bogies travel 0.22 m and swapped wheels travel
// 0.20 m, so the limits below keep the chassis inside the visual suspension
// envelope while giving it enough inertia to round crests instead of snapping.
const RIDE_OMEGA = 2 * Math.PI * 1.8; // 1.8 Hz sprung-mass heave
const RIDE_ZETA = 1.0;                // critical damping: no chassis heave rebound
const RIDE_COMPRESSION_M = 0.20;      // track/wheel up-travel over a local crest
const RIDE_DROOP_M = 0.18;            // max chassis separation from support plane
const RIDE_GROUND_V_TAU = 0.09;       // smooth terrain-following launch velocity
/**
 * Sirocco Wadi, Zone Control, seed 57001 (maps lane matrix, 2026-10-03): an M1A2 climbing a 40-degree wadi face at
 * 9-17 m/s rose at 11 m/s with its support. The grade rule zeroed its uphill speed (applySlopeForces) — but not the
 * climb: the ride kept 11 m/s upward against a support that had stopped, detached, and flew 5.7 m. A blow that takes a
 * hull's travel (the grade rule, a cliff face, a collider) takes the same share of the vertical motion that travel was
 * carrying (_blockedSpeed, updateVerticalContact). It is a stop, not a crash: the grade rule prices nothing.
 */
let _blockedSpeed = 0;
/**
 * How far this tick's turn of the hull lowered the support at the contact it rests on (support solve), and whether the
 * turn was a gravity tip about that contact (updateSupportedAttitude). A hull tipping about an edge pivots on it: the
 * root goes down with the turn, as a rigid body's centre does about its pivot; rotating about its root alone, a hull
 * tipping onto its tail lifted the tail clear and hung over its support until gravity caught it up, and a hull tipping
 * onto a 45-degree face lost the face it slid on (physics lane, 2026-10-03). Only the turn's share is followed this way:
 * ground that falls away under a moving hull is still a fall (no faster than gravity).
 */
let _rotationDrop = 0;
/**
 * How far this tick's turn of the hull raised the support at the contact it rests on (the other side of _rotationDrop). A
 * tumbling hull's turn is its own, not the ground's motion, so the ride's ground rate leaves it out (physics, 268): a
 * T-90AM rolling about its root at 1.5 rad/s into a 60-degree gable, 54-71 degrees over (under the shell's 70), had its
 * support rise 0.9 m in 16 ticks, its springs carried it up at that rate, and it flew 1.4 m over where it touched.
 */
let _rotationRise = 0;
/** Whether this tick's fit found every track sample carrying the hull (no edge, no drop under it): only then does a
 * grade it runs down carry its tracks with it (constrainLoadedRide). */
let _wholeTrackOnGround = true;
/** The support's own rise rate this step, unsmoothed (updateRideSupportVelocity; the floor clamp carries the ride at it). */
let _supportRate = 0;
/** This step's climb cap for the whole-hull floor lift (EDGE_CLIMB_*; set by updateVerticalContact from the travel). */
let _climbCapM = 0.25;
/** Whether this step's hull climbs an edge at its pace (EDGE_CLIMB_*: its support read a record's top). */
let _edgeEase = false;
/** The entity's climb pace hint this step (MovementEntity.climbPaceMps), set by updateTank. */
let _climbPaceMps = 0;
/** Whether this step's support solve stood the hull on a record's top somewhere (MovementHeightField.recordReads). */
let _supportOnRecord = false;
/** The support field's top-edge stations this step, or null (MovementHeightField.topEdgeStations; structureBoxSupportY). */
let _edgeField: MovementHeightField | null = null;
/** At most this many top-edge stations a support solve reads (structureBoxSupportY). */
const EDGE_STATIONS_MAX = 12;
const _boxQuad = new Float64Array(8);
const _edgeStations = new Float64Array(2 * EDGE_STATIONS_MAX);
/** Whether the hull stands on a roof's deck this step (MovementHeightField.standingDeck; structureBoxSupportY). */
let _standsOnDeck = false;
/**
 * The hull on its shell (physics stream F5, 2026-10-14; the coordinator: "when the hull's up vector is past about 70
 * degrees, the track springs shouldn't push, and contact should go through the hull shell's restitution and friction
 * only"). Past SHELL_UP_Y the loaded ride is the shell's (constrainShellRide): no springs and no dampers. The ground the
 * shell rests on is still: what rises under the hull as it rolls over is its own turn, so it lifts the root out of the
 * ground and hands it no speed; a fall into the ground rebounds by the ruleset's restitution or stops. A hull on its side
 * sliding off a 52-degree gable took its root's kinematic rise (the springs damped toward the support's rate) as upward
 * speed and was thrown 7-19 m/s off the neighbouring roofs.
 */
let _rideOnShell = false;
/** How far the ground lifted the shell out of it this step (constrainShellRide). */
let _shellLiftM = 0;
let _shellRestitution = 0;
let _shellBounceMin = 0;
let _shellBounceMaxHeight = Infinity;
/** The hull's up vector this far from vertical or more (cos 70 degrees): it rests on its shell, not its tracks. */
const SHELL_UP_Y = detMath.cos(70 * Math.PI / 180);
/** The most the ground lifts a shell out of it in one step (m, 6 m/s): under the pop receipt's 0.12 m, the rest the next
 * steps (a hull rolling over its side edge turns its root up faster than that only for a step or two). */
const SHELL_LIFT_MAX_M_PER_STEP = 0.1;
/** Half the run over which a hull on its shell reads the ground's grade along its heading (m). */
const SHELL_GRADE_PROBE_M = 1;
/** The time over which the ground holds a shell's turn that drives it into the ground (s). */
const SHELL_TURN_HOLD_S = 0.05;
/**
 * The outer track station the support rests on this step, when the tracks carry it rather than the belly, the fan or the
 * shell (writeSupportCache; physics lane round 7): its hull-local z and world position, the centre of mass's z and the
 * hull's pitch radius of gyration squared (facePushGrade, the floor's turn at a leading station).
 */
const _supportStation = { valid: false, guard: false, localZ: 0, worldX: 0, worldZ: 0, comZ: 0, xk2_black_panther: 1, overCom: 0 };
/** The end guard the support rests on this step, when one binds (endGuardSupportY): its hull-local z and world xz. */
const _guardHit = { deficit: -Infinity, localX: 0, localY: 0, localZ: 0, worldX: 0, worldZ: 0, groundV: 0, grade: 0, edge: false };
/** A top-edge station is being read (structureBoxSupportY): one that binds is no end the hull strikes with. */
let _readingEdgeStation = false;
/** The most of a struck end's depth under the ground the root takes back in one step, as position (m): a deeper strike, a
 * hull flying nose-first into a wall, comes out over steps. */
const STRIKE_PROJECT_MAX_M = 0.1;
/** The most a strike turns the hull's rate in one step (rad/s); the root takes the end's rise the turn defers. */
const STRIKE_TURN_STEP = 0.2;
/**
 * The grip of the ground a struck end digs into (physics lane round 8; motion wave 73, item 3: "should dig in, not
 * bounce"): the Coulomb bound on the impulse along the face, against the normal impulse that stops the end's closing on it.
 * The hull's own shell, a nose or a tail, does not roll as a track does: a struck end that slides along the face is held
 * by its grip, up to this share of the push. Without it the face pushed only along its normal: a T-90M meeting an
 * assault trench's 42-degree far wall at 11 m/s slid up it with 7 m/s of its travel and a 1.4 rad/s nose-up turn, a
 * frictionless plastic impact, and sailed off the lip to land on its tail. Steel on soil, ploughing.
 */
const STRIKE_FRICTION = 0.7;
/** The most the drawn ends' rest takes off the drawn pitch in one step (rad): the posture and the dive give way as a
 * stop's spring does, not at once. */
const REST_STEP_RAD = 0.003;
/** Body contacts the fit can record beside the outer lines (24 end guards and 4 box corners). */
const FIT_BODY_MAX = 28;
/**
 * A hull that rested on a body contact last step keeps resting on one while one is within this of the tracks' support
 * (keepBodyRest): under the clearance its end guards and box corners keep over the track line (END_GUARD_MIN_Y_M), so on
 * ground its tracks carry it lets go.
 */
const BODY_REST_BAND_M = 0.1;
/** This step's body contacts under the tracks' support within the band (hull-local x, z and deficit; keepBodyRest). */
const _bandX = new Float64Array(FIT_BODY_MAX);
const _bandZ = new Float64Array(FIT_BODY_MAX);
const _bandD = new Float64Array(FIT_BODY_MAX);
let _bandCount = 0;
/** The body contacts this step (hull-local z and deficit): those at the far end from a strike are what it turns about
 * when a turn about the centre of mass would sink one (constrainLoadedRide, round 8). */
const _bodyZ = new Float64Array(FIT_BODY_MAX);
const _bodyD = new Float64Array(FIT_BODY_MAX);
let _bodyCount = 0;
/**
 * The floor's correction at the leading station of a partial contact (constrainLoadedRide): the root's share of a lift
 * there, the turn per metre of the rest and the station's z; out, the turn rate it leaves the hull with (rad/s).
 */
const _stationTurn = { rootShare: 1, turnPerM: 0, stationZ: 0, overCom: 0, comZ: 0, xk2_black_panther: 1, speed: 0, travel: 0, rate: 0, guard: false, angle: 0 };
/** World-space grade along the travel under an airborne hull this step (worldGradeAlong). */
let _airGrade = 0;
/** Half the run the world grade is read over. */
const AIR_GRADE_PROBE_M = 1.5;
/** Below this cosine of pitch the track samples no longer span the travel (worldGradeAlong reads the grade). */
const AIR_GRADE_MIN_COS = 0.3;

function worldGradeAlong(hAt: HeightSampler, x: number, z: number, forwardX: number, forwardZ: number): number {
  const ahead = hAt(x + forwardX * AIR_GRADE_PROBE_M, z + forwardZ * AIR_GRADE_PROBE_M);
  const behind = hAt(x - forwardX * AIR_GRADE_PROBE_M, z - forwardZ * AIR_GRADE_PROBE_M);
  return (ahead - behind) / (2 * AIR_GRADE_PROBE_M);
}
/**
 * The share of a landing's vertical closing that meets the face it lands on along its normal (physics lane round 6;
 * Skybridge fall census, 2026-10-04: a hull climbing a 46-degree bank at 6.5 m/s hopped off its convexity and met the
 * face 0.4 s later at a 9.4 m/s closing, 75.6 hp, and another 160.5 hp on the same bank). The closing is vertical: the
 * ground rising under the travel (its grade G along it) and the hull's fall, u·G − w. The face meets the hull along its
 * normal at that times the cosine of its slope, 1/√(1 + G² + S²) with S its grade across the travel: on a 46-degree
 * bank 0.69 of it, the climb's travel into the face counted at its sine, not its tangent. Level ground keeps all of it.
 * Only a face the ground under the hull's middle holds is projected on: the ground there runs on at one grade along
 * the travel (bending less than FACE_BEND_M over the probe's two halves), the grade the closing read
 * (FACE_AGREE_GRADE), and a cross slope that bends more than that across it counts none. An edge or a step under the
 * hull, or one the track samples straddle, is no face: a roof's edge landed on keeps its vertical closing.
 */
const FACE_AGREE_GRADE = 0.35;
const FACE_BEND_M = 0.4;
function landingFaceShare(hAt: HeightSampler, x: number, z: number, forwardX: number, forwardZ: number): number {
  const probe = AIR_GRADE_PROBE_M;
  const middle = hAt(x, z);
  const ahead = hAt(x + forwardX * probe, z + forwardZ * probe);
  const behind = hAt(x - forwardX * probe, z - forwardZ * probe);
  if (!(Math.abs(ahead + behind - 2 * middle) <= FACE_BEND_M)) return 1;
  const along = _airGrade;
  if (!(Math.abs(along - (ahead - behind) / (2 * probe)) <= FACE_AGREE_GRADE)) return 1;
  const right = hAt(x + forwardZ * probe, z - forwardX * probe);
  const left = hAt(x - forwardZ * probe, z + forwardX * probe);
  const across = Math.abs(right + left - 2 * middle) <= FACE_BEND_M ? (right - left) / (2 * probe) : 0;
  return 1 / Math.sqrt(1 + along * along + across * across);
}
let _tippedThisTick = false;
const RIDE_SUPPORT_V_CAP = 12;         // m/s; bounds extreme launch ramps
/** A hull coming down on its shell stops its closing at the contact past this (m/s): the armour has no stroke. */
const LANDING_STOP_MPS = 3;
/** The springs turn a landing's fall into its rebound once they have slowed the fall into them below this (m/s). */
const REBOUND_TURN_MPS = 0.25;
/**
 * The landing stroke (physics lane, 2026-10-03; gauntlet wave 2: "wheels droop in the air, compress on impact, then a
 * damped settle with low restitution"). A landing on the tracks is taken by the springs at this damping ratio until the
 * hull has come back up through its seat: a hard landing bottoms on the stops (full compression), a soft one dips, and
 * each rises through the seat and overshoots it a little on drooping wheels before the ordinary, critically damped ride
 * settles it. Driving keeps the critical damping (no heave bob over every bump).
 */
const LANDING_ZETA = 0.45;
/** The landing's overshoot (`_ride.stroke` 2) is the hull's own flight over ground that holds still under it; ground
 * moving under it faster than this (a face it drives onto, a crest it runs over) hands it back to the ordinary ride. */
const OVERSHOOT_GROUND_MPS = 0.5;
/** A closing under this is a settle onto the tracks, not a landing stroke (a hop off a kerb, the small re-landing after
 * a rebound): the ordinary ride takes it without the overshoot. */
const LANDING_STROKE_MIN_MPS = 2;
/** The bump stops never read less travel than this above the floor (bounds the stopping deceleration). */
const BUMP_STOP_MIN_ROOM_M = 0.01;
/**
 * Progressive bump stops on the landing stroke (physics lane round 4; gauntlet wave 33: "peak compression barely scales
 * with impact, +3 to +5 cm whether 5.6 or 12.5 m/s"). The springs alone bottomed out every landing from 7 m/s up at the
 * same 19 cm, the last of the travel taken at one constant deceleration. Past BUMP_STOP_ONSET_M under the seat the stops
 * take work growing with the cube of their own travel (a force with its square), sized so that with the springs they
 * would take a landing of BUMP_STOP_FULL_MPS just at the floor: a harder landing goes deeper into them. They only take:
 * they push while the hull closes on the floor, never back (the rebound is the ruleset's restitution, as before), and
 * each step they take the work of the step's own travel into them (an average, not the force at the step's start: the
 * stiffest of it is 280 g, which one 1/60 s step of a force read at a point would turn into a launch).
 */
const BUMP_STOP_ONSET_M = 0.08;
const BUMP_STOP_FULL_MPS = 15;

/** Work (per unit mass) the landing stroke's stops take from their onset down to `depth` under the seat. */
function bumpStopWork(depth: number, travel: number): number {
  const zone = travel - BUMP_STOP_ONSET_M;
  if (!(zone > 1e-3) || !(depth > BUMP_STOP_ONSET_M)) return 0;
  const capacity = Math.max(0, 0.5 * BUMP_STOP_FULL_MPS * BUMP_STOP_FULL_MPS - 0.5 * RIDE_OMEGA * RIDE_OMEGA * travel * travel);
  const u = Math.min(1, (depth - BUMP_STOP_ONSET_M) / zone);
  return capacity * u * u * u;
}
/** Ground falling away under a hull is followed as fast as it falls (physics lane, 2026-10-03): the launch bound held
 * the support's descent to 12 m/s too, so a hull sliding down a 48-degree face past 12 m/s fell behind its own
 * support, went airborne on the face and "landed" on it at 9 m/s. Only a rising support launches a hull. */
const RIDE_SUPPORT_V_FALL_CAP = 60;
// Contact is released once the terrain falls beyond full track droop. The old
// solver clamped the root to `support + droop` forever, effectively applying
// an unbounded downward constraint across cliffs. Free flight preserves the
// last support-relative vertical velocity and integrates gravity until the
// extended running gear intersects terrain again.
const RIDE_DETACH_CLEARANCE_M = 0.015;
const RIDE_DETACH_REL_V_MPS = 0.20;
/** How far past the physics droop a hull may hang and still count as grounded: the rendered road wheels droop 0.22 m,
 * 4 cm past RIDE_DROOP_M, and the tracks keep their purchase while they reach (physics lane, 2026-10-03). */
const RIDE_HANG_M = 0;
// Physics lane (2026-10-03, owner: "a lot better and less glitchy"): drop-aware attitude. The attitude spring used to
// chase a least-squares plane through EVERY track sample, including samples hanging over a drop — at a cliff edge or a
// trench the plane took the ground metres below as the slope to align with and pitched the hull nose-down at up to
// 8 rad/s, which (lifting the root) also launched it. Ground under a sample lower than the loaded track line by up to
// DROP_NEAR_M is terrain the hull settles onto (a bowl, a slope, a rut) and keeps its full weight in the fit; from
// DROP_NEAR_M to DROP_FAR_M the weight fades to nothing (a drop the hull bridges or tips over, never chases). A centre of
// mass that overhangs the samples still bearing weight tips the hull about that edge under gravity instead.
const DROP_NEAR_M = 0.6;
const DROP_FAR_M = 1.2;
/** A wheel-run fan sample within this of the loaded line counts as support for the lateral tip. */
const TOUCH_REACH_M = RIDE_DROOP_M + 0.17;
/** The centre of mass must overhang the last loaded sample by this much before the hull tips about it. */
const TIP_DEADBAND_M = 0.08;
/** Contact damping of a hull pivoting on an edge (1/s): the edge scrapes, it is not a hinge. */
const TIP_DAMP_S = 0.8;
/** Faster than this along the hull, the side the hull drives toward decides whether an overhang tips (contactAwareFit). */
const TIP_TRAVEL_MPS = 0.5;
/**
 * A hull tipping about samples that touch within this length along it pivots on an edge (a roof's, a ledge's, a
 * trench lip's): its belly is the face that rests on the edge, so the grade it slides on is its own pitch, not the plane
 * of the surface the edge belongs to (physics lane, 2026-10-03). The roof's plane held a hull tipped 67 degrees nose-up
 * over a roof edge on the edge for six seconds, rocking, because a level plane pulls nothing.
 */
const EDGE_BAND_M = 1.0;
// Unsupported hull attitude is a rigid-body phase. Angular momentum decays
// only very lightly in air; ground contact supplies the strong damping and
// gravity torque. This is intentionally separate from the suspension spring:
// using that spring in flight erased launch rotation, then produced a sharp
// nose lurch when a long jump reacquired terrain.
const AIR_ANGULAR_DRAG_S = 0.055;
const AIR_ANGULAR_SPEED_MAX = 1.15; // rad/s; ordinary launch-rate bound
const TUMBLE_ANGULAR_SPEED_MAX = 2.8; // collisions/rollovers may rotate faster
/** Round 30: the longest obstacle push one fixed step applies (60 steps/s → a 7 m intrusion resolves in ~120 ms). */
const OBSTACLE_PUSH_MAX_M_PER_STEP = 1.0;
/**
 * (destruction stream, 2026-10-12; the owner: "tanks driving on odd surfaces like rocks and other irregularities will stop
 * being glitchy and weird") the part of an obstacle push that is not this step's own travel being stopped — an overlap a
 * changed attitude, a support change on a rock or a refused crush left — leaves over a few steps: at most this share of
 * itself a step, never less than DEPENETRATION_MIN_M (the field audit's pops: a parked hull thrown 0.4 m off a bunker in
 * one tick, a hull stepping off a rock 0.9 m sideways). The travel into the obstacle is still stopped at once.
 */
const DEPENETRATION_SHARE = 0.25;
const DEPENETRATION_MIN_M = 0.06;
/** state.impactSource values: what absorbed this tick's blocked closing speed. */
export const IMPACT_SOURCE_NONE = 0;
export const IMPACT_SOURCE_CLIFF = 1;
export const IMPACT_SOURCE_COLLIDER = 2;
// Impact physics (owner 2026-09-25, "make the physics more proper on regular modes"):
// Lateral grip. A hull turning at speed needs v·ω of lateral acceleration from its tracks; past what the ground
// supplies it would pirouette (the old law kept 80 % of the standing traverse rate at top speed — a 60 km/h
// Abrams turned inside 27 m). The yaw rate is capped so v·ω ≤ LATERAL_GRIP_MPS2 × g-scale × (hard / resistance):
// unchanged below ~30 km/h on hard ground, a 46 m radius at 60 km/h, wider on soft ground and under low gravity.
// The cap never takes more than TRAVERSE_FLOOR_FRAC of the standing rate so steering always answers.
const LATERAL_GRIP_MPS2 = 7;
const TRAVERSE_FLOOR_FRAC = 0.3;
// Static hold. Coasting or braking on a grade, the tracks hold the hull once it has stopped when the grade's pull
// is within the holding decel (coast ≈ 3.5 m/s² ≈ 21°, brake up to 7.5 m/s²); the old integration re-added one
// tick of gravity after every approach() and every parked hull crept down its slope at a few cm/s.
const STATIC_HOLD_EPS_MPS = 0.05;
/**
 * Round 30 (owner 2026-09-20: hulls "going up walls, or sides of steep hills at high speeds"): ground rising
 * steeper than this grade (tan 52°) right ahead of the tracks is a wall, not a climb. The hull stops against it
 * with an impact instead of riding the support solve up the face and launching off its top.
 */
export { CLIFF_GRADE } from './terrainMobility.ts';
/** How far beyond the leading track edge the cliff probe looks (one hull step at speed, a track length at rest). */
const CLIFF_PROBE_M = 1.5;
/** A wall keeps rising: the face must still be this much higher a few metres on, or it is a step a tank crosses
 * (trench and crater walls, kerbs of terraces) — the pacing receipt showed bots stranded at 2 m trench walls. */
const CLIFF_WALL_PROBE_M = 4.5;
const CLIFF_WALL_RISE_M = 3.0;
/**
 * Terrain walls (physics lane, 2026-10-03; maps lane A: Redrock's sheer jebels, Skybridge's shoulders). Ground higher
 * than a step-up over where the hull stands is a wall, not ground, where it lies on a face steeper than CLIFF_GRADE (a
 * face the hull's side is against, whatever the run along it) or beyond a wall (it rises from the root faster than
 * CLIFF_GRADE on average): the support solve reads such a sample at the ground the hull can reach, the face's foot, so
 * a hull pressed against a face is never lifted to the face's height, and the face holds it off horizontally along its
 * normal (pushOffTerrainWalls). A step a tank crosses (HULL_STEP_UP_M plus CLIFF_GRADE times the distance from the root,
 * as the cliff probe crosses trench walls and terraces) is still ground where its top is reached. A face turns from
 * ground into wall over a band of grade (WALL_GRADE_FULL), and its foot is followed down its grade by runs that shrink
 * to nothing at the step-up height, so a sample crossing a face's edge on the terrain's triangle grid never jumps: a
 * hull pivoting beside a diagonal face hopped where its corners crossed the face's foot. A hull pushed against an
 * 80-degree face used to be carried up it by its own samples, 7-12 m, and dropped back for 500-1900 hp, again and again.
 */
const WALL_REACH_STEPS = 4;
/** Run of the finite differences that read a face's grade at a contact point. */
const WALL_GRADIENT_PROBE_M = 0.25;
/** The grade at which a face is all wall (tan 62.5 degrees); from CLIFF_GRADE to here it turns from ground to wall. */
const WALL_GRADE_FULL = 1.5 * CLIFF_GRADE;
/** Runs down a face's grade that find its foot (each the run that would bring the face to the step-up height). */
const WALL_FOOT_RUNS = 2;
/** A contact point this far inside the terrain counts (sampling noise below it). */
const WALL_CONTACT_SLOP_M = 0.02;
/** A face holds the hull this far off it, horizontally: the pose moves a little after the push within the step (the
 * attitude spring, the support's height), and a centimetre on an 80-degree face is six vertically, what the bodyPen
 * receipt measures. */
const WALL_SKIN_M = 0.03;
/** The sheerest face grade the skin is measured against (points further above the terrain than its skin skip). */
const WALL_SKIN_MAX_GRADE = 6;
/** A heading into a face up to this cosine (20 degrees off it) grinds along it, keeping its speed; from
 * WALL_STOP_FACING (49 degrees) the face stops the travel's share into it, smoothly between. */
const WALL_GRAZE_FACING = 0.35;
const WALL_STOP_FACING = 0.75;
/** The most a face pushes a hull off in one step, 6 m/s (a deep overlap leaves over a few steps; one step's push is
 * never a visible jump, the pop receipt's 0.12 m). */
const WALL_PUSH_MAX_M_PER_STEP = 0.1;
/** The ground lifts a ride at most this far in one step: a solver's correction (a support that jumped under the hull,
 * a top found under it) is spread over steps, never a teleport. */
const FLOOR_LIFT_MAX_M_PER_STEP = 0.25;
/** A support rise past the hull's travel larger than this in one step is a step, not a moving ground (F7a): tracks
 * ride a rock's face up over several steps (the contact census's rocks step a hull's support 0.2-0.6 m in one), a track
 * corner crossing an eave or a ridge steps it 0.9-2.5 m. At the suspension's travel (0.2 m) the rule caught half the
 * rock climbs too, and its census was worse (roofs 2517 -> 2545, terrain 369 -> 401); at half a metre both are better
 * (2511, 365). */
const SUPPORT_STEP_M = 0.5;
/**
 * The whole-hull floor lift climbs at the hull's own pace (destruction stream, 2026-10-13; the owner: "tanks driving on
 * odd surfaces like rocks and other irregularities will stop being glitchy and weird"). A rock's movement tier entered
 * from the side (a turning hull's track edge crossing onto it) raised the highest track contact 0.44 m in one step; the
 * floor lifted the hull 0.25 m at once and the support's rate carried it on (the field audit's worst vertical jolt,
 * Titan Gorge, an M1A1 at 4.4 m/s). A floor that rises under the whole hull further than EDGE_CLIMB_BASE_M plus
 * EDGE_CLIMB_GRADE times the step's travel (a track rolling up a 45-degree edge) is an edge: the hull climbs onto it at
 * that pace at most, its vertical speed eased in and out (EDGE_CLIMB_ACCEL_MPS2), over a few steps instead of jumping
 * onto it. Ground that rises less a step (a grade, at any speed) is followed as before.
 */
const EDGE_CLIMB_BASE_M = 0.04;
const EDGE_CLIMB_GRADE = 1;
/** The climb's ease in and out (m/s^2): its vertical speed changes by at most this much a second. */
const EDGE_CLIMB_ACCEL_MPS2 = 60;
// (physics stream, 2026-10-13; the coordinator: "the lift rate is capped by the track's climb speed, not stepped") the
// ease holds at every speed: its cap grows with the pace (EDGE_CLIMB_BASE_M + EDGE_CLIMB_GRADE x the step's travel), so a
// fast hull climbs a record's edge as fast as its tracks roll up a 45-degree face. Over 7 m/s it was lifted 0.25 m a step
// instead (the destruction stream's gate, for Turbo's quarter-pipe and kicker and the Moon's bank hop), and a hull
// crossing a 0.8 m stone at 8-10 m/s jolted 0.15-0.19 m; eased it jolts 0.09-0.14 m.
/** The most a floor's lift at a partial contact's leading station adds to the hull's pitch rate in one step (rad/s):
 * the turn is eased in, its angular acceleration bounded (15 rad/s^2), not thrown at once. */
const STATION_TURN_STEP = 0.25;
/** The lift a floor gives a leading station at once, as the bump stops do everywhere (m): under the pop receipt's 0.12,
 * and the track's travel envelope holds on rough ground (movement.selftest's egg crate). Only a deeper strike turns. */
const STATION_TURN_FROM_M = 0.08;
/** How fast the fall ledger forgets a lift once the ride rides its springs again (RideState.solverLift). */
const SOLVER_LIFT_FORGET_S = 1;
/** The lever of a hull's turn on the spot over the ground (its corners sweep the terrain at yawRate times this). */
const SOLVER_LIFT_TURN_LEVER_M = 4;
let _reachBaseH: HeightSampler | null = null;
let _reachTerrainH: HeightSampler | null = null;
let _reachRootX = 0;
let _reachRootZ = 0;
let _reachRefY = 0;

/** Set the reachable-ground context: the hull's root, and the ground it stands on (its own height in flight). */
function beginReachableGround(hAt: HeightSampler, terrainAt: HeightSampler, state: TankState): void {
  _reachBaseH = hAt;
  _reachTerrainH = terrainAt;
  _reachRootX = state.pos.x;
  _reachRootZ = state.pos.z;
  const under = hAt(state.pos.x, state.pos.z);
  _reachRefY = state.grounded !== false ? Math.min(under, state.pos.y) : state.pos.y;
}

/** Can ground at height h, r metres from the root, be reached from the root's ground without climbing a wall? */
function groundReachable(h: number, r: number): boolean {
  return h <= _reachRefY + HULL_STEP_UP_M + r * CLIFF_GRADE;
}

/**
 * How much of the terrain at (x, z), of height h, is wall: 0 on ground up to CLIFF_GRADE, 1 on a face of
 * WALL_GRADE_FULL, smooth between. The grade is the lesser of the forward and the central differences (continuous in
 * the position, so the share is; the forward pair alone decides gentle ground, two samples), and the face's central
 * grade is written to _wallGradX/_wallGradZ with its magnitude in _wallGrade when the share is not 0.
 */
let _wallGradX = 0;
let _wallGradZ = 0;
let _wallGrade = 0;
function wallShareAt(hAt: HeightSampler, x: number, z: number, h: number): number {
  const forwardX = (hAt(x + WALL_GRADIENT_PROBE_M, z) - h) / WALL_GRADIENT_PROBE_M;
  const forwardZ = (hAt(x, z + WALL_GRADIENT_PROBE_M) - h) / WALL_GRADIENT_PROBE_M;
  const forward = Math.sqrt(forwardX * forwardX + forwardZ * forwardZ);
  if (!(forward > CLIFF_GRADE)) return 0;
  _wallGradX = 0.5 * (forwardX + (h - hAt(x - WALL_GRADIENT_PROBE_M, z)) / WALL_GRADIENT_PROBE_M);
  _wallGradZ = 0.5 * (forwardZ + (h - hAt(x, z - WALL_GRADIENT_PROBE_M)) / WALL_GRADIENT_PROBE_M);
  _wallGrade = Math.sqrt(_wallGradX * _wallGradX + _wallGradZ * _wallGradZ);
  const grade = Math.min(forward, _wallGrade);
  if (!(grade > CLIFF_GRADE)) return 0;
  const t = Math.min(1, (grade - CLIFF_GRADE) / (WALL_GRADE_FULL - CLIFF_GRADE));
  return t * t * (3 - 2 * t);
}

/**
 * The foot of the face at (x, z) of height h (wallShareAt not 0, its grade in _wallGrad*): runs down the face's grade,
 * each the run that would bring the face to the step-up height, a later run by the wall share where it starts (no run
 * at the step-up height or off the face: the foot is continuous in the sample); the lowest ground found.
 */
function wallFootAt(hAt: HeightSampler, x: number, z: number, h: number): number {
  let px = x;
  let pz = z;
  let ph = h;
  let foot = h;
  let share = 1;
  for (let index = 0; index < WALL_FOOT_RUNS; index++) {
    const over = ph - (_reachRefY + HULL_STEP_UP_M);
    if (!(over > 0) || !(share > 0) || !(_wallGrade > 1e-6)) break;
    const run = share * over / Math.max(_wallGrade, CLIFF_GRADE);
    px -= (_wallGradX / _wallGrade) * run;
    pz -= (_wallGradZ / _wallGrade) * run;
    ph = hAt(px, pz);
    if (ph < foot) foot = ph;
    if (index + 1 < WALL_FOOT_RUNS) share = wallShareAt(hAt, px, pz, ph);
  }
  return foot;
}

/**
 * The support solve's height sampler (beginReachableGround first): the terrain at (x, z), or, on a wall (the
 * terrain-wall rule above), the ground the hull can reach: toward the root where the wall stands between them (a
 * bisection), toward the face's foot by the sample's wall share where it lies on the face.
 */
function reachableGroundAt(x: number, z: number): number {
  const support = _reachBaseH!(x, z);
  if (!(support > _reachRefY + HULL_STEP_UP_M)) return support;
  const hAt = _reachTerrainH!;
  let h = hAt === _reachBaseH ? support : hAt(x, z);
  // a structure's top over the terrain here is a floor by the standing rule (the support field's): walls are terrain's
  if (support > h + 1e-4) return support;
  const dx = x - _reachRootX;
  const dz = z - _reachRootZ;
  const r = Math.sqrt(dx * dx + dz * dz);
  let px = x;
  let pz = z;
  if (!groundReachable(h, r)) {
    // a wall between the root and the sample: the last reachable ground toward the root (a bisection), which on an
    // 80-degree face is a point up the face itself, so it still takes the face share below
    let lo = 0;
    let hi = 1;
    h = Math.min(hAt(_reachRootX, _reachRootZ), _reachRefY + HULL_STEP_UP_M);
    for (let index = 0; index < WALL_REACH_STEPS; index++) {
      const mid = 0.5 * (lo + hi);
      const hm = hAt(_reachRootX + dx * mid, _reachRootZ + dz * mid);
      if (groundReachable(hm, r * mid)) {
        lo = mid;
        h = hm;
      } else {
        hi = mid;
      }
    }
    if (!(h > _reachRefY + HULL_STEP_UP_M)) return h;
    px = _reachRootX + dx * lo;
    pz = _reachRootZ + dz * lo;
  }
  const share = wallShareAt(hAt, px, pz, h);
  return share > 0 ? h + share * (wallFootAt(hAt, px, pz, h) - h) : h;
}
/**
 * A sheer face taller than a track climbs (physics lane round 8, the parity iteration). The cone (groundReachable) reads
 * ground past a face as ground the hull climbs wherever its height is within the climb from the root, a grade's rule; no
 * track climbs a sheer face taller than FACE_CLIMB_MAX_M, whatever the run behind it. A UDES 03, its 3.3 m of track
 * fallen into a 3.5 m box trench, climbed the 2 m far wall on its front stations, pitched 47 degrees nose-up and wedged
 * there with its root 0.4 m inside the bank. Ground past such a face (a rise steeper than WALL_GRADE_FULL over one probe,
 * and taller than FACE_CLIMB_MAX_M from its foot), within FACE_SCAN_STEPS probes of it toward the root, is the face's
 * own where the hull is below it by more than that: a track station there reads the face's foot
 * (reachableTrackGroundAt), and the face holds a hull point deep inside it off horizontally (pushOffTerrainWalls). Ground
 * the hull is level with is not a climb (a hull bridging a trench rests on its far bank), and the game's trenches have
 * sloped walls (the assault trench's steepest probe rises 0.34 m), which stay ground.
 */
const FACE_CLIMB_MAX_M = 1.0;
const FACE_SCAN_STEPS = 3;
/** A point deeper than this below the ground is in it, not resting on it (a contact's sink over a step or two). */
const FACE_DEPTH_M = 0.15;
/** The run from the last point sheerFaceFoot tested back toward the root to the face it found (m). */
let _faceRun = 0;
/** The foot of a sheer face taller than FACE_CLIMB_MAX_M between (x, z), of ground h, and (rootX, rootZ), within the
 * scan (the ground below its rise), or NaN where there is none. */
function sheerFaceFoot(hAt: HeightSampler, x: number, z: number, h: number, rootX: number, rootZ: number): number {
  const dx = rootX - x;
  const dz = rootZ - z;
  const r = Math.sqrt(dx * dx + dz * dz);
  if (!(r > WALL_GRADIENT_PROBE_M)) return NaN;
  const stepX = dx / r * WALL_GRADIENT_PROBE_M;
  const stepZ = dz / r * WALL_GRADIENT_PROBE_M;
  let previous = h;
  for (let index = 1; index <= FACE_SCAN_STEPS && index * WALL_GRADIENT_PROBE_M < r; index++) {
    const ground = hAt(x + stepX * index, z + stepZ * index);
    if (previous - ground > WALL_GRADE_FULL * WALL_GRADIENT_PROBE_M && h - ground > FACE_CLIMB_MAX_M) {
      _faceRun = (index - 0.5) * WALL_GRADIENT_PROBE_M;
      return ground;
    }
    previous = ground;
  }
  return NaN;
}
/** The hull's track line for reachableTrackGroundAt: the root's height and the attitude the samples are read at. */
let _trackLineY = 0;
let _trackRisePerM = 0;
let _trackSinRoll = 0;
let _trackForwardX = 0;
let _trackForwardZ = 1;
function beginReachableTrackGround(state: TankState, bottomY: number, pitch: number, roll: number): void {
  _trackLineY = state.pos.y + bottomY;
  _trackRisePerM = detMath.tan(pitch);
  _trackSinRoll = detMath.sin(roll);
  _trackForwardX = detMath.sin(state.yaw);
  _trackForwardZ = detMath.cos(state.yaw);
}
/**
 * The track samples' height sampler (beginReachableGround and beginReachableTrackGround first): the ground the hull can
 * reach (reachableGroundAt), or the foot of a sheer face taller than a track climbs where that ground lies past one and
 * more than FACE_CLIMB_MAX_M over the track line there.
 */
function reachableTrackGroundAt(x: number, z: number): number {
  const ground = reachableGroundAt(x, z);
  const dx = x - _reachRootX;
  const dz = z - _reachRootZ;
  const along = dx * _trackForwardX + dz * _trackForwardZ;
  const across = dx * _trackForwardZ - dz * _trackForwardX;
  const line = _trackLineY + along * _trackRisePerM + across * _trackSinRoll;
  if (!(ground - line > FACE_CLIMB_MAX_M)) return ground;
  // (physics stream F4, 2026-10-13) a structure's top over the terrain is a floor by the support field's standing rule,
  // as reachableGroundAt reads it: the sheer faces are the terrain's. Scanned on the terrain, a roof's deck a metre over a
  // level hull's track line was the top of a sheer face whose foot was the street under the building: a hull set down
  // level on a 30-degree roof read its uphill half 10 m down, fitted a nose-up attitude and was thrown 3-16 m off it.
  if (_reachTerrainH !== _reachBaseH && ground > _reachTerrainH!(x, z) + 1e-4) return ground;
  const foot = sheerFaceFoot(_reachTerrainH!, x, z, ground, _reachRootX, _reachRootZ);
  return foot < ground ? foot : ground;
}
const LANDING_CONTACT_BLEND_S = 0.34;
const LANDING_SPRING_MIN_SCALE = 0.28;
/**
 * A landing's first contact turns the hull about the side or end it comes down on (physics lane round 4; gauntlet wave
 * 33: "landings are pure vertical drops: hull pitch and roll never move, even when one side touches first"). A hull
 * meeting ground tilted under it lands on one track or one end first; the fall's momentum about that contact turns it
 * toward the ground at v·r/(k² + r²) (the contact's lever r from the centre, the hull's radius of gyration k about the
 * axis), until the other side lands and stops the turn — never faster than lands it in LANDING_ALIGN_MIN_S. The old
 * impulse was the mismatch times the closing times 0.22 (15 deg/s for a 7 m/s landing on a 10-degree cross slope), and
 * the attitude spring did the turning at the same rate for every landing.
 */
const LANDING_ALIGN_MIN_S = 0.08;
/** The fastest a landing turns a hull onto the ground (rad/s, about 100 deg/s), and the most its root follows the turn
 * down in one step (m): the lever of the hull's longest axis bounds the rate below that (1.5 rad/s for a 7 m hull). */
const LANDING_TURN_MAX = 1.7;
/** Past this rate a landing's turn grows with its closing ever more slowly (LANDING_TURN_KNEE_SLOPE of the rest), so a
 * harder landing turns faster up to the cap (the parity iteration: on the real tracks' narrower lever a 4.3 m/s landing
 * on a 10-degree cross slope asked 1.67 rad/s, 2 % under the cap, and the 6.9 m/s one turned no faster). */
const LANDING_TURN_KNEE = 1.3;
const LANDING_TURN_KNEE_SLOPE = 0.45;
const LANDING_FOLLOW_MAX_M = 0.09;
/** Above this travel a landing's pitch is the tracks running onto the ground, not a pivot on the end that landed. */
const LANDING_TURN_PITCH_MAX_MPS = 3;
/** The fastest a landing turns the hull about an axis whose contacts stand `lever` from its centre. */
function landingTurnCap(lever: number): number {
  return Math.min(LANDING_TURN_MAX, LANDING_FOLLOW_MAX_M / (Math.max(lever, 0.5) * SIM_DT));
}
/** A hull coming down on its shell (tumbling) takes the old turn: the mismatch times the closing times this, capped. */
const LANDING_TORQUE_GAIN = 0.22;
const LANDING_TORQUE_MAX = 1.7;
/** The hull's contact levers and height for the landing turn (set by the step before the attitude update). */
const _landingTurn = { halfLength: 3, halfWidth: 1.6, height: 2.2 };
/** While a landing settles, the turn toward the ground plane is held to the landing's own cap (landingTurnCap). */
function clampTurn(rate: number, error: number, lever: number): number {
  const cap = landingTurnCap(lever);
  return rate * error > 0 && Math.abs(rate) > cap ? Math.sign(rate) * cap : rate;
}
/** Within this of the ground plane a hull that has just landed on it is on it (the plane moves a little a step). */
const LANDED_ON_PLANE_RAD = 0.01;
/** A turn this step would carry past the ground plane stops at it (the side that lands stops it), and a hull just landed
 * on it stays: one a hair past it and still turning on stops turning. The spring closes what is left of the step; the
 * plane's own motion (a hull driving across a trench) is never handed to the hull as a turn it carries into the air. */
function landOnPlane(rate: number, error: number, dt: number): number {
  if (!(Math.abs(rate * dt) > Math.abs(error))) return rate;
  return rate * error > 0 || Math.abs(error) < LANDED_ON_PLANE_RAD ? 0 : rate;
}
/** The rate a landing leaves the hull turning at about one axis (see LANDING_ALIGN_MIN_S). */
function landingTurnRate(rate: number, error: number, closing: number, lever: number, height: number): number {
  if (!(Math.abs(error) > 1e-6) || !(closing > 0) || !(lever > 0)) return rate;
  const gyration2 = (4 * lever * lever + height * height) / 12;
  const pivot = closing * lever / (gyration2 + lever * lever);
  const sign = Math.sign(error);
  const align = Math.abs(error) / LANDING_ALIGN_MIN_S;
  let next = rate + sign * Math.min(pivot, align);
  // the other side's contact bounds the turn toward the ground: what lands it in the minimum time (or the rate it had)
  if (sign * next > Math.max(align, sign * rate)) next = sign * Math.max(align, sign * rate);
  const cap = landingTurnCap(lever);
  if (Math.abs(next) > LANDING_TURN_KNEE && Math.abs(next) > Math.abs(rate)) {
    next = Math.sign(next) * Math.max(Math.abs(rate), LANDING_TURN_KNEE + (Math.abs(next) - LANDING_TURN_KNEE) * LANDING_TURN_KNEE_SLOPE);
  }
  return clamp(next, -cap, cap);
}
const TUMBLE_ENTER_UP_Y = 0.55;    // ~57° from upright
const TUMBLE_EXIT_UP_Y = 0.88;     // hysteresis: settle close to upright only
// the overturn's own thresholds (enter -0.08: the centre of mass past the side; exit 0.48) live with the body-mode owner
const RIGHTED_UP_Y = 0.94;         // the righting torque hands back to the tracks within ~20° of the ground's plane
const GROUND_TUMBLE_DAMP_S = 1.7;
const GROUND_TUMBLE_GRAVITY = 3.1;
const AUTO_RIGHT_OMEGA = 3.4;
const AUTO_RIGHT_ZETA = 1.0;
// Mirror of tankFactory's turn-lean sway (visual layer adds it to rotation.z):
// the support solve folds the predicted sway into the effective roll so a hard
// fast turn cannot dip the leaned-into track edge below the terrain.
const SWAY_GAIN = 0.011;
const SWAY_CLAMP = 0.035;
// Matches the old 0.12-per-60-Hz response while remaining invariant when
// local multiplayer prediction advances in shorter render-rate substeps.
const SWAY_TAU_S = -SIM_DT / detMath.log(1 - 0.12);
// Mirror of tankFactory's visual suspension rock layer (suspP/suspR in
// syncFromState): the renderer adds a restrained transient spring to the
// hull rotation on top of visualPitch/visualRoll, so the support solve must
// clear the terrain at THAT pose. Constants must stay in lockstep with
// tankFactory.ts (SUSP_W/SUSP_Z, accel squat, 4-corner fit, clamps) — see
// docs/history/research/movement-physics.md for the movement model.
const SUSP_W = 7.2;
const SUSP_Z = 0.65;
const SUSP_ACCEL_CLAMP = 9;      // m/s²
const SUSP_ACCEL_GAIN = 0.0044;  // rad per m/s² (nose up under accel)
const SUSP_FIT_LEN = 0.36;       // × hullLengthM (their corner fit)
const SUSP_FIT_WID = 0.42;       // × widthM
const SUSP_P_CLAMP = 0.065;      // rad — terrain-delta pitch authority
const SUSP_R_CLAMP = 0.055;      // rad — terrain-delta roll authority
const SUSP_K_SPEED = 4;          // m/s for full rate scale
const SUSP_K_GAIN = 0.76;
/** The dive's damping ratio (SuspensionRockState.d): a hard stop dips the hull 2-4 degrees, then rocks it back past level
 * (about a third of the dip) before it settles. */
const DIVE_ZETA = 0.35;
/**
 * The dive's damping ratio through a landing's stroke (RideState.stroke, from the touchdown until the hull is back down
 * at its seat; physics lane round 8, wave 42 item 3: the landing nod "rebounds past level into a brief nose-up", "more
 * like a loose spring than a damped torsion-bar system"). The dampers stroke at metres a second there, and a damper's
 * force rises faster than its speed, so the small pitch riding on that heave meets several times the damping it meets
 * under a stop's slow weight transfer. At DIVE_ZETA the nod off a 2 m drop came back past level by 30 % of itself and
 * rocked for 1.1 s; at this ratio it comes back 8 % and is still in half a second. A hard stop still rocks back as before.
 */
const LANDING_DIVE_ZETA = 0.6;
/**
 * The bump stops' rate (rad/s, critically damped): what they took from a dive the travel no longer held
 * (SuspensionRockState.c) returns at 4.8 Hz (physics lane round 8, the far lip). The travel limit used to take it from
 * the drawn hull in one step: a hull climbing a trench's far wall, its springs bottoming as the wall lifted it, dropped
 * its drawn squat by up to a degree in a frame, the largest share of the trenches' rendered jerk.
 */
const STOP_OMEGA = 30;
// Mirror of tankFactory's r6 VISIBLE-dynamics amplification: syncFromState
// renders the hull at susp.p × SUSP_VIS_P / susp.r × SUSP_VIS_R and sway =
// _swayEst × SWAY_VIS (readable squat/dive/turn-lean at gameplay camera
// distance). The support solve therefore clears the terrain at the AMPLIFIED
// pose — otherwise the exaggerated transient buries a track end ~10 cm on
// rough ground (r3 drive gate: minClear −11.7 cm before this fold). Constants
// MUST stay in lockstep with tankFactory.ts SUSP_VIS_P/SUSP_VIS_R/SWAY_VIS;
// tankFactory's half-lift compensation hack is removed by the REQUIRED
// movement contract in docs/history/research/movement-physics.md — the solve is the
// single authority. (The r2 handoff carried the same hunk but it was never
// applied; the stacked half-lift floated the whole contact patch 12-17 cm
// during full-speed turns — r1 critique, terrain-contact hard gate.)
const SUSP_VIS_P = 2.2;
const SUSP_VIS_R = 1.9;
const SWAY_VIS = 2.4;
// The hit and recoil hull rock (tankFactory hitFlinch/recoilKick) is presentation only (audit M9, 2026-11-02): the
// visual owns its spring and lifts its own root clear of the ground at the rocked pose. It used to be routed into
// state._flinch and integrated here, but no authority writes it, so the solo sim took impulses at render cadence and
// a multiplayer client's never rocked. The deterministic rock every driver applies is fireRecoil / applyShellKnock.
// Genuine mechanical limits retain a short dwell to avoid flashing while the
// hull rocks. Terrain never overrides the player's requested gun elevation.
const GUN_LIMIT_LABEL_DIST_M = 120; // hydraulic fixed-gun label distance
const GUN_LIMIT_LABEL_DWELL_S = 0.5;
const SPRING_OMEGA = 2 * Math.PI * 3; // hull attitude spring natural frequency (rad/s)
const SPRING_ZETA = 0.6;         // damping ratio
// (physics lane, 2026-10-03: the inertial pitch that tipped the whole hull, tracks and all, under braking and launch is
// gone; weight transfer is the suspension rock's dive, SuspensionRockState.d, pitched over seated tracks)
const DVDT_CLAMP = 16;           // m/s² — reject collision-pushback spikes
const BLOOM_GROW_TAU = 0.05;     // s — bloom-up is effectively instant
// controls_gunnery r2: SHRINK tau uses ln6 (grow uses the fixed
// BLOOM_GROW_TAU) — pairs with the smaller afterShot multipliers in specs.ts
// so post-shot re-settle under the fire gate lands ~2.3 s on modern MBTs.
const LN6 = detMath.log(6);
// Rapid IFV cannon fire is a stabilized stream, not a sequence of full-size
// cannon shocks. Keep each 1 s-or-faster belt round to a two-percent bloom
// nudge; the normal aim decay clears almost all of it before the next round.
// Slower IFV guns and missile rails retain their ordinary after-shot bloom.
export const IFV_AUTOCANNON_AFTER_SHOT_BLOOM = 1.02;
const IFV_AUTOCANNON_MAX_CYCLE_S = 1;
// FEEL: an IFV's 20-35 mm stream stays stabilized, but each shot must remain
// readable from the gameplay camera. 0.36 preserves a much lighter response
// than a tank cannon while giving the hull, camera and FOV layers enough
// impulse to survive normal motion. Slow IFV guns and ATGM rails stay full.
export const IFV_AUTOCANNON_RECOIL_SCALE = 0.36;
const RECOIL_VEL_MPS = 0.3;      // backward hull translation impulse on firing
const RECOIL_DECAY_TAU = 0.13;   // s — translation impulse decays in ~0.4 s
const LAUNCH_SPEED_CAP_MPS = 45; // ruleset launches never push the run speed past this
/** How fast tracks on the ground take a launched hull's speed past their ceiling back down to it (m/s²; turbo-spin-275):
 *  Turbo's leap at top speed lands at 1.3 × it and is back at the ceiling in about half a second. */
const LAUNCH_OVERSPEED_BLEED_MPS2 = 14;
const KNOCK_TRANSLATION_GAIN = 2.2; // impact shove → decaying translation impulse (≈ knock × 0.29 m of displacement)
/** The tracks' grip against a shove, as a friction coefficient (applyShellKnock): a step's worth of it is absorbed. */
const KNOCK_GRIP_MU = 0.5;
/** The smallest calibre share a shove is reckoned at (shellKnockMps): a 5 mm round's; a 12.7 mm round knocks with its own. */
const KNOCK_CALIBRE_FLOOR = 0.05;
// round 30 (owner 2026-09-20: the jump should "be a lot more powerful, and work even when you're not on ground"):
// an airborne hull may fire its jump again once this much flight has passed since the last lift — a rocket boost
const JUMP_AIR_REPEAT_S = 0.35;
/** The rocket's ceiling: an air boost carries the hull at most this many single-jump apexes above its ground. */
const JUMP_CEILING_APEXES = 2;
/** The ground clearance a burn that turns the hull waits for before it fires, in the swept half extent (flip-boost-276):
 *  the hull turns about its base near the ground, so a turn begun lower planted a 50 t fixture's nose or side (1.0 at
 *  Mars's 9.5 m/s ground dodge was the edge of clean landings; 0.6-0.8 overturned at every hop up to 7 m/s). */
const BOOST_CLEAR_SCALE = 0.6;
const RECOIL_KICK_MIN_DEGS = 8;  // spring pitch-rate kick, light gun
const RECOIL_KICK_MAX_DEGS = 15; // spring pitch-rate kick, heavy gun
/** The share of the recoil kick an airborne hull takes as rotation (fireRecoil). */
const AIR_RECOIL_TURN_SCALE = 0.1;
const OUTER_TRACK_ARM_M = 1.5;   // trackScroll differential arm: v ± yawRate × 1.5
const GUN_YELLOW_BLOOM_FLOOR = 2;    // gun module yellow: no aim shrink below f = 2
const GUNNER_DEAD_AIMTIME_MULT = 1.5;
const DRIVER_DEAD_MULT = 0.7;    // accel & traverse when the driver is dead
const ENGINE_YELLOW_POWER_MULT = 0.5;

const DEG2RAD = Math.PI / 180;
// Swedish siege-TD hydropneumatic aiming is a target offset for the existing
// hull attitude/support solver, not a second visual transform: armor, muzzle,
// tracks, terrain contact, and remote snapshots all retain one canonical pose.
// Each vehicle owns its physical envelope in spec.hydropneumaticAim so new
// hydraulic hulls do not require another simulation ID allow-list.
const SUSPENSION_AIM_DEFAULT_NOSE_DOWN_DEG = 6;
const SUSPENSION_AIM_DEFAULT_NOSE_UP_DEG = 8;
const SUSPENSION_AIM_DEFAULT_RATE_DEG_S = 5;
const RAD2DEG = 180 / Math.PI;

// Casemate TDs (movement doc §7 + the §1 class-table note): the gun yaw is
// limited to ±arc instead of a full turret — when the aim point exceeds the
// arc, hull traverse toward the target auto-engages (WoT does exactly this in
// sniper mode). `spec.gunArcDeg` overrides per vehicle; any spec whose armor
// carries `turretless: true` (every fixed-mount vehicle in the roster: the
// Strv 103 family and jpz_e100) defaults to ±CASEMATE_ARC_DEG
// per the doc's ±10–15° band. Turreted tanks (arc = Infinity) are untouched.
const CASEMATE_ARC_DEG = 11;
// Excess-over-arc that commands a FULL-RATE hull traverse; below it the
// synthesized steer is proportional (a P-controller on the excess), so the
// hull eases onto the target and the residual decays exponentially
// (tau = ramp / traverse-rate ≈ 0.2 s) instead of parking a fixed error —
// the settled gun lands ON the aim point, not a deadband short of it.
const AUTO_TRAVERSE_RAMP_RAD = 8 * DEG2RAD;
// round 32 (owner 2026-09-21: "playing turretless tanks is so janky and glitchy"): the hull traverse used to
// let go the instant the sight re-entered the arc, parking the sight ON the arc edge where the yaw pin
// (|request| > arc) re-armed on every hull/mouse wobble, and it measured the sight from the hull centre while
// the gun lay measures from the gun origin — so the two disagreed by the parallax and the reticle sat red with
// the gun on target. Now ONE gun-origin request drives both; an engaged traverse carries the sight this far
// INSIDE the arc before it releases (the fine-lay joint owns the last degrees). Arcs narrower than the band
// park at half their arc.
const CASEMATE_TRAVERSE_SETTLE_RAD = 3 * DEG2RAD;
// The engaged traverse eases toward a point this far PAST the release line, so the sight crosses it at a
// finite rate and the latch actually lets go (a P-controller aimed exactly at the line only ever approaches it).
const CASEMATE_TRAVERSE_CROSS_RAD = 0.5 * DEG2RAD;
// Hydraulic fixed guns have no fine-lay joint: the hull IS the traverse and closes on the sight exponentially.
// Their traverse counts as engaged past the authored gunArcDeg (the Swedish specs carry 3–4°) and released at
// half of it — instead of the old 0.006° test that held the Strv 103 reticle red in 99% of frames.
const HYDRAULIC_REACH_DEFAULT_DEG = 3;
// A sight in the rear cone keeps the traverse direction it started with (the shortest way flips sign across
// 180°, which dithered the hull left/right on a target dead astern).
const REAR_LATCH_RAD = 165 * DEG2RAD;

/** Sword Tanks' lay (sim/swordBlades.ts SwordRules): the blade's traverse and elevation rates and its elevation stops. */
export interface SwordLay {
  readonly traverseDegS: number;
  /** The traverse while a move commits the aim (sword-combos-283: a move lands where it was aimed when pressed). */
  readonly commitDegS: number;
  readonly pitchDegS: number;
  readonly pitchMinDeg: number;
  readonly pitchMaxDeg: number;
}

/** True when the rendered barrel is rigidly attached to a hydraulic hull. */
function hasFixedHydraulicGun(spec: MovementSpec): boolean {
  return !!(spec.hydropneumaticAim && spec.armor && spec.armor.turretless);
}

/** Gun-yaw half-arc in radians for a spec (Infinity = full turret). */
function gunArcRadFor(spec: MovementSpec): number {
  // Swedish siege vehicles have no invisible fine-lay joint: the hull must
  // rotate all the way onto the sight line because the rendered gun is fixed.
  if (hasFixedHydraulicGun(spec)) return 0;
  if (typeof spec.gunArcDeg === 'number') return spec.gunArcDeg * DEG2RAD;
  if (spec.armor && spec.armor.turretless) return CASEMATE_ARC_DEG * DEG2RAD;
  return Infinity;
}

/** Yaw window (rad) inside which a hydraulic fixed gun counts as on the sight line. */
function hydraulicReachRad(spec: MovementSpec): number {
  return (typeof spec.gunArcDeg === 'number' ? spec.gunArcDeg : HYDRAULIC_REACH_DEFAULT_DEG) * DEG2RAD;
}

// Module-scope scratch (no per-frame allocation, ARCHITECTURE §1.3).
const _push = new Vector3();
const _aimLocal = new Vector3();
const _gunOriginWorld = new Vector3();
const _turretPivotLocal = new Vector3();
const _turretForwardWorld = new Vector3();
const _worldUp = new Vector3(0, 1, 0);
const _hullEuler = new Euler(0, 0, 0, 'YXZ');
const _hullQuat = new Quaternion();
const _gunLaySolution: GunLaySolution = {
  horizontalDistance: 0,
  worldPitch: 0,
  turretYaw: 0,
  gunPitch: 0,
};
const _supportSamples: SupportSamples = {
  halfLength: 0,
  centerZ: 0,
  lineCount: 0,
  step: 0,
  cosYaw: 1,
  sinYaw: 0,
  cosNegPitch: 1,
  sinNegPitch: 0,
  cosRoll: 1,
  sinRoll: 0,
  sinPitch: 0,
  cosPitch: 1,
  fitSinPitch: 0,
  fitCosPitch: 1,
  fitSinRoll: 0,
  fitCosRoll: 1,
  worldX: 0,
  worldZ: 0,
  worldY: 0,
  zHalf: 0,
  sumHeightZ: 0,
  sumZZ: 0,
  sumLeft: 0,
  sumRight: 0,
  sideCount: 0,
  outerMax: -Infinity,
  outerX: 0,
  outerZ: 0,
  settleDeficitSum: 0,
  deficitCount: 0,
  deepestZ: 0,
  settleOuterMax: -Infinity,
  frontMax: -Infinity,
  frontZ: 0,
  rearMax: -Infinity,
  rearZ: 0,
  fanMax: -Infinity,
  bellyMax: -Infinity,
  panY: null,
  fitCount: 0,
  bodyTop: -Infinity,
  bodyBand: 0,
  bodyEnds: 0,
  bedCount: 0,
  wrapMax: -Infinity,
  fanTouchLeftX: Infinity,
  fanTouchRightX: Infinity,
  innerCount: 0,
  bellyTouchMinX: Infinity,
  bellyTouchMaxX: -Infinity,
  bottomLift: 0,
};
// Physics lane (2026-10-03): the outer-line samples of one support solve (hull-local centred z, x, ground height and
// rendered deficit), kept so the attitude fit can use only the samples that actually carry load.
const _fitZ = new Float64Array(2 * SUPPORT_MAX_N + FIT_BODY_MAX);
const _fitX = new Float64Array(2 * SUPPORT_MAX_N + FIT_BODY_MAX);
const _fitH = new Float64Array(2 * SUPPORT_MAX_N + FIT_BODY_MAX);
const _fitD = new Float64Array(2 * SUPPORT_MAX_N + FIT_BODY_MAX);
// Physics lane round 3: the track-contact stations of one support solve (hull-local x, z and deficit) and their
// residuals over the stations' own plane (trackSpringSeat).
const BED_MAX = 4 * SUPPORT_MAX_N + 8;
const _bedD = new Float64Array(BED_MAX);
const _bedX = new Float64Array(BED_MAX);
const _bedZ = new Float64Array(BED_MAX);
const _bedR = new Float64Array(BED_MAX);
// (physics stream F6, 2026-10-14) the wheel-run fan and belly samples of one support solve (hull-local x, centred z and
// ground height): the ground between the outer lines, which says whether the plane through those lines is one face
const INNER_MAX = 8 * SUPPORT_MAX_N;
const _innerX = new Float64Array(INNER_MAX);
const _innerZ = new Float64Array(INNER_MAX);
const _innerH = new Float64Array(INNER_MAX);
/** The field's own outer-line and fan sampler for the tank being stepped (updateTank), or null. */
let _supportLines: MovementHeightField['sampleSupportLines'] | null = null;
const _supportLineJob: SupportLineJob = {
  samples: null as unknown as SupportSamples, endRise: null, halfWidth: 0, gearBottomY: 0, rigidGear: false, refY: 0, rootX: 0,
  rootZ: 0, lineY: 0, risePerM: 0, trackSinRoll: 0, forwardX: 0, forwardZ: 1, fitZ: _fitZ, fitX: _fitX, fitH: _fitH, fitD: _fitD,
  bedX: _bedX, bedZ: _bedZ, bedD: _bedD, innerX: _innerX, innerZ: _innerZ, innerH: _innerH,
};
const _driveStep: DriveStep = {
  grounded: true,
  throttle: 0,
  steer: 0,
  braking: false,
  ground: 'medium',
  resistance: 1,
  hardResistance: 1,
  forwardX: 0,
  forwardZ: 1,
  rightX: 1,
  rightZ: 0,
  terrainPitch: 0,
  topSpeed: 0,
  reverseSpeed: 0,
  speedMultiplier: 1,
  gravityScale: 1,
  restitution: STANDARD_PHYSICS.restitution,
  bounceMin: STANDARD_PHYSICS.bounceMinMps,
  bounceMaxHeight: Infinity,
  airAngularDrag: AIR_ANGULAR_DRAG_S,
  airAngularSpeedMax: Infinity,
  launchCeiling: 0,
  gripLost: false,
  traverseMax: 0,
  gunArc: Infinity,
  acceleration: 0,
  baseRate: 0,
  brakeCap: 0,
  brakeRate: 0,
  speedLimit: 0,
  targetSpeed: 0,
  rate: 0,
  spoolTarget: 0,
};

// ---------------------------------------------------------------------------
// Small math helpers
// ---------------------------------------------------------------------------
function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : (x > hi ? hi : x);
}

/** Wrap an angle to (-π, π]. */
function wrapAngle(a: number): number {
  a = a % (2 * Math.PI);
  if (a > Math.PI) a -= 2 * Math.PI;
  else if (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}

/** Move `cur` toward `target` by at most `maxDelta` (no overshoot). */
function approach(cur: number, target: number, maxDelta: number): number {
  const d = target - cur;
  if (d > maxDelta) return cur + maxDelta;
  if (d < -maxDelta) return cur - maxDelta;
  return target;
}

/** Move angle `cur` toward angle `target` along the shortest arc by ≤ `maxDelta`. */
function chaseAngle(cur: number, target: number, maxDelta: number): number {
  const d = wrapAngle(target - cur);
  if (d > maxDelta) return wrapAngle(cur + maxDelta);
  if (d < -maxDelta) return wrapAngle(cur - maxDelta);
  return wrapAngle(target);
}

/** Capability-derived climb penalty / downhill bonus for v_target. */
function slopeSpeedFactor(
  spec: MovementSpec,
  groundType: string,
  pitchAlongRad: number,
  powerMult: number,
  accelMult: number,
): number {
  const pitchDeg = pitchAlongRad * RAD2DEG;
  if (pitchDeg > 0) {
    return uphillDriveMargin(
      spec, groundType, pitchAlongRad, powerMult, accelMult,
    );
  }
  return 1 + Math.min(-pitchDeg / 45, DOWNHILL_BONUS_CAP);
}

function applyModuleDebuffs(
  modules: Record<string, MovementModuleState | undefined> | undefined,
  out: MovementDebuffs,
): void {
  if (!modules) return;
  const engine = modules.engine;
  if (engine?.state === 'red') out.immobile = true;
  else if (engine?.state === 'yellow') out.powerMult = ENGINE_YELLOW_POWER_MULT;

  const transmission = modules.transmission;
  if (transmission?.state === 'red') {
    out.powerMult *= 0.3;
    out.accelMult *= 0.45;
    out.traverseMult *= 0.45;
  } else if (transmission?.state === 'yellow') {
    out.powerMult *= 0.72;
    out.accelMult *= 0.75;
    out.traverseMult *= 0.75;
  }

  if (modules.trackL?.state === 'red' || modules.trackR?.state === 'red') {
    out.immobile = true;
  }
  const ring = modules.turretRing || modules.gunMount;
  if (ring?.state === 'red') out.turretMult = 0.2;
  else if (ring?.state === 'yellow') out.turretMult = 0.5;
  out.gunYellow = modules.gun?.state === 'yellow' || modules.gunMount?.state === 'yellow';
}

function applyCrewDebuffs(
  crew: Record<string, boolean | undefined> | undefined,
  out: MovementDebuffs,
): void {
  if (!crew) return;
  if (crew.driver === false) {
    out.accelMult = DRIVER_DEAD_MULT;
    out.traverseMult = DRIVER_DEAD_MULT;
  }
  if (crew.gunner === false) out.aimTimeMult = GUNNER_DEAD_AIMTIME_MULT;
}

function applyEquipmentDebuffs(
  equipment: MovementCombatState['equipMults'],
  out: MovementDebuffs,
): void {
  if (!equipment) return;
  if (typeof equipment.traverse === 'number') out.traverseMult *= equipment.traverse;
  if (typeof equipment.turret === 'number') out.turretMult *= equipment.turret;
  if (typeof equipment.aimTime === 'number') out.aimTimeMult *= equipment.aimTime;
  if (typeof equipment.bloom === 'number') out.bloomMult = equipment.bloom;
  if (typeof equipment.power === 'number') out.powerMult *= equipment.power;
}

/**
 * Extract movement-relevant debuffs from a CombatState per the locked table in
 * ARCHITECTURE §2.4. `combat == null` ⇒ fully healthy.
 */
function readDebuffs(
  combat: MovementCombatState | null | undefined,
  out: MovementDebuffs,
): MovementDebuffs {
  out.immobile = combat?.destroyed === true;
  out.wreck = out.immobile;
  out.powerMult = 1;
  out.accelMult = 1;
  out.traverseMult = 1;
  out.turretMult = 1;
  out.aimTimeMult = 1;
  out.gunYellow = false;
  out.bloomMult = 1;
  if (!combat) return out;
  applyModuleDebuffs(combat.modules, out);
  applyCrewDebuffs(combat.crew, out);
  // Equipment multipliers stack with damage and crew effects.
  applyEquipmentDebuffs(combat.equipMults, out);
  return out;
}

/** Hull-local height of the gun trunnion above ground contact (for aim angles). */
function gunPivotHeight(spec: MovementSpec): number {
  const a = spec.armor;
  if (a && a.turretPivot && a.gunPivot) return a.turretPivot[1] + a.gunPivot[1];
  return spec.dims.heightM * 0.85;
}

const _endGuards = new WeakMap<object, readonly number[] | null>();

/** The lowest closed-shell point of each hull end in three lateral bins (hull-local xyz triples), cached per spec. */
function hullEndGuards(spec: MovementSpec): readonly number[] | null {
  const cached = _endGuards.get(spec);
  if (cached !== undefined) return cached;
  const hull = spec.armor?.bodyContactPoints?.hull;
  let guards: number[] | null = null;
  if (Array.isArray(hull) && hull.length >= 3) {
    let minY = Infinity, maxY = -Infinity;
    for (let i = 1; i < hull.length; i += 3) { minY = Math.min(minY, hull[i]); maxY = Math.max(maxY, hull[i]); }
    const midY = 0.5 * (minY + maxY);
    // the ends: past the published tracks' flat run (END_GUARD_LEANS), else past END_GUARD_SPAN_FRAC of the length
    const contact = publishedTrackContact(spec);
    const reach = END_GUARD_SPAN_FRAC * spec.dims.hullLengthM;
    const front = contact ? contact.zCenterM + contact.halfLenM : reach;
    const rear = contact ? contact.zCenterM - contact.halfLenM : -reach;
    // six bins: end (rear, front) × side (left, centre, right); at each lean keep each bin's point below mid-height
    // that a hull pitched that far toward that end touches first (the lowest, favouring the furthest out)
    const picked: number[] = [];
    const best = new Array<number>(6);
    const bestScore = new Array<number>(6);
    for (const lean of contact ? END_GUARD_LEANS : END_GUARD_LEAN_ONLY) {
      best.fill(-1);
      bestScore.fill(Infinity);
      for (let i = 0; i + 2 < hull.length; i += 3) {
        const x = hull[i], y = hull[i + 1], z = hull[i + 2];
        if ((z <= front && z >= rear) || y >= midY || y < END_GUARD_MIN_Y_M) continue;
        const bin = (z > 0 ? 3 : 0) + (x < -END_GUARD_SIDE_X_M ? 0 : x > END_GUARD_SIDE_X_M ? 2 : 1);
        const score = y - lean * Math.abs(z);
        if (score < bestScore[bin]) { bestScore[bin] = score; best[bin] = i; }
      }
      for (const index of best) if (index >= 0 && !picked.includes(index)) picked.push(index);
    }
    if (picked.length) guards = picked.flatMap((index) => [hull[index], hull[index + 1], hull[index + 2]]);
  }
  const frozen = guards ? Object.freeze(guards) : null;
  _endGuards.set(spec, frozen);
  return frozen;
}

/**
 * The end guards' support (pointCloudSupportY over hullEndGuards at the support samples' attitude), noting the guard
 * that binds in _guardHit: the hull's own nose or tail the support rests on when that floor is the highest
 * (writeSupportCache's guard station).
 */
function endGuardSupportY(guards: readonly number[] | null, hAt: HeightSampler, samples: SupportSamples): number {
  _guardHit.deficit = -Infinity;
  _guardHit.edge = false;
  _bodyCount = 0;
  if (!guards) return -Infinity;
  for (let i = 0; i + 2 < guards.length; i += 3) bodyContactSupport(guards[i], guards[i + 1], guards[i + 2], hAt, null, samples);
  return _guardHit.deficit;
}

/**
 * One body contact (hull-local x, y, z) against the ground at the samples' attitude: the root height at which it touches
 * (its deficit), the binding one noted in _guardHit, and recorded for the contact-aware fit when the hull rests on it
 * above its tracks (appendBodyContact). With `terrainAt`, only a structure's top counts (the box corners).
 */
function bodyContactSupport(
  localX: number,
  localY: number,
  localZ: number,
  hAt: HeightSampler,
  terrainAt: HeightSampler | null,
  samples: SupportSamples,
): number {
  const rolledX = localX * samples.cosRoll - localY * samples.sinRoll;
  const rolledY = localX * samples.sinRoll + localY * samples.cosRoll;
  const pitchedZ = rolledY * samples.sinNegPitch + localZ * samples.cosNegPitch;
  const worldX = samples.worldX + rolledX * samples.cosYaw + pitchedZ * samples.sinYaw;
  const worldZ = samples.worldZ - rolledX * samples.sinYaw + pitchedZ * samples.cosYaw;
  const ground = hAt(worldX, worldZ);
  if (terrainAt && !(ground > terrainAt(worldX, worldZ) + BOX_TOP_MIN_M)) return -Infinity;
  // A contact against a face is no floor (round 8): ground rising to it from BODY_FACE_BACK_M back toward the root
  // steeper than WALL_GRADE_FULL is the face's, which meets the hull horizontally (pushOffTerrainWalls), not a floor that
  // lifts it up the face (a UDES 03 nosing into a box trench's far wall below its top was lifted onto it, 0.25 m in)
  // (only a point deep in the ground there: one resting on the top by the face's edge, a tail on the bank the hull came
  // down from, rests on it)
  const towardX = samples.worldX - worldX, towardZ = samples.worldZ - worldZ;
  const reach = Math.sqrt(towardX * towardX + towardZ * towardZ);
  const pointY = samples.worldY + rolledY * samples.cosNegPitch - localZ * samples.sinNegPitch;
  // (physics stream F6, 2026-10-14) all the way back to the root: a hull that tipped off a roof's edge with its tail in
  // the building's footprint, 4 m under the roof, read the roof under its tail as a floor (the face is more than
  // BODY_FACE_BACK_M back from a point that deep in), and was lifted up the wall at 9 m/s onto the roof it fell from
  if (reach > BODY_FACE_BACK_M && ground - pointY > FACE_DEPTH_M) {
    for (let back = BODY_FACE_BACK_M; back < reach; back += BODY_FACE_BACK_M) {
      const there = hAt(worldX + towardX / reach * back, worldZ + towardZ / reach * back);
      if (ground - there > WALL_GRADE_FULL * back) return -Infinity;
    }
  }
  const deficit = ground - (rolledY * samples.cosNegPitch - localZ * samples.sinNegPitch);
  if (deficit > _guardHit.deficit) {
    _guardHit.deficit = deficit;
    _guardHit.edge = _readingEdgeStation;
    _guardHit.localX = localX;
    _guardHit.localY = localY;
    _guardHit.localZ = localZ;
    _guardHit.worldX = worldX;
    _guardHit.worldZ = worldZ;
  }
  if (deficit > samples.outerMax) {
    appendBodyContact(samples, localX, localZ, deficit);
    samples.bodyEnds |= localZ >= samples.centerZ ? 1 : 2;
  } else if (samples.bodyBand > 0 && _bandCount < FIT_BODY_MAX) {
    // under the tracks' support, within the band of a hull that rested on a body contact at that end: one only if none at
    // that end is over it (keepBodyRest)
    _bandX[_bandCount] = localX;
    _bandZ[_bandCount] = localZ;
    _bandD[_bandCount] = deficit;
    _bandCount++;
  }
  if (_bodyCount < FIT_BODY_MAX) {
    _bodyZ[_bodyCount] = localZ;
    _bodyD[_bodyCount] = deficit;
    _bodyCount++;
  }
  return deficit;
}

/**
 * A body contact the hull rests on above its tracks joins the contact-aware fit (round 8; the coordinator's ruling of
 * 2026-10-04: "tip off a roof edge"): the plane the hull's attitude takes and the gravity tip about its contacts read it
 * as a station of the track line would be, its ground the height the track line would have there with it touching.
 * A hull resting on its nose on a roof's edge, its tracks past the edge, hung there level (the fit had no loaded
 * sample, so the attitude stood) until the standing rule pushed it off the roof 0.15-0.9 m in a step.
 */
function appendBodyContact(samples: SupportSamples, localX: number, localZ: number, deficit: number): void {
  if (samples.fitCount >= _fitZ.length) return;
  const record = samples.fitCount++;
  _fitZ[record] = localZ - samples.centerZ;
  _fitX[record] = localX;
  _fitH[record] = deficit + localX * samples.sinRoll * samples.cosPitch + samples.bottomLift + localZ * samples.sinPitch;
  _fitD[record] = deficit;
  if (deficit > samples.bodyTop) samples.bodyTop = deficit;
}

/**
 * Hysteresis on a hull's rest on a body contact (physics, 268): a body contact joins the fit over the tracks' support
 * (appendBodyContact), and at an end of the hull (its front or rear half) that rested on one last step and has none over
 * the tracks this step, those within BODY_REST_BAND_M under it still do. A T-90AM leaning on a roof's eave by its nose,
 * 0.01-0.15 m either side of its front track station, read the nose every other step: without it the samples were the
 * street's, the ground one plane, and the target pitch flipped 48 to -2.6 degrees step by step until the hull slapped flat
 * at 18 rad/s; one resting on a 40-degree shed flipped its plane 1.6 mrad. Only at an end with none over the tracks: a hull
 * landing tail-first on one guard took the next one in the band as well, tipped about it as about an edge and slid off a
 * 45-degree roof it holds on. Returns the ends the hull now rests on a body contact at.
 */
function keepBodyRest(samples: SupportSamples, rested: number): number {
  let ends = samples.bodyEnds;
  const keep = rested & ~ends;
  if (!keep || !(samples.bodyBand > 0)) return ends;
  const floor = samples.outerMax - samples.bodyBand;
  for (let index = 0; index < _bandCount; index++) {
    const end = _bandZ[index] >= samples.centerZ ? 1 : 2;
    if (!(keep & end) || !(_bandD[index] > floor)) continue;
    appendBodyContact(samples, _bandX[index], _bandZ[index], _bandD[index]);
    ends |= end;
  }
  return ends;
}

/**
 * The hull's box underside on a structure it stands on (round 8): the standing rule (world/collision.ts) reads a hull's
 * underside over a roof as its contact box, and the tracks the drawn model has end 0.9-1.5 m short of the box's ends.
 * The box's four bottom corners, BOX_CORNER_LIFT_M over the track line (clear of the flat-ground seat, as the end guards
 * are), are rigid contacts where a structure's top is under them, so a hull half over a roof's edge keeps its underside
 * on the roof by its box and tips off it, rather than resting on its nose 0.6 m above its track line, 0.55 m into the
 * roof by the standing rule's reading, until the rule pushed it out.
 */
function structureBoxSupportY(
  spec: MovementSpec,
  contact: MovementContactGeometry | null | undefined,
  hAt: HeightSampler,
  terrainAt: HeightSampler,
  supportAt: HeightSampler,
  samples: SupportSamples,
): number {
  // (the ground the hull can reach, hAt, as every sample reads it: a roof the root has left behind is a wall, not a
  // floor, so a hull off a roof's edge falls; a terrain-only field has no structure to stand on)
  if (!contact || terrainAt === supportAt) return -Infinity;
  // (physics stream F4, 2026-10-13) a hull whose root stands on a roof's deck rests on its tracks there, the roof read as
  // terrain is (structureSupport.ts StandingDecks): the box is for a hull whose tracks have left the roof. Set down on a
  // 40-degree roof, its box corner struck the roof behind it before its tracks settled, the strike tipped it, a tipping
  // hull holds nothing but sliding friction, and it slid off a roof it holds as terrain (the friction angle is 42 degrees).
  if (_standsOnDeck) return -Infinity;
  const rect = tankContactRect(spec);
  const y = (contact.bottomYM || 0) + BOX_CORNER_LIFT_M;
  let supportY = -Infinity;
  for (let corner = 0; corner < 4; corner++) {
    const x = rect.centerX + (corner & 1 ? rect.halfWidth : -rect.halfWidth);
    const z = rect.centerZ + (corner & 2 ? rect.halfLength : -rect.halfLength);
    const deficit = bodyContactSupport(x, y, z, hAt, terrainAt, samples);
    if (deficit > supportY) supportY = deficit;
  }
  // (physics stream F8, 2026-10-14) and where a top's outline crosses under the box (structureSupport.ts
  // topEdgeStationsIn): the roof's edge the hull tips over is a contact of its underside, not only its four corners and
  // its track stations a metre and more behind the edge
  if (_edgeField?.topEdgeStations && samples.cosRoll > EDGE_STATION_COS && samples.cosNegPitch > EDGE_STATION_COS) {
    const rolledY = y * samples.cosRoll; // (the corners' rolled height before their lateral share, below)
    for (let corner = 0; corner < 4; corner++) {
      // round the box: rear-left, rear-right, front-right, front-left
      const x = rect.centerX + (corner === 1 || corner === 2 ? rect.halfWidth : -rect.halfWidth);
      const z = rect.centerZ + (corner >= 2 ? rect.halfLength : -rect.halfLength);
      const rx = x * samples.cosRoll - y * samples.sinRoll;
      const ry = x * samples.sinRoll + rolledY;
      const pz = ry * samples.sinNegPitch + z * samples.cosNegPitch;
      _boxQuad[2 * corner] = samples.worldX + rx * samples.cosYaw + pz * samples.sinYaw;
      _boxQuad[2 * corner + 1] = samples.worldZ - rx * samples.sinYaw + pz * samples.cosYaw;
    }
    const count = _edgeField.topEdgeStations(_boxQuad, _edgeStations, EDGE_STATIONS_MAX);
    _readingEdgeStation = true;
    for (let i = 0; i < count; i++) {
      // the station's hull-local place on the box's underside (bodyContactSupport's transform, inverted at height y)
      const dx = _edgeStations[2 * i] - samples.worldX, dz = _edgeStations[2 * i + 1] - samples.worldZ;
      const rx = dx * samples.cosYaw - dz * samples.sinYaw;
      const pz = dx * samples.sinYaw + dz * samples.cosYaw;
      const x = (rx + y * samples.sinRoll) / samples.cosRoll;
      const z = (pz - (x * samples.sinRoll + y * samples.cosRoll) * samples.sinNegPitch) / samples.cosNegPitch;
      const deficit = bodyContactSupport(x, y, z, hAt, terrainAt, samples);
      if (deficit > supportY) supportY = deficit;
    }
    _readingEdgeStation = false;
  }
  return supportY;
}
/** The box's top-edge stations are read while the hull is within 60 degrees of level about each axis. */
const EDGE_STATION_COS = 0.5;

/**
 * Sample one frame-local closed-shell point cloud against terrain after the
 * exact rendered hull YXZ transform. Turret-local clouds pass their pivot and
 * yaw; hull-local clouds use the defaults. Arrays are flat xyz triples so the
 * rollover-only fixed-step path performs no allocation.
 */
function pointCloudSupportY(
  points: readonly number[] | null | undefined,
  hAt: HeightSampler,
  px: number,
  pz: number,
  hullCosYaw: number,
  hullSinYaw: number,
  hullCosPitch: number,
  hullSinPitch: number,
  hullCosRoll: number,
  hullSinRoll: number,
  frameCosYaw = 1,
  frameSinYaw = 0,
  pivotX = 0,
  pivotY = 0,
  pivotZ = 0,
): number {
  if (!Array.isArray(points) || points.length < 3) return -Infinity;
  let supportY = -Infinity;
  for (let i = 0; i + 2 < points.length; i += 3) {
    const localX = pivotX + points[i] * frameCosYaw + points[i + 2] * frameSinYaw;
    const localY = pivotY + points[i + 1];
    const localZ = pivotZ - points[i] * frameSinYaw + points[i + 2] * frameCosYaw;
    const rolledX = localX * hullCosRoll - localY * hullSinRoll;
    const rolledY = localX * hullSinRoll + localY * hullCosRoll;
    const pitchedZ = rolledY * hullSinPitch + localZ * hullCosPitch;
    const worldX = px + rolledX * hullCosYaw + pitchedZ * hullSinYaw;
    const worldZ = pz - rolledX * hullSinYaw + pitchedZ * hullCosYaw;
    const worldYOffset = rolledY * hullCosPitch - localZ * hullSinPitch;
    const deficit = hAt(worldX, worldZ) - worldYOffset;
    if (deficit > supportY) supportY = deficit;
  }
  return supportY;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Build a fresh TankState (ARCHITECTURE §2.4) for a tank at rest.
 *
 * @param {object} spec - TankSpec (specs.ts schema, ARCHITECTURE §2.2).
 * @param {Vector3} pos - World spawn position (copied; y snaps to terrain on first update).
 * @param {number} yaw - Hull yaw in radians (0 faces world +Z).
 * @returns {object} TankState owned by this module.
 */
export function createTankState(spec: MovementSpec, pos: Vector3, yaw: number): TankState {
  if (!spec || !spec.dims || !spec.gun || !spec.terrainResistance) {
    throw new Error('movement.createTankState: malformed TankSpec');
  }
  const aim = new Vector3(
    pos.x + detMath.sin(yaw) * 250,
    pos.y + gunPivotHeight(spec),
    pos.z + detMath.cos(yaw) * 250,
  );
  return {
    pos: pos.clone(),
    yaw: wrapAngle(yaw),
    speed: 0,
    verticalSpeed: 0,
    grounded: true,
    landingImpactMps: 0,
    fallImpactMps: 0,
    slopeBlocked: false,
    yawRate: 0,
    visualPitch: 0,
    visualRoll: 0,
    overturned: false,
    rolloverCountdownS: 0,
    turretYaw: 0,
    gunPitch: 0,
    turretYawRate: 0,
    aimPoint: aim,
    bloomF: 1,
    trackScroll: { l: 0, r: 0 },
    atGunLimit: false,
    gunLimitSpec: false, // GUN LIMIT label flag (see GUN_LIMIT_LABEL_DIST_M)
    suspensionAim: false,
    suspensionAimPitch: 0,
    // r2 blocked-drive impact telemetry: closing speed (m/s) the collision
    // pushback absorbed this tick (0 = no blocked contact). state.ts reads it
    // right after updateTank to emit ONE 'tank:impact' bus event per hit.
    impactMps: 0,
    impactSource: IMPACT_SOURCE_NONE,
    impactNx: 0,
    impactNz: 0,
    _spring: {
      pitch: 0, roll: 0, pitchV: 0, rollV: 0, // attitude spring state
      recoilVX: 0, recoilVZ: 0,               // decaying hull translation impulse
    },
    _prevSpeed: 0,
    _spool: 0,                     // engine torque spool 0..1 (SPOOL_S ramp)
    _terr: { pitch: 0, roll: 0, fitPitch: 0, tipPitch: 0, tipRoll: 0 },  // last terrain plane fit (spring target source)
    _fanYield: 0,                  // slew-limited wheel-line yield (support solve)
    _perch: 0,                     // 0..1 single-end perch factor (spring boost)
    _gunLimitHoldS: 0,             // continuous-pin dwell for the GUN LIMIT label
    _autoTraverse: 0,              // ±1 while a fixed-mount hull traverse is engaged toward the sight (round 32)
    _swayEst: 0,                   // predicted visual turn-lean sway (rad)
    _susp: { p: 0, r: 0, pv: 0, rv: 0, d: 0, dv: 0, c: 0, cv: 0 }, // mirror of the visual susp rock layer
    _hold: { p: 0, r: 0, pv: 0, rv: 0 }, // the posture held over the tracks on a grade (part of the attitude)
    _holdSeat: { p: 0, r: 0, pv: 0, rv: 0 }, // that posture seated with the tracks off a whole-track seat
    _ride: { // sprung vertical chassis motion + deterministic airborne phase
      y: pos.y, v: 0, supportY: NaN, groundV: 0, grounded: true, airTime: 0, bounces: 0, rebound: 0, stroke: 0,
      solverLift: 0,
    },
    _body: { // rigid attitude/contact state; dormant during ordinary driving
      tumbling: false, landingBlendS: 0, dynamicSupport: false, autoRighting: false, restSupportY: NaN, bodyRest: 0,
    },
    _rollover: { elapsedS: 0, expired: false },
    _boostNozzle: 0,
    _boostBurnS: 0,
    _boostsUsed: 0,
    _thrust: createHullThrustState(),
    _groundType: 'medium',
    _debuff: { // reused hot-loop output; readDebuffs allocates nothing per tick
      immobile: false,
      wreck: false,
      powerMult: 1,
      accelMult: 1,
      traverseMult: 1,
      turretMult: 1,
      aimTimeMult: 1,
      gunYellow: false,
      bloomMult: 1,
    },
    _sup: {                        // static-pose support cache (skip resampling)
      x: NaN, z: NaN, yaw: 0, pitch: 0, roll: 0,
      y: pos.y, top: pos.y, floorY: pos.y, rigid: false, cg: null,
    },
  };
}

/**
 * Re-seed vertical contact after an integration-owned teleport or authored
 * pose change. This keeps tools and respawn code from leaving the ballistic
 * phase at the pre-teleport position.
 */
export function resetTankVerticalState(
  state: TankState | null | undefined,
  y: number = state?.pos?.y ?? Number.NaN,
  verticalSpeed = 0,
  grounded = true,
): void {
  if (!state || !state.pos || !Number.isFinite(y)) {
    throw new TypeError('movement.resetTankVerticalState: valid state and y are required');
  }
  state.pos.y = y;
  state.verticalSpeed = Number.isFinite(verticalSpeed) ? verticalSpeed : 0;
  setHullGrounded(state, grounded !== false);
  state.landingImpactMps = 0;
  state.fallImpactMps = 0;
  const ride = state._ride;
  ride.y = y;
  ride.v = state.verticalSpeed;
  ride.supportY = NaN;
  ride.groundV = 0;
  ride.airTime = 0;
  ride.bounces = 0;
  ride.rebound = 0;
  ride.stroke = 0;
  ride.solverLift = 0;
  state._sup.x = NaN;
  state._body.landingBlendS = 0;
  state._body.dynamicSupport = false;
  state._body.restSupportY = NaN;
  state._body.bodyRest = 0;
  // an upright hull on the ground is supported, its tumble and any righting with it (audit M8: the righting latch
  // outlived a reset that cleared only the tumble)
  if (grounded !== false) resetHullBodyMode(state);
  // a reset pose burns nothing (a respawn mid-boost, a teleport), and has all its boosts
  endBoost(state);
  state._boostsUsed = 0;
  clearThrust(state);
}

function initializeRideState(state: TankState, supportY: number): RideState {
  const ride = state._ride;
  state.landingImpactMps = 0;
  state.fallImpactMps = 0;
  if (!Number.isFinite(ride.solverLift)) ride.solverLift = 0;
  if (!Number.isFinite(ride.y)) ride.y = state.pos.y;
  if (!Number.isFinite(ride.v)) ride.v = 0;
  if (Number.isFinite(ride.supportY)) return ride;

  // Fresh spawns are authored on terrain. Authority reconciliation may seed
  // an airborne pose, whose Y, vertical speed, and phase must remain intact.
  if (state.grounded !== false) {
    ride.y = supportY;
    ride.v = 0;
    setHullGrounded(state, true);
  }
  ride.supportY = supportY;
  ride.groundV = 0;
  return ride;
}

function updateRideSupportVelocity(ride: RideState, supportY: number, dt: number): void {
  const rawGroundV = clamp(
    (supportY - ride.supportY) / dt,
    -RIDE_SUPPORT_V_FALL_CAP,
    RIDE_SUPPORT_V_CAP,
  );
  _supportRate = rawGroundV;
  const groundAlpha = 1 - detMath.exp(-dt / RIDE_GROUND_V_TAU);
  ride.groundV += (rawGroundV - ride.groundV) * groundAlpha;
  ride.supportY = supportY;
}

/**
 * Ballistic flight and the landing. The contact is SWEPT inside the step: the fraction of the step at which the
 * ride crossed the contact line gives the true closing speed (not the post-step value a 40 m/s fall would read
 * 0.67 m past the ground), and the remainder of the step is integrated after the contact — so a rebound is the
 * same at any step size, and a landing on the tracks spends the rest of its step on the springs (never past the
 * floor). Impact physics (2026-09-25): the closing speed rebounds by the ruleset's restitution; a rebound under
 * bounceMin settles and the loaded suspension takes over (the old contact killed every landing's vertical speed on
 * touch, so nothing ever bounced, not even at 0.17 g).
 */
function advanceAirborneRide(
  state: TankState,
  ride: RideState,
  dt: number,
  contactY: number,
  seatY: number,
  floorY: number,
  gravityScale: number,
  restitution: number,
  bounceMin: number,
  bounceMaxHeight: number,
): boolean {
  const gravity = GRAVITY * gravityScale;
  const yBefore = ride.y;
  const vBefore = ride.v;
  ride.v -= gravity * dt;
  ride.y += ride.v * dt;
  ride.airTime = (ride.airTime || 0) + dt;
  // A rising hull must not be grabbed back out of flight by a ramp below it — but it is never let through its hard
  // floor (full compression, the rigid shell) either. Physics lane (2026-10-03): the rising test used to skip the
  // contact entirely, so a hull turning nose-up while it still rose buried its tail in the ground below (a 1.2 m step
  // at the Moon: 1.5 m deep for 0.7 s) and was then lifted 2 m in a single tick when it stopped rising.
  const rising = ride.v > ride.groundV + RIDE_DETACH_REL_V_MPS;
  if (ride.y >= floorY && (ride.y > contactY || rising)) return false;
  // Crossing the drooped tracks' line from above is a swept landing on that line. A ride that is already at or below
  // the line (the line came up past it: the hull turned, or the ground rose under it) is in contact where it is: it is
  // lifted only as far as its floor, never up to the droop line (that seat used to pop a slow or turning hull up to
  // 26 cm in one tick).
  const crossed = !rising && yBefore > contactY;
  const span = yBefore - ride.y;
  const fraction = crossed && span > 1e-9 ? clamp((yBefore - contactY) / span, 0, 1) : 0;
  const vAtContact = vBefore - gravity * fraction * dt;
  const closing = Math.max(0, ride.groundV - vAtContact);
  state.landingImpactMps = closing;
  // the fall the hull made: its closing less, by energy, the height the solver gave it since it last rode its ground
  const ledger = ride.solverLift > 0 ? ride.solverLift : 0;
  state.fallImpactMps = ledger > 0 ? Math.sqrt(Math.max(0, closing * closing - 2 * gravity * ledger)) : closing;
  ride.solverLift = 0;
  let seat = crossed ? Math.max(contactY, floorY) : Math.max(Math.min(ride.y, contactY), floorY);
  // a floor that rose past a ride in flight lifts it at most a step's worth, as the loaded floor does
  if (!crossed && seat > ride.y) seat = Math.min(seat, ride.y + FLOOR_LIFT_MAX_M_PER_STEP);
  const rebound = Math.min(closing * restitution, Math.sqrt(2 * gravity * bounceMaxHeight));
  ride.airTime = 0;
  ride.rebound = 0;
  ride.stroke = 0;
  if (state._body.tumbling || detMath.cos(state.visualPitch) * detMath.cos(state.visualRoll) <= TUMBLE_ENTER_UP_Y) {
    // A hull coming down on its shell (tumbling, on its side, on its roof) has no springs under it: the armour rebounds
    // at once by the ruleset's restitution, or stops the closing at the contact.
    // (on its shell, past SHELL_UP_Y, the ground it lands on is still: the support's rate under a turning hull is its own
    // turn, which it is not handed as speed — constrainShellRide)
    const shell = detMath.cos(state.visualPitch) * detMath.cos(state.visualRoll) < SHELL_UP_Y;
    if (rebound > bounceMin) {
      const rest = (1 - fraction) * dt;
      const vOut = (shell ? 0 : ride.groundV) + rebound;
      ride.v = vOut - gravity * rest;
      ride.y = Math.max(seat, seat + vOut * rest - 0.5 * gravity * rest * rest);
      ride.bounces = (ride.bounces || 0) + 1;
      return false;
    }
    ride.y = seat;
    if (closing > LANDING_STOP_MPS && ride.v < (shell ? 0 : ride.groundV)) ride.v = shell ? 0 : ride.groundV;
    ride.bounces = 0;
    return true;
  }
  // A landing on the tracks is the suspension's (physics lane, 2026-10-03; gauntlet wave 2). The rebound used to reverse
  // the hull at the drooped-track line like a rigid ball, its wheels still hanging, and a landing that did not rebound
  // stopped dead at that line before the springs took any load. The ride now carries its closing into the springs at the
  // landing stroke's damping (the floor, full compression, stops what they cannot), and the rebound the ruleset's
  // restitution owes is paid when the springs have stopped the fall and extend again (constrainLoadedRide): the hull
  // dips onto its suspension and rises off it.
  ride.y = seat;
  // The rest of the step after the contact is the springs' (physics lane round 8, wave 42 item 1: "the hull loses a whole
  // step of fall at touchdown", 5 mm while falling at 5.9 m/s on a contact early in its step). It used to be dropped: the
  // ride stood on the contact line, the stroke a step late. It moves on the loaded law the stroke runs at, damped against
  // the ground's own rate under the travel (the bounded rules hold their ground still for the bounce, not for the
  // dampers: against still ground a hull grazing a falling flank was slowed off it and fell further). A remainder that
  // would pass the floor keeps the contact line, as before, so a fast hull cannot tunnel.
  if (crossed && seat === contactY) {
    const rest = (1 - fraction) * dt;
    const groundRate = clamp(state.speed * _airGrade, -RIDE_SUPPORT_V_FALL_CAP, RIDE_SUPPORT_V_CAP);
    const accel = RIDE_OMEGA * RIDE_OMEGA * (seatY - contactY) + 2 * LANDING_ZETA * RIDE_OMEGA * (groundRate - vAtContact);
    const vRest = vAtContact + Math.max(accel, -gravity) * rest;
    const yRest = contactY + vRest * rest;
    if (yRest >= floorY) {
      ride.y = yRest;
      ride.v = vRest;
    }
  }
  ride.rebound = rebound > bounceMin ? rebound : 0;
  ride.stroke = closing > LANDING_STROKE_MIN_MPS ? 1 : 0;
  if (ride.rebound === 0) ride.bounces = 0;
  return true;
}

const _strike = { v: 0, travel: 0, turn: 0, endV: 0 };
/**
 * The plastic impulse a struck end takes from the face under it, on the hull as a rigid body in its pitch plane (round 8,
 * item 3). The end sits `lever` ahead of the centre of mass and `overCom` above it (below: negative), xk2_black_panther the pitch radius
 * of gyration squared; the centre of mass travels at `speed` (along the hull, signed), the end rises at `endV` and the
 * hull turns nose-up at `pitchV`. The face rises `grade` per metre along the travel. Per unit mass an impulse J at the
 * end changes the centre of mass's velocity by J and the turn by (lever Jy - overCom Jz) / xk2_black_panther, so the end's own velocity
 * by K J, K = I + q q^T / xk2_black_panther with q = (-overCom, lever). The impulse stops the end on the face where the grip holds it
 * (|J along the face| <= STRIKE_FRICTION x J into it), else stops its closing and slides it along the face under the
 * grip's bound. Out: the centre of mass's vertical change and travel change, the turn, and the end's vertical change.
 */
function rigidStrikeImpulse(
  lever: number, overCom: number, xk2_black_panther: number, speed: number, endV: number, pitchV: number, grade: number,
): typeof _strike {
  _strike.v = 0; _strike.travel = 0; _strike.turn = 0; _strike.endV = 0;
  const dir = speed < 0 ? -1 : 1;
  const norm = Math.sqrt(1 + grade * grade);
  // the face's normal, out of the ground, and its line up the face in the travel's direction (hull z forward, y up)
  const nz = -dir * grade / norm, ny = 1 / norm;
  const tz = dir / norm, ty = grade / norm;
  // the end's velocity: the travel, less the turn's at its height (a nose-up turn carries an end below the centre
  // forward), and its rise
  const vz = speed - pitchV * overCom;
  const vy = endV;
  const approach = vz * nz + vy * ny;
  if (!(approach < 0)) return _strike;
  const qz = -overCom, qy = lever;
  const kzz = 1 + qz * qz / xk2_black_panther, kzy = qz * qy / xk2_black_panther, kyy = 1 + qy * qy / xk2_black_panther;
  const det = kzz * kyy - kzy * kzy;
  // stuck: the end stops on the face, J = -K^-1 v
  let jz = -(kyy * vz - kzy * vy) / det;
  let jy = -(kzz * vy - kzy * vz) / det;
  if (!(Math.abs(jz * tz + jy * ty) <= STRIKE_FRICTION * (jz * nz + jy * ny))) {
    // sliding: the push along n less the grip against the slide stops the closing alone
    const sign = vz * tz + vy * ty >= 0 ? 1 : -1;
    const dz = nz - STRIKE_FRICTION * sign * tz, dy = ny - STRIKE_FRICTION * sign * ty;
    const along = nz * (kzz * dz + kzy * dy) + ny * (kzy * dz + kyy * dy);
    const push = along > 1e-9 ? -approach / along : 0;
    jz = push * dz;
    jy = push * dy;
  }
  const turn = (qz * jz + qy * jy) / xk2_black_panther;
  _strike.v = jy;
  _strike.travel = jz;
  _strike.turn = turn;
  _strike.endV = jy + lever * turn;
  return _strike;
}

/**
 * The ride of a hull on its shell (see _rideOnShell): gravity, the ground pushing the shell out of it by position (at
 * most SHELL_LIFT_MAX_M_PER_STEP a step, the rest the next), a fall into it rebounding by the ruleset's restitution or
 * stopping there, and never a push the ground did not make. True while the shell rests on its ground.
 */
function constrainShellRide(ride: RideState, top: number, dt: number, gravity: number): boolean {
  ride.rebound = 0;
  ride.stroke = 0;
  ride.airTime = 0;
  const yStart = ride.y;
  ride.v -= gravity * dt;
  ride.y += ride.v * dt;
  if (ride.y >= top) return ride.y - top <= RIDE_DETACH_CLEARANCE_M;
  const lifted = Math.min(top, yStart + SHELL_LIFT_MAX_M_PER_STEP);
  if (lifted > ride.y) {
    _shellLiftM = lifted - Math.max(yStart, ride.y);
    ride.y = lifted;
  }
  if (ride.v < 0) {
    const rebound = Math.min(-ride.v * _shellRestitution, Math.sqrt(2 * gravity * _shellBounceMaxHeight));
    if (rebound > _shellBounceMin) {
      ride.v = rebound;
      ride.bounces = (ride.bounces || 0) + 1;
      return false;
    }
    ride.v = 0;
  }
  ride.bounces = 0;
  return true;
}

function constrainLoadedRide(
  ride: RideState,
  supportY: number,
  contactY: number,
  floorY: number,
  dt: number,
  gravity: number,
  slopeFollowMps: number,
  pitchV: number,
): boolean {
  if (_rideOnShell) return constrainShellRide(ride, contactY - RIDE_DROOP_M, dt, gravity);
  let hang = ride.y - contactY;
  // A hull running down a grade keeps its tracks on it: the ground falls away under it at its own travel's rate over
  // the slope, and it follows that much as surface, not as a fall (physics lane, 2026-10-03). Only ground that curves
  // away faster is a flight; a hull sliding down a 45-degree face left it and bounced down it, unable to steer or stop.
  // (only a hang the grade's own descent this tick explains: ground that dropped away further is a drop, and flies)
  // (and only a ride that is not still rising: one going up over a crest cannot be pulled down the far face, it flies)
  // (the follow is the ride's own velocity, integrated once below: a pull of the position as well moved the hull twice
  // the grade's rate in a tick, a 0.17 m vertical pop entering a 32-degree flank)
  if (hang > 0 && slopeFollowMps > 0 && ride.v <= 0 && hang <= 2 * slopeFollowMps * dt + RIDE_DETACH_CLEARANCE_M) {
    if (ride.v > -slopeFollowMps) ride.v = -slopeFollowMps;
    hang = Math.max(0, hang - slopeFollowMps * dt);
  }
  // A landing's rebound comes out of the springs (physics lane, 2026-10-03; gauntlet wave 2). The loaded law below takes
  // the landing's closing; once the springs have stopped the hull's fall into them they extend and throw it off the
  // drooped tracks' line at the rebound the ruleset's restitution owes. On the way up they act as a spring whose free
  // length is that line, as stiff as the depth below it needs to return the rebound (energy: ½r² = ½u² + ½k·h² − g·h at
  // depth h and relative rate u), so their push fades to nothing at the line and the hull leaves it on gravity alone.
  // Ground that moves faster than the rebound leaves none to return: a hull landing on a face it then runs down, or one
  // the ground lifts (a trench's far wall under its nose carried a hull up at 5 m/s, and the rebound added on top of
  // that threw it a metre out of the trench).
  if (ride.rebound > 0 && Math.abs(ride.groundV) > ride.rebound) ride.rebound = 0;
  // The landing stroke (physics lane round 3; gauntlet wave 23: "the 0.17 g Moon drop settles like an Earth landing"):
  // the springs take the fall (1) and return it; once they have carried the hull up through its seat (2) and past its
  // static sag over it they are unloaded, so the overshoot is the hull's own, as high and as long as its gravity makes
  // it, until it is back down at its seat and the ordinary ride settles it (over still ground: ground moving under it
  // hands it back to the ordinary ride at once). They used to pull it down at their own rate, seven times the
  // Moon's gravity after a 12.5 m/s landing: every gravity's landing settled on Earth's timeline.
  if (ride.stroke === 1 && ride.y >= supportY && ride.v >= ride.groundV) ride.stroke = 2;
  else if (ride.stroke === 2 && ((ride.y <= supportY && ride.v <= ride.groundV) ||
    Math.abs(ride.groundV) > OVERSHOOT_GROUND_MPS)) ride.stroke = 0;
  const extending = ride.rebound > 0 && ride.v - ride.groundV >= -REBOUND_TURN_MPS;
  const separating = ride.v - ride.groundV > RIDE_DETACH_REL_V_MPS;
  // A ride still closing on ground that sinks away slower than it falls is in contact: it meets that ground within the
  // step (physics lane, 2026-10-03). A hull landing nose-first, its support sinking as it turned level about its nose,
  // lost the ground every other tick and landed again at full speed: nine landings at 13-14 m/s in a sixth of a second
  // off a 10 m cliff, 4044 hp, where the springs take the one landing.
  const closingGap = Math.max(0, ride.groundV - ride.v) * dt;
  if (!extending && hang > RIDE_DETACH_CLEARANCE_M + closingGap && (separating || hang > RIDE_HANG_M)) {
    // the step that leaves the ground is the flight's first: the ride moves through it on gravity alone (it used to
    // stand still for the step, a 13 cm stall in the motion of a hull leaving a face at 8 m/s)
    ride.v -= gravity * dt;
    ride.y += ride.v * dt;
    ride.airTime = 0;
    ride.stroke = 0;
    return false;
  }

  ride.airTime = 0;
  // Physics lane (2026-10-03): the ground pushes, it never pulls. Past the tracks' full droop the suspension carries
  // nothing, so the ride falls no faster than gravity and is not snapped back down onto the droop line: the kinematic
  // spring used to drag a hull down a support that fell away (a hull leaving a 30 m cliff at 15 m/s stuck to the face
  // and followed it at 35 m/s, faster than it could fall) and glued every hull to the ground over crests at any gravity.
  // Inside the droop the suspension extends to keep the tracks on the ground, as before.
  let accel: number;
  if (extending) {
    const depth = contactY - ride.y;
    const u = ride.v - ride.groundV;
    const r = ride.rebound;
    if (depth > Math.max(u, r) * dt) {
      accel = Math.max(0, r * r - u * u + 2 * gravity * depth) / depth - gravity;
    } else {
      // the last step to the line: it leaves the line at the rebound, gravity alone acting over what remains
      ride.v = ride.groundV + Math.sqrt(r * r + 2 * gravity * Math.max(0, depth));
      accel = 0;
    }
  } else {
    const zeta = ride.stroke === 1 ? LANDING_ZETA : RIDE_ZETA;
    accel = RIDE_OMEGA * RIDE_OMEGA * (supportY - ride.y) + 2 * zeta * RIDE_OMEGA * (ride.groundV - ride.v);
    // past its static sag over the seat the springs are unloaded (the wheels hang): on a landing's overshoot nothing
    // but gravity brings the hull down
    const unloaded = ride.stroke === 2 && ride.y - supportY > gravity / (RIDE_OMEGA * RIDE_OMEGA);
    if ((hang > 0 || unloaded) && accel < -gravity) accel = -gravity;
    // The bump stops are progressive (physics lane, 2026-10-03): a fall the springs would not stop in the travel left
    // above the floor is stopped across that travel, not at the floor in one step (a hull bottoming at 9 m/s used to
    // halt dead there, a velocity step the size of the fall). The springs' own work over that travel (linear from here
    // to the floor) is what they stop: a slower fall is theirs alone (a hull sliding down a 48-degree face, its ride a
    // little behind its sinking support, was held up by the stops and floated off the face every few steps).
    const closingOnFloor = ride.groundV - ride.v;
    const room = ride.y - floorY;
    // the landing stroke's progressive stops (BUMP_STOP_ONSET_M): the work of this step's travel into them, and what they
    // have left between here and the floor
    let stopWorkLeft = 0;
    if (ride.stroke === 1 && closingOnFloor > 0) {
      const travel = supportY - floorY;
      const depth = supportY - ride.y;
      const here = bumpStopWork(depth, travel);
      if (bumpStopWork(Math.min(travel, depth + closingOnFloor * dt), travel) > here) {
        // in the stops this step: the closing it leaves the step with is the one whose step into the stops (and the
        // springs) takes the energy the step loses — the step moves at the speed it leaves with, as the ride integrates
        const springAt = (x: number): number => 0.5 * RIDE_OMEGA * RIDE_OMEGA * x * Math.abs(x);
        const from = springAt(depth) + here;
        const energy = 0.5 * closingOnFloor * closingOnFloor;
        let lo = 0, hi = closingOnFloor;
        for (let index = 0; index < 24; index++) {
          const mid = 0.5 * (lo + hi);
          const into = Math.min(travel, depth + mid * dt);
          if (energy - 0.5 * mid * mid > springAt(into) + bumpStopWork(into, travel) - from) lo = mid;
          else hi = mid;
        }
        const taken = (closingOnFloor - 0.5 * (lo + hi)) / dt;
        if (accel < taken) accel = taken;
      }
      stopWorkLeft = bumpStopWork(travel, travel) - here;
    }
    if (closingOnFloor > 0 && room > 0) {
      const springWork = RIDE_OMEGA * RIDE_OMEGA * ((supportY - ride.y) * room + 0.5 * room * room) + stopWorkLeft;
      if (0.5 * closingOnFloor * closingOnFloor > springWork) {
        const stop = closingOnFloor * closingOnFloor / (2 * Math.max(room, BUMP_STOP_MIN_ROOM_M));
        if (accel < stop) accel = Math.min(stop, closingOnFloor / dt);
      }
    }
  }
  const yStart = ride.y;
  const vStart = ride.v;
  ride.v += accel * dt;
  ride.y += ride.v * dt;
  if (ride.y < floorY) {
    // a floor that stops falling stops the ride's fall with it this step (the smoothed ground rate lags it: a hull
    // bottoming out at the foot of a 32-degree flank at 22 m/s was lifted by the floor 9 cm a tick while its velocity
    // still read the fall); a rising floor carries it at the smoothed rate, as before (a face struck by the nose pushes
    // the nose, not the whole hull, at its own rate)
    const floorV = Math.max(ride.groundV, Math.min(_supportRate, Math.max(ride.groundV, 0)));
    // an edge (EDGE_CLIMB_*): a floor further over the ride than the hull climbs in a step is climbed onto, eased in and
    // out at EDGE_CLIMB_ACCEL_MPS2 and never faster than the climb cap, by whichever of the laws below takes the lift
    const gap = floorY - yStart;
    const edge = _edgeEase && gap > _climbCapM;
    const liftTop = edge
      ? yStart + dt * Math.min(_climbCapM / dt, Math.sqrt(2 * EDGE_CLIMB_ACCEL_MPS2 * gap),
        Math.max(vStart, floorV, 0) + EDGE_CLIMB_ACCEL_MPS2 * dt)
      : yStart + FLOOR_LIFT_MAX_M_PER_STEP;
    if (_stationTurn.guard && _stationTurn.rootShare < 1) {
      // A body strike (round 8): the hull's own nose or tail past its tracks meets the ground, with no spring or bump
      // stop between. The strike stops the end's closing on the ground, as an impulse at the end splits across a rigid
      // body: the root takes its share of the closing speed and the hull the turn of the rest, about its centre of mass
      // (the whole lift on the root pushed a hull's root 0.13-0.24 m up in a step where its nose met a flank's runout, a
      // bank or a far wall). (The parity iteration: the strike closed the step's whole depth at once and took that as the
      // end's closing rate as well, so the end rose past the ground, the spring brought it back down and it struck again,
      // step after step: a trench crossing's rendered jerk p99 rose by more than half. The closing is the end's own speed
      // into the ground, and the depth it is left with the root takes back as position, STRIKE_PROJECT_MAX_M a step.)
      const depth = Math.min(floorY - ride.y, edge ? Math.max(0, liftTop - ride.y) : FLOOR_LIFT_MAX_M_PER_STEP);
      const stationZ = _stationTurn.stationZ;
      // The impulse that stops the end's closing on the face, on the rigid body (round 8, item 3). The ground pushes along
      // its normal (on a face of grade g under the end's travel; taken vertically whole, a UDES 03 nosing into a box
      // trench's far wall at 10 m/s was thrown up at 13 m/s) and grips along it (STRIKE_FRICTION): the end stops on the
      // face where its grip holds it, and slides on it under that grip where it does not. Both act at the end, below and
      // ahead of the centre of mass, so the push turns the hull nose-up and the grip turns it back nose-down: the hull
      // digs in instead of riding up the face on its nose and sailing off its top.
      const strike = rigidStrikeImpulse(stationZ - _stationTurn.comZ, _stationTurn.overCom, _stationTurn.xk2_black_panther,
        _stationTurn.speed, ride.v + stationZ * pitchV, pitchV, _guardHit.grade);
      // the end's own vertical change, the root's and the turn: the root sits comZ behind the centre of mass
      const closing = strike.endV;
      let rise = strike.v - _stationTurn.comZ * strike.turn;
      let turn = strike.turn;
      _stationTurn.travel = strike.travel;
      // The other end on the ground (round 8): a turn about the centre of mass that would drive its contact into the
      // ground turns about that contact instead, the root taking the rest (a BMP-2 struck on the nose at a 45-degree
      // flank's foot put its tail 0.17 m into the flank behind it)
      for (let index = 0; index < _bodyCount; index++) {
        const otherZ = _bodyZ[index];
        if (otherZ * stationZ >= 0 || !(ride.y + RIGID_BODY_MARGIN_M < _bodyD[index] + depth) || !(rise + otherZ * turn < 0)) continue;
        turn = closing / (stationZ - otherZ);
        rise = -otherZ * turn;
      }
      // the turn eases in (a struck hull's attitude does not jump), the root taking the rise of the end the turn defers
      if (Math.abs(turn) > STRIKE_TURN_STEP) {
        const kept = Math.sign(turn) * STRIKE_TURN_STEP;
        rise += (turn - kept) * stationZ;
        turn = kept;
      }
      // (an edge: the root rises no faster than the climb's pace, its impulse included — a struck end that took the whole
      // closing as the root's rise threw a low hull out of a Moon trench at 13.6 m/s)
      if (edge) rise = Math.min(rise, Math.max(0, (liftTop - yStart) / dt - ride.v));
      // (the impulse at the step's start: the step moves at the speed it leaves with; the depth the end is left in the
      // ground with the root takes back as position)
      ride.v += rise;
      ride.y += rise * dt + Math.min(STRIKE_PROJECT_MAX_M, Math.max(0, depth - (rise + stationZ * turn) * dt));
      _stationTurn.angle = 0;
      _stationTurn.rate = turn;
      return true;
    }
    if (_stationTurn.rootShare < 1) {
      // A partial contact's leading station (round 7): a floor that rises past it further than the bump stops take
      // (STATION_TURN_FROM_M) turns the hull about its centre of mass as well as lifting it, as a rigid body struck at
      // that point moves. The root takes the stops' share at once and its share of the rest (its centre's
      // k^2 / (k^2 + a^2), less the turn's lowering of a root behind the centre), and the turn the rest as a rate, eased
      // in no faster than STATION_TURN_STEP a step. The whole lift on the root threw a heavy hull's centre up an assault
      // trench's far wall at 5 m/s, then turned it nose-up as well: off the wall, 38 degrees nose-up.
      const share = _stationTurn.rootShare;
      const station = Math.min(floorY - ride.y, (liftTop - ride.y) / Math.max(share, 0.25));
      const deficit = floorV - (ride.v + _stationTurn.stationZ * pitchV);
      if (station > 0) ride.y += Math.min(station, STATION_TURN_FROM_M) + share * Math.max(0, station - STATION_TURN_FROM_M);
      if (deficit > 0) ride.v += share * deficit;
      _stationTurn.rate = clamp(_stationTurn.turnPerM * (Math.max(0, station - STATION_TURN_FROM_M) / dt + Math.max(0, deficit)),
        -STATION_TURN_STEP, STATION_TURN_STEP);
      return true;
    }
    // the floor moves the ride at most FLOOR_LIFT_MAX_M_PER_STEP above where it began the step: a solver's correction is
    // spread over steps
    // (an edge: the ride leaves the step at the pace it rose)
    if (edge) {
      ride.y = Math.max(ride.y, Math.min(floorY, liftTop));
      ride.v = (ride.y - yStart) / dt;
      return true;
    }
    ride.y += Math.max(0, Math.min(floorY - ride.y, yStart + FLOOR_LIFT_MAX_M_PER_STEP - ride.y));
    if (ride.v < floorV) ride.v = floorV;
    return true;
  }
  if (extending && ride.y > contactY) {
    // off the line: in flight once clear of it (this step's motion kept, no stall at the lift-off)
    ride.rebound = 0;
    ride.stroke = 0;
    ride.bounces = (ride.bounces || 0) + 1;
    return ride.y - contactY <= RIDE_DETACH_CLEARANCE_M;
  }
  if (ride.y <= contactY) return true;
  if (ride.v - ride.groundV > RIDE_DETACH_REL_V_MPS) {
    ride.stroke = 0;
    return false;
  }
  // hanging on the drooped tracks: grounded while the wheels still reach (RIDE_HANG_M), in flight beyond
  return ride.y - contactY <= RIDE_HANG_M;
}

function updateVerticalContact(state: TankState, groundedAtStart: boolean, dt: number, drive: DriveStep): void {
  // a hull resting on another hull's roof stands on it: that roof is its ground until it drives off the edge
  const rest = state._body.restSupportY;
  // the highest track contact: the hull's ground for launches, landings, the floor and the drooped-track line
  const terrainSupportY = Number.isFinite(state._sup.top) ? state._sup.top : state._sup.y;
  const supportY = Number.isFinite(rest) ? Math.max(terrainSupportY, rest) : terrainSupportY;
  // the seat the springs carry the hull at, under the top contact on uneven ground (trackSpringSeat)
  const terrainSeatY = Number.isFinite(state._sup.y) ? Math.min(state._sup.y, terrainSupportY) : terrainSupportY;
  const seatY = Number.isFinite(rest) ? Math.max(terrainSeatY, rest) : terrainSeatY;
  const terrainFloorY = Number.isFinite(state._sup.floorY) ? state._sup.floorY : terrainSupportY;
  const floorY = Number.isFinite(rest) ? Math.max(terrainFloorY, rest) : terrainFloorY;
  const ride = initializeRideState(state, supportY);
  let groundTurn = 0;
  if (groundedAtStart) {
    // a blow that took the hull's travel takes the climb (or descent) that travel carried (_blockedSpeed)
    if (_blockedSpeed > 0) {
      const kept = 1 - _blockedSpeed / (_blockedSpeed + Math.abs(state.speed));
      ride.v *= kept;
      ride.groundV *= kept;
    }
    // a gravity tip turns the hull about the contact it rests on: the root follows the turn down, and the support's
    // velocity does not carry it (_rotationDrop)
    if (_tippedThisTick && _rotationDrop > 0 && ride.y > supportY && Number.isFinite(ride.supportY)) {
      const follow = Math.min(_rotationDrop, ride.y - supportY);
      ride.y -= follow;
      ride.supportY -= follow;
    }
    // the fall ledger: support that rose under the hull faster than its own travel (and its turn on the spot) over a
    // climbable grade explains is the solver's; it is forgotten as the hull rides its springs again
    if (Number.isFinite(ride.supportY)) {
      const travelRiseM = (Math.abs(state.speed) + Math.abs(state.yawRate || 0) * SOLVER_LIFT_TURN_LEVER_M) * CLIFF_GRADE * dt;
      const solverRise = supportY - ride.supportY - travelRiseM;
      if (solverRise > 0) ride.solverLift = (ride.solverLift || 0) + solverRise;
      else if (ride.solverLift > 0 && !(ride.y < floorY)) ride.solverLift *= detMath.exp(-dt / SOLVER_LIFT_FORGET_S);
      // (physics stream F7a, 2026-10-14; the coordinator: "a step larger than the suspension can absorb is a strike or an
      // edge contact, not a lift") that rise, past SUPPORT_STEP_M in one step, is no moving ground: a step the hull was set
      // onto lifts it by position (the floor, the springs), and its rate is not handed to the ride as the ground's.
      // Frontier: a T-90 slid off a 54-degree roof hung at its eave with a track corner across it; its support stepped
      // 0.9 m in one step and again each time the corner crossed back, the ground's rate took the steps, and the hull
      // left the eave at 2.6 m/s.
      if (solverRise > SUPPORT_STEP_M) ride.supportY += solverRise;
    }
    // a tumbling hull's own turn into the ground lifts it by position, not as the ground's rate (_rotationRise)
    if (state._body.tumbling && _rotationRise > 0 && Number.isFinite(ride.supportY)) {
      ride.supportY += Math.min(_rotationRise, Math.max(0, supportY - ride.supportY));
    }
    const groundVStart = ride.groundV;
    updateRideSupportVelocity(ride, supportY, dt);
    groundTurn = ride.groundV - groundVStart;
  } else {
    // The support envelope changes when an airborne hull rotates. That is
    // geometry, not a moving floor. The bounded low-gravity rules must not
    // feed that motion back into the next bounce: their ground stands still.
    // Standard rules keep the ground rising or falling under the hull's own
    // travel (its speed over the slope beneath it), never its turning (physics
    // lane, 2026-10-03, Sirocco Wadi seed 57001: an M1A2 on its side yawing over
    // a 40-degree face read the envelope's 5.5 m/s as a rising floor, landed at
    // 12.8 m/s from a 2.8 m drop — 922 hp where its own 7.3 m/s costs 33 — and
    // rebounded at 7.2 m/s). Ground falling away under the travel falls as fast as it does (the launch cap bounds only a
    // rising one): a hull flying down a 45-degree flank at 14.6 m/s read the flank falling at 12, and landed on it 2.6 m/s
    // harder than its own approach.
    ride.supportY = supportY;
    ride.groundV = Number.isFinite(drive.bounceMaxHeight)
      ? 0
      : clamp(state.speed * _airGrade, -RIDE_SUPPORT_V_FALL_CAP, RIDE_SUPPORT_V_CAP);
  }
  // A partial contact's leading station (round 7, ruling 2: the trench fix): the face it is driven into pushes along its
  // normal, and the floor lifts it by turning the hull as well as lifting it
  _stationTurn.rootShare = 1;
  _stationTurn.rate = 0;
  _stationTurn.guard = false;
  _stationTurn.angle = 0;
  _stationTurn.travel = 0;
  let faceGrade = 0;
  // (an end guard's strike whatever the tracks' seat or grip: the hull's nose meets the runout at a flank's foot with its
  // whole track still on the flank, sliding on it, round 8)
  if (groundedAtStart && (!_wholeTrackOnGround || _supportStation.guard) && _supportStation.valid &&
      !Number.isFinite(rest) && !state._body.tumbling && (!drive.gripLost || _supportStation.guard)) {
    const lever = _supportStation.localZ - _supportStation.comZ;
    // (a body strike turns the hull whatever its travel: a hull settling onto its nose, or tipping onto its tail, is
    // struck there as a hull driven onto it is, round 8)
    if (_supportStation.guard ? Math.abs(lever) > TIP_DEADBAND_M
      : lever * state.speed > 0 && Math.abs(state.speed) > TIP_TRAVEL_MPS) {
      if (Math.abs(state.speed) >= GRADE_PUSH_MIN_TRAVEL_MPS) faceGrade = facePushGrade(state);
      const comShare = _supportStation.xk2_black_panther / (_supportStation.xk2_black_panther + lever * lever);
      const turnPerM = (1 - comShare) / lever;
      _stationTurn.rootShare = Math.max(0, comShare - _supportStation.comZ * turnPerM);
      _stationTurn.turnPerM = turnPerM;
      _stationTurn.stationZ = _supportStation.localZ;
      _stationTurn.guard = _supportStation.guard;
      _stationTurn.overCom = _supportStation.overCom;
      _stationTurn.comZ = _supportStation.comZ;
      _stationTurn.xk2_black_panther = _supportStation.xk2_black_panther;
      _stationTurn.speed = state.speed;
    }
  }
  const contactY = supportY + RIDE_DROOP_M;
  const pace = Math.max(Math.abs(state.speed), _climbPaceMps);
  _climbCapM = Math.min(FLOOR_LIFT_MAX_M_PER_STEP, EDGE_CLIMB_BASE_M + EDGE_CLIMB_GRADE * pace * dt);
  // (a record's top under the hull: a rock's tier, a roof; a terrain face — a trench's far wall — lifts as before: easing
  // a low hull's climb out of a Moon trench sank it 0.54 m into the wall)
  _edgeEase = _supportOnRecord;
  _rideOnShell = detMath.cos(state.visualPitch || 0) * detMath.cos(state.visualRoll || 0) < SHELL_UP_Y;
  _shellLiftM = 0;
  _shellRestitution = drive.restitution;
  _shellBounceMin = drive.bounceMin;
  _shellBounceMaxHeight = drive.bounceMaxHeight;
  const rideVBefore = ride.v;
  const grounded = groundedAtStart
    ? constrainLoadedRide(ride, seatY, contactY, floorY, dt, GRAVITY * drive.gravityScale,
      _wholeTrackOnGround ? Math.max(0, -state.speed * detMath.tan(state._terr.pitch)) : 0, state._spring.pitchV)
    : advanceAirborneRide(state, ride, dt, contactY, seatY, floorY, drive.gravityScale, drive.restitution, drive.bounceMin,
      drive.bounceMaxHeight);
  if (_shellLiftM > 0) {
    // (physics stream F5, 2026-10-14) a shell the ground lifts out of it is turning into the ground: the ground holds the
    // turn. An Abrams turning over nose-first on Airfield's 57-degree hangar vault drove its body into the vault every
    // step, was lifted out of it 0.1 m a step, and climbed 7 m up the hangar on its own turn
    const hold = detMath.exp(-dt / SHELL_TURN_HOLD_S);
    state._spring.pitchV *= hold;
    state._spring.rollV *= hold;
  }
  if (_stationTurn.travel !== 0) {
    // a body strike's impulse along the travel (constrainLoadedRide: the face's push and its grip), taken as the face's
    // grade rule below would take the push alone
    const kept = state.speed + _stationTurn.travel;
    const travel = state.speed > 0 ? Math.max(0, kept) : Math.min(0, kept);
    state._prevSpeed += travel - state.speed;
    state.speed = travel;
  } else if (faceGrade > 0 && grounded && ride.v > rideVBefore) {
    // the lift the face gave the hull this step costs the travel its grade times that (turnAlongGrade's rule, at the face)
    const travel = Math.abs(state.speed);
    const kept = Math.sign(state.speed) * Math.max(0, travel - faceGrade * (ride.v - rideVBefore));
    state._prevSpeed += kept - state.speed;
    state.speed = kept;
  }
  if (_stationTurn.rate !== 0) state._spring.pitchV += _stationTurn.rate;
  if (_stationTurn.angle !== 0) {
    // a body strike's turn is taken at once (constrainLoadedRide): the attitude and the drawn hull with it
    state._spring.pitch += _stationTurn.angle;
    state.visualPitch += _stationTurn.angle;
  }
  if (groundedAtStart) {
    // a hull turning about its own axes (settling from a tumble, righting) moves its support by geometry, not by travel
    // over a grade, and a hull sliding on a face its tracks cannot hold moves along it under the slide law
    if (_wholeTrackOnGround && !state._body.tumbling && !state._body.autoRighting && !drive.gripLost) {
      turnAlongGrade(state, groundTurn);
    }
  } else if (state.landingImpactMps > 0) {
    landAlongGrade(state, ride);
  }
  setHullGrounded(state, grounded);
  state.verticalSpeed = ride.v;
  state.pos.y = ride.y;
}

/** The weighted z-variance of supporting samples that span a pitch (a 1.5 m run: L²/12). */
const FIT_MIN_SPAN_ZZ = 1.5 * 1.5 / 12;

/** The steepest grade the turn reads (a face past it is a wall; cliffAhead and the grade rule own it). */
const GRADE_PUSH_MAX = detMath.tan(60 * Math.PI / 180);
/** Below this travel the turn is nothing to see, and clipping it at zero would ratchet a crawl up a face. */
const GRADE_PUSH_MIN_TRAVEL_MPS = 1;
/** Grades under 14 degrees turn the travel by under 6 % (tan² θ): left alone, so the rolling ground every battle
 * crosses keeps its drive as before (with the full turn there, six of battlePacing's 132 default matches ended inside
 * two minutes, against the PR head's four, and a 0.18 launch ramp threw a hull 0.06 m over its lip instead of 0.08). */
const GRADE_TURN_MIN = 0.25;

/**
 * The ground pushes along its normal (physics lane, 2026-10-03; Titan Gorge, Caldera CTF seed 0): the vertical speed a
 * grade gives a hull turns its travel, it does not add to it. Without the turn a hull's travel climbed for free:
 * driving at 9 m/s up a face steepening to 38 degrees it rose at 8.4 m/s with all its travel kept and flew 1.9 m off
 * the crest, and a hull falling at 9 m/s onto a 36 % upslope at 15 m/s rebounded at +6.6 m/s (the ground's rise under
 * its undiminished travel, plus the rebound) still at 15 m/s.
 *
 * Loaded on the ground, a change in the rate the ground lifts the hull at (the support's vertical speed under its
 * travel) moves the travel the other way by the grade, ds = -tan θ · dv: a grade taken gradually turns the velocity at
 * constant magnitude (travel × cos θ), one taken at once loses the plastic share (travel × cos² θ), and a crest the
 * hull stays on gives the travel back. The support's rate, not the ride's, so the suspension's swings move nothing.
 * The travel never passes through zero, and a crawl under a metre a second is left alone (a turn clipped at zero and
 * given back on the swing ratcheted a hull up a 45-degree face). Only a hull whose whole track is on the ground turns:
 * the plane of a partial contact (an edge, a trench wall its nose meets) is not a grade it travels along. In flight
 * nothing touches it.
 */
function turnAlongGrade(state: TankState, groundTurn: number): void {
  if (!(groundTurn !== 0) || !Number.isFinite(groundTurn)) return;
  shiftTravelAlongGrade(state, groundTurn);
}

/**
 * A landing on a face rising in the travel's direction is a normal impulse (turnAlongGrade's rule above): of the
 * vertical change the landing law owes (the closing, and the rebound) the travel gives up its share at the contact, and
 * the springs then take the hull to the ground's rise under the travel it kept and return the rebound over that (the
 * vertical part, cos² θ of the law's). A landing on a face falling away keeps the vertical law and the travel (the
 * drive, not the fall, decides how fast a hull runs downhill).
 */
function landAlongGrade(state: TankState, ride: RideState): void {
  // the vertical change the landing law owes: the closing the springs take to the ground's rate, and the rebound
  const push = state.landingImpactMps + ride.rebound;
  if (!(push > 0) || Math.abs(state.speed) < GRADE_PUSH_MIN_TRAVEL_MPS) return;
  const grade = clamp(gradeRise(state), -GRADE_PUSH_MAX, GRADE_PUSH_MAX);
  if (!(grade * state.speed > 0) || Math.abs(grade) < GRADE_TURN_MIN) return;
  shiftTravelAlongGrade(state, push / (1 + grade * grade));
  // the springs close to the ground's rise under the travel it kept
  ride.groundV = state.speed * grade;
}

/** Half the run the face under a leading station is read over (m), and the bend over its two halves past which the
 * ground there is an edge, not a face (m). */
const FACE_PROBE_M = 0.3;
const FACE_EDGE_BEND_M = 0.3;
/** The shallowest face a leading station is pushed back by (tan 26.6 degrees): a ramp the hull drives up is the
 * drivetrain's grade, not a face it strikes. */
const FACE_PUSH_GRADE_MIN = 0.5;
/**
 * The grade, rising along the travel, of the face under a partial contact's leading station (physics lane round 7; ruling
 * 2, the trench fix), or 0 where the ground there is an edge or shallower than FACE_PUSH_GRADE_MIN. Only a hull whose
 * whole track is on the ground turned its travel along a grade (turnAlongGrade): a hull crossing an assault trench rests
 * on the end of its tracks that meets the far wall, and the wall lifted it at 13 m/s with all its travel kept, a quarter
 * metre a step. The wall pushes along its normal: the lift it gives the hull costs the travel the wall's grade times
 * that, which brings the travel to the plastic share of a face met at once (travel x cos^2 theta) once the springs carry
 * the hull at the face's rate. A step's lip or a box trench's far edge is no face: the track's flat run slides over it.
 */
function facePushGrade(state: TankState): number {
  const groundAt = _reachBaseH;
  if (!groundAt) return 0;
  const dir = state.speed > 0 ? 1 : -1;
  const fx = detMath.sin(state.yaw) * dir;
  const fz = detMath.cos(state.yaw) * dir;
  const x = _supportStation.worldX, z = _supportStation.worldZ;
  const here = groundAt(x, z);
  const ahead = groundAt(x + fx * FACE_PROBE_M, z + fz * FACE_PROBE_M);
  const behind = groundAt(x - fx * FACE_PROBE_M, z - fz * FACE_PROBE_M);
  if (!(Math.abs(ahead + behind - 2 * here) <= FACE_EDGE_BEND_M)) return 0;
  const grade = (ahead - behind) / (2 * FACE_PROBE_M);
  return grade >= FACE_PUSH_GRADE_MIN ? Math.min(grade, GRADE_PUSH_MAX) : 0;
}

function shiftTravelAlongGrade(state: TankState, rise: number): void {
  if (Math.abs(state.speed) < GRADE_PUSH_MIN_TRAVEL_MPS) return;
  const grade = clamp(gradeRise(state), -GRADE_PUSH_MAX, GRADE_PUSH_MAX);
  if (Math.abs(grade) < GRADE_TURN_MIN) return;
  const next = state.speed - grade * rise;
  const kept = state.speed > 0 ? Math.max(0, next) : Math.min(0, next);
  // the turn is not a braking or a launch of the drive: the inertial pitch reads the drive's change, not this one
  state._prevSpeed += kept - state.speed;
  state.speed = kept;
}

function solveGunLay(
  spec: MovementSpec,
  state: TankState,
  aim: Vector3,
  out: GunLaySolution,
): GunLaySolution {
  // Exact inverse YXZ composition keeps the articulated bore, shell origin,
  // reticle, and authoritative hit ray on one pose even on compound slopes.
  _hullEuler.set(-state.visualPitch, state.yaw, state.visualRoll, 'YXZ');
  quaternionFromEuler(_hullQuat, _hullEuler);
  const turretPivot = spec.armor?.turretPivot;
  const gunPivot = spec.armor?.gunPivot;
  applyAxisAngle(_gunOriginWorld.set(
    gunPivot?.[0] ?? 0,
    gunPivot?.[1] ?? spec.dims.heightM * 0.15,
    gunPivot?.[2] ?? 0,
  ), _worldUp, state.turretYaw).add(_turretPivotLocal.set(
    turretPivot?.[0] ?? 0,
    turretPivot?.[1] ?? spec.dims.heightM * 0.7,
    turretPivot?.[2] ?? 0,
  )).applyQuaternion(_hullQuat).add(state.pos);

  const dx = aim.x - _gunOriginWorld.x;
  const dy = aim.y - _gunOriginWorld.y;
  const dz = aim.z - _gunOriginWorld.z;
  out.horizontalDistance = detMath.hypot(dx, dz);
  out.worldPitch = detMath.atan2(dy, Math.max(out.horizontalDistance, 1e-6));
  _aimLocal.set(dx, dy, dz).applyQuaternion(_hullQuat.conjugate());
  _hullQuat.conjugate();
  const localHorizontal = detMath.hypot(_aimLocal.x, _aimLocal.z);
  out.turretYaw = localHorizontal > 1e-6
    ? detMath.atan2(_aimLocal.x, _aimLocal.z)
    : state.turretYaw;
  out.gunPitch = detMath.atan2(_aimLocal.y, Math.max(localHorizontal, 1e-6));
  return out;
}

function updateGunLimitDwell(state: TankState, labelWanted: boolean, dt: number): void {
  state._gunLimitHoldS = labelWanted ? (state._gunLimitHoldS || 0) + dt : 0;
  state.gunLimitSpec = state._gunLimitHoldS >= GUN_LIMIT_LABEL_DWELL_S;
}

/**
 * round 32 (owner 2026-09-21): a fixed-mount yaw pin is a LIMIT, not a lag. The hull closes on an off-arc sight
 * by itself and the single reticle shows the gun-true point sliding home, so the red tint is reserved for a
 * sight the hull cannot bring in: the player steering against it, or immobilised tracks.
 */
function fixedMountYawPinned(state: TankState, steer: number, debuff: MovementDebuffs): boolean {
  return state._autoTraverse !== 0 && (steer !== 0 || debuff.immobile);
}

function updateHydraulicGunLay(
  spec: MovementSpec,
  state: TankState,
  debuff: MovementDebuffs,
  solution: GunLaySolution,
  steer: number,
  dt: number,
): void {
  state.turretYaw = 0;
  state.gunPitch = 0;
  const hydraulicAim = spec.hydropneumaticAim;
  const noseDown = (hydraulicAim?.noseDownDeg ?? SUSPENSION_AIM_DEFAULT_NOSE_DOWN_DEG) * DEG2RAD;
  const noseUp = (hydraulicAim?.noseUpDeg ?? SUSPENSION_AIM_DEFAULT_NOSE_UP_DEG) * DEG2RAD;
  // round 32: the envelope test asks how much suspension pitch the sight NEEDS — its world elevation against
  // the bore's world pitch (solveGunLay just left the hull pose in _hullQuat) — the same yaw-independent
  // measure the suspension controller uses. The old hull-space gunPitch read a level sight astern of a
  // nose-up hull as steeply UP and pinned the reticle through every turn-around.
  _turretForwardWorld.set(0, 0, 1).applyQuaternion(_hullQuat);
  const borePitch = detMath.asin(clamp(_turretForwardWorld.y, -1, 1));
  const requestedPitch = state.suspensionAimPitch + solution.worldPitch - borePitch;
  const yawPinned = fixedMountYawPinned(state, steer, debuff);
  const pitchPinned = !state.suspensionAim ||
    requestedPitch < -noseDown - 1e-4 || requestedPitch > noseUp + 1e-4;
  state.atGunLimit = yawPinned || pitchPinned;
  const labelWanted = Math.abs(steer) < 0.2 && state.atGunLimit &&
    solution.horizontalDistance >= GUN_LIMIT_LABEL_DIST_M;
  updateGunLimitDwell(state, labelWanted, dt);
}

function clampCasemateYaw(
  state: TankState,
  gunArc: number,
  steer: number,
  debuff: MovementDebuffs,
): boolean {
  if (gunArc === Infinity) return false;
  state.turretYaw = clamp(state.turretYaw, -gunArc, gunArc);
  return fixedMountYawPinned(state, steer, debuff);
}

/**
 * (perf-249, the battle-scale profile: the per-call form re-validated the curve and ran its two floating modulos twice a
 * step for every tank, ~2.5 % of a 16 v 16 step) the gun's mechanical low stop at a turret yaw: the curve's
 * once-validated floor (gunPitchLimits.ts mechanicalGunPitchFloor, the per-call form to the bit), kept per spec while it
 * holds the same curve and depression (the curves are module constants, never written once a spec takes one).
 */
const _gunPitchFloors = new WeakMap<MovementSpec, {
  curve: GunPitchByYawCurve; depression: number | undefined; floor: (turretYaw: number) => number;
}>();
function mechanicalLowAt(spec: MovementSpec, turretYaw: number): number {
  const curve = spec.gunPitchByYawDeg;
  if (!curve) return minimumMechanicalGunPitch(spec, turretYaw);
  let entry = _gunPitchFloors.get(spec);
  if (!entry || entry.curve !== curve || entry.depression !== spec.gunDepressionDeg) {
    entry = { curve, depression: spec.gunDepressionDeg, floor: mechanicalGunPitchFloor(spec) };
    _gunPitchFloors.set(spec, entry);
  }
  return entry.floor(turretYaw);
}

function updateConventionalGunLay(
  spec: MovementSpec,
  state: TankState,
  debuff: MovementDebuffs,
  solution: GunLaySolution,
  gunArc: number,
  steer: number,
  dt: number,
): void {
  const turretRate = spec.turretTraverseDegS * DEG2RAD * debuff.turretMult;
  state.turretYaw = chaseAngle(state.turretYaw, solution.turretYaw, turretRate * dt);
  const yawPinned = clampCasemateYaw(state, gunArc, steer, debuff);
  const mechanicalLow = mechanicalLowAt(spec, state.turretYaw);
  const mechanicalHigh = spec.gunElevationDeg * DEG2RAD;
  const desiredGun = solution.gunPitch;
  const specPinned = yawPinned || desiredGun < mechanicalLow - 1e-4 ||
    desiredGun > mechanicalHigh + 1e-4;
  state.atGunLimit = specPinned;
  state.gunPitch = clamp(
    approach(
      state.gunPitch,
      clamp(desiredGun, mechanicalLow, mechanicalHigh),
      spec.gunPitchDegS * DEG2RAD * dt,
    ),
    mechanicalLow,
    mechanicalHigh,
  );

  // Suppress brief mechanical-limit labels while the moving hull rocks.
  const attitudePin = (desiredGun < mechanicalLow - 1e-4 ||
    desiredGun > mechanicalHigh + 1e-4) &&
    solution.worldPitch >= mechanicalLow - 1e-4 &&
    solution.worldPitch <= mechanicalHigh + 1e-4;
  const fastTransient = attitudePin && Math.abs(state.speed) * 3.6 > 15;
  const labelWanted = !fastTransient && Math.abs(steer) < 0.2 &&
    specPinned;
  updateGunLimitDwell(state, labelWanted, dt);
}

/**
 * Sword Tanks (sword-tanks-281; sword-combos-283): the turret aims the blade toward the sight at the mode's one traverse
 * rate whatever the hull's own (its ring's damage slows it, as a gun's), and at the commit rate while a move is committed
 * (sim/swordMoves.ts); elevation inside the blade's stops. The swing itself is the move's path on top of this lay, never
 * the lay's own turning (sim/swordBlades.ts strikes only in a move's active frames). A turretless hull's blade turns on
 * its roof post all the way round (no hydraulic lay, no casemate arc). A blade in its hit-stop stands still. The bore
 * line is solved as a gun's (solveGunLay), so the reticle and the blade agree. Exported for the blade law's receipt,
 * which lays its hulls the way the movement step does.
 */
export function updateSwordLay(entity: Pick<MovementEntity, 'input' | 'spec' | 'state' | 'blade'>, lay: SwordLay,
  dt: number, turretMult = 1): void {
  const { input, spec, state } = entity;
  const previousTurretYaw = state.turretYaw;
  state.atGunLimit = false;
  state.gunLimitSpec = false;
  state._gunLimitHoldS = 0;
  if (input.aimPoint && !input.aimLocked && !((entity.blade?.stallS ?? 0) > 0)) {
    const solution = solveGunLay(spec, state, input.aimPoint, _gunLaySolution);
    const rate = (entity.blade?.moves?.commit ? lay.commitDegS : lay.traverseDegS) * turretMult;
    state.turretYaw = chaseAngle(state.turretYaw, solution.turretYaw, rate * DEG2RAD * dt);
    const low = lay.pitchMinDeg * DEG2RAD, high = lay.pitchMaxDeg * DEG2RAD;
    state.gunPitch = clamp(approach(state.gunPitch, clamp(solution.gunPitch, low, high), lay.pitchDegS * turretMult * DEG2RAD * dt),
      low, high);
  }
  state.turretYawRate = wrapAngle(state.turretYaw - previousTurretYaw) / dt;
}

function updateGunLay(
  entity: MovementEntity,
  debuff: MovementDebuffs,
  gunArc: number,
  steer: number,
  dt: number,
): void {
  const { input, spec, state } = entity;
  const previousTurretYaw = state.turretYaw;
  if (entity.modeSword) { updateSwordLay(entity, entity.modeSword, dt, debuff.turretMult); return; }
  if (input.aimPoint && !input.aimLocked) {
    const solution = solveGunLay(spec, state, input.aimPoint, _gunLaySolution);
    if (hasFixedHydraulicGun(spec)) {
      updateHydraulicGunLay(spec, state, debuff, solution, steer, dt);
    } else {
      updateConventionalGunLay(spec, state, debuff, solution, gunArc, steer, dt);
    }
  } else if (input.aimLocked) {
    // Holding the gun is deliberate rather than a mechanical limit.
    state.atGunLimit = false;
    state.gunLimitSpec = false;
    state._gunLimitHoldS = 0;
  }
  // Imported/held poses must obey the same finite deck boundary even when
  // no fresh aim point arrives. Other vehicles keep their original path.
  if (spec.gunPitchByYawDeg) {
    const low = mechanicalLowAt(spec, state.turretYaw);
    if (state.gunPitch < low) { state.gunPitch = low; state.atGunLimit = true; }
  }
  state.turretYawRate = wrapAngle(state.turretYaw - previousTurretYaw) / dt;
}

function updateTrackScrollAndBloom(
  spec: MovementSpec,
  state: TankState,
  debuff: MovementDebuffs,
  dt: number,
): void {
  state.trackScroll.l += (state.speed + state.yawRate * OUTER_TRACK_ARM_M) * dt;
  state.trackScroll.r += (state.speed - state.yawRate * OUTER_TRACK_ARM_M) * dt;

  const bloom = spec.gun.bloom;
  let target = movementDispersionFactor(bloom.move, bloom.hullRot, bloom.turret,
    state.speed * 3.6, state.yawRate * RAD2DEG, state.turretYawRate * RAD2DEG, debuff.bloomMult);
  if (debuff.gunYellow) target = Math.max(target * 2, GUN_YELLOW_BLOOM_FLOOR);
  const tau = target > state.bloomF
    ? BLOOM_GROW_TAU
    : (spec.gun.aimTimeS * debuff.aimTimeMult) / LN6;
  state.bloomF += (target - state.bloomF) * (1 - detMath.exp(-dt / tau));
  if (debuff.gunYellow && state.bloomF < GUN_YELLOW_BLOOM_FLOOR) {
    state.bloomF = GUN_YELLOW_BLOOM_FLOOR;
  }
  if (state.bloomF < 1) state.bloomF = 1;
}

/**
 * Is the ground ahead of the leading track edge a cliff face the hull cannot climb? True when the surface rises
 * above the hull's step-up within CLIFF_PROBE_M at more than CLIFF_GRADE. Airborne hulls already above the rise
 * pass (a jump clearing a ridge is not a wall hit).
 */
export function cliffAhead(
  heightField: MovementHeightField,
  state: TankState,
  halfLength: number,
  forwardX: number,
  forwardZ: number,
): boolean {
  if (Math.abs(state.speed) < 0.05) return false;
  const dir = state.speed > 0 ? 1 : -1;
  const edgeX = state.pos.x + forwardX * dir * halfLength;
  const edgeZ = state.pos.z + forwardZ * dir * halfLength;
  const sample = heightField.getContactHeightAt ?? heightField.getHeightAtFast ?? heightField.getHeightAt;
  const here = sample(edgeX, edgeZ);
  const ahead = sample(edgeX + forwardX * dir * CLIFF_PROBE_M, edgeZ + forwardZ * dir * CLIFF_PROBE_M);
  if (ahead <= state.pos.y + HULL_STEP_UP_M) return false;
  if ((ahead - here) / CLIFF_PROBE_M <= CLIFF_GRADE) return false;
  // a single steep step (a trench wall, a crater rim, a terrace) is crossed as before; only a face that keeps
  // rising is a wall
  const wall = sample(edgeX + forwardX * dir * CLIFF_WALL_PROBE_M, edgeZ + forwardZ * dir * CLIFF_WALL_PROBE_M);
  return wall - here > CLIFF_WALL_RISE_M;
}

function integrateHorizontalMotion(
  spec: MovementSpec,
  state: TankState,
  heightField: MovementHeightField,
  collide: MovementCollisionResolver | null,
  forwardX: number,
  forwardZ: number,
  dt: number,
): void {
  const spring = state._spring;
  let cliffImpact = 0;
  state.impactSource = IMPACT_SOURCE_NONE;
  state.impactNx = 0;
  state.impactNz = 0;
  if (cliffAhead(heightField, state, spec.dims.hullLengthM * 0.5, forwardX, forwardZ)) {
    cliffImpact = Math.abs(state.speed);
    const dir = state.speed > 0 ? 1 : -1;
    _blockedSpeed += cliffImpact;
    state.speed = 0;
    if (cliffImpact > 1.5) state._spool = 0;
    if (cliffImpact > 0) {
      // the wall pushes straight back against the motion
      state.impactSource = IMPACT_SOURCE_CLIFF;
      state.impactNx = -forwardX * dir;
      state.impactNz = -forwardZ * dir;
    }
  }
  state.impactMps = cliffImpact;
  state.pos.x += (forwardX * state.speed + spring.recoilVX) * dt;
  state.pos.z += (forwardZ * state.speed + spring.recoilVZ) * dt;
  // a boosted flight keeps the drift its nozzles gave it (thrust-boosts-279: nothing in the air takes it off; the tracks
  // do once they touch), not a knock's twitch
  const recoilDecay = boostedFlight(state) ? 1 : detMath.exp(-dt / RECOIL_DECAY_TAU);
  spring.recoilVX *= recoilDecay;
  spring.recoilVZ *= recoilDecay;
  if (!collide) return;

  const radiusM = spec.armor?.boundingRadiusM ?? spec.dims.hullLengthM * 0.5;
  _push.set(0, 0, 0);
  if (!collide(state.pos, radiusM, _push)) return;
  // the push splits into the part that undoes this step's own travel into the obstacle (applied at once: a wall stops a
  // hull) and the rest, an overlap the hull already stood in, which leaves gradually (DEPENETRATION_SHARE)
  const travelX = (forwardX * state.speed + spring.recoilVX) * dt, travelZ = (forwardZ * state.speed + spring.recoilVZ) * dt;
  const travelLen = detMath.hypot(travelX, travelZ);
  let cancelX = 0, cancelZ = 0;
  if (travelLen > 1e-9) {
    const along = (_push.x * travelX + _push.z * travelZ) / travelLen;
    if (along < 0) {
      const undo = Math.min(-along, travelLen);
      cancelX = -travelX / travelLen * undo; cancelZ = -travelZ / travelLen * undo;
    }
  }
  const restX = _push.x - cancelX, restZ = _push.z - cancelZ;
  const restLen = detMath.hypot(restX, restZ);
  const restMax = Math.max(DEPENETRATION_MIN_M, restLen * DEPENETRATION_SHARE);
  const restK = restLen > restMax ? restMax / restLen : 1;
  _push.set(cancelX + restX * restK, 0, cancelZ + restZ * restK);
  // Round 30: a hull found deep inside a primitive (a clip through a wall, a roof it fell through, a spawn inside a
  // footprint) leaves it over a few steps instead of one 7 m teleport — the visible "goes crazy" pop.
  const pushLen = detMath.hypot(_push.x, _push.z);
  if (pushLen > OBSTACLE_PUSH_MAX_M_PER_STEP) _push.multiplyScalar(OBSTACLE_PUSH_MAX_M_PER_STEP / pushLen);
  state.pos.add(_push);
  const pushForward = _push.x * forwardX + _push.z * forwardZ;
  const travel = Math.abs(state.speed) * dt;
  if (travel <= 1e-9 || pushForward * state.speed >= 0) return;

  const blockedFraction = clamp(Math.abs(pushForward) / travel, 0, 1);
  const lostSpeed = Math.abs(state.speed) * blockedFraction;
  _blockedSpeed += lostSpeed;
  state.speed *= 1 - blockedFraction;
  if (lostSpeed >= cliffImpact && pushLen > 1e-9) {
    // impact physics: the integration reads the source and the push direction to price a hard contact
    state.impactSource = IMPACT_SOURCE_COLLIDER;
    const pushNow = detMath.hypot(_push.x, _push.z);
    state.impactNx = _push.x / pushNow;
    state.impactNz = _push.z / pushNow;
  }
  state.impactMps = Math.max(cliffImpact, lostSpeed);
  if (lostSpeed > 1.5) state._spool = 0;
}

const _wallPoints = new WeakMap<object, readonly number[]>();
/** Plan directions in which the hull's outline meets a face (wallContactPoints). */
const WALL_OUTLINE_DIRECTIONS = 16;
/** Points this close to a direction's most outward reach are as far out: the one further along the hull's half is taken. */
const WALL_REACH_TIE_M = 0.01;
/** The grades of the faces the outline is taken against: the shallowest wall, and a sheer one. */
const WALL_OUTLINE_GRADES = [CLIFF_GRADE, 6] as const;

/**
 * The hull's points a terrain wall meets first (hull-local xyz triples), cached per spec: for each plan direction and
 * each outline grade, the closed shell's point that a face of that grade approaching from that direction touches first
 * (the most outward, less its height over the grade: a face leans away as it rises). A shell of 90-160 points becomes
 * a few dozen, so the per-tick test costs about what the support's track lines do. A hull without a shell uses its
 * box's corners and side midpoints at two heights.
 */
function wallContactPoints(spec: MovementSpec): readonly number[] {
  const cached = _wallPoints.get(spec);
  if (cached) return cached;
  const hull = spec.armor?.bodyContactPoints?.hull;
  const points: number[] = [];
  if (Array.isArray(hull) && hull.length >= 3) {
    const chosen: number[] = [];
    for (const grade of WALL_OUTLINE_GRADES) {
      for (let direction = 0; direction < WALL_OUTLINE_DIRECTIONS; direction++) {
        const angle = (2 * Math.PI * direction) / WALL_OUTLINE_DIRECTIONS;
        const ux = detMath.sin(angle);
        const uz = detMath.cos(angle);
        // (physics, 268) the most outward point in each half of the hull across the direction, the one further along it
        // on a tie (WALL_REACH_TIE_M): a face nearly parallel to a side meets one of the side's ends first, as a pivot
        // sweeps it in, never its middle. A T-90AM's left side is a run of points at x -1.90 from z -3.46 to 3.38; the one
        // most outward point was its front end, and pivoting at a wall's foot it swept the rear end 5.9 cm into the face.
        for (const half of [1, -1]) {
          let best = -1;
          let bestReach = -Infinity;
          let bestAlong = 0;
          for (let index = 0; index + 2 < hull.length; index += 3) {
            const along = half * (hull[index] * uz - hull[index + 2] * ux);
            if (along < 0) continue;
            const reach = hull[index] * ux + hull[index + 2] * uz - hull[index + 1] / grade;
            if (reach > bestReach + WALL_REACH_TIE_M || (reach > bestReach - WALL_REACH_TIE_M && along > bestAlong)) {
              bestReach = Math.max(reach, bestReach);
              best = index;
              bestAlong = along;
            }
          }
          if (best >= 0 && !chosen.includes(best)) chosen.push(best);
        }
      }
    }
    chosen.sort((a, b) => a - b);
    for (const index of chosen) points.push(hull[index], hull[index + 1], hull[index + 2]);
  } else {
    const halfLength = 0.5 * spec.dims.hullLengthM;
    const halfWidth = 0.5 * spec.dims.widthM;
    const upperY = Math.max(0.6, 0.45 * spec.dims.heightM);
    for (const y of [0.25, upperY]) for (const x of [-halfWidth, halfWidth]) for (const z of [-halfLength, 0, halfLength]) points.push(x, y, z);
  }
  const frozen = Object.freeze(points);
  _wallPoints.set(spec, frozen);
  return frozen;
}

/**
 * A terrain wall holds a hull off horizontally (the terrain-wall rule above). A hull contact point inside terrain the
 * root cannot reach (groundReachable: a wall, not the ground the hull stands on or climbs) is pushed out along the face
 * normal's horizontal part by the run that clears the face, the deepest point first, at most WALL_PUSH_MAX_M_PER_STEP a
 * step; travel into the face is a wall impact, as the cliff probe takes one, and travel along it is kept.
 */
function pushOffTerrainWalls(
  spec: MovementSpec,
  state: TankState,
  hAt: HeightSampler,
  forwardX: number,
  forwardZ: number,
): void {
  beginReachableGround(hAt, hAt, state);
  const points = wallContactPoints(spec);
  // the hull as it is drawn (the support solve's rendered pose, with the dive): a nose that dips against a face on a hard
  // stop dips into it otherwise (the bodyPen receipt reads this pose)
  const susp = state._susp;
  const pitch = (state.visualPitch || 0) + (susp ? susp.p * SUSP_VIS_P : 0);
  const roll = (state.visualRoll || 0) + (susp ? susp.r * SUSP_VIS_R : 0) + (state._swayEst || 0) * SWAY_VIS;
  const cosYaw = detMath.cos(state.yaw);
  const sinYaw = detMath.sin(state.yaw);
  const cosNegPitch = detMath.cos(-pitch);
  const sinNegPitch = detMath.sin(-pitch);
  const cosRoll = detMath.cos(roll);
  const sinRoll = detMath.sin(roll);
  let deepest = 0;
  let normalX = 0;
  let normalZ = 0;
  for (let index = 0; index + 2 < points.length; index += 3) {
    const localX = points[index];
    const localY = points[index + 1];
    const localZ = points[index + 2];
    const rolledX = localX * cosRoll - localY * sinRoll;
    const rolledY = localX * sinRoll + localY * cosRoll;
    const pitchedZ = rolledY * sinNegPitch + localZ * cosNegPitch;
    const worldX = state.pos.x + rolledX * cosYaw + pitchedZ * sinYaw;
    const worldZ = state.pos.z - rolledX * sinYaw + pitchedZ * cosYaw;
    const worldY = state.pos.y + rolledY * cosNegPitch - localZ * sinNegPitch;
    const ground = hAt(worldX, worldZ);
    const depth = ground - worldY;
    if (!(depth > WALL_CONTACT_SLOP_M - WALL_SKIN_M * WALL_SKIN_MAX_GRADE)) continue;
    if (!(ground > _reachRefY + HULL_STEP_UP_M)) continue;
    const dx = worldX - state.pos.x;
    const dz = worldZ - state.pos.z;
    const reach = Math.sqrt(dx * dx + dz * dz);
    const share = wallShareAt(hAt, worldX, worldZ, ground);
    // ground the hull stands on or climbs is the support's; only a wall pushes, by its share of wall (and a sheer face
    // taller than a track climbs, round 8: a point deep inside it, back toward the root by its run to the face)
    let sheerRun = 0;
    if (!(share > 0) && groundReachable(ground, reach)) {
      if (!(depth > FACE_DEPTH_M) || !(sheerFaceFoot(hAt, worldX, worldZ, ground, state.pos.x, state.pos.z) < ground)) continue;
      sheerRun = _faceRun;
    }
    let pushX: number;
    let pushZ: number;
    let run: number;
    if (sheerRun > 0) {
      const inv = reach > 1e-6 ? 1 / reach : 0;
      pushX = -dx * inv;
      pushZ = -dz * inv;
      run = sheerRun + WALL_SKIN_M;
    } else if (share > 0) {
      // down the face: the run that brings the face's surface (less its skin) below the point
      const grade = _wallGrade;
      const held = depth + Math.min(grade, WALL_SKIN_MAX_GRADE) * WALL_SKIN_M;
      if (!(held > WALL_CONTACT_SLOP_M) || !(grade > 1e-6)) continue;
      pushX = -_wallGradX / grade;
      pushZ = -_wallGradZ / grade;
      run = share * held / Math.max(grade, CLIFF_GRADE);
    } else {
      // over a wall's top (the face lies between the point and the root): back toward the root
      if (!(depth > WALL_CONTACT_SLOP_M)) continue;
      const inv = reach > 1e-6 ? 1 / reach : 0;
      pushX = -dx * inv;
      pushZ = -dz * inv;
      run = depth / CLIFF_GRADE;
    }
    if (run > deepest) {
      deepest = run;
      normalX = pushX;
      normalZ = pushZ;
    }
  }
  if (!(deepest > 0)) return;
  const push = Math.min(deepest, WALL_PUSH_MAX_M_PER_STEP);
  state.pos.x += normalX * push;
  state.pos.z += normalZ * push;
  const spring = state._spring;
  const recoilInto = spring.recoilVX * normalX + spring.recoilVZ * normalZ;
  if (recoilInto < 0) {
    spring.recoilVX -= recoilInto * normalX;
    spring.recoilVZ -= recoilInto * normalZ;
  }
  const facing = forwardX * normalX + forwardZ * normalZ;
  if (state.speed * facing >= 0) return;
  // Driven into the face, the face takes the travel's share into it (a stop, and a wall impact, as the cliff probe takes
  // one); grinding along it at a shallow angle, the push alone holds the hull off and it slides on along the face (taken
  // every step, the share into the face stopped a hull climbing a ramp beside its side wall within a second).
  const into = Math.abs(facing);
  const ramp = Math.min(1, Math.max(0, (into - WALL_GRAZE_FACING) / (WALL_STOP_FACING - WALL_GRAZE_FACING)));
  const share = into * ramp * ramp * (3 - 2 * ramp);
  if (!(share > 0)) return;
  const lost = Math.abs(state.speed) * share;
  state.speed *= 1 - share;
  _blockedSpeed += lost;
  if (lost > state.impactMps) {
    state.impactMps = lost;
    state.impactSource = IMPACT_SOURCE_CLIFF;
    state.impactNx = normalX;
    state.impactNz = normalZ;
  }
  if (lost > 1.5) state._spool = 0;
}

function fixedHydraulicPitchRequest(
  spec: MovementSpec,
  state: TankState,
  aim: Vector3,
  suspensionPitch: number,
  dt: number,
): number {
  _hullEuler.set(-state.visualPitch, state.yaw, state.visualRoll, 'YXZ');
  quaternionFromEuler(_hullQuat, _hullEuler);
  const turretPivot = spec.armor?.turretPivot;
  const gunPivot = spec.armor?.gunPivot;
  _gunOriginWorld.set(
    (turretPivot?.[0] ?? 0) + (gunPivot?.[0] ?? 0),
    (turretPivot?.[1] ?? spec.dims.heightM * 0.7) +
      (gunPivot?.[1] ?? spec.dims.heightM * 0.15),
    (turretPivot?.[2] ?? 0) + (gunPivot?.[2] ?? 0),
  ).applyQuaternion(_hullQuat).add(state.pos);
  // round 32 (owner 2026-09-21): the error is the sight's WORLD elevation minus the bore's world pitch. The
  // old hull-space elevation flipped sign for a sight behind the hull (a nose-up hull sees a level target
  // above its rear axis), so every turn-around ran the suspension to its nose-up stop and pinned the reticle.
  const dx = aim.x - _gunOriginWorld.x;
  const dy = aim.y - _gunOriginWorld.y;
  const dz = aim.z - _gunOriginWorld.z;
  const sightPitch = detMath.atan2(dy, Math.max(detMath.hypot(dx, dz), 1e-6));
  _turretForwardWorld.set(0, 0, 1).applyQuaternion(_hullQuat);
  const borePitch = detMath.asin(clamp(_turretForwardWorld.y, -1, 1));
  return suspensionPitch + (sightPitch - borePitch) * Math.min(1, dt * 4);
}

function conventionalHydraulicPitchRequest(
  spec: MovementSpec,
  state: TankState,
  aim: Vector3,
): number {
  const dx = aim.x - state.pos.x;
  const dz = aim.z - state.pos.z;
  const dy = aim.y - (state.pos.y + gunPivotHeight(spec));
  return detMath.atan2(dy, Math.max(detMath.hypot(dx, dz), 1e-6)) - state._terr.pitch;
}

function updateSuspensionAim(
  entity: MovementEntity,
  fixedHydraulicGun: boolean,
  dt: number,
): number {
  const { input, spec, state } = entity;
  let suspensionPitch = state.suspensionAimPitch || 0;
  const hydraulicAim = spec.hydropneumaticAim;
  if ((!state.suspensionAim || !hydraulicAim) && suspensionPitch === 0) return 0;

  let target = 0;
  if (input.aimLocked) {
    target = suspensionPitch;
  } else if (state.suspensionAim && input.aimPoint) {
    const requested = fixedHydraulicGun
      ? fixedHydraulicPitchRequest(spec, state, input.aimPoint, suspensionPitch, dt)
      : conventionalHydraulicPitchRequest(spec, state, input.aimPoint);
    target = clamp(
      requested,
      -(hydraulicAim?.noseDownDeg ?? SUSPENSION_AIM_DEFAULT_NOSE_DOWN_DEG) * DEG2RAD,
      (hydraulicAim?.noseUpDeg ?? SUSPENSION_AIM_DEFAULT_NOSE_UP_DEG) * DEG2RAD,
    );
  }
  suspensionPitch = approach(
    suspensionPitch,
    target,
    (hydraulicAim?.rateDegS ?? SUSPENSION_AIM_DEFAULT_RATE_DEG_S) * DEG2RAD * dt,
  );
  if (!state.suspensionAim && Math.abs(suspensionPitch) < 1e-6) suspensionPitch = 0;
  state.suspensionAimPitch = suspensionPitch;
  return suspensionPitch;
}

function applyLandingAttitudeImpulse(
  state: TankState,
  body: RigidBodyState,
  targetPitch: number,
  targetRoll: number,
  landingImpact: number,
  upYAtStart: number,
): void {
  if (landingImpact <= 0) return;
  const spring = state._spring;
  if (upYAtStart < TUMBLE_ENTER_UP_Y || body.tumbling) {
    // on its shell, not its tracks: no track takes the first contact, and the shell's corners turn about the root
    spring.pitchV += clamp(wrapAngle(targetPitch - spring.pitch) * landingImpact * LANDING_TORQUE_GAIN,
      -LANDING_TORQUE_MAX, LANDING_TORQUE_MAX);
    spring.rollV += clamp(wrapAngle(targetRoll - spring.roll) * landingImpact * LANDING_TORQUE_GAIN,
      -LANDING_TORQUE_MAX, LANDING_TORQUE_MAX);
  } else {
    // a hull running onto ground at speed meets it with the front of its tracks and rolls onto it along the travel (the
    // terrain fit carries that pitch); only a fall onto it (little travel) pivots on the end it lands on
    if (Math.abs(state.speed) < LANDING_TURN_PITCH_MAX_MPS) {
      spring.pitchV = landingTurnRate(spring.pitchV, wrapAngle(targetPitch - spring.pitch), landingImpact,
        _landingTurn.halfLength, _landingTurn.height);
    } else {
      spring.pitchV += clamp(wrapAngle(targetPitch - spring.pitch) * landingImpact * LANDING_TORQUE_GAIN,
        -LANDING_TORQUE_MAX, LANDING_TORQUE_MAX);
    }
    spring.rollV = landingTurnRate(spring.rollV, wrapAngle(targetRoll - spring.roll), landingImpact,
      _landingTurn.halfWidth, _landingTurn.height);
  }
  body.landingBlendS = LANDING_CONTACT_BLEND_S;
  if (upYAtStart < TUMBLE_ENTER_UP_Y) enterHullTumble(state);
}

function updateRigidAttitude(
  state: TankState,
  body: RigidBodyState,
  groundedAtStart: boolean,
  landingImpact: number,
  dt: number,
  drive: DriveStep,
): void {
  const spring = state._spring;
  if (groundedAtStart) {
    const relativePitch = wrapAngle(spring.pitch - state._terr.pitch);
    const relativeRoll = wrapAngle(spring.roll - state._terr.roll);
    if (body.autoRighting) {
      spring.pitchV += (-AUTO_RIGHT_OMEGA * AUTO_RIGHT_OMEGA * relativePitch -
        2 * AUTO_RIGHT_ZETA * AUTO_RIGHT_OMEGA * spring.pitchV) * dt;
      spring.rollV += (-AUTO_RIGHT_OMEGA * AUTO_RIGHT_OMEGA * relativeRoll -
        2 * AUTO_RIGHT_ZETA * AUTO_RIGHT_OMEGA * spring.rollV) * dt;
    } else {
      spring.pitchV += -detMath.sin(2 * relativePitch) * GROUND_TUMBLE_GRAVITY * dt;
      spring.rollV += -detMath.sin(2 * relativeRoll) * GROUND_TUMBLE_GRAVITY * dt;
      const contactDrag = detMath.exp(-GROUND_TUMBLE_DAMP_S * dt);
      spring.pitchV *= contactDrag;
      spring.rollV *= contactDrag;
    }
  }
  // the flight's drag is the only damper on a boosted hull's spin (thrust-boosts-279, Main's ruling 4): it bleeds the
  // rate and turns toward no attitude
  if (!groundedAtStart) {
    const airDrag = detMath.exp(-drive.airAngularDrag * dt);
    spring.pitchV *= airDrag;
    spring.rollV *= airDrag;
  }
  // a flight in which a nozzle has fired turns at what its nozzles gave it, up to BOOST_SPIN_CAP; another flight keeps
  // the launch-rate cap
  const boosted = !groundedAtStart && boostedFlight(state);
  const angularCap = boosted ? BOOST_SPIN_CAP : Math.min(body.tumbling ? TUMBLE_ANGULAR_SPEED_MAX : AIR_ANGULAR_SPEED_MAX,
    groundedAtStart ? Infinity : drive.airAngularSpeedMax);
  // a burn under way pushes the hull and turns it by its r x F (thrust-boosts-279)
  if (!groundedAtStart) driveBoost(state, spring, dt);
  spring.pitchV = clamp(spring.pitchV, -angularCap, angularCap);
  spring.rollV = clamp(spring.rollV, -angularCap, angularCap);
  spring.pitch = wrapAngle(spring.pitch + spring.pitchV * dt);
  spring.roll = wrapAngle(spring.roll + spring.rollV * dt);
  const upY = detMath.cos(spring.pitch) * detMath.cos(spring.roll);
  const relativeUpY = detMath.cos(wrapAngle(spring.pitch - state._terr.pitch)) *
    detMath.cos(wrapAngle(spring.roll - state._terr.roll));
  if ((!groundedAtStart || landingImpact > 0) && upY < TUMBLE_ENTER_UP_Y) {
    enterHullTumble(state);
  }
  // the rigid phase ends on the ground fit (terrain-relative), and the overturn ends with it (hullBodyMode.ts)
  const settledSpeed = Math.abs(spring.pitchV) + Math.abs(spring.rollV);
  const mode = hullBodyMode(state);
  if (groundedAtStart && mode === 'righting' && relativeUpY > RIGHTED_UP_Y && settledSpeed < 0.18) {
    finishHullRighting(state, upY);
  } else if (groundedAtStart && mode === 'tumbling' &&
      relativeUpY > TUMBLE_EXIT_UP_Y && settledSpeed < 0.12 && landingImpact <= 0) {
    settleHullOnTracks(state, upY);
  }
}

function updateSupportedAttitude(
  state: TankState,
  body: RigidBodyState,
  targetPitch: number,
  targetRoll: number,
  perch: number,
  dt: number,
): void {
  const spring = state._spring;
  body.landingBlendS = Math.max(0, (body.landingBlendS || 0) - dt);
  const settle = body.landingBlendS > 0
    ? 1 - body.landingBlendS / LANDING_CONTACT_BLEND_S
    : 1;
  const springScale = LANDING_SPRING_MIN_SCALE + (1 - LANDING_SPRING_MIN_SCALE) * settle;
  // physics lane (2026-10-03): a centre of mass overhanging the loaded contacts pivots on their edge under gravity
  // (contactAwareFit) — no spring pulls it toward ground it is not touching
  const tipPitch = state._terr.tipPitch || 0;
  const tipRoll = state._terr.tipRoll || 0;
  const edgeDrag = tipPitch !== 0 || tipRoll !== 0 ? detMath.exp(-TIP_DAMP_S * dt) : 1;
  // a hull that ends a tip has just come down on its second contact: the spring takes it as it takes a landing,
  // from the soft end of the blend (a full-stiffness spring met a 0.4 rad error at 140 rad/s^2 and threw the hull's
  // nose down off its support — climb-face at Turbo speed)
  if (edgeDrag !== 1) {
    body.landingBlendS = LANDING_CONTACT_BLEND_S;
    _tippedThisTick = true;
  }
  if (tipPitch !== 0) {
    spring.pitchV = (spring.pitchV + tipPitch * dt) * edgeDrag;
  } else {
    const pitchOmega = SPRING_OMEGA * springScale * (1 + PERCH_W_BOOST * perch);
    const pitchZeta = SPRING_ZETA + (1 - SPRING_ZETA) * perch;
    spring.pitchV += (pitchOmega * pitchOmega * (targetPitch - spring.pitch) -
      2 * pitchZeta * pitchOmega * spring.pitchV) * dt;
    // the other side's contact (physics lane round 4, LANDING_ALIGN_MIN_S): while a landing settles, a turn that would
    // carry the hull past the ground plane ends on it this step — the end that lands stops it
    if (body.landingBlendS > 0) {
      spring.pitchV = landOnPlane(clampTurn(spring.pitchV, targetPitch - spring.pitch, _landingTurn.halfLength),
        targetPitch - spring.pitch, dt);
    }
  }
  spring.pitch += spring.pitchV * dt;
  if (tipRoll !== 0) {
    spring.rollV = (spring.rollV + tipRoll * dt) * edgeDrag;
  } else {
    const rollOmega = SPRING_OMEGA * springScale;
    spring.rollV += (rollOmega * rollOmega * (targetRoll - spring.roll) -
      2 * SPRING_ZETA * rollOmega * spring.rollV) * dt;
    if (body.landingBlendS > 0) {
      spring.rollV = landOnPlane(clampTurn(spring.rollV, targetRoll - spring.roll, _landingTurn.halfWidth),
        targetRoll - spring.roll, dt);
    }
  }
  spring.roll += spring.rollV * dt;
}

function updateHullAttitude(
  state: TankState,
  body: RigidBodyState,
  groundedAtStart: boolean,
  targetPitch: number,
  targetRoll: number,
  perch: number,
  landingImpact: number,
  upYAtStart: number,
  dt: number,
  contactPitch: number,
  contactRoll: number,
  drive: DriveStep,
): void {
  // the landing torque always turns the hull toward the ground plane it struck — a rebounding hull (airborne
  // again at the start of this tick) would otherwise read its own attitude as the target and take no torque
  applyLandingAttitudeImpulse(
    state,
    body,
    contactPitch,
    contactRoll,
    landingImpact,
    upYAtStart,
  );
  // a burn ends where the hull meets the ground: the landing takes the attitude and motion it has; the ground refills the
  // flight's boosts (thrust-boosts-279)
  if (groundedAtStart) {
    endBoost(state);
    state._boostsUsed = 0;
  }
  clearThrust(state);
  // a boosted flight turns the hull about its centre of mass (thrust-flips-277): the root, under the tracks, moves so the
  // centre of mass keeps its own path (the 276 spin turned the hull about its root and swung the mass around it)
  const pivot = !groundedAtStart && boostedFlight(state) && _spinFrame !== null;
  if (pivot) comOffset(state, _spinFrame!, _comBefore);
  if (!groundedAtStart || body.tumbling) {
    updateRigidAttitude(state, body, groundedAtStart, landingImpact, dt, drive);
  } else {
    updateSupportedAttitude(state, body, targetPitch, targetRoll, perch, dt);
  }
  if (pivot) {
    comOffset(state, _spinFrame!, _comAfter);
    const dx = _comBefore[0]! - _comAfter[0]!, dy = _comBefore[1]! - _comAfter[1]!, dz = _comBefore[2]! - _comAfter[2]!;
    state.pos.x += dx;
    state.pos.z += dz;
    state.pos.y += dy;
    if (Number.isFinite(state._ride.y)) state._ride.y += dy;
  }
  state.visualPitch = state._spring.pitch;
  state.visualRoll = state._spring.roll;
  updateHullOverturn(state, detMath.cos(state._spring.pitch) * detMath.cos(state._spring.roll));
}

/** A rock corner's ground as the wheels there feel it: as it is within their reach below the hull's track plane, its
 * pull fading to nothing from that reach to twice it (ground the wheels hang over does not pitch the sprung hull). */
function reachableCorner(ground: number, plane: number): number {
  const gap = plane - ground;
  if (gap <= TOUCH_REACH_M) return ground;
  return plane - TOUCH_REACH_M * Math.max(0, 1 - (gap - TOUCH_REACH_M) / TOUCH_REACH_M);
}

/**
 * The static weight transfer of a hull holding still on a grade (physics lane round 5; gauntlet wave 38: "on a
 * 17.9-degree grade the front and rear stations carry about the same travel ... a real tank shows a clear rear-heavy
 * gradient on a slope, with a slight extra squat downhill"; and after the side-slope landing "the hull still leans on the
 * uphill track"). The tracks hold the hull against gravity's component along and across the ground, `along` and
 * `across` (m/s², in the hull's frame), at the ground, under its centre of mass: the moment that leaves (the component
 * times the centre of mass's height) is taken by the springs' pitch and roll stiffness, the heave rate RIDE_OMEGA over
 * the stations along each track (a track's stations spread evenly over its contact: their mean square lever is a third of
 * the half-length squared) and over the two tracks either side. The hull pitches and rolls toward its downhill end and
 * track by that angle (rad; the hold takes it at the rock's visible scale, SUSP_VIS_P / SUSP_VIS_R). The centre of mass
 * stands HOLD_CG_HEIGHT_FRAC of the hull's height over its tracks. Across, the springs bear on the tracks' centre lines
 * (trackCentreHalfGauge, round 8; wave 42: "side-load transfer is about half its physical size"): read at the tracks'
 * outer edges, the roll stiffness was 22 % to 71 % too high (42 % at the fleet's median). Parked facing up a 25-degree
 * grade the medium hull pitches 1.1 degrees further onto its downhill tail, its stations 17 cm apart end to end; on a
 * 20-degree cross slope it rolls 1.1 degrees onto its downhill track, 8.2 cm under the uphill one (0.8 and 5.9 on the
 * outer edges).
 */
const HOLD_CG_HEIGHT_FRAC = 0.45;
/** A track's width as a share of the hull's, for a spec without one (the fleet's median: 13 % to 18 % across it). */
const TRACK_WIDTH_FRAC = 0.16;
/**
 * Half the gauge between the tracks' centre lines (m), where their springs bear: the contact's outer track edge (or half
 * the hull's width) less half the track's width.
 */
function trackCentreHalfGauge(entity: MovementEntity, spec: MovementSpec): number {
  const contact = trackContactOf(entity);
  const outer = contact ? contact.halfWidM : HALF_WID_FRAC * spec.dims.widthM;
  const width = spec.visual?.trackWidthM;
  return Math.max(outer - 0.5 * (width !== undefined && width > 0 ? width : TRACK_WIDTH_FRAC * spec.dims.widthM), 0.5);
}
const _holdTransfer = { dive: 0, roll: 0 };
function holdTransferAngles(
  entity: MovementEntity, spec: MovementSpec, along: number, across: number, out: { dive: number; roll: number },
): void {
  out.dive = 0;
  out.roll = 0;
  if (along === 0 && across === 0) return;
  const contact = trackContactOf(entity);
  const halfLength = contact ? contact.halfLenM : SUPPORT_LEN_FRAC * spec.dims.hullLengthM;
  const halfGauge = trackCentreHalfGauge(entity, spec);
  const height = HOLD_CG_HEIGHT_FRAC * spec.dims.heightM;
  const stiffness = RIDE_OMEGA * RIDE_OMEGA;
  out.dive = along * height / (stiffness * Math.max(halfLength * halfLength / 3, 0.25));
  out.roll = across * height / (stiffness * halfGauge * halfGauge);
}

/**
 * The hold (state._hold, physics lane round 5): the posture the transfer leaves the hull in over its planted tracks, drawn
 * at the rock's visible scale and reached critically damped (HOLD_OMEGA, HOLD_ZETA): it follows the ground's grade, it
 * is no impulse, so a parked hull's attitude is still within a second and a half (rocking at the dive's damping it moved
 * for three, and every snapshot re-sent its row), and the terrain fit's steps on a trench's walls reach it smoothed. It
 * is part of the hull's attitude, not of the rendered rock: the rock is
 * the renderer's (the gun's stabiliser takes it back out of the bore), and a posture held at rest in it put the drawn
 * hull, a fixed bore and every launch mouth off the attitude the authority fires and aims from (a UDES 03 laid 0.69
 * degree off its sight; a ZTZ-100's launch mouth 1 cm off the server's). Off a whole-track seat it joins the seated share
 * (`_holdSeat`), which relaxes at the rock's rate and damping (SUSP_W, SUSP_Z), as the dive joins the rock. Both bleed
 * with the rock on a perch.
 */
const HOLD_OMEGA = 4;
const HOLD_ZETA = 1;
function updateHullHold(state: TankState, pitchTarget: number, rollTarget: number, perch: number, dt: number): void {
  const hold = state._hold;
  hold.pv += (HOLD_OMEGA * HOLD_OMEGA * (pitchTarget - hold.p) - 2 * HOLD_ZETA * HOLD_OMEGA * hold.pv) * dt;
  hold.p += hold.pv * dt;
  hold.rv += (HOLD_OMEGA * HOLD_OMEGA * (rollTarget - hold.r) - 2 * HOLD_ZETA * HOLD_OMEGA * hold.rv) * dt;
  hold.r += hold.rv * dt;
  const seat = state._holdSeat;
  seat.pv += (-SUSP_W * SUSP_W * seat.p - 2 * SUSP_Z * SUSP_W * seat.pv) * dt;
  seat.p += seat.pv * dt;
  seat.rv += (-SUSP_W * SUSP_W * seat.r - 2 * SUSP_Z * SUSP_W * seat.rv) * dt;
  seat.r += seat.rv * dt;
  if (perch <= 0) return;
  const bleed = detMath.exp(-dt * perch * PERCH_SUSP_BLEED);
  hold.p *= bleed;
  hold.pv *= bleed;
  hold.r *= bleed;
  hold.rv *= bleed;
  seat.p *= bleed;
  seat.pv *= bleed;
  seat.r *= bleed;
  seat.rv *= bleed;
}

/**
 * A level landing nods the hull about its centre of mass (physics lane round 5; gauntlet wave 38: "flat landings are
 * perfectly level pistons ... a 55 t hull's centre of mass isn't at its geometric centre (engine aft, turret amidships),
 * so a level drop should nod a little"). The springs stop the fall where they stand, around the middle of the track
 * contact, while the centre of mass (tankMassCenterOffsetM) is a quarter metre aft of it on a rear-engined tank: the
 * landing's impulse turns the hull about its centre of mass by the closing times that offset over the square of its
 * pitch radius of gyration (a box of its length and height), tail down on a rear-engined hull and nose down on a
 * front-engined one. The turn enters the dive (rad/s, before the renderer's amplification, so the rendered nod is the
 * physical one), which carries it on the springs and rocks back past level as it settles: about a degree off a 2 m drop.
 * Only a landing that meets the ground level (within LANDING_NOD_LEVEL_RAD in pitch and roll) and on its stroke nods:
 * one that meets it tilted turns onto it about its first contact (landingTurnRate), which is the larger turn there.
 */
const LANDING_NOD_LEVEL_RAD = 0.05;
function landingNodRate(spec: MovementSpec, closing: number): number {
  if (!(closing > LANDING_STROKE_MIN_MPS)) return 0;
  const offset = tankMassCenterOffsetM(spec);
  if (offset === 0) return 0;
  const rect = tankContactRect(spec);
  const length = 2 * rect.halfLength, height = spec.dims.heightM;
  return -closing * offset / ((length * length + height * height) / 12) / SUSP_VIS_P;
}

function updateSuspensionRock(
  spec: MovementSpec,
  state: TankState,
  hAt: HeightSampler,
  groundedAtStart: boolean,
  poseAcceleration: number,
  landingNod: number,
  perch: number,
  dt: number,
): void {
  const suspension = state._susp;
  // the nod is the dive's (its rate and the rock's total rate alike: the terrain rock does not take it back)
  if (landingNod !== 0) {
    suspension.dv += landingNod;
    suspension.pv += landingNod;
  }
  const acceleration = groundedAtStart
    ? clamp(poseAcceleration, -SUSP_ACCEL_CLAMP, SUSP_ACCEL_CLAMP)
    : 0;
  // (the gravity the tracks hold on a grade is the hull's posture, state._hold, not the rock's: updateHullHold)
  let pitchTarget = acceleration * SUSP_ACCEL_GAIN;
  let rollTarget = 0;
  if (groundedAtStart) {
    const halfLength = SUSP_FIT_LEN * spec.dims.hullLengthM;
    const halfWidth = SUSP_FIT_WID * spec.dims.widthM;
    const forwardX = detMath.sin(state.yaw);
    const forwardZ = detMath.cos(state.yaw);
    const rightX = detMath.cos(state.yaw);
    const rightZ = -detMath.sin(state.yaw);
    const x = state.pos.x;
    const z = state.pos.z;
    // Physics lane (2026-10-03): a corner whose ground lies beyond the wheels' reach below the hull (a ramp's lip, a
    // drop, a trench) hangs free; it does not pitch the sprung hull toward ground it cannot touch. The rock chased the
    // 4 m drop past a launch ramp's lip down to its clamp, the support followed that rendered pitch, and the hull left
    // the lip falling instead of rising at the ramp's rate (the base hid it under a nose-dive that lifted the root).
    // (the root is the hull's seat on its tracks: the dive, which once lifted it, is not part of the support solve, nor is
    // the posture the hull holds over them, state._hold: the rock conforms the seat's attitude, the attitude spring's)
    const seatPitch = state._spring.pitch, seatRoll = state._spring.roll;
    const sinPitch = detMath.sin(seatPitch), sinRoll = detMath.sin(seatRoll);
    const y = state.pos.y;
    const frontLeft = reachableCorner(hAt(x + forwardX * halfLength - rightX * halfWidth,
      z + forwardZ * halfLength - rightZ * halfWidth), y + halfLength * sinPitch - halfWidth * sinRoll);
    const frontRight = reachableCorner(hAt(x + forwardX * halfLength + rightX * halfWidth,
      z + forwardZ * halfLength + rightZ * halfWidth), y + halfLength * sinPitch + halfWidth * sinRoll);
    const rearLeft = reachableCorner(hAt(x - forwardX * halfLength - rightX * halfWidth,
      z - forwardZ * halfLength - rightZ * halfWidth), y - halfLength * sinPitch - halfWidth * sinRoll);
    const rearRight = reachableCorner(hAt(x - forwardX * halfLength + rightX * halfWidth,
      z - forwardZ * halfLength + rightZ * halfWidth), y - halfLength * sinPitch + halfWidth * sinRoll);
    const terrainPitch = detMath.atan2(
      (frontLeft + frontRight - rearLeft - rearRight) * 0.5,
      2 * halfLength,
    );
    const terrainRoll = detMath.atan2(
      (frontRight + rearRight - frontLeft - rearLeft) * 0.5,
      2 * halfWidth,
    );
    const conformance = Math.min(1, Math.abs(state.speed) / SUSP_K_SPEED) *
      SUSP_K_GAIN * (1 - perch);
    // A hull pivoting on an edge under gravity (contactAwareFit's tip, physics lane round 8; motion wave 73, the roof
    // drive-off: "it should start to tip as soon as the centre of mass passes the support edge") turns about the wheels
    // still on it, and the rock conforms nothing about that axis: the corners past the edge hang, those behind it lift off
    // the ground they were on, and read within their reach they pulled the drawn hull back toward that ground. The physics
    // tipped from the moment the centre of mass passed the edge; the rock held the drawn hull 2.4 degrees nose-up against
    // it (5.2 at the drawn scale) until the last wheels left, so it hung level over air and then spun up in free flight
    // as the rock let go (24 to 62 degrees a second rendered, 44 physical).
    const tip = state._terr;
    if (tip.tipPitch === 0) {
      pitchTarget += clamp(
        (terrainPitch - seatPitch) * conformance,
        -SUSP_P_CLAMP,
        SUSP_P_CLAMP,
      );
    }
    if (tip.tipRoll === 0) {
      rollTarget += clamp(
        (terrainRoll - seatRoll) * conformance,
        -SUSP_R_CLAMP,
        SUSP_R_CLAMP,
      );
    }
  }
  // The weight-transfer share of that pitch, the dive or squat (physics lane, 2026-10-03), rides its own spring: the
  // support solve seats the tracks without it, so a braking dive pitches the hull on its suspension over planted tracks
  // — the running gear conforms the road wheels (front compressed, rear drooped) — instead of lifting the tail off flat
  // ground, and it is damped lighter than the terrain rock (DIVE_ZETA), so a hard stop rocks back past level when the
  // tracks stop pulling. The rest of the pitch (the terrain rock) keeps the rock spring.
  const diveTarget = acceleration * SUSP_ACCEL_GAIN;
  let rock = suspension.p - suspension.d;
  let rockV = suspension.pv - suspension.dv;
  rockV += (SUSP_W * SUSP_W * (pitchTarget - diveTarget - rock) - 2 * SUSP_Z * SUSP_W * rockV) * dt;
  rock += rockV * dt;
  // the dive rides its spring without the stops' share, which their own spring returns (implicit: they are stiff)
  let dive = suspension.d - suspension.c;
  let diveV = suspension.dv - suspension.cv;
  const diveZeta = state._ride.stroke > 0 ? LANDING_DIVE_ZETA : DIVE_ZETA;
  diveV += (SUSP_W * SUSP_W * (diveTarget - dive) - 2 * diveZeta * SUSP_W * diveV) * dt;
  dive += diveV * dt;
  if (suspension.c !== 0 || suspension.cv !== 0) {
    suspension.cv = (suspension.cv - STOP_OMEGA * STOP_OMEGA * suspension.c * dt) /
      (1 + 2 * STOP_OMEGA * dt + STOP_OMEGA * STOP_OMEGA * dt * dt);
    suspension.c += suspension.cv * dt;
    if (Math.abs(suspension.c) < 1e-7 && Math.abs(suspension.cv) < 1e-6) {
      suspension.c = 0;
      suspension.cv = 0;
    }
  }
  suspension.d = dive + suspension.c;
  suspension.dv = diveV + suspension.cv;
  suspension.p = rock + suspension.d;
  suspension.pv = rockV + suspension.dv;
  suspension.rv += (SUSP_W * SUSP_W * (rollTarget - suspension.r) -
    2 * SUSP_Z * SUSP_W * suspension.rv) * dt;
  suspension.r += suspension.rv * dt;
  if (perch <= 0) return;
  const bleed = detMath.exp(-dt * perch * PERCH_SUSP_BLEED);
  suspension.p *= bleed;
  suspension.pv *= bleed;
  suspension.r *= bleed;
  suspension.rv *= bleed;
  suspension.d *= bleed;
  suspension.dv *= bleed;
  suspension.c *= bleed;
  suspension.cv *= bleed;
}

/**
 * The dive pitches the hull over its tracks only as far as its suspension travels (physics lane, 2026-10-03): the
 * lifting end's wheels droop to keep its track on the ground and the sinking end's compress, each within its stop. A
 * hull already hanging on drooped tracks over a crest, or bottomed on a landing, has no travel left to pitch into, so
 * the dive saturates there (the support solve never saw the dive). With the whole dive riding over the support the
 * rigid track ran 6 cm past its droop over an egg-crate field. The posture held on a grade (state._hold) is limited the
 * same way, first, and the dive takes the travel it leaves. What the travel no longer holds the bump stops take
 * (SuspensionRockState.c, round 8): the dive is cut to the travel at once, as before, and the drawn hull gives the
 * excess up over the stops' spring (STOP_OMEGA) instead of in the same frame.
 */
function limitDiveToTravel(entity: MovementEntity, spec: MovementSpec, state: TankState): void {
  const suspension = state._susp;
  const hold = state._hold;
  if (suspension.d === 0 && hold.p === 0 && hold.r === 0) return;
  const ride = state._ride;
  const hang = Number.isFinite(ride.supportY) ? ride.y - ride.supportY : RIDE_DROOP_M;
  const contact = trackContactOf(entity);
  const lever = contact
    ? contact.halfLenM + Math.abs(contact.zCenterM || 0)
    : SUPPORT_LEN_FRAC * spec.dims.hullLengthM;
  const travel = Math.max(0, Math.min(RIDE_DROOP_M - hang, RIDE_COMPRESSION_M + hang));
  // the posture held on a grade (physics lane round 5) pitches and rolls the hull over its tracks the same way, about
  // their length and about half the gauge between their centre lines, where the road wheels ride (round 8)
  const pitchLimit = detMath.asin(Math.min(1, travel / lever));
  const rollLimit = detMath.asin(Math.min(1, travel / trackCentreHalfGauge(entity, spec)));
  if (hold.p > pitchLimit || hold.p < -pitchLimit) {
    hold.p = clamp(hold.p, -pitchLimit, pitchLimit);
    if (hold.pv * hold.p > 0) hold.pv = 0;
  }
  if (hold.r > rollLimit || hold.r < -rollLimit) {
    hold.r = clamp(hold.r, -rollLimit, rollLimit);
    if (hold.rv * hold.r > 0) hold.rv = 0;
  }
  const dive = suspension.d - suspension.c;
  if (dive === 0) return;
  const upper = (pitchLimit - hold.p) / SUSP_VIS_P;
  const lower = (-pitchLimit - hold.p) / SUSP_VIS_P;
  const excess = dive > upper ? dive - upper : dive < lower ? dive - lower : 0;
  if (excess === 0) return;
  // the stops take the excess, and the dive's rate into them, from the dive: the drawn rock keeps both as their share
  suspension.c += excess;
  const diveV = suspension.dv - suspension.cv;
  if (diveV * excess > 0) suspension.cv += diveV;
}

/** Where guardDepthAt last read the ground (world x, z). */
let _guardGroundX = 0;
let _guardGroundZ = 0;
/** The ground over (+) or under (−) one end guard's height at an attitude (the reachable ground: beginReachableGround). */
function guardDepthAt(guards: readonly number[], index: number, state: TankState, pitch: number, roll: number): number {
  const cosRoll = detMath.cos(roll), sinRoll = detMath.sin(roll);
  const cosNegPitch = detMath.cos(-pitch), sinNegPitch = detMath.sin(-pitch);
  const localX = guards[index], localY = guards[index + 1], localZ = guards[index + 2];
  const rolledX = localX * cosRoll - localY * sinRoll;
  const rolledY = localX * sinRoll + localY * cosRoll;
  const pitchedZ = rolledY * sinNegPitch + localZ * cosNegPitch;
  const cosYaw = detMath.cos(state.yaw), sinYaw = detMath.sin(state.yaw);
  const worldX = state.pos.x + rolledX * cosYaw + pitchedZ * sinYaw;
  const worldZ = state.pos.z - rolledX * sinYaw + pitchedZ * cosYaw;
  _guardGroundX = worldX; _guardGroundZ = worldZ;
  return reachableGroundAt(worldX, worldZ) - (state.pos.y + rolledY * cosNegPitch - localZ * sinNegPitch);
}

/**
 * The drawn hull's ends rest on the ground (physics lane round 8). The posture the hull holds over its tracks
 * (state._hold) and the dive (SuspensionRockState.d) turn the drawn hull over its seated tracks about its root, and past
 * the tracks' ends its overhang, the tail or the nose, swings down by its reach times that turn. The support solve holds
 * the end shell (hullEndGuards) out of the ground at the tracks' seat; where the turn would take an end into it, the end
 * rests on the ground instead: the posture and the dive keep the share of their turn that brings it down to the ground,
 * and their rates into it stop, as a bump stop's would. The host's support line of 0.9 x the hull's length reached past
 * the real tracks and kept the overhang clear; on the tracks the drawn model has (solo play's all along), a BMP-2 holding
 * its posture at a wall's foot drew its tail 18 cm into the ground.
 */
function restDrawnEndsOnGround(
  spec: MovementSpec,
  state: TankState,
  hAt: HeightSampler,
  terrainAt: HeightSampler,
  seatPitch: number,
  seatRoll: number,
  dt: number,
): void {
  const hold = state._hold;
  const suspension = state._susp;
  const turnPitch = hold.p + suspension.d * SUSP_VIS_P;
  const turnRoll = hold.r;
  if (turnPitch === 0 && turnRoll === 0) return;
  const guards = hullEndGuards(spec);
  if (!guards) return;
  beginReachableGround(hAt, terrainAt, state);
  let share = 1;
  for (let index = 0; index + 2 < guards.length; index += 3) {
    const drawn = guardDepthAt(guards, index, state, seatPitch + turnPitch, seatRoll + turnRoll);
    if (!(drawn > 0)) continue;
    const seated = guardDepthAt(guards, index, state, seatPitch, seatRoll);
    const keep = seated >= 0 ? 0 : -seated / (drawn - seated);
    if (keep < share) share = keep;
  }
  if (!(share < 1)) return;
  // (the parity iteration: at once, the drawn pitch jumped by the whole turn the rest took, up to two degrees in a step;
  // on the ground it gives way at most REST_STEP_RAD a step, its rates into the ground stopped at once; in flight, where
  // the end meeting the ground is a landing, at once as before)
  const drawnTurn = Math.abs(turnPitch) + Math.abs(turnRoll);
  if (state.grounded !== false && drawnTurn * (1 - share) > REST_STEP_RAD) share = 1 - REST_STEP_RAD / drawnTurn;
  hold.p *= share;
  hold.r *= share;
  if (hold.pv * turnPitch > 0) hold.pv = 0;
  if (hold.rv * turnRoll > 0) hold.rv = 0;
  // the dive and the stops' share inside it alike; the rock (the tracks' seat) is untouched
  const dive = suspension.d - suspension.c;
  let diveV = suspension.dv - suspension.cv;
  suspension.c *= share;
  if (suspension.cv * turnPitch > 0) suspension.cv = 0;
  if (diveV * turnPitch > 0) diveV = 0;
  const d = dive * share + suspension.c;
  const dv = diveV + suspension.cv;
  suspension.p += d - suspension.d;
  suspension.pv += dv - suspension.dv;
  suspension.d = d;
  suspension.dv = dv;
  // what the eased turn has not yet given leaves the drawn end in the ground: the root rests it on the ground (only that
  // share: an end the seat itself leaves in the ground is the support solve's)
  const leftPitch = hold.p + suspension.d * SUSP_VIS_P;
  const leftRoll = hold.r;
  let residual = 0, onRecord = false;
  for (let index = 0; index + 2 < guards.length; index += 3) {
    const drawn = guardDepthAt(guards, index, state, seatPitch + leftPitch, seatRoll + leftRoll);
    if (!(drawn > residual)) continue;
    const x = _guardGroundX, z = _guardGroundZ;
    const extra = drawn - Math.max(0, guardDepthAt(guards, index, state, seatPitch, seatRoll));
    if (extra > residual) { residual = extra; onRecord = hAt(x, z) > terrainAt(x, z) + 1e-4; }
  }
  // (physics stream, 2026-10-13) an end resting on a record's top — a stone's drawn surface, which a turned end can reach
  // across its edge up to the hull's climb over the ground beside it — is climbed onto at the climb's pace (EDGE_CLIMB_*),
  // as the tracks are: lifting the root by the whole depth at once threw a reversing T-90M 0.93 m up a boulder's flank
  // in one step
  if (onRecord) residual = Math.min(residual, EDGE_CLIMB_BASE_M + EDGE_CLIMB_GRADE * Math.max(Math.abs(state.speed), _climbPaceMps) * dt);
  if (residual > 0) {
    state.pos.y += residual;
    state._ride.y += residual;
  }
}

function resetSupportSamples(
  spec: MovementSpec,
  state: TankState,
  contact: MovementContactGeometry | null | undefined,
  pitch: number,
  roll: number,
): SupportSamples {
  const samples = _supportSamples;
  samples.halfLength = contact
    ? contact.halfLenM
    : SUPPORT_LEN_FRAC * spec.dims.hullLengthM;
  samples.centerZ = contact?.zCenterM ?? 0;
  samples.lineCount = Math.min(
    SUPPORT_MAX_N,
    Math.max(5, Math.ceil((2 * samples.halfLength) / SUPPORT_SPACING_M) + 1),
  );
  samples.step = (2 * samples.halfLength) / (samples.lineCount - 1);
  samples.cosYaw = detMath.cos(state.yaw);
  samples.sinYaw = detMath.sin(state.yaw);
  samples.cosNegPitch = detMath.cos(-pitch);
  samples.sinNegPitch = detMath.sin(-pitch);
  samples.cosRoll = detMath.cos(roll);
  samples.sinRoll = detMath.sin(roll);
  samples.sinPitch = detMath.sin(pitch);
  samples.cosPitch = detMath.cos(pitch);
  // Impact physics (2026-09-25, "bodies stop cleanly"): the settle residuals are measured against the pure
  // least-squares fit, not against last tick's pitch WITH its settle correction — measured against the latter, a
  // hull parked on a plane read its own previous correction as a residual trend, corrected the other way, and the
  // attitude spring chased a target that flipped ±0.4° at ~1 Hz for good (5 mm of height chatter on a 15° grade).
  samples.fitSinPitch = detMath.sin(state._terr.fitPitch);
  samples.fitCosPitch = detMath.cos(state._terr.fitPitch);
  samples.fitSinRoll = detMath.sin(state._terr.roll);
  samples.fitCosRoll = detMath.cos(state._terr.roll);
  samples.worldX = state.pos.x;
  samples.worldZ = state.pos.z;
  samples.worldY = state.pos.y;
  samples.zHalf = 0.25 * samples.halfLength;
  samples.sumHeightZ = 0;
  samples.sumZZ = 0;
  samples.sumLeft = 0;
  samples.sumRight = 0;
  samples.sideCount = 0;
  samples.outerMax = -Infinity;
  samples.bodyTop = -Infinity;
  samples.bodyBand = state._body.bodyRest ? BODY_REST_BAND_M : 0;
  samples.bodyEnds = 0;
  _bandCount = 0;
  samples.outerX = 0;
  samples.outerZ = 0;
  samples.settleDeficitSum = 0;
  samples.deficitCount = 0;
  samples.deepestZ = 0;
  samples.settleOuterMax = -Infinity;
  samples.frontMax = -Infinity;
  samples.frontZ = samples.halfLength;
  samples.rearMax = -Infinity;
  samples.rearZ = -samples.halfLength;
  samples.fanMax = -Infinity;
  samples.bellyMax = -Infinity;
  samples.panY = contact?.panYM ? contact.panYM - 0.015 : null;
  samples.fitCount = 0;
  samples.bedCount = 0;
  samples.wrapMax = -Infinity;
  samples.fanTouchLeftX = Infinity;
  samples.fanTouchRightX = Infinity;
  samples.innerCount = 0;
  samples.bellyTouchMinX = Infinity;
  samples.bellyTouchMaxX = -Infinity;
  samples.bottomLift = 0;
  return samples;
}

function sampleTrackWrapEnds(
  samples: SupportSamples,
  contact: MovementContactGeometry | null | undefined,
  hAt: HeightSampler,
  localX: number,
  gearBottomY: number,
): void {
  if (!contact?.endRise) return;
  for (let end = 0; end < 2; end++) {
    const localZ = end === 0
      ? samples.centerZ + samples.halfLength + contact.endRise.dzM
      : samples.centerZ - samples.halfLength - contact.endRise.dzM;
    const rise = end === 0 ? contact.endRise.frontM : contact.endRise.rearM;
    const localY = gearBottomY + rise;
    const rolledX = localX * samples.cosRoll - localY * samples.sinRoll;
    const rolledY = localX * samples.sinRoll + localY * samples.cosRoll;
    const pitchedZ = rolledY * samples.sinNegPitch + localZ * samples.cosNegPitch;
    const terrainY = hAt(
      samples.worldX + rolledX * samples.cosYaw + pitchedZ * samples.sinYaw,
      samples.worldZ - rolledX * samples.sinYaw + pitchedZ * samples.cosYaw,
    );
    const deficit = terrainY - ((localX * samples.sinRoll +
      localY * samples.cosRoll) * samples.cosPitch + localZ * samples.sinPitch);
    if (deficit > samples.outerMax) samples.outerMax = deficit;
    if (deficit > samples.wrapMax) samples.wrapMax = deficit;
  }
}

/** Record a track-contact station for the springs' seat (trackSpringSeat). */
function recordBedStation(samples: SupportSamples, localX: number, localZ: number, deficit: number): void {
  if (samples.bedCount >= BED_MAX) return;
  _bedX[samples.bedCount] = localX;
  _bedZ[samples.bedCount] = localZ;
  _bedD[samples.bedCount++] = deficit;
}

function sampleOuterTrackLines(
  samples: SupportSamples,
  contact: MovementContactGeometry | null | undefined,
  hAt: HeightSampler,
  halfWidth: number,
  gearBottomY: number,
): void {
  const renderedBottomLift = gearBottomY * samples.cosRoll * samples.cosPitch;
  const fittedBottomLift = gearBottomY * samples.fitCosRoll * samples.fitCosPitch;
  samples.bottomLift = renderedBottomLift;
  for (let side = -1; side <= 1; side += 2) {
    const localX = side * halfWidth;
    const rolledX = localX * samples.cosRoll - gearBottomY * samples.sinRoll;
    const rolledY = localX * samples.sinRoll + gearBottomY * samples.cosRoll;
    for (let index = 0; index < samples.lineCount; index++) {
      const centeredZ = -samples.halfLength + index * samples.step;
      const localZ = samples.centerZ + centeredZ;
      const pitchedZ = rolledY * samples.sinNegPitch + localZ * samples.cosNegPitch;
      const terrainY = hAt(
        samples.worldX + rolledX * samples.cosYaw + pitchedZ * samples.sinYaw,
        samples.worldZ - rolledX * samples.sinYaw + pitchedZ * samples.cosYaw,
      );
      samples.sumHeightZ += terrainY * centeredZ;
      samples.sumZZ += centeredZ * centeredZ;
      if (side < 0) samples.sumLeft += terrainY;
      else samples.sumRight += terrainY;
      samples.sideCount += 1;

      const deficit = terrainY - (localX * samples.sinRoll * samples.cosPitch +
        renderedBottomLift + localZ * samples.sinPitch);
      if (deficit > samples.outerMax) {
        samples.outerMax = deficit;
        samples.outerX = localX;
        samples.outerZ = localZ;
      }
      recordBedStation(samples, localX, localZ, deficit);
      const record = samples.fitCount++;
      _fitZ[record] = centeredZ;
      _fitX[record] = localX;
      _fitH[record] = terrainY;
      _fitD[record] = deficit;
      const fittedDeficit = terrainY - (localX * samples.fitSinRoll * samples.fitCosPitch +
        fittedBottomLift + localZ * samples.fitSinPitch);
      if (fittedDeficit > samples.settleOuterMax) {
        samples.settleOuterMax = fittedDeficit;
        samples.deepestZ = centeredZ;
      }
      if (centeredZ < -samples.zHalf && fittedDeficit > samples.rearMax) {
        samples.rearMax = fittedDeficit;
        samples.rearZ = centeredZ;
      } else if (centeredZ > samples.zHalf && fittedDeficit > samples.frontMax) {
        samples.frontMax = fittedDeficit;
        samples.frontZ = centeredZ;
      }
      samples.settleDeficitSum += fittedDeficit;
      samples.deficitCount += 1;
    }
    sampleTrackWrapEnds(samples, contact, hAt, localX, gearBottomY);
  }
}

function sampleSupportFanSide(
  samples: SupportSamples,
  contact: MovementContactGeometry | null | undefined,
  hAt: HeightSampler,
  halfWidth: number,
  gearBottomY: number,
  line: (typeof SUPPORT_FAN)[number],
  side: number,
  stride: number,
): void {
  const localY = line.yOff > 0 && samples.panY !== null
    ? samples.panY
    : line.yOff + gearBottomY;
  const localX = side * halfWidth * line.f;
  const rolledX = localX * samples.cosRoll - localY * samples.sinRoll;
  const rolledY = localX * samples.sinRoll + localY * samples.cosRoll;
  const renderedLift = (localX * samples.sinRoll +
    localY * samples.cosRoll) * samples.cosPitch;
  const fittedLift = (localX * samples.fitSinRoll +
    localY * samples.fitCosRoll) * samples.fitCosPitch;
  for (let index = 0; index < samples.lineCount; index += stride) {
    const localZ = samples.centerZ + (index === samples.lineCount - 2
      ? samples.halfLength
      : -samples.halfLength + index * samples.step);
    const pitchedZ = rolledY * samples.sinNegPitch + localZ * samples.cosNegPitch;
    const terrainY = hAt(
      samples.worldX + rolledX * samples.cosYaw + pitchedZ * samples.sinYaw,
      samples.worldZ - rolledX * samples.sinYaw + pitchedZ * samples.cosYaw,
    );
    const deficit = terrainY - (renderedLift + localZ * samples.sinPitch);
    if (samples.innerCount < INNER_MAX) {
      _innerX[samples.innerCount] = localX;
      _innerZ[samples.innerCount] = localZ - samples.centerZ;
      _innerH[samples.innerCount++] = terrainY;
    }
    if (line.yOff === 0) {
      if (deficit > samples.fanMax) samples.fanMax = deficit;
      recordBedStation(samples, localX, localZ, deficit);
      if (deficit >= samples.outerMax - TOUCH_REACH_M) {
        const reach = Math.abs(localX);
        if (side < 0) { if (reach < samples.fanTouchLeftX) samples.fanTouchLeftX = reach; }
        else if (reach < samples.fanTouchRightX) samples.fanTouchRightX = reach;
      }
      samples.settleDeficitSum += terrainY -
        (fittedLift + localZ * samples.fitSinPitch);
      samples.deficitCount += 1;
    } else {
      if (deficit > samples.bellyMax) samples.bellyMax = deficit;
      // ground under the floor at the tracks' level (within the droop's reach of their contact) carries the floor (the
      // belly sample's ground read against the track bottom's plane)
      if (deficit + (localY - gearBottomY) * samples.cosRoll * samples.cosPitch >= samples.outerMax - TOUCH_REACH_M) {
        if (localX < samples.bellyTouchMinX) samples.bellyTouchMinX = localX;
        if (localX > samples.bellyTouchMaxX) samples.bellyTouchMaxX = localX;
      }
    }
  }
  if (line.yOff === 0) sampleTrackWrapEnds(samples, contact, hAt, localX, gearBottomY);
}

function sampleSupportFan(
  samples: SupportSamples,
  contact: MovementContactGeometry | null | undefined,
  hAt: HeightSampler,
  halfWidth: number,
  gearBottomY: number,
  rigidGear: boolean,
): void {
  const stride = rigidGear ? 1 : 2;
  for (const line of SUPPORT_FAN) {
    const sideCount = line.f === 0 ? 1 : 2;
    for (let sideIndex = 0; sideIndex < sideCount; sideIndex++) {
      sampleSupportFanSide(
        samples,
        contact,
        hAt,
        halfWidth,
        gearBottomY,
        line,
        sideIndex === 0 ? -1 : 1,
        stride,
      );
    }
  }
}

function fallbackRigidBodySupport(
  spec: MovementSpec,
  samples: SupportSamples,
  hAt: HeightSampler,
  gearBottomY: number,
): number {
  const halfLength = spec.dims.hullLengthM * 0.5;
  const halfWidth = spec.dims.widthM * 0.5;
  const topY = Math.max(spec.dims.heightM, gearBottomY + 0.8);
  let supportY = -Infinity;
  for (let yIndex = 0; yIndex < 2; yIndex++) {
    const localY = yIndex === 0 ? gearBottomY : topY;
    for (let xSign = -1; xSign <= 1; xSign += 2) {
      const localX = xSign * halfWidth;
      const rolledX = localX * samples.cosRoll - localY * samples.sinRoll;
      const rolledY = localX * samples.sinRoll + localY * samples.cosRoll;
      for (let zSign = -1; zSign <= 1; zSign += 2) {
        const localZ = zSign * halfLength;
        const pitchedZ = rolledY * samples.sinNegPitch + localZ * samples.cosNegPitch;
        const terrainY = hAt(
          samples.worldX + rolledX * samples.cosYaw + pitchedZ * samples.sinYaw,
          samples.worldZ - rolledX * samples.sinYaw + pitchedZ * samples.cosYaw,
        );
        const deficit = terrainY -
          (rolledY * samples.cosPitch + localZ * samples.sinPitch);
        if (deficit > supportY) supportY = deficit;
      }
    }
  }
  return supportY;
}

function rigidBodySupport(
  spec: MovementSpec,
  state: TankState,
  samples: SupportSamples,
  hAt: HeightSampler,
  gearBottomY: number,
  includeRigidBody: boolean,
): number {
  if (!includeRigidBody) return -Infinity;
  const contact = spec.armor?.bodyContactPoints;
  if (!contact?.hull || contact.hull.length < 3) {
    return fallbackRigidBodySupport(spec, samples, hAt, gearBottomY);
  }
  let supportY = pointCloudSupportY(
    contact.hull,
    hAt,
    samples.worldX,
    samples.worldZ,
    samples.cosYaw,
    samples.sinYaw,
    samples.cosNegPitch,
    samples.sinNegPitch,
    samples.cosRoll,
    samples.sinRoll,
  );
  if (!contact.turret || contact.turret.length < 3) return supportY;
  const turretPivot = spec.armor?.turretPivot;
  const turretYaw = state.turretYaw || 0;
  const turretSupport = pointCloudSupportY(
    contact.turret,
    hAt,
    samples.worldX,
    samples.worldZ,
    samples.cosYaw,
    samples.sinYaw,
    samples.cosNegPitch,
    samples.sinNegPitch,
    samples.cosRoll,
    samples.sinRoll,
    detMath.cos(turretYaw),
    detMath.sin(turretYaw),
    turretPivot?.[0] ?? 0,
    turretPivot?.[1] ?? 0,
    turretPivot?.[2] ?? 0,
  );
  if (turretSupport > supportY) supportY = turretSupport;
  return supportY;
}

/** Below this RMS residual the samples' ground is one plane (a 0.6 m step under the hull leaves 0.15 m). */
const PLANAR_RESIDUAL_M = 0.12;
/** Over this RMS rise of the ground between the outer lines over their plane the ground is a crest, not one face. */
const PLANAR_CREST_M = 0.3;

/**
 * True when the ground under every outer-line sample lies on one plane within PLANAR_RESIDUAL_M and the ground between
 * the lines (the wheel-run fan and belly samples) does not stand over it by PLANAR_CREST_M.
 */
function groundIsPlanar(count: number, innerCount: number): boolean {
  if (count < 4) return false;
  let sz = 0, sx = 0, sh = 0;
  for (let i = 0; i < count; i++) { sz += _fitZ[i]; sx += _fitX[i]; sh += _fitH[i]; }
  const mz = sz / count, mx = sx / count, mh = sh / count;
  let czz = 0, cxx = 0, czx = 0, czh = 0, cxh = 0, chh = 0;
  for (let i = 0; i < count; i++) {
    const z = _fitZ[i] - mz, x = _fitX[i] - mx, h = _fitH[i] - mh;
    czz += z * z; cxx += x * x; czx += z * x; czh += z * h; cxh += x * h; chh += h * h;
  }
  const det = czz * cxx - czx * czx;
  if (!(det > 1e-9)) return false;
  const a = (czh * cxx - cxh * czx) / det, b = (cxh * czz - czh * czx) / det;
  // (physics stream F4, 2026-10-13) a plane steeper than a wall (WALL_GRADE_FULL) is no ground a hull lies on: two track
  // lines either side of a roof's edge, one on the roof and one 7.5 m down the mansard under it, are always coplanar,
  // and the hull, its centre of mass a metre and a half inside the edge, rolled toward the 64-degree "face" between them
  if (a * a + b * b > WALL_GRADE_FULL * WALL_GRADE_FULL) return false;
  const residual = (chh - a * czh - b * cxh) / count;
  if (!(residual < PLANAR_RESIDUAL_M * PLANAR_RESIDUAL_M)) return false;
  // (physics stream F6, 2026-10-14; Urban's flat roofs) the two outer lines alone always span a plane across the hull:
  // one on a roof and one over the yard 5 m under its edge read a 62-degree "face", the hull's centre of mass a metre
  // inside the edge, and the attitude spring rolled it toward the face at 15 rad/s and threw it off the roof at 7 m/s.
  // Ground between them that stands over their plane (the roof under the inner fan and the belly) is the crest of an
  // edge the hull straddles, not one face: the contact-aware fit takes it
  let crest = 0;
  for (let i = 0; i < innerCount; i++) {
    const over = _innerH[i] - (mh + a * (_innerZ[i] - mz) + b * (_innerX[i] - mx));
    if (over > 0) crest += over * over;
  }
  return !(crest > PLANAR_CREST_M * PLANAR_CREST_M * innerCount);
}

/** A hull this slow and turning this little stands at rest on its contacts (updateTerrainFitAndPerch's latch). */
const REST_FIT_SPEED_MPS = 0.05;
const REST_FIT_YAW_RATE = 0.02;
const FIT_ALL_LOADED = 0;
const FIT_PARTIAL = 1;
const FIT_NONE_LOADED = 2;
const _contactFit = { pitch: 0, roll: 0, tipPitch: 0, tipRoll: 0, edge: false };

/**
 * The plane through the loaded outer-line samples only (see TOUCH_REACH_M) and the gravity tip of a centre of mass
 * that overhangs them. Returns FIT_ALL_LOADED when every sample carries load (the caller keeps the full fit, bit for
 * bit), FIT_NONE_LOADED when none does (the hull is leaving the ground: the previous plane stands), else FIT_PARTIAL
 * with _contactFit filled. Hull-local: z forward from the contact centre (the centre of mass), x right.
 */
/**
 * The attitude that lays the hull's track plane on the ground its samples read (physics lane round 3; gauntlet wave 23,
 * the slope strip: "the downhill rear stations are the most extended ... and the uphill front ones the most compressed").
 * The samples sit at hull-local stations, so the ground rises sin(pitch) per local metre under a hull lying on it (the
 * support solve's plane: z sin(pitch) + x sin(roll) cos(pitch)); the arctangent of that rise read tan(grade) cos(pitch),
 * and the hull lay flatter than its ground: 0.2 degree on a 15-degree face, 1 on 25, 5 on 45, its downhill end hanging
 * up to 12 cm over a 25-degree face.
 */
/**
 * (physics stream F5, 2026-10-14) The rise the samples read is the sine of the plane's pitch only for a hull already lying
 * on it: a sample a hull-local metre ahead sits cos(pitch) of a metre ahead, so a hull flatter than steep ground reads more
 * rise than any plane has (a hull set level on Airfield's 57-degree hangar vault read 1.54 a metre as a 90-degree plane,
 * its springs snapped it 70 degrees nose-down at 12 rad/s, past the vault, and it turned over onto its back). Up to
 * FIT_EXACT_FROM of rise a metre (a hull lying on 44 degrees) the fit is the sine's, bit for bit; from FIT_EXACT_FULL it is
 * the plane's own grade, the rise over that cosine (and across, the cross grade over the roll's cosine less the grade
 * along that a rolled and pitched station picks up), blended between.
 */
function planePitch(risePerZ: number, samples: SupportSamples): number {
  const sine = detMath.asin(clamp(risePerZ, -1, 1));
  const w = exactShare(risePerZ);
  if (w === 0) return sine;
  // (a hull turned past 90 degrees reads its rise over a negative cosine: the plane's own grade still)
  const exact = detMath.atan(risePerZ / samples.cosNegPitch);
  return Number.isFinite(exact) ? sine + w * (exact - sine) : sine;
}
function planeRoll(risePerX: number, pitch: number, samples: SupportSamples): number {
  const cosPitch = detMath.cos(pitch);
  const read = risePerX / Math.max(cosPitch, 0.1);
  const sine = detMath.asin(clamp(read, -1, 1));
  const w = exactShare(read);
  if (w === 0) return sine;
  // the cross grade: the rise per local metre across less the grade along the heading its station's forward lean picks up
  const across = (risePerX - detMath.tan(pitch) * samples.sinRoll * samples.sinNegPitch) / samples.cosRoll;
  const exact = detMath.atan(across * cosPitch);
  return Number.isFinite(exact) ? sine + w * (exact - sine) : sine;
}
/** The exact plane's share of the fit for a read of `rise` (0 up to FIT_EXACT_FROM, 1 from FIT_EXACT_FULL). */
function exactShare(rise: number): number {
  const a = Math.abs(rise);
  return a <= FIT_EXACT_FROM ? 0 : a >= FIT_EXACT_FULL ? 1 : (a - FIT_EXACT_FROM) / (FIT_EXACT_FULL - FIT_EXACT_FROM);
}
const FIT_EXACT_FROM = 0.7;
const FIT_EXACT_FULL = 0.95;
/**
 * The grade the drivetrain feels on ground the hull lies on at `pitch`. Its climb, grip and slide were calibrated while
 * the attitude fit read the arctangent of the rise per hull-local metre and the two-point settle carried it half way back
 * to the grade, and the drivetrain keeps that reading now that the hull lies on its plane (within 0.2 degree of it up to
 * 45 degrees): 24.0 degrees on a 25-degree face, 28.3 on 30, 40.1 on 45. The grade's turn of the travel keeps its reading
 * likewise, the rise per hull-local metre (`gradeRise`).
 */
export function feltGrade(pitch: number): number {
  return 0.5 * (pitch + detMath.atan(detMath.sin(pitch)));
}
function gradeRise(state: TankState): number {
  return detMath.sin(state._terr.fitPitch);
}

/** How far past the end of its tracks a hull looks for the ground coming back up from a drop it drives toward (m), and
 * the step it looks at: an assault trench's top width, 8 m, and a metre. */
const DROP_RETURN_M = 9;
const DROP_RETURN_STEP_M = 1.5;
/**
 * A drop ahead that the ground comes back up from within the hull's reach of its track line, inside DROP_RETURN_M of the
 * end it drives toward (a trench, a ditch: physics lane round 7, ruling 2). The plane fit keeps a dropped sample's full
 * weight down to DROP_NEAR_M below the loaded line, so a hull nosing over a trench's near wall pitched toward ground its
 * tracks did not touch (14-16 degrees at 9-11 m/s, three times the 5 degrees gravity tips it by before its tail leaves
 * the lip), reached the far wall with its nose low and was lifted up it a quarter metre a step. A face that falls away
 * and does not come back (a flank, a cliff, a kicker's back) keeps that lean: a hull running over a crest onto one
 * follows it, as the fall-damage receipts measure.
 */
function dropReturns(state: TankState, samples: SupportSamples, top: number, loadedFront: number, loadedRear: number): boolean {
  const travel = state.speed > TIP_TRAVEL_MPS ? 1 : state.speed < -TIP_TRAVEL_MPS ? -1 : 0;
  if (travel === 0) return false;
  let dropFront = -Infinity, dropRear = Infinity;
  for (let i = 0; i < samples.fitCount; i++) {
    if (top - _fitD[i] < DROP_FAR_M) continue;
    if (_fitZ[i] > dropFront) dropFront = _fitZ[i];
    if (_fitZ[i] < dropRear) dropRear = _fitZ[i];
  }
  // only a drop at the end the hull drives toward: one behind it, or under its middle, it has crossed or spans
  if (travel > 0 ? !(dropFront > loadedFront) : !(dropRear < loadedRear)) return false;
  const groundAt = _reachBaseH;
  if (!groundAt) return false;
  const reach = top - TOUCH_REACH_M;
  for (let step = DROP_RETURN_STEP_M; step <= DROP_RETURN_M; step += DROP_RETURN_STEP_M) {
    const localZ = samples.centerZ + travel * (samples.halfLength + step);
    const pitchedZ = localZ * samples.cosNegPitch;
    const ground = groundAt(samples.worldX + pitchedZ * samples.sinYaw, samples.worldZ + pitchedZ * samples.cosYaw);
    if (ground - (samples.bottomLift + localZ * samples.sinPitch) >= reach) return true;
  }
  return false;
}

function contactAwareFit(
  spec: MovementSpec,
  state: TankState,
  samples: SupportSamples,
  halfWidth: number,
  gravityScale: number,
): number {
  const top = samples.bodyTop > samples.outerMax ? samples.bodyTop : samples.outerMax;
  let n = 0, wsum = 0, sz = 0, sx = 0, sh = 0, szz = 0, sxx = 0, szx = 0, szh = 0, sxh = 0;
  let zMin = Infinity, zMax = -Infinity, left = 0, right = 0, faded = 0, deepest = 0;
  for (let i = 0; i < samples.fitCount; i++) {
    const gap = top - _fitD[i];
    if (gap > deepest) deepest = gap;
    // the edge a hull tips about is where its tracks still touch (the droop's reach), not where the fit still weighs
    if (gap <= TOUCH_REACH_M) {
      if (_fitZ[i] < zMin) zMin = _fitZ[i];
      if (_fitZ[i] > zMax) zMax = _fitZ[i];
    }
    if (gap >= DROP_FAR_M) continue;
    const w = gap <= DROP_NEAR_M ? 1 : (DROP_FAR_M - gap) / (DROP_FAR_M - DROP_NEAR_M);
    if (w < 1) faded++;
    const z = _fitZ[i], x = _fitX[i], h = _fitH[i];
    n++; wsum += w; sz += w * z; sx += w * x; sh += w * h; szz += w * z * z; sxx += w * x * x;
    szx += w * z * x; szh += w * z * h; sxh += w * x * h;
    if (w >= 0.5) {
      if (x < 0) left++; else right++;
    }
  }
  // uneven ground the tracks bridge (nothing hangs past DROP_FAR_M) keeps the full fit, bit for bit as before
  if ((n === samples.fitCount && faded === 0) || deepest < DROP_FAR_M) return FIT_ALL_LOADED;
  // Ground that is one plane under the whole hull (a face it hangs over at one end, a slope it is turning onto) is the
  // plane it settles on, not an edge to tip over: a hull set level on a 48-degree face read the face's far end as a drop
  // and tipped onto it for a second instead of lying on it (impactPhysics' slide).
  if (groundIsPlanar(samples.fitCount, samples.innerCount)) return FIT_ALL_LOADED;
  if (dropReturns(state, samples, top, zMax, zMin)) {
    // a drop the ground comes back up from (round 7): the plane lies on the samples the tracks can carry, within
    // their reach of the loaded line and fading to nothing at twice it, and the hull goes over the drop level until its
    // centre of mass overhangs the edge (the tip below)
    n = 0; wsum = 0; sz = 0; sx = 0; sh = 0; szz = 0; sxx = 0; szx = 0; szh = 0; sxh = 0; left = 0; right = 0; faded = 0;
    for (let i = 0; i < samples.fitCount; i++) {
      const gap = top - _fitD[i];
      if (gap >= 2 * TOUCH_REACH_M) continue;
      const w = gap <= TOUCH_REACH_M ? 1 : (2 * TOUCH_REACH_M - gap) / TOUCH_REACH_M;
      if (w < 1) faded++;
      const z = _fitZ[i], x = _fitX[i], h = _fitH[i];
      n++; wsum += w; sz += w * z; sx += w * x; sh += w * h; szz += w * z * z; sxx += w * x * x;
      szx += w * z * x; szh += w * z * h; sxh += w * x * h;
      if (w >= 0.5) {
        if (x < 0) left++; else right++;
      }
    }
  }
  if (n === 0 || wsum < 1e-6) return FIT_NONE_LOADED;
  const mz = sz / wsum, mx = sx / wsum, mh = sh / wsum;
  const czz = szz / wsum - mz * mz, cxx = sxx / wsum - mx * mx, czx = szx / wsum - mz * mx;
  const czh = szh / wsum - mz * mh, cxh = sxh / wsum - mx * mh;
  const det = czz * cxx - czx * czx;
  // a direction the supporting samples do not span keeps the hull's own attitude (no spring torque about it)
  let pitch = state._spring.pitch;
  let roll = state._spring.roll;
  // A pitch the supporting samples do not span (a cluster under a metre and a half long) is the face under it, not the
  // hull's plane: it falls back to the plane of all the samples, the fit before contact-awareness. A heavy hull crossing
  // an assault trench read the 45-degree far wall under its nose (its tail over the trench) as its grade for one tick,
  // the grade rule stopped it dead in the trench, and it see-sawed there at 40 degrees for three seconds.
  const spansPitch = czz > FIT_MIN_SPAN_ZZ;
  if (left > 0 && right > 0 && det > 1e-6) {
    pitch = planePitch(spansPitch ? (czh * cxx - cxh * czx) / det : samples.sumHeightZ / Math.max(samples.sumZZ, 1e-9), samples);
    roll = planeRoll((cxh * czz - czh * czx) / det, pitch, samples);
  } else if (spansPitch) {
    pitch = planePitch(czh / czz, samples);
  } else if (czz > 1e-4) {
    pitch = planePitch(samples.sumHeightZ / Math.max(samples.sumZZ, 1e-9), samples);
  }
  _contactFit.pitch = pitch;
  _contactFit.roll = roll;
  // Gravity tip about the edge of the supporting samples, α = g·d·cos θ / (r² + d²) with r the radius of gyration —
  // for a hull that hangs over an edge it is leaving or stands on (an overhang on the side it drives toward, or any
  // overhang at a crawl). An overhang on the trailing side is a hull driving INTO rising ground with its tail still over
  // the low side (a trench's far wall, a ledge it climbs onto): there the loaded face turns it, and the spring takes it
  // to the plane of the samples that carry it (at 0.17 g a gravity-only tip left the nose down while the front climbed).
  const gravity = GRAVITY * gravityScale;
  const dims = spec.dims;
  const travel = state.speed > TIP_TRAVEL_MPS ? 1 : state.speed < -TIP_TRAVEL_MPS ? -1 : 0;
  let tipPitch = 0;
  if (zMax > -Infinity) {
    // The centre of mass sits over the hull box's centre (tankContactRect), not at the root (physics lane, 2026-10-03):
    // a hull whose box runs 0.87 m ahead of its root, set down with its root on a roof's back edge, has its weight over
    // the roof and settles onto it; read from the root it balanced on the edge, tipped back off it and hung at 80
    // degrees against the wall.
    const comZ = tankContactRect(spec).centerZ;
    const leverFront = comZ - zMax; // the centre of mass ahead of the front-most support: the nose goes down
    const leverRear = zMin - comZ;  // behind the rear-most: the tail goes down
    const pitchGyration = (dims.hullLengthM * dims.hullLengthM + dims.heightM * dims.heightM) / 12;
    if (leverFront > TIP_DEADBAND_M && travel >= 0) {
      tipPitch = -gravity * leverFront * detMath.cos(state._spring.pitch) / (pitchGyration + leverFront * leverFront);
    } else if (leverRear > TIP_DEADBAND_M && travel <= 0) {
      tipPitch = gravity * leverRear * detMath.cos(state._spring.pitch) / (pitchGyration + leverRear * leverRear);
    }
  }
  // a whole side hanging (its outer line and its wheel-run fan): roll toward it about the innermost loaded line — or
  // about the floor where the ground under the belly carries it (physics stream F6, 2026-10-14): a hull whose tracks on
  // one side hang over a roof's edge with the roof still under its belly past its centre of mass rests on the floor
  let tipRoll = 0;
  const rollGyration = (dims.widthM * dims.widthM + dims.heightM * dims.heightM) / 12;
  if (left === 0 && samples.fanTouchLeftX === Infinity && right > 0) {
    const lever = Math.min(halfWidth, samples.fanTouchRightX, samples.bellyTouchMinX);
    if (lever > TIP_DEADBAND_M) tipRoll = gravity * lever * detMath.cos(state._spring.roll) / (rollGyration + lever * lever);
  } else if (right === 0 && samples.fanTouchRightX === Infinity && left > 0) {
    const lever = Math.min(halfWidth, samples.fanTouchLeftX, -samples.bellyTouchMaxX);
    if (lever > TIP_DEADBAND_M) tipRoll = -gravity * lever * detMath.cos(state._spring.roll) / (rollGyration + lever * lever);
  }
  _contactFit.tipPitch = tipPitch;
  _contactFit.tipRoll = tipRoll;
  _contactFit.edge = tipPitch !== 0 && zMax - zMin < EDGE_BAND_M;
  return FIT_PARTIAL;
}

function updateTerrainFitAndPerch(
  entity: MovementEntity,
  samples: SupportSamples,
  halfWidth: number,
  groundedAtStart: boolean,
  dt: number,
): void {
  const { spec, state } = entity;
  const terr = state._terr;
  terr.tipPitch = 0;
  terr.tipRoll = 0;
  // a hull seated on another hull's roof stands on that roof, not on the terrain sampled metres below it: it keeps the
  // plane of the ground the lower hull stands on (the full fit), as before; a tumbling or overturned hull's tracks are
  // not what it rests on, and its righting turns toward the ground's plane (the full fit), not its own attitude
  if (groundedAtStart && !Number.isFinite(state._body.restSupportY) && !state._body.tumbling && !state.overturned) {
    const gravityScale = clamp(Number.isFinite(entity.modeGravityScale) ? entity.modeGravityScale! : 1, 0.1, 3);
    const contact = contactAwareFit(spec, state, samples, halfWidth, gravityScale);
    _wholeTrackOnGround = contact === FIT_ALL_LOADED;
    if (contact === FIT_NONE_LOADED) return;
    if (contact === FIT_PARTIAL) {
      terr.fitPitch = _contactFit.pitch;
      // pivoting on an edge, the hull slides on its own belly (EDGE_BAND_M): the grade the slope pull reads is its pitch
      terr.pitch = _contactFit.edge ? state._spring.pitch : _contactFit.pitch;
      terr.roll = _contactFit.roll;
      // (physics stream F4(b), 2026-10-14; the coordinator: "a contact latch") a hull at rest on part of its contacts with
      // its centre of mass over them (no tip) stands as it is: a rigid body on the contacts that carry it has nothing to
      // turn it. The plane of the near samples sprang a hull perched on a roof's parapet nose-down off its perch, its tail
      // lifted, the tip set it back, and it flipped between the two every few ticks for as long as it stood (±3 mrad)
      if (_contactFit.tipPitch === 0 && _contactFit.tipRoll === 0 && Math.abs(state.speed) < REST_FIT_SPEED_MPS &&
          Math.abs(state.yawRate || 0) < REST_FIT_YAW_RATE) {
        terr.pitch = state._spring.pitch;
        terr.roll = state._spring.roll;
      }
      terr.tipPitch = _contactFit.tipPitch;
      terr.tipRoll = _contactFit.tipRoll;
      return;
    }
  } else if (!groundedAtStart && !Number.isFinite(state._body.restSupportY) && !state._body.tumbling && !state.overturned) {
    // (physics stream F4, 2026-10-13) a hull in flight comes down on the ground it lands on, the samples within the
    // droop's reach of its highest contact, not on the plane of all of them: one landing on a roof's edge with a corner
    // over the street (15 m under it) fitted a 90-degree pitch and roll from that corner, and the landing spring turned
    // it over at 9 rad/s off the roof. Ground that is one plane under the whole hull keeps the full fit, bit for bit.
    const gravityScale = clamp(Number.isFinite(entity.modeGravityScale) ? entity.modeGravityScale! : 1, 0.1, 3);
    if (contactAwareFit(spec, state, samples, halfWidth, gravityScale) === FIT_PARTIAL) {
      terr.fitPitch = _contactFit.pitch;
      terr.pitch = _contactFit.pitch;
      terr.roll = _contactFit.roll;
      return;
    }
  }
  const fitPitch = planePitch(samples.sumHeightZ / Math.max(samples.sumZZ, 1e-9), samples);
  terr.fitPitch = fitPitch;
  terr.pitch = fitPitch;
  terr.roll = planeRoll((samples.sumRight - samples.sumLeft) / (samples.sideCount / 2) / (2 * halfWidth), fitPitch, samples);
  let tip = 0;
  if (samples.deepestZ > samples.zHalf && samples.rearMax > -Infinity) {
    tip = (samples.settleOuterMax - samples.rearMax) /
      (samples.deepestZ - samples.rearZ);
  } else if (samples.deepestZ < -samples.zHalf && samples.frontMax > -Infinity) {
    tip = (samples.settleOuterMax - samples.frontMax) /
      (samples.deepestZ - samples.frontZ);
  }
  // Half the clamped settle: measured against the previous pitch-with-settle, the old residual trend alternated
  // between the full slope and zero on successive ticks, so the tuned r3/r5 authority (the levitation and perch
  // receipts) was the average — half — with the chatter on top; the perch still reads the raw request.
  terr.pitch += 0.5 * clamp(tip, -SETTLE_CLAMP_RAD, SETTLE_CLAMP_RAD);
  const requestedPerch = clamp(Math.abs(tip) / SETTLE_CLAMP_RAD - 1, 0, 1);
  if (groundedAtStart && requestedPerch > state._perch) {
    state._perch = Math.abs(state.speed) > TIP_TRAVEL_MPS ? Math.min(requestedPerch, state._perch + dt / PERCH_ATTACK_S) : requestedPerch;
  }
}

function updateFanYield(
  state: TankState,
  samples: SupportSamples,
  rigidGear: boolean,
  dt: number,
): number {
  const roughness = samples.settleOuterMax -
    samples.settleDeficitSum / samples.deficitCount;
  const requested = rigidGear
    ? 0
    : clamp(roughness - FAN_YIELD_FREE_M, 0, FAN_YIELD_MAX_M);
  const previous = state._fanYield || 0;
  const next = requested > previous
    ? Math.min(requested, previous + FAN_YIELD_OPEN_MPS * dt)
    : requested;
  state._fanYield = next;
  return next;
}

/**
 * The seat the track's springs carry the hull at over uneven ground (physics lane round 3, gauntlet wave 23: on rough
 * ground the hull perched on its single highest contact, every other road wheel hanging 20-60 cm over the ground, "no
 * wheels down in several frames"). Each track-contact station (_bedD: the height of the root at which it touches) is a
 * spring loaded to the ride's static sag s = g / omega^2 at rest, and the hull sits where the stations that reach the
 * ground carry its weight: sum(max(0, r_i - y + s)) = n s, over the stations' residuals r_i above their own plane (a tilt
 * of the whole set against the hull, or the hull-long grade of a face it slides on, is the attitude's to take, not the
 * springs'). On flat ground that is the common contact; on a bump the bump's wheels are pushed up into the hull and the
 * rest reach down. A station hanging DROP_FAR_M under the highest (past an edge, over a trench, off a ramp's lip) is no
 * part of the bed, nor one the wheels cannot reach from the seat, as neither was part of the rigid support. Returns the
 * seat under the highest contact, at most TRACK_SEAT_SINK_M under it.
 */
function trackSpringSeat(count: number, sag: number): number {
  let top = -Infinity;
  for (let index = 0; index < count; index++) if (_bedD[index] > top) top = _bedD[index];
  if (!(count > 2) || !(sag > 0)) return top;
  const near = top - DROP_FAR_M;
  let mx = 0, mz = 0, md = 0, n = 0;
  for (let index = 0; index < count; index++) {
    if (_bedD[index] < near) continue;
    mx += _bedX[index]; mz += _bedZ[index]; md += _bedD[index]; n++;
  }
  if (n < 3) return top;
  mx /= n; mz /= n; md /= n;
  let sxx = 0, szz = 0, sxz = 0, sxd = 0, szd = 0;
  for (let index = 0; index < count; index++) {
    if (_bedD[index] < near) continue;
    const x = _bedX[index] - mx, z = _bedZ[index] - mz, d = _bedD[index] - md;
    sxx += x * x; szz += z * z; sxz += x * z; sxd += x * d; szd += z * d;
  }
  const det = sxx * szz - sxz * sxz;
  const slopeX = Math.abs(det) > 1e-9 ? (sxd * szz - szd * sxz) / det : 0;
  const slopeZ = Math.abs(det) > 1e-9 ? (szd * sxx - sxd * sxz) / det : 0;
  let rtop = -Infinity;
  for (let index = 0; index < count; index++) {
    const r = _bedD[index] < near ? -Infinity : _bedD[index] - slopeX * (_bedX[index] - mx) - slopeZ * (_bedZ[index] - mz);
    _bedR[index] = r;
    if (r > rtop) rtop = r;
  }
  const reach = rtop - TRACK_SEAT_SINK_M - RIDE_DROOP_M;
  let inBed = 0;
  for (let index = 0; index < count; index++) if (_bedR[index] >= reach) inBed++;
  const load = inBed * sag;
  // the carried force sum(max(0, r_i - y + s)) is piecewise linear, convex and falling in y, so Newton's step from the
  // deepest seat never passes the root and lands on it within a few knots (each step lands or drops a station)
  let y = rtop - TRACK_SEAT_SINK_M;
  for (let iteration = 0; iteration < TRACK_SEAT_ITERATIONS; iteration++) {
    let force = 0;
    let active = 0;
    for (let index = 0; index < count; index++) {
      const compression = _bedR[index] - y + sag;
      if (compression > 0 && _bedR[index] >= reach) { force += compression; active++; }
    }
    const excess = force - load;
    if (!(excess > 1e-9) || active === 0) break;
    y += excess / active;
    if (y >= rtop) return top;
  }
  return top - (rtop - y);
}
/** Newton steps of the seat (a step lands on the root or drops at least one station from the carried set). */
const TRACK_SEAT_ITERATIONS = 12;
/** The deepest the springs seat the hull under its highest track contact; the rest of the travel is the ride's. */
const TRACK_SEAT_SINK_M = 0.1;

function writeSupportCache(
  entity: MovementEntity,
  samples: SupportSamples,
  pitch: number,
  roll: number,
  suspensionPitch: number,
  groundedAtStart: boolean,
  rigidGear: boolean,
  rigidSupportY: number,
  guardBinds: boolean,
  dt: number,
): void {
  const { spec, state } = entity;
  const contact = trackContactOf(entity);
  const fanYield = updateFanYield(state, samples, rigidGear, dt);
  const hydraulicAim = spec.hydropneumaticAim;
  const hydraulicYield = state.suspensionAim && hydraulicAim
    ? Math.min(
      hydraulicAim.compressionM ?? RIDE_COMPRESSION_M,
      Math.abs(detMath.sin(suspensionPitch)) * samples.halfLength,
    )
    : 0;
  let supportY = Math.max(
    samples.outerMax - hydraulicYield,
    samples.fanMax - fanYield - hydraulicYield,
  );
  // the seat the track's springs carry the hull at (trackSpringSeat), at most TRACK_SEAT_SINK_M under the highest
  // contact, never under a track end (hull-fixed) or the belly; rigid running gear has no springs to sink on
  const gravityScale = clamp(Number.isFinite(entity.modeGravityScale) ? entity.modeGravityScale! : 1, 0.1, 3);
  let seatY = rigidGear
    ? supportY
    : Math.min(supportY, Math.max(
      trackSpringSeat(samples.bedCount, GRAVITY * gravityScale / (RIDE_OMEGA * RIDE_OMEGA)) - hydraulicYield,
      samples.wrapMax - hydraulicYield,
      supportY - TRACK_SEAT_SINK_M,
    ));
  const bellyYield = samples.panY !== null ? 0 : fanYield;
  const bellySupportY = samples.bellyMax - bellyYield;
  if (bellySupportY > supportY) supportY = bellySupportY;
  if (bellySupportY > seatY) seatY = bellySupportY;
  state._body.bodyRest = keepBodyRest(samples, state._body.bodyRest);
  updateTerrainFitAndPerch(
    entity,
    samples,
    contact ? contact.halfWidM : HALF_WID_FRAC * spec.dims.widthM,
    groundedAtStart,
    dt,
  );

  const perchCut = rigidGear ? 0 : 0.7 * state._perch;
  const margin = SUPPORT_MARGIN_M + SUPPORT_MARGIN_ATT_M * (1 - perchCut) *
    Math.min(1, (Math.abs(pitch) + Math.abs(roll)) / SUPPORT_MARGIN_ATT_RAD);
  const normalFloor = Math.max(bellySupportY, supportY - RIDE_COMPRESSION_M) + margin;
  const rigidFloor = rigidSupportY + RIGID_BODY_MARGIN_M;
  const cache = state._sup;
  // the support this turn of the hull took away at the contact it rests on (_rotationDrop): the contact's height over
  // the root at this attitude against the last solve's
  // (round 8: the body contact the hull rests on above its tracks, when one does: a hull tipping off a roof's edge
  // about its box corner pivots there)
  if (Number.isFinite(cache.x)) {
    const onBody = samples.bodyTop > samples.outerMax;
    const contactX = onBody ? _guardHit.localX : samples.outerX;
    const contactZ = onBody ? _guardHit.localZ : samples.outerZ;
    const lift = (contactX * (samples.sinRoll * samples.cosPitch - detMath.sin(cache.roll) * detMath.cos(cache.pitch))
      + contactZ * (samples.sinPitch - detMath.sin(cache.pitch)));
    _rotationDrop = lift > 0 ? lift : 0;
    _rotationRise = lift < 0 ? -lift : 0;
  }
  cache.x = state.pos.x;
  cache.z = state.pos.z;
  cache.yaw = state.yaw;
  cache.pitch = pitch;
  cache.roll = roll;
  cache.top = Math.max(supportY + margin, rigidFloor);
  cache.y = Math.max(seatY + margin, rigidFloor);
  cache.floorY = Math.max(normalFloor, rigidFloor);
  cache.rigid = rigidGear;
  cache.cg = contact;
  _supportStation.valid = !rigidGear && samples.outerMax - hydraulicYield >= supportY - 1e-9 && rigidFloor < normalFloor;
  // the hull's own nose or tail past its tracks, when that floor is the one it rests on (round 8: a body strike)
  // (an edge of a top the hull's underside rests on, F8, is a floor that holds it, not an end it strikes with)
  _supportStation.guard = !_supportStation.valid && !rigidGear && guardBinds && !_guardHit.edge && rigidFloor >= normalFloor;
  if (_supportStation.guard) {
    _supportStation.valid = true;
    _supportStation.localZ = _guardHit.localZ;
    _supportStation.worldX = _guardHit.worldX;
    _supportStation.worldZ = _guardHit.worldZ;
  } else if (_supportStation.valid) {
    const rolledX = samples.outerX * samples.cosRoll;
    const pitchedZ = samples.outerZ * samples.cosNegPitch;
    _supportStation.localZ = samples.outerZ;
    _supportStation.worldX = samples.worldX + rolledX * samples.cosYaw + pitchedZ * samples.sinYaw;
    _supportStation.worldZ = samples.worldZ - rolledX * samples.sinYaw + pitchedZ * samples.cosYaw;
  }
  if (_supportStation.valid) {
    _supportStation.comZ = tankContactRect(spec).centerZ + tankMassCenterOffsetM(spec);
    _supportStation.xk2_black_panther = (spec.dims.hullLengthM * spec.dims.hullLengthM + spec.dims.heightM * spec.dims.heightM) / 12;
    // a struck end's height over the centre of mass (the posture law's, HOLD_CG_HEIGHT_FRAC of the hull over its tracks)
    _supportStation.overCom = _supportStation.guard ? _guardHit.localY - HOLD_CG_HEIGHT_FRAC * spec.dims.heightM : 0;
  }
}

function supportCacheIsFresh(
  state: TankState,
  contact: MovementContactGeometry | null | undefined,
  pitch: number,
  roll: number,
  rigidGear: boolean,
): boolean {
  const cache = state._sup;
  // (physics stream, 2026-10-13) a hull still climbing onto its floor is not parked: a cached solve reads no record, so
  // the edge climb's ease (EDGE_CLIMB_*, which a record read arms) dropped out after one step and a hull stopped against
  // a stone was lifted onto its top 0.25 m a step, 0.5 m in three
  const ride = state._ride;
  if (ride && ride.y < cache.floorY - 0.001) return false;
  return Math.abs(state.pos.x - cache.x) < 0.004 &&
    Math.abs(state.pos.z - cache.z) < 0.004 &&
    Math.abs(wrapAngle(state.yaw - cache.yaw)) < 0.0012 &&
    Math.abs(pitch - cache.pitch) < 0.0012 &&
    Math.abs(roll - cache.roll) < 0.0012 &&
    cache.rigid === rigidGear && cache.cg === contact;
}

function solveSupportHeight(
  entity: MovementEntity,
  hAt: HeightSampler,
  terrainAt: HeightSampler,
  groundedAtStart: boolean,
  pitch: number,
  roll: number,
  upY: number,
  suspensionPitch: number,
  dt: number,
): void {
  const { spec, state } = entity;
  const contact = trackContactOf(entity);
  const rigidGear = entity.rigidGear === true;
  if (supportCacheIsFresh(state, contact, pitch, roll, rigidGear)) return;
  const gearBottomY = contact?.bottomYM || 0;
  const halfWidth = contact ? contact.halfWidM : HALF_WID_FRAC * spec.dims.widthM;
  const samples = resetSupportSamples(spec, state, contact, pitch, roll);
  // every sample reads the ground the hull can reach: a wall between the root and a sample holds the hull, it does not
  // carry it up the face (the terrain-wall rule above)
  beginReachableGround(hAt, terrainAt, state);
  const groundAt = reachableGroundAt;
  // (the tracks climb no sheer face taller than FACE_CLIMB_MAX_M: reachableTrackGroundAt)
  beginReachableTrackGround(state, gearBottomY, pitch, roll);
  if (_supportLines) {
    // (a field on the kernels takes the same samples on its own samplers, the wall rules included: one call a hull)
    const job = _supportLineJob;
    job.samples = samples; job.endRise = contact?.endRise ?? null; job.halfWidth = halfWidth; job.gearBottomY = gearBottomY;
    job.rigidGear = rigidGear; job.refY = _reachRefY; job.rootX = _reachRootX; job.rootZ = _reachRootZ; job.lineY = _trackLineY;
    job.risePerM = _trackRisePerM; job.trackSinRoll = _trackSinRoll; job.forwardX = _trackForwardX; job.forwardZ = _trackForwardZ;
    _supportLines(job);
  } else {
    sampleOuterTrackLines(samples, contact, reachableTrackGroundAt, halfWidth, gearBottomY);
    sampleSupportFan(samples, contact, reachableTrackGroundAt, halfWidth, gearBottomY, rigidGear);
  }
  const shellSupportY = rigidBodySupport(
    spec,
    state,
    samples,
    groundAt,
    gearBottomY,
    state._body.tumbling || upY < TUMBLE_ENTER_UP_Y,
  );
  endGuardSupportY(hullEndGuards(spec), groundAt, samples);
  structureBoxSupportY(spec, contact, groundAt, terrainAt, hAt, samples);
  const guardSupportY = _guardHit.deficit;
  // the ground's rise under that contact as the hull travels over it (a strike stops the end's closing on it)
  if (Number.isFinite(guardSupportY) && dt > 0 && !_guardHit.edge) {
    const travel = state.speed * dt;
    const rise = groundAt(_guardHit.worldX + samples.sinYaw * travel, _guardHit.worldZ + samples.cosYaw * travel)
      - groundAt(_guardHit.worldX, _guardHit.worldZ);
    _guardHit.groundV = rise / dt;
    _guardHit.grade = Math.abs(travel) > 1e-4 ? rise / Math.abs(travel) : 0;
  } else {
    _guardHit.groundV = 0;
    _guardHit.grade = 0;
  }
  const rigidSupportY = guardSupportY > shellSupportY ? guardSupportY : shellSupportY;
  writeSupportCache(
    entity,
    samples,
    pitch,
    roll,
    suspensionPitch,
    groundedAtStart,
    rigidGear,
    rigidSupportY,
    guardSupportY > shellSupportY,
    dt,
  );
}

function prepareImpactPhysics(drive: DriveStep, physics: RulesetPhysics): void {
  drive.restitution = clamp(Number.isFinite(physics.restitution) ? physics.restitution : STANDARD_PHYSICS.restitution, 0, 0.95);
  drive.bounceMin = Number.isFinite(physics.bounceMinMps) && physics.bounceMinMps > 0
    ? physics.bounceMinMps : STANDARD_PHYSICS.bounceMinMps;
  drive.bounceMaxHeight = Number.isFinite(physics.bounceMaxHeightM) && physics.bounceMaxHeightM! > 0
    ? physics.bounceMaxHeightM! : Infinity;
  drive.airAngularDrag = Number.isFinite(physics.airAngularDrag) && physics.airAngularDrag! >= 0
    ? physics.airAngularDrag! : AIR_ANGULAR_DRAG_S;
  drive.airAngularSpeedMax = Number.isFinite(physics.airAngularSpeedMax) && physics.airAngularSpeedMax! > 0
    ? physics.airAngularSpeedMax! : Infinity;
  drive.launchCeiling = Number.isFinite(physics.launchCeilingMps) && physics.launchCeilingMps! > 0
    ? Math.min(physics.launchCeilingMps!, LAUNCH_SPEED_CAP_MPS) : 0;
}

function prepareDriveStep(
  entity: MovementEntity,
  heightField: MovementHeightField,
  debuff: MovementDebuffs,
  body: RigidBodyState,
): DriveStep {
  const { input, spec, state } = entity;
  const drive = _driveStep;
  drive.grounded = state.grounded !== false;
  // Rigid attitude settling can continue after the tracks regain purchase.
  // Keep that animation/physics state, but stop suppressing drive and steering
  // once the hull is aligned with its support plane. In flight the engine can
  // spool freely; updateDriveSpool prevents any airborne traction or braking.
  const tracksAligned = !body.tumbling ||
    detMath.cos(state._spring.pitch - state._terr.pitch) *
      detMath.cos(state._spring.roll - state._terr.roll) >= TUMBLE_EXIT_UP_Y;
  const drivetrainLocked = debuff.immobile ||
    (drive.grounded && (state.overturned || !tracksAligned));
  drive.throttle = drivetrainLocked ? 0 : clamp(input.throttle || 0, -1, 1);
  drive.steer = drivetrainLocked ? 0 : clamp(input.steer || 0, -1, 1);
  drive.braking = !!input.brake;
  drive.ground = drive.grounded
    ? driveGroundTypeAt(heightField, state.pos.x, state.pos.z)
    : state._groundType;
  if (drive.grounded) state._groundType = drive.ground;
  drive.resistance = spec.terrainResistance[drive.ground] || spec.terrainResistance.medium;
  drive.hardResistance = spec.terrainResistance.hard;
  drive.forwardX = detMath.sin(state.yaw);
  drive.forwardZ = detMath.cos(state.yaw);
  drive.rightX = detMath.cos(state.yaw);
  drive.rightZ = -detMath.sin(state.yaw);
  drive.terrainPitch = feltGrade(state._terr.pitch);
  if (drive.grounded && detMath.cos(state.visualPitch || 0) * detMath.cos(state.visualRoll || 0) < SHELL_UP_Y) {
    // (physics stream F5, 2026-10-14) a hull on its shell slides on the ground's own grade along its heading: the plane fit
    // through its track samples reads its own turned frame (an inverted hull read the grade backwards, and its shell slid
    // up a 60-degree roof at 6 m/s), so the ground under its root is read across the probe instead
    const hAt = heightField.getContactHeightAt ?? heightField.getHeightAtFast ?? heightField.getHeightAt;
    const ahead = hAt(state.pos.x + drive.forwardX * SHELL_GRADE_PROBE_M, state.pos.z + drive.forwardZ * SHELL_GRADE_PROBE_M);
    const behind = hAt(state.pos.x - drive.forwardX * SHELL_GRADE_PROBE_M, state.pos.z - drive.forwardZ * SHELL_GRADE_PROBE_M);
    if (Number.isFinite(ahead) && Number.isFinite(behind)) drive.terrainPitch = detMath.atan2(ahead - behind, 2 * SHELL_GRADE_PROBE_M);
  }
  drive.speedMultiplier = clamp(
    Number.isFinite(entity.modeSpeedMultiplier) ? entity.modeSpeedMultiplier! : 1,
    0.25,
    3,
  );
  // ruleset gravity (sim/matchRuleset.ts): Turbo Ball's 0.6 g keeps a jumped hull in the air longer
  // and softens the slope pull; the shell gravity scales at the muzzle from the same stamp.
  drive.gravityScale = clamp(
    Number.isFinite(entity.modeGravityScale) ? entity.modeGravityScale! : 1,
    0.1,
    3,
  );
  prepareImpactPhysics(drive, entity.modePhysics ?? STANDARD_PHYSICS);
  drive.gripLost = false;
  drive.topSpeed = spec.topSpeedKmh / 3.6 * drive.speedMultiplier;
  drive.reverseSpeed = spec.reverseSpeedKmh / 3.6 * drive.speedMultiplier;
  drive.traverseMax = 0;
  // Sword Tanks: the blade turns all the way round on every hull, so no fixed mount turns the hull onto the sight
  drive.gunArc = entity.modeSword ? Infinity : gunArcRadFor(spec);
  drive.acceleration = 0;
  drive.baseRate = 0;
  drive.brakeRate = 0;
  drive.speedLimit = 0;
  drive.targetSpeed = 0;
  drive.rate = 0;
  drive.spoolTarget = 0;
  return drive;
}

/**
 * Synthesized hull steer for fixed-mount guns: when the sight lies outside the gun's yaw reach the hull turns
 * onto it (WoT does exactly this for TDs). The request comes from the SAME gun-origin solve as the gun lay so
 * the traverse and the reticle pin never disagree. `state._autoTraverse` carries the engaged direction with
 * hysteresis — a casemate engages past its arc and releases once the sight is parked
 * CASEMATE_TRAVERSE_SETTLE_RAD inside it; a hydraulic hull engages past its reach window, releases at half of
 * it, and keeps closing to zero regardless because nothing else can lay its gun. The player's own steer always
 * wins and an immobile hull cannot act, but both keep the flag so the pin stays truthful.
 */
function casemateSteerCommand(
  entity: MovementEntity,
  debuff: MovementDebuffs,
  drive: DriveStep,
  fallback: number,
): number {
  const { input, spec, state } = entity;
  if (drive.gunArc === Infinity) return fallback;
  if (!input.aimPoint || input.aimLocked) {
    state._autoTraverse = 0;
    return fallback;
  }
  const request = solveGunLay(spec, state, input.aimPoint, _gunLaySolution).turretYaw;
  const away = Math.abs(request);
  const fixedGun = drive.gunArc === 0;
  const engageAt = fixedGun ? hydraulicReachRad(spec) : drive.gunArc;
  const releaseAt = fixedGun
    ? engageAt * 0.5
    : Math.max(drive.gunArc * 0.5, drive.gunArc - CASEMATE_TRAVERSE_SETTLE_RAD);
  let engaged = state._autoTraverse;
  if (engaged === 0) {
    if (away > engageAt + 1e-6) engaged = request >= 0 ? 1 : -1;
  } else if (away <= releaseAt) {
    engaged = 0;
  } else if (away < REAR_LATCH_RAD) {
    engaged = request >= 0 ? 1 : -1;
  }
  state._autoTraverse = engaged;
  if (drive.steer !== 0 || debuff.immobile) return fallback;
  if (fixedGun) {
    const towards = engaged !== 0 && away >= REAR_LATCH_RAD ? engaged : (request >= 0 ? 1 : -1);
    return clamp(away / AUTO_TRAVERSE_RAMP_RAD, 0, 1) * towards;
  }
  if (engaged === 0) return fallback;
  return clamp((away - releaseAt + CASEMATE_TRAVERSE_CROSS_RAD) / AUTO_TRAVERSE_RAMP_RAD, 0, 1) * engaged;
}

function updateHullTraverse(
  entity: MovementEntity,
  debuff: MovementDebuffs,
  drive: DriveStep,
  dt: number,
): void {
  const { spec, state } = entity;
  const healthyMax = spec.hullTraverseDegS * DEG2RAD *
    (drive.hardResistance / drive.resistance) *
    (spec.pivotStyle === 'neutral' ? NEUTRAL_TURN_MULT : 1);
  const speedFraction = Math.min(
    Math.abs(state.speed) / Math.max(drive.topSpeed, 1e-6),
    1,
  );
  drive.traverseMax = healthyMax * debuff.powerMult * debuff.traverseMult *
    (1 - TRAVERSE_SPEED_SCALE * speedFraction * speedFraction);
  if (drive.grounded) {
    // lateral grip (impact physics): v·ω is bounded by what the tracks hold sideways on this ground under this gravity
    const lateralCap = LATERAL_GRIP_MPS2 * drive.gravityScale * (drive.hardResistance / drive.resistance) /
      Math.max(Math.abs(state.speed), 1);
    drive.traverseMax = Math.max(Math.min(drive.traverseMax, lateralCap), healthyMax * TRAVERSE_FLOOR_FRAC);
  }
  const reverseSteer = state.speed < -PIVOT_SPEED_EPS ? -1 : 1;
  let steerCommand = drive.steer * reverseSteer;
  steerCommand = casemateSteerCommand(entity, debuff, drive, steerCommand);
  const targetYawRate = steerCommand * drive.traverseMax;
  if (drive.grounded) {
    state.yawRate = approach(
      state.yawRate,
      targetYawRate,
      (Math.max(drive.traverseMax, 1e-6) / YAW_SPOOL_S) * dt,
    );
  }
  state.yaw = wrapAngle(state.yaw + state.yawRate * dt);
  if (drive.grounded && Math.abs(state.speed) < PIVOT_SPEED_EPS &&
      spec.pivotStyle === 'pivot' && steerCommand !== 0) {
    const drift = Math.sign(steerCommand) * PIVOT_OFFSET_M * Math.abs(state.yawRate) * dt;
    state.pos.x += drive.rightX * drift;
    state.pos.z += drive.rightZ * drift;
  }
}

function prepareTargetSpeed(
  entity: MovementEntity,
  debuff: MovementDebuffs,
  drive: DriveStep,
): void {
  const { spec, state } = entity;
  const powerToWeight = spec.enginePowerHp * debuff.powerMult / spec.weightTons;
  drive.acceleration = K_ACCEL * (powerToWeight / drive.resistance) *
    debuff.accelMult * Math.sqrt(drive.speedMultiplier);
  const driveSign = drive.throttle !== 0 ? Math.sign(drive.throttle) : Math.sign(state.speed);
  const pitchAlong = drive.terrainPitch * (driveSign || 1);
  // a face steeper than the tracks hold in either direction: the drivetrain has no purchase (applySlopeForces slides)
  // A hull tipping about an edge rests on that edge, and a tumbling one on its shell, not on its tracks: left alone,
  // nothing holds either but sliding friction (physics lane, 2026-10-03). Their tracks' coasting held a hull pivoting
  // nose-up on a roof's edge at 40 degrees for seconds while it see-sawed there, where its belly slides off. A driven
  // hull still has its tracks' purchase (a heavy hull nosing out of an assault trench over the lip it tips about).
  const offTracks = drive.throttle === 0 && (state._body.tumbling || state._terr.tipPitch !== 0 || state._terr.tipRoll !== 0);
  drive.gripLost = drive.grounded &&
    (offTracks || trackGripMargin(spec, drive.ground, Math.abs(drive.terrainPitch)) <= TERRAIN_MARGIN_EPS);
  drive.speedLimit = drive.throttle >= 0 ? drive.topSpeed : drive.reverseSpeed;
  drive.speedLimit *= slopeSpeedFactor(
    spec,
    drive.ground,
    pitchAlong,
    debuff.powerMult,
    debuff.accelMult,
  );
  drive.speedLimit = Math.min(drive.speedLimit, drive.topSpeed * OVERSPEED_CAP);
  drive.targetSpeed = (drive.braking || debuff.immobile)
    ? 0
    : drive.speedLimit * drive.throttle;
  if (drive.traverseMax > 1e-6 && drive.targetSpeed !== 0) {
    drive.targetSpeed *= 1 - TURN_SPEED_LOSS * Math.min(
      Math.abs(state.yawRate) / drive.traverseMax,
      1,
    );
  }
  drive.baseRate = debuff.immobile
    ? K_ACCEL * (spec.enginePowerHp / spec.weightTons) / drive.resistance
    : drive.acceleration;
  drive.brakeCap = clamp(
    BRAKE_CAP_BASE + BRAKE_CAP_PER_HPT * (spec.enginePowerHp / spec.weightTons),
    BRAKE_CAP_MIN,
    BRAKE_CAP_MAX,
  );
  drive.brakeRate = Math.min(drive.baseRate * BRAKE_MULT, drive.brakeCap);
}

function selectDriveRate(
  entity: MovementEntity,
  debuff: MovementDebuffs,
  drive: DriveStep,
): void {
  const state = entity.state;
  drive.spoolTarget = 0;
  // Wrecks (2026-09-19, owner: "when a tank gets destroyed it should continue being affected by physics"):
  // the drivetrain is gone, so a moving hull skids on its locked tracks instead of braking at engine rate;
  // updateDriveSpool zeroes the rate in the air, so a launched wreck keeps its ballistic trajectory.
  if (debuff.wreck) {
    drive.rate = WRECK_SKID_DECEL_MPS2;
    return;
  }
  if (drive.gripLost) {
    // tracks without purchase neither drive nor brake; the engine still spools against them
    drive.rate = 0;
    drive.spoolTarget = drive.throttle !== 0 ? 1 : 0;
    return;
  }
  if (drive.braking || debuff.immobile || drive.targetSpeed * state.speed < 0) {
    drive.rate = drive.brakeRate;
    return;
  }
  if (drive.throttle === 0) {
    drive.rate = Math.min(drive.baseRate * COAST_MULT, drive.brakeCap * 0.5);
    return;
  }
  if (Math.abs(drive.targetSpeed) < Math.abs(state.speed) - 1e-9) {
    const transmissionLimit = Math.abs(drive.speedLimit * drive.throttle);
    drive.rate = Math.abs(state.speed) > transmissionLimit + 1e-9
      ? drive.baseRate
      : drive.baseRate * TURN_OVER_RATE;
    drive.spoolTarget = 1;
    return;
  }

  const referenceSpeed = Math.max(
    drive.throttle >= 0 ? drive.topSpeed : drive.reverseSpeed,
    1e-6,
  );
  const speedFraction = Math.min(Math.abs(state.speed) / referenceSpeed, 1);
  drive.rate = drive.baseRate * (1 - C_DRAG * speedFraction * speedFraction);
  const spool = state._spool || 0;
  drive.rate *= SPOOL_FLOOR + (1 - SPOOL_FLOOR) * spool * spool;
  drive.spoolTarget = 1;
  if (drive.traverseMax > 1e-6) {
    drive.rate *= 1 - TURN_POWER_DIVERT * Math.min(
      Math.abs(state.yawRate) / drive.traverseMax,
      1,
    );
  }
}

/**
 * The drive spool after `steps` steps of an open throttle from rest, summed step by step as updateDriveSpool sums it (275:
 * a migrated host's reading of a hull the old host stood up after the keyframe, driving since; no row or keyframe
 * carries its spool, and one built at rest pulled away 0.3 s behind the old host's: Horde arrivals parted 65 m).
 */
export function spoolFromRest(steps: number, dt: number = SIM_DT): number {
  let spool = 0;
  for (let k = 0; k < steps && spool < 1; k++) spool = Math.min(1, spool + dt / SPOOL_S);
  return spool;
}

function updateDriveSpool(state: TankState, drive: DriveStep, dt: number): void {
  if (!drive.grounded) {
    drive.rate = 0;
  }
  state._spool = drive.spoolTarget > 0
    ? Math.min(1, (state._spool || 0) + dt / SPOOL_S)
    : Math.max(0, (state._spool || 0) - dt / SPOOL_DECAY_S);
}

function applyTurnSpeedBleed(state: TankState, drive: DriveStep, dt: number): void {
  if (!drive.grounded || drive.traverseMax <= 1e-6 || state.yawRate === 0) return;
  const fade = clamp(
    (Math.abs(state.speed) / Math.max(drive.topSpeed, 1e-6) - TURN_BLEED_FADE_LO) /
      (TURN_BLEED_FADE_HI - TURN_BLEED_FADE_LO),
    0,
    1,
  );
  state.speed *= 1 - TURN_DIRECT_BLEED * fade *
    Math.min(Math.abs(state.yawRate) / drive.traverseMax, 1) * dt;
}

function applySlopeForces(
  entity: MovementEntity,
  debuff: MovementDebuffs,
  drive: DriveStep,
  speedBeforeSlope: number,
  dt: number,
): void {
  const { spec, state } = entity;
  const commandedPitch = drive.terrainPitch * Math.sign(drive.throttle || 1);
  const driveBlocked = drive.grounded && drive.throttle !== 0 && commandedPitch > 0 &&
    uphillDriveMargin(
      spec,
      drive.ground,
      commandedPitch,
      debuff.powerMult,
      debuff.accelMult,
    ) <= TERRAIN_MARGIN_EPS;
  const motionPitch = drive.terrainPitch * Math.sign(state.speed || drive.throttle || 1);
  const gripBlocked = drive.grounded && motionPitch > 0 &&
    trackGripMargin(spec, drive.ground, motionPitch) <= TERRAIN_MARGIN_EPS;
  if (driveBlocked || gripBlocked || drive.gripLost) state.slopeBlocked = true;
  // residual uphill speed never crosses a grade the tracks cannot hold (ARCHITECTURE §3.4)
  if (gripBlocked && state.speed * drive.terrainPitch > 0) {
    _blockedSpeed += Math.abs(state.speed);
    state.speed = 0;
  }
  if (!drive.grounded) return;
  const gravity = GRAVITY * drive.gravityScale;
  if (drive.gripLost) {
    // Impact physics (owner 2026-09-25: hulls "climbing walls"): a face steeper than the tracks hold is a slide,
    // not a hover — the full slope pull against sliding friction μ·g·cos θ, which opposes the motion and never
    // reverses it; there is no drive and no brake to hang on with, an immobilised hull slides the same.
    const pull = -gravity * detMath.sin(drive.terrainPitch) * dt;
    const friction = trackSlideCoefficient(spec, drive.ground) * gravity * Math.abs(detMath.cos(drive.terrainPitch)) * dt;
    let speed = state.speed + pull;
    speed = speed > 0 ? Math.max(0, speed - friction) : Math.min(0, speed + friction);
    state.speed = speed;
    return;
  }
  if (debuff.immobile) return;
  const slow = drive.throttle !== 0
    ? (1 - clamp((Math.abs(state.speed) - 1) / 2, 0, 1)) * (1 - (state._spool || 0))
    : 0;
  const gravityShare = gripBlocked
    ? 1
    : (drive.throttle !== 0 ? 0.3 + 0.7 * slow : 1);
  const pull = gravity * detMath.sin(drive.terrainPitch);
  state.speed += -pull * dt * gravityShare;
  // static hold: a stopped hull with no throttle stays put when the holding decel (coast, brake or a wreck's
  // locked tracks) matches the grade's pull — no creep, no jitter at rest
  if (drive.throttle === 0 && Math.abs(speedBeforeSlope) < STATIC_HOLD_EPS_MPS && Math.abs(pull) <= drive.rate + 1e-9) {
    state.speed = 0;
  }
}

function applyClimbCreep(
  entity: MovementEntity,
  debuff: MovementDebuffs,
  drive: DriveStep,
  speedBeforeAcceleration: number,
  dt: number,
): void {
  const { spec, state } = entity;
  if (!drive.grounded || drive.gripLost || drive.throttle === 0 || drive.braking || debuff.immobile ||
      drive.targetSpeed * drive.throttle <= 0) return;
  const drivable = slopeSpeedFactor(
    spec,
    drive.ground,
    drive.terrainPitch * Math.sign(drive.throttle),
    debuff.powerMult,
    debuff.accelMult,
  );
  if (drivable <= 0.01) return;
  const creep = CLIMB_CREEP_MPS2 * Math.min(1, drivable / 0.15);
  const direction = Math.sign(drive.targetSpeed);
  const wanted = Math.min(
    speedBeforeAcceleration * direction + creep * dt,
    Math.abs(drive.targetSpeed),
  );
  if (state.speed * direction < wanted) state.speed = direction * wanted;
}

function updateLongitudinalSpeed(
  entity: MovementEntity,
  debuff: MovementDebuffs,
  drive: DriveStep,
  dt: number,
): void {
  const state = entity.state;
  prepareTargetSpeed(entity, debuff, drive);
  selectDriveRate(entity, debuff, drive);
  updateDriveSpool(state, drive, dt);
  const speedBeforeAcceleration = state.speed;
  state.speed = approach(state.speed, drive.targetSpeed, drive.rate * dt);
  applyTurnSpeedBleed(state, drive, dt);
  applySlopeForces(entity, debuff, drive, state.speed, dt);
  applyClimbCreep(entity, debuff, drive, speedBeforeAcceleration, dt);
  // a slide is not geared: a hull sliding backwards down a face is bounded by the top-speed cap, not the reverse gear;
  // nor is a flight (physics lane, 2026-10-03): a hull leaving a slide or a launch backwards kept 12 m/s one tick and
  // 5 m/s the next
  const reverseCap = drive.gripLost || !drive.grounded ? drive.topSpeed : drive.reverseSpeed;
  state.speed = clamp(
    state.speed,
    -reverseCap * OVERSPEED_CAP,
    forwardCeiling(drive, speedBeforeAcceleration, dt),
  );
}

/** The step's forward speed ceiling: the drivetrain's, or past it a launch's (turbo-spin-275; RulesetPhysics
 *  launchCeilingMps): held in flight, bled off on the ground from the speed the step began with. */
function forwardCeiling(drive: DriveStep, speedAtStart: number, dt: number): number {
  const geared = drive.topSpeed * OVERSPEED_CAP;
  if (!(drive.launchCeiling > geared)) return geared;
  if (!drive.grounded) return drive.launchCeiling;
  return clamp(speedAtStart - LAUNCH_OVERSPEED_BLEED_MPS2 * dt, geared, drive.launchCeiling);
}

/**
 * Advance one tank by `dt` seconds: terrain-resistance-gated hp/t acceleration,
 * slope penalty/overspeed + gravity slide, pivot/neutral track steering with
 * reverse flip, 4-corner attitude spring with inertial pitch, turret/gun chase
 * of `input.aimPoint` with hull-space limits, and dispersion bloom integration.
 * Mutates `entity.state` in place; touches nothing else.
 *
 * @param {object} entity - `{ spec, state, input, combat }` (combat may be null ⇒ healthy).
 *   Optional `entity.rigidGear === true` (the Studio's conformStudioActor poses
 *   a hull with it; battle hulls keep it false) hard-clamps every
 *   support fan line — see the FAN_YIELD_* / r5 hard-gate note in the solve.
 * @param {object} heightField - `{ getHeightAt(x,z), getNormalAt(x,z), getGroundType(x,z) }`.
 * @param {number} dt - Timestep in seconds (SIM_DT in-game).
 * @param {?function} collide - Optional `(pos, radiusM, outPush) => boolean` circle
 *   pushback provided by integration; when it returns true, `outPush` is added to `pos`.
 * @returns {void}
 */
export function updateTank(
  entity: MovementEntity,
  heightField: MovementHeightField,
  dt: number,
  collide: MovementCollisionResolver | null = null,
): void {
  // perf-r3b: terrain probes below run dozens of times per tank per frame
  // (pose corners and per-wheel gear lines). Real battles
  // provide the baked 1 m grid (≤ ~1 cm from the analytic surface); selftest
  // fixtures don't and keep their exact synthetic function.
  // Height-field samplers are closure-backed pure functions in both browser
  // and headless worlds. Selecting the method reference directly avoids one
  // short-lived closure per tank per 60 Hz tick (and matches map/headless
  // collision callers).
  const hAt = heightField.getContactHeightAt ?? heightField.getHeightAtFast ?? heightField.getHeightAt;
  const terrainAt = heightField.getTerrainContactHeightAt ?? hAt;
  if (!(dt > 0)) return;
  _supportLines = heightField.sampleSupportLines ?? null;
  const spec = entity.spec;
  const state = entity.state;
  const debuff = readDebuffs(entity.combat, state._debuff);
  const groundedAtStart = state.grounded !== false;
  const body = state._body;
  body.dynamicSupport = false;
  const upYAtStart = detMath.cos(state.visualPitch || 0) * detMath.cos(state.visualRoll || 0);
  // A grounded tank on extreme authored terrain still belongs to the normal
  // support solver. Enter the rigid tumble phase automatically only after the
  // center of mass has genuinely crossed the side; lesser tilts need a launch
  // or landing/contact impulse (hullBodyMode.ts owns the overturn's hysteresis).
  updateHullOverturn(state, upYAtStart);
  const landingImpactAtStart = Number.isFinite(state.landingImpactMps)
    ? state.landingImpactMps : 0;
  state.slopeBlocked = false;
  _blockedSpeed = 0;
  _rotationDrop = 0;
  _rotationRise = 0;
  _supportRate = 0;
  _tippedThisTick = false;
  _wholeTrackOnGround = true;
  _supportStation.valid = false;
  _supportStation.guard = false;

  const drive = prepareDriveStep(entity, heightField, debuff, body);
  updateHullTraverse(entity, debuff, drive, dt);
  updateLongitudinalSpeed(entity, debuff, drive, dt);

  // ---- integrate position (+ decaying recoil translation) & stick to terrain ----
  const spr = state._spring;
  integrateHorizontalMotion(spec, state, heightField, collide, drive.forwardX, drive.forwardZ, dt);
  pushOffTerrainWalls(spec, state, terrainAt, drive.forwardX, drive.forwardZ);

  // ---- terrain contact: line sampling, plane fit, attitude spring, SUPPORT ----
  // r5 hard-gate fix. The old model snapped pos.y to the height under the hull
  // CENTER and tilted a rigid plane from 4 corner samples — on 2–8 m terrain
  // features that buried the rendered tracks up to 1.7 m (and levitated the
  // whole contact patch on crests) because nothing ever resolved penetration.
  // Now: (1) sample N points along BOTH track contact lines at the settled
  // post-integration pose, (2) least-squares fit the terrain plane for the
  // spring targets, (3) after the spring step, raise pos.y to the LARGEST
  // height deficit over all contact samples (support-polygon clamp) so no
  // contact point renders below the heightfield and — since the max deficit
  // point sits exactly ON the ground — the patch can never fully levitate.
  const priorSpeed = state._prevSpeed;
  const dvdt = clamp((state.speed - priorSpeed) / dt, -DVDT_CLAMP, DVDT_CLAMP);
  // Braking in either direction gets a slightly softer visual transfer than
  // acceleration. This removes the exaggerated nose lurch without muting
  // launch squat or collision flinch.
  // A slide has no traction to transfer weight with (physics lane, 2026-10-03): a hull sliding down a face it cannot
  // hold dipped its nose 0.1 rad under the slide's own acceleration, lost the face with its tail and bounced down it.
  const poseDvdt = drive.gripLost ? 0 : priorSpeed * dvdt < 0 ? dvdt * BRAKE_DIVE_MULT : dvdt;
  state._prevSpeed = state.speed;

  // Predicted visual turn-lean sway (tankFactory adds it to rotation.z): fold
  // it into the effective roll so hard fast turns keep the leaned track edge
  // above ground too.
  const swayTarget = clamp(state.yawRate * state.speed * SWAY_GAIN, -SWAY_CLAMP, SWAY_CLAMP);
  state._swayEst += (swayTarget - state._swayEst) *
    (1 - detMath.exp(-dt / SWAY_TAU_S));

  const susp = state._susp;

  // ---- hull attitude spring: terrain target + inertial pitch (nose dip/lift) ----
  // PERCH boost (see the constants): balancing on a single line-end contact
  // stiffens/critically-damps the PITCH axis so the hull tips onto its second
  // contact at gravity rate instead of hanging off one end for several ticks.
  state._perch = groundedAtStart
    ? Math.max(0, (state._perch || 0) - dt / PERCH_RELEASE_S)
    : 0;
  const perch = state._perch;
  // Swedish siege TDs have no conventional elevation mechanism: their
  // hydropneumatic suspension tilts the complete hull toward the sight line.
  // The mode is opt-in via the special-action edge. It feeds the same spring
  // and support solve used by terrain pitch, so it adds no render-time work or
  // duplicate collision pose. At rest, the existing static-pose cache resumes.
  const fixedHydraulicGun = hasFixedHydraulicGun(spec);
  const suspensionAimPitch = updateSuspensionAim(entity, fixedHydraulicGun, dt);
  // Once unsupported, terrain below cannot torque the hull. The spring's two
  // rate fields become the rigid body's pitch/roll angular velocity until
  // contact resumes, so the launch attitude evolves continuously instead of
  // being critically damped in mid-air. Reusing this already-authoritative
  // state keeps snapshots, armor pose and local prediction on one attitude.
  const targetPitch = groundedAtStart
    ? state._terr.pitch + suspensionAimPitch
    : spr.pitch;
  const targetRoll = groundedAtStart ? state._terr.roll : spr.roll;
  _spinFrame = boostedFlight(state) ? hullThrustFrame(spec) : null;
  _spinRules = entity.modeAirSpin ?? null;
  const turnContact = trackContactOf(entity);
  _landingTurn.halfLength = turnContact ? turnContact.halfLenM : SUPPORT_LEN_FRAC * spec.dims.hullLengthM;
  _landingTurn.halfWidth = turnContact ? turnContact.halfWidM : HALF_WID_FRAC * spec.dims.widthM;
  _landingTurn.height = spec.dims.heightM;
  updateHullAttitude(
    state,
    body,
    groundedAtStart,
    targetPitch,
    targetRoll,
    perch,
    landingImpactAtStart,
    upYAtStart,
    dt,
    state._terr.pitch + suspensionAimPitch,
    state._terr.roll,
    drive,
  );
  const upYAfterAttitude = detMath.cos(state.visualPitch) * detMath.cos(state.visualRoll);

  // ---- mirror of tankFactory's visual susp rock layer -----------------------
  // syncFromState (which runs right after this tick) will render the hull at
  // rotation.set(-(visualPitch + suspP), yaw, visualRoll + suspR + sway) —
  // replicate its spring tick-for-tick so the support solve below clears the
  // terrain at the pose that actually reaches the screen.
  // the gravity the tracks hold the hull against on a grade (physics lane round 5), in the hull's frame: along the hull it
  // loads the downhill end, across it the downhill track; a slide, or a hull on its shell, holds none. The grade is the
  // ground's under the tracks, the terrain fit's: not the hull's own attitude, which carries the posture a hydraulic
  // suspension aims it with (a UDES 03 laying 9 degrees nose-up on flat ground holds no gravity along it) and a shot's
  // recoil (an IFV firing on a level range held a posture after every shot).
  const heldGravity = groundedAtStart && !drive.gripLost && !body.tumbling ? GRAVITY * drive.gravityScale : 0;
  holdTransferAngles(entity, spec, heldGravity * detMath.sin(state._terr.pitch), heldGravity * detMath.sin(state._terr.roll),
    _holdTransfer);
  // the posture is the hull's attitude over its planted tracks: the spring's attitude plus the hold, one attitude for the
  // armour, the bores and launch mouths, the aim solves, the snapshot and the renderer
  const hold = state._hold ?? (state._hold = { p: 0, r: 0, pv: 0, rv: 0 });
  const holdSeat = state._holdSeat ?? (state._holdSeat = { p: 0, r: 0, pv: 0, rv: 0 });
  updateHullHold(state, _holdTransfer.dive * SUSP_VIS_P, _holdTransfer.roll * SUSP_VIS_R, perch, dt);
  const heldPitch = hold.p + holdSeat.p, heldRoll = hold.r + holdSeat.r;
  state.visualPitch = spr.pitch + heldPitch;
  state.visualRoll = spr.roll + heldRoll;
  // a level landing on the tracks nods the hull about its centre of mass (not one on its shell, nor one met tilted)
  const levelLanding = landingImpactAtStart > 0 && !body.tumbling && upYAtStart >= TUMBLE_ENTER_UP_Y
    && Math.abs(wrapAngle(state._terr.pitch - spr.pitch)) < LANDING_NOD_LEVEL_RAD
    && Math.abs(wrapAngle(state._terr.roll - spr.roll)) < LANDING_NOD_LEVEL_RAD;
  updateSuspensionRock(spec, state, hAt, groundedAtStart, poseDvdt,
    levelLanding ? landingNodRate(spec, landingImpactAtStart) : 0, perch, dt);

  // ---- support solve: no contact sample below ground at the rendered pose ----
  // Effective RENDERED attitude (movement space): rotation.x = -(pitch +
  // suspP×VIS); roll adds. The susp/sway layers carry the renderer's visibility
  // amplification (the hit/recoil flinch is the visual's own, audit M9).
  // Sampling, plane fit and clamp all run at THIS post-step attitude in one
  // pass — sampling at the pre-step attitude left a Δattitude × lever × slope
  // height error that the visibility amplification turned into multi-cm
  // track burial on rough ground (r3 drive gate). The fit lands in state._terr
  // for the NEXT tick's spring targets/slope logic (one-tick-old plane —
  // imperceptible at 60 Hz, and exactly the pre-existing contract).
  // the tracks are seated at the attitude without the dive (SuspensionRockState.d) or the posture held over them
  // (state._hold): the hull pitches and rolls over them; off a whole-track seat that posture is seated with them
  const pitchEff = spr.pitch + holdSeat.p + (susp.p - susp.d) * SUSP_VIS_P;
  const rollEff = spr.roll + holdSeat.r + susp.r * SUSP_VIS_R + state._swayEst * SWAY_VIS;
  // Static-pose cache: a parked, settled tank re-uses the solved height instead
  // of re-sampling the (static) heightfield every tick. The rigid-gear flag is
  // part of the key: a mesh swap landing on a PARKED tank (deferred stream-in)
  // must re-solve immediately with the yield zeroed, not sit on a stale
  // yielded height with rigid wheels in the dirt.
  const recordReadsBefore = heightField.recordReads ?? 0;
  _standsOnDeck = heightField.standingDeck === true;
  _edgeField = typeof heightField.topEdgeStations === 'function' ? heightField : null;
  solveSupportHeight(
    entity,
    hAt,
    terrainAt,
    groundedAtStart,
    pitchEff,
    rollEff,
    upYAfterAttitude,
    suspensionAimPitch,
    dt,
  );
  _supportOnRecord = (heightField.recordReads ?? 0) > recordReadsBefore;

  // The ground's grade along the travel under a hull in flight, per horizontal metre (physics lane, 2026-10-03). The
  // track samples just taken lie at z·cos(pitch) along the travel, so their fit's rise per hull-local metre (the sine of
  // the plane pitch it reads) is the grade times that cosine; past 72 degrees of pitch they stack over one point and two
  // world samples read it instead. A hull that left a 45-degree flank nose-down read the flank as level, landed on it at
  // 18.7 m/s "closing" against ground that was falling away at 14.4 m/s under its travel, and took 4632 hp. (Round 6:
  // the rise is the sine of the fit's pitch since the fit takes the arcsine, 4549734b3; its tangent read a 46-degree
  // face under a hull pitched 45 degrees as 57, the ground rising 47 % faster under the travel than it does.)
  if (!groundedAtStart) {
    const cosPitch = detMath.cos(pitchEff);
    _airGrade = Math.abs(cosPitch) > AIR_GRADE_MIN_COS
      ? detMath.sin(state._terr.fitPitch) / cosPitch
      : worldGradeAlong(hAt, state.pos.x, state.pos.z, drive.forwardX, drive.forwardZ);
  }
  // Loaded suspension follows the support envelope; once the droop limit is
  // exceeded, the chassis uses an independent ballistic phase until landing.
  _climbPaceMps = Number.isFinite(entity.climbPaceMps) ? Math.abs(entity.climbPaceMps!) : 0;
  updateVerticalContact(state, groundedAtStart, dt, drive);
  // a landing in flight is charged its closing along the normal of the face it meets (bounded rules keep their own)
  if (!groundedAtStart && state.fallImpactMps > 0 && !Number.isFinite(drive.bounceMaxHeight)) {
    state.fallImpactMps *= landingFaceShare(hAt, state.pos.x, state.pos.z, drive.forwardX, drive.forwardZ);
  }
  limitDiveToTravel(entity, spec, state);
  restDrawnEndsOnGround(spec, state, hAt, terrainAt, pitchEff + _stationTurn.angle, rollEff, dt);
  // Off a whole-track seat (a trench crossed, a crest, an edge) the dive is no longer the suspension's to keep apart from
  // the tracks: it joins the rock, which the support solve seats the tracks at (physics lane, 2026-10-03). Held apart,
  // a heavy hull nosing into an assault trench's far wall was thrown out of it and stalled nose-up on the wall.
  if (groundedAtStart && !_wholeTrackOnGround) {
    // (the bump stops' share stays drawn: it was never the dive's, nor the rock's the tracks are seated at)
    state._susp.d = state._susp.c;
    state._susp.dv = state._susp.cv;
    // the posture held over the tracks joins the attitude they are seated at, the hull's attitude unchanged
    holdSeat.p += hold.p;
    holdSeat.pv += hold.pv;
    holdSeat.r += hold.r;
    holdSeat.rv += hold.rv;
    hold.p = 0;
    hold.pv = 0;
    hold.r = 0;
    hold.rv = 0;
  }
  // the attitude this step ends at carries the posture as its travel left it (the gun lays, the armour and the shot read
  // it): a stop that took part of it takes it from the attitude in the same step, as it takes the dive from the rock
  state.visualPitch += hold.p + holdSeat.p - heldPitch;
  state.visualRoll += hold.r + holdSeat.r - heldRoll;

  updateGunLay(entity, debuff, drive.gunArc, drive.steer, dt);
  updateTrackScrollAndBloom(spec, state, debuff, dt);
}

/** Shared selector for sim, tank visual and camera presentation recoil. */
export function shotRecoilScale(
  spec: MovementSpec,
  shellSpec: MovementShellSpec | null = null,
): number {
  const cycleS = (shellSpec && shellSpec.reloadS) || spec.gun.reloadS;
  if (spec.gun.launcherMuzzles?.length) {
    if (usesLauncherMuzzles(spec.gun, shellSpec)) return 0;
    if (cycleS <= IFV_AUTOCANNON_MAX_CYCLE_S) return IFV_AUTOCANNON_RECOIL_SCALE;
  }
  return spec.role === 'ifv' && cycleS <= IFV_AUTOCANNON_MAX_CYCLE_S
    ? IFV_AUTOCANNON_RECOIL_SCALE : 1;
}

/**
 * Apply firing recoil (movement doc §6.4): a pitch/roll-rate kick to the hull
 * attitude spring that tips the hull away from the muzzle, a small backward
 * translation impulse that decays over ~0.4 s, and the afterShot bloom multiplier.
 * Call once per shot, after createShell (ARCHITECTURE §4 step 2c).
 *
 * @param {object} state - TankState of the firing tank (mutated).
 * @param {object} spec - TankSpec of the firing tank.
 * @param {object|null} shellSpec - Fired shell; distinguishes autocannon belts
 *   from the slower missile rail carried by the same IFV.
 * @returns {void}
 */
/** Ruleset launch request: the fired shell's world direction and the mode's recoil launch scale. */
export interface RecoilLaunch { scale: number; dirX: number; dirY: number; dirZ: number }

/** The slice of a movement state a jump or lift touches; TankState and the client's action state both satisfy it. */
interface LiftableState {
  overturned?: boolean;
  grounded?: boolean;
  verticalSpeed?: number;
  _ride?: { y?: number; v?: number; airTime?: number; grounded?: boolean; supportY?: number };
}

/** Lift the ride into flight: vertical velocity plus an immediate detach, so the next tick integrates the airborne
 * parabola instead of the loaded suspension spring (which would damp a 9 m/s launch to under 1 m/s in one step). */
function liftTankRide(state: LiftableState, upMps: number): void {
  if (!(upMps > 0)) return;
  state.verticalSpeed = Math.max(state.verticalSpeed || 0, 0) + upMps;
  const ride = state._ride;
  if (ride) {
    ride.v = Math.max(ride.v || 0, 0) + upMps;
    ride.airTime = 0;
    if (Number.isFinite(ride.y)) ride.y = (ride.y as number) + RIDE_DETACH_CLEARANCE_M + 0.005;
  }
  setHullGrounded(state, false);
}

/**
 * Jump (owner 2026-09-16, Turbo Ball F key): an upright hull gets `jumpMps` of upward velocity. Refused when
 * overturned or when the mode has no jump, so the key keeps its self-right meaning elsewhere. Round 30 (owner
 * 2026-09-20): it is a rocket — an airborne hull boosts again after JUMP_AIR_REPEAT_S of flight, so a held run
 * of presses climbs, and the ruleset launches are stronger.
 *
 * Physics lane (2026-10-03): the rocket has a ceiling. Each air boost used to add its full launch on top of the
 * climb, so mashing the key stacked +12.5 m/s every 0.35 s and flew a hull 6.6 km up on the Moon (262 m at 1 g).
 * A boost now tops the upward speed up to what carries the hull JUMP_CEILING_APEXES single-jump apexes above the
 * ground under it — a full double jump at the apex, then a hover at the ceiling — never further. `gravityScale` is
 * the ruleset's (entity.modeGravityScale); the ground is the ride's support seat.
 */
export function requestTankJump(
  state: LiftableState | null | undefined,
  jumpMps: number | null | undefined,
  gravityScale = 1,
): boolean {
  if (!state || !(jumpMps != null && jumpMps > 0)) return false;
  if (state.overturned === true) return false;
  const ride = state._ride;
  const airborne = tankAirborne(state);
  if (airborne && ride && (ride.airTime || 0) < JUMP_AIR_REPEAT_S) return false;
  if (!airborne || !ride) {
    liftTankRide(state, jumpMps);
    return true;
  }
  const gravity = GRAVITY * clamp(Number.isFinite(gravityScale) ? gravityScale : 1, 0.1, 3);
  const ceiling = JUMP_CEILING_APEXES * jumpMps * jumpMps / (2 * gravity);
  const y = Number.isFinite(ride.y) ? ride.y as number : 0;
  const ground = Number.isFinite(ride.supportY) ? ride.supportY as number : y;
  const room = ceiling - Math.max(0, y - ground);
  const rising = Math.max(ride.v || 0, 0);
  const wanted = Math.min(rising + jumpMps, room > 0 ? Math.sqrt(2 * gravity * room) : 0);
  if (wanted <= rising + 1e-3) return false;
  liftTankRide(state, wanted - rising);
  return true;
}


export { canTankBoost, tankAirborne } from './hullFlight.ts';

interface BoostState extends LiftableState {
  _boostNozzle?: number;
  _boostBurnS?: number;
  _boostsUsed?: number;
  _body?: { autoRighting?: boolean };
}

/** A boosted flight (thrust-boosts-279): a nozzle has fired since the ground. */
function boostedFlight(state: BoostState): boolean {
  return (state._boostNozzle ?? 0) !== 0;
}

/** Light a nozzle's burn: it fires from the next step for BOOST_BURN_S (driveBoost). */
function startBoost(state: BoostState, nozzle: number): void {
  state._boostNozzle = nozzle;
  state._boostBurnS = BOOST_BURN_S;
}

/** Clear the burn and the boosted flight (the ground, a reset). */
function endBoost(state: BoostState): void {
  state._boostNozzle = 0;
  state._boostBurnS = 0;
}

/**
 * A boost press (thrust-boosts-279; owner 2026-11-27: "we should be able to elevate/boost up multiple times into the sky",
 * and the side and rear boosts "just like a additional force vector added from that side"): the nozzle its drive picks
 * (hullFlight.ts boostNozzleFor: W or no drive the belly, S the nose, A/D a side) lights for a burn (driveBoost) that
 * pushes the hull and turns it by its own r x F, and nothing more: a fall goes on falling but for the push. On the ground
 * the press hops the hull at `hopMps` first (a burn that turns the hull fires once it is clear). Each press spends one of
 * the flight's `charges` (`_boostsUsed`, cleared on the ground), a ground press's included. Refused while the righting
 * torque holds the hull, while a burn is under way, with the flight's charges spent, and on the ground on its roof or
 * side (hullFlight.ts canTankBoost). The gap between presses is the caller's (sim/modeMoves.ts requestHullAirSpin). The
 * nozzle fired, or 0.
 */
export function requestTankBoost(
  state: BoostState | null | undefined, throttle: number, steer: number, rules: AirSpinRules,
): number {
  if (!state || !rules || !canTankBoost(state, rules.charges)) return 0;
  const nozzle = boostNozzleFor(throttle, steer);
  if (!tankAirborne(state)) liftTankRide(state, rules.hopMps);
  startBoost(state, nozzle);
  state._boostsUsed = (state._boostsUsed ?? 0) + 1;
  return nozzle;
}

/** The step's boost: the hull's thrust frame and the mode's rules, set by updateTank (null frame: no boosted flight). */
let _spinFrame: HullThrustFrame | null = null;
let _spinRules: AirSpinRules | null = null;

/**
 * (roster-growth-279) Drop the last step's references: updateTank sets its height samplers, support lines and edge field
 * for the hull it moves and leaves them for the next, so between battles they held the last battle's world (each closes
 * over its height field; a heap snapshot's path ran module > _edgeField > the support field > the world). The Garage
 * return calls it (game/state.ts releaseBattleCaches); a step sets every one again before it reads it.
 */
export function releaseMovementScratch(): void {
  _edgeField = null;
  _supportLines = null;
  _reachBaseH = null;
  _reachTerrainH = null;
  _spinFrame = null;
  _spinRules = null;
}
const _thrusters = createBoostThrusters();
const _thrustWorld: number[] = [0, 0, 0];
const _comBefore: number[] = [0, 0, 0];
const _comAfter: number[] = [0, 0, 0];

/** No burn this step (the renderer reads the nozzle as none). */
function clearThrust(state: TankState): void {
  const thrust = state._thrust ?? (state._thrust = createHullThrustState());
  thrust.nozzle = 0;
  thrust.level = 0;
  thrust.lift = 0;
  thrust.shove = 0;
}

/** The centre of mass's offset from the root in the world at the hull's present attitude (the spring's). */
function comOffset(state: TankState, frame: HullThrustFrame, out: number[]): number[] {
  const spring = state._spring;
  return hullToWorld(frame.comX, frame.comY, frame.comZ, detMath.sin(state.yaw), detMath.cos(state.yaw),
    detMath.sin(spring.pitch), detMath.cos(spring.pitch), detMath.sin(spring.roll), detMath.cos(spring.roll), out);
}

/**
 * A burning pair's push for `h` seconds: its force, along the mounts' direction at the hull's present attitude (the push
 * turns with the hull, as a rocket's does), changes the centre of mass's velocity. Its part along the heading joins the
 * run speed, the part across it the drift (the translation impulse, held through a boosted flight), the vertical part the
 * ride, never lifting the climb past the mode's cap (`climbCapMps`: vertical speed alone; a fall the push slows is no
 * climb). The share of the push applied (0..1), which the plumes draw and the turn takes.
 */
function applyBoostPush(state: TankState, thrusters: ReturnType<typeof boostThrusters>, h: number): number {
  const nozzle = thrusters.pair[0];
  const dv = 2 * nozzle.accel * h;
  if (!(dv > 0)) return 0;
  const spring = state._spring;
  const sy = detMath.sin(state.yaw), cy = detMath.cos(state.yaw);
  hullToWorld(nozzle.dx * dv, nozzle.dy * dv, nozzle.dz * dv, sy, cy, detMath.sin(spring.pitch), detMath.cos(spring.pitch),
    detMath.sin(spring.roll), detMath.cos(spring.roll), _thrustWorld);
  const wx = _thrustWorld[0]!, wz = _thrustWorld[2]!;
  const full = _thrustWorld[1]!;
  const ride = state._ride;
  const v = ride.v || 0;
  const cap = _spinRules && Number.isFinite(_spinRules.climbCapMps) ? _spinRules.climbCapMps : Infinity;
  const wy = full > 0 && v + full > cap ? Math.max(0, cap - v) : full;
  const along = wx * sy + wz * cy;
  state.speed = clamp(state.speed + along, -LAUNCH_SPEED_CAP_MPS, LAUNCH_SPEED_CAP_MPS);
  spring.recoilVX += wx - along * sy;
  spring.recoilVZ += wz - along * cy;
  ride.v = v + wy;
  state.verticalSpeed = ride.v;
  return wy === full ? 1 : Math.min(1, Math.sqrt(wx * wx + wy * wy + wz * wz) / dv);
}

/**
 * The burn's step (thrust-boosts-279): the nozzle pair's push on the centre of mass (applyBoostPush) and its r x F on the
 * hull's spin, at a constant thrust while the burn has time left; then nothing. The spin the burn leaves is the hull's
 * own: the flight's drag bleeds it (updateRigidAttitude) and the ground takes the landing.
 *
 * A burn that turns the hull (all but the belly's) waits until the hull is clear of the ground by what a turn sweeps about
 * its centre of mass (BOOST_CLEAR_SCALE of the reach from the centre of mass to the track contact's end for a pitch, its
 * side for a roll, less the centre of mass's height; `_landingTurn` this step): a ground press's hop, or a press just off
 * the ground, fires once it can, never planting the nose or a side on its first tick. While it waits the hop's belly jets
 * show (`lift`).
 */
function driveBoost(state: TankState, spring: AttitudeSpringState, dt: number): void {
  const nozzle = state._boostNozzle;
  const frame = _spinFrame;
  if (!nozzle || !(state._boostBurnS > 0) || !(dt > 0) || !frame) return;
  const thrust = state._thrust;
  thrust.nozzle = nozzle;
  if (nozzle !== BOOST_NOZZLES.UP && state._boostBurnS >= BOOST_BURN_S - 1e-9) {
    const ride = state._ride;
    const clear = Number.isFinite(ride.supportY) ? ride.y - ride.supportY : Infinity;
    const side = nozzle === BOOST_NOZZLES.LEFT || nozzle === BOOST_NOZZLES.RIGHT;
    const sweep = side ? _landingTurn.halfWidth : _landingTurn.halfLength;
    const reach = detMath.hypot(sweep, frame.comY) - frame.comY;
    if (clear < reach * BOOST_CLEAR_SCALE) {
      thrust.lift = 1;
      return;
    }
  }
  // whole steps (twelve at 60 Hz for 0.2 s): the burn ends when under half a step is left, so the burn's time a checkpoint
  // carries to within its rounding never changes a step's push
  const h = dt;
  const shove = boostShove(nozzle, _spinRules);
  thrust.shove = shove;
  const thrusters = boostThrusters(frame, nozzle, shove, _thrusters);
  const level = shove > 0 ? applyBoostPush(state, thrusters, h) : 0;
  thrust.level = level;
  spring.pitchV += thrusters.alphaPitch * level * h;
  spring.rollV += thrusters.alphaRoll * level * h;
  const left = state._boostBurnS - h;
  state._boostBurnS = left < 0.5 * h ? 0 : left;
}

/**
 * Turbo (turbo-spin-275; owner 2026-11-22: "add another thing with going up called turbo - it makes you go launch forward
 * for a short bit. cool to combine with a boost that sends you in air then go forward"): a forward leap along the hull's
 * heading. The run speed gains `forwardMps` (never past LAUNCH_SPEED_CAP_MPS, the ruleset launches' bound) and the hull
 * leaves the ground at `liftMps`, so on the ground it lunges a short hop forward instead of losing the speed to its tracks
 * in a few ticks. In flight it fires the butt's nozzles (thrust-boosts-279, Main's ruling 2: the rear boost): a burn
 * (driveBoost) that pushes the hull forward and a little up and pitches its nose down by its own r x F, the mode's
 * AirSpinRules.forwardMps along it, spending none of the flight's boosts. The last press takes the nozzle (thrust-boosts-279
 * r3; Kevin 2026-11-28: "Turbo cuts the burn"): Turbo fires whenever its tile is lit, and a boost's burn under way ends
 * where the butt's starts, so a ground boost and Turbo on one tick give the hop and the forward burn, not the rest of the
 * climb (a boost press still waits out a burn: hullFlight.ts canTankBoost).
 * Refused for a hull on its roof or side on the ground (its tracks face the sky) and while the righting torque holds it.
 * The cooldown is the caller's (sim/hullActions.ts).
 */
export function applyTankTurbo(state: TankState | null | undefined, forwardMps: number, liftMps: number): boolean {
  if (!state || !(forwardMps > 0)) return false;
  const airborne = tankAirborne(state);
  if ((state.overturned === true && !airborne) || state._body.autoRighting === true) return false;
  if (airborne) {
    startBoost(state, BOOST_NOZZLES.FORWARD);
    return true;
  }
  state.speed = clamp(state.speed + forwardMps, -LAUNCH_SPEED_CAP_MPS, LAUNCH_SPEED_CAP_MPS);
  liftTankRide(state, Math.max(0, liftMps || 0));
  return true;
}

/**
 * Shove a shell impact gives the hull it hits (owner 2026-09-16: "shells should have more physics effects that
 * knock you"): metres per second from calibre squared, shell speed and the victim's mass, times the ruleset scale.
 */
export function shellKnockMps(caliberMm: number, shellSpeedMps: number, massTons: number, scale = 1): number {
  // (physics stream F4, 2026-10-13; the coordinator: "a 12.7 mm round should knock with its own momentum") under the
  // reference calibre a round's shove goes with its momentum, its mass the cube of its calibre; from 105 mm up the square
  // stands as tuned. The 0.3 floor gave a 12.7 mm round the shove of a 31 mm shell, and an enemy's roof gun walked a
  // hull parked on it along at 6-44 mm/s.
  const cal = clamp((caliberMm || 105) / 105, KNOCK_CALIBRE_FLOOR, 2.2);
  const calibre = cal < 1 ? cal * cal * cal : cal * cal;
  const speed = clamp((shellSpeedMps || 800) / 900, 0.3, 2.0);
  const mass = massTons > 0 ? clamp(45 / massTons, 0.4, 2.5) : 1;
  return Math.min(9, 1.3 * calibre * speed * mass * Math.max(0, scale));
}

/** Apply an impact shove along the shell's world direction: a decaying translation impulse (the hull is shoved,
 * the drivetrain speed is untouched so a hit never becomes a lasting drive input — balance duels stay stable),
 * an attitude rock, and for heavy shoves a lift of the ride. */
export function applyShellKnock(
  state: TankState, dirX: number, dirY: number, dirZ: number, knockMps: number, gravityScale = 1,
): void {
  if (!(knockMps > 0)) return;
  const h = detMath.hypot(dirX, dirZ) || 1;
  const kx = dirX / h, kz = dirZ / h;
  const fx = detMath.sin(state.yaw), fz = detMath.cos(state.yaw);
  const along = kx * fx + kz * fz;
  const spr = state._spring;
  // (physics stream F4, 2026-10-13; the coordinator: "static friction") a grounded hull's tracks hold it against a shove
  // up to their grip over a step (KNOCK_GRIP_MU g dt, 8 cm/s at 1 g): only the excess moves it; a hull in flight takes the
  // whole shove. A hull hit by machine-gun rounds stays where it stands (a hull stacked on an enemy whose roof gun fired
  // into it crept off it at 6-44 mm/s); a cannon's 1.2-9 m/s shove keeps all but those 8 cm/s.
  const grip = state.grounded === false ? 0
    : KNOCK_GRIP_MU * GRAVITY * clamp(Number.isFinite(gravityScale) ? gravityScale : 1, 0.1, 3) * SIM_DT;
  const shove = Math.max(0, knockMps - grip);
  spr.recoilVX += kx * shove * KNOCK_TRANSLATION_GAIN;
  spr.recoilVZ += kz * shove * KNOCK_TRANSLATION_GAIN;
  // in flight a hit turns the hull by its rigid-body share, as a shot fired in flight does (fireRecoil): the rock is the
  // suspension's, and at Mars and Moon gravity a hit at the top of a boost spun the hull onto its back before it came
  // down, the air barely damping the spin (physics lane, 2026-10-03; Moon field audit)
  const turn = state.grounded === false ? AIR_RECOIL_TURN_SCALE : 1;
  spr.pitchV += -along * knockMps * 0.12 * turn;
  spr.rollV += (kx * fz - kz * fx) * knockMps * 0.12 * turn;
  if (knockMps > 2.5) liftTankRide(state, (knockMps - 2.5) * 0.35 + Math.max(0, dirY) * knockMps * 0.3);
}

export function fireRecoil(
  state: TankState,
  spec: MovementSpec,
  shellSpec: MovementShellSpec | null = null,
  launch: RecoilLaunch | null = null,
): void {
  const cal = spec.gun.caliberMm;
  const heavy = clamp((cal - 75) / 85, 0, 1); // 75 mm → light kick, 160 mm+ → max
  const kick = (RECOIL_KICK_MIN_DEGS + (RECOIL_KICK_MAX_DEGS - RECOIL_KICK_MIN_DEGS) * heavy)
    * DEG2RAD;
  const recoilScale = shotRecoilScale(spec, shellSpec);
  const spr = state._spring;
  // Split the kick onto hull axes from the gun's hull-relative azimuth:
  // firing forward lifts the nose; firing over the right side rocks the hull
  // left-side-down (= right side UP: positive roll under the renderer's
  // rotation.z = +visualRoll composition — see the roll-sign note up top).
  const ct = detMath.cos(state.turretYaw), st = detMath.sin(state.turretYaw);
  // In flight there is no suspension to rock against: the shot turns the whole hull about its centre of mass, the
  // impulse times the gun's height over the hull's inertia — a tenth of the rock (physics lane, 2026-10-03; at Mars
  // gravity a bot firing through a boost flight pitched over 95 degrees and came down on its back: the ground rock's
  // kick, three times a flight, and the air does not damp it back)
  const turn = state.grounded === false ? AIR_RECOIL_TURN_SCALE : 1;
  // (272) a rotary gun's round kicks, shoves and blooms by its share of a floor cycle (fireCycleFloor.ts floorShotShare):
  // a second of the Vulcan's fire disturbs the gun as a second at the floor does. At full size a round, three times the
  // shocks kept the M163's hull rocking and its reticle open: 3 % of its rounds hit an MBT at 120 m, not the floor's 42 %.
  const share = floorShotShare(spec.gun.autoloader);
  spr.pitchV += kick * ct * recoilScale * turn * share;
  spr.rollV += kick * st * recoilScale * turn * share;
  // Backward translation impulse along the horizontal gun direction.
  const gunYawWorld = state.yaw + state.turretYaw;
  const v = RECOIL_VEL_MPS * (0.7 + 0.6 * heavy) * recoilScale * share;
  spr.recoilVX -= detMath.sin(gunYawWorld) * v;
  spr.recoilVZ -= detMath.cos(gunYawWorld) * v;
  if (launch && launch.scale > 1) {
    // Ruleset launch (Turbo Ball): the recoil becomes a real velocity change opposite the muzzle — fire behind you
    // for a speed boost, fire downward to hop. The part along the hull joins the run speed, the lateral part rides
    // the decaying translation, the vertical part lifts the ride.
    const launchV = v * (launch.scale - 1);
    const h = detMath.hypot(launch.dirX, launch.dirZ) || 1;
    const lx = -launch.dirX / h, lz = -launch.dirZ / h;
    const fx = detMath.sin(state.yaw), fz = detMath.cos(state.yaw);
    const along = lx * fx + lz * fz;
    const down = Math.max(0, -launch.dirY);
    const horizontal = launchV * (1 - down);
    state.speed = clamp(state.speed + along * horizontal, -LAUNCH_SPEED_CAP_MPS, LAUNCH_SPEED_CAP_MPS);
    spr.recoilVX += (lx - along * fx) * horizontal * 0.5;
    spr.recoilVZ += (lz - along * fz) * horizontal * 0.5;
    if (down > 0.05) liftTankRide(state, launchV * down);
  }
  const rapidIfvShot = recoilScale < 1;
  const afterShotBloom = rapidIfvShot
    ? Math.min(spec.gun.bloom.afterShot, IFV_AUTOCANNON_AFTER_SHOT_BLOOM)
    : spec.gun.bloom.afterShot;
  state.bloomF *= share === 1 ? afterShotBloom : detMath.pow(afterShotBloom, share);
}

/**
 * Reticle dispersion radius r(D) in meters at range `distM` (movement doc §8):
 * `r(D) = baseAccuracy × (D / 100) × bloomF` where baseAccuracy is 2σ at 100 m.
 *
 * @param {object} spec - TankSpec.
 * @param {object} state - TankState (reads `bloomF`).
 * @param {number} distM - Range to the aim point in meters.
 * @returns {number} Dispersion radius (2σ) in meters at that range.
 */
export function computeDispersionRadM(
  spec: { gun: Pick<MovementGunSpec, 'baseAccuracy'> },
  state: { bloomF: number },
  distM: number,
): number {
  return spec.gun.baseAccuracy * (distM / 100) * state.bloomF;
}
