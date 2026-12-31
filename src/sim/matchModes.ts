/**
 * Deterministic objective-mode rules shared by browser-hosted, dedicated, and
 * local battles. This module owns no DOM, rendering, transport, or wall clock.
 * All positions are meters and every timer advances from the caller's fixed
 * simulation step.
 */
import {
  replenishAmmunition,
  totalAmmunition,
  totalAmmunitionCapacity,
} from './ammunition.ts';
import { createGunshipEscort, ESCORT_RULES, type EscortState } from './gunshipEscort.ts';
import { createStrandTracker, type StrandLaw } from './strandTracker.ts';
import { createAirSupport, STRIKE_TICK_HZ, type AirSupport, type AirSupportCheckpoint, type AirSupportView } from './airSupport.ts';
import { applyJuggernautScale } from './juggernautScale.ts';
import { setModeMultiplier } from './consumableRules.ts';
import { botDriven } from './botDriven.ts';
import type { MatchPlacement } from './matchPlacement.ts';
import { placementTankRadius } from './hullRadius.ts';
import { ASSAULT_LINE_FRACTIONS } from './assaultLines.ts';
import { MATCH_MODE_ARENA_HALF_EXTENT_M as WORLD_MARGIN_M } from './matchObjectiveLayouts.ts';
import {
  FLAG_CARRIER_SPEED_SCALE, HUNT_RULES, RULESET_SCORE_TARGETS, matchRulesetFor, type MatchRuleset,
  assaultWaveHealthScale, cacheHealChance, hordeMaxAlive, hordeWaveHealthScale, hordeWaveSpecial, hordeWaveSpeedScale,
  hordeTrickleS, hordeWaveTotal, MARS_DEFAULT_RULES, GUN_GAME_WEAPONS, rulesetSeatHullScale, type ArrivalRules, type RulesetPhysics, type AirSpinRules, type TurboRules,
} from './matchRuleset.ts';
import type { SwordRules } from './swordRules.ts';

/** The aerial unit's presentation view: what the mode state, the HUD, the cameras and the renderer read of a drone or
 * gunship in flight. Declared here, not in aerialCombat.ts, so the mode rules name it without importing the flight
 * model, whose launch seats read the vehicle auxiliary inventory and weapons (missionAttachment.ts): the rooms Worker
 * reaches these rules through matchRuleset's types and keeps src/vehicles out of its program (roomWorkerProgram.selftest).
 * aerialCombat.ts re-exports it for every other reader. */
export interface AerialView {
  kind: 'drone' | 'gunship'; active: boolean; launching: boolean;
  x: number; y: number; z: number; yaw: number; pitch: number;
  batteryS: number; cooldownS: number;
  /** A drone in flight: seconds until a recall is accepted (0 once the pilot is in its feed; sim/droneRecall.ts). */
  recallS?: number;
  /** A recalled drone: seconds until it is parked on its dock after flying home and landing (0 otherwise). */
  returnS?: number;
}

import {
  BATTLE_MODE_IDS, GAME_MODE_DEFINITIONS, GAME_MODE_IDS, PRACTICE_MODE_IDS, isPracticeMode, normalizeGameMode,
  type GameModeDefinition, type GameModeId, type ObjectiveTeam,
} from './gameModeCatalog.ts';

import * as detMath from './detMath.ts';
// The mode ids and definitions live in gameModeCatalog.ts (the boot graph reads them without this controller).
export { BATTLE_MODE_IDS, GAME_MODE_DEFINITIONS, GAME_MODE_IDS, PRACTICE_MODE_IDS, isPracticeMode, normalizeGameMode };
export type { GameModeId, ObjectiveTeam };

// Score targets, respawn delays, mode speed / gravity, the flag-carrier penalty, the Horde wave
// repair and the Frontline Assault escalation are rules — they live in matchRuleset.ts so the sim,
// the authority, the HUD and the rule cards read one source. The constants below are geometry.
const FLAG_RADIUS_M = 8;
const FLAG_CAPTURE_RADIUS_M = 12;
const FLAG_RETURN_S = 18;
const ZONE_RADIUS_M = 30;
const ZONE_CAPTURE_S = 8;
/** Frontline's line placements the guard could not clear, the latest kept (MatchModeController.lineGuardFallbacks). */
const LINE_GUARD_FALLBACK_LOG = 16;
/** The golden angle (rad): a hunter's successive search points round its ring (268, item 10) spread evenly. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** An owned point's incursion alert repeats at most this often (a tank idling on the rim is one alert, not a stream). */
const ZONE_CONTEST_REPEAT_S = 20;
const ZONE_POINTS_PER_SECOND = 2;
export const ZONE_DESTRUCTION_POINTS = 25;
const BALL_RADIUS_M = 2.2;
// Frontline regroup (bots lane, 2026-10-03; Redrock Divide and Desert, 24 seeds each): the last sector decides the
// frontline. When the attack takes the second-to-last sector, its bots hold that sector until every living bot stands
// within the ruleset's regroupRadiusM of it, for at most regroupMaxS (25 s since gameplay-modes-228; 60 s before), then
// attack the last one together. A human of the attacking side within regroupHumanM of the last sector ends the wait.
const BALL_GOAL_RADIUS_M = 18;
const BALL_LINEAR_DRAG = 0.992;
/** The ball's horizontal coasting time constant: BALL_LINEAR_DRAG per 60 Hz step (2.08 s). */
const BALL_DRAG_TAU_S = -1 / (60 * detMath.log(BALL_LINEAR_DRAG));
/** A dodge's strike (flip-boost-276): what a hull mid-flip or mid-roll adds along the touch and up, past its velocity's. */
const BALL_FLIP_STRIKE_MPS = 6;
/** The share of a hull's ground velocity a touch carries into the ball (thrustBoosts.selftest (vi) reads it). */
export const BALL_DRIVE_CARRY = 0.82;
const BALL_FLIP_LIFT_MPS = 3;
const BALL_GRAVITY_MPS2 = 9.81;
const PICKUP_RADIUS_M = 7;
/** The Turbo Ball kick-off line-up (ball.kickoffM) and the CTF revive slot (flagPitch.respawnBackM): a team's hulls this far apart across the axis. */
const KICKOFF_SPACING_M = 14;
/** The team's sightings are refreshed this often (the honest hunt and search read them; a once-a-second rule). */
// Mars mode boost caches: the first drop and the interval between drops (seconds).

interface Vec3Like { x: number; y: number; z: number }
interface ObjectivePoint { x: number; z: number }
type MatchModeEventValue = string | number | boolean | null |
  MatchModeEventValue[] | { [key: string]: MatchModeEventValue };
type MatchModeEventPayload = Record<string, MatchModeEventValue>;

/**
 * A tank's place in the mode's life cycle (audit M4, 2026-11-02). The controller's setLife is its one writer, and keeps
 * the fields every other system reads consistent with it:
 *   alive    a live hull on the field                                 modeActive true,  combat.destroyed false
 *   down     destroyed, its wreck on the field (a revive may be due)  modeActive true,  combat.destroyed true
 *   benched  off the field in the pool: a wave not drawn, an arrival  modeActive false, combat.destroyed true
 *            still queued, a stranded hull, a placement retry
 *   rescued  an AC-130 convoy hull extracted: off the field for good  modeActive false, combat.destroyed false
 * A benched hull's combat.destroyed says "no live hull" to every in-play filter; a death is the move alive -> down and
 * only that move, so a bench is never scored, infected or respawned as a kill. Before, the life lived across modeActive,
 * combat.destroyed, an edge-detector map and the respawn timers, written in eight places.
 */
export type ModeLife = 'alive' | 'down' | 'benched' | 'rescued';
/** The moves setLife makes. A life may always stay what it is (alive -> alive is a living hull's revive: a kick-off, the
 *  range reset); a rescued hull has left for good. */
const LIFE_MOVES: Readonly<Record<ModeLife, readonly ModeLife[]>> = Object.freeze({
  alive: Object.freeze(['down', 'benched', 'rescued'] as const),
  down: Object.freeze(['alive', 'benched'] as const),
  benched: Object.freeze(['alive'] as const),
  rescued: Object.freeze([] as const),
});
const lifeMoves = (from: ModeLife, next: ModeLife): boolean => from === next || LIFE_MOVES[from].includes(next);

export interface MatchModeEntity {
  id: string;
  team: string;
  bot?: boolean;
  /** Driven by a player (a watcher's taken seat keeps `bot`, its role): botDriven.ts. */
  isPlayer?: boolean;
  spec?: {dims:{widthM:number;heightM:number;hullLengthM:number};armor:{boundingRadiusM?:number};role?:string;topSpeedKmh?:number};
  state: { pos: Vec3Like; yaw: number; speed: number; modeScale?:number;
    /** The translation impulse and the boosted flight (movement.ts TankState): the ball's touch reads them (flip-boost-276;
     *  thrust-boosts-279). */
    _spring?: { recoilVX: number; recoilVZ: number }; _boostNozzle?: number };
  combat: {
    hp: number;
    maxHp: number;
    destroyed: boolean;
    ammo: number[];
    ammoCapacity: number[];
    equipMults?: Partial<Record<string, number>>;
  };
  input?: {aimPoint?:Vec3Like};
  aerial?: AerialView;
  /** On the field: derived from modeLife by the controller (alive or down); the drivers' setActive hook mirrors it. */
  modeActive?: boolean;
  /** Where the tank stands in the mode's life cycle (ModeLife); written only by the controller's setLife. */
  modeLife?: ModeLife;
  /** The lives this tank has begun: every revive starts one (lag compensation never rewinds a hull into an earlier one). */
  modeLives?: number;
  modeSpeedMultiplier?: number;
  /** The destination both builders' mode route push last sent this bot; a revive clears it (the next push lands). */
  _modeTargetX?: number;
  _modeTargetZ?: number;
  /** Ruleset gravity scale (matchRuleset.ts) the movement and ballistics read. */
  modeGravityScale?: number;
  /** Ruleset jump launch, recoil launch and impact-knock scales (matchRuleset.ts) the sims read. */
  modeJumpMps?: number | null;
  /** Turbo and the air spin (turbo-spin-275), stamped with the jump. */
  modeTurbo?: TurboRules | null;
  modeAirSpin?: AirSpinRules | null;
  /** Sword Tanks' blade rules (sword-tanks-281): the movement lays the turret by them (movement.ts updateSwordLay). */
  modeSword?: SwordRules | null;
  modeRecoilLaunchScale?: number;
  modeShellKnockScale?: number;
  /** Ruleset impact physics block (matchRuleset.ts) the movement reads for the landing rebound. */
  modePhysics?: RulesetPhysics | null;
}

/**
 * A Frontline line placement the guard could not clear (268, item 10): every candidate it tried, flat (x, z, its nearest
 * living attacker in metres, 1 when an attacker's terrain sight reached it), and the one it stood the defender on, the
 * clearest. The aggression receipt re-measures them to prove no candidate was clear.
 */
export interface LineGuardFallback {
  id: string;
  atS: number;
  chosenX: number;
  chosenZ: number;
  candidates: readonly number[];
}

export interface MatchModeSpawn {
  x: number;
  z: number;
  yaw: number;
  /** Already placed by its director (placement.respawn: Frontline's line slot); the revive stands the hull on it as it is. */
  placed?: boolean;
}

interface MatchModeHooks<Entity extends MatchModeEntity> {
  revive(entity: Entity, spawn: MatchModeSpawn, healthScale: number): void;
  setActive?(entity: Entity, active: boolean): void;
  setWeaponStage?(entity: Entity, stage: number): void;
  terrainHeight?(x: number, z: number): number;
  ballFloorHeight?(x: number, z: number, previousBottomY: number): number;
  emit?(type: string, payload: MatchModeEventPayload): void;
  /** Whether a destroyed hull comes back under the ruleset's respawn (default: every one). The training battle's driver
   *  answers no for a scene's hull its scene has finished (273: sim/trainingGround.ts `staysDown`); no other passes it. */
  respawns?(entity: Entity): boolean;
  /**
   * A stranded hull (MatchRuleset.stranded; sim/strandTracker.ts), in the modes that scuttle one (Sword Tanks): the driver
   * scuttles it, the enemy that struck it within the rule's ring-out window of `sinceS` (when its stranding began) taking
   * the kill as a ring-out. Called from step().
   */
  strand?(entity: Entity, sinceS: number): void;
}

interface MatchModeControllerOptions<Entity extends MatchModeEntity>
  extends MatchModeHooks<Entity> {
  mode?: string;
  entities: Entity[];
  seed?: number;
  placement?: MatchPlacement;
  /** The rules this match plays by; derived from the mode when absent (campaign operations pass theirs). */
  ruleset?: MatchRuleset;
  /** The proving ground's laid-out range (game/state.ts plans it on the battlefield before the controller starts). */
  range?: ProvingRangePresentation | null;
  /**
   * What a side has spotted (gameplay-modes-228): both builders hand their spotting system in, mapped to the mode's
   * sides. The hunt routes, and the bots' honest search reads, only on this — never on a hidden enemy's live position.
   * Absent (headless fixtures), every living enemy counts as spotted.
   */
  spotting?: { isSpotted(id: string, side: ObjectiveTeam): boolean };
}

export type BotMission = 'carrier' | 'recover' | 'escort' | 'raid' | 'defend' | 'striker' | 'screen' | 'capture' | 'assault'
  | 'hunt' | 'counter' | 'keeper' | 'evade';
interface BotDestination {
  x: number; z: number; mission?: BotMission;
  /** Turbo Ball: the ball (public), whether a shot at it may go toward the opponent goal now, and whether that shot comes
   *  before a tank target farther than the ball (BallBotRules.shootBall.overTanks). */
  ball?: { x: number; y: number; z: number } | null; shootBall?: boolean; ballFirst?: boolean;
}
/** A side's last sighting of an enemy, refreshed from the spotting hook (`id`: the enemy's, so a scan needs no entry). */
interface Sighting { id: string; x: number; z: number; atS: number }

/**
 * A bravo hunter's search phase (round 8 Y2, s2-06): what its last plan sent it to. 'risen' (revived, not planned yet),
 * 'quarry' (an enemy its side spots), 'sighting' (its side's freshest sighting it has not spent), 'lead' (a director
 * arrival's lead point), 'sweep' (a spiral round its own anchor), 'ring' (the ring round the side's last contact, else
 * round the opponents' deployment).
 */
export const HUNT_SEARCH_PHASES = Object.freeze(['risen', 'quarry', 'sighting', 'lead', 'sweep', 'ring'] as const);
export type HuntSearchPhase = (typeof HUNT_SEARCH_PHASES)[number];
/**
 * A bravo hunter's search (268 item 10; round 8 Y2, s2-06: one record, carried in the mode checkpoint): its phase; its
 * anchor (x, z, atS: where it rose, its spent sighting or its reached lead, the sweep's centre, and since when); a
 * director arrival's lead point (null once reached, or for a hull that rose anywhere else); whether it sweeps round its
 * own anchor; the newest sighting it has reached (spentAtS, null before any); the search points it has reached since its
 * last sighting (step). JSON-safe by construction (no NaN or infinities): the migration keyframe carries it as it is.
 */
export interface HuntSearch {
  phase: HuntSearchPhase;
  x: number; z: number; atS: number;
  lead: { x: number; z: number } | null;
  swept: boolean;
  spentAtS: number | null;
  step: number;
}

interface TeamScore { alpha: number; bravo: number }

interface FlagState {
  team: ObjectiveTeam;
  baseX: number;
  baseY: number;
  baseZ: number;
  x: number;
  y: number;
  z: number;
  status: 'home' | 'carried' | 'dropped';
  carrierId: string | null;
  returnAtS: number | null;
}

interface ZoneState {
  id: string;
  x: number;
  y: number;
  z: number;
  control: number;
  owner: ObjectiveTeam | null;
  contested: boolean;
}

interface BallState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  lastTouchId: string | null;
}

interface GoalState {
  team: ObjectiveTeam;
  x: number;
  y: number;
  z: number;
}

/** tactical map 2026-09-15: a team's spawn centre, so the map and the world can mark it. */
interface SpawnMarkerState {
  team: ObjectiveTeam;
  x: number;
  y: number;
  z: number;
}

interface PickupState {
  id: string;
  kind: 'heal' | 'ammo';
  x: number;
  y: number;
  z: number;
  active: boolean;
  spawnedWave: number;
  airDrop?: boolean; groundY?:number;startY?:number; landAtS?:number; expiresAtS?:number;
}

export interface MatchModePresentationState {
  id: GameModeId;
  label: string;
  perspectiveTeam: ObjectiveTeam;
  respawns: boolean;
  target: number | null;
  score: TeamScore;
  flags: FlagState[];
  zones: ZoneState[];
  ball: BallState | null;
  goals: GoalState[];
  spawns: SpawnMarkerState[];
  horde: {
    wave: number;
    alive: number;
    /** The wave's total (every hostile it brings, the queued ones included). */
    total: number;
    nextWaveInS: number;
    healChance: number;
    /** Hostiles still to arrive this wave, and the ones the humans must still destroy (alive + queued). */
    queued?: number;
    remaining?: number;
    /** A special wave: 'runner' (faster, light hulls first) or 'swarm' (more, weaker). */
    special?: 'runner' | 'swarm' | null;
  } | null;
  /** frontline_assault: sectors taken so far, the sector count and the final hold countdown. */
  line: { index: number; total: number; holdS: number } | null;
  pickups: PickupState[];
  playerAmmo: number | null;
  playerAmmoCapacity: number | null;
  aerial?: AerialView;
  escort?: EscortState;
  /** Air Support: the viewer's ledger and cooldowns, and every strike's public record (sim/airSupport.ts). */
  air?: AirSupportView;
  support?: {ammoReadyInS:number;healReadyInS:number};
  factions?: { id: string; team: ObjectiveTeam }[];
  boss?: { id: string; team: ObjectiveTeam; hp: number; maxHp: number };
  infection?: { survivors: number; infected: number };
  weaponStages?: { id: string; index: number }[];
  weaponStage?: { index: number; total: number; kills: number; required: number; name: string };
  /** proving_ground: the range's lanes, their target hulls and the range card (sim/provingGround.ts). */
  range?: ProvingRangePresentation;
  /**
   * The viewer's own wait while destroyed (death-flow-275, the respawn dial ui/respawnDial.ts): the whole seconds to its
   * revive as the controller has it armed (`respawnAt`, a refused placement's re-arm included), or `nextWave` where the
   * Horde brings a fallen human back with the next wave. Absent while alive or where no revive comes (one life, the
   * Juggernaut's boss). Whole seconds, so a peer's mode-state JSON changes once a second, not every snapshot.
   */
  respawn?: { inS: number | null; nextWave?: boolean };
}

/** A round's expected outcome on the range card: the reticle's bands (sim/penVerdict.ts PEN_RATIO). */
export type ProvingOutcome = 'pen' | 'marginal' | 'nopen';

/** One round of the player's loadout measured at one lane's range. */
export interface ProvingShellCard {
  /** The average round's penetration at the lane's range (mm). */
  penMm: number;
  /** Penetration over the effective armor laid on the target's centre of mass (0: no plate defeated or met). */
  ratio: number;
  outcome: ProvingOutcome;
  /** The thickest rolled homogeneous plate defeated at each of the range's plate angles (mm; 0 none). */
  plateMm: number[];
}

/** One lane of the proving ground as the HUD, the minimap and the receipts read it. */
export interface ProvingLanePresentation {
  index: number;
  rangeM: number;
  presentDeg: number;
  x: number;
  z: number;
  targetId: string;
  targetSpecId: string;
  targetName: string;
  /** Per shell slot of the player's loadout, in slot order. */
  shells: ProvingShellCard[];
}

/** One plate of the rack as the world dressing and the HUD read it (sim/provingGround.ts ProvingPlateMark). */
export interface ProvingPlatePresentation {
  index: number;
  id: string;
  mm: number;
  angleDeg: number;
  rangeM: number;
  /** The face's centre, the ground under its foot, the heading the face looks along, the face's width and height (m). */
  x: number;
  y: number;
  z: number;
  groundY: number;
  yaw: number;
  widthM: number;
  heightM: number;
  /** The player's strikes on its face, oldest first (PROVING_STRIKE_MARKS at most): across and up the face from its
   * centre (m) and the verdict (the dressing paints a hole, a gouge or a scrape). */
  strikes: ProvingStrikeMark[];
}

/** A strike's mark on a plate's face. */
export interface ProvingStrikeMark {
  u: number;
  v: number;
  kind: 'pen' | 'nonpen' | 'ricochet';
}

/** The player's last hit on the range (a lane's hull or a plate), as the range card reads it. */
export interface ProvingShotReadout {
  /** Grows with every hit: the card and the dressing redraw on a change. */
  serial: number;
  kind: string;
  targetId: string;
  targetName: string;
  shellName: string;
  /** The shooter's vehicle and the round's type (the card prices the round's average penetration at the range). */
  attackerSpecId: string;
  shellType: string;
  rangeM: number;
  penRollMm: number;
  effectiveMm: number;
  impactAngleDeg: number;
  damage: number;
}

/** The drive course as the world dressing reads it: its line, graded width and features (sim/provingGround.ts). */
export interface ProvingCoursePresentation {
  yaw: number;
  widthM: number;
  start: { x: number; z: number };
  end: { x: number; z: number };
  features: { kind: 'ramp' | 'ditch' | 'moguls' | 'sideSlope'; x0: number; z0: number; x1: number; z1: number; first: number; second: number }[];
}

/** The proving ground's range: the firing line, the lanes, the plate angles the card measures against, the plate rack
 * and the drive course. */
export interface ProvingRangePresentation {
  mapId: string;
  moving: boolean;
  plateAnglesDeg: number[];
  origin: { x: number; z: number };
  lanes: ProvingLanePresentation[];
  plates: ProvingPlatePresentation[];
  course: ProvingCoursePresentation;
  /** The player's last hit (null until the first, and after a reset). */
  lastShot: ProvingShotReadout | null;
}

/** Sealed host checkpoint; never publish this private respawn state to spectators. */
export interface ModeCheckpoint {
  elapsedS: number; score: TeamScore; weaponKills: [string, number][];
  teams: [string, ObjectiveTeam][]; respawns: [string, { atS: number; healthScale: number }][];
  destroyed: [string, boolean][]; scored: string[]; escortRescued?: string[]; support?:{ammoAt:number;healAt:number;sequence:number;pickups:PickupState[]};
  /** Every tank's life (audit M4); a checkpoint written before it derives them from `destroyed` and the waves' inactive. */
  lives?: [string, ModeLife][];
  /**
   * The hostiles the old host stood up after this checkpoint's capture from a respawn they were due (275), whose revives
   * the resume replayed, with the mode time each was told at (migrationState.ts checkpointAfterRevives); never in a
   * captured checkpoint: a Horde arrival refused and due again (retryArrival), an Infected arrival on its ring. The
   * restore takes each up as made, in its turn among the Horde's trickle arrivals: its point found as the old host's was
   * (the draws), the hunter's search and lead from it (takeArrival). Before, their draws and leads were not taken: the
   * next arrival took the point the old host had given this one.
   */
  ringRisen?: [string, number][];
  /** (292) The Infected ring's sector due next (arrivalPoint; the Horde's rides its own state): a new host's was its
   *  opening's, so the next infected rose on another bearing than the old host's. Absent in other modes. */
  ringSector?: number;
  /** Air Support's ledger, cooldowns and strikes in the air. */
  air?: AirSupportCheckpoint;
  /** The wave modes' own state (round 2, the critic's E12: a migrated host restarted Endless Horde at wave 1 and Frontline
   *  at its first sector, every hostile revived). Mode time throughout (the elapsedS base). */
  waves?: WaveCheckpoint;
  /** The objective modes' pitch (audit M1, 2026-11-02: a migrated host reset Zone Control, Mars, CTF and Turbo Ball to
   *  kick-off): flags, zones outside Frontline's line, the ball and its clocks. Mode time throughout. */
  objectives?: ObjectiveCheckpoint;
  /** The honest hunt (round 8 Y2, s2-06: a migrated host's hunters started their search over, back to the deployment
   *  ring or a lead its own opening drew): each hunter's search, its plan, the sides' sightings and refresh clock, the
   *  last contact and the arrivals' lead seed. Mode time throughout; null stands for "never". */
  hunt?: HuntCheckpoint;
  /** The stranded tracker of a mode that scuttles a stranded hull (sword-tanks-281; MatchRuleset.stranded): when it last
   *  looked (null: never), each hull's best reach of the enemy and since when, and where a bot's spell began. Mode time. */
  strand?: { atS: number | null; track: [id: string, bestM: number, sinceS: number][]; at?: [id: string, x: number, z: number][] };
  /** The mode's two seeded streams where the old host left them (gaps 274, G1: a migrated host drew from its own seed,
   *  restarted, so the next Horde or Frontline wave fielded other hulls than the old host's, and the caches fell
   *  elsewhere): the draws (the waves' shuffles, the caches) and the arrival points (the rings, the line slots). */
  rng: [draws: number, arrivals: number];
}
interface HuntCheckpoint {
  searches: [string, HuntSearch][];
  plans: [string, { x: number; z: number }][];
  planAtS: number | null;
  lastContact: { x: number; z: number; atS: number } | null;
  sightings: { alpha: Sighting[]; bravo: Sighting[] };
  intelAtS: number | null;
  arrivals: number;
}
interface ObjectiveCheckpoint {
  flags: { team: ObjectiveTeam; x: number; y: number; z: number; status: FlagState['status']; carrierId: string | null; returnAtS: number | null }[];
  zones: { id: string; control: number; owner: ObjectiveTeam | null; contested: boolean }[];
  ball: BallState | null; ballActiveAtS: number; lastBallTouchS: number | null;
  /** The CTF raid's stages (round 8 Y2 fix-up r3: a migrated host staged every raider afresh); absent when none. */
  raids?: [string, RaidStage][];
  /** Gravity Mode's boost caches (improve-271 plan 009: a migrated host dropped every cache on the ground and restarted
   *  the drop clock): the next drop, the pickup sequence and the pickups. Absent in other modes and older checkpoints. */
  caches?: { nextAtS: number; sequence: number; pickups: PickupState[] };
  /**
   * The bots' role deals and their clocks (275), each a second apart: CTF's roles (role and rank per bot, and the flags'
   * state they were dealt for), Zone Control's zone per bot, Turbo Ball's roles and each striker's commit (strikerHoldS).
   * A migrated host dealt them afresh on its own second, and a striker that had the ball lost its commit to a teammate.
   * Mode time; null: never dealt. Absent: none dealt.
   */
  deals?: {
    flag?: { atS: number | null; roles: [id: string, role: string, rank: number][]; seen: [status: FlagState['status'] | null, carrierId: string | null][] };
    zone?: { atS: number | null; zones: [id: string, zoneId: string][] };
    ball?: { atS: number | null; roles: [id: string, role: string, rank: number][]; strikers: [id: string, untilS: number][] };
  };
}
/** One raider's stage (flagBots.raidStageM): when it reached it, and whether it has gone in. */
interface RaidStage { atS: number; go: boolean }
/** One attacker's plan (assaultBots): its point, when it reached the stage (null: not at it), and whether it pushes. */
interface AttackStage { x: number; z: number; stagedAtS: number | null; pushing: boolean }
/** Endless Horde's wave and queue, Frontline's line, counter-attack and trickle, and which pool identities rest. */
interface WaveCheckpoint {
  wave: number; inactive: string[]; restedAt: [string, number][]; lastWaveIds: string[];
  /** The wave each living hostile's life began in, where it is not this one (gaps 274 fix-up r1: a Frontline defender
   *  alive through a line advance keeps its slower pace; stampLifePace). Absent when every one's is this wave's. */
  paces?: [string, number][];
  horde?: { queued: number; special: 'runner' | 'swarm' | null; healthScale: number; nextWaveAtS: number | null;
    nextTrickleAtS: number; spawnSector: number; stalledAtS: number | null; stranded?: number; benched?: [string, number][]; strikes?: number[]; pickups: PickupState[]; sequence: number;
    /** The wave the old host began after this checkpoint's capture (gaps 274, G2), as the elected seat's newest frame
     *  shows it (migrationState.ts checkpointAtNewestFrame); never in a captured checkpoint. The restore takes it up as
     *  begun at nextWaveAtS (startHordeWave), and never begins it a second time. */
    begunWave?: number;
    /** The stranded tracker (275): when it last looked (null: never) and each hostile's best reach of the humans and since
     *  when (strandedS). A migrated host tracked every hostile afresh: a cut-off one was benched 30 s late. */
    strand?: { atS: number | null; track: [id: string, bestM: number, sinceS: number][] };
    /** A begun wave's arrivals hidden from the elected seat, due on the first step (275; hordeArrivalDue): each one's point
     *  and lead seed. Captured by a host still in its resume hold. */
    due?: [id: string, x: number, z: number, yaw: number, seed: number][];
    /** The trickle's arrivals the old host made after this checkpoint's capture, whose revives the resume replayed, with
     *  the mode time each was told at (gaps 274 fix-up r1; migrationState.ts checkpointAfterRevives); never in a captured
     *  checkpoint. The restore takes each up as made (trickleHorde): out of the queue, the trickle's clock from it, and
     *  (fix-up r2) its draws from the arrival points' stream. */
    trickled?: [string, number][];
    /** A wave the old host cleared after this checkpoint's capture, as the elected seat's newest frame shows it (gaps 274
     *  fix-up r2; migrationState.ts checkpointAtNewestFrame): the frame's mode time and the lull it shows left then (0:
     *  the frame is the clear's own step); never in a captured checkpoint. The restore takes the clear up as made
     *  (clearHordeWave): the lull from it, the cache's draws, nothing repaired or announced again. */
    cleared?: [atS: number, leftS: number] };
  line?: { index: number; holdUntilS: number | null; regroup: { x: number; z: number; untilS: number; checkedS: number } | null;
    /** `launched` (gaps 274 fix-up r2; migrationState.ts checkpointAtNewestFrame): the elected seat's newest frame is past
     *  `atS`, so the old host launched it (stepCounterAttack) and announced it; captured again only by a migrated host
     *  that has not yet picked the squad (a keyframe sealed in its resume hold). */
    counter: { x: number; z: number; atS: number; untilS: number; ids: string[]; line: number; launched?: boolean } | null; fresh: string[];
    nextReinforceAtS: number | null; allyDownAt: [string, number][];
    /** The reinforce trickle's arrivals the old host made after this checkpoint's capture, whose revives the resume
     *  replayed, with the mode time each was told at (gaps 274 fix-up r2; migrationState.ts checkpointAfterRevives); never
     *  in a captured checkpoint. The restore takes each up as made (stepReinforceTrickle): the trickle's clock from it and
     *  its rear slot's draw from the arrival points' stream. */
    reinforced?: [string, number][];
    zones: { id: string; control: number; owner: ObjectiveTeam | null; contested: boolean }[];
    /** The attack's plan per bot (round 8 Y2 fix-up r3: a migrated host staged every attacker afresh); absent if none. */
    attack?: [string, AttackStage][];
    /** When that plan was last made (293; planAttack, once a second): a new host planned at once, on a beat of its own, and
     *  its attackers pushed at other moments than the old host's. Absent before the first plan. */
    attackAtS?: number;
    /** The line the old host advanced to after this checkpoint's capture, as the elected seat's newest frame shows it, the
     *  mode time of the advance and the defenders told risen at it (gaps 274 fix-up r1; migrationState.ts
     *  checkpointAtNewestFrame); never in a captured checkpoint. The restore takes the advance up as begun (advanceLine),
     *  and never advances or reinforces a second time. */
    begun?: { index: number; atS: number; risen: string[] };
    /** The defenders' hold ranks on the ring and when they were dealt (275; holdSlot, once a second; null: never). */
    hold?: { atS: number | null; ranks: [id: string, rank: number, of: number][] };
    /** A begun advance's arrivals hidden from the elected seat, due on the first step on their slots (275;
     *  lineArrivalDue): slot, count and the slot's draws. Captured by a host still in its resume hold; before, a host
     *  elected from that keyframe revived them at their own spawns, their slot draws spent. */
    due?: [id: string, slot: number, count: number, drawn: [back: number, jitter: number] | null][] };
}

