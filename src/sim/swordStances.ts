/**
 * swordStances.ts — Sword Tanks' three stances as data (sword-combos-283): slot 1 Sabre (balanced), 2 Rapier (fast,
 * cheap, long thrusts), 3 Greatsword (slow, heavy, breaks guards and tracks). Each move is a blade path relative to the
 * turret's lay over its windup, active frames and recovery (swordRules.ts SwordMove; played by swordMoves.ts). Angles in
 * degrees, positive yaw to the hull's left of the lay, positive pitch up; reach in metres along the blade.
 *
 * Every move turns the turret and tilts the gun (owner 2026-12-08: "make the jabs all require swinging turret and gun
 * elevating/depressing"), along curves (swordRules.ts SWORD_EASE): a pull that hangs cocked, a snap through the active
 * frames, a follow-through and a settle. The powers are set against the strike law (matchRuleset.ts SWORD_TANKS_SWORD) so
 * a strike at the snap's peak costs what the move's linear path did at its speed: a Sabre swipe's tip peaks near 71 m/s
 * (power 0.64), a Rapier jab's near 51 m/s (0.34); a blade caught at the ends of its arc, slower, costs less.
 */
import { SWORD_EASE, type SwordKey, type SwordMove, type SwordStance } from './swordRules.ts';

interface Pose { readonly yaw?: number; readonly pitch?: number; readonly reach?: number; readonly roll?: number }

const key = (t: number, p: Pose, ease: number = SWORD_EASE.LINEAR): SwordKey =>
  Object.freeze({ t, yaw: p.yaw ?? 0, pitch: p.pitch ?? 0, reach: p.reach ?? 0, roll: p.roll ?? 0,
    ...(ease ? { ease } : {}) });

/** How far past its end a strike carries before it comes back (a share of the active frames' travel), and when in the
 *  recovery it turns (owner 2026-12-08: "fluid and dynamic"; the follow-through never strikes, the recovery can't). */
const FOLLOW_SHARE = 0.16, FOLLOW_AT = 0.32;

interface MoveSpec {
  readonly windupS: number; readonly activeS: number; readonly recoveryS: number;
  readonly cost: number; readonly power: number;
  /** The pose the active frames start from (the windup's end) and end at; the windup starts at rest. */
  readonly from: Pose; readonly to: Pose;
  readonly guard?: boolean; readonly breaksGuard?: boolean; readonly finisher?: boolean;
  /** Where the recovery comes to rest (default the lay): a whirl comes round to −360°, the lay again, without unwinding. */
  readonly rest?: Pose;
}

/**
 * A move: rest -> `from` over the windup (a pull that hangs cocked), `from` -> `to` over the active frames (a snap), on
 * past `to` by FOLLOW_SHARE of the travel early in the recovery (the follow-through), then a settle to rest.
 */
function move(name: string, m: MoveSpec): SwordMove {
  const a = m.windupS, b = a + m.activeS, c = b + m.recoveryS;
  const along = (k: 'yaw' | 'pitch' | 'reach') => (m.to[k] ?? 0) + ((m.to[k] ?? 0) - (m.from[k] ?? 0)) * FOLLOW_SHARE;
  const through: Pose = { yaw: along('yaw'), pitch: along('pitch'), reach: along('reach'), roll: m.to.roll ?? 0 };
  return Object.freeze({
    name, windupS: m.windupS, activeS: m.activeS, recoveryS: m.recoveryS, cost: m.cost, power: m.power,
    keys: Object.freeze([key(0, {}), key(a, m.from, SWORD_EASE.PULL), key(b, m.to, SWORD_EASE.SNAP),
      key(b + m.recoveryS * FOLLOW_AT, through, SWORD_EASE.PULL), key(c, m.rest ?? {}, SWORD_EASE.SETTLE)]),
    ...(m.guard ? { guard: true } : {}), ...(m.breaksGuard ? { breaksGuard: true } : {}),
    ...(m.finisher ? { finisher: true } : {}),
  });
}

