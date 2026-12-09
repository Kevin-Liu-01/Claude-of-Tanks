/**
 * swordMoves.ts — Sword Tanks' moves (sword-combos-283; owner 2026-12-08: "the goal shouldnt be you swing your turret
 * yourself, it should be clicking, aiming, do swipe and slash and heavy hit and other move combinations if you know them
 * well enough. switching from 1 2 3 can switch move types or varieites with the reloads being stamina"). The turret only
 * aims; a press starts an authored move, a blade path relative to the turret's lay (yaw, pitch, reach) over a windup, its
 * active frames and a recovery. A press inside the combo window chains the stance's next move. Stamina pays for moves.
 *
 * Pure, DOM-free and deterministic: the state is plain numbers and strings on the blade (BladeState, which the migration
 * keyframe copies whole), stepped once a tick by stepSwordBlades on both drivers from the hull's presses. The path is
 * piecewise linear between its keys, so a move's active frames sweep at an even rate and its damage is predictable.
 */
import { SWORD_EASE, type SwordMove, type SwordRules, type SwordStance } from './swordRules.ts';

/** A press: the button (1 light, 2 heavy) and the lean at the press (SWORD_LEAN). */
export const SWORD_PRESS_LIGHT = 1;
export const SWORD_PRESS_HEAVY = 2;
/** The lean held at a press (sword-combos-283: "a larger variety of moves"): forward or back on the throttle, else a
 *  side on the steer (positive steer turns the hull left). Its token in a table key: f, b, l, r. */
export const SWORD_LEAN = Object.freeze({ NONE: 0, FORWARD: 1, BACK: -1, LEFT: 2, RIGHT: -2 });
const LEAN_TOKEN: Readonly<Record<number, string>> = Object.freeze({ 1: 'f', [-1]: 'b', 2: 'l', [-2]: 'r' });
/** A table key's presses: `[lean][~]button` each. */
export const SWORD_TOKEN = /[fblr]?~?[LH]/g;
export function swordTokens(seq: string): string[] { return seq.match(SWORD_TOKEN) ?? []; }

/** The move fields of a hull's blade (swordBlades.ts BladeState carries them). */
export interface SwordMoveState {
  /** The stance (slot 0..2) and the seconds its swap still takes. */
  stance: number;
  swapS: number;
  /** The move playing (index into the stance's moves; −1 none), its seconds in, its chain sequence ('L', 'LL', 'fL' ...). */
  move: number;
  moveT: number;
  seq: string;
  /** The chain step of the move playing (0 the opener). */
  step: number;
  /** Counts every move started: one move strikes one hull once. */
  serial: number;
  /** The pose the move started from (yaw°, pitch°, reach m): its windup blends from it. */
  fromYaw: number;
  fromPitch: number;
  fromReach: number;
  /** The windup's length this move (shortened after a landed strike or a parry). */
  windupS: number;
  /** A press buffered in the active frames (0 none, else SWORD_PRESS_*) and its lean, played at the cancel point. */
  buffered: number;
  bufferedLean: number;
  /** The move playing struck a hull; the last move parried one (the riposte). */
  landed: boolean;
  /** The hit streak (SwordRules.streak): landings in a row, and seconds since the last. */
  streak: number;
  streakS: number;
  riposte: boolean;
  stamina: number;
  /** Seconds before stamina regenerates again. */
  regenDelayS: number;
  /** Seconds the hull cannot start a move or aim (a parried attack, a broken guard). */
  staggerS: number;
  /** The press the hull's actions handed in this tick (0 none) and its lean. */
  press: number;
  pressLean: number;
  /** The pose this tick (degrees, degrees, metres, degrees): what the hit test and the drawn blade read. */
  yaw: number;
  pitch: number;
  reach: number;
  roll: number;
  /** The aim is committed (a move from its start to the end of its active frames, or a stagger): the movement step's lay
   *  turns at the commit rate (sim/movement.ts updateSwordLay). */
  commit: boolean;
}

/** What a tick of the machine did, for the driver's events. */
export interface SwordMoveStep {
  /** A move started this tick (its index, chain step), or −1. */
  started: number;
  startedStep: number;
  /** A press refused this tick: 'stamina', 'stagger', 'swap', or null. */
  refused: 'stamina' | 'stagger' | 'swap' | null;
}

