import type { Object3D } from 'three';
import { clearJuggernautVisual, hasGarageTankEnergyVisual } from './juggernautVisual.ts';
import { disarmSwordBlade } from './swordBladeVisual.ts';
import { transitionBattleCountdown } from './preBattleCountdown.ts';
import type { RuntimeValue } from '../runtimeTypes.ts';
/**
 * End every battle-owned presentation lifetime before a resident player tank
 * is reused by the garage. Combat FX owns meshes parented to the tank (impact
 * decals) as well as world-space particles, lights, tracers, prints and
 * timers, while the tank visual owns articulation, damage and LOD state.
 * Reset both owners at the same phase boundary so neither can leak into the
 * showroom.
 *
 */
interface LifecycleVisual {
  root?: Object3D;
  resetForGaragePresentation?(): void;
  resetDestroyed?(): void;
  setVisible?(visible: boolean): void;
  dispose?(): void;
}

interface LifecycleInput {
  throttle: number;
  steer: number;
  brake: boolean;
  fire: boolean;
  aimLocked: boolean;
  shellSlot: number;
  aimPoint?: { set?(x: number, y: number, z: number): RuntimeValue };
}

interface LifecycleEntity<Visual extends LifecycleVisual = LifecycleVisual> {
  visual: Visual | null;
  state?: RuntimeValue;
  combat?: RuntimeValue;
  specialAction?: RuntimeValue;
  equip?: RuntimeValue;
  ai?: RuntimeValue;
  aiCtl?: RuntimeValue;
  team: string;
  isPlayer: boolean;
  rigidGear?: boolean;
  _destroyedAnnounced?: boolean;
  _openingRoute?: RuntimeValue;
  _lastImpactT?: number;
  _reloadEvent?: RuntimeValue;
  _soloRenderPose?: RuntimeValue;
  _spotFade?: number;
  _fxAcc?: number;
  _dustTravelAcc?: number;
  input?: LifecycleInput | null;
}

interface BattleExitState<Visual extends LifecycleVisual = LifecycleVisual> {
  allTanks?: LifecycleEntity<Visual>[];
  tanks: RuntimeValue[];
  shells: RuntimeValue[];
  player: RuntimeValue | null;
  spotting: RuntimeValue | null;
  result: RuntimeValue | null;
  resultReason: RuntimeValue | null;
  resultTimeS?: number | null;
  preBattleS: number;
  timeS: number;
  fireTickAcc: number;
  nextShellId: number;
  openingRouteJobs?: RuntimeValue[];
  /** The battle's Jev commander (game/jevCommander.ts), when the battle had one. */
  jev?: { dispose(): void } | null;
  _jevView?: RuntimeValue | null;
  /** The battle's crush press ledger (sim/crushPress.ts) and ram pair cooldowns (state.ts), keyed by its world records and hulls. */
  _crushPress?: RuntimeValue | null;
  _ramPairT?: Map<string, number>;
  /** The battle's world bindings (state.ts setupBattle): its obstacle query and the world it was made for, the hulls'
   *  support field on it, the bots' navigation grid and its wreck footprints. */
  _obstacleQuery?: RuntimeValue | null;
  _obstacleWorld?: RuntimeValue | null;
  _supportField?: RuntimeValue | null;
  _botNavigation?: RuntimeValue | null;
  _navigationWrecks?: RuntimeValue[];
  _navigationWreckTicks?: number;
  /** The battle's destruction match (over the world's obstacles, colliders and ground) and its per-step ledgers, the
   *  wreck turrets' physics world, the proving range and its presentation, the smoke screens, a training battle's
   *  scene state (state.ts setupBattle, resetBattleSession). */
  _destruction?: RuntimeValue | null;
  _destructionBlasts?: RuntimeValue[];
  _destructionEvents?: RuntimeValue[];
  _destructionBreaches?: RuntimeValue[];
  _destructionCraters?: RuntimeValue[];
  _fortified?: RuntimeValue | null;
  _fireCredit?: RuntimeValue | null;
  _recentDamage?: RuntimeValue | null;
  /** Sword Tanks' stranded hulls scuttled in a step, announced as it returns (state.ts stepMatchMode). */
  _strandedDeaths?: unknown[];
  _wreckTurrets?: RuntimeValue | null;
  _provingRange?: RuntimeValue | null;
  _provingPresentation?: RuntimeValue | null;
  auxiliarySmokeScreens?: RuntimeValue[];
  _trainingCues?: RuntimeValue;
  _trainingGunYaw?: RuntimeValue;
  _trainingArcSince?: RuntimeValue;
  _trainingSeenSince?: RuntimeValue;
  _trainingFightOn?: boolean;
  _trainingCheckpoint?: RuntimeValue | null;
  _trainingParked?: RuntimeValue;
  /** A watched battle's seat ledger: its parked controllers by hull id (game/watchSeat.ts). */
  watch?: RuntimeValue | null;
}

export function resetBattleTankForGarage({
  fx,
  visual = null,
}: {
  fx: { resetAll(): void };
  visual?: LifecycleVisual | null;
}): void {
  if (!fx || typeof fx.resetAll !== 'function') {
    throw new TypeError('garage lifecycle requires an FX reset owner');
  }

  // Run this first: impact decals are children of the battle visual. They
  // must detach before that visual is parked, disposed or adopted as hero.
  fx.resetAll();

  if (!visual) return;
  if (visual.root) clearJuggernautVisual(visual.root);
  // Sword Tanks (sword-tanks-281): the blade off, the barrel back, before the pedestal shows the hull
  if (visual.root) disarmSwordBlade(visual.root);
  if (typeof visual.resetForGaragePresentation === 'function') {
    visual.resetForGaragePresentation();
  } else if (typeof visual.resetDestroyed === 'function') {
    // Compatibility for non-procedural/diagnostic visuals that predate the
    // complete showroom lifecycle API.
    visual.resetDestroyed();
  }
  // Repair can restore materials captured while the boss effect was active,
  // even if death already disposed that effect. Details are reattached now.
  if (visual.root) clearJuggernautVisual(visual.root, true);
}

