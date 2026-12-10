/**
 * Each hull's input stage (268, couch mode; docs/ARCHITECTURE.md "One core, two drivers"): what a driver hands the core
 * for a hull each tick, a seat's controls or a bot's. Both drivers stage every hull through it, so a hull on either
 * drives, selects its ammunition and lays its gun the same way (src/sim/driverStepParity.selftest.mjs). Lifted out of
 * authoritativeMatch.ts so the page can call it without the authority. Call it once per simulation tick, before the
 * step: a seat's aim intent is decoded against the hull's position (its drone's, while one flies) at that tick. Action
 * bits are presses, consumed and cleared by the step: a driver hands a held control's bit on its first tick only.
 */
import type { RuntimeValue } from '../runtimeTypes.ts';
import { decodeAimIntent } from './aimIntent.ts';
import type { AimIntentInput, MutableVector3Like, Vector3Like } from './aimIntent.ts';
import { selectShell } from './damage.ts';
import type { CombatState, DamageShellSpec, DamageTankSpec } from './damage.ts';

export interface AuthoritativePlayerInput extends AimIntentInput {
  throttle: number;
  steer: number;
  brake: boolean;
  fire: boolean;
  fireIntentSeq?: number | null;
  aimLocked?: boolean;
  shellSlot: number;
  actionBits: number;
  auxiliaryBits?: number;
}

/** The hull fields the stage reads and writes: the authority's entity and the page's both carry them. */
interface PlayerInputEntity {
  id: string;
  spec: DamageTankSpec & { gun: { shells: DamageShellSpec[] } };
  combat: CombatState;
  state: { pos: Vector3Like };
  input: {
    throttle: number;
    steer: number;
    brake: boolean;
    fire: boolean;
    fireIntentSeq?: number | null;
    aimLocked: boolean;
    actionBits: number;
    shellSlot: number;
    /** Sword Tanks' stance the seat asks for (sword-combos-283): the raw slot, which the shells' rack never clamps. */
    stanceSlot?: number;
    aimPoint: MutableVector3Like;
  };
  aerial?: Vector3Like & { active: boolean };
  modeActive?: boolean;
  _deniedShellSlot?: number;
}

/** A bot's controller (game/ai.ts createAI): it writes the hull's controls each tick. */
interface BotController {
  update(dt: number, timeS: number, hullTimeS?: number): void;
}

/** The driver's event sink: the authority's emit, or the page's bus. */
type PlayerInputEmit = (type: string, payload: Record<string, RuntimeValue>) => unknown;

/** A seat's controls for this tick onto its hull; no input (no driver), an inactive hull or a wreck brakes and holds the lay. */
export function applyPlayerInput(
  entity: PlayerInputEntity,
  input: AuthoritativePlayerInput | null | undefined,
  emit: PlayerInputEmit,
): void {
  if (!input || entity.modeActive === false || entity.combat.destroyed) {
    entity.input.throttle = 0;
    entity.input.steer = 0;
    entity.input.brake = true;
    entity.input.fire = false;
    // No driver must also stop sight-driven hull traverse/hydraulic lay.
    entity.input.aimLocked = true;
    entity.input.actionBits = 0;
    return;
  }
  entity.input.throttle = input.throttle;
  entity.input.steer = input.steer;
  entity.input.brake = input.brake;
  entity.input.fire = input.fire;
  entity.input.fireIntentSeq = Number.isSafeInteger(input.fireIntentSeq) ? input.fireIntentSeq : null;
  entity.input.aimLocked = !!input.aimLocked;
  entity.input.actionBits = input.actionBits | 0;
  entity.input.stanceSlot = Math.max(0, Math.min(2, input.shellSlot | 0));
  const shellSlot = rackSlot(entity, input.shellSlot);
  // The refusal latch (_deniedShellSlot: none, or the empty slot whose refusal was said) is a request's, not the hull's
  // (round 8 Y1 s2-10): a request of the slot held or a slot taken ends it, so a seat that turns back to its round and
  // asks for the empty one again is told again; while one request is held it is told once.
  if (shellSlot === entity.combat.shellSlot) {
    if (entity._deniedShellSlot !== undefined) entity._deniedShellSlot = undefined;
  } else {
    if (selectShell(entity.combat, shellSlot, entity.spec)) {
      entity._deniedShellSlot = undefined;
    } else {
      // A stale/depleted ammo request must not fire a different, ready
      // weapon merely because its fallback no longer starts a reload.
      entity.input.fire = false;
      if (entity._deniedShellSlot !== shellSlot) {
        emit('ammo_selection_denied', {
          id: entity.id,
          slot: shellSlot,
          reason: 'AMMO_EMPTY',
          guided: entity.spec.gun.shells[shellSlot]?.guided === true,
        });
        entity._deniedShellSlot = shellSlot;
      }
    }
  }
  entity.input.shellSlot = entity.combat.shellSlot;
  decodeAimIntent(input, entity.aerial?.active ? entity.aerial : entity.state.pos, entity.input.aimPoint);
}

/**
 * A bot's controls for this tick, staged as a seat's are: the lay handed back to a live hull (a countdown holds every
 * gun through applyPlayerInput(null), and a bot has no frame to release that hold), its controller writes the controls
 * (a wreck's zeroes its drive and trigger), and the slot it asks for is taken when stocked, else the request falls back
 * to the slot held, so a bot holds the same ammunition every tick on either driver whether or not it fires.
 */
export function applyBotInput(entity: PlayerInputEntity & { aiCtl?: BotController | null }, dt: number, timeS: number, hullTimeS: number = timeS): void {
  if (!entity.combat.destroyed) entity.input.aimLocked = false;
  // the brain's clock, and the hull's own where a driver runs them apart (the authority: the battle's and its own; 275)
  entity.aiCtl?.update(dt, timeS, hullTimeS);
  const shellSlot = rackSlot(entity, entity.input.shellSlot);
  if (shellSlot === entity.combat.shellSlot) return;
  if (!selectShell(entity.combat, shellSlot, entity.spec)) entity.input.shellSlot = entity.combat.shellSlot;
}

/** A requested slot on the hull's rack: the one bound every driver puts on a request. */
function rackSlot(entity: PlayerInputEntity, slot: number): number {
  return Math.max(0, Math.min(entity.spec.gun.shells.length - 1, slot | 0));
}
