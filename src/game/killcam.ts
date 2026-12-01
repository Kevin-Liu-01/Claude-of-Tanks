import { isTypingTarget } from '../ui/keyboardOwnership.ts';
import { minimumMechanicalGunPitch } from '../sim/gunPitchLimits.ts';
import { usesLauncherMuzzles, isUnguidedRocket } from '../sim/launcherPolicy.ts';
import { hullPointsRemoved } from './hullPointsRemoved.ts';
import { selectResultReplay, type DestroyedRecord, type ReplayResult } from './killcamSelection.ts';
import { replayInCurrentTankIds } from './tankIdBoundaries.ts';
import { killcamCameraFloor } from './killcamGround.ts';
import { publishKillcamScreen } from './killcamScreen.ts';
import { recordKillcamWreck, restoreKillcamWreck, type KillcamWreckReceipt } from './killcamWreckReceipt.ts';
import {
  captureEntityFrame, copyEntityFrame, copyModules, tracePoints, type EntityFrame,
} from './killcamCapture.ts';
/**
 * killcam.ts — War Thunder-class kill camera (integration-owned module).
 *
 * CAPTURE: state.ts calls `game.killcam.recordSimStep(game)` every fixed step
 * (shell trajectory points) and `game.killcam.onShellHit(ev, target)` for every
 * resolved HitEvent (clearly-marked KILL-CAM sections there). Everything shown
 * during a replay comes from those snapshots — shooter/target poses, the full
 * trajectory, and the sim-resolved HitEvent (zone, nominal/effective armor,
 * rolls, modules/crew, ammo-rack flag). Nothing is recomputed and nothing
 * reads live AI state during playback.
 *
 * PLAYBACK (main.ts drives it at battle end):
 *  -1. WRECK (killcam r2, death view only, freshKill flag): the player died
 *      THIS moment and the battle is decided — before any replay chrome
 *      moves the camera away, a live-action hold (~2.2 s) keeps the frame on
 *      the player's own tank while the REAL destruction plays out at sim
 *      rate: fx fireball/debris/smoke stay visible and the killcam itself
 *      advances the victim's turret-pop/burn timelines (the sim/visual sync
 *      loop is frozen during replays). Mid-battle deaths get the same beat
 *      OUTSIDE the killcam (main.ts death beat — full-volume audio), so this
 *      phase self-gates on the freshness flag.
 *   0. APPROACH — eased establishing arc
 *      orbit from the player's live death view to the killer's position,
 *      landing exactly on the restored attacker's firing pose (no cuts). A
 *      shock flash + sliding letterbox + staggered chrome open the replay;
 *      a screen-space grade (desaturate + vignette) ramps over the death
 *      view. Exit is a letterbox close + fade-through-black into whatever
 *      follows (ally spectate / end screen), with scene teardown at black.
 *   1. FLIGHT — tracer chase along the captured trajectory from the
 *      killer's muzzle to the victim, at normal replay speed ramping to
 *      ~0.25x slow-mo through the final meters into the penetration.
 *   1b. IMPACT (killcam r2, owner: "show the actual animations of popping
 *      turrets and exploding, especially during kill cam"): the moment the
 *      tracer reaches the plate, the kill plays out LIVE before any
 *      analysis — detonation flash, fx fireball/debris/smoke re-fired on
 *      the restaged victim, the turret-pop arc tumbling at full rate with a
 *      brief ~0.55x dilation through the launch (fx clock scaled via
 *      main.ts), the camera pushed out and eased back onto the x-ray
 *      vantage. Ammo-rack kills toss the turret (pop 1.0), plain kills jolt
 *      it (pop 0.22) — same setDestroyed grammar as live play, swapped and
 *      procedural alike. Emits 'killcam:impact' {cause,pos,timeScale} on the
 *      bus as the additive audio seam for the replayed cinematic blast.
 *   2. X-RAY  — the victim rendered ghost-translucent (view-dependent fresnel
 *      skin, alpha-over blending that saturates instead of stacking to white,
 *      no depth writes so GTAO never shades a phantom hull), recognizable
 *      internal proxies drawn OVER the skin (ammo cassettes, engine block,
 *      fuel drums, crew capsules) tinted WHITE/yellow/red by post-hit state
 *      (WT convention — identity lives in shapes + chips, never the tint),
 *      the shell path drawn through the hull all the way to the deepest
 *      damaged component with a spall cone at the penetration point plus
 *      causal fragment streaks to every damaged module/crew slot, every
 *      module / crew box outlined, hit ones highlighted + DOM-labeled with
 *      leader lines and overlap deconfliction, and an annotation block
 *      (shell, distance, angle, nominal→effective armor, pen roll, damage).
 *      Holds XRAY_HOLD_S, any key/click skips.
 *   3. FINALE (killcam r3, OWN DEATHS ONLY — owner: "shows the tank as it was
 *      before it blew up with the turret still attached, then the skeleton
 *      with shell going through, and then us blowing up and turret coming off
 *      again"): when the player is the victim the IMPACT beat above is
 *      RE-ORDERED to play AFTER the x-ray. The analysis layer is torn down
 *      first (endXrayDressing — ghost skin, veil, internals, chips, light dim
 *      and vegetation hide all released, so nothing phantom survives over the
 *      fireball), then the exact same impact beat runs and exits to the
 *      results. Phase order per replay direction:
 *        own death, shell kill : [wreck] approach [flight] xray impact exit
 *        own death, burn-out   : [wreck] xray exit           (no rack pop —
 *                                the cook-off already played live)
 *        player kill / staged  : approach flight impact xray exit  (r2 order)
 *
 * The camera is driven exclusively through rig.setExternalPose (the rig's
 * external-pose API) — the rig is used, never modified.
 */
import * as THREE from 'three';
import { createWheelNotcher } from './wheelNotches.ts';
import { FONT_STACK, FONT_COND, ensureFonts } from '../ui/fonts.ts';
import { createElement as el, markDatum } from '../ui/dom.ts';
import { ensureStyle } from '../ui/styleLayers.ts';
import { A11Y } from '../ui/accessibilityPreferences.ts';
import { uiIconSVG } from '../ui/uiIcons.ts';
import { keycap } from '../ui/components/components.ts';
import { hitOutcomeFor, zoneLabel } from '../ui/hitEventFormat.ts';
import { crewName, moduleName } from '../ui/moduleRegistry.ts';
import { getSpec } from '../vehicles/specs.ts';
import { iconUrl } from '../ui/icons.ts';
import { tierNumeral } from '../techTree/tiers.ts';
import { PLAYER_CALLSIGN, rosterCallsigns } from '../ui/botCallsigns.ts';
import {
  buildShotCard, renderShotCard, shotCardModel, SHOT_CARD_CSS, type ShotCardDom, type ShotCardLookups, type ShotCardView,
} from './killcamShotCard.ts';
import { isKillcamGhostSurface } from './killcamGhostPolicy.ts';
import {
  addInternalCrewModel,
  addInternalDrivetrainModel,
  addInternalModuleModel,
} from '../vehicles/internalAnatomyVisuals.ts';
import {
  alignReplayPoseToShot, captureReplayPose, createReplayFlightTimeline,
  replayDistanceAtTime, replayStateFromPose,
} from './replayPose.ts';
import type { CameraRig } from '../engine/cameraRig.ts';
import type { FxRuntime } from '../fx/effects.ts';
import type { EventBus } from './stateCore.ts';
import type { ReplayFlightTimeline, ReplayPose, ReplayPoseState } from './replayPose.ts';
import type { ArmorEnvelope, CrewBox, ModuleBox } from '../vehicles/specHelpers.ts';
import type { FleetTankSpec } from '../vehicles/specContracts.ts';
import type { WorldRayHit } from '../world/map.ts';
import { t } from '../ui/i18n.ts';
import { attackerLabel } from '../ui/killSourceIdentity.ts';
import { scratchCanvas } from '../ui/uiCanvas.ts';
import { STRIKE_SHOT_FRAMING, strikeFlightPath, strikeRunCamera, strikeRunSpan, type StrikeShotRecord } from './killcamStrikeShot.ts';
import { killcamStage } from './killcamStage.ts';
import type { AirStrikeKind } from '../sim/matchRuleset.ts';
import type { RunPose, RunRecord } from '../sim/strikeRuns.ts';

type Vec3Tuple = [number, number, number];
type ModuleStateName = 'ok' | 'yellow' | 'red';
type ModuleStates = Partial<Record<string, ModuleStateName>>;
export type ReplayKind = 'projectile' | 'collision';
// 'final' (battle endings, 2026-09-25): the battle-deciding kill whoever fired it — an ally's shell, a bot's
// ram — replayed from the shooter's side with a neutral title.
type PlaybackKind = 'death' | 'victory' | 'final';
export type PlaybackPhase = 'wreck' | 'approach' | 'firing' | 'strike' | 'flight' | 'contact'
  | 'collision' | 'impact' | 'xray' | 'exit';
type Disposable = { dispose(): void };

interface KillcamModuleBox extends ModuleBox {
  parts?: Array<Pick<ModuleBox, 'min' | 'max'>>;
}

interface KillcamCrewBox extends CrewBox {
  parts?: Array<Pick<CrewBox, 'min' | 'max'>>;
}

type KillcamBox = {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  turretLocal: boolean;
  gunFollow?: boolean;
};

interface NearMissRecord {
  key: string;
  label: string;
  score: number;
}

interface TrackShape {
  module: string;
  x0: number;
  x1: number;
  poly: Array<readonly [number, number]>;
}

interface KillcamArmor extends Omit<ArmorEnvelope, 'modules' | 'crew'> {
  modules: KillcamModuleBox[];
  crew: KillcamCrewBox[];
  trackShapes?: TrackShape[];
  collisionShells?: { hull?: readonly { min: Vec3Tuple; max: Vec3Tuple }[] };
}

interface KillcamSpec extends FleetTankSpec {
  armor: KillcamArmor;
  gunArcDeg?: number;
}

interface KillcamModuleState {
  state: ModuleStateName;
}

interface KillcamCombat {
  destroyed: boolean;
  maxHp: number;
  modules: Partial<Record<string, KillcamModuleState>>;
  crew: Record<string, boolean>;
  eraSpent: Set<string>;
}

interface KillcamVisual {
  root: THREE.Object3D;
  syncFromState(state: ReplayPoseState, dt?: number): void;
  setDestroyed(options?: { pop?: boolean; ageS?: number }): void;
  /** Physics lane: the wreck's turret pose this frame (world turret frame), and the promise that it will come. */
  setWreckTurretPose?(pose: ArrayLike<number> | null): void;
  awaitWreckTurretPose?(): void;
  /** (2026-11-02 audit F10) where the wreck's authority (a host, the solo step) last had its turret, when one holds it */
  wreckTurretHeldPose?(out: Float64Array): boolean;
  wreckTurretAuthority?(): boolean;
  /** (2026-11-02 audit F10) the visual's declared wreck state (cook-off or plain), for its killcam receipt */
  wreckState?(): string;
  isDestroyed?(): boolean;
  resetDestroyed?(): void;
  setVisible?(visible: boolean): void;
  setTrackState?(module: string, destroyed: boolean): void;
  resetEra?(): void;
  stripEra?(plate: string): void;
  gunDirWorld?(out: THREE.Vector3, muzzleIndex?: number, launcher?: boolean): THREE.Vector3;
  gunMuzzleWorld?(out: THREE.Vector3, muzzleIndex?: number, guided?: boolean): THREE.Vector3;
  recoilKick?(amount?: number, scale?: number, muzzleIndex?: number, guided?: boolean): void;
  hitFlinch?(normalX: number, normalZ: number, scale: number, yaw: number): void;
  turretTopWorld(out: THREE.Vector3): void;
  gunPivotWorld(out: THREE.Vector3): void;
}

interface KillcamPoseState extends ReplayPoseState {
  pos: THREE.Vector3;
  yaw: number;
  turretYaw: number;
}

export interface KillcamEntity {
  id: string;
  specId: string;
  spec: KillcamSpec;
  state: KillcamPoseState;
  combat: KillcamCombat;
  visual: KillcamVisual;
  displayName?: string;
  team?: string;
  isPlayer?: boolean;
  modeActive?: boolean;
}

interface KillcamShell {
  id: number;
  dead?: boolean;
  pos: THREE.Vector3;
}

export interface KillcamGame {
  phase: string;
  result: string | null;
  timeS?: number;
  tanks: KillcamEntity[];
  shells: KillcamShell[];
  tankById: Map<string, KillcamEntity>;
  /** Physics lane: the step's turret bodies (sim/wreckTurrets.ts), recorded for the replay. */
  _wreckTurrets?: { framePose(id: string, out: Float64Array): boolean; settled(id: string): boolean } | null;
  /** (killcam-strike-shot-276) Air Support's public records (sim/airSupport.ts AirSupportView): a strike kill's run. */
  matchModeState?: { air?: { strikes?: readonly RunRecord[] } | null } | null;
}

/** (killcam-strike-shot-276) An airstrike's round as every viewer is told it (sim/airSupportFire.ts strikeRoundPayload). */
interface StrikeRoundPayload {
  strikeId?: number; kind?: string; shellId?: number; velocityMps?: number; freeFall?: number;
  x?: number; y?: number; z?: number; dx?: number; dy?: number; dz?: number;
}

/** A dead hull's turret as the step moved it, one pose a fixed step from its launch (the impact beat replays it). */
interface TurretTrack { data: Float32Array; count: number; done: boolean }
/** Steps of a turret's flight a track keeps (10 s: every flight has settled by then). */
const TURRET_TRACK_STEPS = 600;

interface ModuleHit {
  module: string;
  newState: ModuleStateName;
  dmg?: number;
}

export interface KillcamHitEvent {
  kind: string;
  cause?: string;
  shellId: number | null;
  shellType?: string;
  shellName?: string;
  caliberMm?: number;
  attackerId?: string;
  attackerName?: string;
  attackerSpecId?: string;
  /** (ac130-fx-228) the attacker's platform when not its vehicle (the authority's sim/aerialCombat.ts killSourceOf): 'ac130', 'drone' */
  attackerSource?: string;
  targetId?: string;
  targetName?: string;
  targetSpecId?: string;
  targetMaxHp?: number;
  pos: Vec3Tuple;
  normal: Vec3Tuple;
  localPos: Vec3Tuple | null;
  localDir: Vec3Tuple | null;
  modulesHit: ModuleHit[];
  crewHit: string[];
  damage?: number;
  /** The hull points the target lost (sim/damage.ts settleHullPoints): the figure every damage readout shows. */
  hpRemoved?: number;
  destroyed?: boolean;
  ammoRacked?: boolean;
  flightDistM?: number;
  timeS?: number;
  impactAngleDeg?: number;
  effectiveMm?: number;
  nominalMm?: number;
  physicalMm?: number;
  penRollMm?: number;
  penRollFreshMm?: number;
  eraPlate?: string | null;
  zone?: string;
  closingMps?: number;
  aId?: string;
  dmgA?: number;
  dmgB?: number;
  aModulesHit?: ModuleHit[];
  bModulesHit?: ModuleHit[];
}

interface ShellFiredPayload {
  shellId: number;
  shooterId: string;
  muzzlePos: Vec3Tuple;
  dir: Vec3Tuple;
  velocityMps?: number;
  timeS?: number;
  caliberMm?: number;
  weaponSound?: string | null;
  muzzleIndex?: number;
  recoilScale?: number;
}

interface TrajectoryRecord {
  /** x y z a fixed step from the muzzle: a pooled buffer of TRAJ_MAX_PTS numbers, `count` of them written */
  pts: Float64Array;
  count: number;
  muzzle: Vec3Tuple;
  dir: Vec3Tuple;
  velocityMps: number;
  timeS: number;
  attackerEnt: KillcamEntity | null;
  attackerPose: ReplayPose | null | undefined;
  moduleStates: ModuleStates | null;
  eraSpent: string[];
  caliberMm: number;
  weaponSound: string | null;
  muzzleIndex: number;
  recoilScale: number;
}

export interface ReplaySnapshot {
  /** The tank id schema a staged payload was written under (missing = 1; tankIdAliases.ts). */
  tankIdSchema?: number;
  replayKind: ReplayKind;
  ev: KillcamHitEvent;
  timeS: number;
  trajPts: number[] | null;
  crewAlive: Record<string, boolean> | null;
  moduleStates: ModuleStates | null;
  eraSpent: string[];
  preCrewAlive: Record<string, boolean> | null;
  preModuleStates: ModuleStates | null;
  preEraSpent: string[];
  pose: ReplayPose;
  prePose?: ReplayPose | null;
  impactPose: ReplayPose | null;
  attackerEnt: KillcamEntity | null;
  attackerPose: ReplayPose | null | undefined;
  attackerImpactPose?: ReplayPose | null;
  attackerPreModuleStates: ModuleStates | null;
  attackerPreEraSpent: string[];
  attackerPreDestroyed?: boolean;
  attackerModuleStates?: ModuleStates | null;
  attackerEraSpent?: string[];
  attackerModulesHit?: ModuleHit[];
  muzzle: Vec3Tuple | null;
  shotDir: Vec3Tuple | null;
  muzzleVelocityMps: number;
  firedTimeS: number;
  caliberMm: number;
  weaponSound: string | null;
  muzzleIndex: number;
  recoilScale: number;
  targetEnt: KillcamEntity;
  armor: KillcamArmor;
  heightM: number;
  boundingRadiusM: number;
  /** (killcam-strike-shot-276) An Air Support kill: its round's launch and its strike's run (killcamStrikeShot.ts). */
  strike?: StrikeShotRecord | null;
}

type CombatFrameSnapshot = Pick<ReplaySnapshot,
  'crewAlive' | 'moduleStates' | 'eraSpent'
  | 'preCrewAlive' | 'preModuleStates' | 'preEraSpent'>;

type CollisionAttackerSnapshot = Pick<ReplaySnapshot,
  'attackerPose' | 'attackerImpactPose' | 'attackerPreModuleStates'
  | 'attackerPreEraSpent' | 'attackerPreDestroyed'
  | 'attackerModuleStates' | 'attackerEraSpent' | 'attackerModulesHit'>;

type ProjectileAttackerSnapshot = Pick<ReplaySnapshot,
  'attackerEnt' | 'attackerPose' | 'muzzle' | 'shotDir' | 'muzzleVelocityMps'
  | 'firedTimeS' | 'caliberMm' | 'weaponSound' | 'muzzleIndex' | 'recoilScale'
  | 'attackerPreModuleStates' | 'attackerPreEraSpent'>;

interface SharedMaterials {
  ghost: THREE.MeshBasicMaterial;
  ghostCenter: { value: THREE.Vector3 };
  ghostRad: { value: number };
  ghostRingY: { value: number };
  ghostGearY: { value: number };
  trail: THREE.LineBasicMaterial;
  trailGlow: THREE.MeshBasicMaterial;
  trailCore: THREE.MeshBasicMaterial;
  trailGlowFar: THREE.MeshBasicMaterial;
  trailCoreFar: THREE.MeshBasicMaterial;
  halo: THREE.SpriteMaterial;
  tail: THREE.MeshBasicMaterial;
  edgeDim: THREE.LineBasicMaterial;
  edgeRed: THREE.LineBasicMaterial;
  edgeYellow: THREE.LineBasicMaterial;
  edgeCrew: THREE.LineBasicMaterial;
  fillRed: THREE.MeshBasicMaterial;
  fillYellow: THREE.MeshBasicMaterial;
  fillCrew: THREE.MeshBasicMaterial;
  pathIn: THREE.MeshBasicMaterial;
  pathOut: THREE.MeshBasicMaterial;
  pathCore: THREE.MeshBasicMaterial;
  spall: THREE.MeshBasicMaterial;
  frag: THREE.MeshBasicMaterial;
  fragRed: THREE.MeshBasicMaterial;
  fragYellow: THREE.MeshBasicMaterial;
  fragCrew: THREE.MeshBasicMaterial;
  marker: THREE.MeshBasicMaterial;
  core: THREE.MeshBasicMaterial;
  streak: THREE.MeshBasicMaterial;
  proxIntact: THREE.MeshLambertMaterial;
  proxSteel: THREE.MeshLambertMaterial;
  proxGreen: THREE.MeshLambertMaterial;
  proxYellow: THREE.MeshLambertMaterial;
  proxRed: THREE.MeshLambertMaterial;
  proxGrey: THREE.MeshLambertMaterial;
}

interface KillcamDom {
  root: HTMLDivElement;
  title: HTMLDivElement;
  titleT: HTMLDivElement;
  titleS: HTMLDivElement;
  skip: HTMLButtonElement;
  /** The step-on key's prompt beside the skip ("Space Next"): the full cam only, never on a touch layout. */
  next: HTMLElement;
  skipText: HTMLElement;
  nextText: HTMLElement;
  /** The one shot card (killcamShotCard.ts). */
  card: ShotCardDom;
  labelHost: HTMLDivElement;
  leader: SVGSVGElement;
  flash: HTMLDivElement;
}

interface XrayCamera {
  center: THREE.Vector3;
  off: THREE.Vector3;
  pos: THREE.Vector3;
  look: THREE.Vector3;
}

interface XrayPoseGroups {
  pose: THREE.Group;
  turret: THREE.Group;
  gun: THREE.Group;
}

interface XrayBuildContext extends XrayPoseGroups {
  snap: ReplaySnapshot;
  event: KillcamHitEvent;
  armor: KillcamArmor;
  vehiclePose: ReplayPose;
  moduleHits: Map<string, ModuleStateName>;
  crewHits: Set<string>;
  anchors: Map<string, THREE.Object3D>;
  radiusScale: number;
}

interface TrackPrismBounds {
  min: Vec3Tuple;
  max: Vec3Tuple;
  center: Vec3Tuple;
}

interface ScreenObstacle {
  parent: THREE.Object3D | null;
  corners: THREE.Vector3[];
  key: string | null;
}

interface LayoutRect {
  left: number;
  top: number;
  lw: number;
  lh: number;
  fixed: boolean;
}

interface ScreenRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface ProjectedObstacleLayout {
  obstacles: ScreenRect[];
  anchors: Map<string, ScreenRect>;
}

interface KillcamLabel extends LayoutRect {
  label: HTMLElement;
  dot: HTMLElement | null;
  line: SVGLineElement | null;
  big: boolean;
  micro?: boolean;
  world: THREE.Vector3;
  key: string | null;
  hidden: boolean;
  ax: number;
  ay: number;
  below: boolean;
}

interface CollisionPlayback {
  t: number;
  hit: boolean;
  targetFrom: ReplayPose;
  targetTo: ReplayPose;
  attackerFrom: ReplayPose;
  attackerTo: ReplayPose;
  targetState: ReturnType<typeof replayStateFromPose>;
  attackerState: ReturnType<typeof replayStateFromPose>;
  cameraPos: THREE.Vector3;
  cameraLook: THREE.Vector3;
  side: THREE.Vector3;
}

interface PlaybackBundle {
  snap: ReplaySnapshot;
  kind: PlaybackKind;
  onDone: (() => void) | null;
  replayKind: ReplayKind;
  phase: PlaybackPhase;
  t: number;
  xt: number;
  group: THREE.Group;
  disposables: Disposable[];
  ghostBackup: Array<[THREE.Mesh, THREE.Material | THREE.Material[], number, boolean]> | null;
  ghostSeen: WeakSet<THREE.Mesh> | null;
  ghostVis: KillcamVisual | null;
  ghostSkin: (() => void) | null;
  labels: KillcamLabel[];
  obstacles: ScreenObstacle[];
  pts: THREE.Vector3[];
  cum: Float32Array;
  total: number;
  dur: number;
  segIdx: number;
  flightLift: Float32Array | null;
  flightDist: number;
  flightTimeline: ReplayFlightTimeline;
  contactT: number;
  contactDir: THREE.Vector3;
  app: {
    t: number; dur: number; fromPos: THREE.Vector3; fromLook: THREE.Vector3;
    fromFov: number; toPos: THREE.Vector3; toLook: THREE.Vector3;
    side: THREE.Vector3; sideAmt: number; lift: number; losLift: number;
  } | null;
  shot: { t: number; fired: boolean; pos: THREE.Vector3; look: THREE.Vector3; side: THREE.Vector3 } | null;
  shotFxT: number;
  shotFxLive: boolean;
  collision: CollisionPlayback | null;
  isDeathView: boolean;
  core: THREE.Object3D;
  streak: THREE.Object3D;
  trailGeo: THREE.BufferGeometry;
  halo: THREE.Sprite;
  tail: THREE.Object3D;
  shellLight: THREE.PointLight;
  muzzleLight: THREE.PointLight;
  xcam: XrayCamera;
  fxGroup: THREE.Object3D | null;
  fxHidden: THREE.Object3D[] | null;
  vegGroup: THREE.Object3D | null;
  vegWasVisible: boolean;
  dimmedLights: Array<[THREE.DirectionalLight | THREE.HemisphereLight, number]> | null;
  rewreck: (KillcamWreckReceipt & { brokenTracks: string[]; eraSpent: string[] }) | null;
  restageModuleStates: ModuleStates | null;
  restageEraSpent: string[];
  snapPoseState: ReturnType<typeof replayStateFromPose>;
  attackerPoseState: ReturnType<typeof replayStateFromPose> | null;
  /** (2026-11-02 audit F10) an attacker wrecked before the replay lifted it keeps its wreck receipt, as the victim does */
  attackerRestore: { wasDestroyed: boolean; wasVisible: boolean; wreck: KillcamWreckReceipt | null } | null;
  replayMuzzle: THREE.Vector3 | null;
  barrelDot: number | null;
  wreck: {
    t: number; next: 'approach' | 'xray' | 'collision'; vis: KillcamVisual; ent: KillcamEntity;
    fromPos: THREE.Vector3; fromLook: THREE.Vector3; fromFov: number;
    az?: number;
  } | null;
  it: number;
  itWall: number;
  impactVis: KillcamVisual;
  /** Physics lane: the live turret track the impact beat replays (null: the visual simulates its own). */
  impactTrack: TurretTrack | null;
  xrayAng0: number;
  xrayHoldS: number;
  cameraBlend: {
    t: number; dur: number; fromPos: THREE.Vector3; fromLook: THREE.Vector3; fromFov: number;
  } | null;
  finalePending: boolean;
  isFinale: boolean;
  /** (death-flow-275) the quick cam inside a respawn wait: the shot and its impact, no x-ray, out by `quickEndWallMs`. */
  quick: boolean;
  quickEndWallMs: number;
  /** (killcam-first-frame-276) No frame has been presented yet: the first update shows begin()'s pose, advancing nothing. */
  unpresented: boolean;
  /** (killcam-strike-shot-276) An Air Support kill's run shot: its span on the strike's clock and how far it has run. */
  strikeRun: { t: number; startS: number; durS: number } | null;
  /** The strike's clock at the flight's first point and at the hit, and the time run since the hit (the aircraft's). */
  strikeFlightStartS: number;
  strikeAfterHitS: number;
  impactAng0: number;
  exitWallMs?: number;
}

interface KillcamWorld {
  getConcealment(): Array<{ x: number; z: number; r: number; add: number }>;
  raycast(origin: THREE.Vector3, direction: THREE.Vector3, maxDistanceM: number): WorldRayHit | null;
}

type KillcamConcealment = ReturnType<KillcamWorld['getConcealment']>[number];

interface WorldClearance {
  clearAt(cameraPosition: THREE.Vector3, lookTarget: THREE.Vector3): boolean;
}

interface KillcamDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  rig: CameraRig;
  heightField: { getHeightAt(x: number, z: number): number };
  getPlayer(): KillcamEntity | null;
  getGame?(): KillcamGame | null;
  /** Loading ownership only; the revealed countdown remains interactive. */
  isBattleEntryCovered?(): boolean;
  getEntity?(id: string): KillcamEntity | null;
  getWorld?(): KillcamWorld | null;
  getFx?(): FxRuntime | null;
  /**
   * The replay is about to show `position` (the attacker's muzzle), looking at `lookAt` (the victim), within
   * `durationS` (2026-10-24, perf-245; engine/cameraDestinationWarm.ts): the attacker's surroundings are warmed while
   * the replay opens on the victim.
   */
  prepareDestination?(position: THREE.Vector3, lookAt: THREE.Vector3, durationS: number): void;
  /** False while the Garage's own light set is up (main.ts setGarageSpots): the replay lights then leave the count. */
  battleLightsActive?(): boolean;
  /** Whether the settings panel is open: the ally chase never orbits behind it (2026-11-02 audit, 02-game-2 #5: this
   *  read window.__DEBUG.settings, which only diagnostics builds install, so production orbited behind the panel). */
  isSettingsOpen?(): boolean;
}

interface KillcamDebugSurface {
  game?: KillcamGame | null;
  world?: KillcamWorld | null;
  fx?: FxRuntime | null;
  settings?: { isOpen?(): boolean };
}

interface RamReplaySelection {
  target: KillcamEntity;
  attacker: KillcamEntity;
  modules: ModuleHit[];
  direction: Vec3Tuple;
}

function debugSurface(): KillcamDebugSurface | null {
  if (typeof window === 'undefined' || !window.__DEBUG) return null;
  return window.__DEBUG as KillcamDebugSurface;
}

function cloneVec3Tuple(value: readonly number[]): Vec3Tuple {
  return [value[0] || 0, value[1] || 0, value[2] || 0];
}

function selectRamReplay(
  ev: KillcamHitEvent,
  a: KillcamEntity,
  b: KillcamEntity,
  player: KillcamEntity,
): RamReplaySelection | null {
  const normal = cloneVec3Tuple(ev.normal);
  const reverseNormal: Vec3Tuple = [-normal[0], -normal[1], -normal[2]];
  if (player === a && a.combat.destroyed) {
    return { target: a, attacker: b, modules: ev.aModulesHit || [], direction: reverseNormal };
  }
  if (player === b && b.combat.destroyed) {
    return { target: b, attacker: a, modules: ev.bModulesHit || [], direction: normal };
  }
  if (player === a && b.combat.destroyed) {
    return { target: b, attacker: a, modules: ev.bModulesHit || [], direction: normal };
  }
  if (player === b && a.combat.destroyed) {
    return { target: a, attacker: b, modules: ev.aModulesHit || [], direction: reverseNormal };
  }
  return null;
}

/** A lethal ram between any two tanks (battle endings): the wreck is the target, the other hull the attacker. */
function selectAnyRamReplay(
  ev: KillcamHitEvent,
  a: KillcamEntity,
  b: KillcamEntity,
): RamReplaySelection | null {
  const normal = cloneVec3Tuple(ev.normal);
  const reverseNormal: Vec3Tuple = [-normal[0], -normal[1], -normal[2]];
  if (b.combat.destroyed) return { target: b, attacker: a, modules: ev.bModulesHit || [], direction: normal };
  if (a.combat.destroyed) return { target: a, attacker: b, modules: ev.aModulesHit || [], direction: reverseNormal };
  return null;
}

// death-flow-275 (Kevin approved 2026-11-21, "full cam 11 s"): the x-ray hold is at most 5 s (was 7) and the whole replay
// 11 s (was 15), so death to the ally chase is about 13 s with the 2.15 s death beat (was 17-18 s)
const XRAY_HOLD_S = 5.0;
const FLIGHT_MIN_S = 1.9;
const FLIGHT_MAX_S = 3.4;
// killcam_endscreen r1 — death-sequence cinematography constants:
// APPROACH: eased push-in orbit from the player's live death view toward the
// killer before the shot replays (no cuts — the camera lands EXACTLY on the
// flight chase cam's first pose). SLOWMO: the flight runs at normal replay
// speed and ramps to ~0.25x through the final meters into the penetration
// (WT death-cam retime). EXIT: letterbox close + fade-through-black into
// whatever follows (spectate / end screen).
const APPROACH_S = 1.2;        // push-in orbit duration (death-flow-275: was 1.6)
const FIRING_CAPTURE_S = 0.78; // deterministic still-frame staging only
const COLLISION_HOLD_S = 1.45; // rewind -> metal contact -> module failure
const CAMERA_HANDOFF_S = 0.62; // phase-to-phase pose/fov continuity
const SHOT_ACQUIRE_S = 0.42;   // readable shooter-to-chase acceleration, never a cut
const SHOT_TRACK_FOV = 50;     // shared approach endpoint + flight-start lens
const MUZZLE_FX_S = 0.2;       // keep the flash alive into the moving shot
const COLLISION_CONTACT_U = 0.66;
const SLOWMO_RATE = 0.25;      // terminal speed factor at the plate
const SLOWMO_START_M = 44;     // ramp begins this far from impact
const SLOWMO_FULL_M = 13;      // fully slow by here
const CONTACT_HOLD_S = 0.12;   // one readable armor-contact beat before impact
const EXIT_HOLD_MS = 430;      // letterbox close + fade-to-black duration
// killcam r2 — live-action destruction beats:
// WRECK: battle-deciding own death — hold on the real exploding wreck before
// the replay (covers fireball 1.1 s + the turret arc ~1.3 s).
// IMPACT: destruction re-fired at the tracer's arrival, measured in
// ANIMATION seconds (the fx clock dilates to IMPACT_SLOWMO through the
// launch window, so the wall window runs ~2.6-2.8 s).
// XRAY BUDGET: shotInfo's buffered battle report force-flushes at 16 s — the
// x-ray hold gives back whatever the live beats spent so the exit fade always
// lands first (floor 4 s keeps the analysis readable).
const WRECK_HOLD_S = 2.15;
const IMPACT_HOLD_S = 2.05;
const IMPACT_SLOWMO = 0.55;     // fx-clock rate through the turret launch
const IMPACT_DRIFT_RAD_S = 0.06; // impact-beat orbital drift (parallax)
const REPLAY_BUDGET_S = 11.0;   // begin() -> exit start, wall clock (death-flow-275: was 15)
// killcam r3 — OWN-DEATH FINALE (owner: "our tank blows up turret pops sure.
// but then it shows kill cam, and shows the tank as it was before it blew up
// with the turret still attached, then the skeleton with shell going through,
// and then us blowing up and turret coming off again"): when the PLAYER is
// the victim the destruction beat moves BEHIND the x-ray, so the replay reads
// restaged-intact approach -> skeleton -> blow up again. FINAL BLOW replays
// (we killed someone) keep the r2 order: impact, then analysis.
const FINALE_HOLD_S = 2.45;      // finale window in ANIM seconds (beat + settle)
const FINALE_RESERVE_S = 3.2;    // wall seconds reserved out of REPLAY_BUDGET_S
const FINALE_XRAY_FLOOR_S = 3.6; // x-ray floor while a finale still has to play
// death-flow-275 QUICK CAM (a death inside a respawn wait): the shot from the killer's firing pose, its flight, the hit and
// the victim's destruction, out before the revive. The flight runs QUICK_FLIGHT_MIN_S..MAX_S, the impact QUICK_IMPACT_S
// (anim seconds); the caller's budget is a hard wall-clock cap on top (the revive never waits on a replay).
const QUICK_FLIGHT_MIN_S = 1.2;
const QUICK_FLIGHT_MAX_S = 2.0;
const QUICK_IMPACT_S = 1.1;
const QUICK_AIM_S = 0.45;      // the quick cam's look at the killer on its firing pose before the shot leaves
const PAD_POLL_MS = 50;        // (death-flow-275) a pad's spectate steps, read while spectating
const TRAJ_KEEP = 32;          // shell traces retained (oldest evicted)
const TRAJ_MAX_PTS = 400 * 3;  // ≥ SHELL_MAX_LIFETIME_S at 60 Hz
const ORBIT_RAD_S = 0.05;      // x-ray camera drift
// the victory / final-kill freshness windows live with the selection policy (killcamSelection.ts)

const KC_MODULE_ICON: Readonly<Record<string, string>> = Object.freeze({
  trackL: 'track', trackR: 'track', engine: 'engine', transmission: 'transmission',
  fuelTank: 'fuelTank', ammoRack: 'ammoRack', gun: 'gun', gunMount: 'gunMount',
  radio: 'radio', optics: 'optics', turretRing: 'turretRing', autoloader: 'autoloader',
  roofGun: 'roofGun', feedSystem: 'feedSystem', missileRack: 'missileRack',
});
const KC_CREW_ICON: Readonly<Record<string, string>> = Object.freeze({
  commander: 'crewCommander', gunner: 'crewGunner', driver: 'crewDriver', loader: 'crewLoader',
});

function killcamLabelIcon(key: string | null | undefined, fallback = 'penetration'): string {
  if (!key) return fallback;
  if (key.startsWith('m:')) return KC_MODULE_ICON[key.slice(2)] || 'repair';
  if (key.startsWith('c:')) return KC_CREW_ICON[key.slice(2)] || 'crew';
  return fallback;
}

const UP = new THREE.Vector3(0, 1, 0);

