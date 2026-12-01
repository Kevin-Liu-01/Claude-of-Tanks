import { createLazyChunk } from '../lazy/lazyChunk.ts';
import { t } from '../ui/i18n.ts';
import type { BattleNoticePort } from '../ui/battleNotices.ts';
import { currentBattleScope } from '../battleScope.ts';
import type { EventBus } from './stateCore.ts';

interface PointerLockInput {
  isTouchLayout(): boolean;
  isLocked(): boolean;
  requestLock(): void;
  onLockDenied(listener: () => void): () => void;
  onLockRestored(listener: () => void): () => void;
}

interface TouchControlsLike {
  refresh?(): void;
}

interface PointerLockFeedbackRuntimeOptions {
  input: PointerLockInput;
  bus: EventBus;
  canvas: HTMLElement;
  audioResume(): void;
  isBattleStageVisible(): boolean;
  canRecapturePointer(): boolean;
  ensureTouchControls(): Promise<TouchControlsLike | null>;
  /** The battle's notice region (ui/battleNotices.ts by default; a receipt passes its own). */
  notices?: BattleNoticePort;
}

interface PointerLockFeedbackRuntime {
  dispose(): void;
}

// (the battle's region loads with the first notice: imported here, battleNotices.ts was a chunk of its own on the game
// page's boot requests)
// (2026-11-02 audit R6) under the one lazy-chunk policy (lazy/lazyChunk.ts), as the HUD's aim notices: `??=` kept a
// failed import, so after one failed chunk the pointer lock's notice never showed again; the next one asks again, and a
// dismiss never fetches
const regionPort = createLazyChunk(() => import('../ui/battleNotices.ts').then((module) => module.battleNotices));
const lazyBattleNotices: BattleNoticePort = {
  condition(options) {
    void regionPort.load().then((port) => { port.condition(options); }, () => {});
  },
  dismiss(id) {
    if (regionPort.state === 'ready' || regionPort.state === 'loading') void regionPort.load().then((port) => { port.dismiss(id); }, () => {});
  },
};

/**
 * Own pointer-lock recovery gestures and the durable cursor-aim notice.
 * The renderer and game state remain behind small injected predicates, so the
 * lifecycle can neither import the battle graph nor outlive its listeners.
 */
export function createPointerLockFeedbackRuntime({
  input,
  bus,
  canvas,
  audioResume,
  isBattleStageVisible,
  canRecapturePointer,
  ensureTouchControls,
  notices = lazyBattleNotices,
}: PointerLockFeedbackRuntimeOptions): PointerLockFeedbackRuntime {
  let disposed = false;
  let toastShown = false;
  let stageWaitTimer: ReturnType<typeof setTimeout> | null = null;
  let adopted: ReturnType<typeof currentBattleScope> = null;
  /** The notice's id in the battle region (ui/battleNotices.ts: the kit's notice, UI-LOCKDOWN B14). */
  const TOAST_ID = 'cot-pointer-lock';

  const clearStageWait = (): void => {
    if (stageWaitTimer !== null) clearTimeout(stageWaitTimer);
    stageWaitTimer = null;
  };

  const removeToast = (): void => {
    toastShown = false;
    clearStageWait();
    notices.dismiss(TOAST_ID);
  };

  // (the kit's warning in the battle's notice region, its time the kit's: a fixed amber box of its own sat at the centre
  // top over the network's banner, UI-LOCKDOWN B14)
  const showToast = (): void => {
    if (disposed || !toastShown) return;
    notices.condition({
      kind: 'pointerLock', id: TOAST_ID, className: 'cot-lock-notice', severity: 'warning', text: t('pointerLock.toast.unavailable'),
      // (the ladder's `ambient`, the kit's default 0: this runtime loads the notices lazily, so it imports no rung)
      durationMs: 5900, dismissible: false,
    });
  };

  const waitForBattleStage = (): void => {
    if (disposed || !toastShown) return;
    if (!isBattleStageVisible()) {
      clearStageWait();
      stageWaitTimer = setTimeout(waitForBattleStage, 400);
      return;
    }
    clearStageWait();
    showToast();
  };

  const stopDenied = input.onLockDenied(() => {
    if (toastShown || disposed) return;
    // (battle-teardown-276) the notice is the battle's: refused outside one, and ended with it (its stage wait polled on in
    // the Garage, and toastShown stayed set, so the next battle's refusal said nothing; src/battleScope.ts)
    const scope = currentBattleScope();
    if (!scope) return;
    toastShown = true;
    if (scope !== adopted) {
      adopted = scope;
      scope.defer(() => { if (adopted === scope) { adopted = null; removeToast(); } });
    }
    waitForBattleStage();
  });
  const stopRestored = input.onLockRestored(removeToast);

  const onCanvasMouseDown = (): void => {
    // The same canvas owns Garage orbit and battle recapture. A showroom
    // drag is not sound intent: cold AudioContext construction and mixer
    // loading must stay out of that camera-input path (and covered loading).
    if (disposed || !isBattleStageVisible()) return;
    audioResume();
    if (!canRecapturePointer() || input.isTouchLayout()) return;
    if (!input.isLocked()) input.requestLock();
  };
  canvas.addEventListener('mousedown', onCanvasMouseDown);

  const stopBattleStart = bus.on('ui:battleStart', () => {
    void ensureTouchControls().then((controls) => controls?.refresh?.()).catch(() => null);
    if (!input.isTouchLayout()) input.requestLock();
  });

  return {
    dispose(): void {
      if (disposed) return;
      disposed = true;
      stopDenied();
      stopRestored();
      stopBattleStart();
      canvas.removeEventListener('mousedown', onCanvasMouseDown);
      removeToast();
    },
  };
}
