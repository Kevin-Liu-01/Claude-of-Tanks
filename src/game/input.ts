import { isTypingTarget } from '../ui/keyboardOwnership.ts';
import type { RuntimeValue } from '../runtimeTypes.ts';
import { strikeView } from './strikeViewState.ts';
import { createWheelNotcher } from './wheelNotches.ts';
import { armourDefaultFlip, readArmourDefaultMarker, writeArmourDefaultMarker } from './armourOverlayDefault.ts';
import { vehicleActionDefaultKeys } from './vehicleActions.ts';
import { isCrewVoiceSetting, normalizeCrewVoiceSetting, type CrewVoiceSetting } from '../audio/crewVoice.ts';
import { getLocale, t } from '../ui/i18n.ts';
import { A11Y } from '../ui/accessibilityPreferences.ts';
import {
  CHASE_CAMERA_DEFAULTS, clampChaseSetting, isChaseShoulder, type ChaseNumericSetting, type ChaseShoulder,
} from '../engine/chaseFraming.ts';
// src/game/input.ts — rebindable action-map input layer.
//
// Raw KeyboardEvent.code / mouse-button / mouse-wheel / gamepad events are
// translated into named game actions ("forward", "fire", ...). Every action
// has a primary and a secondary keyboard/mouse binding plus an optional
// gamepad-button binding; all three persist to localStorage and are editable
// at runtime (settings panel). Key state is a Set of codes, so simultaneous
// keys never ghost each other. The layer also owns pointer-lock helpers —
// including the CURSOR-AIM FALLBACK for environments that deny pointer lock
// (isCursorAim/getCursorNdc/onLockDenied: sandboxed iframes and embedded
// panes aim with the real cursor instead; battle input never requires the
// lock) —
// gameplay feel settings (mouse sensitivity / invert-Y / sniper sensitivity /
// aim smoothing / pad sensitivity / sound mix, cot.settings.v1) and a
// smoothed, sensitivity-scaled mouse-delta accumulator consumed once per
// render frame. The `fire` action is special-cased: a click is a buffered
// press edge (one shot), and HOLDING the control is full-auto — the gun
// refires whenever the reload completes (see FIRE_PRESS_BUFFER_MS).
//
// Gamepad model (standard mapping): left stick drives (throttle/steer are
// synthesized as held forward/back/left/right actions past a deadzone),
// right stick aims (merged into consumeMouseDelta with its own sensitivity
// and a squared response curve), buttons map to the same action ids as keys.
// The mobile HUD feeds the same layer through the virtual-control methods at
// the bottom of the public API; it never writes directly into simulation state.
//
// HOLD OR TOGGLE (brand-ui SPEC 14, PLAN BUI-F9): an action the player switched
// to toggle (accessibilityPreferences HOLD_ACTIONS, read live from A11Y.toggles)
// latches on one press and releases on the next, from any control (key, mouse,
// pad, touch). Release of the physical control is ignored; menus, blur and a
// player who cannot drive release every latch (setEnabled, releaseToggles).

const BINDINGS_KEY = 'cot.bindings.v1'; // primary keyboard/mouse map (v1 compatible)
const BINDINGS2_KEY = 'cot.bindings2.v1'; // secondary keyboard/mouse map
const BINDINGS_LAYOUT_KEY = 'cot.bindings.layout.v3'; // Shift aim + Caps free-look migration receipt
const PAD_KEY = 'cot.padBindings.v1'; // gamepad button map (standard-mapping indices)
const SETTINGS_KEY = 'cot.settings.v1';
/** The accessibility record (accessibilitySettings.ts ACCESSIBILITY_KEY; inputHoldToggle.selftest pins the two equal): item
 *  259 moves its RMB toggle to rmbMode once. */
const LEGACY_A11Y_KEY = 'cot.accessibility.v1';

// Aim smoothing: the EMA time constant is player-tunable (0 = raw 1:1 deltas).
// settings.aimSmoothing 0..1 maps linearly to 0..MAX_SMOOTH_TAU_S; the default
// 0.5 reproduces the classic 28 ms feel.
const MAX_SMOOTH_TAU_S = 0.056;

/** The sticks' dead zone (raw axis units): the default, and the range Settings › Gameplay › Controller offers
 *  (settings-unify-278). Its top stays under PAD_MOVE_THRESHOLD, so a held move still needs a push past it. */
const PAD_DEADZONE_DEFAULT = 0.18;
export const PAD_DEADZONE_RANGE = Object.freeze({ min: 0.05, max: 0.3 });
const PAD_MOVE_THRESHOLD = 0.35; // stick deflection that counts as a held move action
const PAD_AIM_RATE = 760; // mouse-pixel-equivalents per second at full stick deflection
const PAD_TRIGGER_THRESHOLD = 0.5; // analog trigger "pressed" level
const PAD_ACTIVE_WINDOW_MS = 4000; // recent-activity window for padActive()
const PAD_MAX_BUTTONS = 17;

/** Every rebindable action, grouped for the settings panel.
 *  Labels and groups are i18n keys resolved by the settings UI
 *  (see `src/ui/settings.ts` — `t()` is applied to both `label` and
 *  `group` before render). */
export const ACTION_DEFS = [
  { id: 'forward', label: 'action.forward', group: 'settings.group.movement' },
  { id: 'back', label: 'action.back', group: 'settings.group.movement' },
  { id: 'left', label: 'action.left', group: 'settings.group.movement' },
  { id: 'right', label: 'action.right', group: 'settings.group.movement' },
  { id: 'handbrake', label: 'action.handbrake', group: 'settings.group.movement' },
  { id: 'selfRight', label: 'action.selfRight', group: 'settings.group.movement' },
  // death-flow-275 R7: held SCUTTLE_HOLD_S, the crew destroys its own tank (wedged, overturned, out of rounds)
  { id: 'scuttle', label: 'action.scuttle', group: 'settings.group.movement' },
  { id: 'fire', label: 'action.fire', group: 'settings.group.combat' },
  { id: 'sniperToggle', label: 'action.sniperToggle', group: 'settings.group.combat' },
  { id: 'shell1', label: 'action.shell1', group: 'settings.group.combat' },
  { id: 'shell2', label: 'action.shell2', group: 'settings.group.combat' },
  { id: 'shell3', label: 'action.shell3', group: 'settings.group.combat' },
  // round 30 (owner 2026-09-20): auto-aim and the armour overlay get desktop keys
  { id: 'autoAim', label: 'action.autoAim', group: 'settings.group.combat' },
  { id: 'hitboxOverlay', label: 'action.hitboxOverlay', group: 'settings.group.combat' },
  // Air Support (air-support-270): the binoculars of the strike view, where a call-in is picked, aimed and called
  { id: 'strikeView', label: 'airSupport.view', group: 'settings.group.combat' },
  // The vehicle's actions, in the vehicle-action table's order with its names (src/game/vehicleActions.ts; owner
  // 2026-10-25: "consistent which keys do what and their order with each other"); the table's jump is selfRight's.
  // turbo-spin-275 (Turbo Ball and Gravity): Turbo's leap (Z), and the air spin, which F does in flight (unbound: its own
  // key is optional; the phone pad, the touch button and the HUD tile press it)
  { id: 'turbo', label: 'hud.turbo', group: 'settings.group.vehicle' },
  { id: 'airSpin', label: 'hud.airSpin', group: 'settings.group.vehicle' },
  { id: 'specialAction', label: 'vehicleActions.suspension', group: 'settings.group.vehicle' },
  { id: 'atgm', label: 'systems.atgm', group: 'settings.group.vehicle' },
  { id: 'reloadMagazine', label: 'vehicleActions.reload', group: 'settings.group.vehicle' },
  { id: 'drone', label: 'systems.drone', group: 'settings.group.vehicle' },
  { id: 'smoke', label: 'systems.smoke', group: 'settings.group.vehicle' },
  { id: 'lights', label: 'systems.lights', group: 'settings.group.vehicle' },
  { id: 'roofGun', label: 'systems.roofGun', group: 'settings.group.vehicle' },
  // a flight's console (the drone and the AC-130), in the table's order
  { id: 'aerialVision', label: 'flight.view.action', group: 'settings.group.flight' },
  { id: 'supplyAmmo', label: 'flight.supply.ammo', group: 'settings.group.flight' },
  { id: 'supplyHeal', label: 'flight.supply.heal', group: 'settings.group.flight' },
  { id: 'consumable1', label: 'action.consumable1', group: 'settings.group.consumables' },
  { id: 'consumable2', label: 'action.consumable2', group: 'settings.group.consumables' },
  { id: 'consumable3', label: 'action.consumable3', group: 'settings.group.consumables' },
  { id: 'freeLook', label: 'action.freeLook', group: 'settings.group.camera' },
  // gunnery r1: RMB's FUNCTION is picked by settings.rmbMode (hold-to-aim /
  // toggle-aim / free-look classic); this action owns the physical binding.
  { id: 'freeCamera', label: 'action.freeCamera', group: 'settings.group.camera' },
  { id: 'zoomIn', label: 'action.zoomIn', group: 'settings.group.camera' },
  { id: 'zoomOut', label: 'action.zoomOut', group: 'settings.group.camera' },
  { id: 'minimapZoom', label: 'action.minimapZoom', group: 'settings.group.interface' },
  { id: 'shotLog', label: 'action.shotLog', group: 'settings.group.interface' }, // SHOT-INFO (shotInfo.ts)
  { id: 'perfHud', label: 'action.perfHud', group: 'settings.group.interface' }, // FEEL r12 (perfHud.ts)
  // settings-unify-278: the minimal HUD's key (ui/battleUiVisibility.ts), F10 until rebound
  { id: 'hideBattleUi', label: 'action.hideBattleUi', group: 'settings.group.interface' },
  // photo-mode-271: a solo battle's photo mode (src/game/battlePhotoMode.ts; the Garage's P is its own)
  { id: 'photoMode', label: 'action.photoMode', group: 'settings.group.interface' },
  // Multiplayer v2 status surface (multiplayerStatus.ts): the network panel and the two-press leave
  { id: 'networkPanel', label: 'action.networkPanel', group: 'settings.group.interface' },
  { id: 'leaveBattle', label: 'action.leaveBattle', group: 'settings.group.interface' },
  // the proving ground (v2 progression, 2026-10-17): reset the range and switch moving targets (no-ops in a battle)
  { id: 'rangeReset', label: 'action.rangeReset', group: 'settings.group.interface' },
  { id: 'rangeMoving', label: 'action.rangeMoving', group: 'settings.group.interface' },
  { id: 'settingsMenu', label: 'action.settingsMenu', group: 'settings.group.interface' },
] as const;

export type ActionId = (typeof ACTION_DEFS)[number]['id'];
export type BindingSlot = 0 | 1;
export type AiDifficulty = 'easy' | 'normal' | 'hard';
export type RmbMode = 'hold' | 'toggle' | 'freelook';

/** A read-only pad sample (watch mode's drone reads the analog triggers the actions only see as pressed). */
export interface PadSnapshot {
  connected: boolean;
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
  leftTrigger: number;
  rightTrigger: number;
  buttons: number;
}

interface InputVector {
  x: number;
  y: number;
  /** consumeMouseDelta only: the phone surfaces' share of `x` (touch and the phone controller, addVirtualAim), which
   *  the camera rig keeps within the turret lead cap (src/engine/phoneAimLead.ts). */
  vx?: number;
}

