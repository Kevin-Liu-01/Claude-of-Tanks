import { stepSwordBlades, type BladeEvent, type BladeHull, type BladeState } from './swordBlades.ts';
import type { SwordRules } from './swordRules.ts';
import type { ModeCheckpoint, ModeLife } from './matchModes.ts';
import { initializeAerial, stepAerial, isGunship, captureAerial, restoreAerial, droneTankAlong, strikeDrone, droneShellId, killSourceOf, supportKillSource, type AerialCheckpoint, type AerialView, type AerialWorldQuery } from './aerialCombat.ts';
import { worldImpactSpec } from './airCrash.ts';
import { setModeWeapon } from './modeLoadout.ts';
import { packSmokeScreen, restoreSmokeScreen } from './smokeReceipt.ts';
import { auxiliaryCapabilities, stepRoofGun, stepRoofStation, roofStationCount, auxiliaryShot, smokeBlocks, smokeWindForMap, SMOKE_DURATION_S, type SmokeScreen } from './auxiliarySystems.ts';
import { bridgeBallFloor } from './bridgeBallSupport.ts';
import {
  usesLauncherMuzzles, isUnguidedRocket, launcherMuzzleIndex, nextCannonMuzzle, type CannonMuzzleCursor,
} from './launcherPolicy.ts';
import type { RuntimeValue } from '../runtimeTypes.ts';
/**
 * Headless authoritative battle simulation.
 *
 * This is the multiplayer-safe composition seam for the existing pure combat
 * modules. It deliberately owns no Three.js scene objects, DOM state, camera,
 * audio, localStorage, or presentation events. Browser-hosted private rooms,
 * solo loopback, and dedicated Node servers can all run the same instance.
 */

import { Matrix4, Quaternion, Vector3 } from 'three';
import { gunWorldPose } from './gunPose.ts';
import { stockCamoPatternIdFor } from '../vehicles/camoPolicy.ts';
import { getSpec } from '../vehicles/specs.ts';
import type { FleetTankSpec } from '../vehicles/specContracts.ts';
import { getMapConfig } from '../world/maps/index.ts';
import { worldBuildConfig } from '../world/worldBuildConfig.ts';
import type { BattlefieldMapConfig } from '../world/maps/index.ts';
import { createHeightField, createLayout } from '../world/terrain.ts';
import type { HeightField, TerrainLayout } from '../world/terrain.ts';
import {
  SIM_DT,
  computeDispersionRadM,
  createTankState,
  fireRecoil,
  applyShellKnock,
  shellKnockMps,
  updateTank,
  IMPACT_SOURCE_CLIFF,
  IMPACT_SOURCE_COLLIDER,
} from './movement.ts';
import type { MovementCombatState, TankState } from './movement.ts';
import {
  exchangeRamMomentum, fallAttitudeFactor, resetHullCrashMemory, resolveHullImpact, resolveRamPairDamage,
  type HullImpactKind, type HullImpactResult,
} from './impact.ts';
import { createHullSupportPose, createStructureSupportField, hullSupportPose, type SupportHeightField as StructureSupportTerrain } from './structureSupport.ts';
import {
  resolveTankBodyContacts,
} from './tankBodyContacts.ts';
import { tankBodyTopM, tankContactRect } from './tankContactShape.ts';
import { stepBotRollovers } from './rollover.ts';
import {
  applyDispersion, createShell, guideShellToward, stepShell,
} from './ballistics.ts';
import { tankPoseFromState, traceTank } from './armor.ts';
import type { ArmorIntersection } from './armor.ts';
import {
  createCombatState,
  gunDispersionScale,
  isHeClass,
  resolveHeBurst,
  resolveShellHit,
  selectFirstAvailableShell,
  selectedWeaponModuleState,
  startPostShotReload,
  tickReload,
  tickFire,
  tickModuleRepairs,
} from './damage.ts';
import type {
  CombatState,
  DamageShell,
  HitEvent,
} from './damage.ts';
import { createMatchSpotting } from './matchSpotting.ts';
import type {
  ConcealerDisc,
  SpottingRayHit,
  SpottingVector3,
} from './spotting.ts';
import { captureWorldSnapshot } from './worldSnapshot.ts';
import { createRotaryShotThinning } from './fireCycleFloor.ts';
import { captureShells, restoreShells, type ShellCheckpoint } from './shellCheckpoint.ts';
import { createWreckEnvironment, createWreckTurrets, wreckGroundSampler, type WreckTurretBodyState } from './wreckTurrets.ts';
import { appendNavigationWrecks } from './airframeVolumes.ts';
import { sweepLightCover, type LightCoverQuery } from './shellLightCover.ts';
import { capturePredictionAuthorityState } from './predictionAuthorityState.ts';
import type {
  SnapshotEntitySource,
  SnapshotShellSource,
  WorldSnapshot,
} from './worldSnapshot.ts';
import {
  createHullFootprint, crushableLoadedFromAbove, hullFootprint, obstacleContactBottom, obstacleContactTop,
  hullPassesRecordTop, hullUndersideOver, pushHullFromObstacle,
  shellPassesThroughCollisionRecord, shellSparesStoppedRecord,
} from '../world/collision.ts';
import type { CollisionRecord } from '../world/collision.ts';
import { pushHullInsidePlayableBounds } from '../world/battlefieldBounds.ts';
import { applyEquipmentToCombat, defaultLoadoutFor } from './equipmentRules.ts';
import type { EquipmentCombatState } from './equipmentRules.ts';
// applyPendingBotNews: the drivers' flush of the bots' news (audit M7)
import { applyPendingBotNews } from '../game/ai.ts';
import { createBotController, createOpeningPlan, openingRoute } from '../game/botConstruction.ts';
import type { BotMatch } from '../game/botConstruction.ts';
import type { AiDifficulty, BotBrain, BotDrive } from '../game/ai.ts';
import {
  collectNavigationWrecks, createBotNavigationGrid, syncNavigationWrecks, type NavigationWreck,
} from './botRoutePlanner.ts';
import type { BotRoutePoint } from './botRoutePlanner.ts';
import {
  APS_BURST_OFFSET_M, DEFAULT_CONSUMABLE_LOADOUT, apsIntercepts,
  botConsumableLoadout, createConsumableState, jammerCovers, sanitizeConsumableLoadout,
  type ConsumableId, type ConsumableState,
} from './consumableRules.ts';
import { applyBotInput, applyPlayerInput } from './playerInputStage.ts';
import { pushModeRoutes } from './modeRoutePush.ts';
import { applyHullActions, tickHullConsumables } from './hullActions.ts';
import { resetHullModeMoves } from './modeMoves.ts';
import type { HullActionsHost } from './hullActions.ts';
import { pushFromHulls } from './tankPairContact.ts';
import type { AuthoritativePlayerInput } from './playerInputStage.ts';
import { stepAirSupportFire, strikeRoundPayload, type AirSupportFireContext } from './airSupportFire.ts';
import type { AirStrike } from './airSupport.ts';
import {
  bindSpecialActionState,
  createSpecialActionState,
  specialActionGuidesShell,
} from './specialActions.ts';
import { consumeAmmunition, hasAmmunition } from './ammunition.ts';
import { createMatchModeController, normalizeGameMode } from './matchModes.ts';
import { createFireCredit, createRecentDamage } from './fireCredit.ts';
import {
  applyRulesetToCombat, rulesetSeatHullScale, endingHoldExpired, ENDING_HOLD_LIMIT_S, matchRulesetFor, refillUnlimitedAmmunition,
  consumableTiming, rulesetClockLimitS, SCUTTLE_CREDIT_S, SEAT_BOT_GRACE_S, rulesetConsumableGate, rulesetLoadout, rulesetObjectiveAxisM, rulesetUnlimitedFor,
  terrainVariantFor,
  type MatchRuleset,
  type RulesetPhysics,
  type AirSpinRules,
  type TurboRules,
} from './matchRuleset.ts';
import { createMatchPlacement, matchPlacementAnchors, placementTankRadius, type MatchPlacement, type PlacedRespawn } from './matchPlacement.ts';
import type {
  GameModeId,
  MatchModeController,
  MatchModeEntity,
  MatchModeResult,
  MatchModeSpawn,
  ObjectiveTeam,
} from './matchModes.ts';
import type { SpecialActionState } from './specialActionPolicy.ts';
import { createDestructionMatch } from './destructionMatch.ts';
import { createFortifiedCoverLedger, isFortifiedCoverRecord } from './fortifiedCover.ts';
import { CRUSH_PRESS_GAP_S, createCrushPressLedger } from './crushPress.ts';
import { botShotClear, deliverShellHit, deliverShotFired } from './botEvents.ts';
import type {
  DestructionLogEntry, StructureBreachEvent, StructureStageEvent, TerrainCraterEvent,
} from './destructionEvents.ts';
import { shellHitsWater, shellIncidenceDeg } from './shellSurface.ts';
import { architectureStyleOf, wallMaterialForStyle } from './structureMaterial.ts';
import { PROP_FELL_PER_BLAST, PROP_FELL_PER_TICK, munitionChargeKg, munitionClassForShell, propFellRadiusM } from './munitionBlast.ts';
import { createDeformedHeightField, createTerrainDeformation, rubbleFalloffM, type TerrainDeformation } from './terrainDeformation.ts';
import { structureRubbleHeightM } from './structureDamage.ts';
import { mapCraterStampsOf, stampMapCraters, type MapCraterStamp } from '../world/mapCraters.ts';
import { fellConcealersAt } from './spotting.ts';
import type { SpottingCheckpoint } from './spotting.ts';
import { botCamoRoll, camoSelectionBonus } from './camoPaint.ts';
import { hullReachM, shellMayReachHull } from './shellHullReach.ts';
import type { BotCamo } from './camoPaint.ts';

import * as detMath from './detMath.ts';
import { OBSTACLE_FALL_NONE, encodeObstacleFall } from './obstacleFall.ts';
import { turboNozzle } from './hullFlight.ts';
type Team = typeof TEAM_ALPHA | typeof TEAM_BRAVO;
type LobbyTeam = Team | typeof TEAM_SPECTATOR;
type MatchPhase = 'loading' | 'countdown' | 'playing';
type MatchResult = ObjectiveTeam | 'draw';
type Rng = () => number;

interface AuthoritativeSpawn {
  x: number;
  z: number;
  yaw?: number;
}

export interface AuthoritativePlayerRecord {
  id: string;
  specId: string;
  team?: LobbyTeam | string;
  spawn?: AuthoritativeSpawn;
  bot?: boolean;
  equipment?: readonly string[] | null;
  /** The seat's paint bonus against the map (sim/matchSpotting.ts camoBonus); absent, none. A bot's follows its paint. */
  camoBonus?: number;
  /** A bot's paint as the roster carried it (a resumed match); absent, the match rolls it (sim/camoPaint.ts botCamoRoll). */
  camo?: BotCamo;
  /** The consumable in each slot (2026-10-26, the catalog: sim/consumableRules.ts); absent carries the default trio. */
  consumables?: readonly string[] | null;
  difficulty?: AiDifficulty;
}

export type { AuthoritativePlayerInput };

interface AuthoritativeInput {
  auxiliaryBits?: number;
  throttle: number;
  steer: number;
  brake: boolean;
  fire: boolean;
  aimLocked: boolean;
  shellSlot: number;
  actionBits: number;
  aimPoint: Vector3;
  [name: string]: RuntimeValue;
}

type AuthoritativeSpec = FleetTankSpec;

type AuthoritativeCombatState = CombatState & EquipmentCombatState &
  MovementCombatState & MatchModeEntity['combat'] & CannonMuzzleCursor;

interface AIFriendlyRisk {
  allyId: string;
  kind: string;
  clearanceM: number;
}

interface AuthoritativeAIController {
  /** One tick on the battle clock; `hullTimeS` the authority's own, the hull's timers' (game/ai.ts update; 275). */
  update(dt: number, timeS: number, hullTimeS?: number): void;
  setWaypoints(points: readonly BotRoutePoint[], options?: { loop?: boolean }): void;
  notifyShellResult(event: HitEvent): void;
  notifyUnderFire(entity: AuthoritativeEntity, info?: { selfHit?: boolean; damaging?: boolean; kind?: string }): void;
  notifyEnemyFired(entity: AuthoritativeEntity): void;
  notifyFriendlyBlocked(risk: AIFriendlyRisk): void;
  /** Apply what reached the brain since its last update (game/ai.ts applyPendingBotNews; audit M7). */
  applyPendingNews?(): void;
  /** Hand the hull back after a revive (game/ai.ts resume; round 2 U18). */
  resume?(timeS?: number): void;
  /** The bot's way for a migration keyframe, and a migrated host's brain taking it up (game/ai.ts; gaps 274, G3). */
  captureDrive?(): BotDrive;
  takeDrive?(drive: BotDrive, sinceS?: number, life?: boolean): void;
  /** A down bot's brain streams alone, for a migration keyframe and a migrated host's brain (gaps 274 fix-up r2). */
  captureStreams?(): BotDrive['streams'];
  takeStreams?(streams: BotDrive['streams']): void;
  /** The brain's own state for a migration keyframe, and a migrated host's brain taking it up (game/ai.ts BotBrain; 275). */
  captureBrain?(): BotBrain | null;
  takeBrain?(brain: BotBrain, sinceS: number, hullOf: (id: string) => AuthoritativeEntity | null | undefined): void;
}

export interface AuthoritativeEntity {
  id: string;
  specId: string;
  spec: AuthoritativeSpec;
  team: Team;
  state: TankState;
  combat: AuthoritativeCombatState;
  input: AuthoritativeInput;
  /** The seat's loadout after the ruleset's cut, handed to applyEquipmentToCombat at the spawn and at each revive. The
   *  kit that took effect, gated by the hull, is combat.equip: its one copy, which a live re-equip replaces (round 4 F8
   *  review: a second copy here was written beside each call and went stale on a re-equip). */
  loadout: string[];
  bot: boolean;
  isPlayer: boolean;
  connected: boolean;
  kills: number;
  damage: number;
  /** The consumable in each slot, kept across lives (sim/consumableRules.ts sanitizeConsumableLoadout). */
  consumableItems: ConsumableId[];
  /** This life's consumable cooldowns, charges and timed effects. */
  consumables: ConsumableState;
  /** consumables.readyAt itself, the field the bots' support chooser reads. */
  consumableReadyAt: number[];
  specialAction: SpecialActionState;
  aiCtl?: AuthoritativeAIController;
  aerial?: AerialView;
  modeActive?: boolean;
  /** The mode controller's life state and lives begun (sim/matchModes.ts ModeLife; lag compensation reads the count). */
  modeLife?: ModeLife;
  modeLives?: number;
  modeSpeedMultiplier?: number;
  modeGravityScale?: number;
  modeJumpMps?: number | null;
  /** Turbo and the air spin (turbo-spin-275; sim/hullActions.ts TurboHull), stamped with the jump. */
  modeTurbo?: TurboRules | null;
  modeAirSpin?: AirSpinRules | null;
  modeSword?: SwordRules | null;
  turboReadyS?: number;
  airSpinReadyS?: number;
  /** Sword Tanks' blade (sword-tanks-281; sim/swordBlades.ts), made at its first step. */
  blade?: BladeState | null;
  modeRecoilLaunchScale?: number;
  modeShellKnockScale?: number;
  /** Ruleset impact physics block (matchRuleset.ts) the movement reads for the landing rebound. */
  modePhysics?: RulesetPhysics | null;
  /**
   * A wreck's turret body (physics lane; sim/wreckTurrets.ts), published every step: the turret frame's world pose
   * [x, y, z, qx, qy, qz, qw] and 1 when it sleeps at [7]; null while the hull has none. The rows carry it (WRECK_BODY).
   */
  _wreckTurret?: Float64Array | null;
  _modeTargetX?: number;
  _modeTargetZ?: number;
  _deniedShellSlot?: number;
  /** Its paint's spotting bonus for this match (sim/matchSpotting.ts): a seat's from its record, a bot's from its paint. */
  camoBonus?: number;
  /** A bot's paint (sim/camoPaint.ts botCamoRoll; the roster carries it to every client); null for a seat. */
  camo?: BotCamo | null;
  /** Impact physics: closing speed already priced in the crash still resolving, and when it last grew. */
  _impactAccumMps?: number;
  _impactAccumT?: number;
  /** Destruction: the structure record this hull met hard this tick (a crash prices a ram on it). */
  _ramRecord?: AuthoritativeObstacle | null;
  /** Destruction: the share of its speed the hull keeps after rammed structures yielded this tick (applied after the
   * move, as a crushed prop's crushKeep is). */
  _ramKeep?: number;
}

// (the crush press is the match's, never the record's: sim/crushPress.ts; 2026-11-02 audit M6)
export type AuthoritativeObstacle = CollisionRecord;

interface AuthoritativeWorldRayHit extends SpottingRayHit {
  kind: string;
  record?: AuthoritativeObstacle | null;
  normal?: SpottingVector3 | null;
}

export interface AuthoritativeWorldCollision {
  mapId?: string;
  heightField?: HeightField;
  getObstacles?(): AuthoritativeObstacle[];
  /** Shell and sight records (destruction reads the structures' shell bands). */
  getColliders?(): AuthoritativeObstacle[];
  queryObstacles?(
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
    out: AuthoritativeObstacle[],
  ): AuthoritativeObstacle[];
  raycast?(
    origin: SpottingVector3,
    direction: SpottingVector3,
    maxDistance: number,
  ): AuthoritativeWorldRayHit | null;
  /** The match's ground overlay (docs/DESTRUCTION.md §6, §7): the world's ray march reads it (match-local worlds only). */
  bindGroundOverlay?(overlay: TerrainDeformation | null): void;
  /** The map's pre-placed craters from the world's shard (world/mapCraters.ts), laid into the match's ground first. */
  getMapCraters?(): readonly MapCraterStamp[];
  /** A world on the WebAssembly kernels (world/wasmWorldKernels.ts): its structure support over the match's ground. */
  kernelSupportField?(terrain: StructureSupportTerrain): ReturnType<typeof createStructureSupportField>;
  crushObstacle?(
    obstacle: AuthoritativeObstacle,
    directionX: number,
    directionZ: number,
    speedMps: number,
  ): boolean | void;
  getConcealment?(): ConcealerDisc[];
}

/**
 * Lag-compensation seam (Multiplayer v2, server/match). `begin` may move every
 * entity except the shooter to the pose the shooter was looking at when it
 * fired; the shell's whole sweep and hit resolution then read those poses;
 * `end` restores the live poses before the next shell. Nothing inside the
 * sweep writes pose fields, so the swap is exact. Null keeps live poses.
 */
export interface ShellRewindHook {
  begin(shell: DamageShell): void;
  end(shell: DamageShell): void;
  /** How far behind the authority the shell's shooter saw the world (s; 0 for a bot or a roof station): Air Support tests
   *  a round against the aircraft where its shooter saw it (air-support-275), as the sweep rewinds the tanks. */
  rewindS?(shell: DamageShell): number;
}

/** Roster limit: 14v14 plus bots and headroom, bounded by the wire's 64 entity ids. */
export const MAX_AUTHORITATIVE_PLAYERS = 64;

export interface NewModeCheckpoint {
  mode: ModeCheckpoint;
  flights: { id: string; flight: AerialCheckpoint }[];
  /** The pillboxes' booked points by prop index (audit M1, 2026-11-02: a half-broken pillbox came back whole). */
  fortified?: Array<[propIdx: number, points: number]>;
  /**
   * The authority's own match state beside the mode's (275): the combat rolls' stream (dispersion, shell hits, fire
   * ticks), the fire tick's accumulator, the route push's next moments and each bot's last pushed target, the wreck
   * grid's tick count (its re-test phase) and the spotting (sim/spotting.ts SpottingCheckpoint). Its times are on the
   * battle clock, as they are (the route push and the spotting run on it); `atS` is the battle clock at the capture. A
   * migrated host's were its construction's: its spotting began empty, its rolls from the seed, and every bot was pushed
   * on its first step. Absent (an older host): those.
   */
  host?: {
    atS: number;
    stream: number | null;
    fireTickS: number;
    routeDue: [alpha: number, bravo: number];
    targets: [id: string, x: number, z: number][];
    wreckTicks: number;
    spotting: SpottingCheckpoint;
    /** (279) Who set each burning hull alight (sim/fireCredit.ts): a hull that burns out after the migration is its
     *  starter's kill, as on the old host. Absent: none burning, or an older keyframe. */
    fireStarters?: [targetId: string, starterId: string][];
    /** (279) Each hull's last damaging enemy and when, on the battle clock: a crew that scuttles just after a migration
     *  still hands its kill to the enemy that hurt it last (SCUTTLE_CREDIT_S). Absent: none, or an older keyframe. */
    recentDamage?: [targetId: string, attackerId: string, atS: number][];
    /** (279) Each press under way on a crushable record (sim/crushPress.ts), by the record's index in the world's static
     *  obstacles (the destroyed list's index), on the battle clock: a press begun on the old host fells the record on its
     *  tick on the new. Absent: none, or an older keyframe. */
    crushPresses?: [obstacleIndex: number, hullId: string, lastS: number, pressedS: number][];
    /** (279) Each ram pair's last ram on the battle clock (RAM_PAIR_COOLDOWN_S): a pair cooling on the old host stays cooling
     *  on the new. Absent: none, or an older keyframe. */
    ramPairs?: [pairKey: string, atS: number][];
    /** (292) The rounds in flight (sim/shellCheckpoint.ts), where the play goes on from the keyframe itself (a resume that
     *  reads a newer frame without replaying the window leaves them out: migrationState.ts restoreFrom). Absent: none. */
    shells?: ShellCheckpoint[];
    /** (292) The next round's id: a new host numbers on, so no round of its own takes the id of one in flight. */
    nextShellId?: number;
    /** (293) The ground each hull risen since the start holds (matchPlacement.ts captureRespawns): the next respawn is
     *  searched clear of the same ground on the new host. Absent: none has risen, or an older keyframe. */
    respawns?: PlacedRespawn[];
  };
}

