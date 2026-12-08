/**
 * battleClock.ts — the solo battle's clock set between two steps (replay-drift-281).
 *
 * The battle's clock set to `timeLimitS` battle seconds (the ruleset's timeLimitS; the HUD counts it down, and the step's
 * verdict reads it): the debug surface's clock (`__DEBUG.setBattleTimeLimit`), which a receipt calls to end a battle by
 * its clock. A recorded battle action (replay/battleActions.ts): the replay sets the same clock before the same step. A
 * write of the ruleset that bypasses it is no action, and the recorder stops the replay there instead
 * (replay/replayRecorder.ts). Refused (false) once the battle has a verdict, or for a limit that is not a positive finite
 * number. Its own module, not state.ts: the authority's file is on the size ratchet (tools/size-ratchet.mjs).
 */
import type { MatchRuleset } from '../sim/matchRuleset.ts';

export function setBattleTimeLimit(game: { result: unknown; ruleset: MatchRuleset }, timeLimitS: number): boolean {
  if (game.result !== null || !Number.isFinite(timeLimitS) || timeLimitS <= 0) return false;
  game.ruleset = Object.freeze({ ...game.ruleset, timeLimitS });
  return true;
}