function stance(name: string, entries: readonly (readonly [seq: string, move: SwordMove])[]): SwordStance {
  const moves: SwordMove[] = [];
  const table: Record<string, number> = {};
  for (const [seq, m] of entries) {
    let index = moves.indexOf(m);
    if (index < 0) { index = moves.length; moves.push(m); }
    table[seq] = index;
  }
  return Object.freeze({ name, moves: Object.freeze(moves), table: Object.freeze(table) });
}

// ── 1 Sabre ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const SABRE_SWIPE = move('swipe', { windupS: 0.16, activeS: 0.3, recoveryS: 0.3, cost: 14, power: 0.64,
  from: { yaw: 60, pitch: 4, roll: 90 }, to: { yaw: -60, pitch: -4, roll: 90 } });
const SABRE_RETURN = move('slash', { windupS: 0.12, activeS: 0.3, recoveryS: 0.3, cost: 14, power: 0.64,
  from: { yaw: -60, pitch: -2, roll: -90 }, to: { yaw: 60, pitch: 6, roll: -90 } });
// the thrusts (owner 2026-12-08: "make the jabs all require swinging turret and gun elevating/depressing"): the turret
// cocks to a side and the gun lifts, then both drive across and down onto the line as the blade runs out, the flat
// corkscrewing a quarter turn
const SABRE_THRUST = move('thrust', { windupS: 0.14, activeS: 0.16, recoveryS: 0.36, cost: 18, power: 0.35,
  from: { yaw: 28, pitch: 12, reach: -0.6 }, to: { yaw: -8, pitch: -5, reach: 2, roll: 90 }, finisher: true });
const SABRE_LUNGE = move('lunge', { windupS: 0.16, activeS: 0.16, recoveryS: 0.36, cost: 18, power: 0.38,
  from: { yaw: -24, pitch: 16, reach: -0.6 }, to: { yaw: 6, pitch: -6, reach: 2, roll: -90 } });
const SABRE_CHOP = move('chop', { windupS: 0.3, activeS: 0.22, recoveryS: 0.42, cost: 26, power: 0.69,
  from: { yaw: 22, pitch: 40, roll: 20 }, to: { yaw: -10, pitch: -15, roll: 20 } });
const SABRE_RISING = move('rising', { windupS: 0.12, activeS: 0.24, recoveryS: 0.36, cost: 22, power: 0.82,
  from: { yaw: -50, pitch: -15, roll: 45 }, to: { yaw: 10, pitch: 35, roll: 45 } });
const SABRE_WHIRL = move('whirl', { windupS: 0.2, activeS: 0.5, recoveryS: 0.4, cost: 34, power: 0.52,
  from: { yaw: 40, pitch: 2, roll: 90 }, to: { yaw: -320, pitch: 2, roll: 90 }, rest: { yaw: -360 }, finisher: true });
const SABRE_GUARD = move('guard', { windupS: 0.06, activeS: 0.45, recoveryS: 0.2, cost: 10, power: 0,
  from: { yaw: 0, pitch: 12, reach: -0.8, roll: 90 }, to: { yaw: 0, pitch: 12, reach: -0.8, roll: 90 }, guard: true });

// the branches (owner 2026-12-08: "a larger variety of moves"): a side held on the opener draws a low cut across the
// tracks from that side, back held a backhand as the hull backs off; forward held on the second press skewers; a held
// beat before the second press (`~`) brings the blade over the top, before the third heavy a cross cut that ends it
const SABRE_DRAW_L = move('draw', { windupS: 0.16, activeS: 0.32, recoveryS: 0.32, cost: 16, power: 0.61,
  from: { yaw: -70, pitch: -10, roll: 90 }, to: { yaw: 50, pitch: -14, roll: 90 } });
const SABRE_DRAW_R = move('draw', { windupS: 0.16, activeS: 0.32, recoveryS: 0.32, cost: 16, power: 0.61,
  from: { yaw: 70, pitch: -10, roll: -90 }, to: { yaw: -50, pitch: -14, roll: -90 } });
const SABRE_BACKHAND = move('backhand', { windupS: 0.14, activeS: 0.26, recoveryS: 0.32, cost: 14, power: 0.56,
  from: { yaw: -45, pitch: -10, roll: -90 }, to: { yaw: 35, pitch: 12, roll: -90 } });