export interface InputSettings {
  sensitivity: number;
  invertY: boolean;
  sniperSensScale: number;
  aimSmoothing: number;
  padSensitivity: number;
  /** The sticks' dead zone (PAD_DEADZONE_RANGE): a worn stick that drifts wants more, a fresh one less. */
  padDeadzone: number;
  rmbMode: RmbMode;
  aiDifficulty: AiDifficulty;
  showPerfMeter: boolean;
  showDebugHud: boolean;
  hideBattleUi: boolean;
  isometricView: boolean;
  /** Controls › Increased zoom: the sniper wheel ladder runs on to ×16 and ×25 (cameraRig.ts SNIPER_ZOOMS_FULL; the
   *  design's "increased zoom" toggle, docs/history/research/movement-physics.md). Off by default. */
  increasedZoom: boolean;
  showDirectionalHitValues: boolean;
  /** Other tanks' reload on their plates (hud.ts reloadIndicatorProgress, reload-others-275): allies' and enemies', each
   *  off by default. */
  showAllyReload: boolean;
  showEnemyReload: boolean;
  armorAimOverlay: boolean;
  /** The first-use hints (ui/firstUseHints.ts, mobile-hud-274): on by default; off, none shows. */
  showHints: boolean;
  /** The crew radio's captions (ui/captionLine.ts, notices-audit-275): off by default. */
  crewCaptions: boolean;
  /** Every sound off (settings-unify-278): Settings › Sound and the touch layout's quick mute set the one value. */
  muteAll: boolean;
  volMaster: number;
  volEngine: number;
  volCombat: number;
  volAmbience: number;
  volUi: number;
  volVoice: number;
  alarmHeartbeat: boolean;
  /** National crews or one fixed crew pack (src/audio/crewVoice.ts). */
  crewVoice: CrewVoiceSetting;
  /** Muffle and ear-ringing after a close blast. */
  audioConcussion: boolean;
  /** The chase camera (engine/chaseFraming.ts, Settings › Gameplay › Camera): metres over the framed pivot, a multiplier
   *  on the framed default distance, the shoulder, the picture's rise as a share of the height, the vertical lens. */
  cameraHeight: number;
  cameraDistance: number;
  cameraShoulder: ChaseShoulder;
  cameraFraming: number;
  cameraFov: number;
}

const CAMERA_NUMERIC_KEYS: readonly ChaseNumericSetting[] = ['cameraHeight', 'cameraDistance', 'cameraFraming', 'cameraFov'];
const isCameraNumericKey = (key: string): key is ChaseNumericSetting => (CAMERA_NUMERIC_KEYS as readonly string[]).includes(key);

type BindingMap = Record<ActionId, string | null>;
type PadBindingMap = Record<ActionId, number | null>;
type InputState = Record<ActionId, boolean>;
type ActionHandler = (code: string) => void;
/** How a pointer-lock request treats a refusal (see requestLock). */
interface LockRequest {
  /** A relock the UI makes on the player's behalf (closing Settings): its refusal is no evidence that this page
   *  cannot lock, so it never counts toward the cursor-aim latch. */
  fromUi?: boolean;
  /** Called once if this attempt is refused; `retryInMs` is what remains of the browser's post-Esc refusal window
   *  (0 once it has passed: only a fresh click can lock). */
  onRefused?: (retryInMs: number) => void;
}
/** photo-from-pause-279: how long a relock asked inside the browser's post-Esc refusal window waits it out. Only a UI
 *  relock waits, and only on a press the browser counts as the player's (navigator.userActivation, which outlasts the
 *  window); one asked with none (an Esc that closes Settings) is refused however late it asks, so it asks at once. */
export function relockWaitMs(request: LockRequest, userExitMs: number, windowMs: number, nowMs: number,
  activated: boolean): number {
  if (!request.fromUi || !activated) return 0;
  return Math.max(0, Math.ceil(userExitMs + windowMs - nowMs));
}
type VolumeSettingKey =
  | 'volMaster'
  | 'volEngine'
  | 'volCombat'
  | 'volAmbience'
  | 'volUi'
  | 'volVoice';

export interface InputLayer {
  readonly actionDefs: typeof ACTION_DEFS;
  labelFor(code: string | null): string;
  padLabelFor(index: number | null): string;
  /** Counts every change of a key or pad binding (the battle's key caps read it, battleKeyCaps.ts). */
  bindingsRevision(): number;
  getState(): InputState;
  isDown(actionId: ActionId): boolean;
  onAction(actionId: ActionId, callback: ActionHandler): () => void;
  getBindings(slot?: BindingSlot): BindingMap;
  getBinding(actionId: ActionId, slot?: BindingSlot): string | null;
  findConflict(
    code: string,
    excludeId: ActionId | null,
    excludeSlot?: BindingSlot,
  ): { actionId: ActionId; slot: BindingSlot } | null;
  setBinding(actionId: ActionId, code: string | null, slot?: BindingSlot): void;
  swapBindings(
    actionId: ActionId,
    slot: BindingSlot,
    otherId: ActionId,
    otherSlot: BindingSlot,
    code: string,
  ): void;
  getPadBinding(actionId: ActionId): number | null;
  findPadConflict(index: number | null, excludeId: ActionId): { actionId: ActionId } | null;
  setPadBinding(actionId: ActionId, index: number | null): void;
  swapPadBindings(actionId: ActionId, otherId: ActionId, index: number | null): void;
  resetBindings(): void;
  isPadConnected(): boolean;
  padActive(): boolean;
  getPadMove(out: InputVector): InputVector;
  /** The first pad's curved sticks, analog triggers and pressed buttons (bit i = button i) from the last poll. */
  getPadSnapshot(out: PadSnapshot): PadSnapshot;
  setVirtualMove(x: number, y: number): void;
  getVirtualMove(out: InputVector): boolean;
  addVirtualAim(dx: number, dy: number): void;
  pressVirtual(actionId: ActionId): void;
  releaseVirtual(actionId: ActionId): void;
  tapVirtual(actionId: ActionId): void;
  virtualActive(): boolean;
  isTouchLayout(): boolean;
  getSettings(): InputSettings;
  /** (272) `persist` false: in force now, stored by a later call (a slider's drag stores once, on its release) */
  setSetting(key: keyof InputSettings, value: RuntimeValue, persist?: boolean): void;
  /** Release every toggled hold action (hold-or-toggle): the player can no longer use them. */
  releaseToggles(): void;
  consumeMouseDelta(out: InputVector, dt: number, sniper?: boolean): InputVector;
  setEnabled(enabled: boolean): void;
  /** Start listening for gamepads (idempotent). The first gamepad listener starts the browser's gamepad service: the
   *  boot calls this once the Garage has settled (main.ts), not while it builds. */
  watchGamepads(): void;
  isLocked(): boolean;
  requestLock(request?: LockRequest): void;
  isCursorAim(): boolean;
  onLockDenied(callback: () => void): () => void;
  onLockRestored(callback: () => void): () => void;
  getCursorNdc(out: InputVector): InputVector;
  /** The cursor is on the page (cursor-aim-pan-274: leaving it stops the edge pan until it next moves over the battle). */
  isCursorOnPage(): boolean;
  /** Free the pointer on purpose (releasing a held lock, or withdrawing a request still in flight). `owner` claims the
   *  unlock this causes until the pointer next locks, so Settings never takes it for the browser's swallowed Esc
   *  (settings-unify-278 fix-back: photo mode's release opened the paused Settings under its bar). */
  releaseLock(owner: PointerUnlockOwner): void;
  /** A mode that owns a free pointer while it runs claims every unlock while `holds()` is true (a kill-cam replay or
   *  ending beat, whose any-key skip takes the Esc that unlocked; a focused text editor). Returns the release. */
  claimPointerUnlock(owner: PointerUnlockOwner, holds: () => boolean): () => void;
  /** Who owns the free pointer now: a holding claim, else the owner whose releaseLock freed it. Null is an unclaimed
   *  unlock (the browser's swallowed Esc, a lost page): the only one the battle's Settings opens on. */
  pointerUnlockOwner(): PointerUnlockOwner | null;
}

/** Every owner that frees the pointer on purpose or holds it free (settings-unify-278 fix-back). A new mode that unlocks
 *  names itself here: releaseLock takes no unnamed release. */
export type PointerUnlockOwner =
  | 'photo-mode' | 'presentation' | 'editor' | 'settings' | 'spectator' | 'battle-result' | 'battle-start'
  | 'garage-return-failure';

/** Default primary bindings: WASD move, LMB fire, Shift sniper, Caps gun hold, RMB aim,
 *  1/2/3 shells, the vehicle-action table's keys (E suspension, Q ATGM, C reload, F self-right: vehicleActions.ts),
 *  4/5/6 consumables, wheel zoom,
 *  Space handbrake, Esc menu.
 *  Shift toggles sniper mode. Caps Lock holds the current physical turret
 *  rotation and gun elevation while the camera and live sight remain free.
 *  Default RMB hold, wheel-in, controller LT, and the mobile scope control
 *  also enter sniper. RMB keeps the context-sensitive `freeCamera` binding slot
 *  (`hold`, `toggle`, or `freelook` via settings.rmbMode).
 *  Mouse buttons are encoded as synthetic codes "Mouse0".."Mouse4"; the wheel
 *  as "WheelUp"/"WheelDown". `null` means unbound. */
export const DEFAULT_BINDINGS: Partial<Record<ActionId, string>> = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  handbrake: 'Space',
  fire: 'Mouse0',
  sniperToggle: 'ShiftLeft',
  shell1: 'Digit1',
  shell2: 'Digit2',
  shell3: 'Digit3',
  // the vehicle's and a flight's actions: F jump / self-right, E suspension, Q ATGM, C reload, V drone, G smoke, N lights,
  // B roof gun, I sensor view, J and K supplies, the same on every vehicle (src/game/vehicleActions.ts)
  ...vehicleActionDefaultKeys(),
  strikeView: 'KeyX', // air-support-270: the strike view (X marks the spot; every nearer letter is taken)
  autoAim: 'KeyT', // round 30: lock the sight to the enemy nearest the reticle (T again releases)
  hitboxOverlay: 'KeyH', // round 30: toggle the armour / hitbox overlay while aiming
  consumable1: 'Digit4',
  consumable2: 'Digit5',
  consumable3: 'Digit6',
  freeLook: 'CapsLock',
  freeCamera: 'Mouse2',
  zoomIn: 'WheelUp',
  zoomOut: 'WheelDown',
  minimapZoom: 'KeyM',
  shotLog: 'KeyL', // SHOT-INFO: toggle the shot-info / received-damage log
  // FEEL r12: fps / frame-time / stall overlay. F9, a key nothing else takes: on F8 it toggled with the Studio's own key
  // (studio.ts, studioAccess.ts) and its Garage button (owner 2026-10-28: "battle diagnostics randomly appears")
  perfHud: 'F9',
  hideBattleUi: 'F10', // settings-unify-278: hide every battle panel but the sight (battleUiVisibility.ts)
  photoMode: 'KeyP',
  networkPanel: 'F3', // multiplayer v2: expand the network strip (v1's diagnostics key)
  leaveBattle: 'F4', // multiplayer v2: arm, then confirm with a second press
  scuttle: 'Delete', // death-flow-275 R7: hold to scuttle (a key nothing else takes, far from the driving hand)
  rangeReset: 'KeyR', // proving ground: every hull back on its mark
  rangeMoving: 'KeyY', // proving ground: moving targets on / off
  settingsMenu: 'Escape',
};

/** Default secondary bindings: arrow keys as alternate movement (WoT staple). */
export const DEFAULT_BINDINGS2: Partial<Record<ActionId, string>> = {
  forward: 'ArrowUp',
  back: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  freeLook: 'AltLeft',
};

/** Default gamepad buttons (standard mapping): RT fire, LT sniper, A handbrake,
 *  LB special action, RB dedicated free-look, d-pad shells, BACK minimap, START menu. Sticks are fixed:
 *  left = drive, right = aim. */
