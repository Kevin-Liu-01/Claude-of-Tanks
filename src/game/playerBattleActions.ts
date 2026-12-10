import { endStrikeView, strikeView, type AirStrikeKind } from './strikeViewState.ts';
import { onLifeStart } from './lifeScope.ts';
import type { AirSupportView, StrikeRefusal } from './strikeOrder.ts';
import type { RuntimeValue } from '../runtimeTypes.ts';
import { couchSeatsActive, type EventBus } from './stateCore.ts';
import type { BattleClientAccess } from './battleClientAccess.ts';
import type { ActionId } from './input.ts';
import {
  BATTLE_CONSUMABLES_EVENT, battleConsumableGate, consumableSpecFor, loadConsumables,
} from './consumableLoadout.ts';

export interface ShellCard {
  name: string;
  type: string;
  dmg: number;
  penLabel: string;
  count: number;
  /** round 32: the ruleset carries unlimited rounds (Turbo Ball) — the HUD prints ∞. Per entity (critic r3): the
   * AC-130 refills only the gunship, so an escort's cards carry no mark (sim/matchRuleset rulesetUnlimitedFor). */
  unlimited?: boolean;
}

type ActionRules = Pick<BattleClientAccess,
  | 'selectShell'
  | 'repairAllModules'
  | 'magazineReloadDenialReason'
  | 'startMagazineReload'
  | 'activateSpecialAction'
  | 'guidedMissileSlot'
  | 'specialActionKind'
  | 'hasAmmunition'
  | 'shellAmmunitionCapacity'
  | 'hasConsumableRule'
  | 'useSoloConsumable'
  | 'requestTankSelfRight'
  | 'requestTankJump'
  | 'pressSelfRight'
  | 'requestHullTurbo'
  | 'requestHullAirSpin'
  | 'rulesetUnlimitedFor'
>;
type ActionCombat = Parameters<ActionRules['selectShell']>[0];
type ActionSpec = NonNullable<Parameters<ActionRules['selectShell']>[2]>;
type ActionShell = NonNullable<ActionSpec['gun']['shells']>[number] & {
  count?: number | null;
};
type ActionSpecialEntity = NonNullable<Parameters<ActionRules['activateSpecialAction']>[0]>;
type ActionState = NonNullable<Parameters<ActionRules['requestTankSelfRight']>[0]> &
  NonNullable<ActionSpecialEntity['state']>;

interface BattleActionSpec extends ActionSpec {
  gun: ActionSpec['gun'] & { shells: ActionShell[] };
}

interface BattleActionEntity extends Omit<
  ActionSpecialEntity,
  'id' | 'spec' | 'combat' | 'input' | 'state'
> {
  id: string;
  spec: BattleActionSpec;
  combat: ActionCombat | null;
  state: ActionState | null;
  input: { shellSlot: number; auxiliaryBits?: number; actionBits?: number; throttle?: number; steer?: number };
  /** Ruleset jump launch stamped by the mode controller (Turbo Ball); null elsewhere. */
  modeJumpMps?: number | null;
  /** Turbo and the air spin (turbo-spin-275; sim/modeMoves.ts TurboHull), stamped with the jump. */
  modeTurbo?: Parameters<ActionRules['requestHullTurbo']>[0]['modeTurbo'];
  modeAirSpin?: Parameters<ActionRules['requestHullAirSpin']>[0]['modeAirSpin'];
  turboReadyS?: number;
  airSpinReadyS?: number;
  /** Ruleset gravity stamped by the mode controller: the rocket boost's ceiling reads it. */
  modeGravityScale?: number;
  /** Drone and AC-130 modes: the gunship this entity is (sim/aerialCombat); unlimited rounds are the gunship's only. */
  aerial?: { readonly kind?: string; readonly active?: boolean } | null;
}

interface BattleActionGame<TEntity extends BattleActionEntity> {
  phase: string;
  timeS: number;
  player: TEntity | null;
  /** The ruleset in force (sim/matchRuleset.ts); Turbo Ball switches consumables off; Air Support carries its call-ins. */
  ruleset?: { consumables: boolean; ammo?: string; aerial?: string | null; airSupport?: object | null; couch?: object | null;
    sword?: object | null } | null;
  /** A couch battle (game/couchSeats.ts): phones drive every seat through the input stage, the page's keys no tank, while
   *  that battle runs (stateCore.ts couchSeatsActive). */
  couch?: object | null;
  /** The mode's view for the player (Air Support: its ledger, its refusals and the strikes; sim/airSupport.ts). */
  matchModeState?: { air?: AirSupportView | null } | object | null;
}

interface ActionInput {
  /** The listener hears the code that pressed it (a key, a mouse button, Pad<n>). */
  onAction(actionId: ActionId, listener: (code?: string) => void): () => void;
  /** Whether an action's key is held now (the scuttle's hold, death-flow-275). */
  isDown?(actionId: ActionId): boolean;
  /** Round 30: the armour-overlay key flips the live setting; optional so fixtures without settings still work. */
  getSettings?(): { armorAimOverlay: boolean };
  setSetting?(key: 'armorAimOverlay', value: boolean): void;
}

