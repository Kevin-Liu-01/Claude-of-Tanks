/**
 * swordRules.ts — Sword Tanks' blade law as data (sword-tanks-281; the moves, stances and stamina sword-combos-283): the
 * shape MatchRuleset.sword carries, apart from the law itself (swordBlades.ts, swordMoves.ts) so the rulesets, the mode
 * controller and the Rooms Worker name it without the strike's closure (the armour trace, the damage, the vehicle tables).
 */

/**
 * The curves a key eases in by (sword-combos-283; owner 2026-12-08: "make the sword combat look a lot more fluid and
 * dynamic"): LINEAR; PULL, a windup's fast draw that slows into the cocked pose and hangs there (the tell a guard reads);
 * SNAP, the strike's smoothstep, from rest to 1.5× its mean speed at the middle and back; SETTLE, a recovery's ease in
 * and out, the follow-through coming back to the lay. Polynomials only: the authority and every client agree to the bit.
 */
export const SWORD_EASE = Object.freeze({ LINEAR: 0, PULL: 1, SNAP: 2, SETTLE: 3 });

/** A key of a move's path, relative to the turret's lay: degrees left of it, degrees above the gun's lay, metres slid out
 *  along the blade, and the flat's turn about the blade (drawn only). `t` is seconds from the move's start. */
export interface SwordKey {
  readonly t: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly reach: number;
  readonly roll: number;
  /** How the path eases into this key from the last (SWORD_EASE; owner 2026-12-08: "a lot more fluid and
   *  dynamic"): absent or 0 linear. */
  readonly ease?: number;
}

/** One authored move (sword-combos-283): a windup that cannot strike, active frames that can, a recovery. */
export interface SwordMove {
  /** The move's name ('swipe', 'thrust' ...): its i18n key's tail and the receipts' label. */
  readonly name: string;
  readonly windupS: number;
  readonly activeS: number;
  readonly recoveryS: number;
  /** Stamina the move takes when it starts. */
  readonly cost: number;
  /** The strike law's multiplier for this move. */
  readonly power: number;
  /** The path, keys in time order from 0 to windup + active + recovery. */
  readonly keys: readonly SwordKey[];
  /** A guard: its active frames parry an enemy's attack instead of striking. */
  readonly guard?: boolean;
  /** An attack that breaks a guard it meets (the defender is staggered instead of the attacker). */
  readonly breaksGuard?: boolean;
  /** A finisher ends the chain: no press chains from it. */
  readonly finisher?: boolean;
}

/** A stance (slot 1, 2 or 3): its chain table. A sequence is the presses so far, each a token `[lean][~]button`: the
 *  button `L` light or `H` heavy; the lean held at the press, `f` forward, `b` back, `l` left or `r` right; `~` a late
 *  press (a held beat into the recovery, sword-combos-283: "a larger variety of moves"). The table names the branches it
 *  has; a press the table has no branch for plays its plainer form (swordMoves.ts lookup). */
export interface SwordStance {
  readonly name: string;
  readonly moves: readonly SwordMove[];
  /** Sequence -> index into `moves`. */
  readonly table: Readonly<Record<string, number>>;
}

/** Stamina, the mode's reload (sword-combos-283). */
export interface SwordStamina {
  readonly max: number;
  /** Points a second, after `delayS` without a spend. */
  readonly regenPerS: number;
  readonly delayS: number;
  /** The regen's multiplier with the engine yellow and red. */
  readonly engineYellow: number;
  readonly engineRed: number;
}
/** The hit streak's law (SwordRules.streak). */
export interface SwordStreak {
  readonly windowS: number;
  readonly step: number;
  readonly cap: number;
  readonly stallStep: number;
}