const SABRE_OVERHEAD = move('overhead', { windupS: 0.2, activeS: 0.2, recoveryS: 0.36, cost: 20, power: 0.56,
  from: { yaw: -30, pitch: 45, roll: 30 }, to: { yaw: 20, pitch: -16, roll: 30 } });
const SABRE_SKEWER = move('skewer', { windupS: 0.14, activeS: 0.16, recoveryS: 0.38, cost: 20, power: 0.47,
  from: { yaw: -20, pitch: 10, reach: -0.5 }, to: { yaw: 6, pitch: -5, reach: 2.2, roll: 90 }, finisher: true });
const SABRE_CROSS = move('cross', { windupS: 0.22, activeS: 0.26, recoveryS: 0.44, cost: 28, power: 0.83,
  from: { yaw: 40, pitch: 35, roll: -45 }, to: { yaw: -40, pitch: -15, roll: -45 }, finisher: true });

export const SWORD_SABRE = stance('sabre', [
  ['L', SABRE_SWIPE], ['LL', SABRE_RETURN], ['LLL', SABRE_THRUST], ['fL', SABRE_LUNGE],
  ['H', SABRE_CHOP], ['LH', SABRE_RISING], ['LLH', SABRE_WHIRL], ['bH', SABRE_GUARD],
  ['lL', SABRE_DRAW_L], ['rL', SABRE_DRAW_R], ['bL', SABRE_BACKHAND], ['L~L', SABRE_OVERHEAD], ['LfL', SABRE_SKEWER],
  ['LL~H', SABRE_CROSS], ['L~LH', SABRE_CROSS], ['lLH', SABRE_WHIRL], ['rLH', SABRE_WHIRL],
]);

// ── 2 Rapier ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const RAPIER_JAB = move('jab', { windupS: 0.08, activeS: 0.1, recoveryS: 0.16, cost: 8, power: 0.34,
  from: { yaw: 22, pitch: 9, reach: -0.4 }, to: { yaw: 3, pitch: -4, reach: 1.6, roll: 45 } });
const RAPIER_JAB2 = move('jab', { windupS: 0.06, activeS: 0.1, recoveryS: 0.16, cost: 8, power: 0.35,
  from: { yaw: -22, pitch: 7, reach: -0.4 }, to: { yaw: -3, pitch: -4, reach: 1.6, roll: -45 } });
const RAPIER_FLICK = move('flick', { windupS: 0.08, activeS: 0.14, recoveryS: 0.2, cost: 10, power: 0.45,
  from: { yaw: 40, pitch: 10, roll: 90 }, to: { yaw: -40, pitch: -6, roll: 90 } });
const RAPIER_FLECHE = move('fleche', { windupS: 0.12, activeS: 0.16, recoveryS: 0.3, cost: 18, power: 0.34,
  from: { yaw: 30, pitch: 18, reach: -0.5 }, to: { yaw: -8, pitch: -7, reach: 2.5, roll: 180 }, finisher: true });
const RAPIER_FLECHE_OPEN = move('fleche', { windupS: 0.14, activeS: 0.16, recoveryS: 0.3, cost: 18, power: 0.34,
  from: { yaw: -30, pitch: 18, reach: -0.5 }, to: { yaw: 8, pitch: -7, reach: 2.5, roll: -180 } });
const RAPIER_RIPOSTE = move('riposte', { windupS: 0.1, activeS: 0.12, recoveryS: 0.22, cost: 12, power: 0.38,
  from: { yaw: -20, pitch: 16, reach: -0.4 }, to: { yaw: 5, pitch: -3, reach: 2, roll: 90 } });
const RAPIER_GUARD = move('guard', { windupS: 0.04, activeS: 0.4, recoveryS: 0.16, cost: 8, power: 0,
  from: { pitch: 12, reach: -0.8, roll: 90 }, to: { pitch: 12, reach: -0.8, roll: 90 }, guard: true });