export interface AuthoritativeMatchOptions {
  /**
   * (mp-scale-251) A bench's phase profile: the spotting update's time accumulates into `spottingMs`, read with the
   * bench's own `clock`. Never given in a match; nothing in the step reads a clock without it, and nothing reads it
   * back, so the simulation is the same with or without it.
   */
  profile?: { clock: () => number; spottingMs: number } | null;
  players?: AuthoritativePlayerRecord[];
  mapId?: string;
  seed?: number;
  /** The clock limit in battle seconds (tests, tooling, a room's configured limit); absent = the ruleset's clock. */
  battleLimitS?: number;
  /**
   * (272) The battle time a resumed match starts from (a host migration: the newest frame's battle time, the HUD's
   * clock); 0 for a fresh match. The mode controller and the clock limit both run on the battle clock (`battleS`), which
   * starts here and takes every step's dt as `timeS` does. A migration that carried the old host's own clock (275: its
   * float sum, MigrationKeyframe.battleS) passes that, so the battle clock goes on as the old host's would have, bit for
   * bit; the newest frame's millisecond value (the fallback) parted a tick at a clock edge.
   */
  resumedAtS?: number;
  countdownS?: number;
  gameMode?: GameModeId | string;
  /** Rules the match plays by; derived from gameMode when absent (campaign operations pass theirs). */
  ruleset?: MatchRuleset;
  worldCollision?: AuthoritativeWorldCollision | null;
  shellRewind?: ShellRewindHook | null;
}

interface AuthoritativeEvent extends Record<string, RuntimeValue> {
  type: string;
  timeS: number;
}

interface AuthoritativeStepOptions {
  dt: number;
  /** Injected by authority for pregame only; direct fixed-step callers omit it. */
  countdownElapsedS?: number;
  inputs: ReadonlyMap<string, AuthoritativePlayerInput | null | undefined>;
}

interface AuthoritativeSnapshotOptions {
  tick: number;
  serverTimeMs: number;
  viewerId: string;
  ackInputSeq: number | null;
}

export interface AuthoritativeMatch {
  readonly entities: AuthoritativeEntity[];
  readonly entityById: Map<string, AuthoritativeEntity>;
  readonly requiredPeerIds: string[];
  readonly heightField: HeightField;
  readonly timeS: number;
  /**
   * The battle clock (275): the mode controller's and the clock limit's, `timeS` on a fresh match, and on a resumed one
   * the old host's own clock gone on (resumedAtS plus this host's steps, summed as the old host summed them). A migration
   * keyframe carries it (MigrationKeyframe.battleS).
   */
  readonly battleS: number;
  readonly result: MatchResult | null;
  readonly resultReason: string | null;
  /** Sim time of the verdict; the ruleset's post-verdict hold (endingHoldS) counts from here. */
  readonly resultTimeS: number | null;
  /** The ruleset's post-verdict hold in seconds: the room's post-match transition waits for it. */
  readonly endingHoldS: number;
  readonly phase: MatchPhase;
  readonly gameMode: GameModeId;
  readonly pendingEventCount: number;
  /**
   * The mode events (`mode_*`) emitted so far (round 2 U2): a migration keyframe seals the mode checkpoint, and a host
   * that dies between a mode event and its next keyframe leaves the event out of every seat's resume (a goal, a wave, a
   * capture replayed or lost), so the host core seals one soon after each (matchHostCore.ts housekeep).
   */
  readonly modeEventSerial: number;
  readonly shotFeedbackVersion: 1;
  readonly modeController: MatchModeController<AuthoritativeEntity>;
  onMatchReady(): void;
  onPeerJoin(event: { peerId: string }): void;
  onPeerLeave(event: { peerId: string }): void;
  step(options: AuthoritativeStepOptions): void;
  snapshot(options: AuthoritativeSnapshotOptions): WorldSnapshot;
  /**
   * (mp-scale-251) What `viewerId` may observe this tick without capturing a world snapshot: the entities (its own hull
   * among them) and the shells snapshot() would carry — the same spotting filter, before anything is serialized — into
   * the caller's arrays (cleared first). A host that builds its own rows (the match actor) reads this for every viewer
   * frame instead of snapshot(), whose per-entity capture it never used.
   */
  observeForViewer(viewerId: string, entitiesOut: AuthoritativeEntity[], shellsOut: SnapshotShellSource[]): void;
  /** The meta snapshot() carries for `viewerId`: what every viewer shares is built once a tick, its prediction and mode state for it. */
  snapshotMeta(viewerId: string): Record<string, RuntimeValue>;
  eventsForViewer(viewerId: string): AuthoritativeEvent[];
  afterEventBroadcast(): void;
  afterSnapshotBroadcast(): void;
  /**
   * A resumed match (a host migration, 2026-10-01): the props the previous authority had destroyed — its persistent
   * destroyed list — are crushed in this world without an event (every seat already saw them fall), and the
   * destructible revision continues past the previous host's so every client's persistent-state check stays
   * monotonic. Indices this world does not have are counted, never applied.
   */
  captureModeCheckpoint(): NewModeCheckpoint | null;
  restoreModeCheckpoint(checkpoint: NewModeCheckpoint): void;
  restoreDestroyedObstacles(indices: readonly number[], revision: number): { restored: number; unknown: number };
  /**
   * A resumed match (destruction, docs/DESTRUCTION.md §8.3): the previous authority's destruction log laid down without
   * events — stages and collapses (records, heaps, the route grid), later breaches and craters — and kept as this
   * match's log, so every peer's settled reading converges. Returns the entries this world applied. `renumber` (276): deeds
   * a migrated host's replay of the window did not make, laid beside its own under its own numbers
   * (destructionMatch.ts restore).
   */
  restoreDestruction(entries: readonly DestructionLogEntry[], renumber?: boolean): { applied: number };
  /**
   * A resumed match the previous authority had already decided (audit M1, 2026-11-02): its verdict stands, without an
   * event (every seat was told), and its ending hold counts as spent, so the field stays still and the match ended. A
   * keyframe sealed after the verdict used to resume as a running match with no result.
   */
  restoreVerdict(result: MatchResult, reason: string): void;
  /**
   * A resumed match (physics lane): a wreck's turret body where the previous authority's newest row had it — asleep
   * where it lay, or awake to fall on from there. False for an unknown hull or a vehicle without a turret.
   */
  restoreWreckTurret(id: string, pose: WreckTurretBodyState): boolean;
  /** A wreck's turret body exact, for restoreWreckTurret's `exact` (null: the hull has none). */
  captureWreckTurret(id: string): number[] | null;
  /**
   * A resumed match (round 2 U2): the smoke screens still standing, from the compact form a snapshot meta carries
   * (smokeReceipt.ts packSmokeScreen), rebuilt on this map's wind and moved onto this authority's clock by `clockShiftS`
   * (each launch time plus it). They block sight lines here as they did on the previous authority, and the frames carry
   * them on (a migrated host used to drop every screen: the hulls behind them were seen at once). Screens past their
   * duration are left out. Returns how many were laid down.
   */
  restoreSmokeScreens(screens: readonly SmokeScreen[], clockShiftS: number): { restored: number };
  /** Every turret body's pose, rounded to the millimetre (the determinism audit hashes it). */
  wreckTurretDigest(): string;
}

interface SharedTerrain {
  config: BattlefieldMapConfig;
  heightField: HeightField;
  layout: TerrainLayout;
}

interface TankTrace {
  target: AuthoritativeEntity;
  hits: ArmorIntersection[];
  distance: number;
}

interface WorldTrace {
  t: number;
  kind: string;
  record?: AuthoritativeObstacle | null;
  normal?: SpottingVector3 | null;
}

interface PendingCrush {
  obstacle: AuthoritativeObstacle;
  entity: AuthoritativeEntity;
  cause: string;
}

interface PendingRam {
  a: AuthoritativeEntity;
  b: AuthoritativeEntity;
  closing: number;
  /** Contact normal from b to a (the push on a); zero for a roof landing. */
  nx: number;
  nz: number;
  /** Each hull's velocity along the normal at detection (impact physics). */
  vAn: number;
  vBn: number;
  /** A roof landing (tankBodyContacts): the vertical module owns its impulse; no horizontal exchange. */
  vertical: boolean;
}

const FIRE_TICK_S = 0.5;
const MAX_EVENTS = 128;
const CRUSH_MIN_MPS = 6 / 3.6;
const CRUSH_SPEED_KEEP = 0.94;
const RAM_PAIR_COOLDOWN_S = 0.5;
const TEAM_ALPHA = 'alpha';
const TEAM_BRAVO = 'bravo';
const TEAM_SPECTATOR = 'spectator';

const _spawn = new Vector3();
const _contactCenter = new Vector3();
const _obstacleCenter = new Vector3();
const _obstacleFoot = createHullFootprint();
const _aim = new Vector3();
const _gunDir = new Vector3();
const _segmentDir = new Vector3();
const _worldTraceOrigin = new Vector3();
const terrainCache = new Map<string, SharedTerrain>();
const TERRAIN_IDLE_LIMIT = 2;
let terrainBuilds = 0;

export function authoritativeTerrainCacheStats() {
  return { retainedMaps: terrainCache.size, limit: TERRAIN_IDLE_LIMIT, builds: terrainBuilds };
}

function sharedTerrain(mapId: string, assaultTrenches = false): SharedTerrain {
  // the trench variant is its own cache entry (the browser's world build keys it the same way)
  const key = `${String(mapId || 'verdant')}${assaultTrenches ? '#assault-trenches' : ''}`;
  let cached = terrainCache.get(key);
  if (cached) {
    terrainCache.delete(key);
    terrainCache.set(key, cached);
    return cached;
  }
  // the live world's config (world/worldBuildConfig.ts: the page's world, the replay's and the dedicated shards' build it)
  const config = worldBuildConfig(String(mapId || 'verdant'), assaultTrenches ? 'assault-trenches' : null);
  // The rendered battlefields use seed 1337 unless explicitly overridden.
  // Height fields are immutable after construction, so dedicated matches can
  // safely share this expensive 1 km terrain bake while keeping combat state
  // and future destructible overlays match-local.
  const configuredSeed = (config as { seed?: RuntimeValue }).seed;
  const terrainSeed = typeof configuredSeed === 'number' && Number.isSafeInteger(configuredSeed)
    ? configuredSeed : 1337;
  cached = {
    config,
    heightField: createHeightField(terrainSeed, config),
    layout: createLayout(config),
  };
  terrainCache.set(key, cached);
  terrainBuilds++;
  while (terrainCache.size > TERRAIN_IDLE_LIMIT) {
    terrainCache.delete(terrainCache.keys().next().value!);
  }
  return cached;
}

/** The match's combat rolls (ARCHITECTURE.md §1.4's mulberry32), its position readable and settable in `state` (275: a
 *  migration keyframe carries it, NewModeCheckpoint.host.stream). */
function mulberry32(seed: number): Rng & { state: number } {
  const next = (() => {
    let state = next.state | 0;
    state = (state + 0x6D2B79F5) | 0;
    next.state = state;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }) as Rng & { state: number };
  next.state = seed >>> 0;
  return next;
}

function finite(value: RuntimeValue, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeTeam(value: RuntimeValue): LobbyTeam {
  return value === TEAM_BRAVO ? TEAM_BRAVO
    : value === TEAM_SPECTATOR ? TEAM_SPECTATOR : TEAM_ALPHA;
}

function makeInput(): AuthoritativeInput {
  return {
    throttle: 0,
    steer: 0,
    brake: false,
    fire: false,
    aimLocked: false,
    shellSlot: 0,
    actionBits: 0,
    aimPoint: new Vector3(),
  };
}

function spawnFor(
  index: number,
  team: Team,
  placement: MatchPlacement,
  override?: AuthoritativeSpawn,
): Required<AuthoritativeSpawn> {
  if (override && Number.isFinite(override.x) && Number.isFinite(override.z)) {
    return {
      x: override.x,
      z: override.z,
      yaw: finite(override.yaw, team === TEAM_ALPHA ? 0 : Math.PI),
    };
  }
  // Symmetric deployments (sim/deployment.ts, modes lane 2026-10-08): slot k of a side, the exact rotation of the other
  // side's slot k about the anchors' midpoint, resolved on this world by the match placement. The solo sim
  // (game/state.ts) seats its tanks through the same placement call.
  const slot = placement.deploymentSlot(team, index);
  return { x: slot.x, z: slot.z, yaw: slot.yaw };
}

function segmentTerrainHit(
  heightField: HeightField,
  from: SpottingVector3,
  to: SpottingVector3,
): number | null {
  const STEPS = 8;
  let priorT = 0;
  let priorGap = from.y - heightField.getHeightAt(from.x, from.z);
  for (let i = 1; i <= STEPS; i++) {
    const t = i / STEPS;
    const x = from.x + (to.x - from.x) * t;
    const y = from.y + (to.y - from.y) * t;
    const z = from.z + (to.z - from.z) * t;
    const gap = y - heightField.getHeightAt(x, z);
    if (gap <= 0 && priorGap > 0) {
      let lo = priorT;
      let hi = t;
      for (let n = 0; n < 8; n++) {
        const mid = (lo + hi) * 0.5;
        const mx = from.x + (to.x - from.x) * mid;
        const my = from.y + (to.y - from.y) * mid;
        const mz = from.z + (to.z - from.z) * mid;
        if (my > heightField.getHeightAt(mx, mz)) lo = mid;
        else hi = mid;
      }
      return hi;
    }
    priorT = t;
    priorGap = gap;
  }
  return null;
}

/** A wreck's turret off its ring: its frame as a matrix (its reach is sim/shellHullReach.ts WRECK_TURRET_REACH_M). */
const _wreckTurretMatrix = new Matrix4();
const _wreckTurretPos = new Vector3();
const _wreckTurretQuat = new Quaternion();
const _wreckTurretScale = new Vector3();
function wreckTurretMatrix(body: Float64Array, scale: number): Matrix4 {
  _wreckTurretPos.set(body[0], body[1], body[2]);
  _wreckTurretQuat.set(body[3], body[4], body[5], body[6]);
  _wreckTurretScale.setScalar(scale);
  return _wreckTurretMatrix.compose(_wreckTurretPos, _wreckTurretQuat, _wreckTurretScale);
}

function firstTankTrace(
  shell: DamageShell,
  entities: readonly AuthoritativeEntity[],
): TankTrace | null {
  let best: TankTrace | null = null;
  let bestDistance = Infinity;
  const segmentLength = shell.prevPos.distanceTo(shell.pos);
  for (const target of entities) {
    if (target.id === shell.shooterId || target.modeActive === false || isGunship(target) ||
        !target.state || !target.combat) continue;
    // physics lane: a wreck whose turret came off its ring is traced with the turret where its body lies
    const body = target.combat.destroyed ? target._wreckTurret : null;
    // (268, item 8) the broad phase both drivers run (sim/shellHullReach.ts)
    if (!shellMayReachHull(shell.prevPos, segmentLength, target.state.pos, hullReachM(target.spec), body)) continue;
    const pose = tankPoseFromState(target.state);
    if (body) pose.turretWorld = wreckTurretMatrix(body, target.state.modeScale ?? 1);
    const hits = traceTank(shell.prevPos, shell.pos, pose, target.spec.armor,
      target.combat.eraSpent, shell.spec.tracer === 'DRONE');
    if (!hits.length) continue;
    const distance = shell.prevPos.distanceTo(hits[0]!.point);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = { target, hits, distance };
    }
  }
  return best;
}

function segmentWorldHit(
  worldCollision: AuthoritativeWorldCollision | null,
  heightField: HeightField,
  from: Vector3,
  to: Vector3,
): WorldTrace | null {
  if (worldCollision && typeof worldCollision.raycast === 'function') {
    _segmentDir.subVectors(to, from);
    const distance = _segmentDir.length();
    if (distance <= 1e-9) return null;
    _segmentDir.multiplyScalar(1 / distance);
    const hit = worldCollision.raycast(from, _segmentDir, distance);
    return hit ? {
      t: Math.max(0, Math.min(1, hit.dist / distance)),
      kind: hit.kind,
      record: hit.record || null,
      normal: hit.normal || null,
    } : null;
  }
  const t = segmentTerrainHit(heightField, from, to);
  return t == null ? null : { t, kind: 'terrain' };
}

/**
 * Create one deterministic headless battle.
 *
 * Player records are `{id,specId,team}` with optional test/tooling `spawn`.
 * IDs are match identities and may never be inferred from `specId`.
 */
/**
 * A standby host's prepared match ground (2026-10-14, the MP stream; docs/MULTIPLAYER-V2.md §13.21). The bot navigation
 * grid is the dearest part of an authority's creation (1.2 s of a 1.8 s creation on Verdant: the edge steepness and hull
 * edge passes, 39 ms on 2026-09-30) and depends only on the world: a seat that may host builds it — with the match's
 * deformation overlay and deformed field, which its refresh reads — on the pristine world it prepared, and the first
 * authority created on that world takes it, once, instead of building the same grid while every seat waits for the
 * elected host. Only for the world object it was built from, with the same obstacles and query; never shared.
 */
interface PreparedMatchGround {
  base: HeightField;
  obstacles: readonly AuthoritativeObstacle[];
  query: AuthoritativeWorldCollision['queryObstacles'] | null;
  ground: ReturnType<typeof createTerrainDeformation>;
  heightField: HeightField;
  navigation: ReturnType<typeof createBotNavigationGrid>;
}
const preparedMatchGround = new WeakMap<AuthoritativeWorldCollision, PreparedMatchGround>();

/** Build the bot navigation grid (and its ground) for the next authority on `worldCollision` (§13.21). */
export function prepareAuthorityGround(worldCollision: AuthoritativeWorldCollision): void {
  const base = worldCollision.heightField;
  if (!base || preparedMatchGround.has(worldCollision)) return;
  const obstacles = typeof worldCollision.getObstacles === 'function' ? worldCollision.getObstacles() : [];
  const ground = freshMatchGround(worldCollision);
  const heightField = createDeformedHeightField(base, ground);
  const navigation = createBotNavigationGrid({
    heightField, queryObstacles: worldCollision.queryObstacles || null, getObstacles: () => obstacles as AuthoritativeObstacle[],
  });
  preparedMatchGround.set(worldCollision, { base, obstacles, query: worldCollision.queryObstacles || null, ground, heightField, navigation });
}

/** A match's ground overlay with its map's pre-placed craters laid first (DST-04; world/mapCraters.ts): the bowls every
 *  seat lays on its own world, so the navigation grid, the hulls and the rays meet them from the first tick. */
function freshMatchGround(worldCollision: AuthoritativeWorldCollision | null): TerrainDeformation {
  const ground = createTerrainDeformation();
  stampMapCraters(ground, mapCraterStampsOf(worldCollision));
  return ground;
}

/** Whether a prepared ground waits for the next authority on this world (the receipt's probe). */
export function hasPreparedAuthorityGround(worldCollision: AuthoritativeWorldCollision): boolean {
  return preparedMatchGround.has(worldCollision);
}

/** The prepared ground for this world, taken once, when it still matches what the authority reads; else null. */
function takePreparedGround(worldCollision: AuthoritativeWorldCollision | null, obstacles: readonly AuthoritativeObstacle[]): PreparedMatchGround | null {
  if (!worldCollision) return null;
  const prepared = preparedMatchGround.get(worldCollision) ?? null;
  if (!prepared) return null;
  preparedMatchGround.delete(worldCollision);
  const query = worldCollision.queryObstacles || null;
  return prepared.base === worldCollision.heightField && prepared.obstacles === obstacles && prepared.query === query ? prepared : null;
}

