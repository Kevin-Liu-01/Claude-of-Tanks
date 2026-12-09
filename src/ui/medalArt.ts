import { ACHIEVEMENTS, MEDALS, type AchievementDef, type MedalDef, type MedalGroup, type MedalTier } from '../game/serviceRecord.ts';
import { uiIconInSvg } from './uiIcons.ts';
// Medal and achievement artwork, drawn as inline SVG so the Service Record,
// the debrief and the battle toast share one authored set at 28-96 px. A medal
// is a striped ribbon (its group's colours) over a medallion whose shape says
// the tier: bronze disc, silver notched rim, gold starburst, and the hexagon
// of the reasoning set. Achievements wear the same medallion family (brand-ui
// BUI-F4: one frame family with tier shapes), without the ribbon, over their pips.

const RIBBON: Readonly<Record<MedalGroup, readonly [string, string, string]>> = {
  // base, outer stripes, centre stripe
  reasoning: ['#e8962a', '#3a1d05', '#ffe2a6'],
  gunnery: ['#a5302a', '#220b09', '#ebc47c'],
  survival: ['#2e5d8c', '#0b1622', '#d4e0ea'],
  fieldcraft: ['#4d6e31', '#121a0b', '#dfcf8f'],
  operations: ['#58479a', '#120f22', '#dccffb'],
};

const METAL: Readonly<Record<MedalTier, readonly [string, string, string]>> = {
  // highlight, body, shadow
  signature: ['#fff3d2', '#f0a030', '#7a3f06'],
  gold: ['#fff2bf', '#e6b14a', '#875811'],
  silver: ['#ffffff', '#c4ced7', '#5d6974'],
  bronze: ['#ffd9b6', '#c07845', '#5b3014'],
};

const LOCKED: readonly [string, string, string] = ['#56616b', '#353e47', '#1b2228'];

const TIER_METAL: readonly MedalTier[] = ['bronze', 'silver', 'gold'];

/** Bespoke emblems for the reasoning set; every other medal wears its shared UI icon. */
const EMBLEMS: Readonly<Record<string, string>> = {
  chain_of_thought: '<g fill="none" stroke="currentColor" stroke-width="1.9"><ellipse cx="6.6" cy="15.5" rx="4.3" ry="3"/>' +
    '<ellipse cx="12" cy="15.5" rx="4.3" ry="3"/><ellipse cx="17.4" cy="15.5" rx="4.3" ry="3"/></g>' +
    '<circle cx="8.6" cy="8.4" r="1.2" fill="currentColor"/><circle cx="12.6" cy="6.3" r="1.6" fill="currentColor"/>' +
    '<circle cx="17.6" cy="4.6" r="2.1" fill="currentColor"/>',
  step_by_step: '<path d="M3 20.5h5V16h4.5v-4.5H17V7h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
    '<circle cx="19" cy="3.6" r="1.7" fill="currentColor"/><path d="M8 20.5V16m4.5 0v-4.5M17 11.5V7" stroke="currentColor" stroke-width="1.2" opacity=".55"/>',
  zero_shot: '<circle cx="12" cy="12" r="6.6" fill="none" stroke="currentColor" stroke-width="2.1"/>' +
    '<path d="M4.6 19.4 19.4 4.6" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>',
  few_shot: '<path d="M4.5 20.5v-8.6c0-2.3.9-4.4 2.4-5.9 1.5 1.5 2.4 3.6 2.4 5.9v8.6Zm5.1 0v-8.6c0-2.3.9-4.4 2.4-5.9 1.5 1.5 2.4 3.6 2.4 5.9v8.6Zm5.1 0v-8.6c0-2.3.9-4.4 2.4-5.9 1.5 1.5 2.4 3.6 2.4 5.9v8.6Z" fill="currentColor"/>' +
    '<path d="M4.5 17.6h4.8m.3 0h4.8m.3 0h4.8" stroke="#000" stroke-opacity=".38" stroke-width="1.1"/>',
};

let uid = 0;

/** The emblem centred on (cx, cy), `size` units square: bespoke reasoning art, else the shared UI glyph. */
function emblem(id: string, icon: string, cx: number, cy: number, size: number, color: string): string {
  const custom = EMBLEMS[id];
  if (custom) {
    const scale = size / 24;
    return `<g transform="translate(${cx - size / 2} ${cy - size / 2}) scale(${scale})" color="${color}">${custom}</g>`;
  }
  return uiIconInSvg(icon, cx - size / 2, cy - size / 2, size, color);
}

function star(cx: number, cy: number, outer: number, inner: number, points: number): string {
  const out: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (Math.PI * i) / points - Math.PI / 2;
    out.push(`${(cx + Math.cos(a) * r).toFixed(2)},${(cy + Math.sin(a) * r).toFixed(2)}`);
  }
  return out.join(' ');
}

function hexagon(cx: number, cy: number, r: number): string {
  const out: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    out.push(`${(cx + Math.cos(a) * r).toFixed(2)},${(cy + Math.sin(a) * r).toFixed(2)}`);
  }
  return out.join(' ');
}