function wrapPi(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// module-scope scratch — no per-frame allocation
const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _s = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _floorPos = new THREE.Vector3(); // poseCamera's floored copy (engine-cs, 2026-10-15)
const _camLook = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _Y = new THREE.Vector3(0, 1, 0);
const FIRING_CAMERA_LIFTS = [0, 2.5, 5, 8, 12] as const;
const FIRING_CAMERA_SIDES = [1, -1] as const;
// scratch camera for the x-ray framing solve (fov/aspect set per solve)
const _fitCam = new THREE.PerspectiveCamera(42, 16 / 9, 0.5, 4000);

// Module and crew names come from ui/moduleRegistry.ts moduleName() / crewName() (glossary-bound catalog keys).

// ---------------------------------------------------------------------------
// Shared x-ray material set (lazy singleton; depth-tested)
// ---------------------------------------------------------------------------
let S: SharedMaterials | null = null;
function sharedMats(): SharedMaterials {
  if (S) return S;
  const mesh = (color: THREE.ColorRepresentation, opacity: number, side: THREE.Side = THREE.FrontSide) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending,
    depthWrite: false, depthTest: true, side, toneMapped: false, fog: false,
  });
  // NORMAL-blended variant for the penetration channel/spall/markers:
  // additive geometry over the frosted skin's bright regions sums toward
  // white and vanishes (r5 — the internal path was invisible exactly where
  // the story happens). Alpha-over REPLACES background color, so the hot
  // channel stays saturated over any skin density.
  const nmesh = (color: THREE.ColorRepresentation, opacity: number, side: THREE.Side = THREE.FrontSide) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.NormalBlending,
    depthWrite: false, depthTest: true, side, toneMapped: false, fog: false,
  });
  const line = (color: THREE.ColorRepresentation, opacity: number) => new THREE.LineBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending,
    depthWrite: false, depthTest: true, toneMapped: false, fog: false,
  });
  // Lit NORMAL-blended material for the internal-component proxies: Lambert
  // shading gives the shapes 3D form, the emissive floor keeps them readable
  // inside the ghost hull. Additive blending is deliberately NOT used here —
  // stacked crew capsules / structure shells summed into featureless white
  // columns that buried the ammo cassettes and engine block (r3 critique);
  // alpha-over keeps each organ a distinct colored silhouette (WT-style),
  // whatever the view angle. Diffuse is still scaled down (sun ~4.5).
  const prox = (hex: THREE.ColorRepresentation, opacity: number, ds: number, es: number) => {
    const c = new THREE.Color(hex);
    return new THREE.MeshLambertMaterial({
      color: c.clone().multiplyScalar(ds),
      emissive: c.clone().multiplyScalar(es),
      transparent: true, opacity, blending: THREE.NormalBlending,
      depthWrite: false, depthTest: true, toneMapped: false, fog: false,
    });
  };
  // Ghost hull, War Thunder-class: a view-dependent fresnel skin (alpha rises
  // toward grazing angles → crisp luminous silhouette edges, translucent
  // face-on centers) composited with NORMAL blending. Alpha-over stacking
  // SATURATES toward the skin color — dense mesh regions read as denser
  // frost, never the additive white fog of r4 — and the material writes no
  // depth, so the post chain's GTAO (which samples the shared scene depth
  // buffer) never shades a phantom hull: an earlier depth-prepass variant
  // painted a dark AO-stippled tank silhouette through the skin (live Abrams
  // probe). Internals/boxes/path render AFTER the hull (pb.group renderOrder
  // 12 vs skin 11) so the organs stay crisp regardless of skin density —
  // same layering WT uses.
  const ghost = new THREE.MeshBasicMaterial({
    color: 0x9fd2f2, transparent: true, opacity: 1,
    blending: THREE.NormalBlending, depthWrite: false, depthTest: true,
    side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
  // Soft radial glow texture (canvas-generated, fully procedural) for the
  // flight tracer: the r6 flight frame read as a bare white ball on an
  // orange stick — no bloom halo, no motion stretch. A sprite with this
  // gradient fakes a bloomed tracer core at any exposure without pushing
  // the HDR buffer over the bloom threshold (the r2 screen-wide-beam trap).
  const glowCanvas = scratchCanvas(64, 64);
  const gctx = glowCanvas.getContext('2d');
  if (!gctx) throw new Error('killcam glow canvas requires a 2D context');
  const grad = gctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0.0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.22, 'rgba(255,224,168,0.9)');
  grad.addColorStop(0.55, 'rgba(255,176,96,0.30)');
  grad.addColorStop(1.0, 'rgba(255,150,60,0)');
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, 64, 64);
  const glowTex = new THREE.CanvasTexture(glowCanvas);
  // Per-victim hull bounds for the depth-graded alpha below — beginXray()
  // writes these every x-ray (uniform VALUE objects shared by reference, so
  // the shader picks the write up whether it compiled before or after).
  const ghostCenter = { value: new THREE.Vector3(0, -1e6, 0) };
  const ghostRad = { value: 6 };
  // r8 per-band opacity shaping (critic: 'decapitated' ghosts + hot tracks).
  // World-space y of the victim's turret-ring plane and running-gear top
  // line, written per x-ray in beginXray(). Defaults are inert (no boost,
  // no dim) so the warmup rig and any pre-x-ray render stay unchanged.
  const ghostRingY = { value: 1e7 };
  const ghostGearY = { value: -1e7 };
  ghost.onBeforeCompile = (sh: THREE.WebGLProgramParametersWithUniforms) => {
    sh.uniforms.kcCenter = ghostCenter;
    sh.uniforms.kcRad = ghostRad;
    sh.uniforms.kcRingY = ghostRingY;
    sh.uniforms.kcGearY = ghostGearY;
    sh.vertexShader = `varying vec3 vKcW;\nvarying vec3 vKcN;\n${sh.vertexShader}`.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      #ifdef USE_INSTANCING
        vKcW = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
        vKcN = mat3(modelMatrix) * (mat3(instanceMatrix) * normal);
      #else
        vKcW = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vKcN = mat3(modelMatrix) * normal;
      #endif`);
    sh.fragmentShader =
      `varying vec3 vKcW;\nvarying vec3 vKcN;\nuniform vec3 kcCenter;\nuniform float kcRad;\nuniform float kcRingY;\nuniform float kcGearY;\n${sh.fragmentShader}`.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      {
        vec3 kcV = normalize(cameraPosition - vKcW);
        // Degenerate-normal guard FIRST (r3): the performance-budget kit
        // merge ships hull meshes WITHOUT a normal attribute (m1a1_abrams_hc/t90m
        // audit: 4 merged meshes each) — the attribute defaults to (0,0,0),
        // normalize() NaNs, and NaN alpha painted the whole live-Abrams
        // ghost as a solid black silhouette. Zero-length normals fall back
        // to a soft face-on read instead of exploding.
        float kcNL = length(vKcN);
        vec3 kcN = kcNL > 1e-5 ? vKcN / kcNL : kcV;
        // clamped: |dot| of two unit vectors can exceed 1.0 by float error
        // (guaranteed when kcN == kcV), kcF goes -1e-7, and pow(negative,
        // 2.2) is NaN in GLSL — that NaN painted the merged kit meshes as
        // per-pixel black stipple
        float kcF = clamp(1.0 - abs(dot(kcN, kcV)), 0.0, 1.0);
        // Depth-graded fresnel (WT x-ray read): faces on the CAMERA side of
        // the hull sit dim, far-side faces brighten — the skin reads as a
        // volume with a lit back wall instead of a flat slab. kcT is the
        // fragment's normalized depth through the victim's bounding sphere.
        float kcNear = distance(cameraPosition, kcCenter) - kcRad;
        float kcT = clamp((distance(cameraPosition, vKcW) - kcNear)
          / max(kcRad * 2.0, 0.001), 0.0, 1.0);
        // r3 fidelity rework (the live Abrams read as a near-turretless
        // slab): single-mesh victims are ONE smooth-normal mesh, so the old single
        // pow(kcF,2.6) term lit only a hair-thin band while every face-on
        // panel sat at the 0.06 floor — invisible over sunlit grass. The
        // multi-part procedural Tiger only read because 8-12 hull layers
        // alpha-stacked. Three terms make density mesh-count-INDEPENDENT:
        //   - plate shading: a top-lit structural tone (kcTop) so roof /
        //     side / glacis separate as distinct frost densities and the
        //     turret mass reads as a VOLUME, not a veil;
        //   - wide body fresnel (pow 2.2) for the soft WT frost falloff;
        //   - a TIGHT bright rim (pow 7) — the crisp luminous silhouette
        //     line WT draws around hull, turret and gun. Alpha carries the
        //     rim (NormalBlending saturates toward the skin color and can
        //     never bloom); rgb stays <=1.0 for the post chain.
        float kcRimW = pow(kcF, 2.2);
        float kcRimT = pow(kcF, 7.0);
        float kcTop = kcNL > 1e-5 ? clamp(kcN.y * 0.5 + 0.5, 0.0, 1.0) : 0.6;
        // r8 per-band shaping (critic: both the Tiger and the live Abrams
        // read as DECAPITATED hulls while the track runs burned hot cyan).
        // Density here is layer-count-driven: an 8-12 layer procedural hull
        // stack saturates while the 1-2 shell turret sits at the face-on
        // floor (~0.08 alpha) and vanishes over the dimmed backdrop; track
        // runs stack the MOST layers (links + wheels + band + skirt) and
        // blow out. Two world-y bands fix both ends without any per-mesh
        // naming assumptions: fragments above the victim's turret-ring
        // plane (kcRingY) get a flat opacity floor so a single-shell turret
        // matches hull density, and fragments below the running-gear top
        // line (kcGearY) are dimmed so stacked links stop reading as slabs.
        // beginXray() writes both planes from the SNAPSHOT armor spec.
        float kcTur = smoothstep(kcRingY - 0.25, kcRingY + 0.3, vKcW.y);
        float kcGear = 1.0 - smoothstep(kcGearY - 0.05, kcGearY + 0.28, vKcW.y);
        diffuseColor.a *= (0.075 + 0.235 * kcTur + 0.10 * kcTop + 0.16 * kcRimW + 0.52 * kcRimT)
          * mix(0.68, 1.22, kcT) * mix(1.0, 0.4, kcGear);
        diffuseColor.rgb *= 0.52 + 0.10 * kcTur + 0.13 * kcTop + 0.09 * kcRimW + 0.26 * kcRimT;
      }`);
  };
  S = {
    ghost, ghostCenter, ghostRad, ghostRingY, ghostGearY,
    // Trail intensity is deliberately sub-bloom: additive 1px line at full
    // 0xffb060 pushed the HDR buffer over the bloom threshold and smeared
    // into a screen-wide beam (r2 critique). Halved color × lower alpha keeps
    // the path readable without ever blooming.
    trail: line(0x7d5830, 0.5),
    // x-ray approach ribbon (glow sheath + hot core tubes over the final
    // trail arc): the bare 1px GL line read as a laser-pointer thread at
    // 1080p (r5 critique). Colors stay ≤1 so the ribbon never blooms.
    // r2: split into near/far tiers — the uniform 60 m beam read as a
    // pass-through laser with no directionality (r2 critique); the far tail
    // is thin and faint, ramping into the bright near segment at the plate.
    trailGlow: mesh(0xcf9a4e, 0.22),
    trailCore: mesh(0xffd9a0, 0.7),
    trailGlowFar: mesh(0xcf9a4e, 0.09),
    trailCoreFar: mesh(0xffd9a0, 0.3),
    // flight-phase tracer dressing: bloomed-looking halo sprite around the
    // core + a velocity-stretched glow cone trailing it (see begin())
    halo: new THREE.SpriteMaterial({
      map: glowTex, color: 0xffdfae, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      fog: false,
    }),
    tail: mesh(0xffa050, 0.17, THREE.DoubleSide),
    // Un-hit module outlines dropped to a whisper (0.15): the full-bright
    // white wireframe lattice on EVERY box competed with the shell path and
    // read as an engineering debug view (r6 critique). Bright outlines are
    // reserved for hit/destroyed modules and crew casualties.
    edgeDim: line(0x6db4e8, 0.15),
    edgeRed: line(0xff5a4a, 1.0),
    edgeYellow: line(0xffb43c, 1.0),
    edgeCrew: line(0xff7d8a, 1.0),
    // Front-side only, low alpha: DoubleSide box fills stacked front+back
    // faces into an opaque red curtain that hid the running gear (r2).
    fillRed: mesh(0xff2a1a, 0.14, THREE.FrontSide),
    fillYellow: mesh(0xff9a1c, 0.12, THREE.FrontSide),
    fillCrew: mesh(0xff3a55, 0.14, THREE.FrontSide),
    pathIn: nmesh(0xff4a20, 0.85),
    pathOut: mesh(0xffc27a, 0.6),
    pathCore: nmesh(0xffe9b8, 0.95),
    spall: nmesh(0xff8438, 0.16, THREE.DoubleSide),
    frag: nmesh(0xffb060, 0.55),
    // causal fragment tiers (r3): streaks from the pen point to each module /
    // crew slot the sim payload damaged — brightness follows the post-hit
    // state so a detonated rack reads hotter than a nicked engine.
    fragRed: nmesh(0xff5a40, 0.92),
    fragYellow: nmesh(0xffc46a, 0.7),
    fragCrew: nmesh(0xff8a96, 0.8),
    marker: nmesh(0xffffff, 0.95),
    core: mesh(0xfff3d0, 1.0),
    streak: mesh(0xffb464, 0.85),
    // Internal proxies, STATE-coded (r3 — WT convention: white intact,
    // yellow damaged, red destroyed). The r2 identity hues (brass ammo, teal
    // engine, amber fuel) read as damage states to genre-literate players —
    // an amber fuel cell implied a hit the sim never resolved. Identity now
    // lives in the shapes + label chips only.
    proxIntact: prox(0xd8e4ee, 0.78, 0.1, 0.3),
    // r8: steel accent darkened (0x9fb4c4/es .28 sat within ~15% of the
    // intact tint — fins/straps/fan alpha-mushed into the main mass and the
    // organs read as 'tan loaf-boxes and plain crates', critic) so the
    // mechanical detail separates as a distinct darker metal.
    proxSteel: prox(0x7e94a8, 0.74, 0.07, 0.17),
    proxGreen: prox(0x2fd98c, 0.8, 0.1, 0.34),
    proxYellow: prox(0xffb43c, 0.88, 0.12, 0.44),
    proxRed: prox(0xff4a38, 0.92, 0.13, 0.52),
    // neutral crew slump tint: a destroyed tank must not show a thriving
    // bright-green crew (r5 critique) — survivors of the final blow render
    // as soft steel-blue silhouettes (matching the module color language,
    // r6: opaque gray busts read as untextured mannequins), casualties keep
    // the red state tint. r2: 0.42 -> 0.58 opacity + brighter emissive —
    // grey figures vanished entirely over a dense (bright) skin stack on the
    // live Abrams death frame ("no crew figures render").
    proxGrey: prox(0x9fb8cc, 0.58, 0.06, 0.2),
  };
  // vertex-color fades (r5): the flight tail cone dies toward its far end and
  // the x-ray trail polyline fades where it enters frame — additive blending
  // multiplies by vertex color, so a black vertex is simply invisible.
  // Geometries without a color attribute read the WebGL default (0,0,0) and
  // render nothing, which only ever affects the off-screen warmup rig.
  S.tail.vertexColors = true;
  S.trail.vertexColors = true;
  return S;
}

/**
 * Proxy material for a module's POST-HIT state (r3 — WT color language:
 * white intact / yellow damaged / red destroyed). Identity comes from the
 * proxy shapes and the label chips, never from the tint — an amber "fuel
 * hue" on an untouched tank read as damage the sim never resolved.
 */
function proxMatForState(state: ModuleStateName): THREE.MeshLambertMaterial {
  const materials = sharedMats();
  return state === 'red' ? materials.proxRed
    : state === 'yellow' ? materials.proxYellow
      : materials.proxIntact;
}

// ---------------------------------------------------------------------------
// DOM overlay (letterbox + title + annotation block + projected labels)
// ---------------------------------------------------------------------------
const KC_CSS = `
.cot-kc{position:fixed;inset:0;z-index:var(--z-screen);pointer-events:none;display:none;isolation:isolate;
  /* (death-flow-275) the letterbox bands' height and the side gutter: the shot card, the respawn dial (respawnDial.ts,
     outside this root) and the keys sit in and over the lower band */
  --kc-band:8vh;--kc-gutter:28px;
  --kc-panel:var(--hud-plate-strong);--kc-panel-hi:var(--hud-plate-strong);
  --kc-line:var(--line-3);--kc-line-soft:var(--line-2);
  --kc-muted:var(--ink-3);--kc-text:var(--ink-1);--kc-amber:var(--accent);--kc-red:var(--team-enemy);
  font-family:${FONT_STACK};color:var(--kc-text);}
.cot-kc.on{display:block;}
.cot-kc *{box-sizing:border-box;margin:0;padding:0;}
.cot-kc svg{display:block;flex:0 0 auto;}
/* REPLAY OWNS THE SCREEN (r4 critical): while a replay is live, no battle-HUD
   chrome may render over the cinematic — a one-frame race in the integration
   flyby edge-latch (main.ts snapshots kcActive at frame top, the death path
   begins the replay mid-frame, the stale latch then un-veiled the HUD for the
   whole replay: team panels/kill feed/minimap/reticle over flight AND x-ray,
   photographed 1-of-2 live runs). Declarative defense: begin() stamps
   body.cot-kc-live, finish() removes it — !important beats any inline
   veilHud(false) a later caller writes, so the chrome CANNOT come back while
   the replay is active whatever the caller ordering. .cot-hud contains every
   battle element incl. the damage panel + shot-info layer; .cot-si-stats is
   the battle report (already killcam:done-gated, veiled here for parity). */
/* Keep HUD geometry mounted while the replay owns the frame. Removing it
   with display:none made the replay entry/exit read as a viewport layout
   shift, especially when the spectator bar mounted at the black handoff. */
.cot-hud{transition:opacity var(--cot-motion-base) var(--cot-ease-out),visibility 0s linear 0s;}
body.cot-kc-live .cot-hud{opacity:0 !important;visibility:hidden !important;
  pointer-events:none !important;transition:opacity var(--cot-motion-base) var(--cot-ease-out),
    visibility 0s linear var(--cot-motion-base);}
body.cot-kc-live .cot-si-stats{visibility:hidden !important;}
/* X-RAY BACKDROP SCRIM (r4 major): the old veil was a pure edge vignette —
   0% dim at the victim — so sunlit grass behind the ghost stayed at full
   luminance and the fresnel skin washed out to a milky blob (staged Tiger
   evidence; the same treatment read fine over a dark dirt road). The veil now
   darkens the WHOLE frame (WT armor-viewer read) with the focus falloff kept:
   ~14% at the victim rising to ~52% at the frame edge, over a light-dim of
   the 3D scene itself (beginXray dims sun/hemi so terrain drops BEFORE the
   translucent skin blends over it — the unlit ghost material keeps its own
   brightness, making ghost contrast scene-luminance-INVARIANT). */
.cot-kc-veil{position:absolute;inset:0;opacity:0;
  transition:opacity var(--cot-motion-scene) var(--cot-ease-out);
  background:radial-gradient(ellipse 56% 50% at var(--kcvx,50%) var(--kcvy,55%),
    rgba(5,9,14,.14) 0%,rgba(5,9,14,.17) 26%,rgba(5,9,14,.28) 54%,
    rgba(5,9,14,.42) 78%,rgba(5,9,14,.52) 100%);}
.cot-kc.xr .cot-kc-veil{opacity:1;}
@keyframes cotKcIn{from{opacity:0;transform:translateY(4px);}to{opacity:1;transform:none;}}
.cot-kc-anim{opacity:0;animation:cotKcIn var(--cot-motion-slow) var(--cot-ease-out) forwards;}
line.cot-kc-anim{animation-name:cotKcInLine;}
@keyframes cotKcInLine{from{opacity:0;}to{opacity:.85;}}
.cot-kc-micro{position:absolute;z-index:8;display:flex;align-items:center;gap:5px;white-space:nowrap;
  background:linear-gradient(135deg,var(--hud-plate),var(--hud-plate-strong));
  border:1px solid var(--kc-line);border-left:2px solid var(--ink-3);color:var(--ink-2);padding:2px 6px 3px;
  font-family:${FONT_COND};font-weight:700;font-size:var(--battle-fs-11);
  letter-spacing:var(--battle-track-status);text-transform:uppercase;line-height:1.2;
  box-shadow:0 4px 12px oklch(from var(--surface-scene) l c h / .38);}
.cot-kc-bart,.cot-kc-barb{position:absolute;left:0;right:0;height:var(--kc-band);}
.cot-kc-bart{top:0;border-bottom:1px solid oklch(from var(--accent) l c h / .18);
  background:repeating-linear-gradient(90deg,transparent 0 63px,oklch(from var(--ink-3) l c h / .035) 64px),
    linear-gradient(180deg,rgba(1,4,6,.98),rgba(3,7,10,.78) 70%,transparent);}
.cot-kc-barb{bottom:0;border-top:1px solid oklch(from var(--accent) l c h / .16);
  background:repeating-linear-gradient(90deg,transparent 0 63px,oklch(from var(--ink-3) l c h / .03) 64px),
    linear-gradient(0deg,#010304 38%,rgba(3,7,10,.82) 68%,transparent);}
/* ENTRY / EXIT TRANSITIONS (killcam_endscreen r1): the replay never pops in a
   single frame. Entry: the letterbox bars SLIDE shut while title/annot/skip
   fade-slide in staggered behind them (.in); a shock flash (.cot-kc-flash)
   synced to the killing hit warms the frame briefly and decays. Exit:
   the chrome fades under a body-level fade-through-black
   (.cot-kc-fadeblk — appended to <body> so it outlives
   the root teardown happening BEHIND it, and z-80 so nothing pops over it).
   Staged harness frames (.now) hard-disable every timeline so captures stay
   deterministic. cancel() strips all of these classes — tested explicitly. */
.cot-kc .cot-kc-bart,.cot-kc .cot-kc-barb{
  transition:transform var(--cot-motion-scene) var(--cot-ease-drawer),
    opacity var(--cot-motion-base) var(--cot-ease-out);}
.cot-kc .cot-kc-bart{transform:translateY(-102%);}
.cot-kc .cot-kc-barb{transform:translateY(102%);}
.cot-kc.in .cot-kc-bart,.cot-kc.in .cot-kc-barb{transform:none;}
.cot-kc.out .cot-kc-bart,.cot-kc.out .cot-kc-barb{opacity:0;transform:none;}
.cot-kc .cot-kc-title{opacity:0;transform:translate(-50%,-8px);
  transition:opacity var(--cot-motion-slow) var(--cot-ease-out) var(--cot-motion-instant),
    transform var(--cot-motion-slow) var(--cot-ease-out) var(--cot-motion-instant);}
.cot-kc.in .cot-kc-title{opacity:1;transform:translate(-50%,0);}
.cot-kc .cot-kc-keys{opacity:0;
  transition:opacity var(--cot-motion-base) var(--cot-ease-out) var(--cot-motion-slow);}
.cot-kc.in .cot-kc-keys{opacity:1;}
.cot-kc.out .cot-kc-title,.cot-kc.out .cot-kc-card,.cot-kc.out .cot-kc-keys,
.cot-kc.out .cot-kc-label,.cot-kc.out .cot-kc-micro,
.cot-kc.out .cot-kc-dot,.cot-kc.out .cot-kc-dmg,.cot-kc.out .cot-kc-leader{
  opacity:0 !important;transition:opacity var(--cot-motion-fast) var(--cot-ease-out) !important;}
.cot-kc.now *{transition:none !important;animation:none !important;}
.cot-kc.now .cot-kc-title{opacity:1;transform:translate(-50%,0);}
.cot-kc.now .cot-kc-keys{opacity:1;}
/* (death-flow-275) the card alone, over the live view of the wreck (a respawn under 5 s, or nothing to fly): no bands, no
   title, no keys, only the shot card and the respawn dial */
.cot-kc.card :is(.cot-kc-bart,.cot-kc-barb,.cot-kc-title,.cot-kc-keys,.cot-kc-grade,.cot-kc-veil){display:none;}
.cot-kc-flash{position:absolute;inset:0;
  background:radial-gradient(circle at 50% 52%,oklch(from var(--ink-1) l c h / .78),oklch(from var(--accent) l c h / .2) 34%,transparent 72%);
  opacity:0;pointer-events:none;}
.cot-kc-flash.go{animation:cotKcFlash var(--cot-motion-scene) var(--cot-ease-out) forwards;}
@keyframes cotKcFlash{0%{opacity:calc(.62*var(--cot-flash-scale,1));}33%{opacity:calc(.28*var(--cot-flash-scale,1));}100%{opacity:0;}}
/* DEATH-VIEW GRADE (killcam_endscreen r1): subtle desaturation + vignette
   ramp over the whole death replay — screen-space only (the post chain is
   not this module's), ramped by CSS opacity so cancel() cleanly restores. */
.cot-kc-grade{position:absolute;inset:0;pointer-events:none;opacity:0;
  transition:opacity var(--cot-motion-scene) var(--cot-ease-out);
  -webkit-backdrop-filter:saturate(.62) contrast(1.05);
  backdrop-filter:saturate(.62) contrast(1.05);
  background:radial-gradient(ellipse 80% 70% at 50% 50%,transparent 50%,
    rgba(6,8,11,.34) 84%,rgba(4,6,9,.5) 100%);}
.cot-kc.grade .cot-kc-grade{opacity:1;}
.cot-kc-fadeblk{position:fixed;inset:0;z-index:calc(var(--z-report) + 8);background:var(--surface-scene);opacity:0;
  pointer-events:none;transition:opacity var(--cot-motion-slow) var(--cot-ease-out);}
.cot-kc-fadeblk.in{opacity:1;}
.cot-kc-fadeblk.lift{transition:opacity var(--cot-motion-base) var(--cot-ease-out);}
.cot-kc-title{position:absolute;z-index:10;top:1.3vh;left:50%;min-width:330px;
  transform:translateX(-50%);text-align:center;padding:7px 28px var(--s2);
  background:linear-gradient(90deg,transparent,var(--hud-plate) 18%,var(--hud-plate-strong) 50%,var(--hud-plate) 82%,transparent);
  border-bottom:1px solid oklch(from var(--accent) l c h / .28);}
.cot-kc-title::before,.cot-kc-title::after{content:"";position:absolute;bottom:-1px;width:48px;height:1px;
  background:var(--kc-amber);opacity:.78;}
.cot-kc-title::before{left:16px;}.cot-kc-title::after{right:16px;}
.cot-kc-title .tl{display:flex;align-items:center;justify-content:center;gap:var(--s2);}
.cot-kc-title .tl svg{color:var(--kc-amber);filter:drop-shadow(0 0 7px oklch(from var(--accent) l c h / .26));}
.cot-kc-title .t{font-family:${FONT_COND};font-weight:700;
  font-size:var(--battle-fs-15);letter-spacing:.42em;color:var(--accent-hi);text-shadow:0 1px 10px oklch(from var(--surface-scene) l c h / .9);}
.cot-kc-title .s{font-family:${FONT_COND};font-size:var(--battle-fs-11);font-weight:700;
  letter-spacing:var(--track-label-s);color:var(--ink-3);margin-top:3px;text-transform:uppercase;
  }
/* the keys (death-flow-275): the kit's caps in the lower band's right seat, "Space Next" beside the Skip button; a touch
   layout keeps one 44 px Skip with no cap (a phone has no key) */
.cot-kc-keys{position:absolute;z-index:10;right:var(--kc-gutter);bottom:max(var(--s2),calc((var(--kc-band) - 32px) / 2));
  display:flex;align-items:center;gap:var(--s3);}
.cot-kc-keys .cap{display:inline-flex;}
.cot-kc-next,.cot-kc-skip{display:inline-flex;align-items:center;gap:var(--s2);min-height:32px;
  font:700 var(--battle-fs-11)/1 var(--font-ui);letter-spacing:.07em;text-transform:uppercase;color:var(--ink-2);}
.cot-kc-next[hidden]{display:none;}
.cot-kc-skip{padding:0 var(--s2);border:0;border-radius:var(--r1);background:var(--hud-plate);box-shadow:var(--ring-1);
  cursor:pointer;pointer-events:auto;}
.cot-kc-skip:hover{color:var(--ink-1);box-shadow:var(--ring-3);}
.cot-kc-skip:focus-visible{outline:2px solid var(--focus-ink);outline-offset:2px;}
.cot-kc-keys .cot-c-kbd{min-width:22px;height:20px;padding:0 var(--s1);box-sizing:border-box;border:0;border-radius:var(--control-radius);
  background:none;box-shadow:var(--ring-3);font:500 var(--battle-fs-fig-11)/1 var(--font-data);letter-spacing:0;color:var(--ink-2);
  display:inline-flex;align-items:center;justify-content:center;}
body.cot-touch-layout .cot-kc-skip{min-height:44px;padding:0 var(--s3);}
body.cot-touch-layout .cot-kc-keys .cap,body.cot-touch-layout .cot-kc-next{display:none;}
.cot-kc-labelhost{position:absolute;z-index:8;inset:0;overflow:hidden;}
.cot-kc-label{position:absolute;white-space:nowrap;display:flex;align-items:center;gap:7px;
  background:linear-gradient(135deg,var(--hud-plate-strong),var(--hud-plate-strong));
  border:1px solid var(--kc-line);border-left:2px solid currentColor;padding:var(--s1) var(--s2) 5px;
  font-family:${FONT_COND};font-weight:700;font-size:var(--battle-fs-12);
  letter-spacing:.09em;text-transform:uppercase;line-height:1.25;
  box-shadow:0 7px 18px oklch(from var(--surface-scene) l c h / .5),inset 0 1px oklch(from var(--ink-1) l c h / .025);}
.cot-kc-label .ico,.cot-kc-micro .ico{display:flex;align-items:center;color:currentColor;}
.cot-kc-label .copy{display:block;min-width:0;}
.cot-kc-label .main{display:block;}
.cot-kc-label .s{display:block;font-size:var(--battle-fs-11);font-weight:700;letter-spacing:.01em;
  color:var(--ink-1);}
.cot-kc-label.ok{color:var(--ink-3);border-color:var(--kc-line);border-left-color:currentColor;
  background:linear-gradient(135deg,var(--battle-tip-plate),var(--hud-plate));
  box-shadow:0 4px 12px oklch(from var(--surface-scene) l c h / .34);font-weight:700;}
.cot-kc-label.ok .s{color:var(--ink-3);font-weight:600;}
/* r8 near-miss tier (critic: the gray chip language read as a damaged-module
   callout): dashed border, smaller caps, one line, no leader dot — sits ON
   its organ like the micro identity tags, so it can never straddle the hull
   silhouette edge. Informational, never a casualty. */
.cot-kc-label.nm{color:oklch(from var(--ink-3) .75 c h);border:1px dashed var(--line-control);border-left:2px solid oklch(from var(--ink-3) .62 c h);
  background:var(--battle-tip-plate);box-shadow:0 4px 12px oklch(from var(--surface-scene) l c h / .3);font-weight:700;font-size:var(--battle-fs-11);
  letter-spacing:.05em;padding:2px 6px 3px;opacity:.85;}
.cot-kc-label.nm .copy{display:flex;align-items:center;}
.cot-kc-label.nm .s{display:inline;font-size:var(--battle-fs-11);font-weight:600;color:oklch(from var(--ink-3) .61 c h);}
.cot-kc-dot{position:absolute;z-index:8;width:8px;height:8px;border-radius:1px;
  transform:translate(-50%,-50%) rotate(45deg);background:currentColor;box-shadow:0 0 10px currentColor;}
.cot-kc-dot.ok{background:var(--battle-tip-plate);border:1.5px solid currentColor;box-shadow:none;}
.cot-kc-dmg{position:absolute;z-index:8;display:flex;align-items:center;gap:7px;font-family:${FONT_COND};
  font-weight:700;font-size:25px;color:var(--accent-hi);
  letter-spacing:.045em;text-shadow:0 2px 12px oklch(from var(--surface-scene) l c h / .9);
  background:linear-gradient(135deg,var(--hud-plate-strong),var(--hud-plate-strong));
  border:1px solid var(--kc-line);border-right:3px solid var(--kc-amber);
  box-shadow:0 9px 22px oklch(from var(--surface-scene) l c h / .52);padding:10px 10px 5px;line-height:1.1;}
.cot-kc-dmg::before{content:attr(data-label);position:absolute;top:3px;right:9px;font:700 var(--battle-fs-11)/1 ${FONT_COND};
  letter-spacing:.07em;color:var(--ink-3);text-align:right;}
.cot-kc-dmg .ico{color:var(--kc-amber);}
.cot-kc-leader{position:absolute;z-index:7;inset:0;width:100%;height:100%;overflow:visible;}
.cot-kc-flash{z-index:12;}
@media (prefers-reduced-motion:reduce){
  .cot-kc .cot-kc-bart,.cot-kc .cot-kc-barb{transform:none!important;}
  .cot-kc .cot-kc-title{transform:translate(-50%,0)!important;}
  .cot-kc .cot-kc-card{transform:none!important;}
  .cot-kc .cot-kc-anim{animation:none!important;opacity:1;}
  .cot-kc-flash.go{animation:none!important;opacity:calc(.12*var(--cot-flash-scale,1));}
}
`;

/** Cylinder mesh between two points (local space of `parent`). */
function tube(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
  parent: THREE.Object3D,
  disposables: Disposable[],
): THREE.Mesh | null {
  _s.copy(b).sub(a);
  const len = _s.length();
  if (len < 1e-4) return null;
  const geo = new THREE.CylinderGeometry(radius, radius, len, 6, 1, true);
  disposables.push(geo);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).addScaledVector(_s, 0.5);
  m.quaternion.setFromUnitVectors(_Y, _s.multiplyScalar(1 / len));
  parent.add(m);
  return m;
}

/**
 * Create the kill-cam controller.
 * @param {{scene:THREE.Scene, camera:THREE.PerspectiveCamera,
 *   rig:{setExternalPose:Function}, heightField:{getHeightAt:Function},
 *   getPlayer:() => ?object, getGame?:() => ?object,
 *   getEntity?:(id:string) => ?object}} deps injected by integration (main.ts)
 * @returns {object} killcam API
 */
export function createKillCam(deps: KillcamDeps) {
  const { scene, camera, rig, heightField, getPlayer } = deps;
  const S = sharedMats();
  const getGame = deps.getGame
    || (() => debugSurface()?.game || null);
  const isBattleEntryCovered = deps.isBattleEntryCovered || (() => false);
  const getEntity = deps.getEntity
    || ((id: string) => debugSurface()?.game?.tankById.get(id) || null);
  // World access for the flight LOS solve (r6 major): terrain/prop raycast +
  // the vegetation concealment discs the spotting sim itself uses. Prefer an
  // injected getter (docs/GUNNERY-CAMERA-SPEC.md wires main.ts to
  // pass `getWorld: () => world`); fall back to the debug handle so the fix
  // is live before the integration dep lands. Resolved lazily per replay —
  // the world object is REPLACED on every map switch.
  const getWorld = deps.getWorld
    || (() => debugSurface()?.world || null);
  // FX system access (killcam r2): the IMPACT beat re-fires the real
  // destruction sequence (fx.destruction — fireball, debris, smoke column)
  // on the restaged victim. Injected by main.ts (getFx); the debug handle is
  // the pre-integration fallback, and a missing fx system only mutes the
  // particle side of the beat (the turret pop still plays off the visual).
  const getFx = deps.getFx
    || (() => debugSurface()?.fx || null);
  const isSettingsOpen = deps.isSettingsOpen
    || (() => !!debugSurface()?.settings?.isOpen?.());

  // ---- LIGHT-COUNT / PROGRAM STABILITY --------------------------------------
  // three.js recompiles EVERY lit material program when the renderer's light
  // count changes, and compiles brand-new material programs on first render.
  // The r6 replay added point lights at begin()/beginXray() and hid the fx
  // group (whose 2 pooled lights left the count) — a live probe measured a
  // 6.3 s stall between begin() and the first painted kill-cam frame, pure
  // shader recompile. Fix, following the effects.ts "dynamic light budget"
  // pattern: a PERMANENT pool of 3 point lights added once at creation
  // (before the first frame ever renders, so the count never changes), plus
  // a one-shot warmup rig that renders every kill-cam material for a few
  // seconds of the first battle so playback always hits the program cache.
  const kcLights: THREE.PointLight[] = [];
  for (let i = 0; i < 3; i++) {
    const L = new THREE.PointLight(0xffffff, 0, 10, 2);
    L.castShadow = false;
    L.name = `killcamLight${i}`;
    L.position.set(0, -80, 0);
    scene.add(L);
    kcLights.push(L);
  }
  // (2026-10-24, transitions-249) the pool belongs to the battle's light set, not the Garage's: three keys every lit
  // program on the count of visible lights, so the three left in the scene after a first battle re-keyed every lit
  // Garage program and the first Return to Garage relinked them all (48 programs: 8 s desktop, 19 s on a 4x phone; the
  // second return reused them). The Garage's light switch hides them (setBattleLights, from main.ts setGarageSpots: on
  // before a Garage restore compiles, off before a battle's covered entry does), so the Garage keeps the set its boot
  // linked and every battle keeps one count; a replay staged outside a battle (shot tooling) shows them.
  const showLightPool = (shown: boolean): void => {
    for (const light of kcLights) light.visible = shown;
  };
  showLightPool(deps.battleLightsActive?.() ?? true);
  let warmRig: THREE.Group | null = null;
  let warmSteps = 0;
  function buildWarmRig() {
    const materials = sharedMats();
    const g = new THREE.Group();
    g.name = 'killcamWarmup';
    g.position.set(0, -80, 0);
    const box = new THREE.BoxGeometry(0.01, 0.01, 0.01);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position',
      new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0.01, 0, 0]), 3));
    g.userData.disposables = [box, lineGeo];
    const meshMats = [materials.trailGlow, materials.trailCore, materials.trailGlowFar, materials.trailCoreFar,
      materials.core, materials.streak, materials.tail,
      materials.ghost, materials.pathIn, materials.pathOut, materials.pathCore, materials.spall, materials.frag, materials.fragRed,
      materials.fragYellow, materials.fragCrew, materials.marker,
      materials.fillRed, materials.fillYellow, materials.fillCrew, materials.proxIntact,
      materials.proxSteel, materials.proxGreen, materials.proxYellow,
      materials.proxRed, materials.proxGrey];
    for (const m of meshMats) g.add(new THREE.Mesh(box, m));
    // instanced Lambert variant (ammo cassettes) compiles a separate program
    for (const m of [materials.proxIntact, materials.proxYellow, materials.proxRed]) {
      const im = new THREE.InstancedMesh(box, m, 1);
      im.setMatrixAt(0, new THREE.Matrix4());
      g.add(im);
    }
    for (const m of [materials.trail, materials.edgeDim, materials.edgeRed, materials.edgeYellow, materials.edgeCrew]) {
      g.add(new THREE.Line(lineGeo, m));
    }
    g.add(new THREE.Sprite(materials.halo));
    // must actually RENDER to compile — frustum-culled objects compile nothing
    g.traverse((o) => { o.frustumCulled = false; });
    return g;
  }
  warmRig = buildWarmRig();
  scene.add(warmRig);

  // ---- capture state ----
  let busRef: EventBus | null = null;      // bound in bindBus — replay lifecycle announcements
  const traj = new Map<number, TrajectoryRecord>(); // shellId -> { pts, count, muzzle:[3] }
  // a leaving record's trace buffer, kept for the next shot (at most TRAJ_KEEP buffers): the step's appends allocate nothing
  const trajPool: Float64Array[] = [];
  const dropTraj = (shellId: number): void => {
    const rec = traj.get(shellId);
    if (!rec) return;
    traj.delete(shellId);
    trajPool.push(rec.pts);
  };
  const clearTraj = (): void => {
    for (const rec of traj.values()) trajPool.push(rec.pts);
    traj.clear();
  };
  // (killcam-strike-shot-276) each airstrike round's launch and its strike's record, by shell id (at most TRAJ_KEEP)
  const strikeShots = new Map<number, StrikeShotRecord>();
  const poseHistory = new Map<string, EntityFrame>(); // entity id -> its frame at the last fixed step (one a hull, refreshed in place)
  // physics lane (2026-10-10): each dead hull's turret flight as the step moved it, replayed by the impact beat exactly
  const turretTracks = new Map<string, TurretTrack>();
  const _turretPose = new Float64Array(7);
  let pendingDeath: ReplaySnapshot | null = null;    // lethal shell snapshot, target = player
  let pendingVictory: ReplaySnapshot | null = null;  // lethal shell snapshot, attacker = player
  let lastHitOnPlayer: ReplaySnapshot | null = null; // fallback for fire deaths (x-ray only)
  // battle endings (2026-09-25): the last lethal chain on ANY tank (attacker any, target any) for the
  // final-kill replay, the last hit every tank took (a burn-out's x-ray shows the shell that lit it) and the
  // last destruction the bus announced (fire / ram deaths carry no lethal shell of their own).
  let lastLethal: ReplaySnapshot | null = null;
  const lastHitByTarget = new Map<string, ReplaySnapshot>();
  let lastDestroyed: DestroyedRecord | null = null;
  // (2026-11-02 audit, 02-game-2 #5) the one reset of the capture memory every battle entry runs: the two entry paths
  // (ui:battleStart and phase:change battle) kept two hand-written copies that could drift
  const resetCaptureMemory = (): void => {
    clearTraj();
    strikeShots.clear();
    poseHistory.clear();
    turretTracks.clear();
    pendingDeath = pendingVictory = lastHitOnPlayer = null;
    lastLethal = lastDestroyed = null;
    lastHitByTarget.clear();
  };
  // the no-replay death's deferred spectate handover: cancel() revokes it with the rest of the replay
  let spectateHandoffTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelSpectateHandoff = (): void => {
    if (spectateHandoffTimer !== null) clearTimeout(spectateHandoffTimer);
    spectateHandoffTimer = null;
  };

  // ---- playback state ----
  let active = false;
  let staged = false;
  // Runtime guards (`active`, `isActive`, and every public entry point) still
  // treat this as nullable. The definite slot keeps the deeply nested phase
  // helpers typed against one bundle after `begin()` establishes ownership.
  let pb: PlaybackBundle = null!; // playback bundle
  let dom: KillcamDom | null = null;
  let lastBeginWallMs = 0; // onset instrumentation (dead-air audit, r6)

  function clonePose(pose: ReplayPose | null | undefined): ReplayPose | null {
    return pose ? { ...pose, pos: cloneVec3Tuple(pose.pos) } : null;
  }

  /** The player's own death, as the defeat replay picks it (killcamSelection.ts), for the quick cam and the card. */
  function selectDeathReplay(timeS: number) {
    const player = getPlayer();
    return selectResultReplay<ReplaySnapshot>({
      result: 'defeat', timeS, finalKill: false, allowOwnDeath: true, playerId: player ? player.id : null,
      pendingDeath, pendingVictory, lastHitOnPlayer, lastLethal, lastDestroyed,
      lastHitOn: (id) => lastHitByTarget.get(id) ?? null,
      timeOf: (candidate) => candidate.timeS,
    });
  }

  // ---- the shot card's lookups (death-flow-275, killcamShotCard.ts) ----------------------------------------------
  const specOrNull = (specId: string): FleetTankSpec | null => { try { return getSpec(specId); } catch (_) { return null; } };
  const SHOT_CARD_LOOKUPS: ShotCardLookups = {
    specName: (specId) => specOrNull(specId)?.name ?? null,
    specNation: (specId) => specOrNull(specId)?.nation ?? null,
    tier: (specId) => { try { return tierNumeral(specId); } catch (_) { return ''; } },
  };
  // the flag art loads beside the replay (flags.ts bundles its SVG files by URL, which a Node receipt cannot import): a
  // card drawn before it arrives, or where it cannot, shows the callsign without a flag
  let flagHtml: ((nation: string, width?: number, height?: number) => string) | null = null;
  void import('../ui/flags.ts').then((module) => { flagHtml = module.flagIconHTML; }, () => {});
  const SHOT_CARD_ART = {
    flagHtml: (nation: string) => flagHtml?.(nation, 22, 16) ?? '',
    iconHtml: (icon: string) => uiIconSVG(icon, 18),
    vehicleUrl: (specId: string) => iconUrl(specId, 'angle'),
  };
  /** A hull's name as the rosters, the feed and the plates show it: a named hull's own (a room player, a couch seat), the
   *  player's callsign, a bot's (botCallsigns.ts, the same walk over the battle's tanks in their order). */
  function callsignOf(id: string | null | undefined): string | null {
    if (!id) return null;
    const game = getGame();
    const tanks = (game?.tanks ?? []) as Array<{ id: string; specId?: string | null; displayName?: string | null; isPlayer?: boolean }>;
    const tank = tanks.find((entry) => entry.id === id);
    if (!tank) return null;
    if (tank.displayName) return tank.displayName;
    if (tank.isPlayer) return PLAYER_CALLSIGN;
    return rosterCallsigns(tanks.map((entry) => ({
      id: String(entry.id), specId: entry.specId ?? null, displayName: entry.displayName ?? null, isPlayer: !!entry.isPlayer,
    }))).get(String(id)) ?? null;
  }

  function ensureDom(): KillcamDom {
    if (dom) return dom;
    ensureFonts();
    ensureStyle('cot-kc-style', KC_CSS + SHOT_CARD_CSS, 'surfaces');
    const root = el('div', 'cot-kc');
    document.body.appendChild(root);
    el('div', 'cot-kc-grade', root); // death-view desat + vignette (class 'grade')
    el('div', 'cot-kc-veil', root); // x-ray backdrop dim (class 'xr' on root)
    el('div', 'cot-kc-bart', root);
    el('div', 'cot-kc-barb', root);
    const title = el('div', 'cot-kc-title', root);
    const titleLine = el('div', 'tl', title);
    const titleIcon = el('span', 'ico', titleLine);
    titleIcon.innerHTML = uiIconSVG('autoAim', 13);
    const titleT = el('div', 't', titleLine);
    const titleS = el('div', 's', title);
    // (INTERACTION-REDESIGN C: the skip is a named control, Esc its key, one press out; Space, Enter or a click on the
    // scene steps a beat on, to the analysis, then out. death-flow-275: the keys are the kit's caps in the band's right
    // seat, "Space Next" beside "Esc Skip"; a touch layout keeps the one 44 px Skip.)
    const keys = el('div', 'cot-kc-keys', root);
    const next = el('span', 'cot-kc-next', keys);
    el('span', 'cap', next).innerHTML = keycap('Space');
    const nextText = el('span', '', next);
    const skip = el('button', 'cot-kc-skip', keys);
    skip.type = 'button';
    // (the key's own cap, as input.ts labels Escape: importing input.ts here split a boot chunk into a request of its own)
    el('span', 'cap', skip).innerHTML = keycap('Esc');
    const skipText = el('span', '', skip);
    // the shot card: who fired, with what, what it did and where (death-flow-275, killcamShotCard.ts)
    const card = buildShotCard(root, (tag, className, host) => el(tag as keyof HTMLElementTagNameMap, className, host));
    markDatum(card.root, 'killer');
    // shock flash last — it must paint over every overlay child
    const flash = el('div', 'cot-kc-flash', root);
    // leader-line layer sits under the label chips
    const leader = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    leader.setAttribute('class', 'cot-kc-leader');
    root.appendChild(leader);
    const labelHost = el('div', 'cot-kc-labelhost', root);
    dom = { root, title, titleT, titleS, skip, skipText, next, nextText, card, labelHost, leader, flash };
    return dom;
  }

  // body-level fade-through-black for the exit transition — appended lazily,
  // torn down by clearExit()/cancel() so a mid-transition cancel can never
  // strand a black frame over the game.
  let fadeEl: HTMLDivElement | null = null;
  let exitTimers: Array<ReturnType<typeof setTimeout>> = [];
  function ensureFade(): HTMLDivElement {
    if (!fadeEl) {
      fadeEl = el('div', 'cot-kc-fadeblk');
      document.body.appendChild(fadeEl);
    }
    return fadeEl;
  }
  function clearExit() {
    for (const t of exitTimers) clearTimeout(t);
    exitTimers.length = 0;
    if (fadeEl) { fadeEl.remove(); fadeEl = null; }
  }

  function resetDomPresentation() {
    if (dom) {
      dom.root.classList.remove('on', 'xr', 'in', 'out', 'grade', 'now', 'card');
      dom.flash.classList.remove('go');
      dom.card.root.hidden = true;
      dom.labelHost.textContent = '';
      dom.leader.textContent = '';
    }
    document.body.classList.remove('cot-kc-live');
  }

  // -------------------------------------------------------------------------
  // Capture
  // -------------------------------------------------------------------------

  function combatFrameSnapshot(
    current: EntityFrame | null,
    before: EntityFrame | null,
  ): CombatFrameSnapshot {
    return {
      crewAlive: current?.crewAlive ?? null,
      moduleStates: current?.moduleStates ?? null,
      eraSpent: current?.eraSpent ?? [],
      preCrewAlive: before?.crewAlive ?? null,
      preModuleStates: before?.moduleStates ?? null,
      preEraSpent: before?.eraSpent ?? [],
    };
  }

  function collisionHitEvent(
    ev: KillcamHitEvent,
    target: KillcamEntity,
    attacker: KillcamEntity,
    targetModulesHit: readonly ModuleHit[],
  ): KillcamHitEvent {
    return {
      ...ev,
      zone: ev.zone || undefined,
      kind: 'collision',
      cause: 'ram',
      shellId: null,
      attackerId: attacker.id,
      attackerName: attacker.spec.name,
      attackerSpecId: attacker.specId,
      targetId: target.id,
      targetName: target.spec.name,
      targetSpecId: target.specId,
      targetMaxHp: target.combat?.maxHp ?? 0,
      pos: cloneVec3Tuple(ev.pos),
      normal: cloneVec3Tuple(ev.normal),
      localPos: null,
      localDir: null,
      crewHit: [],
      modulesHit: targetModulesHit.map((module) => ({ ...module })),
      damage: target.id === ev.aId ? ev.dmgA : ev.dmgB,
      destroyed: true,
      ammoRacked: false,
      flightDistM: 0,
    };
  }

  function collisionAttackerSnapshot(
    ev: KillcamHitEvent,
    attacker: KillcamEntity,
    before: EntityFrame | null,
    current: EntityFrame | null,
  ): CollisionAttackerSnapshot {
    const modulesHit = attacker.id === ev.aId ? ev.aModulesHit : ev.bModulesHit;
    return {
      attackerPose: clonePose(before?.pose),
      attackerImpactPose: clonePose(current?.pose),
      attackerPreModuleStates: before?.moduleStates ?? null,
      attackerPreEraSpent: before?.eraSpent ?? [],
      attackerPreDestroyed: !!before?.destroyed,
      attackerModuleStates: current?.moduleStates ?? null,
      attackerEraSpent: current?.eraSpent ?? [],
      attackerModulesHit: (modulesHit || []).map((module) => ({ ...module })),
    };
  }

  function projectileHitEvent(ev: KillcamHitEvent): KillcamHitEvent {
    return {
      ...ev,
      zone: ev.zone || undefined,
      pos: cloneVec3Tuple(ev.pos),
      normal: ev.normal ? cloneVec3Tuple(ev.normal) : [0, 1, 0],
      modulesHit: (ev.modulesHit || []).map((module) => ({ ...module })),
      crewHit: (ev.crewHit || []).slice(),
      localPos: ev.localPos ? cloneVec3Tuple(ev.localPos) : null,
      localDir: ev.localDir ? cloneVec3Tuple(ev.localDir) : null,
    };
  }

  function projectileAttackerSnapshot(
    record: TrajectoryRecord | undefined,
    ev: KillcamHitEvent,
  ): ProjectileAttackerSnapshot {
    return {
      attackerEnt: record?.attackerEnt ?? null,
      attackerPose: record ? clonePose(record.attackerPose) : null,
      muzzle: record ? cloneVec3Tuple(record.muzzle) : null,
      shotDir: record ? cloneVec3Tuple(record.dir) : null,
      muzzleVelocityMps: record?.velocityMps ?? 0,
      firedTimeS: record?.timeS ?? 0,
      caliberMm: record?.caliberMm ?? ev.caliberMm ?? 100,
      weaponSound: record?.weaponSound ?? null,
      muzzleIndex: record?.muzzleIndex ?? -1,
      recoilScale: record?.recoilScale ?? 1,
      attackerPreModuleStates: record?.moduleStates ?? null,
      attackerPreEraSpent: record?.eraSpent ?? [],
    };
  }

  /** Deep-enough snapshot of a resolved HitEvent + victim pose. */
  function makeSnapshot(ev: KillcamHitEvent, target: KillcamEntity): ReplaySnapshot {
    const rec = ev.shellId === null ? undefined : traj.get(ev.shellId);
    const now = captureEntityFrame(target);
    const held = poseHistory.get(target.id);
    const before = held ? copyEntityFrame(held) : now;
    // (killcam-strike-shot-276) an airstrike's round: its shot is the run, then its own path (killcamStrikeShot.ts)
    const launch = ev.shellId == null ? undefined : strikeShots.get(ev.shellId);
    const strike = launch ? { ...launch, from: cloneVec3Tuple(launch.from), vel: cloneVec3Tuple(launch.vel),
      run: launch.run ? { ...launch.run } : null } : null;
    const hitS = ev.timeS || 0;
    const path = strike ? strikeFlightPath(strike, tracePoints(rec, ev.pos), cloneVec3Tuple(ev.pos), hitS) : null;
    if (strike && path) strike.firedS = Math.min(strike.firedS, hitS);
    return {
      replayKind: 'projectile',
      ev: projectileHitEvent(ev),
      timeS: hitS,
      trajPts: path ? path.points : tracePoints(rec, ev.pos),
      strike: strike && path ? { ...strike, flightStartS: path.startS } : null,
      // post-hit crew roster ({name:alive} from the sim's combat state, taken
      // AFTER damage resolved): the x-ray colors casualties from EARLIER hits
      // red too, not just the ones this shell caused.
      ...combatFrameSnapshot(now, before),
      // Post-hit module states + spent ERA tiles come from the captured frame
      // above so pre-wreck restaging never under-reports resolved damage.
      pose: clonePose(before && before.pose)!,
      impactPose: clonePose(now && now.pose),
      // The killer is a live scene tank, so playback must restage its exact
      // shot-time hull/turret/gun pose too. Without this the frozen visual
      // showed whatever direction the AI turned after firing.
      ...projectileAttackerSnapshot(rec, ev),
      targetEnt: target,
      armor: target.spec.armor,
      heightM: target.spec.dims.heightM,
      boundingRadiusM: target.spec.armor.boundingRadiusM,
    };
  }

  function makeCollisionSnapshot(
    ev: KillcamHitEvent,
    target: KillcamEntity,
    attacker: KillcamEntity,
    targetModulesHit: ModuleHit[],
  ): ReplaySnapshot {
    const targetNow = captureEntityFrame(target);
    const attackerNow = captureEntityFrame(attacker);
    const targetHeld = poseHistory.get(target.id);
    const attackerHeld = poseHistory.get(attacker.id);
    const targetBefore = targetHeld ? copyEntityFrame(targetHeld) : targetNow;
    const attackerBefore = attackerHeld ? copyEntityFrame(attackerHeld) : attackerNow;
    return {
      replayKind: 'collision',
      ev: collisionHitEvent(ev, target, attacker, targetModulesHit),
      timeS: ev.timeS || 0,
      trajPts: null,
      ...combatFrameSnapshot(targetNow, targetBefore),
      pose: clonePose(targetNow && targetNow.pose)!,
      prePose: clonePose(targetBefore && targetBefore.pose),
      impactPose: clonePose(targetNow && targetNow.pose),
      attackerEnt: attacker,
      ...collisionAttackerSnapshot(ev, attacker, attackerBefore, attackerNow),
      muzzle: null, shotDir: null, muzzleVelocityMps: 0, firedTimeS: 0,
      caliberMm: 0, weaponSound: null, muzzleIndex: -1, recoilScale: 1,
      targetEnt: target,
      armor: target.spec.armor,
      heightM: target.spec.dims.heightM,
      boundingRadiusM: target.spec.armor.boundingRadiusM,
    };
  }

  const api = {
    /** The Garage's light set went up (false) or down (true): the replay lights follow, outside a replay. */
    setBattleLights(shown: boolean) {
      if (!active) showLightPool(shown);
    },
    /**
     * Subscribe to capture-side bus events (shell muzzles, cleanup).
     * @param {{on:Function}} bus the game event bus
     */
    bindBus(bus: EventBus) {
      busRef = bus;
      // (IR15) `active` is the one "a replay owns the screen" fact: the input owner, the audio overlay and the phase
      // policy read it (killcamScreen.ts), so a lost or repeated begin/done edge cannot make them disagree
      publishKillcamScreen(bus, () => active);
      // a paired phone's Skip (docs/PHONE-CONTROLLER.md, pad-controls-274): the replay leaves in one press, as Esc does
      bus.on('killcam:skip', () => {
        if (!active || !pb || staged) return;
        pb.finalePending = false;
        beginExit();
      });
      bus.on('shell:fired', (payload) => {
        const p = payload as ShellFiredPayload;
        // (replay-fixes-277) a replay's shot is not a live round the kill cam may replay
        if ((payload as { replay?: boolean } | null)?.replay) return;
        if (traj.size >= TRAJ_KEEP) {
          const oldest = traj.keys().next().value;
          if (oldest !== undefined) dropTraj(oldest);
        }
        const attackerEnt = getEntity ? getEntity(p.shooterId) : null;
        const attackerPose = attackerEnt && attackerEnt.state
          ? alignReplayPoseToShot(captureReplayPose(attackerEnt.state), p.dir, attackerEnt.spec)
          : null;
        dropTraj(p.shellId);
        const pts = trajPool.pop() ?? new Float64Array(TRAJ_MAX_PTS);
        pts[0] = p.muzzlePos[0];
        pts[1] = p.muzzlePos[1];
        pts[2] = p.muzzlePos[2];
        traj.set(p.shellId, {
          pts,
          count: 3,
          muzzle: cloneVec3Tuple(p.muzzlePos),
          dir: cloneVec3Tuple(p.dir),
          velocityMps: Number(p.velocityMps) || 0,
          timeS: Number(p.timeS) || 0,
          attackerEnt,
          attackerPose,
          moduleStates: copyModules(attackerEnt),
          eraSpent: attackerEnt && attackerEnt.combat && attackerEnt.combat.eraSpent
            ? [...attackerEnt.combat.eraSpent] : [],
          caliberMm: Number(p.caliberMm) || 100,
          weaponSound: p.weaponSound || null,
          muzzleIndex: Number.isFinite(p.muzzleIndex) ? Number(p.muzzleIndex) : -1,
          recoilScale: Number.isFinite(p.recoilScale) ? Number(p.recoilScale) : 1,
        });
      });
      // (killcam-strike-shot-276) an airstrike's round: its launch and its strike's public record, for a kill's own shot
      // (the strafe's, the Maverick's and the AC-130's rounds also arrive as shooterless shell:fired traces through
      // airSupportBridge.ts; the bomb's and the battery's do not)
      bus.on('mode:strike_round', (payload) => {
        const p = payload as StrikeRoundPayload | null;
        if (!p || p.shellId == null || !Number.isFinite(p.x) || !Number.isFinite(p.strikeId)) return;
        const kind = String(p.kind) as AirStrikeKind;
        if (!(kind in STRIKE_SHOT_FRAMING)) return;
        if (strikeShots.size >= TRAJ_KEEP) strikeShots.delete(strikeShots.keys().next().value!);
        const game = getGame ? getGame() : null;
        const record = game?.matchModeState?.air?.strikes?.find((strike) => strike.id === p.strikeId) ?? null;
        const speed = Number(p.velocityMps) || 0;
        strikeShots.set(p.shellId, {
          strikeId: Number(p.strikeId), kind,
          run: record ? { id: record.id, kind: record.kind, x: record.x, y: record.y, z: record.z, heading: record.heading,
            calledS: record.calledS, landsS: record.landsS } : null,
          firedS: Number(game?.timeS) || 0,
          from: [p.x!, p.y!, p.z!],
          vel: [(p.dx ?? 0) * speed, (p.dy ?? 0) * speed, (p.dz ?? 0) * speed],
          freeFall: p.freeFall === 1,
        });
      });
      bus.on('shell:expired', (payload) => {
        const p = payload as { shellId: number };
        dropTraj(p.shellId);
      });
      bus.on('ui:battleStart', () => {
        resetCaptureMemory();
        api.cancel();
        spectate.stop(false); // fresh battle never inherits an ally chase
      });
      // SPECTATE lifecycle: the chase ends the moment the battle is decided
      // (the end flow takes the camera) or the phase leaves battle (garage).
      bus.on('battle:ended', () => spectate.stop(true));
      // battle endings: every destruction is remembered, whatever its cause — a burn-out or a ram that decides
      // the battle has no lethal shell of its own, so the final-kill selection reads this record instead
      bus.on('tank:destroyed', (payload) => {
        const p = payload as { id?: string; cause?: string; killerId?: string | null; replay?: boolean } | null;
        if (!p || typeof p.id !== 'string' || p.replay) return;
        const game = getGame ? getGame() : null;
        lastDestroyed = {
          id: p.id,
          cause: typeof p.cause === 'string' ? p.cause : 'shot',
          timeS: Number(game?.timeS) || 0,
          killerId: typeof p.killerId === 'string' ? p.killerId : null,
        };
      });
      // RESPAWN (2026-09-15): in a mode that revives the player, the revive takes the camera back —
      // the ally chase ends, a pending death view is cancelled, and the HUD leaves its spectating state.
      bus.on('mode:respawn', (payload) => {
        const p = payload as { id?: string } | null;
        const player = getPlayer();
        if (!p || !player || p.id !== player.id) return;
        api.cancel();
        spectate.stop(true);
        // owner 2026-09-21 ("your first death si always categorized as that death"): the revived life starts
        // with no lethal chain, so the end-of-battle death replay can only be the death that left the player
        // dead at the verdict — never an earlier life's shell, and never an earlier life's last hit standing
        // in for a burn-out.
        pendingDeath = lastHitOnPlayer = null;
      });
      // (round 3 merge review r1) The battle restarted under this seat (battlePresentation.ts resetSettledWorld tells
      // 'battle:restarted' on MatchFrame.battleRestarts): every hull stands at its spawn again, this seat's own too. For a
      // seat with a hull that is its revive and a battle's entry at once: a pending death view ends, the ally chase ends and
      // the HUD leaves its spectating state (the own revive above), and the abandoned battle's capture memory goes (as at
      // 'ui:battleStart'), so no end replay shows a shell of a battle no longer played. An observer seat's chase is its
      // camera (activation's startObserver) and stays. Before, a seat dead at the restart kept chasing an ally while its
      // own hull sat alive at its spawn, until the battle ended.
      // (review r2) The listener contains its own failure: the restart is told from the frame pump (applyFrame), and
      // cancel() rethrows the first release error of a replay after every step ran (round 3 A9). Rethrown here, it left
      // the frame unapplied, its events dropped and the listeners after this one deaf to the restart. It is reported,
      // and the chase still ends.
      bus.on('battle:restarted', () => {
        resetCaptureMemory();
        try {
          api.cancel();
        } catch (error) {
          console.error('[killcam] releasing the replay at a battle restart threw; the restart goes on', error);
        }
        if (!spectate.observing) spectate.stop(true);
      });
      // Pointer/touch controls in the HUD use the same controller as A/D and
      // arrow keys, so the on-screen keycaps are real controls instead of
      // decorative hints. cycle() is a no-op outside spectator mode.
      bus.on('spectate:cycle', (payload) => {
        const p = payload as { direction?: number } | null;
        spectate.cycle(p?.direction !== undefined && p.direction < 0 ? -1 : 1);
      });
      bus.on('spectate:select', (payload) => {
        const p = payload as { id?: unknown } | null;
        if (p?.id != null) spectate.select(String(p.id));
      });
      bus.on('phase:change', (payload) => {
        const p = payload as { phase?: string } | null;
        if (!p || p.phase !== 'battle') {
          spectate.stop(true);
          api.cancel();
          // (roster-growth-280) the capture memory (the last battle's hulls in its snapshots, traces and frames) ends with
          // the battle: cancel() has ended any replay that read it, and every battle entry starts it empty. Kept to the
          // next entry, it held the left battle's hulls through the Garage
          resetCaptureMemory();
          return;
        }
        // killcam r2: entering battle clears stale lethal chains through
        // EVERY entry path. The garage flow also emits ui:battleStart
        // (handled above), but debug/probe battles (__DEBUG.startBattle)
        // skip it — a previous battle's pendingDeath then seeded a replay
        // whose targetEnt belonged to a retired roster (stale visual, wrong
        // map pose).
        resetCaptureMemory();
      });
    },

    /**
     * Called by state.ts once per fixed sim step: append live shell positions
     * to their trajectory traces (KILL-CAM capture hook).
     * @param {object} game game state ({shells})
     */
    recordSimStep(game: KillcamGame) {
      // retire the one-shot program-warmup rig once the first battle has
      // rendered it for ~1.5 s (sim stepping implies frames are flowing)
      if (warmRig && ++warmSteps > 90) {
        scene.remove(warmRig);
        for (const gm of warmRig.userData.disposables) gm.dispose();
        warmRig = null;
      }
      for (const shell of game.shells) {
        if (shell.dead) continue;
        const rec = traj.get(shell.id);
        if (rec && rec.count < TRAJ_MAX_PTS) {
          rec.pts[rec.count] = shell.pos.x;
          rec.pts[rec.count + 1] = shell.pos.y;
          rec.pts[rec.count + 2] = shell.pos.z;
          rec.count += 3;
        }
      }
      for (const ent of game.tanks || []) {
        if (!ent || !ent.state || ent.modeActive === false) continue;
        const held = poseHistory.get(ent.id);
        if (held) captureEntityFrame(ent, held);
        else {
          const frame = captureEntityFrame(ent);
          if (frame) poseHistory.set(ent.id, frame);
        }
        // a dead hull's turret: its pose this step, until it settles (one track a hull, from its launch)
        const turrets = game._wreckTurrets;
        if (!turrets || !ent.combat?.destroyed) continue;
        let track = turretTracks.get(ent.id);
        if (track?.done) continue;
        if (!turrets.framePose(ent.id, _turretPose)) continue;
        if (!track) { track = { data: new Float32Array(TURRET_TRACK_STEPS * 7), count: 0, done: false }; turretTracks.set(ent.id, track); }
        const o = track.count * 7;
        for (let k = 0; k < 7; k++) track.data[o + k] = _turretPose[k];
        track.count++;
        if (track.count >= TURRET_TRACK_STEPS || turrets.settled(ent.id)) track.done = true;
      }
    },

    /**
     * Called by state.ts for every resolved HitEvent (KILL-CAM capture hook).
     * Snapshots lethal chains for the player-death and victory replays.
     * @param {object} ev enriched HitEvent @param {?object} target TankEntity
     */
    onShellHit(ev: KillcamHitEvent, target: KillcamEntity | null) {
      if (!target || !target.state || !ev.localPos) return;
      const player = getPlayer();
      const snap = makeSnapshot(ev, target);
      if (player && ev.targetId === player.id) {
        lastHitOnPlayer = snap;
        if (ev.destroyed) pendingDeath = snap;
      } else if (player && ev.attackerId === player.id && ev.destroyed) {
        pendingVictory = snap;
      }
      // battle endings: every tank's last hit and the last lethal chain, whoever fired (a spectator's view too)
      if (target.visual) {
        lastHitByTarget.set(target.id, snap);
        if (ev.destroyed) lastLethal = snap;
      }
    },

    /** Capture a lethal tank-on-tank collision as its own replay type. */
    onRam(ev: KillcamHitEvent, a: KillcamEntity | null, b: KillcamEntity | null) {
      if (!ev || !a || !b) return;
      const player = getPlayer();
      // the player's own ram (either side) keeps its death / victory chain; any other lethal ram is still the
      // battle's last blow when it decides the ending (battle endings)
      const selection = (player && selectRamReplay(ev, a, b, player)) || selectAnyRamReplay(ev, a, b);
      if (!selection?.target.visual || !selection.attacker.visual) return;
      const snap = makeCollisionSnapshot(
        { ...ev, normal: selection.direction },
        selection.target,
        selection.attacker,
        selection.modules,
      );
      if (player && selection.target === player) pendingDeath = snap;
      else if (player && selection.attacker === player) pendingVictory = snap;
      lastLethal = snap;
    },

    /**
     * Start the end-of-battle cinematic if a matching snapshot exists.
     * @param {'victory'|'defeat'|'draw'} result battle result
     * @param {number} timeS current sim time (freshness gate for victory)
     * @param {Function} onDone called when the replay finishes or is skipped
     * @param {{freshKill?:boolean, finalKill?:boolean}} [opts] killcam r2: freshKill marks a
     *   battle-deciding death that happened THIS tick — the replay opens
     *   with the live WRECK hold (the real destruction plays on screen
     *   before the cinematic). Mid-battle deaths get their live beat from
     *   main.ts instead and never set it. finalKill (battle endings,
     *   2026-09-25) asks for the battle-deciding kill whoever fired it when
     *   the player's own chain is not the story (killcamSelection.ts); ownDeath
     *   false means the player's own death already replayed mid-battle.
     * @returns {boolean} true if a replay started (caller defers the overlay)
     */
    /**
     * (death-flow-275) The quick cam: a death inside a respawn wait replays its shot from the killer's firing pose, the
     * flight and the hit, under the shot card, and leaves within `budgetS` (wall clock) whatever it shows, so the revive
     * never waits on it. A death with nothing to fly (a burn-out, no captured shell) plays none: the caller shows the
     * card alone (showDeathCard). True when a replay started.
     */
    playQuick(timeS: number, budgetS: number, onDone: () => void): boolean {
      const selection = selectDeathReplay(timeS);
      if (!selection || !selection.snap.targetEnt?.visual) return false;
      const snap = selection.snap;
      const flies = snap.replayKind === 'collision' || (!selection.xrayOnly && (snap.trajPts?.length ?? 0) >= 6);
      if (!flies || budgetS < 1.5) return false;
      try {
        begin(snap, selection.kind, onDone, false, false, budgetS);
        return true;
      } catch (error) {
        console.error('[killcam] the quick replay failed to start; the card alone shows', error);
        return false;
      }
    },

    /**
     * (death-flow-275) The card alone: a death whose respawn comes too soon for a replay (under 5 s), or one with nothing
     * to fly, shows who and what killed the player over the live view of the wreck, the HUD veiled, until the revive
     * (the 'mode:respawn' listener's cancel) or the verdict takes the screen. No camera, no input taken.
     */
    showDeathCard(timeS: number): boolean {
      if (active) return false;
      const selection = selectDeathReplay(timeS);
      if (!selection) return false;
      const d = ensureDom();
      const event = selection.snap.ev;
      renderShotCard(d.card, shotCardModel({
        ev: event, view: 'death', replayKind: selection.snap.replayKind || 'projectile', cause: event.cause ?? null,
        killerCallsign: callsignOf(event.attackerId), victimCallsign: null,
      }, SHOT_CARD_LOOKUPS), SHOT_CARD_ART);
      d.card.root.hidden = false;
      d.labelHost.textContent = '';
      d.leader.textContent = '';
      d.root.classList.remove('in', 'out', 'now', 'xr', 'grade');
      d.root.classList.add('on', 'card');
      document.body.classList.add('cot-kc-live');
      return true;
    },

    /** (death-flow-275) The card alone leaves (a verdict's flow takes the screen); a running replay is its owner's. */
    hideDeathCard(): void {
      if (!active) resetDomPresentation();
    },

    playForResult(
      result: ReplayResult,
      timeS: number,
      onDone: () => void,
      opts?: { freshKill?: boolean; finalKill?: boolean; ownDeath?: boolean },
    ): boolean {
      const player = getPlayer();
      const selection = selectResultReplay<ReplaySnapshot>({
        result,
        timeS,
        finalKill: !!(opts && opts.finalKill),
        allowOwnDeath: !opts || opts.ownDeath !== false,
        playerId: player ? player.id : null,
        pendingDeath,
        pendingVictory,
        lastHitOnPlayer,
        lastLethal,
        lastDestroyed,
        lastHitOn: (id) => lastHitByTarget.get(id) ?? null,
        timeOf: (candidate) => candidate.timeS,
      });
      const snap = selection ? selection.snap : null;
      const kind: PlaybackKind = selection ? selection.kind : 'death';
      const xrayOnly = !!selection && selection.xrayOnly;
      if (snap && snap.targetEnt && snap.targetEnt.visual) {
        try {
          begin(snap, kind, onDone, xrayOnly, !!(opts && opts.freshKill));
          return true;
        } catch (error) {
          // (round 3 A9) a replay that failed to build has already left the screen (begin's teardown); the battle
          // flow takes the no-replay path below, never the throw
          console.error('[killcam] the replay failed to start; the no-replay path runs', error);
        }
      }
      // NO-REPLAY DEATH (killcam_endscreen r1): the player died without a
      // captured lethal chain (no hit ever recorded — pure ram/edge cases).
      // The caller falls back to its death cam immediately; the spectate
      // handover still applies when the battle continues. Deferred a tick
      // so the caller's fallback (rig.startDeathCam) runs first — the
      // controller's rig.startSpectate then supersedes it exactly like the
      // replay exit path. maybeStart() self-gates on result/phase/allies.
      if (result === 'defeat') {
        cancelSpectateHandoff();
        spectateHandoffTimer = setTimeout(() => { spectateHandoffTimer = null; spectate.maybeStart(); }, 80);
      }
      return false;
    },

    /**
     * Deterministic replay staging for visual regression captures. The live
     * playback functions still own every pose, effect and camera decision;
     * this merely advances them to a stable named beat.
     * @param {object} snap snapshot shaped like makeSnapshot's output
     * @param {'xray'|'firing'|'collision'} [phase]
     */
    stageReplayShot(snap: ReplaySnapshot, phase: 'xray' | 'firing' | 'collision' = 'xray') {
      // A staged payload names its vehicles under its own id schema (missing = 1, SSOT 2.19).
      snap = replayInCurrentTankIds(snap);
      api.cancel();
      begin(snap, 'death', null, phase === 'xray');
      if (phase === 'firing') {
        beginFiring(true);
        updateFiring(FIRING_CAPTURE_S * 0.12);
      } else if (phase === 'collision') {
        beginCollision();
        updateCollision(COLLISION_HOLD_S * (COLLISION_CONTACT_U + 0.08));
      }
      staged = true; // update() never auto-finishes a staged frame
      // Deterministic capture: hard-disable the entry transition timelines
      // (.now kills every transition/animation and pins final states) — the
      // shot harness grabs the frame ~1.2 s after set(), and a bar mid-slide
      // or a half-faded title would smear across captures.
      if (dom) {
        dom.root.classList.add('now');
        dom.flash.classList.remove('go');
      }
      // Deterministic capture: strip the label reveal animation — the shot
      // harness grabs the frame ~1.2 s after set(), and heavy first-frame
      // work (shader compiles) can delay CSS timelines past the capture.
      if (pb) {
        for (const it of pb.labels) {
          for (const n of [it.label, it.dot, it.line]) {
            if (!n) continue;
            n.classList.remove('cot-kc-anim');
            n.style.animationDelay = '';
          }
        }
      }
      // The staged capture reveals the killer card after beginXray's first
      // projection. Re-project once with that card visible so screenshots
      // exercise the same reserved-space layout as a live replay frame.
      projectLabels();
      return api.replayInfo;
    },

    /** Backward-compatible x-ray screenshot entry point. */
    stageXrayShot(snap: ReplaySnapshot) {
      return api.stageReplayShot(snap, 'xray');
    },

    /** @returns {boolean} a replay (or staged frame) is on screen */
    isActive() { return active; },

    /**
     * Hard cleanup — used by __SHOTS.set and battle restarts. Immediate: no
     * exit choreography, and any in-flight exit fade/timers are revoked so a
     * mid-transition cancel can never strand the black frame, the veil or
     * the letterbox (clearExit + the class strip in teardown).
     */
    cancel() {
      clearExit();
      cancelSpectateHandoff();
      if (active) finish(false);
      else resetDomPresentation();
    },

    /** SPECTATE introspection/driving for probes (active, targetId, cycle). */
    get spectate() { return spectate; },

    /**
     * Advance the replay one render frame (drives camera + labels).
     * @param {number} dt render delta seconds
     */
    update(dt: number) {
      if (!active || !pb || staged) return;
      // (killcam-first-frame-276) the replay's first presented frame is its first shot exactly as begin() posed it: the
      // frame that started it advances nothing (its dt was the live frame's)
      if (pb.unpresented) { pb.unpresented = false; dt = 0; }
      // the quick cam's wall-clock cap (death-flow-275): out before the revive, wherever the replay stands
      if (pb.quick && pb.phase !== 'exit' && performance.now() >= pb.quickEndWallMs) {
        beginExit();
        return;
      }
      if (pb.phase === 'wreck') updateWreck(dt);
      else if (pb.phase === 'approach') updateApproach(dt);
      else if (pb.phase === 'firing') updateFiring(dt);
      else if (pb.phase === 'strike') updateStrikeShot(dt);
      else if (pb.phase === 'flight') updateFlight(dt);
      else if (pb.phase === 'contact') updateContact(dt);
      else if (pb.phase === 'collision') updateCollision(dt);
      else if (pb.phase === 'impact') updateImpact(dt);
      else if (pb.phase === 'xray') updateXray(dt);
      else if (pb.phase === 'exit'
          && performance.now() - (pb.exitWallMs || 0) > EXIT_HOLD_MS + 120) {
        // Wall-clock timers are the primary exit driver, but embedded/background
        // Chromium can discard a timer while rAF continues. The visual update
        // is a second independent clock so a replay can never strand its opaque
        // fade over a still-running battle.
        completeExit();
      }
      // 'exit': the closing letterbox + fade own the screen — camera holds
      // its last x-ray pose; wall-clock timers drive the handover (beginExit)
      if (active && pb) { holdShotHulls(); stageStrikeAircraft(dt); }
    },

    /** Debug/testing introspection. */
    get phase() { return pb ? pb.phase : null; },
    get replayInfo() {
      if (!pb) return null;
      const attacker = pb.snap.attackerEnt;
      const root = attacker && attacker.visual ? attacker.visual.root : null;
      return {
        phase: pb.phase,
        replayKind: pb.replayKind,
        attackerId: attacker ? attacker.id : null,
        attackerPose: pb.snap.attackerPose ? pb.snap.attackerPose.pos.slice() : null,
        attackerRenderedPos: root ? root.position.toArray() : null,
        barrelDot: pb.barrelDot,
        muzzle: pb.replayMuzzle ? pb.replayMuzzle.toArray() : null,
        pathStart: pb.pts && pb.pts.length ? pb.pts[0].toArray() : null,
        // the replay's path: a captured trace has the muzzle, a point a fixed step and the impact; an uncaptured one two
        pathPoints: pb.pts ? pb.pts.length : 0,
        projectile: pb.core ? pb.core.position.toArray() : null,
        impact: pb.pts && pb.pts.length ? pb.pts[pb.pts.length - 1].toArray() : null,
        flightElapsedS: pb.t,
        flightDurationS: pb.dur,
        flightDistM: pb.flightDist,
        flightTotalM: pb.total,
        contactElapsedS: pb.contactT,
        shotFired: !!(pb.shot && pb.shot.fired),
        collisionContact: !!(pb.collision && pb.collision.hit),
        targetPrePose: pb.snap.prePose ? pb.snap.prePose.pos.slice() : pb.snap.pose.pos.slice(),
        targetImpactPose: (pb.snap.impactPose || pb.snap.pose).pos.slice(),
      };
    },

    /**
     * Fx-clock scale for THIS frame (killcam r2): main.ts multiplies the
     * shared fx dt by it, dilating the whole destruction — particles, blast
     * light, timers AND the visual's pop/burn timelines (they age on the
     * same clock) — to ~0.55x through the impact beat's turret launch.
     * 1 in every other phase and outside replays.
     */
    get fxTimeScale() {
      return active && pb && !staged && pb.phase === 'impact'
        ? impactRate(pb.it) : 1;
    },

    /**
     * Wall-clock timestamp (performance.now()) of the last begin() — lets
     * probes measure dead air between game.result being set and the replay
     * owning the screen (r6: headless fastForward starved RAF and faked a
     * 4.9 s onset; live runs must start the same frame).
     */
    get lastBeginWallMs() { return lastBeginWallMs; },
  };

  // -------------------------------------------------------------------------
  // Playback
  // -------------------------------------------------------------------------

  /** Esc leaves the replay in one press (the finale too); Space and Enter step a beat on (onSkipKey); other keys are the
   *  battle's again. */
  function onReplayKey(event: KeyboardEvent) {
    if (!active || !pb || staged || isTypingTarget(event)) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      pb.finalePending = false;
      beginExit();
    } else if (event.code === 'Space' || event.code === 'Enter' || event.code === 'NumpadEnter') {
      event.preventDefault();
      onSkipKey();
    }
  }

  /** A press on the skip control leaves; a press, click or tap anywhere else steps a beat on (a pointer event, so a tap on
   *  the touch pads, whose pointerdown prevents the mouse events, skips too). */
  function onReplayPointer(event: PointerEvent) {
    if (!active || !pb || staged || event.button > 0) return;
    if (event.target instanceof Element && event.target.closest('.cot-kc-skip')) {
      pb.finalePending = false;
      beginExit();
    } else onSkipKey();
  }

  function onSkipKey() {
    if (!active || !pb || staged) return;
    // the quick cam has one beat: any skip leaves it (back to the wreck, the dial counting)
    if (pb.quick) {
      if (pb.phase !== 'exit') beginExit();
      return;
    }
    // click-to-skip stays at every stage: wreck/approach/flight jump to the
    // x-ray payoff (beginXray restages + re-hides fx from any live beat),
    // x-ray starts the exit. A second skip DURING the exit is ignored — the
    // 0.4 s close is already the fastest path out, and re-entering beginExit
    // would double-arm the handover timers.
    // killcam r3: the impact beat now sits on BOTH sides of the x-ray. The
    // r2 beat (player kills) still skips forward into the analysis; the
    // own-death FINALE is the last thing before the results, so it skips
    // straight out. Skipping the x-ray itself cancels a pending finale —
    // "get me out" must never route through another 3 s of cinematic — and
    // teardown() re-applies the settled wreck, so the victim still ends up
    // destroyed however early the skip lands.
    if (pb.phase === 'wreck' || pb.phase === 'approach' || pb.phase === 'firing'
        || pb.phase === 'flight' || pb.phase === 'contact' || pb.phase === 'collision') {
      beginXray();
    } else if (pb.phase === 'impact') {
      if (pb.isFinale) beginExit();
      else beginXray();
    } else if (pb.phase === 'xray') {
      pb.finalePending = false;
      beginExit();
    }
  }

  function replayTrajectoryPoints(raw: readonly number[]): THREE.Vector3[] {
    const points: THREE.Vector3[] = [];
    for (let index = 0; index < raw.length; index += 3) {
      const point = new THREE.Vector3(raw[index], raw[index + 1], raw[index + 2]);
      const previous = points[points.length - 1];
      if (!previous || point.distanceToSquared(previous) > 1e-6) points.push(point);
    }
    return points;
  }

  function alignTrajectoryToReplayMuzzle(points: THREE.Vector3[]): void {
    if (!pb.replayMuzzle) return;
    const correction = pb.replayMuzzle.clone().sub(points[0]);
    const cumulative = new Float32Array(points.length);
    let total = 0;
    for (let index = 1; index < points.length; index++) {
      total += points[index].distanceTo(points[index - 1]);
      cumulative[index] = total;
    }
    if (total <= 1e-5) {
      points[0].copy(pb.replayMuzzle);
      return;
    }
    for (let index = 0; index < points.length - 1; index++) {
      points[index].addScaledVector(correction, 1 - cumulative[index] / total);
    }
  }

  function configureFlightTimeline(points: THREE.Vector3[]): void {
    pb.pts = points;
    pb.cum = new Float32Array(points.length);
    let total = 0;
    for (let index = 1; index < points.length; index++) {
      total += points[index].distanceTo(points[index - 1]);
      pb.cum[index] = total;
    }
    pb.total = total;
    pb.dur = pb.quick
      ? THREE.MathUtils.clamp(0.9 + total * 0.003, QUICK_FLIGHT_MIN_S, QUICK_FLIGHT_MAX_S)
      : THREE.MathUtils.clamp(1.2 + total * 0.005, FLIGHT_MIN_S, FLIGHT_MAX_S);
    pb.flightTimeline = createReplayFlightTimeline(total, pb.dur, {
      slowRate: SLOWMO_RATE,
      slowStartM: SLOWMO_START_M,
      slowFullM: SLOWMO_FULL_M,
    });
    pb.flightLift = solveFlightOcclusion();
  }

  function createFlightTrail(points: readonly THREE.Vector3[]): void {
    const positions = new Float32Array(points.length * 3);
    for (let index = 0; index < points.length; index++) {
      const point = points[index];
      positions[index * 3] = point.x;
      positions[index * 3 + 1] = point.y;
      positions[index * 3 + 2] = point.z;
    }
    pb.trailGeo = new THREE.BufferGeometry();
    pb.trailGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pb.trailGeo.setAttribute('color', new THREE.BufferAttribute(
      new Float32Array(points.length * 3).fill(1),
      3,
    ));
    pb.trailGeo.setDrawRange(0, 1);
    pb.disposables.push(pb.trailGeo);
    pb.group.add(new THREE.Line(pb.trailGeo, S.trail));
  }

  function createFlightProjectile(): void {
    const rodGeometry = new THREE.CylinderGeometry(0.032, 0.02, 1.05, 8, 1, true);
    const tipGeometry = new THREE.ConeGeometry(0.032, 0.3, 8);
    const streakGeometry = new THREE.CylinderGeometry(0.02, 0.007, 5.0, 6, 1, true);
    pb.disposables.push(rodGeometry, tipGeometry, streakGeometry);
    pb.core = new THREE.Group();
    const rod = new THREE.Mesh(rodGeometry, S.core);
    const tip = new THREE.Mesh(tipGeometry, S.core);
    tip.position.y = 0.675;
    pb.core.add(rod, tip);
    pb.streak = new THREE.Mesh(streakGeometry, S.streak);
    pb.group.add(pb.core, pb.streak);
  }

  function createFlightTailGeometry(): THREE.ConeGeometry {
    const geometry = new THREE.ConeGeometry(0.19, 10, 10, 1, true);
    const positions = geometry.getAttribute('position');
    const colors = new Float32Array(positions.count * 3);
    for (let index = 0; index < positions.count; index++) {
      const value = Math.pow(
        THREE.MathUtils.clamp(0.5 - positions.getY(index) / 10, 0, 1),
        1.4,
      );
      colors[index * 3] = colors[index * 3 + 1] = colors[index * 3 + 2] = value;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
  }

  function createFlightDressing(firstPoint: THREE.Vector3): void {
    pb.halo = new THREE.Sprite(S.halo);
    pb.halo.scale.set(1.7, 1.7, 1);
    S.halo.opacity = 0.95;
    S.tail.opacity = 0.17;
    const tailGeometry = createFlightTailGeometry();
    pb.disposables.push(tailGeometry);
    pb.tail = new THREE.Mesh(tailGeometry, S.tail);
    pb.group.add(pb.halo, pb.tail);

    pb.shellLight = kcLights[1];
    pb.shellLight.color.setHex(0xffc48a);
    pb.shellLight.intensity = 48;
    pb.shellLight.distance = 30;
    pb.muzzleLight = kcLights[2];
    pb.muzzleLight.color.setHex(0xe8f0fa);
    pb.muzzleLight.intensity = 70;
    pb.muzzleLight.distance = 55;
    pb.muzzleLight.position.set(firstPoint.x, firstPoint.y + 2.5, firstPoint.z);
    pb.flightDist = 0;
  }

  function prepareProjectileFlight(raw: readonly number[]): boolean {
    const points = replayTrajectoryPoints(raw);
    if (points.length < 2) return false;
    alignTrajectoryToReplayMuzzle(points);
    configureFlightTimeline(points);
    createFlightTrail(points);
    createFlightProjectile();
    createFlightDressing(points[0]);
    return true;
  }

  function createPlaybackBundle(
    snap: ReplaySnapshot,
    kind: PlaybackKind,
    onDone: (() => void) | null,
  ): PlaybackBundle {
    const bundle: PlaybackBundle = {
      snap, kind, onDone,
      replayKind: snap.replayKind || 'projectile',
      phase: 'flight', t: 0, xt: 0,
      group: new THREE.Group(),
      disposables: [],
      ghostBackup: null,
      ghostSeen: null,
      ghostVis: null,
      ghostSkin: null,
      labels: [],
      obstacles: null!,
      pts: null!, cum: null!, total: 0, dur: 0, segIdx: 0,
      flightLift: null,
      flightDist: 0, flightTimeline: null!,
      contactT: 0, contactDir: null!,
      app: null,
      shot: null,
      shotFxT: 0, shotFxLive: false,
      collision: null,
      isDeathView: false,
      core: null!, streak: null!, trailGeo: null!,
      halo: null!, tail: null!, shellLight: null!, muzzleLight: null!,
      xcam: null!,
      fxGroup: null, fxHidden: null,
      vegGroup: null, vegWasVisible: true,
      dimmedLights: null,
      rewreck: null,
      restageModuleStates: snap.preModuleStates || null,
      restageEraSpent: snap.preEraSpent || [],
      snapPoseState: null!,
      attackerPoseState: null,
      attackerRestore: null,
      replayMuzzle: null, barrelDot: null,
      wreck: null,
      it: 0, itWall: 0,
      impactVis: null!,
      impactTrack: null,
      xrayAng0: 0,
      xrayHoldS: XRAY_HOLD_S,
      cameraBlend: null,
      finalePending: false,
      isFinale: false,
      quick: false,
      quickEndWallMs: 0,
      unpresented: true,
      strikeRun: null,
      strikeFlightStartS: 0,
      strikeAfterHitS: 0,
      impactAng0: 0,
    };
    bundle.group.name = 'killcam';
    scene.add(bundle.group);
    bundle.fxGroup = scene.getObjectByName('fx') || null;
    return bundle;
  }

  function replayPerspective(
    snap: ReplaySnapshot,
    kind: PlaybackKind,
  ): { playerKill: boolean; playerIsVictim: boolean } {
    const event = snap.ev;
    const player = getPlayer();
    const playerIsVictim = !!(player
      && ((event.targetId != null && event.targetId === player.id)
        || snap.targetEnt === player));
    const playerKill = kind === 'victory'
      || (!playerIsVictim && !!(player
        && event.attackerId != null && event.attackerId === player.id));
    return { playerKill, playerIsVictim };
  }

  function targetWreckReceipt(
    snap: ReplaySnapshot,
  ): PlaybackBundle['rewreck'] {
    const visual = snap.targetEnt?.visual;
    // (2026-11-02 audit F10) its look and its authority's held turret pose (killcamWreckReceipt.ts)
    const wreck = visual ? recordKillcamWreck(visual, !!snap.ev.ammoRacked) : null;
    if (!wreck) return null;
    const brokenTracks = ['trackL', 'trackR'].filter((module) =>
      (snap.moduleStates && snap.moduleStates[module] === 'red')
      || (snap.ev.modulesHit || []).some((hit) =>
        hit.module === module && hit.newState === 'red'));
    return { ...wreck, brokenTracks, eraSpent: snap.eraSpent || [] };
  }

  function configureReplayActors(
    snap: ReplaySnapshot,
    kind: PlaybackKind,
    xrayOnly: boolean,
  ): boolean {
    const perspective = replayPerspective(snap, kind);
    pb.isDeathView = perspective.playerIsVictim;
    pb.snapPoseState = replayStateFromPose(snap.prePose || snap.pose);
    restageAttacker();
    pb.rewreck = targetWreckReceipt(snap);
    pb.finalePending = !!(pb.replayKind === 'projectile'
      && pb.isDeathView && !xrayOnly && pb.rewreck && snap.ev.destroyed);
    return perspective.playerKill;
  }

  function prepareReplayVictim(freshKill: boolean): boolean {
    const wreckHold = !!(freshKill && pb.isDeathView && pb.rewreck);
    if (!wreckHold) {
      hideFx();
      restageIntact();
    }
    return wreckHold;
  }

  function populateReplayDom(d: KillcamDom, playerKill: boolean): void {
    const event = pb.snap.ev;
    // battle endings: a final blow between two other tanks reads as a neutral "A destroyed B" line; the
    // player's own kill and the player's own death keep their existing titles
    const finalBlow = pb.kind === 'final' && !playerKill && !pb.isDeathView;
    // (ac130-fx-228) an AC-130's or a drone's shot names its platform, not the pilot's garage tank
    const attackerName = attackerLabel(event);
    d.root.classList.toggle('ammo-racked', !!event.ammoRacked);
    d.titleT.textContent = event.ammoRacked ? t('killcam.ammoRackDetonation') : playerKill || finalBlow ? t('killcam.finalBlow') : t('killcam.killCam');
    // (in the death view the shot card names who and with what, the registry's place: the title's line leaves it, B15)
    d.titleS.textContent = pb.isDeathView ? '' : finalBlow
      ? t(pb.replayKind === 'collision' ? 'killcam.finalRamLine' : 'killcam.finalBlowLine', {
        attacker: attackerName || t('killcam.enemy'), target: event.targetName || t('killcam.enemy'),
      })
      : pb.replayKind === 'collision'
        ? (playerKill
          ? t('killcam.rammedTarget', { name: event.targetName || t('killcam.enemy') })
          : t('killcam.rammedBy', { name: attackerName || t('killcam.enemy') }))
        : (playerKill
          ? t('killcam.destroyedTarget', { name: event.targetName || t('killcam.enemy') })
          : t('killcam.destroyedByLine', { name: attackerName || t('killcam.enemyFire') }));
    // the shot card (death-flow-275): one card for every replay, written in the current locale each time
    renderShotCard(d.card, shotCardModel({
      ev: event,
      view: (pb.isDeathView ? 'death' : playerKill ? 'kill' : 'final') as ShotCardView,
      replayKind: pb.replayKind,
      cause: event.cause ?? null,
      killerCallsign: callsignOf(event.attackerId),
      victimCallsign: callsignOf(event.targetId),
    }, SHOT_CARD_LOOKUPS), SHOT_CARD_ART);
    d.card.root.hidden = false;
    d.skipText.textContent = t('killcam.key.skip');
    d.nextText.textContent = t('killcam.key.next');
    d.next.hidden = !!pb.quick;
    d.labelHost.textContent = '';
    d.leader.textContent = '';
  }

  function openReplayOverlay(d: KillcamDom): void {
    d.root.classList.remove('in', 'out', 'now', 'grade', 'card');
    d.root.classList.add('on');
    clearExit();
    void d.root.offsetWidth;
    d.root.classList.add('in');
    if (pb.isDeathView) {
      d.root.classList.add('grade');
      d.flash.classList.remove('go');
      void d.flash.offsetWidth;
      d.flash.classList.add('go');
    }
    document.body.classList.add('cot-kc-live');
    window.addEventListener('keydown', onReplayKey, true);
    window.addEventListener('pointerdown', onReplayPointer, true);
  }

  function configureReplayFillLight(): void {
    const snap = pb.snap;
    const radius = Math.max(9, snap.boundingRadiusM * 3.4);
    const fill = kcLights[0];
    fill.color.setHex(0xdfeaf4);
    fill.intensity = 55;
    fill.distance = radius * 4.5;
    fill.position.set(
      snap.pose.pos[0] + (pb.xcam.pos.x - snap.pose.pos[0]) * 0.4,
      snap.pose.pos[1] + snap.heightM * 2.6,
      snap.pose.pos[2] + (pb.xcam.pos.z - snap.pose.pos[2]) * 0.4,
    );
  }

  function startReplayPhase(xrayOnly: boolean, wreckHold: boolean): void {
    // the quick cam cuts straight to the killer's firing pose (a flash, no approach orbit) and never holds the wreck; an
    // airstrike's quick cam cuts to its own first shot (beginStrikeShot)
    if (pb.quick) {
      if (pb.replayKind === 'collision') { beginCollision(); return; }
      const trajectory = pb.snap.trajPts;
      if (trajectory && trajectory.length >= 6 && prepareProjectileFlight(trajectory)) {
        if (pb.snap.strike) beginStrikeShot(); else beginFiring(true);
        return;
      }
    }
    if (pb.replayKind === 'collision') {
      if (wreckHold && beginWreck('collision')) return;
      beginCollision();
      return;
    }
    const trajectory = pb.snap.trajPts;
    if (!xrayOnly && trajectory && trajectory.length >= 6
        && prepareProjectileFlight(trajectory)) {
      if (wreckHold && beginWreck('approach')) return;
      beginShotIntro();
      return;
    }
    if (wreckHold && beginWreck('xray')) return;
    beginXray();
  }

  function begin(
    snap: ReplaySnapshot,
    kind: PlaybackKind,
    onDone: (() => void) | null,
    xrayOnly: boolean,
    freshKill = false,
    quickBudgetS: number | null = null,
  ): void {
    const d = ensureDom();
    sharedMats();
    showLightPool(true);
    active = true;
    killcamStage.live = true; // the world hides its markers until teardown (killcamStage.ts)
    staged = false;
    lastBeginWallMs = performance.now();
    // (round 3 A9) begin() is the one setter of `active` and teardown() its one clearer: a replay that throws while it
    // is built (a disposed visual, a camera rig gone) leaves the screen at once. teardown restores what was staged,
    // clears the flag, pairs the begin edge with its done and runs no onDone (playForResult takes its no-replay path).
    try {
      // (round 3 A9, review r1) the begin edge is part of the build: a listener that throws (an input owner's
      // subscriber, the kill-cam mix) leaves the screen as any failed build does, never with `active` stuck true
      if (busRef) busRef.emit('killcam:begin', { kind });
      pb = createPlaybackBundle(snap, kind, onDone);
      if (quickBudgetS != null) {
        pb.quick = true;
        pb.quickEndWallMs = performance.now() + Math.max(0, quickBudgetS) * 1000;
      }
      const playerKill = configureReplayActors(snap, kind, xrayOnly);
      if (pb.quick) pb.finalePending = false; // the quick cam's impact is its last beat (no x-ray, no finale)
      const wreckHold = prepareReplayVictim(freshKill);
      populateReplayDom(d, playerKill);
      openReplayOverlay(d);
      pb.xcam = computeXrayCam(snap);
      configureReplayFillLight();
      announceAttacker(snap);
      startReplayPhase(xrayOnly, wreckHold);
    } catch (error) {
      try {
        teardown(false);
      } catch (teardownError) {
        console.error('[killcam] releasing a replay that failed to build also threw', teardownError);
      }
      throw error;
    }
  }

  /** (perf-245) the replay's far end: the attacker's muzzle (or hull), looking at the victim. */
  const _killDest = new THREE.Vector3(), _killLook = new THREE.Vector3();
  function announceAttacker(snap: ReplaySnapshot): void {
    if (!deps.prepareDestination) return;
    const from = snap.muzzle ?? (snap.attackerEnt?.state?.pos ? [snap.attackerEnt.state.pos.x, snap.attackerEnt.state.pos.y, snap.attackerEnt.state.pos.z] : null);
    const to = snap.targetEnt?.state?.pos;
    if (!from || !to) return;
    _killDest.set(from[0], from[1] + 3, from[2]);
    _killLook.set(to.x, to.y, to.z);
    deps.prepareDestination(_killDest, _killLook, 2);
  }

  /**
   * Hide every visible non-light child of the fx group (killcam r2 refactor
   * of the begin()-time suppression): pooled PointLights stay in the
   * renderer's light count (LIGHT-COUNT note), pb.fxHidden accumulates
   * whatever THIS call hid so showFx()/teardown can restore exactly it.
   */
  function hideFx() {
    const fxs = (() => { try { return getFx(); } catch (_) { return null; } })();
    // (2026-11-02 audit F10) the fx runtime owns its group's visibility under the suppression (effects.ts
    // holdReplayHidden: its subsystems' per-frame writes re-showed what this hid); the list below is the fallback for
    // an fx group with no runtime to ask
    if (fxs && fxs.setReplaySuppressed) { fxs.setReplaySuppressed(true); return; }
    if (!pb || !pb.fxGroup) return;
    if (!pb.fxHidden) pb.fxHidden = [];
    for (const child of pb.fxGroup.children) {
      if ((child as THREE.Light).isLight || !child.visible) continue;
      child.visible = false;
      pb.fxHidden.push(child);
    }
  }

  /** Restore the fx children hideFx() suppressed (impact beat / teardown). */
  function showFx() {
    const fxs = (() => { try { return getFx(); } catch (_) { return null; } })();
    if (fxs && fxs.setReplaySuppressed) fxs.setReplaySuppressed(false);
    if (!pb || !pb.fxHidden) return;
    for (const c of pb.fxHidden) c.visible = true;
    pb.fxHidden = null;
  }

  /** Temporarily clear foliage from cinematic evidence frames. Vehicles keep
   * their exact recorded poses; only the shared vegetation presentation layer
   * is suppressed, and teardown restores its prior visibility verbatim. */
  function hideReplayVegetation() {
    if (!pb || pb.vegGroup) return;
    pb.vegGroup = scene.getObjectByName('vegetation') || null;
    if (!pb.vegGroup) return;
    pb.vegWasVisible = pb.vegGroup.visible;
    pb.vegGroup.visible = false;
  }

  function restoreReplayVegetation() {
    if (!pb || !pb.vegGroup) return;
    pb.vegGroup.visible = pb.vegWasVisible;
    pb.vegGroup = null;
  }

  /**
   * Put the shooter back at the firing snapshot and solve the rendered bore
   * against the captured launch direction. The second, visual-space solve is
   * important for swapped tanks: their barrel rig may carry a small
   * authored correction that logical turretYaw/gunPitch alone cannot see.
   */
  function rememberAttackerPresentation(
    visual: KillcamVisual,
    wasDestroyed: boolean,
  ): void {
    if (pb.attackerRestore) return;
    pb.attackerRestore = {
      wasDestroyed,
      wasVisible: visual.root?.visible ?? true,
      // (2026-11-02 audit F10) read before the restage lifts it: a traded kill's cook-off and its authority's turret
      wreck: wasDestroyed ? recordKillcamWreck(visual) : null,
    };
  }

  function attackerShotDirection(snap: ReplaySnapshot): THREE.Vector3 | null {
    return snap.shotDir
      ? new THREE.Vector3().fromArray(snap.shotDir).normalize()
      : null;
  }

  function attackerReplayState(
    snap: ReplaySnapshot,
    entity: KillcamEntity,
    shotDirection: THREE.Vector3 | null,
  ): ReturnType<typeof replayStateFromPose> {
    const pose: ReplayPose = {
      ...snap.attackerPose!,
      pos: cloneVec3Tuple(snap.attackerPose!.pos),
    };
    if (shotDirection) alignReplayPoseToShot(pose, snap.shotDir!, entity.spec);
    return replayStateFromPose(pose);
  }

  function applyAttackerYawCorrection(
    state: ReturnType<typeof replayStateFromPose>,
    entity: KillcamEntity,
    yawError: number,
  ): void {
    let turretYaw = state.turretYaw + yawError;
    const authoredArc = entity.spec.gunArcDeg;
    const arc = typeof authoredArc === 'number' && Number.isFinite(authoredArc)
      ? Math.abs(authoredArc) * Math.PI / 180
      : Infinity;
    if (Math.abs(turretYaw) > arc) {
      const clamped = Math.max(-arc, Math.min(arc, turretYaw));
      state.yaw = wrapPi(state.yaw + turretYaw - clamped);
      turretYaw = clamped;
    }
    state.turretYaw = turretYaw;
  }

  function applyAttackerPitchCorrection(
    state: ReturnType<typeof replayStateFromPose>,
    entity: KillcamEntity,
    desiredPitch: number,
    actualPitch: number,
  ): void {
    const minimumPitch = entity.spec.gunPitchByYawDeg
      ? minimumMechanicalGunPitch(entity.spec, state.turretYaw)
      : -Math.abs(entity.spec.gunDepressionDeg || 90) * Math.PI / 180;
    const elevation = Math.abs(entity.spec.gunElevationDeg || 90) * Math.PI / 180;
    state.gunPitch = Math.max(
      minimumPitch,
      Math.min(elevation, state.gunPitch + desiredPitch - actualPitch),
    );
  }

  function refineAttackerBore(
    state: ReturnType<typeof replayStateFromPose>,
    entity: KillcamEntity,
    visual: KillcamVisual,
    shotDirection: THREE.Vector3 | null,
    actualDirection: THREE.Vector3,
  ): void {
    const iterations = shotDirection ? 3 : 1;
    for (let index = 0; index < iterations; index++) {
      visual.syncFromState(state, 0);
      visual.root?.updateMatrixWorld(true);
      if (!shotDirection || !visual.gunDirWorld) continue;
      visual.gunDirWorld(actualDirection);
      actualDirection.normalize();
      const yawError = wrapPi(
        Math.atan2(shotDirection.x, shotDirection.z)
        - Math.atan2(actualDirection.x, actualDirection.z),
      );
      const desiredPitch = Math.atan2(
        shotDirection.y,
        Math.hypot(shotDirection.x, shotDirection.z),
      );
      const actualPitch = Math.atan2(
        actualDirection.y,
        Math.hypot(actualDirection.x, actualDirection.z),
      );
      applyAttackerYawCorrection(state, entity, yawError);
      applyAttackerPitchCorrection(state, entity, desiredPitch, actualPitch);
    }
  }

  function captureAttackerBoreReceipt(
    visual: KillcamVisual,
    shotDirection: THREE.Vector3 | null,
    actualDirection: THREE.Vector3,
  ): void {
    const gun = pb.snap.attackerEnt?.spec.gun;
    const round = gun?.shells?.find(shell => shell.name === pb.snap.ev.shellName);
    const launcher = usesLauncherMuzzles(gun, round);
    const index = pb.snap.muzzleIndex >= 0 ? pb.snap.muzzleIndex : undefined;
    if (visual.gunMuzzleWorld) {
      pb.replayMuzzle = visual.gunMuzzleWorld(new THREE.Vector3(), index, launcher).clone();
    }
    if (shotDirection && visual.gunDirWorld) {
      visual.gunDirWorld(actualDirection, index, launcher);
      actualDirection.normalize();
      pb.barrelDot = actualDirection.dot(shotDirection);
    }
  }

  function restageAttacker() {
    if (!pb || !pb.snap) return;
    const snap = pb.snap;
    const ent = snap.attackerEnt;
    const vis = ent && ent !== snap.targetEnt ? ent.visual : null;
    if (!ent || !vis || !snap.attackerPose) return;

    const wasDestroyed = !!(vis.isDestroyed && vis.isDestroyed());
    rememberAttackerPresentation(vis, wasDestroyed);
    if (wasDestroyed && !snap.attackerPreDestroyed && vis.resetDestroyed) vis.resetDestroyed();
    if (vis.setVisible) vis.setVisible(true);

    const shot = attackerShotDirection(snap);
    const round = ent.spec.gun.shells?.find(shell => shell.name === snap.ev.shellName);
    // A fixed pod need not share the cannon's elevation or azimuth. Preserve
    // its recorded firing pose instead of rotating the cannon toward it.
    const cannonShot = usesLauncherMuzzles(ent.spec.gun, round) ? null : shot;
    const actual = new THREE.Vector3();
    const state = attackerReplayState(snap, ent, cannonShot);
    // Two iterations converge imported-rig offsets while keeping the hull at
    // the exact recorded world position. Casemates spill out-of-arc yaw into
    // the hull, just as alignReplayPoseToShot does for the initial solve.
    refineAttackerBore(state, ent, vis, cannonShot, actual);
    vis.syncFromState(state, 0);
    applyReplaySurfaceState(vis, snap.attackerPreModuleStates, snap.attackerPreEraSpent);
    vis.root?.updateMatrixWorld(true);
    pb.attackerPoseState = state;
    captureAttackerBoreReceipt(vis, shot, actual);
  }

  /** Keep the restored shooter on its recorded firing transform while the
   * establishing camera travels toward it. The battle visual sync can still
   * paint between replay ticks, so a one-time restage is not sufficient: it
   * allowed the live actor pose to flash back in and then snap into place at
   * beginFiring(). This lock is allocation-free and remains active through
   * the firing hold, where `dt` also advances the authored recoil response. */
  function pinAttackerAtFiringPose(dt = 0): void {
    if (!pb || !pb.attackerPoseState) return;
    const ent = pb.snap.attackerEnt;
    if (!ent || ent === pb.snap.targetEnt || !ent.visual) return;
    const vis = ent.visual;
    if (vis.setVisible) vis.setVisible(true);
    vis.syncFromState(pb.attackerPoseState, Math.max(0, dt));
    if (vis.root) vis.root.updateMatrixWorld(true);
  }

  /**
   * (killcam-first-frame-276) Every frame of a projectile replay's shot, from its first frame through its hit, shows both
   * hulls at their recorded poses: the killer on its firing pose, the victim where it stood before the hit. The replay
   * owns their presentation (battleFrameRuntime.ts gives it the frame that started it), so nothing live repaints them;
   * this holds the rule on every frame rather than only at the beats that restage (the approach, the firing, the hit),
   * so the hit has nothing to snap back. The live wreck hold ('wreck') shows the live wreck by design; a ram replays its
   * own two poses (updateCollision).
   */
  function holdShotHulls(): void {
    if (pb.replayKind !== 'projectile') return;
    const phase = pb.phase;
    if (phase !== 'approach' && phase !== 'firing' && phase !== 'strike' && phase !== 'flight' && phase !== 'contact') return;
    pinAttackerAtFiringPose(0);
    const victim = pb.snap.targetEnt?.visual;
    if (victim && pb.snapPoseState) {
      victim.syncFromState(pb.snapPoseState, 0);
      victim.root?.updateMatrixWorld(true);
    }
  }

  function applyReplaySurfaceState(
    vis: KillcamVisual,
    moduleStates: ModuleStates | null,
    eraSpent: readonly string[],
  ): void {
    if (!vis) return;
    if (vis.setTrackState) {
      vis.setTrackState('trackL', !!(moduleStates && moduleStates.trackL === 'red'));
      vis.setTrackState('trackR', !!(moduleStates && moduleStates.trackR === 'red'));
    }
    if (vis.resetEra) vis.resetEra();
    if (vis.stripEra) for (const plate of eraSpent || []) vis.stripEra(plate);
  }

  /**
   * RESTAGE INTACT (r2 "pre-wreck restage", extended in killcam r3): put the
   * victim back the way it stood the instant BEFORE the killing hit — turret
   * re-seated on its ring, gun level, paint unburnt, pop/ember timelines
   * cleared — and re-pose it from the SNAPSHOT state, with the damage the
   * tank already carried INTO the hit (broken tracks, spent ERA) re-applied
   * so neither the restage nor the ghost ever under-reports what the sim
   * resolved.
   *
   * killcam r3: IDEMPOTENT and SKIP-SAFE. The r2 version early-returned on a
   * not-currently-wrecked visual, so it silently did nothing exactly where
   * the owner's sequence needs a guarantee ("shows the tank as it was before
   * it blew up with the turret still attached"). Every own-death entry point
   * (begin, the WRECK hold handover, the approach, the x-ray, the finale) can
   * now call it and get the pre-hit victim out, whatever order they run in.
   * It also re-asserts visibility — dying while scoped hides the player's own
   * hull, and the replay must not open on an invisible tank.
   *
   * Re-posing also primes the visual FX clock before any re-wreck; every
   * caller now follows the same exact path, so the former unused `prime`
   * switch has been removed.
   */
  function restageIntact(): void {
    const vis = pb && pb.snap.targetEnt && pb.snap.targetEnt.visual;
    if (!vis) return;
    const wrecked = !!(vis.isDestroyed && vis.isDestroyed());
    if (wrecked && vis.resetDestroyed) vis.resetDestroyed();
    if (vis.setVisible) vis.setVisible(true);
    vis.syncFromState(pb.snapPoseState, 0);
    applyReplaySurfaceState(vis, pb.restageModuleStates || pb.snap.preModuleStates,
      pb.restageEraSpent || pb.snap.preEraSpent);
  }

  // ---------------------------------------------------------------------------
  // WRECK HOLD (killcam r2) — live-action opening on the player's own fresh
  // wreck: the REAL destruction (state.ts setDestroyed + the tank:destroyed
  // fx/audio that fired this same tick) plays at full rate while the camera
  // eases from the death view onto a slow orbit. The sim/visual sync loop is
  // frozen during replays, so the killcam advances the victim's pop/burn
  // timelines itself (syncFromState rides the shared fx clock).
  // ---------------------------------------------------------------------------
  function beginWreck(next: 'approach' | 'xray' | 'collision'): boolean {
    const ent = pb.snap.targetEnt;
    const vis = ent && ent.visual;
    if (!vis || !vis.isDestroyed || !vis.isDestroyed() || !ent.state) return false;
    camera.getWorldDirection(_d);
    pb.wreck = {
      t: 0,
      next,
      vis,
      ent,
      fromPos: camera.position.clone(),
      fromLook: camera.position.clone().addScaledVector(_d, 26),
      fromFov: camera.fov,
    };
    // the flight dressing waits for the replay proper (mirrors beginApproach)
    for (const o of [pb.core, pb.streak, pb.halo, pb.tail]) if (o) o.visible = false;
    if (pb.shellLight) pb.shellLight.intensity = 0;
    if (pb.muzzleLight) pb.muzzleLight.intensity = 0;
    pb.phase = 'wreck';
    updateWreck(0);
    return true;
  }

  function updateWreck(dt: number): void {
    const w = pb.wreck;
    if (!w) return;
    w.t += dt;
    // destruction timelines advance on the fx clock; pose from the entity's
    // LIVE dead state (visual continuity — the snapshot restage happens at
    // the handover, behind the camera move)
    if (w.ent.state) w.vis.syncFromState(w.ent.state, dt);
    // camera: ease from wherever the player died looking onto a slow wreck
    // orbit (death-cam grammar), azimuth-continuous with the entry pose
    const st = w.ent.state;
    const hM = Math.max(1.6, pb.snap.heightM || 2.4);
    _p.set(st.pos.x, st.pos.y + hM * 0.5, st.pos.z);
    const R = Math.max(11, (pb.snap.boundingRadiusM || 4) * 3.0);
    if (w.az === undefined) {
      w.az = Math.atan2(w.fromPos.x - _p.x, w.fromPos.z - _p.z);
    }
    const az = w.az + 0.16 * w.t;
    _a.set(
      _p.x + Math.sin(az) * R * 0.93,
      _p.y + R * 0.34,
      _p.z + Math.cos(az) * R * 0.93,
    );
    if (heightField) {
      const minY = heightField.getHeightAt(_a.x, _a.z) + 1.0;
      if (_a.y < minY) _a.y = minY;
    }
    // look slightly above the hull so the turret toss + fireball crown stay
    // framed through their apogee
    _b.set(_p.x, _p.y + hM * 0.45, _p.z);
    const k = THREE.MathUtils.smoothstep(w.t, 0, 0.9);
    _a.lerpVectors(w.fromPos, _a, k);
    _b.lerpVectors(w.fromLook, _b, k);
    if (heightField) {
      const minY = heightField.getHeightAt(_a.x, _a.z) + 0.9;
      if (_a.y < minY) _a.y = minY;
    }
    poseCamera(_a, _b, w.fromFov + (50 - w.fromFov) * k);
    if (w.t >= WRECK_HOLD_S) endWreck();
  }

  /** Hand the wreck hold over to the replay proper (approach/flight/x-ray). */
  function endWreck() {
    const next = pb.wreck ? pb.wreck.next : 'xray';
    pb.wreck = null;
    hideFx();       // deferred begin()-time suppression (see wreckHold)
    restageIntact();  // deferred pre-wreck restage — the replay shows the hit
    if (next === 'approach') {
      beginShotIntro();
      return;
    }
    if (next === 'collision') {
      beginCollision();
      return;
    }
    beginXray();
  }

  /** Frame the restored attacker and make the replayed shot visibly leave its
   * real rendered bore before the close tracer chase begins. */
  function findFiringCameraPosition(
    center: THREE.Vector3,
    heightM: number,
    radiusM: number,
    lookTarget: THREE.Vector3,
    clearance: WorldClearance | null,
    outPosition: THREE.Vector3,
  ): void {
    const candidate = new THREE.Vector3();
    for (const lift of FIRING_CAMERA_LIFTS) {
      for (const sideSign of FIRING_CAMERA_SIDES) {
        candidate.copy(center)
          .addScaledVector(_d, -radiusM * 1.4)
          .addScaledVector(_s, radiusM * 0.95 * sideSign);
        candidate.y += heightM * 0.9 + lift;
        if (heightField) {
          candidate.y = Math.max(
            candidate.y,
            heightField.getHeightAt(candidate.x, candidate.z) + 1,
          );
        }
        if (!clearance || clearance.clearAt(candidate, lookTarget)) {
          outPosition.copy(candidate);
          return;
        }
      }
    }
    outPosition.copy(candidate);
  }

  function firingCameraPose(outPos: THREE.Vector3, outLook: THREE.Vector3): void {
    const ent = pb.snap.attackerEnt;
    const st = pb.attackerPoseState;
    const h = Math.max(1.7, ent?.spec?.dims?.heightM || 2.5);
    const r = Math.max(4, ent?.spec?.armor?.boundingRadiusM || 4);
    _d.fromArray(pb.snap.shotDir || [Math.sin(st?.yaw || 0), 0, Math.cos(st?.yaw || 0)]);
    _d.y = 0;
    if (_d.lengthSq() < 1e-6) _d.set(0, 0, 1); else _d.normalize();
    _s.crossVectors(_d, UP).normalize();
    const c = st ? st.pos : _p.fromArray(pb.snap.attackerPose?.pos || [0, 0, 0]);
    // Keep the turret, bore and first meters of the shot in one readable
    // composition. The former look-ahead was 1.5 hull radii and cropped most
    // of the attacker off the left edge exactly when the muzzle flash fired.
    outLook.copy(c).addScaledVector(_d, r * 0.48);
    outLook.y += h * 0.62;
    // Try both rear quarters and lift only as much as the actual terrain,
    // props and concealment volumes require. This makes a concealed killer
    // readable without teleporting either recorded vehicle.
    findFiringCameraPosition(c, h, r, outLook, worldClearance(), outPos);
  }

  /**
   * Capture the currently painted camera before a replay phase changes its
   * target pose. The next phase advances this handoff itself, so a moving
   * target (projectile chase, collision orbit, x-ray drift) stays live while
   * position, look direction, and lens converge without a cut.
   */
  function beginCameraHandoff(duration = CAMERA_HANDOFF_S): void {
    if (!pb) return;
    camera.getWorldDirection(_d);
    pb.cameraBlend = {
      t: 0,
      dur: Math.max(0.001, duration),
      fromPos: camera.position.clone(),
      fromLook: camera.position.clone().addScaledVector(_d, 24),
      fromFov: camera.fov,
    };
  }

  /**
   * Every replay camera write keeps above the ground (engine-cs, 2026-10-15): a handoff lerp between two clear poses
   * can cross a hill and a steep slope can cut the near plane, so the written position never sits lower than
   * killcamCameraFloor (the highest ground within 1.2 m, plus 0.9 m). The callers' vectors are left untouched.
   */
  function poseCamera(pos: THREE.Vector3, look: THREE.Vector3, fov: number): void {
    if (heightField) {
      const floor = killcamCameraFloor(heightField, pos.x, pos.z);
      if (pos.y < floor) pos = _floorPos.set(pos.x, floor, pos.z);
    }
    rig.setExternalPose(pos, look, fov);
  }

  /** Apply a replay camera target through the active continuous handoff. */
  function setReplayCamera(
    pos: THREE.Vector3,
    look: THREE.Vector3,
    fov: number,
    dt = 0,
  ): void {
    const blend = pb && pb.cameraBlend;
    if (!blend) {
      poseCamera(pos, look, fov);
      return;
    }
    blend.t = Math.min(blend.dur, blend.t + Math.max(0, dt));
    const u = blend.t / blend.dur;
    const k = u * u * u * (u * (u * 6 - 15) + 10);
    _camPos.lerpVectors(blend.fromPos, pos, k);
    _camLook.lerpVectors(blend.fromLook, look, k);
    poseCamera(_camPos, _camLook, blend.fromFov + (fov - blend.fromFov) * k);
    if (u >= 1) pb.cameraBlend = null;
  }

  function replayFx(): FxRuntime | null {
    try {
      return getFx?.() ?? null;
    } catch (_) {
      return null;
    }
  }

  function prepareFiringPresentation(): void {
    hideReplayVegetation();
    for (const object of [pb.core, pb.streak, pb.halo, pb.tail]) {
      if (object) object.visible = false;
    }
    if (pb.shellLight) pb.shellLight.intensity = 0;
    showFx();
  }

  function triggerReplayShot(attacker: KillcamEntity, shotDirection: THREE.Vector3): void {
    const muzzle = pb.replayMuzzle;
    if (!muzzle) return;
    const visual = attacker.visual;
    const round = attacker.spec.gun.shells?.find(shell => shell.name === pb.snap.ev.shellName);
    if (visual.recoilKick) {
      visual.recoilKick(
        0,
        pb.snap.recoilScale || 1,
        pb.snap.muzzleIndex >= 0 ? pb.snap.muzzleIndex : undefined,
        usesLauncherMuzzles(attacker.spec.gun, round),
      );
    }
    const caliberMm = pb.snap.caliberMm || pb.snap.ev.caliberMm || 100;
    replayFx()?.muzzleFlash?.(muzzle, shotDirection, caliberMm, isUnguidedRocket(attacker.spec.gun, round));
    busRef?.emit('killcam:shot', {
      shooterId: attacker.id,
      isPlayer: !!attacker.isPlayer,
      muzzlePos: muzzle.toArray(),
      dir: shotDirection.toArray(),
      caliberMm,
      weaponSound: pb.snap.weaponSound || null,
      muzzleIndex: pb.snap.muzzleIndex ?? -1,
    });
  }

  function beginFiring(stagedHold = false): void {
    if (!pb || pb.replayKind !== 'projectile') return;
    if (!pb.snap.attackerEnt || !pb.snap.attackerPose || !pb.replayMuzzle) {
      beginShotFlight();
      return;
    }
    restageIntact();
    restageAttacker();
    const pos = new THREE.Vector3();
    const look = new THREE.Vector3();
    firingCameraPose(pos, look);
    // (death-flow-275) the quick cam cuts to the killer on its firing pose and holds QUICK_AIM_S before the shot leaves,
    // so the killer reads before the tracer takes the frame
    const aimFirst = pb.quick;
    pb.shot = { t: 0, fired: !aimFirst, pos, look, side: _s.clone() };
    pb.phase = 'firing';
    pb.shotFxT = 0;
    pb.shotFxLive = true;
    prepareFiringPresentation();
    const attacker = pb.snap.attackerEnt;
    const shotDir = new THREE.Vector3().fromArray(pb.snap.shotDir || [0, 0, 1]).normalize();
    if (!aimFirst) triggerReplayShot(attacker, shotDir);
    if (aimFirst) poseCamera(pos, look, 46);
    if (stagedHold) updateFiring(0);
    else beginShotFlight();
  }

  /**
   * Start projectile motion on the same frame as the gun event. The approach
   * has already landed on the shared shooter/launch pose, so this handoff
   * accelerates toward the moving chase target without a cut or static hold.
   */
  function beginShotFlight(handoff = true) {
    if (!pb) return;
    restoreReplayVegetation();
    // a free-falling store draws no tracer: the world draws the bomb itself on its arc (killcamStage.ts)
    const tracer = !pb.snap.strike?.freeFall;
    for (const o of [pb.core, pb.streak, pb.halo, pb.tail]) if (o) o.visible = tracer;
    if (pb.shellLight && !tracer) pb.shellLight.intensity = 0;
    if (handoff) beginCameraHandoff(SHOT_ACQUIRE_S);
    else pb.cameraBlend = null;
    pb.phase = 'flight';
    updateFlight(0);
  }

  /** The shot's first beat: an airstrike's run (beginStrikeShot), else the approach onto the killer, else its firing. */
  function beginShotIntro(): void {
    if (pb.snap.strike) { beginStrikeShot(); return; }
    if (beginApproach()) return;
    beginFiring();
  }

  // ---------------------------------------------------------------------------
  // STRIKE SHOT (killcam-strike-shot-276; Kevin 2026-11-24: "yes give air strike kills their own replay shot"): the
  // aircraft's run up to the round's release, framed per kind (killcamStrikeShot.ts STRIKE_SHOT_FRAMING), then the
  // round's own flight and the hit. The aircraft is staged from its run at the replay's clock (stageStrikeAircraft).
  // ---------------------------------------------------------------------------
  const _runPose: RunPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, bank: 0 };
  function beginStrikeShot(): void {
    const shot = pb.snap.strike!;
    pb.segIdx = 0;
    pb.strikeFlightStartS = shot.flightStartS ?? shot.firedS;
    pb.strikeAfterHitS = 0;
    for (const object of [pb.core, pb.streak, pb.halo, pb.tail]) if (object) object.visible = false;
    if (pb.shellLight) pb.shellLight.intensity = 0;
    if (pb.muzzleLight) pb.muzzleLight.intensity = 0;
    restageIntact();
    const span = strikeRunSpan(shot);
    // no aircraft to fly (the battery off the map): the shot opens on the round's own plunge, cut from the live view
    if (!span) { beginShotFlight(false); return; }
    pb.strikeRun = { t: 0, startS: span.startS, durS: span.durS };
    pb.cameraBlend = null;
    pb.phase = 'strike';
    updateStrikeShot(0);
  }

  function updateStrikeShot(dt: number): void {
    const run = pb.strikeRun;
    const shot = pb.snap.strike;
    if (!run || !shot) return;
    run.t = Math.min(run.durS, run.t + Math.max(0, dt));
    const u = run.t / run.durS;
    strikeRunCamera(shot, run.startS + run.t, u, _runPose, _a, _b);
    setReplayCamera(_a, _b, STRIKE_SHOT_FRAMING[shot.kind].fov, dt);
    if (u >= 1) beginShotFlight(true);
  }

  /**
   * The replayed strike's aircraft and stores on the replay's clock (the world draws them from killcamStage.ts): the
   * run shot's time, then the flight's (the round's share of its path flown, on the strike's timeline), then the time run
   * since the hit. Every frame of a strike replay, after its phase's update.
   */
  function stageStrikeAircraft(dt: number): void {
    const shot = pb.snap.strike;
    if (!shot || !shot.run) return;
    let timeS: number;
    if (pb.phase === 'strike' && pb.strikeRun) timeS = pb.strikeRun.startS + pb.strikeRun.t;
    else if (pb.phase === 'flight') {
      const u = pb.total > 0 ? Math.min(1, pb.flightDist / pb.total) : 1;
      timeS = pb.strikeFlightStartS + (pb.snap.timeS - pb.strikeFlightStartS) * u;
    } else {
      pb.strikeAfterHitS += Math.max(0, dt);
      timeS = pb.snap.timeS + pb.strikeAfterHitS;
    }
    killcamStage.strike = shot.run;
    killcamStage.strikeTimeS = timeS;
  }

  function updateFiring(dt: number): void {
    const shot = pb.shot;
    if (!shot) return;
    shot.t += Math.max(0, dt);
    pinAttackerAtFiringPose(dt);
    const u = Math.min(1, shot.t / (pb.quick ? QUICK_AIM_S : FIRING_CAPTURE_S));
    _a.copy(shot.pos).addScaledVector(shot.side, Math.sin(u * Math.PI) * 0.25);
    setReplayCamera(_a, shot.look, 46, dt);
    if (pb.muzzleLight) {
      pb.muzzleLight.intensity = 95 * Math.max(0, 1 - shot.t / 0.2);
      if (pb.replayMuzzle) pb.muzzleLight.position.copy(pb.replayMuzzle);
    }
    if (u >= 1) {
      // the quick cam's shot leaves at the end of its look at the killer
      if (!shot.fired) {
        shot.fired = true;
        if (pb.snap.attackerEnt) triggerReplayShot(pb.snap.attackerEnt, new THREE.Vector3().fromArray(pb.snap.shotDir || [0, 0, 1]).normalize());
      } else {
        hideFx();
        pb.shotFxLive = false;
      }
      beginShotFlight();
    }
  }

  function writePoseState(
    out: ReturnType<typeof replayStateFromPose>,
    from: ReplayPose,
    to: ReplayPose,
    k: number,
  ): void {
    out.pos.set(
      from.pos[0] + (to.pos[0] - from.pos[0]) * k,
      from.pos[1] + (to.pos[1] - from.pos[1]) * k,
      from.pos[2] + (to.pos[2] - from.pos[2]) * k,
    );
    out.yaw = from.yaw + wrapPi(to.yaw - from.yaw) * k;
    out.visualPitch = from.pitch + wrapPi(to.pitch - from.pitch) * k;
    out.visualRoll = from.roll + wrapPi(to.roll - from.roll) * k;
    out.turretYaw = from.turretYaw + wrapPi(to.turretYaw - from.turretYaw) * k;
    out.gunPitch = from.gunPitch + wrapPi(to.gunPitch - from.gunPitch) * k;
  }

  function prepareCollisionAnalysis() {
    if (!pb || pb.replayKind !== 'collision') return;
    pb.snapPoseState = replayStateFromPose(pb.snap.pose);
    pb.restageModuleStates = pb.snap.moduleStates || null;
    pb.restageEraSpent = pb.snap.eraSpent || [];
    restageIntact();
    if (pb.snap.attackerImpactPose && pb.snap.attackerEnt?.visual) {
      pb.attackerPoseState = replayStateFromPose(pb.snap.attackerImpactPose);
      pb.snap.attackerEnt.visual.syncFromState(pb.attackerPoseState, 0);
      applyReplaySurfaceState(pb.snap.attackerEnt.visual,
        pb.snap.attackerModuleStates || null, pb.snap.attackerEraSpent || []);
    }
  }

  function beginCollision() {
    if (!pb || pb.replayKind !== 'collision') return;
    restageIntact();
    restageAttacker();
    const targetFrom = pb.snap.prePose || pb.snap.pose;
    const targetTo = pb.snap.pose;
    const attackerFrom = pb.snap.attackerPose;
    const attackerTo = pb.snap.attackerImpactPose || attackerFrom;
    if (!attackerFrom || !attackerTo) return;
    const targetState = replayStateFromPose(targetFrom);
    const attackerState = replayStateFromPose(attackerFrom);
    pb.snapPoseState = targetState;
    pb.attackerPoseState = attackerState;
    const center = new THREE.Vector3(
      (targetTo.pos[0] + attackerTo.pos[0]) * 0.5,
      (targetTo.pos[1] + attackerTo.pos[1]) * 0.5,
      (targetTo.pos[2] + attackerTo.pos[2]) * 0.5,
    );
    const axis = new THREE.Vector3(
      targetTo.pos[0] - attackerTo.pos[0], 0,
      targetTo.pos[2] - attackerTo.pos[2],
    );
    const separation = Math.max(3, axis.length());
    if (axis.lengthSq() < 1e-6) axis.set(0, 0, 1); else axis.normalize();
    const side = new THREE.Vector3().crossVectors(axis, UP).normalize();
    const cameraPos = center.clone().addScaledVector(side,
      Math.max(12, separation * 1.7 + (pb.snap.boundingRadiusM || 4)));
    cameraPos.y += Math.max(5, (pb.snap.heightM || 2.5) * 2.1);
    if (heightField) cameraPos.y = Math.max(cameraPos.y,
      heightField.getHeightAt(cameraPos.x, cameraPos.z) + 1);
    const cameraLook = center.clone();
    cameraLook.y += Math.max(1.2, (pb.snap.heightM || 2.5) * 0.48);
    pb.collision = {
      t: 0, hit: false,
      targetFrom, targetTo, attackerFrom, attackerTo,
      targetState, attackerState, cameraPos, cameraLook, side,
    };
    pb.phase = 'collision';
    hideReplayVegetation();
    beginCameraHandoff(0.72);
    updateCollision(0);
  }

  function playCollisionContact(
    collision: CollisionPlayback,
    targetVisual: KillcamVisual,
    attackerVisual: KillcamVisual | null,
  ): void {
    collision.hit = true;
    showFx();
    applyReplaySurfaceState(targetVisual, pb.snap.moduleStates, pb.snap.eraSpent);
    if (attackerVisual) {
      applyReplaySurfaceState(
        attackerVisual,
        pb.snap.attackerModuleStates || null,
        pb.snap.attackerEraSpent || [],
      );
    }
    const normal = pb.snap.ev.normal || [0, 0, 1];
    targetVisual?.hitFlinch?.(normal[0], normal[2], 2.2, collision.targetState.yaw);
    attackerVisual?.hitFlinch?.(-normal[0], -normal[2], 1.6, collision.attackerState.yaw);
    _p.fromArray(pb.snap.ev.pos);
    _d.fromArray(normal).normalize();
    replayFx()?.vehicleCollision?.(_p, _d, pb.snap.ev.closingMps || 0);
    busRef?.emit('killcam:collision', {
      ...pb.snap.ev,
      aIsPlayer: !!pb.snap.targetEnt?.isPlayer,
      bIsPlayer: !!pb.snap.attackerEnt?.isPlayer,
    });
    if (dom) {
      dom.flash.classList.remove('go');
      void dom.flash.offsetWidth;
      dom.flash.classList.add('go');
    }
  }

  function updateCollision(dt: number): void {
    const c = pb.collision;
    if (!c) return;
    c.t += Math.max(0, dt);
    const u = Math.min(1, c.t / COLLISION_HOLD_S);
    const moveU = Math.min(1, u / COLLISION_CONTACT_U);
    const k = moveU * moveU * (3 - 2 * moveU);
    writePoseState(c.targetState, c.targetFrom, c.targetTo, k);
    writePoseState(c.attackerState, c.attackerFrom, c.attackerTo, k);
    const tvis = pb.snap.targetEnt.visual;
    const avis = pb.snap.attackerEnt?.visual ?? null;
    tvis.syncFromState(c.targetState, dt);
    if (avis) avis.syncFromState(c.attackerState, dt);
    if (!c.hit && u >= COLLISION_CONTACT_U) {
      playCollisionContact(c, tvis, avis);
    }
    const bump = c.hit ? Math.sin((u - COLLISION_CONTACT_U)
      / (1 - COLLISION_CONTACT_U) * Math.PI) : 0;
    _a.copy(c.cameraPos).addScaledVector(c.side, bump * 0.5);
    _a.y += bump * 0.35;
    setReplayCamera(_a, c.cameraLook, 48 + bump * 3, dt);
    if (u >= 1) {
      // the quick cam ends on the contact (death-flow-275): no analysis inside a respawn wait
      if (pb.quick) { beginExit(); return; }
      prepareCollisionAnalysis();
      beginXray();
    }
  }

  /**
   * REPLAY APPROACH: eased establishing arc from the live camera pose toward
   * the restored attacker, landing EXACTLY on the shared shooter/launch pose
   * so the gun event and moving shot share one composition. This runs for
   * scored kills as well as deaths. Terrain-aware: the blended path is
   * height-clamped every frame and pre-lifted clear of foliage volumes / props
   * with the same clearance solve the flight LOS pass uses (cameraRig collision
   * grammar, read-only).
   * @returns {boolean} false when no meaningful move exists (skip to flight)
   */
  function beginApproach() {
    // killcam r3 (owner: the replay "shows the tank as it was before it blew
    // up with the turret still attached"): the approach is the first frame of
    // the replay proper, so the victim is guaranteed intact HERE — whatever
    // the entry path (fresh wreck hold handover, mid-battle death beat, a
    // skipped beat). Idempotent, so the earlier begin()/endWreck restages
    // stay exactly as they were.
    restageIntact();
    // The actor must already occupy the recorded firing pose before the very
    // first approach frame is painted. beginFiring() repeats this restage as
    // a safety net, but it must never be the first visible pose correction.
    restageAttacker();
    const toPos = new THREE.Vector3();
    const toLook = new THREE.Vector3();
    flightStartPose(toPos, toLook);
    const fromPos = camera.position.clone();
    const travel = fromPos.distanceTo(toPos);
    camera.getWorldDirection(_d);
    const fromLook = fromPos.clone().addScaledVector(_d, 26);
    // lateral sweep axis: the push curves around rather than dollying straight
    _s.copy(toPos).sub(fromPos);
    _s.y = 0;
    const flat = _s.length();
    const side = new THREE.Vector3();
    if (flat > 1e-3) side.crossVectors(_s.multiplyScalar(1 / flat), UP);
    pb.app = {
      t: 0,
      dur: THREE.MathUtils.clamp(0.58 + travel * 0.025, 0.68, APPROACH_S),
      fromPos,
      fromLook,
      fromFov: camera.fov,
      toPos,
      toLook,
      side,
      sideAmt: THREE.MathUtils.clamp(flat * 0.12, 0, 13),
      lift: THREE.MathUtils.clamp(travel * 0.09, 0, 15),
      losLift: 0,
    };
    // clearance pre-solve: the mid-arc must not dip through a canopy or lose
    // its view line — find the smallest extra lift that clears every sample
    const clr = worldClearance();
    if (clr) {
      const N = 9;
      const LIFTS = [0, 2.5, 5, 9, 14];
      let need = 0;
      const cp = new THREE.Vector3();
      const lk = new THREE.Vector3();
      for (let i = 1; i < N; i++) {
        const u = i / (N - 1);
        const k = u * u * u * (u * (u * 6 - 15) + 10);
        cp.lerpVectors(pb.app.fromPos, pb.app.toPos, k)
          .addScaledVector(pb.app.side, Math.sin(Math.PI * k) * pb.app.sideAmt);
        cp.y += Math.sin(Math.PI * k) * pb.app.lift;
        lk.lerpVectors(pb.app.fromLook, pb.app.toLook,
          THREE.MathUtils.smoothstep(u, 0.12, 0.85));
        const baseY = cp.y;
        let liftHere = LIFTS[LIFTS.length - 1]; // best effort if nothing clears
        for (const cand of LIFTS) {
          cp.y = baseY + cand;
          if (clr.clearAt(cp, lk)) { liftHere = cand; break; }
        }
        need = Math.max(need, liftHere);
      }
      pb.app.losLift = need;
    }
    // the tracer has not been fired yet — dress hidden until handover
    for (const o of [pb.core, pb.streak, pb.halo, pb.tail]) if (o) o.visible = false;
    if (pb.shellLight) pb.shellLight.intensity = 0;
    if (pb.muzzleLight) pb.muzzleLight.intensity = 0;
    pb.phase = 'approach';
    updateApproach(0);
    return true;
  }

  function updateApproach(dt: number): void {
    const a = pb.app;
    if (!a) return;
    a.t += dt;
    pinAttackerAtFiringPose(0);
    const u = Math.min(1, a.t / a.dur);
    const k = u * u * u * (u * (u * 6 - 15) + 10); // smootherstep push-in
    _a.lerpVectors(a.fromPos, a.toPos, k)
      .addScaledVector(a.side, Math.sin(Math.PI * k) * a.sideAmt);
    _a.y += Math.sin(Math.PI * k) * a.lift + Math.sin(Math.PI * k) * a.losLift;
    _b.lerpVectors(a.fromLook, a.toLook, THREE.MathUtils.smoothstep(u, 0.12, 0.85));
    if (heightField) {
      const minY = heightField.getHeightAt(_a.x, _a.z) + 0.9;
      if (_a.y < minY) _a.y = minY;
    }
    // muzzle glow swells as the camera arrives — the shot is about to re-fire
    if (pb.muzzleLight) pb.muzzleLight.intensity = 70 * THREE.MathUtils.smoothstep(u, 0.78, 1);
    poseCamera(_a, _b, a.fromFov + (SHOT_TRACK_FOV - a.fromFov) * k);
    if (u >= 1) {
      beginFiring();
    }
  }

  /** Shared firing/flight pose at launch — the approach lands on it and the
   * shell departs immediately while the restored shooter remains in frame. */
  function flightStartPose(outPos: THREE.Vector3, outLook: THREE.Vector3): void {
    firingCameraPose(outPos, outLook);
    pb.segIdx = 0;
  }

  /**
   * FLIGHT LOS SOLVE (r6 major): the chase camera rode a fixed 6-9 m offset
   * with only a terrain floor — a trajectory skimming a foliage clump parked
   * the entire 2.6 s slow-mo INSIDE the canopy (screen full of leaf cards +
   * lens flare, victim invisible until the x-ray; live capture
   * shots/critic_r6_ks/b_flight.png). Before the flight starts this samples
   * the exact camera poses updateFlight() will visit and, wherever a pose
   * sits inside a vegetation concealment volume or has its view line to the
   * look target blocked by terrain/props, finds the smallest vertical lift
   * that clears it. Lifts are neighbor-maxed (the camera is already climbing
   * BEFORE it reaches an occluded stretch) and lerped during playback; the
   * x-ray blend fades them out through the same k-lerp that lands the pose,
   * so the handover stays seamless. Occluder data is the world the sim
   * itself uses — world.raycast (heightfield + prop AABBs) and the spotting
   * system's vegetation concealment discs — nothing here is invented.
   * @returns {?Float32Array} lift meters per sample, or null when clear
   */
  /**
   * Shared camera-clearance oracle (killcam_endscreen r1: factored out of
   * solveFlightOcclusion so the death-approach pre-solve reuses it): a pose
   * is CLEAR when it sits outside every vegetation concealment volume and
   * its view line to the look target is not blocked by terrain/props. The
   * occluder data is the world the sim itself uses — nothing invented.
   * @returns {?{clearAt:(cp:THREE.Vector3, lk:THREE.Vector3)=>boolean}}
   */
  function concealmentBlocksCamera(
    concealment: KillcamConcealment,
    cameraPosition: THREE.Vector3,
    lookTarget: THREE.Vector3,
  ): boolean {
    const dx = cameraPosition.x - concealment.x;
    const dz = cameraPosition.z - concealment.z;
    const radius = concealment.r + 0.9;
    const groundY = heightField
      ? heightField.getHeightAt(concealment.x, concealment.z)
      : cameraPosition.y - 100;
    const lowY = concealment.add >= 0.2 ? groundY - 1 : groundY + 1.8;
    const highY = concealment.add >= 0.2 ? groundY + 3.2 : groundY + 11.5;
    const cameraInside = dx * dx + dz * dz <= radius * radius;
    if (cameraInside && cameraPosition.y > lowY && cameraPosition.y < highY) return true;

    // A camera outside the disc can still have a leaf-filled sightline. The
    // final 18% is ignored because the framed vehicle may be in concealment.
    const segmentX = lookTarget.x - cameraPosition.x;
    const segmentZ = lookTarget.z - cameraPosition.z;
    const segmentLengthSq = segmentX * segmentX + segmentZ * segmentZ;
    if (segmentLengthSq <= 1e-5) return false;
    const t = ((concealment.x - cameraPosition.x) * segmentX
      + (concealment.z - cameraPosition.z) * segmentZ) / segmentLengthSq;
    if (t < 0 || t > 0.82) return false;
    const nearestX = cameraPosition.x + segmentX * t - concealment.x;
    const nearestZ = cameraPosition.z + segmentZ * t - concealment.z;
    const lineY = cameraPosition.y + (lookTarget.y - cameraPosition.y) * t;
    return nearestX * nearestX + nearestZ * nearestZ <= radius * radius
      && lineY > lowY
      && lineY < highY;
  }

  function worldRayBlocksCamera(
    world: KillcamWorld | null,
    cameraPosition: THREE.Vector3,
    lookTarget: THREE.Vector3,
    ray: THREE.Vector3,
  ): boolean {
    if (!world) return false;
    ray.copy(lookTarget).sub(cameraPosition);
    const distance = ray.length();
    return distance > 2
      && !!world.raycast(
        cameraPosition,
        ray.multiplyScalar(1 / distance),
        distance * 0.8,
      );
  }

  function worldClearance(): WorldClearance | null {
    let world: KillcamWorld | null = null;
    try { world = getWorld ? getWorld() : null; } catch (_) { world = null; }
    const conceal = (world && world.getConcealment && world.getConcealment()) || [];
    const canRay = !!world?.raycast;
    if (!conceal.length && !canRay) return null;
    const ray = new THREE.Vector3();
    /** Camera pose acceptable: outside foliage volumes, view line open. */
    const clearAt = (cp: THREE.Vector3, lk: THREE.Vector3): boolean => {
      for (const c of conceal) {
        if (concealmentBlocksCamera(c, cp, lk)) return false;
      }
      // 2. view line to the look target blocked by terrain or a building?
      // 80% guard distance: the look point sits near/inside the victim, and
      // the victim's own surroundings must not fail an otherwise clean pose.
      return !canRay || !worldRayBlocksCamera(world, cp, lk, ray);
    };
    return { clearAt };
  }

  function solveFlightOcclusion(): Float32Array | null {
    const clr = worldClearance();
    if (!clr || !pb.pts || pb.total <= 0) return null;
    const clearAt = clr.clearAt;
    const N = 13;
    const LIFTS = [0, 2.5, 5, 8, 12, 16, 20];
    const lifts = new Float32Array(N);
    const pos = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const camP = new THREE.Vector3();
    const look = new THREE.Vector3();
    const sideV = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      // uniform in ARC LENGTH (killcam_endscreen r1): playback is now
      // distance-driven (slow-mo retime), so the lift table is indexed by
      // distance fraction — the old launch-ease mapping would misplace lifts
      const s = u;
      sampleTraj(s * pb.total, pos, dir);
      sideV.crossVectors(dir, UP);
      if (sideV.lengthSq() < 1e-6) sideV.set(1, 0, 0); else sideV.normalize();
      camP.copy(pos).addScaledVector(dir, -(6.4 + 2.6 * (1 - u))).addScaledVector(sideV, 2.7);
      camP.y += 1.35;
      if (heightField) {
        const minY = heightField.getHeightAt(camP.x, camP.z) + 0.8;
        if (camP.y < minY) camP.y = minY;
      }
      look.copy(pos).addScaledVector(dir, 10).lerp(pb.xcam.center, 0.4 + 0.35 * u);
      const baseY = camP.y;
      let lift = LIFTS[LIFTS.length - 1]; // best effort if nothing clears
      for (const cand of LIFTS) {
        camP.y = baseY + cand;
        if (clearAt(camP, look)) { lift = cand; break; }
      }
      lifts[i] = lift;
    }
    pb.segIdx = 0; // sampleTraj cache back to the launch segment for playback
    let any = 0;
    for (let i = 0; i < N; i++) any = Math.max(any, lifts[i]);
    if (any === 0) return null; // clean path — skip the per-frame lerp
    const sm = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      sm[i] = Math.max(lifts[Math.max(0, i - 1)], lifts[i], lifts[Math.min(N - 1, i + 1)]);
    }
    return sm;
  }

  /** Sample the trajectory polyline at arc length `dist`. */
  function sampleTraj(dist: number, outPos: THREE.Vector3, outDir: THREE.Vector3): number {
    const pts = pb.pts;
    const cum = pb.cum;
    let i = pb.segIdx;
    if (cum[i] > dist) i = 0;
    while (i < pts.length - 2 && cum[i + 1] < dist) i++;
    pb.segIdx = i;
    const segLen = Math.max(1e-6, cum[i + 1] - cum[i]);
    const f = THREE.MathUtils.clamp((dist - cum[i]) / segLen, 0, 1);
    outPos.copy(pts[i]).lerp(pts[i + 1], f);
    outDir.copy(pts[i + 1]).sub(pts[i]).multiplyScalar(1 / segLen);
    return i;
  }

  function updateFlight(dt: number): void {
    pb.t = Math.min(pb.dur, pb.t + Math.max(0, dt));
    // The battle presentation can repaint actors between replay ticks. Keep
    // the restored killer at its captured firing transform through the camera
    // acquisition so the muzzle flash, recoil and departing shell visibly
    // belong to the same tank. Passing dt advances recoil without allocating.
    if (pb.t <= SHOT_ACQUIRE_S) pinAttackerAtFiringPose(dt);
    if (pb.shotFxLive) {
      pb.shotFxT += Math.max(0, dt);
      if (pb.shotFxT >= MUZZLE_FX_S) {
        hideFx();
        pb.shotFxLive = false;
      }
    }
    // Refresh-rate invariant timing: the normalized lookup contains the
    // whole terminal slow-motion ramp, so it reaches the plate at exactly
    // pb.dur. The previous per-frame integrator treated pb.dur as a baseline
    // and then added slow-mo on top; short shots hit a stall guard and visibly
    // teleported through their final meters.
    pb.flightDist = replayDistanceAtTime(pb.flightTimeline, pb.t);
    const u = pb.total > 0 ? pb.flightDist / pb.total : 1;
    const dist = pb.flightDist;
    const idx = sampleTraj(dist, _p, _d);
    pb.trailGeo.setDrawRange(0, Math.max(2, idx + 2));
    pb.core.position.copy(_p);
    pb.core.quaternion.setFromUnitVectors(_Y, _d); // dart noses along the velocity
    pb.streak.position.copy(_p).addScaledVector(_d, -2.6);
    pb.streak.quaternion.setFromUnitVectors(_Y, _d);
    // glow dressing rides the core: halo on it, tail cone stretched back
    // along the velocity (ConeGeometry apex = +Y -> point it at -_d), warm
    // light slightly above the shell so the ground track picks it up
    pb.halo.position.copy(_p);
    pb.tail.position.copy(_p).addScaledVector(_d, -6.4);
    pb.tail.quaternion.setFromUnitVectors(_Y, _s.copy(_d).negate());
    pb.shellLight.position.set(_p.x, _p.y + 0.5, _p.z);
    pb.muzzleLight.intensity = pb.shotFxLive
      ? 70 * Math.max(0, 1 - pb.shotFxT / MUZZLE_FX_S)
      : 0;

    // chase camera: behind + beside the tracer, blending into the x-ray pose.
    // r2 cinematography fix: the old 8.5-15.5 m trail distance + look-at 16 m
    // past the shell framed NEITHER shooter nor victim — the tracer was a
    // small off-center streak in an empty landscape. The camera now rides a
    // tight, near-constant 6-9 m offset (constant tracer screen size) and the
    // look target is BIASED TOWARD THE VICTIM (WT read: the destination tank
    // rises into center frame while the shell holds the lower third).
    _s.crossVectors(_d, UP);
    if (_s.lengthSq() < 1e-6) _s.set(1, 0, 0); else _s.normalize();
    const k = THREE.MathUtils.smoothstep(u, 0.78, 1);
    _a.copy(_p).addScaledVector(_d, -(6.4 + 2.6 * (1 - u))).addScaledVector(_s, 2.7);
    _a.y += 1.35;
    // occlusion lift (r6): solved once in begin() — the chase arcs OVER
    // foliage clumps / buildings instead of chasing through them; the k-lerp
    // to the x-ray pose below fades the lift out naturally.
    if (pb.flightLift) {
      const fi = Math.min(0.999999, u) * (pb.flightLift.length - 1);
      const i0 = Math.floor(fi);
      _a.y += pb.flightLift[i0] + (pb.flightLift[i0 + 1] - pb.flightLift[i0]) * (fi - i0);
    }
    // look-at: shell's forward point pulled toward the victim center — the
    // pull strengthens over the flight so the kill frame is always in view
    _b.copy(_p).addScaledVector(_d, 10);
    _b.lerp(pb.xcam.center, 0.4 + 0.35 * u);
    if (k > 0) {
      _a.lerp(pb.xcam.pos, k);
      _b.lerp(pb.xcam.look, k);
    }
    if (heightField) {
      const minY = heightField.getHeightAt(_a.x, _a.z) + 0.8;
      if (_a.y < minY) _a.y = minY;
    }
    // axis-aligned view fade: within ~25° of the trajectory axis the 13 m
    // tail cone stops reading as a tracer and sweeps a wide orange sheet
    // across the ground (r7 critique — the chase cam itself sits ~13° off
    // axis, so the ribbon showed in every flight frame). The tail is a
    // SIDE-view garnish: it dies entirely near the axis while the halo keeps
    // a floor so the shell stays a glowing ball, and the trail polyline
    // keeps the path a LINE. |dot| covers chasing and head-on alike.
    if (pb.halo) {
      const align = Math.abs(_s.copy(_p).sub(_a).normalize().dot(_d));
      const f = 1 - THREE.MathUtils.smoothstep(align, 0.9, 0.972);
      S.halo.opacity = 0.95 * (0.35 + 0.65 * f);
      S.tail.opacity = 0.17 * f;
      pb.shellLight.intensity = 48 * (0.3 + 0.7 * f);
      // near-constant screen thickness (r5: the tracer swelled into a fat
      // baton as the chase closed into the x-ray blend): radial scale tracks
      // camera range — full at the 8 m chase, thinning to ~45% point-blank
      const th = THREE.MathUtils.clamp(_a.distanceTo(_p) / 8, 0.45, 1.15);
      pb.core.scale.set(th, 1, th);
      pb.streak.scale.set(th, 1, th);
      pb.tail.scale.set(th, 1, th);
      pb.halo.scale.set(1.7 * th, 1.7 * th, 1);
    }
    setReplayCamera(_a, _b, SHOT_TRACK_FOV - 8 * k, dt);
    // The shell has arrived. killcam r2: the kill plays out LIVE (impact
    // beat) before the analytical x-ray takes the frame. killcam r3: on an
    // OWN death that order is inverted — the tank the player just watched
    // arrive intact goes straight to the skeleton, and blows up after it.
    if (u >= 1) beginContact();
  }

  /** Hold the shell on/just inside the plate for a readable rendered frame. */
  function beginContact() {
    if (!pb || pb.phase === 'contact' || pb.phase === 'impact' || pb.phase === 'xray') return;
    pb.phase = 'contact';
    pb.contactT = 0;
    pb.segIdx = Math.max(0, pb.pts.length - 2);
    sampleTraj(pb.total, _p, _d);
    pb.contactDir = _d.clone();
    updateContact(0);
  }

  function updateContact(dt: number): void {
    pb.contactT += Math.max(0, dt);
    const f = Math.min(1, pb.contactT / CONTACT_HOLD_S);
    const sink = 0.22 * THREE.MathUtils.smoothstep(f, 0, 1);
    _p.copy(pb.pts[pb.pts.length - 1]).addScaledVector(pb.contactDir, sink);
    if (pb.core) {
      pb.core.position.copy(_p);
      pb.core.quaternion.setFromUnitVectors(_Y, pb.contactDir);
      pb.core.scale.setScalar(1 - 0.18 * f);
    }
    if (pb.streak) {
      pb.streak.position.copy(_p).addScaledVector(pb.contactDir, -2.6);
      pb.streak.quaternion.setFromUnitVectors(_Y, pb.contactDir);
    }
    if (pb.halo) pb.halo.position.copy(_p);
    if (pb.tail) {
      pb.tail.position.copy(_p).addScaledVector(pb.contactDir, -6.4);
      pb.tail.quaternion.setFromUnitVectors(_Y, _s.copy(pb.contactDir).negate());
    }
    if (pb.shellLight) pb.shellLight.position.set(_p.x, _p.y + 0.5, _p.z);
    poseCamera(pb.xcam.pos, pb.xcam.look, 42);
    if (f >= 1) {
      if (pb.finalePending) beginXray();
      else beginImpact();
    }
  }

  /**
   * Fx-clock rate through the IMPACT beat (killcam r2): full speed through
   * the detonation flash, ~IMPACT_SLOWMO through the turret launch + tumble
   * (0.22-1.0 s of the pop arc — apogee at 0.62 s), back to full rate for
   * the smoke settle and the x-ray handover. Pure function of the beat's
   * ANIM time so main.ts (fx clock), updateImpact (window) and the visual's
   * own pop timeline (fx-clock driven) all dilate coherently.
   * @param {number} t impact-beat anim time (s)
   * @returns {number} fx dt multiplier (0..1]
   */
  function impactRate(t: number): number {
    const inS = THREE.MathUtils.smoothstep(t, 0.22, 0.42);
    const outS = 1 - THREE.MathUtils.smoothstep(t, 1.0, 1.38);
    return 1 - (1 - IMPACT_SLOWMO) * inS * outS;
  }

  // ---------------------------------------------------------------------------
  // IMPACT BEAT (killcam r2, owner directive: "show the actual animations of
  // popping turrets and exploding, especially during kill cam") — the moment
  // the tracer reaches the plate the destruction is RE-FIRED on the restaged
  // victim and plays live in front of the camera: detonation flash, fx
  // fireball/debris/smoke (fx children re-shown for the beat), the turret-pop
  // arc tumbling off the setDestroyed grammar exactly as in live play (swapped
  // and procedural parity — a swapped turret node is re-parented into turretG
  // at swap time), with a brief fx-clock dilation through the launch. The
  // camera pushes out from the x-ray vantage for the fireball and eases back
  // onto it, so the x-ray hold that follows starts without a cut.
  // ---------------------------------------------------------------------------
  /**
   * X-RAY TEARDOWN (killcam r3): strike the whole analysis layer and hand the
   * frame back to the normally-shaded world, so the own-death FINALE detonates
   * over the real tank instead of over a phantom. Everything beginXray() put
   * up comes down here: the fresnel ghost skin (restored FIRST — setDestroyed
   * lazily captures the victim's current materials for the rematch restore and
   * it must capture the LIVE ones, never the ghost), the internals/boxes/shell
   * path/trail ribbon under pb.group, the DOM veil + damage chips + leader
   * lines, the backdrop light dim and the vegetation hide.
   *
   * The annotation block, the AMMO RACK banner and the killer card deliberately
   * STAY: they are the death's chrome, already revealed during the hold, and
   * the exit choreography is what fades them.
   *
   * Idempotent, and every restore it performs is nulled out behind it so the
   * teardown() path can never double-apply a stale one (a surviving
   * ghostBackup would repaint pristine camo over the wreck it just made).
   */
  function endXrayDressing() {
    if (!pb) return;
    if (pb.ghostBackup) {
      for (const [mesh, mat, ro, cs] of pb.ghostBackup) {
        mesh.material = mat;
        mesh.renderOrder = ro || 0;
        mesh.castShadow = !!cs;
      }
      pb.ghostBackup = null;
    }
    pb.ghostSkin = null;
    pb.ghostSeen = null;
    pb.ghostVis = null;
    // scene dressing: hidden rather than disposed — teardown() still owns the
    // geometry lifetime, and one flag retires trail, ribbon, module boxes,
    // proxies, spall cone and shell path in a single stroke
    pb.group.visible = false;
    if (pb.dimmedLights) {
      for (const [L, i] of pb.dimmedLights) L.intensity = i;
      pb.dimmedLights = null;
    }
    if (pb.vegGroup) {
      pb.vegGroup.visible = pb.vegWasVisible;
      pb.vegGroup = null;
    }
    if (dom) {
      dom.root.classList.remove('xr'); // veil fades out on its own transition
      dom.labelHost.textContent = '';
      dom.leader.textContent = '';
    }
    pb.labels.length = 0;
    pb.obstacles = null!;
  }

  function beginImpact() {
    if (!pb || pb.phase === 'impact' || pb.phase === 'exit') return;
    // killcam r3: arriving FROM the x-ray means this is the own-death FINALE —
    // the analysis layer must come down before the destruction re-fires, the
    // orbit azimuth carries over from where the hold left it (no snap back to
    // the solved zero), and the beat exits to the results instead of looping
    // back into an x-ray it already played.
    const fromXray = pb.phase === 'xray';
    // the quick cam's impact is its own finale: the destruction, then out (death-flow-275)
    pb.isFinale = fromXray || pb.quick;
    if (fromXray) {
      pb.impactAng0 = pb.xrayAng0 + ORBIT_RAD_S * pb.xt;
      endXrayDressing();
    } else {
      pb.impactAng0 = 0;
    }
    pb.finalePending = false;
    pb.phase = 'impact';
    pb.it = 0;
    pb.itWall = 0;
    const snap = pb.snap;
    const cause = snap.ev.ammoRacked ? 'ammorack' : 'shot';
    // retire the flight tracer + dressing NOW — the shell no longer exists
    // (same pool-light discipline as beginXray: dim, never remove)
    if (pb.core) {
      pb.group.remove(pb.core, pb.streak, pb.halo, pb.tail);
      pb.shellLight.intensity = 0;
      pb.muzzleLight.intensity = 0;
      pb.core = pb.streak = pb.halo = pb.tail = pb.shellLight = pb.muzzleLight = null!;
    }
    // the destruction must be SEEN: battle fx come back for the beat (the
    // x-ray re-hides them), and the victim — restaged to its live pre-hit
    // look for the flight — is wrecked again from t=0 with the same pop
    // grammar the sim used (full toss on racks, ~20% jolt otherwise).
    showFx();
    const vis = snap.targetEnt && snap.targetEnt.visual;
    if (vis) {
      // restageIntact() is the pre-hit state AND the fx-clock cursor PRIME:
      // the visual's last sync was seconds of approach/flight — or, for the
      // r3 finale, a whole x-ray hold — ago, and the first destroyed-sync
      // would swallow that entire gap as one clamped advance; popT jumped
      // straight past the arc and the replayed turret never left its seat
      // (live probe: impact rise 0.00 m while the wreck-hold rise read 2.9).
      // Priming must happen BEFORE the re-wreck, whichever phase we came from.
      restageIntact();
      vis.setDestroyed({ pop: !!snap.ev.ammoRacked, ageS: 0 });
      pb.impactVis = vis;
      // the turret flies as it flew: the step's recorded track (none: the visual's own body of the same engine)
      pb.impactTrack = (snap.targetEnt && turretTracks.get(snap.targetEnt.id)) || null;
      if (pb.impactTrack && vis.awaitWreckTurretPose) {
        vis.awaitWreckTurretPose();
        replayTurretAt(pb.impactTrack, 0);
        vis.setWreckTurretPose?.(_turretPose);
      } else pb.impactTrack = null;
    }
    const fxs = (() => { try { return getFx(); } catch (_) { return null; } })();
    if (fxs && fxs.destruction) {
      _p.set(snap.pose.pos[0], snap.pose.pos[1], snap.pose.pos[2]);
      // (fire-center-277) the replayed kill over the victim's measured hull centre, as the live one stood
      fxs.destruction(_p, null, cause, null, {
        hull: { spec: snap.targetEnt?.spec ?? null, root: vis?.root ?? null, pos: _p, yaw: snap.pose.yaw },
      });
    }
    // AUDIO SEAM (killcam r2): the live blast/turret-pop samples fired at the
    // real kill (tank:destroyed) — re-emitting that event would double-count
    // kills, so the replayed detonation announces itself on a NEW additive
    // event the sound system subscribes to (sub-drop on this frame, slowed
    // debris/pop accents through the launch).
    if (busRef) {
      busRef.emit('killcam:impact', {
        cause,
        pos: snap.pose.pos.slice(),
        // Audio mirrors the same minimum rate used by impactRate(): the
        // transient stays crisp, then debris/turret-pop samples stretch and
        // pitch down through the visual launch window.
        timeScale: IMPACT_SLOWMO,
      });
    }
    // detonation flash — synced to the killing hit's replayed arrival
    if (dom) {
      dom.flash.classList.remove('go');
      void dom.flash.offsetWidth;
      dom.flash.classList.add('go');
    }
    updateImpact(0);
  }

  /** A recorded turret track at `ageS` from its launch into _turretPose (linear, short-arc nlerp; held at its end). */
  function replayTurretAt(track: TurretTrack, ageS: number): void {
    const t = Math.max(0, ageS * 60);
    const i = Math.min(track.count - 1, Math.floor(t));
    const j = Math.min(track.count - 1, i + 1);
    const u = j === i ? 0 : t - i;
    const a = i * 7, b = j * 7, d = track.data;
    for (let k = 0; k < 3; k++) _turretPose[k] = d[a + k] + (d[b + k] - d[a + k]) * u;
    const sign = d[a + 3] * d[b + 3] + d[a + 4] * d[b + 4] + d[a + 5] * d[b + 5] + d[a + 6] * d[b + 6] < 0 ? -1 : 1;
    let n = 0;
    for (let k = 3; k < 7; k++) { _turretPose[k] = d[a + k] + (sign * d[b + k] - d[a + k]) * u; n += _turretPose[k] * _turretPose[k]; }
    n = 1 / (Math.sqrt(n) || 1);
    for (let k = 3; k < 7; k++) _turretPose[k] *= n;
  }

  function updateImpact(dt: number): void {
    // anim time advances on the SAME dilated clock main.ts scales the fx dt
    // by (fxTimeScale getter reads impactRate(pb.it)) — window, particles
    // and the visual's pop arc stay in lockstep.
    const rate = impactRate(pb.it);
    pb.it += dt * rate;
    pb.itWall += dt;
    // the sim/visual sync loop is frozen during replays (main.ts step 5) —
    // the killcam drives the victim's destruction timelines itself; the
    // internal advance rides the shared fx clock, dt is just the fallback.
    if (pb.impactVis && pb.impactTrack) {
      replayTurretAt(pb.impactTrack, pb.it);
      pb.impactVis.setWreckTurretPose?.(_turretPose);
    }
    if (pb.impactVis) pb.impactVis.syncFromState(pb.snapPoseState, dt * rate);
    // camera: hold the solved x-ray vantage, pushed out for the fireball and
    // eased back onto it — u runs 0..1 over the beat, the push-out bump is 0
    // at BOTH ends so the flight exit and the x-ray entry meet it exactly.
    // The camera/fov shape stays keyed to IMPACT_HOLD_S whatever the window,
    // so the r3 finale's extra settle tail plays out with the push-out bump
    // already back at zero, parked on the x-ray vantage.
    const u = Math.min(1, pb.it / IMPACT_HOLD_S);
    const bump = Math.sin(Math.PI * Math.min(1, u * 1.12));
    const ang = pb.impactAng0 + IMPACT_DRIFT_RAD_S * pb.it;
    const c = pb.xcam.center;
    const o = pb.xcam.off;
    const scale = 1 + 0.3 * bump;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    _a.set(
      c.x + (o.x * ca + o.z * sa) * scale,
      c.y + o.y * scale + bump * 1.1,
      c.z + (-o.x * sa + o.z * ca) * scale,
    );
    // Concussion grows from zero and settles at a low frequency. Starting at
    // peak displacement made the exact impact frame jump, while 47-61 Hz
    // oscillation read as camera jitter on low-refresh/mobile displays.
    const shakeIn = THREE.MathUtils.smoothstep(pb.itWall, 0, 0.08);
    // scaled by the Accessibility camera-shake setting (0 holds the replay camera still)
    const shake = 0.055 * shakeIn * Math.exp(-pb.itWall / 0.3) * A11Y.shake;
    if (shake > 0.004) {
      _a.x += Math.sin(pb.itWall * 19.0) * shake;
      _a.y += Math.sin(pb.itWall * 14.0) * shake * 0.55;
      _a.z += Math.sin(pb.itWall * 17.0) * shake;
    }
    if (heightField) {
      const minY = heightField.getHeightAt(_a.x, _a.z) + 1.0;
      if (_a.y < minY) _a.y = minY;
    }
    // look rises with the toss so the tumbling turret + fireball crown stay
    // framed, then settles back onto the x-ray look point
    _b.copy(pb.xcam.look);
    _b.y += bump * Math.max(1.2, (pb.snap.heightM || 2.4) * 0.55);
    // Lens pulse also starts at the inherited 42° frame, peaks after impact,
    // and returns to 42°; there is no first-frame FOV discontinuity.
    const lensU = Math.min(1, pb.itWall / 0.42);
    const fov = 42 + 2.4 * Math.sin(Math.PI * lensU) * Math.exp(-pb.itWall / 0.38);
    setReplayCamera(_a, _b, fov, dt);
    // hand the beat over: window served (anim time), or the wall-clock stall
    // guard (a starved pane must still finish the battle flow). killcam r3 —
    // the own-death FINALE is the last beat of the replay, so it runs the
    // slightly longer FINALE_HOLD_S (fireball + turret arc + a short settle)
    // and goes straight to the exit; the r2 player-kill beat still hands the
    // frame to the analytical x-ray.
    const win = pb.quick ? QUICK_IMPACT_S : pb.isFinale ? FINALE_HOLD_S : IMPACT_HOLD_S;
    if (pb.it >= win || pb.itWall > win * 2.5) {
      if (pb.isFinale) {
        beginExit();
      } else {
        pb.xrayAng0 = ang; // orbit continuity — the hold inherits the drift
        beginXray();
      }
    }
  }

  /** Deterministic x-ray vantage from the snapshot (side-on to the path). */
  function computeXrayCam(snap: ReplaySnapshot): XrayCamera {
    const pose = snap.pose;
    const center = new THREE.Vector3(pose.pos[0], pose.pos[1] + snap.heightM * 0.55, pose.pos[2]);
    _e.set(-pose.pitch, pose.yaw, pose.roll, 'YXZ');
    _q.setFromEuler(_e);
    const dirW = snap.ev.localDir
      ? new THREE.Vector3().fromArray(snap.ev.localDir).applyQuaternion(_q).normalize()
      : new THREE.Vector3().fromArray(snap.ev.normal).negate();
    _s.crossVectors(dirW, UP);
    if (_s.lengthSq() < 1e-6) _s.set(1, 0, 0); else _s.normalize();
    // Orbit radius tightened ~30% from r5's 2.7×: the victim occupied only a
    // quarter of a mostly-empty frame — WT frames the wreck at 40-60% of
    // frame height. Labels still deconflict at this framing (projectLabels).
    const R = Math.max(6.2, snap.boundingRadiusM * 1.9);
    // ~24° three-quarter elevation: the old R*0.68 vantage read near
    // top-down — the struck hull side was invisible and the silhouette
    // unreadable (r3 critique). Tall grass no longer constrains the
    // sightline: the vegetation layer is hidden for the whole x-ray hold.
    // The camera backs off along the shell path (-0.52) so the penetrated
    // face always faces the lens.
    const sideM = R * 0.88;
    const off = new THREE.Vector3()
      .addScaledVector(_s, sideM)
      .addScaledVector(dirW, -R * 0.52);
    // Both lateral sides tell the same armor/path story, but one can put the
    // live map sun almost exactly behind the victim. The translucent ghost
    // then disappears into a white disc even though the staged x-ray remains
    // fine. Prefer the side whose view axis is farther from the sun; retain
    // the along-path component so the penetrated plate still faces the lens.
    const sun = scene.userData.sunDirWorld;
    if (sun && sun.lengthSq() > 1e-8) {
      const currentSunDot = -off.dot(sun) / Math.max(1e-6, off.length());
      off.addScaledVector(_s, -sideM * 2);
      const flippedSunDot = -off.dot(sun) / Math.max(1e-6, off.length());
      if (flippedSunDot >= currentSunDot) off.addScaledVector(_s, sideM * 2);
    }
    off.y += R * 0.44;
    const pos = center.clone().add(off);
    if (heightField) {
      const minY = heightField.getHeightAt(pos.x, pos.z) + 1.0;
      if (pos.y < minY) pos.y = minY;
    }
    // look point raised ~6° above hull center: tilts the frame up so the
    // horizon/sky band stays visible at the top instead of an all-ground void
    const xcam = { center, off, pos, look: center.clone().setY(center.y + R * 0.12) };
    fitXrayFrame(snap, xcam);
    return xcam;
  }

  interface XrayHullExtents {
    halfWidth: number;
    halfLength: number;
    halfHeight: number;
  }

  interface XrayFrameMeasure {
    worst: number;
    midY: number;
  }

  function xrayHullExtents(snap: ReplaySnapshot): XrayHullExtents {
    let halfWidth: number;
    let halfLength: number;
    try {
      const dims = snap.targetEnt.spec.dims;
      halfWidth = dims.widthM * 0.5 + 0.2;
      halfLength = (dims.hullLengthM || dims.overallLengthM * 0.8) * 0.55;
    } catch (_) {
      halfWidth = halfLength = Math.max(2, snap.boundingRadiusM || 4);
    }
    return {
      halfWidth,
      halfLength,
      halfHeight: Math.max(1.5, snap.heightM || 2.4) + 0.25,
    };
  }

  function xrayHullCorners(snap: ReplaySnapshot): THREE.Vector3[] {
    const pose = snap.pose;
    const extents = xrayHullExtents(snap);
    const cosYaw = Math.cos(pose.yaw);
    const sinYaw = Math.sin(pose.yaw);
    const corners: THREE.Vector3[] = [];
    for (let index = 0; index < 8; index++) {
      const localX = index & 1 ? extents.halfWidth : -extents.halfWidth;
      const localY = index & 2 ? extents.halfHeight : 0;
      const localZ = index & 4 ? extents.halfLength : -extents.halfLength;
      corners.push(new THREE.Vector3(
        pose.pos[0] + localX * cosYaw + localZ * sinYaw,
        pose.pos[1] + localY,
        pose.pos[2] - localX * sinYaw + localZ * cosYaw,
      ));
    }
    return corners;
  }

  function positionXrayFitCamera(xcam: XrayCamera, scale: number, angle: number): void {
    const cosAngle = Math.cos(angle);
    const sinAngle = Math.sin(angle);
    _a.set(
      xcam.center.x + (xcam.off.x * cosAngle + xcam.off.z * sinAngle) * scale,
      xcam.center.y + xcam.off.y * scale,
      xcam.center.z + (-xcam.off.x * sinAngle + xcam.off.z * cosAngle) * scale,
    );
    if (heightField) {
      _a.y = Math.max(_a.y, heightField.getHeightAt(_a.x, _a.z) + 1.0);
    }
    _fitCam.position.copy(_a);
    _fitCam.lookAt(xcam.look);
    _fitCam.updateMatrixWorld(true);
  }

  function measureXrayFrame(
    corners: readonly THREE.Vector3[],
    xcam: XrayCamera,
    scale: number,
    endAngle: number,
  ): XrayFrameMeasure {
    let worst = 0;
    let midY = 0;
    for (let endpoint = 0; endpoint < 2; endpoint++) {
      positionXrayFitCamera(xcam, scale, endpoint === 0 ? 0 : endAngle);
      let lowY = Infinity;
      let highY = -Infinity;
      for (const corner of corners) {
        _proj.copy(corner).project(_fitCam);
        worst = Math.max(worst, Math.abs(_proj.x), Math.abs(_proj.y));
        lowY = Math.min(lowY, _proj.y);
        highY = Math.max(highY, _proj.y);
      }
      if (endpoint === 0) midY = (lowY + highY) / 2;
    }
    return { worst, midY };
  }

  /**
   * Screen-fit solve for the x-ray vantage (r7 critique: the live Abrams
   * x-ray cut the hull off the bottom/right frame edges). The fixed R×1.9
   * orbit radius has no idea how the hull's LONG diagonal projects when the
   * shell path runs nearly along the hull axis, and the terrain clamp can
   * shove the camera up after the framing was chosen. Projects the victim's
   * world bounding box through a scratch camera at the exact poses
   * updateXray() will use — both ends of the orbit drift — then iterates
   * orbit radius (distance) and look height (pitch) until every hull corner
   * sits inside the ~80% safe area with its midline near frame center.
   * Mutates xcam.off / xcam.pos / xcam.look in place; center is untouched
   * (the veil + ghost-shader uniforms key off it).
   */
  function fitXrayFrame(snap: ReplaySnapshot, xcam: XrayCamera): void {
    // Victim bbox from SNAPSHOT pose + spec dims — deliberately not
    // Box3.setFromObject(visual.root): the live visual carries helper nodes
    // (fx anchors, hidden LOD shells) that inflate the box and shoved the
    // solve into a wide empty frame on the staged probe. The oriented hull
    // box (yaw only — pitch/roll are degrees at rest) is what must read.
    const corners = xrayHullCorners(snap);
    _fitCam.fov = 42; // matches every rig.setExternalPose fov of the hold
    _fitCam.aspect = camera.aspect;
    _fitCam.updateProjectionMatrix();
    const SAFE = 0.8;                          // corners kept inside ±0.8 NDC
    const endAng = ORBIT_RAD_S * XRAY_HOLD_S;  // full drift of the hold
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(21));
    let scale = 1;
    for (let iter = 0; iter < 12; iter++) {
      const { worst, midY } = measureXrayFrame(corners, xcam, scale, endAng);
      const centered = Math.abs(midY) <= 0.3;
      if (worst <= SAFE && worst >= SAFE * 0.72 && centered) break;
      if (worst <= SAFE && centered && scale <= 1) break; // artistic vantage already fits
      // pitch: steer the look height so the hull's projected midline sits
      // near frame center — a terrain-raised camera otherwise dumps the
      // hull off the bottom edge however far the orbit backs off
      if (!centered) {
        xcam.look.y += THREE.MathUtils.clamp(midY, -0.5, 0.5)
          * tanHalf * xcam.off.length() * scale;
      }
      // distance: track worst -> SAFE in BOTH directions (never closer than
      // the artistic default) — a grow-only step ratcheted on early
      // iterations while the pitch was still settling and locked the staged
      // Tiger into a wide empty frame
      scale = Math.max(1, scale * THREE.MathUtils.clamp(worst / SAFE, 0.72, 1.6));
    }
    if (scale !== 1) xcam.off.multiplyScalar(scale);
    xcam.pos.copy(xcam.center).add(xcam.off);
    if (heightField) {
      const minY = heightField.getHeightAt(xcam.pos.x, xcam.pos.z) + 1.0;
      if (xcam.pos.y < minY) xcam.pos.y = minY;
    }
  }

  function prepareXrayPlaybackState(): void {
    beginCameraHandoff();
    if (pb.replayKind === 'collision') prepareCollisionAnalysis();
    pb.phase = 'xray';
    pb.xt = 0;
    pb.impactVis = null!;
    pb.impactTrack = null;
    pb.wreck = null;
    restageIntact();
    hideFx();
    pb.xrayHoldS = THREE.MathUtils.clamp(
      REPLAY_BUDGET_S - (pb.finalePending ? FINALE_RESERVE_S : 0)
        - (performance.now() - lastBeginWallMs) / 1000,
      pb.finalePending ? FINALE_XRAY_FLOOR_S : 4.0,
      XRAY_HOLD_S,
    );
  }

  function xrayRadiusScale(): number {
    const radius = pb.xcam?.off ? pb.xcam.off.length() : 8.5;
    return THREE.MathUtils.clamp(radius / 8.5, 0.8, 1.5);
  }

  function retireFlightDressing(): void {
    if (!pb.core) return;
    pb.group.remove(pb.core, pb.streak, pb.halo, pb.tail);
    pb.shellLight.intensity = 0;
    pb.muzzleLight.intensity = 0;
    pb.core = pb.streak = pb.halo = pb.tail = pb.shellLight = pb.muzzleLight = null!;
  }

  function xrayTrailStart(): number {
    let start = 0;
    const keepFrom = pb.total - 60;
    while (start < pb.pts.length - 2 && pb.cum[start + 1] < keepFrom) start++;
    if (!heightField) return start;
    for (let index = start; index < pb.pts.length - 3; index++) {
      const point = pb.pts[index];
      if (point.y < heightField.getHeightAt(point.x, point.z) + 0.6) {
        start = index + 1;
      }
    }
    return start;
  }

  function fadeXrayTrail(start: number): void {
    const colors = pb.trailGeo.getAttribute('color');
    if (!colors) return;
    const startDistance = pb.cum[start];
    const span = Math.max(1e-3, pb.total - startDistance);
    for (let index = 0; index < pb.pts.length; index++) {
      const fraction = THREE.MathUtils.clamp(
        (pb.cum[index] - startDistance) / span,
        0,
        1,
      );
      const value = fraction * fraction;
      colors.setXYZ(index, value, value, value);
    }
    colors.needsUpdate = true;
  }

  function addXrayTrailRibbon(start: number, radiusScale: number): void {
    const ribbonLength = 26;
    let ribbonStart = start;
    const ribbonFrom = pb.total - ribbonLength;
    while (ribbonStart < pb.pts.length - 2
        && pb.cum[ribbonStart + 1] < ribbonFrom) ribbonStart++;
    for (let index = ribbonStart; index < pb.pts.length - 1; index++) {
      const fraction = THREE.MathUtils.clamp(
        (pb.cum[index] - ribbonFrom) / ribbonLength,
        0,
        1,
      );
      tube(
        pb.pts[index],
        pb.pts[index + 1],
        (0.017 + 0.034 * fraction) * radiusScale,
        fraction > 0.5 ? S.trailGlow : S.trailGlowFar,
        pb.group,
        pb.disposables,
      );
      tube(
        pb.pts[index],
        pb.pts[index + 1],
        (0.008 + 0.011 * fraction) * radiusScale,
        fraction > 0.5 ? S.trailCore : S.trailCoreFar,
        pb.group,
        pb.disposables,
      );
    }
  }

  function dressXrayTrail(radiusScale: number): void {
    if (!pb.trailGeo || !pb.cum || !pb.pts) return;
    const start = xrayTrailStart();
    pb.trailGeo.setDrawRange(start, pb.pts.length - start);
    fadeXrayTrail(start);
    addXrayTrailRibbon(start, radiusScale);
  }

  function applyXrayGhost(snap: ReplaySnapshot): KillcamVisual {
    const visual = snap.targetEnt.visual;
    if (visual.setVisible) visual.setVisible(true);
    const backup: Array<[THREE.Mesh, THREE.Material | THREE.Material[], number, boolean]> = [];
    const seen = new WeakSet<THREE.Mesh>();
    pb.ghostBackup = backup;
    pb.ghostSeen = seen;
    pb.ghostVis = visual;
    pb.ghostSkin = () => {
      visual.root.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh || mesh.material === S.ghost || seen.has(mesh)) return;
        seen.add(mesh);
        backup.push([mesh, mesh.material, mesh.renderOrder, mesh.castShadow]);
        if (!isKillcamGhostSurface(mesh)) {
          mesh.castShadow = false;
          return;
        }
        mesh.material = S.ghost;
        mesh.renderOrder = 11;
        mesh.castShadow = false;
      });
    };
    pb.ghostSkin();
    pb.group.renderOrder = 12;
    S.ghostCenter.value.copy(pb.xcam.center);
    S.ghostRad.value = Math.max(2, snap.boundingRadiusM || 4);
    return visual;
  }

  function configureXrayGhostBands(
    snap: ReplaySnapshot,
    armor: KillcamArmor,
    pose: ReplayPose,
  ): void {
    const height = Math.max(1.4, snap.heightM || 2.4);
    S.ghostRingY.value = pose.pos[1]
      + (armor.turretPivot ? armor.turretPivot[1] : height * 0.62);
    let gearTop = 0;
    for (const module of armor.modules || []) {
      if (module.module === 'trackL' || module.module === 'trackR') {
        gearTop = Math.max(gearTop, module.max[1]);
      }
    }
    S.ghostGearY.value = pose.pos[1] + (gearTop > 0 ? gearTop : height * 0.3);
  }

  function dimXrayBackdrop(snap: ReplaySnapshot): void {
    hideReplayVegetation();
    pb.dimmedLights = [];
    scene.traverse((object) => {
      const isBackdropLight = object instanceof THREE.DirectionalLight
        || object instanceof THREE.HemisphereLight;
      if (!isBackdropLight || object.intensity <= 0) return;
      pb.dimmedLights!.push([object, object.intensity]);
      object.intensity *= object instanceof THREE.HemisphereLight ? 0.42 : 0.30;
    });
    kcLights[0].distance = Math.max(10, snap.boundingRadiusM * 2.4);
  }

  function createXrayGunFrame(
    pose: ReplayPose,
    armor: KillcamArmor,
    turret: THREE.Group,
  ): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(...armor.gunPivot);
    pivot.rotation.x = -pose.gunPitch;
    turret.add(pivot);
    const restFrame = new THREE.Group();
    restFrame.position.set(-armor.gunPivot[0], -armor.gunPivot[1], -armor.gunPivot[2]);
    pivot.add(restFrame);
    return restFrame;
  }

  function createXrayPoseGroups(
    pose: ReplayPose,
    armor: KillcamArmor,
  ): XrayPoseGroups {
    const poseGroup = new THREE.Group();
    poseGroup.renderOrder = 12;
    poseGroup.rotation.order = 'YXZ';
    poseGroup.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    poseGroup.rotation.set(-pose.pitch, pose.yaw, pose.roll);
    const turretGroup = new THREE.Group();
    turretGroup.renderOrder = 12;
    turretGroup.position.set(
      armor.turretPivot[0],
      armor.turretPivot[1],
      armor.turretPivot[2],
    );
    turretGroup.rotation.y = pose.turretYaw;
    poseGroup.add(turretGroup);
    pb.group.add(poseGroup);
    return { pose: poseGroup, turret: turretGroup,
      gun: createXrayGunFrame(pose, armor, turretGroup) };
  }

  function createXrayBuildContext(radiusScale: number): XrayBuildContext {
    const snap = pb.snap;
    const groups = createXrayPoseGroups(snap.pose, snap.armor);
    const moduleHits = new Map<string, ModuleStateName>();
    for (const hit of snap.ev.modulesHit) moduleHits.set(hit.module, hit.newState);
    return {
      snap,
      event: snap.ev,
      armor: snap.armor,
      vehiclePose: snap.pose,
      pose: groups.pose,
      turret: groups.turret,
      gun: groups.gun,
      moduleHits,
      crewHits: new Set(snap.ev.crewHit),
      anchors: new Map<string, THREE.Object3D>(),
      radiusScale,
    };
  }

  function xrayModuleState(context: XrayBuildContext, name: string): ModuleStateName {
    const state = context.snap.moduleStates?.[name] || context.moduleHits.get(name);
    return state === 'red' || state === 'yellow' ? state : 'ok';
  }

  function xrayBoxCorners(box: KillcamBox): THREE.Vector3[] {
    const corners: THREE.Vector3[] = [];
    for (let index = 0; index < 8; index++) {
      corners.push(new THREE.Vector3(
        index & 1 ? box.max[0] : box.min[0],
        index & 2 ? box.max[1] : box.min[1],
        index & 4 ? box.max[2] : box.min[2],
      ));
    }
    return corners;
  }

  function addXrayBoxTrackSlats(
    box: KillcamBox,
    size: THREE.Vector3,
    center: THREE.Vector3,
    material: THREE.MeshBasicMaterial,
    parent: THREE.Object3D,
  ): void {
    const count = Math.max(5, Math.min(12, Math.round(size.z / 0.55)));
    const length = (size.z / count) * 0.62;
    const geometry = new THREE.BoxGeometry(size.x * 0.96, size.y * 0.9, length);
    pb.disposables.push(geometry);
    for (let index = 0; index < count; index++) {
      const slat = new THREE.Mesh(geometry, material);
      slat.position.set(
        center.x,
        center.y,
        box.min[2] + (index + 0.5) * (size.z / count),
      );
      parent.add(slat);
    }
  }

  function addXrayBox(
    context: XrayBuildContext,
    box: KillcamBox,
    key: string | null,
    material: THREE.LineBasicMaterial,
    fillMaterial: THREE.MeshBasicMaterial | null,
  ): void {
    const size = new THREE.Vector3(
      box.max[0] - box.min[0],
      box.max[1] - box.min[1],
      box.max[2] - box.min[2],
    );
    const boxGeometry = new THREE.BoxGeometry(size.x, size.y, size.z);
    const edges = new THREE.EdgesGeometry(boxGeometry);
    pb.disposables.push(boxGeometry, edges);
    const segment = new THREE.LineSegments(edges, material);
    segment.position.set(
      (box.min[0] + box.max[0]) / 2,
      (box.min[1] + box.max[1]) / 2,
      (box.min[2] + box.max[2]) / 2,
    );
    const parent = box.gunFollow ? context.gun : box.turretLocal ? context.turret : context.pose;
    parent.add(segment);
    if (material === S.edgeDim) segment.visible = false;
    if (fillMaterial && (key === 'm:trackL' || key === 'm:trackR')) {
      addXrayBoxTrackSlats(box, size, segment.position, fillMaterial, parent);
    } else if (fillMaterial) {
      const fill = new THREE.Mesh(boxGeometry, fillMaterial);
      fill.position.copy(segment.position);
      parent.add(fill);
    }
    pb.obstacles.push({ parent, corners: xrayBoxCorners(box), key });
    if (key && !context.anchors.has(key)) context.anchors.set(key, segment);
  }

  function trackPrismBounds(shapes: readonly TrackShape[]): TrackPrismBounds {
    const min: Vec3Tuple = [Infinity, Infinity, Infinity];
    const max: Vec3Tuple = [-Infinity, -Infinity, -Infinity];
    for (const shape of shapes) {
      for (const point of shape.poly) {
        min[0] = Math.min(min[0], shape.x0, shape.x1);
        max[0] = Math.max(max[0], shape.x0, shape.x1);
        min[1] = Math.min(min[1], point[1]);
        max[1] = Math.max(max[1], point[1]);
        min[2] = Math.min(min[2], point[0]);
        max[2] = Math.max(max[2], point[0]);
      }
    }
    return {
      min,
      max,
      center: [
        (min[0] + max[0]) / 2,
        (min[1] + max[1]) / 2,
        (min[2] + max[2]) / 2,
      ],
    };
  }

  function trackPrismLinePositions(
    shape: TrackShape,
    center: Vec3Tuple,
  ): number[] {
    const positions: number[] = [];
    const push = (x: number, point: readonly [number, number]): void => {
      positions.push(x - center[0], point[1] - center[1], point[0] - center[2]);
    };
    for (let index = 0; index < shape.poly.length; index++) {
      const point = shape.poly[index];
      const next = shape.poly[(index + 1) % shape.poly.length];
      push(shape.x0, point);
      push(shape.x0, next);
      push(shape.x1, point);
      push(shape.x1, next);
      push(shape.x0, point);
      push(shape.x1, point);
    }
    return positions;
  }

  function addXrayTrackSegmentSlats(
    shape: TrackShape,
    center: Vec3Tuple,
    material: THREE.MeshBasicMaterial,
    group: THREE.Group,
    index: number,
  ): void {
    const point = shape.poly[index];
    const next = shape.poly[(index + 1) % shape.poly.length];
    const deltaZ = next[0] - point[0];
    const deltaY = next[1] - point[1];
    const length = Math.hypot(deltaZ, deltaY);
    if (length < 0.12) return;
    const count = Math.max(1, Math.min(14, Math.round(length / 0.55)));
    const geometry = new THREE.BoxGeometry(
      Math.abs(shape.x1 - shape.x0) * 0.96,
      0.17,
      (length / count) * 0.62,
    );
    pb.disposables.push(geometry);
    const tangentZ = deltaZ / length;
    const tangentY = deltaY / length;
    for (let slatIndex = 0; slatIndex < count; slatIndex++) {
      const distance = (slatIndex + 0.5) * (length / count);
      const slat = new THREE.Mesh(geometry, material);
      slat.position.set(
        (shape.x0 + shape.x1) / 2 - center[0],
        point[1] + tangentY * distance + tangentZ * 0.085 - center[1],
        point[0] + tangentZ * distance - tangentY * 0.085 - center[2],
      );
      slat.rotation.x = Math.atan2(-tangentY, tangentZ);
      group.add(slat);
    }
  }

  function addXrayTrackTreadSlats(
    shape: TrackShape,
    center: Vec3Tuple,
    material: THREE.MeshBasicMaterial,
    group: THREE.Group,
  ): void {
    for (let index = 0; index < shape.poly.length; index++) {
      addXrayTrackSegmentSlats(shape, center, material, group, index);
    }
  }

  function addXrayTrackPrism(
    context: XrayBuildContext,
    shapes: TrackShape[],
    key: string,
    material: THREE.LineBasicMaterial,
    fillMaterial: THREE.MeshBasicMaterial | null,
  ): void {
    const bounds = trackPrismBounds(shapes);
    const group = new THREE.Group();
    group.renderOrder = 12;
    group.position.set(...bounds.center);
    for (const shape of shapes) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(
        trackPrismLinePositions(shape, bounds.center),
        3,
      ));
      pb.disposables.push(geometry);
      group.add(new THREE.LineSegments(geometry, material));
      if (fillMaterial) addXrayTrackTreadSlats(shape, bounds.center, fillMaterial, group);
    }
    context.pose.add(group);
    if (material === S.edgeDim) group.visible = false;
    pb.obstacles.push({
      parent: context.pose,
      corners: xrayBoxCorners({ ...bounds, turretLocal: false }),
      key,
    });
    if (!context.anchors.has(key)) context.anchors.set(key, group);
  }

  function xrayTrackShapes(context: XrayBuildContext, name: string): TrackShape[] | null {
    const shapes = (context.armor.trackShapes || [])
      .filter((shape) => shape.module === name);
    return shapes.length ? shapes : null;
  }

  function addXrayModuleFrame(
    context: XrayBuildContext,
    module: KillcamModuleBox,
  ): void {
    const state = xrayModuleState(context, module.module);
    const material = state === 'red'
      ? S.edgeRed
      : state === 'yellow' ? S.edgeYellow : S.edgeDim;
    const fill = state === 'red'
      ? S.fillRed
      : state === 'yellow' ? S.fillYellow : null;
    const key = `m:${module.module}`;
    const prism = module.module === 'trackL' || module.module === 'trackR'
      ? xrayTrackShapes(context, module.module)
      : null;
    if (prism) {
      addXrayTrackPrism(context, prism, key, material, fill);
      return;
    }
    const parts = module.parts?.length ? module.parts : [module];
    for (const part of parts) {
      addXrayBox(context, { ...module, min: part.min, max: part.max }, key, material, fill);
    }
  }

  function addXrayArmorFrames(context: XrayBuildContext): void {
    pb.obstacles = [];
    for (const module of context.armor.modules || []) addXrayModuleFrame(context, module);
    for (const crew of context.armor.crew || []) {
      const hit = context.crewHits.has(crew.crew);
      addXrayBox(
        context,
        crew,
        `c:${crew.crew}`,
        hit ? S.edgeCrew : S.edgeDim,
        hit ? S.fillCrew : null,
      );
    }
  }

  function clampXrayBox<T extends KillcamBox>(
    context: XrayBuildContext,
    box: T,
  ): T {
    const dimensions = context.snap.targetEnt?.spec?.dims;
    if (!dimensions || box.turretLocal || box.gunFollow) return box;
    // 248: or the combat hull's own extent, where it outgrows the published dims (the CR2/CR3 families measure their
    // hull in their 1.1-scaled vehicle frame, tools/rigid-hull-frame.mjs)
    let hullHalfWidth = 0, hullHalfLength = 0;
    for (const cell of context.armor.collisionShells?.hull ?? []) {
      hullHalfWidth = Math.max(hullHalfWidth, -cell.min[0], cell.max[0]);
      hullHalfLength = Math.max(hullHalfLength, -cell.min[2], cell.max[2]);
    }
    const halfWidth = Math.max(dimensions.widthM / 2, hullHalfWidth) + 0.03;
    const halfLength = Math.max((dimensions.hullLengthM || dimensions.overallLengthM * 0.8) / 2, hullHalfLength) + 0.08;
    const min: Vec3Tuple = [
      Math.max(box.min[0], -halfWidth),
      Math.max(box.min[1], -0.05),
      Math.max(box.min[2], -halfLength),
    ];
    const max: Vec3Tuple = [
      Math.min(box.max[0], halfWidth),
      Math.min(box.max[1], dimensions.heightM + 0.05),
      Math.min(box.max[2], halfLength),
    ];
    const empty = min[0] >= max[0] || min[1] >= max[1] || min[2] >= max[2];
    return empty ? box : { ...box, min, max };
  }

  function xrayVictimCaliber(context: XrayBuildContext): number {
    try {
      return context.snap.targetEnt.spec.gun.shells[0]?.caliberMm || 0;
    } catch (_) {
      return 0;
    }
  }

  function addXrayModuleInternals(
    context: XrayBuildContext,
    era: string,
    caliberMm: number,
  ): void {
    for (const module of context.armor.modules || []) {
      const parts = module.parts?.length ? module.parts : [module];
      for (const part of parts) {
        addInternalModuleModel(
          clampXrayBox(context, { ...module, min: part.min, max: part.max }),
          proxMatForState(xrayModuleState(context, module.module)),
          context.pose,
          context.turret,
          pb.disposables,
          era,
          caliberMm,
          S.proxSteel,
          context.armor,
          context.gun,
        );
      }
    }
  }

  function addXrayCrewInternals(context: XrayBuildContext): void {
    const corpse = !!context.event.destroyed
      || pb.kind === 'death'
      || pb.kind === 'victory'
      || pb.kind === 'final';
    const crewAlive = context.snap.crewAlive;
    for (const crew of context.armor.crew || []) {
      const down = context.crewHits.has(crew.crew)
        || crewAlive?.[crew.crew] === false;
      const material = down
        ? S.proxRed
        : corpse ? S.proxGrey : S.proxGreen;
      addInternalCrewModel(
        crew,
        material,
        context.pose,
        context.turret,
        pb.disposables,
        context.armor,
      );
    }
  }

  function addXrayInternals(context: XrayBuildContext): void {
    const era = context.snap.targetEnt?.spec?.era || '';
    addXrayModuleInternals(context, era, xrayVictimCaliber(context));
    addInternalDrivetrainModel(
      context.armor,
      context.pose,
      pb.disposables,
      S.proxSteel,
    );
    addXrayCrewInternals(context);
  }

  function xrayBoxCenter(
    context: XrayBuildContext,
    box: KillcamBox,
    output: THREE.Vector3,
  ): THREE.Vector3 {
    output.set((box.min[0] + box.max[0]) / 2,
      (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2);
    if (box.gunFollow) {
      const pivot = context.armor.gunPivot;
      output.x -= pivot[0]; output.y -= pivot[1]; output.z -= pivot[2];
      const pitch = context.vehiclePose.gunPitch;
      const y = output.y * Math.cos(pitch) + output.z * Math.sin(pitch);
      output.z = -output.y * Math.sin(pitch) + output.z * Math.cos(pitch) + pivot[2];
      output.x += pivot[0]; output.y = y + pivot[1];
    }
    if (!box.turretLocal && !box.gunFollow) return output;
    const { x, y, z } = output;
    const yaw = context.vehiclePose.turretYaw || 0;
    const cosine = Math.cos(yaw);
    const sine = Math.sin(yaw);
    return output.set(
      x * cosine + z * sine + context.armor.turretPivot[0],
      y + context.armor.turretPivot[1],
      -x * sine + z * cosine + context.armor.turretPivot[2],
    );
  }

  function xrayDamageDepth(
    context: XrayBuildContext,
    entry: THREE.Vector3,
    direction: THREE.Vector3,
  ): number {
    let deepest = 0;
    const depthOf = (box: KillcamBox): number =>
      xrayBoxCenter(context, box, _a).sub(entry).dot(direction);
    for (const hit of context.event.modulesHit) {
      const box = context.armor.modules.find((module) => module.module === hit.module);
      if (box) deepest = Math.max(deepest, depthOf(box));
    }
    for (const crewId of context.event.crewHit) {
      const box = context.armor.crew.find((crew) => crew.crew === crewId);
      if (box) deepest = Math.max(deepest, depthOf(box));
    }
    return deepest;
  }

  function xrayNearMissRecord(
    context: XrayBuildContext,
    box: KillcamBox,
    key: string,
    label: string,
    entry: THREE.Vector3,
    direction: THREE.Vector3,
    innerLength: number,
  ): NearMissRecord | null {
    xrayBoxCenter(context, box, _a).sub(entry);
    const along = _a.dot(direction);
    if (along < 0.12 || along > innerLength + 0.3) return null;
    _b.copy(direction).multiplyScalar(along);
    const radial = _a.sub(_b).length();
    const halfExtent = (
      box.max[0] - box.min[0]
      + box.max[1] - box.min[1]
      + box.max[2] - box.min[2]
    ) / 6;
    const score = radial - halfExtent;
    return score < along * 0.26 + 0.12 ? { key, label, score } : null;
  }

  function collectXrayModuleNearMisses(
    context: XrayBuildContext,
    entry: THREE.Vector3,
    direction: THREE.Vector3,
    innerLength: number,
    output: NearMissRecord[],
  ): void {
    for (const module of context.armor.modules || []) {
      const external = module.module === 'trackL'
        || module.module === 'trackR'
        || module.module === 'turretRing';
      if (external || context.moduleHits.has(module.module)) continue;
      const record = xrayNearMissRecord(
        context,
        module,
        `m:${module.module}`,
        moduleName(module.module),
        entry,
        direction,
        innerLength,
      );
      if (record) output.push(record);
    }
  }

  function collectXrayCrewNearMisses(
    context: XrayBuildContext,
    entry: THREE.Vector3,
    direction: THREE.Vector3,
    innerLength: number,
    output: NearMissRecord[],
  ): void {
    for (const crew of context.armor.crew || []) {
      if (context.crewHits.has(crew.crew)
          || context.snap.crewAlive?.[crew.crew] === false) continue;
      const record = xrayNearMissRecord(
        context,
        crew,
        `c:${crew.crew}`,
        crewName(crew.crew),
        entry,
        direction,
        innerLength,
      );
      if (record) output.push(record);
    }
  }

  function collectXrayNearMisses(
    context: XrayBuildContext,
    entry: THREE.Vector3,
    direction: THREE.Vector3,
    innerLength: number,
  ): NearMissRecord[] {
    if (context.event.kind !== 'pen' && context.event.kind !== 'he_pen') return [];
    const records: NearMissRecord[] = [];
    collectXrayModuleNearMisses(context, entry, direction, innerLength, records);
    collectXrayCrewNearMisses(context, entry, direction, innerLength, records);
    records.sort((left, right) => left.score - right.score);
    const casualtyCount = context.event.modulesHit.length + context.event.crewHit.length;
    records.length = Math.min(records.length, casualtyCount >= 3 ? 2 : 3);
    return records;
  }

  function xrayApproachLength(
    context: XrayBuildContext,
    entry: THREE.Vector3,
    direction: THREE.Vector3,
  ): number {
    if (!heightField) return 5.2;
    context.pose.updateMatrixWorld(true);
    const worldEntry = context.pose.localToWorld(entry.clone());
    const worldDirection = direction.clone().transformDirection(context.pose.matrixWorld);
    let length = 5.2;
    for (; length > 1.6; length -= 0.4) {
      const x = worldEntry.x - worldDirection.x * length;
      const y = worldEntry.y - worldDirection.y * length;
      const z = worldEntry.z - worldDirection.z * length;
      if (y > heightField.getHeightAt(x, z) + 0.7) break;
    }
    return length;
  }

  function addXrayExternalApproach(
    context: XrayBuildContext,
    entry: THREE.Vector3,
    direction: THREE.Vector3,
  ): void {
    const length = xrayApproachLength(context, entry, direction);
    const start = new THREE.Vector3();
    const end = new THREE.Vector3();
    const segments = 4;
    for (let index = 0; index < segments; index++) {
      const startFraction = index / segments;
      const endFraction = (index + 1) / segments;
      start.copy(entry).addScaledVector(direction, -length * (1 - startFraction));
      end.copy(entry).addScaledVector(direction, -length * (1 - endFraction));
      const midpoint = (startFraction + endFraction) / 2;
      const far = midpoint < 0.55;
      tube(
        start,
        end,
        (0.009 + 0.026 * midpoint) * context.radiusScale,
        far ? S.trailGlowFar : S.trailGlow,
        context.pose,
        pb.disposables,
      );
      tube(
        start,
        end,
        (0.004 + 0.012 * midpoint) * context.radiusScale,
        far ? S.trailCoreFar : S.pathOut,
        context.pose,
        pb.disposables,
      );
    }
  }

  function addXrayDartLayer(
    context: XrayBuildContext,
    entry: THREE.Vector3,
    direction: THREE.Vector3,
    innerLength: number,
    startRadius: number,
    endRadius: number,
    material: THREE.Material,
  ): void {
    const geometry = new THREE.CylinderGeometry(
      endRadius,
      startRadius,
      innerLength,
      8,
      1,
      true,
    );
    pb.disposables.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(entry).addScaledVector(direction, innerLength * 0.5);
    mesh.quaternion.setFromUnitVectors(_Y, direction);
    context.pose.add(mesh);
  }

  function addXrayInternalDart(
    context: XrayBuildContext,
    entry: THREE.Vector3,
    direction: THREE.Vector3,
    innerLength: number,
  ): void {
    addXrayDartLayer(
      context, entry, direction, innerLength,
      0.048 * context.radiusScale, 0.024 * context.radiusScale, S.pathIn,
    );
    addXrayDartLayer(
      context, entry, direction, innerLength,
      0.021 * context.radiusScale, 0.01 * context.radiusScale, S.pathCore,
    );
    _b.copy(entry).addScaledVector(direction, innerLength);
    const geometry = new THREE.ConeGeometry(0.024 * context.radiusScale, 0.16 * context.radiusScale, 8);
    pb.disposables.push(geometry);
    const tip = new THREE.Mesh(geometry, S.pathCore);
    tip.position.copy(_b).addScaledVector(direction, 0.08 * context.radiusScale);
    tip.quaternion.setFromUnitVectors(_Y, direction);
    context.pose.add(tip);
  }

  function addXraySpallCone(
    context: XrayBuildContext,
    entry: THREE.Vector3,
    direction: THREE.Vector3,
    innerLength: number,
  ): void {
    const length = innerLength * 0.8;
    const geometry = new THREE.ConeGeometry(length * 0.24, length, 14, 1, true);
    pb.disposables.push(geometry);
    const cone = new THREE.Mesh(geometry, S.spall);
    cone.position.copy(entry).addScaledVector(direction, length * 0.5);
    cone.quaternion.setFromUnitVectors(_Y, _s.copy(direction).negate());
    context.pose.add(cone);
  }

  function addXrayAmbientSpall(
    context: XrayBuildContext,
    entry: THREE.Vector3,
    direction: THREE.Vector3,
    innerLength: number,
  ): void {
    const side = new THREE.Vector3().crossVectors(direction, UP);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    else side.normalize();
    const normal = new THREE.Vector3().crossVectors(direction, side);
    for (let index = 0; index < 6; index++) {
      const azimuth = (index / 6) * Math.PI * 2 + 0.45;
      const spread = 0.15 + 0.12 * (((index * 37) % 5) / 4);
      const length = innerLength * (0.28 + 0.34 * (((index * 53) % 7) / 6));
      _a.copy(direction)
        .addScaledVector(side, Math.cos(azimuth) * spread)
        .addScaledVector(normal, Math.sin(azimuth) * spread)
        .normalize();
      _b.copy(entry).addScaledVector(_a, length);
      tube(entry, _b, 0.018, S.frag, context.pose, pb.disposables);
    }
  }

  function addXrayFragmentSpark(
    context: XrayBuildContext,
    position: THREE.Vector3,
    material: THREE.Material,
  ): void {
    const geometry = new THREE.SphereGeometry(0.075, 8, 6);
    pb.disposables.push(geometry);
    const spark = new THREE.Mesh(geometry, material);
    spark.position.copy(position);
    context.pose.add(spark);
  }

  function addXrayFragmentsToBox(
    context: XrayBuildContext,
    entry: THREE.Vector3,
    box: KillcamBox,
    material: THREE.Material,
    count: number,
    radius: number,
    spark: boolean,
  ): void {
    const center = xrayBoxCenter(context, box, new THREE.Vector3());
    const length = Math.max(0.5, center.distanceTo(entry));
    const direction = center.clone().sub(entry).multiplyScalar(1 / length);
    const side = new THREE.Vector3().crossVectors(direction, UP);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    else side.normalize();
    const normal = new THREE.Vector3().crossVectors(direction, side);
    const endpoint = new THREE.Vector3();
    for (let index = 0; index < count; index++) {
      const jitterSide = ((index * 73 + 31) % 17) / 16 - 0.5;
      const jitterNormal = ((index * 41 + 7) % 13) / 12 - 0.5;
      const rayLength = length * (0.86 + 0.3 * (((index * 53) % 5) / 4));
      endpoint.copy(direction)
        .addScaledVector(side, jitterSide * 0.24)
        .addScaledVector(normal, jitterNormal * 0.24)
        .normalize()
        .multiplyScalar(rayLength)
        .add(entry);
      tube(
        entry,
        endpoint,
        index === 0 ? radius * 1.35 : radius,
        material,
        context.pose,
        pb.disposables,
      );
    }
    if (spark) addXrayFragmentSpark(context, center, material);
  }

  function addXrayModuleDamageFragments(
    context: XrayBuildContext,
    entry: THREE.Vector3,
  ): void {
    for (const hit of context.event.modulesHit) {
      const box = context.armor.modules.find((module) => module.module === hit.module);
      if (!box) continue;
      const destroyed = hit.newState === 'red';
      const damaged = hit.newState === 'yellow';
      const material = destroyed ? S.fragRed : damaged ? S.fragYellow : S.frag;
      addXrayFragmentsToBox(
        context,
        entry,
        box,
        material,
        destroyed ? 4 : 3,
        destroyed ? 0.026 : 0.019,
        destroyed || damaged,
      );
    }
  }

  function addXrayCrewDamageFragments(
    context: XrayBuildContext,
    entry: THREE.Vector3,
  ): void {
    for (const crewId of context.event.crewHit) {
      const box = context.armor.crew.find((crew) => crew.crew === crewId);
      if (box) addXrayFragmentsToBox(context, entry, box, S.fragCrew, 3, 0.019, true);
    }
  }

  function addXrayEntryMarker(
    context: XrayBuildContext,
    entry: THREE.Vector3,
  ): void {
    const geometry = new THREE.SphereGeometry(0.05 * context.radiusScale, 10, 8);
    pb.disposables.push(geometry);
    const marker = new THREE.Mesh(geometry, S.marker);
    marker.position.copy(entry);
    context.pose.add(marker);
  }

  function addXrayShellEvidence(context: XrayBuildContext): NearMissRecord[] {
    const localPosition = context.event.localPos;
    const localDirection = context.event.localDir;
    if (!localPosition || !localDirection) return [];
    const entry = new THREE.Vector3().fromArray(localPosition);
    const direction = new THREE.Vector3().fromArray(localDirection).normalize();
    const deepest = xrayDamageDepth(context, entry, direction);
    const innerLength = Math.max(
      1.2,
      (context.event.caliberMm || 100) * 10 / 1000 + 0.6,
      deepest + 0.35,
    );
    const nearMisses = collectXrayNearMisses(context, entry, direction, innerLength);
    addXrayExternalApproach(context, entry, direction);
    addXrayInternalDart(context, entry, direction, innerLength);
    addXraySpallCone(context, entry, direction, innerLength);
    addXrayAmbientSpall(context, entry, direction, innerLength);
    addXrayModuleDamageFragments(context, entry);
    addXrayCrewDamageFragments(context, entry);
    addXrayEntryMarker(context, entry);
    return nearMisses;
  }

  function finalizeXrayObstacles(context: XrayBuildContext): void {
    context.pose.updateMatrixWorld(true);
    for (const obstacle of pb.obstacles) {
      if (obstacle.parent) {
        for (const corner of obstacle.corners) obstacle.parent.localToWorld(corner);
      }
      obstacle.parent = null;
    }
  }

  function pushXrayLabel(
    label: HTMLElement,
    world: THREE.Vector3,
    key: string | null,
    options: {
      dot?: HTMLElement | null;
      line?: SVGLineElement | null;
      big?: boolean;
      micro?: boolean;
    } = {},
  ): void {
    pb.labels.push({
      label,
      dot: options.dot || null,
      line: options.line || null,
      big: !!options.big,
      micro: options.micro,
      world: world.clone(),
      key,
      hidden: false,
      ax: 0,
      ay: 0,
      lw: 0,
      lh: 0,
      left: 0,
      top: 0,
      below: false,
      fixed: false,
    });
  }

  function addXrayLabel(
    d: KillcamDom,
    world: THREE.Vector3,
    color: string,
    main: string,
    sub: string,
    big = false,
    ok = false,
    key: string | null = null,
  ): void {
    const label = el(
      'div',
      big ? 'cot-kc-dmg' : `cot-kc-label${ok ? ' ok' : ''}`,
      d.labelHost,
    );
    if (big) {
      label.dataset.label = t('killcam.stat.damage');
      const icon = el('span', 'ico', label);
      icon.innerHTML = uiIconSVG('damage', 15);
      el('span', 'val', label).textContent = main;
      pushXrayLabel(label, world, key, { big: true });
      return;
    }
    label.style.color = color;
    const icon = el('span', 'ico', label);
    icon.innerHTML = uiIconSVG(killcamLabelIcon(key), 11);
    const copy = el('span', 'copy', label);
    el('span', 'main', copy).textContent = main;
    el('span', 's', copy).textContent = sub;
    const dot = el('div', `cot-kc-dot${ok ? ' ok' : ''}`, d.labelHost);
    dot.style.color = color;
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.style.stroke = color; // (a style, so the token resolves: a stroke attribute takes no var())
    line.setAttribute('stroke-width', '1');
    line.setAttribute('opacity', ok ? '0.45' : '0.85');
    d.leader.appendChild(line);
    pushXrayLabel(label, world, key, { dot, line });
  }

  function addXrayMicroLabel(
    d: KillcamDom,
    world: THREE.Vector3,
    text: string,
    key: string,
  ): void {
    const label = el('div', 'cot-kc-micro', d.labelHost);
    const icon = el('span', 'ico', label);
    icon.innerHTML = uiIconSVG(killcamLabelIcon(key), 9);
    el('span', 'copy', label).textContent = text;
    pushXrayLabel(label, world, key, { micro: true });
  }

  function addXrayNearMissLabel(
    d: KillcamDom,
    world: THREE.Vector3,
    text: string,
    key: string,
  ): void {
    const label = el('div', 'cot-kc-label nm', d.labelHost);
    const icon = el('span', 'ico', label);
    icon.innerHTML = uiIconSVG(killcamLabelIcon(key), 9);
    const copy = el('span', 'copy', label);
    el('span', 'main', copy).textContent = text;
    el('span', 's', copy).textContent = t('killcam.nearMiss');
    pushXrayLabel(label, world, key, { micro: true });
  }

  // (death-flow-275) the words read the locale at each replay, never once at the killcam's creation
  const XRAY_STATE_WORD: Readonly<Record<ModuleStateName, string>> = {
    red: 'killcam.xray.destroyed', yellow: 'killcam.xray.damaged', ok: 'killcam.xray.hit',
  };
  // (death-flow-275) the HUD's tokens, never literals: a destroyed part reads as danger, a damaged one as a warning
  const xrayModuleStateColors: Readonly<Record<ModuleStateName, string>> = {
    red: 'var(--danger)', yellow: 'var(--warn)', ok: 'var(--ink-3)',
  };
  const xrayModuleStateRank: Readonly<Record<ModuleStateName, number>> = {
    ok: 0, yellow: 1, red: 2,
  };
  const XRAY_MICRO_WORD: Readonly<Record<string, string>> = {
    ammoRack: 'killcam.xray.ammo', engine: 'killcam.xray.engine', fuelTank: 'killcam.xray.fuel',
  };

  function mergeXrayModuleHits(event: KillcamHitEvent): Map<string, ModuleHit> {
    const merged = new Map<string, ModuleHit>();
    for (const hit of event.modulesHit) {
      const previous = merged.get(hit.module);
      if (!previous) {
        merged.set(hit.module, { ...hit });
        continue;
      }
      if (xrayModuleStateRank[hit.newState] > xrayModuleStateRank[previous.newState]) {
        previous.newState = hit.newState;
      }
      if (typeof hit.dmg === 'number' && Number.isFinite(hit.dmg)) {
        const previousDamage = typeof previous.dmg === 'number' && Number.isFinite(previous.dmg)
          ? previous.dmg
          : 0;
        previous.dmg = previousDamage + hit.dmg;
      }
    }
    return merged;
  }

  function addXrayModuleLabels(d: KillcamDom, context: XrayBuildContext): void {
    for (const hit of mergeXrayModuleHits(context.event).values()) {
      const anchor = context.anchors.get(`m:${hit.module}`);
      if (!anchor) continue;
      anchor.getWorldPosition(_p);
      const damage = typeof hit.dmg === 'number' && Number.isFinite(hit.dmg)
        ? ` −${Math.round(hit.dmg)}`
        : '';
      const ok = hit.newState === 'ok';
      addXrayLabel(
        d,
        _p,
        xrayModuleStateColors[hit.newState],
        moduleName(hit.module),
        `${t(XRAY_STATE_WORD[hit.newState])}${damage}`,
        false,
        ok,
        `m:${hit.module}`,
      );
    }
  }

  function addXrayCrewLabels(d: KillcamDom, context: XrayBuildContext): void {
    for (const crewId of new Set(context.event.crewHit)) {
      const anchor = context.anchors.get(`c:${crewId}`);
      if (!anchor) continue;
      anchor.getWorldPosition(_p);
      addXrayLabel(
        d, _p, 'var(--danger)', crewName(crewId),
        t('killcam.knockedOut'), false, false, `c:${crewId}`,
      );
    }
  }

  function addXrayEntryPlateLabel(d: KillcamDom, event: KillcamHitEvent): void {
    if (!event.zone || !event.localPos) return;
    const outcome = hitOutcomeFor(event);
    const thickness = (event.physicalMm || 0) > 0
      ? ` · ${Math.round(event.physicalMm || 0)} mm`
      : '';
    _p.set(...event.pos);
    addXrayLabel(
      d, _p, outcome.color, zoneLabel(event.zone),
      `${outcome.label}${thickness}`,
    );
  }

  function addXrayNearMissLabels(
    d: KillcamDom,
    context: XrayBuildContext,
    nearMisses: readonly NearMissRecord[],
  ): void {
    for (const nearMiss of nearMisses) {
      const anchor = context.anchors.get(nearMiss.key);
      if (!anchor) continue;
      anchor.getWorldPosition(_p);
      addXrayNearMissLabel(d, _p, nearMiss.label, nearMiss.key);
    }
  }

  function addXrayDamageLabel(d: KillcamDom, event: KillcamHitEvent): void {
    // (the death view's damage is the killer card's row: UI-LOCKDOWN B15)
    if (hullPointsRemoved(event) <= 0 || pb.isDeathView) return;
    _p.set(...event.pos);
    // the one damage figure every readout shows (death-flow-275: was the raw event.damage)
    addXrayLabel(d, _p, '', `−${Math.round(hullPointsRemoved(event))} HP`, '', true);
  }

  function addXrayMicroLabels(
    d: KillcamDom,
    context: XrayBuildContext,
    nearMisses: readonly NearMissRecord[],
  ): void {
    for (const [key, word] of Object.entries(XRAY_MICRO_WORD)) {
      const text = t(word);
      if (context.moduleHits.has(key)
          || nearMisses.some((record) => record.key === `m:${key}`)) continue;
      const anchor = context.anchors.get(`m:${key}`);
      if (!anchor) continue;
      anchor.getWorldPosition(_p);
      addXrayMicroLabel(d, _p, text, `m:${key}`);
    }
  }

  function animateXrayLabels(event: KillcamHitEvent): void {
    _p.set(...event.pos);
    const ordered = pb.labels.slice().sort((left, right) => {
      if (!!left.micro !== !!right.micro) return left.micro ? 1 : -1;
      return left.world.distanceToSquared(_p) - right.world.distanceToSquared(_p);
    });
    ordered.forEach((label, index) => {
      const delay = `${Math.min(0.6, index * 0.1).toFixed(2)}s`;
      for (const node of [label.label, label.dot, label.line]) {
        if (!node) continue;
        node.classList.add('cot-kc-anim');
        node.style.animationDelay = delay;
      }
    });
  }

  function populateXrayLabels(
    context: XrayBuildContext,
    nearMisses: readonly NearMissRecord[],
  ): void {
    const d = ensureDom();
    d.root.classList.add('xr');
    d.labelHost.textContent = '';
    d.leader.textContent = '';
    pb.labels.length = 0;
    addXrayModuleLabels(d, context);
    addXrayCrewLabels(d, context);
    addXrayEntryPlateLabel(d, context.event);
    addXrayNearMissLabels(d, context, nearMisses);
    addXrayDamageLabel(d, context.event);
    addXrayMicroLabels(d, context, nearMisses);
    animateXrayLabels(context.event);
  }

  function beginXray() {
    if (pb.phase === 'xray') return;
    prepareXrayPlaybackState();
    // x-ray dressing thickness follows the SOLVED orbit radius (r5: fixed
    // radii read as a fat baton at the tight Tiger-class orbit): ~1 at an
    // 8.5 m orbit, floored/capped so huge and tiny victims both stay legible.
    const rQ = xrayRadiusScale();
    retireFlightDressing();
    dressXrayTrail(rQ);

    const context = createXrayBuildContext(rQ);
    const {
      snap,
      armor,
      vehiclePose: pose,
    } = context;

    applyXrayGhost(snap);
    configureXrayGhostBands(snap, armor, pose);

    dimXrayBackdrop(snap);

    // 1b. key light on the wreck: created in begin() for the whole replay
    // (flight included) — cool camera-side fill so the vehicle stays the
    // brightest element in frame; the world-space blackout billboard is GONE
    // (r4: read as a lighting bug). Scene focus comes only from the
    // screen-space DOM veil, centered on the victim in projectLabels().

    // 3. module + crew boxes (hit ones highlighted, rest faint).
    // State honesty (r3): box tint follows the POST-HIT module state from the
    // snapshot's combat roster (moduleStates) — a rack detonated by an
    // EARLIER shell must read red too, exactly like the proxies inside it.
    // This shell's own casualties (modulesHit) are the fallback for staged /
    // legacy snapshots that carry no roster.
    addXrayArmorFrames(context);
    // 3b. recognizable internals inside the boxes — ammo stowage (bustle /
    // carousel / WWII tray per spec layout + era), ribbed engine block, fuel
    // cell or drums, breech, crew capsules. Healthy modules wear distinct
    // per-kind hues (brass ammo, steel-blue engine, amber fuel); hit ones
    // override to yellow (damaged) / red (destroyed) state tints.
    addXrayInternals(context);
    const nearMiss = addXrayShellEvidence(context);
    finalizeXrayObstacles(context);
    populateXrayLabels(context, nearMiss);
    setReplayCamera(pb.xcam.pos, pb.xcam.look, 42, 0);
    projectLabels();
  }

  function projectXrayFocus(height: number): number {
    // screen-space focus veil: keep the radial dim centered on the VICTIM's
    // projected position every frame (a world-space blackout read as a
    // lighting bug — bright road stripe over crushed edges, r4 critique)
    if (!dom || !pb.xcam) return height * 0.5;
    _proj.copy(pb.xcam.center).project(camera);
    const xPercent = (_proj.x * 0.5 + 0.5) * 100;
    const yPercent = (-_proj.y * 0.5 + 0.5) * 100;
    dom.root.style.setProperty('--kcvx', `${xPercent.toFixed(1)}%`);
    dom.root.style.setProperty('--kcvy', `${yPercent.toFixed(1)}%`);
    return yPercent * 0.01 * height;
  }

  function projectObstacleRect(
    obstacle: ScreenObstacle,
    width: number,
    height: number,
  ): ScreenRect | null {
    const rect: ScreenRect = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const corner of obstacle.corners) {
      _proj.copy(corner).project(camera);
      if (_proj.z > 1) return null;
      const screenX = (_proj.x * 0.5 + 0.5) * width;
      const screenY = (-_proj.y * 0.5 + 0.5) * height;
      rect.x0 = Math.min(rect.x0, screenX);
      rect.x1 = Math.max(rect.x1, screenX);
      rect.y0 = Math.min(rect.y0, screenY);
      rect.y1 = Math.max(rect.y1, screenY);
    }
    return rect;
  }

  function screenRectArea(rect: ScreenRect): number {
    return (rect.x1 - rect.x0) * (rect.y1 - rect.y0);
  }

  function projectXrayObstacles(width: number, height: number): ProjectedObstacleLayout {
    // pass 0 (r4): project every module/crew box to a screen rect once —
    // these feed BOTH the repulsion pass (2b) and the per-key ANCHOR rects:
    // each chip's dot/leader snaps to the projected centroid of its OWN
    // module's rect instead of the box's 3D center point, whose projection
    // drifted onto neighbouring assemblies (the AMMO RACK chip's leader
    // ended near the turret ring while the orange bin sat mid-hull).
    const maxArea = 0.18 * width * height;
    const obstacles: ScreenRect[] = [];
    const anchors = new Map<string, ScreenRect>();
    for (const obstacle of pb.obstacles ?? []) {
      const rect = projectObstacleRect(obstacle, width, height);
      if (!rect) continue;
      const area = screenRectArea(rect);
      // Full-length track bands exceed the cap in both roles: undodgeable as
      // obstacles, and their rect centroid says nothing about the hit.
      if (obstacle.key && !anchors.has(obstacle.key) && area <= maxArea * 1.4) {
        anchors.set(obstacle.key, rect);
      }
      if (area <= maxArea) obstacles.push(rect);
    }
    return { obstacles, anchors };
  }

  function labelDesiredTop(label: KillcamLabel): number {
    if (label.big) return label.ay + 14;
    if (label.micro) return label.ay - label.lh / 2;
    return label.below ? label.ay + 26 : label.ay - 30 - label.lh;
  }

  function projectXrayLabel(
    label: KillcamLabel,
    width: number,
    height: number,
    victimCenterY: number,
    anchorRects: ReadonlyMap<string, ScreenRect>,
  ): void {
    _proj.copy(label.world).project(camera);
    label.hidden = _proj.z > 1;
    if (label.hidden) return;
    label.ax = (_proj.x * 0.5 + 0.5) * width;
    label.ay = (-_proj.y * 0.5 + 0.5) * height;
    const anchor = label.key ? anchorRects.get(label.key) : null;
    if (anchor) {
      label.ax = (anchor.x0 + anchor.x1) * 0.5;
      label.ay = (anchor.y0 + anchor.y1) * 0.5;
    }
    label.lw = label.label.offsetWidth || 60;
    label.lh = label.label.offsetHeight || 18;
    label.left = label.ax - label.lw * 0.5;
    label.below = !label.big && !label.micro && label.ay > victimCenterY + 6;
    label.top = labelDesiredTop(label);
  }

  function projectXrayLabelAnchors(
    width: number,
    height: number,
    victimCenterY: number,
    anchorRects: ReadonlyMap<string, ScreenRect>,
  ): void {
    // pass 1: project anchors, compute each chip's desired rect. r4 side
    // preference: chips whose module sits in the LOWER half of the victim
    // hang BELOW their dot — a mid-hull ammo bin's chip no longer floats
    // above the turret where it read as a turret-ammo callout.
    for (const label of pb.labels) {
      projectXrayLabel(label, width, height, victimCenterY, anchorRects);
    }
  }

  function layoutRectsOverlap(a: LayoutRect, b: LayoutRect, xGap: number, yGap: number): boolean {
    return a.left < b.left + b.lw + xGap
      && b.left < a.left + a.lw + xGap
      && a.top < b.top + b.lh + yGap
      && b.top < a.top + a.lh + yGap;
  }

  function xrayLayoutItems(): LayoutRect[] {
    const items: LayoutRect[] = [];
    for (const label of pb.labels) {
      if (label.hidden) continue;
      items.push(label);
      if (label.dot) {
        items.push({ left: label.ax - 6, top: label.ay - 6, lw: 12, lh: 12, fixed: true });
      }
    }
    return items.sort((left, right) => left.top - right.top);
  }

  function cascadeXrayLabel(item: LayoutRect, index: number, items: readonly LayoutRect[]): void {
    if (item.fixed) return;
    for (let sweep = 0; sweep < 2; sweep++) {
      for (let otherIndex = 0; otherIndex < items.length; otherIndex++) {
        if (otherIndex === index) continue;
        const other = items[otherIndex];
        if (!other.fixed && otherIndex > index) continue;
        if (layoutRectsOverlap(item, other, 6, 4)) item.top = other.top + other.lh + 4;
      }
    }
  }

  function separateInitialXrayRows(): void {
    // pass 2: vertical deconfliction — when projected rects overlap, cascade
    // the later chip below the earlier one with a 4px gap. Anchor DOTS join
    // as immovable obstacles so the big damage numeral can never sit on a
    // module's leader-dot cluster (r7: −519 HP muddied TRACK R's dot right
    // at the penetration point); a second sweep settles cascades that land
    // a chip on a dot further down.
    const items = xrayLayoutItems();
    items.forEach((item, index) => cascadeXrayLabel(item, index, items));
  }

  function labelOverlapsScreenRect(label: KillcamLabel, rect: ScreenRect): boolean {
    return label.left < rect.x1 + 4
      && rect.x0 < label.left + label.lw + 4
      && label.top < rect.y1 + 3
      && rect.y0 < label.top + label.lh + 3;
  }

  function repelXrayLabelFromGeometry(label: KillcamLabel, obstacles: readonly ScreenRect[]): void {
    if (label.hidden || label.micro || label.big) return;
    const minTop = label.ay - 30 - label.lh - 130;
    const maxTop = label.ay + 26 + 130;
    for (const rect of obstacles) {
      if (!labelOverlapsScreenRect(label, rect)) continue;
      label.top = label.below
        ? Math.min(maxTop, rect.y1 + 8)
        : Math.max(minTop, rect.y0 - label.lh - 8);
    }
  }

  function repelXrayLabelsFromGeometry(obstacles: readonly ScreenRect[]): void {
    // pass 2b: module-geometry repulsion (r3 — the AMMO RACK chip sat ON the
    // ammo shells it labeled). Chips slide UP along their leader lines until
    // clear of any projected module/crew box they intersect, capped at ~130px
    // of lift so a chip never orphans from its dot (huge rects like the
    // full-length track bands are undodgeable anyway — the near-opaque chip
    // plates keep text legible there). The big damage numeral and the micro
    // identity tags are exempt: the numeral belongs AT the impact point (its
    // r3 backing plate carries legibility over any fill — dodging the
    // track-band rect flung it to the screen bottom), micro tags sit on
    // their organ by design.
    if (!obstacles.length) return;
    for (let sweep = 0; sweep < 2; sweep++) {
      for (const label of pb.labels) repelXrayLabelFromGeometry(label, obstacles);
    }
  }

  function visibleXrayPanelRects(): DOMRect[] {
    if (!dom) return [];
    const panelEls: HTMLElement[] = [dom.title, dom.skip, dom.card.root];
    return panelEls
      .filter((node) => getComputedStyle(node).display !== 'none')
      .map((node) => node.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0);
  }

  function labelOverlapsPanel(label: KillcamLabel, top: number, panel: DOMRect): boolean {
    return label.left < panel.right + 6
      && panel.left < label.left + label.lw + 6
      && top < panel.bottom + 6
      && panel.top < top + label.lh + 6;
  }

  function repelXrayLabelsFromPanels(panelRects: readonly DOMRect[], height: number): void {
    // pass 2c: keep projected callouts out of the fixed title, keys and shot card
    // cards. This matters most in portrait, where the lower-hull labels and
    // the compact ballistic card share the bottom third of the frame. Move a
    // colliding callout toward the unobstructed center instead of letting its
    // text ghost through a panel; leaders retain the anchor relationship.
    for (const label of pb.labels) {
      if (label.hidden) continue;
      for (const panel of panelRects) {
        if (!labelOverlapsPanel(label, label.top, panel)) continue;
        label.top = (panel.top + panel.bottom) * 0.5 > height * 0.5
          ? panel.top - label.lh - 8
          : panel.bottom + 8;
      }
    }
  }

  function xrayLabelPriority(label: KillcamLabel): number {
    if (label.big) return 3;
    return label.micro ? 1 : 2;
  }

  function labelOverlapsPlaced(
    label: KillcamLabel,
    top: number,
    placed: readonly KillcamLabel[],
  ): boolean {
    return placed.some((other) => label.left < other.left + other.lw + 5
      && other.left < label.left + label.lw + 5
      && top < other.top + other.lh + 4
      && other.top < top + label.lh + 4);
  }

  function xrayLabelFits(
    label: KillcamLabel,
    top: number,
    minTop: number,
    maxBottom: number,
    panelRects: readonly DOMRect[],
    placed: readonly KillcamLabel[],
  ): boolean {
    if (top < minTop || top + label.lh > maxBottom) return false;
    if (panelRects.some((panel) => labelOverlapsPanel(label, top, panel))) return false;
    return !labelOverlapsPlaced(label, top, placed);
  }

  function xrayLabelCandidateTops(
    label: KillcamLabel,
    minTop: number,
    maxBottom: number,
    placed: readonly KillcamLabel[],
  ): number[] {
    const candidates = [minTop, maxBottom - label.lh];
    for (const other of placed) {
      const horizontallySeparate = label.left >= other.left + other.lw + 5
        || other.left >= label.left + label.lw + 5;
      if (horizontallySeparate) continue;
      candidates.push(other.top - label.lh - 5, other.top + other.lh + 5);
    }
    return candidates;
  }

  function settleXrayLabel(
    label: KillcamLabel,
    minTop: number,
    maxBottom: number,
    panelRects: readonly DOMRect[],
    placed: readonly KillcamLabel[],
  ): void {
    const desired = label.top;
    if (xrayLabelFits(label, desired, minTop, maxBottom, panelRects, placed)) return;
    const valid = xrayLabelCandidateTops(label, minTop, maxBottom, placed)
      .filter((top) => xrayLabelFits(label, top, minTop, maxBottom, panelRects, placed));
    valid.sort((left, right) => Math.abs(left - desired) - Math.abs(right - desired));
    if (valid.length) label.top = valid[0];
  }

  function separateFinalXrayLabels(panelRects: readonly DOMRect[], height: number): void {
    // Geometry and fixed-panel repulsion can move two independently solved
    // labels back onto the same screen row (most visibly the entry-plate and
    // damage cards at the impact point). Run one final bounded label-only
    // separation pass after every other obstacle has settled.
    const visible = pb.labels.filter((label) => !label.hidden)
      .sort((left, right) => xrayLabelPriority(right) - xrayLabelPriority(left)
        || left.top - right.top || left.left - right.left);
    const minTop = height * 0.095;
    const maxBottom = height * 0.885;
    const placed: KillcamLabel[] = [];
    for (const label of visible) {
      settleXrayLabel(label, minTop, maxBottom, panelRects, placed);
      placed.push(label);
    }
  }

  function writeXrayLeader(label: KillcamLabel): void {
    if (!label.line) return;
    const below = label.top > label.ay;
    label.line.setAttribute('x1', label.ax.toFixed(1));
    label.line.setAttribute('y1', label.ay.toFixed(1));
    label.line.setAttribute('x2', (label.left + label.lw * 0.5).toFixed(1));
    label.line.setAttribute('y2', (below ? label.top : label.top + label.lh).toFixed(1));
  }

  function writeXrayLabel(label: KillcamLabel, width: number, height: number): void {
    const display = label.hidden ? 'none' : 'flex';
    label.label.style.display = display;
    if (label.dot) label.dot.style.display = label.hidden ? 'none' : 'block';
    if (label.line) label.line.style.display = label.hidden ? 'none' : 'block';
    if (label.hidden) return;
    // pass 3: write DOM positions + leader lines dot -> chip edge
    // r8 frame-safe clamp: labels stay inside the letterboxed picture area.
    if (!label.big) {
      label.top = Math.min(Math.max(label.top, height * 0.095), height * 0.885 - label.lh);
    }
    label.left = Math.min(Math.max(label.left, 8), Math.max(8, width - label.lw - 8));
    label.label.style.left = `${label.left.toFixed(1)}px`;
    label.label.style.top = `${label.top.toFixed(1)}px`;
    if (label.dot) {
      label.dot.style.left = `${label.ax.toFixed(1)}px`;
      label.dot.style.top = `${label.ay.toFixed(1)}px`;
    }
    writeXrayLeader(label);
  }

  function projectLabels(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const victimCenterY = projectXrayFocus(height);
    const obstacleLayout = projectXrayObstacles(width, height);
    projectXrayLabelAnchors(width, height, victimCenterY, obstacleLayout.anchors);
    separateInitialXrayRows();
    repelXrayLabelsFromGeometry(obstacleLayout.obstacles);
    const panelRects = visibleXrayPanelRects();
    repelXrayLabelsFromPanels(panelRects, height);
    separateFinalXrayLabels(panelRects, height);
    for (const label of pb.labels) writeXrayLabel(label, width, height);
  }

  function updateXray(dt: number): void {
    pb.xt += dt;
    // late-attached meshes (async kit deferral) join the ghost skin the
    // frame they arrive — see the r3 note at pb.ghostSkin
    if (pb.ghostSkin) pb.ghostSkin();
    // xrayAng0: the impact beat's orbital drift carries straight into the
    // hold — the camera never snaps back to the solved zero azimuth (r2)
    const ang = pb.xrayAng0 + ORBIT_RAD_S * pb.xt;
    const c = pb.xcam.center;
    const o = pb.xcam.off;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    _a.set(c.x + o.x * ca + o.z * sa, c.y + o.y, c.z - o.x * sa + o.z * ca);
    if (heightField) {
      const minY = heightField.getHeightAt(_a.x, _a.z) + 1.0;
      if (_a.y < minY) _a.y = minY;
    }
    setReplayCamera(_a, pb.xcam.look, 42, dt);
    projectLabels();
    // killcam r3: the own-death replay's last act is the destruction itself —
    // the analysis hands the frame to the FINALE, everything else exits.
    if (pb.xt >= pb.xrayHoldS) {
      if (pb.finalePending) beginImpact();
      else beginExit();
    }
  }

  /**
   * EXIT TRANSITION (killcam_endscreen r1): letterbox close + fade-through-
   * black (~EXIT_HOLD_MS) into whatever follows. The scene teardown, the
   * integration onDone (spectate / end overlay setup) and killcam:done all
   * run AT the black frame, so the next state is fully staged before the
   * fade lifts — nothing ever pops mid-frame. Wall-clock timers (not rAF)
   * drive the handover so starved panes still finish the battle flow;
   * clearExit() (cancel path) can revoke every step.
   */
  function beginExit() {
    if (!pb || pb.phase === 'exit') return;
    pb.phase = 'exit';
    pb.exitWallMs = performance.now();
    const d = ensureDom();
    d.root.classList.add('out');
    const f = ensureFade();
    f.classList.remove('lift');
    void f.offsetWidth;
    f.classList.add('in');
    exitTimers.push(setTimeout(completeExit, EXIT_HOLD_MS));
  }

  function completeExit() {
    if (!active || !pb || pb.phase !== 'exit') return;
    // (round 3 A9) the fade lifts however the hand-back went: a throw in a restore or in onDone never strands the black
    // frame over the battle (with the replay already inactive, update()'s second driver no longer reaches here)
    try {
      teardown(true); // scene restored + onDone + killcam:done, behind black
    } finally {
      liftExitFade();
    }
  }

  function liftExitFade(): void {
    const f2 = fadeEl;
    if (!f2) return;
    exitTimers.push(setTimeout(() => {
      f2.classList.add('lift');
      f2.classList.remove('in');
      exitTimers.push(setTimeout(() => {
        if (fadeEl === f2) fadeEl = null;
        f2.remove();
      }, 420));
    }, 50));
  }

  function finish(runCallback: boolean): void {
    // legacy seam kept for cancel(): immediate teardown, no exit choreography
    teardown(runCallback);
  }

  function restoreReplayFx(): void {
    replayFx()?.setReplaySuppressed?.(false);
  }

  function restoreGhostPresentation(replay: PlaybackBundle): void {
    if (!replay.ghostBackup) return;
    for (const [mesh, material, renderOrder, castShadow] of replay.ghostBackup) {
      mesh.material = material;
      mesh.renderOrder = renderOrder || 0;
      mesh.castShadow = !!castShadow;
    }
  }

  function restoreWreckPresentation(replay: PlaybackBundle): void {
    const rewreck = replay.rewreck;
    const visual = replay.snap.targetEnt?.visual;
    if (!rewreck || !visual) return;
    // (2026-11-02 audit F10) a restaged victim whose turret its authority held is declared held again before the
    // re-wreck, at the pose it had: no local body is thrown and settled where the authority's collision turret is not
    // (a wreck the replay never lifted keeps its own turret); (round 2 U32) never once it respawned during the replay
    // (a network battle keeps applying frames): its tracks and plates are the new life's too
    if (!restoreKillcamWreck(visual, rewreck, replay.snap.targetEnt?.combat)) return;
    if (visual.setTrackState) {
      for (const module of rewreck.brokenTracks) visual.setTrackState(module, true);
    }
    if (visual.stripEra) {
      for (const plate of rewreck.eraSpent) visual.stripEra(plate);
    }
  }

  function restoreAttackerPresentation(replay: PlaybackBundle): void {
    const attacker = replay.snap.attackerEnt;
    if (!replay.attackerPoseState || !attacker?.visual || !attacker.state) return;
    const visual = attacker.visual;
    visual.syncFromState(attacker.state, 0);
    // (2026-11-02 audit F10) re-wrecked from its receipt, as the victim is: its cook-off look and its authority's turret
    // pose (it was always a plain wreck whose turret a local body threw and settled by its seat)
    const wreck = replay.attackerRestore?.wreck;
    // (round 2 U32) an attacker that respawned during the replay stays alive (its presentation reset it then)
    if (wreck) restoreKillcamWreck(visual, wreck, attacker.combat);
    if (replay.attackerRestore && !replay.attackerRestore.wasVisible && visual.setVisible) {
      visual.setVisible(false);
    }
  }

  function releaseReplayScene(replay: PlaybackBundle): void {
    if (replay.fxHidden) {
      for (const child of replay.fxHidden) child.visible = true;
    }
    if (replay.vegGroup) replay.vegGroup.visible = replay.vegWasVisible;
    if (replay.dimmedLights) {
      for (const [light, intensity] of replay.dimmedLights) light.intensity = intensity;
    }
    for (const light of kcLights) light.intensity = 0;
    for (const disposable of replay.disposables) disposable.dispose();
    scene.remove(replay.group);
    replay.group.clear();
  }

  function publishReplayCompletion(
    runCallback: boolean,
    done: (() => void) | null,
    wasDeathView: boolean,
  ): void {
    // (round 3 A9) the done edge is emitted whatever the callbacks do: the input owner tells its listeners (the report
    // gate) only on an edge, and a throw in onDone or the spectate handover dropped it, so the gate waited for its 16 s
    // watchdog. It still comes after them, so the integration end-overlay exists when the report renders. Every step
    // runs and the first error is rethrown after the edge (review r1: nested finallys kept the last one instead).
    let failure: unknown = null;
    const step = (run: () => void): void => {
      try { run(); } catch (error) { failure ??= error; }
    };
    step(() => { if (runCallback && done) done(); });
    step(() => { if (runCallback && wasDeathView) spectate.maybeStart(); });
    step(() => { if (busRef) busRef.emit('killcam:done', {}); });
    if (failure !== null) throw failure;
  }

  function teardown(runCallback: boolean): void {
    if (!active) return;
    // the live aircraft and the world's markers are the world's again
    killcamStage.strike = null;
    killcamStage.live = false;
    window.removeEventListener('keydown', onReplayKey, true);
    window.removeEventListener('pointerdown', onReplayPointer, true);
    const replay = pb;
    // (round 3 A9) every release step runs even when an earlier one throws (a disposed visual), and the transition below
    // always happens: `active` clears and killcam:done is emitted. The first error is rethrown after it.
    let failure: unknown = null;
    const step = (run: () => void): void => {
      try { run(); } catch (error) { failure ??= error; }
    };
    if (replay) {
      step(restoreReplayFx);
      step(() => {
        restoreGhostPresentation(replay);
        // PRE-WRECK RESTAGE release: re-apply the wreck look the replay
        // temporarily lifted (must run AFTER the ghost-material restore above —
        // setDestroyed lazily captures current materials for the rematch
        // restore, and it must capture the LIVE ones, never the ghost).
        // Settled pose + cooled embers: by replay end the destruction is old.
        // killcam r3: after an own-death FINALE the visual is ALREADY destroyed
        // (the beat just wrecked it from t=0), so setDestroyed no-ops and the
        // wreck hands back mid-arc with hot embers — which is the honest look
        // for a tank the player watched detonate one second ago; the resumed
        // live sync loop settles and cools it from there. The track/ERA
        // re-application below runs on both paths.
        restoreWreckPresentation(replay);
      });
      // Release the temporary shot-time killer pose back to its authoritative
      // live state. Mid-battle death replays may hand control to spectate, so
      // leaving the shooter restaged would otherwise create a visual desync.
      step(() => restoreAttackerPresentation(replay));
      step(() => releaseReplayScene(replay));
    }
    // Every transition class and the CSS HUD veil are stripped even if a
    // later cancel sees an already-inactive controller.
    step(resetDomPresentation);
    const done = replay?.onDone ?? null;
    const wasDeathView = replay?.isDeathView ?? false;
    pb = null!;
    active = false;
    staged = false;
    // a replay staged with the Garage's lights up (shot tooling) gives its lights back to the Garage's set
    step(() => showLightPool(deps.battleLightsActive?.() ?? true));
    // ALLY SPECTATE (killcam_endscreen r1): after the DEATH replay hands the
    // screen back — battle still live, allies still standing — land in the
    // spectate chase instead of the static wreck orbit the integration
    // onDone just started (rig.startSpectate overrides rig.startDeathCam).
    // No-op when the battle is decided, the player lives, or no ally does.
    // REPORT GATE: release — emitted on natural finish, skip AND cancel alike
    // so a buffered battle report can never be lost with the replay. Emitted
    // AFTER onDone so the integration end-overlay (.cot-end) already exists
    // when shotInfo's report renders and pins its footer to it.
    try {
      publishReplayCompletion(runCallback, done, wasDeathView);
    } catch (error) {
      failure ??= error;
    }
    if (failure !== null) throw failure;
  }

  // ===========================================================================
  // ALLY SPECTATOR MODE (killcam_endscreen r1)
  // ===========================================================================
  // Entered ONLY from the death-replay exit path above: the player is dead,
  // the battle continues, and living allies remain. The camera work lives in
  // the rig (rig.startSpectate / setSpectateTarget / spectateLook /
  // spectateZoom — eased blends, damped free orbit, collision pull-in); this
  // controller owns target selection, cycling input (←/→ or A/D), the FREE
  // CURSOR ORBIT + wheel zoom (killcam r2 — no button hold, see onMove),
  // auto-advance when the spectated ally dies, and the bus announcements
  // hud.ts renders the spectate bar from ('spectate:begin/change/end' —
  // additive events, no main.ts wiring).
  // Battle state comes from the composition root's injected getter. The old
  // diagnostics-only window.__DEBUG.game dependency made this silently fail
  // in production builds, so no spectator target or bar could ever appear.
  const spectate = (() => {
    let on = false;
    let observerAllTeams = false;
    let curId: string | null = null;
    let pollId: ReturnType<typeof setInterval> | null = null;
    let advanceTimer: ReturnType<typeof setTimeout> | null = null;
    let lastX: number | null = null; // clientX/Y fallback deltas (movementX preferred)
    let lastY: number | null = null;
    const gameRef = (): KillcamGame | null => {
      try { return getGame ? getGame() : null; } catch (_) { return null; }
    };
    const livingAllies = (): KillcamEntity[] => {
      const g = gameRef();
      if (!g || !Array.isArray(g.tanks)) return [];
      return g.tanks.filter((t) => t && (observerAllTeams || (!t.isPlayer && t.team !== 'enemy'))
        && t.combat && !t.combat.destroyed && t.state && t.visual);
    };
    const entById = (id: string): KillcamEntity | null => {
      const g = gameRef();
      return g && g.tankById ? g.tankById.get(id) || null : null;
    };
    /**
     * (death-flow-275; Kevin 2026-11-22: "be able to land on yoursel (your dead tank) lol") The player's own wreck is a
     * stop of the cycle, its first: the view after the kill cam opens on it, and A / D or Q / E step on to the living
     * allies and back round to it. Never an observer's (no tank of its own), never the gunship's (no hull on the ground).
     */
    const ownWreck = (): KillcamEntity | null => {
      if (observerAllTeams) return null;
      const player = getPlayer() as KillcamEntity | null;
      if (!player || !player.combat?.destroyed || !player.state || !player.visual) return null;
      return (player as { aerial?: { kind?: string } | null }).aerial?.kind === 'gunship' ? null : player;
    };
    /** Who may be watched, in the stepping order: the player's own wreck first, then the living allies. With no ally
     *  alive there is nothing to step to: the death orbit holds the wreck (rig.startDeathCam), as it did. */
    const targets = (): KillcamEntity[] => {
      const allies = livingAllies();
      const wreck = allies.length ? ownWreck() : null;
      return wreck ? [wreck, ...allies] : allies;
    };
    function announce(kind: 'begin' | 'change', ent: KillcamEntity, list: KillcamEntity[]): void {
      if (!busRef || !ent) return;
      busRef.emit(`spectate:${kind}`, {
        id: ent.id,
        name: ent.displayName || null,
        vehicle: ent.spec ? ent.spec.name : String(ent.id),
        specId: ent.specId || null,
        count: list.length,
        index: Math.max(1, list.findIndex((candidate) => candidate.id === ent.id) + 1),
        allTeams: observerAllTeams,
        // (who may be watched, in the stepping order: the bar's picker of allies, spectatorSwitcher.ts)
        allies: list.map((candidate) => candidate.id),
      });
    }
    function retarget(ent: KillcamEntity, list: KillcamEntity[], first: boolean): void {
      curId = ent.id;
      if (first) rig.startSpectate(ent);
      else rig.setSpectateTarget(ent);
      announce(first ? 'begin' : 'change', ent, list);
    }
    function cycle(dir = 1): void {
      if (!on || isBattleEntryCovered()) return;
      const list = targets();
      if (!list.length) { stop(true); return; }
      let i = list.findIndex((t) => t.id === curId);
      if (i < 0) i = 0; // current target died — dir picks the neighbour
      else i = ((i + dir) % list.length + list.length) % list.length;
      retarget(list[i], list, false);
    }
    /** Watch the ally `id` (the bar's picker of allies); nothing when it has left the living list. */
    function select(id: string): void {
      if (!on || isBattleEntryCovered() || id === curId) return;
      const list = targets();
      const ent = list.find((t) => t.id === id);
      if (ent) retarget(ent, list, false);
    }
    function onKey(e: KeyboardEvent): void {
      if (!on || e.repeat || isTypingTarget(e)) return;
      // (death-flow-275; Kevin 2026-11-22: "use a and d and q and e") A / Q step back and D / E on, through the one list
      // (the own wreck, then the living allies), as Watch's Q / E step; the arrows too. A dead crew drives nothing, so the
      // movement keys are free here.
      if (e.code === 'ArrowRight' || e.code === 'KeyE' || e.code === 'KeyD') cycle(1);
      else if (e.code === 'ArrowLeft' || e.code === 'KeyQ' || e.code === 'KeyA') cycle(-1);
    }
    /** A pad's shoulders and d-pad step the same list (LB / left back, RB / right on), on the press's edge: read every
     *  PAD_POLL_MS while spectating (the killcam's frame runs only through a replay). */
    let padHeld = 0;
    let padPoll: ReturnType<typeof setInterval> | null = null;
    function pollPad(): void {
      if (!on) { padHeld = 0; return; }
      const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null;
      let held = 0;
      if (pads) for (const pad of pads) {
        if (!pad) continue;
        if (pad.buttons[4]?.pressed || pad.buttons[14]?.pressed) held |= 1;
        if (pad.buttons[5]?.pressed || pad.buttons[15]?.pressed) held |= 2;
      }
      const pressed = held & ~padHeld;
      padHeld = held;
      if (pressed & 1) cycle(-1);
      else if (pressed & 2) cycle(1);
    }
    // FREE CURSOR ORBIT (killcam r2, owner: "when were spectating be able to
    // look around tanks using cursor"): moving the mouse orbits the camera
    // around the spectated tank — no button hold. Spectating has no gun to
    // aim, so every mouse motion is free look: full 360° yaw, the rig clamps
    // pitch and eases both (chase free-look feel). movementX/Y works locked
    // AND unlocked (a canvas click mid-spectate re-grabs pointer lock —
    // main.ts battle mousedown — and client deltas die with the cursor);
    // client-delta fallback covers browsers without movement fields.
    function onMove(e: MouseEvent): void {
      if (!on) return;
      // The exact reveal camera has already been solved for covered warming.
      // Discard covered motion, including its fallback cursor delta history.
      if (isBattleEntryCovered()) {
        lastX = lastY = null;
        return;
      }
      // never orbit behind an open settings panel (the injected port; main.ts wires the live settings)
      try {
        if (isSettingsOpen()) return;
      } catch (_) { /* no settings surface — orbit freely */ }
      let dx;
      let dy;
      if (typeof e.movementX === 'number' && (e.movementX !== 0 || e.movementY !== 0
        || document.pointerLockElement)) {
        dx = e.movementX;
        dy = e.movementY;
      } else {
        dx = lastX === null ? 0 : e.clientX - lastX;
        dy = lastY === null ? 0 : e.clientY - lastY;
      }
      lastX = e.clientX;
      lastY = e.clientY;
      if (dx || dy) rig.spectateLook(dx, dy);
    }
    // wheel zooms the orbit (chase-cam grammar; the rig clamps + eases)
    const wheelNotcher = createWheelNotcher();
    function onWheel(e: WheelEvent): void {
      if (!on || isBattleEntryCovered() || !e.deltaY || !rig.spectateZoom) return;
      // notches of travel, not events (wheelNotches.ts): a trackpad scroll or pinch eases the orbit
      const notches = wheelNotcher.push(e);
      for (let remaining = Math.min(Math.abs(notches), 3); remaining > 0; remaining--) rig.spectateZoom(notches > 0 ? 1 : -1);
    }
    function watchTarget(): void {
      if (!on) return;
      const cur = curId != null ? entById(curId) : null;
      // the player's own wreck is watched as a wreck: the view stays on it until a key steps on
      const ownStop = !!cur && cur === ownWreck();
      const dead = !ownStop && (!cur || !cur.combat || cur.combat.destroyed);
      if (dead && advanceTimer === null) {
        // let the ally's death read for a beat, then glide to the next
        advanceTimer = setTimeout(() => {
          advanceTimer = null;
          if (on) cycle(1); // cycle() re-resolves the living list / stops
        }, 900);
      }
    }
    function start(): boolean {
      const list = targets();
      if (!list.length) return false;
      on = true;
      lastX = lastY = null;
      retarget(list[0], list, true);
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('mousemove', onMove, true);
      window.addEventListener('wheel', onWheel, { passive: true, capture: true });
      pollId = setInterval(watchTarget, 400);
      padPoll = setInterval(pollPad, PAD_POLL_MS);
      return true;
    }
    function stop(emitEnd = false): void {
      if (!on) return;
      on = false;
      observerAllTeams = false;
      curId = null;
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('wheel', onWheel, { capture: true });
      if (pollId !== null) { clearInterval(pollId); pollId = null; }
      if (advanceTimer !== null) { clearTimeout(advanceTimer); advanceTimer = null; }
      padHeld = 0;
      if (padPoll !== null) { clearInterval(padPoll); padPoll = null; }
      if (rig.stopSpectate) rig.stopSpectate();
      if (emitEnd && busRef) busRef.emit('spectate:end', {});
    }
    return {
      /** Enter spectate iff dead player + live battle (the own wreck is always a stop; the living allies after it). */
      maybeStart() {
        if (on) return false;
        observerAllTeams = false;
        const g = gameRef();
        const p = getPlayer();
        if (!g || g.result || g.phase !== 'battle') return false;
        if (!p || !p.combat || !p.combat.destroyed) return false;
        // RESPAWN (owner 2026-09-15): a mode that revives the player never hands the camera to the
        // ally chase and its garage bar — the HUD counts the revive down and the player is back in.
        if ((g as { ruleset?: { respawnS?: number | null } | null }).ruleset?.respawnS != null) return false;
        return start();
      },
      /** Enter lobby observer mode without requiring an owned/dead tank. */
      startObserver() {
        if (on) return false;
        observerAllTeams = true;
        if (start()) return true;
        observerAllTeams = false;
        return false;
      },
      stop,
      cycle,
      select,
      get active() { return on; },
      /** The lobby observer's chase (startObserver): the seat's camera, never a dead seat's ally chase. */
      get observing() { return on && observerAllTeams; },
      get targetId() { return on ? curId : null; },
    };
  })();

  return api;
}