interface NetworkActionPort {
  isActive(): boolean;
  queueConsumable(slot: number): void;
  queueAction(action: 'reloadMagazine' | 'specialAction' | 'selfRight' | 'turbo' | 'airSpin' | 'smoke' | 'lights' | 'roofGun' | 'lightsOff' | 'drone' | 'supplyAmmo' | 'supplyHeal' | 'strikeRecon' | 'strikeArtillery' | 'strikeStrafe' | 'strikeBomb' | 'strikeMissile' | 'strikeGunship' | 'scuttle' | 'swordLight' | 'swordHeavy'): void;
}

interface PlayerBattleActionsOptions<TEntity extends BattleActionEntity> {
  game: BattleActionGame<TEntity>;
  bus: EventBus;
  input: ActionInput;
  rules: ActionRules;
  network: NetworkActionPort;
  /** Air Support's call-ins in the strip's order (sim/matchRuleset.ts AIR_STRIKE_KINDS) and each one's action bit
   *  (sim/playerActions.ts AIR_STRIKE_BITS): ports, so the policy stays free of the sim. */
  strikes: { readonly kinds: readonly AirStrikeKind[]; bit(kind: AirStrikeKind): number;
    /** Why a call of `kind` at a mark `rangeM` out would be refused now (sim/strikeCall.ts strikeCallBlocker; null: it
     *  would be taken). */
    blocker(air: AirSupportView | null, kind: AirStrikeKind, rangeM: number): StrikeRefusal | null };
  isSettingsOpen(): boolean;
  /** (death-flow-275 R7) The scuttle: its action bit (sim/playerActions.ts SCUTTLE) and how long its key is held
   *  (sim/matchRuleset.ts SCUTTLE_HOLD_S): a port, so the policy stays free of the sim. Absent: no scuttle. */
  scuttle?: { readonly bit: number; readonly holdS: number };
  /** Sword Tanks (sword-combos-283): the light and heavy attacks' action bits (sim/playerActions.ts SWORD_LIGHT,
   *  SWORD_HEAVY) and the lean the drive holds (sim/swordMoves.ts swordLean over the battle's rules, the step's own
   *  read): ports, so the policy stays free of the sim. Absent: the mode's clicks do nothing. */
  sword?: { readonly light: number; readonly heavy: number; lean(throttle: number, steer: number): number };
  /** A simulation write the handlers make outside `rules`, for the battle's recording (game/replay/seatActions.ts). */
  recordSeatWrite?(kind: string, args: number[]): void;
}

export interface PlayerBattleActions {
  readonly shellCards: ShellCard[];
  setTank(spec: BattleActionSpec): ShellCard[];
  hasAmmo(slot: number): boolean;
  resetConsumables(): void;
  dispose(): void;
}

const SHELL_ACTIONS = ['shell1', 'shell2', 'shell3'] as const;
/** The multiplayer command lane's name for each call-in (mp/presentation/controlSampler.ts NAMED_ACTION_BITS). */
const STRIKE_ACTION_NAMES = Object.freeze({
  recon: 'strikeRecon', artillery: 'strikeArtillery', strafe: 'strikeStrafe', bomb: 'strikeBomb', missile: 'strikeMissile', gunship: 'strikeGunship',
} as const satisfies Record<AirStrikeKind, string>);
const CONSUMABLE_ACTIONS = ['consumable1', 'consumable2', 'consumable3'] as const;

function hasLiveCombat<TEntity extends BattleActionEntity>(
  player: TEntity | null,
): player is TEntity & { combat: ActionCombat } {
  return !!player?.combat && !player.combat.destroyed;
}

/**
 * Own the player's ammunition, consumables, and action routing.
 *
 * The module is intentionally DOM- and Three-free. Local simulation rules and
 * the multiplayer command lane are ports, so the same public interface can be
 * exercised in Node without importing the battle renderer or authority.
 */
