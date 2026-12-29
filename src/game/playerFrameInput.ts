import type { AerialView } from '../sim/aerialCombat.ts';
import type { ActionId, InputSettings } from './input.ts';

interface Point2 {
  x: number;
  y: number;
  /** consumeMouseDelta: the phone surfaces' share of x (input.ts InputVector.vx). */
  vx?: number;
}

interface Point3 {
  x: number;
  y: number;
  z: number;
}

interface DigitalInputState {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  fire: boolean;
}

interface FrameInputPort {
  onAction(actionId: ActionId, listener: () => void): () => void;
  getState(): DigitalInputState;
  getVirtualMove(out: Point2): boolean;
  isLocked(): boolean;
  padActive(): boolean;
  isCursorAim(): boolean;
  virtualActive(): boolean;
  consumeMouseDelta(out: Point2, dtSeconds: number, sniper: boolean): Point2;
  getCursorNdc(out: Point2): Point2;
  /** Optional: a port without it keeps the cursor on the page. */
  isCursorOnPage?(): boolean;
  getSettings(): Pick<InputSettings, 'rmbMode'>;
  isDown(actionId: ActionId): boolean;
  /** Hold-or-toggle latches end when the player can no longer drive (paused, kill cam, wrecked, out of battle). */
  releaseToggles?(): void;
}

interface TankInput {
  throttle: number;
  steer: number;
  brake: boolean;
  fire: boolean;
  shellSlot: number;
  aimLocked?: boolean;
}

interface PlayerEntity {
  input: TankInput;
  combat: { destroyed?: boolean };
}

export interface CameraFrameInput {
  /** The player's aircraft at the drawn moment (app/presentationMotion.ts), written by the main frame. */
  aerialView?: AerialView | null;
  mouseDX: number;
  mouseDY: number;
  /** mobile-controls-283: the phone surfaces' share of mouseDX (touch, the phone controller), which the camera rig keeps
   *  within the turret lead cap (src/engine/phoneAimLead.ts); the rest is the mouse's and the gamepad's. */
  phoneDX: number;
  wheel: number;
  rmb: boolean;
  shiftPressed: boolean;
  aimHold: boolean;
  cursorAim: boolean;
  cursorX: number;
  cursorY: number;
  /** cursor-aim-pan-274: cursor aim with the cursor on the page; the rig pans the view at the screen edge. */
  cursorPan: boolean;
  autoAimPoint: Point3 | null;
}

export interface PlayerFrameSample {
  dtSeconds: number;
  inBattle: boolean;
  paused: boolean;
  killcamActive: boolean;
  cameraLocked: boolean;
  rigMode: string;
  player: PlayerEntity | null;
  /** Sword Tanks (sword-combos-283): RMB is the heavy attack, so it neither holds the aim nor looks about. */
  swordMode?: boolean;
}

interface PlayerFrameInputOptions {
  input: FrameInputPort;
  hasAmmo(slot: number): boolean;
  forceFire(): boolean;
}

export interface PlayerFrameInput {
  readonly camera: CameraFrameInput;
  poll(sample: PlayerFrameSample): CameraFrameInput;
  dispose(): void;
}