export function createSwordMoveState(rules: SwordRules): SwordMoveState {
  return {
    stance: 0, swapS: 0, move: -1, moveT: 0, seq: '', step: 0, serial: 0, fromYaw: 0, fromPitch: 0, fromReach: 0,
    windupS: 0, buffered: 0, bufferedLean: 0, landed: false, streak: 0, streakS: 0, riposte: false, stamina: rules.stamina.max, regenDelayS: 0, staggerS: 0,
    press: 0, pressLean: 0, yaw: 0, pitch: 0, reach: 0, roll: 0, commit: false,
  };
}

/**
 * Hand a hull's press to its blade (the hull's actions step, sim/hullActions.ts; here, not in the blade law, so the
 * actions step stays off the strike's closure): 1 light, 2 heavy; the lean is the throttle at the press past the rules'
 * lean (1 forward, −1 back). The next stepSwordBlades plays or refuses it. A hull whose blade has not stepped yet (none
 * before the mode's first step) drops it.
 */
export function pressSword(hull: { blade?: { moves: SwordMoveState } | null;
  input?: { throttle?: number; steer?: number } | null }, rules: SwordRules, press: number): void {
  const moves = hull.blade?.moves;
  if (!moves) return;
  moves.press = press;
  moves.pressLean = swordLean(rules, hull.input?.throttle ?? 0, hull.input?.steer ?? 0);
}

/** The lean a press reads from the drive (SWORD_LEAN): the throttle first, then the steer. */
export function swordLean(rules: SwordRules, throttle: number, steer: number): number {
  if (throttle >= rules.leanThrottle) return SWORD_LEAN.FORWARD;
  if (throttle <= -rules.leanThrottle) return SWORD_LEAN.BACK;
  if (steer >= rules.leanThrottle) return SWORD_LEAN.LEFT;
  if (steer <= -rules.leanThrottle) return SWORD_LEAN.RIGHT;
  return SWORD_LEAN.NONE;
}

export function stanceOf(rules: SwordRules, state: SwordMoveState): SwordStance {
  return rules.stances[state.stance] ?? rules.stances[0]!;
}

/** The move playing, or null. */
export function currentMove(rules: SwordRules, state: SwordMoveState): SwordMove | null {
  return state.move >= 0 ? stanceOf(rules, state).moves[state.move] ?? null : null;
}

/** The move playing is in its active frames (it can strike, or, a guard, parry). */
export function moveActive(rules: SwordRules, state: SwordMoveState): boolean {
  const move = currentMove(rules, state);
  return !!move && state.moveT >= state.windupS && state.moveT < state.windupS + move.activeS;
}

const buttonOf = (press: number): string => (press === SWORD_PRESS_HEAVY ? 'H' : 'L');

/**
 * The table's move for a press chained on `prefix` (or opened): the most specific branch the table has, lean and beat
 * (`l~L`), the lean (`lL`), the beat (`~L`), the bare button (`L`); off the end of the chain the same for an opener.
 */
function lookup(stance: SwordStance, prefix: string, press: number, lean: number, late: boolean): { seq: string; index: number } | null {
  const button = buttonOf(press), leanTok = LEAN_TOKEN[lean] ?? '', beat = late ? '~' : '';
  const forms = [leanTok + beat + button, leanTok + button, beat + button, button];
  for (const base of prefix ? [prefix, ''] : ['']) {
    for (const form of forms) {
      const seq = base + form;
      const index = stance.table[seq];
      if (index !== undefined) return { seq, index };
    }
  }
  return null;
}

/** The hit streak's multiplier on a strike's share (and, by `stallStep`, its hit-stop) at a streak (SwordRules.streak). */
export function streakScale(rules: SwordRules, streak: number, step = rules.streak.step): number {
  return 1 + step * Math.min(Math.max(0, streak | 0), rules.streak.cap);
}

/** A landing: the streak the strike priced at, then one more (within the window; else from one). */
export function landStreak(rules: SwordRules, state: SwordMoveState): number {
  const at = state.streakS <= rules.streak.windowS ? state.streak : 0;
  state.streak = at + 1;
  state.streakS = 0;
  return at;
}

