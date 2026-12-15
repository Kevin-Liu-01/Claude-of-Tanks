// Deterministic fleet track-family vocabulary.
//
// Running-gear profiles author the mechanical envelope (width, pitch, wheel
// stations and end drums). This module owns the shoe construction shared by
// that envelope. Keeping family selection here replaces the historical mix
// of `innerLinks`, `integratedLinks` and profile-local exceptions with one
// explicit, testable contract while preserving era-specific track identity.

import type { RuntimeValue } from '../runtimeTypes.ts';
import { tankSeedId } from './tankIdAliases.ts';

export const TRACK_PATTERN_DEFINITIONS = Object.freeze({
  'interleaved-cleat': Object.freeze({
    label: 'wide interleaved cleat shoe',
    surface: 'triple-bar', padCoverage: 0.94, padHeight: 0.040,
    grouserHeight: 0.014, shoulderHeight: 0.008,
    webHeight: 0.022, webDepth: 0.64, hornHeight: 0.070,
    pinStyle: 'end-caps', pinRadius: 0.022,
    shadePalette: Object.freeze([0x2a2c2b, 0x323533, 0x3a3c39]),
  }),
  'early-cast-steel': Object.freeze({
    label: 'cast-steel block shoe',
    surface: 'cast-block', padCoverage: 0.93, padHeight: 0.034,
    grouserHeight: 0.014, shoulderHeight: 0.003,
    webHeight: 0.022, webDepth: 0.66, hornHeight: 0.085,
    pinStyle: 'end-caps', pinRadius: 0.022,
    shadePalette: Object.freeze([0x30312f, 0x383936, 0x282a29]),
  }),
  'soviet-single-pin': Object.freeze({
    label: 'single-pin chevron shoe',
    surface: 'chevron', padCoverage: 0.92, padHeight: 0.034,
    grouserHeight: 0.014, shoulderHeight: 0.003,
    webHeight: 0.022, webDepth: 0.62, hornHeight: 0.070,
    pinStyle: 'end-caps', pinRadius: 0.016,
    shadePalette: Object.freeze([0x292b2a, 0x323432, 0x3b3d3a]),
  }),
  'nato-double-pin': Object.freeze({
    label: 'paired-pad double-pin shoe',
    surface: 'paired-pad', padCoverage: 0.92, padHeight: 0.034,
    grouserHeight: 0.014, shoulderHeight: 0.003,
    webHeight: 0.022, webDepth: 0.64, hornHeight: 0.070,
    pinStyle: 'end-caps', pinRadius: 0.022,
    shadePalette: Object.freeze([0x2d2f2e, 0x363937, 0x3d403d]),
  }),
  'merkava-heavy': Object.freeze({
    label: 'heavy chevron double-pin shoe',
    surface: 'heavy-chevron', padCoverage: 0.95, padHeight: 0.034,
    grouserHeight: 0.014, shoulderHeight: 0.003,
    webHeight: 0.022, webDepth: 0.68, hornHeight: 0.085,
    pinStyle: 'end-caps', pinRadius: 0.019, // 19 mm pins: the Merkava X return rollers ride their authored seats under the 28 mm band (2026-09-17)
    shadePalette: Object.freeze([0x282a29, 0x303331, 0x393b38]),
  }),
  'compact-ifv': Object.freeze({
    label: 'fine-pitch IFV shoe',
    surface: 'fine-rib', padCoverage: 0.91, padHeight: 0.034,
    grouserHeight: 0.014, shoulderHeight: 0.006,
    webHeight: 0.022, webDepth: 0.60, hornHeight: 0.070,
    pinStyle: 'end-caps', pinRadius: 0.016,
    shadePalette: Object.freeze([0x2e302f, 0x373a38, 0x3e413e]),
  }),
  'eastern-ifv': Object.freeze({
    label: 'open-chevron IFV shoe',
    surface: 'open-chevron', padCoverage: 0.92, padHeight: 0.034,
    grouserHeight: 0.014, shoulderHeight: 0.004,
    webHeight: 0.022, webDepth: 0.62, hornHeight: 0.070,
    pinStyle: 'end-caps', pinRadius: 0.016,
    shadePalette: Object.freeze([0x292b29, 0x343634, 0x3c3e3b]),
  }),
  'british-rubber-pad': Object.freeze({
    label: 'British split rubber-block shoe',
    surface: 'rubber-block', padCoverage: 0.93, padHeight: 0.034,
    grouserHeight: 0.014, shoulderHeight: 0.004,
    webHeight: 0.022, webDepth: 0.66, hornHeight: 0.070,
    pinStyle: 'end-caps', pinRadius: 0.022,
    shadePalette: Object.freeze([0x2c2f2e, 0x353836, 0x3d403e]),
  }),
  'franco-italian-modular': Object.freeze({
    label: 'Franco-Italian split-chevron shoe',
    surface: 'split-chevron', padCoverage: 0.92, padHeight: 0.034,
    grouserHeight: 0.014, shoulderHeight: 0.004,
    webHeight: 0.022, webDepth: 0.64, hornHeight: 0.070,
    pinStyle: 'end-caps', pinRadius: 0.022,
    shadePalette: Object.freeze([0x2b2d2c, 0x343735, 0x3b3e3c]),
  }),
  'japanese-modular': Object.freeze({
    label: 'Japanese staggered-rib shoe',
    surface: 'staggered-rib', padCoverage: 0.92, padHeight: 0.034,
    grouserHeight: 0.014, shoulderHeight: 0.004,
    webHeight: 0.022, webDepth: 0.63, hornHeight: 0.070,
    pinStyle: 'end-caps', pinRadius: 0.022,
    shadePalette: Object.freeze([0x2f3130, 0x383a38, 0x40423f]),
  }),
  'hydropneumatic-dead-track': Object.freeze({
    label: 'compact dead-track block shoe',
    surface: 'dead-track', padCoverage: 0.94, padHeight: 0.034,
    grouserHeight: 0.014, shoulderHeight: 0.003,
    webHeight: 0.022, webDepth: 0.70, hornHeight: 0.070,
    pinStyle: 'end-caps', pinRadius: 0.022,
    shadePalette: Object.freeze([0x292b2a, 0x313432, 0x393c39]),
  }),
  'siege-wide': Object.freeze({
    label: 'wide siege traction shoe',
    surface: 'heavy-chevron', padCoverage: 0.96, padHeight: 0.040,
    grouserHeight: 0.014, shoulderHeight: 0.009,
    webHeight: 0.022, webDepth: 0.72, hornHeight: 0.085,
    pinStyle: 'end-caps', pinRadius: 0.022,
    shadePalette: Object.freeze([0x292b2a, 0x333532, 0x3b3d39]),
  }),
} as const);