// the branches: a side held cuts over from that side (a coupé), back held a disengage, a held beat a feint that lands
// high, forward held on the second press a balestra that ends it, a held beat before the third a remise
const RAPIER_COUPE_L = move('coupe', { windupS: 0.08, activeS: 0.14, recoveryS: 0.2, cost: 10, power: 0.44,
  from: { yaw: -45, pitch: 20, roll: 90 }, to: { yaw: 10, pitch: -8, roll: 90 } });
const RAPIER_COUPE_R = move('coupe', { windupS: 0.08, activeS: 0.14, recoveryS: 0.2, cost: 10, power: 0.44,
  from: { yaw: 45, pitch: 20, roll: -90 }, to: { yaw: -10, pitch: -8, roll: -90 } });
const RAPIER_DISENGAGE = move('disengage', { windupS: 0.06, activeS: 0.1, recoveryS: 0.18, cost: 8, power: 0.36,
  from: { yaw: 8, pitch: 14, reach: -0.6 }, to: { yaw: -2, pitch: -2, reach: 1.4, roll: 180 } });
const RAPIER_FEINT = move('feint', { windupS: 0.12, activeS: 0.12, recoveryS: 0.18, cost: 10, power: 0.48,
  from: { yaw: 15, pitch: -10, reach: 0.4 }, to: { yaw: -4, pitch: 3, reach: 1.8, roll: 90 } });
const RAPIER_BALESTRA = move('balestra', { windupS: 0.14, activeS: 0.16, recoveryS: 0.34, cost: 20, power: 0.42,
  from: { yaw: 20, pitch: 20, reach: -0.5 }, to: { yaw: -4, pitch: -8, reach: 2.8, roll: 90 }, finisher: true });
const RAPIER_REMISE = move('remise', { windupS: 0.1, activeS: 0.12, recoveryS: 0.2, cost: 12, power: 0.26,
  from: { yaw: -30, pitch: 5 }, to: { yaw: 10, pitch: -6, reach: 2, roll: -90 } });

export const SWORD_RAPIER = stance('rapier', [
  ['L', RAPIER_JAB], ['LL', RAPIER_JAB2], ['LLL', RAPIER_FLICK], ['LLLL', RAPIER_FLECHE], ['fL', RAPIER_FLECHE_OPEN],
  ['H', RAPIER_RIPOSTE], ['LH', RAPIER_RIPOSTE], ['LLH', RAPIER_RIPOSTE], ['bH', RAPIER_GUARD],
  ['lL', RAPIER_COUPE_L], ['rL', RAPIER_COUPE_R], ['bL', RAPIER_DISENGAGE], ['L~L', RAPIER_FEINT], ['LfL', RAPIER_BALESTRA],
  ['LL~L', RAPIER_REMISE], ['L~LL', RAPIER_FLECHE], ['lLL', RAPIER_FLICK], ['rLL', RAPIER_FLICK],
]);

// ── 3 Greatsword ─────────────────────────────────────────────────────────────────────────────────────────────────────
const GREAT_CLEAVE = move('cleave', { windupS: 0.32, activeS: 0.34, recoveryS: 0.48, cost: 26, power: 0.84,
  from: { yaw: 90, pitch: 5, roll: 90 }, to: { yaw: -90, pitch: -5, roll: 90 } });
const GREAT_BACKSWING = move('backswing', { windupS: 0.24, activeS: 0.34, recoveryS: 0.48, cost: 24, power: 0.84,
  from: { yaw: -90, pitch: -3, roll: -90 }, to: { yaw: 90, pitch: 5, roll: -90 } });
const GREAT_CRUSH = move('crush', { windupS: 0.42, activeS: 0.28, recoveryS: 0.56, cost: 34, power: 1.2,
  from: { yaw: 18, pitch: 55, roll: 15 }, to: { yaw: -6, pitch: -18, roll: 15 }, breaksGuard: true, finisher: true });
const GREAT_CRUSH_OPEN = move('crush', { windupS: 0.42, activeS: 0.28, recoveryS: 0.56, cost: 34, power: 1.2,
  from: { yaw: -18, pitch: 55, roll: -15 }, to: { yaw: 6, pitch: -18, roll: -15 }, breaksGuard: true });
