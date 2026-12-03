/**
 * swordRules.ts — Sword Tanks' blade law as data (sword-tanks-281): the shape MatchRuleset.sword carries, apart from the
 * law itself (swordBlades.ts) so the rulesets, the mode controller and the Rooms Worker name it without the strike's
 * closure (the armour trace, the damage, the vehicle tables).
 */
/** The mode's blade (MatchRuleset.sword). */
export interface SwordRules {
  /** From the gun's trunnion (where the barrel was) to the tip (m), the same on every hull. */
  readonly lengthM: number;
  /** Where the traced blade starts, out from the trunnion (m): the crossguard at the mantlet face. */
  readonly guardM: number;
  /** Points traced along the exposed blade, guard to tip. */
  readonly samples: number;
  /** The blade's traverse (°/s), the same on every hull whatever its turret's own. */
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
  /** A struck or clashed blade stands still this long (s). */
  readonly stallS: number;
  /** One blade strikes one hull once in this long (s). */
  readonly rehitS: number;
  /** Two blades closer than this (m) clash; a pair clashes once in `clashCooldownS`. */
  readonly clashM: number;
  readonly clashCooldownS: number;
  /** A clash throws each blade back this far (°) and shoves the hulls apart at this speed (m/s), split by mass. */
  readonly clashReboundDeg: number;
  readonly clashShoveMps: number;
  /** Share of the strike's relative speed the struck hull takes as a shove (momentum conserved with the striker). */
  readonly knockShare: number;
  /** A sample that moved further than this in a tick (a respawn, a teleport) starts the blade's sweep afresh (m). */
  readonly maxSweepM: number;
}

export type BladeZone = 'front' | 'side' | 'rear' | 'roof';
