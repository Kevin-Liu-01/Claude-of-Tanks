/**
 * ai.ts — Shared allied/enemy tank AI controller (pure logic, node-runnable).
 *
 * Implements ARCHITECTURE.md §3.6: waypoint navigation on the terrain heightfield,
 * line-of-sight target acquisition, hull-down / cover seeking, shell-travel-time
 * aim lead with gravity compensation, dispersion-gated firing, weak-spot probing,
 * flanking on repeated non-penetrations, and three difficulty tiers.
 *
 * Bot philosophy r1 (owner 2026-09-17, docs/history/research/bot-philosophy-20260917.md):
 * bots are soldiers with a mission, not turrets. Targets rank mission objective
 * → closest → weakest; a bot fires only at a SPOTTED enemy and answers a hit
 * from an unseen gun with cover or a jink and a hull turn, never a blind shot;
 * a hit on its own hull picks a reaction (cover, reverse to cover with the bow
 * on the shooter, re-angle a flanked hull, jink while reloading in the open).
 *
 * The controller drives its tank exclusively through the shared TankInput
 * (`entity.input`) — the exact same interface the player uses. It reads enemy
 * state read-only and never touches the scene graph.
 *
 * Imports are restricted to three.js math classes and the pure-logic sim modules,
 * per §1.3. All randomness flows through the injected `rng`; all time arrives as
 * `dt` / `timeS` parameters.
 */

import { Euler, Quaternion, Vector3 } from 'three';
import { quaternionFromEuler } from '../sim/detRotation.ts';
import type { BotMission } from '../sim/matchModes.ts';
import { BOT_TURBO, createBotAbilityPlanner, type BotAbilityContext } from './botAbilities.ts';
import { BOT_SWORD, swordAim, swordBotKey, swordDrive, swordFight } from './botSword.ts';
import type { SwordMoveState } from '../sim/swordMoves.ts';
import type { SwordRules } from '../sim/swordRules.ts';

import { tankAirborne } from '../sim/hullFlight.ts';
import { computeDispersionRadM, IMPACT_SOURCE_COLLIDER } from '../sim/movement.ts';
import { createBotTerrainSafety } from '../sim/botTerrainSafety.ts';
import { BALL_SHOT, CLASSIC_BOT_DOCTRINE, JOCKEY_DRIVE, RUSH_DRIVE, SORTIE_DRIVE, STRIKER_JUMP, type BotDoctrine, type AirSpinRules, type RulesetPhysics, type TurboRules } from '../sim/matchRuleset.ts';
import type { NavigationBridgeDeck } from '../sim/bridgeDeckNavigation.ts';
import { createNavigationLiquidSafety } from '../sim/navigationLiquidSafety.ts';
import { solveBallisticGunLay } from '../sim/ballistics.ts';
import { botNominalGunLaneClear } from '../sim/botGunLane.ts';
import { tankPoseFromState, queryAimArmor } from '../sim/armor.ts';
import {
  blastRadiusM,
  estimatePenRatio,
  isHeClass,
  mainWeaponModuleState,
  selectedWeaponModuleState,
  ramDamage,
} from '../sim/damage.ts';
import { driveGroundTypeAt, terrainTravelCostFactor } from '../sim/terrainMobility.ts';
import { PLAYER_ACTION_BITS } from '../sim/playerActions.ts';
import { DEFAULT_CONSUMABLE_LOADOUT, consumableActive, type ConsumableId, type ConsumableState } from '../sim/consumableRules.ts';
import { totalAmmunition, totalAmmunitionCapacity } from '../sim/ammunition.ts';
import {
  CLEARANCE_SKIP_BRIDGE,
  CLEARANCE_SKIP_CRUSHABLE,
  HULL_STANDABLE_HEIGHT_M,
  HULL_STEP_UP_M,
  bandRoofTopAt,
  collisionClearanceContainsPoint,
  collisionPartTopAt,
  collisionRecordHasDrawnTop,
  hullYieldingRecord,
  pointInsideCollisionRecord,
  rayCollisionClearanceEntry2,
  type CollisionRecord,
  type CollisionShape,
  type ObstacleQuery,
} from '../world/collision.ts';
import { PLAYABLE_HALF_EXTENT_M } from '../world/battlefieldBounds.ts';
import { NAV_HULL_HALF_WIDTH_M } from '../sim/botRoutePlanner.ts';
import { tankContactRect } from '../sim/tankContactShape.ts';
import type { ArmorModel } from '../sim/armor.ts';
import type { DamageShellSpec, CombatState, HitEvent } from '../sim/damage.ts';
import type {
  MovementGunSpec,
  MovementInput,
  MovementSpec,
  TankState,
} from '../sim/movement.ts';

import * as detMath from '../sim/detMath.ts';
export type AiDifficulty = 'easy' | 'normal' | 'hard';
type AiRole = 'scout' | 'sniper' | 'brawler' | 'flanker';
type AiMode = 'patrol' | 'engage' | 'seekCover' | 'flank';
/** Who wrote a controller's waypoints (audit M7; see claimWaypoints). */
type RouteOwner = 'none' | 'patrol' | 'route' | 'destination' | 'sector' | 'search' | 'level';
/** Sword Tanks' presses, the bits a player's clicks set (sword-combos-283). */
const SWORD_PRESS_BITS = Object.freeze({ light: PLAYER_ACTION_BITS.SWORD_LIGHT, heavy: PLAYER_ACTION_BITS.SWORD_HEAVY });
const ROUTE_OWNERS: readonly unknown[] = ['none', 'patrol', 'route', 'destination', 'sector', 'search', 'level'];
/**
 * A bot's way as a migrated host's brain takes it up (gaps 274, G3; migrationState.ts captureEntityExtras and
 * applyResumeState): the waypoints and their cursor with whose they are (a mission's destination, an integration's own
 * list, the patrol loop, a search, sector or level leg; 276: those three were planned afresh, and with no mission to send
 * them on a match's bots parted by a hundred metres; a brain holding none holds none on the new host), where the
 * hull stood when they were read, the mission's destination and how long before its route was planned, and the progress
 * watchdog on the leg it drives (its goal, best distance and the seconds without progress). JSON-safe: a distance never
 * measured is null. A fresh brain planned afresh from the hull and re-planned 4 s of watchdog later than the old one
 * (huntSearchMigration's CTF raider took another way in and lifted the flag 1.9 s apart).
 */
export interface BotDrive {
  way: [x: number, z: number][];
  at: number;
  owner: RouteOwner;
  loop: boolean;
  planned: boolean;
  from: [x: number, y: number, z: number, yaw: number];
  mission: [x: number, z: number, ageS: number] | null;
  end: boolean;
  nav: [goalX: number, goalZ: number, bestD: number | null, stuckS: number];
  /** The brain's seeded streams' positions (the controller's, the planner's; null: not a readable stream). */
  streams: [controller: number | null, plan: number | null];
}
/**
 * The brain's own state a migration keyframe carries beside its way (275; migrationState.ts captureEntityExtras and
 * applyResumeState): every field it decides on from one tick to the next (its target and mode, the ally-traffic
 * negotiation, its detours, windows, timers' phases, aim errors, stuck and progress state, search, press, ram and
 * jockey state and their counts), each only where it differs from the brain's construction, which both hosts build
 * alike from the same seed. The way, the world's lists, a tick's own scratch, the news queue, a Watch park and a
 * commander's order are not in it (ai.brainRecord.selftest's census names each createAI field one way or the other).
 * Clocks on the brain's clock, the battle's (275: the authority's battleS, which a migrated host's goes on from the old
 * host's), so they are taken as they are. Before, a migrated brain began at its construction's: Frontline attackers
 * that had settled who passes whom (the ally deadlock and escape, a committed passing path, a detour's side) negotiated
 * it again and parted 112 m from the old host's in 14 s. JSON-safe: a non-finite number travels as its name.
 */
export interface BotBrain {
  /** The layout (BRAIN_LAYOUT): a record of another build's lists is refused whole. */
  v: number;
  /** The numbers that differ from the construction's: index, value pairs, flat. */
  n?: (number | string)[];
  /** The flags that differ from the construction's (each flipped), by index. */
  f?: number[];
  /** The names that differ (its mode, the ids and kinds it holds): index, value pairs, flat. */
  s?: (number | string | null)[];
  /** The hulls it holds (its target, the suspect, the gun under whose fire it is, the hull it rams), by id: index, id pairs. */
  h?: (number | string)[];
  /** The combat route it drives (flat x, z), when it has one. */
  r?: number[];
  /** The friendly-fire risk it last met: the ally, its kind and the clearance. */
  k?: [allyId: string, kind: string, clearanceM: number];
  /** Its ability planner's clocks (game/botAbilities.ts), when they differ from the construction's. */
  a?: (number | string)[];
}
/** The brain record's layout (BotBrain.v): ai.brainRecord.selftest pins the lists' text to it; bump it with them. */
export const BRAIN_LAYOUT = 1;
const encodeNumber = (value: number): number | string => (Number.isFinite(value) ? value : String(value));
const decodeNumber = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value
  : value === 'Infinity' ? Infinity : value === '-Infinity' ? -Infinity : value === 'NaN' ? NaN : null);
const AI_MODES: readonly string[] = ['patrol', 'engage', 'seekCover', 'flank'];
const SCOOT_KINDS: readonly string[] = ['scoot', 'probe', 'arc', 'lane', 'gun', 'escape'];
const REACTIONS: readonly string[] = ['cover', 'backoff', 'angle', 'jink'];
/** Hit reaction (bot philosophy r1): what a struck hull does for the next few seconds. */
type Reaction = 'cover' | 'backoff' | 'angle' | 'jink';
type RandomSource = () => number;

interface Position2 {
  x: number;
  z: number;
}

interface AllyAvoidanceRisk {
  ally: AiEntity | null;
  friends: AiEntity[];
  along: number;
  cross: number;
  distance: number;
  longSafe: number;
  headingDot: number;
  predictedCross: number;
  /** The ally stands in this hull's lane (not only on a predicted crossing). */
  inLane: boolean;
  ownRadius: number;
  ownHalfWidth: number;
  speed: number;
  stoppingDistance: number;
  motionSign: number;
}

interface AiInput extends MovementInput {
  throttle: number;
  steer: number;
  brake: boolean;
  fire: boolean;
  aimPoint: Vector3;
  shellSlot: number;
  actionBits: number;
  /** Sword Tanks: the stance asked for (0..2; sim/swordBlades.ts reads it before the shell slot, which the rack clamps). */
  stanceSlot?: number;
}

interface AiGunSpec extends MovementGunSpec {
  shells: DamageShellSpec[];
}

type AiSpec = Omit<MovementSpec, 'gun' | 'armor' | 'dims'> & {
  id: string;
  gun: AiGunSpec;
  armor?: ArmorModel & NonNullable<MovementSpec['armor']>;
  dims: MovementSpec['dims'] & { lengthM?: number };
};

type AiDebugValue = string | number | boolean | null;

interface AiControllerDebugInfo {
  [key: string]: AiDebugValue;
  mode: string;
  targetId: string | null;
}

interface FriendlyFireRisk {
  allyId: string;
  kind: 'corridor' | 'blast';
  clearanceM: number;
}

interface AiController {
  /**
   * One tick of the brain on its clock, `timeS` (the match's: the authority's battle clock, which a migrated host's
   * goes on from the old host's; 275). `hullTimeS`, when it differs, is the clock the hull's own timers count on (its
   * consumables' cooldowns and running items, its smoke kit's): a migrated authority restarts that one at 0.
   */
  update(dt: number, timeS: number, hullTimeS?: number): void;
  setWaypoints(points: Array<[number, number]>, options?: { loop?: boolean; planned?: boolean }): void;
  notifyShellResult(hitEvent: Pick<HitEvent, 'targetId' | 'kind'> & Partial<Pick<HitEvent, 'shellName'>>): void;
  notifyUnderFire(shooter: AiEntity, info?: HitReactionInfo): void;
  notifyEnemyFired(shooter: AiEntity): void;
  notifyFriendlyBlocked(risk: FriendlyFireRisk): void;
  /** Take (or clear) a commander's standing order; see AiOrder. */
  setOrder(order: AiOrder | null): void;
  /**
   * Apply the news queued since this controller's last update (the four callbacks above, setOrder) in its declared
   * order. The drivers call it for every hull through applyPendingBotNews at their two flush points; update() applies
   * whatever is still queued (audit M7).
   */
  applyPendingNews(): void;
  hasClearShot(targetId: string): boolean;
  readonly terrainBlocked: boolean;
  readonly targetId: string | null;
  /** The tier the controller was built with (the solo battle and the authority may step it down per ruleset). */
  readonly difficulty: AiDifficulty;
  /**
   * Something else drives the hull from `timeS` (the match clock) until resume(): Watch mode's taken seat (round 2, U18).
   */
  park(timeS?: number): void;
  /**
   * Take the hull back after a stretch in which something else drove it (Watch mode's taken seat) or after a revive:
   * what the controller measures between its own ticks restarts from the hull as it stands now (audit M7), after a
   * park the clocks of its own record (its last round, its last penetration) move on by the park's length, its own route
   * legs (a search leg, a level route) end with no verdict unless the hull still lies on its way (the route on from
   * where it was parked, on its level; a taken hull coasts), and its view of its target (stillness, silence) starts again unless the
   * park could hide nothing from it. `timeS` is the match clock at the hand-back; `firstShellId` the battle's next shell
   * id then (an earlier round's result is not this bot's).
   */
  resume(timeS?: number, firstShellId?: number): void;
  /** The bot's way for a migration keyframe (BotDrive; gaps 274, G3). */
  captureDrive(): BotDrive;
  /**
   * A migrated host's brain takes up the old host's way (BotDrive), right after resume(): `sinceS` is the sim time the
   * hull's restored row is newer than the capture (0: the keyframe's own). The list is taken only while the hull still
   * lies on it from where it stood at the capture (the Watch hand-back's test), else the brain keeps its own and plans
   * afresh, as after a revive; the leg's progress watchdog is taken either way. `life` false: the hull no longer lives
   * the life the record describes (it rose since the capture), so the brain takes its seeded streams alone (takeStreams).
   */
  takeDrive(drive: BotDrive, sinceS?: number, life?: boolean): void;
  /** The brain's seeded streams' positions (BotDrive.streams): what a migration keyframe carries of a bot that is down
   *  when it is sealed (gaps 274 fix-up r2), whose way is no life it will drive again. */
  captureStreams(): BotDrive['streams'];
  /** The brain draws on from the old host's positions of its streams (BotDrive.streams), the one writer of them on a
   *  migrated host (takeDrive takes a living bot's through it); a record that is not one changes nothing. */
  takeStreams(streams: BotDrive['streams']): void;
  /** The brain's own state for a migration keyframe (BotBrain; 275), or null where it is the construction's. */
  captureBrain(): BotBrain | null;
  /**
   * A migrated host's brain takes up the old host's (BotBrain; 275), after resume() and takeDrive: `sinceS` is the sim time
   * the hull's restored row is newer than the capture, and what the brain measured from the hull (where it stood, its
   * hp, its gun's and its target's reload) stays resume()'s then. `hullOf` finds a hull it holds by id. A record of
   * another layout, or one that is not one, changes nothing.
   */
  takeBrain(brain: BotBrain, sinceS: number, hullOf: (id: string) => AiEntity | null | undefined): void;
  debugInfo(): AiControllerDebugInfo;
  state: string;
}

interface AiEntity {
  id: string;
  team: string;
  isPlayer?: boolean;
  modeActive?: boolean;
  modeJumpMps?: number | null;
  modeGravityScale?: number;
  modePhysics?: RulesetPhysics | null;
  /** Turbo and the air spin (turbo-spin-275), stamped by the mode (matchModes.ts stampPhysics); the bot presses them
   *  through its action bits like a player (bot-turbo-276). */
  modeTurbo?: TurboRules | null;
  modeAirSpin?: AirSpinRules | null;
  turboReadyS?: number;
  /** Sword Tanks' blade (sword-tanks-281), stamped by the mode: the bot closes and presses moves (game/botSword.ts;
   *  sword-combos-283), reading its blade's move state and its target's. */
  modeSword?: SwordRules | null;
  blade?: { moves: SwordMoveState } | null;
  spec: AiSpec;
  state: TankState;
  combat?: CombatState;
  consumableReadyAt?: number[];
  /** The consumable in each slot (sim/consumableRules.ts); absent is the default trio. */
  consumableItems?: readonly string[];
  /** This life's consumable state: a timed item already running or a slot out of charges is not pressed again. */
  consumables?: ConsumableState;
  specialAction?: { kind: string; active: boolean } | null;
  input: AiInput;
}

type ControllerOwnedEntity = AiEntity & {
  ai?: AiController | null;
  aiCtl?: AiController | null;
};

/** The mode's live objective for this bot's team (zone centre, flag, ball, sector). */
interface AiObjective {
  mission?: BotMission;
  x: number;
  z: number;
  radiusM: number;
  /** Turbo Ball: the ball itself (the striker's jump and its shot at the ball read it; the ball is public). */
  ball?: { x: number; y: number; z: number } | null;
  /** Turbo Ball: the bot may fire at the ball now (in range, in the cone toward the opponent goal)… */
  shootBall?: boolean;
  /** …and that shot comes before a tank target farther than the ball. */
  ballFirst?: boolean;
}

/** What the integration knows about a hit that reached this bot's team. */
interface HitReactionInfo {
  /** The struck hull is this bot's own (a teammate's hit only carries intel). */
  selfHit?: boolean;
  /** The shell did damage (a bounce still counts as being shot at). */
  damaging?: boolean;
  kind?: string;
}

interface AiSupportContext {
  safeToReloadMagazine?: boolean;
  wantsSuspensionAim?: boolean;
  /** A visible target in the line of fire. */
  engaged?: boolean;
  /** Falling back, seeking cover or ordered to retreat. */
  retreating?: boolean;
  /** The hull is standing still. */
  stationary?: boolean;
}

/** Postures a commander can order (game/jevCommander.ts; docs/JEV-COMMANDER.md). */
export type AiOrderPosture = 'hold' | 'push' | 'flank_left' | 'flank_right' | 'retreat' | 'capture' | 'support';

/**
 * A commander's standing order: what this controller does until `untilS`, after
 * which the classic brain resumes on its own (the fallback when the commander
 * is slow, fails or runs out of budget). With no order set the controller is
 * byte-identical to the classic brain — every use below is gated on it.
 */
export interface AiOrder {
  /** The posture, or null for a target-only order (no band, cover or driving change). */
  posture: AiOrderPosture | null;
  /** Enemy to engage (entity id); null keeps the classic pick. */
  targetId: string | null;
  /** Fire discipline: 'press' fires whenever the lay is ready, 'hold' saves rounds; null keeps the classic gate. */
  fire: 'press' | 'hold' | null;
  /** The commander's threat read, 0 (safe) to 3 (about to die): raises cover discipline when high. */
  threat: number;
  /** The point a capture or support posture drives to (world metres). */
  point: { x: number; z: number } | null;
  /** Sim second the order expires. */
  untilS: number;
}

/** Air Support: the bore within ~1.5 degrees of where its round meets an aircraft fires (a jet's sphere at 300 m). */
const AIR_SHOT_COS = detMath.cos(0.026);
const CRITICAL_REPAIR_MODULES = new Set([
  'trackL', 'trackR', 'engine', 'gun', 'turretRing', 'gunMount',
  'ammoRack', 'autoloader', 'feedSystem', 'missileRack',
]);

function supportActionReady(entity: AiEntity, slot: number, timeS: number): boolean {
  const readyAt = entity.consumableReadyAt;
  return !Array.isArray(readyAt) || (Number(readyAt[slot]) || 0) <= timeS;
}

function needsModuleRepair(combat: CombatState): boolean {
  let damagedModules = 0;
  const modules = combat.modules;
  for (const name in modules) {
    if (!Object.prototype.hasOwnProperty.call(modules, name)) continue;
    const module = modules[name as keyof typeof modules];
    if (!module || module.state === 'ok') continue;
    damagedModules++;
    if (module.state === 'red' && CRITICAL_REPAIR_MODULES.has(name)) return true;
  }
  return damagedModules >= 2;
}

/** The order a bot weighs its consumables in: a fire, then repairs, then the crew, then everything else. */
const SUPPORT_PASSES = Object.freeze([0, 1, 2, 3] as const);
function consumablePass(item: string): number {
  if (item === 'extinguisher' || item === 'fire_suppression') return 0;
  if (item === 'repair' || item === 'repair_large' || item === 'track_links') return 1;
  if (item === 'first_aid') return 2;
  return 3;
}

function hullShare(combat: CombatState): number {
  return combat.maxHp > 0 ? combat.hp / combat.maxHp : 1;
}

/** Whether a bot wants a slot's item now (the item's trigger; sim/consumableRules.ts says what each one does). */
function wantsConsumable(entity: AiEntity, item: string, combat: CombatState, context: AiSupportContext): boolean {
  switch (item) {
    case 'extinguisher': return !!combat.fire?.burning;
    case 'fire_suppression': return !!combat.fire?.burning || (!!context.engaged && hullShare(combat) < 0.5);
    case 'repair': case 'repair_large': return needsModuleRepair(combat);
    case 'track_links': return combat.modules.trackL?.state === 'red' || combat.modules.trackR?.state === 'red';
    case 'first_aid': return hasInjuredCrew(combat);
    case 'rations': case 'aps_charge': return !!context.engaged;
    case 'ir_jammer': return !!context.engaged && hullShare(combat) < 0.75;
    case 'foliage': return !!context.engaged && !!context.stationary;
    case 'governor_override': return !!context.retreating && Math.abs(entity.state.speed) > 2;
    case 'ammo_restock': {
      const capacity = totalAmmunitionCapacity(combat);
      return capacity > 0 && totalAmmunition(combat) / capacity < 0.35;
    }
    case 'smoke_reload': return (combat.auxiliary?.smokeCharges ?? 3) === 0;
  }
  return false;
}

function hasInjuredCrew(combat: CombatState): boolean {
  const crew = combat.crew;
  for (const name in crew) {
    if (Object.prototype.hasOwnProperty.call(crew, name) && crew[name] === false) return true;
  }
  return false;
}

function wantsSpecialAction(entity: AiEntity, context: AiSupportContext): boolean {
  const action = entity.specialAction;
  return action?.kind === 'hydropneumatic_aim' &&
    action.active !== !!context.wantsSuspensionAim;
}

function wantsMagazineReload(combat: CombatState, context: AiSupportContext): boolean {
  const magazine = combat.magazine;
  if (!context.safeToReloadMagazine || !magazine || magazine.rounds <= 0 ||
      magazine.rounds > Math.ceil(magazine.capacity / 2)) return false;
  const channel = combat.gunReload || combat.reload;
  return channel.kind !== 'magazine' || channel.t <= 0;
}

/** Pick one validated, edge-triggered support action from the bot's own state. */
export function chooseAiSupportActionBits(
  entity: AiEntity | null | undefined,
  timeS: number,
  context: AiSupportContext = {},
): number {
  const combat = entity?.combat;
  if (!entity || !combat || combat.destroyed) return 0;
  // Round 60 pacing (2026-09-24, Caldera seed 3): a bot that rolled onto its roof at 20 s lay there for the
  // rest of the battle — the rollover lifecycle rights a settled hull after five seconds, but the bot's unstick
  // throttle and steer kept resetting the settle, and no bot ever asked for the self-right a player has. An
  // overturned hull asks for it (both authorities consume the bit) and finishStep holds its drive still. Only on the
  // ground (thrust-boosts-279): in a boosts mode F in flight fires the belly, and a hull turned over mid-flight (the butt
  // burn's nose-down turn) spent its five on a push at the ground.
  if (entity.state?.overturned === true) return tankAirborne(entity.state) ? 0 : PLAYER_ACTION_BITS.SELF_RIGHT;
  // the catalog (2026-10-26): each slot's item by its own trigger, a fire first, then repairs, then the crew
  const items = entity.consumableItems ?? DEFAULT_CONSUMABLE_LOADOUT;
  for (const pass of SUPPORT_PASSES) {
    for (let slot = 0; slot < items.length; slot++) {
      const item = items[slot]!;
      if (consumablePass(item) !== pass || !supportActionReady(entity, slot, timeS)) continue;
      const state = entity.consumables;
      if (state && (state.charges[slot] === 0 || consumableActive(state, item as ConsumableId, timeS))) continue;
      if (wantsConsumable(entity, item, combat, context)) return 1 << slot;
    }
  }
  if (wantsSpecialAction(entity, context)) {
    return PLAYER_ACTION_BITS.SPECIAL_ACTION;
  }
  if (wantsMagazineReload(combat, context)) return PLAYER_ACTION_BITS.RELOAD_MAGAZINE;
  return 0;
}

interface AiObstacle {
  kind?: string;
  min: [number, number, number];
  max: [number, number, number];
  shape2?: CollisionShape;
  crushed?: boolean;
  crushable?: boolean;
}

interface AiHeightField {
  readonly navigationWaterPolicy?: 'avoid-liquid';
  readonly bridgeDecks?: readonly NavigationBridgeDeck[];
  getWaterMaskAt?(x: number, z: number): number;
  getHeightAt(x: number, z: number): number;
  getHeightAtFast?(x: number, z: number): number;
  getNormalAt?(x: number, z: number): { x?: number; y: number; z?: number };
  getGroundType?(x: number, z: number): string;
  getDriveGroundType?(x: number, z: number): string;
}

interface AiDependencies {
  heightField: AiHeightField;
  raycast(
    origin: { x: number; y: number; z: number },
    direction: { x: number; y: number; z: number },
    maxDistance: number,
  ): { dist: number } | null | undefined;
  getEnemies(): AiEntity[];
  getAllies?(): AiEntity[];
  getObstacles(): AiObstacle[];
  queryObstacles?: ((
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
    out: AiObstacle[],
  ) => AiObstacle[]) | null;
  spotting?: { isSpotted(id: string, receiver: AiEntity): boolean };
  /** Mission objective for this bot (bot philosophy r1: objective → closest → weakest). */
  getObjective?(): AiObjective | null;
  /**
   * Round 62 pacing: a route over the match's navigation grid (botRoutePlanner.planBotRoute with the shared
   * grid, no role detour). Empty when the goal lies in another connected component. Absent in headless
   * fixtures, where the search falls back to the local corner-hop router.
   */
  planRoute?(start: { x: number; z: number }, goal: { x: number; z: number; y?: number },
    options?: { requireGoalLevel?: boolean }): ReadonlyArray<readonly [number, number]>;
  /** planRoute's own seeded stream, whose position a migration carries (gaps 274, G3; BotDrive.streams). */
  planStream?: { state: number };
  /**
   * What this bot's TEAM knows (gameplay-modes-228, `searchRouting: 'spotted'`): its freshest sighting of an enemy and
   * the enemy's public deployment centre. The honest no-contact search routes on these, never on a live position.
   */
  intel?: {
    freshestContact(): { x: number; z: number } | null;
    enemyDeployment(): { x: number; z: number } | null;
    /** Air Support (air-support-270): the distance to the nearest enemy aircraft in the air (Infinity: none). */
    airThreatM?(): number;
    /** Air Support: where a round at `roundMps` meets the nearest enemy aircraft this gun can elevate to (`maxPitchRad`),
     *  or null (the gun's answer when it has no ground target). */
    airShot?(roundMps: number, maxPitchRad: number): { x: number; y: number; z: number } | null;
  };
}

interface CreateAiOptions {
  difficulty?: AiDifficulty;
  rng?: RandomSource;
  deps: AiDependencies;
  /** The side's doctrine (sim/matchRuleset.ts rulesetBotDoctrine), read live (an Infected convert changes side). */
  doctrine?: () => BotDoctrine;
  /** Sword Tanks (sword-tanks-281): the mode's blade turns all the way round on every hull, a casemate's on its roof post
   *  (sim/bladeMount.ts), so no hull lays a gun with its hull. */
  sword?: boolean;
  /** Sword Tanks: the key of this bot's sword rolls (game/botSword.ts swordBotKey: its id under the match seed). */
  swordKey?: number;
}

interface RoleSpec {
  role?: string;
  topSpeedKmh?: number;
  enginePowerHp?: number;
  weightTons?: number;
}

/** A seeded stream whose position is readable and settable (gaps 274, G3: a migration carries a bot's, BotDrive.streams). */
export interface SeededStream { (): number; state: number }
/**
 * Canonical deterministic PRNG (ARCHITECTURE.md §1.4): the same sequence as the verbatim copy, its position held in
 * `state` (gaps 274, G3) rather than a closure variable.
 * @param {number} a seed
 * @returns {() => number} generator of floats in [0,1)
 */
export function mulberry32(a: number): SeededStream {
  const next = (() => {
    let s = next.state | 0;
    s = s + 0x6D2B79F5 | 0;
    next.state = s;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }) as SeededStream;
  next.state = a;
  return next;
}

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

const TAU = Math.PI * 2;
const DEFAULT_SEED = 7001;
/** The widest box (in obstacle-grid cells) the bots' box queries walk on the grid (ai.ts obstaclesInBox). */
const BOX_GRID_MAX_CELLS = 256;
/**
 * Whether an obstacle grid's order is the list's (battle-spikes-253): one answer per list and grid, shared by every bot.
 * Each bot's controller re-walked the whole list on its first query (a Map read a solid), so the battle's first step
 * walked it once a bot — at 21 v 21 the largest part of the rollout's 40 ms step. The answer depends on the list, its
 * length and the grid alone, so it is the same for each bot and is kept with them.
 */
const GRID_ORDER_MATCHES = new WeakMap<readonly AiObstacle[], { length: number; order: object; matches: boolean }>();
function gridOrderMatches(list: readonly AiObstacle[], order: { count: number; slotOf: ReadonlyMap<CollisionRecord, number> }): boolean {
  const known = GRID_ORDER_MATCHES.get(list);
  if (known && known.length === list.length && known.order === order) return known.matches;
  // (a box the grid cannot place, not finite, is one the scan never passes: the list is scanned whole)
  let matches = order.count === list.length;
  for (let i = 0; matches && i < list.length; i++) {
    const o = list[i];
    if (order.slotOf.get(o as CollisionRecord) !== i || !(Number.isFinite(o.min[0]) && Number.isFinite(o.max[0])
      && Number.isFinite(o.min[2]) && Number.isFinite(o.max[2]))) matches = false;
  }
  GRID_ORDER_MATCHES.set(list, { length: list.length, order, matches });
  return matches;
}
/** What the solids' clearance walks pass over (solidWithin, laneMeetsSolid, solidAhead): crushables and bridge decks. */
const SOLID_SKIPS = CLEARANCE_SKIP_CRUSHABLE | CLEARANCE_SKIP_BRIDGE;
const ascending = (a: number, b: number): number => a - b;

/**
 * Difficulty tiers (§3.6 locked values):
 *  - fireFactor: dispersion gate — fire when r(dist) < targetWidth/2 × fireFactor.
 *  - reactionS:  delay between first sighting a target and being allowed to fire.
 *  - aimErrMult: inflates effective sigma; extra aim-point error so the combined
 *                sigma equals baseSigma × aimErrMult.
 *  - trackLagS/leadSigma: persistent human fire-control estimation error. The
 *                barrel visibly follows the estimate; shells are never bent.
 *  - probeLevel: index into PROBE_SETS (easy center-mass, hard weak-spot hunting).
 */
const DIFFICULTY_TIERS = {
  // engageRangeM must exceed the typical spawn-to-spawn LOS distance
  // (~350-450 m on every map) or bots idle outside it while spotted targets
  // trade: r7 raised normal 330→400 and hard 420→500 so a known contact is
  // always worth advancing on at full throttle.
  easy:   { fireFactor: 0.55, reactionS: 1.65, aimErrMult: 5.0, playerSpreadMult: 1.5, probeLevel: 0, engageRangeM: 300, holdRangeM: 180, coverIQ: 0.35, trackLagS: 0.46, leadSigma: 0.34 },
  // Normal is the live-battle default: competent target confirmation and
  // cover discipline, with deliberately imperfect tracking/lead so a moving
  // opponent is threatened rather than hit with robotic consistency.
  normal: { fireFactor: 0.80, reactionS: 1.35, aimErrMult: 4.25, playerSpreadMult: 1.1, probeLevel: 1, engageRangeM: 450, holdRangeM: 260, coverIQ: 0.82, trackLagS: 0.38, leadSigma: 0.30 },
  hard:   { fireFactor: 1.0, reactionS: 0.8, aimErrMult: 2.5, playerSpreadMult: 0.4, probeLevel: 2, engageRangeM: 500, holdRangeM: 300, coverIQ: 1.0, trackLagS: 0.18, leadSigma: 0.16 },
};

type DifficultyTier = (typeof DIFFICULTY_TIERS)[AiDifficulty];

const DEPLOYMENT_TUNING: Record<AiRole, { untilS: number; engageM: number }> = {
  scout: { untilS: 120, engageM: 100 },
  flanker: { untilS: 135, engageM: 95 },
  brawler: { untilS: 150, engageM: 90 },
  sniper: { untilS: 165, engageM: 85 },
};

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

/**
 * BATTLE-AI r7 — platform-role doctrine ("good ideas of their tank").
 * Tactical behavior is derived from the bot's OWN mechanical role, never
 * from its public era category or an external assignment:
 *  - scout   (light/IFV): spotting runs, keeps range, never brawls;
 *  - sniper  (TD/SPG):    sightline posts, hold-until-fired, shoot-and-scoot;
 *  - brawler (heavy + slow/armored MBTs): leads pushes, angles the hull,
 *            trades when the enemy gun is cycling;
 *  - flanker (medium + fast MBTs): wide lanes, keeps moving between cover,
 *            support fire on spotted targets.
 * Modern MBTs split by their own mobility numbers: a 66+ km/h hull with
 * 21+ hp/t fights like a medium, the rest anchor like heavies.
 * @param {object} spec TankSpec-like ({ role, topSpeedKmh, enginePowerHp, weightTons })
 * @returns {'scout'|'sniper'|'brawler'|'flanker'}
 */
export function roleOf(spec: RoleSpec | null | undefined): AiRole {
  const c = spec?.role;
  if (c === 'light' || c === 'ifv') return 'scout';
  if (c === 'td' || c === 'spg') return 'sniper';
  if (c === 'heavy') return 'brawler';
  if (c === 'mbt') {
    const pw = (spec?.enginePowerHp || 0) / Math.max(1, spec?.weightTons || 1);
    return ((spec?.topSpeedKmh || 0) >= 66 && pw >= 21) ? 'flanker' : 'brawler';
  }
  return 'flanker'; // medium + unknown roles
}

/**
 * Role tuning applied over the difficulty tier:
 *  - hold:   holdRangeM multiplier (class engagement band — TDs long,
 *            heavies close), capped under the engage envelope;
 *  - engage: engageRangeM multiplier (snipers commit from further out);
 *  - cover:  coverIQ multiplier (reload discipline — snipers/mediums duck
 *            between shots more, heavies hold the line);
 *  - angle:  hull-angling radians while holding (turreted hulls only —
 *            casemates must keep the bow on the target);
 *  - scootAfter: shots from one position before a TD relocates (0 = never).
 */
const ROLE_TUNE = {
  brawler: { hold: 0.72, engage: 1.0, cover: 0.75, angle: 0.5, scootAfter: 2 },
  flanker: { hold: 1.0, engage: 1.0, cover: 1.15, angle: 0.18, scootAfter: 1 },
  sniper:  { hold: 1.5, engage: 1.15, cover: 1.3, angle: 0, scootAfter: 1 },
  scout:   { hold: 1.15, engage: 1.0, cover: 0.9, angle: 0, scootAfter: 1 },
};
// scout kiting: closer than this to any live opponent → break off and orbit
const SCOUT_KITE_M = 130;
// a target claimed inside the doctrine's claimRangeM is held out to this multiple of it (sim/matchRuleset.ts BotDoctrine)
const CLAIM_HOLD_SCALE = 1.5;
// retreat-toward-support (universal): hp fraction / window / cooldown
const FALLBACK_HP_FRAC = {
  brawler: 0.38,
  flanker: 0.48,
  sniper: 0.52,
  scout: 0.55,
};
const FALLBACK_S = 8;
const FALLBACK_CD_S = 14;
const BURST_RETREAT_FRAC = 0.12;
const BURST_RETREAT_WINDOW_S = 4;

// ---- bot philosophy r1 (owner 2026-09-17: "think through the whole enemy bot philosophy") ----
// TARGET HIERARCHY: enemies on the mission objective first, then the closest (in
// TARGET_BAND_M distance bands, weighted by fire-team focus),
// and inside a band the weakest — kills finish, threats come first, the mission
// decides where the fight is.
const TARGET_BAND_M = 60;
const OBJECTIVE_MARGIN_M = 12;
// HIT REACTIONS: one reaction per REACT_COOLDOWN_S. An unseen shooter is a
// SUSPECT (hull turn + cover or jink), never a target; a penetrating hit on a
// hull under REACT_BACKOFF_HP (or a burst) sends it BACKWARDS to cover with the
// bow on the shooter; a shooter more than REACT_ANGLE_RAD off the bow re-angles
// the hull; a frontal hit while reloading in the open jinks to spoil the lead.
const REACT_COOLDOWN_S = 5;
const REACT_BACKOFF_HP = 0.42;
const REACT_ANGLE_RAD = 0.75;
const REACT_ANGLE_OFFSET_RAD = 0.42;
const REACT_BACKOFF_M = 32;
// A scout's armor is its speed (physics lane, 2026-10-04; Tidegate Polders pacing seed 41002 on the merged tree, with
// the settled-shot halt fixed): a BMP-3 kiting past an enemy Bradley 58 m off its flank was hit, stopped to angle its
// hull onto the shot for 2 s, took its second hit at rest and died. Angling buys a light hull's plates little against
// the guns and missiles that hit it; struck from the side, a scout keeps the movement it had (the kite, the orbit, the
// fallback) rather than park to turn.
// A casemate lays its gun with the hull (bots lane, 2026-10-03; Aegis Crossing pacing seed 53002, the Strv 103 alone
// against two T-90Ms): every move that turned the hull turned the gun off its target. Its shoot-and-scoot drove to a
// spot 94-152 degrees off the bearing, its hit jink turned the bow onto the shooter (a second tank on its flank), its
// moves into cover drove forward to crests behind it, and a blocked corridor swung it to an escape heading: the gun
// stood 19-24 degrees off for seconds at a time and it died 12 s into the fight. Engaged, a casemate keeps the bow on
// its target: it scoots along the line of fire, CASEMATE_SCOOT_M back off its spot and then up to it again (the
// S-tank's hull-down drill, so the legs do not walk it out of the fight), backs into cover, jinks with the bow on the
// target, falls back in reverse and stops at a blocked corridor instead of turning.
const CASEMATE_SCOOT_M = 25;
const CASEMATE_SCOOT_S = 8;
const REACT_JINK_PERIOD_S = 0.8;
const REACT_DURATION_S: Readonly<Record<Reaction, number>> = Object.freeze({
  cover: 7, backoff: 5, angle: 2.5, jink: 3.2,
});

// Shared fire-discipline constants. Both teams run the same controller and
// therefore obey the same corridor, moving-friendly prediction and HE splash
// rules. The authoritative simulation repeats this check immediately before
// spawning a bot shell (state.ts), so a stale controller decision cannot hit
// a teammate that crossed the muzzle between AI and fire phases.
const FRIENDLY_CORRIDOR_PAD_M = 1.25;
const FRIENDLY_HE_PAD_M = 1.5;
const FRIENDLY_PREDICT_MAX_S = 1.5;
const FRIENDLY_LANE_RELOCATE_S = 1.2;
// The lane search (bots lane, 2026-10-02; Steinburg 7v7 seed 88677, profiled: 18.8 s of the authority's 77.8 s of
// step CPU over 300 s). A blocked trigger with no lateral lane in sight re-ran the whole search (six candidate points,
// a terrain sight line each) on every tick for as long as the block lasted. A search that finds no lane now waits
// FRIENDLY_LANE_RETRY_S before the next one; the block, the trigger hold and every other use of the dwell are unchanged.
const FRIENDLY_LANE_RETRY_S = 1.2;
const FRIENDLY_SEPARATION_LOOK_M = 26;
const FRIENDLY_SEPARATION_PREDICT_S = 1.8;
const FRIENDLY_STOP_DECEL_MPS2 = 4.0;
// The bounded yield (bots lane, 2026-10-02): right-of-way waits for traffic, not for a hull that never moves. A bot
// held behind a PARKED ally (an idle human, a teammate holding its band) for ALLY_HOLD_LIMIT_S gives way: a passing
// path on a wider lane, or the shared stuck escalation (reverse burst, detour side flip, waypoint skip, pocket
// escape). Cinder Junction 7v7 seed 72839 waited 239 s behind the idle host while the yield disarmed every stuck
// watchdog.
const ALLY_HOLD_LIMIT_S = 8;
const ALLY_HOLD_CLEAR_M = 12;   // a hold ends once the hull has got this far from where it began…
const ALLY_HOLD_FORGET_S = 3;   // …or once nothing has held it for this long
const ALLY_PARKED_MPS = 0.5;
// The give-way's passing path tries these lanes beyond the ordinary one (both sides each).
const TRAFFIC_DETOUR_WIDE_EXTRA_M = Object.freeze([4, 9]);

const LOS_INTERVAL_S    = 0.14;   // target-acquisition / LOS cadence
export const PROBE_INTERVAL_S  = 0.55;   // weak-spot + shell-slot probe cadence
const COVER_INTERVAL_S  = 6.0;    // hull-down re-search cadence
const OBSTACLE_REFRESH_S = 5.0;   // static AABB cache refresh
const TARGET_MEMORY_S   = 5.0;    // chase last-seen position this long after LOS loss
// (landmark-lanes-278) a target this hull has had no line to this long, while its team still spots it, gives the slot to
// any spotted enemy the hull can shoot (refreshCurrentTarget): the gun was held on a crest or a prop while another hull
// stood in the open (Horde wave 1 lost kills to it once landmarks-277's set pieces moved where the fights meet)
const HIDDEN_RETARGET_S = 1.5;
const FLANK_TIMEOUT_S   = 20.0;
const FLANK_ASPECT_RAD  = Math.PI / 3;  // 60° off target nose = flank achieved
const STUCK_TIME_S      = 2.0;
// (268, item 10; Main) A hull driving into a static solid it touches, with no way, releases at once rather than after
// STUCK_TIME_S: this long pressed, a solid within STATIC_CONTACT_M of one of CONTACT_PROBES (fractions of the half-length
// along, the half-width across: the front half and the sides). Horde seed 12: a T-64BV wedged 4 s between two boulders
// 1.5 m apart on a slope, at 0.95 throttle with no way, until the low-speed watchdog reversed it.
const WEDGE_CONTACT_S = 0.25;
const ROUTE_TOUCH_M = 0.25;      // a corner lane from inside a box's margin keeps this far off the box (routeSegmentHitsBox)
const STATIC_CONTACT_M = 0.35;
const CONTACT_PROBES: ReadonlyArray<readonly [number, number]> = Object.freeze([
  [1, -1], [1, 0], [1, 1], [0.5, -1], [0.5, 1], [0, -1], [0, 1],
] as const);
const UNSTICK_TIME_S    = 1.4;
const SLOPE_BLOCK_RECOVERY_S = 0.35;
// A collider stop (physics lane, 2026-10-04; Tidegate Polders pacing seed 41002 on the merged tree): a UA M1A1 turning a
// route corner ran into a farm building's wall at 6 m/s and stayed against it for 7.6 s, pivoting where it stood to
// fight the enemy it saw half a second later, until it was hit; nothing counted the wall, as the low-speed watchdog
// counts only a drive that wants to move. The movement solve reports a hull a solid primitive stopped (impactSource
// collider; impactMps, the speed the contact took that step). A contact that took at least COLLIDER_STOP_MPS and most
// of the hull's speed (COLLIDER_STOP_FRAC) within COLLIDER_STOP_WINDOW_S of its first step (the obstacle push is capped
// per step, so a stop can span steps; the authority prices a crash over the same window), against a world obstacle
// rather than another hull, is definitive feedback, as a slope block is: the hull backs off at once for UNSTICK_TIME_S,
// its bow swinging along the face toward the side its goal lies on. It counts as a stuck strike, which escalates (the
// detour, the waypoint skip, the pocket escape) only on a repeat before the hull drives free, as the low-speed
// watchdog's do: the pacing battles stop 250 of their 396 bots 871 times, mostly once or twice each, and escalating
// every stop sent a lone bump down a detour. A scrape along a face keeps its speed and is no stop; a crawl into one is
// the low-speed watchdog's.
const COLLIDER_STOP_MPS = 2;
const COLLIDER_STOP_FRAC = 0.75;
const COLLIDER_STOP_WINDOW_S = 0.3;
const TERRAIN_ROUTE_LOOK_M = 28;
const TERRAIN_ROUTE_STEP_M = 4;
const TERRAIN_ROUTE_FAN_RAD = Object.freeze([
  0.42, -0.42, 0.78, -0.78, 1.12, -1.12, 1.48, -1.48,
]);
const VANTAGE_NEAR_RINGS_M = Object.freeze([35, 65, 100]);
const VANTAGE_WIDE_RINGS_M = Object.freeze([35, 65, 100, 150]);
const VANTAGE_CONTACT_RINGS_M = Object.freeze([70, 110]);
const FLAT_CELL_RINGS_M = Object.freeze([18, 30, 45]);
const FRIENDLY_LANE_RINGS_M = Object.freeze([22, 34, 46]);
const GUN_LIMIT_NUDGE_S = 1.5;    // gun pinned this long → back up for depression
// A leg that goes nowhere (physics lane round 8; Reservoir pacing seed 50001 on the track-contact parity tree): the last
// bravo T-64BV stood rolled 17.5 degrees on a bank's flank with its stern against a building and its gun on the
// depression stop, 54 m from the idle host, for the last 610 s of the 900 s cap. Its back-up for the gun (1.2 s at
// -0.6 throttle every 1.5 s on the stop) drove into the building and went nowhere, the arc limit's flat-cell leg was
// never driven (the press owned the hull and ran the back-up too), and nothing counted any of it as stuck. A back-up
// or a relocation leg that ends with less displacement and turn than this went nowhere: it is a stuck strike, and the
// next legs go another way.
const LEG_DEAD_M = 0.3;
const LEG_DEAD_TURN_RAD = 0.35;
const LEG_DEAD_CHECK_S = 4;        // a relocation leg is judged this long after it began (a back-up at its end)
const DEAD_LEG_AWAY_S = 20;        // how long the travel a dead leg tried is kept out of the next legs…
const DEAD_LEG_AWAY_COS = 0.5;     // …within 60 degrees of its bearing (no back-up at all for that long)
export const EYE_FRAC   = 0.85;   // eye/turret-top height as fraction of heightM
const ARRIVE_DIST_M     = 6.0;
// how far off its way a hull handed back (Watch mode's Leave) may lie and still be on it: the radius the route's own
// end test gives the last waypoint (routeUsedUp; round 3 A2), on the ground plan; hullReaches is the height test
const RESUME_ON_WAY_M   = ARRIVE_DIST_M * 2;
/** The planner's clearance beyond a hull's half-width on every leg it plans (sim/botRoutePlanner.ts NAV_LEG_CLEARANCE_M,
 *  NAV_HULL_HALF_WIDTH_M + 0.5 for the widest hull; src/game/ai.plannedLeg.selftest.mjs pins the two together). */
const PLANNED_LEG_CLEARANCE_M = 0.5;
const MAX_FIRE_RANGE_M  = 620;
const UNDER_FIRE_WINDOW_S = 15;       // chase/engage window after a team hit
const UNDER_FIRE_RANGE_BONUS_M = 180; // engage-envelope extension toward the shooter

// no shot fired the doctrine's stalemateSilentS (12 s classic) with a contact → push (sim/matchRuleset.ts BotDoctrine)
const STALEMATE_PUSH_S = 8;      // duration of one forced push window
// The settled-shot halt (r7's direct trigger, updateEngagementSettle: a starved trigger with a clear ray halts the hull
// for a clean shot) waits for a trigger that has starved: SETTLE_STARVED_S of contact with its target without a shot
// (physics lane, 2026-10-04; Tidegate Polders pacing seed 41002 on the merged tree). It counted the silence from the
// bot's last shot, so a bot that had not fired since it spawned halted the moment it saw an enemy: a BMP-3 kiting at
// 8 m/s braked to a stop 100 m from an enemy Bradley at 48.75 s and sat facing it, hit from 50.1 s on, through the
// fallback (50.5 s) and the flank (50.75 s) its own state machine chose, until a backoff took the hull at 51.25 s; it
// died at 54 s. The stalemate press, which arms a settle with its push on 12 s of silence, halts only once the gun may
// fire on the contact (the reaction gate): a press begins on a fresh contact when the bot was not pressing before it.
// Nor does a settle, either one, hold a hull under fire in the open (exposedUnderFire): there the hull keeps the
// movement its state chose (the scout's kite, the fallback, the flank, cover). In cover, where the gun that hit it no
// longer sees its body, it still halts to shoot.
const SETTLE_STARVED_S = 8;
// A hull stands in the open to a gun that sees it at this fraction of its height off its root: the hull below the
// turret (findCrestAlong's hull-down crest stands 0.45 of it high).
const EXPOSED_BODY_FRAC = 0.3;
// Round 48 pacing (2026-09-24): seconds of a closed penetration gate (no zone at or above the 0.9 ratio, no HE
// left to fall back on) against a live, visible target before the bot changes the geometry with a flank.
const PEN_DENIED_FLANK_S = 8;
// Round 60 pacing (2026-09-24): the last bot against a PASSIVE target — see updatePassivePress. A target whose
// hull has held still and whose gun has stayed silent this long is pressed to a point-blank side aspect.
const PASSIVE_TARGET_STILL_S = 15;
const PASSIVE_TARGET_SILENT_S = 15;
// What one look at the target counts (updateTargetActivity): a hull below these rates is still, and a reload that jumps
// by more than TARGET_SHOT_JUMP_S between looks is a round fired. resume() keeps the view through a park only as long
// as these looks could have seen nothing it missed (targetViewHeldThroughPark; round 2, U18).
const TARGET_STILL_MPS = 0.5;
const TARGET_STILL_YAW_RATE = 0.05;
const TARGET_SHOT_JUMP_S = 1;
const PASSIVE_PRESS_NO_PEN_S = 15;     // this bot's own shells have not penetrated it for this long
const PASSIVE_PRESS_STANDOFF_M = 70;   // the press point's distance from the target
const PASSIVE_PRESS_ASPECT_RAD = 1.3;  // ~75° off the target's nose: a side plate, not a glacis
// Round 67 (2026-09-24): when both side points fail — Tidegate Polders seed 2 under round 62: both stood on the polder
// water and the bot pressed straight in at the glacis — the ring tries land-only bearings around each side aspect
// (90°, 60°, 105°, 45° off the nose, alternating sides) before it falls back to the straight approach; a point on
// water is no press point on a map that avoids liquid (the same corridor test the local brake uses).
const PASSIVE_PRESS_FALLBACKS: readonly (readonly [number, number])[] = [
  [1, 0.26], [-1, 0.26], [1, -0.26], [-1, -0.26], [1, 0.52], [-1, 0.52], [1, -0.52], [-1, -0.52],
];
const PASSIVE_PRESS_BEARINGS = 2 + PASSIVE_PRESS_FALLBACKS.length + 1; // per ring: the two sides, the fallbacks, straight in
const PASSIVE_PRESS_REPICK_S = 3;
const PRESS_VETO_SLOTS = 4;                 // press points (and missed-out spots) kept out of the picks at once
/** (268, Main item 11) A bot with a shot open lays its gun first: its hull turns at most this share of its turret's traverse. */
const LAY_FIRST_TURN_SHARE = 0.5;
const PASSIVE_PRESS_LANE_HULL_FRAC = 0.4; // the press point must reach the HULL with the gun, not only the turret top
const PASSIVE_PRESS_DENIED_S = 6;          // closed penetration gate held at the press point before it is given up
const PASSIVE_PRESS_ARC_S = 3;             // gun pinned at a pitch stop at the press point before it is given up
// An unreachable press point (bots lane, 2026-10-02; Reservoir pacing seed 50003 on the maps lane's tree with the
// liquid-start fix): the last bravo T-90M's press point lay below a bank the terrain guard would not let it descend,
// and the press gave a point up only once the hull stood on it, so for 540 s it drove at the bank, reversed and drove
// again, firing a round now and then. A press point the hull has not reached within its distance at
// PRESS_REACH_SPEED_MPS plus PRESS_REACH_SLACK_S (kept across the press restarts a flickering sight line makes) is
// given up like a masked one and another is picked.
const PRESS_REACH_SPEED_MPS = 4;
const PRESS_REACH_SLACK_S = 20;
// Missing an idle target (bots lane, 2026-10-02; Winter pacing seed 23000 on the maps lane's tree): a T-90M stood
// 57-66 m off the idle host's flank for five minutes while its HEAT rounds dug into a crest 16 m short of the hull or
// passed over the turret. The press held off because the hull stood "already on its flank at point-blank", and the
// shoot-and-scoot is off against a passive target, so nothing moved it. PASSIVE_PRESS_MISSES main-gun rounds in a row
// that leave the gun without a hit on the target (judged MISS_SETTLE_S after the last one, once its shell has landed)
// are a verdict on the spot: the press starts from it, or the press point it stands on is given up, exactly as a
// masked probe gives one up. The rounds count from one spot (within MISS_SPOT_M), so fire on the move never adds up to a
// verdict on the point the hull arrives at. The flank exemption also takes the press point's own test: from where the
// hull stands the gun must reach the hull (PASSIVE_PRESS_LANE_HULL_FRAC), re-tested every FLANK_LANE_RECHECK_S.
const PASSIVE_PRESS_MISSES = 3;
const MISS_SETTLE_S = 1.5;
const MISS_SPOT_M = 10;                    // rounds fired farther apart than this are from different spots
const FLANK_LANE_RECHECK_S = 1;
const GUN_ARC_MARGIN_RAD = 0.026;          // 1.5° inside the mechanical elevation / depression stops
// Round 60: a flank whose side aspect leaves the gate closed carries on round toward the rear.
const FLANK_REAR_ASPECT_RAD = 2.35;        // 135° off the nose
// Probe candidate the tier set falls back to when terrain hides every zone in it (the visible turret).
const PROBE_TURRET_FALLBACK: readonly [number, number] = [0.72, 0];
// Round 62 pacing (2026-09-24): the search for a lost enemy (see beginSearchLeg) and the ammunition economy
// (see expectedHitChance, applyProbeResult, aimAndFire).
const SEARCH_SWEEP_RING_M = 110;           // ring around the enemy's sector the sweep legs stand on
const SEARCH_WIDE_RING_M = 220;            // the wider ring a failed sweep escalates to
const SEARCH_LEG_MIN_S = 15;               // a leg's time budget: this plus the route length at 2.5 m/s
const SEARCH_LEG_MAX_S = 150;              // (Amberford seed 1: a 550 m cross-map route on a 90 s budget timed out
const SEARCH_LEG_SPEED_MPS = 2.5;          // 200 m short of the host; a leg that halved its distance carries on)
const SEARCH_SEEN_MAX_AGE_S = 45;          // a sighting older than this is no search goal
const SEARCH_LEG_STRIKES = 3;              // stuck strikes on one leg before it is given up for the next goal
const SEARCH_GOAL_ARRIVE_M = 30;           // a goal this close is not worth a leg
const SEARCH_PROJECTION_M = 60;            // a dry-policy route may end this far from its goal and still count
const SEARCH_CHECK_S = 2;                  // cadence of the leg lifecycle checks
// A displaced leg (another owner's route took its waypoints: claimWaypoints) waits for that route at most this long from
// the displacement: the search's longest leg (round 2, U16)
const SEARCH_DISPLACED_MAX_S = SEARCH_LEG_MAX_S;
const PEN_GATE_RATIO_NEAR = 1.0;           // the gate ratio at point-blank range: the historical 0.9 answered the
const PEN_GATE_RATIO_FAR = 1.15;           // penetration roll, not the lay — even at 76 m the tier's 0.47 m error
const PEN_GATE_NEAR_M = 80;                // lands a round priced on a 0.9-1.0 lower-front strip on the glacis
const PEN_GATE_FAR_M = 320;                // beside it (Polders seed 2: eleven of thirteen HEAT rounds non-pens)
const HE_SPLASH_WORTH_HP = 80;             // an HE fallback round must be worth this much surface burst
const HE_ARMOR_ABSORB_PER_MM = 1.1;        // damage.ts HE_ARMOR_ABSORB (the surface-burst law)
const CONSERVE_HIT_CHANCE_FULL = 0.35;     // hold fire under this expected hit chance with a full rack…
const CONSERVE_HIT_CHANCE_EMPTY = 0.6;     // …and under this one with the last rounds
const CONSERVE_CLOSE_MARGIN = 0.1;         // close until the chance clears the threshold by this much
const RAM_APPROACH_EFFICIENCY = 0.85;      // closing speed reached over a straight run, as a share of top speed
const RAM_MAX_CLOSING_MPS = 14;
const RAM_SELF_BUDGET_FRAC = 0.8;          // the rams a kill needs may cost at most this share of own hull
const RAM_RUN_UP_M = 45;                   // a stalled ram backs off to this range before the next run
const EMPTY_RETIRE_M = 240;                // an empty bot that cannot ram keeps at least this far from its enemies
// The last run (bots lane, 2026-10-07; Tidegate Polders pacing tail seed 41000 on the scenery lane's stone-free tree):
// the last bravo bot, an AFT-10 at 8 % of its hull, spent its eight HJ-10s (the K2 killed, one hit on the idle host),
// the ram law refused every run, and the retirement parked it 248 m from the host, the host in sight and its gun silent,
// from 330 s to the 900 s cap. The retirement leaves the finish to the team. With no teammate left that can fire there
// is no finish to leave, and a passive target (PASSIVE_TARGET_*_S) never comes to it, so the run is taken whatever the
// ram law says: judged, and driven, at full speed. It ends the match one way or the other. A teammate with rounds
// aboard, or a target that moves or fires, keeps the retirement (see lastRunDue).
// The finishing run (bots lane, 2026-10-02; Ruinspires pacing seed 37001 on the maps lane's tree): the last bravo M1A2
// emptied its rack with the idle host at 320 hp and retired for the last 325 s, to the 900 s cap. The ram law splits a
// run's pool by mass and discounts the rammer, so what the rammer pays per point it deals is fixed, and a full-speed
// run spends the overkill on both hulls: one 14 m/s run would deal 1516 to the host and 985 to the 803 hp rammer.
// Against a passive target the run that finishes it is driven no faster than the slowest closing speed whose share
// still deals RAM_FINISH_MARGIN times the target's hp (the margin covers a blow on the glacis, which takes 0.7 of the
// pool's share), never under RAM_CAP_MIN_MPS, and the exchange is judged at that speed. Runs that cannot finish the
// target alone are judged, and driven, at full speed, as before. Three more things kept the runs from landing: the
// run aimed 20 m past the hull, so the corner router rounded whatever stood beyond it and the hull swerved off (inside
// RAM_STRAIGHT_M a clear line to the hull is now driven straight at it); the empty rack's probe finds no zone with no
// round aboard, and that probe miss scooted the hull off the run every few seconds (it no longer does); and the run's
// own contact moved the host, which restarted its still clock, so the plan lapsed to the full-speed judgement and the
// hull retired for 15 s (the bump of a run in contact no longer counts as the target moving).
const RAM_FINISH_MARGIN = 1.8;
const RAM_CAP_MIN_MPS = 6;
const RAM_CAP_BRAKE_MPS = 0.75;            // over the run's cap the hull coasts; this far over it brakes
const RAM_STRAIGHT_M = 60;
const RAM_LINE_RECHECK_S = 0.5;
const RAM_CONTACT_HOLD_S = 4;              // after a contact the target's motion is the run's own push
// The spent rack (bots lane, 2026-10-02, Frontier Basin 7v7 seed 88677): the last bravo Challenger 2 had only its
// L34 WP smoke rounds left against the idle M1A2 — no zone opened the gate, no burst was worth a round — and the
// press, the closed-gate flank and the press repicks cycled for six minutes without a shot until the 900 s cap.
// Seconds in sight of a target, from inside RACK_SPENT_RANGE_M (where range no longer shuts the gate), that no
// loaded round can hurt (zones visible, gate shut, no worthwhile burst) end the attempt: the rack counts as spent
// against that target (ram when the ram law allows, otherwise the retirement), any other spotted enemy outranks
// it, and the verdict lapses after RACK_SPENT_FOR_S.
const RACK_SPENT_S = 60;
const RACK_SPENT_RANGE_M = 90;
const RACK_SPENT_FOR_S = 90;
// On-objective geometry (bots lane, 2026-10-02, Cinder Junction and Steinburg frontline seed 72839): a zone mission
// drives the hull to the zone's centre and holds it there, and the mission owns the hull — so with a target the
// turret could not fight from that spot (no sight of it, or a gate no loaded round opens) the vantage seek, the
// closed-gate flank and the press never ran. Attackers and defenders held the last line 17 m apart, silent, for
// 640 s; a defender at 44 % held 119 s without a sight line. A zone holder that has not been able to fight its
// target for OBJECTIVE_SHIFT_DWELL_S shifts inside the zone instead: to a point on the OBJECTIVE_SHIFT_RINGS ×
// radius rings in sight of the target, as far round toward its side as the zone allows. It holds that point while it
// can fight from it and picks another once it has not been able to for the same dwell; leaving the zone or losing
// the target ends it.
const OBJECTIVE_SHIFT_DWELL_S = 4;
const OBJECTIVE_SHIFT_RINGS = Object.freeze([0.6, 0.8]);
// A zone's hold point (bots lane, 2026-10-03; Redrock Divide frontline): line 3's centre (52.9, 274.6) lies on the
// plateau's 55-63 degree south face, and a zone mission drove every holder to that centre. Hulls climbed onto the face,
// pivoted there for half a minute while the terrain guard flickered, slid off and fell; one M1A2 slid onto a wreck
// and dropped 12 m (24 seeds: 45 damaging falls, 44 of them off that face). A zone mission holds the ground nearest
// the centre a hull can stand on: the centre itself when its footprint is level enough to hold (the relocation
// cell's SPOT_NORMAL_Y_MIN at the centre and over a hull's length round it, and dry), else the first such point on
// the ZONE_HOLD_RINGS_M rings (inside ZONE_HOLD_MAX_FRAC of the zone's radius), the hull's own side of the zone first.
// A zone on holdable ground is held at its centre as before.
const ZONE_HOLD_RINGS_M = Object.freeze([4, 8, 12, 16, 20]);
const ZONE_HOLD_BEARINGS = 16;
const ZONE_HOLD_FOOTPRINT_M = 5;
const ZONE_HOLD_MAX_FRAC = 0.7;
// The on-objective shift's points obey the same rule (their old test sampled the leg twice, and a defender on the
// plateau picked shift points on the floor beyond the face, drove onto it and pivoted there for a minute): holdable
// ground, reached by a straight leg sampled every ZONE_LEG_STEP_M no steeper than LEG_NORMAL_Y_MIN.
const ZONE_LEG_STEP_M = 3;
// A route used up short of the objective (the mission's own plan ends in another connected component for this
// hull or comes back empty, or a search leg took the waypoints) releases the hull to the classic drivers for this
// long before the mission plans again (Cinder Junction frontline seed 72839: a Challenger 2 stood 494 s at its route
// end, 192 m short of the line, its target in sight, the gate shut).
const MISSION_RELEASE_S = 20;
// Another level (bots lane, 2026-10-02; Cliffbridge pacing seed 53003: a T-90M on the gorge floor under the bridge
// and one on its deck, 40 m apart vertically and 17-45 m on the map, stood engaged 570 s, neither gun able to lay
// on the other, until the 900 s cap). A target on another level the gun cannot be laid on from here — more than
// ELEVATION_LEVEL_M above or below, outside the elevation/depression arc at this distance — for ELEVATION_LOCK_S
// is a verdict: a free hull changes level by a route to the target's own level when the grid has one within
// LEVEL_ROUTE_MAX_M (driven until the hull stands on that level with the target in sight, for at most the route's
// length at LEVEL_ROUTE_SPEED_MPS plus LEVEL_ROUTE_SLACK_S or LEVEL_ROUTE_STRIKES stuck strikes), and otherwise (no
// route, a mission holding the hull, or the route spent short of the level) leaves that target alone for
// UNBEARABLE_S: another spotted enemy takes the slot, or the mission and the no-contact search take the hull.
const ELEVATION_LEVEL_M = 8;
const ELEVATION_LOCK_S = 6;
const LEVEL_ROUTE_MAX_M = 900;
const LEVEL_ROUTE_SPEED_MPS = 5;
const LEVEL_ROUTE_SLACK_S = 25;
const LEVEL_ROUTE_STRIKES = 4;
const UNBEARABLE_S = 75;
const LEVEL_ROUTE_OPTIONS = Object.freeze({ requireGoalLevel: true });
// A hull handed back (Watch mode's Leave) is on its way, or where it was taken, only where it can drive there, whatever
// the ground plan says (hullReaches): the ground from the hull to that point, read at most this far apart (as
// corridorSafe and the movement's cliff probe, CLIFF_PROBE_M, read it), rises or falls at no step more steeply than the
// hull can climb or hold, and the line crosses no bridge deck's side. Round 4, F5: a watcher who drove a level route's
// hull off a causeway's crest onto the floor 11 m beside it left the route held from below, and its stuck strikes ended
// it with the UNBEARABLE_S verdict; the first fix's band (ELEVATION_LEVEL_M, 8 m: the gun's level, not the drive's) still
// held it from 5.5 m below (fix-up r1), and the walk then read a deck 1.2-1.9 m over the bank beside it as its way
// through the parapet (fix-up r2).
const RESUME_STEP_M = 1.5;
// The stood-put test's record walk (hullOnParkLevel) ends on the floor of the spot it walks to within this: both read the
// same top or ground there, so it only absorbs rounding.
const RESUME_LEVEL_EPS_M = 0.05;
// The declared order of one hull's shell results (or hits) on a bot in one phase (round 2, U17; see pendingBefore).
const PENDING_KIND_ORDER: readonly string[] = Object.freeze(['pen', 'he_pen', 'nonpen', 'ricochet', 'spaced_absorb', 'era']);
// Search goal order by how many legs have ended without contact: straight at the enemy first, then the last
// sighting and the ring round the sector, then the ring from other sides.
const SEARCH_ORDER: ReadonlyArray<readonly string[]> = Object.freeze([
  Object.freeze(['sector', 'seen', 'objective', 'sweep', 'wide']),
  Object.freeze(['seen', 'sweep', 'sector', 'wide']),
  Object.freeze(['sweep', 'wide', 'sector', 'seen']),
]);
const searchScratch = { x: 0, z: 0 };      // beginSearchLeg's candidate goal (controllers run sequentially)
const wayScratch = { x: 0, z: 0 };         // resume's nearest point of a stretch of the way (wayOffset)
// HEADING COMMITMENT (controls_gunnery r3): approach/chase legs used to steer
// at the LIVE target position every tick, so bots wove continuously (speed
// oscillating 1-14 m/s) and a constant-velocity lead solution NEVER converged
// — a settled 14-shell volley went 0/14 on a 415 m mover. Bots now commit to
// a chase point for 3-5 s (re-picked early only if the target displaces far),
// so leading a distant mover is learnable, exactly like WoT bots.
const CHASE_COMMIT_MIN_S = 3.0;
const CHASE_COMMIT_VAR_S = 2.0;
const CHASE_REPICK_DIST_M = 60;

// Module-scope scratch vectors (no per-frame allocation, §1.3).
const _vA = new Vector3();
const _vB = new Vector3();
const _vProbeZone = new Vector3();
const _probeLateral = { x: 0, z: 1 };
const _vC = new Vector3();
const _vD = new Vector3();
const _vE = new Vector3();
const _vF = new Vector3();
const _vG = new Vector3();
const _vH = new Vector3();
const _hullEuler = new Euler(0, 0, 0, 'YXZ');
const _hullQuat = new Quaternion();

// ---------------------------------------------------------------------------
// Small math helpers
// ---------------------------------------------------------------------------

function clamp(x: number, lo: number, hi: number): number { return x < lo ? lo : x > hi ? hi : x; }

/** The ground distance from (px,pz) to the segment from (ax,az) to (bx,bz); `out` receives the segment's nearest point. */
function segmentNearestXZ(
  px: number, pz: number, ax: number, az: number, bx: number, bz: number, out: { x: number; z: number },
): number {
  const dx = bx - ax, dz = bz - az, lengthSq = dx * dx + dz * dz;
  const along = lengthSq > 1e-9 ? clamp(((px - ax) * dx + (pz - az) * dz) / lengthSq, 0, 1) : 0;
  out.x = ax + dx * along;
  out.z = az + dz * along;
  return detMath.hypot(px - out.x, pz - out.z);
}

function wrapAngle(a: number): number {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

/** Standard-normal sample via Box–Muller from the injected rng. */
function gauss(rng: RandomSource): number {
  let u = rng();
  while (u <= 1e-9) u = rng();
  return Math.sqrt(-2 * detMath.log(u)) * detMath.cos(TAU * rng());
}

/** Error function (Abramowitz–Stegun 7.1.26, |error| < 1.5e-7): P(|X| < a) = erf(a / (σ√2)) for X ~ N(0, σ). */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly = ((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592;
  return sign * (1 - poly * t * detMath.exp(-ax * ax));
}

function tankSafetyRadius(ent: AiEntity | null | undefined): number {
  if (!ent || !ent.spec) return 2.5;
  const dims = ent.spec.dims || {};
  const hullR = detMath.hypot(dims.widthM || 3, dims.lengthM || 6) * 0.38;
  const armorR = ent.spec.armor && ent.spec.armor.boundingRadiusM;
  return Math.max(2.2, hullR, armorR ? armorR * 0.72 : 0);
}

/**
 * Predict whether a bot's intended shot can intersect a living teammate.
 * This is deliberately team-symmetric and pure so both the controller and
 * the authoritative fire path can use exactly the same rule.
 *
 * @param {object} shooter TankEntity-like shooter
 * @param {{x:number,y:number,z:number}} aimPoint intended impact point
 * @param {object} shellSpec gun shell spec
 * @param {object[]} candidates tanks to inspect (all tanks or teammates)
 * @returns {null|{allyId:string,kind:'corridor'|'blast',clearanceM:number}}
 */
export function botFriendlyFireRisk(
  shooter: AiEntity | null | undefined,
  aimPoint: { x: number; y: number; z: number } | null | undefined,
  shellSpec: DamageShellSpec | null | undefined,
  candidates: AiEntity[] | null | undefined,
): FriendlyFireRisk | null {
  if (!shooter || !shooter.state || !aimPoint || !shellSpec) return null;
  const sp = shooter.state.pos;
  let dx = aimPoint.x - sp.x;
  let dz = aimPoint.z - sp.z;
  const shotLen = detMath.hypot(dx, dz);
  if (shotLen < 4) return null;
  dx /= shotLen;
  dz /= shotLen;
  const velocity = Math.max(100, shellSpec.velocityMps || 700);
  const heRadius = isHeClass(shellSpec.type)
    ? blastRadiusM(shellSpec.caliberMm || 0) : 0;
  const list = candidates || [];

  for (let i = 0; i < list.length; i++) {
    const ally = list[i];
    if (!friendlyFireCandidate(shooter, ally)) continue;
    const risk = friendlyFireRiskForAlly(
      ally, aimPoint, sp.x, sp.z, dx, dz, shotLen, velocity, heRadius,
    );
    if (risk) return risk;
  }
  return null;
}

function friendlyFireCandidate(shooter: AiEntity, ally: AiEntity | null | undefined): ally is AiEntity {
  if (!ally || ally === shooter || !ally.state || !ally.spec ||
      (ally.combat && ally.combat.destroyed)) return false;
  return shooter.team == null || ally.team == null || ally.team === shooter.team;
}

function friendlyFireRiskForAlly(
  ally: AiEntity,
  aimPoint: { x: number; y: number; z: number },
  sourceX: number,
  sourceZ: number,
  dirX: number,
  dirZ: number,
  shotLength: number,
  velocity: number,
  heRadius: number,
): FriendlyFireRisk | null {
  const position = ally.state.pos;
  const relativeX = position.x - sourceX;
  const relativeZ = position.z - sourceZ;
  const initialAlong = relativeX * dirX + relativeZ * dirZ;
  const travelS = Math.min(
    FRIENDLY_PREDICT_MAX_S,
    Math.max(0, initialAlong) / velocity,
  );
  const speed = ally.state.speed || 0;
  const predictedX = position.x + detMath.sin(ally.state.yaw || 0) * speed * travelS;
  const predictedZ = position.z + detMath.cos(ally.state.yaw || 0) * speed * travelS;
  const pathX = predictedX - sourceX;
  const pathZ = predictedZ - sourceZ;
  const along = pathX * dirX + pathZ * dirZ;
  const radius = tankSafetyRadius(ally);
  if (along > 2 && along < shotLength - 1) {
    const clearance = Math.abs(pathX * dirZ - pathZ * dirX) - radius;
    if (clearance < FRIENDLY_CORRIDOR_PAD_M) {
      return { allyId: ally.id || '', kind: 'corridor', clearanceM: clearance };
    }
  }
  if (heRadius <= 0) return null;
  const blastClearance = detMath.hypot(
    predictedX - aimPoint.x,
    predictedZ - aimPoint.z,
  ) - radius - heRadius;
  return blastClearance < FRIENDLY_HE_PAD_M
    ? { allyId: ally.id || '', kind: 'blast', clearanceM: blastClearance }
    : null;
}

function validateCreateAiInputs(entity: AiEntity, opts: CreateAiOptions): void {
  if (!entity || !entity.spec || !entity.state) {
    throw new Error('createAI: entity must carry spec and state');
  }
  const deps = opts?.deps;
  if (!deps || !deps.heightField || typeof deps.raycast !== 'function' ||
      typeof deps.getEnemies !== 'function' || typeof deps.getObstacles !== 'function') {
    throw new Error('createAI: opts.deps must provide heightField, raycast, getEnemies, getObstacles');
  }
}

function selectDifficultyTier(difficulty: AiDifficulty | undefined): DifficultyTier {
  const tier = DIFFICULTY_TIERS[difficulty ?? 'normal'];
  if (!tier) throw new Error(`createAI: unknown difficulty '${difficulty}'`);
  return tier;
}

function selectRandomSource(rng: RandomSource | undefined): RandomSource {
  return typeof rng === 'function' ? rng : mulberry32(DEFAULT_SEED);
}

function createAiHeightField(source: AiHeightField): AiHeightField {
  if (typeof source.getHeightAtFast !== 'function') return source;
  return Object.create(source, {
    getHeightAt: {
      value: (x: number, z: number) => source.getHeightAtFast!(x, z),
    },
  }) as AiHeightField;
}

function selectSpotting(deps: AiDependencies): AiDependencies['spotting'] | null {
  return deps.spotting && typeof deps.spotting.isSpotted === 'function'
    ? deps.spotting
    : null;
}

function ensureAiInput(entity: AiEntity): void {
  if (!entity.input) {
    entity.input = {
      throttle: 0,
      steer: 0,
      brake: false,
      fire: false,
      aimPoint: new Vector3(),
      shellSlot: 0,
      actionBits: 0,
    };
  } else if (!entity.input.aimPoint) {
    entity.input.aimPoint = new Vector3();
  }
  entity.input.actionBits = 0;
}

/** The half-extent of the square the hull's root can stand in: the playable square less the reach of the contact rect
 * both drivers hold inside it (pushHullInsidePlayableBounds), whatever the hull's heading. */
function standHalfExtentM(spec: AiSpec): number {
  const rect = tankContactRect(spec);
  return PLAYABLE_HALF_EXTENT_M - detMath.hypot(rect.halfLength, rect.halfWidth) - Math.abs(rect.centerX) - Math.abs(rect.centerZ);
}

function isCasemate(spec: AiSpec): boolean {
  // movement.ts gives a turretless hull a fixed arc even when the spec authors none (gunArcRadFor)
  return !!spec.armor?.turretless || (spec.gunArcDeg != null && spec.gunArcDeg <= 30);
}

export function findHeShellSlot(spec: Pick<AiSpec, 'gun'>): number {
  for (let slot = 0; slot < spec.gun.shells.length; slot++) {
    const shell = spec.gun.shells[slot];
    if (shell && isHeClass(shell.type)) return slot;
  }
  return spec.gun.shells.length - 1;
}

// ---------------------------------------------------------------------------
// The shell-slot probe's rules (ifv-balance-286, Kevin 12-14: the balance range "fires like bots"). The controller's
// runProbes/applyProbeResult and the balance range (vehicles/balanceSimulation.ts rangeShellSlot) call these and only
// these, so the range's slot choice cannot drift from a bot's. aiProbeSlot.selftest.mjs holds them to the inline
// code they replaced.
// ---------------------------------------------------------------------------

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

/** The probe zones a bot of this difficulty reads (ifv-balance-286: the balance range reads the default, normal). */
export function probeZoneSet(difficulty: AiDifficulty | undefined): readonly (readonly [number, number])[] {
  return PROBE_SETS[selectDifficultyTier(difficulty).probeLevel];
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

function selectAllies(deps: AiDependencies): (() => AiEntity[]) | null {
  return typeof deps.getAllies === 'function' ? deps.getAllies : null;
}

function gunPivotHeight(spec: AiSpec): number {
  const armor = spec.armor;
  return armor?.turretPivot && armor.gunPivot
    ? armor.turretPivot[1] + armor.gunPivot[1]
    : spec.dims.heightM * 0.85;
}

function combatHitPoints(entity: AiEntity): number {
  return entity.combat?.hp ?? 0;
}

// ---------------------------------------------------------------------------
// Controller factory
// ---------------------------------------------------------------------------

/**
 * Who drives the hull this tick (2026-11-02 audit M7): the exclusive drive owners, highest precedence first.
 * driveCurrentMode offers the hull to each in this order and the first that claims it writes the drive; 'mode' (the
 * patrol / engage / seekCover / flank driver) always claims. The mission driver, a live hit reaction, a route to the
 * target's level, the arc limit's leg (over the press and its back-up), the passive press, the settled-shot halt, any
 * other scoot or escape leg, then the mode. The order is the one the statements had; debugInfo().driveOwner names the
 * owner of the last tick (null while the hull is a wreck).
 */
export const AI_DRIVE_OWNERS = Object.freeze([
  'mission', 'reaction', 'levelRoute', 'arcScoot', 'passivePress', 'settle', 'scoot', 'mode',
] as const);
export type AiDriveOwner = (typeof AI_DRIVE_OWNERS)[number];

/**
 * What runs after the owner (audit M7), in this order. None owns the hull: each amends what the owner wrote — the
 * committed traffic detour, the jockey's strafe, then 'progress' (it measures the displacement and writes nothing; the
 * recoveries after it read it), the slope, collider, low-speed and orbit recoveries, 'finish' (ally avoidance,
 * the liquid and solid brakes, the terrain escape, the ram hold-off, abilities, aim and fire, in finishStep's order),
 * and last 'layFirst' (round 8 Y2, s2-04: the lay-first clamp, layGunFirst), which holds the tick's turn to the
 * turret's share while the shot is open and unlaid, unless a recovery wrote that turn (AI_RECOVERY_TURNS).
 */
export const AI_DRIVE_LAYERS = Object.freeze([
  'trafficDetour', 'jockey', 'progress', 'slopeRecovery', 'colliderRecovery', 'lowSpeedRecovery', 'orbitRecovery', 'finish',
  'layFirst',
] as const);
export type AiDriveLayer = (typeof AI_DRIVE_LAYERS)[number];

/**
 * The recovery turns (round 8 Y2, s2-04): the layers that write a turn out of trouble, after the drive owner. 'unstick'
 * the low-speed watchdog's reverse (a contact release, a stuck strike, the collider's and the orbit watchdog's legs),
 * 'terrainEscape' the escape turn off an unsafe corridor, 'allyEscape' the reverse out of an ally deadlock, 'allySwerve'
 * the swerve off an ally on a collision course, 'hullBackOff' the back-off from an enemy hull (the rush's held back-off,
 * the no-ram lane's). The layer that writes the tick's steer claims it (claimRecoveryTurn: the last writer holds it;
 * a later write that is no recovery's takes it back), and the lay-first clamp leaves a claimed turn whole: it cut the
 * contact release and the terrain escape to the turret's share, so an engaged bot pressed into a solid or turning off a
 * drop swung at half rate.
 */
export const AI_RECOVERY_TURNS = Object.freeze([
  'unstick', 'terrainEscape', 'allyEscape', 'allySwerve', 'hullBackOff',
] as const);
export type AiRecoveryTurn = (typeof AI_RECOVERY_TURNS)[number];

/**
 * The doctrine's overlay starts (audit M7), in this order each tick: a start sees what the ones before it started this
 * tick (a ram run clears the scoot and settle windows; the press clears the scoot unless the arc limit's leg runs).
 */
export const AI_DOCTRINE_STARTS = Object.freeze([
  'elevationLock', 'emptyRack', 'objectiveShift', 'passivePress', 'shotRelocation', 'probeRelocation',
  'penDeniedFlank', 'fallback', 'squadManeuver',
] as const);
export type AiDoctrineStart = (typeof AI_DOCTRINE_STARTS)[number];

/**
 * The drivers' flush of the bots' news (2026-11-02 audit M7): every hull's controller, in the hulls' order, applies
 * what reached it since its last update (createAI's between-tick inputs). Both drivers call it at the same two points
 * of their step: at the end of the fire-and-shells phase that reports the shots and hits (solo state.ts stepShells,
 * the authority's advanceWeapons), so the news is applied where the callbacks always ran, before spotting, the mode
 * step and the next step's controllers read anything; and before the first controller of a step updates (a
 * commander's orders arrive between those two). A hull with no controller, or one without the method, is skipped.
 * Allocation-free.
 */
export function applyPendingBotNews(hulls: ReadonlyArray<{ readonly aiCtl?: { applyPendingNews?(): void } | null }>): void {
  for (let i = 0; i < hulls.length; i++) hulls[i].aiCtl?.applyPendingNews?.();
}

/**
 * Create the shared AI controller for one non-player tank on either team.
 *
 * @param {object} entity TankEntity (§2.4) — `{ id, spec, state, combat, input, ai }`.
 *   The controller writes `entity.input` (movement, fire, aim, shell slot and action bits)
 *   and nothing else; it also claims `entity.ai` as its opaque state slot.
 * @param {object} opts
 * @param {'easy'|'normal'|'hard'} [opts.difficulty='normal'] behavior tier
 * @param {() => number} [opts.rng] deterministic PRNG in [0,1); defaults to mulberry32(7001)
 * @param {object} opts.deps injected world access:
 *   `{ heightField, raycast(origin,dir,maxDist), getEnemies(): TankEntity[], getObstacles(): AABB[],
 *      spotting?: { isSpotted(id): boolean } }`
 *   When `spotting` is provided, target ACQUISITION goes through the
 *   concealment sim (src/sim/spotting.ts): tanks the AI's team has not
 *   spotted are invisible to it — exactly like the player's minimap/HUD.
 *   Raw raycast LOS is still required to actually FIRE.
 * @returns {{ update(dt:number, timeS:number): void,
 *             setWaypoints(points: Array<[number, number]>): void,
 *             notifyShellResult(hitEvent: object): void,
 *             state: string }} AIController (§3.6)
 */
export function createAI(entity: AiEntity, opts: CreateAiOptions): AiController {
  validateCreateAiInputs(entity, opts);
  const deps = opts.deps;
  const tier = selectDifficultyTier(opts.difficulty);
  const rng = selectRandomSource(opts.rng);
  // the side's doctrine (classic when the integration supplies none): every read below is one knob site
  const doctrineOf: () => BotDoctrine = typeof opts.doctrine === 'function' ? opts.doctrine : () => CLASSIC_BOT_DOCTRINE;
  const abilities = createBotAbilityPlanner(entity.spec);
  const abilityContext: BotAbilityContext = { hitBearing: 0, hitAtS: -Infinity, retreating: false, reloadS: 0, contactM: Infinity, safeJump: false };
  const jumpOrigin = new Vector3(), jumpDirection = new Vector3();
  const supportContext: AiSupportContext = {
    safeToReloadMagazine: false,
    wantsSuspensionAim: false,
  };
  // perf-r3b: AI terrain probes (cover eval, hull-down checks, LOS eyelines)
  // are pure reads that never seat geometry — serve them from the baked 1 m
  // grid when the heightfield provides one (headless fixtures don't).
  // Prototype delegation (NOT a spread): the live proxy's getters must keep
  // resolving against the active world.
  const hf = createAiHeightField(deps.heightField);
  // SPOTTING WIRING: optional concealment gate (absent in headless fixtures)
  const spotting = selectSpotting(deps);
  // camo_spotting r2: the under-fire/muzzle-intel windows NO LONGER bypass
  // the concealment formula. Fire reveal now resolves INSIDE the spotting sim
  // (spotting.ts: notifyFired pulls the shooter's next check in, and the
  // muzzle-flash branch of canSpot reveals a bloom-hot shooter with no real
  // foliage cover even beyond the camo-formula spot range) — so a revealed
  // shooter arrives through isSpotted like any other contact, while a deep
  // double-bush ambusher the formula still hides STAYS hidden (WoT
  // bush-sniper play). The underFire slot keep only their
  // POSITIONAL roles: lastSeen chase intel, target priority, and the
  // engage-envelope extension.
  const isVisibleToTeam = (e: AiEntity): boolean =>
    !spotting || spotting.isSpotted(e.id, entity);

  // Ensure the shared input record exists (integration normally creates it).
  ensureAiInput(entity);

  let spec = entity.spec;
  const liquidSafe = createNavigationLiquidSafety(hf, spec);
  const terrainSafety = createBotTerrainSafety(hf);
  let terrainCheckAtS = -Infinity, terrainBlocked = false;
  let terrainAvoidUntilS = -Infinity, terrainEscapeYaw = 0;
  // BATTLE-AI r7 doctrine wiring (see roleOf/ROLE_TUNE above).
  const role = roleOf(spec);
  const tune = ROLE_TUNE[role];
  // Casemate: the gun aims with the HULL (movement.ts §7 auto hull-traverse)
  // — angling would swing the gun off target, so casemates always face in.
  // a casemate lays its gun with its hull; in Sword Tanks the blade turns all the way round on its roof post, so its hull
  // is free (opts.sword)
  const casemate = isCasemate(spec) && opts.sword !== true;
  // r7: the spec's REAL HE-class slot (not a blind index 2 — the sturmtiger
  // carries [HE, HEAT] and `shells[2]` crashed tryFire; probed by class so
  // splash fallbacks and the no-pen fire gate work on every magazine).
  let heSlot = findHeShellSlot(spec);
  const slotHasAmmo = (slot: number): boolean =>
    !Array.isArray(entity.combat?.ammo) || (entity.combat!.ammo[slot] || 0) > 0;
  const slotReloadS = (slot: number): number =>
    (entity.combat?.reloadChannels?.[slot] ?? entity.combat?.reload)?.t ?? 0;
  const firstAvailableSlot = (): number => {
    for (let slot = 0; slot < spec.gun.shells.length; slot++) {
      if (slotHasAmmo(slot)) return slot;
    }
    return -1;
  };
  const angleRad = casemate ? 0 : tune.angle;
  const roleEngageR = () => tier.engageRangeM * tune.engage * doctrineOf().engageRangeScale;
  const roleHoldR = () => {
    const base = Math.min(tier.holdRangeM * tune.hold, roleEngageR() - 60) * doctrineOf().holdBandScale;
    // a commander's posture widens or shrinks the hold band (order gated: classic value otherwise)
    if (order === null || nowS >= order.untilS) return base;
    if (order.posture === 'push') return base * 0.55;
    if (order.posture === 'hold') return Math.min(base * 1.35, roleEngageR() - 40);
    return base;
  };
  const getAllies = selectAllies(deps);
  // the mode objective, read once a tick (round 2, the critic's E8: ten sites a tick each allocated the controller's
  // objective; the controller's answer cannot change inside one bot's tick, so the first read serves the rest)
  // Only inside update(): a call between two updates (a hit's reaction, the builder's route push) reads the live answer,
  // as it always did, so the cache never hands a pre-step objective to a post-step caller.
  const readObjective = typeof deps.getObjective === 'function' ? deps.getObjective : null;
  let objectiveTick = 0, objectiveReadTick = -1, inUpdate = false;
  let objectiveNow: AiObjective | null = null;
  const getObjective = readObjective ? (): AiObjective | null => {
    if (!inUpdate) return readObjective();
    if (objectiveReadTick !== objectiveTick) { objectiveNow = readObjective(); objectiveReadTick = objectiveTick; }
    return objectiveNow;
  } : null;
  const selfEyeM = spec.dims.heightM * EYE_FRAC;
  // A real match opens with a deployment/read phase, not both teams driving
  // straight into an immediate DPM check.  Roles release progressively:
  // scouts establish first contact, then flankers, line tanks, and finally
  // overwatch.  Close contacts still trigger a fight, and return-fire/aggro
  // paths intentionally bypass this gate, so this is tactics rather than an
  // invulnerability timer.
  const deploymentEngageM = DEPLOYMENT_TUNING[role].engageM;
  // the read phase lasts the role's window unless the side's doctrine skips it (openingRead false)
  const deploymentUntil = (): number => (doctrineOf().openingRead ? DEPLOYMENT_TUNING[role].untilS : 0);
  // targets are claimed out to the side's claim range (unlimited unless the doctrine sets one)
  const claimRangeSq = (): number => {
    const range = doctrineOf().claimRangeM;
    return range == null ? Infinity : range * range;
  };
  // Gun trunnion height above ground contact — the movement sim aims the
  // barrel from here (movement.ts gunPivotHeight), so the alignment gate must
  // measure the wanted pitch from the same origin, not from the eye point.
  const selfGunM = gunPivotHeight(spec);

  // ---- persistent controller state ----------------------------------------
  let mode: AiMode = 'patrol';               // 'patrol'|'engage'|'seekCover'|'flank'
  let target: AiEntity | null = null;         // TankEntity or null
  let losClear = false;
  /** When the current target last went out of this hull's own line (Infinity while the line holds). */
  let targetHiddenSinceS = Infinity;
  let gunLaneClear = true;
  let gunLaneNextCheckS = -Infinity;
  let gunLaneTargetId: string | null = null;
  let gunLaneBlockedT = 0;
  let gunLaneChecks = 0;
  let gunLaneMoves = 0;
  let acquiredAtS = -Infinity;               // when current target was first seen
  let lastSeenAtS = -Infinity;
  const lastSeen = { x: 0, z: 0 };

  const waypoints: Position2[] = [];          // [{x,z}] patrol route
  let wpIndex = 0;
  let waypointsPlanned = false;               // the waypoints are the planner's: each leg cleared (followPlannedLeg)
  let autoPatrolBuilt = false;
  let loopWaypoints = true;
  // Who wrote the waypoints (2026-11-02 audit M7): ownership is this tag, written with the list, never inferred from
  // where the route ends. 'destination' is a single point resolved through the grid by setWaypoints (the mission's
  // objective, a commander's point, the support a retreat drives to); 'route' an integration's own list (an opening
  // or patrol route); 'patrol' the auto loop; 'sector', 'search' and 'level' the controller's own legs.
  let routeOwner: RouteOwner = 'none';
  /**
   * Take the waypoints for `owner`: an empty list, its cursor at the start. Every writer of the list comes here, and so
   * does the end of the overlay whose leg the list was (round 2, U16): a level route another owner writes over ends here,
   * superseded, with no verdict on its target (the 'levelRoute' drive owner and updateElevationLock's end test read only
   * the level route's own list); a search leg whose list another owner takes is displaced here (displaceSearchLeg): its
   * own evidence (budget, strikes, the enemy's move off its sector) no longer judges or ends anything, and
   * updateSearchLeg plans the next leg only once the route in place is used up (or SEARCH_DISPLACED_MAX_S after the
   * displacement), counting no failed leg. A claim is never refused: the last writer has the list, as before. A claim
   * is not the planner's (268, item 10: waypointsPlanned): a planned writer (setWaypoints, setSearchWaypoints) says so
   * after it.
   */
  function claimWaypoints(owner: RouteOwner, loop: boolean): void {
    if (levelRouting && owner !== 'level') supersedeLevelRoute();
    if (searching && owner !== 'search' && owner !== 'sector' && searchDisplacedAtS < 0) displaceSearchLeg();
    waypoints.length = 0;
    waypointsPlanned = false;
    wpIndex = 0;
    autoPatrolBuilt = true;
    loopWaypoints = loop;
    routeOwner = owner;
  }

  const moveTarget = { x: 0, z: 0 };         // hull-down / approach point
  let hasMoveTarget = false;
  // LOS vantage seek: when the bot KNOWS where the enemy is (team intel)
  // but its own ray is blocked for a while, beelining lastSeen just parks
  // it against the blocking building. Sample a ring of candidate positions
  // around lastSeen and drive to the nearest one with a clear sightline.
  const vantage = { x: 0, z: 0 };
  let hasVantage = false;
  let losBlockedT = 0;
  // r7 UNREACHABLE-VANTAGE VETO: a vantage the nav layer failed to reach
  // (wedge strikes) is blacklisted for 20 s — the deterministic ring search
  // otherwise re-picks the exact same cell and the bot loops {pick, wedge,
  // drop, re-pick} for half a minute (winter is1 trace: 29 s at one wall).
  const vantageVeto = [
    { x: 0, z: 0, untilS: -1 }, { x: 0, z: 0, untilS: -1 },
    { x: 0, z: 0, untilS: -1 }, { x: 0, z: 0, untilS: -1 },
  ];
  let vantageVetoIdx = 0;
  function vetoVantage() {
    const v = vantageVeto[vantageVetoIdx];
    v.x = vantage.x;
    v.z = vantage.z;
    v.untilS = nowS + 20;
    vantageVetoIdx = (vantageVetoIdx + 1) % vantageVeto.length;
  }
  function vantageVetoed(cx: number, cz: number): boolean {
    for (let i = 0; i < vantageVeto.length; i++) {
      const v = vantageVeto[i];
      if (nowS < v.untilS && detMath.hypot(v.x - cx, v.z - cz) < 15) return true;
    }
    return false;
  }
  // controls_gunnery r3 (§7 return-fire watchdog): battles with 5-6 landed
  // player shots drew ZERO enemy shells aimed back — idle bots without
  // personal LOS never rotate into engagement. If this long passes with a
  // spotted opposing tank inside engage range and no target committed,
  // force-commit to the nearest spotted enemy and let the vantage-seek
  // machinery drive toward a firing position.
  const ENGAGE_WATCHDOG_S = 15;
  let lastEngagedS = 0;
  // r6: last sim time this controller HELD the player as target (stamped per
  // update tick) — arms the FIRST-AIMED-SHOT BUDGET claim in acquireTarget.
  const coverPoint = { x: 0, z: 0 };
  let hasCoverPoint = false;
  let coverRollPassed = false;               // coverIQ roll for the current reload cycle
  let coverRolled = false;

  const flankPoints = [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }];
  let flankIndex = 0;
  let flankUntilS = 0;
  let nonPenCount = 0;
  // ---- BATTLE-AI r7 doctrine state ----
  const angleSide = rng() < 0.5 ? 1 : -1; // stable hull-angling side per bot
  // sniper shoot-and-scoot: shots fired from the current position; after
  // ROLE_TUNE.scootAfter the TD relocates to a fresh sightline 40-85 m away.
  const spotPos = { x: entity.state.pos.x, z: entity.state.pos.z };
  let shotsFromSpot = 0;
  const scootPoint = { x: 0, z: 0 };
  let scootUntilS = -1;
  // the pocket escape drives the scoot leg too, but it is navigation (a hull boxed in), not a relocation after a shot:
  // the probes read that part of the scoot window apart (debugInfo escaping)
  let pocketEscapeUntilS = -1;
  let scootLine = 0;          // a casemate's scoot along its line of fire: -1 back, +1 up, 0 a free leg
  // the driver that opened the scoot window, for the probes (debugInfo scootKind, 263): the doctrine's shoot-and-scoot
  // ('scoot', and its probe relocation 'probe'), a leg the gun needs ('arc' its arc limit, 'lane' a friendly in the line of
  // fire, 'gun' a blocked gun lane) or the pocket escape ('escape')
  let scootKind: 'scoot' | 'probe' | 'arc' | 'lane' | 'gun' | 'escape' = 'scoot';
  let lineScootUp = false;    // the casemate's next scoot goes up the line (it last backed off it)
  let relocations = 0;   // probe-visible shoot-and-scoot counter
  let prevReloadT = 0;   // reload-edge watch (a jump up = a shot left the gun)
  // universal retreat-toward-support (tracked/low): time-boxed reverse window
  const fallbackPoint = { x: 0, z: 0 };
  let fallbackUntilS = -1;
  let fallbackCdS = -1;
  let fallbackReverse = true;
  let lastHp = combatHitPoints(entity);
  let burstDamage = 0;
  let burstDamageUntilS = -1;
  // ---- hit reactions (bot philosophy r1) ----
  let reaction: Reaction | null = null;
  let reactUntilS = -1;
  let reactCdUntilS = -1;
  let reactSide = 1;
  let threatBearing = 0;          // world bearing self → the gun that last hit the team
  const reactPoint = { x: 0, z: 0 };
  let reactions = 0;              // probe-visible count
  // an UNSEEN shooter is a suspect, not a target: remembered for the hull turn and the cover pick
  let suspect: AiEntity | null = null;
  let suspectUntilS = -1;
  // scout kite/orbit: keep moving between cover, never brawl
  const kitePoint = { x: 0, z: 0 };
  let kiteUntilS = -1;
  let orbitSide = rng() < 0.5 ? 1 : -1;
  let orbitFlipS = 0;
  // no-suicide guard bookkeeping (see outnumberedSolo)
  let guardT = 0;
  let guardLastS = -1;
  let guardReleaseUntilS = -1;
  // hull-down stare-down breaker (see runProbes miss branch)
  let probeMiss = false;
  let probeMissT = 0;
  let penDeniedT = 0;                        // round 48 pacing: closed pen gate dwell (see updatePenDeniedManeuver)
  // round 60 pacing: what the current target has been DOING (still hull, silent gun) and whether this bot's
  // own shells still penetrate it; the press point once the target has proven passive
  let targetActivityId: string | null = null;
  let targetStillS = 0;
  let targetLastShotS = -Infinity;
  let prevTargetReloadT = 0;
  let lastPenAtS = -Infinity;
  const pressPoint = { x: 0, z: 0 };
  let passivePressing = false;
  let passivePressRepickS = -1;
  let passivePresses = 0;                    // probe-visible count of press starts
  let passivePressRepicks = 0;               // probe-visible count of masked press points given up
  let passivePressCandidate = -1;            // probe-visible: ring * 16 + bearing index of the chosen press point
  let passivePressArcT = 0;                  // gun pinned at a pitch stop while standing on the press point
  // press points given up (masked, missed out, pinned, unreached) and the spots misses came from, each kept out of the
  // next picks for 120 s. One slot let two unreachable points take turns, each given up 30 s after it was picked, for
  // 580 s (Reservoir pacing seed 50001 on the track-contact parity tree; see LEG_DEAD_M).
  const pressVetoes = Array.from({ length: PRESS_VETO_SLOTS }, () => ({ x: 0, z: 0, untilS: -1 }));
  // missing an idle target (see PASSIVE_PRESS_MISSES)
  let missStreak = 0;                        // main-gun rounds in a row at missStreakTargetId without a hit on it…
  let missStreakTargetId: string | null = null;
  const missSpot = { x: 0, z: 0 };           // …all fired from within MISS_SPOT_M of this spot
  let missLastShotS = -Infinity;
  let missVerdicts = 0;                      // probe-visible count of spots given up for their misses
  let pressPickS = -Infinity;                // when the press point was last picked…
  let pressReachByS = Infinity;              // …and the time it must be reached by (PRESS_REACH_SLACK_S)
  let pressUnreached = 0;                    // probe-visible count of press points given up unreached
  let flankLaneCheckS = -Infinity;
  let flankLaneClear = false;                // the flank exemption's gun-to-hull lane at the last check
  // round 62 pacing: the search for a lost enemy (beginSearchLeg / updateSearchLeg)
  let searching = false;                     // the search runs: its leg's route is in the waypoints, unless displaced
  // when another owner's route took the leg's waypoints (claimWaypoints; round 2, U16); -1 while the leg drives its own
  let searchDisplacedAtS = -1;
  let searchLegsDisplaced = 0;               // probe-visible count of legs another owner's route displaced
  let searchKind = '';                       // probe-visible: sector | seen | objective | sweep | wide | direct
  const searchGoal = { x: 0, z: 0 };
  let searchLegs = 0;                        // probe-visible count of legs begun
  let searchFailures = 0;                    // legs ended without contact since contact was last held
  let searchLegStartS = -1;
  let searchLegBudgetS = 0;
  let searchLegStartDistM = 0;               // straight-line distance to the goal when the leg began
  let searchStrikesAtStart = 0;
  let searchSweepIndex = 0;                  // rotates the sweep bearings across legs
  let searchNextCheckS = -1;
  let strikeEvents = 0;                      // monotonic count of stuck strikes (stuckStrikes itself is reset)
  let colliderStops = 0;                     // probe-visible count of collider stops backed off (COLLIDER_STOP_MPS)
  // round 62 pacing: the ammunition economy — expected hit chance, the HE fallback's worth, the empty rack
  let heWorth = false;                       // the HE fallback round would burst for HE_SPLASH_WORTH_HP or more
  let heBurstBest = 0;                       // best surface-burst estimate of the HE slot in the last probe pass
  let heBurstHFrac = 0.5;                    // the zone that estimate was made on: the fallback round is laid there
  let heBurstLatFrac = 0;
  let hitChance = 1;                         // expected hit chance of the current lay (tier error + dispersion)
  let conserving = false;                    // holding fire at a bot / passive target the lay is unlikely to hit
  let conserveHolds = 0;                     // probe-visible count of ticks a loaded gun held fire to conserve
  let emptyRack = false;
  let rackSpentT = 0;                        // the spent-rack dwell against rackDwellId (see updateSpentRack)
  let rackDwellId: string | null = null;
  let rackSpentId: string | null = null;     // the target the rack was last found unable to hurt…
  let rackSpentUntilS = -1;                  // …until this sim second
  let rackSpentVerdicts = 0;                 // probe-visible count
  // the on-objective shift (see OBJECTIVE_SHIFT_DWELL_S)
  let cannotFightT = 0;
  const objectiveShiftPoint = { x: 0, z: 0 };
  let objectiveShifting = false;
  let objectiveShifts = 0;                   // probe-visible count
  // the zone's hold point (see ZONE_HOLD_RINGS_M), kept for the zone centre it was found for
  const zoneHold = { x: 0, z: 0 };
  let zoneHoldForX = NaN, zoneHoldForZ = NaN;
  let zoneHoldMoves = 0;                     // probe-visible count of zone centres held from ground beside them
  let missionReleaseUntilS = -1;             // a blocked mission route has released the hull until then
  let missionReleases = 0;                   // probe-visible count
  // another level (see ELEVATION_LOCK_S)
  let elevationLockT = 0;
  let levelRouting = false;
  let levelRouteTargetId: string | null = null;
  let levelRouteUntilS = -1;
  let levelRouteStrikes = 0;
  let levelRoutes = 0;                       // probe-visible count
  let levelRoutesSuperseded = 0;             // probe-visible count of level routes another owner's waypoints ended
  let unbearableId: string | null = null;    // the target no gun angle or route reaches…
  let unbearableUntilS = -1;                 // …until this sim second
  let unbearableVerdicts = 0;                // probe-visible count
  const levelGoal = { x: 0, z: 0, y: 0 };
  const enemyScratch: AiEntity[] = [];
  let ramming = false;
  let ramRuns = 0;                           // probe-visible count of ram runs begun
  let lastRun = false;                       // the run under way is the last run (see EMPTY_RETIRE_M)…
  let lastRuns = 0;                          // …and the probe-visible count of them
  let ramCommitUntilS = -1;
  let ramBackoffUntilS = -1;                 // a stalled run backs off for the next run-up
  let ramCapMps = Infinity;                  // the run's closing-speed cap (see RAM_FINISH_MARGIN)
  let ramLineCheckS = -Infinity;
  let ramLineClear = false;                  // the straight line to the rammed hull at the last check
  let ramContactUntilS = -1;                 // the run touched the hull: its motion until then is our push…
  let ramContactId: string | null = null;    // …on this hull
  const ramPoint = { x: 0, z: 0 };
  // geometry-hard blocked commit → follow the authored lane a while
  let laneFallbackUntilS = -1;
  // starved trigger + clear ray → forced clean halt (settled-shot window)
  let settleUntilS = -1;
  let settleStreak = 0;
  let settleCdUntilS = -1;
  // A friendly holding the shell corridor is a maneuver problem, not a reason
  // to shoot through them or stare forever. Sustained blocks trigger a short
  // lateral firing-lane relocation shared by both teams.
  let friendlyBlockT = 0;
  let friendlyBlockCount = 0;
  let friendlyLaneMoves = 0;
  let friendlyLaneRetryS = -Infinity;        // a lane search that found nothing waits until then (FRIENDLY_LANE_RETRY_S)
  let friendlyLaneSearches = 0;              // probe-visible count of lane searches run
  let lastFriendlyRisk: FriendlyFireRisk | null = null;
  let underFire: AiEntity | null = null; // shooter revealed by hitting us/a teammate
  let underFireUntilS = -Infinity; // reaction window end (sim seconds)
  let directlyUnderFire = false;
  // Aim solution (updated by probes at PROBE_INTERVAL_S).
  let aimHFrac = 0.48;
  let aimLatFrac = 0;
  let chosenSlot = 0;
  let cachedPenRatio = 1;
  let penGateOk = true;

  // Persistent aim error (resampled periodically and after every shot result).
  let errYawRad = 0;
  let errPitchRad = 0;
  let targetTrackLagS = 0;
  let targetLeadScale = 1;
  // Blind-fire spread (camo_spotting r5) — see resampleAimError.
  let blindYawRad = 0;
  let blindPitchRad = 0;
  let playerYawRad = 0;
  let playerPitchRad = 0;

  // Timers (count down with dt).
  let losTimer = rng() * LOS_INTERVAL_S;     // stagger AI work across ticks
  let probeTimer = rng() * PROBE_INTERVAL_S;
  let coverTimer = 0;
  let errTimer = 0;
  let obstacleTimer = 0;

  // Formation deconfliction is a movement authority, not a cosmetic steer
  // nudge. It survives route/unstick logic and is exposed to headless soaks.
  let allyYielding = false;
  let allyAvoidingId: string | null = null;
  let allyClosestM = Infinity;
  let allyYieldT = 0;
  let allyDeadlockT = 0;
  let allyEmergencyActive = false;
  let allyEmergencyStops = 0;
  let allyReverseEscapes = 0;
  let allyEscapeUntilS = -1;
  let allyEscapeSteer = 0;
  let trafficDetourUntilS = -1;
  let trafficDetourStage = 0;
  let trafficDetourAllyId: string | null = null; // the parked ally the committed passing path goes round
  const trafficNear = { x: 0, z: 0 }, trafficFar = { x: 0, z: 0 };
  // the bounded yield (see updateAllyHold): time held behind a parked ally, where the hold began, give-ways
  let allyHoldT = 0;
  let allyHoldLastS = -Infinity;
  const allyHoldAnchor = { x: 0, z: 0 };
  let allyHoldGiveWays = 0;

  // Stuck / gun-limit recovery.
  let lowSpeedT = 0;
  let slopeBlockT = 0;
  let unstickUntilS = -1;
  let unstickSteer = 1;
  // PROGRESS-based stuck sensing: `state.speed` is the DRIVETRAIN speed and
  // stays high while the collision pushback exactly cancels the motion
  // against a wall/rock — the old |speed|<0.3 test never fired and bots
  // ground against the first obstacle on their opening push for the whole
  // battle (r7 dead-air root cause). Track actual displacement instead.
  let progX = entity.state.pos.x;
  let progZ = entity.state.pos.z;
  let progressRate = 2; // m/s EMA of real displacement
  let stuckStrikes = 0; // consecutive unstick cycles without real progress
  let freeMoveT = 0;    // r7: sustained-free-movement clock (strike clearing)
  // Blocked-route detour: after repeated strikes the straight line is a
  // wall/rock face — drive at a sideways-offset ghost target for a few
  // seconds (side flips on the next strike) so the route bends around the
  // blocker instead of ramming it forever.
  let detourUntilS = -1;
  let detourSide = 1;
  let gunLimitT = 0;
  let nudgeUntilS = -1;
  let arcLimitedT = 0;              // gun pinned at an elevation/depression stop
  let arcScoot = false;             // the running scoot leg is the arc limit's: it owns the hull (see LEG_DEAD_M)
  // the back-up or relocation leg under way (see LEG_DEAD_M): its kind (0 none, 1 a back-up, 2 a scoot leg), where it
  // began, the travel it tries (a unit vector) and whether the scoot drive has run it
  let legKind = 0;
  const leg = { x: 0, z: 0, yaw: 0, atS: -Infinity, dirX: 0, dirZ: 0, driven: false };
  let deadLegs = 0;                 // probe-visible count of legs that went nowhere
  const blockedTravel = { x: 0, z: 0, untilS: -Infinity }; // the last dead leg's travel, kept out of the next legs
  // STALEMATE BREAKER (controls_gunnery r5): mid-battle enemy fire rate
  // collapsed to 1-2 shells/10 s (bots posturing in patrol/seekCover with
  // live contacts). Track the last time the trigger was actually pulled;
  // a long silent stretch WITH a contact forces a vantage push and
  // suspends cover-seeking for STALEMATE_PUSH_S.
  let lastFiredAtS = 0;
  let pressUntilS = -1;
  // ---- commander orders (game/jevCommander.ts) ----
  let order: AiOrder | null = null;
  let ordersTaken = 0;                       // probe-visible count of orders taken
  const orderActive = (): boolean => order !== null && nowS < order.untilS;
  let dispGateT = 0; // time spent otherwise-ready but dispersion-gated (r5)
  // coverIQ hesitation decays over the battle so late-game bots commit
  // instead of endlessly rolling hull-down/cover searches between shots.
  // BATTLE-AI r7: role-scaled — snipers/flankers duck between shots more
  // (reload discipline), brawlers hold the line they pushed.
  const effCoverIQ = () => {
    if (nowS < pressUntilS) return 0;
    const classic = clamp(tier.coverIQ * tune.cover, 0, 1) * clamp(1.15 - nowS / 240, 0.35, 1) * doctrineOf().coverScale;
    if (!orderActive()) return classic;
    // a holding posture and a high threat read both raise the cover discipline
    let iq = classic;
    if (order!.posture === 'hold') iq = Math.min(1, iq * 1.25);
    if (order!.threat >= 2.5) iq = Math.min(1, iq * 1.3);
    return iq;
  };

  const scanPhase = rng() * TAU;             // idle turret sweep phase
  // r4: per-controller vantage fan bias — clustered bots hunting the same
  // contact used to fan identical bearings, converge on one candidate and
  // wedge against each other at full throttle (probe: thr=1.0, spd=0.1).
  const vantageBias = (rng() - 0.5) * 0.9;
  let obstacles = deps.getObstacles();
  const nearbyObstacles: AiObstacle[] = [];
  // (the Rust lane, step 4: the clearance loops were ~4 % of a 16 v 16 step) the world kernels' clearance walk, when the
  // obstacle grid carries it: the loops below then read only the records the kernel finds within their margin, in the
  // grid's order, keep their own tests of a record's state and stop where they always did (collision.ts ClearanceScan)
  const clearanceScan = (deps.queryObstacles as Partial<ObstacleQuery> | null | undefined)?.clearance ?? null;
  let nowS = 0;                              // last timeS seen by update()
  let hullNowS = 0;                          // the hull's own clock at that update (update's hullTimeS; 275)

  resampleAimError();

  // ---- helpers -------------------------------------------------------------

  function resampleAimError() {
    const m = tier.aimErrMult;
    const extra = Math.sqrt(Math.max(0, m * m - 1));
    // Fully-aimed sigma in radians: baseAccuracy is 2σ @ 100 m (§3.5.1 lock).
    const sigma = ((spec.gun.baseAccuracy / 2) / 100) * extra;
    errYawRad = gauss(rng) * sigma;
    errPitchRad = gauss(rng) * sigma;
    targetTrackLagS = Math.max(0.02,
      tier.trackLagS * (0.72 + rng() * 0.56));
    targetLeadScale = clamp(1 + gauss(rng) * tier.leadSigma, 0.55, 1.35);
    // camo_spotting r5: blind-fire spread — shelling a REMEMBERED muzzle
    // position is area fire, not a lay on a seen hull. Sampled separately
    // (additive with the tier error) because the hard tier's aimErrMult of
    // 1.0 makes the tier sigma exactly zero; ~10 mrad yaw / 6 mrad pitch
    // puts a 2.5 m sigma on a 250 m blind shot — real suppression, not a
    // laser.
    blindYawRad = gauss(rng) * 0.010;
    blindPitchRad = gauss(rng) * 0.006;
    playerYawRad = gauss(rng) * 0.0045;
    playerPitchRad = gauss(rng) * 0.0030;
    // Hold one imperfect estimate long enough to read as a human correction,
    // not per-frame aim jitter or omniscient tracking.
    errTimer = 1.8 + rng() * 1.25;
  }

  function aliveEnemies(): AiEntity[] {
    const list = deps.getEnemies();
    if (unbearableId === null) return list; // filtered inline at use sites to avoid allocation
    // a target on a level no gun angle or route reaches is out of the ranking while the verdict lasts
    enemyScratch.length = 0;
    for (let i = 0; i < list.length; i++) if (list[i].id !== unbearableId) enemyScratch.push(list[i]);
    return enemyScratch;
  }

  function enemyAlive(e: AiEntity | null | undefined): e is AiEntity {
    return !!e && e !== entity && (e.team == null || entity.team == null || e.team !== entity.team)
      && e.modeActive !== false && (!e.combat || !e.combat.destroyed);
  }

  const focusCounts = new Map<string, number>();
  function refreshFocusCounts() {
    focusCounts.clear();
    if (!getAllies) return;
    const friends = getAllies();
    for (let i = 0; i < friends.length; i++) {
      if (friends[i] === entity || friends[i]?.combat?.destroyed) continue;
      const ctl = (friends[i] as ControllerOwnedEntity | undefined)?.aiCtl;
      const id = ctl && ctl.targetId;
      if (id) focusCounts.set(id, (focusCounts.get(id) || 0) + 1);
    }
  }

  // Fire-team allocation: one ally already laying on a target is a signal to
  // cover the other lane, not to dog-pile the same hull. This removes the
  // two-volley snowball that ended small-team matches in under two minutes.
  // A bot still returns fire immediately and can finish its own target.
  function focusWeight(e: AiEntity | null | undefined): number {
    if (!e) return 1;
    const focus = focusCounts.get(e.id) || 0;
    // pack fire (doctrine.packFire): every friend already on the hull draws this one to it instead
    const pack = doctrineOf().packFire;
    if (pack > 0) return 1 / (1 + pack * focus);
    if (focus === 1) return 1.35;
    if (focus === 2) return 1.7;
    if (focus === 3) return 2.05;
    if (focus >= 4) return 2.4;
    return 1;
  }

  /** Line of sight between two eye points via the world raycast. */
  function hasLos(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
  ): boolean {
    _vA.set(ax, ay, az);
    _vB.set(bx - ax, by - ay, bz - az);
    const dist = _vB.length();
    if (dist < 1e-3) return true;
    _vB.multiplyScalar(1 / dist);
    const hit = deps.raycast(_vA, _vB, dist);
    return !hit || hit.dist > dist - 2.0;
  }

  function eyeY(e: AiEntity): number {
    return e.state.pos.y + e.spec.dims.heightM * EYE_FRAC;
  }

  function rememberPosition(candidate: AiEntity, timeS: number): void {
    lastSeen.x = candidate.state.pos.x;
    lastSeen.z = candidate.state.pos.z;
    lastSeenAtS = timeS;
  }

  function claimTarget(
    candidate: AiEntity,
    timeS: number,
    clearLine: boolean,
    remember: boolean,
  ): void {
    const changed = target !== candidate;
    target = candidate;
    losClear = clearLine;
    if (changed || clearLine) targetHiddenSinceS = clearLine ? Infinity : timeS;
    if (changed) {
      acquiredAtS = timeS;
      nonPenCount = 0;
      probeTimer = 0;
    }
    if (remember) rememberPosition(candidate, timeS);
  }

  function activeAggressor(timeS: number): AiEntity | null {
    if (underFire && timeS < underFireUntilS && enemyAlive(underFire)) return underFire;
    return null;
  }

  function tryAggressor(
    timeS: number,
    eyeX: number,
    eyeYPosition: number,
    eyeZ: number,
  ): boolean {
    const aggressor = activeAggressor(timeS);
    if (!aggressor || aggressor === target || aggressor.id === unbearableId) return false;
    // a rusher claims nothing beyond its claim range, the gun that hit it included: the hunt brings it closer
    if (entity.state.pos.distanceToSquared(aggressor.state.pos) > claimRangeSq()) return false;
    if (target && enemyAlive(target) && isVisibleToTeam(target)) {
      const current = target.state.pos;
      const currentClear = hasLos(eyeX, eyeYPosition, eyeZ, current.x, eyeY(target), current.z);
      if (currentClear && (!directlyUnderFire ||
          entity.state.pos.distanceToSquared(aggressor.state.pos) >
          Math.max(25 * 25, entity.state.pos.distanceToSquared(current) * 1.3))) return false;
    }
    const position = aggressor.state.pos;
    const seen = isVisibleToTeam(aggressor)
      && hasLos(eyeX, eyeYPosition, eyeZ, position.x, eyeY(aggressor), position.z);
    // bot philosophy r1: an unseen aggressor (even a repeat-firing player) is a
    // suspect — the hull turns onto the shot and seeks cover; it never becomes a
    // target to fire at until the team spots it.
    if (!seen) {
      noteSuspect(aggressor, timeS, false);
      return false;
    }
    claimTarget(aggressor, timeS, true, true);
    return true;
  }

  /** Keep a fight stable, but do not tunnel past a much closer visible hull. */
  function tryPrioritizeLocalThreat(enemies: AiEntity[], timeS: number,
    eyeX: number, eyeYPosition: number, eyeZ: number): boolean {
    if (!target) return false;
    const currentDistanceSq = entity.state.pos.distanceToSquared(target.state.pos);
    const localRange = timeS < deploymentUntil() ? Math.min(120, deploymentEngageM) : 120;
    let best: AiEntity | null = null;
    let bestPriority = Infinity;
    for (const candidate of enemies) {
      if (candidate === target || !enemyAlive(candidate) || !isVisibleToTeam(candidate)) continue;
      const distanceSq = entity.state.pos.distanceToSquared(candidate.state.pos);
      if (distanceSq > localRange * localRange || distanceSq >= currentDistanceSq * .36) continue;
      if (onObjective(target) && !onObjective(candidate) && distanceSq > 25 * 25) continue;
      const p = candidate.state.pos;
      const priority = targetPriority(candidate, distanceSq);
      if (priority >= bestPriority || !hasLos(eyeX, eyeYPosition, eyeZ, p.x, eyeY(candidate), p.z)) continue;
      best = candidate; bestPriority = priority;
    }
    if (!best) return false;
    claimTarget(best, timeS, true, true);
    return true;
  }

  function targetHealthFraction(candidate: AiEntity): number | null {
    const combat = candidate.combat;
    return combat?.maxHp ? combat.hp / combat.maxHp : null;
  }

  function tryPrioritizeWeakTarget(
    enemies: AiEntity[],
    timeS: number,
    eyeX: number,
    eyeYPosition: number,
    eyeZ: number,
  ): boolean {
    if (!target || !losClear) return false;
    const currentHealth = targetHealthFraction(target);
    if (currentHealth == null || currentHealth <= 0.4) return false;
    const currentPosition = target.state.pos;
    const currentDx = currentPosition.x - eyeX;
    const currentDz = currentPosition.z - eyeZ;
    const currentDistanceSq = currentDx * currentDx + currentDz * currentDz;
    for (let index = 0; index < enemies.length; index++) {
      const candidate = enemies[index];
      if (!candidate || candidate === target || !enemyAlive(candidate)) {
        continue;
      }
      const health = targetHealthFraction(candidate);
      if (health == null || health >= 0.25) continue;
      if ((focusCounts.get(candidate.id) || 0) >= 1 || !isVisibleToTeam(candidate)) continue;
      const position = candidate.state.pos;
      const dx = position.x - eyeX;
      const dz = position.z - eyeZ;
      if (dx * dx + dz * dz > currentDistanceSq * 1.3) continue;
      if (!hasLos(eyeX, eyeYPosition, eyeZ, position.x, eyeY(candidate), position.z)) {
        continue;
      }
      claimTarget(candidate, timeS, true, true);
      return true;
    }
    return false;
  }

  function refreshCurrentTarget(
    enemies: AiEntity[],
    timeS: number,
    eyeX: number,
    eyeYPosition: number,
    eyeZ: number,
  ): boolean {
    if (!target) return false;
    if (target.id === unbearableId) {
      // left alone (see ELEVATION_LOCK_S): its sighting is no chase point, so the search can begin at once
      target = null;
      losClear = false;
      lastSeenAtS = -Infinity;
      return false;
    }
    if (!enemyAlive(target)) {
      target = null;
      losClear = false;
      // round 62 pacing (Amberford seed 1): a dead target's last sighting is no chase point and no search goal
      // — the survivor drove 180 s back to where its kill had stood. Forgetting it also lets the search begin
      // at once instead of after the memory window.
      lastSeenAtS = -Infinity;
      return false;
    }
    // a close-claiming side (claimRangeM: the zombies) lets a target go once it is past the claim range's hold
    // (CLAIM_HOLD_SCALE): the hunt brings the hull back in rather than a long shot from where the target slipped away
    // (round 2: the zombies' engaged distance read 80-140 m against their 60 m claim)
    if (entity.state.pos.distanceToSquared(target.state.pos) > claimRangeSq() * CLAIM_HOLD_SCALE * CLAIM_HOLD_SCALE) {
      target = null;
      losClear = false;
      return false;
    }
    const position = target.state.pos;
    const visible = isVisibleToTeam(target);
    losClear = visible
      && hasLos(eyeX, eyeYPosition, eyeZ, position.x, eyeY(target), position.z);
    if (visible) rememberPosition(target, timeS);
    if (losClear) targetHiddenSinceS = Infinity;
    else if (targetHiddenSinceS === Infinity) targetHiddenSinceS = timeS;
    // (landmark-lanes-278, Horde wave 1 after landmarks-277) the team still spots it, but this hull has had
    // no line to it for HIDDEN_RETARGET_S: a spotted enemy in this hull's own line takes the slot (the scan's ranking); with
    // none, the hidden one stays the chase point and the vantage search moves the hull as before
    if (!losClear && timeS - targetHiddenSinceS >= HIDDEN_RETARGET_S
      && scanVisibleTarget(enemies, timeS, eyeX, eyeYPosition, eyeZ)) return true;
    // the rack is spent on this one: any other spotted enemy in sight takes the slot (the ranking puts it first)
    if (target.id === rackSpentId && scanVisibleTarget(enemies, timeS, eyeX, eyeYPosition, eyeZ)) return true;
    if (tryPrioritizeLocalThreat(enemies, timeS, eyeX, eyeYPosition, eyeZ)) return true;
    if (tryPrioritizeWeakTarget(enemies, timeS, eyeX, eyeYPosition, eyeZ)) return true;
    const memoryActive = timeS - lastSeenAtS <= TARGET_MEMORY_S;
    if (memoryActive) return true;
    target = null;
    return false;
  }

  /** True when the candidate stands on (or within OBJECTIVE_MARGIN_M of) this bot's mission objective. */
  function onObjective(candidate: AiEntity): boolean {
    const objective = getObjective ? getObjective() : null;
    if (!objective) return false;
    const dx = candidate.state.pos.x - objective.x;
    const dz = candidate.state.pos.z - objective.z;
    const reach = objective.radiusM + OBJECTIVE_MARGIN_M;
    return dx * dx + dz * dz <= reach * reach;
  }

  /**
   * Bot philosophy r1 target hierarchy (lower = better): mission objective →
   * closest → weakest. A lane an ally already covers reads farther — fire-team
   * allocation, then bucketed into TARGET_BAND_M bands so that inside one band
   * the weakest hull leads; the raw threat distance is the final tiebreak.
   */
  function targetPriority(candidate: AiEntity, distanceSq: number): number {
    const health = targetHealthFraction(candidate);
    const threatDistance = Math.sqrt(distanceSq) * focusWeight(candidate);
    const band = Math.floor(threatDistance / TARGET_BAND_M);
    // a target this rack has been found unable to hurt ranks after every other (see RACK_SPENT_S)
    return (candidate.id === rackSpentId ? 2e9 : 0) + (onObjective(candidate) ? 0 : 1e9) + band * 1e6
      + (health == null ? 1 : Math.max(0, Math.min(1, health))) * 1e5 + threatDistance;
  }

  function scanVisibleTarget(
    enemies: AiEntity[],
    timeS: number,
    eyeX: number,
    eyeYPosition: number,
    eyeZ: number,
  ): boolean {
    let best: AiEntity | null = null;
    let bestPriority = Infinity;
    const deploymentRangeSq = deploymentEngageM * deploymentEngageM;
    const deploymentUntilS = deploymentUntil();
    const claimSq = claimRangeSq();
    for (let index = 0; index < enemies.length; index++) {
      const candidate = enemies[index];
      if (!enemyAlive(candidate) || !isVisibleToTeam(candidate)) continue;
      const position = candidate.state.pos;
      const dx = position.x - eyeX;
      const dz = position.z - eyeZ;
      const distanceSq = dx * dx + dz * dz;
      if (timeS < deploymentUntilS && distanceSq > deploymentRangeSq) continue;
      if (distanceSq > claimSq) continue;
      const priority = targetPriority(candidate, distanceSq);
      if (priority >= bestPriority) continue;
      if (!hasLos(eyeX, eyeYPosition, eyeZ, position.x, eyeY(candidate), position.z)) {
        continue;
      }
      best = candidate;
      bestPriority = priority;
    }
    if (!best) return false;
    claimTarget(best, timeS, true, true);
    return true;
  }

  function nearestSpottedEnemy(enemies: AiEntity[], eyeX: number, eyeZ: number): AiEntity | null {
    let nearest: AiEntity | null = null;
    let nearestDistanceSq = Infinity;
    for (let index = 0; index < enemies.length; index++) {
      const candidate = enemies[index];
      if (!enemyAlive(candidate) || !isVisibleToTeam(candidate)) continue;
      const dx = candidate.state.pos.x - eyeX;
      const dz = candidate.state.pos.z - eyeZ;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq >= nearestDistanceSq) continue;
      nearest = candidate;
      nearestDistanceSq = distanceSq;
    }
    return nearest;
  }

  function tryEngagementWatchdog(
    enemies: AiEntity[],
    timeS: number,
    eyeX: number,
    eyeZ: number,
  ): void {
    if (timeS - lastEngagedS <= ENGAGE_WATCHDOG_S) return;
    const candidate = nearestSpottedEnemy(enemies, eyeX, eyeZ);
    if (!candidate) return;
    const dx = candidate.state.pos.x - eyeX;
    const dz = candidate.state.pos.z - eyeZ;
    const range = timeS < deploymentUntil() ? deploymentEngageM : roleEngageR();
    if (dx * dx + dz * dz >= range * range || dx * dx + dz * dz > claimRangeSq()) return;
    claimTarget(candidate, timeS, false, true);
    losBlockedT = Math.max(losBlockedT, 5);
  }

  /** A commander's target order: the named enemy, when it is alive and the team has it spotted, takes the slot. */
  function tryOrderedTarget(
    enemies: AiEntity[],
    timeS: number,
    eyeX: number,
    eyeYPosition: number,
    eyeZ: number,
  ): boolean {
    if (!orderActive() || !order!.targetId) return false;
    let candidate: AiEntity | null = null;
    for (let index = 0; index < enemies.length; index++) {
      if (enemies[index].id === order!.targetId) { candidate = enemies[index]; break; }
    }
    if (!candidate || !enemyAlive(candidate) || !isVisibleToTeam(candidate)) return false;
    const position = candidate.state.pos;
    const clearLine = hasLos(eyeX, eyeYPosition, eyeZ, position.x, eyeY(candidate), position.z);
    claimTarget(candidate, timeS, clearLine, true);
    if (!clearLine) losBlockedT = Math.max(losBlockedT, 5); // no line yet: the vantage search moves the hull
    return true;
  }

  function acquireTarget(timeS: number): void {
    const enemies = aliveEnemies();
    refreshFocusCounts();
    const position = entity.state.pos;
    const eyeX = position.x;
    const eyeYPosition = position.y + selfEyeM;
    const eyeZ = position.z;

    if (tryOrderedTarget(enemies, timeS, eyeX, eyeYPosition, eyeZ)) return;
    if (directlyUnderFire && tryAggressor(timeS, eyeX, eyeYPosition, eyeZ)) return;
    if (refreshCurrentTarget(enemies, timeS, eyeX, eyeYPosition, eyeZ)) return;
    if (scanVisibleTarget(enemies, timeS, eyeX, eyeYPosition, eyeZ)) return;
    if (tryAggressor(timeS, eyeX, eyeYPosition, eyeZ)) return;
    losClear = false;
    tryEngagementWatchdog(enemies, timeS, eyeX, eyeZ);
  }
  /**
   * Probe candidate aim zones on the current target with queryAimArmor +
   * estimatePenRatio; choose aim fractions and shell slot. Escalates from the
   * standard round to the special round, and to HE when nothing penetrates.
   */
  const probeResult = {
    score: -Infinity,
    ratio: 0,
    heightFraction: 0.48,
    lateralFraction: 0,
    slot: 0,
  };

  function resetProbeResult(): void {
    probeResult.score = -Infinity;
    probeResult.ratio = 0;
    probeResult.heightFraction = 0.48;
    probeResult.lateralFraction = 0;
    probeResult.slot = 0;
  }

  // Round 60 pacing (2026-09-24): the probe used to score hull zones the terrain hides. Two Copper Mesa bots at the
  // foot of the host's plateau probed the lower hull (ratio 14-21, gate open) and put 66 rounds into the rim in
  // front of it: the eye-to-eye LOS and the turret-top gun lane both cleared while the hull zones sat behind the
  // crest. A zone the shell cannot reach from the gun is not a zone. Visibility is cast once per candidate per
  // probe pass (cached across the shell slots); when the tier's whole set is masked the probe falls back to the
  // visible turret, and when that is masked too the round-48 probe-miss relocation moves the hull.
  const probeVisible = [0, 0, 0, 0, 0, 0, 0, 0]; // per candidate index: 0 unknown, 1 visible, -1 masked

  function probeCandidateVisible(
    index: number,
    candidateX: number,
    candidateY: number,
    candidateZ: number,
  ): boolean {
    if (probeVisible[index] !== 0) return probeVisible[index] > 0;
    const source = entity.state.pos;
    _vG.set(source.x, source.y + selfGunM, source.z);
    _vH.set(candidateX - _vG.x, candidateY - _vG.y, candidateZ - _vG.z);
    const distance = _vH.length();
    let visible = withinGunArc(detMath.atan2(_vH.y, detMath.hypot(_vH.x, _vH.z) || 1e-6));
    if (visible && distance > 1e-3) {
      _vH.multiplyScalar(1 / distance);
      const hit = deps.raycast(_vG, _vH, distance);
      visible = !hit || hit.dist > distance - 2.0; // the eye-LOS allowance for target-adjacent cover
    }
    probeVisible[index] = visible ? 1 : -1;
    return visible;
  }

  /** @returns true when the candidate zone is in the gun's reach (scored or not). */
  function evaluateProbeCandidate(
    slot: number,
    shell: DamageShellSpec,
    pose: ReturnType<typeof tankPoseFromState>,
    armor: ArmorModel,
    lateralX: number,
    lateralZ: number,
    heightFraction: number,
    lateralFraction: number,
    index: number,
  ): boolean {
    if (!target) return false;
    _probeLateral.x = lateralX;
    _probeLateral.z = lateralZ;
    const candidate = probeZonePoint(_vProbeZone, target.state.pos, target.spec.dims, _probeLateral, heightFraction,
      lateralFraction);
    if (!probeCandidateVisible(index, candidate.x, candidate.y, candidate.z)) return false;
    const distance = probeZoneRay(_vA, _vB, entity.state.pos, selfEyeM, candidate);
    if (distance < 1e-3) return true;
    const info = queryAimArmor(_vA, _vB, distance + 10, pose, armor);
    if (!info) return true;
    const ratio = estimatePenRatio(shell, distance, info);
    if (isHeClass(shell.type)) {
      // Round 62 pacing: what the HE fallback round is worth as a SURFACE BURST on this zone (damage.ts
      // applyHeSurfaceBurst: half the roll minus the armour stack's absorption). Urban seed 2's bots put ten HE
      // rounds into turret cheeks and mantlets for nothing; a round that bursts for less than
      // HE_SPLASH_WORTH_HP is kept for a side, a roof or a track.
      const burst = heSurfaceBurst(shell, info);
      if (burst > heBurstBest) {
        heBurstBest = burst;
        heBurstHFrac = heightFraction; // the fallback round is laid on THIS zone, not on centre mass (Alpine
        heBurstLatFrac = lateralFraction; // seed 0: eleven HE rounds into a turret cheek the lower plate had priced)
      }
    }
    const score = probeCandidateScore(ratio, slot, lateralFraction);
    if (score <= probeResult.score) return true;
    probeResult.score = score;
    probeResult.ratio = ratio;
    probeResult.heightFraction = heightFraction;
    probeResult.lateralFraction = lateralFraction;
    probeResult.slot = slot;
    return true;
  }

  function evaluateProbeSlot(
    slot: number,
    shell: DamageShellSpec,
    pose: ReturnType<typeof tankPoseFromState>,
    armor: ArmorModel,
    lateralX: number,
    lateralZ: number,
  ): void {
    if (!target) return;
    const candidates = PROBE_SETS[tier.probeLevel];
    let anyVisible = false;
    for (let i = 0; i < candidates.length; i++) {
      if (evaluateProbeCandidate(slot, shell, pose, armor, lateralX, lateralZ,
        candidates[i][0], candidates[i][1], i)) anyVisible = true;
    }
    if (!anyVisible) {
      evaluateProbeCandidate(slot, shell, pose, armor, lateralX, lateralZ,
        PROBE_TURRET_FALLBACK[0], PROBE_TURRET_FALLBACK[1], probeVisible.length - 1);
    }
  }

  function applyProbeResult(distance: number): void {
    const choice = chooseProbedShellSlot(spec.gun.shells, heSlot, probeResult, heBurstBest, distance,
      slotHasAmmo, firstAvailableSlot);
    if (choice.gateOpen) {
      aimHFrac = probeResult.heightFraction;
      aimLatFrac = probeResult.lateralFraction;
      chosenSlot = choice.slot;
      cachedPenRatio = probeResult.ratio;
      penGateOk = true;
      probeMiss = false;
      heWorth = false;
      return;
    }
    aimLatFrac = 0;
    heWorth = choice.heWorth;
    chosenSlot = choice.slot;
    penGateOk = false;
    if (probeResult.score > -Infinity) {
      aimHFrac = heWorth ? heBurstHFrac : 0.5;
      aimLatFrac = heWorth ? heBurstLatFrac : 0;
      cachedPenRatio = probeResult.ratio;
      probeMiss = false;
      return;
    }
    aimHFrac = 0.82;
    cachedPenRatio = 0;
    probeMiss = true;
  }

  function applyFixtureProbe(): void {
    aimHFrac = 0.48;
    aimLatFrac = 0;
    chosenSlot = firstAvailableSlot();
    cachedPenRatio = 1;
    penGateOk = chosenSlot >= 0;
    heWorth = false;
  }

  function runProbes(): void {
    if (!target) return;
    const armor = target.spec.armor;
    if (!armor) {
      applyFixtureProbe();
      return;
    }
    const lateral = probeLateralAxis(entity.state.pos, target.state.pos, _probeLateral);
    const lateralX = lateral.x;
    const lateralZ = lateral.z;
    const pose = tankPoseFromState(target.state);
    resetProbeResult();
    probeVisible.fill(0);
    heBurstBest = 0;
    heBurstHFrac = 0.5;
    heBurstLatFrac = 0;
    const distance = currentTargetDistance();
    let readyWeapon = false;
    for (let slot = 0; slot < spec.gun.shells.length; slot++) {
      if (slotHasAmmo(slot) && slotReloadS(slot) <= 1e-3) { readyWeapon = true; break; }
    }
    for (let slot = 0; slot < spec.gun.shells.length; slot++) {
      const shell = spec.gun.shells[slot];
      if (!shell || !probeReadsSlot(slotHasAmmo(slot), slotReloadS(slot), readyWeapon)) continue;
      evaluateProbeSlot(slot, shell, pose, armor, lateralX, lateralZ);
      if (probeStopsOnSlotZero(probeResult.ratio, probeResult.slot, distance)) break;
    }
    applyProbeResult(distance);
  }

  /**
   * Search the retreat ray (away from the target) for a crest position.
   * `full=false` → hull-down: hull covered, turret retains LOS.
   * `full=true`  → complete cover for reloading.
   * @returns {boolean} true if `out` was filled
   */
  function findCrest(out: Position2, full: boolean): boolean {
    if (!target) return false;
    const st = entity.state;
    const tp = target.state.pos;
    let ax = st.pos.x - tp.x, az = st.pos.z - tp.z;
    const al = detMath.hypot(ax, az) || 1;
    ax /= al; az /= al;
    return findCrestAlong(ax, az, tp.x, eyeY(target), tp.z, out, full);
  }

  /**
   * Crest search along a unit retreat direction (ax, az) with the threat's eye
   * at (lookX, lookY, lookZ): the reaction picker uses it for unseen shooters
   * (a bearing, no target) and for the reverse-to-cover pullback.
   */
  function findCrestAlong(
    ax: number,
    az: number,
    lookX: number,
    lookY: number,
    lookZ: number,
    out: Position2,
    full: boolean,
  ): boolean {
    const st = entity.state;
    const hSelf = spec.dims.heightM;
    for (let d = 3; d <= 27; d += 3) {
      const cx = st.pos.x + ax * d;
      const cz = st.pos.z + az * d;
      const hC = hf.getHeightAt(cx, cz);
      const h1 = hf.getHeightAt(cx - ax * 5, cz - az * 5);
      const h2 = hf.getHeightAt(cx - ax * 10, cz - az * 10);
      const crest = Math.max(h1, h2) - hC;
      if (full) {
        if (crest > hSelf * 0.9 + 0.3) { out.x = cx; out.z = cz; return true; }
      } else if (crest > hSelf * 0.45 && crest < hSelf * 0.95) {
        if (hasLos(cx, hC + selfEyeM, cz, lookX, lookY, lookZ)) {
          out.x = cx; out.z = cz; return true;
        }
      }
    }
    return false;
  }

  /**
   * Find a position with a clear sightline to lastSeen: candidates on two
   * rings around the contact point, nearest-to-self first. Writes `vantage`.
   * @returns {boolean} true when a sightline position was found
   */
  function scanVantageRing(
    centerX: number,
    centerZ: number,
    radius: number,
    baseAngle: number,
    firstIndex: number,
    count: number,
    angleStep: number,
    targetY: number,
  ): boolean {
    const st = entity.state;
    let bestDistanceSq = Infinity;
    let found = false;
    for (let offset = 0; offset < count; offset++) {
      const angle = baseAngle + (firstIndex + offset) * angleStep;
      const candidateX = centerX + detMath.sin(angle) * radius;
      const candidateZ = centerZ + detMath.cos(angle) * radius;
      if (vantageVetoed(candidateX, candidateZ)) continue;
      if (!reachableSpot(candidateX, candidateZ)) continue; // round 48 pacing: a vantage the hull can hold
      const candidateY = hf.getHeightAt(candidateX, candidateZ) + selfEyeM;
      if (!hasLos(
        candidateX, candidateY, candidateZ,
        lastSeen.x, targetY, lastSeen.z,
      )) continue;
      const dx = candidateX - st.pos.x;
      const dz = candidateZ - st.pos.z;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq >= bestDistanceSq) continue;
      bestDistanceSq = distanceSq;
      vantage.x = candidateX;
      vantage.z = candidateZ;
      found = true;
    }
    return found;
  }

  function findVantage(): boolean {
    const st = entity.state;
    const targetY = hf.getHeightAt(lastSeen.x, lastSeen.z) + 1.5;
    const bearing = detMath.atan2(lastSeen.x - st.pos.x, lastSeen.z - st.pos.z) +
      vantageBias;
    const nearRings = losBlockedT > 10 ? VANTAGE_WIDE_RINGS_M : VANTAGE_NEAR_RINGS_M;
    for (let i = 0; i < nearRings.length; i++) {
      if (scanVantageRing(
        st.pos.x, st.pos.z, nearRings[i], bearing, -3, 7, 0.35, targetY,
      )) return true;
    }
    const startAngle = rng() * TAU;
    for (let i = 0; i < VANTAGE_CONTACT_RINGS_M.length; i++) {
      if (scanVantageRing(
        lastSeen.x, lastSeen.z, VANTAGE_CONTACT_RINGS_M[i],
        startAngle, 0, 8, TAU / 8, targetY,
      )) return true;
    }
    return false;
  }

  function startFlank(timeS: number, forcedSide = 0): void {
    if (!target || !isVisibleToTeam(target)) return;
    const st = entity.state;
    const tp = target.state.pos;
    const dx = st.pos.x - tp.x, dz = st.pos.z - tp.z;
    const dist = detMath.hypot(dx, dz) || 1;
    const baseAng = detMath.atan2(dx, dz);            // bearing target → self
    let preferred = rng() < 0.5 ? 1 : -1;
    // Round 60: a hull already off the nose prefers the side whose first ring point lies further round toward the
    // rear (the symmetric front case keeps the random side; the RNG draw above stays for stream stability).
    const aspectPlus = Math.abs(wrapAngle(baseAng + 0.6 - target.state.yaw));
    const aspectMinus = Math.abs(wrapAngle(baseAng - 0.6 - target.state.yaw));
    if (Math.abs(aspectPlus - aspectMinus) > 0.2) preferred = aspectPlus > aspectMinus ? 1 : -1;
    // a commander's flank order names the side (+1 = the bot's left while it faces the target)
    if (forcedSide) preferred = forcedSide;
    // Round 48 pacing (2026-09-24): a flank ring drawn blind put Frosthollow's third point past the border
    // wall (z −525) and the other side's points on the west ridge's flank; the bot drove at them for three
    // 20 s windows and never changed the target's aspect. Score both sides by how many of the three points
    // lie inside the arena on ground the hull can hold and reach (reachableSpot), shrink the ring before
    // giving a side up, and keep the random side when the scores tie.
    let bestSide = preferred;
    let bestR = clamp(dist, 80, 200);
    let bestScore = -1;
    for (let s = 0; s < 2 && bestScore < 3; s++) {
      const side = s === 0 ? preferred : -preferred;
      const radii = [clamp(dist, 80, 200), clamp(dist * 0.7, 80, 200), 80];
      for (let k = 0; k < radii.length && bestScore < 3; k++) {
        let score = 0;
        for (let i = 0; i < 3; i++) {
          const a = baseAng + side * (0.6 + 0.6 * i);
          const x = tp.x + detMath.sin(a) * radii[k];
          const z = tp.z + detMath.cos(a) * radii[k];
          if (Math.max(Math.abs(x), Math.abs(z)) <= 470 && reachableSpot(x, z)) score++;
        }
        if (score > bestScore) { bestScore = score; bestSide = side; bestR = radii[k]; }
      }
    }
    for (let i = 0; i < 3; i++) {
      const a = baseAng + bestSide * (0.6 + 0.6 * i);  // 34°, 69°, 103° around the target
      flankPoints[i].x = clamp(tp.x + detMath.sin(a) * bestR, -470, 470);
      flankPoints[i].z = clamp(tp.z + detMath.cos(a) * bestR, -470, 470);
    }
    flankIndex = 0;
    flankUntilS = timeS + FLANK_TIMEOUT_S;
    setMode('flank');
  }

  /** Aspect angle between the target's nose and the bearing target→self. */
  function aspectAngle(): number {
    if (!target) return 0;
    const st = entity.state;
    const tp = target.state.pos;
    const bearing = detMath.atan2(st.pos.x - tp.x, st.pos.z - tp.z);
    return Math.abs(wrapAngle(bearing - target.state.yaw));
  }

  // ---- driving -------------------------------------------------------------

  /** Steer toward the first blocking obstacle's clear side; damp throttle. */
  function avoidObstacles(input: AiInput): void {
    const st = entity.state;
    const look = 6 + Math.abs(st.speed) * 1.5;
    const fx = detMath.sin(st.yaw), fz = detMath.cos(st.yaw);
    const px = st.pos.x + fx * look;
    const pz = st.pos.z + fz * look;
    const margin = spec.dims.widthM * 0.5 + 1.2;
    if (clearanceScan) {
      // (the kernels' walk: the records within the margin, bridge decks aside, in the grid's order)
      const walk = clearanceScan.begin(px - margin, pz - margin, px + margin, pz + margin);
      for (let o = clearanceScan.point(walk, px, pz, margin, CLEARANCE_SKIP_BRIDGE); o; o = clearanceScan.point(walk, px, pz, margin, CLEARANCE_SKIP_BRIDGE)) {
        if (!o.crushed && steerAroundObstacle(input, o, fx, fz)) return;
      }
      return;
    }
    const candidates = deps.queryObstacles
      ? deps.queryObstacles(px - margin, pz - margin, px + margin, pz + margin, nearbyObstacles)
      : obstacles;
    for (let i = 0; i < candidates.length; i++) {
      const o = candidates[i];
      if (o.crushed || o.kind === 'bridge') continue; // decks are road; edge safety owns parapets
      // gameplay_feel r6: felled crushables don't block
      if (!collisionClearanceContainsPoint(o as CollisionRecord, px, pz, margin)) continue;
      if (steerAroundObstacle(input, o, fx, fz)) return;
    }
  }

  /** An obstacle in the look-ahead (along (fx, fz)): driven through when it yields, else steered around (true). */
  function steerAroundObstacle(input: AiInput, o: AiObstacle, fx: number, fz: number): boolean {
    // BATTLE-AI r7: a CRUSHABLE in the lane is driven THROUGH, not around —
    // and with authority. The old ×0.6 damping (and the ease-in) parked
    // bots at 0.4 throttle against saplings forever, just under the
    // held-press crush threshold (coastal trace: spawn-exit wedge, 30 s at
    // spd 0). WoT hulls flatten small trees on the move. A pillbox is no
    // crushable to a hull (world/collision.ts hullYieldingRecord): around it.
    if (hullYieldingRecord(o)) {
      if (input.throttle > 0.05) input.throttle = Math.max(input.throttle, 0.7);
      return false;
    }
    const st = entity.state;
    const cx = (o.min[0] + o.max[0]) * 0.5 - st.pos.x;
    const cz = (o.min[2] + o.max[2]) * 0.5 - st.pos.z;
    const crossY = fz * cx - fx * cz;          // >0 → obstacle to the right
    input.steer = clamp(input.steer - Math.sign(crossY || 1) * 1.0, -1, 1);
    input.throttle *= 0.6;
    return true;
  }

  /**
   * Formation separation with deterministic right-of-way. It predicts
   * crossing traffic, gives a following tank responsibility for the gap,
   * makes one tank yield in head-on/crossing deadlocks, and performs a short
   * reverse escape only after both hulls have settled. The final guard runs
   * after stuck recovery so an unstick burst can never drive through an ally.
   */
  const allyRisk: AllyAvoidanceRisk = {
    ally: null,
    friends: [],
    along: 0,
    cross: 0,
    distance: Infinity,
    longSafe: 0,
    headingDot: 1,
    predictedCross: 0,
    inLane: false,
    ownRadius: 0,
    ownHalfWidth: 0,
    speed: 0,
    stoppingDistance: 0,
    motionSign: 1,
  };

  function decayAllyAvoidance(dt: number): void {
    allyYieldT = Math.max(0, allyYieldT - dt * 2);
    allyDeadlockT = Math.max(0, allyDeadlockT - dt * 2);
    allyEmergencyActive = false;
  }

  function considerAllyRisk(
    ally: AiEntity,
    fx: number,
    fz: number,
    look: number,
    ownHalfLength: number,
    bestScore: number,
  ): number {
    const st = entity.state;
    const rx = ally.state.pos.x - st.pos.x;
    const rz = ally.state.pos.z - st.pos.z;
    const distance = detMath.hypot(rx, rz);
    if (distance >= look) return bestScore;
    const along = rx * fx + rz * fz;
    const cross = fz * rx - fx * rz;
    const allyFx = detMath.sin(ally.state.yaw);
    const allyFz = detMath.cos(ally.state.yaw);
    const allyMotionSign = (ally.state.speed || 0) < -0.2 ? -1 : 1;
    const headingDot = fx * allyFx * allyMotionSign + fz * allyFz * allyMotionSign;
    const rvx = allyFx * (ally.state.speed || 0) - detMath.sin(st.yaw) * (st.speed || 0);
    const rvz = allyFz * (ally.state.speed || 0) - detMath.cos(st.yaw) * (st.speed || 0);
    const relativeSpeedSq = rvx * rvx + rvz * rvz;
    const closestT = relativeSpeedSq > 0.01
      ? clamp(-(rx * rvx + rz * rvz) / relativeSpeedSq, 0, FRIENDLY_SEPARATION_PREDICT_S)
      : 0;
    const predictedX = rx + rvx * closestT;
    const predictedZ = rz + rvz * closestT;
    const predictedAlong = predictedX * fx + predictedZ * fz;
    const predictedCross = fz * predictedX - fx * predictedZ;
    const allyHalfLength = (ally.spec.dims.hullLengthM || ally.spec.dims.lengthM || 6) * 0.5;
    const allyHalfWidth = (ally.spec.dims.widthM || 3) * 0.5;
    const longSafe = ownHalfLength + allyHalfLength + 2.2;
    const laneSafe = allyRisk.ownHalfWidth + allyHalfWidth + 1.6;
    const radialSafe = allyRisk.ownRadius + tankSafetyRadius(ally) * 0.74 + 1.4;
    const aheadRisk = along > -1 && along < look && Math.abs(cross) < laneSafe;
    const crossingRisk = closestT > 0 && predictedAlong > -longSafe &&
      detMath.hypot(predictedX, predictedZ) < radialSafe;
    if (!aheadRisk && !crossingRisk) return bestScore;
    const score = Math.min(
      aheadRisk ? Math.max(0, along) : Infinity,
      crossingRisk ? detMath.hypot(predictedX, predictedZ) + closestT * 2 : Infinity,
    );
    if (score >= bestScore) return bestScore;
    allyRisk.ally = ally;
    allyRisk.along = along;
    allyRisk.cross = cross;
    allyRisk.distance = distance;
    allyRisk.longSafe = longSafe;
    allyRisk.headingDot = headingDot;
    allyRisk.predictedCross = predictedCross;
    allyRisk.inLane = aheadRisk;
    return score;
  }

  function scanAllyRisk(input: AiInput): boolean {
    if (!getAllies) return false;
    const st = entity.state;
    // Braking/reversing input does not instantly reverse a moving hull.
    allyRisk.motionSign = Math.abs(st.speed) > 0.5
      ? Math.sign(st.speed) : input.throttle >= 0 ? 1 : -1;
    const forwardX = detMath.sin(st.yaw) * allyRisk.motionSign;
    const forwardZ = detMath.cos(st.yaw) * allyRisk.motionSign;
    allyRisk.speed = Math.abs(st.speed || 0);
    allyRisk.stoppingDistance = allyRisk.speed * allyRisk.speed /
      (2 * FRIENDLY_STOP_DECEL_MPS2);
    const look = FRIENDLY_SEPARATION_LOOK_M + allyRisk.stoppingDistance +
      allyRisk.speed * 0.8;
    allyRisk.friends = getAllies();
    allyRisk.ownRadius = tankSafetyRadius(entity) * 0.74;
    const ownHalfLength = (spec.dims.hullLengthM || spec.dims.lengthM || 6) * 0.5;
    allyRisk.ownHalfWidth = (spec.dims.widthM || 3) * 0.5;
    allyRisk.ally = null;
    let bestScore = Infinity;
    for (let i = 0; i < allyRisk.friends.length; i++) {
      const ally = allyRisk.friends[i];
      if (!ally || ally === entity || !ally.state || ally.modeActive === false ||
          (ally.combat && ally.combat.destroyed)) continue;
      bestScore = considerAllyRisk(
        ally, forwardX, forwardZ, look, ownHalfLength, bestScore,
      );
    }
    return allyRisk.ally !== null;
  }

  /** The committed passing path is going round this ally, and the ally is still stopped. */
  function passingStoppedAlly(best: AiEntity): boolean {
    return nowS < trafficDetourUntilS && best.id === trafficDetourAllyId && Math.abs(best.state.speed || 0) <= 1;
  }

  function applyAllySteering(input: AiInput): boolean {
    const best = allyRisk.ally;
    if (!best) return false;
    allyAvoidingId = best.id;
    allyClosestM = allyRisk.distance;
    const headOn = allyRisk.headingDot < -0.25;
    // Human drivers cannot participate in our deterministic bot ID handshake.
    const hasPriority = !best.isPlayer && String(entity.id) < String(best.id);
    // Exactly one hull of a pair yields (268, item 10b): in a pair going the same way the one behind, whatever the ids; a
    // crossing or head-on meeting goes by the ids. `following || !hasPriority` let both yield (a follower with the
    // priority yielded as a follower, the hull ahead on the ids), and the pair stood: Infected, Badlands seed 2, a T-55A
    // and a BMP-2 each yielding to the other about 13 s. Both hulls judge the pair in one frame (item 10, the director's
    // gate: Steppe seed 7 and Coastal seed 8, a hull pivoting in place and the one beside it each yielded to the other,
    // each reading the other ahead along its OWN heading): the same way is the two motion headings within 57 degrees, and
    // behind is behind along their sum, so of the two exactly one is behind (ai.allyYield.selftest builds both cases).
    const st = entity.state, other = best.state;
    const ownSign = (st.speed || 0) < -0.2 ? -1 : 1, otherSign = (other.speed || 0) < -0.2 ? -1 : 1;
    const ox = detMath.sin(st.yaw) * ownSign, oz = detMath.cos(st.yaw) * ownSign;
    const ax = detMath.sin(other.yaw) * otherSign, az = detMath.cos(other.yaw) * otherSign;
    const ahead = (other.pos.x - st.pos.x) * (ox + ax) + (other.pos.z - st.pos.z) * (oz + az);
    const mustYield = ox * ax + oz * az > 0.55 ? ahead > 0 || (ahead === 0 && !hasPriority) : !hasPriority;
    allyYielding = mustYield;
    // The committed passing path already steers round this ally. An evasive nudge on top of it cancelled the
    // detour's pivot (Cinder Junction 7v7 seed 72839: the detour's -1 plus the head-on +1 left the hull at 0 for
    // 239 s behind the idle host). The speed cap and the emergency stop still apply to it and to everyone else.
    if (passingStoppedAlly(best)) return mustYield;
    const side = headOn ? 1 : Math.sign(
      (Math.abs(allyRisk.predictedCross) > 0.2
        ? -allyRisk.predictedCross : -allyRisk.cross) ||
      (hasPriority ? -1 : 1));
    input.steer = clamp(input.steer + side * (headOn ? 1.0 : 0.9), -1, 1);
    claimRecoveryTurn('allySwerve', input.steer);
    return mustYield;
  }

  function aftCorridorClear(): boolean {
    const st = entity.state;
    const backX = -detMath.sin(st.yaw);
    const backZ = -detMath.cos(st.yaw);
    for (let i = 0; i < allyRisk.friends.length; i++) {
      const other = allyRisk.friends[i];
      if (!other || other === entity || !other.state || other.modeActive === false ||
          (other.combat && other.combat.destroyed)) continue;
      const relativeX = other.state.pos.x - st.pos.x;
      const relativeZ = other.state.pos.z - st.pos.z;
      const along = relativeX * backX + relativeZ * backZ;
      const cross = backZ * relativeX - backX * relativeZ;
      if (along > 0 && along < 10 && Math.abs(cross) < allyRisk.ownHalfWidth + 2.4) {
        return false;
      }
    }
    return !findBlockingObstacle(st.pos.x, st.pos.z, backX, backZ, 8,
      (spec.dims.widthM || 3) * 0.5 + 1) &&
      terrainSafety.corridorSafe(entity, st.yaw, -8) &&
      (!liquidSafe || liquidSafe(st.pos.x, st.pos.z, st.yaw, -8));
  }

  /**
   * Too close to turn in place: a pivot sweeps the hull's corners round its centre, so the gap must hold both
   * hulls' half-diagonals. Inside it the reverse escape, not a pivot onto a passing path, opens the gap.
   */
  function allyTooCloseToPivot(best: AiEntity): boolean {
    const own = spec.dims, other = best.spec.dims;
    const ownHalfDiagonal = detMath.hypot((own.hullLengthM || own.lengthM || 6) * 0.5, (own.widthM || 3) * 0.5);
    const allyHalfDiagonal = detMath.hypot((other.hullLengthM || other.lengthM || 6) * 0.5, (other.widthM || 3) * 0.5);
    const gap = detMath.hypot(best.state.pos.x - entity.state.pos.x, best.state.pos.z - entity.state.pos.z);
    return gap < ownHalfDiagonal + allyHalfDiagonal + 0.5;
  }

  function resolveAllyEmergency(input: AiInput, dt: number, mustYield: boolean, timeS: number): boolean {
    const best = allyRisk.ally;
    if (!best) return false;
    const longitudinalGap = allyRisk.along - allyRisk.longSafe;
    // The nose-to-nose gap is a lane rule: a hull that will pass beside this one (a crossing risk outside the
    // lane) keeps the radial guard and the speed cap, but an along-gap stop on it froze both hulls of a
    // side-by-side pass in a stop-and-go loop (each stop ends the predicted crossing, each restart re-arms it).
    const emergency = allyRisk.distance < allyRisk.ownRadius +
      tankSafetyRadius(best) * 0.74 + 0.55 ||
      (allyRisk.inLane && allyRisk.along > 0 && longitudinalGap < 0.8);
    if (!emergency) return false;
    if (!allyEmergencyActive) allyEmergencyStops++;
    allyEmergencyActive = true;
    input.throttle = 0;
    input.brake = allyRisk.speed > 0.45;
    allyDeadlockT += allyRisk.speed < 0.7 ? dt : 0;
    // a committed passing path round this ally turns the hull in place here: no reverse escape out of it
    // while there is room to turn
    const passing = passingStoppedAlly(best) && !allyTooCloseToPivot(best);
    if (mustYield && !passing && allyDeadlockT > 0.9 && allyRisk.speed < 0.45 &&
        aftCorridorClear()) {
      // A one-frame reverse impulse was immediately overwritten by the
      // waypoint driver. Commit briefly, but recheck the rear every tick.
      allyEscapeUntilS = timeS + 1.25;
      allyEscapeSteer = -Math.sign(input.steer || 1);
      input.throttle = -0.42;
      input.steer = allyEscapeSteer;
      input.brake = false;
      claimRecoveryTurn('allyEscape', input.steer);
      allyReverseEscapes++;
      allyDeadlockT = 0;
    }
    return true;
  }

  function applyAllySpeedCap(input: AiInput, mustYield: boolean): void {
    const best = allyRisk.ally;
    if (!best) return;
    allyEmergencyActive = false;
    const stopBuffer = allyRisk.stoppingDistance + allyRisk.longSafe;
    let cap = allyRisk.along < stopBuffer ? 0.1
      : allyRisk.along < stopBuffer + 8 ? 0.32 : 0.58;
    if (!mustYield) cap = Math.max(cap, 0.38);
    if (mustYield && allyRisk.along > 0 && allyRisk.along < stopBuffer &&
        allyRisk.speed > 1.5) {
      input.throttle = 0;
      input.brake = true;
      return;
    }
    const closing = Math.max(0, allyRisk.speed -
      Math.max(0, Math.abs(best.state.speed || 0) * allyRisk.headingDot));
    if (allyRisk.motionSign > 0) {
      input.throttle = Math.min(input.throttle, Math.max(0.06, cap - closing * 0.035));
      return;
    }
    input.throttle = Math.max(input.throttle, -Math.max(0.08, cap * 0.7));
  }

  function trafficLegSafe(x: number, z: number, tx: number, tz: number): boolean {
    const distance = detMath.hypot(tx - x, tz - z);
    const yaw = detMath.atan2(tx - x, tz - z);
    return !findBlockingObstacle(x, z, detMath.sin(yaw), detMath.cos(yaw), distance,
      (spec.dims.widthM || 3) * .5 + 1) &&
      Number.isFinite(terrainLineCost(x, z, terrainSafety.surfaceY(x, z), detMath.sin(yaw), detMath.cos(yaw))) &&
      (!liquidSafe || liquidSafe(x, z, yaw, distance));
  }

  /**
   * The committed passing path round a stopped ally: a leg sideways off the line to it, then a leg past it, both
   * checked against solid cover, terrain and water. It starts once the bot has yielded to the ally for 1.25 s or
   * has stood in the emergency gap behind it, with room to turn, for half the reverse escape's dwell: for a parked
   * hull the passing path, not a reverse escape that re-approaches the same hull, is the answer. The legs lie on
   * the line from the bot to the ally, so a hull an escape left angled off that line still passes beside the ally.
   * `wide` (the bounded yield's give-way, see updateAllyHold) tries the wider lanes of TRAFFIC_DETOUR_WIDE_EXTRA_M.
   */
  function startTrafficDetour(timeS: number, wide = false): boolean {
    const best = allyRisk.ally;
    if (!best || Math.abs(best.state.speed) > 1 || allyRisk.speed > 3) return false;
    if (!wide && allyYieldT < 1.25 &&
        (!allyYielding || allyDeadlockT < 0.45 || allyTooCloseToPivot(best))) return false;
    const st = entity.state;
    let ux = best.state.pos.x - st.pos.x, uz = best.state.pos.z - st.pos.z;
    const gap = detMath.hypot(ux, uz) || 1;
    ux /= gap; uz /= gap;
    const base = (spec.dims.widthM + best.spec.dims.widthM) * .5 + 5;
    const preferred = Math.sign(-allyRisk.cross || 1);
    const lanes = wide ? TRAFFIC_DETOUR_WIDE_EXTRA_M.length : 1;
    for (let lane = 0; lane < lanes; lane++) {
      const width = base + (wide ? TRAFFIC_DETOUR_WIDE_EXTRA_M[lane] : 0);
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? preferred : -preferred;
        const nx = st.pos.x + uz * width * side, nz = st.pos.z - ux * width * side;
        const advance = gap + allyRisk.longSafe + 6;
        const tx = nx + ux * advance, tz = nz + uz * advance;
        if (!trafficLegSafe(st.pos.x, st.pos.z, nx, nz) || !trafficLegSafe(nx, nz, tx, tz)) continue;
        trafficNear.x = nx; trafficNear.z = nz;
        trafficFar.x = tx; trafficFar.z = tz;
        trafficDetourStage = 0;
        trafficDetourUntilS = timeS + 24;
        trafficDetourAllyId = best.id;
        allyEscapeUntilS = -1;
        return true;
      }
    }
    return false;
  }

  /** The committed passing path's parked ally stands too near this hull to turn beside it (see allyTooCloseToPivot). */
  function parkedAllyTooCloseToPivot(): boolean {
    if (!trafficDetourAllyId || !getAllies) return false;
    const friends = getAllies();
    for (let i = 0; i < friends.length; i++) {
      if (friends[i]!.id === trafficDetourAllyId) return allyTooCloseToPivot(friends[i]!);
    }
    return false;
  }

  function driveTrafficDetour(input: AiInput, timeS: number): void {
    if (timeS >= trafficDetourUntilS) return;
    const st = entity.state;
    let point = trafficDetourStage === 0 ? trafficNear : trafficFar;
    if (detMath.hypot(point.x - st.pos.x, point.z - st.pos.z) < 2) {
      if (trafficDetourStage === 1) { trafficDetourUntilS = -1; return; }
      trafficDetourStage = 1;
      point = trafficFar;
    }
    const error = wrapAngle(detMath.atan2(point.x - st.pos.x, point.z - st.pos.z) - st.yaw);
    input.steer = clamp(error * 2.2, -1, 1);
    input.throttle = Math.abs(error) < .45 ? .65 : 0;
    input.brake = Math.abs(error) >= .45 && Math.abs(st.speed) > .5;
    // a side that rolls its escapes (doctrine rollingEscapes) turns onto the leg under way, save beside a parked hull
    // too near to turn by (263: the infected's pivots onto a passing leg stood them 2-3 s in a fight); the allied
    // avoidance after it still brakes for that hull
    if (input.throttle === 0 && doctrineOf().rollingEscapes && !parkedAllyTooCloseToPivot()) {
      input.throttle = JOCKEY_DRIVE.rollThrottle;
      input.steer = clamp(input.steer, -JOCKEY_DRIVE.rollSteer, JOCKEY_DRIVE.rollSteer);
      input.brake = false;
    }
    // the pivot onto a leg turns the hull in place like faceYaw: only the legs themselves are drive intent, or the
    // low-speed watchdog reads a 2-3 s pivot as a wedge and reverses the hull out of its own passing path
    driveIntent = input.throttle > 0;
  }

  /**
   * The bounded yield. A hold begins on a tick the drive wants to move but yields to a parked ally (a reverse
   * escape from one counts) and its clock runs until the hull is ALLY_HOLD_CLEAR_M from where it began or nothing
   * has held it for ALLY_HOLD_FORGET_S, so an escape that backs off and re-approaches the same hull stays one
   * hold. At ALLY_HOLD_LIMIT_S the yield gives way: the passing path and the escape in hand are dropped for a
   * passing path on a wider lane (backing straight off first when the hulls are too close to turn), and with
   * none safe the shared stuck escalation takes over, its side flipped away from the parked hull and the reverse
   * burst swinging the bow that way. Each further hold is another strike, so a lane the parked hull closes ends
   * in the pocket escape and the search's next goal.
   */
  function updateAllyHold(dt: number, timeS: number, held: boolean): void {
    const st = entity.state;
    if (allyHoldT > 0 && (timeS - allyHoldLastS > ALLY_HOLD_FORGET_S ||
        detMath.hypot(st.pos.x - allyHoldAnchor.x, st.pos.z - allyHoldAnchor.z) > ALLY_HOLD_CLEAR_M)) allyHoldT = 0;
    const holding = held && driveIntent;
    // a rusher's hold is one unbroken stand behind a stopped ally (RUSH_DRIVE.allyHoldS): any tick it is not held ends it
    const rush = doctrineOf().rush;
    if (rush && !holding) allyHoldT = 0;
    if (holding) {
      if (allyHoldT === 0) {
        allyHoldAnchor.x = st.pos.x;
        allyHoldAnchor.z = st.pos.z;
      }
      allyHoldLastS = timeS;
    } else if (allyHoldT === 0) {
      return;
    }
    allyHoldT += dt;
    if (allyHoldT < (rush ? RUSH_DRIVE.allyHoldS : ALLY_HOLD_LIMIT_S) || !holding) return;
    allyHoldT = 0;
    allyHoldGiveWays++;
    allyYieldT = 0;
    trafficDetourUntilS = -1;
    allyEscapeUntilS = -1;
    const parked = allyRisk.ally;
    if (parked && startTrafficDetour(timeS, true)) {
      if (allyTooCloseToPivot(parked)) {
        unstickUntilS = timeS + UNSTICK_TIME_S;
        unstickSteer = 0;
      }
      return;
    }
    // no wider lane either: escalateStuckRecovery flips detourSide, so leave it on the side away from the hull
    detourSide = Math.sign(allyRisk.cross) || detourSide;
    escalateStuckRecovery(timeS, false);
    unstickUntilS = timeS + UNSTICK_TIME_S;
    unstickSteer = -detourSide; // reversing flips the steer: the bow swings toward the detour side
  }

  function avoidAllies(input: AiInput, dt: number, timeS: number): void {
    if (!entity.state.grounded) return;
    if (timeS < allyEscapeUntilS && getAllies) {
      allyRisk.friends = getAllies();
      updateAllyHold(dt, timeS, true);
      if (timeS < allyEscapeUntilS && aftCorridorClear()) {
        input.throttle = -0.42;
        input.steer = allyEscapeSteer;
        input.brake = false;
        claimRecoveryTurn('allyEscape', input.steer);
        allyYielding = true;
        return;
      }
      allyEscapeUntilS = -1;
      input.throttle = 0;
      input.brake = Math.abs(entity.state.speed) > 0.45;
      return;
    }
    if (!scanAllyRisk(input)) {
      decayAllyAvoidance(dt);
      updateAllyHold(dt, timeS, false);
      return;
    }
    const mustYield = applyAllySteering(input);
    if (mustYield) allyYieldT += dt;
    else allyYieldT = Math.max(0, allyYieldT - dt);
    updateAllyHold(dt, timeS, mustYield && Math.abs(allyRisk.ally!.state.speed || 0) < ALLY_PARKED_MPS);
    if (timeS >= trafficDetourUntilS) startTrafficDetour(timeS);
    if (resolveAllyEmergency(input, dt, mustYield, timeS)) return;
    allyDeadlockT = Math.max(0, allyDeadlockT - dt * 2);
    applyAllySpeedCap(input, mustYield);
  }

  // BATTLE-AI r7 CORNER-HOP ROUTER: reactive avoidance + unstick could not
  // navigate the urban block grid — the r7 flow probe measured BOTH teams
  // wedged against building faces for 30-90 s (losBlockedT 45 s, strikes
  // cycling, ~1 m/10 s displacement) because every drive helper steered at a
  // goal BEHIND a 60 m rect it could only graze along. When the straight
  // segment to the goal crosses a solid obstacle AABB within ROUTE_LOOK_M,
  // steer for the cheapest expanded-box corner first (one hop; the recheck
  // cadence chains hops around consecutive blocks). Crushables are ignored —
  // hulls drive through those. Plans are cached ROUTE_RECHECK_S so the cost
  // is a few hundred slab tests per bot every ~0.6 s, not per tick.
  const ROUTE_RECHECK_S = 0.6;
  const ROUTE_CORNER_REACH_M = 4.5;      // a corner this near is reached: the router plans the next hop
  const PLANNED_LEG_REJOIN_STEPS = 8;    // points along a planned leg the rejoin tries, its end first
  const ROUTE_LOOK_M = 85;
  const routeCorner = { x: 0, z: 0 };
  const routeCandidates: Position2[] = [
    { x: 0, z: 0 },
    { x: 0, z: 0 },
    { x: 0, z: 0 },
    { x: 0, z: 0 },
  ];
  let routeActive = false;
  let routeTimer = 0;
  let routeGoalX = 1e9;
  let routeGoalZ = 1e9;
  // probe-visible: the destination the last driveToXZ was handed and the point it steered for (corner or detour)
  let driveGoalX = NaN, driveGoalZ = NaN, driveGoalAtS = -Infinity, steerGoalX = NaN, steerGoalZ = NaN;
  // Corner hold (bots lane, 2026-10-03; Coastal pacing seed 25003 on the physics lane's tree): a T-90M Proryv pressed
  // against a boulder's north-west corner re-chose its corner at every recheck, and each choice undid the last.
  // Pressed to the rock, the north-east corner's lane ran inside the rock's margin, so it turned for the north-west
  // one; the turn swung its centre 0.36 m off the rock, the north-east lane cleared and its score won it back. It
  // jinked every 0.6 s and never left the rock. A recheck that would take back the corner the hull gave up less than
  // ROUTE_CORNER_FLIP_S ago is a flip: the hull keeps its current corner instead, while that corner's lane stays clear
  // and the destination stays put, for ROUTE_CORNER_SETTLE_S; a reached corner hands over to the next as before, and a
  // stuck strike drops the plan. Only a flip is held: a hold on every new corner (or on every corner the hull pivoted
  // toward) reshuffled the routes of every battle and added two sub-120 s battlePacing matches.
  const ROUTE_CORNER_FLIP_S = 2;
  const ROUTE_CORNER_SETTLE_S = 6;
  const routeCornerGivenUp = { x: NaN, z: NaN, atS: -Infinity }; // the corner the last switch left
  let routeCornerSettledUntilS = -Infinity;  // a flip was refused: the current corner is kept until then
  let routeCornerFlips = 0;                  // probe-visible count of refused flips
  let terrainRouteUntilS = -1;
  // a corner just reached is vetoed briefly so the replan hops to the NEXT
  // corner along the box instead of re-offering the same cell (the crawl
  // loop the autumn rock-cluster trace measured)
  const lastCorner = { x: 1e9, z: 1e9, untilS: -1 };
  function terrainLineCost(
    sx: number,
    sz: number,
    startH: number,
    ux: number,
    uz: number,
  ): number {
    if (liquidSafe && !liquidSafe(sx,sz,detMath.atan2(ux,uz),TERRAIN_ROUTE_LOOK_M)) return Infinity;
    let previousH = startH;
    let worstCost = 1;
    const debuff = entity.state._debuff;
    const powerMult = debuff?.powerMult ?? 1;
    const accelMult = debuff?.accelMult ?? 1;
    for (let distance = TERRAIN_ROUTE_STEP_M;
      distance <= TERRAIN_ROUTE_LOOK_M; distance += TERRAIN_ROUTE_STEP_M) {
      const x = sx + ux * distance;
      const z = sz + uz * distance;
      const height = terrainSafety.surfaceY(x, z);
      const rise = (height - previousH) / TERRAIN_ROUTE_STEP_M;
      const ground = driveGroundTypeAt(hf, x, z);
      const cost = terrainTravelCostFactor(
        spec, ground, rise, powerMult, accelMult,
      );
      if (!Number.isFinite(cost)) return Infinity;
      if (cost > worstCost) worstCost = cost;
      previousH = height;
    }
    return worstCost;
  }

  function planTerrainRoute(
    sx: number,
    sz: number,
    dirx: number,
    dirz: number,
    goalX: number,
    goalZ: number,
  ): boolean {
    const startH = terrainSafety.surfaceY(sx, sz);
    if (Number.isFinite(terrainLineCost(sx, sz, startH, dirx, dirz))) {
      return false;
    }

    let bestScore = Infinity;
    let bestX = 0;
    let bestZ = 0;
    for (let index = 0; index < TERRAIN_ROUTE_FAN_RAD.length; index++) {
      const angle = TERRAIN_ROUTE_FAN_RAD[index];
      const c = detMath.cos(angle);
      const s = detMath.sin(angle);
      const ux = dirx * c + dirz * s;
      const uz = -dirx * s + dirz * c;
      if (liquidSafe && findBlockingObstacle(sx,sz,ux,uz,TERRAIN_ROUTE_LOOK_M,spec.dims.widthM*0.5+1.4)) continue;
      const terrainCost = terrainLineCost(sx, sz, startH, ux, uz);
      if (!Number.isFinite(terrainCost)) continue;
      const cx = sx + ux * TERRAIN_ROUTE_LOOK_M;
      const cz = sz + uz * TERRAIN_ROUTE_LOOK_M;
      if (Math.max(Math.abs(cx), Math.abs(cz)) > 480) continue;
      const side = Math.sign(angle) || 1;
      const score = detMath.hypot(goalX - cx, goalZ - cz) + (terrainCost - 1) * 7 +
        Math.abs(angle) * 5 + (side === detourSide ? 0 : 8);
      if (score < bestScore) {
        bestScore = score;
        bestX = cx;
        bestZ = cz;
      }
    }
    if (bestScore === Infinity) return false;
    routeCorner.x = bestX;
    routeCorner.z = bestZ;
    routeActive = true;
    return true;
  }

  /**
   * (perf-249, the battle-scale profile: findBlockingObstacle read every solid's box on the map, ~2.5 % of a 16 v 16
   * Verdant step) the indices into `obstacles`, ascending, of the solids whose box meets [minX, maxX] x [minZ, maxZ], from
   * the obstacle grid (world/collision.ts createObstacleGrid: its box test is the scan's own); or null where the grid
   * cannot answer for the list, and the caller scans it whole: no grid, a grid over another list or another order, or a
   * box it cannot walk (not finite, or wider than BOX_GRID_MAX_CELLS cells). The same solids, in the list's order: the
   * same first nearest entry, ties included.
   */
  const boxRecords: CollisionRecord[] = [];
  const boxSlots: number[] = [];
  let gridList: readonly AiObstacle[] | null = null, gridListLength = -1, gridMatchesList = false;
  function obstaclesInBox(minX: number, minZ: number, maxX: number, maxZ: number): readonly number[] | null {
    const query = deps.queryObstacles as ((ObstacleQuery & NonNullable<AiDependencies['queryObstacles']>) | null | undefined);
    const order = query?.rayOrder;
    if (!query || !order) return null;
    if (gridList !== obstacles || gridListLength !== obstacles.length) {
      gridList = obstacles;
      gridListLength = obstacles.length;
      gridMatchesList = gridOrderMatches(obstacles, order);
    }
    if (!gridMatchesList || !(Number.isFinite(minX) && Number.isFinite(minZ) && Number.isFinite(maxX) && Number.isFinite(maxZ))) return null;
    const cells = (Math.floor(maxX * order.inv) - Math.floor(minX * order.inv) + 1)
      * (Math.floor(maxZ * order.inv) - Math.floor(minZ * order.inv) + 1);
    if (!(cells <= BOX_GRID_MAX_CELLS)) return null;
    query(minX, minZ, maxX, maxZ, boxRecords);
    boxSlots.length = boxRecords.length;
    for (let i = 0; i < boxRecords.length; i++) boxSlots[i] = order.slotOf.get(boxRecords[i])!;
    boxRecords.length = 0;
    return boxSlots.sort(ascending);
  }

  function findBlockingObstacle(
    sourceX: number,
    sourceZ: number,
    directionX: number,
    directionZ: number,
    limit: number,
    margin: number,
  ): AiObstacle | null {
    let bestT = Infinity;
    let box: AiObstacle | null = null;
    // (perf-240) a solid whose box stands clear of the ray's reach is passed before its footprint is read (a scan of
    // every solid on the map read each one's: 14 % of a 15 v 15 Steinburg step). The clearance region lies within
    // 2 × margin of the footprint (a corner's miter is capped at CLEARANCE_MITER_LIMIT, a bevelled one reaches √2) and
    // every footprint inside its record's box, so the solids passed are the ones whose entry is null: the same box, in
    // the same order. (A NaN reach passes nothing.)
    const length = Math.sqrt(directionX * directionX + directionZ * directionZ);
    const reach = length > 1e-9 ? limit / length : 0;
    const endX = sourceX + directionX * reach, endZ = sourceZ + directionZ * reach;
    const pad = margin * 2 + 0.01;
    const minX = Math.min(sourceX, endX) - pad, maxX = Math.max(sourceX, endX) + pad;
    const minZ = Math.min(sourceZ, endZ) - pad, maxZ = Math.max(sourceZ, endZ) + pad;
    const inBox = obstaclesInBox(minX, minZ, maxX, maxZ);
    const count = inBox ? inBox.length : obstacles.length;
    for (let i = 0; i < count; i++) {
      const o = inBox ? obstacles[inBox[i]] : obstacles[i];
      if (o.max[0] < minX || o.min[0] > maxX || o.max[2] < minZ || o.min[2] > maxZ) continue;
      if (o.crushed || hullYieldingRecord(o) || o.kind === 'bridge') continue;
      const entry = rayCollisionClearanceEntry2(
        o as CollisionRecord,
        sourceX, sourceZ, directionX, directionZ,
        limit, margin,
      );
      if (entry != null && entry < bestT) { bestT = entry; box = o; }
    }
    return box;
  }

  // Solids round a corner hop and a pivot (destruction core lane, 2026-10-08; docs/DESTRUCTION.md §4.4). All-bot
  // Steinburg traces put hulls into sheds and houses two ways. The corner router chose its corner, and checked the
  // lane to it, against the one box on the straight line to the goal, so a hop ran across or beside the next building
  // (hulls at 6-12 m/s on a corner leg that clipped a shed standing beside the corner): a corner whose cell or lane
  // meets another solid now loses to one whose cell and lane are clear (a cell beside another solid first moves on out
  // along the corner's diagonal), and with none clear the old choice stands. The pivot for a bearing more than 1.2 rad
  // off was driven at 0.3 throttle, which rolls a hull forward at 3-4 m/s through a 4-5 m arc with no obstacle check:
  // beside a solid (any within half the hull's length plus PIVOT_CLEAR_M) it now creeps, its drive cut above
  // SOLID_CREEP_MPS. And whatever the drive, finishStep brakes a hull that would reach a solid faster than it can stop.
  const PIVOT_CLEAR_M = 4;
  const CORNER_CELL_CLEAR_M = 1;
  const CORNER_PUSH_M = 4;
  const CORNER_PUSHES = 2;
  const SOLID_STOP_MPS2 = 3.5; // under every hull's service-brake cap (movement.ts BRAKE_CAP_MIN 4.5 m/s²)
  // A contact below this is a scuff: a 50 t hull at 1.5 m/s carries 56 kJ, under 1 point over a shed's 30 kJ scuff
  // (sim/structureDamage.ts RAM_SCUFF_KJ), so a hull may creep up to a wall but never drive into one
  const SOLID_CREEP_MPS = 1.5;
  // The pivot's own speed (gameplay lane, 2026-10-09; botModes Aegis Crossing Turbo Ball, seed 57001, on the tree that
  // first carried these rules). The pivot's 0.3 drive held for the whole turn, and at Turbo Ball's 1.85x speed it
  // rolled a T-90M from 2.9 to 8.6 m/s in 2.3 s on full steer: at 0.6 g the turn heeled the hull 0.5-0.9 rad, carried
  // it 6 m off the bank beside the bridge onto the gorge's 55-degree side, and it rolled down it (a 31 m/s landing,
  // 896 points). A pivot never drives faster than this: above it the drive is cut and the hull coasts into the turn
  // (no brake: a scout swinging onto a contact at 14 m/s keeps its way on, ai.underFire's fresh-contact case).
  // A standard pivot rolls at 3-4 m/s (see PIVOT_CLEAR_M), so the cap binds where the mode's speed or a running start
  // carries the hull faster.
  const PIVOT_ROLL_MAX_MPS = 4;
  // The careful rules stand aside in a wedge (gameplay lane, 2026-10-09; Blackglass pacing seed 38001 on the destruction
  // tree that first carried them: the 900 s cap). In a lane between two buildings the last bravo Leopard 2A5 spent 350 s
  // in a 5 by 10 m patch at the start of every search leg: each recheck chose the clear corner on the other side (34 to
  // 38 crowded choices), the pivot crept and the solid brake held it at 1.5 m/s (902 to 994 brakes in 18 s), the low-speed
  // watchdog struck, and the leg ended where it began. The production driving left that lane in seconds. A hull whose
  // stuck recovery has escalated (a repeated strike, or an orbit) drives on the old rules for WEDGE_RELEASE_S: the first
  // open corner by score, a full pivot, no solid brake. A scuffed wall is better than a lost match.
  const WEDGE_RELEASE_S = 10;
  let wedgeReleaseUntilS = -Infinity, wedgeReleases = 0;
  /** The careful rules (corner cells and lanes clear of other solids, the creeping pivot, the solid brake) apply. */
  const carefulDriving = (): boolean => nowS >= wedgeReleaseUntilS;
  const ownHalfLengthM = (): number => (spec.dims.hullLengthM || spec.dims.lengthM || 6) * 0.5;
  const routeSolids: AiObstacle[] = [];
  let cornersCrowded = 0, pivotCreeps = 0, pivotRollCuts = 0, solidBrakes = 0, gunNudgeAtS = -Infinity;

  let routeOutcome = 'none'; // probe-visible: the last plan's outcome (short, clear, blocked)

  function solidsAround(minX: number, minZ: number, maxX: number, maxZ: number): AiObstacle[] {
    return deps.queryObstacles ? deps.queryObstacles(minX, minZ, maxX, maxZ, routeSolids) : obstacles;
  }

  /** A solid (not crushed, crushable or a bridge deck) within `margin` of (x, z). */
  /** The side (+1 right, -1 left) of a static solid the hull touches (CONTACT_PROBES within STATIC_CONTACT_M), else 0. */
  let contactReleases = 0;
  function staticSolidContactSide(): number {
    const st = entity.state, hl = ownHalfLengthM(), hw = (spec.dims.widthM || 3) * 0.5;
    const fx = detMath.sin(st.yaw), fz = detMath.cos(st.yaw);
    let touched = false, side = 0;
    for (let i = 0; i < CONTACT_PROBES.length; i++) {
      const [along, across] = CONTACT_PROBES[i]!;
      if (!solidWithin(st.pos.x + fx * along * hl + fz * across * hw, st.pos.z + fz * along * hl - fx * across * hw, STATIC_CONTACT_M)) continue;
      touched = true;
      side += across;
    }
    return touched ? Math.sign(side) || orbitSide : 0;
  }

  function solidWithin(x: number, z: number, margin: number): boolean {
    if (clearanceScan) {
      const walk = clearanceScan.begin(x - margin, z - margin, x + margin, z + margin);
      for (let o = clearanceScan.point(walk, x, z, margin, SOLID_SKIPS); o; o = clearanceScan.point(walk, x, z, margin, SOLID_SKIPS)) {
        if (!o.crushed) return true;
      }
      return false;
    }
    const candidates = solidsAround(x - margin, z - margin, x + margin, z + margin);
    for (let i = 0; i < candidates.length; i++) {
      const o = candidates[i];
      if (o.crushed || o.crushable || o.kind === 'bridge') continue;
      if (collisionClearanceContainsPoint(o as CollisionRecord, x, z, margin)) return true;
    }
    return false;
  }

  /**
   * The lane (sx, sz) -> (ex, ez) meets a solid other than `skip` within `margin`. A solid the start already stands
   * within `margin` of counts only when the lane's middle or end is within it too (a hull leaving a wall's side).
   */
  function laneMeetsSolid(sx: number, sz: number, ex: number, ez: number, margin: number, skip: AiObstacle | null): boolean {
    let dx = ex - sx, dz = ez - sz;
    const length = detMath.hypot(dx, dz);
    if (length < 1e-6) return false;
    dx /= length; dz /= length;
    const minX = Math.min(sx, ex) - margin, minZ = Math.min(sz, ez) - margin;
    const maxX = Math.max(sx, ex) + margin, maxZ = Math.max(sz, ez) + margin;
    if (clearanceScan) {
      const walk = clearanceScan.begin(minX, minZ, maxX, maxZ);
      for (let o = clearanceScan.lane(walk, sx, sz, dx, dz, length, margin, SOLID_SKIPS); o;
        o = clearanceScan.lane(walk, sx, sz, dx, dz, length, margin, SOLID_SKIPS)) {
        if (o !== skip && !o.crushed && laneSolidBlocks(o, sx, sz, ex, ez, margin)) return true;
      }
      return false;
    }
    const candidates = solidsAround(minX, minZ, maxX, maxZ);
    for (let i = 0; i < candidates.length; i++) {
      const o = candidates[i];
      if (o === skip || o.crushed || o.crushable || o.kind === 'bridge') continue;
      const record = o as CollisionRecord;
      if (rayCollisionClearanceEntry2(record, sx, sz, dx, dz, length, margin) == null) continue;
      if (laneSolidBlocks(record, sx, sz, ex, ez, margin)) return true;
    }
    return false;
  }

  /** A solid the lane (sx, sz) -> (ex, ez) enters blocks it unless the start already stands within it and the rest does not. */
  function laneSolidBlocks(record: CollisionRecord, sx: number, sz: number, ex: number, ez: number, margin: number): boolean {
    return !collisionClearanceContainsPoint(record, sx, sz, margin)
      || collisionClearanceContainsPoint(record, (sx + ex) * 0.5, (sz + ez) * 0.5, margin)
      || collisionClearanceContainsPoint(record, ex, ez, margin);
  }

  /**
   * A solid the hull's swept lane enters within `reach` ahead along (dirX, dirZ) (a unit vector), the lane `margin`
   * either side of the centre line; solids the hull already stands within `margin` of are the contact solver's.
   */
  function solidAhead(sx: number, sz: number, dirX: number, dirZ: number, reach: number, margin: number): boolean {
    const ex = sx + dirX * reach, ez = sz + dirZ * reach;
    const minX = Math.min(sx, ex) - margin, minZ = Math.min(sz, ez) - margin;
    const maxX = Math.max(sx, ex) + margin, maxZ = Math.max(sz, ez) + margin;
    if (clearanceScan) {
      const walk = clearanceScan.begin(minX, minZ, maxX, maxZ);
      for (let o = clearanceScan.lane(walk, sx, sz, dirX, dirZ, reach, margin, SOLID_SKIPS); o;
        o = clearanceScan.lane(walk, sx, sz, dirX, dirZ, reach, margin, SOLID_SKIPS)) {
        if (!o.crushed && clearanceScan.entry(walk) > 0) return true;
      }
      return false;
    }
    const candidates = solidsAround(minX, minZ, maxX, maxZ);
    for (let i = 0; i < candidates.length; i++) {
      const o = candidates[i];
      if (o.crushed || o.crushable || o.kind === 'bridge') continue;
      const entry = rayCollisionClearanceEntry2(o as CollisionRecord, sx, sz, dirX, dirZ, reach, margin);
      if (entry != null && entry > 0) return true;
    }
    return false;
  }

  function routeSegmentHitsBox(
    sourceX: number,
    sourceZ: number,
    endX: number,
    endZ: number,
    box: AiObstacle,
    margin: number,
  ): boolean {
      let ddx = endX - sourceX, ddz = endZ - sourceZ;
      const len = detMath.hypot(ddx, ddz) || 1e-9;
      ddx /= len; ddz /= len;
      // a hull already inside the box's margin only has to keep its lane off the box itself, as the planner's legs do
      // (sim/botRoutePlanner.ts NAV_LEG_TOUCH_M; 268, item 10 (A)): judged at the full margin every corner's lane began
      // inside it and "hit", no corner opened, and the hull drove its straight line into the solid (Desert seed 12: a
      // T-64BV into the 1.5 m gap between two boulders)
      const clearance = collisionClearanceContainsPoint(box as CollisionRecord, sourceX, sourceZ, margin * 0.85)
        ? ROUTE_TOUCH_M : margin * 0.85;
      return rayCollisionClearanceEntry2(
        box as CollisionRecord,
        sourceX,
        sourceZ,
        ddx,
        ddz,
        len,
        clearance,
      ) != null;
  }

  function populateRouteCandidates(box: AiObstacle, clearance: number): void {
    routeCandidates[0].x = box.min[0] - clearance;
    routeCandidates[0].z = box.min[2] - clearance;
    routeCandidates[1].x = box.max[0] + clearance;
    routeCandidates[1].z = box.min[2] - clearance;
    routeCandidates[2].x = box.min[0] - clearance;
    routeCandidates[2].z = box.max[2] + clearance;
    routeCandidates[3].x = box.max[0] + clearance;
    routeCandidates[3].z = box.max[2] + clearance;
  }

  /** A corner's lane from the hull: on the map, not underfoot, dry, not just vetoed, clear of `box` by `margin`. */
  function cornerOpen(
    box: AiObstacle, sourceX: number, sourceZ: number, cx: number, cz: number, margin: number,
  ): boolean {
    if (Math.max(Math.abs(cx), Math.abs(cz)) > 500) return false;
    const d1 = detMath.hypot(cx - sourceX, cz - sourceZ);
    if (d1 < 2) return false; // standing on this corner already
    if (liquidSafe && !liquidSafe(sourceX,sourceZ,detMath.atan2(cx-sourceX,cz-sourceZ),d1)) return false;
    if (nowS < lastCorner.untilS &&
        detMath.hypot(cx - lastCorner.x, cz - lastCorner.z) < 3) return false;
    return !routeSegmentHitsBox(sourceX, sourceZ, cx, cz, box, margin);
  }

  function chooseRouteCorner(
    box: AiObstacle,
    sourceX: number,
    sourceZ: number,
    goalX: number,
    goalZ: number,
    directionX: number,
    directionZ: number,
    margin: number,
  ): boolean {
    populateRouteCandidates(box, margin + 2.8);
    // a corner whose cell or lane meets another solid loses to a clear one (see PIVOT_CLEAR_M); a cell beside another
    // solid (a shed against the house) first moves on out along the corner's diagonal
    let best = Infinity, bx = 0, bz = 0, bestClear = false, crowdedBest = Infinity;
    const cellMargin = spec.dims.widthM * 0.5 + CORNER_CELL_CLEAR_M;
    const boxX = (box.min[0] + box.max[0]) * 0.5, boxZ = (box.min[2] + box.max[2]) * 0.5;
    const careful = carefulDriving(); // in a wedge every open corner counts as clear: the first by score (WEDGE_RELEASE_S)
    for (let i = 0; i < routeCandidates.length; i++) {
      let cx = routeCandidates[i].x;
      let cz = routeCandidates[i].z;
      let cellClear = !careful || !solidWithin(cx, cz, cellMargin);
      for (let push = 1; !cellClear && push <= CORNER_PUSHES; push++) {
        const px = cx + Math.sign(cx - boxX) * CORNER_PUSH_M * push;
        const pz = cz + Math.sign(cz - boxZ) * CORNER_PUSH_M * push;
        if (solidWithin(px, pz, cellMargin)) continue;
        cx = px; cz = pz; cellClear = true;
      }
      if (!cornerOpen(box, sourceX, sourceZ, cx, cz, margin)) continue;
      const d1 = detMath.hypot(cx - sourceX, cz - sourceZ);
      const score = d1 + detMath.hypot(goalX - cx, goalZ - cz) +
        cornerBias(sourceX, sourceZ, directionX, directionZ, cx, cz);
      if (bestClear && score >= best) continue;
      const clear = !careful || (cellClear && !laneMeetsSolid(sourceX, sourceZ, cx, cz, margin * 0.85, box));
      if (!clear) {
        if (score < crowdedBest) crowdedBest = score;
        if (bestClear || score >= best) continue;
      }
      best = score; bx = cx; bz = cz; bestClear = clear;
    }
    if (best === Infinity) return false;
    if (bestClear && crowdedBest < best) cornersCrowded++;
    routeCorner.x = bx;
    routeCorner.z = bz;
    routeActive = true;
    return true;
  }

  function planRoute(gx: number, gz: number): void {
    // the corner the hull is on its way to (see ROUTE_CORNER_FLIP_S)
    const wasActive = routeActive, heldX = routeCorner.x, heldZ = routeCorner.z;
    routeActive = false;
    const st = entity.state;
    const sourceX = st.pos.x;
    const sourceZ = st.pos.z;
    let directionX = gx - sourceX;
    let directionZ = gz - sourceZ;
    const distance = detMath.hypot(directionX, directionZ);
    routeOutcome = 'short';
    if (distance < 12) return;
    directionX /= distance;
    directionZ /= distance;
    const limit = Math.min(distance, ROUTE_LOOK_M);
    const margin = spec.dims.widthM * 0.5 + 1.4;
    let box = findBlockingObstacle(
      sourceX, sourceZ, directionX, directionZ, limit, margin,
    );
    // A planned leg (268, item 10): the planner cleared it for the widest hull at its own clearance (half-width +
    // PLANNED_LEG_CLEARANCE_M), the router judges lines at half-width + 1.4. Two rules for one corridor: on desert seed
    // 20 a TOS-1A's planned leg passed 2.6 m from a building, the router called even the leg itself blocked, replaced
    // it with a corner 14 m into a walled courtyard, and the hull pivoted and wedged there 15 s before a release lined it
    // up and it drove the straight line out. While the hull's body overlaps the leg's cleared corridor, the line on to
    // the leg's end is judged by the planner's rule; further off, the hull rejoins the leg before trying corners.
    const legOff = box ? plannedLegOffset(gx, gz) : Infinity;
    if (box && legOff <= NAV_HULL_HALF_WIDTH_M + PLANNED_LEG_CLEARANCE_M + spec.dims.widthM * 0.5
      && !findBlockingObstacle(sourceX, sourceZ, directionX, directionZ, limit, spec.dims.widthM * 0.5 + PLANNED_LEG_CLEARANCE_M)) {
      box = null;
      plannedLegRuns++;
    }
    routeOutcome = box ? 'blocked' : 'clear';
    if (box) {
      if (legOff < Infinity && rejoinPlannedLeg(sourceX, sourceZ, margin)) return;
      const heldOpen = wasActive && cornerOpen(box, sourceX, sourceZ, heldX, heldZ, margin);
      if (heldOpen && nowS < routeCornerSettledUntilS) {
        routeCorner.x = heldX;
        routeCorner.z = heldZ;
        routeActive = true;
        return;
      }
      chooseRouteCorner(
        box, sourceX, sourceZ, gx, gz, directionX, directionZ, margin,
      );
      if (routeActive && wasActive && detMath.hypot(routeCorner.x - heldX, routeCorner.z - heldZ) > 1) {
        const takesBack = nowS - routeCornerGivenUp.atS < ROUTE_CORNER_FLIP_S
          && detMath.hypot(routeCorner.x - routeCornerGivenUp.x, routeCorner.z - routeCornerGivenUp.z) < 1;
        if (takesBack && heldOpen) {
          // a flip: keep the corner the hull is on its way to
          routeCorner.x = heldX;
          routeCorner.z = heldZ;
          routeCornerSettledUntilS = nowS + ROUTE_CORNER_SETTLE_S;
          routeCornerFlips++;
          return;
        }
        routeCornerGivenUp.x = heldX;
        routeCornerGivenUp.z = heldZ;
        routeCornerGivenUp.atS = nowS;
      }
      if (!liquidSafe || routeActive) return;
    }
    if (liquidSafe || nowS < terrainRouteUntilS) {
      planTerrainRoute(sourceX, sourceZ, directionX, directionZ, gx, gz);
    }
  }
  /**
   * The hull's distance off the planned leg whose end is the goal (the waypoint before the current one to it), or
   * Infinity when the goal is no planned waypoint with one before it; the leg is left in plannedLeg for the rejoin.
   */
  let plannedLegRuns = 0, plannedLegRejoins = 0;
  const plannedLeg = { ax: 0, az: 0, ex: 0, ez: 0, t: 0 };
  function plannedLegOffset(gx: number, gz: number): number {
    if (!waypointsPlanned || wpIndex < 1 || wpIndex >= waypoints.length) return Infinity;
    const a = waypoints[wpIndex - 1]!, b = waypoints[wpIndex]!, stand = standHalfExtentM(spec);
    // the goal is this leg's end (as driveToXZ clamps it)
    if (Math.abs(clamp(b.x, -stand, stand) - gx) > 0.01 || Math.abs(clamp(b.z, -stand, stand) - gz) > 0.01) return Infinity;
    const st = entity.state, ex = gx - a.x, ez = gz - a.z, length2 = ex * ex + ez * ez;
    if (!(length2 > 1)) return Infinity;
    const t = clamp(((st.pos.x - a.x) * ex + (st.pos.z - a.z) * ez) / length2, 0, 1);
    plannedLeg.ax = a.x; plannedLeg.az = a.z; plannedLeg.ex = ex; plannedLeg.ez = ez; plannedLeg.t = t;
    return detMath.hypot(a.x + ex * t - st.pos.x, a.z + ez * t - st.pos.z);
  }
  /** Back onto the planned leg at the furthest point of it a line clear at the router's margin reaches (a corner of it). */
  function rejoinPlannedLeg(sourceX: number, sourceZ: number, margin: number): boolean {
    const { ax, az, ex, ez, t } = plannedLeg;
    for (let k = PLANNED_LEG_REJOIN_STEPS; k >= 0; k--) {
      const f = t + (1 - t) * k / PLANNED_LEG_REJOIN_STEPS;
      let dx = ax + ex * f - sourceX, dz = az + ez * f - sourceZ, distance = detMath.hypot(dx, dz);
      // nearer than the corner's reach a point is no corner to steer for: the leg's nearest point is steered for across
      // the leg, at the corner's reach, so the hull still heads onto the leg
      if (distance < ROUTE_CORNER_REACH_M + 0.5) {
        if (k !== 0 || distance < 0.5) continue;
        const reach = ROUTE_CORNER_REACH_M + 0.5;
        dx *= reach / distance; dz *= reach / distance; distance = reach;
      }
      if (findBlockingObstacle(sourceX, sourceZ, dx, dz, distance, margin)) continue;
      routeCorner.x = sourceX + dx;
      routeCorner.z = sourceZ + dz;
      routeActive = true;
      routeOutcome = 'rejoin';
      plannedLegRejoins++;
      return true;
    }
    return false;
  }
  // r7: corner preference bias — repeated strikes flip detourSide, and the
  // replan then prefers corners on the OTHER flank of the advance line, so
  // consecutive plans try genuinely different ways around a stubborn block.
  function cornerBias(
    sx: number,
    sz: number,
    dirx: number,
    dirz: number,
    cx: number,
    cz: number,
  ): number {
    const side = Math.sign(dirz * (cx - sx) - dirx * (cz - sz)) || 1;
    return side === detourSide ? 0 : 25;
  }

  /**
   * BATTLE-AI r7 POCKET ESCAPE (last-resort nav): five wedge cycles on one
   * leg means the hull sits in a multi-box pocket (rock-outcrop clusters,
   * town courtyards) that per-box corner hops cannot solve. Sample 8
   * bearings for the clearest 30 m escape lane — no solid box on the
   * segment, no sharp terrain rise — and commit to it via the scoot drive
   * for a few seconds before resuming the mission.
   * @returns {boolean} true when an escape leg was committed
   */
  function escapePocket() {
    const st = entity.state;
    const sx = st.pos.x, sz = st.pos.z;
    const margin = spec.dims.widthM * 0.5 + 1.0;
    let bestScore = -Infinity, bx = 0, bz = 0;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + scanPhase;
      const ux = detMath.sin(a), uz = detMath.cos(a);
      // clear length against solid boxes (crushables are drive-through)
      let clear = 34;
      for (let i = 0; i < obstacles.length; i++) {
        const o = obstacles[i];
        if (o.crushed || hullYieldingRecord(o) || o.kind === 'bridge') continue;
        const entry = rayCollisionClearanceEntry2(
          o as CollisionRecord, sx, sz, ux, uz, clear, margin,
        );
        if (entry != null) clear = entry;
      }
      if (clear < 12) continue;
      const ex = sx + ux * clear, ez = sz + uz * clear;
      if (Math.max(Math.abs(ex), Math.abs(ez)) > 470) continue;
      // a lane the final liquid brake would refuse is no escape (a hull already in the liquid keeps the ways out)
      if (liquidSafe && !liquidSafe(sx, sz, a, clear)) continue;
      const h0 = terrainSafety.surfaceY(sx, sz);
      const terrainCost = terrainLineCost(sx, sz, h0, ux, uz);
      if (!Number.isFinite(terrainCost)) continue;
      const score = clear - (terrainCost - 1) * 4 + rng() * 3;
      if (score > bestScore) { bestScore = score; bx = ex; bz = ez; }
    }
    if (bestScore === -Infinity) return false;
    scootPoint.x = bx;
    scootPoint.z = bz;
    scootUntilS = nowS + 6;
    pocketEscapeUntilS = scootUntilS;
    scootKind = 'escape';
    scootLine = 0;
    routeTimer = 0;
    return true;
  }

  // r6 NAV-PROGRESS WATCHDOG (engagement-starvation root cause): the r7
  // displacement-EMA stuck test is blind to two wedge modes measured in the
  // r6 probe — (a) obstacle ORBITING, where pivot->drive->avoid->pivot cycles
  // around a spawn prop cluster produce 1-2 m/s of continuous displacement
  // (the flanker danced 115 s at its spawn, obs=3, yaw churning end to end),
  // and (b) damped-throttle GRINDS, where avoidObstacles' x0.6 and the
  // arrival ease-in push throttle under the old |throttle|>0.25 arming term
  // so exactly the bots pressing against props never armed the stuck timer.
  // Track progress toward the CURRENT drive goal instead: driveIntent marks
  // every tick a drive helper actually wants motion (any throttle), and
  // navNoProgressT accumulates while the goal distance refuses to shrink.
  let navGoalX = 1e9;
  let navGoalZ = 1e9;
  let navBestD = Infinity;
  let navNoProgressT = 0;
  let driveIntent = false;
  function trackNavProgress(x: number, z: number, dist: number): void {
    driveIntent = true;
    if (Math.abs(x - navGoalX) > 15 || Math.abs(z - navGoalZ) > 15) {
      navGoalX = x; navGoalZ = z;   // new leg — fresh baseline
      navBestD = dist;
      navNoProgressT = 0;
    } else if (dist < navBestD - 1.5) {
      navBestD = dist;              // genuine approach — reset the clock
      navNoProgressT = 0;
    }
  }

  /**
   * Drive toward (x,z). Returns true when within ARRIVE_DIST_M.
   * Steering = signed angle to the point; throttle eases off in tight turns.
   */
  let combatRoute: ReadonlyArray<readonly [number, number]> = [];
  let combatRouteIndex = 0, combatRouteAtS = -Infinity;
  let combatGoalX = Infinity, combatGoalZ = Infinity;
  const combatGoal = { x: 0, z: 0 };
  function crossesBridgeTo(x: number, z: number): boolean {
    const st = entity.state;
    for (const deck of hf.bridgeDecks ?? []) {
      const start = (st.pos.x - deck.x) * deck.ux + (st.pos.z - deck.z) * deck.uz;
      const end = (x - deck.x) * deck.ux + (z - deck.z) * deck.uz;
      if (Math.abs(start - end) > 25 && Math.min(start, end) < deck.halfLength &&
          Math.max(start, end) > -deck.halfLength) return true;
    }
    return false;
  }

  function combatBridgeWaypoint(x: number, z: number): readonly [number, number] | null {
    const planner = deps.planRoute;
    if (!planner) return null;
    const st = entity.state;
    if (nowS - combatRouteAtS > 4 || detMath.hypot(x - combatGoalX, z - combatGoalZ) > 35) {
      combatGoal.x = combatGoalX = x; combatGoal.z = combatGoalZ = z;
      combatRoute = planner(st.pos, combatGoal);
      combatRouteIndex = 0; combatRouteAtS = nowS;
    }
    while (combatRouteIndex < combatRoute.length - 1 &&
        detMath.hypot(combatRoute[combatRouteIndex][0] - st.pos.x, combatRoute[combatRouteIndex][1] - st.pos.z) < 7) combatRouteIndex++;
    return combatRoute[combatRouteIndex] ?? null;
  }

  function driveToXZ(input: AiInput, x: number, z: number, speedScale: number): boolean {
    const st = entity.state;
    // A goal the hull cannot stand on is driven to the nearest point it can (268, item 10): the route grid reaches
    // 500 m and the auto patrol clamps to it, but the playable square stops the hull 30 m short, so a route along the
    // grid's outer ring (Autumn seed 6: a Marder 2 zombie bound for z -475) pressed the nose into the bound short of
    // its waypoint, arrival never came, and the hull cycled wedge releases there until the Horde recycled it.
    const stand = standHalfExtentM(spec);
    x = clamp(x, -stand, stand);
    z = clamp(z, -stand, stand);
    // Combat chase/flank destinations need the same bridge ingress as mission
    // routes. Local steering alone tried to cross gorge walls at target bearing.
    // When nothing plans from where the hull stands, the local router drives on toward the destination (bots lane,
    // 2026-10-03; Aegis Crossing pacing seed 53001 on the physics lane's plane attitude): the gate used to hold the
    // hull with zero input, a hold with no drive intent, so neither wedge watchdog ever armed, and the no-contact
    // search, which hands exactly this case to the local router, got the same hold back on every leg. A Type 96 that
    // slid into a gorge pocket the grid cannot leave sat at rest for 798 s and the match ended in a draw.
    const crossBridge = !!deps.planRoute && crossesBridgeTo(x, z);
    if (crossBridge) {
      const point = combatBridgeWaypoint(x, z);
      if (point) { x = point[0]; z = point[1]; }
    }
    driveGoalX = x; driveGoalZ = z; driveGoalAtS = nowS;
    let dx = x - st.pos.x, dz = z - st.pos.z;
    let dist = detMath.hypot(dx, dz);
    if (dist < ARRIVE_DIST_M) {
      // an arrival holds the hull on purpose: no drive intent, or the low-speed watchdog read every hold at a
      // destination as a wedge and reversed the hull off it (a zone holder jiggled on its line every 4-5 s)
      input.throttle = 0;
      input.steer = 0;
      input.brake = Math.abs(st.speed) > 0.5;
      if (crossBridge && combatRouteIndex < combatRoute.length - 1) { combatRouteIndex++; return false; }
      return true;
    }
    trackNavProgress(x, z, dist); // r6 wedge watchdog (see update())
    // r7 CORNER-HOP ROUTER (see planRoute): re-plan when the goal moved or
    // the recheck timer lapsed; while a solid blocker sits on the straight
    // line, the steering goal becomes the corner around it.
    const goalMoved = Math.abs(x - routeGoalX) > 12 || Math.abs(z - routeGoalZ) > 12;
    if (routeTimer <= 0 || goalMoved) {
      if (goalMoved) { // a new destination chooses its corner afresh
        routeCornerSettledUntilS = -Infinity;
        routeCornerGivenUp.atS = -Infinity;
      }
      routeGoalX = x;
      routeGoalZ = z;
      routeTimer = ROUTE_RECHECK_S;
      planRoute(x, z);
    }
    let viaCorner = false;
    if (routeActive) {
      const cdx = routeCorner.x - st.pos.x;
      const cdz = routeCorner.z - st.pos.z;
      if (detMath.hypot(cdx, cdz) < ROUTE_CORNER_REACH_M) {
        // corner reached — veto it briefly and replan (next hop or straight)
        lastCorner.x = routeCorner.x;
        lastCorner.z = routeCorner.z;
        lastCorner.untilS = nowS + 4;
        routeActive = false;
        routeTimer = 0;
      } else {
        viaCorner = true;
        x = routeCorner.x;
        z = routeCorner.z;
        dx = cdx;
        dz = cdz;
        dist = detMath.hypot(dx, dz);
      }
    } else if (nowS < detourUntilS && dist > 25) {
      // Blocked-route detour (see detourUntilS): steer for a point offset
      // sideways from the real target so the hull clears the blocking face.
      // (Fallback for wedges the router cannot see — tank pile-ups.)
      const px = dz / dist, pz = -dx / dist; // perp of the bearing
      x += px * 55 * detourSide;
      z += pz * 55 * detourSide;
      dx = x - st.pos.x; dz = z - st.pos.z;
      dist = detMath.hypot(dx, dz);
    }
    steerGoalX = x; steerGoalZ = z;
    const bearing = detMath.atan2(dx, dz);
    const err = wrapAngle(bearing - st.yaw);
    input.steer = clamp(err * 2.2, -1, 1);
    input.brake = false;
    if (Math.abs(err) > 1.2) {
      // r4 PIVOT DEADLOCK FIX: the old near-pivot (0.15 throttle, then
      // avoidObstacles damping it to 0.09 AND counter-steering against the
      // bearing steer every tick) left hulls parked next to spawn props
      // wobbling at spd=0 for 60+ s (unstaged probe traces: thr=0.1, zero
      // rotation, blkT growing forever). A rotating-in-place hull neither
      // needs obstacle avoidance nor moves enough to hit anything — skip
      // it, and give the pivot enough drive to actually break friction.
      // Beside a solid that drive rolls the hull through a 4-5 m arc into it at 3-4 m/s: there the pivot creeps, its
      // drive cut above SOLID_CREEP_MPS (see PIVOT_CLEAR_M).
      if (carefulDriving() && Math.abs(st.speed) >= SOLID_CREEP_MPS
        && solidWithin(st.pos.x, st.pos.z, ownHalfLengthM() + PIVOT_CLEAR_M)) {
        input.throttle = 0;
        input.brake = true;
        pivotCreeps++;
        return false;
      }
      // a side that drives its hard turns round (doctrine rollingTurns) keeps way on through them: a rolling turn
      if (doctrineOf().rollingTurns) {
        input.throttle = JOCKEY_DRIVE.rollThrottle * speedScale;
        input.steer = clamp(input.steer, -JOCKEY_DRIVE.rollSteer, JOCKEY_DRIVE.rollSteer);
        return false;
      }
      // A pivot is a turn in place, and its drive only breaks friction: above PIVOT_ROLL_MAX_MPS it is cut (see there).
      if (Math.abs(st.speed) > PIVOT_ROLL_MAX_MPS) {
        input.throttle = 0;
        pivotRollCuts++;
        return false;
      }
      input.throttle = 0.3;
      return false;
    }
    input.throttle = clamp(1 - Math.abs(err) * 0.55, 0.25, 1) * speedScale;
    // ease into ARRIVALS only — an intermediate route corner is a waypoint,
    // not a destination (the ease floor made bots crawl corner chains at
    // 0.2 throttle and wedge; r7 autumn trace)
    if (!viaCorner) input.throttle *= clamp(dist / 10, 0.35, 1);
    avoidObstacles(input);
    return false;
  }

  // HEADING COMMITMENT (r3): committed chase point for moving-destination
  // legs. driveToXZ keeps its per-tick steering; only the DESTINATION is
  // frozen for the commit window so the hull holds a near-constant velocity.
  const chasePoint = { x: 0, z: 0 };
  let chaseUntilS = -1;
  function chaseToXZ(input: AiInput, x: number, z: number, speedScale: number): boolean {
    if (nowS >= chaseUntilS ||
        detMath.hypot(x - chasePoint.x, z - chasePoint.z) > CHASE_REPICK_DIST_M) {
      chasePoint.x = x;
      chasePoint.z = z;
      chaseUntilS = nowS + CHASE_COMMIT_MIN_S + rng() * CHASE_COMMIT_VAR_S;
    }
    const arrived = driveToXZ(input, chasePoint.x, chasePoint.z, speedScale);
    if (arrived) chaseUntilS = -1; // reached the frozen point — re-pick now
    return arrived;
  }

  /** Pivot in place to face a world yaw. */
  function faceYaw(input: AiInput, wantYaw: number): void {
    const st = entity.state;
    const err = wrapAngle(wantYaw - st.yaw);
    input.steer = Math.abs(err) > 0.06 ? clamp(err * 2.5, -1, 1) : 0;
    input.throttle = 0;
    input.brake = Math.abs(st.speed) > 0.5;
  }

  /**
   * A casemate's leg along its line of fire with the bow on `facing`: back onto (x, z) for a negative throttle, up to
   * it for a positive one. True once within 4 m of the point or once the hull has passed it.
   */
  function driveOnLine(input: AiInput, x: number, z: number, facing: number, throttle: number): boolean {
    const st = entity.state;
    const dx = x - st.pos.x, dz = z - st.pos.z;
    const ahead = dx * detMath.sin(facing) + dz * detMath.cos(facing);
    if (dx * dx + dz * dz < 16 || ahead * throttle <= 0) return true;
    if (throttle < 0) {
      reverseFacing(input, facing, throttle);
    } else {
      faceYaw(input, facing);
      input.throttle = throttle;
      input.brake = false;
    }
    return false;
  }

  /** True when (x, z) lies behind the hull's line to its target, within 45 degrees of straight back. */
  function behindOnLine(x: number, z: number): boolean {
    const st = entity.state;
    const bearing = targetBearing();
    const dx = x - st.pos.x, dz = z - st.pos.z;
    const length = detMath.hypot(dx, dz);
    return length > 1e-3 && -(dx * detMath.sin(bearing) + dz * detMath.cos(bearing)) / length > Math.SQRT1_2;
  }

  /** The bearing to the target (the hull's own heading without one). */
  function targetBearing(): number {
    const st = entity.state;
    return target && target.state
      ? detMath.atan2(target.state.pos.x - st.pos.x, target.state.pos.z - st.pos.z)
      : st.yaw;
  }

  /**
   * BATTLE-AI r7: back up while keeping the BOW on a bearing. movement.ts
   * flips the steering sign while reversing (reversing-car semantics, §
   * "Reverse-steer flip") — plain faceYaw+negative throttle therefore spun
   * hulls AWAY from the target (probe: 800-2700 mrad yaw errors mid-pullback,
   * bots reversing in circles). Compensate the flip once the hull actually
   * rolls backwards.
   */
  function reverseFacing(input: AiInput, wantYaw: number, throttle: number): void {
    const st = entity.state;
    const err = wrapAngle(wantYaw - st.yaw);
    const sign = st.speed < -0.15 ? -1 : 1; // movement.ts reverse-steer flip
    input.steer = Math.abs(err) > 0.06 ? clamp(err * 2.5, -1, 1) * sign : 0;
    input.throttle = throttle;
    input.brake = false;
  }

  function buildAutoPatrol() {
    const st = entity.state;
    const r = 45 + rng() * 40;
    const a0 = rng() * TAU;
    claimWaypoints('patrol', true);
    for (let i = 0; i < 4; i++) {
      const a = a0 + (i / 4) * TAU + (rng() - 0.5) * 0.5;
      waypoints.push({
        x: clamp(st.pos.x + detMath.sin(a) * r, -500, 500),
        z: clamp(st.pos.z + detMath.cos(a) * r, -500, 500),
      });
    }
  }

  function drivePatrol(input: AiInput): void {
    if (waypoints.length === 0) {
      if (!autoPatrolBuilt) buildAutoPatrol();
      if (waypoints.length === 0) { input.throttle = 0; input.steer = 0; return; }
    }
    const wp = waypoints[wpIndex];
    // Full throttle before first contact (nowS is sim time): the opening
    // push is a transit, not a patrol — WoT rounds reach contact in
    // 30-60 s and every second of dawdling here is dead air. After the
    // first minute (contact made or not) drop back to patrol pace.
    if (driveToXZ(input, wp.x, wp.z, nowS < 60 ? 1.0 : doctrineOf().missionSpeed)) {
      if (wpIndex < waypoints.length - 1) wpIndex++;
      else if (loopWaypoints) wpIndex = 0;
    }
  }

  function driveRememberedContact(input: AiInput, timeS: number): void {
    if (timeS - lastSeenAtS < TARGET_MEMORY_S + 6 &&
        !chaseToXZ(input, lastSeen.x, lastSeen.z, 0.9)) return;
    setMode('patrol');
    drivePatrol(input);
  }

  function driveGunNudge(input: AiInput): void {
    input.throttle = -0.6;
    input.steer = 0;
    input.brake = false;
    gunNudgeAtS = nowS; // its own dead-leg law judges a nudge that goes nowhere (see LEG_DEAD_M), not the solid brake
  }

  function driveFallback(input: AiInput, navX: number, navZ: number): void {
    const st = entity.state;
    if (fallbackReverse) {
      reverseFacing(input, detMath.atan2(navX - st.pos.x, navZ - st.pos.z), -0.75);
      return;
    }
    driveToXZ(input, fallbackPoint.x, fallbackPoint.z, 1.0);
  }

  function beginLaneFallback(input: AiInput, timeS: number): void {
    laneFallbackUntilS = timeS + 12;
    losBlockedT = 0;
    hasVantage = false;
    drivePatrol(input);
  }

  function setVantageTowardEnemySector(): void {
    const list = deps.getEnemies();
    let cx = 0;
    let cz = 0;
    let count = 0;
    for (let i = 0; i < list.length; i++) {
      const enemy = list[i];
      if (!enemyAlive(enemy)) continue;
      cx += enemy.state.pos.x;
      cz += enemy.state.pos.z;
      count++;
    }
    if (count === 0) return;
    const st = entity.state;
    const qx = Math.round(cx / count / 50) * 50;
    const qz = Math.round(cz / count / 50) * 50;
    const bearing = detMath.atan2(qx - st.pos.x, qz - st.pos.z) + (rng() - 0.5) * 0.6;
    vantage.x = st.pos.x + detMath.sin(bearing) * 90;
    vantage.z = st.pos.z + detMath.cos(bearing) * 90;
    hasVantage = true;
  }

  function driveBlockedContact(input: AiInput, timeS: number): void {
    if (timeS < laneFallbackUntilS) {
      drivePatrol(input);
      return;
    }
    if ((losBlockedT > 14 && stuckStrikes >= 2) || losBlockedT > 18) {
      beginLaneFallback(input, timeS);
      return;
    }
    if (hasVantage) {
      if (driveToXZ(input, vantage.x, vantage.z, 1.0)) hasVantage = false;
      return;
    }
    const vantageAfterS = timeS < pressUntilS ? 2 : 5;
    if (losBlockedT > vantageAfterS && findVantage()) {
      hasVantage = true;
      driveToXZ(input, vantage.x, vantage.z, 1.0);
      return;
    }
    if (!target) return;
    if (chaseToXZ(input, lastSeen.x, lastSeen.z, 0.9)) {
      setVantageTowardEnemySector();
    }
  }

  /** The trigger has starved (SETTLE_STARVED_S): that long in contact with the current target without a shot. A fresh
   * contact has not, however long ago the bot last fired. */
  function triggerStarved(timeS: number): boolean {
    return timeS - Math.max(lastFiredAtS, acquiredAtS) > SETTLE_STARVED_S;
  }

  // the last exposedUnderFire sight test, re-cast every LOS_INTERVAL_S while it is asked
  let openExposedAtS = -Infinity;
  let openExposed = false;
  /**
   * Under fire in the open (SETTLE_STARVED_S): a direct hit inside the under-fire window from a gun that still sees the
   * hull's body (EXPOSED_BODY_FRAC), with no crest or wall between them.
   */
  function exposedUnderFire(timeS: number): boolean {
    const shooter = directlyUnderFire && timeS < underFireUntilS && underFire && enemyAlive(underFire) ? underFire : null;
    if (!shooter) return false;
    if (timeS - openExposedAtS < LOS_INTERVAL_S) return openExposed;
    openExposedAtS = timeS;
    const st = entity.state, sp = shooter.state.pos;
    openExposed = hasLos(sp.x, eyeY(shooter), sp.z, st.pos.x, st.pos.y + spec.dims.heightM * EXPOSED_BODY_FRAC, st.pos.z);
    return openExposed;
  }

  function updateEngagementSettle(timeS: number): void {
    const reload = entity.combat && entity.combat.reload;
    if (conserving || emptyRack) return; // round 62: the silence is a held round or an empty rack, not a bad lay
    // a rusher fires on the move: it never halts for a settled shot; nor does a side whose doctrine fires on the move
    if (doctrineOf().rush || !doctrineOf().settleShots) return;
    if (!triggerStarved(timeS) || timeS < settleUntilS ||
        timeS < settleCdUntilS || !reload || reload.t > 0.5) return;
    settleStreak = timeS - settleUntilS < 1.5 ? settleStreak + 1 : 0;
    if (settleStreak < 3) {
      settleUntilS = timeS + 3.5;
      return;
    }
    settleStreak = 0;
    settleCdUntilS = timeS + 8;
  }

  function effectiveEngageRange(timeS: number): number {
    const pressure = timeS < underFireUntilS ||
      timeS < pressUntilS;
    return roleEngageR() + (pressure ? UNDER_FIRE_RANGE_BONUS_M : 0);
  }

  function faceNavigationTarget(input: AiInput, navX: number, navZ: number): void {
    const st = entity.state;
    faceYaw(input, detMath.atan2(navX - st.pos.x, navZ - st.pos.z));
  }

  function driveToEngagementEnvelope(
    input: AiInput,
    timeS: number,
    distToTarget: number,
    navX: number,
    navZ: number,
  ): boolean {
    const engageR = effectiveEngageRange(timeS);
    if (distToTarget <= engageR) return false;
    const shouldHold = role !== 'scout' && timeS >= pressUntilS &&
      distToTarget < engageR + 90 && outnumberedSolo();
    if (shouldHold) faceNavigationTarget(input, navX, navZ);
    else chaseToXZ(input, navX, navZ, 1.0);
    return true;
  }

  function driveFlankingReload(input: AiInput, navX: number, navZ: number): void {
    const st = entity.state;
    const lateralX = navZ - st.pos.z;
    const lateralZ = -(navX - st.pos.x);
    const length = detMath.hypot(lateralX, lateralZ) || 1;
    chaseToXZ(input, navX + (lateralX / length) * 48 * angleSide,
      navZ + (lateralZ / length) * 48 * angleSide, 0.7);
  }

  function driveReloadApproach(
    input: AiInput,
    timeS: number,
    navX: number,
    navZ: number,
  ): void {
    if (role === 'sniper' || (timeS >= pressUntilS && outnumberedSolo())) {
      faceNavigationTarget(input, navX, navZ);
      return;
    }
    if (role === 'flanker') {
      driveFlankingReload(input, navX, navZ);
      return;
    }
    chaseToXZ(input, navX, navZ, 0.6);
  }

  function driveMidRange(
    input: AiInput,
    timeS: number,
    navX: number,
    navZ: number,
  ): void {
    const reload = entity.combat && entity.combat.reload;
    const targetReload = target && target.combat && target.combat.reload;
    if (role === 'brawler' && targetReload && targetReload.t > 1.5 &&
        (!reload || reload.t <= 0.3)) {
      chaseToXZ(input, navX, navZ, 0.85);
      return;
    }
    if (reload && reload.t > 1.2) {
      driveReloadApproach(input, timeS, navX, navZ);
      return;
    }
    faceNavigationTarget(input, navX, navZ);
  }

  function driveHoldBand(
    input: AiInput,
    distToTarget: number,
    navX: number,
    navZ: number,
  ): void {
    const st = entity.state;
    const bearing = detMath.atan2(navX - st.pos.x, navZ - st.pos.z);
    const reload = entity.combat && entity.combat.reload;
    const modules = entity.combat && entity.combat.modules;
    const gunOut = mainWeaponModuleState(entity.combat) === 'red';
    const shouldReverse = (reload && reload.t > 1.2 && role !== 'brawler' && !casemate) || gunOut;
    if (shouldReverse && distToTarget > 55) {
      reverseFacing(input, bearing, -0.45);
      return;
    }
    const ringOut = modules && modules.turretRing && modules.turretRing.state !== 'ok';
    faceYaw(input, bearing + (ringOut ? 0 : angleRad * angleSide));
  }

  /** Round 62 pacing: the empty rack drives — a ram run when the ram law allows it, otherwise the retirement. */
  function driveEmptyRack(input: AiInput, timeS: number, navX: number, navZ: number): void {
    const st = entity.state;
    if (ramming && target) {
      const dx = navX - st.pos.x;
      const dz = navZ - st.pos.z;
      const dist = detMath.hypot(dx, dz) || 1;
      const bearing = detMath.atan2(dx, dz);
      // a run that has stalled against the hull (no closing speed left) backs off for the next run-up
      if (timeS >= ramBackoffUntilS && dist < 12 && Math.abs(st.speed) < 2.5) ramBackoffUntilS = timeS + 3.5;
      if (timeS < ramBackoffUntilS && dist < RAM_RUN_UP_M) {
        reverseFacing(input, bearing, -0.8);
        return;
      }
      // in contact with the hull: what it moves now is the run's own push (see RAM_CONTACT_HOLD_S)
      if (dist < (spec.dims.hullLengthM + target.spec.dims.hullLengthM) * 0.5 + 1.5) {
        ramContactUntilS = timeS + RAM_CONTACT_HOLD_S;
        ramContactId = target.id;
      }
      if (timeS - ramLineCheckS >= RAM_LINE_RECHECK_S) {
        ramLineCheckS = timeS;
        ramLineClear = dist <= RAM_STRAIGHT_M && !findBlockingObstacle(st.pos.x, st.pos.z, dx / dist, dz / dist,
          Math.max(0, dist - target.spec.dims.hullLengthM * 0.5), spec.dims.widthM * 0.5 + 0.3);
      }
      if (ramLineClear) {
        // a clear line: straight at the hull (the router would round whatever stands beyond it)
        const err = wrapAngle(bearing - st.yaw);
        input.steer = clamp(err * 2.2, -1, 1);
        input.throttle = Math.abs(err) > 1.2 ? 0.3 : 1;
        trackNavProgress(navX, navZ, dist); // the wedge and orbit watchdogs judge the run against the hull itself
      } else {
        // straight through the target: the arrive test must not stop the hull short of contact
        ramPoint.x = navX + (dx / dist) * 20;
        ramPoint.z = navZ + (dz / dist) * 20;
        driveToXZ(input, ramPoint.x, ramPoint.z, 1.0);
      }
      input.brake = false;
      // a finishing run against a passive hull closes no faster than the speed it was judged at
      if (st.speed > ramCapMps) input.throttle = 0;
      if (st.speed > ramCapMps + RAM_CAP_BRAKE_MPS) input.brake = true;
      return;
    }
    const enemy = nearestLivingEnemy();
    if (!enemy) {
      input.throttle = 0;
      input.steer = 0;
      return;
    }
    const ex = enemy.state.pos.x - st.pos.x;
    const ez = enemy.state.pos.z - st.pos.z;
    const dist = detMath.hypot(ex, ez) || 1;
    if (dist >= EMPTY_RETIRE_M) {
      faceYaw(input, detMath.atan2(ex, ez)); // keep the enemy lit for the team from here
      return;
    }
    const support = nearestSupport();
    if (support) {
      driveToXZ(input, support.state.pos.x, support.state.pos.z, 1.0);
      return;
    }
    driveToXZ(input, clamp(st.pos.x - (ex / dist) * 90, -470, 470), clamp(st.pos.z - (ez / dist) * 90, -470, 470), 1.0);
  }

  function driveEngage(input: AiInput, timeS: number, distToTarget: number): void {
    if (!target) {
      driveRememberedContact(input, timeS);
      return;
    }
    const targetPos = target.state.pos;
    const targetVisible = isVisibleToTeam(target);
    const navX = targetVisible ? targetPos.x : lastSeen.x;
    const navZ = targetVisible ? targetPos.z : lastSeen.z;
    if (emptyRack) {
      driveEmptyRack(input, timeS, navX, navZ);
      return;
    }
    if (timeS < nudgeUntilS) {
      driveGunNudge(input);
      return;
    }
    if (timeS < fallbackUntilS) {
      driveFallback(input, navX, navZ);
      return;
    }
    if (!losClear) {
      driveBlockedContact(input, timeS);
      return;
    }
    hasVantage = false;
    updateEngagementSettle(timeS);
    if (driveToEngagementEnvelope(input, timeS, distToTarget, navX, navZ)) return;
    if (driveOrderedPosture(input, distToTarget, navX, navZ)) return;
    // round 62 pacing: a lay the rack cannot afford at this range is closed on, not taken (see shouldConserve)
    if (conserving && timeS >= deploymentUntil() && !outnumberedSolo()) {
      chaseToXZ(input, navX, navZ, 0.9);
      return;
    }
    if (hasMoveTarget) {
      const arrived = casemate && behindOnLine(moveTarget.x, moveTarget.z)
        ? driveOnLine(input, moveTarget.x, moveTarget.z, targetBearing(), -0.6)
        : driveToXZ(input, moveTarget.x, moveTarget.z, 0.6);
      if (arrived) hasMoveTarget = false;
      return;
    }
    if (role === 'scout') {
      scoutMove(input, timeS, distToTarget, navX, navZ);
      return;
    }
    if (distToTarget > roleHoldR()) {
      driveMidRange(input, timeS, navX, navZ);
      return;
    }
    driveHoldBand(input, distToTarget, navX, navZ);
  }

  /**
   * A push closes only with local support and beyond the hold band. Capture
   * and support follow terrain-safe waypoints while fighting en route.
   */
  function driveOrderedPosture(input: AiInput, distToTarget: number, navX: number, navZ: number): boolean {
    if (!orderActive()) return false;
    const posture = order!.posture;
    if (posture === 'push') {
      if (distToTarget <= roleHoldR() || outnumberedSolo()) return false;
      chaseToXZ(input, navX, navZ, 1.0);
      return true;
    }
    const point = order!.point;
    if ((posture === 'capture' || posture === 'support') && point) {
      if (detMath.hypot(point.x - entity.state.pos.x, point.z - entity.state.pos.z) < ARRIVE_DIST_M) return false;
      setWaypoints([[point.x, point.z]], { loop: false });
      const waypoint = waypoints[wpIndex];
      if (!waypoint) return false;
      if (driveToXZ(input, waypoint.x, waypoint.z, 1.0) && wpIndex < waypoints.length - 1) wpIndex++;
      return true;
    }
    return false;
  }

  /**
   * BATTLE-AI r7: true when diving the current target alone is suicide —
   * 2+ live opponents inside 200 m of the target and this hull is a genuine
   * LONE SPEARHEAD: no living teammate within 170 m AND nobody at least as
   * far forward (within 40 m of my target distance). The "as far forward"
   * arm is the deadlock breaker — the first cut froze whole battle lines
   * because every bot in a spread formation read its >130 m neighbors as
   * absent support and mutually held (r7 flow probe: 12-bot idle stalls).
   * A line advancing abreast is support; only the man way out front waits.
   * A continuous 10 s hold also self-releases for 15 s — WoT bots commit.
   * Headless fixtures without getAllies never trigger the guard.
   * @returns {boolean}
   */
  function outnumberedSolo(): boolean {
    if (!target || !target.state || !getAllies || !doctrineOf().spearheadGuard) return false;
    if (nowS < guardReleaseUntilS) return false;
    const list = deps.getEnemies();
    let near = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!enemyAlive(e) || !isVisibleToTeam(e)) continue;
      const dx = e.state.pos.x - target.state.pos.x;
      const dz = e.state.pos.z - target.state.pos.z;
      if (dx * dx + dz * dz < 200 * 200) near++;
      if (near >= 2) break;
    }
    if (near < 2) { guardT = 0; return false; }
    const st = entity.state;
    const tp = target.state.pos;
    const myD = detMath.hypot(tp.x - st.pos.x, tp.z - st.pos.z);
    const friends = getAllies();
    for (let i = 0; i < friends.length; i++) {
      const f = friends[i];
      if (!f || !f.state) continue;
      const dx = f.state.pos.x - st.pos.x;
      const dz = f.state.pos.z - st.pos.z;
      if (dx * dx + dz * dz < 170 * 170) { guardT = 0; return false; }
      const fd = detMath.hypot(tp.x - f.state.pos.x, tp.z - f.state.pos.z);
      if (fd < myD + 40) { guardT = 0; return false; } // line abreast = support
    }
    const step = nowS - guardLastS;
    guardT = step < 0.12 ? guardT + Math.max(0, step) : 0; // consecutive ticks only
    guardLastS = nowS;
    if (guardT > 10) {
      guardT = 0;
      guardReleaseUntilS = nowS + 15;
      return false;
    }
    return true;
  }

  /**
   * BATTLE-AI r7 scout movement: kite out of knife range through a lateral
   * escape point (never a straight reverse — speed is the scout's armor),
   * otherwise orbit the engagement band tangentially, flipping sides every
   * 9-15 s and spiraling out when too close / in when too far. The scout
   * stays lit-up-proof and keeps feeding the team's spotting net.
   */
  function scoutMove(
    input: AiInput,
    timeS: number,
    dist: number,
    navX: number,
    navZ: number,
  ): void {
    const st = entity.state;
    const doctrine = doctrineOf();
    if (doctrine.scoutKite && timeS >= kiteUntilS) {
      let nd2 = Infinity;
      let nearest: AiEntity | null = null;
      const list = deps.getEnemies();
      // an honest side kites only from what its team has spotted (searchRouting 'spotted')
      const spottedOnly = doctrine.searchRouting === 'spotted';
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!enemyAlive(e) || (spottedOnly && !isVisibleToTeam(e))) continue;
        const dx = e.state.pos.x - st.pos.x, dz = e.state.pos.z - st.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < nd2) { nd2 = d2; nearest = e; }
      }
      if (nearest && nd2 < SCOUT_KITE_M * SCOUT_KITE_M) {
        const away = detMath.atan2(st.pos.x - nearest.state.pos.x,
          st.pos.z - nearest.state.pos.z);
        const esc = away + orbitSide * 0.7;
        kitePoint.x = st.pos.x + detMath.sin(esc) * 150;
        kitePoint.z = st.pos.z + detMath.cos(esc) * 150;
        kiteUntilS = timeS + 5;
      }
    }
    if (timeS < kiteUntilS) {
      if (driveToXZ(input, kitePoint.x, kitePoint.z, 1.0)) kiteUntilS = -1;
      return;
    }
    if (timeS >= orbitFlipS) {
      orbitSide = -orbitSide;
      orbitFlipS = timeS + 9 + rng() * 6;
    }
    const holdR = roleHoldR();
    const bearing = detMath.atan2(navX - st.pos.x, navZ - st.pos.z);
    // tangential orbit with a spiral bias: >90° off the bearing when inside
    // the band (opens distance), <90° when outside (closes it)
    const orb = bearing + orbitSide * (Math.PI / 2) * (dist < holdR ? 1.2 : 0.8);
    driveToXZ(input, st.pos.x + detMath.sin(orb) * 60, st.pos.z + detMath.cos(orb) * 60, 0.95);
  }

  /**
   * BATTLE-AI r7 ARC-PIN REPOSITION: the gun has been pitch-pinned for
   * seconds (hull nose-up/down on a fold face — steppe diag measured
   * visualPitch +17-21° vs 5-7° of gun depression, 260+ mrad of pitch error
   * held for 60+ s while the 1.2 s reverse nudge cycled uselessly on the
   * same slope). Sample a ring of nearby FLAT cells (normal.y >= 0.94),
   * prefer one that keeps a sightline to the target, and drive there via
   * the scoot slot. A tank that knows its gun arcs finds ground that lets
   * the gun work — core "good ideas of their tank".
   * @returns {boolean} true when scootPoint was filled
   */
  const flatCandidate = { x: 0, z: 0, score: -Infinity, found: false };

  function evaluateFlatRing(radius: number, targetX: number, targetY: number, targetZ: number): void {
    const st = entity.state;
    for (let k = 0; k < 8; k++) {
      const angle = (k / 8) * TAU;
      // no cell along the travel a dead leg tried (see LEG_DEAD_M)
      if (travelBlocked(detMath.sin(angle), detMath.cos(angle))) continue;
      const candidateX = st.pos.x + detMath.sin(angle) * radius;
      const candidateZ = st.pos.z + detMath.cos(angle) * radius;
      if (Math.max(Math.abs(candidateX), Math.abs(candidateZ)) > 470) continue;
      const normal = hf.getNormalAt ? hf.getNormalAt(candidateX, candidateZ) : null;
      const normalX = normal?.x ?? 0, normalZ = normal?.z ?? 0;
      const normalLength = normal ? detMath.hypot(normalX, normal.y, normalZ) : 1;
      const normalY = normal ? normal.y : 1;
      if (normalY < 0.94) continue;
      const candidateY = hf.getHeightAt(candidateX, candidateZ) + selfEyeM;
      const hasSight = hasLos(
        candidateX, candidateY, candidateZ, targetX, targetY, targetZ,
      );
      // The gun lays from there (see LEG_DEAD_M): the target's elevation off the ground the hull will stand on is
      // inside its arc. A hull on a planar face meets the target at the same elevation off the face whatever its
      // heading (its up is the face's normal), so a turn on the spot never brings a target the face takes out of the
      // arc back into it: the cell has to be other ground.
      let reach = true;
      if (normal && normalLength > 1e-6) {
        const dx = targetX - candidateX, dy = targetY - candidateY, dz = targetZ - candidateZ;
        const distance = detMath.hypot(dx, dy, dz);
        if (distance > 1e-6) {
          const along = (dx * normalX + dy * normal.y + dz * normalZ) / (distance * normalLength);
          reach = withinGunArc(detMath.asin(clamp(along, -1, 1)));
        }
      }
      const score = (hasSight ? 100 : 0) + (reach ? 100 : 0) + normalY * 10 - radius * 0.1;
      if (score <= flatCandidate.score) continue;
      flatCandidate.x = candidateX;
      flatCandidate.z = candidateZ;
      flatCandidate.score = score;
      flatCandidate.found = true;
    }
  }

  function pickFlatCell(): boolean {
    if (!target || !target.state) return false;
    const position = target.state.pos;
    flatCandidate.score = -Infinity;
    flatCandidate.found = false;
    for (let i = 0; i < FLAT_CELL_RINGS_M.length; i++) {
      evaluateFlatRing(
        FLAT_CELL_RINGS_M[i], position.x, eyeY(target), position.z,
      );
      if (flatCandidate.found && flatCandidate.score >= 200) break;
    }
    if (!flatCandidate.found) return false;
    scootPoint.x = flatCandidate.x;
    scootPoint.z = flatCandidate.z;
    return true;
  }

  // Round 48 pacing (2026-09-24, Frosthollow redesign): the last bravo bot chained 14 s scoot legs for 160 s on
  // the west ridge's flanks — every candidate 45-85 m out stood on a 25-30 deg face (normal.y 0.86-0.90) that the
  // hull crawled and slid on; it never arrived (relocations frozen at 18), never fired (each probe-miss window
  // re-armed the next leg) and the idle host survived the 15 min cap. A relocation cell must be ground a tank can
  // hold and reach: the cell itself flat enough to fire from (pickFlatCell's ring uses 0.94; a hair looser here)
  // and the leg's two interior samples no steeper than a comfortable climb. Terrain without normals passes.
  const SPOT_NORMAL_Y_MIN = 0.90;
  const LEG_NORMAL_Y_MIN = 0.86;
  // A casemate lays its gun with the hull: on Tarkhan's border rim (~15 deg) the Strv 103 sat at +12 deg of
  // elevation with 63 mrad still to go for four minutes, so its cells must be near-level (normal.y >= 0.975).
  const CASEMATE_SPOT_NORMAL_Y_MIN = 0.975;
  // Round 60 pacing (2026-09-24, Copper Mesa seed 2 / Coastal seed 3): bots at the foot of the host's rise had the
  // hull in view and the gate open but the gun pinned at its elevation stop — the arc-limit relaxation let rounds
  // go with 60 mrad of pitch error (29 rounds from 50 m, no damage) and the press ignored the relocation. A zone
  // or a press point the gun cannot be laid on is out of reach exactly like one behind a crest.
  function withinGunArc(pitchRad: number): boolean {
    const low = -(spec.gunDepressionDeg * (Math.PI / 180)) + GUN_ARC_MARGIN_RAD;
    const high = spec.gunElevationDeg * (Math.PI / 180) - GUN_ARC_MARGIN_RAD;
    return pitchRad >= low && pitchRad <= high;
  }

  function reachableSpot(cx: number, cz: number): boolean {
    if (!hf.getNormalAt) return true;
    if (hf.getNormalAt(cx, cz).y < (casemate ? CASEMATE_SPOT_NORMAL_Y_MIN : SPOT_NORMAL_Y_MIN)) return false;
    const st = entity.state;
    for (let i = 1; i <= 2; i++) {
      const f = i / 3;
      const sx = st.pos.x + (cx - st.pos.x) * f;
      const sz = st.pos.z + (cz - st.pos.z) * f;
      if (hf.getNormalAt(sx, sz).y < LEG_NORMAL_Y_MIN) return false;
    }
    return true;
  }

  /**
   * A casemate's scoot spot on its line of fire: CASEMATE_SCOOT_M back, or up again after a leg back (a shorter leg,
   * then the other way, when that ground does not serve). Returns the leg's direction (-1 back, +1 up), 0 for none.
   */
  function pickLineScoot(): number {
    const st = entity.state;
    const bearing = targetBearing();
    const first = lineScootUp ? 1 : -1;
    for (const direction of [first, -first]) {
      for (const distance of [CASEMATE_SCOOT_M, CASEMATE_SCOOT_M * 0.5]) {
        const cx = st.pos.x + detMath.sin(bearing) * distance * direction;
        const cz = st.pos.z + detMath.cos(bearing) * distance * direction;
        if (Math.max(Math.abs(cx), Math.abs(cz)) > 470) continue;
        if (!reachableSpot(cx, cz) || !legDrivable(st.pos.x, st.pos.z, cx, cz)) continue;
        scootPoint.x = cx;
        scootPoint.z = cz;
        lineScootUp = direction < 0;
        return direction;
      }
    }
    return 0;
  }

  /**
   * BATTLE-AI r7: sample a relocation cell 45-85 m out, biased to the rear
   * quarters of the target bearing; prefer one that keeps a sightline to the
   * last known contact so the next shot is already set up.
   * @returns {boolean} true when scootPoint was filled
   */
  function pickScoot(): boolean {
    const st = entity.state;
    const tb = target && target.state
      ? detMath.atan2(target.state.pos.x - st.pos.x, target.state.pos.z - st.pos.z)
      : st.yaw;
    const ty = hf.getHeightAt(lastSeen.x, lastSeen.z) + 1.5;
    let fx = 0, fz = 0, found = false;
    for (let k = 0; k < 6; k++) {
      // ±(94°..152°) off the contact bearing — sideways-to-rear arcs
      const a = tb + (k % 2 ? -1 : 1) * (1.65 + 0.5 * ((k / 2) | 0));
      const r = 45 + rng() * 40;
      const cx = st.pos.x + detMath.sin(a) * r;
      const cz = st.pos.z + detMath.cos(a) * r;
      if (Math.max(Math.abs(cx), Math.abs(cz)) > 470) continue;
      if (!reachableSpot(cx, cz)) continue; // round 48 pacing: no scoot onto a ridge flank
      const cy = hf.getHeightAt(cx, cz) + selfEyeM;
      const sight = hasLos(cx, cy, cz, lastSeen.x, ty, lastSeen.z);
      if (!found || sight) { fx = cx; fz = cz; found = true; }
      if (sight) break;
    }
    if (found) { scootPoint.x = fx; scootPoint.z = fz; }
    return found;
  }

  /** Move sideways out of a teammate-blocked gun lane. Short, flat, LOS-safe
   * candidates beat the normal 45-85 m shoot-and-scoot because this is a
   * formation adjustment, not a full relocation. */
  const friendlyLaneCandidate = { x: 0, z: 0, score: -Infinity };

  function friendlyLaneClearance(x: number, z: number, friends: AiEntity[]): number {
    let clearance = 80;
    for (let i = 0; i < friends.length; i++) {
      const friend = friends[i];
      if (!friend || !friend.state) continue;
      clearance = Math.min(
        clearance,
        detMath.hypot(friend.state.pos.x - x, friend.state.pos.z - z),
      );
    }
    return clearance;
  }

  function evaluateFriendlyLaneSide(
    radius: number,
    side: number,
    directionX: number,
    directionZ: number,
    perpendicularX: number,
    perpendicularZ: number,
    targetX: number,
    targetY: number,
    targetZ: number,
    friends: AiEntity[],
  ): void {
    const st = entity.state;
    const candidateX = st.pos.x + perpendicularX * radius * side - directionX * 4;
    const candidateZ = st.pos.z + perpendicularZ * radius * side - directionZ * 4;
    if (Math.max(Math.abs(candidateX), Math.abs(candidateZ)) > 470) return;
    if (hf.getNormalAt && hf.getNormalAt(candidateX, candidateZ).y < 0.9) return;
    const candidateY = hf.getHeightAt(candidateX, candidateZ) + selfEyeM;
    if (!hasLos(
      candidateX, candidateY, candidateZ, targetX, targetY, targetZ,
    )) return;
    const clearance = friendlyLaneClearance(candidateX, candidateZ, friends);
    const score = Math.min(40, clearance) - radius * 0.12 +
      (side === angleSide ? 1 : 0);
    if (score <= friendlyLaneCandidate.score) return;
    friendlyLaneCandidate.score = score;
    friendlyLaneCandidate.x = candidateX;
    friendlyLaneCandidate.z = candidateZ;
  }

  function pickFriendlyFireLane(): boolean {
    if (!target || !target.state) return false;
    const st = entity.state;
    const targetPosition = target.state.pos;
    let directionX = targetPosition.x - st.pos.x;
    let directionZ = targetPosition.z - st.pos.z;
    const distance = detMath.hypot(directionX, directionZ) || 1;
    directionX /= distance;
    directionZ /= distance;
    const friends = getAllies ? getAllies() : [];
    friendlyLaneCandidate.score = -Infinity;
    for (let i = 0; i < FRIENDLY_LANE_RINGS_M.length; i++) {
      const radius = FRIENDLY_LANE_RINGS_M[i];
      evaluateFriendlyLaneSide(
        radius, angleSide, directionX, directionZ, directionZ, -directionX,
        targetPosition.x, eyeY(target), targetPosition.z, friends,
      );
      evaluateFriendlyLaneSide(
        radius, -angleSide, directionX, directionZ, directionZ, -directionX,
        targetPosition.x, eyeY(target), targetPosition.z, friends,
      );
      if (friendlyLaneCandidate.score > 18) break;
    }
    if (friendlyLaneCandidate.score === -Infinity) return false;
    scootPoint.x = friendlyLaneCandidate.x;
    scootPoint.z = friendlyLaneCandidate.z;
    return true;
  }

  // ---- aiming & firing -----------------------------------------------------

  const fireGate = {
    distance: 0,
    blindFire: false,
    blindLock: false,
    reactionReady: false,
    reloadReady: false,
    rangeReady: false,
    dispersionReady: false,
    aligned: false,
    yawError: 0,
    pitchError: 0,
  };
  let aimLateralX = 0;
  let aimLateralZ = 0;

  function setIdleScan(input: AiInput, timeS: number): void {
    const state = entity.state;
    const scanYaw = state.yaw + detMath.sin(timeS * 0.3 + scanPhase) * 0.9;
    const scanX = state.pos.x + detMath.sin(scanYaw) * 160;
    const scanZ = state.pos.z + detMath.cos(scanYaw) * 160;
    input.aimPoint.set(scanX, hf.getHeightAt(scanX, scanZ) + selfEyeM, scanZ);
    input.fire = false;
  }

  function selectedShell(combat: CombatState | undefined): DamageShellSpec | null {
    const loadingSlot = combat?.shellSlot;
    if ((combat?.reload?.t ?? 0) > 1e-3 && loadingSlot != null && slotHasAmmo(loadingSlot)
        && (combat?.reloadChannels?.[chosenSlot] ?? combat?.reload) === combat?.reload) {
      chosenSlot = loadingSlot;
    } else if (!slotHasAmmo(chosenSlot)) {
      chosenSlot = firstAvailableSlot();
    }
    if (chosenSlot < 0) return null;
    return spec.gun.shells[clamp(chosenSlot, 0, spec.gun.shells.length - 1)] ?? null;
  }

  function prepareLeadAim(shell: DamageShellSpec): number {
    if (!target) return 0;
    const self = entity.state;
    const targetState = target.state;
    const targetPosition = targetState.pos;
    const height = target.spec.dims.heightM;
    const width = target.spec.dims.widthM;
    const eyeX = self.pos.x;
    const eyeYPosition = self.pos.y + selfEyeM;
    const eyeZ = self.pos.z;
    aimLateralX = targetPosition.z - eyeZ;
    aimLateralZ = -(targetPosition.x - eyeX);
    const lateralLength = detMath.hypot(aimLateralX, aimLateralZ) || 1;
    aimLateralX /= lateralLength;
    aimLateralZ /= lateralLength;
    _vC.set(
      targetPosition.x + aimLateralX * aimLatFrac * width,
      targetPosition.y + aimHFrac * height,
      targetPosition.z + aimLateralZ * aimLatFrac * width,
    );
    const velocityX = detMath.sin(targetState.yaw) * targetState.speed;
    const velocityZ = detMath.cos(targetState.yaw) * targetState.speed;
    _vC.x -= velocityX * targetTrackLagS;
    _vC.z -= velocityZ * targetTrackLagS;
    _vD.copy(_vC);
    let distance = 0;
    for (let iteration = 0; iteration < 2; iteration++) {
      _vE.set(_vD.x - eyeX, _vD.y - eyeYPosition, _vD.z - eyeZ);
      distance = _vE.length();
      const travelTime = distance / shell.velocityMps;
      _vD.set(
        _vC.x + velocityX * travelTime * targetLeadScale,
        _vC.y,
        _vC.z + velocityZ * travelTime * targetLeadScale,
      );
    }
    return distance;
  }

  // bot philosophy r1: no blind fire. A shell leaves the gun only at a spotted
  // target with a clear personal ray; a remembered muzzle flash moves the hull,
  // never the trigger. Both gates stay in the fire-debug surface as false.
  function blindFireActive(_timeS: number, _distance: number): boolean {
    return false;
  }

  function blindLockActive(_timeS: number): boolean {
    return false;
  }

  function applyBlindAim(): void {
    _vD.set(
      lastSeen.x,
      hf.getHeightAt(lastSeen.x, lastSeen.z) + 1.2,
      lastSeen.z,
    );
  }

  function applyAimError(distance: number, blind: boolean): void {
    _vD.x += aimLateralX * errYawRad * distance;
    _vD.z += aimLateralZ * errYawRad * distance;
    _vD.y += errPitchRad * distance;
    if (target?.isPlayer && tier.playerSpreadMult > 0 && distance > 150) {
      const ramp = Math.min(1, (distance - 150) / 150) * tier.playerSpreadMult;
      _vD.x += aimLateralX * playerYawRad * distance * ramp;
      _vD.z += aimLateralZ * playerYawRad * distance * ramp;
      _vD.y += playerPitchRad * distance * ramp;
    }
    if (!blind) return;
    _vD.x += aimLateralX * blindYawRad * distance;
    _vD.z += aimLateralZ * blindYawRad * distance;
    _vD.y += blindPitchRad * distance;
  }

  function applyBallisticGunLay(shell: DamageShellSpec): void {
    const state = entity.state;
    _vE.set(state.pos.x, state.pos.y + selfGunM, state.pos.z);
    const layDistance = _vE.distanceTo(_vD);
    if (solveBallisticGunLay(_vF, _vE, _vD, shell)) {
      _vD.copy(_vE).addScaledVector(_vF, layDistance);
    }
  }

  function setShotInput(input: AiInput): void {
    input.aimPoint.copy(_vD);
    input.shellSlot = clamp(chosenSlot, 0, spec.gun.shells.length - 1);
  }

  function updateBasicFireGates(distance: number, timeS: number): void {
    const combat = entity.combat;
    const round = spec.gun.shells[chosenSlot];
    const gunDisabled = combat && round ? selectedWeaponModuleState(combat, spec.gun, round) === 'red' : false;
    fireGate.distance = distance;
    fireGate.reactionReady = timeS - acquiredAtS >= tier.reactionS;
    fireGate.reloadReady = !combat || (
      !!combat.reload && slotReloadS(chosenSlot) <= 1e-3 && !combat.destroyed && !gunDisabled
    );
    fireGate.rangeReady = distance <= MAX_FIRE_RANGE_M;
    fireGate.dispersionReady = computeDispersionRadM(
      spec,
      entity.state,
      distance,
    ) < (target?.spec.dims.widthM ?? 0) * 0.5 * tier.fireFactor;
  }

  function calculateGunAlignment(input: AiInput, distance: number): void {
    const state = entity.state;
    const gunY = state.pos.y + selfGunM;
    const dx = input.aimPoint.x - state.pos.x;
    const dy = input.aimPoint.y - gunY;
    const dz = input.aimPoint.z - state.pos.z;
    const horizontal = detMath.hypot(dx, dz) || 1e-6;
    const desiredYaw = detMath.atan2(dx, dz);
    const desiredPitch = detMath.atan2(dy, horizontal);
    _hullEuler.set(-(state.visualPitch || 0), state.yaw, state.visualRoll || 0, 'YXZ');
    quaternionFromEuler(_hullQuat, _hullEuler);
    _vF.set(
      detMath.sin(state.turretYaw) * detMath.cos(state.gunPitch),
      detMath.sin(state.gunPitch),
      detMath.cos(state.turretYaw) * detMath.cos(state.gunPitch),
    ).applyQuaternion(_hullQuat).normalize();
    const gunYaw = detMath.atan2(_vF.x, _vF.z);
    const gunPitch = detMath.atan2(_vF.y, detMath.hypot(_vF.x, _vF.z));
    fireGate.yawError = Math.abs(wrapAngle(desiredYaw - gunYaw));
    fireGate.pitchError = Math.abs(desiredPitch - gunPitch);
    fireGate.distance = distance;
  }

  function updateArcLimit(dt: number, timeS: number, tolerance: number): number {
    const state = entity.state;
    const pitchError = fireGate.pitchError;
    // (perf-249, the bot receipts' bisect: 6a943e4eee's gun clearance curves) a rack with nothing that can hurt the target
    // has no shot to lay: a spent-rack Challenger 2 retiring with its gun laid back over its engine deck (+3.9 to +5 degrees
    // there) took the arc limit's flat-ground leg again and again, 128 s to clear 240 m instead of 94
    const gunReady = losClear && !emptyRack && fireGate.reactionReady
      && fireGate.reloadReady && fireGate.rangeReady;
    if ((state.atGunLimit || pitchError > 0.1) && gunReady && pitchError >= tolerance * 1.5) {
      arcLimitedT += dt;
    } else if ((!state.atGunLimit && pitchError <= 0.1) || pitchError < tolerance * 1.5) {
      arcLimitedT = 0;
    }
    const pitchTolerance = arcLimitedT > 2.5
      ? Math.min(0.06, tolerance * 4)
      : tolerance * 1.5;
    if (arcLimitedT > 3 && pitchError > pitchTolerance && timeS >= scootUntilS) {
      if (pickFlatCell()) beginScoot(10, 0, true);
      arcLimitedT = 0;
    }
    return pitchTolerance;
  }

  function updateAlignment(input: AiInput, dt: number, timeS: number, distance: number): void {
    calculateGunAlignment(input, distance);
    const width = target?.spec.dims.widthM ?? 0;
    const tolerance = Math.max(0.0015, detMath.atan2(width * 0.3, distance));
    const pitchTolerance = updateArcLimit(dt, timeS, tolerance);
    fireGate.aligned = fireGate.yawError < tolerance
      && fireGate.pitchError < pitchTolerance;
  }

  function dispersionPass(dt: number): boolean {
    const gunReady = losClear && fireGate.reactionReady
      && fireGate.reloadReady && fireGate.rangeReady;
    if (gunReady && fireGate.aligned && !fireGate.dispersionReady) dispGateT += dt;
    else dispGateT = Math.max(0, dispGateT - dt * 2);
    return fireGate.dispersionReady || dispGateT > 2.5;
  }

  function updateFriendlyFireGate(
    input: AiInput,
    shell: DamageShellSpec,
    dt: number,
    wouldFire: boolean,
  ): FriendlyFireRisk | null {
    const risk = wouldFire && getAllies
      ? botFriendlyFireRisk(entity, input.aimPoint, shell, getAllies())
      : null;
    if (risk) {
      if (friendlyBlockT <= 0) friendlyBlockCount++;
      friendlyBlockT += dt;
      lastFriendlyRisk = risk;
    } else {
      friendlyBlockT = Math.max(0, friendlyBlockT - dt * 2);
      if (friendlyBlockT === 0) lastFriendlyRisk = null;
    }
    input.fire = wouldFire && !risk;
    return risk;
  }

  function publishFireDebug(risk: FriendlyFireRisk | null): void {
    _dbg.losClear = losClear;
    _dbg.reactionOk = fireGate.reactionReady;
    _dbg.reloadReady = fireGate.reloadReady;
    _dbg.rangeOk = fireGate.rangeReady;
    _dbg.dispersionOk = fireGate.dispersionReady;
    _dbg.dispGateT = dispGateT;
    _dbg.alignOk = fireGate.aligned;
    _dbg.penGateOk = penGateOk;
    _dbg.slot = chosenSlot;
    _dbg.friendlyBlocked = !!risk;
    _dbg.friendlyBlockKind = risk?.kind ?? null;
    _dbg.friendlyBlockId = risk?.allyId ?? null;
    _dbg.penRatio = cachedPenRatio;
    _dbg.yawErrMrad = fireGate.yawError * 1000;
    _dbg.pitchErrMrad = fireGate.pitchError * 1000;
    _dbg.distM = Math.round(fireGate.distance);
    _dbg.gunLaneClear = gunLaneClear;
    _dbg.gunLaneChecks = gunLaneChecks;
    _dbg.gunLaneMoves = gunLaneMoves;
    // round 62 pacing: the ammunition economy
    _dbg.hitChance = hitChance;
    _dbg.conserving = conserving;
    _dbg.heWorth = heWorth;
    _dbg.heBurst = Math.round(heBurstBest);
  }

  function nominalGunLanePass(shell: DamageShellSpec, dt: number, timeS: number,
    ordinaryShot: boolean): boolean {
    // Blind fire retains its remembered-point policy; do not query hidden
    // transforms or let this gate remove intentionally sampled aim errors.
    if (!ordinaryShot || fireGate.blindFire || fireGate.blindLock || !target) {
      gunLaneBlockedT = Math.max(0, gunLaneBlockedT - dt * 2);
      return true;
    }
    if (target.id !== gunLaneTargetId || timeS >= gunLaneNextCheckS) {
      gunLaneClear = botNominalGunLaneClear(entity, target, shell, deps.raycast);
      gunLaneTargetId = target.id;
      gunLaneNextCheckS = timeS + LOS_INTERVAL_S;
      gunLaneChecks++;
    }
    gunLaneBlockedT = gunLaneClear ? 0 : gunLaneBlockedT + dt;
    return gunLaneClear;
  }

  /**
   * Round 62 pacing (2026-09-24): the expected chance that the current lay lands on the target's silhouette —
   * the tier's persistent fire-control error (resampleAimError's σ, held for seconds) and the gun's own
   * dispersion, both in metres at this range, against the hull's width and most of its height. Steppe seed 1's
   * T-90M put eleven HEAT rounds at a bot 270-340 m away and hit none; a rack is finite and a bot that can close
   * should close before it fires.
   */
  function expectedHitChance(distance: number): number {
    if (!target || distance < 1) return 1;
    const m = tier.aimErrMult;
    const sigmaTierRad = ((spec.gun.baseAccuracy / 2) / 100) * Math.sqrt(Math.max(0, m * m - 1));
    const sigmaM = detMath.hypot(sigmaTierRad * distance,
      computeDispersionRadM(spec, entity.state, distance) * 0.5); // the reticle radius is 2σ
    if (sigmaM < 1e-3) return 1;
    const dims = target.spec.dims;
    const k = 1 / (sigmaM * Math.SQRT2);
    return erf((dims.widthM || 3) * 0.5 * k) * erf((dims.heightM || 2.4) * 0.4 * k);
  }

  /** The hit chance a shot needs: CONSERVE_HIT_CHANCE_FULL with a full rack, rising as the rounds go. */
  function conserveThreshold(): number {
    const combat = entity.combat;
    let fraction = 1;
    if (combat && Array.isArray(combat.ammo) && Array.isArray(combat.ammoCapacity)) {
      let have = 0;
      let capacity = 0;
      for (let slot = 0; slot < combat.ammo.length; slot++) {
        have += combat.ammo[slot] || 0;
        capacity += combat.ammoCapacity[slot] || 0;
      }
      if (capacity > 0) fraction = clamp(have / capacity, 0, 1);
    }
    return CONSERVE_HIT_CHANCE_FULL + (CONSERVE_HIT_CHANCE_EMPTY - CONSERVE_HIT_CHANCE_FULL) * (1 - fraction);
  }

  /**
   * Hold the round and close instead? Only at a bot or a passive target: the player-facing doctrine (a live
   * player is threatened from range, "threatened rather than hit") is untouched. Blind fire keeps its own rules.
   */
  function shouldConserve(timeS: number): boolean {
    if (!target || fireGate.blindFire || fireGate.blindLock || emptyRack) return false;
    if (orderActive() && order!.fire) {
      // a commander's fire discipline: 'press' takes every ready lay, 'hold' wants a likely hit
      if (order!.fire === 'press') return false;
      return hitChance < Math.max(conserveThreshold(), 0.7) + (conserving ? CONSERVE_CLOSE_MARGIN : 0);
    }
    if (!doctrineOf().conserveRounds) return false; // the side fires every ready lay (unlimited rounds, no stand-off)
    if (target.isPlayer && !targetPassive(timeS)) return false;
    return hitChance < conserveThreshold() + (conserving ? CONSERVE_CLOSE_MARGIN : 0);
  }

  /**
   * The Turbo Ball striker's shot at the ball (gameplay-modes-228; the ball is public): when its objective says the ball
   * lies toward the opponent goal (shootBall) and no enemy holds the gun, lay on the ball and fire (HE first) once the
   * gun bears, the ball is in sight and no teammate stands by the ball or on the line to it.
   */
  let ballShots = 0;
  function ballShotFirst(): boolean {
    const objective = getObjective?.();
    const ball = objective?.ballFirst && objective.shootBall ? objective.ball : null;
    if (!ball || !target) return false;
    const st = entity.state, tp = target.state.pos;
    return (ball.x - st.pos.x) ** 2 + (ball.z - st.pos.z) ** 2 < (tp.x - st.pos.x) ** 2 + (tp.z - st.pos.z) ** 2;
  }
  function shootTheBall(input: AiInput, timeS: number): boolean {
    const objective = getObjective?.();
    const ball = objective?.shootBall ? objective.ball : null;
    if (!ball) return false;
    const st = entity.state;
    if (heSlot >= 0 && slotHasAmmo(heSlot)) chosenSlot = heSlot;
    input.shellSlot = clamp(chosenSlot, 0, spec.gun.shells.length - 1);
    input.aimPoint.set(ball.x, ball.y, ball.z);
    input.fire = false;
    if ((entity.combat?.reload?.t ?? 0) > 1e-3) return true;
    const dx = ball.x - st.pos.x, dz = ball.z - st.pos.z, distance = detMath.hypot(dx, dz) || 1;
    _hullEuler.set(-(st.visualPitch || 0), st.yaw, st.visualRoll || 0, 'YXZ');
    quaternionFromEuler(_hullQuat, _hullEuler);
    _vF.set(detMath.sin(st.turretYaw) * detMath.cos(st.gunPitch), detMath.sin(st.gunPitch), detMath.cos(st.turretYaw) * detMath.cos(st.gunPitch))
      .applyQuaternion(_hullQuat).normalize();
    if (Math.abs(wrapAngle(detMath.atan2(dx, dz) - detMath.atan2(_vF.x, _vF.z))) > BALL_SHOT.bearRad) return true;
    if (!hasLos(st.pos.x, st.pos.y + selfEyeM, st.pos.z, ball.x, ball.y, ball.z)) return true;
    const friends = getAllies ? getAllies() : [];
    for (let i = 0; i < friends.length; i++) {
      const f = friends[i]!.state.pos;
      const along = clamp(((f.x - st.pos.x) * dx + (f.z - st.pos.z) * dz) / (distance * distance), 0, 1);
      const off = detMath.hypot(st.pos.x + dx * along - f.x, st.pos.z + dz * along - f.z);
      if (off < BALL_SHOT.clearM || detMath.hypot(f.x - ball.x, f.z - ball.z) < BALL_SHOT.clearM * BALL_SHOT.clearBallScale) return true;
    }
    input.fire = true;
    lastFiredAtS = timeS;
    ballShots++;
    return true;
  }

  /**
   * Air Support (air-support-270): a gun with no ground target answers an enemy aircraft it can elevate to — laid on where
   * its round meets the aircraft (the controller leads it from the aircraft's public flight), fired once the bore bears.
   */
  let airShots = 0;
  function shootAircraft(input: AiInput, timeS: number): boolean {
    const shell = selectedShell(entity.combat);
    const airShot = deps.intel?.airShot;
    if (!shell || !airShot) return false;
    const aim = airShot(shell.velocityMps || 1000, (spec.gunElevationDeg ?? 15) * Math.PI / 180);
    if (!aim) return false;
    const st = entity.state;
    input.aimPoint.set(aim.x, aim.y, aim.z);
    input.fire = false;
    if ((entity.combat?.reload?.t ?? 0) > 1e-3) return true;
    _hullEuler.set(-(st.visualPitch || 0), st.yaw, st.visualRoll || 0, 'YXZ');
    quaternionFromEuler(_hullQuat, _hullEuler);
    _vF.set(detMath.sin(st.turretYaw) * detMath.cos(st.gunPitch), detMath.sin(st.gunPitch), detMath.cos(st.turretYaw) * detMath.cos(st.gunPitch))
      .applyQuaternion(_hullQuat).normalize();
    const dx = aim.x - st.pos.x, dy = aim.y - (st.pos.y + selfEyeM), dz = aim.z - st.pos.z, d = detMath.hypot(dx, dy, dz) || 1;
    if ((_vF.x * dx + _vF.y * dy + _vF.z * dz) / d < AIR_SHOT_COS) return true;
    input.fire = true;
    lastFiredAtS = timeS;
    airShots++;
    return true;
  }

  function aimAndFire(input: AiInput, dt: number, timeS: number): void {
    if (!target || !enemyAlive(target)) {
      conserving = false;
      if (shootTheBall(input, timeS)) return;
      if (shootAircraft(input, timeS)) return;
      setIdleScan(input, timeS);
      return;
    }
    // Turbo Ball (ballFirst): the ball nearer than the tank target is the shot to take
    if (ballShotFirst() && shootTheBall(input, timeS)) { conserving = false; return; }
    const shell = selectedShell(entity.combat);
    if (!shell) {
      input.fire = false;
      conserving = false;
      return;
    }

    const distance = prepareLeadAim(shell);
    fireGate.blindFire = blindFireActive(timeS, distance);
    fireGate.blindLock = blindLockActive(timeS);
    if (fireGate.blindFire || fireGate.blindLock) applyBlindAim();
    applyAimError(distance, fireGate.blindFire || fireGate.blindLock);
    applyBallisticGunLay(shell);
    setShotInput(input);

    updateBasicFireGates(distance, timeS);
    updateAlignment(input, dt, timeS, distance);
    const accurateEnough = dispersionPass(dt);
    const gunReady = losClear && fireGate.reactionReady
      && fireGate.reloadReady && fireGate.rangeReady;
    hitChance = expectedHitChance(distance);
    conserving = shouldConserve(timeS);
    // the HE bypass of the penetration gate fires a real HE round only where its surface burst is worth a shell
    const gateOpen = penGateOk || (chosenSlot === heSlot && heWorth);
    const layReady = gunReady && accurateEnough && fireGate.aligned;
    const ordinaryShot = layReady && gateOpen && !conserving;
    if (layReady && gateOpen && conserving) conserveHolds++;
    const blindShot = fireGate.blindFire && fireGate.reactionReady
      && fireGate.reloadReady && fireGate.rangeReady && fireGate.aligned;
    // the physical gun lane is judged on the lay, not on the gate: a muzzle held behind a berm still schedules
    // the lane relocation while the probe (which casts from the same gun) finds no zone to open the gate for
    const clearGunLane = nominalGunLanePass(shell, dt, timeS, layReady);
    const friendlyRisk = updateFriendlyFireGate(
      input,
      shell,
      dt,
      (ordinaryShot && clearGunLane) || blindShot,
    );
    if (input.fire) lastFiredAtS = timeS;
    publishFireDebug(friendlyRisk);
  }
  const _dbg: Record<string, AiDebugValue> = {};
  /** Fire-gate fields kept raw by publishFireDebug and rounded when read (2026-10-13, the MP stream: the authority's
   * tick rounded them through toFixed strings for every bot, every tick, for a probe that reads them rarely). */
  const FIRE_DEBUG_DIGITS: Readonly<Record<string, number>> = { dispGateT: 1, penRatio: 2, yawErrMrad: 1, pitchErrMrad: 1, hitChance: 2 };
  function fireDebugView(): Record<string, AiDebugValue> {
    const view = { ..._dbg };
    for (const key in FIRE_DEBUG_DIGITS) {
      const value = view[key];
      if (typeof value === 'number') view[key] = +value.toFixed(FIRE_DEBUG_DIGITS[key]);
    }
    return view;
  }

  // ---- state machine -------------------------------------------------------

  /**
   * The one writer of `mode` (2026-11-02 audit M7). Every change runs the exit actions of the mode it leaves, so a
   * writer outside the switch below (a ram run, the press, a hit reaction, a commander's order…) can no longer skip
   * them: a flank's non-penetration count restarts however the flank ends (a ram run, the press or an ordered retreat
   * that took a flank left the count at 2, and the next bounce started a new flank), and a cover leg's point, its
   * reload roll and the engage crest it interrupted go with it (a stale roll sent the hull straight back to cover next
   * tick, through a push that suspends cover-seeking). Entry actions stay with the transitions that own them.
   */
  function setMode(next: AiMode): void {
    if (next === mode) return;
    if (mode === 'flank') {
      nonPenCount = 0;
    } else if (mode === 'seekCover') {
      hasMoveTarget = false;
      hasCoverPoint = false;
      coverRolled = false;
    }
    mode = next;
  }

  function stepPatrolState(): void {
    if (!target || !losClear) return;
    setMode('engage');
    hasMoveTarget = false;
    coverTimer = 0;
  }

  function updateEngageCoverSearch(): void {
    if (!target || !losClear || coverTimer > 0) return;
    coverTimer = COVER_INTERVAL_S;
    if (rng() < effCoverIQ() && findCrest(moveTarget, false)) hasMoveTarget = true;
  }

  function updateEngageReloadCover(): void {
    const cb = entity.combat;
    const reload = cb && cb.reload;
    if (!reload) return;
    if (reload.t <= 1e-3) {
      coverRolled = false;
      return;
    }
    if (!target || reload.t <= 2) return;
    if (!coverRolled) {
      coverRolled = true;
      coverRollPassed = rng() < effCoverIQ();
    }
    if (!coverRollPassed || !findCrest(coverPoint, true)) return;
    hasCoverPoint = true;
    setMode('seekCover');
  }

  function stepEngageState(timeS: number): void {
    if (!target && timeS - lastSeenAtS > TARGET_MEMORY_S + 6) {
      setMode('patrol');
      return;
    }
    updateEngageCoverSearch();
    updateEngageReloadCover();
  }

  function stepSeekCoverState(): void {
    const reload = entity.combat && entity.combat.reload;
    if (reload && reload.t > 0.6 && hasCoverPoint) return;
    setMode('engage'); // its exit actions clear the cover point, the roll and the engage crest
  }

  function stepFlankState(timeS: number): void {
    if (!target || !enemyAlive(target)) {
      setMode(target ? 'engage' : 'patrol'); // (the flank's exit restarts the non-penetration count)
      return;
    }
    // Round 60: Coastal seed 3's Strv 103 stood at 69° on the M1A2's side with the gate still closed, and every
    // flank it started "completed" at once — the ring now carries on toward the rear while the gate stays shut.
    const aspect = aspectAngle();
    const flankOpen = aspect > FLANK_ASPECT_RAD && (penGateOk || aspect > FLANK_REAR_ASPECT_RAD);
    if (timeS <= flankUntilS && !flankOpen && flankIndex < 3) {
      return;
    }
    setMode('engage');
    hasMoveTarget = false;
    probeTimer = 0;
  }

  function updateGunLimitNudge(dt: number, timeS: number): void {
    const st = entity.state;
    const aimPoint = entity.input.aimPoint;
    const yawPinned = st.atGunLimit && aimPoint && Math.abs(wrapAngle(
      detMath.atan2(aimPoint.x - st.pos.x, aimPoint.z - st.pos.z) -
      st.yaw - st.turretYaw,
    )) > 0.02;
    // (perf-249) nor does a rack with nothing that can hurt the target back up for depression (updateArcLimit's rule): it
    // has no shot to lay, and the back-up faces the hull it may be leaving
    if (mode !== 'engage' || !target || !losClear || !st.atGunLimit || yawPinned || emptyRack) {
      gunLimitT = 0;
      return;
    }
    gunLimitT += dt;
    if (gunLimitT <= GUN_LIMIT_NUDGE_S || timeS < nudgeUntilS) return;
    gunLimitT = 0;
    // no back-up while the arc limit's leg runs, nor into a face that stopped the last leg (see LEG_DEAD_M)
    const backX = -detMath.sin(st.yaw), backZ = -detMath.cos(st.yaw);
    if ((arcScoot && timeS < scootUntilS) || travelBlocked(backX, backZ)) return;
    nudgeUntilS = timeS + 1.2;
    beginLeg(1, backX, backZ);
  }

  function stepStateMachine(dt: number, timeS: number): void {

    switch (mode) {
      case 'patrol':
        stepPatrolState();
        break;
      case 'engage':
        stepEngageState(timeS);
        break;
      case 'seekCover':
        stepSeekCoverState();
        break;
      case 'flank':
        stepFlankState(timeS);
        break;
    }
    updateGunLimitNudge(dt, timeS);
  }

  // Both the low-speed detector and orbit watchdog escalate through this
  // same recovery policy. Low-speed wedges wait for a repeated strike;
  // orbiting proves a bad route immediately and skips that first-strike hold.
  function escalateStuckRecovery(timeS: number, requireRepeatedStrike: boolean): void {
    stuckStrikes++;
    strikeEvents++;
    if (requireRepeatedStrike && stuckStrikes < 2) return;
    // an escalated recovery is a wedge: the careful rules stand aside for a while (see WEDGE_RELEASE_S)
    if (timeS >= wedgeReleaseUntilS) wedgeReleases++;
    wedgeReleaseUntilS = timeS + WEDGE_RELEASE_S;

    detourSide = -detourSide;
    detourUntilS = timeS + UNSTICK_TIME_S + 6;
    // A live corner plan caused the wedge, so replace it immediately. With
    // no plan, let the wide detour own steering for the recovery window.
    if (routeActive) {
      routeActive = false;
      routeTimer = 0;
    } else {
      routeTimer = UNSTICK_TIME_S + 6;
    }
    if (mode === 'patrol' && waypoints.length > 1) {
      if (wpIndex < waypoints.length - 1) wpIndex++;
      else if (loopWaypoints) wpIndex = 0;
    } else if (hasMoveTarget) {
      hasMoveTarget = false;
    }
    if (hasVantage) vetoVantage();
    hasVantage = false;

    // Four failed legs mean the bot is pocketed rather than merely wedged.
    if (stuckStrikes >= 4) {
      if (timeS >= scootUntilS && escapePocket()) stuckStrikes = 0;
      else stuckStrikes = 2;
    }
  }

  function resetStepIntent(input: AiInput): boolean {
    openTickTurn();
    allyYielding = false;
    allyAvoidingId = null;
    allyClosestM = Infinity;
    input.actionBits = 0;
    const combat = entity.combat;
    if (!combat?.destroyed) return false;
    input.throttle = 0;
    input.steer = 0;
    input.brake = false;
    input.fire = false;
    return true;
  }

  function updateSurvivalMemory(timeS: number): void {
    const combat = entity.combat;
    if (combat?.hp == null) return;
    if (timeS > burstDamageUntilS) burstDamage = 0;
    if (combat.hp < lastHp) {
      burstDamage += lastHp - combat.hp;
      burstDamageUntilS = timeS + BURST_RETREAT_WINDOW_S;
    }
    lastHp = combat.hp;
  }

  function updatePerception(dt: number, timeS: number): void {
    losTimer -= dt;
    probeTimer -= dt;
    coverTimer -= dt;
    errTimer -= dt;
    obstacleTimer -= dt;
    routeTimer -= dt;
    if (obstacleTimer <= 0) {
      obstacles = deps.getObstacles();
      obstacleTimer = OBSTACLE_REFRESH_S;
    }
    if (losTimer <= 0) {
      acquireTarget(timeS);
      losTimer = LOS_INTERVAL_S * (0.8 + rng() * 0.4);
    }
    if (target) lastEngagedS = timeS;
    if (probeTimer <= 0 && target) {
      runProbes();
      probeTimer = PROBE_INTERVAL_S * (0.8 + rng() * 0.4);
    }
    if (errTimer <= 0) resampleAimError();
    if (mode === 'engage' && target && !losClear) {
      losBlockedT += dt;
      return;
    }
    losBlockedT = 0;
    if (losClear) hasVantage = false;
  }

  function nearestLivingEnemy(): AiEntity | null {
    const enemies = deps.getEnemies();
    const position = entity.state.pos;
    let nearest: AiEntity | null = null;
    let nearestDistanceSq = Infinity;
    // a target left alone for its level is searched for only when no other enemy lives
    let others = false;
    for (let index = 0; index < enemies.length && !others; index++) {
      others = enemyAlive(enemies[index]) && enemies[index].id !== unbearableId;
    }
    for (let index = 0; index < enemies.length; index++) {
      const candidate = enemies[index];
      if (!enemyAlive(candidate) || (others && candidate.id === unbearableId)) continue;
      const dx = candidate.state.pos.x - position.x;
      const dz = candidate.state.pos.z - position.z;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq >= nearestDistanceSq) continue;
      nearestDistanceSq = distanceSq;
      nearest = candidate;
    }
    return nearest;
  }

  /** The pre-round-62 leg: the midpoint, then the enemy's 50 m sector, for the local corner-hop router. */
  function routeTowardEnemySector(enemy: AiEntity): void {
    const position = entity.state.pos;
    const sectorX = Math.round(enemy.state.pos.x / 50) * 50;
    const sectorZ = Math.round(enemy.state.pos.z / 50) * 50;
    claimWaypoints('sector', false);
    waypoints.push({ x: (position.x + sectorX) / 2, z: (position.z + sectorZ) / 2 });
    waypoints.push({ x: sectorX, z: sectorZ });
    if (mode === 'seekCover') setMode('engage');
  }

  // Round 62 pacing (2026-09-24, server/battlePacing: Urban seeds 0 and 2, Ruinspires seed 3). The survivor had
  // no target for 200-400 s and the 8 s no-contact search re-routed it every window to the same midpoint it
  // could not reach among the blocks and ruins — the corner-hop router sees one box 85 m ahead, and the
  // midpoint of Urban seed 0's search stood inside a building. A search leg is now planned over the match's
  // navigation grid (deps.planRoute: the same planner that lays the opening routes), so its waypoints are cells
  // the hull can actually reach; a goal in another connected component is skipped, not driven at. The goals
  // rotate — the enemy's sector, the last sighting, the mission objective, then a sweep ring round the sector
  // whose bearing turns with every leg, then a wider ring — and a leg is given up only on its own evidence:
  // its route consumed without contact, SEARCH_LEG_STRIKES stuck strikes, or its time budget spent. Contact
  // resets the escalation; a bot without contact therefore keeps moving toward where the enemy can be.
  function searchCandidateGoal(kind: string, enemy: AiEntity, out: Position2): boolean {
    const position = entity.state.pos;
    if (kind === 'sector') {
      out.x = Math.round(enemy.state.pos.x / 50) * 50;
      out.z = Math.round(enemy.state.pos.z / 50) * 50;
      return true;
    }
    if (kind === 'seen') {
      if (nowS - lastSeenAtS > SEARCH_SEEN_MAX_AGE_S) return false;
      out.x = lastSeen.x;
      out.z = lastSeen.z;
      return true;
    }
    if (kind === 'objective') {
      const objective = getObjective ? getObjective() : null;
      if (!objective) return false;
      out.x = objective.x;
      out.z = objective.z;
      return true;
    }
    // 'sweep' / 'wide': a ring round the enemy's sector; the first bearing faces the hull, the next ones
    // alternate sides further round (0, +45°, -45°, +90°, …) so consecutive legs look from different sides
    const radius = kind === 'wide' ? SEARCH_WIDE_RING_M : SEARCH_SWEEP_RING_M;
    const base = detMath.atan2(position.x - enemy.state.pos.x, position.z - enemy.state.pos.z);
    const k = searchSweepIndex++;
    const angle = base + Math.ceil(k / 2) * (TAU / 8) * (k % 2 ? 1 : -1);
    out.x = clamp(enemy.state.pos.x + detMath.sin(angle) * radius, -470, 470);
    out.z = clamp(enemy.state.pos.z + detMath.cos(angle) * radius, -470, 470);
    return !hf.getNormalAt || hf.getNormalAt(out.x, out.z).y >= SPOT_NORMAL_Y_MIN;
  }

  function setSearchWaypoints(
    route: ReadonlyArray<readonly [number, number]>, owner: 'search' | 'level' = 'search',
  ): void {
    claimWaypoints(owner, false);
    for (let i = 0; i < route.length; i++) waypoints.push({ x: route[i][0], z: route[i][1] });
    // the search and level legs are the planner's routes (268, item 10): a straight start skips their ingress
    waypointsPlanned = true;
    skipReachedIngress();
  }

  /**
   * A route round liquid (sim/botRoutePlanner.ts planDryRoute) keeps its snapped ingress, the grid cell nearest the
   * hull, as its first waypoint wherever that cell lies; the other grid's routes drop the cell when the hull reaches
   * the next waypoint straight (clearRoute). The controller takes every one-way route the same way (268, item 10): a
   * hull that reaches the second waypoint on a dry, solid-free straight leg starts there. On Autumn, the one rotation
   * map that routes round liquid, a moving objective replans a hunter's route as often as once a second, and each route
   * began at a cell up to 18 m off, often behind the hull: it circled back to it at speed, and the Horde's zombies spent
   * the wave weaving (advance 0.63-0.81 on Autumn, 0.86-0.97 on every other map).
   */
  function skipReachedIngress(): void {
    if (!liquidSafe || wpIndex !== 0 || waypoints.length < 2) return;
    const position = entity.state.pos, next = waypoints[1];
    const dx = next.x - position.x, dz = next.z - position.z, distance = detMath.hypot(dx, dz);
    if (!(distance > 0.5)) return;
    if (!liquidSafe(position.x, position.z, detMath.atan2(dx, dz), distance)) return;
    if (findBlockingObstacle(position.x, position.z, dx, dz, distance, spec.dims.widthM * 0.5 + 1.4)) return;
    wpIndex = 1;
  }

  function startSearchLeg(kind: string, goalX: number, goalZ: number, routeLengthM: number, timeS: number): void {
    searching = true;
    searchKind = kind;
    searchGoal.x = goalX;
    searchGoal.z = goalZ;
    searchLegs++;
    searchLegStartS = timeS;
    searchLegBudgetS = clamp(SEARCH_LEG_MIN_S + routeLengthM / SEARCH_LEG_SPEED_MPS, SEARCH_LEG_MIN_S, SEARCH_LEG_MAX_S);
    searchLegStartDistM = detMath.hypot(goalX - entity.state.pos.x, goalZ - entity.state.pos.z);
    searchStrikesAtStart = strikeEvents;
    searchDisplacedAtS = -1;                 // the leg drives its own route
    searchNextCheckS = timeS + SEARCH_CHECK_S;
    pressUntilS = timeS + STALEMATE_PUSH_S;
    hasMoveTarget = false;
    hasCoverPoint = false;
    hasVantage = false;
    if (mode === 'seekCover' || mode === 'engage') setMode('patrol');
  }

  function beginSearchLeg(enemy: AiEntity, timeS: number): void {
    const position = entity.state.pos;
    const order = SEARCH_ORDER[Math.min(searchFailures, SEARCH_ORDER.length - 1)];
    const goal = searchScratch;
    for (let i = 0; i < order.length; i++) {
      const kind = order[i];
      if (!searchCandidateGoal(kind, enemy, goal)) continue;
      let routeLength = detMath.hypot(goal.x - position.x, goal.z - position.z);
      if (routeLength < SEARCH_GOAL_ARRIVE_M) continue;
      if (deps.planRoute) {
        const route = deps.planRoute(position, goal);
        if (!route.length) continue; // another connected component: not a goal
        const end = route[route.length - 1];
        if (kind !== 'wide' && detMath.hypot(end[0] - goal.x, end[1] - goal.z) > SEARCH_PROJECTION_M) continue;
        setSearchWaypoints(route);
        routeLength = 0;
        let previousX = position.x;
        let previousZ = position.z;
        for (let p = 0; p < route.length; p++) {
          routeLength += detMath.hypot(route[p][0] - previousX, route[p][1] - previousZ);
          previousX = route[p][0];
          previousZ = route[p][1];
        }
      } else {
        claimWaypoints('search', false);
        waypoints.push({ x: (position.x + goal.x) / 2, z: (position.z + goal.z) / 2 });
        waypoints.push({ x: goal.x, z: goal.z });
      }
      startSearchLeg(kind, goal.x, goal.z, routeLength, timeS);
      return;
    }
    // nothing plans from here (a courtyard the 25 m grid reads as solid): the local router gets the old leg
    routeTowardEnemySector(enemy);
    const sector = waypoints[waypoints.length - 1];
    startSearchLeg('direct', sector.x, sector.z, detMath.hypot(sector.x - position.x, sector.z - position.z), timeS);
  }

  /** Another owner's route took the search leg's waypoints (claimWaypoints): the leg waits for it, judged neither way. */
  function displaceSearchLeg(): void {
    searchDisplacedAtS = nowS;
    searchLegsDisplaced++;
  }

  function updateSearchLeg(enemy: AiEntity, timeS: number): void {
    if (timeS < searchNextCheckS) return;
    searchNextCheckS = timeS + SEARCH_CHECK_S;
    pressUntilS = timeS + STALEMATE_PUSH_S; // the search keeps the pressure semantics of the old push windows
    // displaced (round 2, U16): the leg's budget, strikes and sector were evidence about a route it no longer drives, so
    // none of them ends the wait; the route in place (a commander's point, a retreat's support, the mode's route push)
    // is driven out first, and the next leg starts its own baselines (startSearchLeg)
    if (searchDisplacedAtS >= 0) {
      if (routeUsedUp() || timeS - searchDisplacedAtS > SEARCH_DISPLACED_MAX_S) beginSearchLeg(enemy, timeS);
      return;
    }
    const position = entity.state.pos;
    const consumed = routeUsedUp();
    const stuck = strikeEvents - searchStrikesAtStart >= SEARCH_LEG_STRIKES;
    const overBudget = timeS - searchLegStartS > searchLegBudgetS;
    const enemyMoved = searchKind === 'sector'
      && detMath.hypot(enemy.state.pos.x - searchGoal.x, enemy.state.pos.z - searchGoal.z) > 120;
    if (!consumed && !stuck && !overBudget && !enemyMoved) return;
    // a leg that ran out of time but halved its distance to the goal is progress, not a failure: it is
    // re-planned from here toward the same goals rather than rotated away from them
    const progressed = overBudget && !stuck && !consumed
      && detMath.hypot(searchGoal.x - position.x, searchGoal.z - position.z) < searchLegStartDistM * 0.5;
    if ((consumed || stuck || overBudget) && !progressed) searchFailures++; // the leg ended without contact
    beginSearchLeg(enemy, timeS);
  }

  function updateStalematePolicy(timeS: number): void {
    const hasContact = !!(target && enemyAlive(target))
      || timeS - lastSeenAtS < TARGET_MEMORY_S + 6;
    if (hasContact) {
      if (searching) {
        searching = false;
        searchFailures = 0;
      }
      if (timeS - lastFiredAtS > doctrineOf().stalemateSilentS && timeS >= pressUntilS) {
        pressUntilS = timeS + STALEMATE_PUSH_S;
        hasMoveTarget = false;
        hasCoverPoint = false;
        if (mode === 'seekCover' || mode === 'patrol') setMode('engage');
        if (target && !losClear && findVantage()) hasVantage = true;
        // the push's halt waits until the gun may fire on the contact (the reaction gate; see SETTLE_STARVED_S)
        if (target && losClear && !conserving && !emptyRack && timeS - acquiredAtS >= tier.reactionS && !doctrineOf().rush) {
          settleUntilS = timeS + 3.5;
        }
      }
      return;
    }
    // Deployment limits distant opening shots, not movement toward the battle. A labelled mission owns the hull's
    // waypoints (gameplay-modes-228: the search's leg used to replace a mission's route, outlive the contact and end in
    // the 20 s mission release; 6-28 % of Frontline samples): the objective already says where to go.
    // (missionOwnsRoute: the classic controller lets the search take a mission's hull, as it always did)
    const ownsRoute = doctrineOf().missionOwnsRoute;
    const maySearch = timeS >= 25 && timeS - lastFiredAtS > 25 && !emptyRack // an empty rack retires, it does not hunt
      && !(ownsRoute && getObjective?.()?.mission);
    if (!maySearch) {
      if (ownsRoute && searching && getObjective?.()?.mission) { searching = false; searchFailures = 0; }
      return;
    }
    const enemy = doctrineOf().searchRouting === 'spotted' ? honestSearchGoal() : nearestLivingEnemy();
    if (!enemy) return;
    if (!searching) beginSearchLeg(enemy, timeS);
    else updateSearchLeg(enemy, timeS);
  }

  // The honest search goal (searchRouting 'spotted'): the team's freshest sighting, else the enemy's public deployment
  // centre, as a stand-in the search legs read like an enemy (searchCandidateGoal and updateSearchLeg read its position).
  const searchGhost = { id: '__search__', team: '', state: { pos: { x: 0, y: 0, z: 0 } } } as unknown as AiEntity;
  function honestSearchGoal(): AiEntity | null {
    const point = deps.intel?.freshestContact() ?? deps.intel?.enemyDeployment() ?? null;
    if (!point) return null;
    searchGhost.state.pos.x = point.x;
    searchGhost.state.pos.z = point.z;
    return searchGhost;
  }

  function currentTargetDistance(): number {
    if (!target) return Infinity;
    const position = entity.state.pos;
    return detMath.hypot(
      target.state.pos.x - position.x,
      target.state.pos.z - position.z,
    );
  }

  function beginScoot(durationS: number, line = 0, arc = false, kind: typeof scootKind = arc ? 'arc' : 'scoot'): void {
    if (doctrineOf().rush) return; // the hunt owns a rusher's hull: no relocation leg is ever driven
    scootUntilS = nowS + durationS;
    scootKind = kind;
    scootLine = line;
    arcScoot = arc;
    hasMoveTarget = false;
    hasCoverPoint = false;
    if (mode === 'seekCover') setMode('engage');
    beginLeg(2, scootPoint.x - entity.state.pos.x, scootPoint.z - entity.state.pos.z);
    if (arc) nudgeUntilS = -1; // the arc limit's leg owns the hull: a back-up under way ends (see LEG_DEAD_M)
  }

  /** A back-up (kind 1) or a scoot leg (kind 2) begins here, trying the travel (dx, dz) (see LEG_DEAD_M). */
  function beginLeg(kind: number, dx: number, dz: number): void {
    const st = entity.state;
    const length = detMath.hypot(dx, dz);
    legKind = kind;
    leg.x = st.pos.x;
    leg.z = st.pos.z;
    leg.yaw = st.yaw;
    leg.atS = nowS;
    leg.dirX = length > 1e-6 ? dx / length : 0;
    leg.dirZ = length > 1e-6 ? dz / length : 0;
    leg.driven = kind === 1;
  }

  /** Is travel along the unit vector (dx, dz) one a dead leg tried, while that is kept out of the legs? */
  function travelBlocked(dx: number, dz: number): boolean {
    return nowS < blockedTravel.untilS && dx * blockedTravel.x + dz * blockedTravel.z > DEAD_LEG_AWAY_COS;
  }

  /**
   * Judge the leg under way once it is due (a back-up at its end, a scoot leg LEG_DEAD_CHECK_S in or at its end): one
   * that went nowhere is a stuck strike, its travel is kept out of the next legs for DEAD_LEG_AWAY_S (no back-up into
   * the same face, no relocation cell that way), and a scoot leg ends so the next pick can go another way. A scoot leg
   * nothing drove is not judged.
   */
  function updateDeadLegs(timeS: number): void {
    if (arcScoot && timeS >= scootUntilS) arcScoot = false;
    if (legKind === 0) return;
    if (legKind === 2) {
      const ended = timeS >= scootUntilS;
      if (!leg.driven) {
        if (ended) legKind = 0;
        return;
      }
      if (!ended && timeS - leg.atS < LEG_DEAD_CHECK_S) return;
    } else if (timeS < nudgeUntilS) {
      return;
    }
    const st = entity.state;
    const kind = legKind;
    legKind = 0;
    if (detMath.hypot(st.pos.x - leg.x, st.pos.z - leg.z) >= LEG_DEAD_M
      || Math.abs(wrapAngle(st.yaw - leg.yaw)) >= LEG_DEAD_TURN_RAD) return;
    deadLegs++;
    stuckStrikes++;
    strikeEvents++;
    blockedTravel.x = leg.dirX;
    blockedTravel.z = leg.dirZ;
    blockedTravel.untilS = timeS + DEAD_LEG_AWAY_S;
    if (kind === 2 && timeS < scootUntilS) {
      scootUntilS = -1;
      arcScoot = false;
    }
  }

  function updateShotRelocation(combat: CombatState | undefined, timeS: number): void {
    const reloadTime = combat?.reload?.t ?? 0;
    if (reloadTime > prevReloadT + 1) {
      const position = entity.state.pos;
      if (detMath.hypot(position.x - spotPos.x, position.z - spotPos.z) > 22) {
        spotPos.x = position.x;
        spotPos.z = position.z;
        shotsFromSpot = 0;
      }
      shotsFromSpot++;
      if (target) { // a round left the gun at the target: it counts against this spot until a hit reports back
        if (target.id !== missStreakTargetId
            || detMath.hypot(position.x - missSpot.x, position.z - missSpot.z) > MISS_SPOT_M) {
          missStreakTargetId = target.id;
          missStreak = 0;
          missSpot.x = position.x;
          missSpot.z = position.z;
        }
        missStreak++;
        missLastShotS = timeS;
      }
      const shouldScoot = tune.scootAfter > 0 && doctrineOf().scoot
        && shotsFromSpot >= tune.scootAfter
        && timeS >= scootUntilS
        && !targetPassive(timeS); // round 60 pacing: a solution on a passive target is kept, not scooted away from
      if (shouldScoot && casemate) {
        const line = pickLineScoot();
        if (line) beginScoot(CASEMATE_SCOOT_S, line);
      } else if (shouldScoot && pickScoot()) beginScoot(14);
    }
    prevReloadT = reloadTime;
  }

  function updateProbeRelocation(dt: number, timeS: number): void {
    // an empty rack's probe finds no zone because no round is aboard, not because the hull is masked: its scoots cut
    // every ram run short (see RAM_FINISH_MARGIN)
    probeMissT = probeMiss && target && losClear && !emptyRack ? probeMissT + dt : 0;
    if (probeMissT <= 6 || timeS < scootUntilS || !doctrineOf().scoot) return;
    if (pickScoot()) beginScoot(10, 0, false, 'probe');
    probeMissT = 0;
  }

  function hasDisabledTrack(combat: CombatState | undefined): boolean {
    const modules = combat?.modules;
    return modules?.trackL?.state === 'red' || modules?.trackR?.state === 'red';
  }

  function shouldFallback(
    combat: CombatState | undefined,
    opponent: AiEntity,
    timeS: number,
    distance: number,
  ): boolean {
    const fallbackScale = doctrineOf().fallbackScale;
    if (timeS < fallbackUntilS || timeS < fallbackCdS || mode !== 'engage' || !getAllies || fallbackScale <= 0) {
      return false;
    }
    // round 60 pacing: nothing is shooting — a passive target is finished, not retreated from
    if (targetPassive(timeS) && timeS >= underFireUntilS) return false;
    const targetHealth = opponent.combat;
    if (targetHealth?.maxHp && targetHealth.hp / targetHealth.maxHp < 0.18) return false;
    if (distance >= roleHoldR() * 1.35) return false;
    const hpFraction = combat?.maxHp ? combat.hp / combat.maxHp : 1;
    const reloading = !!combat?.reload && combat.reload.t > 0.8;
    const burstHit = !!combat?.maxHp && timeS <= burstDamageUntilS
      && burstDamage / combat.maxHp >= BURST_RETREAT_FRAC / fallbackScale
      && (reloading || outnumberedSolo());
    return hpFraction < FALLBACK_HP_FRAC[role] * fallbackScale || hasDisabledTrack(combat) || burstHit;
  }

  function nearestSupport(): AiEntity | null {
    if (!getAllies) return null;
    const position = entity.state.pos;
    let nearest: AiEntity | null = null;
    let nearestDistanceSq = Infinity;
    const friends = getAllies();
    for (let index = 0; index < friends.length; index++) {
      const friend = friends[index];
      if (!friend?.state) continue;
      const dx = friend.state.pos.x - position.x;
      const dz = friend.state.pos.z - position.z;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq <= 25 * 25 || distanceSq >= nearestDistanceSq) continue;
      nearestDistanceSq = distanceSq;
      nearest = friend;
    }
    return nearestDistanceSq < 400 * 400 ? nearest : null;
  }

  function setUnsupportedFallback(opponent: AiEntity): void {
    const position = entity.state.pos;
    let awayX = position.x - opponent.state.pos.x;
    let awayZ = position.z - opponent.state.pos.z;
    const length = detMath.hypot(awayX, awayZ) || 1;
    awayX /= length;
    awayZ /= length;
    fallbackPoint.x = clamp(position.x + awayX * 75, -470, 470);
    fallbackPoint.z = clamp(position.z + awayZ * 75, -470, 470);
    fallbackReverse = true;
  }

  function setSupportedFallback(support: AiEntity): void {
    const position = entity.state.pos;
    fallbackPoint.x = support.state.pos.x;
    fallbackPoint.z = support.state.pos.z;
    const supportYaw = detMath.atan2(
      fallbackPoint.x - position.x,
      fallbackPoint.z - position.z,
    );
    fallbackReverse = casemate || Math.abs(wrapAngle(supportYaw - entity.state.yaw)) > Math.PI * 0.55;
  }

  function maybeStartFallback(
    combat: CombatState | undefined,
    timeS: number,
    distance: number,
  ): void {
    if (!target || !shouldFallback(combat, target, timeS, distance)) return;
    const support = nearestSupport();
    if (support) setSupportedFallback(support);
    else setUnsupportedFallback(target);
    fallbackUntilS = timeS + FALLBACK_S;
    fallbackCdS = timeS + FALLBACK_CD_S;
    burstDamage = 0;
    hasMoveTarget = false;
    hasCoverPoint = false;
  }

  /**
   * Round 62 pacing (2026-09-24): the empty rack. The standard ruleset resupplies nothing (matchRuleset.ts:
   * ammo 'spec', no respawn), so a bot whose slots are all at zero has two options the rules already model —
   * the kinetic ram law both authorities apply to enemy contacts (damage.ts ramDamage), or retiring. It rams
   * only when the law says the exchange is survivable: the rams a kill needs, at the closing speed a straight
   * run reaches, cost at most RAM_SELF_BUDGET_FRAC of its own hull. Otherwise it keeps EMPTY_RETIRE_M from
   * every enemy and leaves the finish to its team. Against a passive target the run that finishes it is judged,
   * and capped (ramCapMps), at the slowest closing speed that still finishes it (see RAM_FINISH_MARGIN).
   */
  function ramWorthAgainst(opponent: AiEntity): boolean {
    ramCapMps = Infinity;
    const mine = entity.combat;
    const theirs = opponent.combat;
    if (!mine || !theirs || theirs.destroyed) return false;
    const closing = Math.min(RAM_MAX_CLOSING_MPS,
      ((spec.topSpeedKmh || 0) / 3.6) * RAM_APPROACH_EFFICIENCY);
    const split = ramDamage(spec.weightTons, opponent.spec.weightTons, closing);
    if (!(split.toB > 0)) return false;
    const hp = Math.max(1, theirs.hp);
    const ramsNeeded = Math.ceil(hp / split.toB);
    if (ramsNeeded === 1 && opponent === target && targetPassive(nowS)) {
      const need = hp * RAM_FINISH_MARGIN;
      if (need < split.toB) {
        // the pool grows monotonically with the closing speed: bisect for the slowest run whose share reaches `need`
        let lo = 0, hi = closing;
        for (let i = 0; i < 16; i++) {
          const mid = (lo + hi) * 0.5;
          if (ramDamage(spec.weightTons, opponent.spec.weightTons, mid).toB >= need) hi = mid;
          else lo = mid;
        }
        const cap = Math.min(closing, Math.max(hi, RAM_CAP_MIN_MPS));
        const run = ramDamage(spec.weightTons, opponent.spec.weightTons, cap);
        if (!(run.toA < mine.hp * RAM_SELF_BUDGET_FRAC)) return false;
        ramCapMps = cap;
        return true;
      }
    }
    return ramsNeeded * split.toA < mine.hp * RAM_SELF_BUDGET_FRAC;
  }

  /** The spent-rack dwell and verdict (see RACK_SPENT_S). */
  function updateSpentRack(dt: number, timeS: number): void {
    if (rackSpentId !== null && timeS >= rackSpentUntilS) rackSpentId = null;
    if (!target || !enemyAlive(target)) return;
    if (target.id !== rackDwellId) {
      rackDwellId = target.id;
      rackSpentT = 0;
    }
    if (target.id === rackSpentId) return;
    // a shut gate on visible zones is evidence against the rack; an open one clears it; no sight proves nothing
    if (penGateOk || heWorth) rackSpentT = 0;
    else if (losClear && !probeMiss && currentTargetDistance() <= RACK_SPENT_RANGE_M) rackSpentT += dt;
    if (rackSpentT < RACK_SPENT_S) return;
    rackSpentT = 0;
    rackSpentId = target.id;
    rackSpentUntilS = timeS + RACK_SPENT_FOR_S;
    rackSpentVerdicts++;
  }

  /** A living teammate with a round aboard: the retirement leaves the finish to it (wrecks and empty racks cannot). */
  function teammateCanFire(): boolean {
    if (!getAllies) return false;
    const friends = getAllies();
    for (let i = 0; i < friends.length; i++) {
      const friend = friends[i];
      if (!friend || friend === entity || friend.modeActive === false || friend.combat?.destroyed) continue;
      const ammo = friend.combat?.ammo;
      if (!Array.isArray(ammo)) return true; // no rack ledger: an armed hull
      for (let slot = 0; slot < ammo.length; slot++) if ((ammo[slot] || 0) > 0) return true;
    }
    return false;
  }

  /** The last run (see EMPTY_RETIRE_M): nobody left to finish the target, and it will not come to this hull. */
  function lastRunDue(timeS: number): boolean {
    return targetPassive(timeS) && !teammateCanFire();
  }

  function updateEmptyRack(dt: number, timeS: number): void {
    updateSpentRack(dt, timeS);
    emptyRack = firstAvailableSlot() < 0 || (!!target && target.id === rackSpentId);
    if (!emptyRack) {
      ramming = false;
      lastRun = false;
      ramCapMps = Infinity;
      return;
    }
    if (ramming && timeS < ramCommitUntilS && target && enemyAlive(target)) return; // a run is committed
    const wasRamming = ramming;
    const canRun = !!target && enemyAlive(target) && losClear;
    ramming = canRun && ramWorthAgainst(target!);
    // ramWorthAgainst left the cap at Infinity on a refusal: the last run is driven at full speed
    lastRun = canRun && !ramming && lastRunDue(timeS);
    if (lastRun) {
      ramming = true;
      if (!wasRamming) lastRuns++;
    }
    if (ramming) {
      if (!wasRamming) ramRuns++;
      ramCommitUntilS = timeS + 4; // re-judge the exchange every few seconds, not every tick
      hasMoveTarget = false;
      hasCoverPoint = false;
      hasVantage = false;
      scootUntilS = -1;
      settleUntilS = -1;
      passivePressing = false;
      if (mode === 'seekCover' || mode === 'flank') setMode('engage');
    }
  }

  let squadThinkAtS = 0, squadFlankAtS = -Infinity;
  function updateSquadManeuver(timeS: number, distance: number): void {
    if (timeS < squadThinkAtS) return;
    squadThinkAtS = timeS + 1;
    if (!target || !losClear || !getAllies || orderActive() || getObjective?.()?.mission || emptyRack
        || mode !== 'engage' || distance < 70 || distance > 280
        || timeS < squadFlankAtS + 22 || (entity.combat?.hp ?? 1) / (entity.combat?.maxHp ?? 1) < .45) return;
    // The slow/armoured hull pins the target while one faster teammate changes
    // angle. Elect by mobility then ID, so controllers agree without messages
    // or random side choices. Existing flanks count as a commitment.
    let partners = 0, betterFlankers = 0, alreadyFlanking = false;
    const mobility = (spec.topSpeedKmh ?? 40) + (role === 'flanker' ? 20 : 0);
    for (const friend of getAllies()) {
      if (!friend || friend === entity || friend.modeActive === false || friend.combat?.destroyed) continue;
      const ctl = (friend as ControllerOwnedEntity).aiCtl ?? (friend as ControllerOwnedEntity).ai;
      if (ctl?.targetId !== target.id || detMath.hypot(friend.state.pos.x - entity.state.pos.x, friend.state.pos.z - entity.state.pos.z) > 220) continue;
      partners++;
      if (ctl.state === 'flank') alreadyFlanking = true;
      if ((friend.combat?.hp ?? 1) / (friend.combat?.maxHp ?? 1) < .45) continue;
      const rank = (friend.spec.topSpeedKmh ?? 40) + (roleOf(friend.spec) === 'flanker' ? 20 : 0);
      if (rank > mobility || (rank === mobility && friend.id < entity.id)) betterFlankers++;
    }
    if (!partners || betterFlankers || alreadyFlanking) return;
    squadFlankAtS = timeS;
    startFlank(timeS);
  }

  /** Is the target on another level the gun cannot be laid on from here (see ELEVATION_LOCK_S)? */
  function targetOffLevel(candidate: AiEntity): boolean {
    const position = entity.state.pos, other = candidate.state.pos;
    const rise = other.y - position.y;
    if (Math.abs(rise) < ELEVATION_LEVEL_M) return false;
    return !withinGunArc(detMath.atan2(rise, Math.max(1, detMath.hypot(other.x - position.x, other.z - position.z))));
  }

  function endLevelRoute(): void {
    levelRouting = false;
    levelRouteTargetId = null;
    // the leg clears only its own route (a route another driver wrote over it ended the leg there: claimWaypoints)
    if (routeOwner === 'level') claimWaypoints('none', loopWaypoints);
  }

  /** Another owner took the level route's waypoints (claimWaypoints): the leg ends with them, judged neither way. */
  function supersedeLevelRoute(): void {
    levelRouting = false;
    levelRouteTargetId = null;
    levelRoutesSuperseded++;
  }

  function markUnbearable(candidate: AiEntity, timeS: number): void {
    unbearableId = candidate.id;
    unbearableUntilS = timeS + UNBEARABLE_S;
    unbearableVerdicts++;
  }

  /** A route to the target's own level, when the grid has one short enough: the hull drives it (driveCurrentMode). */
  function beginLevelRoute(candidate: AiEntity, timeS: number): boolean {
    if (!deps.planRoute) return false;
    const position = entity.state.pos;
    levelGoal.x = candidate.state.pos.x;
    levelGoal.z = candidate.state.pos.z;
    levelGoal.y = candidate.state.pos.y;
    const route = deps.planRoute(position, levelGoal, LEVEL_ROUTE_OPTIONS);
    if (!route.length) return false;
    let length = 0, previousX = position.x, previousZ = position.z;
    for (let i = 0; i < route.length; i++) {
      length += detMath.hypot(route[i][0] - previousX, route[i][1] - previousZ);
      previousX = route[i][0];
      previousZ = route[i][1];
    }
    if (length > LEVEL_ROUTE_MAX_M) return false;
    setSearchWaypoints(route, 'level');
    levelRouting = true;
    levelRouteTargetId = candidate.id;
    levelRouteUntilS = timeS + length / LEVEL_ROUTE_SPEED_MPS + LEVEL_ROUTE_SLACK_S;
    levelRouteStrikes = strikeEvents;
    levelRoutes++;
    hasMoveTarget = false;
    hasCoverPoint = false;
    hasVantage = false;
    scootUntilS = -1;
    settleUntilS = -1;
    passivePressing = false;
    return true;
  }

  /** The other-level verdict and the route that changes level (see ELEVATION_LOCK_S). */
  function updateElevationLock(dt: number, timeS: number): void {
    if (unbearableId !== null && timeS >= unbearableUntilS) unbearableId = null;
    if (levelRouting) {
      const lost = !target || !enemyAlive(target) || target.id !== levelRouteTargetId;
      // the route ends on the target's level with the target in sight (the gun fires on the way whenever it bears;
      // walking away from a cliff brings the angle into the arc long before the deck comes into view, and the top
      // of a ramp is no place to stop)
      const onLevel = !lost && Math.abs(target!.state.pos.y - entity.state.pos.y) < ELEVATION_LEVEL_M;
      if (lost || (onLevel && losClear)) {
        endLevelRoute();
        return;
      }
      const last = waypoints[waypoints.length - 1];
      const usedUp = !last || (wpIndex >= waypoints.length - 1
        && detMath.hypot(last.x - entity.state.pos.x, last.z - entity.state.pos.z) < ARRIVE_DIST_M * 2);
      if (usedUp || timeS >= levelRouteUntilS || strikeEvents - levelRouteStrikes >= LEVEL_ROUTE_STRIKES) {
        endLevelRoute();
        // arrived on its level, the ordinary engagement takes over; short of it, the target is left alone
        if (!onLevel) markUnbearable(target!, timeS);
      }
      return;
    }
    if (!target || !enemyAlive(target) || !targetOffLevel(target)) {
      elevationLockT = 0;
      return;
    }
    elevationLockT += dt;
    if (elevationLockT < ELEVATION_LOCK_S) return;
    elevationLockT = 0;
    // a mission objective keeps the hull; only a free hull takes the long way to another level
    if (getObjective?.()?.mission || !beginLevelRoute(target, timeS)) markUnbearable(target, timeS);
  }

  // The doctrine's overlay starts (AI_DOCTRINE_STARTS), each given the tick's combat state, step, clock and range.
  type DoctrineStart = (combat: CombatState | undefined, dt: number, timeS: number, targetDistance: number) => void;
  const doctrineStarts: Readonly<Record<AiDoctrineStart, DoctrineStart>> = {
    elevationLock: (_combat, dt, timeS) => updateElevationLock(dt, timeS),
    emptyRack: (_combat, dt, timeS) => updateEmptyRack(dt, timeS),
    objectiveShift: (_combat, dt) => updateObjectiveShift(dt),
    passivePress: (_combat, dt, timeS, targetDistance) => updatePassivePress(dt, timeS, targetDistance),
    shotRelocation: (combat, _dt, timeS) => updateShotRelocation(combat, timeS),
    probeRelocation: (_combat, dt, timeS) => updateProbeRelocation(dt, timeS),
    penDeniedFlank: (_combat, dt, timeS) => updatePenDeniedManeuver(dt, timeS),
    fallback: (combat, _dt, timeS, targetDistance) => maybeStartFallback(combat, timeS, targetDistance),
    squadManeuver: (_combat, _dt, timeS, targetDistance) => updateSquadManeuver(timeS, targetDistance),
  };
  const doctrineStartOrder: readonly DoctrineStart[] = AI_DOCTRINE_STARTS.map((start) => doctrineStarts[start]);

  function updateDoctrine(
    combat: CombatState | undefined,
    dt: number,
    timeS: number,
    targetDistance: number,
  ): void {
    for (let i = 0; i < doctrineStartOrder.length; i++) doctrineStartOrder[i](combat, dt, timeS, targetDistance);
  }

  // Round 48 pacing (2026-09-24, Frosthollow seed 3 of server/battlePacing): a lone Strv 103 stood 263 m from
  // the idle host for six minutes. Every probed zone of the M1A2's front came back under the 0.9 penetration
  // gate, its two HE rounds were spent, and since no shell left the gun no non-penetration event ever reached
  // notifyShellResult to start the flank — a stalemate the fire discipline itself created. A tanker who cannot
  // beat the armour he is shown changes the geometry: after PEN_DENIED_FLANK_S of a closed gate against a live,
  // visible target the bot starts the same flank two non-pens would (a side aspect, and the kinetic round comes
  // inside 200 m). The dwell restarts after each flank window, so a target that keeps its nose on the bot is
  // flanked again from the other side rather than stared at. Only a target that HOLDS its aspect (hull speed
  // under 0.5 m/s) arms the dwell: a moving hull shows new plates on its own, and flanking it on every closed
  // probe turned the casemates into perpetual pivots (the 124-battle receipt: no fewer timeouts, more churn).
  function updatePenDeniedManeuver(dt: number, timeS: number): void {
    const canShootHe = chosenSlot === heSlot && slotHasAmmo(heSlot) && heWorth;
    const targetHolds = !!target && Math.abs(target.state.speed ?? 0) < 0.5;
    // an empty or spent rack rams or retires (driveEmptyRack): a flank to open the gate has nothing to fire
    const denied = targetHolds && losClear && !penGateOk && !canShootHe && mode !== 'flank' && !emptyRack;
    penDeniedT = denied ? penDeniedT + dt : 0;
    if (penDeniedT < PEN_DENIED_FLANK_S || timeS < scootUntilS || passivePressing) return;
    penDeniedT = 0;
    startFlank(timeS);
  }

  // Round 60 pacing (2026-09-24, server/battlePacing: Tidegate Polders 3/4, Whiteout 2/4, one seed on eight other
  // maps). The receipt's idle host never moves and never fires, and the last bot fought it from its hold band at
  // 165-300 m: with the tier's fire-control error the shells flew over the turret or dug in short (winter seed 2:
  // 25 rounds, 8 on the hull; ruinspires seed 2: 33 rounds, 3 on the hull), the rest plinked the glacis, and nine
  // of the fourteen capped battles ended with the survivor's racks empty — two bots with no ammunition circling a
  // hull they could never finish. Shoot-and-scoot legs, the low-health fallback and the stalemate settle holds all
  // exist to survive RETURN FIRE; against a target that has held its hull still and its gun silent for
  // PASSIVE_TARGET_*_S there is nothing to survive, so a bot whose own shells have stopped penetrating drives to a
  // point-blank side aspect (PASSIVE_PRESS_STANDOFF_M, PASSIVE_PRESS_ASPECT_RAD) and finishes it from there. The
  // moment the target moves or fires the press ends and every ordinary rule resumes — an active player is never
  // charged, and the deployment window keeps the opening intact.
  function updateTargetActivity(dt: number, timeS: number): void {
    if (!target || !enemyAlive(target)) {
      targetActivityId = null;
      targetStillS = 0;
      return;
    }
    if (target.id !== targetActivityId) {
      targetActivityId = target.id;
      targetStillS = 0;
      targetLastShotS = timeS;
      lastPenAtS = timeS;
      prevTargetReloadT = target.combat?.reload?.t ?? 0;
    }
    // a hull this bot's ram run is pushing has not moved itself (see RAM_CONTACT_HOLD_S)
    const still = (Math.abs(target.state.speed ?? 0) < TARGET_STILL_MPS
      && Math.abs(target.state.yawRate ?? 0) < TARGET_STILL_YAW_RATE)
      || (ramming && timeS < ramContactUntilS && ramContactId === target.id);
    targetStillS = still ? targetStillS + dt : 0;
    const reloadT = target.combat?.reload?.t ?? 0;
    if (reloadT > prevTargetReloadT + TARGET_SHOT_JUMP_S) targetLastShotS = timeS; // a shell left its gun
    prevTargetReloadT = reloadT;
  }

  function targetPassive(timeS: number): boolean {
    return !!target && targetStillS >= PASSIVE_TARGET_STILL_S
      && timeS - targetLastShotS >= PASSIVE_TARGET_SILENT_S;
  }

  /** The press point's lane: the gun, standing at (x, z) `distance` m from the target, reaches its hull. */
  function pressLaneClear(x: number, z: number, distance: number): boolean {
    if (!target) return false;
    const tp = target.state.pos;
    const gunY = hf.getHeightAt(x, z) + selfGunM;
    const hullY = tp.y + target.spec.dims.heightM * PASSIVE_PRESS_LANE_HULL_FRAC;
    return withinGunArc(detMath.atan2(hullY - gunY, distance)) && hasLos(x, gunY, z, tp.x, hullY, tp.z);
  }

  /** The flank exemption's lane from where the hull stands (see PASSIVE_PRESS_MISSES), re-tested at a fixed cadence. */
  function flankLaneHolds(timeS: number, distance: number): boolean {
    if (timeS - flankLaneCheckS >= FLANK_LANE_RECHECK_S) {
      flankLaneCheckS = timeS;
      flankLaneClear = pressLaneClear(entity.state.pos.x, entity.state.pos.z, distance);
    }
    return flankLaneClear;
  }

  /** Main-gun rounds in a row have left the gun without reaching the target (see PASSIVE_PRESS_MISSES). */
  function missedOut(timeS: number): boolean {
    const st = entity.state;
    return !!target && missStreakTargetId === target.id && missStreak >= PASSIVE_PRESS_MISSES
      && timeS - missLastShotS >= MISS_SETTLE_S && detMath.hypot(st.pos.x - missSpot.x, st.pos.z - missSpot.z) <= MISS_SPOT_M;
  }

  /** Keep (x, z) out of the press picks until untilS, in the veto slot that frees soonest. */
  function vetoPressPoint(x: number, z: number, untilS: number): void {
    let slot = pressVetoes[0];
    for (const veto of pressVetoes) if (veto.untilS < slot.untilS) slot = veto;
    slot.x = x;
    slot.z = z;
    slot.untilS = untilS;
  }

  function pressPointVetoed(x: number, z: number): boolean {
    for (const veto of pressVetoes) if (nowS < veto.untilS && detMath.hypot(x - veto.x, z - veto.z) < 12) return true;
    return false;
  }

  /** Give up the spot the misses were fired from: no press point near it for a while, and a fresh count. */
  function giveUpMissedSpot(x: number, z: number, timeS: number): void {
    vetoPressPoint(x, z, timeS + 120);
    missStreak = 0;
    missVerdicts++;
  }

  /** The side-aspect point nearer to where this hull already stands; the far side, then (round 67) land-only
   * bearings around each side aspect, then the straight approach. */
  function pickPressPoint(): boolean {
    if (!target) return false;
    const st = entity.state;
    const tp = target.state.pos;
    const bearing = detMath.atan2(st.pos.x - tp.x, st.pos.z - tp.z);   // target → self
    const nose = target.state.yaw;
    const nearSide = Math.abs(wrapAngle(nose + PASSIVE_PRESS_ASPECT_RAD - bearing))
      <= Math.abs(wrapAngle(nose - PASSIVE_PRESS_ASPECT_RAD - bearing)) ? 1 : -1;
    // two rings (the standoff, then closer); on each: near side, far side, the fallback bearings, straight in
    for (let ring = 0; ring < 2; ring++) {
      const radius = PASSIVE_PRESS_STANDOFF_M * (ring === 0 ? 1 : 0.65);
      for (let k = 0; k < PASSIVE_PRESS_BEARINGS; k++) {
        let a: number;
        if (k < 2) a = nose + nearSide * (k === 0 ? 1 : -1) * PASSIVE_PRESS_ASPECT_RAD;
        else if (k === PASSIVE_PRESS_BEARINGS - 1) a = bearing;
        else {
          const [side, delta] = PASSIVE_PRESS_FALLBACKS[k - 2];
          a = nose + side * nearSide * (PASSIVE_PRESS_ASPECT_RAD + delta);
        }
        const x = clamp(tp.x + detMath.sin(a) * radius, -470, 470);
        const z = clamp(tp.z + detMath.cos(a) * radius, -470, 470);
        if (pressPointVetoed(x, z)) continue;
        if (!reachableSpot(x, z)) continue;
        // round 67: a point on water is no press point where the map avoids liquid (the hull faces the target there)
        if (liquidSafe && !liquidSafe(x, z, detMath.atan2(tp.x - x, tp.z - z), 0)) continue;
        // Copper Mesa seeds 0/1/3 after the first press: the point at the foot of the host's plateau masked the
        // hull behind the rim — the gun, not the eye, must reach the hull from the press point.
        if (!pressLaneClear(x, z, radius)) continue;
        // the reach deadline survives a restart onto the same point, or a flickering sight line would reset it forever
        const samePoint = detMath.hypot(x - pressPoint.x, z - pressPoint.z) <= 12 && nowS - pressPickS < 30;
        if (!samePoint) {
          pressReachByS = nowS + PRESS_REACH_SLACK_S + detMath.hypot(x - st.pos.x, z - st.pos.z) / PRESS_REACH_SPEED_MPS;
        }
        pressPickS = nowS;
        pressPoint.x = x;
        pressPoint.z = z;
        passivePressCandidate = ring * 16 + k; // round 67: 0/1 the sides, 2–9 the fallbacks, 10 straight in
        return true;
      }
    }
    return false;
  }

  function updatePassivePress(dt: number, timeS: number, distance: number): void {
    updateTargetActivity(dt, timeS);
    const eligible = targetPassive(timeS) && !!target && losClear && timeS >= deploymentUntil() && !emptyRack;
    if (!eligible) {
      passivePressing = false;
      return;
    }
    const missed = missedOut(timeS);
    if (!passivePressing) {
      if (timeS - lastPenAtS < PASSIVE_PRESS_NO_PEN_S) return;
      // already on its flank at point-blank, with the gun on the hull and its rounds arriving
      if (!missed && distance <= PASSIVE_PRESS_STANDOFF_M + ARRIVE_DIST_M
          && aspectAngle() >= PASSIVE_PRESS_ASPECT_RAD * 0.7 && flankLaneHolds(timeS, distance)) return;
      if (missed) giveUpMissedSpot(missSpot.x, missSpot.z, timeS);
      if (outnumberedSolo() || !pickPressPoint()) return;
      passivePressing = true;
      passivePressRepickS = timeS + PASSIVE_PRESS_REPICK_S;
      passivePresses++;
      if (mode === 'flank' || mode === 'seekCover') setMode('engage');
      hasMoveTarget = false;
      hasCoverPoint = false;
      hasVantage = false;
      if (!arcScoot) scootUntilS = -1; // (the arc limit's leg runs on: the gun cannot finish anything where it stands)
      settleUntilS = -1;
      return;
    }
    const st = entity.state;
    const atPoint = detMath.hypot(pressPoint.x - st.pos.x, pressPoint.z - st.pos.z) < ARRIVE_DIST_M * 2;
    passivePressArcT = atPoint && st.atGunLimit ? passivePressArcT + dt : 0;
    if (timeS >= passivePressRepickS) {
      passivePressRepickS = timeS + PASSIVE_PRESS_REPICK_S;
      // Saltwind seed 3: the casemate stood on its press point with every probed zone masked by the berm the
      // lane ray had cleared. A point whose probe finds no zone is given up for a while and another is picked.
      // Saltwind seed 0: both side points failed and the straight-in point left the gate closed (ratio 0.7 on the
      // glacis) with the hull in plain view — a closed gate held at the press point is the same verdict, and so
      // is a gun pinned at its pitch stop there (Coastal seed 3).
      // A press point its rounds do not reach from (missedOut) is given up the same way.
      // So is a point the hull has not reached in time (see PRESS_REACH_SLACK_S).
      const unreached = !atPoint && timeS >= pressReachByS;
      if (((atPoint && (probeMiss || penDeniedT >= PASSIVE_PRESS_DENIED_S || passivePressArcT >= PASSIVE_PRESS_ARC_S
          || missed)) || unreached) && firstAvailableSlot() >= 0) {
        passivePressArcT = 0;
        if (missed) giveUpMissedSpot(missSpot.x, missSpot.z, timeS);
        vetoPressPoint(pressPoint.x, pressPoint.z, timeS + 120);
        passivePressRepicks++;
        if (unreached) pressUnreached++;
        if (!pickPressPoint()) passivePressing = false;
      }
    }
  }

  function drivePassivePress(input: AiInput): void {
    if (!target) return;
    if (nowS < nudgeUntilS) { // the gun-limit back-up for depression / elevation keeps its meaning while pressing
      driveGunNudge(input);
      return;
    }
    const st = entity.state;
    const tp = target.state.pos;
    if (driveToXZ(input, pressPoint.x, pressPoint.z, 1.0)) {
      faceYaw(input, detMath.atan2(tp.x - st.pos.x, tp.z - st.pos.z));
    }
  }

  function updateFriendlyLaneRelocation(timeS: number): void {
    const shouldRelocate = friendlyBlockT >= FRIENDLY_LANE_RELOCATE_S
      && target && losClear && timeS >= scootUntilS && timeS >= friendlyLaneRetryS;
    if (!shouldRelocate) return;
    friendlyLaneSearches++;
    if (!pickFriendlyFireLane()) {
      friendlyLaneRetryS = timeS + FRIENDLY_LANE_RETRY_S;
      return;
    }
    beginScoot(7, 0, false, 'lane');
    friendlyBlockT = 0;
    friendlyLaneMoves++;
  }

  function updateGunLaneRelocation(timeS: number): void {
    if (gunLaneBlockedT < 1.5 || !target || !losClear || timeS < scootUntilS) return;
    // Reuse the established gun-limit relocation rather than a new route
    // planner or an accuracy/ammunition bonus. Clear the settle latch so a
    // genuine cover obstruction cannot hold this move in place.
    // Failed searches also require fresh blocked dwell before scanning again.
    gunLaneBlockedT = 0;
    if (!pickFlatCell()) return;
    beginScoot(10, 0, false, 'gun');
    settleUntilS = -1;
    gunLaneMoves++;
  }

  // ---- hit reactions (bot philosophy r1) -----------------------------------

  /**
   * Remember an unseen gun as a SUSPECT — never a target. `stampIntel` is true
   * only for event-driven calls (a shot fired, a hit landed): they stamp the
   * shooter's position AT THAT MOMENT as the hull-turn bearing and, when no
   * living target holds the slot, as the remembered contact the hull moves on.
   * The periodic acquisition ticks pass false so a hidden shooter's LIVE
   * position never leaks into the intel while it stays unspotted.
   */
  function noteSuspect(shooter: AiEntity, timeS: number, stampIntel: boolean): void {
    if (!shooter.state) return;
    suspect = shooter;
    suspectUntilS = timeS + UNDER_FIRE_WINDOW_S;
    if (!stampIntel) return;
    const st = entity.state;
    const position = shooter.state.pos;
    threatBearing = detMath.atan2(position.x - st.pos.x, position.z - st.pos.z);
    if (!target || !enemyAlive(target)) {
      lastSeen.x = position.x;
      lastSeen.z = position.z;
      lastSeenAtS = timeS;
      if (mode === 'patrol') setMode('engage'); // move to contact on the flash, gun waits for a spot
    }
  }

  /**
   * Pick what this hull does about the shot that just struck it.
   *  - unseen shooter → COVER behind a crest on the far side from the shot, or a
   *    JINK in the open (both turn the bow onto the shot);
   *  - seen shooter, penetrating hit on a hull under REACT_BACKOFF_HP or a burst
   *    → BACKOFF: reverse to cover (or REACT_BACKOFF_M straight back) with the
   *    bow on the shooter — never turn a flank to it;
   *  - seen shooter more than REACT_ANGLE_RAD off the bow → ANGLE the hull onto
   *    it (REACT_ANGLE_OFFSET_RAD sidescrape offset; casemates face square; a
   *    scout keeps moving, see REACT_BACKOFF_M);
   *  - seen frontal shooter while reloading in the open → JINK.
   */
  function reactToHit(shooter: AiEntity, seen: boolean, info: HitReactionInfo): void {
    const reactionPolicy = doctrineOf().hitReactions;
    if (nowS < reactCdUntilS || !shooter.state || reactionPolicy === 'none') return;
    const st = entity.state;
    const sp = shooter.state.pos;
    threatBearing = detMath.atan2(sp.x - st.pos.x, sp.z - st.pos.z);
    const away = threatBearing + Math.PI;
    const ax = detMath.sin(away), az = detMath.cos(away);
    const cb = entity.combat;
    const hpFrac = cb && cb.maxHp ? cb.hp / cb.maxHp : 1;
    const burst = cb && cb.maxHp ? burstDamage / cb.maxHp : 0;
    const aspect = Math.abs(wrapAngle(threatBearing - st.yaw));
    let pick: Reaction | null = null;
    if (reactionPolicy === 'angle') {
      // the hull turns onto the shot and keeps coming: no cover, no backoff, no jink
      if (aspect > REACT_ANGLE_RAD && !casemate && role !== 'scout') pick = 'angle';
    } else if (!seen) {
      pick = findCrestAlong(ax, az, sp.x, eyeY(shooter), sp.z, reactPoint, true) ? 'cover' : 'jink';
    } else if (info.damaging !== false && (hpFrac < REACT_BACKOFF_HP || burst >= BURST_RETREAT_FRAC)) {
      pick = 'backoff';
      if (!findCrestAlong(ax, az, sp.x, eyeY(shooter), sp.z, reactPoint, true)) {
        reactPoint.x = st.pos.x + ax * REACT_BACKOFF_M;
        reactPoint.z = st.pos.z + az * REACT_BACKOFF_M;
      }
    } else if (aspect > REACT_ANGLE_RAD && !casemate && role !== 'scout') {
      pick = 'angle';
    } else if (cb && cb.reload && cb.reload.t > 1.0 && !hasCoverPoint) {
      pick = 'jink';
    }
    if (!pick) return;
    reaction = pick;
    reactSide = rng() < 0.5 ? 1 : -1;
    reactUntilS = nowS + REACT_DURATION_S[pick];
    reactCdUntilS = reactUntilS + REACT_COOLDOWN_S;
    reactions++;
    hasMoveTarget = false;
    hasCoverPoint = false;
    if (mode === 'seekCover') setMode('engage');
  }

  /** Drive the live reaction; true while it owns the hull this tick. */
  function driveReaction(input: AiInput, timeS: number): boolean {
    if (!reaction) return false;
    if (timeS >= reactUntilS) {
      reaction = null;
      return false;
    }
    const st = entity.state;
    switch (reaction) {
      case 'cover':
        if (casemate ? driveOnLine(input, reactPoint.x, reactPoint.z, threatBearing, -0.85)
          : driveToXZ(input, reactPoint.x, reactPoint.z, 1)) reaction = null;
        return true;
      case 'backoff': {
        const dx = reactPoint.x - st.pos.x, dz = reactPoint.z - st.pos.z;
        if (dx * dx + dz * dz < 36) {
          reaction = null;
          return false;
        }
        reverseFacing(input, threatBearing, -0.85);
        return true;
      }
      case 'angle': {
        const want = threatBearing + reactSide * REACT_ANGLE_OFFSET_RAD;
        faceYaw(input, want);
        // the 'angle' policy turns onto the shot and keeps coming (gameplay-modes-228 round 3: the turn was a stand and
        // a pivot of up to REACT_DURATION_S.angle every hit, the survivors' and the attack's largest still share): the
        // turn is driven round with way on
        if (doctrineOf().hitReactions === 'angle') {
          input.throttle = JOCKEY_DRIVE.reactRollThrottle;
          // an arc, not a pivot at that throttle (round 3b: a full lock at 0.7 still turned most hulls almost in place,
          // under a walking pace, the attack's largest still share in Frontline)
          input.steer = clamp(input.steer, -JOCKEY_DRIVE.rollSteer, JOCKEY_DRIVE.rollSteer);
          input.brake = false;
        }
        if (Math.abs(wrapAngle(want - st.yaw)) < 0.08) reaction = null;
        return true;
      }
      case 'jink': {
        // short back-and-forth jinks spoil the shooter's lead while the bow
        // turns onto the shot (movement.ts flips steering in reverse)
        const phase = Math.floor((reactUntilS - timeS) / REACT_JINK_PERIOD_S) % 2 === 0 ? 1 : -1;
        const bow = casemate && target && losClear ? targetBearing() : threatBearing;
        const err = wrapAngle(bow - st.yaw);
        const steerSign = st.speed < -0.15 ? -1 : 1;
        input.steer = Math.abs(err) > 0.06 ? clamp(err * 2.0, -1, 1) * steerSign : 0;
        input.throttle = 0.8 * phase * reactSide;
        input.brake = false;
        return true;
      }
    }
    return false;
  }

  /** A zone mission's hold point and radius, or null for other missions and modes. */
  function zoneObjective(): AiObjective | null {
    const objective = getObjective?.();
    return objective && (objective.mission === 'capture' || objective.mission === 'assault') ? objective : null;
  }

  /** Ground a hull can stand and hold on: level enough at the point and round its footprint, and dry. */
  function holdableGround(x: number, z: number): boolean {
    const min = casemate ? CASEMATE_SPOT_NORMAL_Y_MIN : SPOT_NORMAL_Y_MIN;
    if (hf.getNormalAt!(x, z).y < min) return false;
    for (let k = 0; k < 8; k++) {
      const a = k * (TAU / 8);
      if (hf.getNormalAt!(x + detMath.sin(a) * ZONE_HOLD_FOOTPRINT_M, z + detMath.cos(a) * ZONE_HOLD_FOOTPRINT_M).y < min) {
        return false;
      }
    }
    return !liquidSafe || liquidSafe(x, z, 0, 0);
  }

  /** The straight leg from (x0, z0) to (x1, z1) is no steeper than a comfortable climb (every ZONE_LEG_STEP_M). */
  function legDrivable(x0: number, z0: number, x1: number, z1: number): boolean {
    const length = detMath.hypot(x1 - x0, z1 - z0);
    for (let d = ZONE_LEG_STEP_M; d < length; d += ZONE_LEG_STEP_M) {
      const f = d / length;
      if (hf.getNormalAt!(x0 + (x1 - x0) * f, z0 + (z1 - z0) * f).y < LEG_NORMAL_Y_MIN) return false;
    }
    return true;
  }

  /** Where a zone mission holds the zone centred at (x, z): its centre, or holdable ground beside it. */
  function zoneHoldPoint(x: number, z: number, radiusM: number): { x: number; z: number } {
    if (Math.abs(x - zoneHoldForX) < 1 && Math.abs(z - zoneHoldForZ) < 1) return zoneHold;
    zoneHoldForX = x;
    zoneHoldForZ = z;
    zoneHold.x = x;
    zoneHold.z = z;
    if (!hf.getNormalAt || holdableGround(x, z)) return zoneHold;
    const st = entity.state;
    const own = detMath.atan2(st.pos.x - x, st.pos.z - z);
    for (let ring = 0; ring < ZONE_HOLD_RINGS_M.length; ring++) {
      const r = ZONE_HOLD_RINGS_M[ring];
      if (r > radiusM * ZONE_HOLD_MAX_FRAC) break;
      for (let k = 0; k < ZONE_HOLD_BEARINGS; k++) {
        // the hull's own side first, then alternately either way round
        const step = (k + 1) >> 1;
        const a = own + (k & 1 ? step : -step) * (TAU / ZONE_HOLD_BEARINGS);
        const px = x + detMath.sin(a) * r, pz = z + detMath.cos(a) * r;
        if (!holdableGround(px, pz)) continue;
        zoneHold.x = px;
        zoneHold.z = pz;
        zoneHoldMoves++;
        return zoneHold;
      }
    }
    return zoneHold; // nothing holdable inside the zone: the centre, as before
  }

  /** Pick the shift point: on the ring round the zone, in sight of the target, as far round its side as possible. */
  function pickObjectiveShift(objective: AiObjective): boolean {
    if (!target) return false;
    const st = entity.state;
    const tp = target.state.pos;
    const ty = eyeY(target);
    let bestScore = -Infinity;
    for (let k = 0; k < 8 * OBJECTIVE_SHIFT_RINGS.length; k++) {
      const radius = objective.radiusM * OBJECTIVE_SHIFT_RINGS[k >> 3];
      const a = (k & 7) * (TAU / 8) + (k >> 3) * (TAU / 16); // the outer ring sits between the inner ring's bearings
      const x = objective.x + detMath.sin(a) * radius;
      const z = objective.z + detMath.cos(a) * radius;
      if (detMath.hypot(x - st.pos.x, z - st.pos.z) < ARRIVE_DIST_M * 1.5) continue; // where it already stands
      if (!reachableSpot(x, z)) continue;
      // the shift point is holdable ground the hull reaches without crossing a face (see ZONE_HOLD_RINGS_M)
      if (hf.getNormalAt && (!holdableGround(x, z) || !legDrivable(st.pos.x, st.pos.z, x, z))) continue;
      if (liquidSafe && !liquidSafe(x, z, detMath.atan2(tp.x - x, tp.z - z), 0)) continue;
      if (!hasLos(x, hf.getHeightAt(x, z) + selfEyeM, z, tp.x, ty, tp.z)) continue;
      // 0 at the target's bow, π at its rear: a gate the front shuts is opened from the side
      // (capped at the beam: a side plate is enough, and the rear would mean driving round the target)
      const aspect = Math.min(Math.PI / 2, Math.abs(wrapAngle(detMath.atan2(x - tp.x, z - tp.z) - target.state.yaw)));
      const score = aspect * 10 - detMath.hypot(x - st.pos.x, z - st.pos.z) * 0.1;
      if (score <= bestScore) continue;
      bestScore = score;
      objectiveShiftPoint.x = x;
      objectiveShiftPoint.z = z;
    }
    return bestScore > -Infinity;
  }

  function updateObjectiveShift(dt: number): void {
    const objective = zoneObjective();
    const onObjective = !!objective && detMath.hypot(objective.x - entity.state.pos.x, objective.z - entity.state.pos.z)
      <= objective.radiusM;
    if (!onObjective || !target || !enemyAlive(target) || emptyRack) {
      cannotFightT = 0;
      objectiveShifting = false;
      return;
    }
    if (losClear && (penGateOk || heWorth) && isVisibleToTeam(target)) {
      cannotFightT = 0; // fighting: the hull holds where it stands (the shift point, or the zone's centre)
      return;
    }
    cannotFightT += dt;
    if (cannotFightT < OBJECTIVE_SHIFT_DWELL_S) return;
    cannotFightT = 0;
    if (!pickObjectiveShift(objective!)) return;
    objectiveShifting = true;
    objectiveShifts++;
  }

  /** Drive the live shift; true while it owns the hull (the point reached, the hull faces the target there). */
  function driveObjectiveShift(input: AiInput): boolean {
    if (!objectiveShifting || !target) return false;
    if (driveToXZ(input, objectiveShiftPoint.x, objectiveShiftPoint.z, 0.8)) {
      const st = entity.state;
      faceYaw(input, detMath.atan2(target.state.pos.x - st.pos.x, target.state.pos.z - st.pos.z));
      driveIntent = false; // holding the firing point is the point: the low-speed watchdog must not back it off
    }
    return true;
  }

  /** The waypoints are the mission's own route (setWaypoints' destination wrote them), not another driver's. */
  function waypointsAreMission(): boolean {
    const last = waypoints[waypoints.length - 1];
    if (!last) return true; // an empty plan is the mission's (missionRouteEnded reads it)
    return routeOwner === 'destination'; // (a search leg ending on the mission's last cell is the search's)
  }

  /**
   * The hunt (mission 'hunt' under a rush doctrine; gameplay-modes-228): the hunt point (the team's spotted quarry, its
   * last sighting or a sweep: matchModes.ts) is driven at full pace with the gun firing on the move; a VISIBLE target
   * inside RUSH_DRIVE.directM is run in on, aimed runInSideM beside it, and inside orbitInM the hull orbits it at
   * orbitMinM-orbitMaxM with the turret laid — each friendly hunter already nearer it putting this one a ring further
   * out (orbitRingFor); it steers off a ram (a point on the orbit stands off the hull, and closing inside noRamM steers
   * out; a hull that turns into it can still touch it: the harness counts those contacts).
   */
  function driveHunt(input: AiInput, objective: AiObjective): boolean {
    const st = entity.state;
    if (target && enemyAlive(target) && losClear && isVisibleToTeam(target)) {
      const tp = target.state.pos;
      const dist = detMath.hypot(st.pos.x - tp.x, st.pos.z - tp.z) || 1;
      if (dist < RUSH_DRIVE.directM) {
        const out = orbitRingFor(tp.x, tp.z, dist);
        if (dist >= RUSH_DRIVE.orbitInM + out) {
          // the run-in aims beside the target, on the orbit's ring at the side it will circle (round 3, the critic's
          // M2/M3: aimed at the hull itself, the run-in met the no-ram brake 10-20 m out at full pace and stood the
          // hunter still beside its quarry — 4-10 hunter contacts a run); it still closes the whole way
          const ux = (tp.x - st.pos.x) / dist, uz = (tp.z - st.pos.z) / dist, ring = (RUSH_DRIVE.runInSideM + out) * orbitSide;
          driveToXZ(input, tp.x + uz * ring, tp.z - ux * ring, 1);
          return true;
        }
        orbitAround(input, tp.x, tp.z, dist, out);
        return true;
      }
    }
    // the hunt point itself (the spotted quarry's place, its last sighting, a sweep point) is circled, never driven
    // into: behind a corner the quarry has no line of sight yet, and a straight drive at its place would ram it (round
    // 2: the hunter rams the guard counted were these)
    const pointDist = detMath.hypot(st.pos.x - objective.x, st.pos.z - objective.z) || 1;
    if (pointDist < RUSH_DRIVE.orbitInM) {
      orbitAround(input, objective.x, objective.z, pointDist, 0);
      return true;
    }
    if (missionRouteNeedsRefresh(objective.x, objective.z) || !waypointsAreMission()) {
      missionRouteX = Infinity; // a route another driver left in the waypoints is replaced, never followed
      setWaypoints([[objective.x, objective.z]], { loop: false });
    }
    if (routeUsedUp()) {
      // the plan ends short (another connected component, a sweep point on a slope): the local router drives on
      driveToXZ(input, objective.x, objective.z, 1);
      return true;
    }
    drivePatrol(input);
    return true;
  }
  /**
   * The ring a hunter orbits a seen target on (round 3, the critic's M2: on Verdant up to a dozen zombies orbited the
   * same humans 16-28 m out, yielding to one another and wedged nose to tail): each friendly hunter already nearer the
   * target puts this hull orbitStepM further out, at most orbitRings rings. Own-team positions only.
   */
  function orbitRingFor(cx: number, cz: number, dist: number): number {
    if (!getAllies) return 0;
    const friends = getAllies();
    let inner = 0;
    for (let i = 0; i < friends.length; i++) {
      const f = friends[i]!;
      if (f === entity || !f.combat || f.combat.destroyed || (f as { modeActive?: boolean }).modeActive === false) continue;
      const fd = detMath.hypot(f.state.pos.x - cx, f.state.pos.z - cz);
      if (fd < dist && fd < RUSH_DRIVE.orbitMaxM + RUSH_DRIVE.orbitStepM * RUSH_DRIVE.orbitRings) inner++;
    }
    return Math.min(inner, RUSH_DRIVE.orbitRings) * RUSH_DRIVE.orbitStepM;
  }
  /** The rush's orbit round (cx, cz) at RUSH_DRIVE's ring (plus `out`), the turret free to lay; closing at point blank, out along the tangent. */
  function orbitAround(input: AiInput, cx: number, cz: number, dist: number, out: number): void {
    const st = entity.state;
    const rx = (st.pos.x - cx) / dist, rz = (st.pos.z - cz) / dist; // radial: centre → this hull
    const tx = -rz * orbitSide, tz = rx * orbitSide;                 // tangent
    // round 3 (the critic's M3: the infected advanced in 64-66 % of samples): inside the band the hull runs the tangent
    // at the radius it has, never out to a wider ring; inside noRamM out to orbitMinM, beyond the band in to orbitMaxM
    const lo = RUSH_DRIVE.orbitMinM + out, hi = RUSH_DRIVE.orbitMaxM + out;
    const ring = dist < RUSH_DRIVE.noRamM + out ? lo : dist > hi ? hi : dist;
    const closing = dist < RUSH_DRIVE.noRamM && (detMath.sin(st.yaw) * -rx + detMath.cos(st.yaw) * -rz) * st.speed > 0;
    const lead = closing ? RUSH_DRIVE.closingLeadM : RUSH_DRIVE.tangentLeadM;
    driveToXZ(input, cx + rx * ring + tx * lead, cz + rz * ring + tz * lead, 1);
    input.brake = false;
  }

  /** A zone holder's sortie (zoneSortieM): a SPOTTED enemy this far outside the zone's edge is driven at, then home. */
  function driveZoneSortie(input: AiInput, objective: AiObjective): boolean {
    const reach = doctrineOf().zoneSortieM;
    if (reach <= 0 || !target || !enemyAlive(target) || !isVisibleToTeam(target)) return false;
    const tp = target.state.pos, st = entity.state;
    const targetOff = detMath.hypot(tp.x - objective.x, tp.z - objective.z);
    if (targetOff <= objective.radiusM || targetOff > objective.radiusM + reach) return false;
    // never further from the zone than the sortie's reach: past it the hull turns for home
    if (detMath.hypot(st.pos.x - objective.x, st.pos.z - objective.z) > objective.radiusM + reach) return false;
    if (detMath.hypot(tp.x - st.pos.x, tp.z - st.pos.z) <= SORTIE_DRIVE.standoffM) {
      input.throttle = 0;
      input.brake = Math.abs(st.speed) > 0.5;
      return true;
    }
    chaseToXZ(input, tp.x, tp.z, 1);
    return true;
  }

  /**
   * The Turbo Ball striker's jump (offensiveJump): the ball within STRIKER_JUMP.rangeM ahead of the bow, with the ball and the
   * striker's destination both inside STRIKER_JUMP.coneRad, as turboChaseM reads them (bot-turbo-anatomy-282: a striker going
   * round the ball leapt at it mid-turn, and the steer it held kept the butt's burn off and turned the hull off the ball).
   */
  let offensiveJumps = 0;
  function offensiveJumpDue(): boolean {
    if (!doctrineOf().offensiveJump) return false;
    const objective = getObjective?.(), ball = objective?.mission === 'striker' ? objective.ball : null;
    if (!ball) return false;
    const st = entity.state, dx = ball.x - st.pos.x, dz = ball.z - st.pos.z, dist = detMath.hypot(dx, dz);
    if (dist > STRIKER_JUMP.rangeM || dist < STRIKER_JUMP.minM) return false;
    return Math.abs(wrapAngle(detMath.atan2(dx, dz) - st.yaw)) < STRIKER_JUMP.coneRad
      && Math.abs(wrapAngle(detMath.atan2(objective!.x - st.pos.x, objective!.z - st.pos.z) - st.yaw)) < STRIKER_JUMP.coneRad;
  }

  /**
   * What Turbo chases (bot-turbo-276): the Turbo Ball striker's ball, while its destination lies on the same line (driving
   * through the ball, not round it); in a mode without the ball, a target in sight while the bot is not falling back.
   * The distance to it when it lies inside STRIKER_JUMP.coneRad of the bow, else Infinity.
   */
  let turboChasesTank = false;
  function turboChaseM(retreating: boolean): number {
    turboChasesTank = false;
    if (!entity.modeTurbo) return Infinity;
    const st = entity.state;
    const objective = getObjective?.();
    const bearing = (x: number, z: number): number => Math.abs(wrapAngle(detMath.atan2(x - st.pos.x, z - st.pos.z) - st.yaw));
    let gx: number, gz: number;
    if (objective?.mission === 'striker' || objective?.mission === 'keeper' || objective?.mission === 'screen') {
      const ball = objective.mission === 'striker' ? objective.ball : null;
      if (!ball || bearing(objective.x, objective.z) >= STRIKER_JUMP.coneRad) return Infinity;
      gx = ball.x; gz = ball.z;
    } else if (target && losClear && !retreating) {
      gx = target.state.pos.x; gz = target.state.pos.z;
      turboChasesTank = true;
    } else return Infinity;
    return bearing(gx, gz) < STRIKER_JUMP.coneRad ? detMath.hypot(gx - st.pos.x, gz - st.pos.z) : Infinity;
  }

  /** Seconds until the hull in flight meets the ground under it (0 on the ground), at the mode's gravity. */
  function flightLeftS(climbMps = entity.state.verticalSpeed || 0): number {
    const st = entity.state;
    if (!tankAirborne(st)) return 0;
    const g = 9.81 * Math.max(0.1, entity.modeGravityScale ?? 1);
    const h = Math.max(0, st.pos.y - hf.getHeightAt(st.pos.x, st.pos.z));
    return (climbMps + Math.sqrt(Math.max(0, climbMps * climbMps + 2 * g * h))) / g;
  }

  /** Where a leap along the bow comes down `travel` m on is ground the hull can take: the landing's drop, a liquid, a
   *  step over 3 m on the way, a wall in the way (the jump's probe, and Turbo's). */
  function leapLandingClear(travel: number): boolean {
    const st = entity.state;
    let safe = travel > 0 && travel <= 120 && terrainSafety.jumpLandingSafe(entity, travel) && (!liquidSafe || liquidSafe(st.pos.x, st.pos.z, st.yaw, travel));
    const baseY = hf.getHeightAt(st.pos.x, st.pos.z);
    for (let d = 5; safe && d <= travel + 5; d += 5) {
      const distance = Math.min(travel, d);
      const y = hf.getHeightAt(st.pos.x + detMath.sin(st.yaw) * distance, st.pos.z + detMath.cos(st.yaw) * distance);
      if (!Number.isFinite(y) || Math.abs(y - baseY) > 3) safe = false;
    }
    if (safe) {
      jumpOrigin.set(st.pos.x, st.pos.y + 1, st.pos.z);
      jumpDirection.set(detMath.sin(st.yaw), 0, detMath.cos(st.yaw));
      safe = !deps.raycast(jumpOrigin, jumpDirection, travel + 5);
    }
    return safe;
  }

  /** How far Turbo's leap carries the hull before it lands: its run speed plus the leap's, over the flight the lift gives. */
  function turboTravelM(turbo: TurboRules): number {
    const st = entity.state;
    // the ground leap's (in flight a bot's Turbo is the butt's burn, pressed by botAbilities.ts BOT_TURBO's own gate)
    const speed = Math.min(45, Math.max(0, st.speed) + turbo.forwardMps);
    const climb = Math.max(0, st.verticalSpeed || 0) + turbo.liftMps;
    const flight = 2 * climb / (9.81 * Math.max(0.1, entity.modeGravityScale ?? 1));
    return speed * flight;
  }

  function driveMission(input: AiInput): boolean {
    const objective = getObjective?.();
    if (!objective?.mission) return false;
    const destination = objective.mission === 'capture' && orderActive() && order!.point
      && (order!.posture === 'capture' || order!.posture === 'support') ? order!.point! : objective;
    const doctrine = doctrineOf();
    if (objective.mission === 'hunt' && doctrine.rush) return driveHunt(input, objective);
    // A flag carrier and a striker must keep doing their job under contact.
    // Other roles may briefly retreat at critical health, then resume it.
    const critical = (entity.combat?.hp ?? 1) / (entity.combat?.maxHp ?? 1) < doctrine.missionBreakOffHp;
    if (critical && objective.mission !== 'carrier' && objective.mission !== 'striker'
        && nowS < fallbackUntilS) return false;
    if (objective.mission === 'striker' && detMath.hypot(destination.x - entity.state.pos.x, destination.z - entity.state.pos.z) < 55) {
      // The last ball approach follows its live position, not a coarse grid
      // waypoint or a several-second target commitment.
      driveToXZ(input, destination.x, destination.z, 1);
      return true;
    }
    if (nowS < missionReleaseUntilS) return false;
    const offObjective = detMath.hypot(destination.x - entity.state.pos.x, destination.z - entity.state.pos.z)
      > objective.radiusM;
    missionOffObjective = offObjective;
    const zoneMission = objective.mission === 'capture' || objective.mission === 'assault';
    if (zoneMission && driveZoneSortie(input, objective)) return true;
    // a zone is held from ground a hull can stand on (see ZONE_HOLD_RINGS_M)
    const hold = zoneMission ? zoneHoldPoint(destination.x, destination.z, objective.radiusM) : destination;
    // the mission owns its waypoints (missionOwnsRoute): a route another driver left there (a level route, a lane
    // fallback) is taken back; the classic controller re-plans only when the hold point moves
    if (doctrine.missionOwnsRoute) {
      if (missionRouteNeedsRefresh(hold.x, hold.z) || !waypointsAreMission()) {
        missionRouteX = Infinity;
        setWaypoints([[hold.x, hold.z]], { loop: false });
      }
    } else if (missionRouteNeedsRefresh(hold.x, hold.z)) {
      setWaypoints([[hold.x, hold.z]], { loop: false });
    }
    // a route used up short of the objective (the mission's own, or a search leg that took the waypoints) is no
    // reason to park: the classic drivers take the hull for a while (Sirocco Wadi frontline seed 57001: a defender
    // stood 254 s at a search leg's end 116 m from the idle host, its gate shut on the host's front)
    if (offObjective && routeUsedUp()) {
      // a short way off (the doctrine's missionLocalReachM): the local router finishes it, the mission keeps the hull
      const reach = doctrine.missionLocalReachM;
      if (reach > 0 && detMath.hypot(hold.x - entity.state.pos.x, hold.z - entity.state.pos.z) <= reach) {
        driveToXZ(input, hold.x, hold.z, nowS < 60 ? 1.0 : doctrine.missionSpeed);
        return true;
      }
      missionReleaseUntilS = nowS + MISSION_RELEASE_S;
      missionReleases++;
      return false;
    }
    if (!offObjective && driveObjectiveShift(input)) return true;
    drivePatrol(input);
    return true;
  }

  /**
   * The jockey (doctrine jockeyS; round 3, the critic's M4): an engaged hull its drivers left standing jockeyS seconds — a
   * hold band's angled stand, a zone hold, the sortie's stand-off — strafes instead: it runs round its target at the range
   * it has, JOCKEY_DRIVE.throttle, the target on its beam and the gun laid as its drivers laid it (a moving firing
   * position). Once ringM from where it stood and running on away, it turns about TOWARD the target (the gun keeps its
   * front arc: a turn the other way swung the target over the rear deck, where the gun cannot depress) and strafes back,
   * each turn-about a few metres closer in. A strafe keeps way on where a rock along the hull's line braked through a stand at
   * every turn-about (the rocking jockey's turn-abouts were a third of Frontline's still samples). A leg that stalls (a
   * wall, a hull, the safety brakes that still run after it) turns about at once. Never on the settled-shot halt, the gun
   * nudge or an empty rack.
   */
  let jockeyDir = 1, jockeyStandS = 0, jockeyStallS = 0, jockeyLegs = 0, jockeyAtS = -Infinity;
  let jockeyAX = 0, jockeyAZ = 0, jockeyRange = 1, jockeyAnchored = false;
  function driveJockey(input: AiInput, dt: number, timeS: number): void {
    const after = doctrineOf().jockeyS;
    const st = entity.state;
    // a strafe under way holds the hull while its drivers only call it back to the ground it strafes (a mission's hold
    // point, a hold band's stand: their goal this tick within leashM of where it stood, the hull within twice ringM of
    // it); the drivers' call back drove it in and braked it to a stand at every leg
    const leashed = jockeyAnchored && driveGoalAtS === nowS
      && detMath.hypot(driveGoalX - jockeyAX, driveGoalZ - jockeyAZ) <= JOCKEY_DRIVE.leashM
      && detMath.hypot(st.pos.x - jockeyAX, st.pos.z - jockeyAZ) <= 2 * JOCKEY_DRIVE.ringM;
    // a target the side sees, in the gun's line: the strafe runs round its place, which no hidden hull gives away
    if (after <= 0 || mode !== 'engage' || !target || !enemyAlive(target) || !losClear || !isVisibleToTeam(target)
      || !st.grounded || emptyRack || timeS < settleUntilS || timeS < nudgeUntilS || timeS < unstickUntilS
      || (Math.abs(input.throttle) >= JOCKEY_DRIVE.standThrottle && !leashed)) {
      jockeyStandS = 0;
      jockeyStallS = 0;
      jockeyAnchored = false;
      return;
    }
    jockeyStandS += dt;
    if (jockeyStandS < after && !jockeyAnchored) return;
    const tp = target.state.pos;
    const rdx = st.pos.x - tp.x, rdz = st.pos.z - tp.z, range = detMath.hypot(rdx, rdz) || 1;
    if (!jockeyAnchored) {
      // the first leg runs the way the hull's bow already points across the line to the target
      jockeyAnchored = true;
      jockeyAX = st.pos.x;
      jockeyAZ = st.pos.z;
      jockeyRange = range;
      jockeyAtS = timeS;
      jockeyStallS = 0;
      jockeyDir = detMath.sin(st.yaw) * -rdz + detMath.cos(st.yaw) * rdx >= 0 ? 1 : -1;
      jockeyLegs++;
    }
    const legS = timeS - jockeyAtS;
    jockeyStallS = legS >= JOCKEY_DRIVE.legSettleS && Math.abs(st.speed) < JOCKEY_DRIVE.blockedMps ? jockeyStallS + dt : 0;
    // how far round the circle the leg has run from where the hull stood (+ the way this leg runs)
    const run = wrapAngle(detMath.atan2(rdx, rdz) - detMath.atan2(jockeyAX - tp.x, jockeyAZ - tp.z)) * jockeyRange * jockeyDir;
    if (jockeyStallS > JOCKEY_DRIVE.blockedS || (legS >= JOCKEY_DRIVE.legMinS && run > JOCKEY_DRIVE.ringM)) {
      jockeyDir = -jockeyDir;
      jockeyAtS = timeS;
      jockeyStallS = 0;
      jockeyLegs++;
    }
    // the leg's lead point: leadM on round the circle about the target at the range the hull has (the circle bends toward
    // the target, so a turn-about swings the bow through it, never the stern: the gun keeps its front arc)
    const bearing = detMath.atan2(rdx, rdz) + jockeyDir * JOCKEY_DRIVE.leadM / range;
    const px = tp.x + detMath.sin(bearing) * range, pz = tp.z + detMath.cos(bearing) * range;
    // steered straight at it: no route, no arrival and none of the wedge watchdogs (a lap's lead point is never reached,
    // so the orbit watchdog read a strafe as a wedge after six seconds and reversed it out)
    const err = wrapAngle(detMath.atan2(px - st.pos.x, pz - st.pos.z) - st.yaw);
    input.steer = clamp(err * 2.2, -1, 1);
    input.throttle = JOCKEY_DRIVE.throttle;
    input.brake = false;
  }

  /** Drive the scoot leg under way; where it arrives is the new firing spot. */
  function driveScootLeg(input: AiInput): void {
    if (legKind === 2) leg.driven = true;
    const arrived = scootLine !== 0
      ? driveOnLine(input, scootPoint.x, scootPoint.z, targetBearing(), 0.8 * scootLine)
      : driveToXZ(input, scootPoint.x, scootPoint.z, 0.95);
    if (arrived) {
      scootUntilS = -1;
      arcScoot = false;
      spotPos.x = entity.state.pos.x;
      spotPos.z = entity.state.pos.z;
      shotsFromSpot = 0;
      relocations++;
    }
  }

  // The drive owners' claims (AI_DRIVE_OWNERS): each drives and returns true when it owns the hull this tick.
  type DriveClaim = (input: AiInput, timeS: number, targetDistance: number) => boolean;
  const driveClaims: Readonly<Record<AiDriveOwner, DriveClaim>> = {
    mission: (input) => driveMission(input),
    reaction: (input, timeS) => driveReaction(input, timeS),
    // the route to the target's level owns the hull while it runs (see ELEVATION_LOCK_S)
    levelRoute: (input) => {
      if (!levelRouting) return false;
      drivePatrol(input);
      return true;
    },
    // a gun pinned at its stop finishes nothing from where it stands: the arc limit's leg owns the hull over the press
    // and the press's back-up (see LEG_DEAD_M)
    arcScoot: (input, timeS) => {
      if (!(arcScoot && timeS < scootUntilS)) return false;
      driveScootLeg(input);
      return true;
    },
    passivePress: (input) => {
      if (!(passivePressing && target && losClear)) return false;
      drivePassivePress(input);
      return true;
    },
    // the settled-shot halt, but not under fire in the open (SETTLE_STARVED_S)
    settle: (input, timeS) => {
      if (!(timeS < settleUntilS && target && losClear && !conserving && !emptyRack && !exposedUnderFire(timeS))) return false;
      faceYaw(input, detMath.atan2(
        target.state.pos.x - entity.state.pos.x,
        target.state.pos.z - entity.state.pos.z,
      ));
      return true;
    },
    scoot: (input, timeS) => {
      if (timeS >= scootUntilS) return false;
      driveScootLeg(input);
      return true;
    },
    mode: (input, timeS, targetDistance) => {
      driveModeOwner(input, timeS, targetDistance);
      return true;
    },
  };
  const driveClaimOrder: readonly DriveClaim[] = AI_DRIVE_OWNERS.map((owner) => driveClaims[owner]);
  let driveOwner: AiDriveOwner | null = null;

  /** The hull goes to the first owner in AI_DRIVE_OWNERS that claims it ('mode' always does). */
  function driveCurrentMode(input: AiInput, timeS: number, targetDistance: number): void {
    input.brake = false;
    driveIntent = false;
    for (let i = 0; i < driveClaimOrder.length; i++) {
      if (driveClaimOrder[i](input, timeS, targetDistance)) {
        driveOwner = AI_DRIVE_OWNERS[i];
        return;
      }
    }
  }

  /** The 'mode' owner: the declared mode's own driver. */
  function driveModeOwner(input: AiInput, timeS: number, targetDistance: number): void {
    if (mode === 'patrol') drivePatrol(input);
    else if (mode === 'engage') driveEngage(input, timeS, targetDistance);
    else if (mode === 'seekCover') {
      if (casemate && behindOnLine(coverPoint.x, coverPoint.z)) {
        driveOnLine(input, coverPoint.x, coverPoint.z, targetBearing(), -0.9);
      } else driveToXZ(input, coverPoint.x, coverPoint.z, 0.9);
    }
    else {
      const flankPoint = flankPoints[Math.min(flankIndex, 2)];
      if (driveToXZ(input, flankPoint.x, flankPoint.z, 1)) flankIndex++;
    }
  }

  function updateProgressRate(dt: number): void {
    const position = entity.state.pos;
    const dx = position.x - progX;
    const dz = position.z - progZ;
    progX = position.x;
    progZ = position.z;
    const instantaneous = detMath.hypot(dx, dz) / Math.max(dt, 1e-4);
    progressRate += (instantaneous - progressRate) * Math.min(1, dt * 2.5);
  }

  function updateSlopeRecovery(dt: number, timeS: number): void {
    if (!driveIntent || !entity.state.slopeBlocked || timeS < unstickUntilS) {
      slopeBlockT = 0;
      return;
    }
    terrainRouteUntilS = timeS + 6;
    routeTimer = 0;
    slopeBlockT += dt;
    if (slopeBlockT < SLOPE_BLOCK_RECOVERY_S) return;
    slopeBlockT = 0;
    unstickUntilS = timeS + UNSTICK_TIME_S;
    navNoProgressT = 0;
    navBestD = Infinity;
    escalateStuckRecovery(timeS, false);
    unstickSteer = detourSide;
  }

  // the speed a collider contact has taken since its first step (COLLIDER_STOP_WINDOW_S)
  let colliderLostMps = 0;
  let colliderContactAtS = -Infinity;
  function updateColliderRecovery(timeS: number): void {
    const st = entity.state;
    if (st.impactSource !== IMPACT_SOURCE_COLLIDER) {
      colliderLostMps = 0;
      return;
    }
    if (colliderLostMps === 0 || timeS - colliderContactAtS > COLLIDER_STOP_WINDOW_S) {
      colliderLostMps = 0;
      colliderContactAtS = timeS;
    }
    colliderLostMps += st.impactMps;
    if (timeS < unstickUntilS || ramming) return;
    const lost = colliderLostMps;
    if (lost < COLLIDER_STOP_MPS || lost < (lost + Math.abs(st.speed)) * COLLIDER_STOP_FRAC) return;
    const nx = st.impactNx, nz = st.impactNz; // off the face, toward the hull
    // a world primitive on that side, not a hull (the traffic and ram rules own those)
    if (!findBlockingObstacle(st.pos.x, st.pos.z, -nx, -nz,
      spec.dims.hullLengthM * 0.5 + 1.5, spec.dims.widthM * 0.5)) return;
    // the face's tangent on the side of the drive's goal (of the heading, with no drive)
    let tx = nz, tz = -nx;
    const goalX = navGoalX - st.pos.x, goalZ = navGoalZ - st.pos.z;
    const toGoal = driveIntent && Math.abs(navGoalX) < 1e8;
    if ((toGoal ? tx * goalX + tz * goalZ : tx * detMath.sin(st.yaw) + tz * detMath.cos(st.yaw)) < 0) {
      tx = -tx;
      tz = -tz;
    }
    escalateStuckRecovery(timeS, true);
    // reversing flips the steer (movement.ts): the opposite command swings the bow toward the tangent
    unstickSteer = wrapAngle(detMath.atan2(tx, tz) - st.yaw) >= 0 ? -1 : 1;
    // and the detour (driveToXZ) goes round on that side (+1 offsets the goal to its bearing's right)
    if (toGoal) detourSide = tx * goalZ - tz * goalX >= 0 ? 1 : -1;
    unstickUntilS = timeS + UNSTICK_TIME_S;
    lowSpeedT = 0;
    navNoProgressT = 0;
    navBestD = Infinity;
    colliderLostMps = 0;
    colliderStops++;
  }

  function applyActiveUnstick(input: AiInput): void {
    input.throttle = -0.7;
    input.steer = unstickSteer;
    input.brake = false;
    claimRecoveryTurn('unstick', input.steer);
    lowSpeedT = 0;
    navNoProgressT = 0;
    navBestD = Infinity;
  }

  function updateLowSpeedRecovery(
    input: AiInput,
    dt: number,
    timeS: number,
    yieldedLastStep: boolean,
  ): void {
    if (timeS < unstickUntilS) {
      applyActiveUnstick(input);
      return;
    }
    const movingTooSlowly = driveIntent && !yieldedLastStep
      && (Math.abs(entity.state.speed) < 0.3 || progressRate < 0.45);
    if (movingTooSlowly) {
      lowSpeedT += dt;
      // pressed into a static solid with no way (never a hull, never a crushable: a ram stays a ram): release now, the
      // reverse swinging the bow away from the contact (movement.ts flips the steer under way backwards)
      const contact = lowSpeedT >= WEDGE_CONTACT_S && input.throttle > 0.5 && Math.abs(entity.state.speed) < 0.3
        ? staticSolidContactSide() : 0;
      if (lowSpeedT <= STUCK_TIME_S && !contact) return;
      unstickUntilS = timeS + UNSTICK_TIME_S;
      unstickSteer = contact || (rng() < 0.5 ? -1 : 1);
      if (contact) contactReleases++;
      lowSpeedT = 0;
      escalateStuckRecovery(timeS, true);
      return;
    }
    lowSpeedT = 0;
    if (progressRate <= 2.5) {
      freeMoveT = 0;
      return;
    }
    freeMoveT += dt;
    if (freeMoveT > 2.2) stuckStrikes = 0;
  }

  function updateOrbitRecovery(dt: number, timeS: number, yieldedLastStep: boolean): void {
    if (driveIntent && !yieldedLastStep && timeS >= unstickUntilS) {
      navNoProgressT += dt;
      if (navNoProgressT <= 6) return;
      navNoProgressT = 0;
      navBestD = Infinity;
      unstickUntilS = timeS + UNSTICK_TIME_S;
      unstickSteer = rng() < 0.5 ? -1 : 1;
      escalateStuckRecovery(timeS, false);
      return;
    }
    if (!driveIntent) navNoProgressT = 0;
  }

  /**
   * The rush's no-ram rule (RUSH_DRIVE.noRamM): a rushing hunter never drives its hull into an enemy hull, whichever
   * driver set the throttle (the orbit, the hunt route, the engagement's press; its own pack is the ally avoidance's).
   * Every seen enemy hull whose footprint reaches the hull's path ahead (its centre within the two half-widths
   * plus laneMarginM across the line, now or `lookaheadS` on along its own motion) is measured by the gap left before the
   * two footprints touch. Inside the stopping distance plus `brakeGapM` the hull stops (it backs off inside `backOffGapM`);
   * inside the doctrine's buffer beyond that it keeps rolling at `swerveThrottle` and turns off the line, so a hunter
   * swerves round a hull rather than braking to a stand in the fight (round 3, the critic's E-R2-2: braking alone still
   * met hulls at 2-3 m/s, and stood the zombies still).
   */
  let ramHoldOffs = 0;
  let ramGap = Infinity, ramCross = 0, ramHull: AiEntity | null = null;
  function laneGap(other: AiEntity, fx: number, fz: number, buffer: number, stopM: number): void {
    const st = entity.state, od = other.spec?.dims;
    const otherHalf = detMath.hypot((od?.hullLengthM || od?.lengthM || 6) * 0.5, (od?.widthM || 3) * 0.5);
    const halfLane = (spec.dims.widthM || 3) * 0.5 + otherHalf + RUSH_DRIVE.laneMarginM;
    const os = other.state.speed || 0, oyaw = other.state.yaw || 0;
    for (let k = 0; k < 2; k++) {
      const lead = k === 0 ? 0 : RUSH_DRIVE.lookaheadS;
      const rx = other.state.pos.x + detMath.sin(oyaw) * os * lead - st.pos.x;
      const rz = other.state.pos.z + detMath.cos(oyaw) * os * lead - st.pos.z;
      const along = rx * fx + rz * fz, cross = fz * rx - fx * rz;
      if (along <= 0 || Math.abs(cross) > halfLane) continue;
      const gap = along - ownHalfLengthM() - otherHalf;
      if (gap > buffer + stopM || gap >= ramGap) continue;
      ramGap = gap; ramCross = cross; ramHull = other;
    }
  }
  let rushBackOffUntilS = -Infinity, rushBackOffTurn = 0;
  function holdOffEnemyHulls(input: AiInput): void {
    const doctrine = doctrineOf();
    if (!(doctrine.rush || doctrine.noRamLane) || !entity.state.grounded) return;
    // a rusher that backs off a hull holds the back-off and its turn (RUSH_DRIVE.backOffHoldS); movement.ts flips the steer
    // of a hull under way backwards, so the turn is kept by flipping it back
    if (doctrine.rush && nowS < rushBackOffUntilS) {
      input.throttle = -RUSH_DRIVE.backOffThrottle;
      input.brake = false;
      input.steer = entity.state.speed < 0 ? -rushBackOffTurn : rushBackOffTurn;
      claimRecoveryTurn('hullBackOff', input.steer);
      return;
    }
    // the Turbo Ball is played for: a hull contesting it is no ram to avoid
    const ball = doctrine.noRamLane ? getObjective?.()?.ball ?? null : null;
    const st = entity.state, speed = st.speed;
    if (speed <= 0.5 && input.throttle <= 0) return;
    // moving backwards the lane is behind the hull
    const sign = speed < -0.5 || (speed <= 0.5 && input.throttle < 0) ? -1 : 1;
    const fx = detMath.sin(st.yaw) * sign, fz = detMath.cos(st.yaw) * sign;
    const stopM = Math.abs(speed) ** 2 / (2 * SOLID_STOP_MPS2);
    ramGap = Infinity; ramCross = 0; ramHull = null;
    const list = deps.getEnemies();
    for (let i = 0; i < list.length; i++) {
      const other = list[i];
      if (!other || other.modeActive === false || other.combat?.destroyed || !other.state) continue;
      // only a hull the team sees (round 2, the critic's E6: braking for a hidden hull acted on knowledge the bot does not
      // have and gave the bush away; inside the spotting's 50 m proximity floor every hull is seen)
      if (!isVisibleToTeam(other)) continue;
      if (ball && detMath.hypot(other.state.pos.x - ball.x, other.state.pos.z - ball.z) < BALL_SHOT.contestM) continue;
      laneGap(other, fx, fz, RUSH_DRIVE.noRamM, stopM);
    }
    if (!Number.isFinite(ramGap)) return;
    // Sword Tanks (sword-tanks-281): the blade's reach is a hull's length, so only the brake short of a ram holds; the
    // swerve off the line at noRamM kept the hunters 9-20 m off (the bot-match probe: 18 pair-seconds inside 9 m of 298
    // inside 20 m)
    // ... and a hull creeping in (sword-combos-283) is no ram: the sword drive comes alongside its target at a walk, and
    // the back-off reversed it out of the blade's reach every time the target stood in its lane (the match probe: hulls
    // held 6-8 m off, throttle -0.5)
    if (entity.modeSword && (ramGap > stopM + RUSH_DRIVE.brakeGapM || Math.abs(speed) <= BOT_SWORD.creepMps)) return;
    ramHoldOffs++;
    // a rusher held off the hull its orbit circles turns off the line the way its drive already turns (the orbit's
    // side), never against it (268, item 10): the hold-off's own side (away from the hull's offset) fought the orbit's turn
    // tick by tick, the two cancelled, and the hunter stood 9-15 m off its target, its yaw frozen, under 0.5 m/s (Horde
    // seeds 1 and 13: every engaged still). Off any other hull (a neighbour of its quarry on the ring) it turns away.
    const driveSide = doctrine.rush && ramHull === target && Math.abs(input.steer) > 0.2 ? Math.sign(input.steer) : 0;
    input.steer = (driveSide || Math.sign(-ramCross) || orbitSide) * sign;
    releaseRecoveryTurn(); // this turn off the line is the drive's, not a recovery's: only the back-off below claims
    // and it rolls on round the hull at swerveThrottle while it can still stop short of the back-off gap: stopping
    // stood it pivoting on the spot until the orbit drove it back onto the line
    if (doctrine.rush && sign > 0 && ramGap <= stopM + RUSH_DRIVE.brakeGapM && ramGap > stopM + RUSH_DRIVE.backOffGapM) {
      input.throttle = RUSH_DRIVE.swerveThrottle;
      input.brake = false;
      return;
    }
    if (ramGap <= stopM + RUSH_DRIVE.brakeGapM) {
      // all but touching and standing: back off the hull (turning off its line)
      if (ramGap <= (doctrine.rush ? RUSH_DRIVE.backOffGapM : RUSH_DRIVE.laneBackOffGapM) && Math.abs(speed) <= 1) {
        input.throttle = -sign * RUSH_DRIVE.backOffThrottle;
        input.brake = false;
        claimRecoveryTurn('hullBackOff', input.steer);
        if (doctrine.rush && sign > 0) {
          rushBackOffUntilS = nowS + RUSH_DRIVE.backOffHoldS;
          rushBackOffTurn = Math.sign(input.steer) || orbitSide;
        }
      } else {
        input.throttle = 0;
        input.brake = Math.abs(speed) > 0.5;
      }
      return;
    }
    input.throttle = sign > 0 ? Math.min(input.throttle, RUSH_DRIVE.swerveThrottle) : Math.max(input.throttle, -RUSH_DRIVE.swerveThrottle);
    input.brake = false;
  }

  /** Sword Tanks (sword-tanks-281): a seen target inside the sword drive's reach, the one the melee layer fights. */
  function swordTarget(): AiEntity | null {
    if (!entity.modeSword || !target || !enemyAlive(target) || !losClear) return null;
    if (Math.abs(target.state.pos.y - entity.state.pos.y) > BOT_SWORD.levelM) return null;
    return currentTargetDistance() <= BOT_SWORD.engageM ? target : null;
  }
  /** The skill the melee layer plays at (0 easy .. 1 hard), from the tier's trigger. */
  const swordSkill = Math.max(0, Math.min(1, (tier.fireFactor - 0.55) / 0.45));
  const swordKey = opts.swordKey ?? swordBotKey(entity.id, 0);

  function finishStep(input: AiInput, dt: number, timeS: number): void {
    // Sword Tanks: inside reach the drive is the melee's (onto the target's flank); the safety layers below still hold
    const melee = swordTarget();
    // ... standing off to regain stamina while the bar is under the floor and no move plays
    const moves = entity.blade?.moves;
    const regen = !!moves && moves.move < 0 && moves.stamina < BOT_SWORD.regenFloor;
    if (melee && entity.state.overturned !== true) swordDrive(entity, melee, input, regen ? BOT_SWORD.regenStandoffM : BOT_SWORD.flankM);
    avoidAllies(input, dt, timeS);
    if (liquidSafe && entity.state.grounded) {
      const st = entity.state;
      const speed = Math.abs(st.speed);
      const sign = speed > 0.2 ? Math.sign(st.speed) : Math.sign(input.throttle);
      // Controller safety can only brake after allied avoidance, never add a reverse ram.
      // Conservative 2m/s² nominal stop envelope; collision impulses still obey shared physics.
      const stopM = sign * (1.5 + speed * 0.2 + speed * speed / 4);
      if (!liquidSafe(st.pos.x,st.pos.z,st.yaw,stopM)) {
        input.throttle = 0;
        input.brake = true;
        routeTimer = Math.min(routeTimer,0.1);
      }
    }
    // The same safety against solids (destruction core lane, 2026-10-08; see PIVOT_CLEAR_M): a hull never drives
    // into a wall, a house or a shed faster than it can stop short of it, forward or in reverse. Above SOLID_CREEP_MPS,
    // the lane the hull's width either way of its line of travel, out to its half-length plus a stop at
    // SOLID_STOP_MPS2, must be clear of solids; when it is not, the controller brakes (the steering stays) and replans.
    const travel = entity.state.speed;
    if (entity.state.grounded && Math.abs(travel) > SOLID_CREEP_MPS && input.throttle * travel >= 0
      && !(travel < 0 && nowS - gunNudgeAtS < 0.05) && carefulDriving()) {
      const st = entity.state;
      const sign = Math.sign(travel), speed = Math.abs(travel);
      const reach = ownHalfLengthM() + 1 + speed * 0.15 + speed * speed / (2 * SOLID_STOP_MPS2);
      if (solidAhead(st.pos.x, st.pos.z, detMath.sin(st.yaw) * sign, detMath.cos(st.yaw) * sign, reach,
        spec.dims.widthM * 0.5 + 0.25)) {
        input.throttle = 0;
        input.brake = true;
        routeTimer = Math.min(routeTimer, 0.1);
        solidBrakes++;
      }
    }
    // Braking belongs only to grounded driving. Airborne controls must never
    // turn a jump into an accidental persistent handbrake on landing.
    if (entity.state.grounded && (Math.abs(input.throttle) > .1 || Math.abs(entity.state.speed) > .5 || timeS < terrainAvoidUntilS)) {
      const st = entity.state;
      const speed = Math.abs(st.speed), direction = speed > .5 ? Math.sign(st.speed) : Math.sign(input.throttle);
      if (timeS >= terrainCheckAtS) {
        terrainCheckAtS = timeS + .1;
        terrainBlocked = !terrainSafety.corridorSafe(entity, st.yaw, direction * (2 + speed * .35 + speed * speed / 4));
      }
      if (terrainBlocked && timeS >= terrainAvoidUntilS) {
        const waypoint = waypoints[wpIndex];
        const goalYaw = waypoint ? detMath.atan2(waypoint.x - st.pos.x, waypoint.z - st.pos.z) : st.yaw + Math.PI;
        let bestCost = Infinity;
        terrainEscapeYaw = st.yaw + Math.PI;
        // Find an actually drivable escape direction. Fixed left/right turns
        // can send a tank from one bridge parapet directly toward the other.
        for (let i = 0; i < 16; i++) {
          const yaw = goalYaw + i * TAU / 16;
          if (!terrainSafety.corridorSafe(entity, yaw, 10)) continue;
          const cost = Math.abs(wrapAngle(yaw - goalYaw)) + .15 * Math.abs(wrapAngle(yaw - st.yaw));
          if (cost < bestCost) { bestCost = cost; terrainEscapeYaw = yaw; }
        }
        terrainAvoidUntilS = timeS + 3;
        routeTimer = 0;
      }
      if ((terrainBlocked || timeS < terrainAvoidUntilS) && casemate && target && losClear) {
        // an engaged casemate stops at the blocked corridor: the escape turn would swing its gun off the target
        input.throttle = 0;
        input.brake = speed > 0.3;
        input.steer = 0;
      } else if (terrainBlocked || timeS < terrainAvoidUntilS) {
        // Hold the escape turn long enough to complete it. Handing the hull
        // back to its old waypoint on the first safe sample oscillated along
        // the gorge edge instead of turning away from it.
        const error = wrapAngle(terrainEscapeYaw - st.yaw);
        input.throttle = speed <= 3 && Math.abs(error) < .2 && terrainSafety.corridorSafe(entity, st.yaw, 8) ? .4 : 0;
        input.brake = speed > 3;
        input.steer = clamp(error * 2, -1, 1);
        // a side that rolls its escapes (doctrine rollingEscapes) drives the escape turn round while the stop corridor
        // ahead, read here every tick at the speed the hull has, is clear, and brakes the moment it is not (263: the
        // infected stood in 12 % of their settled engaged samples, a third of them a pivot or a wait in this window with
        // the escape direction's 8 m corridor no longer clear, and the low-speed watchdog's reverse after it)
        if (doctrineOf().rollingEscapes) {
          if (st.speed > -.5 && terrainSafety.corridorSafe(entity, st.yaw, 2 + speed * .35 + speed * speed / 4)) {
            if (speed <= 3) {
              input.throttle = Math.max(input.throttle, JOCKEY_DRIVE.rollThrottle);
              input.steer = clamp(input.steer, -JOCKEY_DRIVE.rollSteer, JOCKEY_DRIVE.rollSteer);
            }
          } else {
            input.throttle = 0;
            input.brake = speed > .5;
          }
        }
        claimRecoveryTurn('terrainEscape', input.steer); // after the rolling escape's steer limit: the turn it leaves
      }
    } else if (!entity.state.grounded) {
      terrainBlocked = false;
      terrainCheckAtS = -Infinity;
    }
    // the no-ram lane last of the drivers (round 2: run before the terrain escape, the escape's creep throttle drove a
    // rushing hull into the stationary hull ahead of it — the hunter rams the guard still counted, at 2-3 m/s)
    holdOffEnemyHulls(input);
    supportContext.safeToReloadMagazine = !target || !losClear || mode === 'seekCover';
    supportContext.wantsSuspensionAim = !!target && losClear
      && Math.abs(entity.state.speed) < 1.5
      && Math.abs(input.throttle) < 0.2;
    supportContext.engaged = !!target && losClear;
    supportContext.retreating = mode === 'seekCover' || timeS < fallbackUntilS || (orderActive() && order!.posture === 'retreat');
    supportContext.stationary = Math.abs(entity.state.speed) < 0.5;
    // the hull's consumables count on the hull's clock (275: a migrated authority's restarts at 0, the brain's goes on)
    input.actionBits = chooseAiSupportActionBits(entity, hullNowS, supportContext);
    abilityContext.retreating = mode === 'seekCover' || timeS < fallbackUntilS
      || (reaction !== null && timeS < reactUntilS) || (orderActive() && order!.posture === 'retreat');
    abilityContext.reloadS = slotReloadS(chosenSlot);
    abilityContext.contactM = target && losClear && isVisibleToTeam(target) ? currentTargetDistance() : Infinity;
    abilityContext.airThreatM = deps.intel?.airThreatM?.() ?? Infinity;
    abilityContext.safeJump = false;
    abilityContext.offensive = offensiveJumpDue();
    abilityContext.hullS = hullNowS;
    if (abilities.jumpEligible(entity, timeS, abilityContext) && input.throttle > 0.2 && !input.brake) {
      const st = entity.state;
      const travel = st.speed * 2 * entity.modeJumpMps! / (9.81 * Math.max(0.1, entity.modeGravityScale ?? 1));
      abilityContext.safeJump = leapLandingClear(travel);
    }
    // Turbo on the ground and its butt burn in flight (bot-turbo-276; thrust-boosts-279): only where the mode stamped them, through the same action bits as a player
    abilityContext.safeTurbo = false;
    abilityContext.chaseM = entity.modeTurbo ? turboChaseM(abilityContext.retreating) : Infinity;
    abilityContext.flightS = entity.modeAirSpin ? flightLeftS() : 0;
    if (entity.modeTurbo && abilities.turboEligible(entity, timeS, abilityContext)
        && input.throttle > 0.5 && !input.brake) {
      const travel = turboTravelM(entity.modeTurbo);
      // a leap at a tank comes down short of it: the ram is not the bot's to take
      abilityContext.safeTurbo = (!turboChasesTank || travel + BOT_TURBO.targetStandoffM <= (abilityContext.chaseM ?? 0))
        && leapLandingClear(travel);
    }
    const abilityBits = abilities.update(entity, timeS, abilityContext);
    if (abilityContext.offensive && (abilityBits & PLAYER_ACTION_BITS.SELF_RIGHT)) offensiveJumps++;
    input.actionBits |= abilityBits;
    if (entity.state.overturned === true) {
      // round 60 pacing: on its roof the drive only resets the rollover settle (see chooseAiSupportActionBits)
      input.throttle = 0;
      input.steer = 0;
      input.brake = false;
    }
    aimAndFire(input, dt, timeS);
    // Sword Tanks: no gun; the blade is laid on the target and the moves are pressed (game/botSword.ts swordFight)
    if (entity.modeSword) {
      input.fire = false;
      if (target && enemyAlive(target) && losClear) swordAim(target, input.aimPoint, target.state.pos.y);
      if (melee && entity.state.overturned !== true) {
        swordFight(entity, melee, entity.modeSword, timeS, swordSkill, SWORD_PRESS_BITS, input, swordKey);
      }
    }
    controller.state = mode;
  }

  /**
   * The tick's turn (round 8 Y2, s2-04): which recovery (AI_RECOVERY_TURNS) wrote the hull's steer this tick, null while
   * the turn is the drive owner's (or its detour's or jockey's). States per tick: open with no claim -> open with a
   * recovery's claim (the last writer holds it) -> decided by the lay-first clamp ('layFirst', the last layer). One
   * owner: resetStepIntent opens the tick (openTickTurn), the recovery layers claim (claimRecoveryTurn) and layGunFirst
   * decides (settleTickTurn); a claim after the decision is refused and counted (lateRecoveryTurns: a layer ordered
   * after 'layFirst' wrote a turn the clamp never saw). A claim stands only while the turn is still its recovery's
   * (fix-up r1, the correctness review's minor: a claim outlived a later write): the no-ram lane's swerve, brake and
   * throttle-cap turn after an escape, an ally swerve or a contact release is the drive's (releaseRecoveryTurn), and any
   * other later write is caught at the decision, which keeps a claim only while the steer is the value its recovery
   * wrote (claimedSteer). Either way the clamp cuts that turn as it did before round 8; overriddenRecoveryTurns counts
   * the claims taken back. layFirstClamped: the clamp cut this tick's turn (receipts charge the held turn to it).
   */
  let recoveryTurn: AiRecoveryTurn | null = null;
  let claimedSteer = 0;
  let tickTurnDecided = false;
  let layFirstClamped = false;
  let lateRecoveryTurns = 0;
  let overriddenRecoveryTurns = 0;
  function openTickTurn(): void {
    recoveryTurn = null;
    tickTurnDecided = false;
    layFirstClamped = false;
  }
  function claimRecoveryTurn(turn: AiRecoveryTurn, steer: number): void {
    if (tickTurnDecided) { lateRecoveryTurns++; return; }
    recoveryTurn = turn;
    claimedSteer = steer;
  }
  /** A layer that is no recovery wrote the tick's turn after a claim: the turn is the drive's again. */
  function releaseRecoveryTurn(): void {
    if (tickTurnDecided) { lateRecoveryTurns++; return; }
    dropRecoveryClaim();
  }
  function dropRecoveryClaim(): void {
    if (recoveryTurn === null) return;
    recoveryTurn = null;
    overriddenRecoveryTurns++;
  }
  /** The decision: the recovery whose turn stands at the clamp, or null (none claimed, or a later write took it). */
  function settleTickTurn(input: AiInput): AiRecoveryTurn | null {
    tickTurnDecided = true;
    if (input.steer !== claimedSteer) dropRecoveryClaim();
    return recoveryTurn;
  }

  /**
   * (268, Main item 11) A bot with a shot open lays its gun first: with its target in sight and range and its gun loaded
   * but not yet laid, the hull turns no faster than LAY_FIRST_TURN_SHARE of the turret's traverse, so the turret closes on
   * the target. A hull turning at its own rate took the turret's whole traverse: an M46 swinging onto its route held an open
   * shot at 104 m for 4 s, 32-36 degrees off. A casemate lays with its hull; a bot falling back, kiting or scooting keeps
   * its turn, and so does a tick whose turn a recovery wrote (round 8 Y2: a contact release, a terrain escape, an ally
   * escape or swerve, a back-off from a hull; AI_RECOVERY_TURNS). The drive layer 'layFirst', after 'finish'.
   */
  function layGunFirst(input: AiInput): void {
    if (settleTickTurn(input) !== null) return;
    // Sword Tanks: no shot to lay; the blade turns at the mode's rate whatever the hull does
    if (entity.modeSword) return;
    if (casemate || !target || !losClear || !fireGate.reloadReady || !fireGate.rangeReady || fireGate.aligned) return;
    if (nowS < scootUntilS || nowS < fallbackUntilS || nowS < kiteUntilS) return;
    const cap = LAY_FIRST_TURN_SHARE * spec.turretTraverseDegS / Math.max(spec.hullTraverseDegS, 1e-6);
    if (cap < 1 && Math.abs(input.steer) > cap) {
      input.steer = clamp(input.steer, -cap, cap);
      layFirstClamped = true;
    }
  }

  // ---- main update ----------------------------------------------------------

  // the park (Watch mode's Take control): when this controller stopped being stepped, and the first shell id that is
  // this bot's again (a round with a lower id left the gun while something else had the hull)
  let parkedAtS = NaN;
  let ownShellsFromId = -Infinity;
  // the target as the bot last saw it when the park began (resume checks it against the target at the hand-back)
  let parkTargetId: string | null = null;
  let parkTargetX = 0, parkTargetZ = 0, parkTargetYaw = 0, parkTargetReloadT = 0;
  // where the hull stood when the park began: the start of its way at the hand-back (resume's hullOnItsWay), and the
  // spot the elevation lock's dwell was read from (hullStoodPut)
  let parkHullX = 0, parkHullY = 0, parkHullZ = 0, parkHullYaw = 0;
  // the solids near the hand-back's two spots and the point each end stands on its floor at (hullOnParkLevel), reused
  const parkLevelScratch: AiObstacle[] = [];
  const floorHere = { x: 0, z: 0, y: 0, ground: 0 }, floorThere = { x: 0, z: 0, y: 0, ground: 0 };
  /**
   * The park entry point (round 2, U18): something else drives the hull from `timeS` (the match clock) until resume().
   * The controller is not stepped meanwhile; resume() reads how long the park lasted, where the hull went and what
   * became of the target.
   */
  function park(timeS?: number): void {
    parkedAtS = timeS !== undefined && Number.isFinite(timeS) ? timeS : NaN;
    parkHullX = entity.state.pos.x;
    parkHullY = entity.state.pos.y;
    parkHullZ = entity.state.pos.z;
    parkHullYaw = entity.state.yaw;
    const seen = target && enemyAlive(target) ? target : null;
    parkTargetId = seen ? seen.id : null;
    if (!seen) return;
    parkTargetX = seen.state.pos.x;
    parkTargetZ = seen.state.pos.z;
    parkTargetYaw = seen.state.yaw;
    parkTargetReloadT = seen.combat?.reload?.t ?? 0;
  }
  /**
   * The resume entry point (2026-11-02 audit M7). Watch mode parks a bot's controller while the watcher drives its hull
   * (game/watchSeat.ts) and hands it back on Leave; the controller was not stepped in between, so what it measures
   * from one tick to the next read the whole gap as one tick of its own: the hull lost while parked booked as one
   * burst (a fallback or a backoff on the first tick back), the parked displacement over one tick as a progress spike,
   * the watcher's last shot as this bot's (its spot's count, a miss at its target), and the stuck and dwell clocks ran
   * on from where the hull stood. They restart from the hull as it stands now; the mission re-plans from here at its
   * next step, and a leg, crest, cover point or vantage picked where the hull stood is dropped. Windows on match time
   * (the *UntilS ends) expire by themselves and stay; news queued before the park is dropped. A revive hands the same
   * controller a new hull at its spawn and comes here too (both drivers' revive hooks), with no park.
   * The clocks that time this bot's own record since an event (its last round, its last penetration, its last missed
   * round) stood still with the bot (round 2, U18): they move on by the park's length (shiftRecordClocks, from park()'s
   * clock to `timeS`), so the watcher's stretch is no silence of the bot's gun (a stalemate push, a search leg, a passive
   * press) and a short Take and Leave changes nothing. With no park (a revive) they stay as they are. The bot's own
   * route legs (a search leg, a level route) were planned from where the hull stood: they hold, their clocks moved on by
   * the park, while the hull still lies on its way, on its level (a taken hull coasts on), and otherwise end with no
   * verdict on them, and the elevation lock's dwell holds only through a park that left the hull where it was taken
   * (resumeOwnLegs). The bot's view of its target (how long it has held still, how long its gun has been silent) is no
   * record of the bot's but what it saw, and it saw nothing while parked: it carries on only through a park that could
   * hide nothing from it (targetViewHeldThroughPark); after any other park, and after a revive, the target is looked at
   * afresh, as on a new target (lookAtTargetAgain). `firstShellId`, the battle's next shell id at the
   * hand-back, marks the rounds that are this bot's again: the result of one fired before it (the watcher's, landing
   * after Leave) is not reported to the bot (notifyShellResult). `timeS`, the match clock at the hand-back, is also the
   * clock news handed over before the next tick reads. A brain never stepped (the battle opening's hand-off) has no
   * record to move. Allocation-free.
   */
  function resume(timeS?: number, firstShellId?: number): void {
    clearPendingEvents();
    const clock = timeS !== undefined && Number.isFinite(timeS);
    if (clock) nowS = timeS;
    if (firstShellId !== undefined && Number.isFinite(firstShellId)) ownShellsFromId = Math.max(ownShellsFromId, firstShellId);
    const parked = clock && Number.isFinite(parkedAtS);
    const parkS = parked ? Math.max(0, timeS - parkedAtS) : 0;
    parkedAtS = NaN;
    if (objectiveTick > 0 && parkS > 0) shiftRecordClocks(parkS);
    resumeOwnLegs(parked, parkS);
    if (target) {
      if (parked && targetViewHeldThroughPark(parkS)) targetLastShotS += parkS; // its silence as seen runs on from Take
      else lookAtTargetAgain(nowS);
      prevTargetReloadT = target.combat?.reload?.t ?? 0;
    }
    parkTargetId = null;
    const st = entity.state;
    lastHp = combatHitPoints(entity);
    burstDamage = 0;
    burstDamageUntilS = -1;
    progX = st.pos.x;
    progZ = st.pos.z;
    progressRate = 2;
    prevReloadT = entity.combat?.reload?.t ?? 0;
    spotPos.x = st.pos.x;
    spotPos.z = st.pos.z;
    shotsFromSpot = 0;
    lowSpeedT = 0;
    slopeBlockT = 0;
    losBlockedT = 0;
    gunLimitT = 0;
    probeMissT = 0;
    arcLimitedT = 0;
    navGoalX = navGoalZ = 1e9;
    navBestD = Infinity;
    navNoProgressT = 0;
    stuckStrikes = 0;
    freeMoveT = 0;
    allyYieldT = 0;
    allyDeadlockT = 0;
    allyHoldT = 0;
    allyHoldLastS = -Infinity;
    legKind = 0;
    leg.atS = -Infinity;
    leg.driven = false;
    hasMoveTarget = false;
    hasCoverPoint = false;
    hasVantage = false;
    routeTimer = 0;
    missionRouteX = missionRouteZ = Infinity;
    missionRouteAtS = -Infinity;
  }
  /** A stream's position, or null for a source that holds none readably. */
  const streamState = (source: unknown): number | null => {
    const state = (source as Partial<SeededStream> | null | undefined)?.state;
    return typeof state === 'number' && Number.isInteger(state) ? state : null;
  };
  /**
   * The bot's way for a migration keyframe (BotDrive; gaps 274, G3): every owner's list (276: a search, sector or level
   * leg too). A one-way list is carried from its cursor on (its last waypoint once used up): the waypoints behind the hull
   * are no part of its way, and every keyframe carries the list to every peer.
   */
  function captureDrive(): BotDrive {
    // every owner's list (276: a search, sector or level leg too, which a new brain planned afresh and parted on)
    const carried = routeOwner !== 'none';
    const start = !carried || loopWaypoints ? 0 : Math.min(wpIndex, Math.max(0, waypoints.length - 1));
    const st = entity.state;
    return {
      way: carried ? waypoints.slice(start).map((point): [number, number] => [point.x, point.z]) : [], at: carried ? wpIndex - start : 0,
      owner: carried ? routeOwner : 'none', loop: loopWaypoints, planned: carried && waypointsPlanned,
      from: [st.pos.x, st.pos.y, st.pos.z, st.yaw],
      mission: Number.isFinite(missionRouteX) && Number.isFinite(missionRouteZ) && Number.isFinite(missionRouteAtS)
        ? [missionRouteX, missionRouteZ, Math.max(0, nowS - missionRouteAtS)] : null,
      end: missionRouteHasEnd,
      nav: [navGoalX, navGoalZ, Number.isFinite(navBestD) ? navBestD : null, navNoProgressT],
      streams: captureStreams(),
    };
  }
  /** The brain's two seeded streams' positions (the controller's, the planner's; BotDrive.streams). */
  function captureStreams(): BotDrive['streams'] {
    return [streamState(rng), streamState(deps.planStream)];
  }
  /**
   * The brain's seeded streams where the old host's brain left them (gaps 274, G3; fix-up r2: a bot down when the keyframe
   * was sealed carries them alone). They outlive a life on the old host: a dead bot's brain draws nothing, and a revive
   * keeps them (resume() resets the way, watchdog and mission, never the streams). Before fix-up r2 a bot down at the
   * keyframe carried none, so its brain drew from the construction's positions: a CTF raider down at the keyframe drove
   * 55 m off the old host's track once both revived.
   */
  function takeStreams(streams: BotDrive['streams']): void {
    const [controllerState, planState] = Array.isArray(streams) ? streams : [null, null];
    if (Number.isInteger(controllerState) && typeof (rng as Partial<SeededStream>).state === 'number') (rng as SeededStream).state = controllerState!;
    if (Number.isInteger(planState) && deps.planStream && typeof deps.planStream.state === 'number') deps.planStream.state = planState!;
  }
  /**
   * A migrated host's brain takes up the old host's way (BotDrive; gaps 274, G3), right after resume() restarted what it
   * measures from the hull: the watchdog on the leg, so its 4 s re-plan falls when the old host's would; the waypoints
   * with their cursor while the hull still lies on them from where it stood at the capture (hullOnItsWay, the Watch
   * hand-back's test: a newer row may have it past a waypoint, or off the way), and with a mission's list its destination
   * and the age of its route, so a push to the same destination keeps the route and its 6 s re-plan falls when the old
   * host's would. Both clocks age by `sinceS`, the sim time the hull's restored row is newer than the capture: the way
   * then describes the moment the pose does (a hull the old host moved on toward its leg's goal meanwhile resets the
   * watchdog on its first tick, as the old host did). A hull off its way keeps the list its brain has, and the mission's
   * next push plans afresh, as after a revive. A record that is not one changes nothing. `life` false (gaps 274 fix-up
   * r1): the hull rose since the capture, and the way, watchdog and mission were a life it no longer lives (the old
   * host's revive reset them: resume()); the streams are the brain's, which the old host's kept through the revive, and
   * are taken alone (takeStreams). A bot down when the keyframe was sealed carries its streams alone (fix-up r2).
   */
  function takeDrive(drive: BotDrive, sinceS = 0, life = true): void {
    if (!drive || typeof drive !== 'object') return;
    const since = Number.isFinite(sinceS) && sinceS > 0 ? sinceS : 0;
    const finiteAll = (values: readonly unknown[] | null | undefined, count: number): boolean =>
      Array.isArray(values) && values.length >= count && values.slice(0, count).every((value) => typeof value === 'number' && Number.isFinite(value));
    // the streams first: whatever the brain draws next, its route plans included, is what the old host's would draw
    takeStreams(drive.streams);
    if (life === false) return;
    const nav = drive.nav;
    if (finiteAll(nav, 2) && typeof nav[3] === 'number' && Number.isFinite(nav[3])) {
      navGoalX = nav[0]; navGoalZ = nav[1];
      navBestD = typeof nav[2] === 'number' && Number.isFinite(nav[2]) ? nav[2] : Infinity;
      navNoProgressT = Math.max(0, nav[3]) + since;
    }
    const way = Array.isArray(drive.way) ? drive.way : [];
    const owner = drive.owner;
    // the mission's destination and the age of its route, whatever list the brain drives (276: a bot searching between
    // pushes still holds its last mission's, and its next push to the same place keeps the route until the old host's
    // re-plan would fall)
    const mission = drive.mission;
    const takeMission = (): void => {
      if (!finiteAll(mission, 3)) return;
      missionRouteX = mission![0]; missionRouteZ = mission![1]; missionRouteAtS = nowS - Math.max(0, mission![2]) - since;
      missionRouteHasEnd = drive.end === true;
    };
    // a brain that held no list holds none here either (276: the new brain kept its construction's opening route, and in a
    // match with no mission to send them on every bot drove it again)
    if (owner === 'none' && !way.length) { claimWaypoints('none', false); takeMission(); return; }
    if (!ROUTE_OWNERS.includes(owner) || owner === 'none' || !way.length || !way.every((point) => finiteAll(point, 2))
      || !finiteAll(drive.from, 4)) return;
    // the brain's own list, kept should the hull lie off the old host's
    const kept = { owner: routeOwner, loop: loopWaypoints, planned: waypointsPlanned, at: wpIndex, points: waypoints.map((point) => ({ x: point.x, z: point.z })) };
    claimWaypoints(owner, drive.loop === true);
    for (const [x, z] of way) waypoints.push({ x, z });
    wpIndex = Math.max(0, Math.min(waypoints.length, Math.floor(Number(drive.at) || 0)));
    waypointsPlanned = drive.planned === true && !loopWaypoints;
    // where the hull stood at the capture is where its way starts (hullOnItsWay reads it as a park's start)
    [parkHullX, parkHullY, parkHullZ, parkHullYaw] = drive.from;
    if (hullOnItsWay()) {
      // the mission's route (this list, for a destination): a push to its destination keeps it until the old host's
      // re-plan would fall
      takeMission();
      return;
    }
    claimWaypoints(kept.owner, kept.loop);
    for (const point of kept.points) waypoints.push(point);
    wpIndex = kept.at;
    waypointsPlanned = kept.planned;
  }
  // ---- the brain a migration carries (BotBrain; 275) --------------------------------------------------------------
  // Four lists, each read and written in one order: brainNumbers and setBrainNumbers name the same fields, as do the
  // flags' pair (ai.brainRecord.selftest's census holds them to it and pins their text to BRAIN_LAYOUT).
  function brainNumbers(): number[] {
    return [
      terrainCheckAtS, terrainAvoidUntilS, terrainEscapeYaw, gunLaneNextCheckS, gunLaneBlockedT, gunLaneChecks,
      gunLaneMoves, acquiredAtS, lastSeenAtS, lastSeen.x, lastSeen.z, losBlockedT, vantageVetoIdx, lastEngagedS,
      moveTarget.x, moveTarget.z, vantage.x, vantage.z, vantageVeto[0].x, vantageVeto[0].z, vantageVeto[0].untilS,
      vantageVeto[1].x, vantageVeto[1].z, vantageVeto[1].untilS, vantageVeto[2].x, vantageVeto[2].z,
      vantageVeto[2].untilS, vantageVeto[3].x, vantageVeto[3].z, vantageVeto[3].untilS, coverPoint.x, coverPoint.z,
      flankIndex, flankUntilS, flankPoints[0].x, flankPoints[0].z, flankPoints[1].x, flankPoints[1].z,
      flankPoints[2].x, flankPoints[2].z, nonPenCount, shotsFromSpot, spotPos.x, spotPos.z, scootPoint.x,
      scootPoint.z, scootUntilS, scootLine, relocations, prevReloadT, fallbackPoint.x, fallbackPoint.z,
      fallbackUntilS, fallbackCdS, lastHp, burstDamage, burstDamageUntilS, reactPoint.x, reactPoint.z, reactUntilS,
      reactCdUntilS, reactSide, threatBearing, reactions, kitePoint.x, kitePoint.z, kiteUntilS, orbitSide,
      orbitFlipS, guardT, guardLastS, guardReleaseUntilS, probeMissT, penDeniedT, targetStillS, targetLastShotS,
      prevTargetReloadT, lastPenAtS, pressPoint.x, pressPoint.z, passivePressRepickS, passivePressArcT,
      pressVetoes[0].x, pressVetoes[0].z, pressVetoes[0].untilS, pressVetoes[1].x, pressVetoes[1].z,
      pressVetoes[1].untilS, pressVetoes[2].x, pressVetoes[2].z, pressVetoes[2].untilS, pressVetoes[3].x,
      pressVetoes[3].z, pressVetoes[3].untilS, missStreak, missSpot.x, missSpot.z, missLastShotS, pressPickS,
      pressReachByS, flankLaneCheckS, searchDisplacedAtS, searchFailures, searchGoal.x, searchGoal.z,
      searchLegStartS, searchLegBudgetS, searchLegStartDistM, searchStrikesAtStart, searchSweepIndex,
      searchNextCheckS, strikeEvents, heBurstBest, heBurstHFrac, heBurstLatFrac, hitChance, rackSpentT,
      rackSpentUntilS, cannotFightT, objectiveShiftPoint.x, objectiveShiftPoint.z, zoneHold.x, zoneHold.z,
      zoneHoldForX, zoneHoldForZ, missionReleaseUntilS, elevationLockT, levelGoal.x, levelGoal.z, levelGoal.y,
      levelRouteUntilS, levelRouteStrikes, unbearableUntilS, ramCommitUntilS, ramBackoffUntilS, ramCapMps,
      ramLineCheckS, ramContactUntilS, ramPoint.x, ramPoint.z, laneFallbackUntilS, settleUntilS, settleStreak,
      settleCdUntilS, friendlyBlockT, friendlyLaneRetryS, underFireUntilS, aimHFrac, aimLatFrac, chosenSlot,
      cachedPenRatio, errYawRad, errPitchRad, targetTrackLagS, targetLeadScale, blindYawRad, blindPitchRad,
      playerYawRad, playerPitchRad, losTimer, probeTimer, coverTimer, errTimer, obstacleTimer, allyYieldT,
      allyDeadlockT, allyEscapeUntilS, allyEscapeSteer, trafficDetourUntilS, trafficDetourStage, trafficNear.x,
      trafficNear.z, trafficFar.x, trafficFar.z, allyHoldT, allyHoldLastS, allyHoldAnchor.x, allyHoldAnchor.z,
      lowSpeedT, slopeBlockT, unstickUntilS, unstickSteer, progX, progZ, progressRate, stuckStrikes, freeMoveT,
      detourUntilS, detourSide, gunLimitT, nudgeUntilS, arcLimitedT, legKind, leg.x, leg.z, leg.yaw, leg.atS,
      leg.dirX, leg.dirZ, blockedTravel.x, blockedTravel.z, blockedTravel.untilS, lastFiredAtS, pressUntilS,
      dispGateT, probeVisible[0], probeVisible[1], probeVisible[2], probeVisible[3], probeVisible[4],
      probeVisible[5], probeVisible[6], probeVisible[7], routeTimer, routeGoalX, routeGoalZ, routeCorner.x,
      routeCorner.z, driveGoalX, driveGoalZ, driveGoalAtS, routeCornerGivenUp.x, routeCornerGivenUp.z,
      routeCornerGivenUp.atS, routeCornerSettledUntilS, lastCorner.x, lastCorner.z, lastCorner.untilS,
      terrainRouteUntilS, wedgeReleaseUntilS, gunNudgeAtS, plannedLeg.ax, plannedLeg.az, plannedLeg.ex,
      plannedLeg.ez, plannedLeg.t, combatRouteIndex, combatRouteAtS, combatGoalX, combatGoalZ, combatGoal.x,
      combatGoal.z, chaseUntilS, chasePoint.x, chasePoint.z, openExposedAtS, aimLateralX, aimLateralZ, squadThinkAtS,
      squadFlankAtS, jockeyDir, jockeyStandS, jockeyStallS, jockeyAtS, jockeyAX, jockeyAZ, jockeyRange,
      colliderLostMps, colliderContactAtS, ramGap, ramCross, rushBackOffUntilS, rushBackOffTurn, lateRecoveryTurns,
      overriddenRecoveryTurns, abilityContext.hitBearing, abilityContext.hitAtS, targetHiddenSinceS,
    ];
  }

  function setBrainNumbers(values: number[]): void {
    [
      terrainCheckAtS, terrainAvoidUntilS, terrainEscapeYaw, gunLaneNextCheckS, gunLaneBlockedT, gunLaneChecks,
      gunLaneMoves, acquiredAtS, lastSeenAtS, lastSeen.x, lastSeen.z, losBlockedT, vantageVetoIdx, lastEngagedS,
      moveTarget.x, moveTarget.z, vantage.x, vantage.z, vantageVeto[0].x, vantageVeto[0].z, vantageVeto[0].untilS,
      vantageVeto[1].x, vantageVeto[1].z, vantageVeto[1].untilS, vantageVeto[2].x, vantageVeto[2].z,
      vantageVeto[2].untilS, vantageVeto[3].x, vantageVeto[3].z, vantageVeto[3].untilS, coverPoint.x, coverPoint.z,
      flankIndex, flankUntilS, flankPoints[0].x, flankPoints[0].z, flankPoints[1].x, flankPoints[1].z,
      flankPoints[2].x, flankPoints[2].z, nonPenCount, shotsFromSpot, spotPos.x, spotPos.z, scootPoint.x,
      scootPoint.z, scootUntilS, scootLine, relocations, prevReloadT, fallbackPoint.x, fallbackPoint.z,
      fallbackUntilS, fallbackCdS, lastHp, burstDamage, burstDamageUntilS, reactPoint.x, reactPoint.z, reactUntilS,
      reactCdUntilS, reactSide, threatBearing, reactions, kitePoint.x, kitePoint.z, kiteUntilS, orbitSide,
      orbitFlipS, guardT, guardLastS, guardReleaseUntilS, probeMissT, penDeniedT, targetStillS, targetLastShotS,
      prevTargetReloadT, lastPenAtS, pressPoint.x, pressPoint.z, passivePressRepickS, passivePressArcT,
      pressVetoes[0].x, pressVetoes[0].z, pressVetoes[0].untilS, pressVetoes[1].x, pressVetoes[1].z,
      pressVetoes[1].untilS, pressVetoes[2].x, pressVetoes[2].z, pressVetoes[2].untilS, pressVetoes[3].x,
      pressVetoes[3].z, pressVetoes[3].untilS, missStreak, missSpot.x, missSpot.z, missLastShotS, pressPickS,
      pressReachByS, flankLaneCheckS, searchDisplacedAtS, searchFailures, searchGoal.x, searchGoal.z,
      searchLegStartS, searchLegBudgetS, searchLegStartDistM, searchStrikesAtStart, searchSweepIndex,
      searchNextCheckS, strikeEvents, heBurstBest, heBurstHFrac, heBurstLatFrac, hitChance, rackSpentT,
      rackSpentUntilS, cannotFightT, objectiveShiftPoint.x, objectiveShiftPoint.z, zoneHold.x, zoneHold.z,
      zoneHoldForX, zoneHoldForZ, missionReleaseUntilS, elevationLockT, levelGoal.x, levelGoal.z, levelGoal.y,
      levelRouteUntilS, levelRouteStrikes, unbearableUntilS, ramCommitUntilS, ramBackoffUntilS, ramCapMps,
      ramLineCheckS, ramContactUntilS, ramPoint.x, ramPoint.z, laneFallbackUntilS, settleUntilS, settleStreak,
      settleCdUntilS, friendlyBlockT, friendlyLaneRetryS, underFireUntilS, aimHFrac, aimLatFrac, chosenSlot,
      cachedPenRatio, errYawRad, errPitchRad, targetTrackLagS, targetLeadScale, blindYawRad, blindPitchRad,
      playerYawRad, playerPitchRad, losTimer, probeTimer, coverTimer, errTimer, obstacleTimer, allyYieldT,
      allyDeadlockT, allyEscapeUntilS, allyEscapeSteer, trafficDetourUntilS, trafficDetourStage, trafficNear.x,
      trafficNear.z, trafficFar.x, trafficFar.z, allyHoldT, allyHoldLastS, allyHoldAnchor.x, allyHoldAnchor.z,
      lowSpeedT, slopeBlockT, unstickUntilS, unstickSteer, progX, progZ, progressRate, stuckStrikes, freeMoveT,
      detourUntilS, detourSide, gunLimitT, nudgeUntilS, arcLimitedT, legKind, leg.x, leg.z, leg.yaw, leg.atS,
      leg.dirX, leg.dirZ, blockedTravel.x, blockedTravel.z, blockedTravel.untilS, lastFiredAtS, pressUntilS,
      dispGateT, probeVisible[0], probeVisible[1], probeVisible[2], probeVisible[3], probeVisible[4],
      probeVisible[5], probeVisible[6], probeVisible[7], routeTimer, routeGoalX, routeGoalZ, routeCorner.x,
      routeCorner.z, driveGoalX, driveGoalZ, driveGoalAtS, routeCornerGivenUp.x, routeCornerGivenUp.z,
      routeCornerGivenUp.atS, routeCornerSettledUntilS, lastCorner.x, lastCorner.z, lastCorner.untilS,
      terrainRouteUntilS, wedgeReleaseUntilS, gunNudgeAtS, plannedLeg.ax, plannedLeg.az, plannedLeg.ex,
      plannedLeg.ez, plannedLeg.t, combatRouteIndex, combatRouteAtS, combatGoalX, combatGoalZ, combatGoal.x,
      combatGoal.z, chaseUntilS, chasePoint.x, chasePoint.z, openExposedAtS, aimLateralX, aimLateralZ, squadThinkAtS,
      squadFlankAtS, jockeyDir, jockeyStandS, jockeyStallS, jockeyAtS, jockeyAX, jockeyAZ, jockeyRange,
      colliderLostMps, colliderContactAtS, ramGap, ramCross, rushBackOffUntilS, rushBackOffTurn, lateRecoveryTurns,
      overriddenRecoveryTurns, abilityContext.hitBearing, abilityContext.hitAtS, targetHiddenSinceS,
    ] = values;
  }

  function brainFlags(): boolean[] {
    return [
      terrainBlocked, losClear, gunLaneClear, autoPatrolBuilt, hasMoveTarget, hasVantage, hasCoverPoint,
      coverRollPassed, coverRolled, lineScootUp, fallbackReverse, probeMiss, passivePressing, flankLaneClear,
      searching, heWorth, conserving, emptyRack, objectiveShifting, levelRouting, ramming, lastRun, ramLineClear,
      directlyUnderFire, penGateOk, allyYielding, allyEmergencyActive, arcScoot, leg.driven, routeActive,
      driveIntent, openExposed, jockeyAnchored, missionOffObjective,
    ];
  }
  function setBrainFlags(values: boolean[]): void {
    [
      terrainBlocked, losClear, gunLaneClear, autoPatrolBuilt, hasMoveTarget, hasVantage, hasCoverPoint,
      coverRollPassed, coverRolled, lineScootUp, fallbackReverse, probeMiss, passivePressing, flankLaneClear,
      searching, heWorth, conserving, emptyRack, objectiveShifting, levelRouting, ramming, lastRun, ramLineClear,
      directlyUnderFire, penGateOk, allyYielding, allyEmergencyActive, arcScoot, leg.driven, routeActive,
      driveIntent, openExposed, jockeyAnchored, missionOffObjective,
    ] = values;
  }
  function brainNames(): (string | null)[] {
    return [mode, gunLaneTargetId, scootKind, reaction, targetActivityId, missStreakTargetId, searchKind, rackDwellId, rackSpentId, levelRouteTargetId, unbearableId, ramContactId, trafficDetourAllyId];
  }

  /** Whether `value` may stand at brainNames' `index` (its mode, scoot kind and reaction are their unions'; the search
   *  kind a string; the rest an id or none). */
  function brainNameFits(index: number, value: unknown): boolean {
    if (index === 0) return AI_MODES.includes(value as string);
    if (index === 2) return SCOOT_KINDS.includes(value as string);
    if (index === 3) return value === null || REACTIONS.includes(value as string);
    if (index === 6) return typeof value === 'string';
    return value === null || typeof value === 'string';
  }
  /** brainNames' fields, each from its index (brainNameFits has held each to its type). */
  function setBrainNames(values: readonly (string | null)[]): void {
    mode = values[0] as AiMode;
    gunLaneTargetId = values[1] as string | null;
    scootKind = values[2] as typeof scootKind;
    reaction = values[3] as Reaction | null;
    targetActivityId = values[4] as string | null;
    missStreakTargetId = values[5] as string | null;
    searchKind = values[6] as string;
    rackDwellId = values[7] as string | null;
    rackSpentId = values[8] as string | null;
    levelRouteTargetId = values[9] as string | null;
    unbearableId = values[10] as string | null;
    ramContactId = values[11] as string | null;
    trafficDetourAllyId = values[12] as string | null;
  }
  const brainHulls = (): (AiEntity | null)[] => [target, suspect, underFire, ramHull];
  /** The brain's construction (BotBrain's sparse base): both hosts build it alike from the same seed (set at the end). */
  let brainBuilt: { n: number[]; f: boolean[]; s: (string | null)[]; a: number[] } | null = null;
  function captureBrain(): BotBrain | null {
    const built = brainBuilt;
    if (!built) return null;
    const brain: BotBrain = { v: BRAIN_LAYOUT };
    const numbers = brainNumbers(), n: (number | string)[] = [];
    for (let i = 0; i < numbers.length; i++) if (!Object.is(numbers[i], built.n[i])) n.push(i, encodeNumber(numbers[i]));
    const flags = brainFlags(), f: number[] = [];
    for (let i = 0; i < flags.length; i++) if (flags[i] !== built.f[i]) f.push(i);
    const names = brainNames(), s: (number | string | null)[] = [];
    for (let i = 0; i < names.length; i++) if (names[i] !== built.s[i]) s.push(i, names[i]);
    const hulls = brainHulls(), h: (number | string)[] = [];
    for (let i = 0; i < hulls.length; i++) { const held = hulls[i]; if (held) h.push(i, held.id); }
    const clocks = abilities.clocks(), a: (number | string)[] = [];
    if (clocks.some((value, i) => !Object.is(value, built.a[i]))) for (const value of clocks) a.push(encodeNumber(value));
    if (n.length) brain.n = n;
    if (f.length) brain.f = f;
    if (s.length) brain.s = s;
    if (h.length) brain.h = h;
    if (combatRoute.length) brain.r = combatRoute.flatMap(([x, z]) => [x, z]);
    if (lastFriendlyRisk) brain.k = [lastFriendlyRisk.allyId, lastFriendlyRisk.kind, lastFriendlyRisk.clearanceM];
    if (a.length) brain.a = a;
    return n.length || f.length || s.length || h.length || brain.r || brain.k || a.length ? brain : null;
  }
  function takeBrain(brain: BotBrain, sinceS: number, hullOf: (id: string) => AiEntity | null | undefined): void {
    const built = brainBuilt;
    if (!built || !brain || typeof brain !== 'object' || brain.v !== BRAIN_LAYOUT) return;
    // decode everything first: a record that is not one changes nothing
    const numbers = built.n.slice(), flags = built.f.slice(), names = built.s.slice();
    const pairs = (list: unknown, count: number, read: (value: unknown, index: number) => boolean): boolean => {
      if (list === undefined) return true;
      if (!Array.isArray(list) || list.length % 2) return false;
      for (let i = 0; i < list.length; i += 2) {
        const index = list[i];
        if (!Number.isInteger(index) || index < 0 || index >= count || !read(list[i + 1], index)) return false;
      }
      return true;
    };
    const hulls: (AiEntity | null)[] = [null, null, null, null];
    const clocks = Array.isArray(brain.a) ? brain.a.map(decodeNumber) : built.a.slice();
    const route = Array.isArray(brain.r) ? brain.r : [];
    const risk = brain.k;
    if (!pairs(brain.n, numbers.length, (value, index) => { const v = decodeNumber(value); if (v === null) return false; numbers[index] = v; return true; })
      || !(brain.f === undefined || (Array.isArray(brain.f) && brain.f.every((index) => Number.isInteger(index) && index >= 0 && index < flags.length)))
      || !pairs(brain.s, names.length, (value, index) => { if (!brainNameFits(index, value)) return false; names[index] = value as string | null; return true; })
      || !pairs(brain.h, hulls.length, (value, index) => { if (typeof value !== 'string') return false; hulls[index] = hullOf(value) ?? null; return true; })
      || clocks.length !== 5 || clocks.some((value) => value === null)
      || route.length % 2 || !route.every((value) => typeof value === 'number' && Number.isFinite(value))
      || !(risk === undefined || (Array.isArray(risk) && typeof risk[0] === 'string' && (risk[1] === 'corridor' || risk[1] === 'blast')
        && typeof risk[2] === 'number' && Number.isFinite(risk[2])))) return;
    for (const index of brain.f ?? []) flags[index] = !flags[index];
    // what the brain measured from its own hull, as resume() read it from the restored row, when the row is newer than the
    // capture: where it stood, its hp and its gun's reload (the old host's are the capture's moment's). Its target's reload
    // stays the record's (round 1 review): resume() read none (a new brain holds no target), and from the record a shot
    // the target fired after the capture still reads as one, where 0 read every reloading target as just fired
    const since = Number.isFinite(sinceS) && sinceS > 0;
    const measured = since ? [progX, progZ, lastHp, prevReloadT] : null;
    setBrainNumbers(numbers);
    setBrainFlags(flags);
    setBrainNames(names);
    [target, suspect, underFire, ramHull] = hulls;
    combatRoute = Array.from({ length: route.length / 2 }, (_, i): readonly [number, number] => [route[2 * i]!, route[2 * i + 1]!]);
    lastFriendlyRisk = risk ? { allyId: risk[0], kind: risk[1] as FriendlyFireRisk['kind'], clearanceM: risk[2] } : null;
    abilities.setClocks(clocks as number[]);
    if (measured) [progX, progZ, lastHp, prevReloadT] = measured;
  }
  /** The park's stretch is no time of the bot's own record: the clocks timed since its own events move on by it. */
  function shiftRecordClocks(parkS: number): void {
    lastFiredAtS += parkS;       // the stalemate push, the search gate and the settle's starved test
    lastPenAtS += parkS;         // the passive press (PASSIVE_PRESS_NO_PEN_S of its own shells)
    missLastShotS += parkS;      // the miss streak's settle (missedOut)
  }
  /**
   * The bot's own route legs at the hand-back (review round 2, U18; round 3, A2). A search leg's list and a level route
   * were planned from where the hull stood, and their clocks (the search leg's budget and a displaced leg's wait, the
   * level route's deadline) time the bot's driving on them. The taken hull is not frozen: the watcher's zeroed input
   * (takeWatchSeat) leaves it coasting on from speed, 6.5 m in half a second at 14 m/s, so the spot it was taken on is no
   * test of where its leg went. Through a park that left the hull on its way (hullOnItsWay: the route from where it stood
   * through the waypoints still ahead, where the hull can drive onto it) the legs hold, the cursor past the waypoints it
   * went by, and those clocks move on by the park. After any other park, and after a revive (no park: the hull is a new one
   * at its spawn), they end with no verdict. A park leaves the hull off its way when the watcher drove it more than
   * RESUME_ON_WAY_M off the route ahead, or where it cannot drive back onto it (hullReaches): onto another level beside it,
   * off a crest or a ramp onto the floor below by a step steeper than the hull's slope law, or beside or under a bridge
   * deck the route runs along (its side is a parapet, whatever the step), and also when the coast alone
   * carried it off: more than RESUME_ON_WAY_M past the leg's last waypoint (the end of the way; a coast short of that is
   * the leg used up, as routeUsedUp reads it), or across a leg planned just before the Take while the hull still headed
   * elsewhere (round 3's completeness review: 3 of 31 Takes of a 2 s coast on a sweep). Either way the level route's list
   * is released and the elevation lock re-arms from the hull as it stands (ELEVATION_LOCK_S later), so no target is given
   * up as unbearable on a deadline spent while the watcher drove or the hull lay dead, or on strikes against a level the
   * route is not on; the search leg's own list is released, which displaces the leg (claimWaypoints), and its next leg is
   * planned from here at the first tick back, counting no failed leg; a leg already displaced waits for the route in place
   * from the hand-back.
   * The elevation lock's dwell (0 while a level route runs) counts the bot's own ticks, wherever it drives itself, while
   * its target stays on a level the gun cannot reach (updateElevationLock). The park's stretch is no tick of the bot's: the
   * bot saw neither the ground the watcher drove nor the target from it. So the dwell holds through a park that left the
   * hull where it was taken (hullStoodPut: within RESUME_ON_WAY_M of that spot, able to drive back to it, and on a floor
   * it drives to and from that spot's: hullOnParkLevel), and a Take and Leave in place, on the ground or on a record's
   * top, loses nothing; after a park that moved the hull further, or onto another level (up or down a face; onto, off or
   * from one record's top to another's across a side the hull cannot drive up: a vertical side past its step, a drawn top
   * past its slope law), and after a revive, it starts again from the hull as it stands (round 4, E8; round 5, U5).
   */
  function resumeOwnLegs(parked: boolean, parkS: number): void {
    if (!parked || !hullStoodPut()) elevationLockT = 0;
    if (!levelRouting && !searching) return;
    if (parked && hullOnItsWay()) {
      if (searching) {
        searchLegStartS += parkS;
        if (searchDisplacedAtS >= 0) searchDisplacedAtS += parkS;
      }
      if (levelRouting) levelRouteUntilS += parkS;
      return;
    }
    if (levelRouting) endLevelRoute();
    if (searching) {
      if (searchDisplacedAtS < 0) claimWaypoints('none', loopWaypoints);
      searchDisplacedAtS = nowS;
      searchNextCheckS = nowS;
    }
  }
  /**
   * The hull lies on its way at the hand-back (round 3, A2; round 4, F5 and E8): within RESUME_ON_WAY_M on the ground plan
   * of the route the park left it on, from where it stood (park()) through the waypoints still ahead of the cursor, where
   * it can drive onto that route (wayOffset); with no waypoint ahead (an emptied list), where it stood (hullStoodPut). The
   * cursor goes to the earliest stretch the hull lies by, and on past that stretch's waypoint only where the hull has gone
   * by the waypoint (lies beyond the line square to the stretch through it) and lies by the stretch after it too, which it
   * then lies no farther from (that stretch starts at the waypoint). A waypoint the hull has not gone by is driven to,
   * however near a later stretch the hull lies: a route that doubles back over its own line is driven to its apex wherever
   * the hull was taken on the way up (the first stretch runs from where it was taken, off the route's line when the hull
   * was, so the way back can lie far nearer than it: fix-up r2), and one that doubles back past the hull is not skipped
   * ahead. A hull driven off it, onto another level beside it, or carried off it by its coast is not on it
   * (resumeOwnLegs). Allocation-free.
   */
  function hullOnItsWay(): boolean {
    if (wpIndex >= waypoints.length) return hullStoodPut();
    const x = entity.state.pos.x, z = entity.state.pos.z;
    let fromX = parkHullX, fromZ = parkHullZ;
    let on = -1, wentBy = false;
    for (let i = wpIndex; i < waypoints.length; i++) {
      const to = waypoints[i];
      if (on >= 0 && !wentBy) break;
      if (wayOffset(x, z, fromX, fromZ, to.x, to.z) <= RESUME_ON_WAY_M) {
        on = i;
        // the hull has gone by this stretch's waypoint: it lies beyond the line square to the stretch through it
        wentBy = (x - to.x) * (to.x - fromX) + (z - to.z) * (to.z - fromZ) >= 0;
      } else if (on >= 0) break;
      fromX = to.x;
      fromZ = to.z;
    }
    if (on < 0) return false;
    wpIndex = on;
    return true;
  }
  /**
   * How far off one stretch of its way the hull lies at the hand-back: the ground-plan distance to the stretch from (ax,az)
   * to (bx,bz), or Infinity when it lies within RESUME_ON_WAY_M of it on the plan but cannot drive to the stretch's nearest
   * point (hullReaches; the ground there is the drivable surface the route was planned on: the terrain, or a bridge deck
   * over it). Allocation-free.
   */
  function wayOffset(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
    const distance = segmentNearestXZ(x, z, ax, az, bx, bz, wayScratch);
    if (distance > RESUME_ON_WAY_M) return distance;
    const ground = terrainSafety.surfaceY(wayScratch.x, wayScratch.z);
    return hullReaches(wayScratch.x, wayScratch.z, ground) ? distance : Infinity;
  }
  /**
   * The hull stands where the park took it (park()): within RESUME_ON_WAY_M of that spot, able to drive back to it over
   * the ground between (hullReaches), and on a floor it drives to and from that spot's (hullOnParkLevel).
   */
  function hullStoodPut(): boolean {
    const position = entity.state.pos;
    return detMath.hypot(position.x - parkHullX, position.z - parkHullZ) <= RESUME_ON_WAY_M
      && hullReaches(parkHullX, parkHullZ, parkHullY) && hullOnParkLevel();
  }
  /**
   * The hull stands on a floor it can drive to and from the one it was taken on, records included (round 5, U5; fix-up
   * r1, the round's two reviews). hullReaches reads each end on the ground the field carries, so it alone reads a park
   * onto, off or between records (a rock's tiers, rubble, a wreck, a roof) as the ground between. Each end's floor is
   * what the movement stands the hull on there (recordFloorAt with no slope: the highest of the ground and the records'
   * tops within the hull's step over it, the structure support's floor rule). Two ends on their ground are one level: the
   * ground between is hullReaches' (a hull riding over the ground with no record under it, in the air or on its
   * suspension, is on that ground). Otherwise the hull reaches each end from the other along the line between, record by
   * record (recordWalkReaches), as the movement carries it: it steps onto a top at most HULL_STEP_UP_M over the floor it
   * stands on (a flat top's vertical side is a wall past that for every hull on every ground: the support mounts nothing
   * higher; a 1 m box, a rock's 0.7 m first tier), drives up a drawn top (a stone's surface, a roof's deck) as terrain, by
   * its slope law on the ground there, and drives off any top. So a park off a 1 m box onto the ground beside it, onto a
   * 2.2 m rock, or from one rock's top onto another's restarts the dwell; one up a drawn top the hull drives back down,
   * onto a step it mounts, or in place on a record keeps it. Allocation-free.
   */
  function hullOnParkLevel(): boolean {
    const position = entity.state.pos;
    const rect = tankContactRect(spec);
    const reach = detMath.hypot(rect.halfLength + Math.abs(rect.centerZ), rect.halfWidth);
    const solids = parkLevelSolids(Math.min(position.x, parkHullX) - reach, Math.min(position.z, parkHullZ) - reach,
      Math.max(position.x, parkHullX) + reach, Math.max(position.z, parkHullZ) + reach);
    endFloor(solids, rect, position.x, position.z, position.y, entity.state.yaw, floorHere);
    endFloor(solids, rect, parkHullX, parkHullZ, parkHullY, parkHullYaw, floorThere);
    const onGround = floorHere.y <= floorHere.ground + RESUME_LEVEL_EPS_M;
    if (onGround && floorThere.y <= floorThere.ground + RESUME_LEVEL_EPS_M) return true;
    return recordWalkReaches(solids, floorHere, floorThere) && recordWalkReaches(solids, floorThere, floorHere);
  }
  /**
   * The floor a hull with its root at (x, y, z), heading `yaw`, stands on, and the point it stands on it at, into `out`
   * (hullOnParkLevel). The ground is groundUnder's (the bed under a deck the field publishes), at the root's own height
   * where it stands below it. The floor is the movement's under its root (recordFloorAt with no slope); where the hull
   * rides over that by more than its step (a hull on a record's edge with its root past it, or in the air), the highest
   * record top within its step that the ends or sides of its contact rect stand over, at that point (with the ground
   * there); the ground at the root when there is none. Allocation-free.
   */
  function endFloor(
    solids: readonly AiObstacle[], rect: { centerZ: number; halfLength: number; halfWidth: number },
    x: number, z: number, y: number, yaw: number, out: { x: number; z: number; y: number; ground: number },
  ): void {
    const ground = Math.min(y, groundUnder(x, z, y));
    out.x = x; out.z = z; out.ground = ground;
    out.y = recordFloorAt(solids, x, z, y, ground, 0);
    if (y - out.y <= HULL_STEP_UP_M) return;
    const fx = detMath.sin(yaw), fz = detMath.cos(yaw);
    const cx = x + fx * rect.centerZ, cz = z + fz * rect.centerZ;
    for (let side = 0; side < 4; side++) {
      const along = side === 0 ? rect.halfLength : side === 1 ? -rect.halfLength : 0;
      const across = side === 2 ? rect.halfWidth : side === 3 ? -rect.halfWidth : 0;
      const px = cx + fx * along + fz * across, pz = cz + fz * along - fx * across;
      const top = recordFloorAt(solids, px, pz, y, -Infinity, 0);
      if (top > out.y) { out.x = px; out.z = pz; out.y = top; out.ground = Math.min(y, groundUnder(px, pz, y)); }
    }
  }
  /**
   * The ground a hull at height y drives on at (x, z) (endFloor's ends, at the root's own height where it stands below
   * it; recordWalkReaches' points): the drivable surface hullReaches reads (terrainSafety.surfaceY: the terrain, or a
   * bridge deck the field publishes over it), and more than a step below it, under a deck (no hull stands within a step
   * under one: its own height keeps its root lower), the field's own height there, the bed the movement stands it on.
   * Off every deck, surfaceY is the field's height and the two readings are one. Round 6 V3 (fix-up r3; the correctness
   * review r3): the deck's top read as the ground under it took a record's top there for an end's ground, and lifted the
   * walk over the records under it, so a park onto or off a record under a deck kept the dwell. Allocation-free.
   */
  function groundUnder(x: number, z: number, y: number): number {
    const surface = terrainSafety.surfaceY(x, z);
    return y < surface - HULL_STEP_UP_M ? hf.getHeightAt(x, z) : surface;
  }
  /**
   * The hull drives from one end's floor to the other's, records included (hullOnParkLevel; each end's point and floor:
   * endFloor): from a's floor, through the line to b's point read RESUME_STEP_M apart (as hullReaches reads it), it stands
   * on the highest floor the movement carries it onto at each point from the last (recordFloorAt), and arrives on b's
   * floor. A top it cannot get onto is passed by on the ground under it (the line beside a building or a boulder is not the
   * hull's only way round it), and a top it can get onto is taken. So the walk misses b's floor where that floor is a top it
   * cannot get onto from the ground about it, or from the records it drives over to it, and also where b stands under a
   * top the walk climbs onto along the line (the ground under an overpass deck it reaches up its ramp): a false restart of
   * the dwell (the lock decides up to ELEVATION_LOCK_S later, never earlier). Two ends on their ground are decided before
   * the walk (hullOnParkLevel); an end on a record's top beside such a top is decided by the walk, as its points fall.
   * Each point's ground is groundUnder's from the floor the walk stands on (under a deck the field publishes, the bed, not
   * the deck's top over it), and the last point's is b's own. Allocation-free.
   */
  function recordWalkReaches(
    solids: readonly AiObstacle[], a: { x: number; z: number; y: number },
    b: { x: number; z: number; y: number; ground: number },
  ): boolean {
    const dx = b.x - a.x, dz = b.z - a.z;
    const steps = Math.max(1, Math.ceil(detMath.hypot(dx, dz) / RESUME_STEP_M));
    let y = a.y;
    for (let step = 1; step <= steps; step++) {
      const x = a.x + dx * step / steps, z = a.z + dz * step / steps;
      y = recordFloorAt(solids, x, z, y, step === steps ? b.ground : groundUnder(x, z, y), RESUME_STEP_M);
    }
    return Math.abs(y - b.y) <= RESUME_LEVEL_EPS_M;
  }
  /**
   * The floor the movement carries a hull at height `y` onto at (x, z) (hullOnParkLevel): the highest of `ground` and each
   * standing record's top there that the hull gets onto from y. The records and tops are the structure support's own
   * (structureSupport.ts structureTopAt: no crushable cover, nothing felled, no flat part shorter than
   * HULL_STANDABLE_HEIGHT_M, a band under its building's roof at the roof), and so is the step: a top at most
   * HULL_STEP_UP_M over y, or below it. With `run` (the walk's spacing; 0 at a spot the hull stands on), a drawn top (a
   * stone's surface, a roof's deck), which the hull drives up as terrain, is also got onto by a rise over `run` this hull's
   * slope law holds on the ground there, with its damage (terrainTravelCostFactor, as hullReaches reads a step).
   * Allocation-free.
   */
  function recordFloorAt(
    solids: readonly AiObstacle[], x: number, z: number, y: number, ground: number, run: number,
  ): number {
    let best = ground;
    for (let i = 0; i < solids.length; i++) {
      const record = solids[i] as CollisionRecord;
      if (x < record.min[0] || x > record.max[0] || z < record.min[2] || z > record.max[2]) continue;
      if (record.crushed || record.dead || record.crushable) continue;
      if (record.max[1] - record.min[1] < HULL_STANDABLE_HEIGHT_M && !collisionRecordHasDrawnTop(record)) continue;
      const shape = record.shape2;
      if (shape && shape.kind === 'compound') {
        const parts = shape.parts;
        for (let p = 0; p < parts.length; p++) {
          const part = parts[p];
          if (!part) continue;
          const drawn = part.kind === 'convex' && !!part.tp;
          let top = collisionPartTopAt(record, part, x, z);
          if (!drawn) {
            const roof = bandRoofTopAt(record, part, x, z);
            if (roof > -Infinity && roof < top) top = roof;
          }
          if (top <= best || !floorReached(top, y, run, drawn, x, z)) continue;
          if (pointInsideCollisionRecord(record, part, x, z)) best = top;
        }
      } else {
        const drawn = !!shape && shape.kind === 'convex' && !!shape.tp;
        const top = drawn ? collisionPartTopAt(record, shape, x, z) : record.max[1];
        if (top <= best || !floorReached(top, y, run, drawn, x, z)) continue;
        if (pointInsideCollisionRecord(record, shape ?? null, x, z)) best = top;
      }
    }
    return best;
  }
  /** A top at `top` is got onto from height y (recordFloorAt): within the step, or up a drawn top by the slope law. */
  function floorReached(top: number, y: number, run: number, drawn: boolean, x: number, z: number): boolean {
    if (top <= y + HULL_STEP_UP_M) return true;
    if (!drawn || run <= 0) return false;
    const debuff = entity.state._debuff;
    return Number.isFinite(terrainTravelCostFactor(spec, driveGroundTypeAt(hf, x, z), (top - y) / run,
      debuff?.powerMult ?? 1, debuff?.accelMult ?? 1));
  }
  /** The solids within the box (hullOnParkLevel): the obstacle query's, into a reused list, else the last obstacle list. */
  function parkLevelSolids(minX: number, minZ: number, maxX: number, maxZ: number): AiObstacle[] {
    if (deps.queryObstacles) return deps.queryObstacles(minX, minZ, maxX, maxZ, parkLevelScratch);
    parkLevelScratch.length = 0;
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (o.max[0] < minX || o.min[0] > maxX || o.max[2] < minZ || o.min[2] > maxZ) continue;
      parkLevelScratch.push(o);
    }
    return parkLevelScratch;
  }
  /**
   * The hull can drive from where it stands to (tx,tz), where the ground (or the hull taken there) stands at ty (round 4,
   * F5): the line between crosses no bridge deck's side (crossesDeckSide), and through the ground on it
   * (terrainSafety.surfaceY: the terrain, or a bridge deck over it) read at most RESUME_STEP_M apart, no step rises or
   * falls more steeply than this hull can climb or hold (terrainTravelCostFactor, with its damage, as terrainLineCost reads
   * a line; CLIFF_GRADE is a wall for every hull). Each step's rise is read over RESUME_STEP_M, as the movement's cliff
   * probe reads one. Each end is read at its own height where it stands below that ground (a hull under a deck), and on
   * that ground where it rides above it (on a record's top: a rock's tier, rubble, a wreck, a roof), as the follower's
   * edge safety (corridorSafe) and the planner read it: the hull drives off a record as off flat ground (fix-up r2); the
   * stood-put test reads the records this sets aside on its own (hullOnParkLevel). A hull at the foot of a face, on the
   * floor beside a crest, on the bank beside a deck or under one cannot. Allocation-free.
   */
  function hullReaches(tx: number, tz: number, ty: number): boolean {
    const position = entity.state.pos;
    if (crossesDeckSide(position.x, position.z, tx, tz)) return false;
    const dx = tx - position.x, dz = tz - position.z;
    const steps = Math.max(1, Math.ceil(detMath.hypot(dx, dz) / RESUME_STEP_M));
    const debuff = entity.state._debuff;
    const powerMult = debuff?.powerMult ?? 1;
    const accelMult = debuff?.accelMult ?? 1;
    let previousY = Math.min(position.y, terrainSafety.surfaceY(position.x, position.z));
    for (let step = 1; step <= steps; step++) {
      const x = position.x + dx * step / steps, z = position.z + dz * step / steps;
      const y = step === steps ? Math.min(ty, terrainSafety.surfaceY(tx, tz)) : terrainSafety.surfaceY(x, z);
      const grade = (y - previousY) / RESUME_STEP_M;
      const cost = terrainTravelCostFactor(spec, driveGroundTypeAt(hf, x, z), grade, powerMult, accelMult);
      if (!Number.isFinite(cost)) return false;
      previousY = y;
    }
    return true;
  }
  /**
   * The line from (ax,az) to (bx,bz) on the ground plan crosses a bridge deck's side between its ends (round 4, F5, fix-up
   * r2): a parapet, which no hull drives through whatever the step, and which the planner never routes through
   * (botRoutePlanner bridgeSideEdges: the same test). A deck is driven onto and off over its ends. Allocation-free.
   */
  function crossesDeckSide(ax: number, az: number, bx: number, bz: number): boolean {
    const decks = hf.bridgeDecks;
    if (!decks) return false;
    for (let i = 0; i < decks.length; i++) {
      const deck = decks[i];
      const along = (ax - deck.x) * deck.ux + (az - deck.z) * deck.uz;
      const side = (ax - deck.x) * deck.uz - (az - deck.z) * deck.ux;
      const da = (bx - ax) * deck.ux + (bz - az) * deck.uz;
      const ds = (bx - ax) * deck.uz - (bz - az) * deck.ux;
      if (Math.abs(ds) < 1e-6) continue;
      for (let sign = -1; sign <= 1; sign += 2) {
        const t = (sign * deck.halfWidth - side) / ds;
        if (t >= 0 && t <= 1 && Math.abs(along + t * da) < deck.halfLength - .01) return true;
      }
    }
    return false;
  }
  /**
   * The park could hide nothing from the bot's looks at its target (updateTargetActivity), so what it saw holds: the same
   * live target, a park no longer than TARGET_SHOT_JUMP_S (a round the looks count leaves a longer reload, which is still
   * running at the hand-back), the hull where a still one could have stood (TARGET_STILL_* over the park) and its reload
   * no further from ready than the park's countdown leaves it. A longer park could hold a round fired and reloaded
   * unseen, or a drive away and back: the view starts again.
   */
  function targetViewHeldThroughPark(parkS: number): boolean {
    if (!target || target.id !== parkTargetId || !enemyAlive(target) || parkS > TARGET_SHOT_JUMP_S) return false;
    const st = target.state;
    if (detMath.hypot(st.pos.x - parkTargetX, st.pos.z - parkTargetZ) > TARGET_STILL_MPS * parkS + 1e-3) return false;
    if (Math.abs(wrapAngle(st.yaw - parkTargetYaw)) > TARGET_STILL_YAW_RATE * parkS + 1e-3) return false;
    return (target.combat?.reload?.t ?? 0) <= Math.max(0, parkTargetReloadT - parkS) + 1e-3;
  }
  /**
   * The target's activity as at a first look (updateTargetActivity's new-target branch), keeping the target and this
   * bot's own penetration clock: still for no time, silent from now.
   */
  function lookAtTargetAgain(timeS: number): void {
    targetStillS = 0;
    targetLastShotS = timeS;
  }

  function update(dt: number, timeS: number, hullTimeS: number = timeS): void {
    hullNowS = Number.isFinite(hullTimeS) ? hullTimeS : timeS;
    // anything still queued lands first, in its declared order (the drivers flush it earlier: applyPendingBotNews;
    // this is the fallback for a caller that steps the controller alone, audit M7)
    drainPendingEvents();
    objectiveTick++;
    inUpdate = true;
    try { updateTick(dt, timeS); } finally { inUpdate = false; }
  }
  function updateTick(dt: number, timeS: number): void {
    if (spec !== entity.spec) { spec = entity.spec; heSlot = findHeShellSlot(spec); chosenSlot = 0; }
    nowS = timeS;
    const input = entity.input;
    const cb = entity.combat;
    const allyYieldingPrev = allyYielding;
    if (resetStepIntent(input)) { driveOwner = null; return; }
    updateSurvivalMemory(timeS);
    updatePerception(dt, timeS);
    updateStalematePolicy(timeS);
    const distToTarget = currentTargetDistance();

    stepStateMachine(dt, timeS);
    updateDeadLegs(timeS);

    updateDoctrine(cb, dt, timeS, distToTarget);

    // A stable friendly obstruction should produce a better firing angle,
    // not a blocked trigger forever. Movement begins on the tick after the
    // fire-discipline gate observes the corridor, keeping AI/fire ordering
    // deterministic and identical for both teams.
    updateFriendlyLaneRelocation(timeS);
    updateGunLaneRelocation(timeS);

    driveCurrentMode(input, timeS, distToTarget);
    tickAllyYieldingPrev = allyYieldingPrev;
    for (let i = 0; i < driveLayerOrder.length; i++) driveLayerOrder[i](input, dt, timeS);
  }

  // The layers after the drive owner (AI_DRIVE_LAYERS), in order; each may amend the owner's input.
  let tickAllyYieldingPrev = false; // the ally yield of the step before this one (the recoveries' grace)
  type DriveLayer = (input: AiInput, dt: number, timeS: number) => void;
  const driveLayers: Readonly<Record<AiDriveLayer, DriveLayer>> = {
    trafficDetour: (input, _dt, timeS) => driveTrafficDetour(input, timeS),
    jockey: (input, dt, timeS) => driveJockey(input, dt, timeS),
    // ---- stuck detection & recovery ----
    // Real displacement rate (EMA). The drivetrain `st.speed` lies when the
    // collision pushback cancels the motion against an obstacle, so the
    // stuck test uses BOTH: no wheel speed OR no ground actually covered.
    progress: (_input, dt) => updateProgressRate(dt),
    // movement.ts reports an engine/traction capability rejection explicitly. Waiting
    // for the generic two-second low-speed heuristic made bots repeatedly
    // grind into short cliffs that the coarse 25 m route grid cannot see.
    // A sustained slope block is definitive terrain feedback: reverse and
    // invalidate the leg promptly so the existing seeded detour/replan policy
    // can route around it. The short dwell filters one-tick ridge contacts.
    slopeRecovery: (_input, dt, timeS) => updateSlopeRecovery(dt, timeS),
    colliderRecovery: (_input, _dt, timeS) => updateColliderRecovery(timeS),
    lowSpeedRecovery: (input, dt, timeS) => updateLowSpeedRecovery(input, dt, timeS, tickAllyYieldingPrev),
    // r6 ORBIT WATCHDOG (see trackNavProgress): continuous displacement with
    // NO approach to the nav goal — a bot circling a spawn prop cluster keeps
    // progressRate at 1-2 m/s, so the stuck test above never fires (probe:
    // the flanker orbited its spawn for 115 s, obs=3, yaw churning end to
    // end, and the whole enemy team contributed 0 shells for 60 s). Six
    // seconds without closing on the goal is a strike through the SAME
    // unstick/detour/waypoint-skip machinery.
    orbitRecovery: (_input, dt, timeS) => updateOrbitRecovery(dt, timeS, tickAllyYieldingPrev),
    // Last movement authority: applies to ordinary routes, fallback reverse,
    // and generic unstick bursts alike.
    finish: (input, dt, timeS) => finishStep(input, dt, timeS),
    // the lay-first clamp, after aim and fire (round 8 Y2): a recovery's turn (AI_RECOVERY_TURNS) passes it whole
    layFirst: (input) => layGunFirst(input),
  };
  const driveLayerOrder: readonly DriveLayer[] = AI_DRIVE_LAYERS.map((layer) => driveLayers[layer]);

  /**
   * Replace the patrol route.
   * @param {Array<[number, number]>} points [x,z] pairs in world meters
   * @param {{loop?: boolean}} options route behavior; patrol routes loop by default
   */
  let missionRouteX = Infinity, missionRouteZ = Infinity, missionRouteAtS = -Infinity;
  let missionRouteHasEnd = false; // the last route set was a destination's plan (not an integration's own list)
  let missionOffObjective = false;                    // the hull stood off its objective at the last mission step
  function missionRouteNeedsRefresh(x: number, z: number): boolean {
    return detMath.hypot(x - missionRouteX, z - missionRouteZ) >= 12
      || (nowS - missionRouteAtS >= 6 && (waypoints.length === 0 || terrainBlocked || navNoProgressT > 4
        || (missionOffObjective && missionRouteEnded())));
  }

  /** The route in the waypoints is used up: none left, or the hull stands at the last one. */
  function routeUsedUp(): boolean {
    const last = waypoints[waypoints.length - 1];
    return !last || (wpIndex >= waypoints.length - 1
      && detMath.hypot(last.x - entity.state.pos.x, last.z - entity.state.pos.z) < ARRIVE_DIST_M * 2);
  }

  /**
   * The mission's own route is used up: its plan came back empty, or the hull stands at its last waypoint. A route
   * that has since taken the waypoints (a search leg) is not the mission's: it keeps them, as it always has.
   */
  function missionRouteEnded(): boolean {
    const last = waypoints[waypoints.length - 1];
    if (!last) return missionRouteAtS > -Infinity && !missionRouteHasEnd;
    return routeOwner === 'destination' && routeUsedUp();
  }

  function setWaypoints(
    points: readonly (readonly [number, number])[],
    { loop = true, planned = false }: { loop?: boolean; planned?: boolean } = {},
  ): void {
    // Live modes and Jev supply destinations, not terrain-safe paths. Resolve
    // those through the same navigation grid as opening/search routes. Keep an
    // unchanged route's cursor between frequent moving-objective refreshes.
    const destination = !loop && points.length === 1;
    if (destination) {
      const [x, z] = points[0];
      if (!missionRouteNeedsRefresh(x, z)) return;
      missionRouteX = x; missionRouteZ = z; missionRouteAtS = nowS;
      // the grid has no way the widest hull fits from here (a passage two wrecks narrow, a zone centre against a
      // wall): the destination itself stays the waypoint, for the local router to approach, never no route at all
      if (deps.planRoute) {
        const route = deps.planRoute(entity.state.pos, { x, z });
        if (route.length) { points = route; planned = true; }
      }
      missionRouteHasEnd = points.length > 0;
    } else {
      missionRouteX = missionRouteZ = Infinity;
      missionRouteHasEnd = false;
    }
    // (a user route supersedes the auto loop)
    claimWaypoints(destination ? 'destination' : points.length ? 'route' : 'none', !!loop);
    for (let i = 0; i < points.length; i++) {
      waypoints.push({ x: points[i][0], z: points[i][1] });
    }
    // the planner's route (a destination planned through the grid, or a planned route handed in) is followed leg by leg
    // (followPlannedLeg); a one-way route starts past an ingress the hull reaches straight (268, item 10)
    waypointsPlanned = planned && !loop;
    if (!loop) skipReachedIngress();
  }

  // ---- between-tick inputs (2026-11-02 audit M7) ---------------------------
  // The integrations report shell results, hits, gunshots and orders between two updates, each in its own order (the
  // solo step and the authority filter and loop differently; a commander's order lands on whichever tick its answer
  // arrives), and these start flanks and hit reactions, change the mode and draw from this bot's seeded stream. They
  // are queued, and applied together in one declared order: gunshots heard, then this bot's own shell results, then
  // hits on its team, then the commander's orders; within a kind by the shooter's id (a hit on this hull before a
  // teammate's report) or the struck hull's id, then by what the event says (pendingPayloadBefore: a shell result's
  // kind, a hit's damage and then its kind). Events still tied are the same event told twice, which apply alike in
  // either order. Orders alone keep their arrival order: they come from the team's one commander, in its own sequence,
  // and the later replaces the earlier (applyOrder). So a bot's decisions are a function of what reached it in a phase,
  // not of the order it was told. What each event does is unchanged (the apply* functions below); the validity checks
  // still run when the event arrives.
  // Where they are applied is the drivers' (applyPendingBotNews, at the end of their fire-and-shells phase and again
  // before the first controller updates), so the news lands where the callbacks always ran: at the last tick's clock,
  // with the spotting, the mode's objective and this bot's target and mode as the phase left them, and every teammate
  // that thinks first in the next step reads this bot's answer (refreshFocusCounts, the squad's flank election, the
  // commander's team document). Against callbacks applied one at a time, three things differ, all inside one phase:
  // the declared order; an event now sees what a later shell of the same phase did (a hull it destroyed: the
  // enemyAlive and acquireTarget reads run at the flush, after the phase's last shell); and it no longer sees what a
  // teammate's earlier news in the phase changed in that teammate before this bot's turn (the hulls' order decides).
  // update() applies anything still queued first (a caller that steps a controller alone).
  // notifyFriendlyBlocked stays immediate: it only raises a timer to a floor and counts, the same in any order, and
  // draws nothing.
  const PENDING_ENEMY_FIRED = 0, PENDING_SHELL_RESULT = 1, PENDING_UNDER_FIRE = 2, PENDING_ORDER = 3;
  interface PendingEvent {
    rank: number;
    seq: number;
    key: string;
    shooter: AiEntity | null;
    selfHit: boolean;
    damaging: boolean | undefined;
    kind: string | undefined;
    targetId: string | null;
    order: AiOrder | null;
  }
  const pendingEvents: PendingEvent[] = []; // a pool: records are reused, the array only grows to the busiest step's count
  let pendingCount = 0;
  let pendingSeq = 0;
  let draining = false;
  function pendingSlot(rank: number, key: string): PendingEvent {
    let event = pendingEvents[pendingCount];
    if (!event) {
      event = { rank: 0, seq: 0, key: '', shooter: null, selfHit: false, damaging: undefined, kind: undefined, targetId: null, order: null };
      pendingEvents.push(event);
    }
    pendingCount++;
    event.rank = rank;
    event.seq = pendingSeq++;
    event.key = key;
    event.shooter = null;
    event.selfHit = false;
    event.damaging = undefined;
    event.kind = undefined;
    event.targetId = null;
    event.order = null;
    return event;
  }
  /**
   * Declared order: kind; a hit on this hull before a teammate's report; the key (a hull id); what the event says
   * (pendingPayloadBefore); then arrival, which decides only between equal events and between the commander's orders.
   */
  function pendingBefore(a: PendingEvent, b: PendingEvent): boolean {
    if (a.rank !== b.rank) return a.rank < b.rank;
    if (a.selfHit !== b.selfHit) return a.selfHit;
    if (a.key !== b.key) return a.key < b.key;
    if (a.rank !== PENDING_ORDER) {
      if (pendingPayloadBefore(a, b)) return true;
      if (pendingPayloadBefore(b, a)) return false;
    }
    return a.seq < b.seq;
  }
  /**
   * One hull's events of one kind, by what they say (round 2, U17): a hit that did damage before one that did not, then
   * the result's kind (PENDING_KIND_ORDER, the penetrations first: a phase's non-penetrations count on from them), then
   * any other kind by name. A gunshot heard says nothing beyond its shooter (the key).
   */
  function pendingPayloadBefore(a: PendingEvent, b: PendingEvent): boolean {
    const damageA = a.damaging === true ? 0 : a.damaging === false ? 1 : 2;
    const damageB = b.damaging === true ? 0 : b.damaging === false ? 1 : 2;
    if (damageA !== damageB) return damageA < damageB;
    const kindA = pendingKindRank(a.kind), kindB = pendingKindRank(b.kind);
    if (kindA !== kindB) return kindA < kindB;
    return (a.kind ?? '') < (b.kind ?? '');
  }
  function pendingKindRank(kind: string | undefined): number {
    const index = kind === undefined ? -1 : PENDING_KIND_ORDER.indexOf(kind);
    return index < 0 ? PENDING_KIND_ORDER.length : index;
  }
  const reactionInfo: HitReactionInfo = {};
  function drainPendingEvents(): void {
    if (pendingCount === 0) return;
    // insertion sort in place (a handful of records a step; no allocation)
    for (let i = 1; i < pendingCount; i++) {
      const event = pendingEvents[i];
      let j = i - 1;
      while (j >= 0 && pendingBefore(event, pendingEvents[j])) { pendingEvents[j + 1] = pendingEvents[j]; j--; }
      pendingEvents[j + 1] = event;
    }
    draining = true;
    try {
      for (let i = 0; i < pendingCount; i++) {
        const event = pendingEvents[i];
        if (event.rank === PENDING_ENEMY_FIRED) applyEnemyFired(event.shooter!);
        else if (event.rank === PENDING_SHELL_RESULT) applyShellResult(event.targetId, event.kind);
        else if (event.rank === PENDING_UNDER_FIRE) {
          reactionInfo.selfHit = event.selfHit;
          reactionInfo.damaging = event.damaging;
          reactionInfo.kind = event.kind;
          applyUnderFire(event.shooter!, reactionInfo);
        } else applyOrder(event.order);
      }
    } finally {
      draining = false;
      clearPendingEvents();
    }
  }
  /** Drop the queue (the records keep no hull or order alive). */
  function clearPendingEvents(): void {
    for (let i = 0; i < pendingCount; i++) { pendingEvents[i].shooter = null; pendingEvents[i].order = null; }
    pendingCount = 0;
  }

  /**
   * Feedback for shells this tank fired (integration calls this per §3.6 lock).
   * Two consecutive non-penetrating results on the current target trigger a flank;
   * every result also resamples the aim error and forces a fresh weak-spot probe.
   * Queued until the drivers' flush (see the between-tick inputs above).
   * @param {object} hitEvent HitEvent (§2.6)
   */
  function notifyShellResult(
    hitEvent: Pick<HitEvent, 'targetId' | 'kind'> & Partial<Pick<HitEvent, 'shellName' | 'shellId'>>,
  ): void {
    // A roof-gun bounce says nothing about the cannon's penetration solution.
    // Do not re-roll main aim or trigger a flank for each automatic-gun bullet.
    if (!hitEvent) return;
    if (hitEvent.shellName && !spec.gun.shells.some(shell => shell.name === hitEvent.shellName)) return;
    // a round that left the gun before this controller had the hull back (the watcher's, landing after Leave) is not
    // this bot's (resume's firstShellId; round 2, U18)
    if (hitEvent.shellId !== undefined && hitEvent.shellId < ownShellsFromId) return;
    if (draining) { applyShellResult(hitEvent.targetId ?? null, hitEvent.kind); return; }
    const event = pendingSlot(PENDING_SHELL_RESULT, hitEvent.targetId ?? '');
    event.targetId = hitEvent.targetId ?? null;
    event.kind = hitEvent.kind;
  }

  function applyShellResult(targetId: string | null, kind: string | undefined): void {
    if (target && targetId === target.id) {
      missStreak = 0; // the round reached the target: the spot's lay holds (see PASSIVE_PRESS_MISSES)
      const k = kind;
      if (k === 'nonpen' || k === 'ricochet' || k === 'spaced_absorb' || k === 'era') {
        nonPenCount++;
        probeTimer = 0; // re-evaluate aim zone / shell slot immediately
        if (nonPenCount >= 2 && mode !== 'flank' && !passivePressing) startFlank(nowS);
      } else if (k === 'pen' || k === 'he_pen') {
        nonPenCount = 0;
        lastPenAtS = nowS; // round 60 pacing: the press arms only while this bot's shells stop penetrating
      }
    }
    resampleAimError();
  }

  /** Direct hits provoke retaliation; nearby team reports provide awareness.
   * Neither event overrides a closer fight merely because its shooter is human. Queued until the flush. */
  function notifyUnderFire(shooter: AiEntity, info: HitReactionInfo = {}): void {
    if (!shooter?.state || !shooter.combat || shooter.combat.destroyed || shooter.team === entity.team) return;
    if (draining) { applyUnderFire(shooter, info); return; }
    const event = pendingSlot(PENDING_UNDER_FIRE, shooter.id);
    event.shooter = shooter;
    event.selfHit = !!info.selfHit;
    event.damaging = info.damaging;
    event.kind = info.kind;
  }

  function applyUnderFire(shooter: AiEntity, info: HitReactionInfo): void {
    // A teammate's report must not overwrite the attacker hitting this hull.
    if (info.selfHit || nowS >= underFireUntilS || !directlyUnderFire) {
      underFire = shooter;
      underFireUntilS = nowS + UNDER_FIRE_WINDOW_S;
      directlyUnderFire = !!info.selfHit;
    }
    if (info.selfHit) {
      abilityContext.hitAtS = nowS;
      abilityContext.hitBearing = detMath.atan2(shooter.state.pos.x - entity.state.pos.x, shooter.state.pos.z - entity.state.pos.z);
      reactToHit(shooter, isVisibleToTeam(shooter), info);
    }
    if (!isVisibleToTeam(shooter)) {
      if (!target || !enemyAlive(target)) noteSuspect(shooter, nowS, true);
      return;
    }
    // Use the common selection path, including personal LOS and fire-team allocation.
    acquireTarget(nowS);
  }

  /** An audible gunshot is a contact hint, not an order to abandon a fight.
   * Both teams and human/bot shooters use this same policy. Queued until the flush. */
  function notifyEnemyFired(shooter: AiEntity): void {
    if (!shooter?.state || !shooter.combat || shooter.combat.destroyed || shooter.team === entity.team) return;
    if (draining) { applyEnemyFired(shooter); return; }
    pendingSlot(PENDING_ENEMY_FIRED, shooter.id).shooter = shooter;
  }

  function applyEnemyFired(shooter: AiEntity): void {
    if (target && enemyAlive(target)) {
      if (target === shooter && isVisibleToTeam(shooter)) rememberPosition(shooter, nowS);
      return;
    }
    if (!isVisibleToTeam(shooter)) { noteSuspect(shooter, nowS, true); return; }
    acquireTarget(nowS);
  }

  /** Authoritative fire path callback when a same-tick friendly crossing was
   * caught after the controller update. It feeds the same relocation timer. */
  function notifyFriendlyBlocked(risk: FriendlyFireRisk | null | undefined): void {
    if (!risk) return;
    if (friendlyBlockT <= 0) friendlyBlockCount++;
    friendlyBlockT = Math.max(friendlyBlockT, 0.25);
    lastFriendlyRisk = risk;
  }

  /** The ordered retreat: the low-health fallback's own machinery, started on the commander's word. */
  function beginOrderedFallback(): void {
    const support = nearestSupport();
    if (target && enemyAlive(target)) {
      if (support) setSupportedFallback(support);
      else setUnsupportedFallback(target);
      fallbackUntilS = nowS + FALLBACK_S;
      fallbackCdS = nowS + FALLBACK_CD_S;
      burstDamage = 0;
      hasMoveTarget = false;
      hasCoverPoint = false;
      if (mode === 'seekCover' || mode === 'flank') setMode('engage'); // driveFallback lives in the engage driver
      return;
    }
    if (!support) return;
    // no target to fall back from: drive to the support as a route
    setWaypoints([[support.state.pos.x, support.state.pos.z]], { loop: false });
    setMode('patrol');
  }

  /**
   * Take a commander's order (game/jevCommander.ts). The posture's immediate effects start here; the
   * gated reads above (hold band, cover discipline, target claim, fire discipline, engage driving)
   * carry it until `untilS`, when the classic brain resumes by itself. Queued until the flush (orders keep
   * their arrival order: the last one stands).
   */
  function setOrder(next: AiOrder | null): void {
    if (draining) { applyOrder(next); return; }
    pendingSlot(PENDING_ORDER, '').order = next;
  }

  function applyOrder(next: AiOrder | null): void {
    if (!next || nowS >= next.untilS) {
      order = null;
      return;
    }
    order = next;
    ordersTaken++;
    switch (next.posture) {
      case 'flank_left':
      case 'flank_right':
        if (target && enemyAlive(target) && mode !== 'flank' && !passivePressing) {
          startFlank(nowS, next.posture === 'flank_left' ? 1 : -1);
        }
        break;
      case 'retreat':
        if (nowS >= fallbackUntilS) beginOrderedFallback();
        break;
      case 'push':
        pressUntilS = Math.max(pressUntilS, next.untilS);
        hasMoveTarget = false;
        hasCoverPoint = false;
        if (mode === 'seekCover') setMode('engage');
        break;
      case 'capture':
      case 'support':
        if (next.point && (!target || !enemyAlive(target) || mode === 'patrol')) {
          setWaypoints([[next.point.x, next.point.z]], { loop: false });
          if (mode !== 'patrol' && mode !== 'engage') setMode('engage');
        }
        break;
      default:
        break; // hold (or a target-only order): the gated reads do the work
    }
  }

  const controller: AiController = {
    update,
    setWaypoints,
    notifyShellResult,
    notifyUnderFire,
    notifyEnemyFired,
    notifyFriendlyBlocked,
    setOrder,
    applyPendingNews: drainPendingEvents,
    park,
    resume,
    captureDrive,
    takeDrive,
    captureStreams,
    takeStreams,
    captureBrain,
    takeBrain,
    get terrainBlocked() { return terrainBlocked; },
    hasClearShot: (id) => target?.id === id && losClear && friendlyBlockT <= 0 && gunLaneBlockedT <= 0 && penGateOk,
    get targetId() { return target ? target.id : null; },
    difficulty: opts.difficulty ?? 'normal',
    /** Headless-probe introspection (controls_gunnery r5): gate snapshot. */
    debugInfo: () => ({
      mode, targetId: target ? target.id : null,
      driveOwner, // audit M7: who drove the hull last tick (AI_DRIVE_OWNERS)
      // round 8 Y2: the recovery that owned last tick's turn (AI_RECOVERY_TURNS), whether the lay-first clamp cut the
      // turn, claims refused after the clamp decided and claims a later steer write took back; the parked ally a
      // committed passing path goes round (its ally avoidance writes no swerve)
      recoveryTurn, layFirstClamped, lateRecoveryTurns, overriddenRecoveryTurns,
      passingAllyId: nowS < trafficDetourUntilS ? trafficDetourAllyId : null,
      targetIsPlayer: !!(target && target.isPlayer),
      // BATTLE-AI r7 doctrine surface: class role + measurable signals
      // (sniper relocations, live scoot/kite/fallback windows) for probes.
      role, relocations, shotsFromSpot, terrainBlocked, terrainAvoiding: nowS < terrainAvoidUntilS,
      // bot philosophy r1: live hit reaction, count, and the unseen gun the hull is turning onto
      reaction, reactions, suspectId: suspect && nowS < suspectUntilS ? suspect.id : null,
      // (the probes' scooting window counts the pocket escape's leg as it always did; `escaping` names that part of it)
      scooting: nowS < scootUntilS,
      escaping: nowS < scootUntilS && nowS < pocketEscapeUntilS,
      scootKind: nowS < scootUntilS ? scootKind : null,
      kiting: nowS < kiteUntilS,
      settling: nowS < settleUntilS,
      colliderStops,
      fallingBack: nowS < fallbackUntilS,
      hpFrac: entity.combat && entity.combat.maxHp
        ? +(entity.combat.hp / entity.combat.maxHp).toFixed(2) : 1,
      burstDamage: Math.round(burstDamage),
      progressRate: +progressRate.toFixed(2), // audit M7: the displacement rate the stuck tests read
      friendlyBlockT: +friendlyBlockT.toFixed(2),
      friendlyBlockCount,
      friendlyLaneMoves, friendlyLaneSearches,
      friendlyBlockKind: lastFriendlyRisk ? lastFriendlyRisk.kind : null,
      friendlyBlockId: lastFriendlyRisk ? lastFriendlyRisk.allyId : null,
      allyYielding, allyAvoidingId,
      allyClosestM: Number.isFinite(allyClosestM) ? +allyClosestM.toFixed(2) : null,
      allyYieldT: +allyYieldT.toFixed(2),
      allyEmergencyStops, allyReverseEscapes,
      allyHoldT: +allyHoldT.toFixed(2), allyHoldGiveWays,
      losBlockedT: +losBlockedT.toFixed(1), hasVantage,
      navT: +navNoProgressT.toFixed(1), strikes: stuckStrikes, // r6 watchdog
      penDeniedT: +penDeniedT.toFixed(1), // round 48 pacing: closed pen gate dwell
      // round 60 pacing: how long the target has been passive (still hull, silent gun) and the press state
      targetPassiveS: target ? +Math.min(targetStillS, nowS - targetLastShotS).toFixed(1) : 0,
      passivePress: passivePressing,
      passivePresses,
      passivePressRepicks,
      passivePressCandidate,
      passivePressArcT: +passivePressArcT.toFixed(1),
      // round 62 pacing: the search for a lost enemy and the empty rack
      searching, searchKind, searchLegs, searchFailures,
      searchDisplaced: searching && searchDisplacedAtS >= 0, searchLegsDisplaced, // round 2, U16
      searchLegAgeS: searching ? +(nowS - searchLegStartS).toFixed(2) : null,
      searchLegBudgetS: searching ? +searchLegBudgetS.toFixed(1) : null,
      searchGoalX: Math.round(searchGoal.x), searchGoalZ: Math.round(searchGoal.z),
      wpIndex, wpCount: waypoints.length, routeOwner, // audit M7: who wrote the waypoints
      pendingEvents: pendingCount, // audit M7: between-tick inputs waiting for the drivers' flush
      waypointX: waypoints[wpIndex]?.x ?? null, waypointZ: waypoints[wpIndex]?.z ?? null,
      conserveHolds, emptyRack, ramming, ramRuns, ramCapMps: Number.isFinite(ramCapMps) ? +ramCapMps.toFixed(2) : null,
      lastRun, lastRuns,
      missStreak, missVerdicts, pressUnreached, deadLegs,
      arcScoot: arcScoot && nowS < scootUntilS,
      pressReachInS: passivePressing && Number.isFinite(pressReachByS) ? +(pressReachByS - nowS).toFixed(1) : null,
      pressRepickInS: passivePressing ? +(passivePressRepickS - nowS).toFixed(1) : null,
      rackSpent: !!target && target.id === rackSpentId, rackSpentT: +rackSpentT.toFixed(1), rackSpentVerdicts,
      objectiveShifts, objectiveShifting, zoneHoldMoves,
      routeCornerX: routeActive ? +routeCorner.x.toFixed(2) : null,
      routeCornerZ: routeActive ? +routeCorner.z.toFixed(2) : null, routeCornerFlips,
      driveGoalX, driveGoalZ, driveGoalAgeS: nowS - driveGoalAtS, steerGoalX, steerGoalZ, cornersCrowded, plannedLegRuns, plannedLegRejoins, contactReleases, pivotCreeps, pivotRollCuts, solidBrakes, wedgeReleases, wedgeReleased: !carefulDriving(), routeOutcome,
      objectiveShiftX: objectiveShifting ? +objectiveShiftPoint.x.toFixed(1) : null,
      objectiveShiftZ: objectiveShifting ? +objectiveShiftPoint.z.toFixed(1) : null,
      zoneHoldX: Number.isFinite(zoneHoldForX) ? +zoneHold.x.toFixed(1) : null,
      zoneHoldZ: Number.isFinite(zoneHoldForZ) ? +zoneHold.z.toFixed(1) : null,
      missionReleases, missionReleased: nowS < missionReleaseUntilS, offensiveJumps, ballShots, ramHoldOffs, jockeyLegs,
      levelRouting, levelRoutes, levelRoutesSuperseded, unbearableVerdicts, unbearable: unbearableId, elevationLockT: +elevationLockT.toFixed(1),
      pressing: nowS < pressUntilS,
      pressPointX: passivePressing ? pressPoint.x : NaN, // round 67: the chosen press point (NaN while not pressing)
      pressPointZ: passivePressing ? pressPoint.z : NaN,
      // camo_spotting r7: chase-intel snapshot for the acquisition selftest —
      // asserts a suspect keeps the MUZZLE stamp, never the live position,
      // while the spotting sim hides the shooter.
      lastSeenX: lastSeen.x, lastSeenZ: lastSeen.z, lastSeenAtS,
      // commander orders (game/jevCommander.ts): the live order and how many were taken
      orderPosture: orderActive() ? order!.posture : null,
      orderTarget: orderActive() ? order!.targetId : null,
      orderFire: orderActive() ? order!.fire : null,
      ordersTaken,
      targetTrackLagS: +targetTrackLagS.toFixed(3),
      targetLeadScale: +targetLeadScale.toFixed(3),
      ...fireDebugView(),
    }),
    state: mode,
  };
  (entity as ControllerOwnedEntity).ai = controller;
  // the brain as it was built (BotBrain's sparse base; 275): both hosts build it alike, the same seed and spawn
  brainBuilt = { n: brainNumbers(), f: brainFlags(), s: brainNames(), a: abilities.clocks() };
  return controller;
}
