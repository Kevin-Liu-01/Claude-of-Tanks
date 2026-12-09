import { initializeAerial, stepAerial, isGunship, droneTankAlong, strikeDrone, droneShellId, killSourceOf, supportKillSource, type AerialView,
  type AerialWorldQuery, type KillSourceShell } from '../sim/aerialCombat.ts';
import { stepSwordBlades, type BladeEvent, type BladeHull, type BladeState } from '../sim/swordBlades.ts';
import type { SwordRules } from '../sim/swordRules.ts';
import { mapCraterStampsOf, stampMapCraters, type MapCraterStamp } from '../world/mapCraters.ts';
import { setModeWeapon } from '../sim/modeLoadout.ts';
import { requestAuxiliary, stepRoofGun, stepRoofStation, roofStationCount, auxiliaryShot, smokeBlocks, smokeWindForMap, type SmokeScreen } from '../sim/auxiliarySystems.ts';
import { bridgeBallFloor } from '../sim/bridgeBallSupport.ts';
import { sweepLightCover } from '../sim/shellLightCover.ts';
import { usesLauncherMuzzles, isUnguidedRocket, launcherMuzzleIndex, nextCannonMuzzle, type CannonMuzzleCursor } from '../sim/launcherPolicy.ts';
import { gunWorldPose } from '../sim/gunPose.ts';
/**
 * state.ts — legacy solo battle setup and fixed-step combat integration
 * (ARCHITECTURE.md §1.5, §2.4, §4 step 2). The typed session shell/event bus
 * live in stateCore.ts; roster and visual planning live in rosterState.ts.
 * The render loop remains in main.ts.
 */
import * as THREE from 'three';
import type { ArmorIntersection, ArmorModel } from '../sim/armor.ts';
import {
  createHullSupportPose, createStructureSupportField, hullSupportPose, type StructureSupportField,
} from '../sim/structureSupport.ts';
import type { BotNavigationGrid, BotRoutePoint } from '../sim/botRoutePlanner.ts';
import type {
  DamageGunSpec,
  DamageShell,
  DamageShellSpec,
  DamageTankSpec,
  CombatState,
  HitEvent,
} from '../sim/damage.ts';
import { createRotaryShotThinning } from '../sim/fireCycleFloor.ts';
import type {
  MovementArmorSpec,
  MovementGunSpec,
  MovementHeightField,
  MovementInput,
  MovementSpec,
  TankState,
} from '../sim/movement.ts';
import type {
  GameModeId,
  MatchModeController,
  MatchModePresentationState,
  MatchModeResult,
  MatchModeSpawn,
  ProvingRangePresentation,
} from '../sim/matchModes.ts';
// RULESETS (2026-09-14): one pure description per mode of how the sim bends — hull, damage taken,
// reload, ammunition, equipment slots, gravity, roster split and the clock (sim/matchRuleset.ts).
import {
  applyRulesetToCombat, endingHoldExpired, matchRulesetFor, refillUnlimitedAmmunition,
  rulesetObjectiveAxisM, rulesetVerdictSide,
  rulesetLoadout, rulesetSeatHullScale, SCUTTLE_CREDIT_S, rulesetUnlimitedFor, watchRulesetFor, couchRulesetFor, couchSeatSides, AIR_STRIKE_KINDS, type MatchRuleset, type RulesetPhysics, type AirSpinRules, type TurboRules, type TeamArrangement } from '../sim/matchRuleset.ts';
import { prepareWatchSeat, verdictSeat, watchViewer, type WatchSession } from './watchSeat.ts';
import { campaignRulesetInput } from './campaignOperations.ts';
import {
  DEFAULT_BRAIN_SETTINGS, readBrainSettings, readTeamArrangement, type BrainSettings,
} from './teamArrangement.ts';
// The roster plan is pure and shared with the garage boot (main.ts), which must not import this module.
import { battleRosterPlan } from './soloRosterPlan.ts';
// the dev battle hold (src/dev/battleHold.ts, __DEBUG.battleHold): bots stand, the player takes no damage, no verdict
import { battleHeld, holdRevivedBrain, stepBattleHold, undoHeldDamage } from './devBattleHold.ts';
import { createJevCommander, createJevFetchTransport, createJevSession, type JevBattleView, type JevCommander } from './jevCommander.ts';
import type { SpecialActionSpec, SpecialActionState } from '../sim/specialActionPolicy.ts';
import type { ConcealerDisc, SpottingSystem, SpottingTank } from '../sim/spotting.ts';
import type { CollisionRecord } from '../world/collision.ts';
import type { EventBus, RandomSource } from './stateCore.ts';
import type { RosterEntity, RosterGameState } from './rosterState.ts';
import type { FleetTankSpec } from '../vehicles/specContracts.ts';
import { getSpec } from '../vehicles/specs.ts';
import {
  createTankState, updateTank, fireRecoil, shotRecoilScale, computeDispersionRadM, SIM_DT,
  applyShellKnock, shellKnockMps, IMPACT_SOURCE_CLIFF, IMPACT_SOURCE_COLLIDER, releaseMovementScratch, type RecoilLaunch,
} from '../sim/movement.ts';
import {
  exchangeRamMomentum, fallAttitudeFactor, normalizeRamContact, resetHullCrashMemory, resolveHullImpact,
  resolveRamPairDamage,
  type HullImpactKind, type HullImpactResult, type RamModuleHit,
} from '../sim/impact.ts';
import {
  resolveTankBodyContacts,
} from '../sim/tankBodyContacts.ts';
import { tankBodyTopM, tankContactRect } from '../sim/tankContactShape.ts';
import { stepBotRollovers } from '../sim/rollover.ts';
import {
  createShell, stepShell, applyDispersion, guideShellToward, shellGravityMps2,
} from '../sim/ballistics.ts';
import { tankPoseFromState, traceTank, type ArmorPlateIntersection } from '../sim/armor.ts';
import {
  createCombatState, resolveShellHit, resolvePlateStrike, resolveHeBurst, tickFire, tickModuleRepairs,
  selectFirstAvailableShell, selectShell, startPostShotReload, tickReload, isHeClass,
  selectedWeaponModuleState, gunDispersionScale,
} from '../sim/damage.ts';
import { magazineIndicator } from '../sim/magazineIndicator.ts';
import * as detMath from '../sim/detMath.ts';
import { applyBotInput } from '../sim/playerInputStage.ts';
import { pushModeRoutes } from '../sim/modeRoutePush.ts';
import { applyHullActions, tickHullConsumables } from '../sim/hullActions.ts';
import { resetHullModeMoves } from '../sim/modeMoves.ts';
import type { HullActionsHost } from '../sim/hullActions.ts';
import { pushFromHulls } from '../sim/tankPairContact.ts';
import { createBotController, createOpeningPlan, openingRoute } from './botConstruction.ts';
import type { BotMatch, OpeningPlan } from './botConstruction.ts';
import type { MagazineIndicator } from '../sim/magazineIndicator.ts';
import {
  bindSpecialActionState,
  createSpecialActionState,
  specialActionGuidesShell,
} from '../sim/specialActions.ts';
import {
  consumeAmmunition,
  hasAmmunition,
  totalAmmunition,
  totalAmmunitionCapacity,
} from '../sim/ammunition.ts';
import { applyPendingBotNews, type AiOrder } from './ai.ts';
import {
  collectNavigationWrecks, createBotNavigationGrid, syncNavigationWrecks,
  type NavigationWreck,
} from '../sim/botRoutePlanner.ts';
import {
  createHullFootprint, crushableLoadedFromAbove, hullFootprint, obstacleContactBottom, obstacleContactTop,
  hullPassesRecordTop, hullUndersideOver, pushHullFromObstacle,
  shellPassesThroughCollisionRecord, shellSparesStoppedRecord,
  type HullFootprint, type HullFootprintRect,
} from '../world/collision.ts';
import { pushHullInsidePlayableBounds } from '../world/battlefieldBounds.ts';
import { getStoredDifficulty } from './storedDifficulty.ts';
// SPOTTING WIRING: concealment/spotting sim + camo-paint bonus source
import { camoSelectionBonus } from '../sim/camoPaint.ts';
import { hullReachM, shellMayReachHull } from '../sim/shellHullReach.ts';
import { stockCamoPatternIdFor } from '../vehicles/camoPolicy.ts';
import type { BotCamo } from '../sim/camoPaint.ts';
import { createMatchSpotting } from '../sim/matchSpotting.ts';
import { createCrushPressLedger, type CrushPressLedger } from '../sim/crushPress.ts';
import { botShotClear, deliverShellHit, deliverShotFired } from '../sim/botEvents.ts';
import { getMultiplayerCamoSelection, setCamoOverride, clearCamoOverrides, applyCamoPatterns } from '../vehicles/materials.ts';
// EQUIPMENT SYSTEM (game/equipment.ts): per-tank loadouts — the player's
// persisted picks, per-role AI defaults, and the equipMults record the
// damage/movement/repair hooks read off CombatState.
import {
  loadEquipment as loadEquipmentCatalog, applyEquipmentToCombat, defaultLoadoutFor,
} from './equipment.ts';
import { mulberry32 } from './stateCore.ts';
import { createShotCadence, shotShakeScale } from './shotCadence.ts';
import { createMatchModeController, normalizeGameMode } from '../sim/matchModes.ts';
import { classifyShellSurface, shellHitsWater, shellIncidenceDeg } from '../sim/shellSurface.ts';
import { createDestructionMatch, resetStructureRecords, type DestructionMatch } from '../sim/destructionMatch.ts';
import { createFortifiedCoverLedger, isFortifiedCoverRecord, type FortifiedCoverLedger } from '../sim/fortifiedCover.ts';
import { createFireCredit, createRecentDamage, fireDeathCause, type FireCredit, type RecentDamage } from '../sim/fireCredit.ts';
import {
  createWreckEnvironment, createWreckTurrets, wreckGroundSampler, type WreckTurrets,
} from '../sim/wreckTurrets.ts';
import { appendNavigationWrecks } from '../sim/airframeVolumes.ts';
import type { RigidEnvironment } from '../sim/rigidBody.ts';
import {
  DESTRUCTION_BUS_EVENTS, type StructureBreachEvent, type StructureStageEvent, type TerrainCraterEvent,
} from '../sim/destructionEvents.ts';
import { architectureStyleOf, wallMaterialForStyle } from '../sim/structureMaterial.ts';
import { getMapConfig } from '../world/maps/index.ts';
import {
  FUEL_CHARGE_KG, PROP_FELL_PER_BLAST, PROP_FELL_PER_TICK, cookOffChargeKg, munitionBlastEventFor, propFellRadiusM,
} from '../sim/munitionBlast.ts';
import {
  createDeformedHeightField, createTerrainDeformation, rubbleFalloffM, type TerrainDeformation,
} from '../sim/terrainDeformation.ts';
import { structureRubbleHeightM } from '../sim/structureDamage.ts';
import { fellConcealersAt, restoreConcealers } from '../sim/spotting.ts';
import { createMatchPlacement, matchPlacementAnchors, placementTankRadius, type MatchPlacement } from '../sim/matchPlacement.ts';
// the proving ground (v2 progression, 2026-10-17): the range laid out on the battlefield, its marks, card and target drive
import {
  clearProvingMarks, driveProvingTarget, noteProvingHit, planSoloProvingRange, provingRangePresentation, provingSpawn,
} from './provingRange.ts';
import { TRAINING_RULES, TRAINING_SKIRMISH_CUE, planTrainingRange, trainingRulesFor, trainingRespawns, trainingActor, trainingArcAllows, trainingArcDwellMet, trainingSightFraction, trainingSkirmishSide, trainingTraverse, trainingVolleyAim, trainingVolleyFires } from '../sim/trainingGround.ts';
import { trainingThreatVerdicts } from '../sim/trainingThreat.ts';
import { trainingExposure } from '../sim/trainingSight.ts';
import type { PenVerdict } from '../sim/penVerdict.ts';
import { provingPlateIndex, provingPlateStrike, type ProvingMark, type ProvingPatrolState, type ProvingRangeLayout } from '../sim/provingGround.ts';
import {
  APS_BURST_OFFSET_M, type ConsumableId, type ConsumableState,
} from '../sim/consumableRules.ts';
import {
  createSoloConsumables, soloApsIntercepts, soloGuidanceJammed, 
} from './soloConsumables.ts';
import { beginCouchSession, endCouchSession, type CouchBattle, type CouchSession } from './couchSeats.ts';
import { modeEndReport } from '../sim/modeEndReport.ts';
import { AIR_STRIKE_BITS } from '../sim/playerActions.ts';
import { stepAirSupportFire, strikeRoundPayload, type AirSupportFireContext } from '../sim/airSupportFire.ts';
import { worldImpactSpec } from '../sim/airCrash.ts';
import type { AirStrike } from '../sim/airSupport.ts';
import { FRAME_STAGE, frameStages } from './stateCore.ts';
import {
  soloBotCamo,
  soloMatchSeed,
  SOLO_MATCH_SEED,
  ensureTankVisual,
  pickBattleParticipants,
  pickNationalBattle,
  rememberBattleBots,
  seatRecordedRoster,
  splitBattleAllies,
  type BattleTeamNations,
  type RecordedRosterSeat,
} from './rosterState.ts';
import { turboNozzle } from '../sim/hullFlight.ts';
export { createBus, createGameState, mulberry32 } from './stateCore.ts';
export { soloRosterPlan } from './soloRosterPlan.ts';

type TeamId = 'player' | 'enemy';
type Vec3Tuple = [number, number, number];
type Waypoint = BotRoutePoint;

interface SoloGunSpec extends MovementGunSpec, DamageGunSpec {
  shells: DamageShellSpec[];
  muzzles?: readonly { x?: number; y?: number; z?: number }[];
  soundProfile?: string;
  primaryGuided?: boolean;
}

type SoloArmorSpec = ArmorModel & MovementArmorSpec & {
  boundingRadiusM: number;
};

type SoloSpec = FleetTankSpec & Omit<MovementSpec, 'gun' | 'armor'> &
  Omit<DamageTankSpec, 'gun' | 'armor' | 'dims'> &
  Omit<SpecialActionSpec, 'gun'> & {
    id: string;
    name: string;
    dims: MovementSpec['dims'];
    gun: SoloGunSpec;
    armor: SoloArmorSpec;
  };

interface SoloCombatState extends CombatState, CannonMuzzleCursor {}

interface SoloInput extends MovementInput {
  throttle: number;
  steer: number;
  brake: boolean;
  fire: boolean;
  aimLocked: boolean;
  shellSlot: number;
  aimPoint: THREE.Vector3;
  actionBits: number;
}

interface SoloVisual {
  specId: string;
  root: THREE.Object3D;
  setVisible(visible: boolean): void;
  syncFromState(state: TankState): void;
  resetDestroyed?(): void;
  dispose(): void;
  gunMuzzleWorld(out: THREE.Vector3, muzzleIndex?: number, guided?: boolean): void;
  gunDirWorld(out: THREE.Vector3, muzzleIndex?: number, launcher?: boolean): void;
  gunPivotWorld(out: THREE.Vector3): void;
  turretTopWorld(out: THREE.Vector3): void;
  recoilKick(amount?: number, scale?: number, muzzleIndex?: number, guided?: boolean): void;
  setDestroyed(options: { pop: boolean }): void;
}

interface SoloAiController {
  update(dt: number, timeS: number): void;
  setWaypoints(points: Waypoint[], options?: { loop?: boolean }): void;
  notifyShellResult(event: SoloHitEvent): void;
  notifyUnderFire?(shooter: SoloEntity, info?: { selfHit?: boolean; damaging?: boolean; kind?: string }): void;
  notifyEnemyFired?(shooter: SoloEntity): void;
  /** Jev commander (2026-09-25): the live target and mode the team document reads, and the order it applies. */
  readonly targetId?: string | null;
  readonly state?: string;
  setOrder?(order: AiOrder | null): void;
  /** Apply what reached the brain since its last update (ai.ts applyPendingBotNews; audit M7). */
  applyPendingNews?(): void;
  /** Hand the hull back (a revive's new life; Watch mode's Leave through watchSeat.ts): ai.ts resume (round 2 U18). */
  resume?(timeS?: number, firstShellId?: number): void;
}

interface ReloadPresentationEvent {
  t: number;
  total: number;
  progress: number;
  kind: string;
  caliberMm: number;
  magazineRounds: number;
  magazineCapacity: number;
  done: boolean;
}

type SoloPooledEntity = Omit<RosterEntity,
  'spec' | 'team' | 'state' | 'combat' | 'specialAction' | 'input' | 'visual' |
  'aiCtl'> & {
    spec: SoloSpec;
    team: TeamId;
    state: TankState | null;
    combat: SoloCombatState | null;
    specialAction: SpecialActionState | null;
    input: SoloInput;
    visual: SoloVisual | null;
    aiCtl: SoloAiController | null;
    /** The consumable in each slot, kept across lives (game/soloConsumables.ts). */
    consumableItems?: ConsumableId[];
    /** This life's consumable cooldowns, charges and timed effects. */
    consumables?: ConsumableState;
    /** consumables.readyAt itself, the field the bots' support chooser reads. */
    consumableReadyAt?: number[];
    bot?: boolean;
    /** Jev commander (2026-09-25): who commands this bot this battle (the HUD roster tags 'jev'). */
    brain?: 'classic' | 'jev';
    aerial?: AerialView;
    modeActive?: boolean;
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
    modePhysics?: RulesetPhysics | null;
    equip?: string[];
    /** Its paint's spotting bonus for this battle (sim/matchSpotting.ts), stamped by createBattleSpotting. */
    camoBonus?: number;
    /** A bot's paint this battle (game/rosterState.ts soloBotCamo: the authority's roll on a random roster); null for the
     * player, who wears its saved selection. */
    camo?: BotCamo | null;
    _openingRoute?: Waypoint[] | null;
    _lastImpactT?: number;
    /** Impact physics: closing speed already priced in the crash that is still resolving, and when it last grew. */
    _impactAccumMps?: number;
    _impactAccumT?: number;
    /** Destruction: the structure record this hull met hard this tick (a crash prices a ram on it). */
    _ramRecord?: CollisionRecord | null;
    /** What the hull last struck hard this step (a record kind, 'structure', 'cliff'): the crash's sound (audio). */
    _struckKind?: string | null;
    /** The building it struck (its structureIdx), when it struck one: the crash sounds of its walls (audio, presentation only). */
    _struckStructure?: number | null;
    /** Destruction: the share of its speed the hull keeps after rammed structures yielded this tick. */
    _ramKeep?: number;
    _modeTargetX?: number;
    _modeTargetZ?: number;
    _reloadEvent?: ReloadPresentationEvent;
    _repairedModules?: string[];
    /** Proving ground: the mark this target hull stands on (null for every other seat) and its patrol direction. */
    _provingMark?: ProvingMark | null;
    _provingPatrol?: ProvingPatrolState | null;
  };

type SoloEntity = Omit<SoloPooledEntity, 'state' | 'combat' | 'specialAction'> & {
  state: TankState;
  combat: SoloCombatState;
  specialAction: SpecialActionState;
};

interface SoloHitEvent extends HitEvent {
  timeS?: number;
  attackerName?: string;
  attackerSpecId?: string;
  /** (ac130-fx-228) the attacker's weapons platform when it is not the vehicle itself (sim/aerialCombat.ts killSourceOf) */
  attackerSource?: 'ac130' | 'drone' | 'strafe' | 'bomb' | 'missile' | 'artillery';
  targetName?: string;
  targetSpecId?: string;
  targetMaxHp?: number;
}

interface KillcamRecorder {
  onShellHit(event: SoloHitEvent, target: SoloPooledEntity | null): void;
  onRam(event: SoloRamEvent, a: SoloEntity, b: SoloEntity): void;
  recordSimStep(game: SoloGameState): void;
}

interface EngineContext {
  scene: THREE.Scene;
}

interface ModeEvent {
  type: string;
  payload: object;
}

interface SoloGameState extends Omit<RosterGameState, 'allTanks' | 'tankById' | 'tanks' | '_engineCtx'> {
  allTanks: SoloPooledEntity[];
  tankById: Map<string, SoloPooledEntity>;
  tanks: SoloEntity[];
  _engineCtx: EngineContext;
  shells: DamageShell[];
  nextShellId: number;
  aerialCallbacks?: { nextId: () => number; launch: (shell: SoloGameState["shells"][number]) => void };
  timeS: number;
  /** Fixed steps run this battle (replay-system-275): a recording's rows and a replay's seek are keyed by it. */
  tick: number;
  fireTickAcc: number;
  combatRng: RandomSource;
  /** The battle's seed (resetBattleSession, rosterState soloMatchSeed): every stream of it, the mode's and the wreck turrets' too. */
  matchSeed?: number;
  result: 'victory' | 'defeat' | 'draw' | null;
  resultReason: string | null;
  resultTimeS: number | null;
  gameMode: GameModeId;
  matchModeState: MatchModePresentationState | null;
  matchModeController: MatchModeController<SoloEntity> | null;
  modeEvents: ModeEvent[];
  /** Sword Tanks' stranded hulls scuttled in this step's mode controller, announced once it returns (stepMatchMode). */
  _strandedDeaths?: { ent: SoloEntity; killerId: string; cause: 'ringout' | 'scuttle' }[];
  ruleset: MatchRuleset;
  campaignOperationId: string | null;
  player: SoloEntity | null;
  spotting: SpottingSystem | null;
  auxiliarySmokeScreens?: SmokeScreen[];
  /** Each bot's opening route, a leg a step (game/botConstruction.ts openingRoute; prepareNextOpeningRoute advances the oldest). */
  openingRouteJobs: Array<Iterator<void, void, void>>;
  mapId: string;
  killcam?: KillcamRecorder | null;
  /** The next mode route push per side (sim/modeRoutePush.ts; the doctrine's routeRefreshS). */
  _nextModeRouteS?: { alpha: number; bravo: number };
  /** TEAM NATIONS: this battle's record (the countries, the fills) and MONO's allied seats (chooseBattleAllies). */
  teamNations?: BattleTeamNations | null;
  _nationalAllyIds?: Set<string> | null;
  /** Jev commander (2026-09-25): the brain setting this battle was set up with and the commander, when Jev's. */
  brains?: BrainSettings;
  jev?: JevCommander | null;
  _jevView?: JevBattleView | null;
  _ramPairT?: Map<string, number>;
  /** The crush press this battle's hulls have put on the records they turn or drive into (sim/crushPress.ts). */
  _crushPress?: CrushPressLedger | null;
  /** The bots' navigation grid for this battle and its wreck footprints (synced like the authority's). */
  _botNavigation?: Readonly<BotNavigationGrid> | null;
  /** The battle's obstacle query for its step (simObstacleQuery) and the world it was made for (stepObstacleQuery). */
  _obstacleQuery?: SoloWorld['queryObstacles'] | null;
  _obstacleWorld?: SoloWorld | null;
  /** The hulls' support field on that world for this battle: its kernels' or the TypeScript's, chosen at setup. */
  _supportField?: StructureSupportField | null;
  _navigationWrecks?: NavigationWreck[];
  _navigationWreckTicks?: number;
  /** A training battle's cued shooters (273): each actor's scene name and the battle time its scene cued it at. */
  _trainingCues?: Map<string, number>;
  /** A slow-turret shooter's laid gun (S13): each actor's scene name and the yaw its gun points along (rad). */
  _trainingGunYaw?: Map<string, number>;
  /** S13: when the player stepped inside each arc shooter's arc (sim seconds; trainingArcDwellMet). */
  _trainingArcSince?: Map<string, number>;
  /** S11: when each sighting shooter last came to see the player (sim seconds; trainingSightFraction). */
  _trainingSeenSince?: Map<string, number>;
  /** S14: the skirmish has come in (the hull floor stands down with it: trainingGround.ts hullFloorShare). */
  _trainingFightOn?: boolean;
  /** The training battle's checkpoint (273): where the player comes back after a death, the last ring reached. */
  _trainingCheckpoint?: { x: number; z: number; yaw: number } | null;
  /** The training battle's parked hulls (273): their ids, off the field until their scene's cue. The mode controller's
   *  setActive puts every hull on the field as it starts; the solo host keeps these off (the first walk found the
   *  skirmish fighting from the start). */
  _trainingParked?: Set<string>;
  /** Destruction (docs/DESTRUCTION.md): this battle's structures and log, as the authority keeps them. */
  _destruction?: DestructionMatch | null;
  /** Popped and unseated turrets as rigid bodies (physics lane; sim/wreckTurrets.ts). */
  _wreckTurrets?: WreckTurrets | null;
  /** The pillboxes' damage this battle (sim/fortifiedCover.ts), as the authority keeps it. */
  _fortified?: FortifiedCoverLedger | null;
  /** Who set each fire (death-flow-275 R8, sim/fireCredit.ts), as the room authority keeps it. */
  _fireCredit?: FireCredit | null;
  /** Who hurt each hull last (death-flow-275 R7): a scuttled hull's kill, as the authority keeps it. */
  _recentDamage?: RecentDamage | null;
  /** Watch mode (watch-mode-243; game/watchSeat.ts): the seat ledger of a watched battle, null otherwise. */
  watch?: WatchSession<SoloAiController> | null;
  /** Couch mode (game/couchSeats.ts): which tank each phone drives; null otherwise. */
  couch?: CouchSession<SoloEntity> | null;
  _destructionEvents?: StructureStageEvent[];
  _destructionBreaches?: StructureBreachEvent[];
  _destructionCraters?: TerrainCraterEvent[];
  /** Blasts the destruction match reported, waiting for their light props to fall (fellBlastProps). */
  _destructionBlasts?: number[];
  /** The proving ground's range on this battlefield (its plate rack is struck in stepLiveShell); null in every battle. */
  _provingRange?: ProvingRangeLayout | null;
  /** The range as the mode state carries it (the player's hits are noted on it). */
  _provingPresentation?: ProvingRangePresentation | null;
}