/** The mode's blade (MatchRuleset.sword). */
export interface SwordRules {
  /** From the gun's trunnion (where the barrel was) to the tip (m), the same on every hull. */
  readonly lengthM: number;
  /** Where the traced blade starts, out from the trunnion (m): the crossguard at the mantlet face. */
  readonly guardM: number;
  /** Points traced along the exposed blade, guard to tip. */
  readonly samples: number;
  /** The turret's traverse (°/s) where no move commits it, the same on every hull whatever its turret's own. */
  readonly traverseDegS: number;
  /** The blade's elevation rate (°/s) and its limits (°). */
  readonly pitchDegS: number;
  readonly pitchMinDeg: number;
  readonly pitchMaxDeg: number;
  /** Relative speed below which a contact costs nothing (m/s), and the span over it to `baseShare`. */
  readonly floorMps: number;
  readonly spanMps: number;
  /** Share of max hit points a strike at floor + span costs on a side, and the cap on one strike. */
  readonly baseShare: number;
  readonly maxShare: number;
  /** The struck face's factor. */
  readonly zones: Readonly<Record<BladeZone, number>>;
  /** A strike's hit-stop: the striking move's clock and the turret stand still this long (s). */
  readonly stallS: number;
  /** One move strikes one hull once; a blade strikes one hull no sooner than this after its last strike (s). */
  readonly rehitS: number;
  /** Two blades closer than this (m) clash; a pair clashes once in `clashCooldownS`. */
  readonly clashM: number;
  readonly clashCooldownS: number;
  /** A clash shoves the hulls apart at this speed (m/s), split by mass. */
  readonly clashShoveMps: number;
  /** Share of the strike's relative speed the struck hull takes as a shove (momentum conserved with the striker). */
  readonly knockShare: number;
  /** A sample that moved further than this in a tick (a respawn, a teleport) starts the blade's sweep afresh (m). */
  readonly maxSweepM: number;
  /** The strike law's exponent on the speed over the floor (281: 2; 283's authored paths: 1, so where the blade lands
   *  along its length still counts and a move's damage is predictable). */
  readonly speedExponent: number;
  /** The turret's traverse (°/s) while a move is committed (from its start to the end of its active frames). */
  readonly commitDegS: number;
  /** The stances, slot 1/2/3. */
  readonly stances: readonly SwordStance[];
  readonly stamina: SwordStamina;
  /** A stance change takes this long (s): no move starts during it. */
  readonly swapS: number;
  /** A chained move's windup after the move before it struck (share of its own). */
  readonly landedWindup: number;
  /** A riposte's windup (the move after a parry; share of its own). */
  readonly riposteWindup: number;
  /** A parried attacker (or a broken guard) cannot move or aim for this long (s). */
  readonly staggerS: number;
  /** Stamina a parry gives the defender back, and a clash takes from both. */
  readonly parryRefund: number;
  readonly clashCost: number;
  /** A guard up parries an attack that would strike its hull from within this of its lay (degrees, either side): the
   *  guard is a window on the side it faces, not only a blade the attack must meet (a swipe at a hull alongside reaches
   *  its plates before it crosses a guard held toward the attacker: 32 guards, no parry in the 283 match probe). */
  readonly guardConeDeg: number;
  /** A strike of this share or more cuts short a target's move still in its windup. */
  readonly flinchShare: number;
  /** A strike's damage to the module under it: this many times its share of the module's hit points. */
  readonly moduleShare: number;
  /** A fire a strike starts (an engine or a fuel tank put out of action) burns this many ticks of the fire law. */
  readonly fireTicks: number;
  /** The throttle at a press that reads as forward or back held, and the steer that reads as a side held. */
  readonly leanThrottle: number;
  /** A chained press past this share of the move's recovery is a late press (`~` in a table key): a held beat. */
  readonly latePressShare: number;
  /** The hit streak (sword-combos-283; owner 2026-12-08: "as you land hits, successive hits look different and stack
   *  damage"): a landing within `windowS` of the last adds one, and only the window running out ends it (owner
   *  2026-12-08: "only time resets it": a whiff, a parry, a clash or a strike taken leave it standing). A strike's share is multiplied by 1 + `step` · min(streak, `cap`) before the per-strike cap
   *  (maxShare), and its hit-stop by 1 + `stallStep` · the same; the presentation reads the same number. */
  readonly streak: SwordStreak;
}

export type BladeZone = 'front' | 'side' | 'rear' | 'roof';