/** Allocation-free ownership for one rendered frame of player controls. */
export function createPlayerFrameInput({
  input,
  hasAmmo,
  forceFire,
}: PlayerFrameInputOptions): PlayerFrameInput {
  if (!input || typeof hasAmmo !== 'function' || typeof forceFire !== 'function') {
    throw new TypeError('player frame input requires input, ammunition, and debug-fire ports');
  }

  const mouse: Point2 = { x: 0, y: 0, vx: 0 };
  const virtualMove = { x: 0, y: 0 };
  const cursorNdc = { x: 0, y: 0 };
  const camera: CameraFrameInput = {
    mouseDX: 0,
    mouseDY: 0,
    phoneDX: 0,
    wheel: 0,
    rmb: false,
    shiftPressed: false,
    aimHold: false,
    cursorAim: false,
    cursorX: 0,
    cursorY: 0,
    cursorPan: false,
    autoAimPoint: null,
  };
  let wheelStep = 0;
  const disposeZoomIn = input.onAction('zoomIn', () => {
    wheelStep = Math.min(wheelStep + 1, 3);
  });
  const disposeZoomOut = input.onAction('zoomOut', () => {
    wheelStep = Math.max(wheelStep - 1, -3);
  });

  function playerCanDrive(sample: PlayerFrameSample): sample is PlayerFrameSample & {
    player: PlayerEntity;
  } {
    return sample.inBattle && !sample.paused && !sample.killcamActive &&
      !!sample.player && !sample.player.combat.destroyed;
  }

  function updateTankInput(sample: PlayerFrameSample): void {
    const player = sample.player;
    if (!player || !playerCanDrive(sample)) input.releaseToggles?.();
    if (!player) return;
    const tankInput = player.input;
    if (!playerCanDrive(sample)) {
      tankInput.throttle = 0;
      tankInput.steer = 0;
      tankInput.brake = false;
      tankInput.fire = false;
      return;
    }
    const state = input.getState();
    const touchDriving = input.getVirtualMove(virtualMove);
    tankInput.throttle = touchDriving
      ? virtualMove.y
      : (state.forward ? 1 : 0) - (state.back ? 1 : 0);
    // TankInput steer is positive hull yaw. In this world that turns the
    // nose toward screen-left, so the D/right action must be negative.
    tankInput.steer = touchDriving
      ? -virtualMove.x
      : (state.left ? 1 : 0) - (state.right ? 1 : 0);
    tankInput.brake = state.handbrake;
    const fireLane = input.isLocked() || input.padActive() ||
      input.isCursorAim() || input.virtualActive();
    tankInput.fire = ((state.fire && fireLane) || forceFire()) &&
      hasAmmo(tankInput.shellSlot | 0);
  }

  function updateCameraDelta(sample: PlayerFrameSample): void {
    input.consumeMouseDelta(mouse, sample.dtSeconds, sample.rigMode === 'SNIPER');
    const paused = sample.paused;
    const cameraLocked = sample.cameraLocked;
    camera.mouseDX = paused || cameraLocked ? 0 : mouse.x;
    camera.mouseDY = paused || cameraLocked ? 0 : mouse.y;
    camera.phoneDX = paused || cameraLocked ? 0 : mouse.vx ?? 0;
    camera.wheel = paused || cameraLocked ? 0 : wheelStep;
  }

  function updateCursorAim(sample: PlayerFrameSample, cursorAim: boolean): void {
    camera.cursorAim = sample.inBattle && !sample.paused && !sample.cameraLocked && cursorAim;
    camera.cursorPan = camera.cursorAim && input.isCursorOnPage?.() !== false;
    if (!camera.cursorAim) return;
    input.getCursorNdc(cursorNdc);
    camera.cursorX = cursorNdc.x;
    camera.cursorY = cursorNdc.y;
  }

  function battleAimIsAvailable(sample: PlayerFrameSample): boolean {
    return sample.inBattle && !sample.paused && !sample.killcamActive &&
      !sample.cameraLocked && !!sample.player && !sample.player.combat.destroyed;
  }

  function updateAimActions(sample: PlayerFrameSample, cursorAim: boolean): void {
    const rmbMode = input.getSettings().rmbMode || 'hold';
    // Sword Tanks: RMB is the heavy attack (playerBattleActions.ts), so its hold, look and toggle are off; free look
    // stays on its own keys
    const rmbHeld = !sample.swordMode && input.isDown('freeCamera');
    const freeLookHeld = input.isDown('freeLook');
    const sniperToggleHeld = input.isDown('sniperToggle');
    const aimAvailable = battleAimIsAvailable(sample);
    camera.rmb = aimAvailable && !cursorAim &&
      (freeLookHeld || (rmbMode === 'freelook' && rmbHeld));
    // A wreck has no gunner (owner 2026-10-13: "even if im destroyed, the tank in bottom left corner can have its
    // turret rotating"): the camera rig keeps writing the live sight into input.aimPoint after death (a reviving
    // mode keeps the chase view through the countdown), and the fixed step lays any unlocked gun toward it, so the
    // dead player's turret yaw — the damage panel's and the minimap's — chased the mouse. Lock it, as the network
    // authority does for a destroyed seat (authoritativeMatch applyNetworkInput); a revive releases it.
    if (sample.player?.input) {
      sample.player.input.aimLocked = camera.rmb || sample.player.combat?.destroyed === true;
    }
    camera.aimHold = aimAvailable && rmbMode === 'hold' && rmbHeld;
    camera.shiftPressed = !sample.cameraLocked && (
      sniperToggleHeld ||
      (rmbMode === 'toggle' && rmbHeld) ||
      (rmbMode === 'freelook' && cursorAim && rmbHeld)
    );
  }

  return {
    camera,
    poll(sample) {
      updateTankInput(sample);
      updateCameraDelta(sample);
      const cursorAim = input.isCursorAim();
      updateCursorAim(sample, cursorAim);
      updateAimActions(sample, cursorAim);
      wheelStep = 0;
      return camera;
    },
    dispose() {
      disposeZoomIn();
      disposeZoomOut();
    },
  };
}