export function createAuthoritativeMatch({
  players = [],
  mapId = 'verdant',
  seed = 6000,
  battleLimitS,
  resumedAtS = 0,
  countdownS = 5,
  gameMode = 'standard',
  ruleset: rulesetOption,
  worldCollision = null,
  shellRewind = null,
  profile = null,
}: AuthoritativeMatchOptions = {}): AuthoritativeMatch {
  if (!Array.isArray(players) || players.length < 1 || players.length > MAX_AUTHORITATIVE_PLAYERS) {
    throw new TypeError(`players must contain 1-${MAX_AUTHORITATIVE_PLAYERS} records`);
  }
  const ids = new Set<string>();
  if (worldCollision && worldCollision.mapId && worldCollision.mapId !== mapId) {
    throw new Error(`world collision map mismatch: expected ${mapId}, got ${worldCollision.mapId}`);
  }
  // (FX lane 2026-10-17) the map's smoke drift: every screen this match launches drifts on it (sim/smokeScreen.ts)
  const smokeWind = smokeWindForMap(mapId);
  // A browser world or dedicated collision lease already owns the exact field.
  // Do not bake a second 5.5 MB field merely to obtain its existing layout.
  const suppliedHeightField = worldCollision?.heightField;
  // batch 27: a Frontline Assault authority bakes the trench variant so its sectors sit in the carved lines (the
  // ruleset's terrainVariant names it)
  const normalizedGameMode = normalizeGameMode(gameMode);
  const shared = suppliedHeightField ? null : sharedTerrain(mapId, terrainVariantFor(normalizedGameMode) === 'assault-trenches');
  // destruction (docs/DESTRUCTION.md §7): the match's ground is the shared field plus this match's overlay (rubble
  // mounds, craters); the base is never touched, so a shared terrain carries no stamp into another match
  const baseHeightField = suppliedHeightField || shared!.heightField;
  // §13.21: a standby host's ground and navigation grid, built on this very world before the election (null otherwise)
  const preparedGround = suppliedHeightField
    ? takePreparedGround(worldCollision, worldCollision && typeof worldCollision.getObstacles === 'function' ? worldCollision.getObstacles() : [])
    : null;
  const ground = preparedGround?.ground ?? freshMatchGround(worldCollision);
  const heightField = preparedGround?.heightField ?? createDeformedHeightField(baseHeightField, ground);
  // the world's shells, sight lines and drones march this match's ground (a crater's bowl, a heap), as the solo world's do
  worldCollision?.bindGroundOverlay?.(ground);
  // the layout is the field's own (a field built by createHeightField carries it; the deformed field inherits it). A field
  // without one (a receipt's stub) gets its map's in this mode's battlefield variant (replay-receipts-279: one config rule,
  // world/worldBuildConfig.ts; the map id alone would be the base map's in a Frontline Assault match)
  const layout = heightField._layout || shared?.layout
    || createLayout(worldBuildConfig(String(mapId || 'verdant'), terrainVariantFor(normalizedGameMode)));
  const rng = mulberry32(seed);
  const entities: AuthoritativeEntity[] = [];
  const entityById = new Map<string, AuthoritativeEntity>();
  const playerRecordById = new Map<string, AuthoritativePlayerRecord>();
  const teamIndex: Record<Team, number> = { [TEAM_ALPHA]: 0, [TEAM_BRAVO]: 0 };
  const pendingEvents: AuthoritativeEvent[] = [];
  const destroyedObstacleIndices: number[] = [];
  // (physics stream, 2026-10-16) the same indices as a set: a restore of thousands (a keyframe, a migration, a late
  // join over Saltwind's crushed walls) asks it, not the list, whether an index is in (the list keeps its order)
  const destroyedObstacleSet = new Set<number>();
  // (round 2, U27) each listed obstacle's fall, in the list's order (sim/obstacleFall.ts), and the team whose viewers may
  // read it (null: every viewer). A fall is the live event's cause and direction, so it is withheld as that event's are:
  // a hull source's fall reads only to its own team (viewerWorldEvent withholds them from a viewer that does not see the
  // source; the list outlives the moment, so the team that always saw it is the one that reads it). A restored entry has
  // none (a keyframe names indices only).
  const destroyedObstacleFalls: number[] = [];
  const destroyedObstacleFallTeams: (Team | null)[] = [];
  let destructibleRevision = 0;
  const shells: DamageShell[] = [];
  const thinRotaryShot = createRotaryShotThinning();
  const destroyedBeforeBurst = new Map<string, boolean>();
  let nextShellId = 1;
  const nextAerialShellId = () => nextShellId++;
  const launchAerialShell = (shell: DamageShell) => { shells.push(shell); };
  // Drones fly the match-owned collision lease (or the bare heightfield): the same query the shells sweep.
  const _aerialFrom = new Vector3(), _aerialTo = new Vector3();
  const aerialWorld: AerialWorldQuery = {
    raycast(origin, direction, maxDist) {
      _aerialFrom.set(origin.x, origin.y, origin.z);
      _aerialTo.set(origin.x + direction.x * maxDist, origin.y + direction.y * maxDist, origin.z + direction.z * maxDist);
      const hit = segmentWorldHit(worldCollision, heightField, _aerialFrom, _aerialTo);
      return hit ? { dist: hit.t * maxDist, normal: hit.normal ?? null } : null;
    },
    tankAlong: (origin, direction, maxDist, ownerId) => droneTankAlong(entities, origin, direction, maxDist, ownerId),
  };
  let timeS = 0;
  // the battle clock (275; resumedAtS): every step adds its dt as it does to timeS, so a fresh match's is timeS itself
  // and a resumed one's is the old host's sum gone on (`timeS + offset` read a tick off at a clock edge: a Horde trickle
  // every 90 ticks against the old host's 91)
  let battleS = Math.max(0, finite(resumedAtS, 0));
  let fireTickAcc = 0;
  let result: MatchResult | null = null;
  let resultReason: string | null = null;
  let resultTimeS: number | null = null;
  let phase: MatchPhase = 'loading';
  let countdownRemainingS = Math.max(0, finite(countdownS, 5));
  const staticObstacles = worldCollision && typeof worldCollision.getObstacles === 'function'
    ? worldCollision.getObstacles() : [];
  // RULESETS (sim/matchRuleset.ts, 2026-09-14): the same pure rules the browser sim applies — hull,
  // damage-taken, reload, ammunition and equipment at spawn / revive, gravity at the muzzle, the clock.
  const ruleset: MatchRuleset = rulesetOption && rulesetOption.mode === normalizedGameMode
    ? rulesetOption : matchRulesetFor(normalizedGameMode);
  // ONE clock (272, improve-271 plan 010): the limit and the mode controller both read the battle clock (battleS),
  // the battle time (a resumed match's offset is the newest frame's battle time, the HUD's clock, never the older
  // keyframe's), against the FULL limit: an explicit battleLimitS (any value, 900 included), else the ruleset's
  // (null = no clock). The mode steps first in a tick, so at the limit its own verdict wins over time_limit.
  // (death-flow-275 R3) the room's limit never pre-empts a mode that times itself (Juggernaut, Infected, AC-130) and never
  // puts a clock on a mode without one (the Horde, the range, training): matchRuleset.ts rulesetClockLimitS.
  const clockLimitS = rulesetClockLimitS(ruleset, battleLimitS);
  // the pillboxes' damage (sim/fortifiedCover.ts): every round stops on one, and accumulated heavy blows bring it down;
  // the solo step keeps the same ledger (game/state.ts game._fortified)
  const fortified = createFortifiedCoverLedger();
  // who set each fire (death-flow-275 R8, sim/fireCredit.ts): a hull that burns out is its starter's kill
  const fireCredit = createFireCredit();
  // who hurt each hull last (death-flow-275 R7): a scuttled hull's kill is that enemy's, within SCUTTLE_CREDIT_S
  const recentDamage = createRecentDamage();
  // the press the hulls put on what they turn or drive into (sim/crushPress.ts): this match's, never the world records'
  const crushPress = createCrushPressLedger();
  // destruction (docs/DESTRUCTION.md, 2026-10-07): the match's structures, priced by the munition catalog; the solo
  // step owns the same object (game/state.ts) and calls it at the same moments
  const destruction = createDestructionMatch({
    rules: ruleset.destruction, obstacles: staticObstacles,
    colliders: worldCollision && typeof worldCollision.getColliders === 'function' ? worldCollision.getColliders() : [],
    ground,
    // the bots' grid re-reads the ground round the heap (botRoutePlanner refreshArea), as the solo step's does
    onCollapse: (structure) => {
      const reach = rubbleFalloffM(structure.hw, structure.hd, structureRubbleHeightM(structure));
      const ex = Math.abs(detMath.sin(structure.yaw)) * structure.hd + Math.abs(detMath.cos(structure.yaw)) * structure.hw + reach;
      const ez = Math.abs(detMath.cos(structure.yaw)) * structure.hd + Math.abs(detMath.sin(structure.yaw)) * structure.hw + reach;
      botNavigation?.refreshArea?.(structure.cx - ex, structure.cz - ez, structure.cx + ex, structure.cz + ez);
    },
    onBlast: (x, y, z, chargeKg, sourceId) => { pendingBlasts.push(x, y, z, chargeKg); pendingBlastSources.push(sourceId ?? null); },
    // P3: no crater on hard ground (roads, bridge decks, ice), as the solo step reads it
    groundTypeAt: (x, z) => (heightField as { getGroundType?(x: number, z: number): string }).getGroundType?.(x, z) ?? 'medium',
    // the map's walls price a ram (§4.4: timber and mudbrick give sooner than masonry and concrete)
    wallMaterial: wallMaterialForStyle(architectureStyleOf(getMapConfig(String(mapId || 'verdant')))),
  });
  // physics lane (2026-10-10): a dead hull's turret flies or comes off its ring as a rigid body this authority owns
  // (sim/wreckTurrets.ts) — the deformed ground, the shard's solid records, the hulls; the rows carry its pose
  const wreckTurrets = createWreckTurrets({ seed, capacity: 64,
    gravity: 9.81 * (Number.isFinite(ruleset.gravityScale) ? ruleset.gravityScale : 1) });
  wreckTurrets.bind(createWreckEnvironment(wreckGroundSampler(heightField), staticObstacles,
    worldCollision && typeof worldCollision.getColliders === 'function' ? worldCollision.getColliders() : []));
  /** The tick's blasts (x, y, z, kg), felling their light props at the end of the step (advanceDestruction). */
  const pendingBlasts: number[] = [];
  /** Who set off each pending blast (its shooter, the dead hull), one per four numbers above (2026-10-13). */
  const pendingBlastSources: (string | null)[] = [];
  const destructionEvents: StructureStageEvent[] = [];
  const breachEvents: StructureBreachEvent[] = [];
  const craterEvents: TerrainCraterEvent[] = [];
  const trenchLines = (heightField as { assaultTrenchLines?: { sectors?: RuntimeValue; lines?: RuntimeValue } }).assaultTrenchLines;
  const placement = createMatchPlacement({
    mapId,
    // the map's own ground, as the solo step places on it (state.ts): the match's pre-placed craters (world/mapCraters.ts)
    // must not move a deployment slot (deploymentParity)
    heightField: baseHeightField, obstacles: staticObstacles, queryObstacles: worldCollision?.queryObstacles,
    anchors: matchPlacementAnchors(layout.spawns), mode: normalizedGameMode, objectiveAxisM: rulesetObjectiveAxisM(ruleset),
    // index-aligned carved sectors (null where the terrain dropped a line), exactly as the solo path passes them
    assaultLines: (trenchLines?.sectors ?? trenchLines?.lines ?? null) as never,
  });
  const nearbyObstacles: AuthoritativeObstacle[] = [];
  const obstacleIndex = new Map<AuthoritativeObstacle, number>(
    staticObstacles.map((obstacle, index) => [obstacle, index]),
  );
  const obstacleByPropIdx = new Map<number, AuthoritativeObstacle>();
  const obstacleByTreeIdx = new Map<number, AuthoritativeObstacle>();
  const pendingCrush: PendingCrush[] = [];
  const pendingCrushSet = new Set<AuthoritativeObstacle>();
  const pendingRams: PendingRam[] = [];
  const ramPairTime = new Map<string, number>();
  const bestRamPairs = new Map<string, PendingRam>();
  const activeBodyEntities: AuthoritativeEntity[] = [];
  const repairedModules: string[] = [];
  const survivingTeams: Record<Team, number> = { [TEAM_ALPHA]: 0, [TEAM_BRAVO]: 0 };

  function indexWorldObstacles(): void {
    for (const obstacle of staticObstacles) {
      if (obstacle.propIdx != null && !obstacleByPropIdx.has(obstacle.propIdx)) {
        obstacleByPropIdx.set(obstacle.propIdx, obstacle);
      }
      if (obstacle.treeIdx != null && !obstacleByTreeIdx.has(obstacle.treeIdx)) {
        obstacleByTreeIdx.set(obstacle.treeIdx, obstacle);
      }
    }
  }

  function createPlayerEntity(record: AuthoritativePlayerRecord): void {
    const id = String(record && record.id || '').trim();
    if (!id || ids.has(id)) throw new TypeError('player ids must be non-empty and unique');
    ids.add(id);
    playerRecordById.set(id, record);
    const team = normalizeTeam(record.team);
    if (team === TEAM_SPECTATOR) return;
    const spec = getSpec(String(record.specId || ''));
    if (!spec) throw new TypeError(`unknown vehicle spec: ${String(record.specId)}`);
    const preferred = spawnFor(teamIndex[team]++, team, placement, record.spawn);
    const explicit = !!record.spawn && Number.isFinite(record.spawn.x) && Number.isFinite(record.spawn.z);
    const pad = placement.spawn(preferred, id, placementTankRadius(spec), explicit);
    _spawn.set(pad.x, heightField.getHeightAt(pad.x, pad.z), pad.z);
    const state = createTankState(spec, _spawn, pad.yaw);
    const input = makeInput();
    input.aimPoint.copy(state.aimPoint);
    const combat = createCombatState(spec) as AuthoritativeCombatState;
    const bot = !!record.bot;
    const loadout = rulesetLoadout(ruleset, Array.isArray(record.equipment)
      ? record.equipment.slice() : defaultLoadoutFor(spec));
    applyEquipmentToCombat(
      combat,
      loadout,
      spec,
    );
    applyRulesetToCombat(combat, spec.gun.shells, ruleset, rulesetSeatHullScale(ruleset, team, bot));
    const consumableItems = consumableLoadoutFor(spec, bot, record.consumables);
    const consumables = createConsumableState(consumableItems, consumableTiming, combat);
    // (268, item 6) a bot's paint is the match's roll at its roster index, as the solo battle rolls it, or the roster's on
    // a resumed match; its bonus follows that paint
    const camo = !bot ? null : record.camo === 'auto' || record.camo === 'factory' ? record.camo : botCamoRoll(seed, entities.length, mapId);
    const entity: AuthoritativeEntity = {
      id,
      specId: spec.id,
      spec,
      team,
      state,
      combat,
      loadout,
      input,
      bot,
      isPlayer: !bot,
      camo,
      camoBonus: camo ? camoSelectionBonus(camo, stockCamoPatternIdFor(spec.id), mapId)
        : Number.isFinite(record.camoBonus) ? record.camoBonus : 0,
      connected: true,
      kills: 0,
      damage: 0,
      consumableItems,
      consumables,
      consumableReadyAt: consumables.readyAt,
      specialAction: createSpecialActionState(spec),
    };
    bindSpecialActionState(entity); // round 34: fixed hydraulic guns spawn with suspension aim engaged
    entities.push(entity);
    entityById.set(id, entity);
    for (let n = 0; n < 30; n++) updateTank(entity, heightField, SIM_DT);
  }

  function createPlayerEntities(): void {
    for (const record of players) createPlayerEntity(record);
  }

  indexWorldObstacles();
  createPlayerEntities();

  const spottingRaycast: (
    origin: SpottingVector3,
    direction: SpottingVector3,
    maxDistance: number,
  ) => SpottingRayHit | null = worldCollision && typeof worldCollision.raycast === 'function'
    ? (origin, direction, maxDistance) => worldCollision.raycast!(origin, direction, maxDistance)
    : (origin, direction, maxDistance) => {
      _aim.set(
        origin.x + direction.x * maxDistance,
        origin.y + direction.y * maxDistance,
        origin.z + direction.z * maxDistance,
      );
      const hitT = segmentTerrainHit(heightField, origin, _aim);
      return hitT == null ? null : { dist: hitT * maxDistance, kind: 'terrain' };
    };
  const auxiliarySmokeScreens: SmokeScreen[] = [];
  const worldConcealers = worldCollision && typeof worldCollision.getConcealment === 'function'
    ? worldCollision.getConcealment() ?? [] : [];
  let airReveal: (id: string, team: string) => boolean = () => false;
  // (268) one spotting construction for both drivers (sim/matchSpotting.ts): the solo battle builds its spotting the same way
  const spotting = createMatchSpotting({
    seed,
    getTanks: () => entities,
    alwaysVisible: !!ruleset.alwaysVisible,
    raycast: spottingRaycast,
    smokeScreens: () => auxiliarySmokeScreens,
    timeS: () => timeS,
    groundHeightAt: heightField.getHeightAt,
    concealers: worldConcealers,
    teams: [TEAM_ALPHA, TEAM_BRAVO],
    // Air Support's recon pass (the mode controller is built below; until then nothing is revealed)
    revealed: (id, team) => airReveal(id, team),
  });
  // (death-flow-275 R5) a room with no bot at its start builds the bots' grid the first time a left seat is handed to one
  let botNavigation = placement.navigation ?? (entities.some((entity) => entity.bot)
    ? preparedGround?.navigation ?? createBotNavigationGrid({
      heightField,
      queryObstacles: worldCollision?.queryObstacles || null,
      getObstacles: () => staticObstacles,
    })
    : null);

  // (268) one bot construction for both drivers (game/botConstruction.ts): the solo battle builds its bots the same way
  const botMatch: BotMatch = {
    seed,
    ruleset: () => ruleset,
    tanks: () => entities,
    spotting: () => spotting,
    mode: () => modeController,
    heightField,
    raycast: spottingRaycast,
    getObstacles: () => staticObstacles,
    queryObstacles: worldCollision?.queryObstacles || null,
    navigation: botNavigation,
  };
  const opening = createOpeningPlan(entities.filter((entity) => entity.bot), layout.spawns, layout.village ?? null,
    worldCollision?.getConcealment?.() ?? []);

  function initializeBot(entity: AuthoritativeEntity, index: number): void {
    const controller = createBotController(entity, index, playerRecordById.get(entity.id)?.difficulty || 'normal', botMatch);
    entity.aiCtl = controller;
    // the opening route's legs all at once (the solo battle's warm takes them a leg a step)
    const route = openingRoute(entity, index, { x: entity.state.pos.x, z: entity.state.pos.z }, opening, botMatch, controller);
    while (!route.next().done) { /* every leg now */ }
  }

  /**
   * (death-flow-275 R5) The seats whose players have gone, and when (battle seconds): past SEAT_BOT_GRACE_S a bot drives
   * the seat's hull (entity.bot, so it no longer counts as a living human), until its player rejoins. A migrated host
   * starts the grace over for a seat still away (the ledger is the host's own; a seat already handed over is a bot on the
   * roster it boots from).
   */
  const seatsAway = new Map<string, number>();
  const seatBots = new Set<string>();
  function handLeftSeatsToBots(): void {
    if (!seatsAway.size) return;
    for (const [id, leftAtS] of seatsAway) {
      if (timeS - leftAtS < SEAT_BOT_GRACE_S) continue;
      seatsAway.delete(id);
      const entity = entityById.get(id);
      if (!entity || entity.bot || entity.connected) continue;
      if (!botNavigation) {
        botNavigation = preparedGround?.navigation ?? createBotNavigationGrid({
          heightField, queryObstacles: worldCollision?.queryObstacles || null, getObstacles: () => staticObstacles,
        });
        botMatch.navigation = botNavigation;
      }
      entity.bot = true;
      entity.input.brake = false;
      entity.input.aimLocked = false;
      seatBots.add(id);
      initializeBot(entity, entities.indexOf(entity));
      emit('seat_bot', { id, bot: true });
    }
  }

  function initializeBots(): void {
    for (let index = 0; index < entities.length; index++) {
      const entity = entities[index]!;
      if (entity.bot) initializeBot(entity, index);
    }
  }

  initializeBots();

  let modeEventSerial = 0;
  function emit(type: string, payload: Record<string, RuntimeValue>): AuthoritativeEvent {
    if (type.startsWith('mode_')) modeEventSerial++;
    if (type === 'tank_destroyed') modeController.recordDestruction(String(payload.id),
      typeof payload.killerId==='string'?payload.killerId:null, typeof payload.source === 'string' && payload.source !== 'drone');
    if (type === 'tank_destroyed') {
      fireCredit.clear(String(payload.id)); // a wreck's fire credits no later death (death-flow-275 R8)
      recentDamage.clear(String(payload.id));
      // the turret flies (a cook-off) or comes off its ring (any other death), seeded by the kill's step on the battle clock
      // (276: the authority's own restarts at 0 on a migrated host, so a turret a replayed window threw, or any thrown
      // after a migration, flew otherwise than the old host's; a fresh match's battle clock is its own)
      const dead = entityById.get(String(payload.id));
      if (dead) wreckTurrets.launch(dead, String(payload.cause ?? ''), Math.round(battleS / SIM_DT));
    }
    if (type === 'tank_destroyed' && destruction.enabled) {
      // a cook-off or a fuel fire bursts on the structures beside the hull (never on the tanks)
      const dead = entityById.get(String(payload.id));
      if (dead) destruction.tankDeath(String(payload.cause), dead.spec.weightTons, dead.state.pos.x, dead.state.pos.y, dead.state.pos.z, dead.id);
    }
    if (pendingEvents.length >= MAX_EVENTS) pendingEvents.shift();
    const event: AuthoritativeEvent = { type, timeS, ...payload };
    // Where the hull died (ghost-crunch lane, 2026-10-02), as tank_ram and tank_impact carry theirs: a peer presents the
    // death one interpolation step from the pose it shows that frame — mid-fall, mid-slide — and its explosion, wreck
    // smoke and killcam sat 0.3–0.8 m from the authority's hull (the world-events audit's p2 fall death).
    if (type === 'tank_destroyed' && typeof payload.x !== 'number') {
      const dead = entityById.get(String(payload.id));
      if (dead) { event.x = dead.state.pos.x; event.y = dead.state.pos.y; event.z = dead.state.pos.z; }
    }
    pendingEvents.push(event);
    return event;
  }

  /**
   * World events and who caused them (2026-10-13, MP-SINCE-0930 §5b C; the repo rule: never send a hidden enemy's
   * coordinates and rely on rendering). A prop's fall, a structure's stage, a hole, a crater are world state every
   * viewer receives (the destroyed list and the destruction log carry them anyway, so rejoins and migrations stay
   * whole); how they were dealt — the rammer's heading and speed, the blow's point, the shot's bearing, the munition —
   * told every seat where a hidden tank was and which way it went. The source stays here, keyed by the event, and
   * `viewerWorldEvent` withholds those fields from a viewer whose team does not see it.
   */
  const eventSources = new WeakMap<AuthoritativeEvent, string>();
  function emitFrom(sourceId: string | null, type: string, payload: Record<string, RuntimeValue>): void {
    const event = emit(type, payload);
    if (sourceId) eventSources.set(event, sourceId);
  }

  function reviveForMode(
    tank: AuthoritativeEntity,
    spawn: MatchModeSpawn,
    healthScale = 1,
  ): void {
    _spawn.set(spawn.x, heightField.getHeightAt(spawn.x, spawn.z), spawn.z);
    tank.state = createTankState(tank.spec, _spawn, spawn.yaw);
    tank.input = makeInput();
    tank.input.aimPoint.copy(tank.state.aimPoint);
    tank.combat = createCombatState(tank.spec) as AuthoritativeCombatState;
    applyEquipmentToCombat(
      tank.combat, tank.loadout || rulesetLoadout(ruleset, defaultLoadoutFor(tank.spec)), tank.spec,
    );
    // the wave's health scale folds into the ruleset stamp (hull, damage-taken, reload, ammunition)
    applyRulesetToCombat(tank.combat, tank.spec.gun.shells, ruleset, healthScale);
    tank.consumables = createConsumableState(tank.consumableItems, consumableTiming, tank.combat);
    tank.consumableReadyAt = tank.consumables.readyAt;
    initializeAerial(tank, ruleset);
    tank.specialAction = createSpecialActionState(tank.spec);
    bindSpecialActionState(tank);
    // a fresh life: no crash of the last one carries into its first blow (sim/impact.ts, the solo step's revive too)
    resetHullCrashMemory(tank);
    // nor its fire's starter or its last attacker (death-flow-275 R7, R8: a revived hull forgets them; the solo revive too)
    fireCredit.clear(tank.id);
    recentDamage.clear(tank.id);
    // Turbo and the air spin ready (life-reset-279; Kevin 2026-11-26: Turbo starts READY on revive), the solo step's too
    resetHullModeMoves(tank);
    if (!isGunship(tank)) for (let n = 0; n < 30; n++) updateTank(tank, heightField, SIM_DT);
    // the same brain drives the new life: what it measures between ticks restarts from the hull at its spawn
    // (game/ai.ts resume, on the battle's clock; round 2 U18), so the wreck-to-spawn move is no tick of progress
    tank.aiCtl?.resume?.(battleS);
  }

  const modeController = createMatchModeController<AuthoritativeEntity>({
    mode: normalizedGameMode,
    entities,
    seed,
    placement,
    ruleset,
    revive: reviveForMode,
    setWeaponStage: setModeWeapon,
    setActive(entity, active) { entity.modeActive = active; },
    // Sword Tanks (sword-tanks-281; Main's ruling 1): a stranded hull is scuttled, and the enemy that struck it within the
    // ring-out window before its stranding began takes the kill as a ring-out (the solo step's rule: state.ts)
    strand(entity, sinceS) {
      if (entity.combat.destroyed || !ruleset.stranded) return;
      const credited = entityById.get(recentDamage.creditFor(entity.id, sinceS, ruleset.stranded.ringoutS) ?? '');
      const killer = credited && credited.team !== entity.team ? credited : null;
      entity.combat.hp = 0;
      entity.combat.destroyed = true;
      entity.combat.fire.burning = false;
      if (killer) killer.kills += 1;
      emit('tank_destroyed', { id: entity.id, killerId: killer?.id ?? entity.id, cause: killer ? 'ringout' : 'scuttle' });
    },
    terrainHeight: (x, z) => heightField.getHeightAt(x, z),
    ballFloorHeight: (x, z, previousBottomY) => bridgeBallFloor(heightField, x, z, previousBottomY),
    emit,
    // what each side has spotted (the honest hunt): the authority's own spotting, never sent anywhere
    spotting: { isSpotted: (id, side) => spotting.isSpotted(id, side) },
  });
  for (const entity of entities) {
    initializeAerial(entity, ruleset);
    if (isGunship(entity)) setModeWeapon(entity, 'gunship');
  }
  const airSupportView = modeController.airSupport;
  const _airPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, bank: 0 };
  /** Air Support's counter-air for the roof stations: the nearest enemy aircraft, and its share of a round. */
  function counterAirFor(now: () => number): NonNullable<Parameters<typeof stepRoofGun>[3]['counterAir']> {
    return {
      nearest(shooter, origin, rangeM, out, roundMps) {
        const strike = airSupportView!.aircraftWithin(shooter.team === TEAM_BRAVO ? 'bravo' : 'alpha', origin.x, origin.y, origin.z, rangeM, now());
        if (!strike) return null;
        const pose = airSupportView!.aircraftPoseOf(strike, now(), _airPose);
        // led: where the aircraft will be when the round meets it (its flight is the record's: exact)
        const leadS = detMath.hypot(pose.x - origin.x, pose.y - origin.y, pose.z - origin.z) / Math.max(1, roundMps);
        airSupportView!.aircraftPoseOf(strike, now() + leadS, _airPose);
        out.set(_airPose.x, _airPose.y, _airPose.z);
        return strike;
      },
      hit(aircraft, chance, shooter) { airSupportView!.counterAirHit(aircraft as AirStrike, chance, shooter.id, now()); },
    };
  }
  if (airSupportView) airReveal = (id, team) => airSupportView.revealed(id, team === TEAM_BRAVO ? 'bravo' : 'alpha');
  // Air Support's rounds in this authority: its entities, its spotting, its ground, its shell ids; each round is announced
  // to every viewer as a mode event (never withheld: it names the strike, not the caller)
  const airFireContext: AirSupportFireContext<AuthoritativeEntity> = {
    entities,
    isSpotted: (id, team) => spotting.isSpotted(id, team),
    teamOf: (entity) => (entity.team === TEAM_BRAVO ? 'bravo' : 'alpha'),
    terrainHeight: (x, z) => heightField.getHeightAt(x, z),
    nextId: nextAerialShellId,
    launch: (shell, strike) => {
      shells.push(shell as DamageShell);
      emit('mode_strike_round', strikeRoundPayload(shell, strike));
    },
  };
  const nextModeRouteS = { alpha: 0, bravo: 0 };

  function obstacleCandidates(
    centerX: number,
    centerZ: number,
    broadRadius: number,
  ): AuthoritativeObstacle[] {
    const near = !worldCollision?.queryObstacles ? staticObstacles : worldCollision.queryObstacles(
      centerX - broadRadius,
      centerZ - broadRadius,
      centerX + broadRadius,
      centerZ + broadRadius,
      nearbyObstacles,
    );
    // (aircraft-solid-277) a downed aircraft's wreck is a solid the hulls meet (sim/airframeVolumes.ts), after the world's
    const wrecks = modeController.airSupport?.wreckRecords();
    if (!wrecks?.length) return near;
    withWrecks.length = 0;
    for (const record of near) withWrecks.push(record);
    for (const record of wrecks) withWrecks.push(record);
    return withWrecks;
  }
  const withWrecks: AuthoritativeObstacle[] = [];

  function obstacleIsPressedThrough(
    entity: AuthoritativeEntity,
    obstacle: AuthoritativeObstacle,
    spanBottom: number,
    pushX: number,
    pushZ: number,
  ): boolean {
    const state = entity.state;
    // a pillbox yields to no press and no overrun: only a ram heavy enough, on what it has taken (sim/fortifiedCover.ts);
    // it is judged before the load from above (integ/224: a hull that comes down on a pillbox does not crush it)
    if (isFortifiedCoverRecord(obstacle)) {
      const length = detMath.hypot(pushX, pushZ);
      if (length <= 1e-9) return false;
      const closing = Math.max(0, -state.speed * (detMath.sin(state.yaw) * pushX + detMath.cos(state.yaw) * pushZ) / length);
      return fortified.ram(obstacle, entity.spec.weightTons, closing, timeS);
    }
    // a hull on it from above crushes it by its weight (world/collision.ts crushableLoadedFromAbove)
    if (crushableLoadedFromAbove(obstacle, spanBottom, (state._ride.groundV ?? 0) - state._ride.v, obstacleContactTop(),
        obstacleContactBottom())) return true;
    if (Math.abs(entity.state.speed) > (obstacle.crushMin ?? CRUSH_MIN_MPS)) return true;
    // (physics DST-02, 2026-10-17) a hull turning on the spot presses what it turns into as one driven into it does: its
    // tracks run either way (a pivoting hull set down by a yard's bench and trough was pushed off them 1.6 m, never
    // crushing them)
    if (Math.abs(entity.input.throttle || 0) <= 0.35 && Math.abs(entity.input.steer || 0) <= 0.35) return false;
    // this match's press of this hull on this record (sim/crushPress.ts, the solo step's ledger; 2026-11-02 audit M6)
    // on the battle clock (279): the ledger rides a migration, and a migrated host's own clock restarts at 0
    return crushPress.press(obstacle, entity.id, battleS, SIM_DT);
  }

  function queueCrushedObstacle(
    entity: AuthoritativeEntity,
    obstacle: AuthoritativeObstacle,
  ): void {
    if (pendingCrushSet.has(obstacle)) return;
    pendingCrushSet.add(obstacle);
    pendingCrush.push({ obstacle, entity, cause: 'ram' });
  }

  /** The contacts the first obstacle sweep found hard, swept again (collideWithObstacles). */
  const hardObstacles: AuthoritativeObstacle[] = [];

  /** Destruction: the speed share a hull keeps through a structure that yields to its ram, or null (it holds). */
  function structureYield(entity: AuthoritativeEntity, obstacle: AuthoritativeObstacle, pushX: number, pushZ: number): number | null {
    const length = detMath.hypot(pushX, pushZ);
    if (length <= 1e-9) return null;
    const state = entity.state;
    const closing = Math.max(0, -state.speed * (detMath.sin(state.yaw) * pushX + detMath.cos(state.yaw) * pushZ) / length);
    return destruction.ramThrough(obstacle, entity.spec.weightTons, closing, Math.abs(state.speed),
      state.pos.x, state.pos.y, state.pos.z, -pushX / length, -pushZ / length, entity.id);
  }

  function collideWithObstacles(
    entity: AuthoritativeEntity,
    pos: Vector3,
    outPush: Vector3,
  ): boolean {
    // the obstacle solver pushes the hull's footprint at its attitude and reads its underside there
    // (world/collision.ts hullFootprint): a hull standing on its tail is not 7 m long against a wall
    const state = entity.state;
    const foot = hullFootprint(tankContactRect(entity.spec), pos.x, pos.z, state.yaw, state.visualPitch || 0,
      state.visualRoll || 0, _obstacleFoot);
    const centerX = foot.centerX, centerZ = foot.centerZ;
    const broadRadius = detMath.hypot(foot.halfLength, foot.halfWidth) + 0.01;
    const spanTop = pos.y + tankBodyTopM(entity.spec);
    let hard = false;
    // Each record meets the hull where the records before it have pushed it (physics lane, 2026-10-03; Foundry field
    // audit), as a compound's parts already do: summed from one position, two contacts that push opposite ways (a hull
    // pivoting across a fence line, a rail under each end) each corrected the whole overlap, so the hull overshot by
    // the other's share every step and flipped from side to side until one contact won with a 0.65 m jump.
    const startX = outPush.x, startZ = outPush.z;
    let hardCount = 0;
    for (const obstacle of obstacleCandidates(centerX, centerZ, broadRadius)) {
      if (obstacle.crushed) continue;
      foot.centerX = centerX + outPush.x - startX;
      foot.centerZ = centerZ + outPush.z - startZ;
      // (the plan reject first, then the underside it costs to read: either rejects the record alone, physics stream
      // 2026-10-13, the MP stream's tick profile; the underside's plane, _underPlane, is the push's for this record alone)
      const closestX = Math.max(obstacle.min[0], Math.min(foot.centerX, obstacle.max[0]));
      const closestZ = Math.max(obstacle.min[2], Math.min(foot.centerZ, obstacle.max[2]));
      const dx = foot.centerX - closestX;
      const dz = foot.centerZ - closestZ;
      if (dx * dx + dz * dz >= broadRadius * broadRadius) continue;
      _obstacleCenter.set(foot.centerX, pos.y, foot.centerZ);
      const spanBottom = hullUndersideOver(obstacle, foot, pos.y);
      const clearBottom = foot.clearBottom;
      if (hullPassesRecordTop(obstacle, spanBottom, clearBottom)) continue;
      const beforeX = outPush.x;
      const beforeZ = outPush.z;
      const pushed = pushHullFromObstacle(
        _obstacleCenter, foot.forwardX, foot.forwardZ, foot.rightX, foot.rightZ, foot.halfLength, foot.halfWidth,
        obstacle, outPush, spanBottom, spanTop, clearBottom,
      );
      if (!pushed) continue;
      if (!obstacle.crushable || !obstacleIsPressedThrough(entity, obstacle, spanBottom, outPush.x - beforeX, outPush.z - beforeZ)) {
        // destruction (docs/DESTRUCTION.md §4.4): a structure this ram brings down yields, as a crushed prop does
        if (obstacle.structureIdx !== undefined && destruction.enabled) {
          const keep = structureYield(entity, obstacle, outPush.x - beforeX, outPush.z - beforeZ);
          if (keep !== null) {
            outPush.x = beforeX;
            outPush.z = beforeZ;
            entity._ramKeep = Math.min(entity._ramKeep ?? 1, keep);
            continue;
          }
        }
        hard = true; // a solid primitive (or a trunk too slow to fell) is a hard surface
        hardObstacles[hardCount++] = obstacle;
        if (obstacle.structureIdx !== undefined && !entity._ramRecord) entity._ramRecord = obstacle;
        continue;
      }
      outPush.x = beforeX;
      outPush.z = beforeZ;
      queueCrushedObstacle(entity, obstacle);
    }
    // a second sweep over the contacts that pushed, from where the first left the hull: contacts that meet at an angle (a
    // V of walls the hull is driven into) settle against both instead of leaving the first one's overlap behind
    for (let index = 0; index < hardCount; index++) {
      const obstacle = hardObstacles[index]!;
      foot.centerX = centerX + outPush.x - startX;
      foot.centerZ = centerZ + outPush.z - startZ;
      _obstacleCenter.set(foot.centerX, pos.y, foot.centerZ);
      const spanBottom = hullUndersideOver(obstacle, foot, pos.y);
      if (hullPassesRecordTop(obstacle, spanBottom, foot.clearBottom)) continue;
      pushHullFromObstacle(
        _obstacleCenter, foot.forwardX, foot.forwardZ, foot.rightX, foot.rightZ, foot.halfLength, foot.halfWidth,
        obstacle, outPush, spanBottom, spanTop, foot.clearBottom,
      );
    }
    hardObstacles.length = 0;
    return hard;
  }

  /** The most any hull's contact rect reaches from its root (its half-diagonal and its centre's offset), over every hull,
   * for the movement step (advanceTankMovement); Infinity outside it (no bound, no early rejection). */
  let pairReachMaxM = Infinity;
  function pairReachOf(entity: AuthoritativeEntity): number {
    const rect = tankContactRect(entity.spec);
    return detMath.hypot(rect.halfLength, rect.halfWidth) + Math.abs(rect.centerX) + Math.abs(rect.centerZ);
  }

  function collideWithEntities(
    entity: AuthoritativeEntity,
    centerX: number,
    centerZ: number,
    fx: number,
    fz: number,
    rx: number,
    rz: number,
    halfL: number,
    halfW: number,
    outPush: Vector3,
  ): void {
    // (268) one hull-pair contact for both drivers (sim/tankPairContact.ts); the movement step's bound over every hull
    // (pairReachMaxM) rejects a far hull before its rect, trig and hypot are read (the physics stream, 2026-10-13: this pair
    // loop was a fifth of the movement step)
    pushFromHulls(entity, entities, centerX, centerZ, fx, fz, rx, rz, halfL, halfW, outPush, pendingRams, pairReachMaxM);
  }

  function collideFor(
    entity: AuthoritativeEntity,
    pos: Vector3,
    _radius: number,
    outPush: Vector3,
  ): boolean {
    outPush.set(0, 0, 0);
    const contactRect = tankContactRect(entity.spec);
    const halfL = contactRect.halfLength;
    const halfW = contactRect.halfWidth;
    const yaw = entity.state.yaw;
    const fx = detMath.sin(yaw);
    const fz = detMath.cos(yaw);
    const rx = fz;
    const rz = -fx;
    const centerX = pos.x + rx * contactRect.centerX + fx * contactRect.centerZ;
    const centerZ = pos.z + rz * contactRect.centerX + fz * contactRect.centerZ;
    _contactCenter.set(centerX, pos.y, centerZ);
    const boundsPushed = pushHullInsidePlayableBounds(
      centerX, centerZ, fx, fz, rx, rz, halfL, halfW, outPush,
    );
    const obstaclesPushed = collideWithObstacles(entity, pos, outPush);
    collideWithEntities(
      entity, centerX, centerZ, fx, fz, rx, rz, halfL, halfW, outPush,
    );
    // impact physics: the movement step's blocked closing speed is priced as a crash only against a hard surface
    hardContact = boundsPushed || obstaclesPushed;
    return outPush.x !== 0 || outPush.z !== 0;
  }

  function destroyObstacle(
    obstacle: AuthoritativeObstacle | null | undefined,
    entity: AuthoritativeEntity | null,
    cause = 'ram',
    impactDirectionX?: number,
    impactDirectionZ?: number,
    impactSpeedMps?: number,
    sourceId: string | null = entity?.id ?? null,
  ): boolean {
    if (!obstacle || obstacle.crushed) return false;
    const directionSign = entity?.state ? Math.sign(entity.state.speed || 1) : 1;
    const directionX = impactDirectionX ?? (
      entity?.state ? detMath.sin(entity.state.yaw) * directionSign : 0
    );
    const directionZ = impactDirectionZ ?? (
      entity?.state ? detMath.cos(entity.state.yaw) * directionSign : 1
    );
    const speedMps = impactSpeedMps ?? (entity?.state ? Math.abs(entity.state.speed) : 0);
    const worldCrushes = !!worldCollision && typeof worldCollision.crushObstacle === 'function';
    const destroyed = worldCollision && typeof worldCollision.crushObstacle === 'function'
      ? worldCollision.crushObstacle(obstacle, directionX, directionZ, speedMps)
      : true;
    if (destroyed === false) return false;
    obstacle.crushed = true;
    const destroyedIndex = obstacleIndex.get(obstacle);
    if (typeof destroyedIndex === 'number' && Number.isSafeInteger(destroyedIndex)) {
      destroyedObstacleIndices.push(destroyedIndex);
      destroyedObstacleSet.add(destroyedIndex);
      const source = sourceId ? entityById.get(sourceId) : undefined;
      destroyedObstacleFalls.push(encodeObstacleFall(cause, directionX, directionZ));
      destroyedObstacleFallTeams.push(source && !source.combat.destroyed ? source.team : null);
      destructibleRevision++;
    }
    if (entity?.state) entity.state.speed *= obstacle.crushKeep ?? CRUSH_SPEED_KEEP;
    // a felled tree stops concealing (destruction, docs/DESTRUCTION.md §6): (round 2 U28) the world's crush fells its
    // canopy with its trunk (headlessCollisionWorld.ts crushObstacle); only a world that crushes nothing leaves it here
    if (!worldCrushes && obstacle.treeIdx != null && obstacle.shape2) fellConcealersAt(worldConcealers, obstacle.shape2.cx, obstacle.shape2.cz);
    emitFrom(sourceId, 'world_prop_destroyed', {
      obstacleIndex: destroyedIndex,
      propIdx: obstacle.propIdx,
      treeIdx: obstacle.treeIdx,
      kind: obstacle.kind || (obstacle.treeIdx != null ? 'tree' : 'prop'),
      cause,
      directionX,
      directionZ,
      speedMps,
      // What fell in any world (ghost-crunch lane, 2026-10-02): the record's box centre at its base. The index is this
      // authority's (the map's collision manifest); a peer whose world is laid out otherwise — the mobile tier's lighter
      // placements, Frontline Assault's trench works — finds its own record of the prop by this, or none.
      x: (obstacle.min[0] + obstacle.max[0]) * 0.5,
      y: obstacle.min[1],
      z: (obstacle.min[2] + obstacle.max[2]) * 0.5,
    });
    return true;
  }

  /** Destruction: a blast fells the light props within its reach (trees, fences, crates, huts), nearest first. */
  const blastCandidates: AuthoritativeObstacle[] = [];
  const blastFelled: AuthoritativeObstacle[] = [];
  function fellPropsByBlast(x: number, y: number, z: number, chargeKg: number, budget: number, sourceId: string | null = null): number {
    const radius = propFellRadiusM(chargeKg);
    if (!(radius > 0) || budget <= 0 || !worldCollision || typeof worldCollision.queryObstacles !== 'function') return 0;
    worldCollision.queryObstacles(x - radius, z - radius, x + radius, z + radius, blastCandidates);
    blastFelled.length = 0;
    for (const obstacle of blastCandidates) {
      // a pillbox takes a burst on its face as a hit (destroyShellObstacle), never a fall to a burst beside it
      if (!obstacle.crushable || obstacle.crushed || obstacle.min[1] > y + radius || isFortifiedCoverRecord(obstacle)) continue;
      const cx = (obstacle.min[0] + obstacle.max[0]) * 0.5, cz = (obstacle.min[2] + obstacle.max[2]) * 0.5;
      if (detMath.hypot(cx - x, cz - z) <= radius) blastFelled.push(obstacle);
    }
    // nearest first, then authority order: the same props fall on every run
    blastFelled.sort((a, b) => {
      const da = detMath.hypot((a.min[0] + a.max[0]) * 0.5 - x, (a.min[2] + a.max[2]) * 0.5 - z);
      const db = detMath.hypot((b.min[0] + b.max[0]) * 0.5 - x, (b.min[2] + b.max[2]) * 0.5 - z);
      return da - db || (obstacleIndex.get(a) ?? 0) - (obstacleIndex.get(b) ?? 0);
    });
    const fell = Math.min(blastFelled.length, PROP_FELL_PER_BLAST, budget);
    for (let i = 0; i < fell; i++) {
      const obstacle = blastFelled[i];
      const dx = (obstacle.min[0] + obstacle.max[0]) * 0.5 - x, dz = (obstacle.min[2] + obstacle.max[2]) * 0.5 - z;
      const length = detMath.hypot(dx, dz) || 1;
      destroyObstacle(obstacle, null, 'blast', dx / length, dz / length, 6, sourceId);
    }
    blastCandidates.length = 0;
    blastFelled.length = 0;
    return fell;
  }

  function resolvePendingCrushes(): void {
    for (const entry of pendingCrush) {
      destroyObstacle(entry.obstacle, entry.entity, entry.cause);
    }
    pendingCrush.length = 0;
    pendingCrushSet.clear();
  }

  function restoreDestroyedObstacles(indices: readonly number[], revision: number): { restored: number; unknown: number } {
    let restored = 0;
    let unknown = 0;
    for (const index of indices) {
      const obstacle = Number.isSafeInteger(index) && index >= 0 ? staticObstacles[index] : undefined;
      if (!obstacle) { unknown++; continue; }
      if (!obstacle.crushed) {
        if (worldCollision && typeof worldCollision.crushObstacle === 'function') worldCollision.crushObstacle(obstacle, 0, 1, 0);
        obstacle.crushed = true;
      }
      if (!destroyedObstacleSet.has(index)) {
        destroyedObstacleIndices.push(index); destroyedObstacleSet.add(index);
        destroyedObstacleFalls.push(OBSTACLE_FALL_NONE); destroyedObstacleFallTeams.push(null);
      }
      restored++;
    }
    destructibleRevision = Math.max(destructibleRevision, Math.floor(finite(revision, 0)), destroyedObstacleIndices.length);
    return { restored, unknown };
  }

  function ramPairKey(contact: PendingRam): string {
    return contact.a.id < contact.b.id
      ? `${contact.a.id}|${contact.b.id}` : `${contact.b.id}|${contact.a.id}`;
  }

  function collectBestRamPairs(): void {
    bestRamPairs.clear();
    for (const contact of pendingRams) {
      const key = ramPairKey(contact);
      const current = bestRamPairs.get(key);
      if (!current || contact.closing > current.closing) bestRamPairs.set(key, contact);
    }
    pendingRams.length = 0;
  }

  function ramPairCooling(key: string): boolean {
    const last = ramPairTime.get(key);
    // on the battle clock (279): the cooldown rides a migration
    return last != null && battleS - last < RAM_PAIR_COOLDOWN_S;
  }

  function recordRamDestructions(
    a: AuthoritativeEntity,
    b: AuthoritativeEntity,
    bWasDestroyed: boolean,
  ): void {
    if (!bWasDestroyed && b.combat.destroyed) {
      a.kills += 1;
      emit('tank_destroyed', { id: b.id, killerId: a.id, cause: 'ram' });
    }
    if (!a.combat.destroyed) return;
    if (!bWasDestroyed) b.kills += 1;
    emit('tank_destroyed', {
      id: a.id,
      killerId: bWasDestroyed ? null : b.id,
      cause: 'ram',
    });
  }

  /** tank_ram events whose struck hull was already a wreck: its owner took nothing live (canObserveRam). */
  const wreckRams = new WeakSet<AuthoritativeEvent>();

  function resolveRamPair(key: string, contact: PendingRam): void {
    if (ramPairCooling(key)) return;
    const { a, b } = contact;
    // impact physics: the pool splits by mass, by who brought the closing speed and by the face each hull took it on, and a
    // lethal ram reddens the struck track and the drivetrain — the solo step's one rule (sim/impact.ts resolveRamPairDamage;
    // a wreck rams nothing, and a teammate contact is reported with no damage, module hit or kill credit: 2026-11-02 audit M6)
    const dealt = resolveRamPairDamage(ruleset.physics, contact);
    if (!dealt) return;
    ramPairTime.set(key, battleS);
    const { damageA, damageB, bWasDestroyed, aModulesHit, bModulesHit } = dealt;
    const ram = emit('tank_ram', {
      aId: a.id,
      bId: b.id,
      damageA,
      damageB,
      closingMps: contact.closing,
      x: (a.state.pos.x + b.state.pos.x) * 0.5,
      y: (a.state.pos.y + b.state.pos.y) * 0.5,
      z: (a.state.pos.z + b.state.pos.z) * 0.5,
    });
    if (bWasDestroyed) wreckRams.add(ram);
    if (dealt.friendly) return;
    // Sword Tanks: a ram's blow is a blow a ring-out credits (the stranded rule reads the ledger), each way it dealt
    if (ruleset.stranded) {
      if (damageB > 0) recentDamage.record(b.id, a.id, battleS);
      if (damageA > 0) recentDamage.record(a.id, b.id, battleS);
    }
    // the lethal ram's module receipts before the destruction, as the solo step publishes them (state.ts
    // publishRamDamage) and as a crash's are (publishEntityImpact): a client sets a peer's module stage only from these
    for (const hit of aModulesHit) emit('module_state', { id: a.id, module: hit.module, state: hit.newState, source: 'ram' });
    for (const hit of bModulesHit) emit('module_state', { id: b.id, module: hit.module, state: hit.newState, source: 'ram' });
    recordRamDestructions(a, b, bWasDestroyed);
  }

  function resolvePendingRams(): void {
    if (!pendingRams.length) return;
    collectBestRamPairs();
    for (const [key, contact] of bestRamPairs) {
      // impact physics: every horizontal contact exchanges momentum — teammates and cooled-down pairs included,
      // the damage gate is separate; a roof landing already had its vertical impulse
      if (!contact.vertical) {
        exchangeRamMomentum(contact.a.state, contact.b.state, contact.nx, contact.nz,
          contact.a.spec.weightTons, contact.b.spec.weightTons, contact.vAn, contact.vBn, ruleset.physics.ramRestitution);
      }
      resolveRamPair(key, contact);
    }
  }

  /** A seat's consumables: a bot's role picks, a player's chosen items (or the default trio), within the mode's gate. */
  function consumableLoadoutFor(
    spec: AuthoritativeSpec, bot: boolean, chosen: readonly string[] | null | undefined,
  ): ConsumableId[] {
    const vehicle = { era: spec.era, role: spec.role, smoke: !!auxiliaryCapabilities(spec)?.smoke?.length };
    const gate = rulesetConsumableGate(ruleset);
    return bot ? botConsumableLoadout(vehicle, gate)
      : sanitizeConsumableLoadout(Array.isArray(chosen) ? chosen : DEFAULT_CONSUMABLE_LOADOUT, vehicle, gate);
  }

  /** A missile steered at a point is jammed when an enemy with its IR Jammer on stands there. */
  function guidanceJammed(shooter: AuthoritativeEntity, aim: Vector3 | null | undefined): boolean {
    if (!aim) return false;
    for (const tank of entities) {
      if (tank.team === shooter.team || tank.combat.destroyed) continue;
      if (jammerCovers(tank.consumables, timeS, tank.state.pos.x, tank.state.pos.z, aim.x, aim.z)) return true;
    }
    return false;
  }

  // (268) one action path for both drivers (sim/hullActions.ts): the authority's side of a hull's presses and consumables
  const actionsHost: HullActionsHost<AuthoritativeEntity> = {
    get timeS() { return timeS; },
    get battleS() { return battleS; },
    get verdict() { return !!result; },
    get consumables() { return !!ruleset.consumables; },
    rng,
    ground: heightField.getHeightAt,
    world: worldCollision,
    // (FX lane 2026-10-17) on its map's wind; the drift crosses the wire with the screen
    wind: smokeWind,
    supply: (entity, kind) => modeController.requestSupply(entity.id, kind, battleS),
    // Air Support: a call-in at the crew's aim point (the strike view's reticle)
    strike: (entity, kind) => {
      const aim = entity.input.aimPoint;
      if (aim) modeController.airSupport?.requestStrike(entity.id, kind, aim.x, aim.z, battleS);
    },
    smokeLaunched: (_entity, screen) => {
      auxiliarySmokeScreens.push(screen);
      if (auxiliarySmokeScreens.length > 84) auxiliarySmokeScreens.shift();
    },
    magazineReload: (entity, reason) => {
      if (reason === null) emit('magazine_reload', { id: entity.id });
      else emit('magazine_reload_denied', { id: entity.id, reason });
    },
    specialAction: (entity, action) => {
      emit(action.ok ? 'special_action' : 'special_action_denied', {
        id: entity.id,
        kind: action.kind,
        active: !!action.active,
        slot: action.slot ?? null,
        reason: action.reason || null,
      });
    },
    selfRighted: (entity) => { emit('tank_self_right', { id: entity.id }); },
    // (death-flow-275 R7) the crew scuttles its tank: the enemy that hurt it last within SCUTTLE_CREDIT_S has the kill
    scuttle: (entity) => {
      if (entity.combat.destroyed || entity.aerial?.kind === 'gunship') return;
      // on the battle clock (279): the ledger rides a migration, and a migrated host's own clock restarts at 0
      const credited = entityById.get(recentDamage.creditFor(entity.id, battleS, SCUTTLE_CREDIT_S) ?? '');
      const killer = credited && credited.team !== entity.team ? credited : null;
      entity.combat.hp = 0;
      entity.combat.destroyed = true;
      entity.combat.fire.burning = false;
      if (killer) killer.kills += 1;
      emit('tank_destroyed', { id: entity.id, killerId: killer?.id ?? entity.id, cause: 'scuttle' });
    },
    // turbo-spin-275: the seat's HUD starts Turbo's cooldown from its event (readyS: the cooldown it starts)
    // (thrust-boosts-279: with the nozzle a burn fires, Turbo's in flight the butt's, for a viewer's plumes)
    turboed: (entity) => { emit('tank_turbo', { id: entity.id, readyS: entity.modeTurbo?.cooldownS ?? 0, nozzle: turboNozzle(entity.state) }); },
    // flip-boost-276: and the boost's (its gap between presses), with the nozzle it fires
    airSpun: (entity) => { emit('tank_air_spin', { id: entity.id, nozzle: entity.state._boostNozzle, readyS: entity.modeAirSpin?.cooldownS ?? 0 }); },
    consumable: (entity, slot, use) => {
      if (!use) { emit('consumable_denied', { id: entity.id, slot, reason: 'RULESET' }); return; }
      if (!use.ok) {
        emit('consumable_denied', {
          id: entity.id, slot, reason: use.reason, ...(use.item ? { item: use.item } : {}),
          ...(use.remainingS !== undefined ? { remainingS: use.remainingS } : {}),
        });
        return;
      }
      emit('consumable_used', {
        id: entity.id, slot, item: use.item, cooldownS: use.cooldownS, readyAt: use.readyAt, charges: use.charges,
      });
    },
    moduleRepaired: (entity, module) => { emit('module_state', { id: entity.id, module, state: 'ok' }); },
    fireOut: (entity) => { emit('tank_fire', { id: entity.id, burning: false }); },
    engineStrained: (entity) => {
      emit('module_state', { id: entity.id, module: 'engine', state: entity.combat.modules.engine?.state ?? 'yellow' });
    },
  };

  function selectedShellForFire(
    entity: AuthoritativeEntity,
  ): AuthoritativeSpec['gun']['shells'][number] | null {
    if (entity.aerial?.kind === 'drone' && entity.aerial.active) return null;
    const combat = entity.combat;
    if (!entity.input.fire || combat.destroyed || combat.reload.t > 0) return null;
      const shellSpec = entity.spec.gun.shells[combat.shellSlot];
    if (!shellSpec) return null;
    if (selectedWeaponModuleState(combat, entity.spec.gun, shellSpec) === 'red') return null;
    if (shellSpec.guided !== true && !shellSpec.reloadGroup && combat.magazine && combat.magazine.rounds <= 0) return null;
    if (!hasAmmunition(combat, combat.shellSlot)) {
      if (!entity.bot) emit('ammo_empty', { id: entity.id, slot: combat.shellSlot });
      return null;
    }
    return shellSpec;
  }


  function selectFallbackAfterShot(
    entity: AuthoritativeEntity,
    firedSlot: number,
  ): void {
    if (hasAmmunition(entity.combat, firedSlot)) return;
    const fallbackSlot = selectFirstAvailableShell(entity.combat, entity.spec);
    if (fallbackSlot >= 0) entity.input.shellSlot = fallbackSlot;
    entity._deniedShellSlot = undefined;
    if (!entity.bot) emit('ammo_depleted', { id: entity.id, slot: firedSlot, fallbackSlot });
  }


  function emitShellFired(
    entity: AuthoritativeEntity,
    shell: DamageShell,
    shellSpec: AuthoritativeSpec['gun']['shells'][number],
    muzzle: Vector3,
    direction: Vector3,
    firedSlot: number,
    cannonMuzzle: number,
  ): void {
    emit('shell_fired', {
      shellId: shell.id,
      shooterId: entity.id,
      fireIntentSeq: entity.input.fireIntentSeq ?? null,
      shellSlot: firedSlot,
      shellType: shellSpec.type,
      shellName: shellSpec.name,
      // the mouth it left: a launcher's tube, or (round 8 Y1 s5-01) one of the gun's own mouths; -1 for a single bore
      muzzleIndex: usesLauncherMuzzles(entity.spec.gun, shellSpec)
        ? ((entity.combat.launcherCursor ?? 1) - 1) % entity.spec.gun.launcherMuzzles!.length : cannonMuzzle,
      weaponSound: shellSpec.soundProfile || entity.spec.gun.soundProfile || null,
      caliberMm: shellSpec.caliberMm,
      velocityMps: shellSpec.velocityMps,
      x: muzzle.x,
      y: muzzle.y,
      z: muzzle.z,
      dx: direction.x,
      dy: direction.y,
      dz: direction.z,
    });
  }

  function tryFire(entity: AuthoritativeEntity): void {
    const shellSpec = selectedShellForFire(entity);
    // a brain's shot a teammate drove into since its update holds, and tells it (sim/botEvents.ts, the solo step's gate too)
    if (!shellSpec || !botShotClear(entity, entity.input.aimPoint, shellSpec, entities)) return;
    const combat = entity.combat;
    // the gun's own mouth this round leaves, as the solo step chooses it (sim/launcherPolicy.ts; a gunship fires from its hull)
    const cannonMuzzle = isGunship(entity) ? -1 : nextCannonMuzzle(entity.spec.gun, shellSpec, combat);
    const gun = gunWorldPose(entity, shellSpec, cannonMuzzle);
    if (isGunship(entity)) { gun.muzzle.copy(entity.state.pos); gun.direction.copy(entity.input.aimPoint).sub(gun.muzzle).normalize(); }
    _gunDir.copy(gun.direction);
    // a yellow gun's doubled σ, the solo step's rule (sim/damage.ts gunDispersionScale; 275: left out here before)
    const sigma = computeDispersionRadM(entity.spec, entity.state, 100) / 200 * gunDispersionScale(combat);
    applyDispersion(_gunDir, sigma, rng);
    const firedSlot = combat.shellSlot;
    if (!consumeAmmunition(combat, firedSlot)) return;
    const shell: DamageShell = createShell(shellSpec, entity.id, true, gun.muzzle, _gunDir, nextShellId++);
    shell.rocket = isUnguidedRocket(entity.spec.gun, shellSpec);
    // (270) a rotary gun's rounds between full ones fly unrowed (fireCycleFloor.ts): the viewers' shell rows at the floor's density
    shell.thinned = entity.spec.gun.autoloader?.rotary === true && shellSpec.guided !== true && thinRotaryShot(entity.id, timeS);
    if (usesLauncherMuzzles(entity.spec.gun, shellSpec)) {
      combat.launcherCursor = launcherMuzzleIndex(entity.spec.gun, shellSpec, combat.launcherCursor ?? 0) + 1;
    }
    // ruleset gravity rides the shooter's stamp (Turbo Ball: 0.6 g lobs); unlimited rounds refill the channel
    shell.gravityMps2 *= Number.isFinite(entity.modeGravityScale) ? entity.modeGravityScale! : 1;
    // ... only where the entity really refills (the AC-130's escorts never do: matchRuleset rulesetUnlimitedFor)
    if (rulesetUnlimitedFor(ruleset, entity)) refillUnlimitedAmmunition(ruleset, combat, firedSlot);
    shells.push(shell);
    startPostShotReload(combat, entity.spec);
    selectFallbackAfterShot(entity, firedSlot);
    const launchScale = entity.bot ? 1 : (entity.modeRecoilLaunchScale ?? 1); // crews only, as in the solo sim
    fireRecoil(entity.state, entity.spec, shellSpec, launchScale > 1 ? { scale: launchScale, dirX: _gunDir.x, dirY: _gunDir.y, dirZ: _gunDir.z } : null);
    spotting.notifyFired(entity.id, battleS, shellSpec.caliberMm);
    // the other side's brains within earshot hear it (sim/botEvents.ts, the solo step's delivery)
    deliverShotFired(entities, entity);
    emitShellFired(entity, shell, shellSpec, gun.muzzle, _gunDir, firedSlot, cannonMuzzle);
  }

  function notifyShellHitAI(
    shooter: AuthoritativeEntity | undefined,
    target: AuthoritativeEntity | null | undefined,
    hit: HitEvent,
  ): void {
    // (the scoreboard's damage is the hull points the hits took off, the figure every readout shows: hpRemoved)
    if (shooter && hit.hpRemoved > 0) shooter.damage += hit.hpRemoved;
    // the shooter's controller hears the result, then (bot philosophy r1: a bounce is still a shot at the team) the struck
    // hull reacts and its teammates gain intel — sim/botEvents.ts, the solo step's delivery (2026-11-02 audit M6)
    deliverShellHit(entities, shooter, target, shooter?.aiCtl ? { ...hit, targetId: target?.id || null } : hit);
  }

  /**
   * A round detonating on a hull (destruction §11): its point and normal ride the first shell_hit it makes (the direct
   * hit's), so every peer raises one munition:blast where it burst, as the solo step does; splash hits carry none.
   */
  let pendingTankBlast: { shellId: number; blast: number[] } | null = null;

  function emitShellHitEvent(
    shell: DamageShell,
    hit: HitEvent,
    target: AuthoritativeEntity | null | undefined,
  ): void {
    const munition = munitionClassForShell(shell.spec);
    const chargeKg = munitionChargeKg(shell.spec, munition);
    const blast = pendingTankBlast?.shellId === shell.id && chargeKg > 0 ? pendingTankBlast.blast : null;
    if (blast) pendingTankBlast = null;
    // (ac130-fx-228) the attacker's weapons platform when not its vehicle (sim/aerialCombat.ts killSourceOf): free event JSON, absent for a
    // vehicle's own guns, so an older peer reads the same payload
    const attackerSource = supportKillSource(killSourceOf(entityById.get(shell.shooterId), shell.spec));
    // Air Support: a crew's own guns earn support points for the damage they deal (an airstrike's earn none)
    if (target) modeController.airSupport?.recordDamage(shell.shooterId, target.id, hit.hpRemoved || 0, !!attackerSource);
    emit('shell_hit', {
      ...hit,
      munition, chargeKg, ...(blast ? { blast } : {}),
      ...(attackerSource ? { attackerSource } : {}),
      shooterId: shell.shooterId,
      attackerId: shell.shooterId,
      targetName: target?.spec.name,
      targetSpecId: target?.specId,
      targetMaxHp: target?.combat.maxHp || 0,
      damage: Math.max(0, Math.round(hit.damage || 0)),
      // (free event JSON as attackerSource: an inline payload key, so the wire layout and an older peer stand)
      hpRemoved: Math.max(0, Math.round(hit.hpRemoved || 0)),
      targetHp: Math.max(0, Math.round(target?.combat.hp || 0)),
    });
  }

  function emitShellDamageState(
    target: AuthoritativeEntity | null | undefined,
    hit: HitEvent,
  ): void {
    if (!target) return;
    for (const module of hit.modulesHit || []) emit('module_state', {
      id: target.id,
      module: module.module,
      state: module.newState,
      source: 'hit',
    });
    if ((hit.hpRemoved || 0) > 0 || (hit.modulesHit?.length ?? 0) > 0) recentDamage.record(target.id, hit.attackerId, battleS);
    if (hit.fireStarted) {
      fireCredit.ignite(target.id, hit.attackerId);
      emit('tank_fire', { id: target.id, burning: true });
    }
  }

  function recordShotDestruction(
    shell: DamageShell,
    hit: HitEvent,
    shooter: AuthoritativeEntity | undefined,
    target: AuthoritativeEntity | null | undefined,
    wasDestroyed: boolean,
  ): void {
    if (!target || wasDestroyed || !target.combat.destroyed) return;
    // (death-flow-275 R9) a team or self kill is no kill: the room's tally keeps the mode's rule (matchModes.ts
    // recordDestruction scores only an enemy's death)
    if (shooter && shooter !== target && shooter.team !== target.team) shooter.kills += 1;
    // (ac130-fx-228) the kill stays the shooter's; its source names the gunship or the drone that made it
    const source = supportKillSource(killSourceOf(shooter, shell.spec));
    emit('tank_destroyed', {
      id: target.id,
      killerId: shell.shooterId,
      cause: hit.ammoRacked ? 'ammo_rack' : 'shot',
      ...(source ? { source } : {}),
    });
  }

  function recordShellHit(
    shell: DamageShell,
    hit: HitEvent,
    wasDestroyed = false,
  ): void {
    const target = hit.targetId ? entityById.get(hit.targetId) : null;
    const shooter = entityById.get(shell.shooterId);
    notifyShellHitAI(shooter, target, hit);
    emitShellHitEvent(shell, hit, target);
    emitShellDamageState(target, hit);
    recordShotDestruction(shell, hit, shooter, target, wasDestroyed);
  }

  function captureDestroyedBeforeBurst(): void {
    destroyedBeforeBurst.clear();
    for (const entity of entities) {
      destroyedBeforeBurst.set(entity.id, entity.combat.destroyed);
    }
  }

  function resolveHeImpact(
    shell: DamageShell,
    burstPoint: Vector3,
    directTarget: AuthoritativeEntity | null,
    directHits: ArmorIntersection[] | null,
  ): void {
    captureDestroyedBeforeBurst();
    const hits = resolveHeBurst(
      shell,
      burstPoint,
      entities,
      directTarget,
      directHits,
      rng,
    );
    for (const hit of hits) {
      const wasDestroyed = hit.targetId
        ? destroyedBeforeBurst.get(hit.targetId) ?? false
        : false;
      recordShellHit(shell, hit, wasDestroyed);
    }
  }

  function obstacleForWorldHit(worldHit: WorldTrace): AuthoritativeObstacle | null {
    const record = worldHit.record;
    if (record?.treeIdx != null) return obstacleByTreeIdx.get(record.treeIdx) || null;
    if (record?.propIdx != null) return obstacleByPropIdx.get(record.propIdx) || null;
    return null;
  }

  function destroyShellObstacle(shell: DamageShell, worldHit: WorldTrace): void {
    const obstacle = obstacleForWorldHit(worldHit);
    if (!obstacle?.crushable) return;
    // a pillbox stops the round and falls only to accumulated heavy damage (sim/fortifiedCover.ts), as the solo step's
    if (isFortifiedCoverRecord(obstacle) && !fortified.shellHit(obstacle, shell.spec)) return;
    // (Lane C, item 7) heavy plant: a machine-gun bullet stops on it and leaves it standing; a gun round wrecks it
    if (shellSparesStoppedRecord(obstacle, shell.spec.caliberMm)) return;
    const shotX = shell.pos.x - shell.prevPos.x;
    const shotZ = shell.pos.z - shell.prevPos.z;
    const shotLength = detMath.hypot(shotX, shotZ) || 1;
    destroyObstacle(
      obstacle,
      null,
      'shell',
      shotX / shotLength,
      shotZ / shotLength,
      shell.spec.velocityMps,
      shell.shooterId,
    );
  }

  function traceBlockingWorldShellHit(
    shell: DamageShell,
    tankHit: TankTrace | null,
    segmentLength: number,
  ): WorldTrace | null {
    _worldTraceOrigin.copy(shell.prevPos);
    let travelled = 0;
    const tankDistance = tankHit?.distance ?? Infinity;
    for (let pass = 0; pass < 32; pass++) {
      const remaining = segmentLength - travelled;
      if (remaining <= 0) return null;
      const worldHit = segmentWorldHit(
        worldCollision,
        heightField,
        _worldTraceOrigin,
        shell.pos,
      );
      if (!worldHit) return null;
      const localDistance = Math.max(0, worldHit.t * remaining);
      const distance = travelled + localDistance;
      if (distance >= tankDistance) return null;
      // A drone is an airframe, not a slug: light cover that a shell punches through stops it (it detonates there).
      if (shell.spec.tracer === 'DRONE' || !shellPassesThroughCollisionRecord(worldHit.record)) {
        worldHit.t = distance / segmentLength;
        return worldHit;
      }

      destroyShellObstacle(shell, worldHit);
      const advance = Math.min(remaining, Math.max(0.01, localDistance + 0.01));
      travelled += advance;
      _worldTraceOrigin.addScaledVector(_segmentDir, advance);
    }
    return null;
  }

  /** (aircraft-solid-277) A downed aircraft's wreck nearer along the round's path than the world's hit and the hull's stops
   *  it there, as any solid does (sim/airframeVolumes.ts: its boxes at its rest pose). */
  const _wreckNormal = new Vector3();
  function wreckOrWorldHit(shell: DamageShell, worldHit: WorldTrace | null, tankHit: TankTrace | null, segmentLength: number): WorldTrace | null {
    const wreck = modeController.airSupport?.wreckAlong(shell.prevPos, shell.pos);
    if (!wreck) return worldHit;
    if (worldHit && worldHit.t <= wreck.t) return worldHit;
    if (tankHit && tankHit.distance <= wreck.t * segmentLength) return worldHit;
    return { t: wreck.t, kind: 'prop', record: wreck.record, normal: _wreckNormal.set(wreck.nx, wreck.ny, wreck.nz) };
  }

  function emitWorldShellImpact(shell: DamageShell, worldHit: WorldTrace, craterId: number | null = null): void {
    // destruction (docs/DESTRUCTION.md §11): the round's class and charge, the structure it struck and the crater it dug,
    // for the peers' explosions and their munition:blast
    const munition = munitionClassForShell(shell.spec);
    const structureId = worldHit.record?.structureIdx;
    emit('shell_impact', {
      munition, chargeKg: munitionChargeKg(shell.spec, munition),
      ...(typeof structureId === 'number' ? { structureId } : {}),
      ...(craterId !== null ? { craterId } : {}),
      shellId: shell.id,
      shooterId: shell.shooterId,
      ...(typeof (shell as { strikeId?: number }).strikeId === 'number' ? { strikeId: (shell as { strikeId?: number }).strikeId! } : {}),
      kind: worldHit.kind,
      surfaceKind: worldHit.record?.kind || worldHit.kind,
      x: shell.pos.x,
      y: shell.pos.y,
      z: shell.pos.z,
      nx: worldHit.normal?.x || 0,
      ny: worldHit.normal?.y || 1,
      nz: worldHit.normal?.z || 0,
      // (impact-materials-269, presentation) the round's incidence, as the solo step raises it: the wire's one-byte key
      impactAngleDeg: shellIncidenceDeg(shell.vel, worldHit.normal),
      shellType: shell.spec.type,
      caliberMm: shell.spec.caliberMm,
    });
  }

  function resolveWorldShellHit(shell: DamageShell, worldHit: WorldTrace): void {
    shell.pos.lerpVectors(shell.prevPos, shell.pos, worldHit.t);
    // (air-crash-he-276) a drone meeting the ground or a building bursts as its crash round (sim/airCrash.ts)
    shell.spec = worldImpactSpec(shell.spec);
    if (isHeClass(shell.spec.type)) resolveHeImpact(shell, shell.pos, null, null);
    else shell.dead = true;
    destroyShellObstacle(shell, worldHit);
    // destruction: the struck structure takes the strike and the round's blast (docs/DESTRUCTION.md §4); a burst on
    // the ground (not on water) may dig a crater (§7, P3)
    const groundBurst = worldHit.kind === 'terrain' && !worldHit.record
      && !shellHitsWater({ heightField }, { kind: 'terrain', point: shell.pos });
    const craterId = destruction.shellWorldHit(shell.spec, worldHit.record, shell.pos.x, shell.pos.y, shell.pos.z,
      shell.pos.x - shell.prevPos.x, shell.pos.z - shell.prevPos.z, groundBurst, shell.shooterId);
    emitWorldShellImpact(shell, worldHit, craterId);
    // (aircraft-solid-277) a downed aircraft's crash round: its wreck lies where it burst, on the ground its crater left
    recordCrashWreck(shell, shell.pos.x, worldHit.kind === 'terrain' ? heightField.getHeightAt(shell.pos.x, shell.pos.z) : shell.pos.y, shell.pos.z);
  }

  function recordCrashWreck(shell: DamageShell, x: number, groundY: number, z: number): void {
    const strikeId = (shell as { strikeId?: number }).strikeId;
    if (typeof strikeId !== 'number' || shell.spec.reloadGroup !== 'air-crash') return;
    modeController.airSupport?.recordWreck(strikeId, x, groundY, z, battleS);
  }

  function knockTargetFromShell(target: AuthoritativeEntity, shell: DamageShell): void {
    const speed = detMath.hypot(shell.vel.x, shell.vel.y, shell.vel.z) || shell.spec.velocityMps || 800;
    const knock = shellKnockMps(shell.spec.caliberMm, speed, target.spec.weightTons, target.modeShellKnockScale ?? 1);
    if (knock > 0) applyShellKnock(target.state, shell.vel.x / speed, shell.vel.y / speed, shell.vel.z / speed, knock, target.modeGravityScale ?? 1);
  }

  /**
   * An armed APS charge met the round: it is spent short of the hull (no strike, no damage) and bursts off the face it was
   * meant for. The burst sits along that face's normal, never back along the round's path, so a viewer that sees the
   * struck tank but not the shooter learns no bearing (viewerShotEvent's rule).
   */
  function interceptShell(struck: AuthoritativeEntity, shell: DamageShell, hit: ArmorIntersection | undefined): void {
    shell.dead = true;
    const point = hit?.point ?? shell.pos;
    const normal = (hit as { normal?: { x: number; y: number; z: number } } | undefined)?.normal;
    const nx = normal?.x ?? 0, ny = normal?.y ?? 1, nz = normal?.z ?? 0;
    const munition = munitionClassForShell(shell.spec);
    emit('aps_intercept', {
      id: struck.id, shooterId: shell.shooterId, shellId: shell.id, munition, chargeKg: munitionChargeKg(shell.spec, munition),
      shellType: shell.spec.type, caliberMm: shell.spec.caliberMm, nx, ny, nz,
      x: point.x + nx * APS_BURST_OFFSET_M, y: point.y + ny * APS_BURST_OFFSET_M, z: point.z + nz * APS_BURST_OFFSET_M,
    });
  }

  function resolveTankShellHit(shell: DamageShell, tankHit: TankTrace): void {
    // an armed APS charge meets a missile or HEAT round from the front arc before it strikes (sim/consumableRules.ts)
    const struck = tankHit.target;
    if (apsIntercepts(struck.consumables, timeS, shell.spec, struck.state.yaw, shell.vel.x, shell.vel.z)) {
      interceptShell(struck, shell, tankHit.hits[0]);
      return;
    }
    knockTargetFromShell(tankHit.target, shell);
    const strike = tankHit.hits[0]?.point;
    if (strike) destruction.shellBurst(shell.spec, strike.x, strike.y, strike.z, shell.vel.x, shell.vel.z, shell.shooterId);
    if (strike) {
      const normal = (tankHit.hits[0] as { normal?: { x: number; y: number; z: number } }).normal;
      pendingTankBlast = { shellId: shell.id, blast: [strike.x, strike.y, strike.z, normal?.x ?? 0, normal?.y ?? 1, normal?.z ?? 0] };
    }
    try {
      if (isHeClass(shell.spec.type)) {
        const point = tankHit.hits[0]!.point;
        resolveHeImpact(shell, point, tankHit.target, tankHit.hits);
        // (aircraft-solid-277) a crash onto a hull: the wreck lies on the ground the hull stands on
        recordCrashWreck(shell, point.x, tankHit.target.state.pos.y, point.z);
        return;
      }
      const wasDestroyed = tankHit.target.combat.destroyed;
      const hit = resolveShellHit(shell, tankHit.target, tankHit.hits, rng);
      recordShellHit(shell, hit, wasDestroyed);
    } finally {
      pendingTankBlast = null;
    }
  }

  function compactLiveShells(): void {
    let live = 0;
    for (const shell of shells) {
      if (!shell.dead) shells[live++] = shell;
    }
    shells.length = live;
  }

  function stepShells(dt: number): void {
    for (const shell of shells) {
      if (shell.dead) continue;
      const shooter = entityById.get(shell.shooterId);
      if (shooter && (specialActionGuidesShell(shooter, shell) || (isGunship(shooter) && shell.spec.guided))
        && !guidanceJammed(shooter, shooter.input?.aimPoint)) {
        guideShellToward(shell, shooter.input?.aimPoint, dt);
      }
      stepShell(shell, dt);
      if (modeController.tryHitBall(shell)) continue;
      // Air Support: a round through an enemy aircraft's hit sphere is spent on it (sim/airSupport.ts tryHitAircraft)
      // (air-support-275) at the time its shooter saw the aircraft: the aircraft's run is a function of the clock, so this
      // rewind is the tanks' lag compensation for an aircraft, with no history to keep
      if (modeController.airSupport?.tryHitAircraft(shell, battleS - (shellRewind?.rewindS?.(shell) ?? 0), dt)) continue;
      // mp v2 lag compensation: the sweep and its resolution read the poses the shooter saw
      shellRewind?.begin(shell);
      try {
        resolveShellSweep(shell);
      } finally {
        shellRewind?.end(shell);
      }
    }
    compactLiveShells();
  }

  /** (2026-10-12) the light cover a round flies through before what stops it breaks (sim/shellLightCover.ts; the solo
   *  step sweeps the same): fences, crates, carts, the parked cars, nearest first, through destroyObstacle's one law. */
  const _lightCoverDir = new Vector3();
  const _lightCoverScratch: AuthoritativeObstacle[] = [];
  function breakLightCoverAlong(shell: DamageShell, stop: number): void {
    if (!worldCollision || typeof worldCollision.queryObstacles !== 'function' || shell.spec.tracer === 'DRONE') return;
    _lightCoverDir.subVectors(shell.pos, shell.prevPos);
    const length = _lightCoverDir.length();
    if (length <= 1e-9) return;
    _lightCoverDir.multiplyScalar(1 / length);
    sweepLightCover(worldCollision.queryObstacles.bind(worldCollision) as LightCoverQuery, shell.prevPos, _lightCoverDir,
      Math.min(stop, length), _lightCoverScratch as CollisionRecord[], (record) => {
        // the shooter is the blow's source (as destroyShellObstacle names it): a viewer that does not see it reads the
        // fall without the round's bearing and speed (viewerWorldEvent; 2026-11-02 audit SIDE)
        destroyObstacle(record as AuthoritativeObstacle, null, 'shell', _lightCoverDir.x, _lightCoverDir.z, shell.spec.velocityMps,
          shell.shooterId);
      });
  }

  function resolveShellSweep(shell: DamageShell): void {
    const tankHit = firstTankTrace(shell, entities);
    const segmentLength = shell.prevPos.distanceTo(shell.pos);
    const worldHit = wreckOrWorldHit(shell, traceBlockingWorldShellHit(shell, tankHit, segmentLength), tankHit, segmentLength);
    breakLightCoverAlong(shell, Math.min(segmentLength, worldHit ? worldHit.t * segmentLength : Infinity,
      tankHit ? tankHit.distance : Infinity));
    if (worldHit) {
      resolveWorldShellHit(shell, worldHit);
      return;
    }
    if (tankHit) resolveTankShellHit(shell, tankHit);
  }

  function updateVisibility(): void {
    const started = profile ? profile.clock() : 0;
    // the spotting's checks and lingers on the battle clock (275: a migrated host's goes on from the old host's, so its
    // records carry over as they are and a check that falls on a tick's edge falls on the old host's tick)
    for (const event of spotting.update(SIM_DT, battleS)) {
      emit('tank_spotted', { ...event });
      modeController.airSupport?.recordSpot(event.spotterId, event.id, battleS);
    }
    if (profile) profile.spottingMs += profile.clock() - started;
  }

  function finishMatch(nextResult: MatchResult, reason: string): void {
    result = nextResult;
    resultReason = reason;
    resultTimeS = timeS;
    // the mode controller hears the verdict it did not reach itself (audit M3): no scoring, respawns or waves in the hold
    modeController.matchEnded(nextResult, reason);
    emit('match_ended', { result, reason: resultReason });
  }

  function winnerFromScores(alpha: number, bravo: number): MatchResult {
    if (alpha === bravo) return 'draw';
    return alpha > bravo ? TEAM_ALPHA : TEAM_BRAVO;
  }

  function determineModeResult(): void {
    if (battleS < clockLimitS) return;
    const score = modeController.state.score;
    const winner = winnerFromScores(score.alpha, score.bravo);
    // a level score resolves by the ruleset: Standard rules draw, a campaign sortie is lost by the attackers
    finishMatch(winner === 'draw' && ruleset.timeout === 'defeat' ? TEAM_BRAVO : winner, 'time_limit');
  }

  function countSurvivingTeams(): void {
    survivingTeams.alpha = 0;
    survivingTeams.bravo = 0;
    for (const entity of entities) {
      if (entity.combat.destroyed) continue;
      survivingTeams[entity.team]++;
    }
  }

  function determineEliminationResult(): void {
    countSurvivingTeams();
    const alpha = survivingTeams.alpha;
    const bravo = survivingTeams.bravo;
    const eliminated = alpha === 0 || bravo === 0;
    if (!eliminated && battleS < clockLimitS) return;
    // death-flow-275 R1/R2, the solo step's law (game/state.ts applyEliminationResult): a side wiped out loses, both
    // wiped in one tick is a draw, and the clock resolves by the ruleset (a draw; a sortie timed to defeat is lost by
    // the attackers), never by the survivors' headcount
    if (eliminated) finishMatch(winnerFromScores(alpha, bravo), 'elimination');
    else finishMatch(ruleset.timeout === 'defeat' ? TEAM_BRAVO : 'draw', 'time_limit');
  }

  function determineResult(modeResult: MatchModeResult | null = null): void {
    if (result) return; // one verdict: the hold keeps stepping the mode controller, never re-finishing
    if (modeResult) {
      finishMatch(modeResult.result, modeResult.reason);
      return;
    }
    if (!modeController.usesElimination) determineModeResult();
    else determineEliminationResult();
  }

  function stepCountdown(dt: number): boolean {
    if (phase !== 'countdown') return false;
    countdownRemainingS = Math.max(0, countdownRemainingS - dt);
    for (const entity of entities) applyPlayerInput(entity, null, emit);
    if (countdownRemainingS === 0) {
      phase = 'playing';
      emit('match_started', { countdownMs: 0 });
    }
    updateVisibility();
    return true;
  }

  /** The mode route push, one for both drivers (268, sim/modeRoutePush.ts). */
  // the route push on the battle clock (275: on this host's own clock a migrated host's pushes fell a tick late at every
  // push on a tick's edge, the delay adding up: a staged attacker went in a push early or late)
  function refreshModeBotRoutes(): void {
    pushModeRoutes(entities, normalizedGameMode, ruleset, battleS, nextModeRouteS, (entity) => modeController.botTarget(entity));
  }

  // wrecks narrow streets: the bots' grid re-tests the edges round them a few times a second (the solo step too)
  const navigationWrecks: NavigationWreck[] = [];
  let navigationWreckTicks = 0;

  function updateEntityControls(
    dt: number,
    inputs: ReadonlyMap<string, AuthoritativePlayerInput | null | undefined>,
  ): void {
    if (botNavigation && navigationWreckTicks++ % 15 === 0) {
      // (aircraft-solid-277) and the aircraft wrecks' parts a hull meets
      syncNavigationWrecks(botNavigation, navigationWrecks, appendNavigationWrecks(modeController.airSupport?.wreckRecords() ?? [],
        navigationWrecks, collectNavigationWrecks(entities, navigationWrecks)));
    }
    handLeftSeatsToBots();
    // anything that reached the bots since the last flush lands before the first of them thinks (audit M7)
    applyPendingBotNews(entities);
    for (const entity of entities) {
      if (entity.modeActive === false) continue;
      if (entity.bot) {
        // the brain on the battle clock (275: a migrated host's goes on from the old host's, so the brain's windows and
        // its match-time reads, the opening push and the deployment, carry over as they are), its hull's timers on ours
        applyBotInput(entity, dt, battleS, timeS);
      } else {
        applyPlayerInput(entity, inputs.get(entity.id), emit);
      }
      applyHullActions(entity, actionsHost);
      tickHullConsumables(entity, actionsHost);
    }
    // battle endings (2026-09-25): the verdict silences every trigger — bots and humans — while the ruleset's
    // hold keeps the field alive (the solo step does the same in state.ts silenceGunsAfterVerdict)
    if (result) for (const entity of entities) entity.input.fire = false;
  }

  let movingEntity: AuthoritativeEntity | null = null;
  /** Impact physics: the last collideFor() was pushed by the map edge or a solid obstacle. */
  let hardContact = false;
  function collideMovingEntity(pos: Vector3, radius: number, out: Vector3): boolean {
    hardContact = false;
    return movingEntity ? collideFor(movingEntity, pos, radius, out) : false;
  }

  /** A crash is priced on the closing speed its contact ticks lose within this window of its first tick. */
  const IMPACT_CRASH_WINDOW_S = 0.3;
  /** A tick that loses less than this is the drive pressing against the surface, not a blow. */
  const IMPACT_TICK_MIN_MPS = 0.5;
  /** Landings slower than this are not worth an event. */
  const LANDING_EVENT_MIN_MPS = 3;

  function publishEntityImpact(
    entity: AuthoritativeEntity,
    kind: HullImpactKind,
    closingMps: number,
    result: HullImpactResult | null,
  ): void {
    emit('tank_impact', {
      id: entity.id,
      cause: kind,
      closingMps,
      damage: result?.damage ?? 0,
      destroyed: !!result?.destroyed,
      modulesHit: result?.modulesHit ?? [],
      crewHit: result?.crewHit ?? [],
      x: entity.state.pos.x, y: entity.state.pos.y, z: entity.state.pos.z,
    });
    if (!result) return;
    for (const hit of result.modulesHit) {
      emit('module_state', { id: entity.id, module: hit.module, state: hit.newState, source: 'impact' });
    }
    // self-inflicted, as a burn-out is: the hull is its own killer (no kill is credited)
    if (result.destroyed) emit('tank_destroyed', { id: entity.id, killerId: entity.id, cause: kind });
  }

  /**
   * Impact physics (owner 2026-09-25): the same pricing the solo step applies (game/state.ts resolveTankImpacts)
   * — a blocked drive against a hard surface is a crash on the accumulated closing speed, a landing is a fall on
   * the vertical closing speed; tank-on-tank pushes are the ram resolution's.
   */
  function resolveEntityImpacts(entity: AuthoritativeEntity): void {
    const state = entity.state;
    const physics = ruleset.physics;
    const impact = state.impactMps;
    const hard = impact >= IMPACT_TICK_MIN_MPS && (state.impactSource === IMPACT_SOURCE_CLIFF ||
      (state.impactSource === IMPACT_SOURCE_COLLIDER && hardContact));
    if (hard) {
      const fresh = timeS - (entity._impactAccumT ?? -1e9) > IMPACT_CRASH_WINDOW_S;
      const prior = fresh ? 0 : (entity._impactAccumMps ?? 0);
      const closing = prior + impact;
      entity._impactAccumMps = closing;
      if (fresh) entity._impactAccumT = timeS;
      const fx = detMath.sin(state.yaw), fz = detMath.cos(state.yaw);
      const faceForward = -(state.impactNx * fx + state.impactNz * fz);
      const sideSign = Math.sign(-(state.impactNx * fz - state.impactNz * fx));
      const result = resolveHullImpact({
        combat: entity.combat, massTons: entity.spec.weightTons, physics, kind: 'impact',
        closingMps: closing, priorClosingMps: prior, faceForward, sideSign, attitudeFactor: 1, rng,
      });
      if (result || (impact > 1.5 && fresh)) publishEntityImpact(entity, 'impact', closing, result);
      // destruction: the structure the hull struck takes the crash's energy (docs/DESTRUCTION.md §4.4)
      if (entity._ramRecord && state.impactSource === IMPACT_SOURCE_COLLIDER) {
        destruction.ram(entity._ramRecord, entity.spec.weightTons, closing, prior,
          state.pos.x, state.pos.y, state.pos.z, -state.impactNx, -state.impactNz, entity.id);
      }
    }
    // the fall the hull made (movement.ts fallImpactMps: the landing less the height the solver gave it, by energy)
    const landing = Number.isFinite(state.fallImpactMps) ? state.fallImpactMps : state.landingImpactMps;
    if (landing > 0) {
      // the landing's attitude is the tracks' (the attitude spring's): the posture a hull holds over them on a grade
      // (movement.ts state._hold) is no part of how it meets the ground
      const upY = detMath.cos(state._spring.pitch) * detMath.cos(state._spring.roll);
      const attitudeFactor = fallAttitudeFactor(state._spring.pitch - state._terr.pitch, state._spring.roll - state._terr.roll, upY);
      const result = resolveHullImpact({
        combat: entity.combat, massTons: entity.spec.weightTons, physics, kind: 'fall',
        closingMps: landing, priorClosingMps: 0, faceForward: 0, sideSign: 0, attitudeFactor, rng,
      });
      if (result || landing >= LANDING_EVENT_MIN_MPS) publishEntityImpact(entity, 'fall', landing, result);
    }
  }

  // round 30: hulls stand on the primitives they are above (structureSupport.ts), the same field the solo sim rides
  const _supportPose = createHullSupportPose();
  // (a world on the kernels answers the same field there: its tops and its ground in one call a sample)
  const structureSupport = worldCollision?.kernelSupportField ? worldCollision.kernelSupportField(heightField) : createStructureSupportField(heightField, {
    queryObstacles: worldCollision && typeof worldCollision.queryObstacles === 'function'
      ? worldCollision.queryObstacles.bind(worldCollision) : undefined,
    getObstacles: worldCollision && typeof worldCollision.getObstacles === 'function'
      ? worldCollision.getObstacles.bind(worldCollision) : undefined,
  });
  function advanceTankMovement(dt: number): void {
    let reach = 0;
    for (const entity of entities) if (entity.state && entity.spec) reach = Math.max(reach, pairReachOf(entity));
    pairReachMaxM = reach;
    try {
      advanceEachTankMovement(dt);
    } finally {
      pairReachMaxM = Infinity;
    }
  }
  function advanceEachTankMovement(dt: number): void {
    for (const entity of entities) {
      // wrecks keep moving (2026-09-19): applyPlayerInput already zeroes their input; readDebuffs skids them
      if (entity.modeActive === false) continue;
      if (isGunship(entity)) continue;
      movingEntity = entity;
      // the authority has no rendered contact geometry: the hull origin is its belly line (movement's default); a part
      // is a floor by the hull's underside over it, the obstacle solver's standing rule (structureSupport.ts)
      structureSupport.beginHull(entity.state.pos.x, entity.state.pos.z, entity.state.pos.y,
        hullSupportPose(entity.spec, entity.state, _supportPose));
      // Park the carrier only during ground integration; preserve held flight controls
      // for additional fixed steps when rendering slower than the simulation.
      const parking = entity.aerial?.kind === 'drone' && entity.aerial.active;
      const { throttle, steer, brake, aimLocked } = entity.input;
      if (parking) { entity.input.throttle = 0; entity.input.steer = 0; entity.input.brake = true; entity.input.aimLocked = true; }
      entity._ramRecord = null;
      entity._ramKeep = undefined;
      try { updateTank(entity, structureSupport, dt, collideMovingEntity); }
      finally { if (parking) { entity.input.throttle = throttle; entity.input.steer = steer; entity.input.brake = brake; entity.input.aimLocked = aimLocked; } }
      if (entity._ramKeep !== undefined) entity.state.speed *= entity._ramKeep;
      resolveEntityImpacts(entity);
    }
    movingEntity = null;
  }

  function queueBodyImpact(
    upper: AuthoritativeEntity,
    lower: AuthoritativeEntity,
    closing: number,
    nx = 0,
    nz = 0,
  ): void {
    // the upper hull is the aggressor of a vertical closing speed; the vertical module exchanged the impulse. The contact's
    // normal rides it, as the solo step's queueRam takes it (a lethal landing reddens the track on that side)
    pendingRams.push({ a: upper, b: lower, closing, nx, nz, vAn: -closing, vBn: 0, vertical: true });
  }

  function advanceTankContacts(dt: number): void {
    activeBodyEntities.length = 0;
    for (const entity of entities) {
      if (entity.modeActive !== false) activeBodyEntities.push(entity);
    }
    resolveTankBodyContacts(activeBodyEntities, dt, queueBodyImpact);
    resolvePendingCrushes();
    resolvePendingRams();
    if (ruleset.sword) resolveBlades(dt);
  }

  /**
   * Sword Tanks (sword-tanks-281; the moves sword-combos-283): every blade once a tick after the hulls' contacts, in roster
   * order, on the battle clock (its cooling deadlines ride a migration with it), the solo step's place and rule
   * (sim/swordBlades.ts). A move started is named (the presentation plays its path from its start); a strike is the
   * striker's damage, its module's and, lethal, its kill; a clash and a parry deal nothing; a press refused is told to its
   * own seat (a bot's never).
   */
  const bladeEvents: BladeEvent[] = [];
  function resolveBlades(dt: number): void {
    bladeEvents.length = 0;
    stepSwordBlades(entities as unknown as BladeHull[], ruleset.sword!, battleS, dt, bladeEvents);
    for (const event of bladeEvents) {
      switch (event.kind) {
        case 'move':
          emit('tank_move', { id: event.id, stance: event.stance, move: event.move, step: event.step, windupS: event.windupS,
            timeS: event.timeS });
          continue;
        case 'refused':
          if (!entityById.get(event.id)?.bot) emit('tank_sword_refused', { id: event.id, reason: event.reason });
          continue;
        case 'clash':
          emit('tank_clash', { aId: event.aId, bId: event.bId, speedMps: event.speedMps, x: event.x, y: event.y, z: event.z });
          continue;
        case 'parry':
          emit('tank_parry', { attackerId: event.attackerId, defenderId: event.defenderId, broken: event.broken,
            x: event.x, y: event.y, z: event.z });
          continue;
        case 'strike': {
          const attacker = entityById.get(event.attackerId), target = entityById.get(event.targetId);
          if (!attacker || !target) continue;
          attacker.damage += event.damage;
          recentDamage.record(target.id, attacker.id, battleS);
          emit('tank_blade', { attackerId: attacker.id, targetId: target.id, damage: event.damage, zone: event.zone,
            speedMps: event.speedMps, stance: event.stance, move: event.move, step: event.step, streak: event.streak,
            x: event.x, y: event.y, z: event.z });
          if (event.module && event.moduleState) {
            emit('module_state', { id: target.id, module: event.module, state: event.moduleState, source: 'blade' });
          }
          if (event.killed) {
            attacker.kills += 1;
            emit('tank_destroyed', { id: target.id, killerId: attacker.id, cause: 'blade' });
          }
        }
      }
    }
  }

  function advanceRollover(dt: number): void {
    // (268) one rule for both drivers (sim/rollover.ts stepBotRollovers): a bot rights itself on the timer
    stepBotRollovers(entities, dt, (entity) => { emit('tank_autoflip', { id: entity.id }); });
  }

  const auxRay = new Vector3();
  const auxContext = {
    entities,
    visible: (target: {id:string}, shooter: import('./spotting.ts').SpottingTank) => spotting.isSpotted(target.id,shooter.team, shooter),
    clear: (a:Vector3,b:Vector3) => {
      if(smokeBlocks(auxiliarySmokeScreens,a,b,timeS,heightField.getHeightAt)) return false;
      auxRay.copy(b).sub(a); const distance=auxRay.length(); auxRay.normalize();
      const hit=spottingRaycast(a,auxRay,distance); return !hit || hit.dist>=distance-.5;
    },
    // VH.15 counter-drone: the mode's rule, and the airframe's strikes kept by the authority's drone flight
    counterDrone: ruleset.counterDrone === true,
    droneHit: (carrier: AuthoritativeEntity, chance: number, shooter: AuthoritativeEntity) => {
      // (air-crash-he-276) the downed airframe falls on as its crash round: its id, so a client draws it as a falling store
      if (strikeDrone(carrier, chance)) emit('drone_down', { id: carrier.id, killerId: shooter.id, shellId: droneShellId(carrier) });
    },
    // Air Support's counter-air: the stations engage the other side's aircraft (sim/airSupport.ts)
    ...(modeController.airSupport ? { counterAir: counterAirFor(() => battleS) } : {}),
  };
  /** The shell a roof station just fired (auxiliaryShot). */
  function fireAuxiliaryShot(entity: AuthoritativeEntity): void {
    const shell:DamageShell=createShell(auxiliaryShot.shell,entity.id,!entity.bot,auxiliaryShot.origin,auxiliaryShot.direction,nextShellId++);
    shell.gravityMps2*=entity.modeGravityScale??1;shell.roofStation=true;shells.push(shell);
    spotting.notifyFired(entity.id,battleS,auxiliaryShot.shell.caliberMm);
  }
  function advanceWeapons(dt: number): void {
    for(let i=auxiliarySmokeScreens.length-1;i>=0;i--)if(timeS-auxiliarySmokeScreens[i]!.born>18)auxiliarySmokeScreens.splice(i,1);
    for (const entity of entities) {
      if (entity.modeActive === false || entity.combat.destroyed) continue;
      tickReload(entity.combat, dt);
      // Sword Tanks: blades only, no gun (the blade replaces the barrel; owner 2026-12-02)
      if (!ruleset.sword) tryFire(entity);
    }
    // the roof stations once every main gun has fired, as the solo step runs stepAuxiliarySystems after stepReloadAndFire
    // (275, driverStepParity's Mars fight): a station laid on a hull that fired this tick reads it after its recoil on both
    // drivers, and the rounds take their ids in the same order (interleaved here, the M41's shot parted the M1A1's M2)
    for (const entity of entities) {
      if (entity.modeActive === false || entity.combat.destroyed || ruleset.sword) continue;
      if (!result && stepRoofGun(entity,timeS,dt,auxContext)) fireAuxiliaryShot(entity);
      // VH.02: a multi-station vehicle's later roof stations (the M551A1 TTS's M2 beside its 30 mm), in station order
      if (!result) for (let station=1,stations=roofStationCount(entity.spec);station<stations;station++)
        if (stepRoofStation(entity,station,timeS,dt,auxContext)) fireAuxiliaryShot(entity);
    }
    stepShells(dt);
    // the phase's news (shots heard, shell results, hits) reaches the bots here, in one declared order, where the
    // callbacks always ran: before the visibility update and the mode step (audit M7; the solo step's stepShells too)
    applyPendingBotNews(entities);
  }

  function advanceFires(dt: number): void {
    fireTickAcc += dt;
    if (fireTickAcc < FIRE_TICK_S) return;
    fireTickAcc -= FIRE_TICK_S;
    for (const entity of entities) {
      if (entity.modeActive === false || entity.combat.destroyed) continue;
      const fire = tickFire(entity, rng);
      if (fire.extinguished) emit('tank_fire', { id: entity.id, burning: false });
      // (death-flow-275 R8) the crew that set the fire is the killer; a fire-cooked rack is an ammo-rack kill
      if (fire.destroyed) {
        const starter = entityById.get(fireCredit.killerOf(entity.id));
        if (starter && starter !== entity && starter.team !== entity.team) starter.kills += 1;
        emit('tank_destroyed', {
          id: entity.id,
          killerId: starter?.id ?? entity.id,
          cause: fire.ammoRacked ? 'ammo_rack' : 'fire',
        });
      }
      if (fire.extinguished || fire.destroyed) fireCredit.clear(entity.id);
    }
  }

  function advanceRepairs(dt: number): void {
    for (const entity of entities) {
      if (entity.modeActive === false) continue;
      for (const module of tickModuleRepairs(entity.combat, dt, repairedModules)) {
        emit('module_state', { id: entity.id, module, state: 'yellow', repaired: true });
      }
    }
  }

  function stepPlaying(
    dt: number,
    inputs: ReadonlyMap<string, AuthoritativePlayerInput | null | undefined>,
  ): void {
    // past the ruleset's post-verdict hold the field stands still (snapshots keep publishing the frozen state)
    if (endingHoldExpired(ruleset, resultTimeS, timeS)) return;
    timeS += dt;
    battleS += dt;
    // the match's ground on the match's clock: a collapsed structure's heap rises over RUBBLE_GROW_S (terrainDeformation)
    ground.setTime(timeS);
    refreshModeBotRoutes();
    updateEntityControls(dt, inputs);
    for (const entity of entities) stepAerial(entity, battleS, dt, nextAerialShellId, launchAerialShell, aerialWorld);
    // Air Support: the airstrikes' rounds leave on the mode's clock, into the normal shells (sim/airSupportFire.ts)
    const airSupport = modeController.airSupport;
    if (airSupport?.strikes.length) stepAirSupportFire(airSupport, battleS - dt, battleS, airFireContext);
    advanceTankMovement(dt);
    advanceTankContacts(dt);
    advanceRollover(dt);
    advanceWreckTurrets();
    advanceWeapons(dt);
    advanceFires(dt);
    advanceRepairs(dt);
    advanceDestruction();
    updateVisibility();
    determineResult(modeController.step(dt, battleS));
  }

  /** The turret bodies after the hulls moved and before any shell is traced; each hull's row reads its turret's pose. */
  const _wreckPose = new Float64Array(7);
  function advanceWreckTurrets(): void {
    wreckTurrets.step(entities);
    for (const entity of entities) {
      if (!wreckTurrets.framePose(entity.id, _wreckPose)) {
        if (entity._wreckTurret) entity._wreckTurret = null;
        continue;
      }
      const out = entity._wreckTurret ??= new Float64Array(8);
      for (let k = 0; k < 7; k++) out[k] = _wreckPose[k];
      out[7] = wreckTurrets.settled(entity.id) ? 1 : 0;
    }
  }

  /** Destruction's end of step: queued collapses swap their collision, stage events go out (every viewer). */
  function advanceDestruction(): void {
    if (destruction.enabled) {
      // the tick's blasts fell their light props, in report order (the solo step's stepDestruction alike)
      let budget = PROP_FELL_PER_TICK;
      for (let b = 0; b < pendingBlasts.length && budget > 0; b += 4) {
        budget -= fellPropsByBlast(pendingBlasts[b], pendingBlasts[b + 1], pendingBlasts[b + 2], pendingBlasts[b + 3], budget,
          pendingBlastSources[b / 4] ?? null);
      }
      pendingBlasts.length = 0;
      pendingBlastSources.length = 0;
    }
    destruction.step();
    destructionEvents.length = 0;
    destruction.drainEvents(destructionEvents);
    // (2026-10-13) the blow's source stays on the authority: it decides what a viewer that does not see it may read
    for (const { sourceId, ...event } of destructionEvents) emitFrom(sourceId ?? null, 'structure_stage', event);
    // P2: holes and section falls, after the stages of the same tick (the log's order)
    breachEvents.length = 0;
    destruction.drainBreaches(breachEvents);
    for (const { sourceId, ...event } of breachEvents) emitFrom(sourceId ?? null, 'structure_breach', event);
    craterEvents.length = 0;
    destruction.drainCraters(craterEvents);
    for (const { sourceId, ...event } of craterEvents) emitFrom(sourceId ?? null, 'terrain_crater', event);
  }

  // snapshotMeta's per-tick part (mp-scale-251): built once a tick for every viewer, never mutated by its readers
  const sharedMeta: { timeS: number; revision: number; smokeCount: number; smokeScreens: RuntimeValue[]; destroyed: number[] } = {
    timeS: -1, revision: -1, smokeCount: -1, smokeScreens: [], destroyed: [],
  };

  /** The destroyed list's falls as `viewer` may read them (none where its team may not; whole for a viewer that is no
   *  hull: a spectator, the sealed migration keyframe): a new array when the list grew, so a frame never sees one move. */
  const destroyedFallViews = new Map<string, { length: number; falls: number[] }>();
  function destroyedFallsFor(viewer: AuthoritativeEntity | undefined): number[] {
    const key = viewer ? viewer.team : '';
    let view = destroyedFallViews.get(key);
    if (!view) destroyedFallViews.set(key, view = { length: -1, falls: [] });
    if (view.length !== destroyedObstacleFalls.length) {
      const falls = new Array<number>(destroyedObstacleFalls.length);
      for (let i = 0; i < falls.length; i++) {
        const team = destroyedObstacleFallTeams[i];
        falls[i] = !viewer || team === null || team === viewer.team ? destroyedObstacleFalls[i]! : OBSTACLE_FALL_NONE;
      }
      view.falls = falls;
      view.length = falls.length;
    }
    return view.falls;
  }

  function canObserveEntity(viewer: AuthoritativeEntity | undefined, entityId: string): boolean {
    const entity = entityById.get(entityId);
    return Boolean(entity && entity.modeActive !== false &&
      (!viewer || entity.team === viewer.team || entity.combat.destroyed ||
        spotting.isSpotted(entity.id, viewer.team, viewer) ||
        // a named reveal to every viewer: the flag carrier, whose position its carried flag publishes (Main's ruling on
        // audit finding 53, 2026-11-09), so the mode state never places a hull the snapshot hides
        modeController.revealReason(entity.id) !== null));
  }

  /**
   * The one shell rule snapshot() and observeForViewer() share (improve-271 plan 014: snapshot() hid what
   * observeForViewer() sent): a viewer sees a round whose shooter is gone or observed, and every airstrike's round, which
   * flies from its aircraft or battery, never from the caller's hull (sim/airSupportFire.ts; the owner, 2026-11-05: strike
   * footprints and headings are public).
   */
  function viewerSeesShell(viewer: AuthoritativeEntity | undefined, shell: SnapshotShellSource): boolean {
    if (typeof (shell as { strikeId?: number }).strikeId === 'number') return true;
    const shooter = entityById.get(String(shell.shooterId));
    return !shooter || canObserveEntity(viewer, shooter.id);
  }

  /** The fields of a world event that say how it was dealt (withheld from a viewer that does not see the source). */
  const WITHHELD_WORLD_FIELDS: Readonly<Record<string, readonly string[]>> = Object.freeze({
    world_prop_destroyed: Object.freeze(['cause', 'directionX', 'directionZ', 'speedMps']),
    structure_stage: Object.freeze(['cause', 'munition', 'x', 'y', 'z', 'dirX', 'dirZ']),
    structure_breach: Object.freeze(['munition']),
    terrain_crater: Object.freeze(['munition']),
  });
  const withheldCopies = new WeakMap<AuthoritativeEvent, AuthoritativeEvent>();
  /**
   * The event as `viewer` may read it: whole when its source is this viewer's team, spotted by it, destroyed, or not a
   * hull of this match (a scripted or mode source); else one shared copy without WITHHELD_WORLD_FIELDS — the world
   * state it carries (which prop, which structure and stage, the hole, the crater) is unchanged, and the presentation
   * lays it with neutral values (a ram along the prop's own heading, sim/obstacleFall.ts withheldObstacleFall; the
   * structure's centre).
   */
  function viewerWorldEvent(viewer: AuthoritativeEntity | undefined, event: AuthoritativeEvent): AuthoritativeEvent {
    if (!viewer) return event;
    if (event.type === 'shell_hit') return viewerShotEvent(viewer, event);
    const fields = WITHHELD_WORLD_FIELDS[String(event.type)];
    if (!fields) return event;
    const sourceId = eventSources.get(event);
    if (!sourceId || !entityById.has(sourceId) || canObserveEntity(viewer, sourceId)) return event;
    let copy = withheldCopies.get(event);
    if (!copy) {
      copy = { ...event };
      for (const field of fields) delete (copy as Record<string, RuntimeValue>)[field];
      withheldCopies.set(event, copy);
    }
    return copy;
  }

  /** shell_hit fields that place a shooter: the shell's path length from the muzzle and the exact incoming direction
   * (security audit 2026-10-22). The pen rolls stay: a once-per-shot ±25% roll is a noisy hint, not a range. */
  const WITHHELD_SHOT_FIELDS: readonly string[] = Object.freeze(['flightDistM', 'impactLocalDir']);
  const HIT_BEARING_SECTOR = Math.PI / 4;
  /**
   * A hit as `viewer` may read it: whole when the viewer sees the shooter (or the shooter is no hull of this match);
   * else one shared copy without WITHHELD_SHOT_FIELDS whose localDir is the horizontal incoming bearing snapped to a
   * 45 degree sector — enough for the hit arc and the decal, never enough to place a hidden shooter from the struck
   * hull's pose (AGENTS.md: spotting filters before serialization).
   */
  function viewerShotEvent(viewer: AuthoritativeEntity, event: AuthoritativeEvent): AuthoritativeEvent {
    const shooterId = typeof event.shooterId === 'string' ? event.shooterId : '';
    if (!shooterId || !entityById.has(shooterId) || canObserveEntity(viewer, shooterId)) return event;
    let copy = withheldCopies.get(event);
    if (!copy) {
      copy = { ...event };
      const record = copy as Record<string, RuntimeValue>;
      for (const field of WITHHELD_SHOT_FIELDS) delete record[field];
      const dir = Array.isArray(event.localDir) ? event.localDir as number[] : null;
      if (dir && Number.isFinite(dir[0]) && Number.isFinite(dir[2]) && (dir[0] !== 0 || dir[2] !== 0)) {
        const bearing = Math.round(detMath.atan2(dir[0]!, dir[2]!) / HIT_BEARING_SECTOR) * HIT_BEARING_SECTOR;
        record.localDir = [detMath.sin(bearing), 0, detMath.cos(bearing)];
      } else {
        delete record.localDir;
      }
      withheldCopies.set(event, copy);
    }
    return copy;
  }

  /**
   * A ram as `viewer` may read it. Its two ids and its midpoint place both hulls (the midpoint less one hull's place is
   * the other's), so it goes to a hull that took it live, and otherwise only to a viewer that sees both parties. Every
   * viewer sees a wreck, so a wreck party never makes a ram observable on its own: a hidden hull shoving a wreck, its own
   * team's or the viewer's, gave that viewer its exact place (2026-11-03 review of the 2026-11-02 audit M6).
   */
  function canObserveRam(viewer: AuthoritativeEntity, event: Record<string, RuntimeValue>): boolean {
    const aId = String(event.aId ?? ''), bId = String(event.bId ?? '');
    if (viewer.id === aId || (viewer.id === bId && !wreckRams.has(event as AuthoritativeEvent))) return true;
    return canObserveEntity(viewer, aId) && canObserveEntity(viewer, bId);
  }

  /**
   * A viewer's events, for the event batch (eventsForViewer) and the snapshot's event list alike: each judged on the
   * authority's own event object, then handed as the viewer may read it (viewerWorldEvent's copy). canObserveRam's
   * wreckRams and the withheld copies key on that object, so the rule must never see a copy (round 2 Q6, 2026-11-04: the
   * snapshot judged the viewer's copies, which held only while viewerWorldEvent passed a tank_ram through unchanged).
   */
  function viewerEvents(viewer: AuthoritativeEntity | undefined): AuthoritativeEvent[] {
    const out: AuthoritativeEvent[] = [];
    for (const event of pendingEvents) if (canObserveEvent(viewer, event)) out.push(viewerWorldEvent(viewer, event));
    return out;
  }

  function canObserveEvent(viewer: AuthoritativeEntity | undefined, value: RuntimeValue): boolean {
    if (!viewer) return true;
    if (!value || typeof value !== 'object') return false;
    const event = value as Record<string, RuntimeValue>;
    const eventType = typeof event.type === 'string' ? event.type : '';
    if (eventType === 'world_prop_destroyed' || eventType.startsWith('mode_')) return true;
    // destruction: a building breaking or the ground cratering is world state every viewer receives; how it was dealt is
    // withheld from a viewer that does not see its source (viewerWorldEvent, 2026-10-13)
    if (eventType === 'structure_stage' || eventType === 'structure_breach' || eventType === 'terrain_crater') return true;
    if (eventType === 'tank_ram') return canObserveRam(viewer, event);
    // an airstrike's round bursts where its aircraft or battery put it, not where its caller stands: every viewer sees it
    if (eventType === 'shell_impact' && typeof event.strikeId === 'number') return true;
    // (a parry names its two hulls attackerId and defenderId: sword-combos-283; without them no viewer saw one)
    for (const id of [event.id, event.shooterId, event.targetId, event.killerId, event.aId, event.bId, event.attackerId, event.defenderId]) {
      if (id && canObserveEntity(viewer, String(id))) return true;
    }
    return eventType === 'match_ended';
  }

  const simulation: AuthoritativeMatch = {
    shotFeedbackVersion: 1,
    entities,
    entityById,
    requiredPeerIds: entities.filter((entity) => !entity.bot).map((entity) => entity.id),
    // the supplied (or shared) field itself; the match's own ground, the overlay on top of it, stays inside
    heightField: baseHeightField,
    get timeS() { return timeS; },
    get battleS() { return battleS; },
    get result() { return result; },
    get resultReason() { return resultReason; },
    get resultTimeS() { return resultTimeS; },
    endingHoldS: ruleset.endingHoldS,
    get phase() { return phase; },
    gameMode: normalizedGameMode,
    modeController,

    onMatchReady(): void {
      if (phase !== 'loading') return;
      phase = countdownRemainingS > 0 ? 'countdown' : 'playing';
      emit(phase === 'countdown' ? 'match_countdown' : 'match_started', {
        countdownMs: Math.round(countdownRemainingS * 1000),
      });
    },

    onPeerJoin({ peerId }: { peerId: string }): void {
      const entity = entityById.get(peerId);
      if (!entity) return;
      entity.connected = true;
      seatsAway.delete(peerId);
      // (death-flow-275 R5) the player is back: the seat's bot hands it over
      if (seatBots.delete(peerId)) {
        entity.bot = false;
        entity.aiCtl = undefined;
        emit('seat_bot', { id: peerId, bot: false });
      }
    },

    onPeerLeave({ peerId }: { peerId: string }): void {
      const entity = entityById.get(peerId);
      if (entity) {
        entity.connected = false;
        entity.input.throttle = 0;
        entity.input.steer = 0;
        entity.input.brake = true;
        entity.input.fire = false;
        entity.input.aimLocked = true;
        entity.input.actionBits = 0;
        // (death-flow-275 R5) a seat's hull waits SEAT_BOT_GRACE_S for its player, then a bot takes it
        if (!entity.bot) seatsAway.set(peerId, timeS);
      }
    },

    step({ dt, countdownElapsedS = dt, inputs }: AuthoritativeStepOptions): void {
      // battle endings (2026-09-25): the verdict no longer freezes the field on the spot — stepPlaying keeps the
      // world alive (guns silent) through the ruleset's hold and stands still once it expires
      if (Math.abs(dt - SIM_DT) > 1e-9) {
        throw new Error(`authoritative match requires ${SIM_DT}s fixed steps`);
      }
      if (!Number.isFinite(countdownElapsedS) || countdownElapsedS < 0) {
        throw new TypeError('countdown elapsed seconds must be finite and non-negative');
      }
      if (stepCountdown(countdownElapsedS)) return;
      if (phase !== 'playing') return;
      stepPlaying(dt, inputs);
    },

    get pendingEventCount(): number { return pendingEvents.length; },
    get modeEventSerial(): number { return modeEventSerial; },

    eventsForViewer(viewerId: string): AuthoritativeEvent[] {
      return viewerEvents(entityById.get(viewerId));
    },

    afterEventBroadcast(): void { pendingEvents.length = 0; },

    snapshot({
      tick,
      serverTimeMs,
      viewerId,
      ackInputSeq,
    }: AuthoritativeSnapshotOptions): WorldSnapshot {
      const viewer = entityById.get(viewerId);
      const canObserve = (_id: string, source: SnapshotEntitySource): boolean => {
        return canObserveEntity(viewer, String(source.id));
      };
      const canObserveShell = (_id: string, shell: SnapshotShellSource): boolean =>
        !(shell as DamageShell).thinned && viewerSeesShell(viewer, shell);
      return captureWorldSnapshot({
        tick,
        serverTimeMs,
        entities,
        shells,
        // filtered here, on the authority's own event objects, as the event batch is (viewerEvents)
        events: pendingEvents.length ? viewerEvents(viewer) : pendingEvents,
        viewerId,
        ackInputSeq,
        canObserve,
        canObserveShell,
        meta: simulation.snapshotMeta(viewerId),
      });
    },

    observeForViewer(viewerId, entitiesOut, shellsOut): void {
      entitiesOut.length = 0;
      shellsOut.length = 0;
      const viewer = entityById.get(viewerId);
      for (const entity of entities) {
        if (entity.id === viewerId || canObserveEntity(viewer, entity.id)) entitiesOut.push(entity);
      }
      for (const shell of shells) {
        if (shell.thinned) continue;
        if (viewerSeesShell(viewer, shell as unknown as SnapshotShellSource)) shellsOut.push(shell as unknown as SnapshotShellSource);
      }
    },

    snapshotMeta(viewerId) {
      const viewer = entityById.get(viewerId);
      // what every viewer shares, once a tick (the smoke screens' expiry, the destroyed list's copy)
      if (sharedMeta.timeS !== timeS || sharedMeta.revision !== destructibleRevision || sharedMeta.smokeCount !== auxiliarySmokeScreens.length) {
        sharedMeta.timeS = timeS;
        sharedMeta.revision = destructibleRevision;
        sharedMeta.smokeCount = auxiliarySmokeScreens.length;
        sharedMeta.smokeScreens = auxiliarySmokeScreens.filter(screen=>timeS-screen.born<=18).map(packSmokeScreen);
        sharedMeta.destroyed = destroyedObstacleIndices.slice();
      }
      return {
        phase,
        smokeScreens: sharedMeta.smokeScreens,
        // Stable presentation seed: no draw from the combat RNG stream.
        weatherSeed: seed >>> 0,
        countdownMs: Math.round(countdownRemainingS * 1000),
        battleTimeMs: Math.round(timeS * 1000),
        result,
        resultReason,
        destructibleRevision,
        destroyedObstacleIndices: sharedMeta.destroyed,
        // (round 2, U27) each listed index's fall as this viewer may read it, in the list's order
        destroyedObstacleFalls: destroyedFallsFor(viewer),
        // the destruction log (append-only; the host actor copies it when it grows)
        destructionLog: destruction.log,
        ...(viewer ? { localPrediction: capturePredictionAuthorityState(viewer) } : {}),
        ...(normalizedGameMode === 'standard' ? {} : {
          gameMode: normalizedGameMode,
          modeState: {
            ...modeController.serialize(viewerId),
            ...(ruleset.aerial === 'drone' ? {missionPayloads: entities
              .filter(entity => canObserveEntity(viewer,entity.id))
              .map(entity => ({id:entity.id,ready:!entity.aerial?.active && (entity.aerial?.cooldownS ?? 0)<=0}))} : {}),
          },
        }),
      } as Record<string, RuntimeValue>;
    },

    afterSnapshotBroadcast(): void {
      pendingEvents.length = 0;
    },

    captureModeCheckpoint() {
      // every mode carries its checkpoint: scores, respawns, the wave modes' waves, line and queue (round 2: a migrated
      // host restarted them from the beginning), the objective modes' flags, zones and ball (audit M1, 2026-11-02: a
      // hand-kept list of modes left Zone Control, Mars, CTF and Turbo Ball out, so their matches restarted at 0-0; 270's
      // Air Support rides it too: its strikes are the mode controller's)
      const flightStates: NewModeCheckpoint['flights'] = [];
      for (const entity of entities) { const flight = captureAerial(entity); if (flight) flightStates.push({ id: entity.id, flight }); }
      const pillboxes = fortified.capture();
      // the authority's own (275): its streams, clocks and the bots' last pushed targets, times from the battle clock's now
      const targets: [string, number, number][] = [];
      for (const entity of entities) {
        if (Number.isFinite(entity._modeTargetX) && Number.isFinite(entity._modeTargetZ)) targets.push([entity.id, entity._modeTargetX!, entity._modeTargetZ!]);
      }
      const host: NonNullable<NewModeCheckpoint['host']> = { atS: battleS, stream: Number.isInteger(rng.state) ? rng.state : null, fireTickS: fireTickAcc,
        routeDue: [nextModeRouteS.alpha, nextModeRouteS.bravo], targets, wreckTicks: navigationWreckTicks, spotting: spotting.capture(0) };
      // the kill credits' ledgers (death-flow-275 R7, R8; 279): absent when empty, as a fresh host's are
      const starters = fireCredit.capture(), damaged = recentDamage.capture();
      if (starters.length) host.fireStarters = starters;
      if (damaged.length) host.recentDamage = damaged;
      // and the presses under way and the ram pairs cooling (279), absent when none. Only the live ones: a press past its
      // gap starts over and a pair past its cooldown rams, as with no entry (neither ledger is pruned, and a match's every
      // pair would ride the keyframe)
      const presses = crushPress.capture((record) => obstacleIndex.get(record as AuthoritativeObstacle))
        .filter(([, , lastS]) => battleS - lastS <= CRUSH_PRESS_GAP_S);
      if (presses.length) host.crushPresses = presses;
      const cooling = [...ramPairTime].filter(([, atS]) => battleS - atS < RAM_PAIR_COOLDOWN_S);
      if (cooling.length) host.ramPairs = cooling;
      // the rounds in flight (292), a drone's airframe apart: its flight carries it
      const flown = new Set<number>();
      for (const { id, flight } of flightStates) { const shellId = flight.shell ? droneShellId(entityById.get(id)!) : null; if (shellId !== null) flown.add(shellId); }
      const inFlight = captureShells(shells, (id) => entityById.get(id), flown);
      if (inFlight.length) host.shells = inFlight;
      host.nextShellId = nextShellId;
      const placed = placement.captureRespawns();
      if (placed.length) host.respawns = placed;
      return { mode: modeController.captureCheckpoint(battleS), flights: flightStates, ...(pillboxes.length ? { fortified: pillboxes } : {}), host };
    },
    restoreModeCheckpoint(checkpoint) {
      // the authority's own first (275), its clocks the battle's as they are: the mode's restore reads the spotting (a
      // hunt's quarries when it takes up a wave's arrivals and re-plans them)
      const host = checkpoint.host;
      if (host && Number.isFinite(host.atS)) {
        if (Number.isInteger(host.stream)) rng.state = host.stream!;
        if (Number.isFinite(host.fireTickS)) fireTickAcc = Math.max(0, host.fireTickS);
        if (Array.isArray(host.routeDue) && Number.isFinite(host.routeDue[0]) && Number.isFinite(host.routeDue[1])) {
          nextModeRouteS.alpha = host.routeDue[0]; nextModeRouteS.bravo = host.routeDue[1];
        }
        for (const entry of Array.isArray(host.targets) ? host.targets : []) {
          const entity = Array.isArray(entry) ? entityById.get(entry[0]) : undefined;
          if (entity && Number.isFinite(entry[1]) && Number.isFinite(entry[2])) { entity._modeTargetX = entry[1]; entity._modeTargetZ = entry[2]; }
        }
        if (Number.isInteger(host.wreckTicks) && host.wreckTicks >= 0) navigationWreckTicks = host.wreckTicks;
        if (host.spotting) spotting.restore(host.spotting, 0);
        placement.restoreRespawns(host.respawns ?? []); // before the mode's restore, whose replays place hulls
        fireCredit.restore(host.fireStarters ?? []);
        recentDamage.restore(host.recentDamage ?? []);
        crushPress.restore(host.crushPresses ?? [], (index) => staticObstacles[index] ?? null);
        ramPairTime.clear();
        for (const entry of Array.isArray(host.ramPairs) ? host.ramPairs : []) {
          if (Array.isArray(entry) && typeof entry[0] === 'string' && Number.isFinite(entry[1])) ramPairTime.set(entry[0], entry[1]);
        }
      }
      // the mode clock stays on the battle clock (resumedAtS): the checkpoint's elapsedS is the sealed keyframe's,
      // up to a keyframe interval older than the newest frame the match resumed from
      modeController.restoreCheckpoint(checkpoint.mode);
      // the rounds in flight (292), after the mode: a Gun Game stage is the hull's gun, which a round names its shell in
      if (host?.shells) { shells.length = 0; shells.push(...restoreShells(host.shells, (id) => entityById.get(id))); }
      if (Number.isInteger(host?.nextShellId)) nextShellId = Math.max(nextShellId, host!.nextShellId!);
      for (const entry of checkpoint.flights) { const entity = entityById.get(entry.id); if (entity) restoreAerial(entity, entry.flight, nextAerialShellId, launchAerialShell); }
      if (Array.isArray(checkpoint.fortified)) fortified.restore(checkpoint.fortified);
    },
    restoreDestroyedObstacles,
    restoreDestruction(entries: readonly DestructionLogEntry[], renumber = false): { applied: number } {
      return { applied: destruction.restore(entries, renumber) };
    },
    restoreVerdict(nextResult, reason) {
      if (result || (nextResult !== TEAM_ALPHA && nextResult !== TEAM_BRAVO && nextResult !== 'draw')) return;
      result = nextResult;
      resultReason = String(reason ?? '');
      resultTimeS = timeS - ENDING_HOLD_LIMIT_S;
      modeController.matchEnded(nextResult, resultReason);
    },
    restoreWreckTurret(id, pose) {
      const entity = entityById.get(id);
      if (!entity) return false;
      const ok = wreckTurrets.restore(entity, pose);
      if (ok) {
        const out = entity._wreckTurret ??= new Float64Array(8);
        wreckTurrets.framePose(id, out);
        out[7] = wreckTurrets.settled(id) ? 1 : 0;
      }
      return ok;
    },
    restoreSmokeScreens(screens, clockShiftS) {
      let restored = 0;
      const shift = Number.isFinite(clockShiftS) ? clockShiftS : 0;
      for (const packed of screens) {
        if (!packed || typeof packed !== 'object' || !Number.isFinite(packed.born)) continue;
        const born = packed.born + shift;
        if (!(timeS - born <= SMOKE_DURATION_S)) continue;
        auxiliarySmokeScreens.push({ ...restoreSmokeScreen(packed, smokeWind), born });
        restored++;
      }
      while (auxiliarySmokeScreens.length > 84) auxiliarySmokeScreens.shift();
      return { restored };
    },
    captureWreckTurret: (id) => wreckTurrets.capture(id),
    wreckTurretDigest: () => wreckTurrets.digest(),
  };
  updateVisibility();
  return simulation;
}