interface SpawnPoint {
  pos: Vec3Tuple;
  yaw: number;
}

interface VillageBounds {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

interface SoloHeightField extends MovementHeightField {
  /** Frontline Assault trench lines carved into an assault-trenches world. */
  assaultTrenchLines?: { lines: readonly { x: number; z: number }[]; sectors?: readonly ({ x: number; z: number } | null)[] } | null;
  getNormalAt?(x: number, z: number): { y: number };
  getWaterMaskAt?(x: number, z: number): number;
  _layout?: { village?: VillageBounds | null };
}

interface SoloWorldHit {
  dist: number;
  point: THREE.Vector3;
  normal?: THREE.Vector3 | null;
  kind?: string;
  record?: SoloObstacle | null;
}

// (the crush press is the battle's, never the record's: sim/crushPress.ts; 2026-11-02 audit M6)
type SoloObstacle = CollisionRecord;

interface SoloWorld {
  spawnPoints: { player: SpawnPoint; enemies: SpawnPoint[] };
  heightField: SoloHeightField;
  raycast(origin: { x: number; y: number; z: number }, direction: { x: number; y: number; z: number }, maxDist: number): SoloWorldHit | null;
  getObstacles(): SoloObstacle[];
  /** Shell and sight records (destruction reads the structures' shell bands). */
  getColliders?(): SoloObstacle[];
  queryObstacles?: (
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
    out: SoloObstacle[],
  ) => SoloObstacle[];
  getConcealment?(): ConcealerDisc[];
  /** (map.ts) Stand every prop, tree and canopy the last battle brought down: the world's own destruction reset. */
  resetDestructibles?(): void;
  /** The battle's ground overlay for the drawn ground and the decals to follow (world/map.ts; crater-render-spec §B). */
  bindGroundOverlay?(overlay: TerrainDeformation | null): void;
  /** DST-04: the map's pre-placed craters (world/mapCraters.ts). */
  getMapCraters?(): readonly MapCraterStamp[];
  crushObstacle?(
    obstacle: SoloObstacle,
    dirX: number,
    dirZ: number,
    speedMps: number,
    cause?: 'ram' | 'shell',
  ): boolean;
}

interface SetupBattleOptions {
  random?: boolean;
  gameMode?: GameModeId | string | null;
  /** Campaign ladder operation (Frontline Assault only): difficulty and clock fold into the ruleset. */
  campaignOperationId?: string | null;
  /** Team arrangement for the co-op modes; undefined reads the player's stored setting, null takes the defaults. */
  arrangement?: TeamArrangement | null;
  /** Opponent brain; undefined reads the player's stored setting, null takes the classic defaults. */
  brain?: BrainSettings | null;
  deferCamoRepaint?: boolean;
  deferVisuals?: boolean;
  deferOpeningRoutes?: boolean;
  /** Watch mode (sim/matchRuleset.ts WATCH_RULES): every seat a bot's; ignored for a mode that cannot be watched. */
  watch?: boolean;
  /** Couch mode (sim/matchRuleset.ts COUCH_RULES): phones drive these seats; ignored for a mode couch play leaves out. */
  couch?: CouchBattle;
  /** The battle's seed (every stream of it); absent, rosterState soloMatchSeed (a random battle's own, a staged roster's fixed). */
  seed?: number;
  /** A replay's recorded roster (game/replay/replaySetup.ts): these hulls in this order on these sides, never drawn again
   *  (rosterState.seatRecordedRoster). */
  recordedRoster?: readonly RecordedRosterSeat[];
  /** With it, the recording's TEAM NATIONS record (the planner's notes and the sides' countries), seated as recorded. */
  recordedTeamNations?: BattleTeamNations | null;
}

interface CameraRig {
  addTrauma(amount: number): void;
  recoilKick?(pitch: number, scale: number): void;
}

interface RamContact {
  a: SoloEntity;
  b: SoloEntity;
  closing: number;
  /** Contact normal from b to a (the push on a). */
  nx: number;
  nz: number;
  /** Each hull's velocity along the normal at detection (impact physics: the momentum exchange and aggression). */
  vAn: number;
  vBn: number;
  /** A roof landing (tankBodyContacts): the vertical module owns its impulse; no horizontal exchange. */
  vertical: boolean;
}

interface SoloRamEvent {
  aId: string;
  bId: string;
  aSpecId: string;
  bSpecId: string;
  dmgA: number;
  dmgB: number;
  closingMps: number;
  aIsPlayer: boolean;
  bIsPlayer: boolean;
  pos: Vec3Tuple;
  normal: Vec3Tuple;
  timeS: number;
  aModulesHit: RamModuleHit[];
  bModulesHit: RamModuleHit[];
}

interface RamResolution {
  a: SoloEntity;
  b: SoloEntity;
  bWasWreck: boolean;
  /** A teammate contact: reported (the crunch, the crew's call, the cab's jolt), never damage or a kill. */
  friendly: boolean;
  /** The contact as the player's cab feels it (sim/impact.ts RamPairDamage joltA/joltB; 0 when no player is in it). */
  playerJolt: number;
  event: SoloRamEvent;
}

interface CrushContact {
  ob: SoloObstacle;
  ent: SoloEntity;
}

interface CollisionBundle {
  collide(pos: THREE.Vector3, radiusM: number, outPush: THREE.Vector3): boolean;
  setSelf(entity: SoloEntity): void;
  queueRam(a: SoloEntity, b: SoloEntity, closing: number, nx?: number, nz?: number): void;
  pendingCrush: CrushContact[];
  pendingRams: RamContact[];
  ramBestByPair: Map<string, RamContact>;
  /** Impact physics: the last collide() call was pushed by a hard surface (the map edge or a solid obstacle). */
  hardContact: boolean;
}

interface ShellFiredEvent {
  rocket?: boolean;
  shellId: number;
  shooterId: string;
  isPlayer: boolean;
  shellType: string;
  shellName: string;
  caliberMm: number;
  velocityMps: number;
  timeS: number;
  muzzlePos: Vec3Tuple;
  dir: Vec3Tuple;
  weaponSound: string | null;
  muzzleIndex: number;
  recoilScale: number;
  /** (233) the round's own blast envelope when its spec has one (the gunship's howitzer: 22 m): the effects size its
   *  charge by it (effects.ts rememberMunition) instead of the calibre's generic charge */
  blastRadiusM?: number;
  /** (270) a rotary gun's round between two full ones (sim/fireCycleFloor.ts createRotaryShotThinning): it flies, hits
   *  and impacts, but plays no muzzle flash, report or camera kick */
  thinned: boolean;
}

interface NearestTankTrace {
  distance: number;
  entity: SoloEntity | null;
  intersections: ArmorIntersection[] | null;
}

function isActiveSoloEntity(
  entity: SoloPooledEntity | null | undefined,
): entity is SoloEntity {
  return !!(entity?.state && entity.combat && entity.specialAction);
}

interface SoloDebugFlags {
  rosterExact?: boolean;
  /** A pinned debug roster (rosterState.forcedBattleCandidates) bypasses TEAM NATIONS like every other draw. */
  forceRoster?: string[];
  /** With forceRoster, a dealt national battle's allied seats and nations record (268: the mode receipt replays its deals). */
  forceAllies?: string[];
  forceTeamNations?: BattleTeamNations | null;
}

function soloDebugFlags(): SoloDebugFlags | null {
  const root = globalThis as typeof globalThis & {
    __DEBUG?: { flags?: SoloDebugFlags };
  };
  return root.__DEBUG?.flags || null;
}

const COMBAT_SEED = SOLO_MATCH_SEED;
// module repair duration lives with the state machine: sim/damage.ts REPAIR_S
const FIRE_TICK_S = 0.5;
// The battle clock is the ruleset's (sim/matchRuleset.ts timeLimitS: 15:00 for Standard, none for
// Horde, 12:00 lost-on-expiry for a campaign sortie); the HUD counts the same value down.
// Both sides seat on the symmetric deployment's slots (sim/deployment.ts through the match placement), any side size.

// module-scope scratch — no per-frame allocation
const _muzzle = new THREE.Vector3();
const _supportPose = createHullSupportPose();
const _dir = new THREE.Vector3();
const _seg = new THREE.Vector3();
const _worldRayOrigin = new THREE.Vector3();
/** A wreck's turret off its ring: its frame (traced at the body's pose) and its position (sim/shellHullReach.ts reaches it). */
const _wreckTurretWorld = new THREE.Matrix4();
const _wreckTurretPoint = [0, 0, 0];
const _spawnPos = new THREE.Vector3();
const _contactCenter = new THREE.Vector3();
const _obstacleCenter = new THREE.Vector3();
const _obstacleFoot = createHullFootprint();
const _fallbackFootprintRect: HullFootprintRect = { centerX: 0, centerZ: 0, halfLength: 0, halfWidth: 0, frontLiftM: 0, rearLiftM: 0 };
/** A hull with no spec (a bare probe) pushes a level rect of the radius-derived size. */
function fallbackFootprintRect(halfLength: number, halfWidth: number): HullFootprintRect {
  _fallbackFootprintRect.halfLength = halfLength;
  _fallbackFootprintRect.halfWidth = halfWidth;
  return _fallbackFootprintRect;
}
const _nearestTankTrace: NearestTankTrace = {
  distance: Infinity,
  entity: null,
  intersections: null,
};

// PERF (steady-churn): shell objects + the shell:fired payload were the last
// per-shot allocations in the combat hot path (8 tanks firing every 4-8 s for
// minutes feeds the major-GC cycle whose ~30 ms pauses show up in the 60 s
// frame-time tail). Dead shells return to a free list in stepShells; the
// fired-event payload is a reused scratch object (every consumer — fx muzzle
// flash, audio gunshot/whizz, HUD ammo counter, killcam traj-start, shot-info
// counters — reads it synchronously inside emit; verified 2026-07-28).
const _shellPool: DamageShell[] = [];
function acquireShell(
  shellSpec: DamageShellSpec,
  shooterId: string,
  isPlayer: boolean,
  muzzlePos: THREE.Vector3,
  dir: THREE.Vector3,
  id: number,
): DamageShell {
  const sh = _shellPool.pop();
  if (!sh) return createShell(shellSpec, shooterId, isPlayer, muzzlePos, dir, id);
  sh.id = id;
  sh.shooterId = shooterId;
  sh.isPlayer = isPlayer;
  sh.spec = shellSpec;
  sh.pos.copy(muzzlePos);
  sh.prevPos.copy(muzzlePos);
  sh.vel.copy(dir).multiplyScalar(shellSpec.velocityMps);
  sh.ageS = 0;
  sh.distM = 0;
  sh.dead = false;
  sh.penRollDone = false;
  sh.remainingPenMm = 0;
  // (276 sim-det-trig) a pooled round is a fresh one: the last round's shot-card roll goes too (a fresh round has none
  // until its own roll; the per-step round trace read the stale one on the first round a second battle in one page fired)
  sh.freshPenRollMm = undefined;
  sh.dmgRoll = 0;
  sh.bounces = 0;
  sh.carriedThrough = false;
  // a pooled round forgets a roof station's mark and an airstrike's (sim/airSupportFire.ts)
  sh.roofStation = false;
  (sh as DamageShell & { strikeId?: number }).strikeId = undefined;
  sh.gravityMps2 = shellGravityMps2(shellSpec);
  return sh;
}
const _firedEv: ShellFiredEvent = {
  shellId: 0, shooterId: '', isPlayer: false, shellType: '', shellName: '',
  caliberMm: 0, velocityMps: 0, timeS: 0,
  muzzlePos: [0, 0, 0], dir: [0, 0, 0],
  weaponSound: null, muzzleIndex: -1,
  recoilScale: 1, thinned: false,
};
// (270) the rotary gun's presentation at the floor's density: every third round of the M163's one a tick in full
const thinRotaryShot = createRotaryShotThinning();



/**
 * (Re)start a battle: place the chosen tank at the player spawn, the other
 * seven at the enemy spawns, reset movement/combat state and attach AI.
 * @param {object} game game state
 * @param {string} playerSpecId chosen TankId
 * @param {object} world World (§2.7)
 * @param {{random?:boolean}} [opts] FULL POOL: random=true shuffles the
 *   enemy roster from the full pool (garage-started battles); default keeps
 *   the deterministic core-8 staging (boot, screenshot contract).
 * @returns {void}
 */
/**
 * EQUIPMENT (camo_spotting r1 → EQUIPMENT SYSTEM): per-tank loadout persisted
 * in localStorage (`cot.equip.<specId>`). Now delegates to game/equipment.ts,
 * which validates ids against the full catalog, era-gates modern-only gear
 * and clamps to the 3 slots. Kept as an export for compatibility.
 * @param {string} specId
 * @returns {?Array<string>} equipped item ids, or null when none saved
 */
export function loadEquipment(specId: string): string[] | null {
  const arr = loadEquipmentCatalog(specId, getSpec(specId));
  return arr.length ? arr : null;
}

/**
 * (battle-retention-279) The per-battle caches keyed by the page's one game: every one is made here and resetBattleSession
 * drops each one's entry for the game, so none keeps a battle's world or bus past the next battle's setup (the hull
 * actions' host and Air Support's fire context kept the last battle's world: live 278, a released world alive at the
 * Garage). battleCachesRelease.selftest fails on a game-keyed WeakMap or Map made anywhere else in src.
 */
const battleCaches: WeakMap<SoloGameState, unknown>[] = [];
function battleCache<V>(): WeakMap<SoloGameState, V> {
  const cache = new WeakMap<SoloGameState, V>();
  battleCaches.push(cache);
  return cache;
}

/**
 * (roster-growth-279) Drop the game's entry in every per-battle cache. resetBattleSession calls it, and so does the
 * Garage return (main.ts clearBattle): between them the hull actions' host kept the finished battle's world ({ref:
 * {world}}) through the Garage after the desktop release dropped it (a heap snapshot's path, __DEBUG.game > a WeakMap
 * entry keyed by the game).
 */
export function releaseBattleCaches(game: SoloGameState): void {
  for (const cache of battleCaches) cache.delete(game);
  // and the movement step's module-level references to the last hull's ground (sim/movement.ts)
  releaseMovementScratch();
}

function resetBattleSession(game: SoloGameState, options: SetupBattleOptions): void {
  for (const shell of game.shells) {
    if (_shellPool.length < 64) _shellPool.push(shell);
  }
  game.shells.length = 0;
  // Pool entries survive between battles; mode weapons must not leak into the next sortie.
  for (const entity of game.allTanks) entity.spec = getSpec(entity.specId);
  game.nextShellId = 1;
  game.timeS = 0;
  game.tick = 0;
  // the clock restarts: no press or ram cooldown of the last battle survives into this one (sim/crushPress.ts; the
  // authority's are its match's; 2026-11-02 audit M6)
  game._crushPress?.clear();
  game._ramPairT?.clear();
  game.auxiliarySmokeScreens = [];
  // (battle-retention-279) every per-battle cache keyed by the game goes with the battle (battleCache above)
  releaseBattleCaches(game);
  game.fireTickAcc = 0;
  // (268, item 7) one seed per battle, every stream of it reading it (rosterState soloMatchSeed: a random battle's the base
  // plus the battles before it, a staged roster's the fixed base); counted before this battle's ordinal
  game.result = null;
  game.resultReason = null;
  game.resultTimeS = null;
  game.gameMode = normalizeGameMode(options.gameMode);
  game.campaignOperationId = game.gameMode === 'frontline_assault' ? (options.campaignOperationId ?? null) : null;
  game.ruleset = matchRulesetFor(game.gameMode, campaignRulesetInput(game.campaignOperationId),
    options.arrangement === undefined ? readTeamArrangement(game.gameMode) : options.arrangement);
  if (options.watch) game.ruleset = watchRulesetFor(game.ruleset);
  else if (options.couch) game.ruleset = couchRulesetFor(game.ruleset);
  // (268, item 7) one seed per battle, every stream of it reading it (rosterState soloMatchSeed: a random battle's the base
  // plus the battles before it, a staged roster's the fixed base); counted before this battle's ordinal. The training
  // battle pins its own (273: the same inputs give the same battle), so it is read once the ruleset is known.
  game.matchSeed = options.seed ?? trainingRulesFor(game.ruleset)?.seed ?? soloMatchSeed(game.battleCount, !!options.random);
  game.combatRng = mulberry32(game.matchSeed);
  game.watch = null;
  // the last battle's couch session ends here if nothing ended it before (game/couchSeats.ts, its one owner)
  endCouchSession(game);
  game.matchModeState = null;
  game.matchModeController = null;
  game.modeEvents.length = 0;
  game.battleCount++;
  game.openingRouteJobs.length = 0;
  // Jev commander (owner 2026-09-25): the previous battle's commander dies here; this battle's brain setting
  game.jev?.dispose();
  game.jev = null;
  game._jevView = null;
  game.brains = options.brain === undefined ? readBrainSettings() : options.brain ?? DEFAULT_BRAIN_SETTINGS;
}

function configureBattleCamo(
  game: SoloGameState,
  playerSpecId: string,
  options: SetupBattleOptions,
): void {
  clearCamoOverrides();
  // (268, item 6) each bot wears the paint its roster slot rolls, as the authority rolls an online bot's: its spec's runtime
  // override (participants are keyed by spec id)
  const seed = game.matchSeed ?? COMBAT_SEED;
  game.tanks.forEach((entity, index) => {
    entity.camo = soloBotCamo(index, entity.specId, playerSpecId, game.mapId, !!options.random, seed);
    if (entity.camo) setCamoOverride(entity.specId, entity.camo);
  });
  if (!options.deferCamoRepaint) applyCamoPatterns();
}

function releaseParkedTank(game: SoloGameState, entity: SoloPooledEntity): void {
  entity.state = null;
  entity.combat = null;
  entity.ai = null;
  entity.aiCtl = null;
  entity.team = 'enemy';
  entity.isPlayer = false;
  entity.rigidGear = false;
  if (!entity.visual) return;
  entity.visual.resetDestroyed?.();
  entity.visual.setVisible(false);
  game._engineCtx.scene.remove(entity.visual.root);
  entity.visual.dispose();
  entity.visual = null;
}

function prepareBattleVisuals(game: SoloGameState, deferVisuals: boolean): void {
  if (deferVisuals) ensureTankVisual(game, game.tanks[0]);
  else for (const entity of game.tanks) ensureTankVisual(game, entity);
  const activeEntities = new Set<SoloPooledEntity>(game.tanks);
  for (const entity of game.allTanks) {
    if (!activeEntities.has(entity)) releaseParkedTank(game, entity);
  }
}

function createBattleSpotting(game: SoloGameState, world: SoloWorld): SpottingSystem {
  // (268) one spotting construction for both drivers (sim/matchSpotting.ts); a hull's paint against this map's biome is
  // stamped for the battle (the authority takes its seat record's)
  // (268, items 6 and 7) every hull's bonus by the authority's rule: a bot's from its roster paint, the player's from its saved
  // selection as the wire sends it (a custom paint is factory: a cosmetic choice never moves combat)
  for (const entity of game.tanks) {
    entity.camoBonus = camoSelectionBonus(entity.camo ?? getMultiplayerCamoSelection(entity.specId), stockCamoPatternIdFor(entity.specId), game.mapId);
  }
  return createMatchSpotting({
    seed: game.matchSeed ?? COMBAT_SEED,
    getTanks: () => game.tanks as SpottingTank[],
    alwaysVisible: !!game.ruleset.alwaysVisible,
    raycast: world.raycast,
    smokeScreens: () => game.auxiliarySmokeScreens || [],
    timeS: () => game.timeS,
    // the match's ground (its craters and heaps), as the authority's spotting reads it
    groundHeightAt: groundFor(world).field.getHeightAt,
    concealers: world.getConcealment?.() || [],
    // Air Support's recon pass: its reveals, on the mode's sides
    revealed: (id, team) => !!game.matchModeController?.airSupport?.revealed(id, team === 'enemy' ? 'bravo' : 'alpha'),
  });
}

function chooseBattleAllies(
  game: SoloGameState,
  playerSpecId: string,
  randomBattle: boolean,
): SoloEntity[] {
  // (rosterState.splitBattleAllies: the same split draws the load card's teams before the world, planBattleSeats)
  return splitBattleAllies(game.tanks.filter((entity) => entity !== game.tanks[0]), {
    playerSpecId, randomBattle, ruleset: game.ruleset, campaignOperationId: game.campaignOperationId,
    nationalAllyIds: game._nationalAllyIds ?? null,
  });
}


interface BattleSpawnContext {
  game: SoloGameState;
  world: SoloWorld;
  options: SetupBattleOptions;
  playerSpecId: string;
  allies: Set<SoloEntity>;
  placement: MatchPlacement;
  playerPerpendicularX: number;
  playerPerpendicularZ: number;
  playerForwardX: number;
  playerForwardZ: number;
  obstacles: SoloObstacle[];
  /** The bots' construction, one for both drivers (game/botConstruction.ts): this battle's side of it, and its opening doctrine. */
  botMatch: BotMatch;
  opening: OpeningPlan;
  enemyIndex: number;
  allyIndex: number;
  /** Proving ground: the range laid out on this battlefield and the target hull seated on each lane (lane order). */
  provingLayout: ProvingRangeLayout | null;
  provingTargets: SoloEntity[];
}

/**
 * Symmetric deployments (sim/deployment.ts, modes lane 2026-10-08): the player takes the allied side's slot 0, allied
 * bots the slots after it, hostiles the enemy side's slots in order — each enemy slot the exact rotation of the allied
 * slot with its index about the anchors' midpoint. The authority (sim/authoritativeMatch.ts) seats a side through the
 * same placement call, so a solo battle and a hosted one deploy alike.
 */
function selectEntitySpawn(
  context: BattleSpawnContext,
  isPlayer: boolean,
  isAlly: boolean,
): SpawnPoint {
  const team = isPlayer || isAlly ? 'alpha' : 'bravo';
  // the proving ground seats the player on the firing line and each target hull on its lane's mark
  const mark = context.provingLayout ? provingSpawn(context.provingLayout, isPlayer, isPlayer ? 0 : context.enemyIndex++) : null;
  // the match's ground (the map's craters laid in it), as the authority seats on its own (authoritativeMatch.ts)
  const ground = groundFor(context.world).field;
  if (mark) return { pos: [mark.x, ground.getHeightAt(mark.x, mark.z), mark.z], yaw: mark.yaw };
  const slot = context.placement.deploymentSlot(team, team === 'alpha' ? context.allyIndex++ : context.enemyIndex++);
  return { pos: [slot.x, ground.getHeightAt(slot.x, slot.z), slot.z], yaw: slot.yaw };
}

function initializeBattleEntity(
  context: BattleSpawnContext,
  entity: SoloEntity,
  spawn: SpawnPoint,
  isPlayer: boolean,
  isAlly: boolean,
): void {
  _spawnPos.set(spawn.pos[0], spawn.pos[1], spawn.pos[2]);
  entity.team = isPlayer || isAlly ? 'player' : 'enemy';
  entity.isPlayer = isPlayer;
  // (death-flow-275 R4) a couch seat is a person on a phone, not a bot: every human-count rule (the Horde's last stand,
  // the front's overrun, a crew's recoil launch and hull) reads it as the room authority reads a seated player
  entity.bot = !isPlayer && !context.game.couch?.seats.some((seat) => seat.entity === entity);
  entity.modeActive = true;
  entity.state = createTankState(entity.spec, _spawnPos, spawn.yaw);
  entity.combat = createCombatState(entity.spec);
  entity.specialAction = createSpecialActionState(entity.spec);
  bindSpecialActionState(entity); // round 34: fixed hydraulic guns spawn with suspension aim engaged
  // RULESETS: the mode decides which equipment slots count (Turbo Ball: none), then stamps hull,
  // damage-taken, reload and ammunition on the fresh combat state
  entity.equip = rulesetLoadout(context.game.ruleset, isPlayer
    ? (loadEquipment(entity.specId) || [])
    : defaultLoadoutFor(entity.spec));
  applyEquipmentToCombat(entity.combat, entity.equip, entity.spec);
  applyRulesetToCombat(entity.combat, entity.spec.gun.shells, context.game.ruleset,
    rulesetSeatHullScale(context.game.ruleset, entity.team, entity.bot));
  entity.input.throttle = 0;
  entity.input.steer = 0;
  entity.input.brake = false;
  entity.input.fire = false;
  entity.input.shellSlot = 0;
  entity.input.actionBits = 0;
  entity.input.aimPoint.copy(entity.state.aimPoint);
  // the catalog (2026-10-26): the player's saved loadout or a bot's role picks, a fresh life of charges
  entity.consumableItems = undefined;
  createSoloConsumables(entity, context.game.ruleset, isPlayer);
  entity._destroyedAnnounced = false;
  entity._openingRoute = null;
  entity._lastImpactT = -1;
  resetHullCrashMemory(entity);
  resetHullModeMoves(entity);
  entity.ai = null;
  entity._provingMark = null;
  entity._provingPatrol = null;
  entity.visual?.resetDestroyed?.();
  if (isPlayer) {
    context.game.player = entity;
    entity.aiCtl = null;
  }
}

function createBattleBot(
  context: BattleSpawnContext,
  entity: SoloEntity,
  entityIndex: number,
  spawn: SpawnPoint,
): void {
  // (268) one bot construction for both drivers (game/botConstruction.ts): the authority builds its bots the same way
  const controller = createBotController(entity, entityIndex, getStoredDifficulty(), context.botMatch) as SoloAiController;
  entity.aiCtl = controller;
  const route = openingRoute(entity, entityIndex, { x: spawn.pos[0], z: spawn.pos[2] }, context.opening, context.botMatch, controller);
  const prepare = (function* opening(): Generator<void, void, void> { entity._openingRoute = yield* route; })();
  if (context.options.deferOpeningRoutes) context.game.openingRouteJobs.push(prepare);
  else for (const _leg of prepare) { /* eager: every leg now */ }
}

/** A proving-ground target hull: no AI (it never fires); it holds its mark, or shuttles about it with moving targets on. */
function seatProvingTarget(context: BattleSpawnContext, entity: SoloEntity, spawn: SpawnPoint): void {
  entity.aiCtl = null;
  entity._provingMark = Object.freeze({ x: spawn.pos[0], z: spawn.pos[2], yaw: spawn.yaw });
  entity._provingPatrol = { dir: 1 };
  context.provingTargets.push(entity);
}

/**
 * A training battle's hull (273): it holds its mark, braked. A scripted shooter its scene has cued (cueTrainingActor)
 * lays its gun on the player's upper front plate with its volley's round loaded, and from its telegraph on holds the
 * trigger: its loaded gun fires and its reload spaces the rounds (sim/trainingGround.ts TrainingVolley). Every input is
 * the battle's time and the player's pose, so the same inputs give the same rounds.
 */
function driveTrainingActor(game: SoloGameState, entity: SoloEntity, world: SoloWorld): void {
  entity.input.throttle = 0;
  entity.input.steer = 0;
  entity.input.brake = true;
  entity.input.fire = false;
  const rules = trainingRulesFor(game.ruleset);
  const actor = rules?.actors.find((rule) => rule.specId === entity.specId) ?? null;
  const cuedAtS = actor ? game._trainingCues?.get(actor.key) : undefined;
  const target = game.player;
  if (!actor?.volley || cuedAtS === undefined || !target || target.combat.destroyed) return;
  const slot = entity.spec.gun.shells.findIndex((shell) => shell.type === actor.volley!.shellType);
  if (slot >= 0) entity.input.shellSlot = slot;
  const pos = target.state.pos;
  // the hull's tilt with it: the aim stands on the plate the armour model has there (trainingVolleyAim)
  const hull = { x: pos.x, y: pos.y, z: pos.z, yaw: target.state.yaw, pitch: target.state.visualPitch ?? 0, roll: target.state.visualRoll ?? 0 };
  trainingVolleyAim(hull, actor.volley, entity.input.aimPoint, entity.state.pos);
  // a slow turret (S13): its gun laid along a yaw that turns toward the plate at its own rate, the aim point on that line
  let arcAllows = true;
  if (actor.volley.traverseDegPerS != null) {
    const from = entity.state.pos, aim = entity.input.aimPoint;
    const bearing = detMath.atan2(aim.x - from.x, aim.z - from.z);
    const yaws = game._trainingGunYaw ??= new Map();
    const gunYaw = trainingTraverse(yaws.get(actor.key) ?? entity.state.yaw, bearing, SIM_DT, actor.volley.traverseDegPerS);
    yaws.set(actor.key, gunYaw);
    const reach = detMath.hypot(aim.x - from.x, aim.z - from.z);
    aim.set(from.x + detMath.sin(gunYaw) * reach, aim.y, from.z + detMath.cos(gunYaw) * reach);
    arcAllows = trainingArcAllows(actor.volley, entity.state.yaw, gunYaw, detMath.atan2(pos.x - from.x, pos.z - from.z));
    // (S13) the arc held a while before the trigger: a tank clipping its edge is not shot for it
    if (actor.volley.arcDwellS != null) {
      const since = game._trainingArcSince ??= new Map();
      if (arcAllows) { if (!since.has(actor.key)) since.set(actor.key, game.timeS); } else since.delete(actor.key);
      arcAllows = trainingArcDwellMet(actor.volley, since.get(actor.key) ?? null, game.timeS);
    }
  }
  // one that fires only at what it sees reads the battle's ground (the earthworks raised in it) between them: the
  // simulation's own (groundFor: the world's field plus the battle's overlay, the stamps laid at setup), the ground every
  // driver steps on. (276 sim-det-trig) It read the page's drawn sampler (game._groundSampler, set by main.ts), so a Node
  // replay or any driver without one saw through every wall: whenSeen held true there and the page's Sentry 3 alone waited
  let seen = true;
  if (actor.volley.whenSeen) {
    const exposure = trainingExposure(entity.state.pos, hull, groundFor(world).contactAt);
    seen = exposure.hull || exposure.turret;
  }
  // (S11) a sighting shooter fires only once it has seen the player a while, counted afresh each time in sight
  let sighted = true;
  if (actor.volley.seenS != null) {
    const since = game._trainingSeenSince ??= new Map();
    if (seen) { if (!since.has(actor.key)) since.set(actor.key, game.timeS); } else since.delete(actor.key);
    sighted = trainingSightFraction(actor.volley, since.get(actor.key) ?? null, game.timeS) >= 1;
  }
  entity.input.fire = arcAllows && sighted && trainingVolleyFires(actor.volley, cuedAtS, game.timeS, seen);
}

/** A training battle's hull floor (273): until the skirmish comes in, the player's hull points stand at least at the rules'
 *  share of its full hull, raised back to it at the next step after a hit took them under. */
function holdTrainingHullFloor(game: SoloGameState): void {
  const rules = trainingRulesFor(game.ruleset);
  const combat = game.player?.combat;
  if (!rules || !combat || combat.destroyed || game._trainingFightOn || !(combat.maxHp > 0)) return;
  const floor = combat.maxHp * rules.hullFloorShare;
  if (combat.hp < floor) combat.hp = floor;
}

/** A training hull that enters on its scene's cue stands parked out of the battle until then (273, S11 on): no body, no
 *  shots, unseen, its visual hidden. */
function parkTrainingActor(game: SoloGameState, entity: SoloEntity): void {
  const rules = trainingRulesFor(game.ruleset);
  const actor = rules?.actors.find((rule) => rule.specId === entity.specId);
  // (S14's skirmish bots too: parked, brains and all, until the fight's cue)
  if (!actor?.entersOnCue && !(rules && trainingSkirmishSide(rules, entity.specId))) return;
  (game._trainingParked ??= new Set()).add(entity.id);
  entity.modeActive = false;
  entity.visual?.setVisible(false);
}

/**
 * A sighting shooter's clock for the guide's ring over it (S11): its sight fraction (trainingSightFraction), or null for a
 * shooter without one (the ring then reads its gun's own reload).
 */
export function trainingSightFor(game: SoloGameState, actorId: string): number | null {
  const shooter = game.tankById.get(actorId);
  const actor = shooter ? trainingRulesFor(game.ruleset)?.actors.find((rule) => rule.specId === shooter.specId) : undefined;
  if (!actor?.volley || actor.volley.seenS == null) return null;
  return trainingSightFraction(actor.volley, game._trainingSeenSince?.get(actor.key) ?? null, game.timeS);
}

/**
 * The verdict of a training battle's scripted shooter's round (by its battle id) on the player's front plate, the hull
 * turned by each offset (deg) from its heading now (sim/trainingThreat.ts): the angling arc's colours (S9). Empty where
 * the battle has no such shooter or no player.
 */
export function trainingThreatFor(game: SoloGameState, actorId: string, offsetsDeg: readonly number[]): Array<PenVerdict | null> {
  const shooter = game.tankById.get(actorId);
  const player = game.player;
  const volley = shooter ? trainingRulesFor(game.ruleset)?.actors.find((rule) => rule.specId === shooter.specId)?.volley : undefined;
  const shell = volley ? shooter!.spec.gun.shells.find((round) => round.type === volley.shellType) : undefined;
  if (!shooter?.state || !player?.state || !volley || !shell) return [];
  return trainingThreatVerdicts(shooter.state.pos, player.state, player.spec.armor, player.combat.eraSpent, shell, volley, offsetsDeg);
}

/**
 * The solo host's answer to the mode controller's setActive: the hull on or off the field, its visual with it, but a
 * training battle's parked hull stays off until its scene's cue (273: the controller's setLife puts every hull on the
 * field as it starts, after the seating parked them; the whole-chapter walk found the skirmish fighting from S1).
 */
export function trainingHostSetActive(game: Pick<SoloGameState, '_trainingParked'>,
  entity: { id: string; modeActive?: boolean; visual?: { setVisible(on: boolean): void } | null }, active: boolean): void {
  const on = active && !game._trainingParked?.has(entity.id);
  entity.modeActive = on;
  entity.visual?.setVisible(on);
}

/** A training battle's parked hulls off the field (after the mode controller's construction has put every hull on). */
export function trainingHoldParked(game: Pick<SoloGameState, '_trainingParked'>,
  entities: Iterable<{ id: string; modeActive?: boolean; visual?: { setVisible(on: boolean): void } | null }>): void {
  if (!game._trainingParked?.size) return;
  for (const entity of entities) if (game._trainingParked.has(entity.id)) trainingHostSetActive(game, entity, false);
}

/**
 * The training battle's verdict (273): its chapter is complete, the player's side has won. Quiet: no battle:ended (the
 * training battle keeps no record and shows no report; the tutorial returns to the Garage itself, main.ts). Returns
 * whether it ended the battle.
 */
export function finishTrainingBattle(game: SoloGameState): boolean {
  if (!game.ruleset.training || game.result !== null) return false;
  game.result = 'victory';
  game.resultReason = 'training_complete';
  game.matchModeController?.matchEnded('alpha', 'training_complete');
  return true;
}

/** The training battle's checkpoint (273): the tutorial sets it as the player reaches each ring, with the hull's heading
 *  then; a death brings the player back there. */
export function setTrainingCheckpoint(game: SoloGameState, x: number, z: number): boolean {
  if (!game.ruleset.training || !game.player?.state) return false;
  game._trainingCheckpoint = { x, z, yaw: game.player.state.yaw };
  return true;
}

/**
 * Cue or stand down a training battle's scripted shooter by its scenes' name (273): the tutorial's step cues it while it
 * shows (ui/tutorial/tutorialSteps.ts `cue`). Returns whether the battle has that shooter.
 */
export function cueTrainingActor(game: SoloGameState, key: string, on: boolean): boolean {
  const rules = trainingRulesFor(game.ruleset);
  // S14: the skirmish's cue brings every one of its bots in, for good
  if (rules && key === TRAINING_SKIRMISH_CUE) {
    if (on) game._trainingFightOn = true;
    if (on) for (const entity of game.tanks) if (game._trainingParked?.has(entity.id) && trainingSkirmishSide(rules, entity.specId)) {
      game._trainingParked.delete(entity.id);
      entity.modeActive = true;
      entity.visual?.setVisible(true);
    }
    return true;
  }
  if (!rules || !trainingActor(rules, key)?.volley) return false;
  const cues = game._trainingCues ??= new Map();
  if (!on) cues.delete(key);
  else if (!cues.has(key)) cues.set(key, game.timeS);
  // its first cue brings a parked hull onto its mark, for the rest of the battle
  const actor = trainingActor(rules, key)!;
  const entity = on ? game.tanks.find((tank) => tank.specId === actor.specId) : undefined;
  if (entity && game._trainingParked?.has(entity.id)) {
    game._trainingParked.delete(entity.id);
    entity.modeActive = true;
    entity.visual?.setVisible(true);
  }
  return true;
}

function warmStartBattleEntity(
  entity: SoloEntity,
  world: SoloWorld,
): void {
  // settled on the match's ground, the map's craters in it, as the authority settles its spawns (sword-tanks-281: the bare
  // field settled a hull seated by a crater's rim a few micrometres from the authority's, driverStepParity's Sword battle)
  const ground = groundFor(world).field;
  for (let tick = 0; tick < 30; tick++) {
    updateTank(entity, ground, SIM_DT);
  }
  if (!entity.visual) return;
  entity.visual.syncFromState(entity.state);
  entity.visual.setVisible(true);
}

function spawnBattleEntities(context: BattleSpawnContext): void {
  const { game } = context;
  for (let index = 0; index < game.tanks.length; index++) {
    const entity = game.tanks[index];
    const isPlayer = entity === game.tanks[0];
    const isAlly = !isPlayer && context.allies.has(entity);
    const preferred = selectEntitySpawn(context, isPlayer, isAlly);
    const safe = context.placement.spawn({ x: preferred.pos[0], z: preferred.pos[2], yaw: preferred.yaw },
      entity.id, placementTankRadius(entity.spec));
    const spawn: SpawnPoint = { pos: [safe.x, groundFor(context.world).field.getHeightAt(safe.x, safe.z), safe.z], yaw: safe.yaw };
    initializeBattleEntity(context, entity, spawn, isPlayer, isAlly);
    // a training battle's skirmish bots (S14) stand on their marks with brains of their own, not as the scenes' hulls
    const skirmishBot = !isPlayer && !!game.ruleset.training && trainingSkirmishSide(TRAINING_RULES, entity.specId) !== null;
    if (!isPlayer && context.provingLayout && !skirmishBot) seatProvingTarget(context, entity, spawn);
    // a couch seat (docs/COUCH-MODE.md): a phone drives this tank through the player input stage, no bot. The session's
    // own read, not couchSeatsActive: this setup began it a moment ago, and the phase is still the Garage's
    else if (!isPlayer && game.couch?.seats.some((seat) => seat.entity === entity)) { entity.aiCtl = null; entity.ai = null; }
    else if (!isPlayer) createBattleBot(context, entity, index, spawn);
    else if (game.ruleset.watch) {
      // a watched battle's human seat: its brain is built as any bot's and parked until the battle opens (watchSeat.ts)
      createBattleBot(context, entity, index, spawn);
      prepareWatchSeat(game, entity);
    }
    warmStartBattleEntity(entity, context.world);
    if (!isPlayer && game.ruleset.training) parkTrainingActor(game, entity);
  }
}

/** The proxy route: same-origin /api/jev, or VITE_JEV_URL for a dev server without a function runtime (docs/JEV-COMMANDER.md). */
function jevEndpointUrl(): string {
  const configured = import.meta.env?.VITE_JEV_URL;
  return typeof configured === 'string' && configured.trim() ? configured.trim() : '/api/jev';
}

/**
 * The page's one Jev session (jevCommander.ts createJevSession): the transport the proxy budgets per page load, and the
 * owner of its halt — a halted session hands no transport, so the next battle runs the classic brain.
 */
const jevSession = createJevSession(() => createJevFetchTransport({ url: jevEndpointUrl() }));

function createJevBattleView(game: SoloGameState): JevBattleView {
  return {
    get timeS() { return game.timeS; },
    get mode() { return game.gameMode; },
    get timeLimitS() { return game.ruleset.timeLimitS; },
    get tanks() { return game.tanks; },
    get spotting() { return game.spotting; },
    get modeState() { return game.matchModeState; },
    objectiveFor: (entity) => game.matchModeController?.botObjective(entity as SoloEntity) ?? null,
  };
}

/**
 * Jev commander (owner 2026-09-25): when the opponent brain is Jev, one commander asks TypeSafe's System One
 * model for the enemy team's orders every two seconds (and the allied bots' when the setting says so); every
 * bot it commands is tagged for the HUD roster. With the classic setting nothing here runs and the brain is
 * byte-identical to before.
 */
function attachBattleCommander(game: SoloGameState): void {
  const brains = game.brains ?? DEFAULT_BRAIN_SETTINGS;
  // the proving ground's targets have no brain to command
  const teams: TeamId[] = game.ruleset.provingGround ? []
    : brains.opponent === 'jev' ? (brains.allies ? ['enemy', 'player'] : ['enemy']) : [];
  // a session Jev halted (out of credit, a TypeSafe 429, the budget spent) hands no transport: the classic brain commands
  const transport = teams.length ? jevSession.transport() : null;
  if (transport) {
    game.jev = createJevCommander({ transport, teams });
    game._jevView = createJevBattleView(game);
  }
  for (const entity of game.tanks) entity.brain = game.jev?.commands(entity) ? 'jev' : 'classic';
}

export function setupBattle(
  game: SoloGameState,
  playerSpecId: string,
  world: SoloWorld,
  opts: SetupBattleOptions = {},
): void {
  const sp = world.spawnPoints;
  // Same-nation reinforcements have match-owned identities and resources.
  for (const entity of game.allTanks) if (entity.matchReinforcement) {
    releaseParkedTank(game, entity);
    game.tankById.delete(entity.id);
  }
  game.allTanks = game.allTanks.filter(entity => !entity.matchReinforcement);
  resetBattleSession(game, opts);
  // destruction (docs/DESTRUCTION.md): the cached world's buildings stand again before anything reads them (the
  // placement's route grid skips crushed records), then this battle's structures from the same records
  const worldColliders = world.getColliders ? world.getColliders() : [];
  resetStructureRecords(world.getObstacles(), worldColliders);
  const ground = groundFor(world);
  ground.overlay.reset();
  // DST-04: the map's pre-placed craters, laid first (the authority and every seat lay the same; world/mapCraters.ts)
  stampMapCraters(ground.overlay, mapCraterStampsOf(world));
  world.bindGroundOverlay?.(ground.overlay);
  // the proving ground (2026-10-20): its range laid out on this battlefield, the drive course raised in the overlay after
  // the map's craters (sim/provingGround.ts; fails closed); the bound ground reads every stamp as it lands
  // the training battle (273) seats from the same kind of layout: the player on its start, each scene's hull on its mark
  const provingLayout = game.ruleset.provingGround ? planSoloProvingRange(game.ruleset.provingGround, world)
    : game.ruleset.training ? planTrainingRange(TRAINING_RULES) : null;
  game._provingRange = provingLayout;
  // a training battle's scene state starts clean each battle (a replay's shooters uncued, the checkpoint the start)
  game._trainingCues = undefined;
  game._trainingGunYaw = undefined;
  game._trainingArcSince = undefined;
  game._trainingSeenSince = undefined;
  game._trainingFightOn = false;
  game._trainingCheckpoint = null;
  game._trainingParked = undefined;
  if (provingLayout) for (const stamp of provingLayout.course.stamps) ground.overlay.addCourse(stamp);
  // (2026-11-02 audit M9) a world that owns its felled trees (map.ts: vegetation's felledTrees.ts) stands their canopies
  // with them in its resetDestructibles, before the battle (soloBattleStartRuntime.ts); a bare collision world has no
  // such owner and its canopies are restored here
  if (!world.resetDestructibles) restoreConcealers(world.getConcealment ? world.getConcealment() : null);
  const blasts: number[] = game._destructionBlasts = [];
  game._destruction = createDestructionMatch({
    rules: game.ruleset.destruction, obstacles: world.getObstacles(), colliders: worldColliders,
    ground: ground.overlay,
    // the bots' grid re-reads the ground round the heap, as the authority's does
    onCollapse: (structure) => {
      const reach = rubbleFalloffM(structure.hw, structure.hd, structureRubbleHeightM(structure));
      const ex = Math.abs(detMath.sin(structure.yaw)) * structure.hd + Math.abs(detMath.cos(structure.yaw)) * structure.hw + reach;
      const ez = Math.abs(detMath.cos(structure.yaw)) * structure.hd + Math.abs(detMath.sin(structure.yaw)) * structure.hw + reach;
      game._botNavigation?.refreshArea?.(structure.cx - ex, structure.cz - ez, structure.cx + ex, structure.cz + ez);
    },
    onBlast: (x, y, z, chargeKg) => { blasts.push(x, y, z, chargeKg); },
    // P3: no crater on hard ground (roads, bridge decks, ice), as the authority reads it
    groundTypeAt: (x, z) => world.heightField?.getGroundType?.(x, z) ?? 'medium',
    // the map's walls price a ram (§4.4), as the authority reads them
    wallMaterial: wallMaterialForStyle(architectureStyleOf(getMapConfig(game.mapId))),
  });
  game._fortified = createFortifiedCoverLedger();
  game._fireCredit = createFireCredit();
  game._recentDamage = createRecentDamage();
  game._destructionEvents = [];
  game._destructionBreaches = [];
  game._destructionCraters = [];
  // physics lane (2026-10-10): this battle's turret bodies meet the deformed ground and the world's solid records
  // (268, item 7) a new match's turret world on this battle's seed, as the authority builds one per match (it once kept the
  // session's first world and seed); its readers take game._wreckTurrets live
  const wreckTurrets = game._wreckTurrets = createWreckTurrets({ seed: game.matchSeed ?? COMBAT_SEED });
  wreckTurrets.gravity = 9.81 * (Number.isFinite(game.ruleset.gravityScale) ? game.ruleset.gravityScale : 1);
  wreckTurrets.bind(wreckEnvironmentFor(world, ground.field));

  // FULL POOL: field the participants; park everyone else (hidden,
  // null state/combat — every sim/HUD/audio consumer guards on those).
  // campaign: the operation's formation leads the curated pool (rosterState.preferNations)
  const rosterPlan = battleRosterPlan(game.ruleset, game.campaignOperationId, !!opts.random);
  // TEAM NATIONS (gameplay-modes-228): MONO seats each side from one country and names its allied seats explicitly;
  // RANDOM (and a forced debug roster) keeps the era-ranked pool and the tier-balanced split
  game._nationalAllyIds = null;
  game.teamNations = rosterPlan.national === 'random' ? { teamNations: 'random', allied: null, enemy: null, notes: [] } : null;
  // a replay seats its recording's roster as recorded (replay-fixes-277: a draw in the replay indexer's Worker shuffles the
  // pool in another registration order than the page's, so it drew another roster and refused the replay)
  const recorded = opts.recordedRoster?.length
    ? seatRecordedRoster(game, playerSpecId, opts.recordedRoster, opts.recordedTeamNations ?? null)
    : null;
  if (opts.recordedRoster?.length && !recorded) throw new Error('replay: the recorded roster names a hull this build does not field');
  const national = !recorded && rosterPlan.national && rosterPlan.national !== 'random' && !soloDebugFlags()?.forceRoster?.length
    ? pickNationalBattle(game, playerSpecId, game.battleCount, rosterPlan.national) : null;
  if (recorded) {
    game.tanks = recorded.participants as SoloEntity[];
    game._nationalAllyIds = recorded.allyIds;
    game.teamNations = recorded.record;
  } else if (national) {
    game.tanks = national.participants as SoloEntity[];
    game._nationalAllyIds = new Set(national.allies.map((entity) => entity.id));
    game.teamNations = national.record;
  } else {
    game.tanks = pickBattleParticipants(game, playerSpecId, !!opts.random, game.battleCount,
      rosterPlan.nations, rosterPlan.slots, rosterPlan.formationLead, rosterPlan.national, rosterPlan.exact) as SoloEntity[];
    const flags = soloDebugFlags();
    if (flags?.forceRoster?.length && flags.forceAllies) {
      game._nationalAllyIds = new Set(flags.forceAllies);
      game.teamNations = flags.forceTeamNations ?? null;
    }
  }
  for (const entity of game.tanks) if (entity.matchReinforcement) {
    game.allTanks.push(entity);
    game.tankById.set(entity.id, entity);
  }
  // matchmaking diversity (owner 2026-09-17): this battle's bots and the previous battle's yield their era-band place
  {
    const memory = rememberBattleBots(game.previousBotSpecIds, game.tanks.filter((entity) => entity.specId !== playerSpecId).map((entity) => entity.specId));
    game.recentBotSpecIds = memory.recent;
    game.previousBotSpecIds = memory.previous;
  }
  // BOT BIOME CAMO (camo_spotting r5; 268 item 6, one rule with the authority): non-player participants of a random
  // battle roll a 60% chance of fielding the biome-matched AUTO pattern (every bot on the winter and desert maps) so
  // snowfields/dunes stop being full of factory-green bots; the rest wear their stock scheme. Runtime overrides only —
  // localStorage and the garage picker are untouched; the player's spec is never rolled (participants are keyed by spec
  // id, so no bot shares it). Rolled from the match seed at each roster index (rosterState.ts soloBotCamo), as the
  // authority rolls an online bot. main.ts startBattle calls setCamoBiome
  // BEFORE setupBattle, so the repaint below resolves the right biome; the
  // trailing applyCamoPatterns() also restores factory paint on entries a
  // PREVIOUS battle's overrides repainted (cheap no-op otherwise).
  configureBattleCamo(game, playerSpecId, opts);
  // perf-r2f: real battle entries defer this sweep to the caller's CHUNKED
  // pass (main.ts startBattle — one yielding sweep covers biome + the rolls
  // above without pinning the loading bar). The synchronous sweep stays for
  // every other caller: ensureShotWorld's capture contract requires the
  // frame to be fully determined when setupBattle returns.
  // PERF (performance_budget r4): participants get visuals on demand; parked
  // vehicles' visuals are EVICTED (scene detach + dispose) so only fielded
  // tanks keep generated texture sets resident — see spawnTanks.
  // PERF r3: the BOOT staging call defers the 7 enemy bakes off the
  // load-to-ready path (opts.deferVisuals; main.ts streams them post-ready
  // via ensureStagedVisuals — see spawnTanks). Real battle entries build
  // eagerly, exactly as before.
  prepareBattleVisuals(game, !!opts.deferVisuals);

  // SPOTTING WIRING: fresh concealment/spotting sim bound to this battle's
  // world (raycast for hard cover, vegetation discs for bush concealment).
  game.spotting = createBattleSpotting(game, world);

  // (2026-11-02 audit S2) the battle's world kernels, chosen once here before its first step: the kernels when they had
  // loaded by now and the world can ride them, for the hulls' support and the obstacle query alike; else the TypeScript
  // for this battle (kernels that land later carry the next battle)
  const battleKernels = soloWorldKernels;
  game._supportField = structureSupportFor(world, battleKernels);
  const obstacleQuery = game._obstacleQuery = simObstacleQuery(world, battleKernels);
  game._obstacleWorld = world;
  // One immutable terrain/ground/cover scan is shared by every local bot.
  // Opening doctrine still authors the tactical points below; A* only expands
  // each leg into a path this specific drivetrain can actually traverse.
  const botObstacleQuery = obstacleQuery
    ? (
        minX: number,
        minZ: number,
        maxX: number,
        maxZ: number,
        out: SoloObstacle[],
      ) => obstacleQuery(
        minX,
        minZ,
        maxX,
        maxZ,
        out,
      )
    : null;
  const placement = createMatchPlacement({
    mapId: game.mapId,
    heightField: world.heightField, obstacles: world.getObstacles(), queryObstacles: obstacleQuery,
    anchors: matchPlacementAnchors({
      player: { x: sp.player.pos[0], z: sp.player.pos[2], yaw: sp.player.yaw },
      enemies: sp.enemies.map(point => ({ x: point.pos[0], z: point.pos[2], yaw: point.yaw })),
    }), mode: game.gameMode, objectiveAxisM: rulesetObjectiveAxisM(game.ruleset),
    // index-aligned sectors (null where a trench was dropped) so sector k never takes line k+1's centre
    assaultLines: world.heightField.assaultTrenchLines?.sectors ?? world.heightField.assaultTrenchLines?.lines ?? null,
  });
  const botNavigation = placement.navigation ?? createBotNavigationGrid({
    heightField: world.heightField,
    queryObstacles: botObstacleQuery,
    getObstacles: () => world.getObstacles(),
  });
  game._botNavigation = botNavigation;
  const botMatch: BotMatch = {
    seed: game.matchSeed ?? COMBAT_SEED,
    ruleset: () => game.ruleset,
    tanks: () => game.tanks,
    spotting: () => game.spotting,
    mode: () => game.matchModeController,
    heightField: ground.field,
    raycast: world.raycast,
    getObstacles: () => world.getObstacles(),
    queryObstacles: obstacleQuery || null,
    navigation: botNavigation,
  };
  game._navigationWrecks = [];
  game._navigationWreckTicks = 0;

  // SYMMETRIC TEAMS (hud_ui r1) → BATTLE-AI r7 (7v7): random battles field 13
  // non-players and split them 6 ALLIES + 7 ENEMIES with a tier-balanced
  // greedy pass — highest tier places first onto the side with the lower
  // running tier sum (the ally side starts pre-loaded with the PLAYER's own
  // tier), capacity-capped at 6/7. The seeded shuffle order stays the
  // tie-break, so rosters remain reproducible per battleCount. The
  // deterministic staged battle keeps the legacy 3-ally pick and its locked
  // team assignments so the establishing-shot framing remains unchanged.
  const allyPick = chooseBattleAllies(game, playerSpecId, !!opts.random);
  const allySet = new Set(allyPick);
  const playerYaw = sp.player.yaw;
  // the bots' opening doctrine over every hull but the player's, led by the map's authored spawns (game/botConstruction.ts)
  const opening = createOpeningPlan(
    game.tanks.filter((entity) => entity !== game.tanks[0])
      .map((entity) => ({ team: allySet.has(entity) ? 'player' : 'enemy', spec: entity.spec })),
    { player: { x: sp.player.pos[0], z: sp.player.pos[2] }, enemies: sp.enemies.map((point) => ({ x: point.pos[0], z: point.pos[2] })) },
    world.heightField._layout?.village || null,
    world.getConcealment?.() || [],
  );

  // couch mode: the phones take tanks of this roster, side by side as the lobby asked; each seat's tank wears its seat's
  // name while the session lasts (game/couchSeats.ts beginCouchSession, the session's one owner, which ends the last one)
  if (game.ruleset.couch && opts.couch) {
    beginCouchSession(game, opts.couch, game.tanks, allySet, couchSeatSides(game.gameMode, opts.couch.sides, opts.couch.seats.length));
  }
  const spawnContext: BattleSpawnContext = {
    game,
    world,
    options: opts,
    playerSpecId,
    allies: allySet,
    placement,
    playerPerpendicularX: detMath.cos(playerYaw),
    playerPerpendicularZ: -detMath.sin(playerYaw),
    playerForwardX: detMath.sin(playerYaw),
    playerForwardZ: detMath.cos(playerYaw),
    obstacles: world.getObstacles(),
    botMatch,
    opening,
    enemyIndex: 0,
    allyIndex: 0,
    provingLayout,
    provingTargets: [],
  };
  spawnBattleEntities(spawnContext);
  const provingRules = game.ruleset.provingGround;
  const range = provingRules && spawnContext.provingLayout && game.player
    ? provingRangePresentation(provingRules, spawnContext.provingLayout, game.player, spawnContext.provingTargets,
      (x, z) => world.heightField.getHeightAt(x, z))
    : null;
  game._provingPresentation = range;
  const modeGround = groundFor(world).field;
  game.matchModeController = createMatchModeController<SoloEntity>({
    mode: game.gameMode,
    ruleset: game.ruleset,
    range,
    entities: game.tanks,
    // (268, item 7) the battle's seed, as the authority's controller reads its match seed
    seed: game.matchSeed ?? COMBAT_SEED,
    setWeaponStage: setModeWeapon,
    placement,
    // the match's ground (the map's pre-placed craters and every crater since), as the authority's controller reads it
    // (round 2: the raw height field put a CTF flag base on a crater's rim 0.28 m off the authority's; matchPlacement
    // receipt's solo/server parity)
    terrainHeight: (x, z) => modeGround.getHeightAt(x, z),
    ballFloorHeight: (x, z, previousBottomY) => bridgeBallFloor(modeGround, x, z, previousBottomY),
    emit: (type, payload) => game.modeEvents.push({ type, payload }),
    // what each side has spotted (the honest hunt); the solo battle names its sides player / enemy
    spotting: { isSpotted: (id, side) => (game.spotting ? game.spotting.isSpotted(id, side === 'alpha' ? 'player' : 'enemy') : true) },
    setActive(modeEntity, active) { trainingHostSetActive(game, modeEntity, active); },
    // Sword Tanks (sword-tanks-281; Main's ruling 1): a stranded hull is scuttled, the enemy that struck it within the
    // ring-out window before its stranding began taking the kill as a ring-out (the authority's rule:
    // authoritativeMatch.ts); announced when the controller's step returns (stepMatchMode), where the bus is
    strand(ent: SoloEntity, sinceS: number) {
      if (ent.combat.destroyed || !game.ruleset.stranded) return;
      const credited = game.tankById.get(game._recentDamage?.creditFor(ent.id, sinceS, game.ruleset.stranded.ringoutS) ?? '');
      const killer = credited && credited.team !== ent.team ? credited : null;
      ent.combat.hp = 0;
      ent.combat.destroyed = true;
      ent.combat.fire.burning = false;
      (game._strandedDeaths ??= []).push({ ent, killerId: killer?.id ?? ent.id, cause: killer ? 'ringout' : 'scuttle' });
    },
    // the training battle (273): a scene's finished goal and the skirmish stay down (sim/trainingGround.ts trainingRespawns)
    ...(game.ruleset.training ? { respawns: (ent: SoloEntity) => trainingRespawns(TRAINING_RULES, ent.specId) } : {}),
    revive(ent: SoloEntity, rawSpawn: MatchModeSpawn, healthScale: number) {
      // the training player comes back at the checkpoint (the last ring reached), not the start
      const checkpoint = game.ruleset.training && ent.isPlayer ? game._trainingCheckpoint : null;
      const spawn = checkpoint ? { x: checkpoint.x, z: checkpoint.z, yaw: checkpoint.yaw } : rawSpawn;
      // on the match's ground (the map's craters in it), as the authority's revive (reviveForMode)
      _spawnPos.set(spawn.x, modeGround.getHeightAt(spawn.x, spawn.z), spawn.z);
      ent.state = createTankState(ent.spec, _spawnPos, spawn.yaw);
      ent.combat = createCombatState(ent.spec);
      applyEquipmentToCombat(
        ent.combat,
        ent.equip || rulesetLoadout(game.ruleset, defaultLoadoutFor(ent.spec)),
        ent.spec,
      );
      // the wave's health scale folds into the ruleset stamp (hull, damage-taken, reload, ammunition)
      applyRulesetToCombat(ent.combat, ent.spec.gun.shells, game.ruleset, healthScale);
      createSoloConsumables(ent, game.ruleset, !!ent.isPlayer);
      initializeAerial(ent, game.ruleset);
      ent.specialAction = createSpecialActionState(ent.spec);
      bindSpecialActionState(ent);
      ent.input.throttle = 0;
      ent.input.steer = 0;
      ent.input.brake = false;
      ent.input.fire = false;
      ent.input.shellSlot = 0;
      // the frame input locks a dead player's gun (playerFrameInput); the revived hull settles with a free gun, as
      // the authority's fresh input does
      ent.input.aimLocked = false;
      ent.input.aimPoint.copy(ent.state.aimPoint);
      ent._destroyedAnnounced = false;
      // a fresh life: no crash of the last one carries into its first blow (sim/impact.ts, the authority's revive too)
      resetHullCrashMemory(ent);
      // nor its fire's starter or its last attacker (death-flow-275 R7, R8: a revived hull forgets them; the authority too)
      game._fireCredit?.clear(ent.id);
      game._recentDamage?.clear(ent.id);
      // Turbo and the air spin ready (life-reset-279; Kevin 2026-11-26: Turbo starts READY on revive), the authority's too
      resetHullModeMoves(ent);
      ent.visual?.resetDestroyed?.();
      ent.visual?.setVisible(true);
      for (let tick = 0; !isGunship(ent) && tick < 30; tick++) {
        updateTank(ent, modeGround, SIM_DT);
      }
      ent.visual?.syncFromState?.(ent.state);
      // the same brain drives the new life: what it measures between ticks restarts from the hull at its spawn (ai.ts
      // resume, on the battle's clock; round 2 U18), so the wreck-to-spawn move is no tick of progress
      ent.aiCtl?.resume?.(game.timeS);
      // a held battle keeps the revived brain parked until the release (devBattleHold.ts; round 8 merge review r1)
      holdRevivedBrain(game, ent);
    },
  });
  // the controller's construction puts every hull on the field outright (modeActive = true, no setActive): a training
  // battle's parked hulls go back off at once (273; the whole-chapter walk found the skirmish fighting from S1)
  trainingHoldParked(game, game.tanks);
  for (const entity of game.tanks) {
    initializeAerial(entity, game.ruleset);
    if (isGunship(entity)) setModeWeapon(entity, 'gunship');
  }
  game.matchModeState = game.matchModeController.state;
  game._nextModeRouteS = { alpha: 0, bravo: 0 };
  attachBattleCommander(game);
}

/**
 * Prepare one leg of the oldest deterministic solo-bot opening route. Player battle entry calls
 * this behind the frozen deployment countdown; synchronous tests/captures keep
 * setupBattle's original eager behavior by omitting deferOpeningRoutes.
 * @returns {boolean} true when a job step was consumed
 */
export function prepareNextOpeningRoute(game: SoloGameState): boolean {
  // one leg of the oldest route (battle-spikes-253): a bot's route is finished before the next bot's is begun
  const job = game.openingRouteJobs[0];
  if (!job) return false;
  if (job.next().done) game.openingRouteJobs.shift();
  return true;
}

/**
 * Every opening route still pending, planned now (round 8 Y1 s2-02). The queue's states per bot: pending (its legs in
 * game.openingRouteJobs) -> whole (the last leg sets its waypoints). The warm advances it a leg a step during the
 * countdown; the first live step drains the rest here (simStep), as the authority plans every leg at its creation
 * (authoritativeMatch initializeBot), so no route lands on a live bot on a tick the frame rate chose (a bot whose route
 * was pending drove an auto-patrol from its controller's stream until then) and a warm that stopped before its route stage
 * leaves no bot without one. A device whose warm kept up pays nothing; one that fell behind pays the rest once, here.
 * @returns the legs it planned
 */
export function drainOpeningRoutes(game: SoloGameState): number {
  let legs = 0;
  while (prepareNextOpeningRoute(game)) legs++;
  return legs;
}

// ---------------------------------------------------------------------------
// Fixed-step simulation
// ---------------------------------------------------------------------------

// The hulls' track contact is the spec's published receipt (sim/trackContact.ts, measured on the built model by the
// combat anatomy generator), the footprint the movement solve reads on every driver; since 275 no hull stamps the drawn
// model's, which reaches no driver (the replay re-simulation and the authority have no model).

/**
 * Tank collision layer (gameplay_feel r6 — round critique MAJOR "invisible
 * walls"): the old narrow phase was ONE fat circle per tank
 * (spec.armor.boundingRadiusM 4.1–4.55 m, gun barrel included) against prop
 * AABBs — the live probe dead-stopped twice in 13 s of open-meadow driving,
 * both times ~2 m short of any visible geometry, and grazing paths deflected
 * ~2.5 m before the hull could reach the prop. Replaced with:
 *  - tank vs OBSTACLE: cached bounds from the finalized armor collision shell
 *    as an oriented box (NO barrel) vs each prop's exact projected shape;
 *  - tank vs TANK: the same exact-shell rectangles through four-axis SAT —
 *    no rounded invisible shoulders or overlapping track corners;
 *  - broad phase stays a cheap circle reject (footprint circumradius).
 * CRUSHABLE props (round critique MAJOR "nothing in the world crushes"):
 * obstacle records tagged `crushable` by the world layer (vegetation.ts tags
 * tree trunks — see docs/SYSTEMS.md) do NOT wall a hull that
 * is already moving faster than CRUSH_MIN_MPS: the overlap is queued on
 * `pendingCrush` and simStep fells the prop (world.crushObstacle topple
 * anim), bleeds a little momentum and emits `prop:crushed` for fx/audio.
 * A `crushed` record stops colliding for everyone (ai.ts avoidance skips it
 * too). Below the threshold the trunk still resists a parked nudge; boulders,
 * buildings and every untagged prop stay permanently solid.
 */
const RAM_PAIR_COOLDOWN_S = 0.5; // one damage event per pair per shove
const CRUSH_MIN_MPS = 6 / 3.6;   // ~6 km/h — WoT fells small trees on any real overrun
const CRUSH_SPEED_KEEP = 0.94;   // per-prop momentum bite (v *= keep on crush)
// Below the speed threshold a trunk is solid — but a hull HOLDING drive
// against it saws it down after this much continuous press (replay probe: a
// hull clank-stopped by a boulder sat WEDGED between the rock and the solid
// slow-speed tree behind it for 4+ s, because a wedged tank can never reach
// 6 km/h again; WoT tanks push saplings over from a standstill). A parked
// nudge (no throttle) still never fells anything.

function shouldCrushObstacle(
  game: SoloGameState,
  self: SoloEntity,
  obstacle: SoloObstacle,
  speed: number,
  spanBottom: number,
  pushX: number,
  pushZ: number,
): boolean {
  const state = self.state;
  // a pillbox yields to no press and no overrun: only a ram heavy enough, on what it has taken (sim/fortifiedCover.ts);
  // it is judged before the load from above (integ/224: a hull that comes down on a pillbox does not crush it)
  if (isFortifiedCoverRecord(obstacle)) {
    const length = detMath.hypot(pushX, pushZ);
    if (length <= 1e-9) return false;
    const closing = Math.max(0, -state.speed * (detMath.sin(state.yaw) * pushX + detMath.cos(state.yaw) * pushZ) / length);
    return game._fortified?.ram(obstacle, self.spec.weightTons, closing, game.timeS) ?? false;
  }
  // a hull on it from above crushes it by its weight (world/collision.ts crushableLoadedFromAbove; the authority's rule)
  if (crushableLoadedFromAbove(obstacle, spanBottom, (state._ride.groundV ?? 0) - state._ride.v, obstacleContactTop(),
      obstacleContactBottom())) return true;
  if (speed > (obstacle.crushMin ?? CRUSH_MIN_MPS)) return true;
  // (physics DST-02, 2026-10-17) a hull turning on the spot presses what it turns into as one driven into it does: its
  // tracks run either way (a pivoting hull set down by a yard's bench and trough was pushed off them 1.6 m, never crushing
  // them)
  if (Math.abs(self.input.throttle || 0) <= 0.35 && Math.abs(self.input.steer || 0) <= 0.35) return false;
  // this battle's press of this hull on this record (sim/crushPress.ts, the authority's ledger; 2026-11-02 audit M6)
  return (game._crushPress ??= createCrushPressLedger()).press(obstacle, self.id, game.timeS, SIM_DT);
}

function queueCrush(
  obstacle: SoloObstacle,
  self: SoloEntity,
  pendingCrush: CrushContact[],
): void {
  for (const contact of pendingCrush) {
    if (contact.ob === obstacle) return;
  }
  pendingCrush.push({ ob: obstacle, ent: self });
}

/** The contacts the first obstacle sweep found hard, swept again (resolveObstacleCollisions). */
const _hardObstacles: SoloObstacle[] = [];

/** Destruction: the speed share a hull keeps through a structure that yields to its ram, or null (it holds). */
function structureYield(game: SoloGameState, entity: SoloEntity, obstacle: SoloObstacle, pushX: number, pushZ: number): number | null {
  const length = detMath.hypot(pushX, pushZ);
  if (length <= 1e-9 || !game._destruction) return null;
  const state = entity.state;
  const closing = Math.max(0, -state.speed * (detMath.sin(state.yaw) * pushX + detMath.cos(state.yaw) * pushZ) / length);
  return game._destruction.ramThrough(obstacle, entity.spec.weightTons, closing, Math.abs(state.speed),
    state.pos.x, state.pos.y, state.pos.z, -pushX / length, -pushZ / length);
}

const _withWrecks: SoloObstacle[] = [];
function resolveObstacleCollisions(
  game: SoloGameState,
  world: SoloWorld,
  self: SoloEntity | null,
  positionY: number,
  foot: HullFootprint,
  obstacles: SoloObstacle[],
  nearby: SoloObstacle[],
  pendingCrush: CrushContact[],
  outPush: THREE.Vector3,
): boolean {
  // the hull's footprint at its attitude (world/collision.ts hullFootprint), as the authority pushes it
  const { centerX, centerZ, forwardX, forwardZ, rightX, rightZ, halfLength, halfWidth } = foot;
  const broadRadius = Math.sqrt(halfLength * halfLength + halfWidth * halfWidth) + 0.01;
  const query = stepObstacleQuery(game, world);
  const near = query
    ? query(
      centerX - broadRadius,
      centerZ - broadRadius,
      centerX + broadRadius,
      centerZ + broadRadius,
      nearby,
    )
    : obstacles;
  // (aircraft-solid-277) a downed aircraft's wreck is a solid the hulls meet (sim/airframeVolumes.ts), after the world's
  const wrecks = game.matchModeController?.airSupport?.wreckRecords();
  let candidates = near;
  if (wrecks?.length) {
    _withWrecks.length = 0;
    for (const record of near) _withWrecks.push(record);
    for (const record of wrecks) _withWrecks.push(record);
    candidates = _withWrecks;
  }
  const selfSpeed = self ? Math.abs(self.state.speed) : 0;
  // the hull's vertical span: a structure part it clears or stays under is no obstacle (2026-09-19)
  const spanTop = positionY + (self ? tankBodyTopM(self.spec) : 3);
  // the standing rule reads the hull's underside over each record, at its attitude (world/collision.ts hullUndersideOver)
  let pushed = false;
  // each record meets the hull where the records before it have pushed it (sim/authoritativeMatch.ts
  // collideWithObstacles): two opposing contacts summed from one position flipped the hull from side to side
  const startX = outPush.x, startZ = outPush.z;
  let hardCount = 0;
  for (const obstacle of candidates) {
    if (obstacle.crushed) continue;
    foot.centerX = centerX + outPush.x - startX;
    foot.centerZ = centerZ + outPush.z - startZ;
    _obstacleCenter.set(foot.centerX, positionY, foot.centerZ);
    const spanBottom = hullUndersideOver(obstacle, foot, positionY);
    const clearBottom = foot.clearBottom;
    if (hullPassesRecordTop(obstacle, spanBottom, clearBottom)) continue;
    const closestX = Math.max(obstacle.min[0], Math.min(foot.centerX, obstacle.max[0]));
    const closestZ = Math.max(obstacle.min[2], Math.min(foot.centerZ, obstacle.max[2]));
    const deltaX = foot.centerX - closestX;
    const deltaZ = foot.centerZ - closestZ;
    if (deltaX * deltaX + deltaZ * deltaZ >= broadRadius * broadRadius) continue;
    const beforeX = outPush.x;
    const beforeZ = outPush.z;
    if (!pushHullFromObstacle(
      _obstacleCenter,
      forwardX,
      forwardZ,
      rightX,
      rightZ,
      halfLength,
      halfWidth,
      obstacle,
      outPush,
      spanBottom,
      spanTop,
      clearBottom,
    )) continue;
    if (obstacle.crushable && self &&
        shouldCrushObstacle(game, self, obstacle, selfSpeed, spanBottom, outPush.x - beforeX, outPush.z - beforeZ)) {
      queueCrush(obstacle, self, pendingCrush);
      outPush.x = beforeX;
      outPush.z = beforeZ;
      continue;
    }
    // destruction (docs/DESTRUCTION.md §4.4): a structure this ram brings down yields, as a crushed prop does
    if (self && obstacle.structureIdx !== undefined && game._destruction?.enabled) {
      const keep = structureYield(game, self, obstacle, outPush.x - beforeX, outPush.z - beforeZ);
      if (keep !== null) {
        outPush.x = beforeX;
        outPush.z = beforeZ;
        self._ramKeep = Math.min(self._ramKeep ?? 1, keep);
        continue;
      }
    }
    pushed = true;
    _hardObstacles[hardCount++] = obstacle;
    if (self) self._struckKind = obstacle.structureIdx !== undefined ? 'structure' : obstacle.kind ?? null;
    if (self) self._struckStructure = obstacle.structureIdx ?? null;
    if (self && obstacle.structureIdx !== undefined && !self._ramRecord) self._ramRecord = obstacle;
  }
  // a second sweep over the contacts that pushed, from where the first left the hull (sim/authoritativeMatch.ts)
  for (let index = 0; index < hardCount; index++) {
    const obstacle = _hardObstacles[index]!;
    foot.centerX = centerX + outPush.x - startX;
    foot.centerZ = centerZ + outPush.z - startZ;
    _obstacleCenter.set(foot.centerX, positionY, foot.centerZ);
    const spanBottom = hullUndersideOver(obstacle, foot, positionY);
    if (hullPassesRecordTop(obstacle, spanBottom, foot.clearBottom)) continue;
    pushHullFromObstacle(_obstacleCenter, forwardX, forwardZ, rightX, rightZ, halfLength, halfWidth, obstacle, outPush,
      spanBottom, spanTop, foot.clearBottom);
  }
  _hardObstacles.length = 0;
  return pushed;
}

function makeCollide(game: SoloGameState, world: SoloWorld): CollisionBundle {
  let self: SoloEntity | null = null;
  const obstacles = world.getObstacles();
  const nearby: SoloObstacle[] = [];
  const pendingCrush: CrushContact[] = [];
  // RAMMING: tank-tank contacts this tick, resolved by simStep after the
  // movement loop (mirror of pendingCrush). Each entry records the CONTACT
  // normal and both hulls' velocity vectors AT detection time — resolving
  // later from live state would read speeds the blocked-drive bleed has
  // already zeroed and see every head-on ram as a 0 m/s kiss.
  const pendingRams: RamContact[] = [];
  const ramBestByPair = new Map<string, RamContact>();
  const bundle: CollisionBundle = {
    collide,
    setSelf(e: SoloEntity) { self = e; },
    queueRam(a: SoloEntity, b: SoloEntity, closing: number, nx = 0, nz = 0) {
      // roof landings (tankBodyContacts): the vertical module already exchanged the impulse; the upper hull is
      // the aggressor of a vertical closing speed
      if (closing > 0) pendingRams.push({ a, b, closing, nx, nz, vAn: -closing, vBn: 0, vertical: true });
    },
    pendingCrush,
    pendingRams,
    ramBestByPair,
    hardContact: false,
  };
  function collide(pos: THREE.Vector3, radiusM: number, outPush: THREE.Vector3): boolean {
    outPush.set(0, 0, 0);
    bundle.hardContact = false;
    const spec = self ? self.spec : null;
    const contactRect = spec ? tankContactRect(spec) : null;
    const halfL = contactRect ? contactRect.halfLength : radiusM * 0.6;
    const halfW = contactRect ? contactRect.halfWidth : radiusM * 0.45;
    const yaw = self && self.state ? self.state.yaw : 0;
    const fx = detMath.sin(yaw), fz = detMath.cos(yaw);   // hull forward (world XZ)
    const rx = fz, rz = -fx;                              // hull right
    const centerX = pos.x + rx * (contactRect?.centerX || 0) + fx * (contactRect?.centerZ || 0);
    const centerZ = pos.z + rz * (contactRect?.centerX || 0) + fz * (contactRect?.centerZ || 0);
    _contactCenter.set(centerX, pos.y, centerZ);
    const boundsPushed = pushHullInsidePlayableBounds(
      centerX, centerZ, fx, fz, rx, rz, halfL, halfW, outPush,
    );
    const foot = contactRect && self
      ? hullFootprint(contactRect, pos.x, pos.z, yaw, self.state.visualPitch || 0, self.state.visualRoll || 0, _obstacleFoot)
      : hullFootprint(fallbackFootprintRect(halfL, halfW), pos.x, pos.z, yaw, 0, 0, _obstacleFoot);
    const obstaclesPushed = resolveObstacleCollisions(
      game, world, self, pos.y, foot, obstacles, nearby, pendingCrush, outPush,
    );
    // (268) the other hulls last, as the authority's collider (sim/tankPairContact.ts): the pushes add in one order
    const tanksPushed = self
      ? pushFromHulls(self, game.tanks, centerX, centerZ, fx, fz, rx, rz, halfL, halfW, outPush, pendingRams)
      : false;
    // crushable props never push (they are queued for crushing instead), so an obstacle push is a hard surface
    bundle.hardContact = boundsPushed || obstaclesPushed;
    return boundsPushed || tanksPushed || obstaclesPushed;
  }
  return bundle;
}

function enrichHitEvent(
  game: SoloGameState,
  event: SoloHitEvent,
  target: SoloPooledEntity | null,
  shellSpec: KillSourceShell | null,
): void {
  event.timeS = game.timeS;
  const attacker = event.attackerId ? game.tankById.get(event.attackerId) : null;
  if (attacker) {
    event.attackerName = attacker.spec.name;
    event.attackerSpecId = attacker.specId;
  }
  // (ac130-fx-228) the kill's source, decided here as the multiplayer authority decides it: the gunship's or the drone's
  // round names its platform (the attacker keeps the kill; presentation renders the source)
  const source = supportKillSource(killSourceOf(attacker, shellSpec ?? { name: event.shellName }));
  if (source) event.attackerSource = source;
  if (!target) return;
  // (death-flow-275 R8) a round that sets the hull alight makes its shooter the fire's starter (sim/fireCredit.ts)
  if (event.fireStarted) game._fireCredit?.ignite(target.id, event.attackerId);
  if ((event.hpRemoved || 0) > 0 || (event.modulesHit?.length ?? 0) > 0) game._recentDamage?.record(target.id, event.attackerId, game.timeS);
  // Air Support: a crew's own guns earn support points for the damage they deal (an airstrike's earn none)
  game.matchModeController?.airSupport?.recordDamage(event.attackerId, target.id, event.hpRemoved || 0, !!source);
  event.targetName = target.spec.name;
  event.targetSpecId = target.specId;
  event.targetMaxHp = target.combat?.maxHp || 0;
}

function emitHitStateEvents(bus: EventBus, event: SoloHitEvent): void {
  if (event.targetId) {
    for (const module of event.modulesHit || []) {
      bus.emit('module:state', {
        id: event.targetId,
        module: module.module,
        state: module.newState,
        source: 'hit',
      });
    }
    if (event.fireStarted) {
      bus.emit('tank:fire', { id: event.targetId, burning: true });
    }
  }
}

/** Emit the derived bus events flagged inside one HitEvent. */
function emitHitOutcome(game: SoloGameState, bus: EventBus, event: SoloHitEvent,
  shellSpec: KillSourceShell | null = null): void {
  const target = event.targetId ? game.tankById.get(event.targetId) || null : null;
  enrichHitEvent(game, event, target, shellSpec);
  game.killcam?.onShellHit(event, target);
  // the proving ground: the player's hit on a lane's hull or a plate, for the range card and the plates' faces
  if (game._provingPresentation && game._provingRange && event.attackerId === game.player?.id) {
    noteProvingHit(game._provingPresentation, game._provingRange, event);
  }
  bus.emit('shell:hit', event);
  emitHitStateEvents(bus, event);
  if (event.destroyed && isActiveSoloEntity(target) && !target._destroyedAnnounced) {
    announceDestroyed(game, bus, target, event.attackerId,
      event.ammoRacked ? 'ammorack' : 'shot', event.attackerSource ?? null);
  }
  // the shooter's controller hears the result, then the struck side's under fire (bot philosophy r1: the struck hull learns
  // it was ITS hull, and whether the shell bit) — sim/botEvents.ts, the authority's delivery (2026-11-02 audit M6)
  const shooter = game.tankById.get(event.attackerId);
  deliverShellHit(game.tanks, isActiveSoloEntity(shooter) ? shooter : null, isActiveSoloEntity(target) ? target : null, event);
}

function announceDestroyed(
  game: SoloGameState,
  bus: EventBus,
  ent: SoloEntity,
  killerId: string | null,
  cause: 'ammorack' | 'shot' | 'ram' | 'blade' | 'ringout' | 'fire' | 'scuttle' | HullImpactKind,
  source: 'ac130' | 'drone' | 'strafe' | 'bomb' | 'missile' | 'artillery' | null = null,
): void {
  // a held player is never announced destroyed: the step's losses are undone before the verdict (devBattleHold.ts)
  if (ent === game.player && battleHeld(game)) return;
  ent._destroyedAnnounced = true;
  game._fireCredit?.clear(ent.id); // a wreck's fire credits no later death (death-flow-275 R8)
  game._recentDamage?.clear(ent.id);
  game.matchModeController?.recordDestruction(ent.id, killerId, source != null && source !== 'drone');
  // a cook-off or a fuel fire bursts on the structures beside the hull (never on the tanks)
  game._destruction?.tankDeath(cause, ent.spec.weightTons, ent.state.pos.x, ent.state.pos.y, ent.state.pos.z);
  if (cause === 'ammorack' || cause === 'fire') {
    const cookOff = cause === 'ammorack';
    bus.emit(DESTRUCTION_BUS_EVENTS.blast, { munition: cookOff ? 'cook_off' : 'fuel',
      chargeKg: cookOff ? cookOffChargeKg(ent.spec.weightTons) : FUEL_CHARGE_KG,
      x: ent.state.pos.x, y: ent.state.pos.y + 1, z: ent.state.pos.z, nx: 0, ny: 1, nz: 0, surface: 'tank' });
  }
  // turret toss is RESERVED for ammo-rack detonations (WoT spectacle);
  // plain HP kills / burn-outs keep the turret seated (gun droop + smoke)
  ent.visual?.setDestroyed({ pop: cause === 'ammorack' });
  // physics lane: the turret flies (a cook-off) or comes off its ring (any other death) as a body the step owns
  game._wreckTurrets?.launch(ent, cause, Math.round(game.timeS / SIM_DT));
  bus.emit('tank:destroyed', {
    id: ent.id,
    specId: ent.specId,
    pos: [ent.state.pos.x, ent.state.pos.y, ent.state.pos.z],
    killerId,
    cause,
    // (ac130-fx-228) what the kill was made with, when not the killer's vehicle (sim/aerialCombat.ts killSourceOf)
    ...(source ? { source } : {}),
  });
}

function readyShellForFire(
  entity: SoloEntity,
  bus: EventBus,
): DamageShellSpec | null {
  const combat = entity.combat;
  if (entity.aerial?.kind === 'drone' && entity.aerial.active) return null;
  if (!entity.input.fire || combat.destroyed) return null;
  // (268) bounded by the rack alone, the authority's rule (sim/playerInputStage.ts): a cap at the third slot here fired a
  // fourth slot's request as the third on this driver only
  const maximumSlot = entity.spec.gun.shells.length - 1;
  const requestedSlot = Math.max(
    0,
    Math.min(maximumSlot, entity.input.shellSlot | 0),
  );
  if (requestedSlot !== combat.shellSlot) {
    if (!selectShell(combat, requestedSlot, entity.spec)) return null;
  }
  // Check the requested weapon, not the previous one: an auxiliary launcher
  // can fire while the cannon reloads, including input-driven bot selections.
  if (combat.reload.t > 0) return null;
  const shell = entity.spec.gun.shells[combat.shellSlot];
  if (selectedWeaponModuleState(combat, entity.spec.gun, shell) === 'red') return null;
  if (shell.guided !== true && !shell.reloadGroup && combat.magazine && combat.magazine.rounds <= 0) return null;
  if (hasAmmunition(combat, combat.shellSlot)) return shell;
  if (entity.isPlayer) {
    bus.emit('ammo:empty', { id: entity.id, slot: combat.shellSlot });
  }
  return null;
}

function prepareMuzzleDirection(entity: SoloEntity, shell: DamageShellSpec): number | null {
  if (isGunship(entity)) {
    _muzzle.copy(entity.state.pos);
    _dir.copy(entity.input.aimPoint).sub(_muzzle).normalize();
    return -1;
  }
  // (276, sim-det-trig) the round leaves from the pose the authority fires from (sim/gunPose.ts), never the visual's
  // scene graph: the visual draws the flash and smoke at the mouth, and nothing it computes flows back into the shot
  const launchers = usesLauncherMuzzles(entity.spec.gun, shell)
    ? entity.spec.gun.launcherMuzzles : null;
  let muzzleIndex = -1;
  if (launchers) {
    muzzleIndex = launcherMuzzleIndex(entity.spec.gun, shell, entity.combat.launcherCursor ?? 0);
  } else {
    // the gun's own mouths (a twin cannon's bores): the barrel owner both drivers share (sim/launcherPolicy.ts); launcher
    // tubes, aft10's canisters among them, took the branch above
    muzzleIndex = nextCannonMuzzle(entity.spec.gun, shell, entity.combat);
  }
  // the pose reads the launcher cursor before it advances, as the authority's does
  const pose = gunWorldPose(entity, shell, launchers ? -1 : muzzleIndex);
  _muzzle.copy(pose.muzzle);
  _dir.copy(pose.direction);
  if (launchers) entity.combat.launcherCursor = (muzzleIndex + 1) % launchers.length;
  return muzzleIndex;
}

// (272) the player's camera kick by its gun's cadence (game/shotCadence.ts): a fast gun kicks once a shake window, by the
// rounds it stands for, so a long burst holds a steady shake instead of ratcheting the camera to its full shake
const shotShake = createShotCadence();

function applyShotFeedback(
  entity: SoloEntity,
  shell: DamageShellSpec,
  muzzleIndex: number,
  recoilScale: number,
  rig: CameraRig | null,
  thinned: boolean,
  timeS: number,
): void {
  fireRecoil(entity.state, entity.spec, shell, recoilLaunchFor(entity, _dir));
  entity.visual?.recoilKick(
    0,
    recoilScale,
    muzzleIndex >= 0 ? muzzleIndex : undefined,
    usesLauncherMuzzles(entity.spec.gun, shell),
  );
  if (!entity.isPlayer || !rig || thinned) return;
  const caliberScale = Math.max(0, Math.min(1, (shell.caliberMm - 30) / 122));
  const trauma = (0.10 + caliberScale * 0.20) * recoilScale;
  const kick = shotShakeScale(shotShake.admit('shake', entity.id, shell.soundProfile || entity.spec.gun.soundProfile || shell.caliberMm,
    timeS), trauma);
  if (kick <= 0) return;
  rig.addTrauma(trauma * kick);
  rig.recoilKick?.(
    (0.006 + caliberScale * 0.011) * recoilScale * kick,
    recoilScale,
  );
}

function emitShellFired(
  game: SoloGameState,
  entity: SoloEntity,
  shell: DamageShell,
  shellSpec: DamageShellSpec,
  muzzleIndex: number,
  recoilScale: number,
  bus: EventBus,
  thinned: boolean,
): void {
  _firedEv.shellId = shell.id;
  _firedEv.shooterId = entity.id;
  _firedEv.isPlayer = entity.isPlayer;
  _firedEv.shellType = shellSpec.type;
  _firedEv.shellName = shellSpec.name;
  _firedEv.rocket = shell.rocket === true;
  _firedEv.weaponSound = shellSpec.soundProfile || entity.spec.gun.soundProfile || null;
  _firedEv.muzzleIndex = muzzleIndex;
  _firedEv.recoilScale = recoilScale;
  _firedEv.caliberMm = shellSpec.caliberMm;
  _firedEv.velocityMps = shellSpec.velocityMps;
  _firedEv.blastRadiusM = shellSpec.blastRadiusM;
  _firedEv.timeS = game.timeS;
  _firedEv.thinned = thinned;
  _firedEv.muzzlePos[0] = _muzzle.x;
  _firedEv.muzzlePos[1] = _muzzle.y;
  _firedEv.muzzlePos[2] = _muzzle.z;
  _firedEv.dir[0] = _dir.x;
  _firedEv.dir[1] = _dir.y;
  _firedEv.dir[2] = _dir.z;
  bus.emit('shell:fired', _firedEv);
}

/** Fire the loaded shell if the trigger is held and the gun is ready. */
function tryFire(
  game: SoloGameState,
  entity: SoloEntity,
  bus: EventBus,
  rig: CameraRig | null,
): void {
  const shellSpec = readyShellForFire(entity, bus);
  if (!shellSpec) return;
  // a brain's shot a teammate drove into since its update holds, and tells it (sim/botEvents.ts, the authority's gate;
  // 2026-11-02 audit M6: the solo step fired it)
  if (!botShotClear(entity, entity.input.aimPoint, shellSpec, game.tanks)) return;
  const muzzleIndex = prepareMuzzleDirection(entity, shellSpec);
  if (muzzleIndex == null) return;
  const dispersion = computeDispersionRadM(entity.spec, entity.state, 100) / 200 * gunDispersionScale(entity.combat);
  applyDispersion(_dir, dispersion, game.combatRng);
  const firedSlot = entity.combat.shellSlot;
  if (!consumeAmmunition(entity.combat, firedSlot)) return;
  const thinned = entity.spec.gun.autoloader?.rotary === true && shellSpec.guided !== true
    && thinRotaryShot(entity.id, game.timeS);
  const shell = acquireShell(
    shellSpec,
    entity.id,
    entity.isPlayer,
    _muzzle,
    _dir,
    game.nextShellId++,
  );
  shell.thinned = thinned;
  // ruleset gravity rides the shooter's stamp (Turbo Ball: 0.6 g lobs); unlimited rounds refill the channel
  shell.rocket = isUnguidedRocket(entity.spec.gun, shellSpec);
  shell.gravityMps2 = shellGravityMps2(shellSpec) * (Number.isFinite(entity.modeGravityScale) ? entity.modeGravityScale! : 1);
  // ... only where the entity really refills (the AC-130's escorts never do: sim/matchRuleset rulesetUnlimitedFor)
  if (rulesetUnlimitedFor(game.ruleset, entity)) refillUnlimitedAmmunition(game.ruleset, entity.combat, firedSlot);
  game.shells.push(shell);
  const recoilScale = shotRecoilScale(entity.spec, shellSpec);
  if (!isGunship(entity)) applyShotFeedback(entity, shellSpec, muzzleIndex, recoilScale, rig, thinned, game.timeS);
  emitShellFired(game, entity, shell, shellSpec, muzzleIndex, recoilScale, bus, thinned);
  startPostShotReload(entity.combat, entity.spec);
  if (!hasAmmunition(entity.combat, firedSlot)) {
    const fallbackSlot = selectFirstAvailableShell(entity.combat, entity.spec);
    if (fallbackSlot >= 0) entity.input.shellSlot = fallbackSlot;
    if (entity.isPlayer) {
      bus.emit('ammo:depleted', { id: entity.id, slot: firedSlot, fallbackSlot });
    }
  }
  // the shot's own calibre lifts the bloom, as the authority's (2026-11-02 audit M6; 268: the page read the gun's)
  game.spotting?.notifyFired(entity.id, game.timeS, shellSpec.caliberMm);
  // the other side's brains within earshot hear it (sim/botEvents.ts, the authority's delivery)
  deliverShotFired(game.tanks, entity);
}
function advanceGuidedShell(game: SoloGameState, shell: DamageShell): boolean {
  const shooter = game.tankById.get(shell.shooterId);
  if (isActiveSoloEntity(shooter) && (specialActionGuidesShell(shooter, shell) || (isGunship(shooter) && shell.spec.guided))
    && !soloGuidanceJammed(game.tanks, shooter.team, shooter.input.aimPoint, game.timeS)) {
    guideShellToward(shell, shooter.input.aimPoint, SIM_DT);
  }
  stepShell(shell, SIM_DT);
  // Air Support: a round through an enemy aircraft's hit sphere is spent on it (sim/airSupport.ts tryHitAircraft)
  return !!game.matchModeController?.tryHitBall(shell) || !!game.matchModeController?.airSupport?.tryHitAircraft(shell, game.timeS, SIM_DT);
}

function traceNearestTank(
  game: SoloGameState,
  shell: DamageShell,
  segmentLength: number,
): NearestTankTrace {
  const nearest = _nearestTankTrace;
  nearest.distance = Infinity;
  nearest.entity = null;
  nearest.intersections = null;
  for (const entity of game.tanks) {
    if (entity.modeActive === false || entity.id === shell.shooterId || isGunship(entity)) continue;
    // physics lane: a wreck whose turret came off its ring is traced with the turret where its body lies
    const detached = entity.combat.destroyed && !!game._wreckTurrets?.frameMatrix(entity.id, _wreckTurretWorld);
    if (detached) for (let axis = 0; axis < 3; axis++) _wreckTurretPoint[axis] = _wreckTurretWorld.elements[12 + axis]!;
    // (268, item 8) the broad phase both drivers run (sim/shellHullReach.ts): conservative whatever the hull's pose (the
    // sphere round its root's mid-height culled real hits on a steeply pitched hull)
    if (!shellMayReachHull(shell.prevPos, segmentLength, entity.state.pos, hullReachM(entity.spec), detached ? _wreckTurretPoint : null)) continue;
    const pose = tankPoseFromState(entity.state);
    if (detached) pose.turretWorld = _wreckTurretWorld;
    const intersections = traceTank(
      shell.prevPos,
      shell.pos,
      pose,
      entity.spec.armor,
      entity.combat.eraSpent,
      shell.spec.tracer === 'DRONE',
    );
    if (!intersections.length) continue;
    const distance = intersections[0].t * segmentLength;
    if (distance >= nearest.distance) continue;
    nearest.distance = distance;
    nearest.entity = entity;
    nearest.intersections = intersections;
  }
  return nearest;
}

function emitHeOutcomes(
  game: SoloGameState,
  bus: EventBus,
  shell: DamageShell,
  point: THREE.Vector3,
  directTarget: SoloEntity | null,
  intersections: ArmorIntersection[] | null,
): void {
  const events = resolveHeBurst(
    shell,
    point,
    game.tanks,
    directTarget,
    intersections,
    game.combatRng,
  );
  for (const event of events) emitHitOutcome(game, bus, event, shell.spec);
}

/** The ruleset launch for a shot: the fired direction and the shooter's stamped recoil launch scale, or null. */
function recoilLaunchFor(entity: SoloEntity, dir: THREE.Vector3): RecoilLaunch | null {
  // crews only: bots keep the ordinary hull kick so their driving and gunnery are not thrown around (a watcher driving a
  // bot's seat is the crew: game/watchSeat.ts)
  const scale = entity.bot && !entity.isPlayer ? 1 : (entity.modeRecoilLaunchScale ?? 1);
  return scale > 1 ? { scale, dirX: dir.x, dirY: dir.y, dirZ: dir.z } : null;
}

/** Impact knock (owner 2026-09-16): the hit hull is shoved along the shell's flight direction. */
function knockEntityFromShell(entity: SoloEntity, shell: DamageShell): void {
  const speed = detMath.hypot(shell.vel.x, shell.vel.y, shell.vel.z) || shell.spec.velocityMps || 800;
  const knock = shellKnockMps(shell.spec.caliberMm, speed, entity.spec.weightTons, entity.modeShellKnockScale ?? 1);
  if (!(knock > 0)) return;
  applyShellKnock(entity.state, shell.vel.x / speed, shell.vel.y / speed, shell.vel.z / speed, knock, entity.modeGravityScale ?? 1);
}

/**
 * An armed APS charge met the round (the authority's interceptShell): it is spent short of the hull and bursts off the
 * face it was meant for, along that face's normal. The FX read the round's munition on aps:intercept, so it goes first;
 * the round's end for its tracer and trail follows.
 */
function interceptSoloShell(
  bus: EventBus,
  struckId: string,
  shell: DamageShell,
  hit: { point: { x: number; y: number; z: number }; normal?: { x: number; y: number; z: number } } | undefined,
): void {
  shell.dead = true;
  const point = hit?.point ?? shell.pos;
  const nx = hit?.normal?.x ?? 0, ny = hit?.normal?.y ?? 1, nz = hit?.normal?.z ?? 0;
  const x = point.x + nx * APS_BURST_OFFSET_M, y = point.y + ny * APS_BURST_OFFSET_M, z = point.z + nz * APS_BURST_OFFSET_M;
  bus.emit('aps:intercept', { id: struckId, shooterId: shell.shooterId, shellId: shell.id, x, y, z, nx, ny, nz,
    caliberMm: shell.spec.caliberMm });
  bus.emit('shell:expired', { shellId: shell.id, shooterId: shell.shooterId, pos: [x, y, z], hitTerrain: false,
    shellType: shell.spec.type, caliberMm: shell.spec.caliberMm });
}

function resolveTankShellImpact(
  game: SoloGameState,
  bus: EventBus,
  shell: DamageShell,
  nearest: NearestTankTrace,
): void {
  const entity = nearest.entity;
  const intersections = nearest.intersections;
  if (!entity || !intersections) return;
  // an armed APS charge meets a missile or HEAT round from the front arc before it strikes (sim/consumableRules.ts)
  if (soloApsIntercepts(entity, shell.spec, shell.vel, game.timeS)) {
    interceptSoloShell(bus, entity.id, shell, intersections[0]);
    return;
  }
  knockEntityFromShell(entity, shell);
  const strike = intersections[0]?.point;
  if (strike) game._destruction?.shellBurst(shell.spec, strike.x, strike.y, strike.z, shell.vel.x, shell.vel.z);
  if (strike) {
    const normal = (intersections[0] as { normal?: { x: number; y: number; z: number } }).normal;
    const blast = munitionBlastEventFor(shell.spec, strike.x, strike.y, strike.z, normal?.x ?? 0, normal?.y ?? 1, normal?.z ?? 0, 'tank');
    if (blast) bus.emit(DESTRUCTION_BUS_EVENTS.blast, blast);
  }
  if (isHeClass(shell.spec.type)) {
    emitHeOutcomes(game, bus, shell, intersections[0].point, entity, intersections);
    // (aircraft-solid-277) a crash onto a hull: the wreck lies on the ground the hull stands on (the authority's rule)
    recordCrashWreck(game, shell, intersections[0].point.x, entity.state.pos.y, intersections[0].point.z);
  } else {
    emitHitOutcome(
      game,
      bus,
      resolveShellHit(shell, entity, intersections, game.combatRng),
      shell.spec,
    );
  }
}

function crushWorldPropFromShell(
  world: SoloWorld,
  bus: EventBus,
  shell: DamageShell,
  hit: SoloWorldHit,
  fortified: FortifiedCoverLedger | null | undefined,
): void {
  const record = hit.record;
  if (!record?.crushable || !world.crushObstacle) return;
  // a pillbox stops the round and falls only to accumulated heavy damage (sim/fortifiedCover.ts), as the authority's
  if (isFortifiedCoverRecord(record) && !fortified?.shellHit(record, shell.spec)) return;
  // (Lane C, item 7) heavy plant: a machine-gun bullet stops on it and leaves it standing; a gun round wrecks it
  if (shellSparesStoppedRecord(record, shell.spec.caliberMm)) return;
  const crushed = world.crushObstacle(
    record,
    _seg.x,
    _seg.z,
    shell.spec.velocityMps,
    'shell',
  );
  // (round 2 U28) the world's crush felled the tree's canopy with its trunk (felledTrees.ts; the headless world's)
  if (!crushed || record.treeIdx == null) return;
  bus.emit('prop:crushed', {
    shooterId: shell.shooterId,
    cause: 'shell',
    speedMps: shell.spec.velocityMps,
    kind: 'tree',
    h: record.max[1] - record.min[1],
    pos: [hit.point.x, hit.point.y, hit.point.z],
    dir: [_seg.x, 0, _seg.z],
  });
}

const MAX_SHELL_PASS_THROUGH_HITS_PER_STEP = 32;
const SHELL_PASS_THROUGH_EPSILON_M = 0.01;

const _lightCoverScratch: SoloObstacle[] = [];
const _lightCoverHit: SoloWorldHit = { dist: 0, point: new THREE.Vector3(), record: null };
/** The light cover the round's segment crosses before `stop` m (fences, crates, carts, cars: movement records only),
 *  nearest first, each broken by the round as a felled tree is (crushWorldPropFromShell); the round flies on. */
function crushLightCoverAlong(world: SoloWorld, bus: EventBus, shell: DamageShell, stop: number): void {
  if (!world.queryObstacles || !world.crushObstacle) return;
  sweepLightCover(world.queryObstacles, shell.prevPos, _seg, stop, _lightCoverScratch, (record, distance) => {
    _lightCoverHit.dist = distance;
    _lightCoverHit.point.copy(shell.prevPos).addScaledVector(_seg, distance);
    _lightCoverHit.record = record as SoloObstacle;
    // (integ/224: the sweep never visits a pillbox, dense cover that stops the round, so no fortified ledger here)
    crushWorldPropFromShell(world, bus, shell, _lightCoverHit, null);
  });
  _lightCoverHit.record = null;
}

interface BlockingWorldShellHit {
  hit: SoloWorldHit;
  distance: number;
}

function traceBlockingWorldShellHit(
  world: SoloWorld,
  bus: EventBus,
  shell: DamageShell,
  segmentLength: number,
  tankDistance: number,
): BlockingWorldShellHit | null {
  _worldRayOrigin.copy(shell.prevPos);
  let travelled = 0;
  for (let pass = 0; pass < MAX_SHELL_PASS_THROUGH_HITS_PER_STEP; pass++) {
    const remaining = segmentLength - travelled;
    if (remaining <= 0) return null;
    const hit = world.raycast(_worldRayOrigin, _seg, remaining);
    if (!hit) return null;
    const localDistance = Math.max(0, hit.dist);
    const distance = travelled + localDistance;
    if (distance >= tankDistance) return null;
    // A drone is an airframe, not a slug: light cover that a shell punches through stops it (it detonates there).
    if (shell.spec.tracer === 'DRONE' || !shellPassesThroughCollisionRecord(hit.record)) return { hit, distance };

    crushWorldPropFromShell(world, bus, shell, hit, null);
    const advance = Math.min(
      remaining,
      Math.max(SHELL_PASS_THROUGH_EPSILON_M, localDistance + SHELL_PASS_THROUGH_EPSILON_M),
    );
    travelled += advance;
    _worldRayOrigin.addScaledVector(_seg, advance);
  }
  // Malformed/custom raycasters cannot trap or consume a shell by returning
  // the same yielding record forever. The next fixed step resumes the sweep.
  return null;
}

/** (aircraft-solid-277) A downed aircraft's wreck nearer along the round's path than the world's hit and the hull's stops it
 *  there, as any solid does (sim/airframeVolumes.ts; the authority's wreckOrWorldHit). */
const _wreckHit: BlockingWorldShellHit = { hit: { dist: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), kind: 'prop', record: null },
  distance: 0 };