/** Spend stamina (the regen waits). */
export function spendStamina(rules: SwordRules, state: SwordMoveState, points: number): void {
  state.stamina = Math.max(0, state.stamina - points);
  state.regenDelayS = rules.stamina.delayS;
}

function start(rules: SwordRules, state: SwordMoveState, stance: SwordStance, seq: string, index: number, step: number): void {
  const move = stance.moves[index]!;
  spendStamina(rules, state, move.cost);
  const scale = state.riposte ? rules.riposteWindup : state.landed && step > 0 ? rules.landedWindup : 1;
  state.windupS = move.windupS * scale;
  state.fromYaw = state.yaw; state.fromPitch = state.pitch; state.fromReach = state.reach;
  state.move = index;
  state.moveT = 0;
  state.seq = seq;
  state.step = step;
  state.serial++;
  state.buffered = 0;
  state.bufferedLean = 0;
  state.landed = false;
  state.riposte = false;
}

/**
 * Play a named move from now, as the authority started it (the presentation's drawn blade on a `tank_move`; never the
 * step's own way in, which is a press): the stance it was the stance's, the chain step it was.
 */
export function playMove(rules: SwordRules, state: SwordMoveState, stance: number, index: number, step: number,
  windupS: number): void {
  const table = rules.stances[stance];
  if (!table?.moves[index]) return;
  state.stance = stance;
  state.swapS = 0;
  state.staggerS = 0;
  start(rules, state, table, state.seq, index, step);
  state.windupS = windupS;
}

/** End the move playing (its recovery done, or cut short by a clash, a parry or a flinch); the chain ends with it. */
export function endMove(state: SwordMoveState): void {
  state.move = -1;
  state.moveT = 0;
  state.seq = '';
  state.step = 0;
  state.buffered = 0;
  state.bufferedLean = 0;
}

/** `f` (0..1) through a key's curve (swordRules.ts SWORD_EASE). */
export function swordEase(f: number, ease: number | undefined): number {
  switch (ease) {
    case SWORD_EASE.PULL: { const g = 1 - f; return 1 - g * g * g; }
    case SWORD_EASE.SNAP: return f * f * (3 - 2 * f);
    case SWORD_EASE.SETTLE: return f < 0.5 ? 2 * f * f : 1 - 2 * (1 - f) * (1 - f);
    default: return f;
  }
}

/** The path's value at `t` seconds into the move's own timeline (keys joined by their curves). */
function pathAt(move: SwordMove, t: number, out: { yaw: number; pitch: number; reach: number; roll: number }): void {
  const keys = move.keys;
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1]!.t) i++;
  const a = keys[i]!, b = keys[Math.min(i + 1, keys.length - 1)]!;
  const span = b.t - a.t;
  const f = swordEase(span > 1e-9 ? Math.max(0, Math.min(1, (t - a.t) / span)) : 1, b.ease);
  out.yaw = a.yaw + (b.yaw - a.yaw) * f;
  out.pitch = a.pitch + (b.pitch - a.pitch) * f;
  out.reach = a.reach + (b.reach - a.reach) * f;
  out.roll = a.roll + (b.roll - a.roll) * f;
}

const _pose = { yaw: 0, pitch: 0, reach: 0, roll: 0 };

/**
 * The pose at `moveT` into a move: its windup is the authored windup stretched to this move's length and blended from the
 * pose the move started at, so a chained move picks the blade up where the last one left it.
 */
export function movePose(move: SwordMove, state: SwordMoveState, out: SwordMoveState): void {
  const t = state.moveT;
  let authored: number;
  let blend = 0;
  if (t < state.windupS) {
    authored = state.windupS > 1e-9 ? (t / state.windupS) * move.windupS : move.windupS;
    // the last pose hands over along the windup's own curve, so a chained move draws on without a corner
    blend = state.windupS > 1e-9 ? 1 - swordEase(t / state.windupS, move.keys[1]?.ease) : 0;
  } else {
    authored = move.windupS + (t - state.windupS);
  }
  pathAt(move, authored, _pose);
  if (blend > 0) {
    // the authored path's first key is where its windup starts from: the blade comes from where it was instead
    const k0 = move.keys[0]!;
    _pose.yaw += (state.fromYaw - k0.yaw) * blend;
    _pose.pitch += (state.fromPitch - k0.pitch) * blend;
    _pose.reach += (state.fromReach - k0.reach) * blend;
  }
  out.yaw = _pose.yaw; out.pitch = _pose.pitch; out.reach = _pose.reach; out.roll = _pose.roll;
}