export type TrackPatternId = keyof typeof TRACK_PATTERN_DEFINITIONS;
type TrackPatternDefinition = typeof TRACK_PATTERN_DEFINITIONS[TrackPatternId];
export type TrackPattern = Readonly<{ id: TrackPatternId } & TrackPatternDefinition>;

interface TrackPatternSpec {
  id?: RuntimeValue;
}

interface WheelPatternReference {
  id?: RuntimeValue;
}

export const TRACK_PATTERN_IDS = Object.freeze(
  Object.keys(TRACK_PATTERN_DEFINITIONS) as TrackPatternId[],
);

const FAMILY_RULES: ReadonlyArray<readonly [RegExp, TrackPatternId]> = Object.freeze([
  // jpz_e100_x keeps the wide interleaved cleat its retired donor authored (2026-09-23).
  [/jpz_e100/, 'interleaved-cleat'],
  [/(?:^|_)kv2(?:$|_)/, 'early-cast-steel'],
  [/(?:udes03|strv103a|strv103)(?:$|_)/, 'hydropneumatic-dead-track'],
  // 268: the GM-352 family (the Tunguska-M and the tracked Pantsir-S1) runs the eastern IFV track
  [/(?:bmp2|bmp3|bwp1|upior|bmpt|kurganets25|tunguska|pantsir)/, 'eastern-ifv'],
  // 269: the Lvkv 9040 runs its CV90 hull's track, the K30 Biho the K200 family's rubber-padded IFV track
  [/(?:m6_linebacker|m2a2_bradley|m3a3_bradley|m3a2_bradley|m2a3_bradley|spz_puma|marder1a3|cv90|lvkv9040|k30_biho)/, 'compact-ifv'],
  [/(?:chieftain|challenger|centurion|vickers|fv510)/, 'british-rubber-pad'],
  [/(?:amx|leclerc|carro45t|ariete)/, 'franco-italian-modular'],
  // 262 (photographs, docs/references/tanks/type74.md and stb1.md "Hull"): the production Type 74 runs a double-pin track
  // with bolted end connectors; the STB-1's shows chevron grousers where it wraps the idler
  [/(?:^|_)type74(?:$|_)/, 'nato-double-pin'],
  // 269: the Type 87 runs its Type 74 hull's track
  [/(?:^|_)type87(?:$|_)/, 'nato-double-pin'],
  [/(?:^|_)stb1(?:$|_)/, 'soviet-single-pin'],
  // 267: the B marks (the Type 90 (B) and the Type 10B) run their families' track on the families' builds
  [/(?:type90|type10|type89)(?:b?$|_)/, 'japanese-modular'],
  [/(?:merkava)/, 'merkava-heavy'],
  // 269: the PZA Loara runs its PT-91 hull's track
  // 285: the T-15 runs the Armata's track (its wheel and shoe, profiles/t15X.ts)
  [/(?:t62|t64|t72|t80|t84|t90|pt91|type59|ztz85|type99|ztz99|vt4|t14|t15_armata|ua_t|loara)/, 'soviet-single-pin'],
]);

/** Resolve one stable shoe construction for a vehicle's complete track train. */
export function trackPatternFor(
  spec: TrackPatternSpec | null | undefined,
  wheelPattern: string | WheelPatternReference | null = null,
  override: TrackPatternId | null = null,
): TrackPattern {
  if (override != null) {
    if (!TRACK_PATTERN_DEFINITIONS[override]) {
      throw new Error(`Unknown track pattern: ${override}`);
    }
    return Object.freeze({ id: override, ...TRACK_PATTERN_DEFINITIONS[override] });
  }

  // The family rules read the schema-1 id vocabulary (tankIdAliases.ts): a rename never changes this choice.
  const id = tankSeedId(String(spec?.id || '')).toLowerCase();
  for (const [matcher, patternId] of FAMILY_RULES) {
    if (matcher.test(id)) {
      return Object.freeze({ id: patternId, ...TRACK_PATTERN_DEFINITIONS[patternId] });
    }
  }

  const wheelId = typeof wheelPattern === 'string' ? wheelPattern : wheelPattern?.id;
  const patternId = wheelId === 'interleaved-dish'
    ? 'interleaved-cleat'
    : wheelId === 'christie-six'
      ? 'early-cast-steel'
      : wheelId === 'armored-hub-six'
        ? 'compact-ifv'
        : 'nato-double-pin';
  return Object.freeze({ id: patternId, ...TRACK_PATTERN_DEFINITIONS[patternId] });
}