function wreckOrWorldHit(game: SoloGameState, shell: DamageShell, worldTrace: BlockingWorldShellHit | null, tankDistance: number,
  segmentLength: number): BlockingWorldShellHit | null {
  const wreck = game.matchModeController?.airSupport?.wreckAlong(shell.prevPos, shell.pos);
  if (!wreck) return worldTrace;
  const distance = wreck.t * segmentLength;
  if ((worldTrace && worldTrace.distance <= distance) || tankDistance <= distance) return worldTrace;
  _wreckHit.distance = distance;
  _wreckHit.hit.dist = distance;
  _wreckHit.hit.point.copy(shell.prevPos).lerp(shell.pos, wreck.t);
  _wreckHit.hit.normal!.set(wreck.nx, wreck.ny, wreck.nz);
  _wreckHit.hit.record = wreck.record;
  return _wreckHit;
}

/** (aircraft-solid-277) A downed aircraft's crash round burst at (x, z): its wreck lies there on `groundY`. */
function recordCrashWreck(game: SoloGameState, shell: DamageShell, x: number, groundY: number, z: number): void {
  const strikeId = (shell as { strikeId?: number }).strikeId;
  if (typeof strikeId !== 'number' || shell.spec.reloadGroup !== 'air-crash') return;
  game.matchModeController?.airSupport?.recordWreck(strikeId, x, groundY, z, game.timeS);
}