export function createPlayerBattleActions<TEntity extends BattleActionEntity>({
  game,
  bus,
  input,
  rules,
  network,
  strikes,
  isSettingsOpen,
  scuttle = undefined,
  sword = undefined,
  recordSeatWrite,
}: PlayerBattleActionsOptions<TEntity>): PlayerBattleActions {
  if (!game || !bus || !input || !rules || !network || !strikes
      || typeof isSettingsOpen !== 'function') {
    throw new TypeError('player battle actions require game, bus, input, rules, network and strikes ports');
  }

  const shellCards: ShellCard[] = [];
  let lastShells: ActionShell[] | null = null;
  /** The tank setTank last named: its loadout is what the tray shows. */
  let lastSpec: { id?: string; era?: string; role?: string } | null = null;
  const disposeCallbacks: Array<() => void> = [];
  const listen = (event: string, listener: (payload: RuntimeValue) => void): void => {
    disposeCallbacks.push(bus.on(event, listener));
  };
  const onAction = (action: ActionId, listener: (code?: string) => void): void => {
    disposeCallbacks.push(input.onAction(action, listener));
  };

  /** The last cannon round the player was on (the ATGM toggle returns to it), or -1 before any selection. */
  let atgmReturnSlot = -1;
  /** The round the player asked for. On a network client every snapshot row rewrites combat.shellSlot with the
   * authority's slot, which lags a pick still on its way, while input.shellSlot keeps the pick until the authority moves
   * (mp/presentation/battlePresentation.ts): the toggle and its return slot read the pick, as the HUD's tile did. */
  const requestedShellSlot = (player: { combat: ActionCombat; input?: { shellSlot?: number } | null }): number =>
    player.input?.shellSlot ?? player.combat.shellSlot;
  const battleInputAllowed = (): boolean =>
    game.phase === 'battle' && !couchSeatsActive(game) && !isSettingsOpen();
  const livePlayer = (): (TEntity & { combat: ActionCombat }) | null => {
    // a couch battle's player is seat 1's tank: its phone acts for it, never a key or a HUD button on the shared screen
    if (couchSeatsActive(game)) return null;
    const player = game.player;
    return hasLiveCombat(player) ? player : null;
  };
  /** The local entity's rounds are unlimited (the ruleset's mark, per entity: matchRuleset rulesetUnlimitedFor). */
  const unlimitedCards = (): boolean => rules.rulesetUnlimitedFor(game.ruleset, game.player);
  const syncShellCards = (): void => {
    const combat = game.player?.combat;
    if (!combat || !Array.isArray(combat.ammo)) return;
    const unlimited = unlimitedCards();
    const shells = game.player?.spec.gun.shells;
    if (shells && shells !== lastShells) {
      lastShells = shells; shellCards.length = 0;
      for (const shell of shells) shellCards.push({ name: shell.name, type: shell.guided ? 'ATGM' : shell.type,
        dmg: shell.dmg, penLabel: `${Math.round(shell.pen100Mm)} mm`, count: rules.shellAmmunitionCapacity(shell), ...(unlimited ? { unlimited: true } : {}) });
    }
    for (let slot = 0; slot < shellCards.length; slot++) {
      shellCards[slot].count = Math.max(0, Math.floor(combat.ammo[slot] || 0));
      // finite loadouts carry no mark; the entity's own read can change with the seat (an AC-130 respawn)
      if (unlimited) shellCards[slot].unlimited = true;
      else if (shellCards[slot].unlimited) delete shellCards[slot].unlimited;
    }
  };

  // ---- Air Support's strike view (air-support-270): X raises the binoculars; 1-6 pick the call-in; the trigger calls it
  // at the reticle (the crew's aim point: the action bit, sim/playerActions.ts AIR_STRIKE_BITS); X, the right button
  // or Esc lowers them. A call locks the reticle a moment, then the binoculars come down.
  const strikeMode = (): boolean => !!game.ruleset?.airSupport;
  const setStrikeView = (open: boolean): void => {
    if (strikeView.open === open) return;
    strikeView.open = open;
    bus.emit('ui:strikeView', { open });
  };
  // One control seat at a time (combined-arms-276): the binoculars and a drone in flight exclude each other wherever both
  // facets are on (the ruleset's airSupport and its drone launch), Combined Arms today. With our drone aloft the
  // binoculars are refused (ui:seatBusy: a sound and the event lane's notice, aerialHud.ts); a drone press with the
  // binoculars up lowers them, then launches (the 'drone' action below). Bots hold the same seat in sim/airSupport.ts.
  const droneAloft = (player: TEntity | null): boolean => player?.aerial?.kind === 'drone' && !!player.aerial.active;
  const raiseBinoculars = (): boolean => {
    const player = battleInputAllowed() ? livePlayer() : null;
    if (!player) return false;
    if (droneAloft(player)) { bus.emit('ui:seatBusy', { seat: 'drone' }); return false; }
    setStrikeView(true);
    return true;
  };
  listen('ui:strikeViewToggle', () => {
    if (strikeView.open) setStrikeView(false);
    else if (!strikeMode() || !raiseBinoculars()) return;
    bus.emit('ui:click', {});
  });
  listen('ui:strikePick', (payload) => {
    const kind = (payload as { kind?: RuntimeValue } | null)?.kind;
    if (!strikeMode() || !strikes.kinds.includes(kind as AirStrikeKind)) return;
    // a pick raises the binoculars too: with our drone aloft it is refused, the pick with it
    if (!strikeView.open && droneAloft(livePlayer())) { bus.emit('ui:seatBusy', { seat: 'drone' }); return; }
    strikeView.kind = kind as AirStrikeKind;
    if (!strikeView.open) raiseBinoculars();
    bus.emit('ui:click', {});
  });
  // The order (game/strikeOrder.ts owns its transitions): a press the authority's own rule refuses is refused at the
  // plate with its reason; one it would take is sent, and the plate reads CALLED only once the authority took it (its
  // strike_called names our crew) or the refusal it sent back. The range is the authority's: the hull to the aim point
  // the call carries (sim/hullActions.ts strike).
  const airView = (): AirSupportView | null => (game.matchModeState as { air?: AirSupportView | null } | null | undefined)?.air ?? null;
  const markRangeM = (player: TEntity): number => {
    const aim = (player.input as { aimPoint?: { x: number; z: number } | null }).aimPoint;
    const pos = (player.state as { pos?: { x: number; z: number } } | null)?.pos;
    return aim && pos ? Math.hypot(aim.x - pos.x, aim.z - pos.z) : Number.NaN;
  };
  listen('ui:strikeCall', () => {
    const player = strikeView.open && battleInputAllowed() ? livePlayer() : null;
    if (!player) return;
    const kind = strikeView.kind;
    const blocker = strikes.blocker(airView(), kind, markRangeM(player));
    const pressed = strikeView.order.press(game.timeS, kind, blocker);
    if (pressed === 'busy') return;
    if (pressed === 'denied') {
      bus.emit('ui:strikeDenied', { kind, reason: blocker });
      // (air-support-275) the refusal's notice: the event lane's P1, your action answered (airSupportHud.ts)
      bus.emit('ui:strikeRefusal', { kind, reason: blocker });
      return;
    }
    if (network.isActive()) network.queueAction(STRIKE_ACTION_NAMES[kind]);
    else player.input.auxiliaryBits = (player.input.auxiliaryBits || 0) | strikes.bit(kind);
  });
  listen('mode:strike_called', (payload) => {
    const call = payload as { callerId?: RuntimeValue; kind?: RuntimeValue; strikeId?: RuntimeValue } | null;
    const player = game.player;
    if (!player || call?.callerId !== player.id || !strikes.kinds.includes(call.kind as AirStrikeKind)) return;
    if (strikeView.order.accepted(game.timeS, call.kind as AirStrikeKind, Number(call.strikeId))) bus.emit('ui:strikeCalled', { kind: call.kind });
  });
  listen('mode:strike_denied', (payload) => {
    // (the authority's refusal is heard by the audio engine's own listener: no second ui:strikeDenied sound here)
    const refusal = payload as { id?: RuntimeValue; kind?: RuntimeValue; reason?: RuntimeValue } | null;
    const player = game.player;
    if (!player || refusal?.id !== player.id || !strikes.kinds.includes(refusal.kind as AirStrikeKind)) return;
    strikeView.order.refused(game.timeS, refusal.kind as AirStrikeKind, String(refusal.reason) as StrikeRefusal);
    bus.emit('ui:strikeRefusal', { kind: refusal.kind, reason: refusal.reason });
  });
  // (air-support-275) an aircraft our crew brought down: the event lane's P1 notice (airSupportHud.ts)
  listen('mode:aircraft_down', (payload) => {
    const down = payload as { by?: RuntimeValue; kind?: RuntimeValue; friendly?: RuntimeValue } | null;
    const player = game.player;
    // (aircraft-solid-277) our own side's aircraft brought down by our fire is no success to announce
    if (!player || down?.by !== player.id || down.friendly === true || !strikes.kinds.includes(down.kind as AirStrikeKind)) return;
    bus.emit('ui:aircraftDowned', { kind: down.kind });
  });
  onAction('strikeView', () => bus.emit('ui:strikeViewToggle', {}));
  // Sword Tanks (sword-combos-283): no gun, so LMB is the light attack and RMB the heavy (a move the blade plays,
  // sim/swordMoves.ts; the throttle held at the press picks the thrust or the guard). The press is the step's action bit,
  // as the scuttle's: queued on the wire online, on the seat's controls offline (which a recording keeps).
  const pressSword = (heavy: boolean): void => {
    const player = battleInputAllowed() ? livePlayer() : null;
    if (!player || !sword) return;
    if (network.isActive()) {
      network.queueAction(heavy ? 'swordHeavy' : 'swordLight');
      // online the own blade swings at the press (game/swordMovePresenter.ts), the lean the drive held: 1 light, 2 heavy
      const lean = sword.lean(player.input.throttle ?? 0, player.input.steer ?? 0);
      bus.emit('ui:swordPress', { press: heavy ? 2 : 1, lean });
    } else player.input.actionBits = (player.input.actionBits ?? 0) | (heavy ? sword.heavy : sword.light);
  };
  onAction('fire', () => {
    if (strikeView.open) bus.emit('ui:strikeCall', {});
    else if (game.ruleset?.sword) pressSword(false);
  });
  onAction('freeCamera', () => {
    if (strikeView.open) setStrikeView(false);
    else if (game.ruleset?.sword) pressSword(true);
  });
  onAction('settingsMenu', () => { if (strikeView.open) setStrikeView(false); });
  listen('ui:strikeViewClose', () => setStrikeView(false));

  for (let slot = 0; slot < 3; slot++) {
    onAction(SHELL_ACTIONS[slot], () => {
      if (!battleInputAllowed()) return;
      // in the strike view the number keys pick the call-in, never a round
      if (strikeView.open) { bus.emit('ui:strikePick', { kind: strikes.kinds[slot] }); return; }
      // Sword Tanks (sword-combos-283): 1/2/3 are the stances, whatever rounds the hull carries: the raw slot on the seat's
      // controls, which the blade's step reads (the shells' rack would clamp a two-round hull off the Greatsword)
      if (game.ruleset?.sword) {
        const player = livePlayer();
        if (player) player.input.shellSlot = slot;
        bus.emit('ui:stanceSelect', { slot });
        bus.emit('ui:click', {});
        return;
      }
      bus.emit('ui:shellSelect', { slot });
      bus.emit('ui:click', {});
    });
  }

  onAction('reloadMagazine', () => {
    if (!battleInputAllowed()) return;
    bus.emit('ui:magazineReload', {});
  });

  // E is the suspension's alone (owner 2026-10-28: "why is atgm labeled Q? E does it for me"; Main: one action, one key):
  // Q fires the ATGM and C reloads. A pad's LB, its one system button, still runs a hull's own system where it has no
  // suspension (the ATGM, else the reload: sim/specialActionPolicy.ts), and its tile names LB (game/battleKeyCaps.ts).
  onAction('specialAction', (code?: string) => {
    if (!battleInputAllowed()) return;
    bus.emit('ui:specialAction', { pad: typeof code === 'string' && code.startsWith('Pad') });
  });

  // Q (vehicleActions.ts, owner 2026-10-25): the ATGM on every launcher, the HUD's tile's toggle (the guided round, then
  // back to the cannon round it left)
  onAction('atgm', () => {
    if (!battleInputAllowed()) return;
    bus.emit('ui:atgmToggle', {});
    bus.emit('ui:click', {});
  });
  // (2026-11-02 audit F8) the toggle is decided here, from the game's own state, for the key and the HUD's tile alike: it
  // was the HUD tile's (a slot latch kept in presentation state), so Q did nothing until the HUD chunk loaded. A struck
  // (empty) launcher does nothing, as its disabled tile did.
  listen('ui:atgmToggle', () => {
    if (!battleInputAllowed()) return;
    const player = livePlayer();
    if (!player) return;
    const shells = player.spec.gun.shells;
    const missile = rules.guidedMissileSlot(player.spec);
    if (missile < 0 || !shells.some((shell) => !shell.guided)) return;
    if (requestedShellSlot(player) !== missile) {
      if (rules.hasAmmunition(player.combat, missile)) bus.emit('ui:shellSelect', { slot: missile });
      return;
    }
    // (U23, round 2) the way back: a hull whose system is the guided missile has the sim's memory of the round it left,
    // kept for every way onto the missile (the pad's LB selects it in activateGuidedMissile, with no ui:shellSelect, and
    // ui:shellSelect below records it too); a hull whose system is its suspension has only the last pick seen here
    const action = player.specialAction;
    const cannonRound = (slot: number | undefined): slot is number =>
      Number.isInteger(slot) && slot! >= 0 && slot! < shells.length && shells[slot!]?.guided !== true;
    const remembered = action?.kind === 'guided_missile' ? action.previousShellSlot : atgmReturnSlot;
    const back = cannonRound(remembered) ? remembered
      : cannonRound(atgmReturnSlot) ? atgmReturnSlot : Math.max(0, shells.findIndex((shell) => !shell.guided));
    bus.emit('ui:shellSelect', { slot: back });
  });

  for (const action of ['smoke','lights','roofGun'] as const) {
    onAction(action, () => { if (battleInputAllowed()) bus.emit(action === 'lights' ? 'ui:lightsToggle' : `ui:${action}`, {}); });
  }

  onAction('selfRight', () => {
    if (!battleInputAllowed()) return;
    bus.emit('ui:selfRight', {});
  });
  // turbo-spin-275: Turbo (Z) and the air spin's own key (unbound by default: F spins in flight)
  onAction('turbo', () => { if (battleInputAllowed()) bus.emit('ui:turbo', {}); });
  onAction('airSpin', () => { if (battleInputAllowed()) bus.emit('ui:airSpin', {}); });

  // Round 30 (owner 2026-09-20: "make auto aim a keybind in desktop mode and keybind turning on hitboxes too"):
  // T asks the auto-aim runtime to lock (or release) the enemy nearest the reticle; H flips the armour overlay.
  onAction('autoAim', () => {
    if (!battleInputAllowed()) return;
    bus.emit('ui:autoAimToggle', {});
  });
  onAction('hitboxOverlay', () => {
    if (!battleInputAllowed() || !input.getSettings || !input.setSetting) return;
    const on = !input.getSettings().armorAimOverlay;
    input.setSetting('armorAimOverlay', on);
    bus.emit('ui:armorOverlayState', { on });
    bus.emit('ui:click', {});
  });

  for (let slot = 0; slot < 3; slot++) {
    onAction(CONSUMABLE_ACTIONS[slot], () => {
      if (!battleInputAllowed()) return;
      if (strikeView.open) { if (strikes.kinds[3 + slot]) bus.emit('ui:strikePick', { kind: strikes.kinds[3 + slot] }); return; }
      bus.emit('ui:consumable', { slot });
    });
  }

  listen('ui:consumable', (payload) => {
    const slot = Number((payload as { slot?: RuntimeValue } | null)?.slot);
    const player = battleInputAllowed() ? livePlayer() : null;
    if (!player || !Number.isInteger(slot) || !rules.hasConsumableRule(slot)) return;
    // RULESETS: a mode without consumables says so instead of silently ignoring the key
    if (game.ruleset && game.ruleset.consumables === false) {
      bus.emit('ui:consumableDenied', { slot, reason: 'RULESET' });
      return;
    }
    if (network.isActive()) {
      network.queueConsumable(slot);
      bus.emit('ui:click', {});
      return;
    }
    const use = rules.useSoloConsumable(player, bus, slot, game.timeS);
    if (!use.ok) {
      bus.emit('ui:consumableDenied', {
        slot, reason: use.reason, ...(use.item ? { item: use.item } : {}),
        ...(use.remainingS !== undefined ? { remainingS: use.remainingS } : {}),
      });
      return;
    }
    bus.emit('ui:consumableUsed', {
      slot, ok: true, item: use.item, cooldownS: use.cooldownS, readyAt: use.readyAt, charges: use.charges,
    });
    bus.emit('ui:click', {});
  });

  onAction('minimapZoom', () => {
    if (game.phase === 'battle') bus.emit('ui:minimapZoom', {});
  });

  onAction('shotLog', () => {
    if (game.phase === 'battle') bus.emit('ui:shotLog', {});
  });

  listen('ui:shellSelect', (payload) => {
    const requestedSlot = Number((payload as { slot?: RuntimeValue } | null)?.slot);
    const player = livePlayer();
    if (!player || !Number.isInteger(requestedSlot) || requestedSlot < 0) return;
    const slot = Math.min(player.spec.gun.shells.length - 1, requestedSlot | 0);
    // the cannon round a guided selection leaves, by any key (the ATGM toggle's way back): the player's pick, never a
    // lagging row's slot (an MP client's digit then Q would return to the round the digit left)
    const current = requestedShellSlot(player);
    if (player.spec.gun.shells[current]?.guided !== true) atgmReturnSlot = current;
    if (!rules.hasAmmunition(player.combat, slot)) {
      bus.emit('ui:ammoSelectionDenied', {
        slot,
        reason: 'AMMO_EMPTY',
        guided: player.spec.gun.shells[slot]?.guided === true,
      });
      return;
    }
    const action = player.specialAction;
    if (action?.kind === 'guided_missile' && slot === action.missileSlot
        && current !== action.missileSlot
        && player.spec.gun.shells[current]?.guided !== true) {
      action.previousShellSlot = current;
      // the one simulation write here outside the rules: a recording keeps it (game/replay/seatActions.ts)
      recordSeatWrite?.('previousShellSlot', [current]);
    }
    if (rules.selectShell(player.combat, slot, player.spec) === false) {
      bus.emit('ui:ammoSelectionDenied', {
        slot,
        reason: 'AMMO_EMPTY',
        guided: player.spec.gun.shells[slot]?.guided === true,
      });
      return;
    }
    // `selectShell` clamps against the real loadout. Mirror the canonical
    // result instead of the raw 1/2/3 request so two-shell vehicles cannot
    // publish an impossible slot that the ammo guard will hold at zero.
    player.input.shellSlot = player.combat.shellSlot;
    // (sfx-coverage-283) the pick the rules accepted, for its sound: the loader's work and its call (the audio had heard only
    // the missile toggle and a rack run dry; the HUD and the tutorial keep their own events)
    if (player.combat.shellSlot !== current) bus.emit('ui:shellSelected', { slot: player.combat.shellSlot });
  });

  listen('ui:magazineReload', () => {
    const player = battleInputAllowed() ? livePlayer() : null;
    if (!player) return;
    if (network.isActive()) network.queueAction('reloadMagazine');
    else {
      const reason = rules.magazineReloadDenialReason?.(player.combat) || null;
      const started = !reason && rules.startMagazineReload(player.combat, player.spec);
      bus.emit(started ? 'ui:magazineReloadStarted' : 'ui:magazineReloadDenied', {
        reason: reason || 'NO_MAGAZINE',
      });
    }
    bus.emit('ui:click', {});
  });

  listen('ui:specialAction', (payload) => {
    const player = battleInputAllowed() ? livePlayer() : null;
    if (!player) return;
    const kind = rules.specialActionKind(player.spec);
    // (a hull without suspension answers only the pad's LB: the keyboard's E and the suspension tile are the suspension's)
    if (kind !== 'hydropneumatic_aim' && (payload as { pad?: boolean } | null)?.pad !== true) return;
    if (kind === 'guided_missile') {
      // A delayed network snapshot may leave authoritative presentation one
      // slot behind the local request. E toggles the player's requested slot,
      // so reconcile that intent before deciding whether to enter or leave
      // the missile channel.
      const requestedSlot = player.input.shellSlot | 0;
      if (requestedSlot !== player.combat.shellSlot &&
          player.spec.gun.shells[requestedSlot]) {
        rules.selectShell(player.combat, requestedSlot, player.spec);
      }
      // Missile selection still travels through the ordinary shell-slot input
      // in multiplayer. Apply the deterministic toggle locally so a second E
      // restores the prior cannon round without queuing a hidden action mode.
      const result = rules.activateSpecialAction(player);
      if (result.ok && result.slot != null) {
        bus.emit('ui:shellSelectionChanged', { slot: result.slot });
      }
      bus.emit(result.ok ? 'ui:specialActionResult' : 'ui:specialActionDenied', result);
    } else if (network.isActive()) network.queueAction('specialAction');
    else {
      const result = rules.activateSpecialAction(player);
      bus.emit(result.ok ? 'ui:specialActionResult' : 'ui:specialActionDenied', result);
    }
    bus.emit('ui:click', {});
  });

  onAction('aerialVision', () => { if(battleInputAllowed())bus.emit('ui:aerialVision', {}); });
  onAction('supplyAmmo',()=>bus.emit('ui:supplyAmmo',{}));
  onAction('supplyHeal',()=>bus.emit('ui:supplyHeal',{}));
  onAction('drone', () => bus.emit('ui:drone', {}));

  let defaultLightsOn=false, lightIntent:boolean|null=null, lightIntentAt=-Infinity;
  let lightIntentOwner:TEntity|null=null;
  listen('auxiliary:defaultLights',payload=>{defaultLightsOn=!!(payload as {on?:boolean}).on;});
  listen('ui:lightsToggle',()=>{
    const player=battleInputAllowed()?livePlayer():null;
    if(!player)return;
    const age=game.timeS-lightIntentAt;
    const current=lightIntentOwner===player && age>=0 && age<1 && lightIntent!==null
      ? lightIntent : player.combat.auxiliary?.lights===1 || (player.combat.auxiliary?.lights!==0 && defaultLightsOn);
    lightIntent=!current;lightIntentAt=game.timeS;lightIntentOwner=player;
    bus.emit(lightIntent?'ui:lights':'ui:lightsOff',{});
  });
  for (const [action, bit] of [['smoke', 64], ['lights', 128], ['roofGun', 256], ['lightsOff', 512], ['drone', 1024], ['supplyAmmo',2048], ['supplyHeal',4096]] as const) {
    listen(`ui:${action}`, () => {
      const player = battleInputAllowed() ? livePlayer() : null;
      if (!player) return;
      // one control seat (above): the drone's press takes the seat from the binoculars, which come down first
      if (action === 'drone' && strikeView.open) setStrikeView(false);
      // (sfx-coverage-283) smoke with no salvo ready is refused, not a click into nothing
      const aux = player.combat.auxiliary as { smokeCharges?: number; smokeReadyAt?: number } | null | undefined;
      if (action === 'smoke' && aux && ((aux.smokeCharges ?? 1) <= 0 || (aux.smokeReadyAt ?? 0) > game.timeS)) {
        bus.emit('ui:actionRefused', { action });
        return;
      }
      if (network.isActive()) network.queueAction(action);
      else {
        let pending=player.input.auxiliaryBits||0;
        if(action==='lights'||action==='lightsOff')pending &= ~(128|512);
        player.input.auxiliaryBits = action==='roofGun' ? pending^bit : pending|bit;
      }
      bus.emit('ui:click', {});
    });
  }

  listen('ui:selfRight', () => {
    const player = battleInputAllowed() ? livePlayer() : null;
    if (!player) return;
    if (network.isActive()) {
      network.queueAction('selfRight');
      bus.emit('ui:click', {});
      return;
    }
    // the action step's own rule (sim/modeMoves.ts pressSelfRight): in a mode with the air spin a hull in flight flips or
    // rolls (turbo-spin-275); else the self-right, and where the ruleset allows it the jump (owner 2026-09-16, Turbo Ball)
    const did = rules.pressSelfRight(player as unknown as Parameters<ActionRules['pressSelfRight']>[0], game.timeS);
    // (sfx-coverage-283) a press the rules refused is heard as refused, never as nothing
    if (!did) { bus.emit('ui:actionRefused', { action: 'selfRight' }); return; }
    if (did === 'spin') bus.emit('tank:airSpin', { id: player.id, readyS: player.modeAirSpin?.cooldownS ?? 0 });
    else bus.emit(did === 'jump' ? 'tank:jump' : 'tank:selfRight', { id: player.id });
    bus.emit('ui:click', {});
  });
  listen('ui:turbo', () => {
    const player = battleInputAllowed() ? livePlayer() : null;
    if (!player?.modeTurbo || !player.state) return;
    if (network.isActive()) { network.queueAction('turbo'); return; }
    if (!rules.requestHullTurbo(player as unknown as Parameters<ActionRules['requestHullTurbo']>[0], game.timeS)) { bus.emit('ui:actionRefused', { action: 'turbo' }); return; }
    bus.emit('tank:turbo', { id: player.id, readyS: player.modeTurbo.cooldownS });
  });
  listen('ui:airSpin', () => {
    const player = battleInputAllowed() ? livePlayer() : null;
    if (!player?.modeAirSpin || !player.state) return;
    if (network.isActive()) { network.queueAction('airSpin'); return; }
    if (!rules.requestHullAirSpin(player as unknown as Parameters<ActionRules['requestHullAirSpin']>[0], game.timeS)) { bus.emit('ui:actionRefused', { action: 'airSpin' }); return; }
    bus.emit('tank:airSpin', { id: player.id, readyS: player.modeAirSpin.cooldownS });
  });

  // (death-flow-275 R7; Kevin approved 2026-11-21) hold the scuttle key SCUTTLE_HOLD_S to destroy the tank: the one way out
  // of a hull wedged or overturned past self-righting, or out of rounds. A press starts the hold (the HUD raises its
  // notice on 'ui:scuttleHold'); a key still down when it runs out scuttles; a release, the menu or a death before then
  // cancels it. Either way 'ui:scuttleEnd' takes the notice down (the key is looked at each tenth of a second).
  const SCUTTLE_POLL_MS = 100;
  let scuttleTimer: ReturnType<typeof setInterval> | null = null;
  const endScuttle = (): void => {
    if (!scuttleTimer) return;
    clearInterval(scuttleTimer);
    scuttleTimer = null;
    bus.emit('ui:scuttleEnd', {});
  };
  disposeCallbacks.push(endScuttle);
  if (scuttle) onAction('scuttle', () => {
    const player = battleInputAllowed() ? livePlayer() : null;
    if (!player || scuttleTimer || player.aerial?.kind === 'gunship') return;
    bus.emit('ui:scuttleHold', { holdS: scuttle.holdS });
    let heldMs = 0;
    scuttleTimer = setInterval(() => {
      heldMs += SCUTTLE_POLL_MS;
      const live = battleInputAllowed() ? livePlayer() : null;
      if (!live || live !== player || !(input.isDown?.('scuttle') ?? false)) { endScuttle(); return; }
      if (heldMs < scuttle.holdS * 1000) return;
      endScuttle();
      if (network.isActive()) network.queueAction('scuttle');
      else live.input.actionBits = (live.input.actionBits ?? 0) | scuttle.bit;
      bus.emit('ui:click', {});
    }, SCUTTLE_POLL_MS);
  });

  listen('shell:fired', (payload) => {
    if (!(payload as { isPlayer?: RuntimeValue } | null)?.isPlayer || !game.player?.combat) return;
    syncShellCards();
  });
  listen('ammo:depleted', (payload) => {
    const detail = payload as { id?: RuntimeValue; fallbackSlot?: RuntimeValue } | null;
    const player = game.player;
    if (!player?.combat || detail?.id !== player.id) return;
    syncShellCards();
    const fallbackSlot = Number(detail.fallbackSlot);
    if (Number.isInteger(fallbackSlot) && fallbackSlot >= 0) {
      player.input.shellSlot = fallbackSlot;
      bus.emit('ui:shellSelectionChanged', { slot: fallbackSlot });
    }
  });
  listen('mode:pickup_collected', syncShellCards);
  // (life-reset-279; game/lifeScope.ts) the player's new life: the cannon round Q returns to and the binoculars' pick and
  // order are the last life's (a revive starts the gun on its first round, sim state.ts revive); a raise left up goes down
  disposeCallbacks.push(onLifeStart((life) => {
    if (life.entityId !== game.player?.id) return;
    atgmReturnSlot = -1;
    if (endStrikeView()) bus.emit('ui:strikeView', { open: false });
  }));

  return {
    shellCards,
    setTank(spec) {
      atgmReturnSlot = -1; // a slot of the last tank's loadout means nothing on this one
      lastShells = spec.gun.shells;
      lastSpec = spec as { id?: string; era?: string; role?: string };
      shellCards.length = 0;
      for (const shell of spec.gun.shells) {
        shellCards.push({
          name: shell.name,
          // HEAT is the guided round's warhead behavior, not its delivery
          // system. Battle presentation should identify what the player is
          // actually selecting and firing.
          type: shell.guided === true ? 'ATGM' : shell.type,
          dmg: shell.dmg,
          penLabel: `${Math.round(shell.pen100Mm)} mm`,
          count: rules.shellAmmunitionCapacity(shell),
          // round 32 (owner 2026-09-21, Turbo Ball): unlimited rounds mark the card so the HUD prints ∞ — where this
          // entity really refills (the AC-130's escorts do not)
          ...(unlimitedCards() ? { unlimited: true } : {}),
        });
      }
      return shellCards;
    },
    hasAmmo(slot) {
      const combat = game.player?.combat;
      if (combat) {
        syncShellCards();
        return rules.hasAmmunition(combat, slot);
      }
      const card = shellCards[slot];
      return shellCards.length === 0 || ((card?.count ?? 0) | 0) > 0;
    },
    resetConsumables() {
      // a battle's start: no call of the last battle's (its lock, its pending verdict) holds in this one
      strikeView.order.reset();
      // a life's cooldowns and charges are the tank's own (game/soloConsumables.ts createSoloConsumables at spawn); the
      // tray learns its items: the page battle's tank carries them, and a network battle's are the ones the host derives
      // the same way (the saved loadout within the mode's gate; sim/authoritativeMatch.ts consumableLoadoutFor)
      // a round reset readies the page battle's kits (a new life makes a fresh state at spawn anyway)
      const state = (game.player as { consumables?: { readyAt: number[] } } | null | undefined)?.consumables;
      state?.readyAt.fill(0);
      const specId = lastSpec?.id;
      if (!specId) return;
      const own = (game.player as { consumableItems?: readonly string[] } | null | undefined)?.consumableItems;
      const items = own ?? loadConsumables(specId, consumableSpecFor(lastSpec), battleConsumableGate(game.ruleset));
      bus.emit(BATTLE_CONSUMABLES_EVENT, { specId, items: [...items] });
    },
    dispose() {
      for (const dispose of disposeCallbacks.splice(0)) dispose();
    },
  };
}