export const DEFAULT_PAD_BINDINGS: Partial<Record<ActionId, number>> = {
  fire: 7, // RT
  sniperToggle: 6, // LT
  handbrake: 0, // A
  freeLook: 5, // RB
  shell1: 12, // D-UP
  shell2: 14, // D-LEFT
  shell3: 15, // D-RIGHT
  specialAction: 4, // LB
  // turbo-spin-275: the stick clicks, which nothing held: LS Turbo (the usual sprint), RS jump / air spin / flip
  turbo: 10, // LS
  selfRight: 11, // RS
  reloadMagazine: 13, // D-DOWN
  consumable1: 2, // X
  consumable2: 3, // Y
  consumable3: 1, // B
  minimapZoom: 8, // BACK
  settingsMenu: 9, // START
};

const PAD_BUTTON_LABELS = [
  'A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'BACK', 'START',
  'LS', 'RS', 'D-UP', 'D-DOWN', 'D-LEFT', 'D-RIGHT', 'GUIDE',
];

const DEFAULT_SETTINGS: InputSettings = {
  sensitivity: 1, // 0.2x .. 3x multiplier on mouse aim
  invertY: false,
  sniperSensScale: 1, // extra multiplier while in sniper mode (0.2x .. 3x)
  aimSmoothing: 0.5, // 0 = raw 1:1 deltas, 1 = heavy (56 ms EMA); 0.5 = classic 28 ms
  padSensitivity: 1, // 0.2x .. 3x multiplier on right-stick aim
  padDeadzone: PAD_DEADZONE_DEFAULT,
  // gunnery r1 (owner): what the RMB-bound 'freeCamera' action DOES —
  // 'hold' = hold-to-aim (enter sniper while held, release restores the
  // prior arcade zoom + preserved aim pitch; the owner-mandated default),
  // 'toggle' = tap toggles sniper, 'freelook' = classic WoT
  // gun-lock free look. Routed per frame by main.ts; cameraRig owns the
  // hold/exit semantics (CamInput.aimHold).
  rmbMode: 'hold',
  aiDifficulty: 'normal', // bot tier for the NEXT battle: 'easy'|'normal'|'hard'
  // FPS/ping readout (hud.ts cot-net top-right element): a player choice in
  // the Interface settings, off by default on every device (brand-ui SPEC
  // 12.1.6). Profiles saved before SETTINGS_REVISION 2 stored the old default
  // (on) with every other change, so their stored value is not read.
  showPerfMeter: false,
  // The engineering dashboard is intentionally off for players and lazy-
  // loads only after an explicit Interface toggle or F8 press.
  showDebugHud: false,
  hideBattleUi: false,
  isometricView: false,
  increasedZoom: false,
  // Keep blocked pre-mitigation roll details optional for new profiles;
  // applied damage and canonical outcome words are always shown by the HUD.
  showDirectionalHitValues: false,
  // Owner 2026-11-22: "have an option to turn on reload indicators for allies/enemies in settings too" (off by default)
  showAllyReload: false,
  showEnemyReload: false,
  // Armour colours in the sight are on by default (273, Kevin 2026-11-12: "turn it on once for everyone with a one time
  // tip"); every profile saved before is turned on once at load (game/armourOverlayDefault.ts), and the H key and the
  // Interface row still turn them off, which then sticks.
  armorAimOverlay: true,
  showHints: true,
  crewCaptions: false,
  muteAll: false,
  // Sound mix (settings panel SOUND tab). The sound engine
  // (src/audio/audioEngine.ts) reads these at graph build and live-follows
  // the 'ui:volumes' bus event the panel emits on every change.
  volMaster: 0.8, // final output gain 0..1
  volEngine: 1, // engine loops
  volCombat: 1, // gunfire / impacts / explosions
  volAmbience: 1, // wind + birds bed / garage workshop room tone
  volUi: 1, // UI clicks + garage stings / battle horn / result fanfares
  volVoice: 1, // crew radio voice lines + tank alarms (SOUND overhaul)
  // Critical-HP heartbeat alarm (short pulse window per threshold crossing).
  // Optional per the sound-system spec; some players find HP alarms stressful.
  alarmHeartbeat: true,
  // National crews speak their operating nation's language by default.
  crewVoice: 'national',
  // Close-blast muffle + ringing; optional for players sensitive to tinnitus.
  audioConcussion: true,
  // The chase camera over its framing solved from the HUD's bands (battle-camera-264): no offsets, 60 degrees.
  ...CHASE_CAMERA_DEFAULTS,
};

const VOLUME_KEYS: readonly VolumeSettingKey[] = [
  'volMaster', 'volEngine', 'volCombat', 'volAmbience', 'volUi', 'volVoice',
];

// Fire semantics (full-auto rework — owner order): a CLICK is a press edge
// good for one shot; a HELD control is full-auto — getState() keeps
// reporting fire while the hold lasts, so the gun refires the instant each
// reload completes (autocannon IFVs stream their 0.4-0.5 s bursts; an MBT
// held down refires on seat). The edge/hold is only honored when the press
// could legitimately fire (pointer locked, a gamepad pull, a touch fire
// button, or — in cursor-aim mode — a press on the game canvas itself):
// fireHoldLegit latches WITH the edge and dies with the release, so a mouse
// button held down from a garage/menu click can never walk into a battle
// firing.
//
// r2 CRITICAL FIX (41.7% click-to-fire): the edge is NOT consumed by a
// getState() read. The render loop samples getState() once per rAF and
// overwrites player input.fire each frame, but the fixed-step sim may run
// ZERO steps on any given rAF (whenever rAF outpaces the 60 Hz sim — every
// 120/144 Hz display). A read-consumed edge raised on a zero-step frame was
// erased by the next frame's read before tryFire ever sampled it, silently
// dropping ~half of all clicks. The latch now stays hot for the full buffer
// window so at least one sim step is guaranteed to see it (worst-case rAF
// gap is orders of magnitude under 250 ms). Reload times (>> 250 ms for
// every gun in the roster) make a double fire from one click impossible:
// the shot that consumes the window starts a multi-second reload, and
// tryFire refuses while reload.t > 0.
const FIRE_PRESS_BUFFER_MS = 250;
/** Revision of the stored settings record. 2: the perf meter default turned off, so revision-1 records (which saved the
 *  old default along with any other change) keep the new default. */
const SETTINGS_REVISION = 2;

const AI_DIFFICULTIES: readonly AiDifficulty[] = ['easy', 'normal', 'hard'];
const RMB_MODES: readonly RmbMode[] = ['hold', 'toggle', 'freelook']; // gunnery r1: see rmbMode

/** The mouse's three buttons' catalog keys (the catalog's en reads LMB, MMB and RMB). */
// (the space bar too: a Chinese key cap reads 空格, the manual's r41 leftover)
const MOUSE_LABELS: Readonly<Record<string, string>> = { Mouse0: 'input.mouse.left', Mouse1: 'input.mouse.middle', Mouse2: 'input.mouse.right', Space: 'input.key.space' };
const LABEL_SPECIAL: Record<string, string> = {
  Space: 'SPACE', Escape: 'ESC', Tab: 'TAB', CapsLock: 'CAPS',
  Enter: 'ENTER', NumpadEnter: 'NUM ENTER', Backspace: 'BKSP',
  ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT',
  ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL',
  AltLeft: 'L-ALT', AltRight: 'R-ALT',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', Mouse3: 'MB4', Mouse4: 'MB5',
  WheelUp: 'WHEEL ↑', WheelDown: 'WHEEL ↓',
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
};

/**
 * Short human label for a KeyboardEvent.code or synthetic MouseN/Wheel code.
 * `null`/empty (unbound) renders as an em-dash.
 * @param {?string} code
 * @returns {string}
 */
export function labelForCode(code: string | null) {
  if (!code) return '—';
  // (the mouse's buttons in the player's language: zh's hints read "LMB" beside 射击, gauntlet r4)
  const mouse = MOUSE_LABELS[code];
  if (mouse) return t(mouse);
  if (LABEL_SPECIAL[code]) return LABEL_SPECIAL[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `NUM ${code.slice(6)}`;
  return code.toUpperCase();
}

/**
 * Short human label for a gamepad button index (standard mapping).
 * @param {?number} index
 * @returns {string}
 */
export function labelForPadButton(index: number | null) {
  if (index == null || index < 0) return '—';
  return PAD_BUTTON_LABELS[index] || `PAD ${index}`;
}

function loadJson(key: string): RuntimeValue {
  try {
    const raw = localStorage.getItem(key);
    const parsed: RuntimeValue = raw ? JSON.parse(raw) : null;
    return parsed;
  } catch (_) { return null; }
}

function saveJson(key: string, value: RuntimeValue) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* private mode */ }
}

const clamp = (value: number, low: number, high: number) => (
  Math.max(low, Math.min(high, value))
);

function isRecord(value: RuntimeValue): value is Record<string, RuntimeValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAiDifficulty(value: string): value is AiDifficulty {
  return (AI_DIFFICULTIES as readonly string[]).includes(value);
}

function isRmbMode(value: string): value is RmbMode {
  return (RMB_MODES as readonly string[]).includes(value);
}

/** Squared response curve past the deadzone — fine aim near center. */
function stickCurve(v: number, deadzone: number) {
  const m = Math.abs(v);
  if (m <= deadzone) return 0;
  const n = (m - deadzone) / (1 - deadzone);
  return Math.sign(v) * n * n;
}

/**
 * Upgrade either former default keyboard layout without overwriting intentional
 * custom bindings. Shift returns to sniper toggle and Caps Lock becomes the
 * dedicated hold-to-free-look key. Left Alt remains the secondary free-look
 * key when that slot is free.
 *
 * @param {Record<string, string|null>} primary
 * @param {Record<string, string|null>} secondary
 * @returns {boolean} whether either map changed
 */
export function migrateShiftAimCapsFreeLookBindings(
  primary: Record<string, RuntimeValue>,
  secondary: Record<string, RuntimeValue>,
) {
  if (!primary || typeof primary !== 'object' ||
      !secondary || typeof secondary !== 'object') return false;

  let changed = false;
  const has = (map: Record<string, RuntimeValue>, actionId: string) => (
    Object.prototype.hasOwnProperty.call(map, actionId)
  );
  const ownsOutsideCameraLayout = (code: string) => [primary, secondary].some((map) =>
    Object.entries(map).some(([actionId, binding]) =>
      actionId !== 'sniperToggle' && actionId !== 'freeLook' && binding === code));
  const ownsOutsideFreeLook = (code: string) => [primary, secondary].some((map) =>
    Object.entries(map).some(([actionId, binding]) => actionId !== 'freeLook' && binding === code));
  const shiftFreeLookDefaults = primary.freeLook === 'ShiftLeft' &&
    (!has(primary, 'sniperToggle') || primary.sniperToggle == null);
  const legacyShiftAimDefaults = primary.sniperToggle === 'ShiftLeft' &&
    (!has(primary, 'freeLook') || primary.freeLook === 'AltLeft');

  if ((shiftFreeLookDefaults || legacyShiftAimDefaults) &&
      !ownsOutsideCameraLayout('ShiftLeft') &&
      !ownsOutsideCameraLayout('CapsLock')) {
    primary.sniperToggle = 'ShiftLeft';
    primary.freeLook = 'CapsLock';
    changed = true;
    if (!ownsOutsideFreeLook('AltLeft') &&
        (!has(secondary, 'freeLook') || secondary.freeLook == null)) {
      secondary.freeLook = 'AltLeft';
    }
  }
  return changed;
}

/**
 * Create the input layer.
 * @param {{lockElement?: HTMLElement}} [opts] - lockElement: canvas that owns pointer lock.
 * @returns {InputLayer}
 */