/** Why every viewer sees a hull its side has not spotted (the authority's spotting filter reads it). */
export type ModeRevealReason = 'flag_carrier';

export interface MatchModeResult {
  result: ObjectiveTeam | 'draw';
  reason: string;
}

export interface MatchModeController<
  Entity extends MatchModeEntity = MatchModeEntity,
> {
  readonly id: GameModeId;
  readonly definition: GameModeDefinition;
  /** The rules this match plays by (sim/matchRuleset.ts). */
  readonly ruleset: MatchRuleset;
  readonly state: MatchModePresentationState;
  readonly usesElimination: boolean;
  /** Confirmed enemy destruction; ignored for goals/captures and duplicate receipts. `supportKill`: an airstrike's. */
  recordDestruction(victimId: string, killerId: string | null, supportKill?: boolean): void;
  /** Air Support's ledger and strikes (null in every other mode): the authorities call it, fire its rounds and test
   *  their rounds against its aircraft. */
  readonly airSupport: AirSupport | null;
  /**
   * One step of the mode. `botsHeld` (round 8 merge review r1): the solo step's dev battle hold holds its bots this
   * step (game/devBattleHold.ts), so the mode's own bot decisions wait with them (Air Support's bot call-ins); the
   * authority never holds a battle and leaves it off.
   */
  step(dt: number, timeS: number, botsHeld?: boolean): MatchModeResult | null;
  /**
   * The match's verdict, decided outside the mode (audit M3, 2026-11-02: the authority's time limit or elimination): the
   * controller takes it as its own result, so through the ending hold it scores, respawns and starts waves no more and
   * never announces another winner. A result the mode already reached stands. What is already moving still lands
   * (settleAfterVerdict: an air-dropped crate, the Turbo Ball in flight, a carried flag on its carrier, the boss's hp).
   */
  matchEnded(winner: ObjectiveTeam | 'draw', reason: string): void;
  requestSupply(entityId:string,kind:'ammo'|'heal',timeS:number):boolean;
  /** A shell's sweep against the Turbo Ball: true when it played the ball (the shell is spent). Never after a verdict. */
  tryHitBall(shell: { dead?: boolean; prevPos: Vec3Like; pos: Vec3Like; vel: Vec3Like;
    shooterId?: string }): boolean;
  botTarget(entity: Entity): { x: number; z: number } | null;
  /** The objective the bot's targets are ranked against: the same point with its capture reach. */
  botObjective(entity: Entity): { x: number; z: number; radiusM: number; mission?: BotMission;
    ball?: { x: number; y: number; z: number } | null; shootBall?: boolean; ballFirst?: boolean } | null;
  /** The bot's side's freshest sighting of an enemy within HUNT_RULES.lastSeenMaxS (the honest search), or null. */
  freshestSighting(entity: Entity): { x: number; z: number } | null;
  /** The enemy side's public deployment centre (the honest search's last resort). */
  enemyDeployment(entity: Entity): { x: number; z: number } | null;
  /** Frontline's latest line placements the guard could not clear (at most LINE_GUARD_FALLBACK_LOG), oldest first. */
  lineGuardFallbacks(): readonly LineGuardFallback[];
  /** Air Support: the distance from `entity` to the nearest enemy aircraft in the air (Infinity outside the mode). */
  airThreatM(entity: Entity): number;
  /** Air Support: where a round at `roundMps` from `entity` meets the nearest enemy aircraft within AIR_SHOT_RANGE_M that
   *  the gun can elevate to (`maxPitchRad`), led twice along the aircraft's public flight; null when none. */
  airShot(entity: Entity, roundMps: number, maxPitchRad: number): { x: number; y: number; z: number } | null;
  serialize(viewerId?: string | null): MatchModePresentationState;
  /** A destroyed hull's wait for its revive (MatchModePresentationState.respawn; a couch pane reads its own seat's), else
   *  null: alive, after the verdict, or where no revive comes. (death-flow-275) */
  respawnFor(id: string): { inS: number | null; nextWave?: boolean } | null;
  /** Every vehicle back on its spawn at full health at once (the proving ground's quick reset). */
  reviveAll(): void;
  captureCheckpoint(elapsedS: number): ModeCheckpoint;
  restoreCheckpoint(checkpoint: ModeCheckpoint): void;
  /**
   * What a seat's frame shows of the mode, taken onto this live controller after a migrated host's replay of the window
   * (276; migrationState.ts replayWindow; `checkpoint` is the play's own, carried to the frame by checkpointAtNewestFrame).
   * First the lives the rows changed, through the death watch on the play's last step. Then the score, the Infected
   * factions, the caches (both ways), the flags (their carriers' pace with them), the zones (Frontline's with its line),
   * the ball, and a director move the frame shows that the play did not make (a Horde wave cleared or begun, a Frontline
   * advance), taken up as made through the writers a keyframe's restore uses. Never a life the rows did not change, nor a
   * loadout (restoreCheckpoint, a fresh controller's, rewrote every life over the rows' and re-armed Gun Game's guns).
   * `revived`: the hulls the old host revived in the window that the play did not (a seat's kill set the revive off); one
   * a seat killed again before the frame lives that life through the arrivals and moves, and dies after them.
   */
  takeView(checkpoint: ModeCheckpoint, revived?: Iterable<string>): void;
  /** A bravo hunter's search record (round 8 Y2: receipts and probes read the phase), a copy; null before it has one. */
  huntSearchOf(entity: Pick<MatchModeEntity, 'id'>): HuntSearch | null;
  /** The mode's named reveal of a hull to every viewer, or null (Main's ruling on audit finding 53: a flag carrier,
   *  whose position its carried flag publishes). Allocation-free: the filter asks it for every hull and viewer. */
  revealReason(entityId: string): ModeRevealReason | null;
}


function teamOf(entity: MatchModeEntity): ObjectiveTeam {
  return entity.team === 'bravo' || entity.team === 'enemy' ? 'bravo' : 'alpha';
}

function otherTeam(team: ObjectiveTeam): ObjectiveTeam {
  return team === 'alpha' ? 'bravo' : 'alpha';
}

function scoreTargetForMode(mode: GameModeId): number | null {
  return RULESET_SCORE_TARGETS[mode] ?? null;
}

function squaredDistance(entity: MatchModeEntity, x: number, z: number): number {
  const dx = entity.state.pos.x - x;
  const dz = entity.state.pos.z - z;
  return dx * dx + dz * dz;
}

/** A seeded stream (mulberry32) whose position is readable and settable: the mode checkpoint carries it (ModeCheckpoint.rng). */
interface SeededRandom { (): number; state: number }
function seededRandom(seed: number): SeededRandom {
  const draw = (() => {
    let value = draw.state | 0;
    value = value + 0x6D2B79F5 | 0;
    draw.state = value;
    let out = Math.imul(value ^ value >>> 15, 1 | value);
    out = out + Math.imul(out ^ out >>> 7, 61 | out) ^ out;
    return ((out ^ out >>> 14) >>> 0) / 4294967296;
  }) as SeededRandom;
  draw.state = seed >>> 0;
  return draw;
}

function pointSegmentDistanceSq(point: Vec3Like, a: Vec3Like, b: Vec3Like): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const apx = point.x - a.x;
  const apy = point.y - a.y;
  const apz = point.z - a.z;
  const denom = abx * abx + aby * aby + abz * abz;
  const t = denom > 1e-9
    ? Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / denom)) : 0;
  const dx = point.x - (a.x + abx * t);
  const dy = point.y - (a.y + aby * t);
  const dz = point.z - (a.z + abz * t);
  return dx * dx + dy * dy + dz * dz;
}