/**
 * Tear down a completed battle after its clean player visual has optionally
 * transferred into the garage pedestal cache. The roster records themselves
 * remain reusable, but no simulation, damage, AI, shell or presentation state
 * survives the phase boundary.
 *
 */
export function clearBattleAfterExit<Visual extends LifecycleVisual>({
  game,
  preservedVisual = null,
  visualPool = null,
}: {
  game: BattleExitState<Visual>;
  preservedVisual?: Visual | null;
  visualPool?: { release(visual: Visual): boolean } | null;
}): void {
  if (!game) throw new TypeError('garage lifecycle requires battle state');

  for (const entity of game.allTanks || []) {
    const visual = entity.visual;
    // (transitions-249) the hero the Garage just adopted keeps the dormant Garage skin its adoption installed: clearing it
    // here left the Garage's first frames drawing the battle paint, every program linked again under the Garage lights
    if (visual?.root && !(visual === preservedVisual && hasGarageTankEnergyVisual(visual.root))) {
      clearJuggernautVisual(visual.root);
    }
    // A successfully adopted player visual is now garage-owned. Sever its
    // entity reference without disposing the scene graph the pedestal cache
    // just acquired. Every other actor releases its visual to the detached
    // clean pool or disposes it; no actor ownership survives.
    if (visual && visual !== preservedVisual) {
      if (visualPool?.release) {
        visualPool.release(visual);
        // (mode-sheen-perf-243) the pool's repair puts back the materials a wreck captured: in a mode that lights
        // tanks those are the energy skins every tank wore (a skin outlives a kill), unwrapped here as the Garage does
        if (visual.root) clearJuggernautVisual(visual.root, true);
      } else {
        visual.setVisible?.(false);
        visual.dispose?.();
      }
    }
    entity.visual = null;
    entity.state = null;
    entity.combat = null;
    entity.specialAction = null;
    entity.equip = null;
    entity.ai = null;
    entity.aiCtl = null;
    entity.team = 'enemy';
    entity.isPlayer = false;
    entity.rigidGear = false;
    entity._destroyedAnnounced = false;
    entity._openingRoute = null;
    entity._lastImpactT = -1;
    entity._reloadEvent = null;
    entity._soloRenderPose = null;
    entity._spotFade = undefined;
    entity._fxAcc = 0;
    entity._dustTravelAcc = 0;
    if (entity.input) {
      entity.input.throttle = 0;
      entity.input.steer = 0;
      entity.input.brake = false;
      entity.input.fire = false;
      entity.input.aimLocked = false;
      entity.input.shellSlot = 0;
      entity.input.aimPoint?.set?.(0, 0, 0);
    }
  }

  game.tanks.length = 0;
  game.shells.length = 0;
  game.player = null;
  game.spotting = null;
  game.result = null;
  game.resultReason = null;
  game.resultTimeS = null; // (2026-11-02 audit F1 review) the verdict's time leaves with its battle
  transitionBattleCountdown(game, 'clear'); // (2026-11-02 audit F1) the countdown's one writer
  game.timeS = 0;
  game.fireTickAcc = 0;
  game.nextShellId = 1;
  game.openingRouteJobs?.splice(0);
  // a quit or a finished battle leaves no Jev commander behind: its in-flight requests abort and late answers land
  // nowhere (2026-11-02 audit M6; the next battle's setup disposed it before, long after the Garage return)
  game.jev?.dispose();
  game.jev = null;
  game._jevView = null;
  // the battle's own ledgers leave with it (round 2 U13): the press held the last battle's obstacle records and hulls
  // through the Garage until the next battle's reset
  game._crushPress = null;
  game._ramPairT?.clear();
  // (roster-growth-279) the battle's world bindings leave with it: _obstacleWorld kept the last battle's world reachable
  // through the Garage after the desktop release dropped it (a heap snapshot's retainer path, Window > game >
  // _obstacleWorld), so its JS side (collapse models, CPU geometry, canvases) stood beside the next battle's build. The
  // next setupBattle binds all of them again before its first step.
  game._obstacleQuery = null;
  game._obstacleWorld = null;
  game._supportField = null;
  game._botNavigation = null;
  game._navigationWrecks = [];
  game._navigationWreckTicks = 0;
  // the class closed (Main 2026-11-28): every field the battle's setup assigns is cleared here (or by clearMatchSession)
  // or named in battleExitCensus.selftest.mjs's KEPT with why it may stay; the census fails a new one with neither
  game._destruction = null;
  game._destructionBlasts = [];
  game._destructionEvents = [];
  game._destructionBreaches = [];
  game._destructionCraters = [];
  game._fortified = null;
  game._fireCredit = null;
  game._recentDamage = null;
  // Sword Tanks' queue of the step's stranded scuttles (sword-tanks-281): none carries into the Garage
  if (game._strandedDeaths) game._strandedDeaths.length = 0;
  game._wreckTurrets = null;
  game._provingRange = null;
  game._provingPresentation = null;
  game.auxiliarySmokeScreens = [];
  game._trainingCues = undefined;
  game._trainingGunYaw = undefined;
  game._trainingArcSince = undefined;
  game._trainingSeenSince = undefined;
  game._trainingFightOn = false;
  game._trainingCheckpoint = null;
  game._trainingParked = undefined;
  game.watch = null; // its parked controllers (watchController.stop clears it when a watch ends; a battle exit does too)
}