function resolveWorldShellImpact(
  game: SoloGameState,
  bus: EventBus,
  world: SoloWorld,
  shell: DamageShell,
  hit: SoloWorldHit,
): void {
  // (air-crash-he-276) a drone meeting the ground or a building bursts as its crash round (sim/airCrash.ts)
  shell.spec = worldImpactSpec(shell.spec);
  if (isHeClass(shell.spec.type)) {
    emitHeOutcomes(game, bus, shell, hit.point, null, null);
  } else {
    shell.dead = true;
  }
  crushWorldPropFromShell(world, bus, shell, hit, game._fortified);
  // destruction: the struck structure takes the strike and the round's blast (docs/DESTRUCTION.md §4); a burst on the
  // ground (not on water) may dig a crater (§7, P3)
  const craterId = game._destruction?.shellWorldHit(shell.spec, hit.record, hit.point.x, hit.point.y, hit.point.z, _seg.x, _seg.z,
    hit.kind === 'terrain' && !hit.record && !shellHitsWater(world, hit)) ?? null;
  // the detonation, for the explosion's variety (docs/DESTRUCTION.md §11): one per burst, whatever the rules
  const blast = munitionBlastEventFor(shell.spec, hit.point.x, hit.point.y, hit.point.z,
    hit.normal?.x ?? 0, hit.normal?.y ?? 1, hit.normal?.z ?? 0,
    shellHitsWater(world, hit) ? 'water' : hit.kind === 'terrain' ? 'terrain' : hit.record?.structureIdx != null ? 'structure' : 'prop',
    hit.record?.structureIdx, craterId);
  if (blast) bus.emit(DESTRUCTION_BUS_EVENTS.blast, blast);
  bus.emit('shell:expired', {
    shellId: shell.id,
    shooterId: shell.shooterId,
    pos: [hit.point.x, hit.point.y, hit.point.z],
    hitTerrain: hit.kind === 'terrain',
    hitKind: hit.kind,
    // water pass 2026-09-12: open water under a terrain hit reads 'water' for FX and audio
    surfaceKind: classifyShellSurface(world, hit),
    hitWater: shellHitsWater(world, hit),
    normal: hit.normal ? [hit.normal.x, hit.normal.y, hit.normal.z] : null,
    // (impact-materials-269, presentation) how the round met it: a graze skips, a plunge digs in
    impactAngleDeg: shellIncidenceDeg(shell.vel, hit.normal),
    shellType: shell.spec.type,
    caliberMm: shell.spec.caliberMm,
    // the building it struck (2026-10-10: every round's hole on it, not only a burst's that names it in its blast)
    ...(typeof hit.record?.structureIdx === 'number' ? { structureId: hit.record.structureIdx } : {}),
  });
  // (aircraft-solid-277) a downed aircraft's crash round: its wreck lies where it burst, on the ground its crater left
  // (the match's ground, its crater dug: the authority reads its deformed field; the raw field left the wreck 2.4 m over the
  // drawn one, and a hull drove under it)
  recordCrashWreck(game, shell, hit.point.x, hit.kind === 'terrain' ? groundFor(world).field.getHeightAt(hit.point.x, hit.point.z) : hit.point.y,
    hit.point.z);
}

