/**
 * swordStreakLook.ts — how a Sword Tanks hit streak looks and sounds (sword-combos-283; owner 2026-12-08: "as you land
 * hits, successive hits look different and stack damage perhaps", then of the first strip: "yes make the streak read
 * stronger"). One number, the attacker's streak (sim/swordRules.ts SwordRules.streak: the strikes landed in a row before
 * this one), picks one row of one ramp (SWORD_STREAK_RAMP), and the row drives every escalation: the sparks' colour, size
 * and count (game/swordFx.ts, fx/effects.ts bladeSparks), the ribbon's colour and span (fx/swordTrail.ts), the flare at the
 * top (fx/swordStreakFlare.ts), the camera's kick and the strike's ring's pitch (audio/audioEngine.ts). The hit-stop is
 * the simulation's own (swordBlades.ts, by the same streak). Each rises with the streak up to its cap and holds there.
 *
 * The colours are the interface's tokens (src/ui/tokens/tokens.css) and the sparks' own ember (fx/particles.ts, the
 * streak shader's coolest grain), no others: no streak the plain sparks and the team's ribbon, then white (paper-50),
 * amber (tungsten-300, tungsten-500), orange-hot (out-nopen) and at the cap the ember, where the flare goes off in
 * orange-hot. Each step lies 13 or more ΔE2000 from the last, and the ribbon draws them over the ground, not added to it
 * (fx/swordTrail.ts), so they still part on screen (registered K2: 10 or more on the drawn pixels; tungsten-600 between
 * 500 and out-nopen drew under it).
 */

export interface SwordStreakStep {
  /** The strike's sparks and the ribbon in this colour (null: the plain sparks and the team's ribbon). */
  readonly color: number | null;
  /** Multipliers on the sparks' size and count. */
  readonly spark: number;
  readonly sparkCount: number;
  /** The ribbon's span along the blade, a multiplier on its base span (fx/swordTrail.ts caps it at the guard). */
  readonly trailSpan: number;
  /** The ribbon's level at the tone curve's input: its brightest channel after the camera's exposure is held at or under
   *  it (fx/swordTrail.ts; the law the red lenses keep, engine/nightEmissionMaterial.ts NIGHT_RED_DISPLAY_LEVEL: a
   *  saturated orange or red driven past about half of scene white washes to salmon along the tone curve). White the
   *  brightest, each step down the ramp lower (the ember a stop under orange-hot: at one level the curve keeps the two
   *  reds apart only in lightness), so the steps part in lightness as well as hue. */
  readonly trailLevel: number;
  /** The camera's kick and the ring's playback rate, multipliers. */
  readonly kick: number;
  readonly pitch: number;
  /** The flare at the strike's point in this colour (fx/swordStreakFlare.ts), or none. */
  readonly flare: number | null;
}

/** The ramp, one row a level from no streak (0) to the cap (5). */
export const SWORD_STREAK_RAMP: readonly SwordStreakStep[] = Object.freeze([
  { color: null, spark: 1, sparkCount: 1, trailSpan: 1, trailLevel: 1, kick: 1, pitch: 1, flare: null },
  // --paper-50
  { color: 0xf6f3ec, spark: 1.25, sparkCount: 1.5, trailSpan: 1.1, trailLevel: 1, kick: 1.1, pitch: 1.036, flare: null },
  // --tungsten-300
  { color: 0xffd08a, spark: 1.55, sparkCount: 2.1, trailSpan: 1.2, trailLevel: 0.95, kick: 1.2, pitch: 1.072, flare: null },
  // --tungsten-500
  { color: 0xf0a030, spark: 1.9, sparkCount: 2.8, trailSpan: 1.3, trailLevel: 0.55, kick: 1.3, pitch: 1.108, flare: null },
  // --out-nopen (orange-hot)
  { color: 0xd55e00, spark: 2.3, sparkCount: 3.5, trailSpan: 1.4, trailLevel: 0.42, kick: 1.4, pitch: 1.144, flare: null },
  // the sparks' ember (fx/particles.ts STREAK_FRAG: vec3(0.72, 0.1, 0.015)); the flare in --out-nopen
  { color: 0xb81a04, spark: 2.8, sparkCount: 4.4, trailSpan: 1.5, trailLevel: 0.2, kick: 1.5, pitch: 1.18, flare: 0xd55e00 },
].map((row) => Object.freeze(row)));

export interface SwordStreakLook extends SwordStreakStep {
  /** The streak, clamped to 0..cap. */
  readonly level: number;
}

/** The look at `streak` (the event's raw count; clamped here) under a cap of `cap` (SwordRules.streak.cap). */
export function swordStreakLook(streak: number | null | undefined, cap = 5): SwordStreakLook {
  const top = Math.max(1, cap);
  const level = Math.min(Math.max(0, Math.floor(Number(streak) || 0)), top);
  const row = SWORD_STREAK_RAMP[Math.round((level / top) * (SWORD_STREAK_RAMP.length - 1))]!;
  return { ...row, level };
}