/**
 * One tick of a hull's moves: the timers and stamina, the stance its controls ask for, the press, the move's clock and the
 * pose. `stanceSlot` is the slot the controls ask for (raw 0..2); `stalled` holds the move's clock (a strike's hit-stop);
 * `regenScale` is the engine's (1 sound). Returns what started or was refused.
 */
export function stepSwordMoves(rules: SwordRules, state: SwordMoveState, stanceSlot: number, stalled: boolean,
  regenScale: number, dt: number, out: SwordMoveStep): SwordMoveStep {
  out.started = -1; out.startedStep = 0; out.refused = null;
  // timers and stamina
  state.staggerS = Math.max(0, state.staggerS - dt);
  state.swapS = Math.max(0, state.swapS - dt);
  if (state.regenDelayS > 0) state.regenDelayS = Math.max(0, state.regenDelayS - dt);
  else state.stamina = Math.min(rules.stamina.max, state.stamina + rules.stamina.regenPerS * regenScale * dt);
  // the streak's window
  state.streakS += dt;
  if (state.streak > 0 && state.streakS > rules.streak.windowS) state.streak = 0;
  // the stance: a change waits for the move playing to end, and takes the swap
  const slot = Math.max(0, Math.min(rules.stances.length - 1, stanceSlot | 0));
  if (slot !== state.stance && state.move < 0) {
    state.stance = slot;
    state.swapS = rules.swapS;
    state.seq = '';
    state.landed = false;
  }
  const stance = stanceOf(rules, state);
  const press = state.press, lean = state.pressLean;
  state.press = 0; state.pressLean = 0;
  let move = currentMove(rules, state);
  if (press) {
    if (move) {
      const cancelAt = state.windupS + move.activeS;
      // the combo window: buffered through the active frames, chained at once in the recovery; a finisher chains nothing
      if (state.moveT >= state.windupS && !move.finisher) {
        if (state.moveT < cancelAt) { state.buffered = press; state.bufferedLean = lean; }
        else chain(press, lean, state.moveT >= cancelAt + move.recoveryS * rules.latePressShare);
      }
    } else if (state.staggerS > 0) out.refused = 'stagger';
    else if (state.swapS > 0) out.refused = 'swap';
    else {
      const next = lookup(stance, '', press, lean, false);
      if (next) {
        if (state.stamina >= stance.moves[next.index]!.cost) {
          start(rules, state, stance, next.seq, next.index, 0);
          out.started = next.index; out.startedStep = 0;
        } else out.refused = 'stamina';
      }
    }
  }
  move = currentMove(rules, state);
  if (move && !stalled) {
    const before = state.moveT;
    state.moveT += dt;
    const cancelAt = state.windupS + move.activeS;
    // an attack's active frames over with nothing struck: a whiff ends the streak
    if (before < cancelAt && state.moveT >= cancelAt && !move.guard && !state.landed) state.streak = 0;
    // the cancel point: a buffered press plays the chain's next move instead of the recovery
    if (state.buffered && before < cancelAt && state.moveT >= cancelAt) chain(state.buffered, state.bufferedLean, false);
    move = currentMove(rules, state);
    if (move && state.moveT >= state.windupS + move.activeS + move.recoveryS) { endMove(state); move = null; }
  }
  if (move) movePose(move, state, state);
  else { state.yaw = 0; state.pitch = 0; state.reach = 0; state.roll = 0; }
  state.commit = state.staggerS > 0 || (!!move && state.moveT < state.windupS + move.activeS);
  return out;

  function chain(p: number, lean: number, late: boolean): void {
    state.buffered = 0;
    state.bufferedLean = 0;
    const next = lookup(stance, state.seq, p, lean, late);
    if (!next) return;
    if (state.stamina < stance.moves[next.index]!.cost) { out.refused = 'stamina'; return; }
    const step = next.seq.length > state.seq.length && next.seq.startsWith(state.seq) ? state.step + 1 : 0;
    start(rules, state, stance, next.seq, next.index, step);
    out.started = next.index; out.startedStep = step;
  }
}