/**
 * A round on the proving ground's plate rack (2026-10-20): the damage law's verdict for that plate (sim/damage.ts
 * resolvePlateStrike: the shell stops, or glances off), the burst on the steel as on a hull, and the shot card's event
 * naming the plate by its thickness and angle.
 */
function resolveRangePlateStrike(game: SoloGameState, bus: EventBus, shell: DamageShell, strike: ArmorPlateIntersection): void {
  const plates = game._provingRange?.plates ?? [];
  const mark = plates[provingPlateIndex(plates, strike)];
  if (!mark) return;
  const point = strike.point, normal = strike.normal;
  const blast = munitionBlastEventFor(shell.spec, point.x, point.y, point.z, normal.x, normal.y, normal.z, 'tank');
  if (blast) bus.emit(DESTRUCTION_BUS_EVENTS.blast, blast);
  const event: SoloHitEvent = resolvePlateStrike(shell, strike, mark.id, game.combatRng);
  event.targetName = `${mark.mm} mm · ${mark.angleDeg}°`;
  emitHitOutcome(game, bus, event, shell.spec);
}

function emitAirExpiry(bus: EventBus, shell: DamageShell): void {
  bus.emit('shell:expired', {
    shellId: shell.id,
    pos: [shell.pos.x, shell.pos.y, shell.pos.z],
    hitTerrain: false,
  });
}

