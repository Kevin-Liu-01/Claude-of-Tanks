/**
 * swordStreakLook.ts — how a Sword Tanks hit streak looks and sounds (sword-combos-283; owner 2026-12-08: "as you land
 * hits, successive hits look different and stack damage perhaps"). One number, the attacker's streak (sim/swordRules.ts
 * SwordRules.streak: the strikes landed in a row before this one), drives every escalation: the sparks' size
 * (game/swordFx.ts), the camera's kick (the same), the ribbon's span and heat (fx/swordTrail.ts), the strike's ring's
 * pitch (audio/audioEngine.ts). The hit-stop is the simulation's own (swordBlades.ts, by the same streak). Each rises with
 * the streak up to its cap and holds there.
 */

export interface SwordStreakLook {
  /** The streak, clamped to 0..cap. */
  readonly level: number;
  /** Multipliers on the strike's sparks, the camera's kick and the ring's playback rate. */
  readonly spark: number;
  readonly kick: number;
  readonly pitch: number;
  /** The ribbon: its span along the blade (a multiplier on the base span) and its heat (0 the team's tint, 1 gold). */
  readonly trailSpan: number;
  readonly trailHeat: number;
}

/** The ribbon's colour at full heat: gold. */
export const SWORD_STREAK_HOT = 0xffc44d;

export function swordStreakLook(streak: number | null | undefined, cap = 5): SwordStreakLook {
  const level = Math.min(Math.max(0, Math.floor(Number(streak) || 0)), Math.max(1, cap));
  const k = level / Math.max(1, cap);
  return { level, spark: 1 + 0.6 * k, kick: 1 + 0.5 * k, pitch: 1 + 0.18 * k, trailSpan: 1 + 0.5 * k, trailHeat: k };
}
