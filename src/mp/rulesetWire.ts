/**
 * rulesetWire.ts — the match ruleset as the WELCOME carries it (sword-combos-283). The WELCOME's ruleset string is capped
 * (wire/constants.ts MAX_RULESET_JSON_BYTES; the codec throws past it), and Sword Tanks' blade table (its stances, their
 * moves and combos, sim/swordRules.ts) alone runs to four times the cap. A table the room plays exactly as its mode
 * defines it is left out of the string, and the client puts it back from the same build's mode table
 * (sim/matchRuleset.ts matchRulesetFor); a table the room has bent rides whole (and the cap holds it to account).
 * Pure and DOM-free: the room's match actor writes it, the battle presentation reads it.
 */
import { matchRulesetFor, type MatchRuleset } from '../sim/matchRuleset.ts';
import { normalizeGameMode } from '../sim/matchModes.ts';

/** The ruleset's tables that may stay home: each is its mode's own constant unless a room bends it. */
const MODE_TABLES = ['sword'] as const;

const sameTable = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** The WELCOME's ruleset string for `ruleset`: its mode's own tables left out. */
export function rulesetToWire(ruleset: MatchRuleset): string {
  const own = matchRulesetFor(normalizeGameMode(ruleset.mode)) as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { ...(ruleset as unknown as Record<string, unknown>) };
  for (const key of MODE_TABLES) if (out[key] != null && sameTable(out[key], own[key])) delete out[key];
  return JSON.stringify(out);
}

/** The ruleset a WELCOME names for `mode`, its mode's own tables put back; null when the string is not one for `mode`. */
export function rulesetFromWire(json: string, mode: unknown): MatchRuleset | null {
  const id = normalizeGameMode(mode);
  let parsed: Record<string, unknown> | null = null;
  try { parsed = JSON.parse(json) as Record<string, unknown> | null; } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || parsed.mode !== id) return null;
  const own = matchRulesetFor(id) as unknown as Record<string, unknown>;
  for (const key of MODE_TABLES) if (!(key in parsed) && own[key] != null) parsed[key] = own[key];
  return parsed as unknown as MatchRuleset;
}