function stepLiveShell(
  game: SoloGameState,
  bus: EventBus,
  world: SoloWorld,
  shell: DamageShell,
): void {
  if (advanceGuidedShell(game, shell)) return;
  _seg.copy(shell.pos).sub(shell.prevPos);
  const segmentLength = _seg.length();
  if (segmentLength < 1e-6) {
    if (shell.dead) emitAirExpiry(bus, shell);
    return;
  }
  _seg.multiplyScalar(1 / segmentLength);
  const nearest = traceNearestTank(game, shell, segmentLength);
  const worldTrace = wreckOrWorldHit(game, shell, traceBlockingWorldShellHit(
    world,
    bus,
    shell,
    segmentLength,
    nearest.distance,
  ), nearest.distance, segmentLength);
  const tankStop = nearest.entity && nearest.intersections ? nearest.distance : Infinity;
  // the proving ground's plate rack, nearer than the hull and the world the step meets (null in every other battle)
  const plates = game._provingRange?.plates;
  const plate = plates?.length
    ? provingPlateStrike(plates, shell.prevPos, _seg, Math.min(segmentLength, worldTrace?.distance ?? Infinity, tankStop))
    : null;
  // (2026-10-12) the light cover the round flies through before what stops it breaks: fences, crates, carts, the parked
  // cars (sim/shellLightCover.ts; the authority sweeps the same)
  if (shell.spec.tracer !== 'DRONE') {
    const stop = Math.min(segmentLength, worldTrace?.distance ?? Infinity, tankStop, plate ? plate.t : Infinity);
    crushLightCoverAlong(world, bus, shell, stop);
  }
  if (plate) {
    resolveRangePlateStrike(game, bus, shell, plate);
  } else if (nearest.entity && nearest.intersections &&
      nearest.distance <= (worldTrace?.distance ?? Infinity)) {
    resolveTankShellImpact(game, bus, shell, nearest);
  } else if (worldTrace) {
    resolveWorldShellImpact(game, bus, world, shell, worldTrace.hit);
  } else if (shell.dead) {
    emitAirExpiry(bus, shell);
  }
}

function recycleDeadShells(shells: DamageShell[]): void {
  for (let index = shells.length - 1; index >= 0; index--) {
    if (!shells[index].dead) continue;
    const shell = shells[index];
    if (_shellPool.length < 64) _shellPool.push(shell);
    shells.splice(index, 1);
  }
}

/** Advance all live shells one step and resolve collisions. */
function stepShells(game: SoloGameState, bus: EventBus, world: SoloWorld): void {
  for (const shell of game.shells) {
    if (!shell.dead) stepLiveShell(game, bus, world, shell);
  }
  recycleDeadShells(game.shells);
  // the fire-and-shells phase's news (shots heard, shell results, hits) reaches the bots here, in one declared order,
  // where the callbacks always ran: before spotting and the mode step read the field (audit M7; the authority's
  // advanceWeapons ends the same way)
  applyPendingBotNews(game.tanks);
}


/** Red-module auto-repair to yellow after REPAIR_S (§2.4 locked). The state
 * transition lives in sim/damage.ts tickModuleRepairs — ONE module state
 * machine (module_hitbox r1); the toolbox repair-rate equipment multiplier
 * is honored there. This wrapper only broadcasts the results. */
function tickRepairs(game: SoloGameState, bus: EventBus, dt: number): void {
  for (const ent of game.tanks) {
    if (!ent.combat) continue;
    const repaired = ent._repairedModules || (ent._repairedModules = []);
    for (const name of tickModuleRepairs(ent.combat, dt, repaired)) {
      // repaired:true = this yellow is a RECOVERY (red → yellow), so the HUD
      // toasts 'REPAIRED', not 'DAMAGED'. Audio infers direction on its own
      // prev-state tracker; the flag is additive for everyone else.
      bus.emit('module:state', { id: ent.id, module: name, state: 'yellow', repaired: true });
    }
  }
}

function stepSpotting(game: SoloGameState, bus: EventBus): void {
  if (!game.spotting) return;
  for (const event of game.spotting.update(SIM_DT, game.timeS)) {
    bus.emit('tank:spotted', event);
    game.matchModeController?.airSupport?.recordSpot(event.spotterId, event.id, game.timeS);
    if (game.player && event.id === game.player.id && event.team !== game.player.team) {
      bus.emit('player:spotted', { timeS: game.timeS });
    }
  }
}

/**
 * Each hull's controls, presses and consumables this step, hull by hull in roster order as the authority runs them
 * (updateEntityControls; 268): a bot's controller through the shared bot stage, a proving target driven to its mark, then
 * the hull's actions and timed consumables (sim/hullActions.ts). A seat's controls were staged before the step; the
 * player's presses go through its UI (game/playerBattleActions.ts).
 */
function stepHullControls(game: SoloGameState, bus: EventBus, world: SoloWorld): void {
  // a held battle's bots stand in place of their controllers, and the player's damage state is pinned; the hold's edges
  // park and resume the bots' brains (devBattleHold.ts stepBattleHold, the held step's one owner)
  const held = stepBattleHold(game);
  // what reached the bots since the last flush (the commander's orders) lands before the first of them thinks (audit M7);
  // the flush writes brain state only (never entity.input), and it drains while the battle is held too
  applyPendingBotNews(game.tanks);
  // wrecks narrow streets: the bots' grid re-tests the edges round them a few times a second (as the authority does)
  if (game._botNavigation && game._navigationWrecks && (game._navigationWreckTicks = (game._navigationWreckTicks ?? 0) + 1) % 15 === 1) {
    syncNavigationWrecks(game._botNavigation, game._navigationWrecks,
      // (aircraft-solid-277) and the aircraft wrecks' parts a hull meets, as the authority adds them
      appendNavigationWrecks(game.matchModeController?.airSupport?.wreckRecords() ?? [], game._navigationWrecks,
        collectNavigationWrecks(game.tanks, game._navigationWrecks)));
  }
  const proving = game.ruleset.provingGround;
  const training = !!game.ruleset.training;
  if (training) holdTrainingHullFloor(game);
  const host = soloActionsHost(game, bus, world);
  for (const entity of game.tanks) {
    if (entity.modeActive === false) continue;
    // a held battle's bots take no controls, actions or consumables: only the player's hull acts (devBattleHold.ts)
    if (held && entity !== game.player) continue;
    // (268) the authority's bot stage (sim/playerInputStage.ts), wrecks included: one rule for a bot's controls on both drivers
    if (entity.aiCtl) applyBotInput(entity, SIM_DT, game.timeS);
    else if (proving && entity._provingMark && !entity.combat.destroyed) driveProvingTarget(entity, proving);
    else if (training && entity._provingMark && !entity.combat.destroyed) driveTrainingActor(game, entity, world);
    applyHullActions(entity, host);
    tickHullConsumables(entity, host);
  }
}

/** The solo battle's side of a hull's actions (sim/hullActions.ts), one per battle state: its bus, world and screens. */
const soloActionHosts = battleCache<{ host: HullActionsHost<SoloEntity>; ref: { bus: EventBus; world: SoloWorld } }>();
function soloActionsHost(game: SoloGameState, bus: EventBus, world: SoloWorld): HullActionsHost<SoloEntity> {
  let entry = soloActionHosts.get(game);
  if (!entry) {
    const ref = { bus, world };
    const host: HullActionsHost<SoloEntity> = {
      get timeS() { return game.timeS; },
      get verdict() { return game.result !== null; },
      get consumables() { return game.ruleset.consumables; },
      get rng() { return game.combatRng; },
      // the canister lands on the match's ground (its craters and heaps), as the authority's does
      get ground() { return groundFor(ref.world).field.getHeightAt; },
      get world() { return ref.world; },
      // (FX lane 2026-10-17) on its map's wind (smokeScreen.ts smokeWindForMap)
      get wind() { return smokeWindForMap(game.mapId); },
      // (death-flow-275 R7) the crew scuttles its tank: the enemy that hurt it last within SCUTTLE_CREDIT_S has the kill
      scuttle: (entity) => {
        if (entity.combat.destroyed || entity.aerial?.kind === 'gunship') return;
        const credited = game.tankById.get(game._recentDamage?.creditFor(entity.id, game.timeS, SCUTTLE_CREDIT_S) ?? '');
        const killer = credited && credited.team !== entity.team ? credited : null;
        entity.combat.hp = 0;
        entity.combat.destroyed = true;
        entity.combat.fire.burning = false;
        announceDestroyed(game, ref.bus, entity, killer?.id ?? entity.id, 'scuttle');
      },
      supply: (entity, kind) => game.matchModeController?.requestSupply(entity.id, kind, game.timeS),
      // Air Support: a seat's call-in at its aim point, as the authority takes it (the player's own presses go through its UI)
      strike: (entity, kind) => game.matchModeController?.airSupport?.requestStrike(entity.id, kind, entity.input.aimPoint.x, entity.input.aimPoint.z, game.timeS),
      smokeLaunched: (_entity, screen) => {
        const screens = game.auxiliarySmokeScreens ??= [];
        screens.push(screen);
        if (screens.length > 84) screens.shift();
        ref.bus.emit('auxiliary:smokeScreens', { screens });
      },
      moduleRepaired: (entity, module) => ref.bus.emit('module:state', { id: entity.id, module, state: 'ok', source: 'repair-kit' }),
      fireOut: (entity) => ref.bus.emit('tank:fire', { id: entity.id, burning: false }),
      engineStrained: (entity) => ref.bus.emit('module:state', { id: entity.id, module: 'engine', state: entity.combat.modules.engine?.state ?? 'yellow' }),
      // a couch seat's Turbo and boost (turbo-spin-275): its HUD and sound, as the player's press emits them; the nozzle a
      // burn fires (thrust-boosts-279: Turbo's in flight the butt's), for a hull drawn without its live burn
      turboed: (entity) => ref.bus.emit('tank:turbo', { id: entity.id, readyS: entity.modeTurbo?.cooldownS ?? 0, nozzle: turboNozzle(entity.state) }),
      airSpun: (entity) => ref.bus.emit('tank:airSpin', { id: entity.id, nozzle: entity.state._boostNozzle, readyS: entity.modeAirSpin?.cooldownS ?? 0 }),
    };
    entry = { host, ref };
    soloActionHosts.set(game, entry);
  }
  entry.ref.bus = bus;
  entry.ref.world = world;
  return entry.host;
}
/** A crash is priced on the closing speed its contact ticks lose within this window of its first tick. */
const IMPACT_CRASH_WINDOW_S = 0.3;
/** A tick that loses less than this is the drive pressing against the surface, not a blow — it carries no energy. */
const IMPACT_TICK_MIN_MPS = 0.5;
/** Landings slower than this are not worth a thud event. */
const LANDING_EVENT_MIN_MPS = 3;

/** Publish one priced hull impact or landing: the bus event, module states, the wreck announcement, the shake. */
function publishHullImpact(
  game: SoloGameState,
  entity: SoloEntity,
  bus: EventBus,
  rig: CameraRig | null,
  kind: HullImpactKind,
  closingMps: number,
  result: HullImpactResult | null,
): void {
  const damage = result?.damage ?? 0;
  if (entity.isPlayer && rig) rig.addTrauma(Math.min(0.55, 0.10 + closingMps * 0.030 + damage * 0.0006));
  bus.emit('tank:impact', {
    id: entity.id,
    specId: entity.specId,
    isPlayer: entity.isPlayer,
    speedMps: closingMps,
    pos: [entity.state.pos.x, entity.state.pos.y, entity.state.pos.z],
    // impact physics (2026-09-25): what the blow was and what it cost, for the HUD, the audio and the report
    cause: kind,
    // what it struck, for the crash's sound (2026-10-13; a landing struck the ground)
    struck: kind === 'impact' ? entity._struckKind ?? null : null,
    struckStructureId: kind === 'impact' ? entity._struckStructure ?? null : null,
    hard: true,
    damage,
    destroyed: !!result?.destroyed,
    modulesHit: result?.modulesHit ?? [],
    crewHit: result?.crewHit ?? [],
    timeS: game.timeS,
  });
  if (!result) return;
  for (const hit of result.modulesHit) {
    bus.emit('module:state', { id: entity.id, module: hit.module, state: hit.newState, source: 'impact' });
  }
  // a fatal crash or fall is self-inflicted: the hull is its own killer, as a burn-out is
  if (result.destroyed && !entity._destroyedAnnounced) announceDestroyed(game, bus, entity, entity.id, kind);
}

/**
 * Impact physics (owner 2026-09-25): price the hard contacts the movement step absorbed this tick. A blocked
 * drive against the map edge, a solid obstacle or a terrain wall is an `impact` on the closing speed the tracks
 * lost (a crash spread over consecutive ticks is priced once, on its accumulated closing speed); a landing is a
 * `fall` on the vertical closing speed the ride recorded, harder nose-first or on the roof. Tank-on-tank pushes
 * are left to the ram resolution (it prices both hulls together). Every event still plays the impact sound.
 */
function resolveTankImpacts(
  game: SoloGameState,
  entity: SoloEntity,
  bus: EventBus,
  rig: CameraRig | null,
  collider: CollisionBundle,
): void {
  const state = entity.state;
  const physics = game.ruleset.physics;
  const impact = state.impactMps;
  const hard = impact >= IMPACT_TICK_MIN_MPS && (state.impactSource === IMPACT_SOURCE_CLIFF ||
    (state.impactSource === IMPACT_SOURCE_COLLIDER && collider.hardContact));
  if (hard) {
    // the crash: this tick's lost closing speed joins the crash that began within the window, and only the new
    // energy is priced (a crash the movement spreads over two ticks costs exactly what one blow would)
    const fresh = game.timeS - (entity._impactAccumT ?? -1e9) > IMPACT_CRASH_WINDOW_S;
    const prior = fresh ? 0 : (entity._impactAccumMps ?? 0);
    const closing = prior + impact;
    entity._impactAccumMps = closing;
    if (fresh) entity._impactAccumT = game.timeS;
    const fx = detMath.sin(state.yaw), fz = detMath.cos(state.yaw);
    // the struck face looks into the obstacle: opposite the push
    const faceForward = -(state.impactNx * fx + state.impactNz * fz);
    const sideSign = Math.sign(-(state.impactNx * fz - state.impactNz * fx));
    const result = resolveHullImpact({
      combat: entity.combat, massTons: entity.spec.weightTons, physics, kind: 'impact',
      closingMps: closing, priorClosingMps: prior, faceForward, sideSign, attitudeFactor: 1, rng: game.combatRng,
    });
    if (result || (impact > 1.5 && game.timeS - (entity._lastImpactT || -1) > IMPACT_CRASH_WINDOW_S)) {
      entity._lastImpactT = game.timeS;
      if (state.impactSource === IMPACT_SOURCE_CLIFF) { entity._struckKind = 'cliff'; entity._struckStructure = null; }
      publishHullImpact(game, entity, bus, rig, 'impact', closing, result);
    }
    // destruction: the structure the hull struck takes the crash's energy (docs/DESTRUCTION.md §4.4)
    if (entity._ramRecord && state.impactSource === IMPACT_SOURCE_COLLIDER) {
      game._destruction?.ram(entity._ramRecord, entity.spec.weightTons, closing, prior,
        state.pos.x, state.pos.y, state.pos.z, -state.impactNx, -state.impactNz);
    }
  } else if (impact > 1.5 && game.timeS - (entity._lastImpactT || -1) > IMPACT_CRASH_WINDOW_S) {
    // a soft contact (another hull): the thud and the shake, the ram resolution prices it
    entity._lastImpactT = game.timeS;
    if (entity.isPlayer && rig) rig.addTrauma(Math.min(0.5, 0.10 + impact * 0.030));
    bus.emit('tank:impact', {
      id: entity.id, specId: entity.specId, isPlayer: entity.isPlayer, speedMps: impact,
      pos: [state.pos.x, state.pos.y, state.pos.z], cause: 'contact', hard: false, damage: 0,
    });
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
      closingMps: landing, priorClosingMps: 0, faceForward: 0, sideSign: 0, attitudeFactor, rng: game.combatRng,
    });
    if (result || landing >= LANDING_EVENT_MIN_MPS) publishHullImpact(game, entity, bus, rig, 'fall', landing, result);
  }
}

