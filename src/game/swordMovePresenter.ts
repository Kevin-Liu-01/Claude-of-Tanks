/**
 * swordMovePresenter.ts — the drawn blade's move for each tank (sword-combos-283): where the blade swings relative to the
 * turret this frame. Offline the simulation's own blade carries it (sim/swordBlades.ts BladeState.moves, stepped at 60 Hz).
 * Online a tank's row carries only its turret, so the path is played here: a remote tank's move from its `tank_move` (the
 * authority started it), the own tank's from the press itself (the click swings at once, as its turret is predicted) and
 * set right by the authority's `tank_move` or `tank_sword_refused`. A clash or a parry ends the drawn move the way it ends
 * the simulated one; a strike freezes it for the hit-stop. Only the drawn blade reads this: the strikes are the
 * authority's.
 */
import {
  createSwordMoveState, endMove, playMove, stepSwordMoves, type SwordMoveState, type SwordMoveStep, streakScale } from '../sim/swordMoves.ts';
import type { SwordRules } from '../sim/swordRules.ts';
import type { EventBus } from './stateCore.ts';

/** The blade's offsets from the turret's lay: degrees left, degrees up, metres out, degrees about its axis. */
export interface SwordPose {
  readonly yaw: number;
  readonly pitch: number;
  readonly reach: number;
  readonly roll: number;
}

export interface SwordMovePresenter {
  /** Step the moves played here (online) by a rendered frame. */
  frame(dtS: number): void;
  /** A tank's drawn pose: the simulation's where it has a blade, else the one played here; null outside the mode. */
  pose(entity: { id: string; blade?: { moves: SwordMoveState } | null }): SwordPose | null;
  /** The own seat pressed online (the press also goes on the wire): play it now. `lean` 1 forward, −1 back. */
  pressOwn(press: number, lean: number): void;
  /** Forget every move played here (a battle's end, a new match). */
  reset(): void;
  dispose(): void;
}

interface Options {
  bus: Pick<EventBus, 'on' | 'off'>;
  rules(): SwordRules | null | undefined;
  online(): boolean;
  ownId(): string | null;
  /** The stance the own seat asks for (its controls' slot). */
  ownStanceSlot(): number;
  /** The own tank's stamina as its row shows it (the reload channel), or null. */
  ownStamina(): number | null;
}

/** A refusal this soon after the own press undoes the press's drawn move (the authority refused what was drawn). */
const REFUSAL_WINDOW_S = 0.3;

export function createSwordMovePresenter(options: Options): SwordMovePresenter {
  const played = new Map<string, SwordMoveState>();
  /** A drawn strike's hit-stop left, by tank. */
  const stalls = new Map<string, number>();
  const step: SwordMoveStep = { started: -1, startedStep: 0, refused: null };
  let ownPressAgeS = Infinity;
  const stateFor = (id: string, rules: SwordRules): SwordMoveState => {
    let state = played.get(id);
    if (!state) { state = createSwordMoveState(rules); played.set(id, state); }
    return state;
  };
  const listeners: [string, (payload: unknown) => void][] = [
    ['tank:move', (payload) => {
      const rules = options.rules();
      const p = payload as { id?: unknown; stance?: unknown; move?: unknown; step?: unknown; windupS?: unknown } | null;
      if (!rules || !options.online() || typeof p?.id !== 'string') return;
      const state = stateFor(p.id, rules);
      const stance = Number(p.stance) | 0, move = Number(p.move) | 0;
      // the own press already drew this move: keep its clock (the authority's start is the press's, a trip later)
      if (p.id === options.ownId() && state.stance === stance && state.move === move) return;
      playMove(rules, state, stance, move, Number(p.step) | 0, Number(p.windupS) || 0);
    }],
    ['tank:clash', (payload) => {
      const p = payload as { aId?: unknown; bId?: unknown } | null;
      for (const id of [p?.aId, p?.bId]) if (typeof id === 'string') { const s = played.get(id); if (s) { s.streak = 0; endMove(s); } }
    }],
    ['tank:parry', (payload) => {
      const p = payload as { attackerId?: unknown; defenderId?: unknown; broken?: unknown } | null;
      for (const id of [p?.attackerId, p?.defenderId]) if (typeof id === 'string') { const s = played.get(id); if (s) endMove(s); }
      // the streak the authority ends: a parried attacker's, a broken guard's
      const ended = p?.broken === true ? p?.defenderId : p?.attackerId;
      const s = typeof ended === 'string' ? played.get(ended) : undefined;
      if (s) s.streak = 0;
    }],
    ['tank:blade', (payload) => {
      const rules = options.rules();
      const p = payload as { attackerId?: unknown; targetId?: unknown; streak?: unknown } | null;
      const id = p?.attackerId;
      const s = typeof id === 'string' ? played.get(id) : undefined;
      // the hit streak is the authority's (the strike names the streak it priced at): one more after it, and the
      // hit-stop it stretched (sim/swordBlades.ts)
      const streak = Math.max(0, Number(p?.streak) | 0);
      if (s && rules) {
        stalls.set(id as string, rules.stallS * streakScale(rules, streak, rules.streak.stallStep));
        s.streak = streak + 1; s.streakS = 0; s.landed = true;
      }
      const target = typeof p?.targetId === 'string' ? played.get(p.targetId) : undefined;
      if (target) target.streak = 0;
    }],
    ['tank:swordRefused', (payload) => {
      const id = (payload as { id?: unknown } | null)?.id;
      if (id !== options.ownId() || ownPressAgeS > REFUSAL_WINDOW_S) return;
      const s = played.get(id as string);
      if (s) endMove(s);
    }],
    ['tank:destroyed', (payload) => {
      const id = (payload as { id?: unknown } | null)?.id;
      if (typeof id === 'string') { played.delete(id); stalls.delete(id); }
    }],
  ];
  for (const [event, handler] of listeners) options.bus.on(event, handler);

  return {
    frame(dtS) {
      const rules = options.rules();
      if (!rules || !options.online() || !(dtS > 0)) return;
      ownPressAgeS += dtS;
      const ownId = options.ownId();
      for (const [id, state] of played) {
        const own = id === ownId;
        if (own) { const stamina = options.ownStamina(); if (stamina !== null) state.stamina = stamina; }
        const stall = stalls.get(id) ?? 0, stalled = stall > 0;
        if (stalled) stalls.set(id, Math.max(0, stall - dtS));
        // a remote tank's stance is the authority's (its moves name it); the own seat's is its controls'
        stepSwordMoves(rules, state, own ? options.ownStanceSlot() : state.stance, stalled, 1, dtS, step);
      }
    },
    pose(entity) {
      const moves = entity.blade?.moves;
      if (moves) return moves;
      return played.get(entity.id) ?? null;
    },
    pressOwn(press, lean) {
      const rules = options.rules(), id = options.ownId();
      if (!rules || !id) return;
      const state = stateFor(id, rules);
      state.press = press;
      state.pressLean = lean;
      ownPressAgeS = 0;
    },
    reset() { played.clear(); stalls.clear(); },
    dispose() {
      for (const [event, handler] of listeners) options.bus.off(event, handler);
      played.clear();
      stalls.clear();
    },
  };
}