const GREAT_HAMSTRING = move('hamstring', { windupS: 0.2, activeS: 0.3, recoveryS: 0.44, cost: 24, power: 0.64,
  from: { yaw: 70, pitch: -15, roll: 90 }, to: { yaw: -70, pitch: -15, roll: 90 }, finisher: true });
const GREAT_CHARGE = move('charge', { windupS: 0.25, activeS: 0.2, recoveryS: 0.45, cost: 28, power: 0.31,
  from: { yaw: 36, pitch: 26, reach: -0.6 }, to: { yaw: -10, pitch: -9, reach: 2.2, roll: 90 } });
const GREAT_GUARD = move('guard', { windupS: 0.1, activeS: 0.5, recoveryS: 0.26, cost: 12, power: 0,
  from: { pitch: 14, reach: -0.6, roll: 90 }, to: { pitch: 14, reach: -0.6, roll: 90 }, guard: true });

// the branches: a side held wheels the blade all the way round from that side, back held a pommel blow, a held beat
// before the second press brings it down from straight overhead (breaking a guard), forward held on the second press
// impales, a held beat before the third heavy is the executioner's cut
const GREAT_WHEEL_L = move('wheel', { windupS: 0.34, activeS: 0.4, recoveryS: 0.5, cost: 30, power: 0.95,
  from: { yaw: -110, pitch: 0, roll: 90 }, to: { yaw: 70, pitch: -6, roll: 90 } });
const GREAT_WHEEL_R = move('wheel', { windupS: 0.34, activeS: 0.4, recoveryS: 0.5, cost: 30, power: 0.95,
  from: { yaw: 110, pitch: 0, roll: -90 }, to: { yaw: -70, pitch: -6, roll: -90 } });
const GREAT_POMMEL = move('pommel', { windupS: 0.12, activeS: 0.14, recoveryS: 0.3, cost: 14, power: 1.03,
  from: { yaw: 10, pitch: 10, reach: -0.8 }, to: { yaw: 0, pitch: 0, reach: 0.8 } });
const GREAT_SUNDER = move('sunder', { windupS: 0.4, activeS: 0.26, recoveryS: 0.52, cost: 32, power: 1.17,
  from: { yaw: -10, pitch: 60, roll: -15 }, to: { yaw: 4, pitch: -18, roll: -15 }, breaksGuard: true });
const GREAT_IMPALE = move('impale', { windupS: 0.24, activeS: 0.2, recoveryS: 0.46, cost: 28, power: 0.36,
  from: { yaw: 30, pitch: 24, reach: -0.6 }, to: { yaw: -8, pitch: -10, reach: 2.4, roll: 90 }, finisher: true });
const GREAT_EXECUTIONER = move('executioner', { windupS: 0.46, activeS: 0.28, recoveryS: 0.6, cost: 38, power: 1.19,
  from: { yaw: 0, pitch: 70 }, to: { yaw: 0, pitch: -20 }, breaksGuard: true, finisher: true });

export const SWORD_GREATSWORD = stance('greatsword', [
  ['L', GREAT_CLEAVE], ['LL', GREAT_BACKSWING], ['LLL', GREAT_CRUSH], ['fL', GREAT_CHARGE],
  ['H', GREAT_CRUSH_OPEN], ['LH', GREAT_HAMSTRING], ['LLH', GREAT_CRUSH], ['bH', GREAT_GUARD],
  ['lL', GREAT_WHEEL_L], ['rL', GREAT_WHEEL_R], ['bL', GREAT_POMMEL], ['L~L', GREAT_SUNDER], ['LfL', GREAT_IMPALE],
  ['LL~H', GREAT_EXECUTIONER], ['L~LH', GREAT_EXECUTIONER], ['lLH', GREAT_CRUSH], ['rLH', GREAT_CRUSH],
]);

export const SWORD_STANCES: readonly SwordStance[] = Object.freeze([SWORD_SABRE, SWORD_RAPIER, SWORD_GREATSWORD]);