/** A world's support fields: the TypeScript's, and its kernels' (null: the world cannot ride them), each made once. */
interface SoloWorldSupport {
  typescript?: StructureSupportField;
  kernels?: StructureSupportField | null;
  /** The provider `kernels` came from. */
  provider?: SoloWorldKernels;
}
const structureSupportByWorld = new WeakMap<SoloWorld, SoloWorldSupport>();

/**
 * The world kernels for solo battles (on unless ?simKernels=ts; world/soloWorldKernels.ts, docs/RUST-KERNELS.md). Each
 * battle chooses once, at its setup (setupBattle, 2026-11-02 audit S2): a battle set up once they have loaded rides them
 * on a world that can — its ground mirrored onto them once for the world's life (the stamps laid so far, then every
 * change) and its hulls' support and obstacle query answered there, the same values as the TypeScript's — and a battle
 * set up before they land stays on the TypeScript, both its support and its query, to its end.
 */
interface SoloWorldKernels {
  /** Mirror this world's ground onto its own kernels; false when the world cannot ride them. */
  mirrorGround(world: SoloWorld, overlay: TerrainDeformation): boolean;
  /** The world's obstacle query on its kernels once its ground is mirrored (null: the TypeScript grid). */
  obstacleQuery?(world: SoloWorld): SoloWorld['queryObstacles'] | null;
  /** The world's structure support field over `terrain` (its ground's field), on its kernels. */
  supportField(world: SoloWorld, terrain: SoloHeightField): StructureSupportField;
}
let soloWorldKernels: SoloWorldKernels | null = null;
/** Set (or clear) the solo world kernels: battles set up from now on ride them. */
export function setSoloWorldKernels(kernels: SoloWorldKernels | null): void {
  soloWorldKernels = kernels;
}

/**
 * (local-fps-265) The obstacle query a battle's step reads: the world's grid on its kernels when the battle rides them (the
 * authority's own query: headlessCollisionWorld builds it on the same kernel grid), else the world's TypeScript grid.
 * The kernel grid holds the world grid's records in the same slots and answers bit for bit (docs/RUST-KERNELS.md); its
 * clearance scan takes the bots' solid sweeps (ai.ts solidAhead, avoidObstacles) off the TypeScript fallback. The
 * battle's setup mirrors the ground first (structureSupportFor), which makes the grid before the bots are built.
 */
/** The obstacle query a step reads on `world`: the battle's (setupBattle) when it was made for this world. */
function stepObstacleQuery(game: SoloGameState, world: SoloWorld | null | undefined): SoloWorld['queryObstacles'] {
  return world && game._obstacleWorld === world ? game._obstacleQuery ?? world.queryObstacles : world?.queryObstacles;
}

function simObstacleQuery(world: SoloWorld, kernels: SoloWorldKernels | null): SoloWorld['queryObstacles'] {
  if (!kernels?.obstacleQuery) return world.queryObstacles;
  structureSupportFor(world, kernels);
  return kernels.obstacleQuery(world) ?? world.queryObstacles;
}

const wreckEnvironmentByWorld = new WeakMap<SoloWorld, RigidEnvironment>();
/** Physics lane: what a turret body meets in this world — its deformed ground and its solid records (one grid a world). */
function wreckEnvironmentFor(world: SoloWorld, field: SoloHeightField): RigidEnvironment {
  let environment = wreckEnvironmentByWorld.get(world);
  if (!environment) {
    environment = createWreckEnvironment(wreckGroundSampler(field), world.getObstacles(), world.getColliders ? world.getColliders() : []);
    wreckEnvironmentByWorld.set(world, environment);
  }
  return environment;
}

interface SoloGround {
  overlay: TerrainDeformation;
  field: SoloHeightField;
  /** The field's contact height by movement's own rule (contact, else the fast, else the plain sampler), bound once. */
  contactAt: (x: number, z: number) => number;
}
const groundByWorld = new WeakMap<SoloWorld, SoloGround>();

/** Destruction (docs/DESTRUCTION.md §7): the ground this world's battles deform — its field plus an overlay each battle
 * resets (rubble mounds, craters); the world's own field is never touched. */
function groundFor(world: SoloWorld): SoloGround {
  let ground = groundByWorld.get(world);
  if (!ground) {
    const overlay = createTerrainDeformation();
    const field = createDeformedHeightField(world.heightField, overlay);
    const sample = field.getContactHeightAt ?? field.getHeightAtFast ?? field.getHeightAt;
    ground = { overlay, field, contactAt: (x, z) => sample.call(field, x, z) };
    groundByWorld.set(world, ground);
  }
  return ground;
}

/** Round 30: the height field every hull rides on — terrain plus the tops of the primitives it stands on — on `kernels`
 * when the world can ride them, else the TypeScript's. */
function structureSupportFor(world: SoloWorld, kernels: SoloWorldKernels | null): StructureSupportField {
  let support = structureSupportByWorld.get(world);
  if (!support) structureSupportByWorld.set(world, support = {});
  if (kernels) {
    if (support.provider !== kernels) {
      const ground = groundFor(world);
      support.provider = kernels;
      support.kernels = kernels.mirrorGround(world, ground.overlay) ? kernels.supportField(world, ground.field) : null;
    }
    if (support.kernels) return support.kernels;
  }
  return support.typescript ??= createStructureSupportField(groundFor(world).field, world);
}

/** The support field a step reads on `world`: the battle's (setupBattle chose it) when it was made for this world. */
function stepSupportField(game: SoloGameState, world: SoloWorld): StructureSupportField {
  return game._obstacleWorld === world && game._supportField ? game._supportField : structureSupportFor(world, null);
}

function stepTankMovement(
  game: SoloGameState,
  bus: EventBus,
  world: SoloWorld,
  rig: CameraRig | null,
  collider: CollisionBundle,
): void {
  const support = stepSupportField(game, world);
  for (const entity of game.tanks) {
    // wrecks stay in the step (2026-09-19): readDebuffs marks them immobile / skidding, so a destroyed hull
    // keeps its momentum, its ballistic arc and its ground contact instead of freezing where it died
    if (entity.modeActive === false) continue;
    if (isGunship(entity)) continue;
    collider.setSelf(entity);
    // round 30: a hull above a building's roof stands on it (structureSupport.ts); the belly line is the hull's root, as
    // on the authority: the footprint's underside (hullSupportPose, from the spec's anatomy) is measured from it, as the
    // obstacle solver's standing rule measures it (275: the solo step added the drawn model's lowest surface, judging a
    // step 1.4-4.3 cm lower than its own obstacle solver did, so a step in that band was neither floor nor wall)
    support.beginHull(entity.state.pos.x, entity.state.pos.z,
      entity.state.pos.y, hullSupportPose(entity.spec, entity.state, _supportPose));
    // Park the carrier only during ground integration; preserve held flight controls
    // for additional fixed steps when rendering slower than the simulation.
    const parking = entity.aerial?.kind === 'drone' && entity.aerial.active;
    const { throttle, steer, brake, aimLocked } = entity.input;
    if (parking) { entity.input.throttle = 0; entity.input.steer = 0; entity.input.brake = true; entity.input.aimLocked = true; }
    entity._struckKind = null;
    entity._struckStructure = null;
    entity._ramRecord = null;
    entity._ramKeep = undefined;
    try { updateTank(entity, support, SIM_DT, collider.collide); }
    finally { if (parking) { entity.input.throttle = throttle; entity.input.steer = steer; entity.input.brake = brake; entity.input.aimLocked = aimLocked; } }
    if (entity._ramKeep !== undefined) entity.state.speed *= entity._ramKeep;
    resolveTankImpacts(game, entity, bus, rig, collider);
  }
}

function resolveCrushContacts(
  collider: CollisionBundle,
  world: SoloWorld,
  bus: EventBus,
): void {
  for (const contact of collider.pendingCrush) {
    const obstacle = contact.ob;
    if (obstacle.crushed) continue;
    const entity = contact.ent;
    const directionSign = Math.sign(entity.state.speed || 1);
    const directionX = detMath.sin(entity.state.yaw) * directionSign;
    const directionZ = detMath.cos(entity.state.yaw) * directionSign;
    const overrunMps = Math.abs(entity.state.speed);
    // (round 2 U28; 268) the world's crush first, on a record still standing, as the authority crushes (destroyObstacle):
    // a prop the world refuses stands and slows nothing (marked crushed first, the headless world refused every crush and
    // left the prop's other records and the tree's canopy up). The world's crush fells a felled tree's canopy with its
    // trunk (felledTrees.ts, the headless world's crushObstacle; destruction, docs/DESTRUCTION.md §6): only a world that
    // crushes nothing leaves the canopy to the step
    if (world.crushObstacle) {
      if (world.crushObstacle(obstacle, directionX, directionZ, overrunMps) === false) continue;
    } else if (obstacle.treeIdx != null && obstacle.shape2 && world.getConcealment) {
      fellConcealersAt(world.getConcealment(), obstacle.shape2.cx, obstacle.shape2.cz);
    }
    obstacle.crushed = true;
    entity.state.speed *= obstacle.crushKeep ?? CRUSH_SPEED_KEEP;
    bus.emit('prop:crushed', {
      id: entity.id,
      specId: entity.specId,
      isPlayer: entity.isPlayer,
      speedMps: Math.abs(entity.state.speed),
      kind: obstacle.kind || 'tree',
      h: obstacle.max[1] - obstacle.min[1],
      pos: [
        (obstacle.min[0] + obstacle.max[0]) * 0.5,
        obstacle.min[1],
        (obstacle.min[2] + obstacle.max[2]) * 0.5,
      ],
      dir: [directionX, 0, directionZ],
    });
  }
  collider.pendingCrush.length = 0;
}

function ramPairKey(contact: RamContact): string {
  return contact.a.id < contact.b.id
    ? `${contact.a.id}|${contact.b.id}`
    : `${contact.b.id}|${contact.a.id}`;
}

function emitRamModuleHits(
  bus: EventBus,
  entity: SoloEntity,
  hits: RamModuleHit[],
): void {
  for (const hit of hits) {
    bus.emit('module:state', {
      id: entity.id, module: hit.module, state: 'red', source: 'ram',
    });
  }
}

function resolveRamDamage(
  game: SoloGameState,
  cooldowns: Map<string, number>,
  key: string,
  contact: RamContact,
): RamResolution | null {
  const previousContactS = cooldowns.get(key);
  if (previousContactS !== undefined && game.timeS >= previousContactS &&
      game.timeS - previousContactS < RAM_PAIR_COOLDOWN_S) return null;
  const { a, b } = contact;
  // impact physics: the pool splits by mass, by who brought the closing speed and by the face each hull took it on, and a
  // lethal ram reddens the struck track and the drivetrain — the authority's one rule (sim/impact.ts resolveRamPairDamage;
  // a wreck rams nothing, and a teammate contact is reported with no damage or kill credit: 2026-11-02 audit M6)
  const dealt = resolveRamPairDamage(game.ruleset.physics, contact);
  if (!dealt) return null;
  cooldowns.set(key, game.timeS);
  const { damageA, damageB, bWasDestroyed: bWasWreck, aModulesHit, bModulesHit } = dealt;
  // Sword Tanks: a ram's blow is a blow a ring-out credits (the stranded rule reads the ledger), as the authority's is
  if (game.ruleset.stranded && !dealt.friendly) {
    if (damageB > 0) game._recentDamage?.record(b.id, a.id, game.timeS);
    if (damageA > 0) game._recentDamage?.record(a.id, b.id, game.timeS);
  }
  return {
    a,
    b,
    bWasWreck,
    friendly: dealt.friendly,
    playerJolt: a.isPlayer ? dealt.joltA : (b.isPlayer ? dealt.joltB : 0),
    event: {
    aId: a.id,
    bId: b.id,
    aSpecId: a.specId,
    bSpecId: b.specId,
    dmgA: damageA,
    dmgB: damageB,
    closingMps: contact.closing,
    aIsPlayer: !!a.isPlayer,
    bIsPlayer: !!b.isPlayer,
    pos: [
      (a.state.pos.x + b.state.pos.x) * 0.5,
      (a.state.pos.y + b.state.pos.y) * 0.5,
      (a.state.pos.z + b.state.pos.z) * 0.5,
    ],
    normal: [contact.nx, 0, contact.nz],
    timeS: game.timeS,
    aModulesHit,
    bModulesHit,
    },
  };
}

function publishRamDamage(
  game: SoloGameState,
  bus: EventBus,
  rig: CameraRig | null,
  resolution: RamResolution,
): void {
  const { a, b, bWasWreck, friendly, playerJolt, event } = resolution;
  // a teammate contact kills nothing (a shoved friendly wreck is no lethal ram to replay)
  if (game.killcam && !friendly && (a.combat.destroyed || b.combat.destroyed)) {
    game.killcam.onRam(event, a, b);
  }
  emitRamModuleHits(bus, a, event.aModulesHit);
  emitRamModuleHits(bus, b, event.bModulesHit);
  if (b.combat.destroyed && !bWasWreck && !b._destroyedAnnounced) {
    announceDestroyed(game, bus, b, a.id, 'ram');
  }
  if (a.combat.destroyed && !a._destroyedAnnounced) {
    announceDestroyed(game, bus, a, bWasWreck ? null : b.id, 'ram');
  }
  // the cab's jolt follows what the contact priced on the player's hull, a teammate's shove included (it deals nothing)
  if (rig && playerJolt > 0) {
    rig.addTrauma(Math.min(0.55, 0.12 + playerJolt * 0.0009));
  }
  bus.emit('tank:ram', event);
}

/**
 * Sword Tanks (sword-tanks-281; the moves sword-combos-283): every blade once a tick after the hulls' contacts, in roster
 * order, the authority's place and rule (sim/swordBlades.ts; authoritativeMatch.ts resolveBlades). A move started is
 * named; a strike is the striker's damage, its module's and, lethal, its kill; a clash and a parry deal nothing; a press
 * refused is told to the player.
 */
const _bladeEvents: BladeEvent[] = [];
function resolveBlades(game: SoloGameState, bus: EventBus): void {
  _bladeEvents.length = 0;
  stepSwordBlades(game.tanks as unknown as BladeHull[], game.ruleset.sword!, game.timeS, SIM_DT, _bladeEvents);
  for (const event of _bladeEvents) {
    switch (event.kind) {
      case 'move':
        bus.emit('tank:move', { id: event.id, stance: event.stance, move: event.move, step: event.step, windupS: event.windupS,
          timeS: event.timeS });
        continue;
      case 'refused':
        if (game.tankById.get(event.id)?.isPlayer) bus.emit('tank:swordRefused', { id: event.id, reason: event.reason });
        continue;
      case 'clash':
        bus.emit('tank:clash', { aId: event.aId, bId: event.bId, speedMps: event.speedMps, pos: [event.x, event.y, event.z] });
        continue;
      case 'parry':
        bus.emit('tank:parry', { attackerId: event.attackerId, defenderId: event.defenderId, broken: event.broken,
          pos: [event.x, event.y, event.z] });
        continue;
      case 'strike': {
        // a blade strikes only a live hull with its state and combat (stepSwordBlades' own gate)
        const attacker = game.tankById.get(event.attackerId), target = game.tankById.get(event.targetId) as SoloEntity | undefined;
        if (!attacker || !target) continue;
        game._recentDamage?.record(target.id, attacker.id, game.timeS);
        bus.emit('tank:blade', { attackerId: attacker.id, targetId: target.id, damage: event.damage, zone: event.zone,
          speedMps: event.speedMps, stance: event.stance, move: event.move, step: event.step, streak: event.streak,
          pos: [event.x, event.y, event.z], targetMaxHp: target.combat.maxHp, timeS: game.timeS });
        if (event.module && event.moduleState) {
          bus.emit('module:state', { id: target.id, module: event.module, state: event.moduleState, source: 'blade' });
        }
        if (event.killed && !target._destroyedAnnounced) announceDestroyed(game, bus, target, attacker.id, 'blade');
      }
    }
  }
}

function resolveRamContacts(
  game: SoloGameState,
  bus: EventBus,
  rig: CameraRig | null,
  collider: CollisionBundle,
): void {
  const rams = collider.pendingRams;
  if (!rams.length) return;
  game._ramPairT ||= new Map();
  const cooldowns = game._ramPairT;
  const best = collider.ramBestByPair;
  best.clear();
  for (const contact of rams) {
    const key = ramPairKey(contact);
    const previous = best.get(key);
    if (!previous || contact.closing > previous.closing) best.set(key, contact);
  }
  for (const [key, contact] of best) {
    // impact physics: every horizontal contact exchanges momentum (the pushed hull moves, the rammer keeps its
    // share) whether or not the pair is inside the damage cooldown; a roof landing already had its impulse
    if (!contact.vertical) {
      normalizeRamContact(contact);
      exchangeRamMomentum(contact.a.state, contact.b.state, contact.nx, contact.nz,
        contact.a.spec.weightTons, contact.b.spec.weightTons, contact.vAn, contact.vBn, game.ruleset.physics.ramRestitution);
    }
    const resolution = resolveRamDamage(game, cooldowns, key, contact);
    if (resolution) publishRamDamage(game, bus, rig, resolution);
  }
  best.clear();
  rams.length = 0;
}

const reloadEventIndicatorScratch: MagazineIndicator = { rounds: 0, capacity: 0, launcher: false };
function emitReloadProgress(
  entity: SoloEntity,
  bus: EventBus,
  reloadStartedAtS: number,
  reloadKind: string,
  done: boolean,
): void {
  if (reloadStartedAtS <= 0 || !entity.isPlayer) return;
  const combat = entity.combat;
  const reload = combat.reload;
  const event = entity._reloadEvent || (entity._reloadEvent = {
    t: 0, total: 0, progress: 0, kind: 'ready', caliberMm: 0,
    magazineRounds: 0, magazineCapacity: 0, done: false,
  });
  const shell = entity.spec.gun.shells[combat.shellSlot] || entity.spec.gun.shells[0];
  event.t = reload.t;
  event.total = reload.totalS;
  event.progress = reload.totalS > 0
    ? Math.max(0, Math.min(1, 1 - reload.t / reload.totalS)) : 1;
  event.kind = reloadKind;
  event.caliberMm = shell?.caliberMm || entity.spec.gun.caliberMm || 100;
  const indicator = magazineIndicator(combat, entity.spec, reloadEventIndicatorScratch);
  event.magazineRounds = indicator?.rounds || 0;
  event.magazineCapacity = indicator?.capacity || 0;
  event.done = done;
  bus.emit('player:reload', event);
}

function stepReloadAndFire(
  game: SoloGameState,
  bus: EventBus,
  rig: CameraRig | null,
): void {
  for (const entity of game.tanks) {
    const combat = entity.combat;
    if (entity.modeActive === false || combat.destroyed) continue;
    const reloadStartedAtS = combat.reload.t;
    const reloadKind = combat.reload.kind;
    const done = tickReload(combat, SIM_DT);
    emitReloadProgress(entity, bus, reloadStartedAtS, reloadKind, done);
    // Sword Tanks: blades only, no gun (the blade replaces the barrel; owner 2026-12-02), as the authority
    if (!game.ruleset.sword) tryFire(game, entity, bus, rig);
  }
}

const auxiliaryRay = new THREE.Vector3();
const auxiliaryContexts=battleCache<Parameters<typeof stepRoofGun>[3]>();
function stepAuxiliarySystems(game: SoloGameState, world: SoloWorld, bus: EventBus): void {
  if (game.result) return;
  let context=auxiliaryContexts.get(game);
  if(!context){const groundHeightAt = groundFor(world).field.getHeightAt;context = {
    entities: game.tanks,
    visible: (target: {id:string}, shooter: import('../sim/spotting.ts').SpottingTank) => !!game.spotting?.isSpotted(target.id, shooter.team, shooter),
    clear: (a: THREE.Vector3,b: THREE.Vector3) => {
      if (smokeBlocks(game.auxiliarySmokeScreens||[],a,b,game.timeS,groundHeightAt)) return false;
      auxiliaryRay.copy(b).sub(a); const distance=auxiliaryRay.length(); auxiliaryRay.normalize();
      const hit=world.raycast(a,auxiliaryRay,distance); return !hit || hit.dist>=distance-.5;
    },
    // VH.15 counter-drone: the mode's rule, and the airframe's strikes kept by the drone flight (sim/aerialCombat.ts)
    counterDrone: game.ruleset.counterDrone === true,
    droneHit: (carrier: SoloEntity, chance: number, shooter: SoloEntity) => {
      if (strikeDrone(carrier, chance)) bus.emit('drone:down', { id: carrier.id, killerId: shooter.id, shellId: droneShellId(carrier) });
    },
    // Air Support's counter-air: the stations engage the other side's aircraft (sim/airSupport.ts)
    ...(game.matchModeController?.airSupport ? { counterAir: soloCounterAir(game) } : {}),
  };auxiliaryContexts.set(game,context);}
  context.entities=game.tanks;
  const screens=game.auxiliarySmokeScreens;
  if(screens)for(let i=screens.length-1;i>=0;i--)if(game.timeS-screens[i]!.born>18)screens.splice(i,1);
  // a held battle's bots (devBattleHold.ts) fire no roof gun and ask for nothing
  const held=battleHeld(game);
  for(const entity of game.tanks){if(held&&entity!==game.player)continue;
    const bits=entity.input.auxiliaryBits||0; entity.input.auxiliaryBits=0;
    if(bits&2048)game.matchModeController?.requestSupply(entity.id,'ammo',game.timeS);
    if(bits&4096)game.matchModeController?.requestSupply(entity.id,'heal',game.timeS);
    // Air Support: an airstrike called at the crew's aim point (the strike view's reticle)
    const air=game.matchModeController?.airSupport;
    if(air)for(const kind of AIR_STRIKE_KINDS)if(bits&AIR_STRIKE_BITS[kind])air.requestStrike(entity.id,kind,entity.input.aimPoint.x,entity.input.aimPoint.z,game.timeS);
    // (2026-10-09) the canisters fly through the world's own collision: they bounce off walls, and the clouds stay out
    // of the houses beside them
    // the canister lands on the match's ground (its craters and heaps), as the authority's does
    // (FX lane 2026-10-17) on its map's wind (smokeScreen.ts smokeWindForMap)
    if(bits&64 && requestAuxiliary(entity,'smoke',game.timeS,groundFor(world).field.getHeightAt,world,smokeWindForMap(game.mapId))){
      const screens=game.auxiliarySmokeScreens??=[];screens.push(entity.combat.auxiliary!.smoke!);
      if(screens.length>84)screens.shift();
      bus.emit('auxiliary:smokeScreens',{screens});
    }
    if(bits&128)requestAuxiliary(entity,'lights',game.timeS);
    if(bits&512)requestAuxiliary(entity,'lightsOff',game.timeS);
    if(bits&256)requestAuxiliary(entity,'roofGun',game.timeS);
    // Sword Tanks: no roof gun either (blades only), as the authority
    if(game.ruleset.sword)continue;
    if(stepRoofGun(entity,game.timeS,SIM_DT,context))fireAuxiliaryShot(game,entity);
    // VH.02: a multi-station vehicle's later roof stations (the M551A1 TTS's M2 beside its 30 mm), in station order
    for(let station=1,stations=roofStationCount(entity.spec);station<stations;station++)
      if(stepRoofStation(entity,station,game.timeS,SIM_DT,context))fireAuxiliaryShot(game,entity);
  }
}
/** Air Support's counter-air for the solo battle's roof stations: the nearest enemy aircraft, and its share of a round. */
const _soloAirPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, bank: 0 };
function soloCounterAir(game: SoloGameState): NonNullable<Parameters<typeof stepRoofGun>[3]['counterAir']> {
  return {
    nearest(shooter, origin, rangeM, out, roundMps) {
      const air = game.matchModeController?.airSupport;
      const strike = air?.aircraftWithin(shooter.team === 'enemy' ? 'bravo' : 'alpha', origin.x, origin.y, origin.z, rangeM, game.timeS);
      if (!air || !strike) return null;
        const pose = air.aircraftPoseOf(strike, game.timeS, _soloAirPose);
        // led: where the aircraft will be when the round meets it (its flight is the record's: exact)
        const leadS = detMath.hypot(pose.x - origin.x, pose.y - origin.y, pose.z - origin.z) / Math.max(1, roundMps);
        air.aircraftPoseOf(strike, game.timeS + leadS, _soloAirPose);
        out.set(_soloAirPose.x, _soloAirPose.y, _soloAirPose.z);
      return strike;
    },
    hit(aircraft, chance, shooter) {
      game.matchModeController?.airSupport?.counterAirHit(aircraft as AirStrike, chance, shooter.id, game.timeS);
    },
  };
}