interface MedalArtOptions {
  /** Not yet earned: drawn in dark steel. */
  locked?: boolean;
  className?: string;
}

type MedallionShape = MedalTier | 'locked';

/**
 * The medallion family shared by medals and achievements: the tier is the outline (hexagon, starburst, notched rim,
 * plain disc), `r` its nominal radius, `id` the gradient prefix of the drawing it sits in.
 */
function medallion(shape: MedallionShape, cx: number, cy: number, r: number, id: string, hi: string, shade: string): string {
  const k = (n: number) => +(r * n).toFixed(2);
  if (shape === 'signature') {
    return `<polygon points="${hexagon(cx, cy, r)}" fill="url(#${id}m)" stroke="${shade}" stroke-width="1.2"/>`
      + `<polygon points="${hexagon(cx, cy, k(0.796))}" fill="url(#${id}e)" stroke="${hi}" stroke-opacity=".55" stroke-width="1"/>`;
  }
  if (shape === 'gold') {
    return `<polygon points="${star(cx, cy, k(1.02), k(0.776), 8)}" fill="url(#${id}m)" stroke="${shade}" stroke-width=".8"/>`
      + `<circle cx="${cx}" cy="${cy}" r="${k(0.735)}" fill="url(#${id}e)" stroke="${hi}" stroke-opacity=".6" stroke-width="1"/>`;
  }
  if (shape === 'silver') {
    return `<circle cx="${cx}" cy="${cy}" r="${k(0.939)}" fill="url(#${id}m)" stroke="${shade}" stroke-width="1"/>`
      + `<circle cx="${cx}" cy="${cy}" r="${k(0.841)}" fill="none" stroke="${shade}" stroke-width="1.4" stroke-dasharray="1.6 2.1"/>`
      + `<circle cx="${cx}" cy="${cy}" r="${k(0.714)}" fill="url(#${id}e)" stroke="${hi}" stroke-opacity=".55" stroke-width="1"/>`;
  }
  return `<circle cx="${cx}" cy="${cy}" r="${k(0.898)}" fill="url(#${id}m)" stroke="${shade}" stroke-width="1"/>`
    + `<circle cx="${cx}" cy="${cy}" r="${k(0.714)}" fill="url(#${id}e)" stroke="${hi}" stroke-opacity=".5" stroke-width="1"/>`;
}

/** A medal: ribbon, suspension ring and medallion with its emblem. Height is 1.3125 x the width. */
export function medalSVG(def: MedalDef, width = 48, { locked = false, className = '' }: MedalArtOptions = {}): string {
  const id = `cm${++uid}`;
  const [base, outer, centre] = locked ? ['#2b333b', '#171d22', '#4a545d'] : RIBBON[def.group];
  const [hi, body, shade] = locked ? LOCKED : METAL[def.tier];
  const cls = `cot-medal-art${locked ? ' is-locked' : ''}${className ? ` ${className}` : ''}`;
  const cx = 32, cy = 57;
  const medal = medallion(def.tier, cx, cy, 24.5, id, hi, shade);
  const leaves = [-1, 1].map(side => `<g transform="translate(32 57) scale(${side} 1)" fill="${body}" stroke="${hi}" stroke-width=".35"><path d="M-5 18C-20 14-23 2-19-8" fill="none" stroke-width=".8"/>` +
    Array.from({length:5},(_,i)=>{const y=12-i*4.4,x=-12-Math.sin((i+1)*.43)*9;return `<path d="M${x} ${y}q-6-1-6-6q6 0 6 6m0 0q1-6 6-6q0 5-6 6"/>`;}).join('')+'</g>').join('');
  const engraving = `<path d="M26 77h12M28 79h8" stroke="${hi}" stroke-width=".6" opacity=".6"/>`;
  const glyphColor = locked ? '#6d7882' : hi;
  const glyph = emblem(def.id, def.icon, cx, cy, 24, glyphColor);
  const glow = !locked && def.tier === 'signature'
    ? `<circle cx="${cx}" cy="${cy}" r="30" fill="url(#${id}g)"/>` : '';
  return `<svg class="${cls}" viewBox="0 0 64 84" width="${width}" height="${Math.round(width * 1.3125)}" aria-hidden="true">` +
    `<defs><linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${hi}"/><stop offset=".48" stop-color="${body}"/><stop offset="1" stop-color="${shade}"/></linearGradient>` +
    `<radialGradient id="${id}e" cx=".5" cy=".38" r=".7"><stop offset="0" stop-color="#1d262f"/><stop offset="1" stop-color="#06090c"/></radialGradient>` +
    `<radialGradient id="${id}g"><stop offset=".55" stop-color="${body}" stop-opacity=".34"/><stop offset="1" stop-color="${body}" stop-opacity="0"/></radialGradient>` +
    `<clipPath id="${id}r"><polygon points="17,0 47,0 47,25 32,33 17,25"/></clipPath></defs>` +
    `<g clip-path="url(#${id}r)"><rect x="17" y="0" width="30" height="34" fill="${base}"/>` +
    `<rect x="20.5" y="0" width="3.2" height="34" fill="${outer}"/><rect x="40.3" y="0" width="3.2" height="34" fill="${outer}"/>` +
    `<rect x="30.2" y="0" width="3.6" height="34" fill="${centre}"/>` +
    `<rect x="17" y="0" width="30" height="34" fill="url(#${id}m)" opacity=".16"/></g>` +
    `<circle cx="32" cy="31.5" r="3.2" fill="none" stroke="${body}" stroke-width="1.8"/>` +
    `<path d="M18 1h28v4H18zM18 24l14 9 14-9" fill="url(#${id}m)" stroke="${shade}" stroke-width=".7"/>` +
    `<path d="M25 5v20m3-20v22m8-22v22m3-22v20" stroke="${hi}" stroke-width=".5" opacity=".28"/>` +
    `${glow}${medal}${leaves}${engraving}${glyph}</svg>`;
}