/** Create one fixed-step objective controller without changing standard combat. */
export function createMatchModeController<Entity extends MatchModeEntity>({
  mode = 'standard', entities, seed = 6000, revive, setActive = () => {},
  terrainHeight = () => 0, ballFloorHeight = terrainHeight, emit = () => {},
  placement, setWeaponStage = () => {}, respawns = () => true,
  ruleset: rulesetOption, range = null, spotting, strand = () => {},
}: MatchModeControllerOptions<Entity>): MatchModeController<Entity> {
  if (!Array.isArray(entities) || entities.length < 1 || typeof revive !== 'function') {
    throw new TypeError('match mode controller requires entities and a revive hook');
  }
  const id = normalizeGameMode(mode);
  const definition = GAME_MODE_DEFINITIONS[id];
  const ruleset: MatchRuleset = rulesetOption && rulesetOption.mode === id ? rulesetOption : matchRulesetFor(id);
  // Mars mode plays the zone-control objective (three station sectors) on its own physics; Air Support plays it with the
  // support ledger and the airstrikes (the ruleset's airSupport)
  const objective = id === 'mars' || ruleset.airSupport ? 'zone_control' : id;
  const baseSpeed = ruleset.speedMultiplier;
  // the wave law: the Horde's own, and Frontline's wave pressure reads the Horde's speed ramp
  const hordeRules = ruleset.horde ?? matchRulesetFor('endless_horde').horde!;
  // the infection's hull scale lands once per combat state (a fresh one each life)
  const infectionStamped=new WeakSet<object>();
  // a wave mode's hostiles reload slower (the Horde's or Frontline's hostileReloadScale). The reload stamps are mode
  // layers of the combat state's multipliers (consumableRules.ts setModeMultiplier, audit M5): a timed item's use or end
  // keeps them, and setting one again replaces it, so the hostile stamp needs no latch (it shared the infection's, which
  // then skipped the infected bots' hull and reload)
  const hostileReloadScale = ruleset.horde?.hostileReloadScale ?? ruleset.assault?.hostileReloadScale ?? 1;
  const stampHostile=(entity:Entity):void=>{
    if(hostileReloadScale===1||teamOf(entity)!=='bravo'||!entity.bot)return;
    setModeMultiplier(entity.combat,'hostile','reload',hostileReloadScale);
  };
  const stampInfection=(entity:Entity):void=>{
    stampHostile(entity);
    const infection=ruleset.infection;if(!infection||infectionStamped.has(entity.combat))return;
    infectionStamped.add(entity.combat);
    const infected=teamOf(entity)==='bravo';
    const scale=infected?infection.infectedHpScale:infection.survivorHpScale;
    entity.combat.maxHp=Math.max(1,Math.round(entity.combat.maxHp*scale));entity.combat.hp=entity.combat.maxHp;
    if(infected)setModeMultiplier(entity.combat,'infected','reload',infection.infectedReloadScale);
  };

  const scoreTarget = ruleset.scoreTarget ?? scoreTargetForMode(id) ?? Infinity;
  // Physics the ruleset bends: the movement reads modeSpeedMultiplier / modeGravityScale every step,
  // ballistics reads the gravity scale at the muzzle; stamped at start, at every revive, and when a
  // flag changes hands.
  const stampPhysics = (entity: Entity, speed = baseSpeed): void => {
    entity.modeSpeedMultiplier = speed * (ruleset.infection && teamOf(entity) === 'bravo' ? ruleset.infection.infectedSpeed : 1)
      * (id === 'ac130' && entity.bot && teamOf(entity) === 'alpha' ? ESCORT_RULES.speedScale : 1)
      * (ruleset.juggernaut && teamOf(entity) === ruleset.juggernaut.team ? ruleset.juggernaut.speedScale : 1);
    entity.modeGravityScale = ruleset.gravityScale;
    entity.modeJumpMps = ruleset.jumpMps;
    entity.modeTurbo = ruleset.turbo;
    entity.modeAirSpin = ruleset.airSpin;
    entity.modeSword = ruleset.sword ?? null;
    entity.modeRecoilLaunchScale = ruleset.recoilLaunchScale;
    entity.modeShellKnockScale = ruleset.shellKnockScale;
    entity.modePhysics = ruleset.physics;
  };
  const rng = seededRandom(seed ^ 0x4d4f4445);
  const spawns = new Map<string, MatchModeSpawn>();
  const entityById = new Map<string, Entity>();
  const scoredDeaths = new Set<string>();
  const respawnAt = new Map<string, { atS: number; healthScale: number }>();
  const teams: Record<ObjectiveTeam, Entity[]> = { alpha: [], bravo: [] };
  const centers: Record<ObjectiveTeam, MatchModeSpawn> = {
    alpha: { x: 0, z: -180, yaw: 0 }, bravo: { x: 0, z: 180, yaw: Math.PI },
  };
  for (const entity of entities) {
    const team = teamOf(entity);
    teams[team].push(entity);
    entityById.set(entity.id, entity);
    spawns.set(entity.id, {
      x: entity.state.pos.x, z: entity.state.pos.z, yaw: entity.state.yaw,
    });
    entity.modeLife = entity.combat.destroyed ? 'down' : 'alive';
    entity.modeLives ??= 0;
    entity.modeActive = true;
    stampPhysics(entity);stampInfection(entity);
  }
  for (const team of ['alpha', 'bravo'] as const) {
    if (!teams[team].length) continue;
    let x = 0;
    let z = 0;
    let yawX = 0;
    let yawZ = 0;
    for (const entity of teams[team]) {
      const spawn = spawns.get(entity.id)!;
      x += spawn.x;
      z += spawn.z;
      yawX += detMath.sin(spawn.yaw);
      yawZ += detMath.cos(spawn.yaw);
    }
    centers[team] = {
      x: x / teams[team].length,
      z: z / teams[team].length,
      yaw: detMath.atan2(yawX, yawZ),
    };
  }
  if (placement) {
    centers.alpha = placement.centers.alpha;
    centers.bravo = placement.centers.bravo;
  }
  const midX = placement?.middle.x ?? (centers.alpha.x + centers.bravo.x) * 0.5;
  const midZ = placement?.middle.z ?? (centers.alpha.z + centers.bravo.z) * 0.5;
  let axisX = centers.bravo.x - centers.alpha.x;
  let axisZ = centers.bravo.z - centers.alpha.z;
  const axisLength = detMath.hypot(axisX, axisZ) || 1;
  axisX /= axisLength;
  axisZ /= axisLength;
  const lateralX = axisZ;
  const lateralZ = -axisX;
  const score: TeamScore = { alpha: 0, bravo: 0 };
  const weaponKills = new Map<string, number>();
  const boss = ruleset.juggernaut ? teams[ruleset.juggernaut.team][0] : null;
  if (boss && ruleset.juggernaut) {
    applyJuggernautScale(boss);
    boss.combat.maxHp = Math.round(boss.combat.maxHp * ruleset.juggernaut.hpScale);
    boss.combat.hp = boss.combat.maxHp;
    setModeMultiplier(boss.combat, 'juggernaut', 'reload', ruleset.juggernaut.reloadScale);
  }
  if (ruleset.gunGame) for (const entity of entities) setWeaponStage(entity, 0);
  // a point on the axis through the middle, half of `axisM` toward the team's side (the Turbo Ball goals, the CTF flag
  // bases); null, or a span at least the deployment centres' own, is the team's deployment centre. With a placement the
  // point is its reserved objective (matchPlacement objectives: the same span, moved onto ground the objective search
  // proves dry, level, clear and reachable; round 3, the critic's E-R2-1: bare axis points stood in water or in houses)
  const axisPoint = (team: ObjectiveTeam, axisM: number | null): { x: number; z: number } => (axisM == null || axisM >= axisLength
    ? centers[team] : placement?.objectives ? placement.objectives[team] : {
      x: midX + axisX * (team === 'alpha' ? -0.5 : 0.5) * axisM,
      z: midZ + axisZ * (team === 'alpha' ? -0.5 : 0.5) * axisM,
    });
  // the flag bases (the ruleset's flagPitch.baseAxisM; round 2): in front of each spawn, not on it
  const flagBases = id === 'capture_the_flag'
    ? { alpha: axisPoint('alpha', ruleset.flagPitch?.baseAxisM ?? null), bravo: axisPoint('bravo', ruleset.flagPitch?.baseAxisM ?? null) }
    : null;
  const flags: FlagState[] = flagBases
    ? (['alpha', 'bravo'] as const).map((team) => ({
      team,
      baseX: flagBases[team].x,
      baseY: terrainHeight(flagBases[team].x, flagBases[team].z) + 0.08,
      baseZ: flagBases[team].z,
      x: flagBases[team].x,
      y: terrainHeight(flagBases[team].x, flagBases[team].z) + 2.5,
      z: flagBases[team].z,
      status: 'home',
      carrierId: null,
      returnAtS: null,
    })) : [];
  const flagHome: Readonly<Record<ObjectiveTeam, { x: number; z: number }>> = flagBases ?? centers;
  const zones: ZoneState[] = objective === 'zone_control'
    ? [-105, 0, 105].map((offset, index) => {
      const x = placement?.zones[index]?.x ?? midX + lateralX * offset;
      const z = placement?.zones[index]?.z ?? midZ + lateralZ * offset;
      return {
        id: `zone-${index + 1}`,
        x, y: terrainHeight(x, z) + 0.12, z,
        control: 0, owner: null, contested: false,
      };
    }) : id === 'frontline_assault'
      ? ASSAULT_LINE_FRACTIONS.map((fraction, index) => {
        // Frontline Assault 2026-09-13: when the world was built with real
        // trenches, the sectors sit exactly on the carved lines.
        const carved = placement?.assaultLines?.[index] ?? null;
        const x = carved ? carved.x : centers.alpha.x + axisX * axisLength * fraction;
        const z = carved ? carved.z : centers.alpha.z + axisZ * axisLength * fraction;
        return {
          id: `line-${index + 1}`,
          x, y: terrainHeight(x, z) + 0.12, z,
          control: 0, owner: null, contested: false,
        };
      }) : [];
  const escortPoint=placement?.zones[1] ?? {x:midX,z:midZ};
  const escort=id==='ac130'?createGunshipEscort(entities,{...escortPoint,y:terrainHeight(escortPoint.x,escortPoint.z)+.12},(friend)=>{setLife(friend,'rescued');}):null;
  if(escort)zones.push({id:'extraction',x:escortPoint.x,y:escort.state.y,z:escortPoint.z,control:1,owner:'alpha',contested:false});
  // a bot with nobody spotted in reach scouts the nearest sector its side does not hold, else the enemy's deployment
  const scoutPoint = (entity: Entity): { x: number; z: number } | null => {
    const team = teamOf(entity);
    let best: { x: number; z: number } | null = null, bestD = Infinity;
    for (const zone of zones) {
      if (zone.owner === team) continue;
      const d = squaredDistance(entity, zone.x, zone.z);
      if (d < bestD) { bestD = d; best = zone; }
    }
    return best ?? centers[otherTeam(team)];
  };
  const air: AirSupport | null = ruleset.airSupport ? createAirSupport({
    rules: ruleset.airSupport, entities, teamOf, terrainHeight, emit, seed, scoutPoint,
    ...(spotting ? { isSpotted: (entityId: string, side: ObjectiveTeam) => spotting.isSpotted(entityId, side) } : {}),
  }) : null;
  const ball: BallState | null = id === 'turbo_ball' ? {
    x: midX, y: ballFloorHeight(midX, midZ, Infinity) + BALL_RADIUS_M, z: midZ,
    vx: 0, vy: 0, vz: 0, lastTouchId: null,
  } : null;
  // the goals: the deployment centres, or (the ruleset's ball.goalAxisM; gameplay-modes-228) the middle ± half of it
  // along the axis — the ball's best approach to the deployment centres 794 m apart was 196 m
  const goalAxisM = ball ? ruleset.ball?.goalAxisM ?? null : null;
  const goalAt = (team: ObjectiveTeam): { x: number; z: number } => axisPoint(team, goalAxisM);
  const goals: GoalState[] = id === 'turbo_ball'
    ? (['alpha', 'bravo'] as const).map((team) => {
      const at = goalAt(team);
      return { team, x: at.x, y: terrainHeight(at.x, at.z) + 0.2, z: at.z };
    }) : [];
  // the Turbo Ball's kick-off line-up (ball.kickoffM; round 3, the critic's M6: every goal sent the bots back to their
  // deployments 300-440 m from the kick-off, and the ball lay still with no bot near it while they drove back): each
  // side `backM` off the spot toward its own goal, spread across the axis, facing the middle
  const kickoffSpot = (entity: Entity, backM: number): MatchModeSpawn | null => {
    const team = teamOf(entity), own = goals.find((goal) => goal.team === team);
    if (!own) return null;
    const ox = own.x - midX, oz = own.z - midZ, olen = detMath.hypot(ox, oz) || 1, ux = ox / olen, uz = oz / olen;
    const members = teams[team], k = Math.max(0, members.indexOf(entity)), n = members.length;
    const across = (k - (n - 1) / 2) * KICKOFF_SPACING_M;
    return { x: midX + ux * backM + uz * across, z: midZ + uz * backM - ux * across, yaw: detMath.atan2(-ux, -uz) };
  };
  // Capture the Flag's revive slot (flagPitch.respawnBackM; round 3, the critic's M5: a revive at the deployment stood
  // 200 m behind its own flag base, so a third of each squad spent its life driving back to the play and the carrier's
  // pursuers and escorts were rarely near it): `backM` behind the team's own flag base, spread across the axis, facing
  // the middle
  const flagRespawnBackM = flagBases ? ruleset.flagPitch?.respawnBackM ?? null : null;
  const flagRespawnSpot = (entity: Entity, backM: number): MatchModeSpawn | null => {
    if (!flagBases) return null;
    const team = teamOf(entity), base = flagBases[team];
    const ox = base.x - midX, oz = base.z - midZ, olen = detMath.hypot(ox, oz) || 1, ux = ox / olen, uz = oz / olen;
    const members = teams[team], k = Math.max(0, members.indexOf(entity)), n = members.length;
    const across = (k - (n - 1) / 2) * KICKOFF_SPACING_M;
    return { x: base.x + ux * backM + uz * across, z: base.z + uz * backM - ux * across, yaw: detMath.atan2(-ux, -uz) };
  };
  // Turbo Ball's revive slot (ball.respawnBackM; round 3, the critic's M6: a revive at the deployment stood 150 m behind
  // its own goal, out of the play for half a minute): `backM` behind the team's own goal, spread across the axis
  const ballRespawnBackM = ruleset.ball?.respawnBackM ?? null;
  const ballRespawnSpot = (entity: Entity, backM: number): MatchModeSpawn | null => {
    const team = teamOf(entity), own = goals.find((goal) => goal.team === team);
    if (!own) return null;
    const ox = own.x - midX, oz = own.z - midZ, olen = detMath.hypot(ox, oz) || 1, ux = ox / olen, uz = oz / olen;
    const members = teams[team], k = Math.max(0, members.indexOf(entity)), n = members.length;
    const across = (k - (n - 1) / 2) * KICKOFF_SPACING_M;
    return { x: own.x + ux * backM + uz * across, z: own.z + uz * backM - ux * across, yaw: detMath.atan2(-ux, -uz) };
  };
  const pickups: PickupState[] = [];
  const hordeEnemies = teams.bravo.filter((entity) => !!entity.bot);
  // a horde with no hostile pool would clear empty waves forever (the v2 co-op rooms seated none): refuse it
  if (ruleset.horde && hordeEnemies.length === 0) {
    throw new TypeError('Endless Horde needs a hostile pool: seat the bravo bots (src/mp/room/roomBots.ts planRoomBots)');
  }
  let pickupSequence = 0;
  let result: MatchModeResult | null = null;
  let wave = 1;
  let nextWaveAtS: number | null = null;
  let lastBallTouchS = -Infinity;

  const state: MatchModePresentationState = {
    id,
    label: definition.label,
    perspectiveTeam: 'alpha',
    respawns: ruleset.respawnS != null,
    target: Number.isFinite(scoreTarget) ? scoreTarget : null,
    score,
    flags,
    zones,
    ball,
    goals,
    // tactical map 2026-09-15: the team spawn centres (Zone Control marks both, the co-op modes only the human side;
    // CTF and Turbo Ball mark their bases instead). Symmetric deployments (2026-10-08): the centroid of the side's
    // deployment slots in use, from the same placement call that seats its tanks (sim/deployment.ts).
    // the proving ground's one place to mark is its firing line (its targets stand on their lanes)
    spawns: range ? [{ team: 'alpha', x: range.origin.x, y: terrainHeight(range.origin.x, range.origin.z) + 0.1, z: range.origin.z }]
      : (['alpha', 'bravo'] as const).filter((team) => teams[team].length > 0).map((team) => {
        const at = placement ? placement.deploymentCenter(team, teams[team].length) : centers[team];
        return { team, x: at.x, y: terrainHeight(at.x, at.z) + 0.1, z: at.z };
      }),
    horde: id === 'endless_horde' || id === 'frontline_assault' ? {
      wave, alive: 0, total: 0, nextWaveInS: 0, healChance: 0,
    } : null,
    line: id === 'frontline_assault' ? { index: 0, total: ASSAULT_LINE_FRACTIONS.length, holdS: 0 } : null,
    pickups,
    playerAmmo: null,
    playerAmmoCapacity: null,
    ...(escort ? { escort:escort.state } : {}),
    ...(boss ? { boss: { id: boss.id, team: teamOf(boss), hp: boss.combat.hp, maxHp: boss.combat.maxHp } } : {}),
    ...(ruleset.infection ? { infection: { survivors: teams.alpha.length, infected: teams.bravo.length } } : {}),
    ...(range ? { range } : {}),
  };

  const resetFlag = (flag: FlagState): void => {
    flag.x = flag.baseX;
    flag.z = flag.baseZ;
    flag.y = terrainHeight(flag.x, flag.z) + 2.5;
    flag.status = 'home';
    flag.carrierId = null;
    flag.returnAtS = null;
  };

  let placementTimeS = 0;
  // what each side has seen (the honest hunt's intel, refreshIntel below): declared before the first revive reads it
  const sightings: Record<ObjectiveTeam, Map<string, Sighting>> = { alpha: new Map(), bravo: new Map() };
  // where each hunter rose (its own position, the only lead a hull fresh from the director's ring has): the stale sweep's
  // centre (round 3, the critic's M1: a straggler re-arrived round the humans swept the fight they had left 500 m back)
  // and the arrival's orders (round 3, the critic's M1/M3): a director-placed hunter drives on along the facing the
  // director gave it — at the ring's centre as it stood at the arrival, never updated — to a seeded point HUNT_RULES.lead
  // gives or takes round it (its record's lead; null for a hull that rose anywhere else)
  /**
   * Each bravo bot's search (HuntSearch; 268, item 10; Main: a hunter never stands on a spent lead). Written only by
   * resetHunterSearch (a revive) and stepHunterSearch (the hunt's plan); restoreHunt replaces the whole map from a
   * checkpoint, refusing a record that is not one.
   */
  const huntSearch = new Map<string, HuntSearch>();
  let arrivals = 0;
  /** A revived hunter's search starts over where it rose, with its director lead when it has one. */
  function resetHunterSearch(id: string, x: number, z: number, lead: { x: number; z: number } | null): void {
    let search = huntSearch.get(id);
    if (!search) { search = { phase: 'risen', x: 0, z: 0, atS: 0, lead: null, swept: false, spentAtS: null, step: 0 }; huntSearch.set(id, search); }
    search.phase = 'risen'; search.x = x; search.z = z; search.atS = placementTimeS; search.lead = lead;
    search.swept = false; search.spentAtS = null; search.step = 0;
  }
  // the live hulls a placement keeps clear of, each by its own seat radius (a Juggernaut's by its scale; a gunship in
  // its orbit stands on no ground); with `enemyClearM`, every live enemy by that distance (the ruleset's respawnSafeM)
  const occupiedBy = (entity: Entity, enemyClearM: number | null = null): { x: number; z: number; radius: number; clearM?: number }[] =>
    entities.filter(other => other !== entity && !other.combat.destroyed && other.modeActive !== false && other.aerial?.kind !== 'gunship')
      .map(other => {
        const radius = (other.spec?.dims ? placementTankRadius(other.spec) : 4.5) * (other.state.modeScale ?? 1);
        return enemyClearM != null && teamOf(other) !== teamOf(entity)
          ? { x: other.state.pos.x, z: other.state.pos.z, radius, clearM: enemyClearM }
          : { x: other.state.pos.x, z: other.state.pos.z, radius };
      });
  /**
   * A hull's pace for the life it lives (gaps 274 fix-up r1), the one decision of a wave mode's hostile speed: a Horde or
   * Frontline hostile drives faster every wave (the ruleset's capped ramp, a runner wave's burst) at the wave its life
   * began in, so a Frontline defender alive through a line advance keeps its own; every other hull drives at the base
   * speed. The revive stamps it, and a migrated host taking the old host's hulls up (restoreWaves: the checkpoint's paces,
   * else the keyframe's wave; a begun wave's or advance's arrivals at theirs). Before, the restore's base stamp was the
   * only one a living hostile got: a migrated runner wave drove at 1.0 against the old host's 1.64.
   */
  const paceWave = new Map<string, number>();
  const stampLifePace = (entity: Entity, lifeWave = wave): void => {
    const paced = (id === 'endless_horde' || id === 'frontline_assault') && teamOf(entity) === 'bravo';
    if (paced) paceWave.set(entity.id, lifeWave); else paceWave.delete(entity.id);
    stampPhysics(entity, paced ? baseSpeed * hordeWaveSpeedScale(hordeRules, lifeWave) : baseSpeed);
  };
  /**
   * The infected's arrival point (infectionBots.arrival): they rise round the survivors, a convert's first life included
   * (out of reach and sight first; else out of reach in sight — never the far base while survivors stand). A converted
   * HUMAN's ring is centred on what its side has spotted (its freshest sighting), never on the survivors' live centroid:
   * the client is sent its own pose, so a live-centred ring would hand it the hidden survivors' bearing and range (round
   * 2, E1); with no sighting it rises at its own spawn (null). A bot's ring is the director's decision.
   */
  const infectedArrival = (entity: Entity): MatchModeSpawn | null => {
    if (!infectionArrival) return null;
    const around = entity.bot ? null : freshestFor('bravo', entity.state.pos.x, entity.state.pos.z);
    if (!entity.bot && !around) return null;
    let at = arrivalPoint(entity, infectionArrival, false, around) ?? arrivalPoint(entity, infectionArrival, true, around);
    if (!at && infectionWideArrival) at = arrivalPoint(entity, infectionWideArrival, false, around) ?? arrivalPoint(entity, infectionWideArrival, true, around);
    return at;
  };
  /**
   * The lead a director's arrival (the Horde's ring, the infected's ring) goes in toward, along its facing, on toward what
   * its side knows (268, item 10; Main: everything an arriving hostile acts on comes from its side's knowledge, the freshest
   * sighting, else the humans' public deployment centre; it read the humans' live centroid, an unsighted position, and on
   * the wave's first seconds led zombies onto a human still on its slot), at a seeded reach and spread: the arrivals'
   * count is the seed (`arrivals`, one a lead), or `seed` where one was set aside for it (275: a begun wave's arrival
   * hidden from the elected seat rises on its first step on the seed the old host's revive drew among the others').
   * Null: no director's point, or no human standing.
   */
  const arrivalLead = (entity: Entity, safeSpawn: { x: number; z: number }, at: MatchModeSpawn | null, seed: number | null = null): { x: number; z: number } | null => {
    if (!at || !(ruleset.horde || infectionArrival) || !teams.alpha.some((human) => human.modeActive !== false && !human.combat.destroyed)) return null;
    const known = sideKnowledgeOf(teamOf(entity), safeSpawn.x, safeSpawn.z);
    const rules = HUNT_RULES.lead, k = seed ?? arrivals++;
    const u1 = (Math.imul(k + 1, 2654435761) >>> 0) / 4294967296, u2 = (Math.imul(k + 7, 2246822519) >>> 0) / 4294967296;
    const reach = detMath.hypot(known.x - safeSpawn.x, known.z - safeSpawn.z) * (rules.reachMin + (rules.reachMax - rules.reachMin) * u1);
    const heading = at.yaw + (u2 - 0.5) * 2 * rules.spreadDeg * Math.PI / 180;
    const lx = Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M, safeSpawn.x + detMath.sin(heading) * reach));
    const lz = Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M, safeSpawn.z + detMath.cos(heading) * reach));
    return Number.isFinite(lx) && Number.isFinite(lz) ? { x: lx, z: lz } : null; // (a point it cannot drive to is no lead)
  };
  /**
   * A director's arrival the old host made after the keyframe, its revive replayed (275): `at` is the point the caller's
   * search found as the old host's did (its draws taken from the arrival points' stream, any candidate's, the stream's
   * own decision), and from it the hunter's search starts over with its lead (the lead's seed taken in turn), as the old
   * host's revive started it; the hull stands where its newer row has it. Before, a replayed arrival took its first
   * candidate's draws alone, and no lead or seed: its search began where the new host's first plan found it, and every
   * later arrival's lead was the one the old host gave the arrival before it.
   */
  const takeArrival = (entity: Entity, at: MatchModeSpawn | null): void => {
    if (!entity.bot || teamOf(entity) !== 'bravo') return;
    const safeSpawn = at && placement && !at.placed ? placement.respawn(at, entity.id, occupiedBy(entity)) ?? at : at;
    if (safeSpawn) resetHunterSearch(entity.id, safeSpawn.x, safeSpawn.z, arrivalLead(entity, safeSpawn, at));
    else resetHunterSearch(entity.id, entity.state.pos.x, entity.state.pos.z, null);
  };
  /**
   * Revive at the entity's own spawn, or at `at` (a Horde arrival point, a Frontline line slot) when given: the life's
   * one revive (a new life, one mode_respawn). False when the hull did not rise: a rescued hull never does, and a
   * placement that found no clear ground retries on a one-second deadline.
   */
  const reviveAtSpawn = (entity: Entity, healthScale = 1, at: MatchModeSpawn | null = null, leadSeed: number | null = null): boolean => {
    if (!lifeMoves(entity.modeLife ?? 'alive', 'alive')) return false;
    if (!at && infectionArrival && teamOf(entity) === 'bravo') at = infectedArrival(entity);
    // a director's point (an arrival ring, a line slot, the kick-off) keeps its own rules; a revive at the hull's own
    // spawn or its flag / ball revive slot keeps the ruleset's safe radius from live enemies (respawnSafeM) while the
    // rings within 2.5 times it hold one, else stands on its spawn as before
    const safeM = at ? null : ruleset.respawnSafeM ?? null;
    if (!at && flagRespawnBackM != null) at = flagRespawnSpot(entity, flagRespawnBackM);
    if (!at && ballRespawnBackM != null) at = ballRespawnSpot(entity, ballRespawnBackM);
    const spawn = at ?? spawns.get(entity.id);
    if (!spawn) return false;
    const safeSpawn = !placement || spawn.placed ? spawn
      : (safeM ? placement.respawnNear(spawn, entity.id, occupiedBy(entity, safeM), safeM * 2.5) : null)
        ?? placement.respawn(spawn, entity.id, occupiedBy(entity));
    if (!safeSpawn) {
      if (id === 'endless_horde' || id === 'frontline_assault') deactivate(entity);
      respawnAt.set(entity.id, { atS: placementTimeS + 1, healthScale });
      return false; // keep pending, but never retry a bounded search at 60 Hz
    }
    // a revived bot takes the next route push whatever its last destination was (gameplay-modes-228; one place for
    // both builders since round 2)
    entity._modeTargetX = undefined;
    entity._modeTargetZ = undefined;
    revive(entity, safeSpawn, healthScale);
    restedAt.delete(entity.id);
    if (entity.bot && teamOf(entity) === 'bravo') resetHunterSearch(entity.id, safeSpawn.x, safeSpawn.z, arrivalLead(entity, safeSpawn, at, leadSeed));
    stampInfection(entity);
    if (ruleset.gunGame) setWeaponStage(entity, Math.min(GUN_GAME_WEAPONS.length - 1, Math.floor((weaponKills.get(entity.id) ?? 0) / ruleset.gunGame.killsPerWeapon)));
    // wave pressure: Horde / Frontline defenders drive faster every wave (the ruleset's capped ramp)
    stampLifePace(entity);
    scoredDeaths.delete(entity.id);
    respawnAt.delete(entity.id);
    entity.modeLives = (entity.modeLives ?? 0) + 1;
    setLife(entity, 'alive');
    emit('mode_respawn', { id: entity.id, team: teamOf(entity) });
    return true;
  };

  /** The raid's stage per raider (flagBots.raidStageM): when it reached the stage, and whether it has gone in. The mode
   *  checkpoint carries it (objectives.raids), so a migrated host sends a raider in when the old host would have. A
   *  raider's stage is its life's: setLife drops it at the down edge (gaps 274, G4), and a raider revived after the
   *  keyframe leaves its dead life's stage behind there too (migrationState.ts checkpointAfterRevives). Declared before
   *  setLife, its one deleter for a fallen raider. */
  const raidStaged = new Map<string, { atS: number; go: boolean }>();
  /** Frontline's attack plan per bot (planAttack): its point, when it reached the stage, and whether it pushes. A plan
   *  is its life's: setLife drops it at the down edge (gaps 274, G5), as it drops a raid stage. */
  const attackPlan = new Map<string, { x: number; z: number; stagedAtS: number; pushing: boolean }>();

  /**
   * The one writer of a tank's life (ModeLife; audit M4). A move LIFE_MOVES does not list is refused (false); `restore`
   * (a migrated host taking the old one's word) sets any life. The fields follow the life: modeActive (on the field:
   * alive or down) through the drivers' setActive hook, which every move but a death calls as before; a benched hull's
   * combat.destroyed, stop and rest clock; on a restore, combat.destroyed for every life; at a death (alive -> down), the
   * stages the life held (a CTF raid's, a Frontline attack plan). A move to alive takes the combat state it finds: the
   * drivers' revive hook (reviveAtSpawn) or a migrated row (adoptLiveCombat) left it live.
   */
  function setLife(entity: Entity, next: ModeLife, restore = false): boolean {
    const from = entity.modeLife ?? 'alive';
    if (!restore && !lifeMoves(from, next)) return false;
    entity.modeLife = next;
    // a fallen hull's stage is its dead life's (gaps 274, G4; Kevin, 2026-11-18): a CTF raider that goes down drops its
    // raid stage, going in or waiting, wherever it plays (solo too), and stages afresh after the role deal it asks for
    // when it revives (assignFlagRoles). Before, only a live bot's ask dealt the drop, so a lone raider revived mid-raid.
    // A Frontline attacker drops its attack plan the same way (G5), and waits for its group again when it revives.
    if (from === 'alive' && next === 'down' && !restore) { raidStaged.delete(entity.id); attackPlan.delete(entity.id); }
    const onField = next === 'alive' || next === 'down';
    if (next === 'benched' || next === 'rescued') entity.state.speed = 0;
    if (next === 'benched') {
      entity.combat.destroyed = true;
      if (!restedAt.has(entity.id)) restedAt.set(entity.id, placementTimeS);
    } else if (restore) entity.combat.destroyed = next === 'down';
    const wasOnField = entity.modeActive !== false;
    entity.modeActive = onField;
    if (next !== 'down' || wasOnField !== onField) setActive(entity, onField);
    return true;
  }
  const deactivate = (entity: Entity): void => { setLife(entity, 'benched'); };
  // when a pool identity last left the field (benched or destroyed): the Horde's trickle brings the longest-rested back
  const restedAt = new Map<string, number>();

  // owner 2026-09-15 ("only 3 tanks every time and the same tanks each round"): every wave draws
  // its hostiles afresh from the pool — a seeded shuffle that puts identities rested last wave
  // first — so consecutive waves share as few vehicles as the pool allows, and the wave grows by
  // the ruleset's law until the whole pool is on the field.
  let lastWaveIds = new Set<string>();
  const lightHull = (entity: Entity): boolean => entity.spec?.role === 'light' || entity.spec?.role === 'ifv';
  let runnerWave = false; // a Horde runner wave draws light hulls first
  const drawWave = (count: number): Set<Entity> => {
    const order = hordeEnemies.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    // stable: rested identities lead, the shuffled order decides within each band (a runner wave: light hulls first)
    order.sort((a, b) => (runnerWave ? Number(lightHull(b)) - Number(lightHull(a)) : 0)
      || Number(lastWaveIds.has(a.id)) - Number(lastWaveIds.has(b.id)));
    const active = new Set(order.slice(0, Math.min(count, order.length)));
    lastWaveIds = new Set([...active].map((entity) => entity.id));
    return active;
  };
  /**
   * Frontline reinforcement: living defenders stay untouched; the shortfall arrives as a fresh draw (on the line).
   * `risen` (gaps 274 fix-up r1) is a migrated host taking up the reinforcement of a line advance the old host made after
   * the keyframe (advanceLine): the defenders the elected seat was told rose at the advance are no living ones of the
   * draw, so the draw is the old host's (the carried stream); a drawn arrival already on the field (its revive replayed:
   * migrationState.ts checkpointAfterRevives) stays where it stands, at the advance's pace, its slot's draws taken from
   * the arrival points' stream as the old host's placing took them; one the seat holds no newer row of (an arrival
   * hidden from it, the line guard's usual case) is due at once and rises on the first step on its slot (lineArrivalDue)
   * with the draws its slot took here, in slot order with the rest (fix-up r2: it drew them on the first step, in entity
   * order, so each hidden arrival took another slot's depth and jitter, and the stream stood behind a seen one's).
   */
  const reinforceLine = (targetCount: number, healthScale: number, risen: ReadonlySet<string> | null = null): void => {
    const living = hordeEnemies.filter((enemy) => enemy.modeActive !== false && !enemy.combat.destroyed && !risen?.has(enemy.id));
    const pool = hordeEnemies.filter((enemy) => !living.includes(enemy));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    // stable: identities that sat out the last wave lead; wrecks of this sector's fight arrive last
    pool.sort((a, b) => Number(lastWaveIds.has(a.id)) - Number(lastWaveIds.has(b.id)));
    const arrivals = pool.slice(0, Math.max(0, Math.min(pool.length, targetCount - living.length)));
    arrivals.forEach((enemy, slot) => {
      if (!risen) { reviveAtSpawn(enemy, healthScale, lineSlot(enemy, slot, arrivals.length, false)); return; }
      const drawn = lineSlotDraws(false);
      if (enemy.modeLife === 'alive') { stampLifePace(enemy); return; }
      deactivate(enemy);
      respawnAt.set(enemy.id, { atS: placementTimeS, healthScale });
      lineArrivalDue.set(enemy.id, [slot, arrivals.length, drawn]);
    });
    lastWaveIds = new Set([...living, ...arrivals].map((entity) => entity.id));
    freshDefenders = arrivals.map((entity) => entity.id);
  };

  // ------------------------------------------------------------------- endless horde (gameplay-modes-228) ---
  // The wave law: a TOTAL per wave (hordeWaveTotal: the base law, the co-op scale) of which at most
  // hordeMaxAlive stand on the field at once; the rest queue and trickle back in, one rested pool identity every
  // trickleS, through the same revive (no new entities, no wire change). Humans are counted once, at the start: a co-op
  // room's seats (and the harness's measurement shims, which read as bots until the controller steps).
  const hordeHumans = Math.max(1, teams.alpha.filter((entity) => !entity.bot).length);
  const hordeAliveCap = hordeMaxAlive(hordeRules, hordeHumans, hordeEnemies.length);
  let hordeQueued = 0;
  let hordeSpecial: 'runner' | 'swarm' | null = null;
  let hordeHealthScale = 1;
  let nextTrickleAtS = 0;
  let spawnSector = 0;
  // the arrival points' own seeded stream (the wave draws and the caches keep theirs)
  const spawnRng = seededRandom((seed ^ 0x484f5244) >>> 0);
  const infectionArrival = ruleset.infection ? ruleset.infectionBots?.arrival ?? null : null;
  // its wider ring (fallbackRingM), built once
  const infectionWideArrival: ArrivalRules | null = infectionArrival?.fallbackRingM
    ? Object.freeze({ ...infectionArrival, spawnRingM: infectionArrival.fallbackRingM }) : null;
  /** Whether a human-side hull at `from` sees the ground point (x, z) over the terrain (a height-field march). */
  const terrainSees = (from: Entity, x: number, z: number, rules: ArrivalRules): boolean => {
    const fx = from.state.pos.x, fz = from.state.pos.z, fy = from.state.pos.y + rules.sightEyeM;
    const ty = terrainHeight(x, z) + rules.sightHullM;
    const d = detMath.hypot(x - fx, z - fz);
    for (let step = rules.sightStepM; step < d - rules.sightStepM * 0.5; step += rules.sightStepM) {
      const f = step / d;
      // conservative: a crest only hides the hull when it stands sightMarginM above the sight line
      if (terrainHeight(fx + (x - fx) * f, fz + (z - fz) * f) > fy + (ty - fy) * f + rules.sightMarginM) return false;
    }
    return true;
  };
  /**
   * A hostile's arrival point: on the ring round the living humans' centroid, in the sector due next (centred on the
   * bearing to the hostile base and ±sectorSpreadDeg), out of every human's reach and terrain sight; else null (the
   * hostile base). The arrival is a game-director decision of the authority: no bot reads it and no client is sent it.
   */
  /**
   * No living human within spawnMinHumanM of (x, z), nor (spawnOutOfSight, unless `ignoreSight`) seeing it over the
   * terrain — nor (sightLeadM) the point that far on toward (towardX, towardZ), the arrival's first stretch of approach.
   */
  const arrivalClear = (x: number, z: number, rules: ArrivalRules, ignoreSight = false,
    towardX = x, towardZ = z, leadScale = 1): boolean => {
    const minSq = rules.spawnMinHumanM ** 2, sightSq = rules.sightRangeM ** 2;
    let leadX = x, leadZ = z;
    // the hidden stretch is a stretch of TIME at the wave's pace (round 3: a quicker wave covered sightLeadM in under
    // 8 s and came over the crest in sight — first contact under 8 s on 6 of the critic's waves): `leadScale` is the
    // wave's speed scale
    const lead = (rules.sightLeadM ?? 0) * leadScale, run = detMath.hypot(towardX - x, towardZ - z);
    if (lead > 0 && run > 1) { const f = Math.min(1, lead / run); leadX = x + (towardX - x) * f; leadZ = z + (towardZ - z) * f; }
    const checkLead = leadX !== x || leadZ !== z;
    for (const human of teams.alpha) {
      if (human.modeActive === false || human.combat.destroyed) continue;
      const dSq = squaredDistance(human, x, z);
      if (dSq < minSq) return false;
      if (ignoreSight || !rules.spawnOutOfSight) continue;
      if (dSq <= sightSq && terrainSees(human, x, z, rules)) return false;
      if (checkLead && squaredDistance(human, leadX, leadZ) <= sightSq && terrainSees(human, leadX, leadZ, rules)) return false;
    }
    return true;
  };
  const arrivalPoint = (entity: Entity, rules: ArrivalRules, ignoreSight = false,
    around: { x: number; z: number } | null = null, leadScale = 1): MatchModeSpawn | null => {
    let cx = 0, cz = 0, n = 0;
    if (around) { cx = around.x; cz = around.z; n = 1; } else {
      for (const human of teams.alpha) {
        if (human.modeActive === false || human.combat.destroyed) continue;
        cx += human.state.pos.x; cz += human.state.pos.z; n++;
      }
    }
    if (!n) return null;
    cx /= n; cz /= n;
    const base = detMath.atan2(centers.bravo.x - cx, centers.bravo.z - cz);
    const sectors = Math.max(1, Math.floor(rules.spawnSectors));
    let [ringMin, ringMax] = rules.spawnRingM;
    // the ring pulled in to the hull's own reach at the wave's pace (spawnReachS; round 3): a slow hull arrives nearer,
    // and where no point of that nearer ring is clear the full ring is tried before the hostile base
    const topKmh = entity.spec?.topSpeedKmh;
    let passes = 1;
    if (rules.spawnReachS && topKmh) {
      const reach = topKmh / 3.6 * leadScale * rules.spawnReachS;
      if (reach < ringMax) {
        const f = reach / ringMax, floor = rules.spawnMinHumanM + 10;
        ringMin = Math.max(floor, ringMin * f);
        ringMax = Math.max(ringMin, ringMax * f);
        passes = 2;
      }
    }
    for (let pass = 0; pass < passes; pass++) {
      if (pass === 1) [ringMin, ringMax] = rules.spawnRingM;
      for (let c = 0; c < rules.spawnCandidates; c++) {
        const sector = (spawnSector + c) % sectors;
        const centre = sectors === 1 ? 0 : -rules.sectorSpreadDeg + sector * (2 * rules.sectorSpreadDeg / (sectors - 1));
        const angle = base + (centre + (spawnRng() - 0.5) * rules.sectorWidthDeg) * Math.PI / 180;
        const radius = ringMin + spawnRng() * (ringMax - ringMin);
        const x = Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M, cx + detMath.sin(angle) * radius));
        const z = Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M, cz + detMath.cos(angle) * radius));
        // (268, item 10; Main) the ring's centre keeps the arrival safe; what the arrival faces is what its side knows
        const known = sideKnowledgeOf(teamOf(entity), x, z);
        const yaw = detMath.atan2(known.x - x, known.z - z);
        const point = placement ? placement.respawnNear({ x, z, yaw }, entity.id, occupiedBy(entity), rules.spawnRingM[0] * 0.15) : { x, z, yaw };
        if (!point || !arrivalClear(point.x, point.z, rules, ignoreSight, cx, cz, leadScale)) continue;
        spawnSector = (sector + 1) % sectors;
        return { x: point.x, z: point.z, yaw };
      }
    }
    return null;
  };
  /**
   * One hostile arrives on the ring; with no clear ring point, at the hostile base if that is clear of the humans too;
   * else it stays queued and the trickle tries again — never on top of the humans. A field left empty that long
   * (stalledS) takes a ring point out of reach but in sight rather than stall the wave.
   */
  let arrivalStalledAtS: number | null = null;
  // a benched straggler's re-arrival takes the nearer ring (strandedRingM); built once, never per arrival
  const strandedArrival: ArrivalRules = Object.freeze({ ...hordeRules, spawnRingM: hordeRules.strandedRingM ?? hordeRules.spawnRingM });
  // benched stragglers whose re-arrival is still queued (the next arrivals of the wave take the nearer ring)
  let strandedPending = 0;
  // the benchings each straggler's slot has taken this wave (strandedRetireAfter): a benched slot re-queues with its count
  // and the identity that re-arrives for it carries it on (the pool rotates, so it is seldom the same hull); cleared at
  // every wave start
  const strandRecycles = new Map<string, number>();
  const strandStrikeQueue: number[] = [];
  /** Where a hostile arrives: the ring (a straggler's nearer ring first), else its base if that is clear; or null. The
   *  stall rule reads the field: a refused arrival due again stands on none of it (audit M4). */
  const hostileArrival = (entity: Entity, straggler: boolean): MatchModeSpawn | null => {
    const stalled = arrivalStalledAtS != null && placementTimeS - arrivalStalledAtS >= hordeRules.trickleS * hordeRules.stallTrickles
      && livingHordeEnemyCount() === 0;
    let at = arrivalPoint(entity, straggler ? strandedArrival : hordeRules, stalled, null, hordeWaveSpeedScale(hordeRules, wave));
    if (!at && straggler) at = arrivalPoint(entity, hordeRules, stalled, null, hordeWaveSpeedScale(hordeRules, wave));
    if (!at) {
      const base = spawns.get(entity.id);
      if (base && arrivalClear(base.x, base.z, hordeRules, stalled)) at = base;
    }
    return at;
  };
  /** A begun wave's arrivals hidden from the elected seat (275; startHordeWave's begun restore): the point and the lead seed
   *  the restore found for each in the old host's draw order, taken by its revive on the first step (retryArrival). */
  const hordeArrivalDue = new Map<string, [x: number, z: number, yaw: number, seed: number]>();
  /** One hostile arrives (see above); `risen`: a migrated host taking up an arrival the old host made after the keyframe,
   *  its revive replayed (trickleHorde), which keeps the arrival's bookkeeping (the stall, a straggler's slot), finds its
   *  point as the old host did (its draws taken) and from it the hunter's lead (takeArrival; 275), and places nothing. */
  const arriveHostile = (entity: Entity, risen = false): boolean => {
    const straggler = strandedPending > 0;
    const at = hostileArrival(entity, straggler);
    if (!risen && !at) { arrivalStalledAtS ??= placementTimeS; return false; }
    arrivalStalledAtS = null;
    if (straggler) { strandedPending--; strandRecycles.set(entity.id, strandStrikeQueue.shift() ?? 1); }
    else strandRecycles.delete(entity.id);
    if (risen) takeArrival(entity, at);
    else reviveAtSpawn(entity, hordeHealthScale, at);
    return true;
  };
  /**
   * A Horde arrival the final placement refused, due again on its one-second deadline: it arrives as any arrival does
   * (the ring, its base if clear, and the stall rule's ring in sight once the field has stood empty that long) with the
   * health scale it was due with. Audit M4: it retried a revive at its own base alone and, counted as alive, kept the
   * stall rule off and the intermission waiting for as long as that base refused it.
   */
  const retryArrival = (entity: Entity, healthScale: number): void => {
    // a begun wave's arrival hidden from the elected seat rises on the point and lead seed the restore found for it among
    // the others, in the old host's draw order (hordeArrivalDue; 275), not on new draws after them
    // (its outcome on the stall's clock was taken at the restore, in the draw's order: the revive leaves the clock alone)
    const due = hordeArrivalDue.get(entity.id);
    if (due) {
      hordeArrivalDue.delete(entity.id);
      const [x, z, yaw, seed] = due;
      if (reviveAtSpawn(entity, healthScale, { x, z, yaw }, seed)) return;
    }
    const at = hostileArrival(entity, false);
    if (at && reviveAtSpawn(entity, healthScale, at)) { arrivalStalledAtS = null; return; }
    arrivalStalledAtS ??= placementTimeS;
    if (!at) respawnAt.set(entity.id, { atS: placementTimeS + 1, healthScale }); // a refused point re-arms it itself
  };
  const publishHorde = (): void => {
    if (!state.horde) return;
    // the field's live hostiles; a refused arrival due again is owed by the wave, so it reads as queued (audit M4)
    const alive = livingHordeEnemyCount(), queued = hordeQueued + retryingHordeEnemyCount();
    state.horde.alive = alive;
    state.horde.queued = queued;
    state.horde.remaining = alive + queued;
    state.horde.special = hordeSpecial;
  };
  /**
   * A wave's start, its one writer: the director's at the lull's end, or (`begun`, gaps 274 G2) a migrated host taking up
   * the wave the old host began after the keyframe it restored (restoreWaves, from the checkpoint's begunWave). Begun, it
   * keeps the old host's bookkeeping (the same draw from the carried stream, the special, the health scale, the queue,
   * the trickle's clock from the lull's end) and its field. Each drawn hull's arrival is found as the old host found it,
   * in the draw's order (275: hostileArrival, its point's draws taken from the arrival points' stream through any
   * candidate): a hull already on the field (a newer row, its revive replayed: migrationState.ts checkpointAfterRevives)
   * stays where it stands and takes its hunter's search and lead from the point (takeArrival); one the elected seat holds
   * no newer row of (an arrival hidden from it) rises on the first step on the point and lead seed set aside for it
   * (hordeArrivalDue); one whose point the search no longer finds waited in the queue on the old host too, its stall
   * clock started. Nothing is announced again and no ally stands up twice. Before (gaps 274), a kept arrival took its
   * first candidate's draws alone and no lead, and a hidden one drew after the seen ones, at once. Before G2, the
   * restored host found the lull run out on its first step and began the wave a second time. A kept arrival drives at
   * the begun wave's pace (stampLifePace), as the old host's revive stamped it.
   */
  const startHordeWave = (begun = false): void => {
    strandedPending = 0;
    strandRecycles.clear();
    strandStrikeQueue.length = 0;
    hordeSpecial = hordeWaveSpecial(hordeRules, wave);
    runnerWave = hordeSpecial === 'runner';
    const total = hordeWaveTotal(hordeRules, wave, hordeHumans);
    const opening = Math.min(hordeAliveCap, total);
    // the zombies' fodder hull (the revive's stamp multiplies by the humans' hpScale, so this divides it back out)
    hordeHealthScale = hordeWaveHealthScale(ruleset, hordeRules, wave);
    // the fallen allies stand up first, so every arrival is placed clear of each living alpha hull (round 2: allies
    // revived at their own deployment after the arrivals were placed stood within reach or in sight of the ring)
    if (!begun) {
      for (const ally of teams.alpha) {
        if (ally.combat.destroyed) reviveAtSpawn(ally, 1);
      }
    }
    const active = drawWave(opening);
    for (const entity of hordeEnemies) if (!active.has(entity) && !(begun && entity.modeLife === 'alive')) deactivate(entity);
    let deferred = 0;
    for (const entity of hordeEnemies) {
      if (!active.has(entity)) continue;
      if (begun) {
        // each drawn hull's arrival found as the old host's was, in its draw order (275): its point's draws taken, a seen
        // hull's hunter search and lead from it, and a hidden hull's point and lead seed set aside for its revive on the
        // first step; a point the search no longer finds was one the old host's did not either (it waited in the queue)
        // each outcome on the stall's clock in draw order, as the old host's arriveHostile took it: a refusal starts it, an
        // arrival clears it (round 2 review: a refusal then an arrival left it running where the old host's had stopped)
        const at = hostileArrival(entity, false);
        if (entity.modeLife === 'alive') { takeArrival(entity, at); arrivalStalledAtS = null; stampLifePace(entity); continue; }
        deactivate(entity);
        if (!at) { arrivalStalledAtS ??= placementTimeS; deferred++; continue; }
        arrivalStalledAtS = null;
        hordeArrivalDue.set(entity.id, [at.x, at.z, at.yaw, arrivals++]);
        respawnAt.set(entity.id, { atS: placementTimeS, healthScale: hordeHealthScale });
        continue;
      }
      if (arriveHostile(entity)) continue;
      deactivate(entity); // no clear arrival point yet: it waits in the queue
      deferred++;
    }
    hordeQueued = total - opening + deferred;
    // the old host planned its risen hunters once, all of them together: here too, unless some rise on the first step (a
    // hidden arrival's revive asks with no plan, and that ask re-plans every hunter, the risen ones with it)
    if (begun && !hordeArrivalDue.size) replanForRisen();
    nextTrickleAtS = placementTimeS + hordeTrickleS(hordeRules, wave);
    nextWaveAtS = null;
    if (state.horde) {
      state.horde.wave = wave;
      state.horde.total = total;
      state.horde.nextWaveInS = 0;
      state.horde.healChance = cacheHealChance(ruleset, wave);
    }
    publishHorde();
    if (!begun) emit('mode_wave_started', { wave, enemies: total, total, opening, special: hordeSpecial, healthScale: hordeHealthScale });
  };
  /**
   * The trickle: while some of the wave is queued and the field is short, the longest-rested identity arrives. Its one
   * writer of the queue and the trickle's clock; `risen` (gaps 274 fix-up r1) is a migrated host taking up an arrival the
   * old host's trickle made at `timeS` after the keyframe, its revive replayed (restoreWaves, the checkpoint's trickled):
   * out of the queue, the clock run from it, nothing placed. Before, the restored queue and clock were the keyframe's, and
   * the new host's first step brought one more hostile on than the old host had.
   */
  const trickleHorde = (timeS: number, alive: number, risen: Entity | null = null): void => {
    if (hordeQueued <= 0 || (!risen && (alive >= hordeAliveCap || timeS < nextTrickleAtS))) return;
    let pick: Entity | null = risen, pickRested = Infinity;
    for (const entity of risen ? [] : hordeEnemies) {
      if (respawnAt.has(entity.id) || (entity.modeActive !== false && !entity.combat.destroyed)) continue;
      const rested = restedAt.get(entity.id) ?? -Infinity;
      // a wreck stays on the field a moment before its identity rests (it never vanishes under the gun that killed it)
      if (entity.modeActive !== false && timeS - rested < hordeRules.recycleAfterS) continue;
      if (rested < pickRested || (rested === pickRested && pick && entity.id < pick.id)) { pick = entity; pickRested = rested; }
    }
    nextTrickleAtS = timeS + hordeTrickleS(hordeRules, wave);
    if (pick && arriveHostile(pick, risen !== null)) hordeQueued--;
  };

  /** A cache drops (the Horde's at a wave's clear, Mars's on its clock); `made`: a migrated host taking up the clear
   *  the old host made (clearHordeWave), which places the old host's cache from the same draws and announces nothing. */
  const spawnPickup = (made = false): void => {
    if (!state.horde && id !== 'mars') return;
    // the draw is kept under unlimited rounds (every cache a repair), so the seeded stream does not shift
    const healChance = state.horde?.healChance ?? cacheHealChance(ruleset, wave);
    const kind: PickupState['kind'] = rng() < healChance ? 'heal' : 'ammo';
    const along = (rng() * 2 - 1) * Math.min(145, axisLength * 0.28);
    const lateral = (rng() * 2 - 1) * 135;
    let x = Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M,
      midX + axisX * along + lateralX * lateral));
    let z = Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M,
      midZ + axisZ * along + lateralZ * lateral));
    if (placement) {
      const safe = placement.pickup({ x, z }, pickups.filter(pickup => pickup.active)
        .map(pickup => ({ x: pickup.x, z: pickup.z, radius: PICKUP_RADIUS_M })));
      if (!safe) return;
      x = safe.x; z = safe.z;
    }
    let activeCount = 0;
    let oldestActive: PickupState | null = null;
    let pickup: PickupState | null = null;
    for (const candidate of pickups) {
      if (!candidate.active && !pickup) pickup = candidate;
      if (!candidate.active) continue;
      activeCount++;
      if (!oldestActive || candidate.spawnedWave < oldestActive.spawnedWave) {
        oldestActive = candidate;
      }
    }
    if (activeCount >= 12 && oldestActive) {
      oldestActive.active = false;
      pickup = oldestActive;
    }
    const next: PickupState = pickup || {
      id: '', kind, x, y: 0, z, active: true, spawnedWave: wave,
    };
    next.id = `loot-${wave}-${++pickupSequence}`;
    next.kind = kind;
    next.x = x;
    next.y = terrainHeight(x, z) + 3.2;
    next.z = z;
    next.active = true;
    next.spawnedWave = wave;
    if (!pickup) pickups.push(next);
    if (!made) emit('mode_pickup_spawned', { ...next });
  };

  if (id === 'endless_horde') startHordeWave();
  // the outbreak opens among the survivors: the starting infected rise on the arrival ring too
  if (infectionArrival) for (const entity of teams.bravo) reviveAtSpawn(entity, 1);
  // Turbo Ball's opening kick-off (ball.kickoffAtStart; round 3, the critic's M6: the bots spent the first 25-35 s of
  // every match driving 300-400 m in from their deployments to a ball no one stood near): the bots line up as after a
  // goal; a human starts at its own deployment as ever
  if (ball && ruleset.ball?.kickoffAtStart && ruleset.ball.kickoffM != null) {
    for (const entity of entities) if (entity.bot) reviveAtSpawn(entity, 1, kickoffSpot(entity, ruleset.ball.kickoffM));
  }

  // ----------------------------------------------------- frontline assault ---
  let lineIndex = 0;
  let holdUntilS: number | null = null;
  // the attack's regroup on the sector it just took, before the last one (see the ruleset's regroupMaxS)
  let regroup: { x: number; z: number; untilS: number; checkedS: number } | null = null;
  const liveLine = (): ZoneState | null => zones[Math.min(lineIndex, zones.length - 1)] ?? null;

  const assaultRules = ruleset.assault ?? matchRulesetFor('frontline_assault').assault!;
  // gameplay-modes-228: the counter-attack on a sector just taken, the trickle from the rear and the fresh arrivals
  // `made` (gaps 274 fix-up r2): a counter-attack the old host launched after the keyframe a migrated host restored
  // (restoreWaves, the checkpoint's counter.launched); its squad is picked on the first step, from the restored hulls,
  // and not announced again
  let counter: { x: number; z: number; atS: number; untilS: number; ids: string[]; line: number; made?: boolean } | null = null;
  const counterIds = new Set<string>();
  let freshDefenders: string[] = [];
  let nextReinforceAtS = Infinity;
  /** A begun advance's arrivals hidden from the elected seat, due at once on their slots (reinforceLine): slot, count and
   *  the slot's draws, taken at the restore in slot order as the old host's placing took them (fix-up r2). */
  const lineArrivalDue = new Map<string, [slot: number, count: number, drawn: [back: number, jitter: number] | null]>();
  /**
   * A defender's slot on the live line (defendersStartOnLine): lineBandM behind the sector's centre, spread across it,
   * facing the attack; `rear` puts it reinforceRearM back (the trickle). Null keeps the hostile's own spawn.
   */
  // the line guard's candidates this search tried (x, z, nearest attacker, seen), and its logged fallbacks
  const lineGuardTried: number[] = [];
  const lineGuardFallbackLog: LineGuardFallback[] = [];
  /**
   * A line slot's draws from the arrival points' stream: its depth in the band (none at the rear) and its jitter across;
   * null where the line places no one. lineSlot's, and a begun advance's for an arrival the old host placed
   * (reinforceLine), so the stream stands where the old host's does.
   */
  function lineSlotDraws(rear: boolean): [back: number, jitter: number] | null {
    if (!ruleset.assault || !assaultRules.defendersStartOnLine || !liveLine()) return null;
    const [near, far] = assaultRules.lineBandM;
    const back = rear ? assaultRules.reinforceRearM : near + spawnRng() * (far - near);
    return [back, (spawnRng() - 0.5) * assaultRules.lineJitterM];
  }
  function lineSlot(entity: Entity, slot: number, count: number, rear: boolean,
    taken: [back: number, jitter: number] | null | undefined = undefined): MatchModeSpawn | null {
    // a begun advance's hidden arrival rises on the draws its slot took at the restore (lineArrivalDue)
    const drawn = taken === undefined ? lineSlotDraws(rear) : taken;
    const zone = liveLine();
    if (!drawn || !zone) return null;
    const [back, jitter] = drawn;
    const across = (slot - (count - 1) / 2) * assaultRules.lineSpacingM + jitter;
    const yaw = detMath.atan2(-axisX, -axisZ);
    const at = (backM: number, acrossM: number): MatchModeSpawn => ({
      x: Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M, zone.x + axisX * backM + lateralX * acrossM)),
      z: Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M, zone.z + axisZ * backM + lateralZ * acrossM)),
      yaw,
    });
    // the line's guard: out of the attack's reach and terrain sight (round 2, E2). (268, item 9) It searches the defender's
    // ground rather than giving up after its steps back: each candidate judged where the placement stands the hull (its
    // obstacles and the hulls already placed), the first the guard clears taken; with none, the clearest. The ground is
    // this line's own: a step never takes a defender within the next sector's contest reach (it would hold that sector too)
    const guard = assaultRules.lineGuard;
    if (!guard) return at(back, across);
    const next = zones[Math.min(lineIndex, zones.length - 1) + 1];
    const maxBack = next ? Math.max(back, (next.x - zone.x) * axisX + (next.z - zone.z) * axisZ - assaultRules.contestReachM) : Infinity;
    let best: { input: MatchModeSpawn; placed: MatchModeSpawn; key: [number, number, number] } | null = null;
    let last: MatchModeSpawn | null = null;
    lineGuardTried.length = 0;
    // the candidates nearest the drawn slot first: back along the axis by stepBackM, across by the line's spacing
    const offsets = lineSearchOffsets(guard, assaultRules.lineSpacingM, maxBack - back);
    for (const [backOffsetM, acrossOffsetM] of offsets) {
      const input = at(back + backOffsetM, across + acrossOffsetM);
      const placed = placement ? placement.respawn(input, entity.id, occupiedBy(entity)) : input;
      if (!placed) continue;
      last = placed;
      const exposure = lineExposure(placed.x, placed.z, guard);
      if (exposure.nearestM >= guard.minAttackM && !exposure.seen) return { ...placed, placed: true };
      lineGuardTried.push(placed.x, placed.z, exposure.nearestM, exposure.seen ? 1 : 0);
      // the clearest: outside the reach first, then out of sight, then the furthest from the attack
      const key: [number, number, number] = [exposure.nearestM >= guard.minAttackM ? 1 : 0, exposure.seen ? 0 : 1, exposure.nearestM];
      if (!best || key[0] > best.key[0] || (key[0] === best.key[0] && (key[1] > best.key[1] || (key[1] === best.key[1] && key[2] > best.key[2])))) {
        best = { input, placed, key };
      }
    }
    if (!best) return null;
    // the placement keeps one reservation per hull, the last it made: stand the chosen candidate's again
    const chosen = last === best.placed ? best.placed : placement ? placement.respawn(best.input, entity.id, occupiedBy(entity)) ?? best.placed : best.placed;
    if (lineGuardFallbackLog.length >= LINE_GUARD_FALLBACK_LOG) lineGuardFallbackLog.shift();
    lineGuardFallbackLog.push({ id: entity.id, atS: placementTimeS, chosenX: chosen.x, chosenZ: chosen.z, candidates: lineGuardTried.slice() });
    return { ...chosen, placed: true };
  }
  /** The guard's search pattern (back, across) in metres, nearest the drawn slot first; never past `maxBackM`. */
  function lineSearchOffsets(guard: NonNullable<typeof assaultRules.lineGuard>, spacingM: number, maxBackM: number): [number, number][] {
    const offsets: [number, number, number, number][] = [];
    for (let step = 0; step <= guard.backSteps && step * guard.stepBackM <= maxBackM; step++) {
      for (let lane = -guard.acrossSteps; lane <= guard.acrossSteps; lane++) {
        const backM = step * guard.stepBackM, acrossM = lane * spacingM;
        offsets.push([backM, acrossM, backM * backM + acrossM * acrossM, step * 1000 + lane + guard.acrossSteps]);
      }
    }
    offsets.sort((a, b) => a[2] - b[2] || a[3] - b[3]);
    return offsets.map(([backM, acrossM]) => [backM, acrossM]);
  }
  /** How exposed a slot is to the attack: the nearest living attacker's distance, and (outOfSight) whether one sees it. */
  function lineExposure(x: number, z: number, guard: NonNullable<typeof assaultRules.lineGuard>): { nearestM: number; seen: boolean } {
    const sightSq = hordeRules.sightRangeM ** 2;
    let nearestSq = Infinity, seen = false;
    for (const attacker of teams.alpha) {
      if (attacker.modeActive === false || attacker.combat.destroyed) continue;
      const dSq = squaredDistance(attacker, x, z);
      if (dSq < nearestSq) nearestSq = dSq;
      if (!seen && guard.outOfSight && dSq <= sightSq && terrainSees(attacker, x, z, hordeRules)) seen = true;
    }
    return { nearestM: Math.sqrt(nearestSq), seen };
  }
  /** A defender's revive scale: the sector's own, with the attack's hull (the ruleset's hpScale) divided back out. */
  const assaultHealth = (): number => assaultWaveHealthScale(assaultRules, lineIndex, zones.length) / (ruleset.hpScale > 0 ? ruleset.hpScale : 1);
  const lineCount = (): number => assaultRules.initialActive + assaultRules.extraDefenders + lineIndex;
  /** A sector's wave (the line's reinforcement, the allies' revive, the wave's announcement); `risen`: a begun advance's
   *  (advanceLine), which reinforces as the old host did, revives no ally and announces nothing. */
  const startAssaultWave = (risen: ReadonlySet<string> | null = null): void => {
    const activeCount = Math.min(hordeEnemies.length, lineCount());
    const healthScale = assaultHealth();
    // The opening wave is a fresh draw from the formation (owner 2026-09-15). Every later sector REINFORCES
    // the line instead of re-fielding it (owner 2026-09-17: "capturing bases in frontline assault shouldnt
    // reset tanks"): defenders still alive keep their identity, position and damage, and only the arrivals
    // that bring the counter-attack up to strength are drawn fresh, rested identities first — on the line itself.
    if (lineIndex === 0) {
      const active = drawWave(activeCount);
      let slot = 0;
      for (const entity of hordeEnemies) {
        if (active.has(entity)) reviveAtSpawn(entity, healthScale, lineSlot(entity, slot++, active.size, false));
        else deactivate(entity);
      }
      freshDefenders = [...active].map((entity) => entity.id);
    } else reinforceLine(activeCount, healthScale, risen);
    // the allies the old host stood up at a begun advance came back on their rows (checkpointAfterRevives): none twice
    if (!risen) {
      for (const ally of teams.alpha) {
        if (ally.combat.destroyed && ally.bot) reviveAtSpawn(ally, 1);
      }
    }
    if (state.horde) {
      state.horde.wave = wave;
      state.horde.total = activeCount;
      state.horde.nextWaveInS = 0;
      state.horde.healChance = 0;
    }
    nextReinforceAtS = Infinity;
    if (!risen) emit('mode_wave_started', { wave, enemies: activeCount, healthScale });
  };
  if (id === 'frontline_assault') startAssaultWave();

  /**
   * The counter-attack falls due: the squad's fresh defenders drive at the sector just taken. Its one writer; a launch the
   * old host made after the keyframe a migrated host restored (`made`, fix-up r2) picks its squad on the first step and
   * announces nothing: before, the restored counter had no squad, and the new host launched it again with a second
   * mode_counter_attack. A first pick that finds no squad leaves the launch to a later step, announced as ever.
   */
  const stepCounterAttack = (timeS: number): void => {
    if (!counter) return;
    if (!counter.ids.length && timeS >= counter.atS) {
      const zone = { x: counter.x, z: counter.z };
      const squad = (freshDefenders.length ? freshDefenders : hordeEnemies.map((entity) => entity.id))
        .map((key) => entityById.get(key)!).filter((entity) => entity && activeFriend(entity, 'bravo') && entity.bot)
        .sort((a, b) => squaredDistance(a, zone.x, zone.z) - squaredDistance(b, zone.x, zone.z) || (a.id < b.id ? -1 : 1))
        .slice(0, assaultRules.counterAttack?.squad ?? 0);
      counter.ids = squad.map((entity) => entity.id);
      for (const key of counter.ids) counterIds.add(key);
      if (counter.made) counter.made = false;
      else if (counter.ids.length) emit('mode_counter_attack', { line: counter.line, squad: counter.ids.length, x: counter.x, z: counter.z });
    }
    if (timeS >= counter.untilS) {
      counterIds.clear();
      counter = null;
    }
  };
  /**
   * The allied revive (allyReviveS, the 40-55 % attacker-win lever): a destroyed allied BOT comes back that long after
   * its death, behind the last sector taken (its own spawn before the first falls). The human keeps the sortie's one life.
   */
  const allyDownAt = new Map<string, number>();
  const stepAllyRevive = (timeS: number): void => {
    const after = assaultRules.allyReviveS;
    if (after == null || after <= 0) return;
    for (const ally of teams.alpha) {
      if (!ally.bot || respawnAt.has(ally.id)) continue;
      if (!ally.combat.destroyed) { allyDownAt.delete(ally.id); continue; }
      const down = allyDownAt.get(ally.id);
      if (down == null) { allyDownAt.set(ally.id, timeS); continue; }
      if (timeS < down + after) continue;
      allyDownAt.delete(ally.id);
      const taken = lineIndex > 0 ? zones[lineIndex - 1] : null;
      reviveAtSpawn(ally, rulesetSeatHullScale(ruleset, 'alpha', true), taken ? { x: Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M, taken.x - axisX * assaultRules.allyReviveBackM)),
        z: Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M, taken.z - axisZ * assaultRules.allyReviveBackM)), yaw: detMath.atan2(axisX, axisZ) } : null);
    }
  };
  /**
   * The trickle: while the live sector is contested and its line is short, one defender arrives from the rear. Its one
   * writer of the trickle's clock; `risen` (gaps 274 fix-up r2) is a migrated host taking up an arrival the old host's
   * trickle made at `timeS` after the keyframe, its revive replayed (restoreWaves, the checkpoint's line.reinforced): the
   * clock runs from it and the rear slot's draw is taken from the arrival points' stream, nothing placed or announced.
   * Before, the restored clock was the keyframe's, run out: the new host's first step brought a second defender on (with
   * a second mode_line_reinforced) 45 s before the old host's next, and every later arrival drew one draw behind.
   */
  const stepReinforceTrickle = (zone: ZoneState, timeS: number, risen: Entity | null = null): void => {
    if (assaultRules.reinforceTrickleS <= 0) return;
    if (risen) { nextReinforceAtS = timeS + assaultRules.reinforceTrickleS; lineSlotDraws(true); return; }
    let contested = false;
    const reachSq = (ZONE_RADIUS_M + assaultRules.contestReachM) ** 2;
    for (const attacker of teams.alpha) {
      if (activeFriend(attacker, 'alpha') && squaredDistance(attacker, zone.x, zone.z) <= reachSq) { contested = true; break; }
    }
    if (!contested) { nextReinforceAtS = Infinity; return; }
    if (!Number.isFinite(nextReinforceAtS)) { nextReinforceAtS = timeS + assaultRules.reinforceTrickleS; return; }
    if (timeS < nextReinforceAtS) return;
    nextReinforceAtS = timeS + assaultRules.reinforceTrickleS;
    let living = 0;
    for (const enemy of hordeEnemies) if (enemy.modeActive !== false && !enemy.combat.destroyed) living++;
    if (living >= lineCount() + assaultRules.reinforceExtra) return;
    let pick: Entity | null = null, pickRested = Infinity;
    for (const enemy of hordeEnemies) {
      if (respawnAt.has(enemy.id) || (enemy.modeActive !== false && !enemy.combat.destroyed)) continue;
      const rested = restedAt.get(enemy.id) ?? -Infinity;
      if (rested < pickRested || (rested === pickRested && pick && enemy.id < pick.id)) { pick = enemy; pickRested = rested; }
    }
    if (!pick) return;
    reviveAtSpawn(pick, assaultHealth(), lineSlot(pick, 0, 1, true));
    emit('mode_line_reinforced', { line: lineIndex, id: pick.id });
  };

  /**
   * The line advance, its one writer: the attack took `zone` (the live sector) at `timeS`; the next sector's wave, the
   * counter-attack on the one taken, the regroup before the last, every attack plan cleared. `risen` (gaps 274 fix-up
   * r1) is a migrated host taking up the advance the old host made after the keyframe it restored (restoreWaves, the
   * checkpoint's line.begun: the frame's line and zones, the advance's mode time and the defenders told risen at it):
   * the same bookkeeping on that clock, the same reinforcement draw, nothing announced again and nothing revived twice.
   * Before, the restored host stood on the keyframe's sector, took it a second time and advanced again: a second
   * mode_line_advanced and mode_wave_started, and every arrival revived again on new slots.
   */
  const advanceLine = (zone: ZoneState, timeS: number, risen: ReadonlySet<string> | null = null): void => {
    lineIndex++;
    wave++;
    if (state.line) state.line.index = lineIndex;
    if (!risen) emit('mode_line_advanced', { line: lineIndex, total: zones.length });
    startAssaultWave(risen);
    if (assaultRules.counterAttack && assaultRules.counterAttack.squad > 0) {
      counterIds.clear();
      counter = { x: zone.x, z: zone.z, line: lineIndex - 1, atS: timeS + assaultRules.counterAttack.afterCaptureS,
        untilS: timeS + assaultRules.counterAttack.afterCaptureS + assaultRules.counterAttack.forS, ids: [] };
    }
    if (lineIndex === zones.length - 1) {
      regroup = { x: zone.x, z: zone.z, untilS: timeS + assaultRules.regroupMaxS, checkedS: timeS };
    }
    attackPlan.clear();
  };

  const stepAssault = (dt: number, timeS: number): MatchModeResult | null => {
    const humansAlive = teams.alpha.some((entity) => entity.modeActive !== false &&
      !entity.combat.destroyed && !entity.bot);
    if (!humansAlive) return finish('bravo', 'assault_overrun');
    // (death-flow-275 R10) the sortie's clock is the front's own rule, not a 0-0 score resolved by `timeout`: the attack
    // that has not held the last sector when it runs out has lost the operation
    if (ruleset.timeLimitS != null && timeS >= ruleset.timeLimitS) return finish('bravo', 'assault_time');
    const zone = liveLine();
    if (!zone) return null;
    if (regroup && timeS >= regroup.checkedS + 1) {
      regroup.checkedS = timeS;
      const point = regroup;
      const gathered = teams.alpha.every((entity) => !entity.bot || !activeFriend(entity, 'alpha')
        || squaredDistance(entity, point.x, point.z) <= assaultRules.regroupRadiusM ** 2);
      const humanLeads = teams.alpha.some((entity) => !entity.bot && activeFriend(entity, 'alpha')
        && squaredDistance(entity, zone.x, zone.z) <= assaultRules.regroupHumanM ** 2);
      if (timeS >= point.untilS || gathered || humanLeads) regroup = null;
    }
    stepCounterAttack(timeS);
    stepReinforceTrickle(zone, timeS);
    stepAllyRevive(timeS);
    const occupancy = zoneOccupancy(zone);
    advanceZoneControl(zone, Math.floor(occupancy / 16), occupancy % 16, dt, assaultRules.captureS);
    if (state.horde) state.horde.alive = livingHordeEnemyCount();
    if (lineIndex < zones.length - 1) {
      if (zone.owner === 'alpha') advanceLine(zone, timeS);
      return null;
    }
    // Final sector: hold it against the last counter-attack.
    if (zone.owner === 'alpha') {
      if (holdUntilS == null) holdUntilS = timeS + assaultRules.holdS;
      if (state.line) state.line.holdS = Math.max(0, holdUntilS - timeS);
      if (timeS >= holdUntilS) {
        if (state.line) state.line.index = zones.length;
        return finish('alpha', 'line_held');
      }
    } else {
      holdUntilS = null;
      if (state.line) state.line.holdS = 0;
    }
    return null;
  };

  const assaultBotTarget = (): ObjectivePoint | null => {
    const zone = liveLine();
    if (!zone) return null;
    // Visible attackers are handled by local perception. Mission orders must
    // not pull defenders toward the live position of an unspotted attacker.
    return { x: zone.x, z: zone.z };
  };
  /**
   * The attack's plan per bot (assaultBots, gameplay-modes-228), rebuilt once a second in id order: flank lanes for
   * `flankShare` of the attackers (odd ranks) until `flankConvergeM` from the zone; at the zone's edge a push waits for
   * `pushMinGroup` attackers within `pushGroupM` (the anti-suicide rule) or `pushAfterS` there, then drives in. The mode
   * checkpoint carries it and when it was made (waves.line.attack, attackAtS): a migrated host's wait or push alike. A
   * fallen attacker's plan goes at its death (setLife's down edge; gaps 274, G5: it came back from the allied revive
   * still pushing and drove into the live sector alone, skipping the group wait), and the revived attacker is planned
   * afresh at its first ask (`asker` with no plan: not up to a second later, driving at the zone meanwhile), so it waits
   * at the edge for its group again; a migration drops a window-revived one's too (migrationState.ts
   * checkpointAfterRevives). The line advance clears every plan.
   */
  const assaultBots = ruleset.assaultBots ?? null;
  let attackPlanAt = -Infinity;
  function planAttack(asker: Entity | null = null): void {
    if (!assaultBots || (placementTimeS < attackPlanAt + 1 && (!asker || attackPlan.has(asker.id)))) return;
    attackPlanAt = placementTimeS;
    const zone = liveLine();
    if (!zone) return;
    const squad = teams.alpha.filter((e) => e.bot && activeFriend(e, 'alpha')).sort((a, b) => (a.id < b.id ? -1 : 1));
    const flankers = Math.ceil(squad.length * assaultBots.flankShare);
    let flanked = 0;
    const edge = ZONE_RADIUS_M + assaultBots.flankConvergeM;
    squad.forEach((bot, rank) => {
      let plan = attackPlan.get(bot.id);
      if (!plan) { plan = { x: zone.x, z: zone.z, stagedAtS: Infinity, pushing: false }; attackPlan.set(bot.id, plan); }
      const d = Math.sqrt(squaredDistance(bot, zone.x, zone.z));
      const flank = rank % 2 === 1 && flanked < flankers;
      if (flank) flanked++;
      if (d > edge) {
        const side = (rank >> 1) % 2 === 0 ? 1 : -1;
        const off = flank ? assaultBots.flankOffsetM * side : 0;
        plan.x = zone.x + lateralX * off; plan.z = zone.z + lateralZ * off;
        plan.stagedAtS = Infinity;
        if (!plan.pushing) return;
      }
      if (plan.pushing) { plan.x = zone.x; plan.z = zone.z; return; }
      if (!Number.isFinite(plan.stagedAtS)) plan.stagedAtS = placementTimeS;
      let group = 0;
      for (const friend of teams.alpha) {
        if (friend !== bot && activeFriend(friend, 'alpha') && squaredDistance(friend, bot.state.pos.x, bot.state.pos.z) <= assaultBots.pushGroupM ** 2) group++;
      }
      if (group >= assaultBots.pushMinGroup || placementTimeS - plan.stagedAtS >= assaultBots.pushAfterS) {
        plan.pushing = true; plan.x = zone.x; plan.z = zone.z; return;
      }
      // wait at the edge, on the attack's side of the zone
      plan.x = zone.x - axisX * (ZONE_RADIUS_M + assaultBots.stageM) + lateralX * (rank - (squad.length - 1) / 2) * 12;
      plan.z = zone.z - axisZ * (ZONE_RADIUS_M + assaultBots.stageM) + lateralZ * (rank - (squad.length - 1) / 2) * 12;
    });
  }

  /**
   * The defenders hold the live sector spread on a ring `holdSpreadM` round its centre, one slot each by id order
   * (round 2: all of them made for the one centre point and bunched, 9.5 % of their moving samples within 10 m of a
   * friend). Dealt once a second; the point is moved in place.
   */
  const holdRanks = new Map<string, { rank: number; of: number }>();
  let holdRanksAt = -Infinity;
  function holdSlot(entity: Entity, point: { x: number; z: number }): void {
    const spread = assaultRules.holdSpreadM;
    if (spread <= 0) return;
    if (placementTimeS >= holdRanksAt + 1) {
      holdRanksAt = placementTimeS;
      holdRanks.clear();
      const squad = teams.bravo.filter((e) => e.bot && activeFriend(e, 'bravo') && !counterIds.has(e.id)).sort((a, b) => (a.id < b.id ? -1 : 1));
      squad.forEach((e, rank) => holdRanks.set(e.id, { rank, of: squad.length }));
    }
    const slot = holdRanks.get(entity.id);
    if (!slot || slot.of < 2) return;
    // the first slot faces the attack (toward alpha's side), the rest round the ring
    const angle = detMath.atan2(-axisX, -axisZ) + slot.rank * (2 * Math.PI / slot.of);
    point.x += detMath.sin(angle) * spread; point.z += detMath.cos(angle) * spread;
  }

  const finish = (winner: ObjectiveTeam | 'draw', reason: string): MatchModeResult => {
    if (!result) {
      result = { result: winner, reason };
      emit('mode_completed', { result: winner, reason });
    }
    return result;
  };

  const dropCarriedFlags = (entity: Entity, timeS: number): void => {
    for (const flag of flags) {
      if (flag.carrierId !== entity.id) continue;
      flag.carrierId = null;
      flag.status = 'dropped';
      stampPhysics(entity);
      flag.x = entity.state.pos.x;
      flag.z = entity.state.pos.z;
      flag.y = terrainHeight(flag.x, flag.z) + 2.5;
      flag.returnAtS = timeS + FLAG_RETURN_S;
      emit('mode_flag_dropped', { team: flag.team, by: entity.id, x: flag.x, z: flag.z });
    }
  };

  /**
   * The second way back to alive, beside reviveAtSpawn (round 2 U9): a wreck whose combat state another hand stood live
   * again, which in the product is a migrated host's row (migrationState applyResumeState writes combat.destroyed from the
   * old host's newer row, a hull the old host revived after its keyframe). It begins a new life as a revive does: modeLives
   * counts it (lag compensation's life boundary), its pending respawn is dropped (or the due revive threw the living hull
   * back to its spawn) and its next death scores again. No mode_respawn: the revive was the old host's and was announced
   * there. Before, it moved the life to alive and nothing else.
   */
  const adoptLiveCombat = (entity: Entity): void => {
    respawnAt.delete(entity.id);
    scoredDeaths.delete(entity.id);
    restedAt.delete(entity.id);
    // (276 round 6) a Frontline ally's down clock was its dead life's: killed again, it counts from its new death
    allyDownAt.delete(entity.id);
    entity.modeLives = (entity.modeLives ?? 0) + 1;
    setLife(entity, 'alive');
  };

  /**
   * A hull's faction (Infected), its one writer: the death watch's conversion of a survivor, and a migrated host's replay
   * taking the faction the seat's frame shows (takeView, 276, either way): its side, its spawn, its pace. Its life is
   * left as it is.
   */
  const setFaction = (entity: Entity, side: ObjectiveTeam): void => {
    const from = teamOf(entity);
    if (from === side) return;
    teams[from].splice(teams[from].indexOf(entity), 1);
    entity.team = side === 'bravo' && entities.some(other => other.team === 'enemy') ? 'enemy' : side;
    teams[side].push(entity);
    spawns.set(entity.id, { ...centers[side] });
    stampPhysics(entity);
  };

  const observeEntityDeath = (entity: Entity, timeS: number): void => {
    // a death is the move alive -> down, and only that move (ModeLife): a benched or rescued hull is never one. A wreck
    // whose combat state stands live again by any other hand than a revive (a migrated row) begins a new life.
    const life = entity.modeLife ?? 'alive';
    if (life === 'down' && !entity.combat.destroyed) { adoptLiveCombat(entity); return; }
    if (life !== 'alive' || !entity.combat.destroyed) return;
    setLife(entity, 'down');
    if (!restedAt.has(entity.id)) restedAt.set(entity.id, timeS);
    dropCarriedFlags(entity, timeS);
    if (entity === boss) return;
    if (ruleset.infection && teamOf(entity) === 'alpha') {
      setFaction(entity, 'bravo');
      emit('mode_infected', { id: entity.id, team: 'bravo' });
    }
    if (ruleset.respawnS != null && respawns(entity)) respawnAt.set(entity.id, { atS: timeS + ruleset.respawnS, healthScale: 1 });
  };

  const handleDeathsAndRespawns = (timeS: number): void => {
    // a begun advance's arrivals hidden from the elected seat (reinforceLine): on their slots of the live line, in slot
    // order as the old host placed them (fix-up r2: in entity order, each was placed among the others as they were not)
    if (lineArrivalDue.size) {
      for (const [key, [slot, count, drawn]] of [...lineArrivalDue].sort((a, b) => a[1][0] - b[1][0])) {
        const entity = entityById.get(key), due = respawnAt.get(key);
        if (!entity || !due || timeS < due.atS) continue;
        lineArrivalDue.delete(key);
        reviveAtSpawn(entity, due.healthScale, lineSlot(entity, slot, count, false, drawn));
      }
    }
    for (const entity of entities) {
      if (entity.modeActive === false && !respawnAt.has(entity.id)) continue;
      observeEntityDeath(entity, timeS);
      const due = respawnAt.get(entity.id);
      if (due == null || timeS < due.atS) continue;
      if (id === 'endless_horde' && hordeEnemies.includes(entity)) retryArrival(entity, due.healthScale);
      else reviveAtSpawn(entity, due.healthScale);
    }
  };

  const syncCarriedFlag = (flag: FlagState): boolean => {
    if (flag.status !== 'carried') return false;
    const carrier = flag.carrierId ? entityById.get(flag.carrierId) : null;
    if (carrier && !carrier.combat.destroyed && carrier.modeActive !== false) {
      flag.x = carrier.state.pos.x;
      flag.y = carrier.state.pos.y + 3.4;
      flag.z = carrier.state.pos.z;
    }
    return true;
  };

  const returnExpiredFlag = (flag: FlagState, timeS: number): void => {
    if (flag.status !== 'dropped' || flag.returnAtS == null || timeS < flag.returnAtS) return;
    resetFlag(flag);
    emit('mode_flag_returned', { team: flag.team, automatic: true });
  };

  const touchFlag = (flag: FlagState, entity: Entity): boolean => {
    if (entity.modeActive === false || entity.combat.destroyed) return false;
    if (squaredDistance(entity, flag.x, flag.z) > FLAG_RADIUS_M * FLAG_RADIUS_M) return false;
    if (teamOf(entity) === flag.team) {
      if (flag.status !== 'dropped') return false;
      resetFlag(flag);
      emit('mode_flag_returned', { team: flag.team, by: entity.id });
      return false;
    }
    flag.status = 'carried';
    flag.carrierId = entity.id;
    flag.returnAtS = null;
    // the carrier is slower until it scores or falls (the ruleset's flagPitch.carrierSpeedScale, else the standing 85 %)
    stampPhysics(entity, baseSpeed * (ruleset.flagPitch?.carrierSpeedScale ?? FLAG_CARRIER_SPEED_SCALE));
    emit('mode_flag_taken', { team: flag.team, by: entity.id });
    return true;
  };

  const updateAvailableFlag = (flag: FlagState, timeS: number): void => {
    if (syncCarriedFlag(flag)) return;
    returnExpiredFlag(flag, timeS);
    for (const entity of entities) {
      if (touchFlag(flag, entity)) return;
    }
  };

  const flagCarriedBy = (entityId: string): FlagState | null => {
    for (const flag of flags) if (flag.carrierId === entityId) return flag;
    return null;
  };

  const flagForTeam = (team: ObjectiveTeam): FlagState | null => {
    for (const flag of flags) if (flag.team === team) return flag;
    return null;
  };

  const captureCarriedFlag = (entity: Entity): MatchModeResult | null => {
    if (entity.modeActive === false || entity.combat.destroyed) return null;
    const team = teamOf(entity);
    const enemyFlag = flagCarriedBy(entity.id);
    const ownFlag = flagForTeam(team);
    if (!enemyFlag || !ownFlag || ownFlag.status !== 'home') return null;
    // the capture is made at the own flag's base (flagPitch: in front of the spawn)
    if (squaredDistance(entity, ownFlag.baseX, ownFlag.baseZ) > FLAG_CAPTURE_RADIUS_M ** 2) return null;
    score[team]++;
    resetFlag(enemyFlag);
    stampPhysics(entity);
    emit('mode_flag_captured', { team, by: entity.id, score: score[team] });
    return score[team] >= scoreTarget ? finish(team, 'flag_limit') : null;
  };

  const stepFlags = (timeS: number): MatchModeResult | null => {
    for (const flag of flags) updateAvailableFlag(flag, timeS);
    for (const entity of entities) {
      const completed = captureCarriedFlag(entity);
      if (completed) return completed;
    }
    return null;
  };

  const zoneOccupancy = (zone: ZoneState): number => {
    let alpha = 0;
    let bravo = 0;
    for (const entity of entities) {
      if (entity.modeActive === false || entity.combat.destroyed ||
          squaredDistance(entity, zone.x, zone.z) > ZONE_RADIUS_M ** 2) continue;
      if (teamOf(entity) === 'alpha') alpha++;
      else bravo++;
    }
    return alpha * 16 + bravo;
  };

  // An owned point the other side has driven onto, its holders inside or not: announced once per incursion
  // (mode_zone_contested, with the holding team), before the intruders start turning it.
  const zoneIncursions = new Map<ZoneState['id'], { inside: boolean; sinceS: number }>();
  const noteZoneIncursion = (zone: ZoneState, intruders: number, dt: number): void => {
    let incursion = zoneIncursions.get(zone.id);
    if (!incursion) { incursion = { inside: false, sinceS: ZONE_CONTEST_REPEAT_S }; zoneIncursions.set(zone.id, incursion); }
    incursion.sinceS += dt;
    if (intruders > 0 && !incursion.inside && incursion.sinceS >= ZONE_CONTEST_REPEAT_S) {
      incursion.sinceS = 0;
      emit('mode_zone_contested', { zoneId: zone.id, team: zone.owner });
    }
    incursion.inside = intruders > 0;
  };

  const advanceZoneControl = (zone: ZoneState, alpha: number, bravo: number, dt: number, captureS = ZONE_CAPTURE_S): void => {
    noteZoneIncursion(zone, zone.owner === 'alpha' ? bravo : zone.owner === 'bravo' ? alpha : 0, dt);
    zone.contested = alpha > 0 && bravo > 0;
    if (zone.contested || (alpha === 0 && bravo === 0)) return;
    const direction = alpha > 0 ? 1 : -1;
    const count = Math.max(alpha, bravo);
    zone.control = Math.max(-1, Math.min(1,
      zone.control + direction * dt * (1 + (count - 1) * 0.35) / captureS));
    const previousOwner = zone.owner;
    zone.owner = zone.control >= 0.999 ? 'alpha' : zone.control <= -0.999 ? 'bravo' : null;
    if (zone.owner && zone.owner !== previousOwner) {
      air?.recordCapture(zone.owner, zone.x, zone.z, ZONE_RADIUS_M);
      emit('mode_zone_captured', { zoneId: zone.id, team: zone.owner });
    }
  };

  const zoneScoreWinner = (): ObjectiveTeam | 'draw' | null => {
    if (score.alpha < scoreTarget && score.bravo < scoreTarget) return null;
    if (score.alpha === score.bravo) return 'draw';
    return score.alpha > score.bravo ? 'alpha' : 'bravo';
  };

  const stepZones = (dt: number): MatchModeResult | null => {
    for (const zone of zones) {
      const occupancy = zoneOccupancy(zone);
      advanceZoneControl(zone, Math.floor(occupancy / 16), occupancy % 16, dt);
      if (zone.owner) score[zone.owner] += dt * ZONE_POINTS_PER_SECOND;
    }
    const winner = zoneScoreWinner();
    return winner ? finish(winner, 'score_limit') : null;
  };

  const resetBall = (): void => {
    if (!ball) return;
    ball.x = midX;
    ball.z = midZ;
    ball.y = ballFloorHeight(midX, midZ, Infinity) + BALL_RADIUS_M;
    ball.vx = 0;
    ball.vy = 0;
    ball.vz = 0;
    ball.lastTouchId = null;
  };

  const touchBallWithEntity = (entity: Entity, timeS: number): void => {
    if (!ball || entity.modeActive === false || entity.combat.destroyed) return;
    const dx = ball.x - entity.state.pos.x;
    const dz = ball.z - entity.state.pos.z;
    const distance = detMath.hypot(dx, dz);
    if (distance > 6.5 || timeS - lastBallTouchS < 0.12) return;
    const inv = distance > 0.01 ? 1 / distance : 1;
    const nx = distance > 0.01 ? dx * inv : detMath.sin(entity.state.yaw);
    const nz = distance > 0.01 ? dz * inv : detMath.cos(entity.state.yaw);
    // the hull's whole ground velocity, its translation impulse with its run (flip-boost-276: a barrel roll's sideways
    // shove strikes the ball as a run does)
    const driveX = detMath.sin(entity.state.yaw) * entity.state.speed + (entity.state._spring?.recoilVX ?? 0);
    const driveZ = detMath.cos(entity.state.yaw) * entity.state.speed + (entity.state._spring?.recoilVZ ?? 0);
    const closing = Math.max(0, driveX * nx + driveZ * nz);
    // a hull in a boosted flight (flip-boost-276's dodge; thrust-boosts-279, movement.ts requestTankBoost) strikes harder
    // and higher: the boost's own hit
    const flip = entity.state._boostNozzle ? 1 : 0;
    const push = 4 + closing * 0.35 + flip * BALL_FLIP_STRIKE_MPS;
    ball.vx = ball.vx * 0.42 + driveX * BALL_DRIVE_CARRY + nx * push;
    ball.vz = ball.vz * 0.42 + driveZ * BALL_DRIVE_CARRY + nz * push;
    ball.vy = Math.max(ball.vy, 2.5 + closing * 0.12 + flip * BALL_FLIP_LIFT_MPS);
    ball.lastTouchId = entity.id;
    lastBallTouchS = timeS;
    // where the ball was struck (presentation: the strike is heard there; no outcome reads it)
    emit('mode_ball_hit', { by: entity.id, team: teamOf(entity), kind: 'ram', x: ball.x, y: ball.y, z: ball.z });
  };

  let previousBallBottom = 0;
  const integrateBall = (dt: number): void => {
    if (!ball) return;
    previousBallBottom = ball.y - BALL_RADIUS_M;
    ball.vy -= BALL_GRAVITY_MPS2 * ruleset.gravityScale * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.z += ball.vz * dt;
    ball.vx *= BALL_LINEAR_DRAG;
    ball.vz *= BALL_LINEAR_DRAG;
  };

  const bounceBallFromTerrain = (): void => {
    if (!ball) return;
    const floor = ballFloorHeight(ball.x, ball.z, previousBallBottom) + BALL_RADIUS_M;
    if (ball.y >= floor) return;
    ball.y = floor;
    ball.vy = ball.vy < -1 ? ball.vy * -0.58 : 0;
  };

  const containBallInWorld = (): void => {
    if (!ball) return;
    if (Math.abs(ball.x) > WORLD_MARGIN_M) {
      ball.x = Math.sign(ball.x) * WORLD_MARGIN_M;
      ball.vx *= -0.65;
    }
    if (Math.abs(ball.z) > WORLD_MARGIN_M) {
      ball.z = Math.sign(ball.z) * WORLD_MARGIN_M;
      ball.vz *= -0.65;
    }
  };

  const ballScoringTeam = (): ObjectiveTeam | null => {
    if (!ball) return null;
    const alphaGoal = goals[0]!, bravoGoal = goals[1]!;
    const atAlphaGoal = (ball.x - alphaGoal.x) ** 2 + (ball.z - alphaGoal.z) ** 2
      <= BALL_GOAL_RADIUS_M ** 2;
    if (atAlphaGoal) return 'bravo';
    const atBravoGoal = (ball.x - bravoGoal.x) ** 2 + (ball.z - bravoGoal.z) ** 2
      <= BALL_GOAL_RADIUS_M ** 2;
    return atBravoGoal ? 'alpha' : null;
  };

  const completeBallGoal = (scoringTeam: ObjectiveTeam): MatchModeResult | null => {
    if (!ball) return null;
    score[scoringTeam]++;
    emit('mode_goal_scored', {
      team: scoringTeam, by: ball.lastTouchId, score: score[scoringTeam],
    });
    resetBall();
    ballActiveAtS = placementTimeS;
    // the kick-off line-up (ball.kickoffM; round 3): each side on its own half of the kick-off spot, not 300-440 m back
    const kickoffM = ruleset.ball?.kickoffM ?? null;
    for (const entity of entities) reviveAtSpawn(entity, 1, kickoffM != null ? kickoffSpot(entity, kickoffM) : null);
    return score[scoringTeam] >= scoreTarget
      ? finish(scoringTeam, 'goal_limit') : null;
  };

  // a ball nobody touches for the ruleset's idleResetS goes back to the kick-off spot (Steinburg's single touch)
  let ballActiveAtS = 0;
  const stepBall = (dt: number, timeS: number): MatchModeResult | null => {
    if (!ball) return null;
    const idleResetS = ruleset.ball?.idleResetS ?? null;
    if (lastBallTouchS > ballActiveAtS) ballActiveAtS = lastBallTouchS;
    if (idleResetS != null && timeS - ballActiveAtS >= idleResetS) {
      resetBall();
      ballActiveAtS = timeS;
      emit('mode_ball_reset', { idleS: idleResetS });
    }
    for (const entity of entities) touchBallWithEntity(entity, timeS);
    integrateBall(dt);
    bounceBallFromTerrain();
    containBallInWorld();
    const scoringTeam = ballScoringTeam();
    return scoringTeam ? completeBallGoal(scoringTeam) : null;
  };

  /** The hostiles on the field and alive (audit M4: a refused arrival due again counted here too). */
  function livingHordeEnemyCount(): number {
    let alive = 0;
    for (const enemy of hordeEnemies) if (enemy.modeLife === 'alive') alive++;
    return alive;
  }
  /** The hostiles whose placement was refused, due again on their deadline: owed by the wave, not yet on the field. */
  function retryingHordeEnemyCount(): number {
    let retrying = 0;
    for (const enemy of hordeEnemies) if (respawnAt.has(enemy.id)) retrying++;
    return retrying;
  }

  /**
   * A wave's clear, its one writer (the lull's start): the lull's end, a cache, the survivors' patch-up, the
   * announcement. `made` (gaps 274 fix-up r2) is a migrated host taking up the clear the old host made at `timeS` after
   * the keyframe it restored (restoreWaves, the checkpoint's horde.cleared): the lull runs from it and the cache is the
   * old host's (its draws from the carried stream, its place and id); nothing is patched up or announced again (the rows
   * carry the repaired hulls; every seat heard the old host's). Before, the new host's first step found the field empty
   * and no lull due, and cleared the wave a second time: a second repair of every survivor (1960 -> 3430 -> 4900 hp), a
   * second cache and mode_wave_cleared, and a lull that ended the window late.
   */
  const clearHordeWave = (timeS: number, made = false): void => {
    nextWaveAtS = timeS + hordeRules.intermissionS;
    spawnPickup(made);
    if (made) return;
    // the survivors patch up between waves (waveRepair of maximum hull)
    let repaired = 0;
    for (const ally of teams.alpha) {
      if (ally.combat.destroyed || ally.modeActive === false) continue;
      const next = Math.min(ally.combat.maxHp, ally.combat.hp + Math.round(ally.combat.maxHp * hordeRules.waveRepair));
      repaired += next - ally.combat.hp;
      ally.combat.hp = next;
    }
    emit('mode_wave_cleared', { wave, nextWaveInS: hordeRules.intermissionS, repaired });
  };
  const updateHordeIntermission = (alive: number, timeS: number): void => {
    if (state.horde) {
      state.horde.nextWaveInS = nextWaveAtS == null ? 0 : Math.max(0, nextWaveAtS - timeS);
    }
    if (alive === 0 && hordeQueued <= 0 && nextWaveAtS == null) clearHordeWave(timeS);
    if (nextWaveAtS != null && timeS >= nextWaveAtS) {
      wave++;
      startHordeWave();
    }
  };

  let ammoAt=0,healAt=0;
  const requestSupply=(entityId:string,kind:'ammo'|'heal',timeS:number):boolean=>{
    const entity=entityById.get(entityId);
    if(id!=='ac130'||result||!entity||entity.combat.destroyed||entity.aerial?.kind!=='gunship'||timeS<(kind==='ammo'?ammoAt:healAt))return false;
    const aim=entity.input?.aimPoint;if(!aim||!Number.isFinite(aim.x)||!Number.isFinite(aim.z))return false;
    const requested={x:Math.max(-WORLD_MARGIN_M,Math.min(WORLD_MARGIN_M,aim.x)),z:Math.max(-WORLD_MARGIN_M,Math.min(WORLD_MARGIN_M,aim.z))};
    const safe=placement?placement.pickup(requested,pickups.filter(p=>p.active).map(p=>({x:p.x,z:p.z,radius:PICKUP_RADIUS_M}))):requested;
    if(!safe)return false;
    const free=pickups.find(p=>!p.active);
    if(!free&&pickups.length>=12)return false;
    const groundY=terrainHeight(safe.x,safe.z)+1.2;
    const pickup:PickupState={id:`airdrop-${++pickupSequence}`,kind,x:safe.x,z:safe.z,y:Math.max(groundY,entity.aerial.y),active:true,spawnedWave:0,airDrop:true,groundY,startY:Math.max(groundY,entity.aerial.y),landAtS:timeS+6,expiresAtS:timeS+70};
    if(free)Object.assign(free,pickup);else pickups.push(pickup);
    if(kind==='ammo')ammoAt=timeS+22;else healAt=timeS+30;
    emit('mode_pickup_spawned',{...pickup,by:entityId});return true;
  };
  const needsSupply=(entity:Entity,pickup:PickupState):boolean=>pickup.kind==='heal'
    ?entity.combat.hp<entity.combat.maxHp*.95
    :totalAmmunition(entity.combat)<totalAmmunitionCapacity(entity.combat)*.9;
  const supplyTarget=(entity:Entity):BotDestination|null=>{
    if(id!=='ac130'||teamOf(entity)!=='alpha'||entity.aerial?.kind==='gunship')return null;
    for(const pickup of pickups){
      if(!pickup.active||!needsSupply(entity,pickup)||squaredDistance(entity,pickup.x,pickup.z)>260*260)continue;
      let closest:Entity|null=null,best=Infinity;
      for(const ally of teams.alpha){
        if(ally.combat.destroyed||ally.modeActive===false||ally.aerial?.kind==='gunship'||!needsSupply(ally,pickup))continue;
        const distance=squaredDistance(ally,pickup.x,pickup.z);if(distance<best){best=distance;closest=ally;}
      }
      if(closest===entity)return{x:pickup.x,z:pickup.z,mission:'recover'};
    }
    return null;
  };
  /** An air-dropped crate's height at `timeS`: down from its release over six seconds to its landing. */
  const airDropY=(pickup:PickupState,timeS:number):number=>
    (pickup.groundY??0)+Math.max(0,Math.min(1,((pickup.landAtS??0)-timeS)/6))*((pickup.startY??240)-(pickup.groundY??0));
  const stepSupport=(timeS:number):void=>{
    if(id!=='ac130')return;
    state.support={ammoReadyInS:Math.max(0,ammoAt-timeS),healReadyInS:Math.max(0,healAt-timeS)};
    for(const pickup of pickups){
      if(!pickup.active||!pickup.airDrop)continue;
      if(timeS>=(pickup.expiresAtS??Infinity)){pickup.active=false;continue;}
      pickup.y=airDropY(pickup,timeS);
      if(timeS<(pickup.landAtS??0))continue;
      for(const ally of teams.alpha)if(collectPickup(pickup,ally))break;
    }
  };
  /**
   * The ending hold after a verdict (the mode's own, or the match's through matchEnded): the rules stop, the bodies
   * already moving do not (round 2 U4, 2026-11-04). An air-dropped crate on its way down lands, the Turbo Ball in flight
   * comes down and rolls to rest, a carried CTF flag rides its carrier (syncCarriedFlag only moves it) and the juggernaut's
   * hp line follows its hull, as the drivers keep tanks driving, wrecks settling and shells landing through the hold;
   * nothing is collected, touched, returned, captured, scored, respawned or started. Before, step() returned at its first
   * line, so a crate released just before the verdict hung in mid-air (the ball where it flew, a carried flag where its
   * carrier was, the boss's hp at its verdict value under a late hit) for the whole hold, in solo and on the authority.
   */
  const settleAfterVerdict=(dt:number,timeS:number):void=>{
    for(const pickup of pickups)if(pickup.active&&pickup.airDrop)pickup.y=airDropY(pickup,timeS);
    for(const flag of flags)syncCarriedFlag(flag);
    if(boss&&state.boss)state.boss.hp=boss.combat.hp;
    if(ball){integrateBall(dt);bounceBallFromTerrain();containBallInWorld();}
  };

  const collectPickup = (pickup: PickupState, entity: Entity): boolean => {
    if ((botDriven(entity) && !pickup.airDrop) || entity.aerial?.kind==='gunship' || entity.modeActive === false || entity.combat.destroyed ||
        squaredDistance(entity, pickup.x, pickup.z) > PICKUP_RADIUS_M ** 2) return false;
    if(pickup.airDrop&&!needsSupply(entity,pickup))return false;
    if (pickup.kind === 'ammo') {
      const refill = replenishAmmunition(entity.combat);
      if (refill.totalAdded <= 0) return false;
      emit('mode_pickup_collected', {
        id: pickup.id,
        kind: pickup.kind,
        by: entity.id,
        ammoAdded: refill.totalAdded,
        addedBySlot: refill.added,
      });
    } else {
      const restored = Math.max(1, Math.round(entity.combat.maxHp * 0.35));
      entity.combat.hp = Math.min(entity.combat.maxHp, entity.combat.hp + restored);
      emit('mode_pickup_collected', { id: pickup.id, kind: pickup.kind, by: entity.id });
    }
    pickup.active = false;
    return true;
  };

  const collectHordePickups = (): void => {
    for (const pickup of pickups) {
      if (!pickup.active) continue;
      for (const entity of teams.alpha) {
        if (collectPickup(pickup, entity)) break;
      }
    }
  };

  // Mars mode (owner 2026-09-18 "give it a bunch of boosts"): a repair or ammunition cache drops from
  // the ruleset's cacheFirstS every cacheIntervalS (the Mars settings; 0 turns the drops off), and any human on
  // either side may take it
  const marsRules = ruleset.mars ?? MARS_DEFAULT_RULES;
  let nextMarsCacheAtS = marsRules.cacheFirstS;
  const stepMarsCaches = (timeS: number): void => {
    if (marsRules.cacheIntervalS > 0 && timeS >= nextMarsCacheAtS) {
      spawnPickup();
      nextMarsCacheAtS = timeS + marsRules.cacheIntervalS;
    }
    for (const pickup of pickups) {
      if (!pickup.active) continue;
      for (const entity of entities) {
        if (collectPickup(pickup, entity)) break;
      }
    }
  };

  /** The stranded hostile (strandedS): benched and queued again, so it re-arrives on the ring (checked once a second). */
  const strandTrack = createStrandTracker();
  let strandCheckAtS = -Infinity;
  const hordeStrandLaw: StrandLaw = Object.freeze({ afterS: hordeRules.strandedS, gainM: hordeRules.strandedGainM, contactM: hordeRules.strandedContactM });
  const recycleStranded = (timeS: number): void => {
    if (hordeRules.strandedS <= 0 || timeS < strandCheckAtS + 1) return;
    strandCheckAtS = timeS;
    for (const hostile of hordeEnemies) {
      if (hostile.modeActive === false || hostile.combat.destroyed) { strandTrack.forget(hostile.id); continue; }
      let nearSq = Infinity;
      for (const human of teams.alpha) {
        if (human.modeActive !== false && !human.combat.destroyed) nearSq = Math.min(nearSq, squaredDistance(hostile, human.state.pos.x, human.state.pos.z));
      }
      if (!Number.isFinite(nearSq)) return;
      if (strandTrack.look(hostile.id, Math.sqrt(nearSq), timeS, hordeStrandLaw) === null) continue;
      deactivate(hostile);
      const benched = (strandRecycles.get(hostile.id) ?? 0) + 1;
      strandRecycles.delete(hostile.id);
      if (benched > (hordeRules.strandedRetireAfter ?? Infinity)) {
        // retired: the slot rests and the wave owes it no more (the trickle never brings it back this wave)
        emit('mode_horde_retired', { id: hostile.id, wave });
        continue;
      }
      strandStrikeQueue.push(benched);
      strandedPending++;
      hordeQueued++;
      emit('mode_horde_recycled', { id: hostile.id, wave });
    }
  };

  /**
   * Sword Tanks (sword-tanks-281; Main's ruling 1): a stranded hull (MatchRuleset.stranded, the Horde's law through
   * sim/strandTracker.ts) is scuttled by the driver (the `strand` hook), a ring-out credited where a blow put it there.
   * Its reach is 0 while a live enemy stands within the rule's `dropM` of its height, else none: a hull knocked down a
   * gorge under the fight is cut off however near it stands. A bot with no enemy within `wedgeClearM` has reach 0 only
   * once it has also moved `wedgeM` from where its spell began (hullStrandAt): a bot wedged alone is stranded too. A hull
   * with no live enemy has no spell (its track goes). Looked at once a second, in roster order, after the deaths and respawns.
   */
  const strandLaw = ruleset.stranded ?? null;
  const hullStrand = createStrandTracker();
  const hullStrandAt = new Map<string, [x: number, z: number]>();
  let hullStrandAtS = -Infinity;
  const stepStrandedHulls = (timeS: number): void => {
    if (!strandLaw || timeS < hullStrandAtS + 1) return;
    hullStrandAtS = timeS;
    for (const entity of entities) {
      if (entity.modeActive === false || entity.combat.destroyed) { hullStrand.forget(entity.id); hullStrandAt.delete(entity.id); continue; }
      const team = teamOf(entity), p = entity.state.pos;
      let enemies = 0, level = false, pressed = false;
      for (const other of entities) {
        if (other.modeActive === false || other.combat.destroyed || teamOf(other) === team) continue;
        enemies++;
        const q = other.state.pos;
        if (q.y - p.y <= strandLaw.dropM) level = true;
        if (detMath.hypot(q.x - p.x, q.y - p.y, q.z - p.z) <= strandLaw.wedgeClearM) pressed = true;
      }
      // no live enemy (the other side wiped, its respawns due): nothing to be cut off from, so no spell; one starts
      // afresh when they are back (a spell held open through the wipe outlived the law's wait: sword-combos-283)
      if (!enemies) { hullStrand.forget(entity.id); hullStrandAt.delete(entity.id); continue; }
      const at = hullStrandAt.get(entity.id);
      const moved = !entity.bot || pressed || !at || detMath.hypot(p.x - at[0], p.z - at[1]) >= strandLaw.wedgeM;
      const progress = level && moved;
      if (progress || !at) hullStrandAt.set(entity.id, [p.x, p.z]);
      const sinceS = hullStrand.look(entity.id, progress ? 0 : Infinity, timeS, strandLaw);
      if (sinceS !== null) { hullStrandAt.delete(entity.id); strand(entity, sinceS); }
    }
  };

  const stepHorde = (timeS: number): MatchModeResult | null => {
    const humansAlive = teams.alpha.some((entity) => entity.modeActive !== false &&
      !entity.combat.destroyed && !entity.bot);
    if (!humansAlive) return finish('bravo', 'horde_overrun');
    recycleStranded(timeS);
    // the field's cap and the wave's end count the refused arrivals due again with the live hulls (they are owed)
    trickleHorde(timeS, livingHordeEnemyCount() + retryingHordeEnemyCount());
    publishHorde();
    updateHordeIntermission(livingHordeEnemyCount() + retryingHordeEnemyCount(), timeS);
    collectHordePickups();
    return null;
  };

  const serialize = (viewerId: string | null = null): MatchModePresentationState => {
    const viewer = viewerId ? entityById.get(viewerId) : null;
    return {
      id: state.id,
      label: state.label,
      perspectiveTeam: viewer ? teamOf(viewer) : 'alpha',
      respawns: state.respawns,
      target: state.target,
      score: { alpha: Math.round(score.alpha), bravo: Math.round(score.bravo) },
      flags: flags.map((flag) => ({ ...flag })),
      zones: zones.map((zone) => ({ ...zone })),
      ball: ball ? { ...ball } : null,
      goals: goals.map((goal) => ({ ...goal })),
      spawns: state.spawns.map((spawn) => ({ ...spawn })),
      horde: state.horde ? { ...state.horde } : null,
      line: state.line ? { ...state.line } : null,
      pickups: pickups.filter((pickup) => pickup.active).map((pickup) => ({ ...pickup })),
      playerAmmo: viewer ? totalAmmunition(viewer.combat) : null,
      playerAmmoCapacity: viewer ? totalAmmunitionCapacity(viewer.combat) : null,
      ...(viewer?.aerial ? { aerial: { ...viewer.aerial } } : {}),
      ...(ruleset.infection ? { factions: entities.map(entity => ({ id: entity.id, team: teamOf(entity) })) } : {}),
      ...(escort ? { escort:{...escort.state} } : {}),
      ...(air ? { air: air.view(viewerId) } : {}),
      ...(state.boss ? { boss: { ...state.boss } } : {}),
      ...(state.support ? {support:{...state.support}} : {}),
      ...(state.infection ? { infection: { ...state.infection } } : {}),
      ...(ruleset.gunGame ? { weaponStages: entities.map(entity => ({ id: entity.id, index: Math.min(GUN_GAME_WEAPONS.length - 1, Math.floor((weaponKills.get(entity.id) ?? 0) / ruleset.gunGame!.killsPerWeapon)) })) } : {}),
      ...(ruleset.gunGame && viewer ? { weaponStage: {
        index: Math.min(GUN_GAME_WEAPONS.length - 1, Math.floor((weaponKills.get(viewer.id) ?? 0) / ruleset.gunGame.killsPerWeapon)),
        total: GUN_GAME_WEAPONS.length, kills: (weaponKills.get(viewer.id) ?? 0) % ruleset.gunGame.killsPerWeapon,
        required: ruleset.gunGame.killsPerWeapon,
        name: GUN_GAME_WEAPONS[Math.min(GUN_GAME_WEAPONS.length - 1, Math.floor((weaponKills.get(viewer.id) ?? 0) / ruleset.gunGame.killsPerWeapon))]!.name,
      } } : {}),
      ...(state.range ? { range: state.range } : {}),
      ...respawnField(respawnFor(viewer)),
    };
  };
  const respawnField = (wait: { inS: number | null; nextWave?: boolean } | null) => (wait ? { respawn: wait } : {});

  /** A destroyed hull's wait (MatchModePresentationState.respawn); null where no revive comes. */
  const respawnFor = (entity: Entity | null | undefined): { inS: number | null; nextWave?: boolean } | null => {
    if (result || !entity?.combat.destroyed) return null;
    const armed = respawnAt.get(entity.id);
    if (armed) return { inS: Math.max(1, Math.ceil(armed.atS - placementTimeS - 1e-6)) };
    // the Horde revives its fallen humans with the next wave (startHordeWave), while another human holds on
    if (ruleset.horde && !entity.bot && teamOf(entity) === 'alpha') return { inS: null, nextWave: true };
    return null;
  };

  const activeFriend = (friend: Entity, team: ObjectiveTeam): boolean =>
    teamOf(friend) === team && friend.modeActive !== false && !friend.combat.destroyed;

  // Capture the Flag bots (gameplay-modes-228; the ruleset's flagBots): the flags are run, not brawled over. Roles are
  // dealt per team once a second (and at once when a flag changes hands) in id order: with our flag away the nearest
  // recoverMin recover first; with our carrier running the nearest `escorts` of the rest escort it; then, with our flag
  // away, every other bot recovers too (huntWhenHomeFlagTaken: a capture needs it home); with no flag carried
  // defendShare of a large squad guards home and the rest raid on lanes.
  const flagRules = ruleset.flagBots ?? matchRulesetFor('capture_the_flag').flagBots!;
  type FlagRole = 'recover' | 'escort' | 'defend' | 'raid';
  const FLAG_ROLES: readonly FlagRole[] = ['recover', 'escort', 'defend', 'raid'];
  const flagRoles = new Map<string, { role: FlagRole; rank: number }>();
  let flagRolesAt = -Infinity;
  // the flags' state the roles were dealt for (status and carrier per flag), compared in place: no key is built per call
  const flagRolesSeen: { status: FlagState['status'] | null; carrierId: string | null }[] = [];
  const flagsChanged = (): boolean => {
    let changed = flagRolesSeen.length !== flags.length;
    for (let i = 0; i < flags.length; i++) {
      const seen = flagRolesSeen[i] ?? (flagRolesSeen[i] = { status: null, carrierId: null });
      if (seen.status !== flags[i]!.status || seen.carrierId !== flags[i]!.carrierId) changed = true;
      seen.status = flags[i]!.status; seen.carrierId = flags[i]!.carrierId;
    }
    flagRolesSeen.length = flags.length;
    return changed;
  };
  const byDistanceTo = (list: Entity[], x: number, z: number): Entity[] =>
    list.slice().sort((a, b) => squaredDistance(a, x, z) - squaredDistance(b, x, z) || (a.id < b.id ? -1 : 1));
  /**
   * The roles, per team in id order (round 2: the critic's one-sided raiding — a robbed team sent every free bot to
   * recover and the carrying team's spare bots all defended, so the robbed side never raided back): with our flag away
   * `recoverShare` of the squad (at least recoverMin, the nearest first) recovers; our carrier takes `escorts` escorts;
   * with our flag home `carrierGuards` (our carrier running) or defendShare of a large squad (nothing carried) guard it;
   * everyone else escorts our carrier when one runs, else raids — a robbed team raids back (their flag away holds their
   * capture too, the standoff that recovery then breaks).
   */
  function assignFlagRoles(asker: Entity | null = null): void {
    // a bot asking with no role dealt (one revived since the last deal: G4) is dealt one now, not up to a second later
    if (!flagsChanged() && placementTimeS < flagRolesAt + 1 && (!asker?.bot || flagRoles.has(asker.id))) return;
    flagRolesAt = placementTimeS;
    flagRoles.clear();
    for (const team of ['alpha', 'bravo'] as const) {
      const ownFlag = flagForTeam(team), enemyFlag = flagForTeam(otherTeam(team));
      if (!ownFlag || !enemyFlag) continue;
      // a raid's stage holds only while the enemy flag stands at its base (a fallen raider's went at its death: setLife)
      if (enemyFlag.status !== 'home') for (const e of teams[team]) raidStaged.delete(e.id);
      const squad = teams[team].filter((e) => e.bot && activeFriend(e, team) && !flagCarriedBy(e.id)).sort((a, b) => (a.id < b.id ? -1 : 1));
      const free = new Set(squad);
      // ranks run on across two deals of one role (the escorts' leading three, then the rearguard)
      const dealt = new Map<FlagRole, number>();
      const deal = (list: Entity[], role: FlagRole, count: number): void => {
        let rank = dealt.get(role) ?? 0;
        const end = rank + count;
        for (const e of list) { if (rank >= end) break; if (!free.has(e)) continue; flagRoles.set(e.id, { role, rank: rank++ }); free.delete(e); }
        dealt.set(role, rank);
      };
      const ownAway = ownFlag.status !== 'home';
      const carrying = !!enemyFlag.carrierId;
      if (ownAway) {
        const recoverers = flagRules.huntWhenHomeFlagTaken ? Infinity
          : Math.max(flagRules.recoverMin, Math.ceil(squad.length * flagRules.recoverShare));
        deal(byDistanceTo(squad, ownFlag.x, ownFlag.z), 'recover', recoverers);
      }
      if (carrying) deal(byDistanceTo(squad, enemyFlag.x, enemyFlag.z), 'escort', flagRules.escorts);
      if (!ownAway) {
        const guards = carrying ? flagRules.carrierGuards
          : squad.length >= flagRules.defendMinSquad ? Math.max(1, Math.round(squad.length * flagRules.defendShare)) : 0;
        deal(byDistanceTo(squad, ownFlag.baseX, ownFlag.baseZ), 'defend', guards);
      }
      if (carrying) deal(byDistanceTo(squad, enemyFlag.x, enemyFlag.z), 'escort', Infinity);
      else deal(byDistanceTo(squad, enemyFlag.x, enemyFlag.z), 'raid', Infinity);
    }
  }
  const flagBotTarget = (entity: Entity, team: ObjectiveTeam): BotDestination | null => {
    const ownFlag = flagForTeam(team);
    const enemyFlag = flagForTeam(otherTeam(team));
    if (!enemyFlag || !ownFlag) return null;
    // home is the own flag's base, where a capture is made (flagPitch)
    const home = flagHome[team];
    if (flagCarriedBy(entity.id)) return { x: home.x, z: home.z, mission: 'carrier' };
    assignFlagRoles(entity);
    const job = flagRoles.get(entity.id) ?? { role: 'raid' as FlagRole, rank: 0 };
    const dx = home.x - enemyFlag.x, dz = home.z - enemyFlag.z;
    const length = detMath.hypot(dx, dz) || 1, nx = dx / length, nz = dz / length;
    const side = job.rank % 2 === 0 ? 1 : -1;
    if (job.role === 'recover') {
      // a carried flag is cut off at the point its carrier reaches interceptLeadS ahead on the line to its home
      let x = ownFlag.x, z = ownFlag.z;
      const carrier = ownFlag.status === 'carried' && ownFlag.carrierId ? entityById.get(ownFlag.carrierId) : null;
      if (carrier) {
        const theirHome = flagHome[otherTeam(team)];
        const hx = theirHome.x - x, hz = theirHome.z - z, run = detMath.hypot(hx, hz) || 1;
        const lead = Math.min(run, Math.abs(carrier.state.speed) * flagRules.interceptLeadS);
        x += hx / run * lead; z += hz / run * lead;
      }
      return { x, z, mission: 'recover' };
    }
    if (job.role === 'escort') {
      // ahead of our carrier on its route home, either side, the third straight ahead: clearing the road, not trailing
      // it; any further escort is its rearguard, between the carrier and the pursuit, either side
      const lane = job.rank === 2 ? 0 : side;
      const ahead = job.rank >= 3 ? -flagRules.escortAheadM : flagRules.escortAheadM;
      return { x: enemyFlag.x + nx * ahead + nz * lane * flagRules.escortSideM,
        z: enemyFlag.z + nz * ahead - nx * lane * flagRules.escortSideM, mission: 'escort' };
    }
    if (job.role === 'defend') {
      // with our carrier running: the return area, clear of its road; otherwise in front of home
      const back = enemyFlag.carrierId ? 35 : 28, spread = enemyFlag.carrierId ? 18 + job.rank * 5 : 24;
      return { x: home.x - nx * back + nz * side * spread, z: home.z - nz * back - nx * side * spread, mission: 'defend' };
    }
    // the raid goes in as a group (raidStageM; round 3, the critic's M5): inside the stage a raider waits on the line
    // until raidMinGroup friends are within raidGroupM of it, or raidWaitS pass; the lift clears the stage (assignFlagRoles)
    const stage = flagRules.raidStageM ?? 0;
    if (stage > 0 && enemyFlag.status === 'home' && squaredDistance(entity, enemyFlag.x, enemyFlag.z) <= stage * stage) {
      let staged = raidStaged.get(entity.id);
      if (!staged) { staged = { atS: placementTimeS, go: false }; raidStaged.set(entity.id, staged); }
      if (!staged.go) {
        const groupSq = (flagRules.raidGroupM ?? 70) ** 2;
        let group = 0;
        for (const friend of teams[team]) {
          if (friend !== entity && activeFriend(friend, team) && squaredDistance(friend, entity.state.pos.x, entity.state.pos.z) <= groupSq) group++;
        }
        if (group >= (flagRules.raidMinGroup ?? 2) || placementTimeS - staged.atS >= (flagRules.raidWaitS ?? 12)) staged.go = true;
      }
      if (!staged.go) {
        const out = stage - (flagRules.raidHoldInM ?? 25), across = side * (10 + 8 * (job.rank >> 1));
        return { x: enemyFlag.x + nx * out + nz * across, z: enemyFlag.z + nz * out - nx * across, mission: 'raid' };
      }
    }
    // One runner touches the flag; the other attackers approach on separated
    // lanes until nearby. This opens crossfire without sacrificing the runner.
    const offset = job.rank > 0 && squaredDistance(entity, enemyFlag.x, enemyFlag.z) > 70 ** 2 ? side * 32 : 0;
    return { x: enemyFlag.x + nz * offset, z: enemyFlag.z - nx * offset, mission: 'raid' };
  };

  // Assignment is a once-per-second team task, not an O(team²) per-bot/per-tick
  // search. Stable ID ordering and distance costs keep both authorities equal.
  const zoneAssignments = new Map<string, ZoneState>();
  let zoneAssignmentAt = -Infinity;
  function assignZones(): void {
    if (placementTimeS < zoneAssignmentAt + 1) return;
    zoneAssignmentAt = placementTimeS;
    zoneAssignments.clear();
    for (const team of ['alpha', 'bravo'] as const) {
      const assigned = new Map<ZoneState, number>();
      for (const zone of zones) {
        const humans = teams[team].filter(e => !e.bot && activeFriend(e, team)
          && squaredDistance(e, zone.x, zone.z) < ZONE_RADIUS_M ** 2).length;
        assigned.set(zone, humans);
      }
      const squad = teams[team].filter(e => e.bot && activeFriend(e, team)).sort((a, b) => a.id < b.id ? -1 : 1);
      for (const bot of squad) {
        let best: ZoneState | null = null, bestCost = Infinity;
        for (const zone of zones) {
          const cost = Math.sqrt(squaredDistance(bot, zone.x, zone.z)) + (assigned.get(zone) ?? 0) * 150
            + (zone.owner === team && !zone.contested ? 300 : 0) - (zone.contested ? 120 : 0);
          if (cost < bestCost) { best = zone; bestCost = cost; }
        }
        if (best) { zoneAssignments.set(bot.id, best); assigned.set(best, (assigned.get(best) ?? 0) + 1); }
      }
    }
  }
  const zoneBotTarget = (entity: Entity, team: ObjectiveTeam): ObjectivePoint | null => {
    assignZones();
    const assigned = zoneAssignments.get(entity.id);
    if (assigned) return { x: assigned.x, z: assigned.z };
    let best: ZoneState | null = null, bestDistance = Infinity;
    for (const zone of zones) {
      if (zone.owner === team && !zone.contested) continue;
      const distance = squaredDistance(entity, zone.x, zone.z);
      if (distance < bestDistance) { bestDistance = distance; best = zone; }
    }
    return best ? { x: best.x, z: best.z } : null;
  };

  // Turbo Ball bots (gameplay-modes-228; the ruleset's ballBots): roles are dealt once a second per team in id order —
  // `strikers` on the ball's intercept point (the incumbents keep it strikerHoldS unless a teammate is swapM closer),
  // a keeper off the own goal, screens between the own goal and the ball, the rest on the wings — and at most
  // crowdCap of a team stand within crowdM of the ball. The ball is public.
  const ballRules = ruleset.ballBots ?? matchRulesetFor('turbo_ball').ballBots!;
  type BallRole = 'striker' | 'support' | 'keeper' | 'screen' | 'wing';
  const BALL_ROLES: readonly BallRole[] = ['striker', 'support', 'keeper', 'screen', 'wing'];
  const ballRoles = new Map<string, { role: BallRole; rank: number }>();
  const strikerUntil = new Map<string, number>();
  let ballRolesAt = -Infinity;
  const intercept = { x: 0, z: 0 };
  /**
   * Where the ball will be when this hull reaches it: P(t) = ball + v·τ(1 − e^(−t/τ)) (the drag law, τ = BALL_DRAG_TAU_S),
   * t the hull's ETA at its pace, iterated leadIterations times and clamped to leadMaxS; the world margin bounds it.
   */
  function ballInterceptFor(entity: Entity): { x: number; z: number } {
    const speed = Math.max(10, Math.abs(entity.state.speed));
    let t = Math.min(ballRules.leadMaxS, Math.sqrt(squaredDistance(entity, ball!.x, ball!.z)) / speed);
    for (let k = 0; k < ballRules.leadIterations; k++) {
      const coast = BALL_DRAG_TAU_S * (1 - detMath.exp(-t / BALL_DRAG_TAU_S));
      intercept.x = ball!.x + ball!.vx * coast;
      intercept.z = ball!.z + ball!.vz * coast;
      t = Math.min(ballRules.leadMaxS, Math.sqrt(squaredDistance(entity, intercept.x, intercept.z)) / speed);
    }
    const coast = BALL_DRAG_TAU_S * (1 - detMath.exp(-t / BALL_DRAG_TAU_S));
    intercept.x = Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M, ball!.x + ball!.vx * coast));
    intercept.z = Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M, ball!.z + ball!.vz * coast));
    return intercept;
  }
  function assignBallRoles(): void {
    if (!ball || placementTimeS < ballRolesAt + 1) return;
    ballRolesAt = placementTimeS;
    ballRoles.clear();
    for (const team of ['alpha', 'bravo'] as const) {
      const squad = teams[team].filter((e) => e.bot && activeFriend(e, team)).sort((a, b) => (a.id < b.id ? -1 : 1));
      if (!squad.length) continue;
      const own = goals.find((goal) => goal.team === team) ?? centers[team];
      const reach = (e: Entity): number => Math.sqrt(squaredDistance(e, ball!.x, ball!.z));
      const byReach = squad.slice().sort((a, b) => reach(a) - reach(b) || (a.id < b.id ? -1 : 1));
      const strikers: Entity[] = [];
      for (const e of squad) {
        const until = strikerUntil.get(e.id);
        if (until == null || placementTimeS >= until) continue;
        // an incumbent keeps the ball unless a free teammate is swapM closer
        const closer = byReach.find((o) => !strikerUntil.has(o.id) && reach(o) + ballRules.swapM < reach(e));
        if (!closer && strikers.length < ballRules.strikers) strikers.push(e);
      }
      for (const e of byReach) {
        if (strikers.length >= ballRules.strikers) break;
        if (!strikers.includes(e)) { strikers.push(e); strikerUntil.set(e.id, placementTimeS + ballRules.strikerHoldS); }
      }
      for (const e of squad) if (!strikers.includes(e)) strikerUntil.delete(e.id);
      strikers.sort((a, b) => reach(a) - reach(b) || (a.id < b.id ? -1 : 1));
      strikers.forEach((e, k) => ballRoles.set(e.id, { role: k === 0 ? 'striker' : 'support', rank: k }));
      const rest = squad.filter((e) => !strikers.includes(e));
      const byGoal = rest.slice().sort((a, b) => squaredDistance(a, own.x, own.z) - squaredDistance(b, own.x, own.z) || (a.id < b.id ? -1 : 1));
      const keepers = byGoal.slice(0, ballRules.keepers);
      keepers.forEach((e, k) => ballRoles.set(e.id, { role: 'keeper', rank: k }));
      const field = rest.filter((e) => !keepers.includes(e)).sort((a, b) => reach(a) - reach(b) || (a.id < b.id ? -1 : 1));
      field.forEach((e, k) => ballRoles.set(e.id, k < ballRules.screens ? { role: 'screen', rank: k } : { role: 'wing', rank: k - ballRules.screens }));
    }
  }
  /** The role deals for a checkpoint (275; ObjectiveCheckpoint.deals), each part absent when never dealt. */
  function captureDeals(): { deals?: NonNullable<ObjectiveCheckpoint['deals']> } {
    const deals: NonNullable<ObjectiveCheckpoint['deals']> = {};
    const at = (value: number): number | null => (Number.isFinite(value) ? value : null);
    if (flagRoles.size || Number.isFinite(flagRolesAt)) {
      deals.flag = { atS: at(flagRolesAt), roles: [...flagRoles].map(([key, job]): [string, string, number] => [key, job.role, job.rank]),
        seen: flagRolesSeen.map((seen): [FlagState['status'] | null, string | null] => [seen.status, seen.carrierId]) };
    }
    if (zoneAssignments.size || Number.isFinite(zoneAssignmentAt)) {
      deals.zone = { atS: at(zoneAssignmentAt), zones: [...zoneAssignments].map(([key, zone]): [string, string] => [key, zone.id]) };
    }
    if (ballRoles.size || strikerUntil.size || Number.isFinite(ballRolesAt)) {
      deals.ball = { atS: at(ballRolesAt), roles: [...ballRoles].map(([key, job]): [string, string, number] => [key, job.role, job.rank]),
        strikers: [...strikerUntil] };
    }
    return Object.keys(deals).length ? { deals } : {};
  }
  /** The role deals as the old host had them (275): its clocks, the roles and commits it dealt; an entry that is not one is
   *  skipped, so its bot is dealt afresh at the next deal. */
  function restoreDeals(saved: ObjectiveCheckpoint['deals']): void {
    const at = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : -Infinity);
    const rank = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
    if (saved?.flag) {
      flagRolesAt = at(saved.flag.atS);
      flagRoles.clear();
      for (const [key, role, n] of saved.flag.roles ?? []) if ((FLAG_ROLES as readonly string[]).includes(role) && rank(n)) flagRoles.set(key, { role: role as FlagRole, rank: n });
      flagRolesSeen.length = 0;
      for (const [status, carrierId] of saved.flag.seen ?? []) flagRolesSeen.push({ status, carrierId });
    }
    if (saved?.zone) {
      zoneAssignmentAt = at(saved.zone.atS);
      zoneAssignments.clear();
      for (const [key, zoneId] of saved.zone.zones ?? []) { const zone = zones.find((candidate) => candidate.id === zoneId); if (zone) zoneAssignments.set(key, zone); }
    }
    if (saved?.ball) {
      ballRolesAt = at(saved.ball.atS);
      ballRoles.clear();
      for (const [key, role, n] of saved.ball.roles ?? []) if ((BALL_ROLES as readonly string[]).includes(role) && rank(n)) ballRoles.set(key, { role: role as BallRole, rank: n });
      strikerUntil.clear();
      for (const [key, untilS] of saved.ball.strikers ?? []) if (typeof untilS === 'number' && Number.isFinite(untilS)) strikerUntil.set(key, untilS);
    }
  }
  const ballBotTarget = (entity: Entity, team: ObjectiveTeam): BotDestination | null => {
    if (!ball) return null;
    const goal = goals.find(goal => goal.team !== team);
    const own = goals.find(goal => goal.team === team) ?? centers[team];
    if (!goal) return null;
    assignBallRoles();
    const job = ballRoles.get(entity.id) ?? { role: 'wing' as BallRole, rank: 0 };
    const distance = Math.sqrt(squaredDistance(entity, ball.x, ball.z));
    const p = ballInterceptFor(entity);
    const gx = goal.x - p.x, gz = goal.z - p.z, glen = detMath.hypot(gx, gz) || 1;
    const nx = gx / glen, nz = gz / glen;
    // a shot at the ball (shootBall): in range, past point blank, the ball inside the cone of the line to the opponent
    // goal; every role may take it when the ruleset says so (round 2: the strikers alone moved the ball too rarely)
    const shot = ballRules.shootBall;
    let shootBall = false;
    if (shot && (shot.everyRole || job.role === 'striker') && distance <= shot.maxRangeM && distance > shot.minRangeM) {
      const dx = ball.x - entity.state.pos.x, dz = ball.z - entity.state.pos.z;
      const cos = (dx * (goal.x - ball.x) + dz * (goal.z - ball.z)) / (distance * (detMath.hypot(goal.x - ball.x, goal.z - ball.z) || 1));
      shootBall = cos >= detMath.cos(shot.coneDeg * Math.PI / 180);
    }
    const ballFirst = shootBall && !!shot?.overTanks;
    const striking = job.role === 'striker' || job.role === 'support';
    // the ball's copy only for a destination that carries it (round 3, the critic's E-R2-7: every role built one a call)
    const live = striking || shootBall ? { x: ball.x, y: ball.y, z: ball.z } : null;
    if (striking) {
      if (job.role === 'support') {
        const side = (job.rank + (team === 'alpha' ? 0 : 1)) % 2 ? 1 : -1;
        return { x: p.x - nx * ballRules.supportBackM + nz * side * ballRules.supportSideM,
          z: p.z - nz * ballRules.supportBackM - nx * side * ballRules.supportSideM, mission: 'striker', ball: live, shootBall, ballFirst };
      }
      const bx = entity.state.pos.x - p.x, bz = entity.state.pos.z - p.z;
      const along = bx * nx + bz * nz, lateral = bx * nz - bz * nx;
      // Go around from the wrong side, then line up centrally behind the ball. Keep pushing through contact: a
      // six-metre arrival stop cannot be used as the destination when the ball itself needs a physical ram.
      if (along > -ballRules.lineUpM || Math.abs(lateral) > ballRules.lineUpM) {
        const side = lateral >= 0 ? 1 : -1;
        const offset = along > -ballRules.lineUpM ? side * ballRules.goRoundM : 0;
        return { x: p.x - nx * ballRules.behindM + nz * offset, z: p.z - nz * ballRules.behindM - nx * offset, mission: 'striker', ball: live, shootBall, ballFirst };
      }
      return { x: p.x + nx * ballRules.throughM, z: p.z + nz * ballRules.throughM, mission: 'striker', ball: live, shootBall, ballFirst };
    }
    const ox = ball.x - own.x, oz = ball.z - own.z, olen = detMath.hypot(ox, oz) || 1;
    const ux = ox / olen, uz = oz / olen;
    let x: number, z: number, mission: BotMission = 'screen';
    if (job.role === 'keeper') {
      x = own.x + ux * Math.min(ballRules.keeperM, olen * 0.5); z = own.z + uz * Math.min(ballRules.keeperM, olen * 0.5);
      mission = 'keeper';
    } else {
      const weight = job.role === 'screen' ? (job.rank === 0 ? ballRules.screenNear : ballRules.screenFar) : 0.5;
      const side = job.rank % 2 ? 1 : -1;
      const wide = job.role === 'screen' ? ballRules.screenSideM : ballRules.wingM + ballRules.wingStepM * Math.floor(job.rank / 2);
      x = own.x + ox * weight + uz * side * wide; z = own.z + oz * weight - ux * side * wide;
    }
    // the crowd cap: only the strikers and the first screen close on the ball; the rest stand off it
    const crowded = !(job.role === 'screen' && job.rank === 0 && ballRules.crowdCap > ballRules.strikers);
    const bx = x - ball.x, bz = z - ball.z, bd = detMath.hypot(bx, bz);
    const standOff = ballRules.crowdM + ballRules.crowdMarginM;
    if (crowded && bd < standOff) {
      const fx = bd > 0.5 ? bx / bd : -ux, fz = bd > 0.5 ? bz / bd : -uz;
      x = ball.x + fx * standOff; z = ball.z + fz * standOff;
    }
    return shootBall ? { x, z, mission, ball: live, shootBall, ballFirst } : { x, z, mission };
  };

  // ------------------------------------------------------------ the honest hunt (gameplay-modes-228) ---
  // What each side has seen: refreshed from the builders' spotting hook every HUNT_RULES.intelRefreshS. The hunt routes and the
  // bots' honest search read only this; without a hook (headless fixtures) every living enemy counts as seen.
  let intelAt = -Infinity;
  const spottedBy = (target: Entity, side: ObjectiveTeam): boolean => (spotting ? spotting.isSpotted(target.id, side) : true);
  function refreshIntel(timeS: number): void {
    if (timeS < intelAt + HUNT_RULES.intelRefreshS) return;
    intelAt = timeS;
    for (const side of ['alpha', 'bravo'] as const) {
      for (const target of teams[otherTeam(side)]) {
        if (target.modeActive === false || target.combat.destroyed || !spottedBy(target, side)) continue;
        let seen = sightings[side].get(target.id);
        if (!seen) { seen = { id: target.id, x: 0, z: 0, atS: 0 }; sightings[side].set(target.id, seen); }
        seen.x = target.state.pos.x; seen.z = target.state.pos.z; seen.atS = timeS;
      }
    }
  }
  /**
   * What a side knows of its enemy, as a point (268, item 10; Main): its freshest sighting (freshestFor, ties nearest to
   * the point), else the enemy's public deployment centre. An arriving hostile faces it and leads on toward it; live
   * positions place the arrival's ring only to keep it off the humans, never to steer it.
   */
  function sideKnowledgeOf(side: ObjectiveTeam, x: number, z: number): { x: number; z: number } {
    return freshestFor(side, x, z) ?? centers[otherTeam(side)];
  }
  /** The side's freshest sighting within HUNT_RULES.lastSeenMaxS (ties: nearest to the point), or null. */
  function freshestFor(side: ObjectiveTeam, x: number, z: number): Sighting | null {
    let best: Sighting | null = null, bestD = Infinity;
    for (const seen of sightings[side].values()) {
      const target = entityById.get(seen.id);
      // a sighting of a hull since destroyed, or since converted to this side, is no lead
      if (!target || target.combat.destroyed || target.modeActive === false || teamOf(target) === side) continue;
      if (placementTimeS - seen.atS > HUNT_RULES.lastSeenMaxS) continue;
      const d = (seen.x - x) ** 2 + (seen.z - z) ** 2;
      if (!best || seen.atS > best.atS || (seen.atS === best.atS && d < bestD)) { best = seen; bestD = d; }
    }
    return best;
  }
  /**
   * Hunters are dealt their quarry once a second in id order: the nearest opponent the side spots, at the cost of
   * distance + crowdPenaltyM per hunter already on it beyond its fair share; else the side's freshest sighting; else a
   * seeded sweep round the last contact (or the opponents' deployment). Until laneUntilM from it each hunter takes a
   * lane: a lateral offset by rank, flankShare of them on arcs of ±flankDeg, so they arrive from several bearings.
   */
  const huntPlan = new Map<string, { x: number; z: number }>();
  const huntLoad = new Map<string, number>();
  let huntPlanAt = -Infinity;
  const lastContact = { x: 0, z: 0, set: false, atS: -Infinity };
  function planHunt(side: ObjectiveTeam, hunters: Entity[]): void {
    const quarry = teams[otherTeam(side)].filter((t) => t.modeActive !== false && !t.combat.destroyed && spottedBy(t, side));
    huntLoad.clear();
    const fair = quarry.length ? Math.ceil(hunters.length / quarry.length) : 0;
    // the Infected's pack hunt (infectionBots.packPullM): hunters gather on a quarry instead of spreading over them
    const packPullM = ruleset.infection ? ruleset.infectionBots?.packPullM ?? 0 : 0;
    hunters.forEach((hunter, rank) => {
      let plan = huntPlan.get(hunter.id);
      if (!plan) { plan = { x: 0, z: 0 }; huntPlan.set(hunter.id, plan); }
      let best: Entity | null = null, bestCost = Infinity;
      for (const t of quarry) {
        const load = huntLoad.get(t.id) ?? 0;
        const d = Math.sqrt(squaredDistance(hunter, t.state.pos.x, t.state.pos.z));
        const cost = packPullM > 0 ? d - packPullM * load
          : d + (d > HUNT_RULES.spreadBeyondM ? HUNT_RULES.crowdPenaltyM * Math.max(0, load + 1 - fair) : 0);
        if (cost < bestCost) { bestCost = cost; best = t; }
      }
      if (best) {
        huntLoad.set(best.id, (huntLoad.get(best.id) ?? 0) + 1);
        lastContact.x = best.state.pos.x; lastContact.z = best.state.pos.z; lastContact.set = true; lastContact.atS = placementTimeS;
      }
      stepHunterSearch(hunter, rank, side, plan, best);
      let tx = huntTarget.x, tz = huntTarget.z;
      const dx = hunter.state.pos.x - tx, dz = hunter.state.pos.z - tz, d = detMath.hypot(dx, dz) || 1;
      if (d > HUNT_RULES.laneUntilM) {
        const flank = (rank % 5 === 1 || rank % 5 === 3) && HUNT_RULES.flankShare > 0;
        const sign = rank % 2 === 0 ? 1 : -1;
        if (flank) {
          // an arc: aim at the point the line to the quarry makes when swung ±flankDeg, halfway out
          const a = detMath.atan2(dx, dz) + sign * HUNT_RULES.flankDeg * Math.PI / 180;
          tx += detMath.sin(a) * d * 0.5; tz += detMath.cos(a) * d * 0.5;
        } else {
          const lane = HUNT_RULES.laneMinM + (HUNT_RULES.laneMaxM - HUNT_RULES.laneMinM) * ((rank * 0.618034) % 1);
          tx += (dz / d) * lane * sign; tz += (-dx / d) * lane * sign;
        }
      }
      plan.x = Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M, tx));
      plan.z = Math.max(-WORLD_MARGIN_M, Math.min(WORLD_MARGIN_M, tz));
    });
  }
  /**
   * The search's one transition (round 8 Y2, s2-06): where `hunter` goes this plan (huntTarget) and the phase that sends
   * it there. A spotted quarry takes it. Else the search (268, item 10; Main): a hunter never stands on a spent lead. A
   * sighting it has reached with nobody in sight is spent for it, and it hunts on past it: its sweep starts out round the
   * spent point. A search point it reaches (within lead.arriveM) is spent too, and the next one is drawn at once, never
   * at the next sweep epoch. A hunter with no record yet (one that never revived through reviveAtSpawn, or one revived
   * after a migrated host's keyframe: migrationState.ts checkpointAfterRevives drops its dead life's) anchors where it is.
   */
  const huntTarget = { x: 0, z: 0 };
  function stepHunterSearch(hunter: Entity, rank: number, side: ObjectiveTeam, plan: { x: number; z: number }, quarry: Entity | null): void {
    if (quarry) {
      const record = huntSearch.get(hunter.id);
      if (record) record.phase = 'quarry';
      huntTarget.x = quarry.state.pos.x; huntTarget.z = quarry.state.pos.z;
      return;
    }
    let search = huntSearch.get(hunter.id);
    if (!search) {
      search = { phase: 'risen', x: hunter.state.pos.x, z: hunter.state.pos.z, atS: placementTimeS, lead: null, swept: false, spentAtS: null, step: 0 };
      huntSearch.set(hunter.id, search);
    }
    const arrive2 = HUNT_RULES.lead.arriveM ** 2;
    const seen = freshestFor(side, hunter.state.pos.x, hunter.state.pos.z);
    const unspent = (sighting: Sighting): boolean => search.spentAtS === null || sighting.atS > search.spentAtS;
    if (seen && unspent(seen) && squaredDistance(hunter, seen.x, seen.z) <= arrive2) {
      search.spentAtS = seen.atS;
      search.x = seen.x; search.z = seen.z; search.atS = placementTimeS; search.lead = null; search.swept = true;
      search.step = 0;
    }
    if (seen && unspent(seen)) {
      search.phase = 'sighting'; huntTarget.x = seen.x; huntTarget.z = seen.z; search.step = 0;
      return;
    }
    // the sweep: a seeded bearing per hunter, sweep epoch and search step round the last contact (the opponents'
    // deployment before any); a director arrival first drives on to its lead point (HUNT_RULES.lead) and then spirals
    // out round it; once the side's contact is sweepStaleS old any other hunter spirals out round where it rose instead
    // (localSweep: firstM, then stepM more each epoch, at most maxM) — its own position and orders, no one else's
    if (search.lead === null && squaredDistance(hunter, plan.x, plan.z) <= arrive2) search.step++;
    const epoch = Math.floor(placementTimeS / HUNT_RULES.sweepEpochS);
    // each search point it reaches turns the next a golden angle on round the ring, so successive points never bunch
    const angle = (Math.imul((rank + 1) * 2654435761, epoch + 7) >>> 0) / 4294967296 * Math.PI * 2 + search.step * GOLDEN_ANGLE;
    const stale = !lastContact.set || placementTimeS - lastContact.atS > HUNT_RULES.sweepStaleS;
    // the hunter's own lead outranks a side contact older than its arrival (or stale)
    const own = stale || search.atS > lastContact.atS;
    if (own && search.lead && squaredDistance(hunter, search.lead.x, search.lead.z) <= arrive2) {
      // there: the sweep spirals out round the lead point from now on
      search.x = search.lead.x; search.z = search.lead.z; search.atS = placementTimeS; search.lead = null; search.swept = true;
    }
    if (own && search.lead) {
      search.phase = 'lead'; huntTarget.x = search.lead.x; huntTarget.z = search.lead.z;
    } else if ((own && search.swept) || (stale && lastContact.set)) {
      const local = HUNT_RULES.localSweep;
      const ring = Math.min(local.maxM, local.firstM + local.stepM * Math.floor((placementTimeS - search.atS) / HUNT_RULES.sweepEpochS));
      search.phase = 'sweep'; huntTarget.x = search.x + detMath.sin(angle) * ring; huntTarget.z = search.z + detMath.cos(angle) * ring;
    } else {
      const around = lastContact.set ? lastContact : centers[otherTeam(side)];
      search.phase = 'ring';
      huntTarget.x = around.x + detMath.sin(angle) * HUNT_RULES.sweepRingM; huntTarget.z = around.z + detMath.cos(angle) * HUNT_RULES.sweepRingM;
    }
  }
  /** The hunt's checkpoint (round 8 Y2): JSON-safe, "never" as null. */
  function captureHunt(): HuntCheckpoint {
    return {
      searches: [...huntSearch].map(([id, search]) => [id, { ...search, lead: search.lead ? { ...search.lead } : null }]),
      plans: [...huntPlan].map(([id, plan]) => [id, { x: plan.x, z: plan.z }]),
      planAtS: Number.isFinite(huntPlanAt) ? huntPlanAt : null,
      lastContact: lastContact.set ? { x: lastContact.x, z: lastContact.z, atS: lastContact.atS } : null,
      sightings: { alpha: [...sightings.alpha.values()].map((seen) => ({ ...seen })), bravo: [...sightings.bravo.values()].map((seen) => ({ ...seen })) },
      intelAtS: Number.isFinite(intelAt) ? intelAt : null,
      arrivals,
    };
  }
  const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
  /** A checkpoint's search record, or null when it is not one (an unknown phase, a missing or non-finite number). */
  function decodeHuntSearch(value: unknown): HuntSearch | null {
    if (!value || typeof value !== 'object') return null;
    const record = value as Record<string, unknown>, lead = record.lead as Record<string, unknown> | null;
    if (!HUNT_SEARCH_PHASES.includes(record.phase as HuntSearchPhase) || !finite(record.x) || !finite(record.z) || !finite(record.atS)
      || typeof record.swept !== 'boolean' || !(record.spentAtS === null || finite(record.spentAtS))
      || !(Number.isInteger(record.step) && (record.step as number) >= 0)
      || !(lead === null || (!!lead && typeof lead === 'object' && finite(lead.x) && finite(lead.z)))) return null;
    return { phase: record.phase as HuntSearchPhase, x: record.x, z: record.z, atS: record.atS, lead: lead ? { x: lead.x as number, z: lead.z as number } : null,
      swept: record.swept, spentAtS: record.spentAtS as number | null, step: record.step as number };
  }
  /** The hunt as the old host had it: replaces what this controller's own opening made (its wave's anchors and leads). */
  function restoreHunt(saved: HuntCheckpoint): void {
    huntSearch.clear();
    for (const [id, record] of saved.searches) { const search = decodeHuntSearch(record); if (search) huntSearch.set(id, search); }
    huntPlan.clear();
    for (const [id, plan] of saved.plans) if (finite(plan?.x) && finite(plan?.z)) huntPlan.set(id, { x: plan.x, z: plan.z });
    huntPlanAt = saved.planAtS ?? -Infinity;
    lastContact.set = !!saved.lastContact;
    lastContact.x = saved.lastContact?.x ?? 0; lastContact.z = saved.lastContact?.z ?? 0; lastContact.atS = saved.lastContact?.atS ?? -Infinity;
    for (const side of ['alpha', 'bravo'] as const) {
      sightings[side].clear();
      for (const seen of saved.sightings[side]) sightings[side].set(seen.id, { id: seen.id, x: seen.x, z: seen.z, atS: seen.atS });
    }
    intelAt = saved.intelAtS ?? -Infinity;
    arrivals = saved.arrivals;
  }
  /**
   * The hunt's plans after arrivals the restore took up as made (275): the old host's risen hunters asked for their
   * destinations on their first step (hordeBotTarget), which re-planned every hunter once the plans' interval had run
   * (refreshHunts; a lull's plans are its last hunters', seconds old) or at once for a hunter with no plan, on the
   * arrival's clock. The new host made them on its first step, its cadence a window late. Taken up on the arrival's clock,
   * the plans and their cadence are the old host's; they are made from the hulls as the elected seat's newest frame has
   * them, a few ticks on from the old host's.
   */
  function replanForRisen(): void {
    if (teams.bravo.some((e) => e.bot && activeFriend(e, 'bravo') && !huntPlan.has(e.id))) huntPlanAt = -Infinity;
    refreshHunts();
  }
  const hunterScratch: Entity[] = [];
  function refreshHunts(): void {
    if (placementTimeS < huntPlanAt + HUNT_RULES.assignEveryS) return;
    huntPlanAt = placementTimeS;
    const side: ObjectiveTeam = 'bravo';
    hunterScratch.length = 0;
    for (const e of teams[side]) if (e.bot && activeFriend(e, side)) hunterScratch.push(e);
    hunterScratch.sort((a, b) => (a.id < b.id ? -1 : 1));
    planHunt(side, hunterScratch);
  }
  const hordeBotTarget = (entity: Entity, team: ObjectiveTeam): BotDestination | null => {
    if (team === 'bravo') {
      refreshHunts();
      let plan = huntPlan.get(entity.id);
      if (!plan) { huntPlanAt = -Infinity; refreshHunts(); plan = huntPlan.get(entity.id); } // a fresh arrival or convert
      return plan ? { x: plan.x, z: plan.z, mission: 'hunt' } : null;
    }
    return team === 'alpha' && entity.bot ? hordeAllyTarget(entity) : null;
  };
  /**
   * The Horde's allied bots stay within reach of the humans (allyLeashM of their centroid; beyond it they rejoin as
   * an escort) and hunt only the zombies their side spots within that reach — they no longer drift to the zombie base,
   * which put the next wave on top of the humans — and with none in reach they screen the humans (allyScreenM).
   */
  function hordeAllyTarget(entity: Entity): BotDestination | null {
    let cx = 0, cz = 0, n = 0;
    for (const e of teams.alpha) if (!e.bot && activeFriend(e, 'alpha')) { cx += e.state.pos.x; cz += e.state.pos.z; n++; }
    if (!n) for (const e of teams.alpha) if (activeFriend(e, 'alpha')) { cx += e.state.pos.x; cz += e.state.pos.z; n++; }
    if (!n) return null;
    cx /= n; cz /= n;
    const leash = hordeRules.allyLeashM;
    if (squaredDistance(entity, cx, cz) > leash * leash) return { x: cx, z: cz, mission: 'escort' };
    let best: Entity | null = null, bestD = Infinity;
    for (const t of teams.bravo) {
      if (t.modeActive === false || t.combat.destroyed || !spottedBy(t, 'alpha')) continue;
      if ((t.state.pos.x - cx) ** 2 + (t.state.pos.z - cz) ** 2 > leash * leash) continue;
      const d = squaredDistance(entity, t.state.pos.x, t.state.pos.z);
      if (d < bestD) { bestD = d; best = t; }
    }
    if (best) return { x: best.state.pos.x, z: best.state.pos.z };
    // the screen (allyScreenM; round 3): between the humans and the threat — the side's freshest sighting of a
    // zombie, else the zombies' deployment (public) — one slot each across it, in id order
    const screen = hordeRules.allyScreenM;
    if (!screen) return null;
    const threat = freshestFor('alpha', cx, cz) ?? centers.bravo;
    const tx = threat.x - cx, tz = threat.z - cz, tl = detMath.hypot(tx, tz) || 1, ux = tx / tl, uz = tz / tl;
    let rank = 0, count = 0;
    for (const e of teams.alpha) {
      if (!e.bot || !activeFriend(e, 'alpha')) continue;
      if (e.id < entity.id) rank++;
      count++;
    }
    const across = (rank - (count - 1) / 2) * (hordeRules.allyScreenSpreadM ?? 20);
    return { x: cx + ux * screen + uz * across, z: cz + uz * screen - ux * across, mission: 'escort' };
  }
  /** Infected survivors close ranks: one off their own living centroid by more than survivorRallyM heads back to it. */
  function survivorRallyTarget(entity: Entity): ObjectivePoint | null {
    const rally = ruleset.infectionBots?.survivorRallyM;
    if (!rally) return null;
    let cx = 0, cz = 0, n = 0;
    for (const e of teams.alpha) if (activeFriend(e, 'alpha')) { cx += e.state.pos.x; cz += e.state.pos.z; n++; }
    if (n < 2) return null;
    cx /= n; cz /= n;
    return squaredDistance(entity, cx, cz) > rally * rally ? { x: cx, z: cz } : null;
  }

  // bot philosophy r1 (owner 2026-09-17): enemies standing on the objective rank first for the bots
  const botObjective = (entity: Entity): { x: number; z: number; radiusM: number; mission?: BotMission } | null => {
    const point = botTarget(entity);
    if (!point) return null;
    const radiusM = point.mission === 'recover' || point.mission === 'evade' ? 3 : objective === 'zone_control' || id === 'frontline_assault' ? ZONE_RADIUS_M
      : id === 'capture_the_flag' ? 20 : id === 'turbo_ball' ? 15 : point.mission === 'hunt' ? 12 : 25;
    return { ...point, radiusM };
  };
  const botTarget = (entity: Entity): BotDestination | null => {
    if (entity.modeActive === false || entity.combat.destroyed) return null;
    const team = teamOf(entity);
    if (escort) return supplyTarget(entity)??escort.target(entity);
    // Air Support: a bot inside a strike's footprint drives out of it first (sim/airSupport.ts evadeTarget)
    const evade = air?.evadeTarget(entity, placementTimeS);
    if (evade) return { x: evade.x, z: evade.z, mission: 'evade' };
    if (id === 'capture_the_flag') return flagBotTarget(entity, team);
    if (objective === 'zone_control') {
      const point = zoneBotTarget(entity, team);
      return point ? { ...point, mission: 'capture' } : null;
    }
    if (id === 'turbo_ball') return ballBotTarget(entity, team);
    if (id === 'endless_horde') return hordeBotTarget(entity, team);
    // the infected hunt (the honest hunt, a labelled mission) when the ruleset says so; the survivors close ranks
    if (ruleset.infection?.hunt && team === 'bravo') return hordeBotTarget(entity, team);
    if (ruleset.infection && team === 'alpha' && entity.bot) return survivorRallyTarget(entity);
    if (id === 'frontline_assault') {
      if (team === 'alpha' && entity.bot) {
        if (regroup) return { x: regroup.x, z: regroup.z, mission: 'assault' };
        planAttack(entity);
        const plan = attackPlan.get(entity.id);
        if (plan) return { x: plan.x, z: plan.z, mission: 'assault' };
      }
      if (team === 'bravo' && counter && counterIds.has(entity.id)) return { x: counter.x, z: counter.z, mission: 'counter' };
      const point = assaultBotTarget();
      if (point && team === 'bravo' && entity.bot) holdSlot(entity, point);
      return point ? { ...point, mission: 'assault' } : null;
    }
    return null;
  };

  const sightingOut = { x: 0, z: 0 }, deploymentOut = { x: 0, z: 0 };
  // Air Support: the reach a bot looks for enemy aircraft in (its roof gun's counter-air reach and a margin)
  const AIR_THREAT_SCAN_M = 600, airThreatPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, bank: 0 };
  // and the reach a gun with no ground target takes an aircraft at (a tank gun's practical anti-aircraft range)
  const AIR_SHOT_RANGE_M = 900, airShotPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, bank: 0 }, airShotOut = { x: 0, y: 0, z: 0 };
  /** A migrated host takes the wave modes up where the old one left them (the counters, the line, who rests). */
  function restoreWaves(saved: WaveCheckpoint, ringRisen: readonly (readonly [string, number])[] = []): void {
    wave = saved.wave;
    const inactive = new Set(saved.inactive);
    // through the life's one writer (audit M4): a resting hull is benched, combat.destroyed with it as on the old host
    // (this wrote modeActive alone, and spotting, which reads combat.destroyed, saw the parked hull as a live one)
    for (const entity of entities) {
      const rest = inactive.has(entity.id);
      if (entity.modeLife === 'rescued' || rest === (entity.modeActive === false)) continue;
      setLife(entity, rest ? 'benched' : entity.combat.destroyed ? 'down' : 'alive', true);
    }
    restedAt.clear(); for (const [key, at] of saved.restedAt) restedAt.set(key, at);
    lastWaveIds = new Set(saved.lastWaveIds);
    // each living hostile at its life's pace (fix-up r1): the wave its life began in where the checkpoint names one
    // (a Frontline defender alive through an advance), else this wave; restoreCheckpoint stamped every hull at the base
    paceWave.clear();
    const paces = new Map(saved.paces ?? []);
    for (const entity of teams.bravo) {
      if (entity.modeLife !== 'alive') continue;
      const paced = paces.get(entity.id);
      stampLifePace(entity, Number.isInteger(paced) && paced! >= 1 ? paced! : wave);
    }
    if (saved.horde) {
      hordeQueued = saved.horde.queued; hordeSpecial = saved.horde.special; runnerWave = hordeSpecial === 'runner';
      hordeHealthScale = saved.horde.healthScale; nextWaveAtS = saved.horde.nextWaveAtS; nextTrickleAtS = saved.horde.nextTrickleAtS;
      spawnSector = saved.horde.spawnSector; arrivalStalledAtS = saved.horde.stalledAtS; strandedPending = saved.horde.stranded ?? 0;
      strandRecycles.clear(); for (const [id, n] of saved.horde.benched ?? []) strandRecycles.set(id, n);
      strandStrikeQueue.length = 0; strandStrikeQueue.push(...(saved.horde.strikes ?? []));
      // the stranded tracker and a resume hold's due arrivals as the old host had them (275)
      const strand = saved.horde.strand;
      strandCheckAtS = finite(strand?.atS) ? strand!.atS! : -Infinity;
      strandTrack.restore(strand?.track ?? []);
      hordeArrivalDue.clear();
      for (const [key, x, z, yaw, seed] of saved.horde.due ?? []) if ([x, z, yaw].every(finite) && Number.isInteger(seed)) hordeArrivalDue.set(key, [x, z, yaw, seed]);
      pickups.length = 0; pickups.push(...saved.horde.pickups.map((p) => ({ ...p }))); pickupSequence = saved.horde.sequence;
      takeHordeArrivals(saved.horde.trickled ?? [], ringRisen);
      takeHordeMove(saved.horde);
    }
    if (saved.line) {
      lineIndex = saved.line.index; holdUntilS = saved.line.holdUntilS;
      regroup = saved.line.regroup ? { ...saved.line.regroup } : null;
      // a launch the old host made after the keyframe (fix-up r2): its squad is picked on the first step, unannounced
      const savedCounter = saved.line.counter;
      counter = savedCounter ? { x: savedCounter.x, z: savedCounter.z, atS: savedCounter.atS, untilS: savedCounter.untilS, ids: [...savedCounter.ids],
        line: savedCounter.line, ...(savedCounter.launched === true && !savedCounter.ids.length ? { made: true } : {}) } : null;
      counterIds.clear(); if (counter) for (const key of counter.ids) counterIds.add(key);
      freshDefenders = [...saved.line.fresh];
      nextReinforceAtS = saved.line.nextReinforceAtS ?? Infinity;
      allyDownAt.clear(); for (const [key, at] of saved.line.allyDownAt) allyDownAt.set(key, at);
      // the defenders' hold ranks and a resume hold's due arrivals as the old host had them (275)
      holdRanksAt = finite(saved.line.hold?.atS) ? saved.line.hold!.atS! : -Infinity;
      holdRanks.clear();
      for (const [key, rank, of] of saved.line.hold?.ranks ?? []) if (Number.isInteger(rank) && Number.isInteger(of)) holdRanks.set(key, { rank, of });
      lineArrivalDue.clear();
      for (const [key, slot, count, drawn] of saved.line.due ?? []) {
        if (Number.isInteger(slot) && Number.isInteger(count) && (drawn === null || (Array.isArray(drawn) && finite(drawn[0]) && finite(drawn[1])))) {
          lineArrivalDue.set(key, [slot, count, drawn ? [drawn[0], drawn[1]] : null]);
        }
      }
      takeZones(saved.line.zones);
      // the attack's plan as the old host had it (round 8 Y2 fix-up r3): who stands at the stage since when, who pushes
      attackPlanAt = finite(saved.line.attackAtS) ? saved.line.attackAtS : -Infinity;
      attackPlan.clear();
      for (const [key, plan] of saved.line.attack ?? []) {
        if (!finite(plan?.x) || !finite(plan?.z)) continue;
        attackPlan.set(key, { x: plan.x, z: plan.z, stagedAtS: finite(plan.stagedAtS) ? plan.stagedAtS : Infinity, pushing: plan.pushing === true });
      }
      takeReinforced(saved.line.reinforced ?? []);
      takeLineAdvance(saved.line.begun);
    }
  }
  /**
   * The Horde's arrivals the old host made in the window that this controller has not, their hulls already standing (a
   * migrated host's rows): the trickle's (`trickled`, fix-up r1) out of the queue with the trickle's clock run from the
   * last, and with them, in told order, a refused arrival due again that the old host's retry stood up (`ringRisen`, 275:
   * its point's draws and its hunter's lead), each on its own clock (its search, the stall rule and the hunter's search
   * read it). At a keyframe's restore (restoreWaves) and after a replay of the window (takeView, 276: a seat's kill in the
   * window let the old host's trickle bring one on that the play's full field held back; before, the new host's queue
   * held it twice and its trickle clock stood due).
   */
  function takeHordeArrivals(trickled: readonly (readonly [string, number])[], ringRisen: readonly (readonly [string, number])[]): void {
    const arrivals = [...trickled.map(([key, atS]) => [key, atS, true] as const),
      ...ringRisen.map(([key, atS]) => [key, atS, false] as const)].sort((a, b) => a[1] - b[1]);
    for (const [key, atS, made] of arrivals) {
      const risen = entityById.get(key);
      if (!risen || risen.modeLife !== 'alive' || !finite(atS) || (!made && !hordeEnemies.includes(risen))) continue;
      const clock = placementTimeS;
      placementTimeS = atS;
      if (made) trickleHorde(atS, 0, risen);
      else { takeArrival(risen, hostileArrival(risen, false)); arrivalStalledAtS = null; }
      replanForRisen();
      placementTimeS = clock;
    }
  }
  /** Frontline's reinforce trickle arrivals the old host made in the window, before any advance there (fix-up r2): taken
   *  up as made, in their order (the trickle's clock from the last, each one's rear slot draw); restoreWaves and takeView. */
  function takeReinforced(reinforced: readonly (readonly [string, number])[]): void {
    const zone = liveLine();
    for (const [key, atS] of reinforced) {
      const risen = entityById.get(key);
      if (zone && risen && risen.modeLife === 'alive' && finite(atS)) stepReinforceTrickle(zone, atS, risen);
    }
  }
  /** An Infected arrival the old host stood up in the window (275): its ring's draws and its hunter's lead, on its clock;
   *  restoreCheckpoint and takeView. */
  function takeInfectedArrivals(ringRisen: readonly (readonly [string, number])[]): void {
    if (!infectionArrival) return;
    for (const [key, atS] of ringRisen) {
      const risen = entityById.get(key);
      if (!risen || risen.modeLife !== 'alive' || teamOf(risen) !== 'bravo' || !finite(atS)) continue;
      const clock = placementTimeS;
      placementTimeS = atS;
      takeArrival(risen, infectedArrival(risen));
      placementTimeS = clock;
    }
  }
  /** A zone meter as a checkpoint or a frame has it, onto the live zone of its id (none of another id is touched). */
  function takeZones(list: readonly { id: string; control: number; owner: ObjectiveTeam | null; contested: boolean }[]): void {
    for (const entry of list) {
      const zone = zones.find((candidate) => candidate.id === entry.id);
      if (zone) { zone.control = entry.control; zone.owner = entry.owner; zone.contested = entry.contested; }
    }
  }
  /**
   * The Horde director's move the old host made that this controller has not (horde.cleared, horde.begunWave: the seat's
   * newest frame shows it; migrationState.ts checkpointAtNewestFrame), taken up as made: at a keyframe's restore
   * (restoreWaves, gaps 274), and after a migrated host's replay of the window where the play did not make it (takeView,
   * 276: a death the play never saw cleared the wave on the old host; the new host cleared it again on its first step, a
   * second repair of every survivor, a second cache and mode_wave_cleared).
   */
  function takeHordeMove(saved: NonNullable<WaveCheckpoint['horde']>): void {
    // a clear the old host made (fix-up r2): taken up as made at its moment, the frame's mode time less the lull it showed
    // gone (the clear's own step shows none gone), so the next step clears nothing
    const cleared = saved.cleared;
    if (Array.isArray(cleared) && finite(cleared[0]) && finite(cleared[1]) && nextWaveAtS === null) {
      clearHordeWave(cleared[1] > 0 ? cleared[0] + cleared[1] - hordeRules.intermissionS : cleared[0], true);
    }
    if (state.horde) {
      state.horde.wave = wave; state.horde.total = hordeWaveTotal(hordeRules, wave, hordeHumans);
      state.horde.healChance = cacheHealChance(ruleset, wave);
    }
    publishHorde();
    // a wave the old host began (G2): taken up as begun, on the clock it began on (the lull's end), from the streams and
    // the rested set this controller holds, so the draw is the old host's
    const begunWave = saved.begunWave;
    if (Number.isInteger(begunWave) && begunWave! > wave) {
      const clock = placementTimeS;
      // on the step the old host began it on (275): the first of its steps from this clock at or past the lull's end,
      // summed a step's dt at a time as its battle clock was (it was the lull's end itself, a step early: the trickle's
      // and the stall's clocks then fell a tick off)
      // (a step is the authorities' fixed SIM_DT, 1 / STRIKE_TICK_HZ: airSupport.ts holds the rate for the mode)
      const due = saved.nextWaveAtS ?? clock;
      let at = clock;
      for (let k = 0; at < due && k < STRIKE_TICK_HZ * 600; k++) at += 1 / STRIKE_TICK_HZ;
      placementTimeS = at;
      wave = begunWave!;
      startHordeWave(true);
      placementTimeS = clock;
    }
  }
  /**
   * A Frontline advance the old host made that this controller has not (line.begun: the seat's newest frame shows the line
   * past this one's; checkpointAtNewestFrame), taken up as begun on the advance's clock, its reinforcement drawn as the
   * old host drew it (the defenders told risen at it are none of the draw's living): at a keyframe's restore (restoreWaves,
   * gaps 274 fix-up r1) and after a replay of the window that did not make it (takeView, 276).
   */
  function takeLineAdvance(begun: NonNullable<WaveCheckpoint['line']>['begun']): void {
    if (begun && Number.isInteger(begun.index) && finite(begun.atS)) {
      const risen = new Set(Array.isArray(begun.risen) ? begun.risen : []);
      while (lineIndex < Math.min(begun.index, zones.length - 1)) advanceLine(zones[lineIndex]!, begun.atS, risen);
    }
    if (state.line) state.line.index = lineIndex;
    if (state.horde) { state.horde.wave = wave; state.horde.total = lineCount(); }
  }

  return {
    id,
    definition,
    ruleset,
    state,
    usesElimination: ruleset.elimination === true,
    airSupport: air,
    recordDestruction(victimId, killerId, supportKill = false) {
      if (result || !ruleset.scoresKills || !killerId || killerId === victimId || scoredDeaths.has(victimId)) return;
      const victim=entities.find(entity=>entity.id===victimId);
      const killer=entities.find(entity=>entity.id===killerId);
      if (!victim?.combat.destroyed || !killer || victim.modeActive===false || teamOf(victim)===teamOf(killer)) return;
      scoredDeaths.add(victimId);
      air?.recordKill(victimId, killerId, supportKill);
      const team=teamOf(killer);
      const points = objective === 'zone_control' ? ZONE_DESTRUCTION_POINTS : 1;
      score[team] += points;
      emit('mode_destruction_scored', { team, points, score: score[team] });
      if (ruleset.gunGame) {
        const kills = (weaponKills.get(killerId) ?? 0) + 1;
        weaponKills.set(killerId, kills);
        const stage = Math.floor(kills / ruleset.gunGame.killsPerWeapon);
        if (stage >= GUN_GAME_WEAPONS.length) finish(team, 'weapon_ladder_complete');
        else if (kills % ruleset.gunGame.killsPerWeapon === 0) {
          setWeaponStage(killer, stage);
          emit('mode_weapon_advanced', { id: killerId, stage, name: GUN_GAME_WEAPONS[stage]!.name });
        }
      }
      // the kill races: Drone and Sword Tanks (sword-tanks-281) end at the kill target, one verdict (kill_limit; Drone's
      // drone_score_limit until 281); the ending replays the kill that decided it (battleEnding.ts)
      if ((id === 'drone' || id === 'sword_tanks') && score[team] >= scoreTarget) finish(team, 'kill_limit');
    },
    step(dt, timeS, botsHeld = false) {
      if (result) { settleAfterVerdict(dt, timeS); return result; }
      placementTimeS = timeS;
      refreshIntel(timeS);
      handleDeathsAndRespawns(timeS);
      stepStrandedHulls(timeS);
      stepSupport(timeS);
      air?.step(timeS, botsHeld);
      // (death-flow-275 R10) a null clock is no clock: the escort's time runs out only where the ruleset keeps one
      if(escort){const outcome=escort.step(timeS,ruleset.timeLimitS??Infinity);if(outcome)return finish(outcome.result,outcome.reason);}
      if (boss && state.boss) {
        state.boss.hp = boss.combat.hp;
        if (boss.combat.destroyed) return finish(otherTeam(teamOf(boss)), 'juggernaut_destroyed');
        if (ruleset.timeLimitS != null && timeS >= ruleset.timeLimitS) return finish(teamOf(boss), 'juggernaut_survived');
      }
      if (state.infection) {
        state.infection.survivors = teams.alpha.length;
        state.infection.infected = teams.bravo.length;
        score.alpha = teams.alpha.length; score.bravo = teams.bravo.length;
        if (!teams.alpha.length) return finish('bravo', 'outbreak_complete');
        if (ruleset.timeLimitS != null && timeS >= ruleset.timeLimitS) return finish('alpha', 'survivors_extracted');
      }
      if (id === 'capture_the_flag') return stepFlags(timeS);
      if (id === 'mars') stepMarsCaches(timeS);
      if (objective === 'zone_control') return stepZones(dt);
      if (id === 'turbo_ball') return stepBall(dt, timeS);
      if (id === 'endless_horde') return stepHorde(timeS);
      if (id === 'frontline_assault') return stepAssault(dt, timeS);
      return null;
    },
    matchEnded(winner, reason) {
      if (!result) result = { result: winner, reason };
    },
    requestSupply,
    tryHitBall(shell) {
      // the verdict latch, as recordDestruction, step and reviveAll read it (round 3 A1): in the ending hold a round
      // still in flight flies through the ball (tanks drive through it too); it launches nothing and announces no hit
      if (result || !ball || shell.dead || pointSegmentDistanceSq(ball, shell.prevPos, shell.pos)
          > (BALL_RADIUS_M + 0.35) ** 2) return false;
      const magnitude = detMath.hypot(shell.vel.x, shell.vel.y, shell.vel.z) || 1;
      ball.vx = shell.vel.x / magnitude * 34;
      ball.vy = Math.max(5, shell.vel.y / magnitude * 20 + 7);
      ball.vz = shell.vel.z / magnitude * 34;
      ball.lastTouchId = shell.shooterId || null;
      ballActiveAtS = placementTimeS;
      shell.dead = true;
      emit('mode_ball_hit', { by: shell.shooterId || null, kind: 'shot', x: ball.x, y: ball.y, z: ball.z });
      return true;
    },
    botTarget,
    botObjective,
    reviveAll() {
      if (result) return;
      for (const entity of entities) reviveAtSpawn(entity, 1);
    },
    // the honest search reads these every tick it searches: one scratch point each, read at once by the caller (E8)
    freshestSighting(entity) {
      const seen = freshestFor(teamOf(entity), entity.state.pos.x, entity.state.pos.z);
      if (!seen) return null;
      sightingOut.x = seen.x; sightingOut.z = seen.z;
      return sightingOut;
    },
    airThreatM(entity) {
      if (!air) return Infinity;
      const pos = entity.state.pos;
      const strike = air.aircraftWithin(teamOf(entity), pos.x, pos.y, pos.z, AIR_THREAT_SCAN_M, placementTimeS);
      if (!strike) return Infinity;
      air.aircraftPoseOf(strike, placementTimeS, airThreatPose);
      return detMath.hypot(airThreatPose.x - pos.x, airThreatPose.y - pos.y, airThreatPose.z - pos.z);
    },
    airShot(entity, roundMps, maxPitchRad) {
      if (!air) return null;
      const pos = entity.state.pos;
      const strike = air.aircraftWithin(teamOf(entity), pos.x, pos.y, pos.z, AIR_SHOT_RANGE_M, placementTimeS);
      if (!strike) return null;
      let leadS = 0;
      for (let i = 0; i < 2; i++) {
        air.aircraftPoseOf(strike, placementTimeS + leadS, airShotPose);
        leadS = detMath.hypot(airShotPose.x - pos.x, airShotPose.y - pos.y, airShotPose.z - pos.z) / Math.max(1, roundMps);
      }
      const rise = airShotPose.y - pos.y - 2.5, run = detMath.hypot(airShotPose.x - pos.x, airShotPose.z - pos.z);
      if (detMath.atan2(rise, Math.max(1, run)) > maxPitchRad - 0.02) return null;
      airShotOut.x = airShotPose.x; airShotOut.y = airShotPose.y; airShotOut.z = airShotPose.z;
      return airShotOut;
    },
    enemyDeployment(entity) {
      const at = centers[otherTeam(teamOf(entity))];
      deploymentOut.x = at.x; deploymentOut.z = at.z;
      return deploymentOut;
    },
    lineGuardFallbacks() {
      return lineGuardFallbackLog;
    },
    revealReason(entityId) {
      if (!ruleset.flagPitch?.carrierRevealed) return null;
      const flag = flagCarriedBy(entityId);
      return flag && flag.status === 'carried' ? 'flag_carrier' : null;
    },
    captureCheckpoint(elapsedS) {
      // the wave rules the ruleset names (its horde, its assault), never a mode-id literal (round 3, the critic's E-R2-7)
      const paces: [string, number][] = [];
      for (const entity of teams.bravo) {
        const paced = paceWave.get(entity.id);
        if (entity.modeLife === 'alive' && paced !== undefined && paced !== wave) paces.push([entity.id, paced]);
      }
      const waves: WaveCheckpoint | null = ruleset.horde || ruleset.assault ? {
        wave, inactive: entities.filter((entity) => entity.modeActive === false).map((entity) => entity.id),
        restedAt: [...restedAt], lastWaveIds: [...lastWaveIds], ...(paces.length ? { paces } : {}),
        ...(ruleset.horde ? { horde: { queued: hordeQueued, special: hordeSpecial, healthScale: hordeHealthScale,
          nextWaveAtS, nextTrickleAtS, spawnSector, stalledAtS: arrivalStalledAtS, stranded: strandedPending,
          ...(strandRecycles.size ? { benched: [...strandRecycles] } : {}), ...(strandStrikeQueue.length ? { strikes: [...strandStrikeQueue] } : {}), pickups: pickups.map((p) => ({ ...p })),
          sequence: pickupSequence,
          ...(strandTrack.size || Number.isFinite(strandCheckAtS) ? { strand: { atS: Number.isFinite(strandCheckAtS) ? strandCheckAtS : null,
            track: strandTrack.capture() } } : {}),
          ...(hordeArrivalDue.size ? { due: [...hordeArrivalDue].map(([key, due]): [string, number, number, number, number] => [key, ...due]) } : {}) } } : {}),
        ...(ruleset.assault ? { line: { index: lineIndex, holdUntilS, regroup: regroup ? { ...regroup } : null,
          counter: counter ? { x: counter.x, z: counter.z, atS: counter.atS, untilS: counter.untilS, ids: [...counter.ids], line: counter.line,
            ...(counter.made ? { launched: true } : {}) } : null, fresh: [...freshDefenders],
          nextReinforceAtS: Number.isFinite(nextReinforceAtS) ? nextReinforceAtS : null, allyDownAt: [...allyDownAt],
          zones: zones.map((zone) => ({ id: zone.id, control: zone.control, owner: zone.owner, contested: zone.contested })),
          ...(attackPlan.size ? { attack: [...attackPlan].map(([key, plan]): [string, AttackStage] => [key,
            { x: plan.x, z: plan.z, stagedAtS: Number.isFinite(plan.stagedAtS) ? plan.stagedAtS : null, pushing: plan.pushing }]) } : {}),
          ...(Number.isFinite(attackPlanAt) ? { attackAtS: attackPlanAt } : {}),
          ...(holdRanks.size || Number.isFinite(holdRanksAt) ? { hold: { atS: Number.isFinite(holdRanksAt) ? holdRanksAt : null,
            ranks: [...holdRanks].map(([key, slot]): [string, number, number] => [key, slot.rank, slot.of]) } } : {}),
          ...(lineArrivalDue.size ? { due: [...lineArrivalDue].map(([key, [slot, count, drawn]]): [string, number, number, [number, number] | null] =>
            [key, slot, count, drawn ? [drawn[0], drawn[1]] : null]) } : {}) } } : {}),
      } : null;
      return { elapsedS, score: { ...score }, weaponKills: [...weaponKills], teams: entities.map(entity => [entity.id, teamOf(entity)]),
        respawns: [...respawnAt].map(([key, value]) => [key, { ...value }]),
        destroyed: entities.map((entity) => [entity.id, entity.modeLife === 'down' || entity.modeLife === 'benched']),
        lives: entities.map((entity) => [entity.id, entity.modeLife ?? 'alive']), scored: [...scoredDeaths], ...(escort?{escortRescued:escort.capture(),support:{ammoAt,healAt,sequence:pickupSequence,pickups:pickups.map(p=>({...p}))}}:{}),
        ...(waves ? { waves } : {}), ...(infectionArrival ? { ringSector: spawnSector } : {}),
        ...(flags.length || ball || (zones.length && !ruleset.assault) ? { objectives: {
          flags: flags.map((flag) => ({ team: flag.team, x: flag.x, y: flag.y, z: flag.z, status: flag.status, carrierId: flag.carrierId, returnAtS: flag.returnAtS })),
          zones: ruleset.assault ? [] : zones.map((zone) => ({ id: zone.id, control: zone.control, owner: zone.owner, contested: zone.contested })),
          ball: ball ? { ...ball } : null, ballActiveAtS, lastBallTouchS: Number.isFinite(lastBallTouchS) ? lastBallTouchS : null,
          ...(raidStaged.size ? { raids: [...raidStaged].map(([key, staged]): [string, RaidStage] => [key, { atS: staged.atS, go: staged.go }]) } : {}),
          ...(ruleset.mars ? { caches: { nextAtS: nextMarsCacheAtS, sequence: pickupSequence, pickups: pickups.map((p) => ({ ...p })) } } : {}),
          ...captureDeals(),
        } } : {}),
        ...(huntSearch.size || huntPlan.size ? { hunt: captureHunt() } : {}), ...(air ? { air: air.capture() } : {}),
        ...(strandLaw && (hullStrand.size || Number.isFinite(hullStrandAtS)) ? { strand: {
          atS: Number.isFinite(hullStrandAtS) ? hullStrandAtS : null, track: hullStrand.capture(),
          ...(hullStrandAt.size ? { at: [...hullStrandAt].map(([id, [x, z]]): [string, number, number] => [id, x, z]) } : {}) } } : {}),
        rng: [rng.state, spawnRng.state] };
    },
    restoreCheckpoint(checkpoint) {
      // the mode clock the checkpoint was taken on (round 8 Y2 fix-up r2): a restored host's first route push asks for
      // destinations before its first step sets the clock. On clock 0 a hunter with no plan (one that arrived after the
      // keyframe) re-planned every hunter, its search and the plans' clock dated 0, and a stage that push opened read
      // as waited out. The stages it reads are carried (fix-up r3: the CTF raid's, Frontline's attack plan), so on the
      // mode's clock a raider or attacker goes in when the old host would have sent it (huntSearchMigration [6])
      if (Number.isFinite(checkpoint.elapsedS)) placementTimeS = checkpoint.elapsedS;
      // the seeded streams where the old host left them (G1), before anything below draws from them
      if (Array.isArray(checkpoint.rng) && Number.isInteger(checkpoint.rng[0]) && Number.isInteger(checkpoint.rng[1])) {
        rng.state = checkpoint.rng[0]; spawnRng.state = checkpoint.rng[1];
      }
      score.alpha = checkpoint.score.alpha; score.bravo = checkpoint.score.bravo;
      weaponKills.clear(); for (const [key, value] of checkpoint.weaponKills) weaponKills.set(key, value);
      teams.alpha.length = teams.bravo.length = 0;
      const restoredTeams = new Map(checkpoint.teams);
      for (const entity of entities) {
        const team = restoredTeams.get(entity.id) ?? teamOf(entity);
        if (ruleset.infection && team !== teamOf(entity)) spawns.set(entity.id, { ...centers[team] });
        entity.team = team; teams[team].push(entity); stampPhysics(entity);
        if (ruleset.gunGame) setWeaponStage(entity, Math.min(GUN_GAME_WEAPONS.length - 1, Math.floor((weaponKills.get(entity.id) ?? 0) / ruleset.gunGame.killsPerWeapon)));
      }
      respawnAt.clear(); for (const [key, value] of checkpoint.respawns) respawnAt.set(key, { ...value });
      // every tank's life, as the old host had it (a checkpoint from before the lives: down where it was dead; the waves'
      // inactive list and the escort's rescued list bench and extract the rest below)
      const lives = new Map(checkpoint.lives ?? []), wasDead = new Map(checkpoint.destroyed);
      for (const entity of entities) setLife(entity, lives.get(entity.id) ?? (wasDead.get(entity.id) ? 'down' : 'alive'), true);
      scoredDeaths.clear(); for (const key of checkpoint.scored) scoredDeaths.add(key);
      escort?.restore(checkpoint.escortRescued??[]);
      if(checkpoint.support){ammoAt=checkpoint.support.ammoAt;healAt=checkpoint.support.healAt;pickupSequence=checkpoint.support.sequence;pickups.length=0;pickups.push(...checkpoint.support.pickups.map(p=>({...p})));}
      // the hunt before the waves (275): an arrival the waves' restore takes up as made reads the side's sightings for its
      // lead and starts its hunter's search over (takeArrival); restored after them, the hunt put the keyframe's searches
      // and lead seed back over what the replay took
      if (checkpoint.hunt) restoreHunt(checkpoint.hunt);
      // the stranded hulls' tracks as the old host had them (sword-tanks-281)
      if (strandLaw) {
        hullStrandAtS = finite(checkpoint.strand?.atS) ? checkpoint.strand!.atS! : -Infinity;
        hullStrand.restore(checkpoint.strand?.track ?? []);
        hullStrandAt.clear();
        for (const [id, x, z] of checkpoint.strand?.at ?? []) if (finite(x) && finite(z)) hullStrandAt.set(id, [x, z]);
      }
      if (checkpoint.waves) restoreWaves(checkpoint.waves, checkpoint.ringRisen ?? []);
      if (infectionArrival && Number.isInteger(checkpoint.ringSector)) spawnSector = checkpoint.ringSector!;
      takeInfectedArrivals(checkpoint.ringRisen ?? []);
      if (air && checkpoint.air) air.restore(checkpoint.air);
      if (checkpoint.objectives) {
        const saved = checkpoint.objectives;
        for (const entry of saved.flags) {
          const flag = flagForTeam(entry.team);
          if (!flag) continue;
          flag.x = entry.x; flag.y = entry.y; flag.z = entry.z; flag.status = entry.status; flag.carrierId = entry.carrierId; flag.returnAtS = entry.returnAtS;
          // the carrier keeps its slower pace (stampPhysics above reset every hull to the base speed)
          const carrier = entry.status === 'carried' && entry.carrierId ? entityById.get(entry.carrierId) : null;
          if (carrier) stampPhysics(carrier, baseSpeed * (ruleset.flagPitch?.carrierSpeedScale ?? FLAG_CARRIER_SPEED_SCALE));
        }
        takeZones(saved.zones);
        if (ball && saved.ball) Object.assign(ball, saved.ball);
        ballActiveAtS = saved.ballActiveAtS;
        lastBallTouchS = saved.lastBallTouchS ?? -Infinity;
        // each raider's stage as the old host had it (round 8 Y2 fix-up r3): when it reached it, whether it went in
        raidStaged.clear();
        for (const [key, staged] of saved.raids ?? []) if (finite(staged?.atS)) raidStaged.set(key, { atS: staged.atS, go: staged.go === true });
        if (ruleset.mars && saved.caches) {
          nextMarsCacheAtS = saved.caches.nextAtS; pickupSequence = saved.caches.sequence;
          pickups.length = 0; pickups.push(...saved.caches.pickups.map((p) => ({ ...p })));
        }
        restoreDeals(saved.deals);
      }
    },
    takeView(checkpoint, revived = []) {
      // the lives the rows changed, first, as the death watch takes them, on the play's last step (the frame's): a hull a
      // row stood up begins its life, one a row put down goes down (its respawn due, an Infected survivor converted; the
      // announcement goes to no seat, which heard the old host's). The moves below read them: a begun wave or advance
      // keeps a hull on the field that a row stood up (before, the first step took them, after the moves). A benched hull
      // a row stood up (the old host drew it onto the field: an advance's reinforcement, a wave's arrival) begins its life
      // too: a benched hull's combat stands destroyed on every host (setLife), so a live one is a row's revive (before, a
      // begun advance took it for one still to rise, and stood it up again on the first step)
      for (const entity of entities) {
        if (entity.modeLife === 'benched' && !entity.combat.destroyed) { adoptLiveCombat(entity); continue; }
        if (entity.modeActive === false && !respawnAt.has(entity.id)) continue;
        observeEntityDeath(entity, placementTimeS);
      }
      score.alpha = checkpoint.score.alpha; score.bravo = checkpoint.score.bravo;
      // the factions (Infected), both ways, each life as the rows left it: a survivor the view shows infected whose death
      // no row showed (a victim risen again in the window, or one whose death the frame alone shows) joins the infected;
      // one the play alone infected that a row stood up (its held hull took a round the seat's dodged) is a survivor. One
      // no row stood up stays the play's (the infected never rise as survivors)
      if (ruleset.infection) {
        const shown = new Map(checkpoint.teams);
        for (const entity of entities) {
          const side = shown.get(entity.id);
          if (side === 'bravo' && teamOf(entity) === 'alpha') setFaction(entity, side);
          else if (side === 'alpha' && teamOf(entity) === 'bravo' && entity.modeLife === 'alive') setFaction(entity, side);
        }
      }
      // the caches as the view lists them, both ways: one the view no longer lists was taken (its hull's row carries the
      // repair or rounds); one it lists that the play took was the play's alone (a seat's hull on its held command drove
      // onto it; the row set the hull back)
      for (const cache of [...checkpoint.support?.pickups ?? [], ...checkpoint.waves?.horde?.pickups ?? [], ...checkpoint.objectives?.caches?.pickups ?? []]) {
        const live = pickups.find((pickup) => pickup.id === cache.id);
        if (live) live.active = cache.active;
      }
      const saved = checkpoint.objectives;
      if (saved) {
        const carrierPace = baseSpeed * (ruleset.flagPitch?.carrierSpeedScale ?? FLAG_CARRIER_SPEED_SCALE);
        for (const entry of saved.flags) {
          const flag = flagForTeam(entry.team);
          if (!flag) continue;
          const before = flag.status === 'carried' && flag.carrierId ? entityById.get(flag.carrierId) ?? null : null;
          flag.x = entry.x; flag.y = entry.y; flag.z = entry.z; flag.status = entry.status; flag.carrierId = entry.carrierId; flag.returnAtS = entry.returnAtS;
          const carrier = entry.status === 'carried' && entry.carrierId ? entityById.get(entry.carrierId) ?? null : null;
          if (before && before !== carrier) stampPhysics(before);
          if (carrier && carrier !== before) stampPhysics(carrier, carrierPace);
        }
        takeZones(saved.zones);
        if (ball && saved.ball) Object.assign(ball, saved.ball);
        ballActiveAtS = saved.ballActiveAtS; lastBallTouchS = saved.lastBallTouchS ?? -Infinity; // (migrationState.ts ballClocksAtFrame)
      }
      // the director's moves the view shows that the play did not make, as a keyframe's restore takes them (made: nothing
      // repaired, revived or announced again), and the line's zones (Frontline keeps them with its line). First the
      // arrivals the old host made that the play did not (a seat's kill let its trickle or ring bring one on: the rows
      // stood it up, the death watch above took its life), then the waves' moves, as restoreWaves orders them
      const waves = checkpoint.waves;
      // a hull the old host revived in the window that a seat's kill put down again before the frame (its row shows the
      // wreck), in the modes whose arrivals are taken: it begins the life the old host gave it, lives it through the
      // arrivals and the moves below (a trickle's or ring's arrival taken, a begun wave or advance keeping it), and the
      // death watch takes its death after them. Round 4 skipped it as not alive (its arrival stood in the queue twice);
      // round 5 scanned the arrivals' lists alone, and a begun wave or advance stood its own arrival up again
      const fellAgain: Entity[] = [];
      if (ruleset.horde || ruleset.assault || infectionArrival) {
        for (const key of revived) {
          const entity = entityById.get(key);
          if (entity && (entity.modeLife === 'down' || entity.modeLife === 'benched') && entity.combat.destroyed) { adoptLiveCombat(entity); fellAgain.push(entity); }
        }
      }
      if (waves?.horde && ruleset.horde) takeHordeArrivals(waves.horde.trickled ?? [], checkpoint.ringRisen ?? []);
      if (waves?.line && ruleset.assault) {
        takeZones(waves.line.zones);
        takeReinforced(waves.line.reinforced ?? []);
      }
      takeInfectedArrivals(checkpoint.ringRisen ?? []);
      if (waves?.horde && ruleset.horde) takeHordeMove(waves.horde);
      if (waves?.line?.begun && ruleset.assault) takeLineAdvance(waves.line.begun);
      for (const entity of fellAgain) observeEntityDeath(entity, placementTimeS);
      // the field as the seats are shown it, every life and move above counted (a taken advance's arrivals, a second
      // death: round 6 found Frontline's count stale until the first step)
      if (ruleset.horde) publishHorde();
      else if (ruleset.assault && state.horde) state.horde.alive = livingHordeEnemyCount();
    },
    huntSearchOf(entity) {
      const search = huntSearch.get(entity.id);
      return search ? { ...search, lead: search.lead ? { ...search.lead } : null } : null;
    },
    serialize,
    respawnFor: (id: string) => respawnFor(entityById.get(id)),
  };
}