/** The shell a roof station just fired (auxiliaryShot), in the solo battle. */
function fireAuxiliaryShot(game: SoloGameState, entity: SoloEntity): void {
  const shell=acquireShell(auxiliaryShot.shell,entity.id,entity.isPlayer,auxiliaryShot.origin,auxiliaryShot.direction,game.nextShellId++);
  shell.roofStation=true;
  shell.rocket=false;shell.gravityMps2*=entity.modeGravityScale??1;game.shells.push(shell);
  game.spotting?.notifyFired(entity.id,game.timeS,auxiliaryShot.shell.caliberMm);
}

function stepFireDamage(game: SoloGameState, bus: EventBus): void {
  game.fireTickAcc += SIM_DT;
  if (game.fireTickAcc < FIRE_TICK_S) return;
  game.fireTickAcc -= FIRE_TICK_S;
  for (const entity of game.tanks) {
    const combat = entity.combat;
    if (entity.modeActive === false || combat.destroyed || !combat.fire.burning) continue;
    const result = tickFire(entity, game.combatRng);
    if (result.extinguished) bus.emit('tank:fire', { id: entity.id, burning: false });
    // (death-flow-275 R8) the crew that set the fire is the killer; a fire-cooked rack is an ammo-rack kill
    if (result.destroyed && !entity._destroyedAnnounced) {
      announceDestroyed(game, bus, entity, game._fireCredit?.killerOf(entity.id) ?? entity.id, fireDeathCause(result.ammoRacked));
    }
    if (result.extinguished || result.destroyed) game._fireCredit?.clear(entity.id);
  }
}

function stepMatchMode(game: SoloGameState, bus: EventBus): MatchModeResult | null {
  // a held step's losses to the player are undone before the mode and the verdict read them, and the mode's own bot
  // calls (Air Support's call-ins) wait with its bots (devBattleHold.ts; round 8 merge review r1)
  const held = battleHeld(game);
  if (held) undoHeldDamage(game, bus);
  const outcome = game.matchModeController?.step(SIM_DT, game.timeS, held) || null;
  // Sword Tanks' stranded hulls the step scuttled (the strand hook), announced as the authority emits them
  if (game._strandedDeaths?.length) {
    for (const death of game._strandedDeaths) {
      if (!death.ent._destroyedAnnounced) announceDestroyed(game, bus, death.ent, death.killerId, death.cause);
    }
    game._strandedDeaths.length = 0;
  }
  // a watched battle with no driver reads the mode from the battle's side (watchSeat.ts watchViewer)
  const perspective = game.player ?? (game.watch ? watchViewer(game) : null);
  if (game.matchModeState && perspective) {
    if (game.ruleset.gunGame || game.ruleset.infection || game.ruleset.aerial || game.ruleset.airSupport) {
      game.matchModeState = game.matchModeController!.serialize(perspective.id);
    }
    game.matchModeState.playerAmmo = totalAmmunition(perspective.combat);
    game.matchModeState.playerAmmoCapacity = totalAmmunitionCapacity(perspective.combat);
  }
  for (const event of game.modeEvents) {
    bus.emit(event.type.replace(/^mode_/, 'mode:'), event.payload);
  }
  game.modeEvents.length = 0;
  return outcome;
}

function applyTimedModeResult(game: SoloGameState, playerTeam: 'alpha' | 'bravo'): void {
  const limitS = game.ruleset.timeLimitS;
  if (!game.matchModeController || limitS == null || game.timeS < limitS) return;
  const score = game.matchModeController.state.score;
  // a level score resolves by the ruleset: Standard rules draw, a campaign sortie is lost
  // (death-flow-275) the higher score is the seat's side's victory, whichever side the seat stands on (a Watch seat on bravo)
  game.result = score.alpha === score.bravo ? (game.ruleset.timeout === 'defeat' ? 'defeat' : 'draw')
    : (score.alpha > score.bravo) === (playerTeam === 'alpha') ? 'victory' : 'defeat';
  game.resultReason = 'time_limit';
}

function applyEliminationResult(
  game: SoloGameState,
  enemiesLeft: number,
  alliesLeft: number,
): void {
  const sideWiped = !!verdictSeat(game)?.combat.destroyed && alliesLeft === 0;
  // death-flow-275 R2, the authority's law: both sides wiped out in one step is a draw
  if (enemiesLeft === 0 && sideWiped) {
    game.result = 'draw';
    game.resultReason = 'elimination';
  } else if (enemiesLeft === 0) {
    game.result = 'victory';
    game.resultReason = 'elimination';
  } else if (sideWiped) {
    game.result = 'defeat';
    game.resultReason = 'elimination';
  } else if (game.ruleset.timeLimitS != null && game.timeS >= game.ruleset.timeLimitS) {
    game.result = game.ruleset.timeout === 'defeat' ? 'defeat' : 'draw';
    game.resultReason = 'time_limit';
  }
}

/**
 * (leave-no-loss-276; Kevin 2026-11-24: "leaving battles early should not count as a loss") Leaving a battle that keeps
 * records before its verdict has no result: the records hear `battle:ended` with result 'left' (game/battleOutcome.ts),
 * reason 'left' and `left: true`, and stand it in the history as "Left" without counting it toward any total (the report
 * and its presentation stand down for it: the player is on the way to the Garage). The battle's own state takes no
 * verdict, so no ending beat starts under the return's veil. A practice battle (the range, training), a watched or a
 * couch battle records nothing, as at their end. Returns whether the leave was recorded.
 */
export function recordBattleLeft(game: SoloGameState, bus: EventBus): boolean {
  if (game.result !== null || !game.ruleset.records || game.ruleset.watch || game.ruleset.couch) return false;
  emitBattleEnded(game, bus, { result: 'left', reason: 'left' });
  return true;
}

function emitBattleEnded(game: SoloGameState, bus: EventBus,
  left: { result: 'left'; reason: 'left' } | null = null): void {
  bus.emit('battle:ended', {
    result: left?.result ?? game.result,
    reason: left?.reason ?? game.resultReason,
    ...(left ? { left: true } : {}),
    timeS: game.timeS,
    map: game.mapId,
    // 2026-09-14: the profile and campaign records read mapId / durationS (map / timeS stay for the
    // older listeners); the campaign debrief needs the operation, the allies lost and the clock
    mapId: game.mapId,
    durationS: game.timeS,
    campaignOperationId: game.campaignOperationId,
    timeLimitS: game.ruleset.timeLimitS,
    alliesLost: game.tanks.filter((entity) =>
      entity.team === 'player' && entity.id !== verdictSeat(game)?.id && entity.combat.destroyed).length,
    // a watched battle (WATCH_RULES): no record reads it (matchRuleset.ts battleKeepsRecords); its report heads with the
    // mode's score by side, as the HUD showed it (a battle scored by kills, or the Horde's waves, reads its kills)
    watch: !!game.ruleset.watch,
    score: game.ruleset.watch ? watchedScore(game) : null,
    // a couch battle (COUCH_RULES): no record reads it (guests have no profile)
    couch: !!game.ruleset.couch,
    // campaign slice 4 (2026-09-12): the campaign record needs the mode and the line state
    gameMode: game.gameMode,
    line: game.matchModeState?.line ? { ...game.matchModeState.line } : null,
    // battle endings (2026-09-25): the Horde report names the wave the last stand fell on
    hordeWave: game.matchModeState?.horde ? game.matchModeState.horde.wave : null,
    // (endscreen-modes-275) the mode's figures the HUD showed as the battle ended (sim/modeEndReport.ts): the report's tiles
    modeReport: modeEndReport(game.matchModeState, (game.player ?? (game.watch ? watchViewer(game) : null))?.id),
    // Jev commander (2026-09-25): the report names who commanded each side, and the commander's tallies
    brains: { enemy: (game.brains ?? DEFAULT_BRAIN_SETTINGS).opponent, allies: game.jev?.teams.includes('player') ? 'jev' : 'classic' },
    jev: game.jev ? game.jev.stats() : null,
    roster: game.tanks.map((entity) => ({
      id: entity.id,
      specId: entity.specId,
      vehicle: entity.spec.name,
      // (endscreen-modes-275) a named hull's own name (a couch seat's, a named tank's): the report's callsign, as the HUD's
      ...((entity as { displayName?: string | null }).displayName ? { displayName: (entity as { displayName?: string | null }).displayName } : {}),
      // (ac130-fx-228) the gunship's pilot: the report names the AC-130 (ui/killSourceIdentity.ts), not the garage tank
      ...(isGunship(entity) ? { aircraft: true } : {}),
      team: entity.team,
      alive: !entity.combat.destroyed,
      isPlayer: game.player?.id === entity.id,
    })),
  });
}

function watchedScore(game: SoloGameState): { alpha: number; bravo: number } | null {
  const mode = game.matchModeState;
  if (!mode || mode.id === 'standard' || mode.horde) return null;
  return { alpha: Math.round(mode.score.alpha || 0), bravo: Math.round(mode.score.bravo || 0) };
}

function settleBattleResult(
  game: SoloGameState,
  bus: EventBus,
  modeOutcome: MatchModeResult | null,
): void {
  // the verdict's side is the player's, or a watched battle's human seat's whoever drives it (watchSeat.ts)
  const seat = verdictSeat(game);
  // a held battle reaches no verdict until its release; the mode's outcome repeats until then (devBattleHold.ts)
  if (game.result !== null || !seat || battleHeld(game)) return;
  let enemiesLeft = 0;
  let alliesLeft = 0;
  for (const entity of game.tanks) {
    if (entity.combat.destroyed) continue;
    if (entity.team === 'enemy') enemiesLeft++;
    else if (entity.id !== seat.id) alliesLeft++;
  }
  // a watched battle's verdict reads the side the seat opened on (an Infected seat may since have risen infected)
  const seatTeam = game.watch?.team ?? seat.team;
  const playerTeam = rulesetVerdictSide(game.ruleset, seatTeam === 'enemy' ? 'bravo' : 'alpha');
  if (modeOutcome) {
    game.result = modeOutcome.result === 'draw' ? 'draw'
      : modeOutcome.result === playerTeam ? 'victory' : 'defeat';
    game.resultReason = modeOutcome.reason;
  } else if (!game.matchModeController || game.matchModeController.usesElimination) {
    applyEliminationResult(game, enemiesLeft, alliesLeft);
  } else {
    applyTimedModeResult(game, playerTeam);
  }
  // a verdict the mode did not reach latches as the mode controller's own (audit M3, as the authority's finishMatch
  // tells it): through the ending hold the mode scores, respawns and starts waves no more, and names no other winner
  if (game.result !== null && !modeOutcome) {
    const winner = game.result === 'draw' ? 'draw' : (game.result === 'victory') === (playerTeam === 'alpha') ? 'alpha' : 'bravo';
    game.matchModeController?.matchEnded(winner, game.resultReason ?? '');
  }
  if (game.result !== null) {
    game.resultTimeS = game.timeS;
    game.jev?.stop();
    emitBattleEnded(game, bus);
  }
}

/**
 * Battle endings (owner 2026-09-25: "handle battle ends better"): the verdict silences every gun — bots and
 * player alike — while the ruleset's post-verdict hold keeps the rest of the world alive (wrecks settle, fires
 * burn, shells already in flight land) under the ending beat. The AI keeps steering; only its trigger is cut.
 */
function silenceGunsAfterVerdict(game: SoloGameState): void {
  if (game.result === null) return;
  for (const entity of game.tanks) entity.input.fire = false;
}

let _aerialWorldGame: SoloGameState | null = null, _aerialWorldSource: SoloWorld | null = null;
const _aerialWorld: AerialWorldQuery = {
  raycast: (origin, direction, maxDist) => _aerialWorldSource?.raycast(origin, direction, maxDist) ?? null,
  tankAlong: (origin, direction, maxDist, ownerId) => (
    _aerialWorldGame ? droneTankAlong(_aerialWorldGame.tanks, origin, direction, maxDist, ownerId) : null
  ),
};

/**
 * (battle-spikes-253) The drones' id and launch callbacks, made outside simStep: closures made inside it shared the
 * call's context with every variable any of its closures reads — the step's collider among them — so the callbacks the
 * first battle made kept that battle's collision bundle, and through it its world, alive in every Garage after (the
 * memory probe's retainer path: __DEBUG.game.aerialCallbacks.nextId → context → collider.collide → the world).
 */
function createAerialCallbacks(game: SoloGameState): NonNullable<SoloGameState['aerialCallbacks']> {
  return { nextId: () => game.nextShellId++, launch: (shell) => { game.shells.push(shell); } };
}

/**
 * One fixed simulation step. Ordering is authoritative: AI writes input before
 * movement (from the sensing the previous step ended with); contacts resolve
 * before weapons; projectiles resolve before damage timers; spotting senses the
 * settled world before the mode reads it; objective state settles before the
 * match verdict. The authority's stepPlaying keeps the same order.
 */
/** The solo battle's side of Air Support's rounds: its tanks, its spotting (the mode's sides mapped to its teams), its
 *  ground, its shell ids, and the round announced to the presentation as the authority announces it (mode:strike_round). */
/** The step's world and bus, refreshed on every call: a later battle on the same page game aims at its own ground and
 *  announces on its own bus (improve-271 plan 032; the first battle's closures kept its world and bus). */
interface AirFireRef { world: SoloWorld; bus: EventBus }
const _airFireContexts = battleCache<{ context: AirSupportFireContext<SoloEntity>; ref: AirFireRef }>();
function airSupportFireContext(game: SoloGameState, bus: EventBus, world: SoloWorld): AirSupportFireContext<SoloEntity> {
  let entry = _airFireContexts.get(game);
  if (!entry) {
    const ref: AirFireRef = { world, bus };
    entry = { ref, context: {
      entities: game.tanks,
      isSpotted: (id, team) => (game.spotting ? game.spotting.isSpotted(id, team === 'alpha' ? 'player' : 'enemy') : true),
      teamOf: (entity) => (entity.team === 'enemy' ? 'bravo' : 'alpha'),
      terrainHeight: (x, z) => groundFor(ref.world).field.getHeightAt(x, z),
      nextId: () => game.nextShellId++,
      launch: (shell, strike) => {
        game.shells.push(shell as SoloGameState['shells'][number]);
        ref.bus.emit('mode:strike_round', strikeRoundPayload(shell, strike));
      },
    } };
    _airFireContexts.set(game, entry);
  }
  entry.ref.world = world;
  entry.ref.bus = bus;
  entry.context.entities = game.tanks;
  return entry.context;
}

export function simStep(
  game: SoloGameState,
  bus: EventBus,
  world: SoloWorld,
  rig: CameraRig | null,
  collider: CollisionBundle,
): void {
  // Past the ruleset's post-verdict hold the field stands still under the report (matchRuleset.endingHoldS).
  if (endingHoldExpired(game.ruleset, game.resultTimeS, game.timeS)) return;
  game.timeS += SIM_DT;
  game.tick++;
  // the battle's ground on the battle's clock, as the authority's (sim/authoritativeMatch.ts stepPlaying): a collapsed
  // structure's heap rises over RUBBLE_GROW_S with its fall (terrainDeformation). With no clock set, every heap of the
  // page's own battle stood up whole the instant its building came down, under the falling pieces (2026-10-29)
  groundFor(world).overlay.setTime(game.timeS);
  // the bots' opening routes are whole before any live step reads them (drainOpeningRoutes; empty after the first step),
  // planned on the clocked ground, as the authority refreshes its routes after its ground.setTime
  if (game.openingRouteJobs.length) drainOpeningRoutes(game);
  // the stage marks (game/frameStages.ts) only name the stage: null in a player's session, never a clock here
  const stages = frameStages;
  // (268) the mode route push, one for both drivers (sim/modeRoutePush.ts)
  pushModeRoutes(game.tanks, game.gameMode, game.ruleset, game.timeS, game._nextModeRouteS ??= { alpha: 0, bravo: 0 },
    (entity) => game.matchModeController?.botTarget(entity));
  stages?.stage(FRAME_STAGE.bots);
  // Jev commander (2026-09-25): due requests go out and arrived answers become orders before the controllers step
  if (game.jev && game._jevView) game.jev.step(game._jevView);
  stepHullControls(game, bus, world);
  silenceGunsAfterVerdict(game);
  stages?.stage(FRAME_STAGE.aerial);
  const aerialCallbacks = game.aerialCallbacks ??= createAerialCallbacks(game);
  // Drones fly the match-owned world collision (the shells' own raycast): look-ahead avoidance, never through it.
  _aerialWorldGame = game; _aerialWorldSource = world;
  for (const entity of game.tanks) stepAerial(entity, game.timeS, SIM_DT, aerialCallbacks.nextId, aerialCallbacks.launch, _aerialWorld);
  _aerialWorldGame = null; _aerialWorldSource = null;
  // Air Support: the airstrikes' rounds leave on the mode's clock, into the normal shells (sim/airSupportFire.ts)
  const airSupport = game.matchModeController?.airSupport;
  if (airSupport?.strikes.length) stepAirSupportFire(airSupport, game.timeS - SIM_DT, game.timeS, airSupportFireContext(game, bus, world));
  stages?.stage(FRAME_STAGE.movement);
  stepTankMovement(game, bus, world, rig, collider);
  stages?.stage(FRAME_STAGE.contacts);
  resolveTankBodyContacts(game.tanks, SIM_DT,
    (upper, lower, closing, nx, nz) =>
      collider.queueRam(upper, lower, closing, nx, nz));
  resolveCrushContacts(collider, world, bus);
  resolveRamContacts(game, bus, rig, collider);
  if (game.ruleset.sword) resolveBlades(game, bus);
  // (268) a bot rights itself on the timer, as the authority's do (sim/rollover.ts stepBotRollovers); a seat presses for it
  stepBotRollovers(game.tanks, SIM_DT, (entity) => bus.emit('tank:autoflip', { id: entity.id, specId: entity.specId }));
  // the hulls have moved: the turret bodies meet them where they stand now, before any shell this step is traced
  game._wreckTurrets?.step(game.tanks);
  stages?.stage(FRAME_STAGE.fire);
  stepReloadAndFire(game, bus, rig);
  stepAuxiliarySystems(game, world, bus);
  game.killcam?.recordSimStep(game);
  stages?.stage(FRAME_STAGE.shells);
  stepShells(game, bus, world);
  stages?.stage(FRAME_STAGE.damage);
  stepFireDamage(game, bus);
  tickRepairs(game, bus, SIM_DT);
  stages?.stage(FRAME_STAGE.destruction);
  stepDestruction(game, bus, world);
  // spotting once the hulls, shells and structures have settled, before the mode reads it: the authority's place
  // (stepPlaying updateVisibility), on the tick's clock; the next step's bots read it (2026-11-02 audit M6; 268)
  stages?.stage(FRAME_STAGE.spotting);
  stepSpotting(game, bus);
  stages?.stage(FRAME_STAGE.mode);
  settleBattleResult(game, bus, stepMatchMode(game, bus));
}

/**
 * Destruction: the light props within the reach of the blasts the match reported fall (the authority's
 * fellPropsByBlast: nearest first, at most PROP_FELL_PER_BLAST a blast, a tree's canopy stops concealing).
 */
const _blastCandidates: SoloObstacle[] = [];
const _blastFelled: SoloObstacle[] = [];
function fellBlastProps(game: SoloGameState, bus: EventBus, world: SoloWorld | null): void {
  const blasts = game._destructionBlasts;
  if (!blasts?.length) return;
  const query = stepObstacleQuery(game, world);
  if (!query || !world?.crushObstacle) { blasts.length = 0; return; }
  const obstacles = world.getObstacles();
  let budget = PROP_FELL_PER_TICK;
  for (let b = 0; b < blasts.length && budget > 0; b += 4) {
    const x = blasts[b], y = blasts[b + 1], z = blasts[b + 2], radius = propFellRadiusM(blasts[b + 3]);
    if (!(radius > 0)) continue;
    query(x - radius, z - radius, x + radius, z + radius, _blastCandidates);
    _blastFelled.length = 0;
    for (const obstacle of _blastCandidates) {
      // a pillbox takes a burst on its face as a hit (crushWorldPropFromShell), never a fall to a burst beside it
      if (!obstacle.crushable || obstacle.crushed || obstacle.min[1] > y + radius || isFortifiedCoverRecord(obstacle)) continue;
      const cx = (obstacle.min[0] + obstacle.max[0]) * 0.5, cz = (obstacle.min[2] + obstacle.max[2]) * 0.5;
      if (detMath.hypot(cx - x, cz - z) <= radius) _blastFelled.push(obstacle);
    }
    _blastFelled.sort((a, c) => {
      const da = detMath.hypot((a.min[0] + a.max[0]) * 0.5 - x, (a.min[2] + a.max[2]) * 0.5 - z);
      const dc = detMath.hypot((c.min[0] + c.max[0]) * 0.5 - x, (c.min[2] + c.max[2]) * 0.5 - z);
      return da - dc || obstacles.indexOf(a) - obstacles.indexOf(c);
    });
    const fell = Math.min(_blastFelled.length, PROP_FELL_PER_BLAST, budget);
    budget -= fell;
    for (let i = 0; i < fell; i++) {
      const obstacle = _blastFelled[i];
      const dx = (obstacle.min[0] + obstacle.max[0]) * 0.5 - x, dz = (obstacle.min[2] + obstacle.max[2]) * 0.5 - z;
      const length = detMath.hypot(dx, dz) || 1;
      // (round 2 U28; 268, item 8) the world first, as the authority fells (destroyObstacle): a prop the world refuses stands.
      // Marked crushed first, the headless world refused the fell and kept the tree's shell bands, so a later round struck
      // it. The world fells a tree's canopy with it (resolveCrushContacts)
      if (world.crushObstacle(obstacle, dx / length, dz / length, 6, 'shell') === false) continue;
      obstacle.crushed = true;
      bus.emit('prop:crushed', {
        cause: 'blast', speedMps: 6, kind: obstacle.kind || 'prop', h: obstacle.max[1] - obstacle.min[1],
        pos: [(obstacle.min[0] + obstacle.max[0]) * 0.5, obstacle.min[1], (obstacle.min[2] + obstacle.max[2]) * 0.5],
        dir: [dx / length, 0, dz / length],
      });
    }
  }
  blasts.length = 0;
  _blastCandidates.length = 0;
  _blastFelled.length = 0;
}

/** Destruction's end of step (the authority's advanceDestruction): queued collapses swap, stage events go out. */
function stepDestruction(game: SoloGameState, bus: EventBus, world: SoloWorld): void {
  const destruction = game._destruction;
  if (!destruction) return;
  // the tick's blasts fell their light props here, in report order (the authority's advanceDestruction alike)
  if (destruction.enabled) fellBlastProps(game, bus, world);
  destruction.step();
  const events = game._destructionEvents ??= [];
  events.length = 0;
  destruction.drainEvents(events);
  for (const event of events) bus.emit(DESTRUCTION_BUS_EVENTS.stage, event);
  // P2: holes and section falls, after the stages of the same tick (the log's order)
  const breaches = game._destructionBreaches ??= [];
  breaches.length = 0;
  destruction.drainBreaches(breaches);
  for (const breach of breaches) bus.emit(DESTRUCTION_BUS_EVENTS.breach, breach);
  const craters = game._destructionCraters ??= [];
  craters.length = 0;
  destruction.drainCraters(craters);
  for (const crater of craters) bus.emit(DESTRUCTION_BUS_EVENTS.crater, crater);
}

/**
 * Create the shared collision closure bundle for movement pushback.
 * @param {object} game game state
 * @param {object} world World
 * @returns {{collide:Function, setSelf:Function}}
 */
export function createCollider(game: SoloGameState, world: SoloWorld): CollisionBundle {
  return makeCollide(game, world);
}

/**
 * The proving ground's quick reset (v2 progression, 2026-10-17): every hull back on its mark at full health and full
 * rounds, the rounds in flight gone, the patrols restarted. Only a proving-ground battle resets; returns whether it did.
 */
export function resetProvingRange(game: SoloGameState): boolean {
  if (!game.ruleset.provingGround || !game.matchModeController || game.result !== null) return false;
  for (const shell of game.shells) {
    if (_shellPool.length < 64) _shellPool.push(shell);
  }
  game.shells.length = 0;
  // the player keeps the round they were testing (a revive loads the first slot)
  const player = game.player;
  const slot = player?.combat?.shellSlot ?? 0;
  game.matchModeController.reviveAll();
  if (game._provingPresentation) clearProvingMarks(game._provingPresentation);
  if (player?.combat && slot > 0 && selectShell(player.combat, slot, player.spec)) player.input.shellSlot = slot;
  for (const entity of game.tanks) entity._provingPatrol = entity._provingMark ? { dir: 1 } : null;
  return true;
}

/** Moving targets on or off (the proving ground's arrangement, through the ruleset), then a reset onto the marks. */
export function setProvingTargetsMoving(game: SoloGameState, moving: boolean): boolean {
  if (!game.ruleset.provingGround) return false;
  game.ruleset = matchRulesetFor(game.gameMode, null, moving ? { movingTargets: true } : null);
  if (game.matchModeState?.range) game.matchModeState.range.moving = !!game.ruleset.provingGround?.moving;
  return resetProvingRange(game);
}