export function createInput(opts: { lockElement?: HTMLElement | null } = {}): InputLayer {
  const lockElement = opts.lockElement ?? null;

  function defaultKeyboardMaps(): [BindingMap, BindingMap] {
    const result: [BindingMap, BindingMap] = [{} as BindingMap, {} as BindingMap];
    for (const definition of ACTION_DEFS) {
      result[0][definition.id] = DEFAULT_BINDINGS[definition.id] ?? null;
      result[1][definition.id] = DEFAULT_BINDINGS2[definition.id] ?? null;
    }
    return result;
  }

  function migrateStoredKeyboardMaps(storedMaps: RuntimeValue[]): void {
    if (loadJson(BINDINGS_LAYOUT_KEY) === 3 || !isRecord(storedMaps[0])) return;
    if (!isRecord(storedMaps[1])) storedMaps[1] = {};
    const primary = storedMaps[0];
    const secondary = storedMaps[1];
    if (!isRecord(secondary)) return;
    if (!migrateShiftAimCapsFreeLookBindings(primary, secondary)) return;
    saveJson(BINDINGS_KEY, primary);
    saveJson(BINDINGS2_KEY, secondary);
  }

  function applyStoredKeyboardMaps(
    maps: [BindingMap, BindingMap],
    storedMaps: RuntimeValue[],
  ): void {
    for (let slot = 0; slot < 2; slot++) {
      const stored = storedMaps[slot];
      if (!isRecord(stored)) continue;
      for (const definition of ACTION_DEFS) {
        const value = stored[definition.id];
        if (typeof value === 'string' && value) maps[slot][definition.id] = value;
        else if (value === null) maps[slot][definition.id] = null;
      }
    }
    // A map saved under the diagnostics' old default (F8, the Studio's key) takes the new one; a key already taken
    // in it leaves the diagnostics unbound (dedupeKeyboardMaps)
    for (let slot = 0; slot < 2; slot++) {
      if (maps[slot].perfHud === 'F8') maps[slot].perfHud = slot === 0 ? DEFAULT_BINDINGS.perfHud ?? null : null;
    }
    // Newly introduced defaults must not steal an existing player's custom key.
    for (const action of ['smoke','lights','roofGun','atgm'] as const) {
      const primary=storedMaps[0];
      if(isRecord(primary) && Object.prototype.hasOwnProperty.call(primary,action))continue;
      const code=maps[0][action];
      if(code && storedMaps.some(stored=>isRecord(stored) && Object.entries(stored).some(([id,value])=>id!==action && value===code)))maps[0][action]=null;
    }
  }

  function dedupeKeyboardMaps(maps: [BindingMap, BindingMap]): void {
    const used = new Set<string>();
    for (let slot = 0; slot < 2; slot++) {
      for (const definition of ACTION_DEFS) {
        const code = maps[slot][definition.id];
        if (!code) continue;
        if (used.has(code)) maps[slot][definition.id] = null;
        else used.add(code);
      }
    }
  }

  function loadKeyboardMaps(): [BindingMap, BindingMap] {
    const maps = defaultKeyboardMaps();
    const storedMaps: RuntimeValue[] = [loadJson(BINDINGS_KEY), loadJson(BINDINGS2_KEY)];
    migrateStoredKeyboardMaps(storedMaps);
    saveJson(BINDINGS_LAYOUT_KEY, 3);
    applyStoredKeyboardMaps(maps, storedMaps);
    dedupeKeyboardMaps(maps);
    return maps;
  }

  function loadPadBindings(): PadBindingMap {
    const bindings = {} as PadBindingMap;
    for (const definition of ACTION_DEFS) {
      bindings[definition.id] = DEFAULT_PAD_BINDINGS[definition.id] ?? null;
    }
    const stored = loadJson(PAD_KEY);
    if (isRecord(stored)) {
      for (const definition of ACTION_DEFS) {
        const value = stored[definition.id];
        if (typeof value === 'number' && value >= 0 && value < PAD_MAX_BUTTONS) {
          bindings[definition.id] = value;
        } else if (value === null && Object.prototype.hasOwnProperty.call(stored, definition.id)) {
          bindings[definition.id] = null;
        }
      }
    }
    const used = new Set<number>();
    for (const definition of ACTION_DEFS) {
      const button = bindings[definition.id];
      if (button == null) continue;
      if (used.has(button)) bindings[definition.id] = null;
      else used.add(button);
    }
    return bindings;
  }

  // --- bindings (primary + secondary + pad) ----------------------------------
  const maps = loadKeyboardMaps();
  const padBindings = loadPadBindings();

  let codeToAction = new Map<string, ActionId>(); // code -> actionId (both keyboard slots)
  let padButtonToAction = new Map<number, ActionId>(); // button index -> actionId
  // (counted on every change of a key or pad binding: the battle's key caps are made again when it moves, battleKeyCaps.ts)
  let bindingsRevision = 0;
  function rebuildLookup() {
    bindingsRevision++;
    codeToAction = new Map<string, ActionId>();
    for (let s = 0; s < 2; s++) {
      for (const def of ACTION_DEFS) {
        const code = maps[s][def.id];
        if (code && !codeToAction.has(code)) codeToAction.set(code, def.id);
      }
    }
    padButtonToAction = new Map<number, ActionId>();
    for (const def of ACTION_DEFS) {
      const b = padBindings[def.id];
      if (b != null && !padButtonToAction.has(b)) padButtonToAction.set(b, def.id);
    }
  }
  rebuildLookup();

  function persistMaps(slot: BindingSlot) {
    saveJson(slot === 0 ? BINDINGS_KEY : BINDINGS2_KEY, maps[slot]);
  }

  function applyStoredSettings(
    settings: InputSettings,
    storedSettings: Record<string, RuntimeValue>,
  ): void {
    if (typeof storedSettings.sensitivity === 'number') settings.sensitivity = clamp(storedSettings.sensitivity, 0.2, 3);
    if (typeof storedSettings.invertY === 'boolean') settings.invertY = storedSettings.invertY;
    if (typeof storedSettings.sniperSensScale === 'number') settings.sniperSensScale = clamp(storedSettings.sniperSensScale, 0.2, 3);
    if (typeof storedSettings.aimSmoothing === 'number') settings.aimSmoothing = clamp(storedSettings.aimSmoothing, 0, 1);
    if (typeof storedSettings.padSensitivity === 'number') settings.padSensitivity = clamp(storedSettings.padSensitivity, 0.2, 3);
    if (typeof storedSettings.aiDifficulty === 'string' && isAiDifficulty(storedSettings.aiDifficulty)) {
      settings.aiDifficulty = storedSettings.aiDifficulty;
    }
    if (typeof storedSettings.rmbMode === 'string' && isRmbMode(storedSettings.rmbMode)) {
      settings.rmbMode = storedSettings.rmbMode;
    }
    if (typeof storedSettings.showPerfMeter === 'boolean' && storedSettings.revision === SETTINGS_REVISION) {
      settings.showPerfMeter = storedSettings.showPerfMeter;
    }
    if (typeof storedSettings.hideBattleUi === 'boolean') settings.hideBattleUi = storedSettings.hideBattleUi;
    if (typeof storedSettings.isometricView === 'boolean') settings.isometricView = storedSettings.isometricView;
    if (typeof storedSettings.increasedZoom === 'boolean') settings.increasedZoom = storedSettings.increasedZoom;
    if (typeof storedSettings.showDebugHud === 'boolean') settings.showDebugHud = storedSettings.showDebugHud;
    if (typeof storedSettings.showDirectionalHitValues === 'boolean') {
      settings.showDirectionalHitValues = storedSettings.showDirectionalHitValues;
    }
    if (typeof storedSettings.showAllyReload === 'boolean') settings.showAllyReload = storedSettings.showAllyReload;
    if (typeof storedSettings.showEnemyReload === 'boolean') settings.showEnemyReload = storedSettings.showEnemyReload;
    if (typeof storedSettings.armorAimOverlay === 'boolean') settings.armorAimOverlay = storedSettings.armorAimOverlay;
    if (typeof storedSettings.showHints === 'boolean') settings.showHints = storedSettings.showHints;
    if (typeof storedSettings.crewCaptions === 'boolean') settings.crewCaptions = storedSettings.crewCaptions;
    if (typeof storedSettings.muteAll === 'boolean') settings.muteAll = storedSettings.muteAll;
    if (typeof storedSettings.padDeadzone === 'number') {
      settings.padDeadzone = clamp(storedSettings.padDeadzone, PAD_DEADZONE_RANGE.min, PAD_DEADZONE_RANGE.max);
    }
    if (typeof storedSettings.alarmHeartbeat === 'boolean') settings.alarmHeartbeat = storedSettings.alarmHeartbeat;
    settings.crewVoice = normalizeCrewVoiceSetting(storedSettings.crewVoice,
      storedSettings.crewVoice === 'interface' ? getLocale() : null);
    if (typeof storedSettings.audioConcussion === 'boolean') settings.audioConcussion = storedSettings.audioConcussion;
    for (const k of VOLUME_KEYS) {
      if (typeof storedSettings[k] === 'number') settings[k] = clamp(storedSettings[k], 0, 1);
    }
    for (const k of CAMERA_NUMERIC_KEYS) {
      if (typeof storedSettings[k] === 'number') settings[k] = clampChaseSetting(k, storedSettings[k]);
    }
    if (isChaseShoulder(storedSettings.cameraShoulder)) settings.cameraShoulder = storedSettings.cameraShoulder;
  }

  // --- gameplay settings -------------------------------------------------------
  const settings: InputSettings = { ...DEFAULT_SETTINGS };
  const storedSettings = loadJson(SETTINGS_KEY);
  if (isRecord(storedSettings)) {
    applyStoredSettings(settings, storedSettings);
    if (storedSettings.crewVoice === 'english' || storedSettings.crewVoice === 'interface') {
      saveJson(SETTINGS_KEY, { ...storedSettings, crewVoice: settings.crewVoice });
    }
  }
  // 273: armour colours on once for everyone (game/armourOverlayDefault.ts): a profile that has not run the flip is
  // turned on (and its record saved so), and its one-time tip is marked due at the next battle's rollout
  {
    const flip = armourDefaultFlip(readArmourDefaultMarker(), isRecord(storedSettings), settings.armorAimOverlay);
    if (flip.turnOn) settings.armorAimOverlay = true;
    if (flip.saveSettings) saveJson(SETTINGS_KEY, { ...(storedSettings as Record<string, RuntimeValue>), armorAimOverlay: true });
    if (flip.marker) writeArmourDefaultMarker(flip.marker);
  }
  // item 259 (the lead, bar line 13: one datum, one place): Aim / free look's hold or toggle is the Right click mode alone
  // (Settings › Controls). An Accessibility toggle on the RMB action saved before it carries over to Toggle Aim once, and
  // leaves the stored record, so a later choice of Hold to Aim stands
  // (accessibilitySettings.ts ACCESSIBILITY_KEY, by its value: that module and its tokens stay out of the boot graph)
  const storedA11y = loadJson(LEGACY_A11Y_KEY);
  if (isRecord(storedA11y) && Array.isArray(storedA11y.toggles) && storedA11y.toggles.includes('freeCamera')) {
    if (settings.rmbMode === 'hold') {
      settings.rmbMode = 'toggle';
      saveJson(SETTINGS_KEY, { ...settings, revision: SETTINGS_REVISION });
    }
    saveJson(LEGACY_A11Y_KEY, { ...storedA11y, toggles: storedA11y.toggles.filter((action) => action !== 'freeCamera') });
  }

  // --- live state ----------------------------------------------------------------
  const down = new Set<string>(); // active codes — Set semantics kill key-ghosting
  const actionHandlers = new Map<ActionId, Set<ActionHandler>>(); // actionId -> Set<cb(code)>
  // Sub-frame tap latch (gameplay_feel r1): isDown() samples a LEVEL once per
  // render frame, so a physical press+release that both land between two
  // frames (fast keyboard tap at low fps; puppeteer keyboard.press) used to
  // vanish — toggle actions randomly ate quick taps. Every press edge
  // latches its actionId here; isDown() consumes the latch and reports the
  // action down for that one query even though the key is already up. Held
  // keys behave exactly as before (the latch is just cleared on first read).
  const pressLatch = new Set<ActionId>();
  // hold actions latched on by a press in toggle mode, with the control family that latched them ('Pad', 'Touch' or
  // '' for keys and mice): a latch keeps its family's fire lane live (padActive, virtualActive) as a held control does
  const toggled = new Map<ActionId, string>();
  const virtualHeld = new Set<ActionId>(); // touch HUD buttons held this frame
  const virtualMove = { x: 0, y: 0 }; // x right, y forward, both -1..1
  let virtualMoveActive = false;
  let virtualLastActiveMs = -Infinity;
  const state = Object.fromEntries(
    ACTION_DEFS.map((definition) => [definition.id, false]),
  ) as InputState;
  let enabled = true;
  let rawDX = 0;
  let rawDY = 0;
  let smDX = 0;
  let smDY = 0;
  // the phone surfaces' share of rawDX, smoothed the same way (mobile-controls-283, the turret lead cap)
  let vRawDX = 0;
  let vSmDX = 0;
  let firePressMs = -Infinity; // last legitimate fire press edge (see FIRE_PRESS_BUFFER_MS)
  let fireHoldLegit = false;   // current fire hold began as a legitimate press (full-auto gate)

  // CURSOR-AIM FALLBACK: pointer lock is unavailable in some embeds (sandboxed
  // iframes / embedded panes — requestPointerLock throws a synchronous
  // SecurityError, rejects its promise, or fires 'pointerlockerror'). Latch the
  // denial and expose it: main.ts switches the turret to cursor aim (raycast
  // through the real cursor position) and the fire gate below accepts clicks
  // landing on the game canvas. The latch clears the moment a lock actually
  // engages, so lock-capable browsers are never degraded.
  //
  // lock_retry r1 (owner: "one denial latched cursor-aim for the session"):
  // Chrome denies re-locks for ~1.3 s after an Esc exit, so the settings
  // RESUME click's in-gesture re-lock was routinely denied ONCE and the whole
  // session fell back to cursor aim. The latch is now DURABLE-only:
  //   - a denial that arrives asynchronously (promise rejection or the
  //     'pointerlockerror' event — Chrome's cooldown path) only bumps a
  //     consecutive-denial streak; the primary-button gesture retry in
  //     main.ts keeps re-attempting the lock in the meantime;
  //   - the cursor-aim latch engages only after LOCK_DENY_LATCH_STREAK
  //     consecutive denials, or IMMEDIATELY on a synchronous SecurityError
  //     throw (structurally lock-free environments: sandboxed iframes and
  //     embedded panes throw in-call — retrying those is pure churn, so
  //     requestLock also stops re-attempting after a hard denial);
  //   - any successful lock resets the streak, clears the latch and fires
  //     the onLockRestored handlers (main.ts drops/rearms the toast).
  // One physical attempt can report twice (Chrome rejects the promise AND
  // fires pointerlockerror), and the two signals can land SECONDS apart when
  // a battle-entry world build blocks the main thread between them — so the
  // streak counts at most one denial PER requestLock ATTEMPT (attempt-scoped,
  // not time-windowed).
  //
  // aim-focus 243 (owner 2026-10-23: "clicking buttons like resume, x etc ...
  // the tank ends up stuck looking at the cursors last click position"): quick
  // Esc -> RESUME / X cycles still reached the streak, because each Settings
  // close re-asked inside Chrome's refusal window (1250 ms after the player's
  // Esc, mouse_lock_controller.cc kEffectiveUserEscapeDuration), and an
  // Esc-closed panel asks with no user activation, which Chrome refuses after
  // a user unlock however late it comes. Neither refusal says anything about
  // the page, so neither counts: a refusal inside LOCK_REFUSAL_WINDOW_MS of the
  // last lock exit, or of a UI relock (LockRequest.fromUi), only reports back
  // to its caller (onRefused: Settings shows the click-to-resume veil). Touch
  // layouts never ask at all, and never aim with the cursor: the synthetic
  // mouse events a tap leaves behind sit on the tapped button.
  const LOCK_DENY_LATCH_STREAK = 3;
  const LOCK_REFUSAL_WINDOW_MS = 1500; // Chrome's 1250 ms plus event latency
  let lockDenied = false;    // durable cursor-aim latch (see above)
  let lockDenyStreak = 0;    // consecutive denied ATTEMPTS since the last lock
  let lockHardDenied = false; // sync SecurityError seen — stop re-attempting
  let lockAttemptSeq = 0;     // bumped by every requestLock() call
  let lockDeniedAttempt = 0;  // attempt id already counted into the streak
  let lockAttemptCounts = true; // a refusal of the current attempt is evidence the page cannot lock
  let lockAttemptRefused: ((retryInMs: number) => void) | null = null; // the current attempt's onRefused
  let lockHeld = false;       // the canvas held the lock at the last pointerlockchange
  // (round 5 Q2) A lock lands a task after its request: an attempt releaseLock withdrew before its answer has its lock
  // released as it lands (a later request supersedes the withdrawal). -1: none.
  let lockEngagedAttempt = 0; // attempt id whose lock last engaged
  let lockWithdrawnAttempt = -1;
  let lockExitMs = -Infinity; // when the canvas last lost the lock
  // photo-from-pause-279: when the browser took the lock unasked (the player's Esc, a lost page; no release of ours),
  // the start of Chrome's refusal window, and a UI relock waiting it out (relockWaitMs): Resume closes Settings and runs
  // the battle at once, and the lock lands as the window closes. Any release withdraws the wait.
  let userExitMs = -Infinity;
  let lockWait: ReturnType<typeof setTimeout> | null = null;
  const withdrawLockWait = () => { if (lockWait !== null) { clearTimeout(lockWait); lockWait = null; } };
  // (settings-unify-278 fix-back) who freed the pointer that is free now (null: the browser, an Esc or a lost page), and
  // the owner of a release asked for, until its unlock lands; the next lock clears both. Holding claims beside them.
  let releaseOwner: PointerUnlockOwner | null = null;
  let pendingReleaseOwner: PointerUnlockOwner | null = null;
  const unlockClaims = new Set<{ readonly owner: PointerUnlockOwner; readonly holds: () => boolean }>();
  // Cursor-aim point: the last cursor position over the game canvas. Menus
  // (setEnabled(false)), a press on anything else and focus loss forget it, so
  // the fallback aims through the screen centre until the cursor moves over
  // the battle again — never at the button that closed a menu.
  let cursorClientX: number | null = null;
  let cursorClientY: number | null = null;
  const forgetCursor = () => { cursorClientX = null; cursorClientY = null; };
  // cursor-aim-pan-274: the cursor left the page (an embedded pane's host, another window). The aim point stays where
  // it was; only the edge pan stops, so a cursor parked outside never spins the view.
  let cursorOffPage = false;
  const lockDeniedHandlers = new Set<() => void>();
  const lockRestoredHandlers = new Set<() => void>();
  // content_breadth r6 (minor: first aggressive click swallowed in no-lock
  // environments): the FIRST canvas click is what TRIGGERS the
  // pointerlockerror -> cursor-aim latch, so at press time lockDenied is
  // still false and the fire edge never latched — the click died and only
  // the SECOND click fired. Remember the last canvas-targeted fire press;
  // when the denial lands (well inside FIRE_PRESS_BUFFER_MS), re-arm that
  // edge retroactively. Lock-CAPABLE browsers are untouched: their
  // lock-acquiring click still never latches (no denial event follows), so
  // re-locking after a pause still can't pop a shot. lock_retry r1: the
  // re-arm runs on EVERY denial (soft ones included) — a battle click whose
  // lock attempt got cooldown-denied still fires.
  let lastCanvasFirePressMs = -Infinity;
  function noteLockDenied(hard: boolean) {
    if (hard) lockHardDenied = true;
    const firstReport = lockDeniedAttempt !== lockAttemptSeq;
    lockDeniedAttempt = lockAttemptSeq; // count each attempt exactly once
    if (firstReport && (hard || lockAttemptCounts)) lockDenyStreak += 1;
    if (nowMillis() - lastCanvasFirePressMs < FIRE_PRESS_BUFFER_MS) {
      firePressMs = lastCanvasFirePressMs; // re-arm the swallowed click
      fireHoldLegit = true; // a canvas press still held is full-auto too
      if (togglesOn('fire')) toggled.set('fire', ''); // and a toggled one latches
    }
    if ((hard || lockDenyStreak >= LOCK_DENY_LATCH_STREAK) && !lockDenied) {
      lockDenied = true;
      for (const cb of [...lockDeniedHandlers]) cb();
    }
    const refused = firstReport ? lockAttemptRefused : null;
    lockAttemptRefused = null;
    if (refused) refused(Math.max(0, Math.ceil(lockExitMs + LOCK_REFUSAL_WINDOW_MS - nowMillis())));
  }
  /** One pointer-lock attempt (requestLock decides whether it waits first). */
  function askLock(request: LockRequest) {
    if (!lockElement || document.pointerLockElement === lockElement || lockHardDenied) return;
    lockAttemptSeq += 1; // denial reports below count once per attempt
    lockAttemptCounts = !request.fromUi && nowMillis() - lockExitMs >= LOCK_REFUSAL_WINDOW_MS;
    lockAttemptRefused = request.onRefused ?? null;
    try {
      const p = lockElement.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => noteLockDenied(false));
    } catch (_) { noteLockDenied(true); /* hard — cursor-aim takes over */ }
  }
  function noteLockEngaged() {
    withdrawLockWait();
    lockEngagedAttempt = lockAttemptSeq;
    lockAttemptRefused = null;
    lockDenyStreak = 0;
    lockHardDenied = false;
    if (lockDenied) {
      lockDenied = false;
      for (const cb of [...lockRestoredHandlers]) cb();
    }
  }

  const nowMillis = () =>
    (typeof performance !== 'undefined' ? performance.now() : Date.now());

  const controlFamily = (code: string) => (code.startsWith('Pad') ? 'Pad' : code.startsWith('Touch') ? 'Touch' : '');
  const latchedBy = (family: string) => {
    for (const source of toggled.values()) if (source === family) return true;
    return false;
  };
  /** Hold-or-toggle: the player set this action to toggle. The RMB action's is its own Right click mode alone (item 259:
   *  one datum), never the generic latch. */
  const togglesOn = (actionId: ActionId) => actionId !== 'freeCamera' && A11Y.toggles.has(actionId);

  function firePress(actionId: ActionId, code: string, evt?: Event) {
    // Latch the single-shot fire edge. Presses that could never fire anyway —
    // mouse clicks without pointer lock (menus, the lock-acquiring click
    // itself) — are ignored, so re-locking after a pause can't pop a shot.
    // CURSOR-AIM FALLBACK: when pointer lock is unavailable (lockDenied) a
    // click ON THE GAME CANVAS is a legitimate fire press — battle clicks in
    // no-lock environments must fire even though the same mousedown also
    // re-attempts (and re-fails) the lock. Clicks on UI elements (garage
    // BATTLE button, settings panel, end overlay) still never latch: their
    // event target is the UI node, not the canvas. Key presses can't land on
    // overlays, so a keyboard-bound fire always latches in this mode (the
    // settings panel disables the whole layer while open).
    const toggle = togglesOn(actionId);
    if (actionId === 'fire' &&
        (code.startsWith('Pad') || code.startsWith('Touch') || !lockElement ||
         document.pointerLockElement === lockElement ||
         (lockDenied && evt &&
          (evt.target === lockElement || evt.type === 'keydown')))) {
      if (toggle && toggled.delete('fire')) {
        fireHoldLegit = false; // the press that ends a toggled burst fires nothing
      } else {
        if (toggle) toggled.set('fire', controlFamily(code));
        firePressMs = nowMillis();
        fireHoldLegit = true; // holding (or a toggled latch) from this press is full-auto
      }
    } else if (actionId === 'fire' && evt && evt.target === lockElement) {
      // content_breadth r6: canvas click before the no-lock latch — remember
      // it so noteLockDenied can re-arm the edge (see lastCanvasFirePressMs).
      lastCanvasFirePressMs = nowMillis();
    } else if (toggle && actionId !== 'fire' && !toggled.delete(actionId)) {
      toggled.set(actionId, controlFamily(code));
    }
    // A toggled action's level is its latch, so no sub-frame tap is queued for it (one would report the press that
    // released the latch as one more frame held).
    if (!toggle) pressLatch.add(actionId); // consumed by the next isDown(actionId) query
    const set = actionHandlers.get(actionId);
    if (!set) return;
    for (const cb of set) cb(code);
  }

  function press(code: string, evt?: Event) {
    if (!enabled) return;
    const actionId = codeToAction.get(code);
    if (actionId && evt && evt.cancelable &&
        (code === 'Space' || code === 'Tab' ||
         code === 'CapsLock' || code.startsWith('Arrow') || code.startsWith('Alt'))) {
      evt.preventDefault(); // keep bound nav keys from scrolling/refocusing
    }
    const wasDown = down.has(code);
    down.add(code);
    if (actionId && !wasDown) firePress(actionId, code, evt);
  }

  function release(code: string) {
    down.delete(code);
  }

  // --- gamepad polling -------------------------------------------------------------
  // Polled at most once per few ms from getState()/isDown()/consumeMouseDelta()
  // so the pad behaves exactly like held keys without its own rAF loop.
  const padHeld = new Set<ActionId>(); // actionIds held via pad buttons or move stick
  const padPrevPressed: boolean[] = new Array(PAD_MAX_BUTTONS).fill(false);
  const padAim = { x: 0, y: 0 }; // curved right-stick deflection (-1..1)
  const padMove = { x: 0, y: 0 }; // curved left-stick deflection (-1..1)
  const padRawMove = { x: 0, y: 0 };
  const padTriggers = { left: 0, right: 0 };
  let padButtonBits = 0;
  let padConnected = false;
  let padLastActiveMs = -Infinity;
  let padLastPollMs = -1;
  // PERF (GC): navigator.getGamepads() allocates a fresh array every call in
  // Chromium — skip polling entirely until the browser reports a pad. The
  // 'gamepadconnected' event fires on page load too when one is already
  // plugged in, so nothing is missed.
  let padEverConnected = false;
  const onPadConnected = () => { padEverConnected = true; };
  // (boot-261) Adding the first gamepad listener starts Chrome's gamepad service through a synchronous round trip to
  // the browser process (GamepadStartPolling): 1-2 ms on a quiet page, 0.27-0.61 s inside the Garage build on the
  // boot-259 phone census, where the browser process is busy with the boot. watchGamepads adds it afterwards.
  let padWatching = false;
  function watchGamepads(): void {
    if (padWatching || typeof window === 'undefined') return;
    padWatching = true;
    window.addEventListener('gamepadconnected', onPadConnected);
  }

  function resetPadState(): void {
    padHeld.clear();
    padAim.x = 0;
    padAim.y = 0;
    padMove.x = 0;
    padMove.y = 0;
    padRawMove.x = 0;
    padRawMove.y = 0;
    padTriggers.left = 0;
    padTriggers.right = 0;
    padButtonBits = 0;
    padConnected = false;
  }

  function firstConnectedPad(): Gamepad | null {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads
      ? navigator.getGamepads() : null;
    if (!pads) return null;
    for (const pad of pads) {
      if (pad?.connected) return pad;
    }
    return null;
  }

  function readPadAxes(pad: Gamepad): boolean {
    const axes = pad.axes || [];
    const leftX = axes.length > 0 ? axes[0] : 0;
    const leftY = axes.length > 1 ? axes[1] : 0;
    const rightX = axes.length > 2 ? axes[2] : 0;
    const rightY = axes.length > 3 ? axes[3] : 0;
    padRawMove.x = leftX;
    padRawMove.y = leftY;
    const deadzone = settings.padDeadzone;
    padMove.x = stickCurve(leftX, deadzone);
    padMove.y = stickCurve(leftY, deadzone);
    padAim.x = stickCurve(rightX, deadzone);
    padAim.y = stickCurve(rightY, deadzone);
    return Math.abs(leftX) > deadzone || Math.abs(leftY) > deadzone ||
      Math.abs(rightX) > deadzone || Math.abs(rightY) > deadzone;
  }

  function pollPadButtons(pad: Gamepad): boolean {
    let active = false;
    const buttonCount = Math.min(pad.buttons.length, PAD_MAX_BUTTONS);
    for (let index = 0; index < buttonCount; index++) {
      const button = pad.buttons[index];
      const pressed = !!button &&
        (button.pressed || button.value > PAD_TRIGGER_THRESHOLD);
      if (pressed) { active = true; padButtonBits |= 1 << index; }
      if (index === 6) padTriggers.left = button?.value ?? 0;
      if (index === 7) padTriggers.right = button?.value ?? 0;
      const wasPressed = padPrevPressed[index];
      padPrevPressed[index] = pressed;
      if (!enabled) continue;
      const actionId = padButtonToAction.get(index);
      if (!actionId) continue;
      if (pressed) padHeld.add(actionId);
      if (pressed && !wasPressed) firePress(actionId, `Pad${index}`);
    }
    for (let index = buttonCount; index < PAD_MAX_BUTTONS; index++) {
      padPrevPressed[index] = false;
    }
    return active;
  }

  function updatePadMovementActions(): void {
    if (!enabled) return;
    if (padRawMove.y < -PAD_MOVE_THRESHOLD) padHeld.add('forward');
    if (padRawMove.y > PAD_MOVE_THRESHOLD) padHeld.add('back');
    if (padRawMove.x < -PAD_MOVE_THRESHOLD) padHeld.add('left');
    if (padRawMove.x > PAD_MOVE_THRESHOLD) padHeld.add('right');
  }

  function pollPad() {
    if (!padEverConnected) return;
    const nowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (padLastPollMs >= 0 && nowMs - padLastPollMs < 4) return;
    padLastPollMs = nowMs;
    resetPadState();
    const pad = firstConnectedPad();
    if (!pad) {
      padPrevPressed.fill(false);
      return;
    }
    padConnected = true;
    // both always run: a deflected stick must not skip the buttons' poll (held triggers and edges)
    const axesActive = readPadAxes(pad);
    const buttonsActive = pollPadButtons(pad);
    const anyActivity = axesActive || buttonsActive;
    updatePadMovementActions();
    if (anyActivity) padLastActiveMs = nowMs;
  }

  // --- DOM listeners ----------------------------------------------------------------
  const onKeyDown = (event: KeyboardEvent) => {
    // a key typed into a field is the field's (Kevin, 276: the Garage search's space was the handbrake, its default
    // prevented, so no space was ever typed)
    if (isTypingTarget(event)) return;
    if (!event.repeat) press(event.code, event);
    else if (enabled) down.add(event.code);
  };
  const onKeyUp = (event: KeyboardEvent) => release(event.code);
  const onMouseDown = (event: MouseEvent) => {
    if (event.target !== lockElement) forgetCursor(); // a menu or HUD press is never an aim point
    press(`Mouse${event.button}`, event);
  };
  const onMouseUp = (event: MouseEvent) => release(`Mouse${event.button}`);
  // a mouseout with no element to go to has left the page
  const onMouseOut = (event: MouseEvent) => { if (!event.relatedTarget) cursorOffPage = true; };
  const onMouseMove = (event: MouseEvent) => {
    // cursor-aim raycasts through the cursor, but only once it moves over the battle itself
    if (event.target === lockElement) {
      cursorClientX = event.clientX;
      cursorClientY = event.clientY;
      cursorOffPage = false;
    }
    if (lockElement && document.pointerLockElement === lockElement) {
      rawDX += event.movementX;
      rawDY += event.movementY;
    }
  };
  // Wheel notches fire press edges for whatever action WheelUp/WheelDown maps
  // to (zoom by default) — rebindable like any key, no held state. Gated on
  // pointer lock (like fire): without lock the wheel belongs to whatever UI
  // sits under the cursor, so scrolling a menu must never step the gun zoom.
  // CURSOR-AIM FALLBACK: with the lock unavailable, notches over the game
  // canvas itself do step the zoom (menus still own their own scroll).
  // 2026-09-19: one press per NOTCH of travel (wheelNotches.ts), so a trackpad scroll or pinch — dozens of
  // small events — walks the zoom ladder at the pace of the gesture instead of racing to its end.
  const wheelNotcher = createWheelNotcher();
  const onWheel = (event: WheelEvent) => {
    if (!enabled || event.deltaY === 0) return;
    if (lockElement && document.pointerLockElement !== lockElement &&
        !(lockDenied && event.target === lockElement)) return;
    const notches = wheelNotcher.push(event);
    if (!notches) return;
    const code = notches < 0 ? 'WheelUp' : 'WheelDown';
    const actionId = codeToAction.get(code);
    if (!actionId) return;
    for (let remaining = Math.min(Math.abs(notches), 3); remaining > 0; remaining--) firePress(actionId, code, event);
  };
  const onBlurClear = () => {
    down.clear();
    pressLatch.clear();
    toggled.clear();
    virtualHeld.clear();
    virtualMove.x = 0; virtualMove.y = 0; virtualMoveActive = false;
    resetPadState();
    firePressMs = -Infinity;
    lastCanvasFirePressMs = -Infinity;
    fireHoldLegit = false;
    rawDX = 0; rawDY = 0; smDX = 0; smDY = 0; vRawDX = 0; vSmDX = 0;
    forgetCursor();
  };
  const onContextMenu = (event: MouseEvent) => event.preventDefault();

  window.addEventListener('keydown', onKeyDown);
  // typing-keys: a release only lets go of a held key, so a key held as the focus moved into a field never sticks
  // typing-keys: a release only lets go of a held key, so a key held as the focus moved into a field never sticks
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseout', onMouseOut);
  window.addEventListener('wheel', onWheel, { passive: true });
  window.addEventListener('blur', onBlurClear);
  document.addEventListener('visibilitychange', () => { if (document.hidden) onBlurClear(); });
  window.addEventListener('contextmenu', onContextMenu);
  // CURSOR-AIM FALLBACK: browsers that deny the lock asynchronously report it
  // here (no promise, no throw) — a SOFT denial (streak); a successful lock
  // resets the streak and clears/announces the latch (noteLockEngaged). Losing
  // the lock opens the browser's refusal window (LOCK_REFUSAL_WINDOW_MS).
  document.addEventListener('pointerlockerror', () => noteLockDenied(false));
  document.addEventListener('pointerlockchange', () => {
    const held = !!lockElement && document.pointerLockElement === lockElement;
    if (held) noteLockEngaged();
    else if (lockHeld) {
      lockExitMs = nowMillis();
      if (pendingReleaseOwner === null) userExitMs = lockExitMs;
      // the unlock lands: its release's owner owns the free pointer (none asked: the browser's Esc or a lost page)
      releaseOwner = pendingReleaseOwner;
      pendingReleaseOwner = null;
    }
    lockHeld = held;
    if (held && lockWithdrawnAttempt === lockAttemptSeq) {
      lockWithdrawnAttempt = -1;
      document.exitPointerLock?.(); // (round 5 Q2) its caller gave the cursor back before it landed (its owner kept)
    } else if (held) {
      releaseOwner = null;
      pendingReleaseOwner = null;
    }
  });

  const isHeld = (actionId: ActionId) => (togglesOn(actionId) ? toggled.has(actionId) :
    (maps[0][actionId] !== null && down.has(maps[0][actionId])) ||
    (maps[1][actionId] !== null && down.has(maps[1][actionId])) ||
    padHeld.has(actionId) || virtualHeld.has(actionId));

  const api: InputLayer = {
    /** Ordered action metadata for UI listings. */
    actionDefs: ACTION_DEFS,

    /** @param {?string} code @returns {string} display label */
    labelFor: labelForCode,

    /** @param {?number} index @returns {string} display label for a pad button */
    padLabelFor: labelForPadButton,

    bindingsRevision: () => bindingsRevision,

    /** Snapshot of every action's held state (cached object, no allocation).
     *  `fire` is press edge OR legitimate hold: a click buffers one shot; a
     *  control still held keeps fire hot, so the gun refires as each reload
     *  completes (full-auto — see FIRE_PRESS_BUFFER_MS block). */
    getState() {
      pollPad();
      for (const def of ACTION_DEFS) state[def.id] = enabled && isHeld(def.id);
      // Edge: NOT consumed by the read (see FIRE_PRESS_BUFFER_MS): it stays
      // hot for the whole buffer window so a fixed sim step is guaranteed to
      // sample it even when this rAF ran zero steps. tryFire's reload gate
      // makes a double fire from one click impossible.
      // Hold: full-auto only while the hold that latched the edge persists —
      // release drops the gate, and a hold that never latched (menu click,
      // lock-acquiring click) never fires.
      const fireHeld = isHeld('fire');
      if (!fireHeld) fireHoldLegit = false;
      // Air Support: with the strike view up the trigger calls the strike (game/playerBattleActions.ts), never the gun
      state.fire = enabled && !strikeView.open && ((nowMillis() - firePressMs < FIRE_PRESS_BUFFER_MS) ||
        (fireHoldLegit && fireHeld));
      return state;
    },

    /** @param {string} actionId @returns {boolean} action currently held, OR
     *  tapped since the last query (sub-frame press+release latch — a fast
     *  taps still register even when both key events land between two render
     *  frames; see pressLatch above). */
    isDown(actionId) {
      pollPad();
      if (!enabled) return false;
      if (isHeld(actionId)) {
        pressLatch.delete(actionId);
        return true;
      }
      if (pressLatch.has(actionId)) {
        pressLatch.delete(actionId); // one-shot: report the tap exactly once
        return true;
      }
      return false;
    },

    /**
     * Subscribe to an action's press edge (key-repeat filtered). Fires for
     * primary/secondary keys, bound mouse buttons, wheel notches and pad
     * buttons alike; `code` tells which physical control fired.
     * @param {string} actionId
     * @param {(code:string)=>void} cb
     * @returns {() => void} unsubscribe
     */
    onAction(actionId, cb) {
      let set = actionHandlers.get(actionId);
      if (!set) { set = new Set(); actionHandlers.set(actionId, set); }
      set.add(cb);
      return () => set.delete(cb);
    },

    /** @param {number} [slot=0] @returns {Record<string,?string>} copy of a bindings column */
    getBindings(slot = 0) { return { ...maps[slot] }; },

    /** @param {string} actionId @param {number} [slot=0] @returns {?string} bound code */
    getBinding(actionId, slot = 0) { return maps[slot][actionId]; },

    /**
     * Which (action, slot) other than (excludeId, excludeSlot) already uses `code`.
     * @param {string} code
     * @param {?string} excludeId
     * @param {number} [excludeSlot=0]
     * @returns {?{actionId:string, slot:number}}
     */
    findConflict(code, excludeId, excludeSlot = 0) {
      if (!code) return null;
      for (const s of [0, 1] as const) {
        for (const def of ACTION_DEFS) {
          if (def.id === excludeId && s === excludeSlot) continue;
          if (maps[s][def.id] === code) return { actionId: def.id, slot: s };
        }
      }
      return null;
    },

    /** Bind `code` (or null to clear) to an action's slot and persist. Caller
     *  resolves conflicts first. */
    setBinding(actionId, code, slot = 0) {
      maps[slot][actionId] = code || null;
      rebuildLookup();
      persistMaps(slot);
    },

    /** Conflict resolution: (actionId, slot) takes `code`, the conflicting
     *  (otherId, otherSlot) inherits actionId's old code from that slot. */
    swapBindings(actionId, slot, otherId, otherSlot, code) {
      const old = maps[slot][actionId];
      maps[otherSlot][otherId] = old || null;
      maps[slot][actionId] = code || null;
      rebuildLookup();
      persistMaps(0);
      persistMaps(1);
    },

    /** @param {string} actionId @returns {?number} bound pad button index */
    getPadBinding(actionId) { return padBindings[actionId]; },

    /**
     * Which action other than excludeId already uses pad button `index`.
     * @returns {?{actionId:string}}
     */
    findPadConflict(index, excludeId) {
      if (index == null) return null;
      for (const def of ACTION_DEFS) {
        if (def.id === excludeId) continue;
        if (padBindings[def.id] === index) return { actionId: def.id };
      }
      return null;
    },

    /** Bind pad button `index` (or null to clear) to an action and persist. */
    setPadBinding(actionId, index) {
      padBindings[actionId] = index == null ? null : index;
      rebuildLookup();
      saveJson(PAD_KEY, padBindings);
    },

    /** Pad conflict resolution: actionId takes `index`, otherId inherits the old button. */
    swapPadBindings(actionId, otherId, index) {
      const old = padBindings[actionId];
      padBindings[otherId] = old == null ? null : old;
      padBindings[actionId] = index == null ? null : index;
      rebuildLookup();
      saveJson(PAD_KEY, padBindings);
    },

    /** Restore all default bindings (primary, secondary, pad) and persist. */
    resetBindings() {
      for (const def of ACTION_DEFS) {
        maps[0][def.id] = DEFAULT_BINDINGS[def.id] ?? null;
        maps[1][def.id] = DEFAULT_BINDINGS2[def.id] ?? null;
        padBindings[def.id] = DEFAULT_PAD_BINDINGS[def.id] ?? null;
      }
      rebuildLookup();
      persistMaps(0);
      persistMaps(1);
      saveJson(PAD_KEY, padBindings);
    },

    /** @returns {boolean} a gamepad is connected right now */
    isPadConnected() {
      pollPad();
      return padConnected;
    },

    /** @returns {boolean} a pad was touched in the last few seconds (used to
     *  relax the pointer-lock fire gate for controller players) */
    padActive() {
      pollPad();
      const nowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      return padConnected && (nowMs - padLastActiveMs < PAD_ACTIVE_WINDOW_MS || latchedBy('Pad'));
    },

    /** Curved left-stick deflection for analog driving. @param {{x:number,y:number}} out */
    getPadMove(out) {
      pollPad();
      out.x = padMove.x;
      out.y = padMove.y;
      return out;
    },

    getPadSnapshot(out) {
      pollPad();
      out.connected = padConnected;
      out.leftX = padMove.x;
      out.leftY = padMove.y;
      out.rightX = padAim.x;
      out.rightY = padAim.y;
      out.leftTrigger = padTriggers.left;
      out.rightTrigger = padTriggers.right;
      out.buttons = padButtonBits;
      return out;
    },

    /** Set the mobile driving stick. x is screen-right; y is forward. */
    setVirtualMove(x, y) {
      virtualMove.x = clamp(Number(x) || 0, -1, 1);
      virtualMove.y = clamp(Number(y) || 0, -1, 1);
      virtualMoveActive = Math.abs(virtualMove.x) > 0.025 || Math.abs(virtualMove.y) > 0.025;
      virtualLastActiveMs = nowMillis();
    },

    /** Read the mobile driving stick and report whether it is deflected. */
    getVirtualMove(out) {
      out.x = virtualMove.x;
      out.y = virtualMove.y;
      return virtualMoveActive;
    },

    /** Feed a touch-drag aim delta through the same smoothing/sign path as a mouse. */
    addVirtualAim(dx, dy) {
      if (!enabled) return;
      rawDX += Number(dx) || 0;
      vRawDX += Number(dx) || 0;
      rawDY += Number(dy) || 0;
      virtualLastActiveMs = nowMillis();
    },

    /** Press/release/tap a named action from the mobile HUD. */
    pressVirtual(actionId) {
      if (!enabled || !Object.prototype.hasOwnProperty.call(state, actionId)) return;
      const wasDown = virtualHeld.has(actionId);
      virtualHeld.add(actionId);
      virtualLastActiveMs = nowMillis();
      if (!wasDown) firePress(actionId, `Touch:${actionId}`);
    },
    releaseVirtual(actionId) { virtualHeld.delete(actionId); },
    tapVirtual(actionId) {
      api.pressVirtual(actionId);
      api.releaseVirtual(actionId);
    },

    /** Recent touch activity relaxes pointer-lock-only fire gating. A touch
     *  button still held IS current activity — a static full-auto fire hold
     *  must not go stale after the 4 s window (belts empty in 10-100 s). */
    virtualActive() {
      return virtualHeld.size > 0 || virtualMoveActive || latchedBy('Touch') ||
        nowMillis() - virtualLastActiveMs < PAD_ACTIVE_WINDOW_MS;
    },

    /** Coarse-pointer devices use the Blitz-style touch HUD and skip pointer
     *  lock. The responsive layout contract deliberately separates available
     *  space from interaction mode: a narrow mouse window keeps desktop aim,
     *  while a laptop-width iPad keeps touch controls (its panels follow its space: docked held wide, folded upright). */
    isTouchLayout() {
      const responsiveInput = typeof document !== 'undefined'
        ? document.body?.dataset?.cotInput
        : '';
      if (responsiveInput === 'coarse') return true;
      if (responsiveInput === 'fine') return false;

      // Early-boot/test fallback before responsiveLayout has annotated body.
      // Pointer capability—not viewport width—is the control-mode authority.
      const mm = typeof matchMedia === 'function' ? matchMedia : null;
      const coarse = !!mm && mm('(pointer: coarse)').matches;
      const fine = !!mm && mm('(pointer: fine)').matches;
      return coarse && !fine;
    },

    /** @returns {{sensitivity:number,invertY:boolean,sniperSensScale:number,
     *  aimSmoothing:number,padSensitivity:number,aiDifficulty:string,
     *  showPerfMeter:boolean,showDebugHud:boolean,showDirectionalHitValues:boolean,
     *  armorAimOverlay:boolean,
     *  rmbMode:('hold'|'toggle'|'freelook')}} live settings object */
    getSettings() { return settings; },

    /** Set + clamp + persist one gameplay setting. Numeric input is parsed
     *  with Number() and CLAMPED into range — typing 0 into a 0.2-minimum
     *  field lands on 0.2, never on the silent default (the old `+value || 1`
     *  treated 0 as falsy and quietly reset the field to 1.0×). The default
     *  is reserved for genuinely non-numeric input (NaN). */
    setSetting(key, value, persist = true) {
      const num = (fallback: number, lo: number, hi: number) => {
        const n = Number(value);
        return clamp(Number.isFinite(n) ? n : fallback, lo, hi);
      };
      if (key === 'invertY') settings.invertY = !!value;
      else if (key === 'showPerfMeter') settings.showPerfMeter = !!value;
      else if (key === 'hideBattleUi') settings.hideBattleUi = !!value;
      else if (key === 'isometricView') settings.isometricView = !!value;
      else if (key === 'increasedZoom') settings.increasedZoom = !!value;
      else if (key === 'showDebugHud') settings.showDebugHud = !!value;
      else if (key === 'showDirectionalHitValues') settings.showDirectionalHitValues = !!value;
      else if (key === 'showAllyReload') settings.showAllyReload = !!value;
      else if (key === 'showEnemyReload') settings.showEnemyReload = !!value;
      else if (key === 'armorAimOverlay') settings.armorAimOverlay = !!value;
      else if (key === 'showHints') settings.showHints = !!value;
      else if (key === 'crewCaptions') settings.crewCaptions = !!value;
      else if (key === 'muteAll') settings.muteAll = !!value;
      else if (key === 'padDeadzone') settings.padDeadzone = num(PAD_DEADZONE_DEFAULT, PAD_DEADZONE_RANGE.min, PAD_DEADZONE_RANGE.max);
      else if (key === 'alarmHeartbeat') settings.alarmHeartbeat = !!value;
      else if (key === 'audioConcussion') settings.audioConcussion = !!value;
      else if (key === 'crewVoice') {
        if (isCrewVoiceSetting(value)) settings.crewVoice = value;
      }
      else if (key === 'sensitivity') settings.sensitivity = num(1, 0.2, 3);
      else if (key === 'sniperSensScale') settings.sniperSensScale = num(1, 0.2, 3);
      else if (key === 'aimSmoothing') settings.aimSmoothing = num(0.5, 0, 1);
      else if (key === 'padSensitivity') settings.padSensitivity = num(1, 0.2, 3);
      else if (key === 'aiDifficulty') {
        if (typeof value === 'string' && isAiDifficulty(value)) settings.aiDifficulty = value;
      } else if (key === 'rmbMode') {
        if (typeof value === 'string' && isRmbMode(value)) settings.rmbMode = value;
      }
      else if (key === 'cameraShoulder') {
        if (isChaseShoulder(value)) settings.cameraShoulder = value;
      }
      else if (isCameraNumericKey(key)) settings[key] = clampChaseSetting(key, value);
      else if (VOLUME_KEYS.includes(key)) settings[key] = num(0, 0, 1);
      if (persist) saveJson(SETTINGS_KEY, { ...settings, revision: SETTINGS_REVISION });
    },

    releaseToggles() {
      if (!toggled.size) return;
      if (toggled.has('fire')) fireHoldLegit = false;
      toggled.clear();
    },

    /**
     * Drain this frame's aim delta: EMA-smoothed (player-tunable, 0 = raw),
     * sensitivity-scaled, invert-Y applied, extra sniper scaling when `sniper`
     * is true. Right-stick pad aim is merged in with its own sensitivity.
     *
     * SIGN CONTRACT (controls-sign fix — do not "simplify" this away):
     *   out.x is a WORLD-YAW delta, not a screen-pixel delta. Its consumer is
     *   cameraRig, which integrates it as `aimYaw += mouseDX * sens` for both
     *   normal aim and held gun/free aim, and this project's yaw convention
     *   is forwardAxis(yaw) = [sin yaw, 0, cos yaw] (ARCHITECTURE §1.1). In a
     *   Y-up right-handed world, a camera looking along +Z has screen-right =
     *   world -X (three.js Matrix4.lookAt: x_axis = up × (eye-target)), so
     *   INCREASING yaw swings the view/gun toward screen-LEFT. Feeding raw
     *   movementX straight through therefore panned the camera and slewed the
     *   turret the wrong way on every mouse move (user report: "turning right
     *   with mouse actually turns tank left"; measured before this fix as a
     *   -0.64 NDC-x bore swing for a +240 px movementX on m1a1_abrams_hc, -0.40 on
     *   tiger1 — see the direction-aware assertions in tools/controls-probe.mjs).
     *   Hence the negation below: physical mouse-right (movementX > 0) becomes
     *   a yaw DECREASE, which is a screen-RIGHT swing.
     *   out.y stays in screen convention (down-positive) because the rig
     *   already negates it itself (`aimPitch -= mouseDY * sens`) — pitch was
     *   never inverted and must not be touched.
     *   The cursor-aim fallback path does NOT come through here (it raycasts
     *   through getCursorNdc), and it was already correct — see the probe.
     *
     * @param {{x:number,y:number}} out
     * @param {number} dt - render delta seconds
     * @param {boolean} [sniper=false]
     * @returns {{x:number,y:number}} out - x: yaw delta (world-yaw sign),
     *   y: pitch delta (screen sign, down-positive)
     */
    consumeMouseDelta(out, dt, sniper = false) {
      pollPad();
      const tau = settings.aimSmoothing * MAX_SMOOTH_TAU_S;
      if (tau < 0.001) {
        // raw mode: pass deltas through 1:1, keep the EMA state drained
        smDX = rawDX;
        smDY = rawDY;
        vSmDX = vRawDX;
      } else {
        const k = dt > 0 ? 1 - Math.exp(-dt / tau) : 1;
        smDX += (rawDX - smDX) * k;
        smDY += (rawDY - smDY) * k;
        vSmDX += (vRawDX - vSmDX) * k;
      }
      rawDX = 0; rawDY = 0; vRawDX = 0;
      if (Math.abs(vSmDX) < 0.005) vSmDX = 0;
      if (Math.abs(smDX) < 0.005) smDX = 0;
      if (Math.abs(smDY) < 0.005) smDY = 0;
      const sniperScale = sniper ? settings.sniperSensScale : 1;
      const s = settings.sensitivity * sniperScale;
      const inv = settings.invertY ? -1 : 1;
      // -1 on x: screen-right (movementX > 0) is a yaw DECREASE (see the SIGN
      // CONTRACT above). Right-stick aim gets the same flip — a stick pushed
      // right must swing the gun right.
      out.x = -smDX * s;
      out.y = smDY * s * inv;
      // the phone's share of x (the rest, x - vx, is the mouse's): the camera rig caps only this share
      out.vx = -vSmDX * s;
      if (enabled && (padAim.x !== 0 || padAim.y !== 0)) {
        const ps = PAD_AIM_RATE * dt * settings.padSensitivity * sniperScale;
        out.x -= padAim.x * ps;
        out.y += padAim.y * ps * inv;
      }
      return out;
    },

    watchGamepads,

    /** Gate the whole layer (settings menu open). Disabling clears held state;
     *  any pending fire edge dies on either flank of the toggle. */
    setEnabled(v) {
      enabled = !!v;
      firePressMs = -Infinity;
      fireHoldLegit = false; // a hold never survives a menu open/close
      pressLatch.clear(); // taps must not queue across a menu open/close
      toggled.clear(); // nor does a toggled hold survive one
      if (!enabled) {
        down.clear();
        padHeld.clear();
        virtualHeld.clear();
        virtualMove.x = 0; virtualMove.y = 0; virtualMoveActive = false;
        rawDX = 0; rawDY = 0; smDX = 0; smDY = 0; vRawDX = 0; vSmDX = 0;
        forgetCursor(); // a cursor that worked a menu is not where the player aims
      }
    },

    /** @returns {boolean} pointer currently locked to the game canvas */
    isLocked() {
      return !!lockElement && document.pointerLockElement === lockElement;
    },

    /** Acquire pointer lock on the game canvas (must run inside a user gesture).
     *  Denial classification (lock_retry r1):
     *   - synchronous throw (sandboxed iframes / embedded panes raise
     *     SecurityError in-call) = HARD: latch cursor-aim immediately and
     *     stop re-attempting — the environment structurally cannot lock;
     *   - async rejection / 'pointerlockerror' (Chrome's ~1.3 s post-Esc
     *     cooldown reports this way) = SOFT: bump the consecutive-denial
     *     streak; the latch engages only at LOCK_DENY_LATCH_STREAK. Callers
     *     (canvas mousedown, battle start, settings close) keep retrying
     *     soft-denied locks, and any success self-heals the fallback.
     *  aim-focus 243: a soft refusal of a UI relock (request.fromUi), or of
     *  any attempt inside the browser's post-Esc refusal window, never counts;
     *  request.onRefused hears every refusal of this attempt. Touch layouts
     *  never ask (the touch HUD aims by swipe). */
    requestLock(request = {}) {
      if (!lockElement || api.isLocked()) return;
      if (lockHardDenied) return; // structurally unavailable — never re-churn
      if (api.isTouchLayout()) return;
      // photo-from-pause-279: a UI relock inside the post-Esc window would only be refused, and a refused one reopens
      // Settings (settings.ts relockRefused): it waits the window out instead and asks once as it closes
      const activated = typeof navigator === 'undefined' || !navigator.userActivation || navigator.userActivation.isActive;
      const waitMs = relockWaitMs(request, userExitMs, LOCK_REFUSAL_WINDOW_MS, nowMillis(), activated);
      if (waitMs > 0) {
        withdrawLockWait();
        lockWait = setTimeout(() => { lockWait = null; askLock(request); }, waitMs);
        return;
      }
      askLock(request);
    },

    /** @returns {boolean} pointer lock is DURABLY unavailable here (3
     *  consecutive denials, or a synchronous SecurityError) and not currently
     *  held — aim with the real cursor. Transient denials (Chrome's post-Esc
     *  cooldown) never flip this; gestures keep retrying the lock instead.
     *  Self-healing: any successful lock clears the latch. Never on a touch
     *  layout: a finger leaves no cursor, only taps on buttons. */
    isCursorAim() {
      return !!lockElement && lockDenied &&
        document.pointerLockElement !== lockElement && !api.isTouchLayout();
    },

    /**
     * Subscribe to the DURABLE lock-denied transition (fires once when the
     * cursor-aim latch engages: 3 consecutive denials or a synchronous
     * SecurityError; re-arms only after a successful lock). Used for the
     * "cursor aim enabled" toast.
     * @param {() => void} cb
     * @returns {() => void} unsubscribe
     */
    onLockDenied(cb) {
      lockDeniedHandlers.add(cb);
      return () => lockDeniedHandlers.delete(cb);
    },

    /**
     * Subscribe to the latch-released transition: a pointer lock SUCCEEDED
     * after the cursor-aim latch had engaged (fires once per restore; main.ts
     * uses it to drop and re-arm the fallback toast).
     * @param {() => void} cb
     * @returns {() => void} unsubscribe
     */
    onLockRestored(cb) {
      lockRestoredHandlers.add(cb);
      return () => lockRestoredHandlers.delete(cb);
    },

    /**
     * Real cursor position over the lock element in NDC (-1..1, +y up),
     * clamped to the canvas. Screen center until the cursor moves over the
     * canvas, and again after a menu, a press elsewhere or focus loss (see
     * forgetCursor). @param {{x:number,y:number}} out @returns {{x:number,y:number}}
     */
    getCursorNdc(out) {
      out.x = 0;
      out.y = 0;
      if (!lockElement || cursorClientX === null || cursorClientY === null) return out;
      const r = lockElement.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return out;
      out.x = clamp(((cursorClientX - r.left) / r.width) * 2 - 1, -1, 1);
      out.y = clamp(-(((cursorClientY - r.top) / r.height) * 2 - 1), -1, 1);
      return out;
    },

    isCursorOnPage() { return !cursorOffPage; },

    /** Release pointer lock if held. (round 5 Q2) An attempt still in flight (requested, not yet locked or refused)
     *  is withdrawn: its lock is released as it lands, so a caller that gives the cursor back right after asking (a
     *  battle start refused after a Garage return's wait, a Settings panel opening) never finds the lock over it. */
    releaseLock(owner) {
      withdrawLockWait(); // a relock still waiting out the post-Esc window never lands on its owner's free pointer
      if (api.isLocked()) {
        pendingReleaseOwner = owner;
        if (document.exitPointerLock) document.exitPointerLock();
      } else if (lockAttemptSeq !== lockEngagedAttempt && lockAttemptSeq !== lockDeniedAttempt) {
        pendingReleaseOwner = owner;
        lockWithdrawnAttempt = lockAttemptSeq;
        // photo-from-pause-279: nor does its refusal reach the caller that asked (a Resume's refusal reopened Settings
        // over the photo mode P opened while it was in flight)
        lockAttemptRefused = null;
      }
    },

    claimPointerUnlock(owner, holds) {
      const claim = { owner, holds };
      unlockClaims.add(claim);
      return () => { unlockClaims.delete(claim); };
    },

    pointerUnlockOwner() {
      for (const claim of unlockClaims) if (claim.holds()) return claim.owner;
      return api.isLocked() ? null : releaseOwner;
    },
  };

  return api;
}