/** How far a medal's glow turns from its ribbon (degrees, either way): siblings differ, the group's family stays. */
export const MEDAL_HUE_SPREAD = 30;
/** Achievements walk the colour wheel by the golden angle in their table's order: neighbours never share a hue. */
const GOLDEN_DEG = 137.508;

/**
 * (Kevin 2026-12-08: "make the honors/acheivements hav eunique gradient backgrounds like the special ones already do")
 * An award's own tones for its card's gradient, as the signature medals' accent glow: `glow` lights the card from the
 * art's side, `metal` is its tier's metal at the far end. A medal's glow is its ribbon's colour turned by its place among
 * its group's medals (the same ribbon, its own card; a signature medal keeps the accent's glow); an achievement's is its own hue on the wheel (the art
 * shares the tier's metal). The values are CSS colours; the card sets them as --award-glow and --award-metal
 * (medalToast.ts, endScreen.ts).
 */
export function awardTones(award: { def: MedalDef } | { def: AchievementDef; tier: number }): { glow: string; metal: string; hue: number } {
  const def = award.def;
  if ('group' in def) {
    const siblings = MEDALS.filter((medal) => medal.group === def.group && medal.tier !== 'signature');
    const n = Math.max(1, siblings.length), at = Math.max(0, siblings.findIndex((medal) => medal.id === def.id));
    const turn = n === 1 ? 0 : Math.round(-MEDAL_HUE_SPREAD + (2 * MEDAL_HUE_SPREAD * at) / (n - 1));
    return { glow: `oklch(from ${RIBBON[def.group][0]} .66 max(c, .12) calc(h + ${turn}))`, metal: METAL[def.tier][1], hue: turn };
  }
  const reached = Math.max(0, Math.min(3, Math.floor('tier' in award ? award.tier : 0)));
  const hue = Math.round((40 + GOLDEN_DEG * Math.max(0, ACHIEVEMENTS.findIndex((entry) => entry.id === def.id))) % 360);
  return { glow: `oklch(.66 .13 ${hue})`, metal: reached ? METAL[TIER_METAL[reached - 1]][1] : LOCKED[1], hue };
}

/** The card's style attribute for awardTones. */
export const awardToneStyle = (tones: { glow: string; metal: string }): string => `--award-glow:${tones.glow};--award-metal:${tones.metal}`;

/** An achievement medallion at its tier (0 = not yet reached), with three tier pips. Height is 1.0833 x the width. */
export function achievementSVG(def: AchievementDef, tier: number, width = 40, className = ''): string {
  const id = `ca${++uid}`;
  const reached = Math.max(0, Math.min(3, Math.floor(tier)));
  const [hi, body, shade] = reached ? METAL[TIER_METAL[reached - 1]] : LOCKED;
  const cls = `cot-achievement-art${reached ? '' : ' is-locked'}${className ? ` ${className}` : ''}`;
  let pips = '';
  for (let i = 0; i < 3; i++) {
    const x = 16 + i * 8;
    pips += `<polygon points="${x},40 ${x + 2.6},42.6 ${x},45.2 ${x - 2.6},42.6" fill="${i < reached ? hi : '#0b0f13'}" ` +
      `stroke="${i < reached ? shade : '#6d7882'}" stroke-width=".8"/>`;
  }
  return `<svg class="${cls}" viewBox="0 0 48 52" width="${width}" height="${Math.round(width * 1.0833)}" aria-hidden="true">` +
    `<defs><linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hi}"/>` +
    `<stop offset=".5" stop-color="${body}"/><stop offset="1" stop-color="${shade}"/></linearGradient>` +
    `<radialGradient id="${id}e" cx=".5" cy=".3" r=".8"><stop offset="0" stop-color="#1c252e"/><stop offset="1" stop-color="#070a0d"/></radialGradient></defs>` +
    medallion(reached ? TIER_METAL[reached - 1] : 'locked', 24, 20, 19, id, hi, shade) +
    `${emblem(def.id, def.icon, 24, 20, 20, reached ? hi : '#6d7882')}${pips}</svg>`;
}
