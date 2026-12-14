// shellColours.selftest.mjs — (mobile-controls-283) every shell family wears its own colour on the phone controller's
// round keys, from one token set (Kevin 2026-12-08: "im wondering if we should use more colors"; Main: a new
// shell hue group, its literals only in tokens.json, checked like the badge's; on /pad only, so in the controller's own
// surface sheet, not the boot's tokens.css and its 4 KB budget). Copyright © 2026 Kevin B. Liu.
//
//  1. tokens.json component.surface-pad carries pad-shellhue-<family> for every shell family the glyphs draw
//     (src/ui/shellIcons.ts: AP, APCR, APFSDS, HEAT, HE, ATGM) and no other pad-shellhue, and surface-pad.css names each.
//  2. Every hue holds 3:1 on every stop of the controller's key plate (surface-pad pad-key, a graphic: WCAG 1.4.11) and
//     keeps at least 8 ΔE from every other family, every item badge hue (equipment's and consumables'), the accent and
//     the danger red, in every vision view by CIE76 and CIEDE2000 (colorVision.ts), and 24° of OKLCH hue from every other
//     family (Main: two lilacs 9 ΔE apart still read as one family at a glance; 24° is the widest six-way spread that
//     clears every rule beside the keys' lifted crew and fire hues). The audit is a function, and a set with
//     one hue set to a badge hue must fail it: the check bites.
//     The badge hues the controller's keys wear come up to OKLCH lightness .68 on its cap (pad.css: the crew's and the fire's
//     were set for the badge's darker plates); each lifted hue holds 3:1 on the cap, and the shell hues keep their 8 ΔE
//     from the lifted ones too, as they stand on the same panel.
//  3. pad.css paints each family's round glyph with its hue (data-family, padPage.ts), and padPage.ts names all six.
//  4. One source: no shell hue is written as a literal outside the token files.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrastRatio, deltaE, deltaE2000, parseHex, VISION_VIEWS } from '../colorVision.ts';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const tokens = JSON.parse(read('src/ui/tokens/tokens.json'));

// 1. one hue per family
const FAMILIES = ['ap', 'apcr', 'apfsds', 'heat', 'he', 'atgm'];
const shellIcons = read('src/ui/shellIcons.ts');
for (const family of FAMILIES) {
  const glyph = `shell${family[0].toUpperCase()}${family.slice(1)}`;
  assert.ok(shellIcons.includes(`'${glyph}'`), `shellIcons.ts draws the ${family} family (${glyph})`);
}
const pad = tokens.component['surface-pad'];
assert.deepEqual(Object.keys(pad).filter((key) => key.startsWith('pad-shellhue-')).sort(), FAMILIES.map((f) => `pad-shellhue-${f}`).sort(),
  'surface-pad holds one shell hue per family, nothing else');
const css = read('src/ui/tokens/surface-pad.css');
const HUES = {};
for (const family of FAMILIES) {
  const hex = pad[`pad-shellhue-${family}`]?.value;
  assert.ok(parseHex(hex), `tokens.json: pad-shellhue-${family} is a hex hue`);
  assert.ok(css.includes(`--pad-shellhue-${family}:${hex}`), `surface-pad.css: --pad-shellhue-${family} is generated (node tools/gen-tokens.mjs)`);
  HUES[family] = hex;
}

// OKLCH (the token files' own space) to sRGB hex, and an sRGB hex's OKLCH hue
const toHex = (value) => {
  const m = /oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)/.exec(value);
  assert.ok(m, `an OKLCH colour: ${value}`);
  const L = Number(m[1]) / 100, C = Number(m[2]), H = (Number(m[3]) * Math.PI) / 180;
  const a = C * Math.cos(H), b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s];
  const gam = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
  return `#${lin.map(gam).map((c) => c.toString(16).padStart(2, '0')).join('')}`;
};
const hueOf = (hex) => {
  const lin = parseHex(hex).map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const l = Math.cbrt(0.4122214708 * lin[0] + 0.5363325363 * lin[1] + 0.0514459929 * lin[2]);
  const m = Math.cbrt(0.2119034982 * lin[0] + 0.6806995451 * lin[1] + 0.1073969566 * lin[2]);
  const s = Math.cbrt(0.0883024619 * lin[0] + 0.2817188376 * lin[1] + 0.6299787005 * lin[2]);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
};
const toOklch = (hex) => {
  const lin = parseHex(hex).map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const l = Math.cbrt(0.4122214708 * lin[0] + 0.5363325363 * lin[1] + 0.0514459929 * lin[2]);
  const m = Math.cbrt(0.2119034982 * lin[0] + 0.6806995451 * lin[1] + 0.1073969566 * lin[2]);
  const s = Math.cbrt(0.0883024619 * lin[0] + 0.2817188376 * lin[1] + 0.6299787005 * lin[2]);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
};
const LIFT = 0.68;
const lifted = (hex) => { const [L, C, H] = toOklch(hex); return L >= LIFT ? hex : toHex(`oklch(${LIFT * 100}% ${C} ${H})`); };
const prim = (ref) => { const name = /^\{(.+)\}$/.exec(ref)?.[1]; return Object.values(tokens.primitive).find((g) => g[name])?.[name]; };

// 2. contrast and separation, as an audit that returns its failures
const plateStops = [...pad['pad-key'].value.matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0]);
assert.ok(plateStops.length >= 3, 'the key plate\'s stops');
const badge = tokens.component['surface-badge'];
const OTHERS = Object.fromEntries(Object.entries(badge).filter(([key]) => !key.startsWith('$')).map(([key, v]) => [key, v.value]));
// the badge hues the controller's keys wear (padLayout.ts PadHue), as its cap draws them
const WORN = [...read('src/pad/padLayout.ts').matchAll(/'(badge-(?:cons|equip)-[a-z]+)'/g)].map((m) => m[1]).filter((v, i, all) => all.indexOf(v) === i);
assert.ok(WORN.length >= 7 && WORN.every((key) => OTHERS[key]), 'the keys wear badge hues');
for (const key of WORN) if (lifted(OTHERS[key]) !== OTHERS[key]) OTHERS[`${key} (lifted on the cap)`] = lifted(OTHERS[key]);
OTHERS.accent = toHex(prim(tokens.semantic.accent.accent.value));
OTHERS.danger = toHex(prim(tokens.semantic.state.danger.value));
const angle = (a, b) => { const x = Math.abs(a - b) % 360; return Math.min(x, 360 - x); };

function audit(hues) {
  const fails = [];
  let floor = Infinity;
  for (const [family, hex] of Object.entries(hues)) {
    for (const stop of plateStops) {
      const ratio = contrastRatio(parseHex(hex), parseHex(stop));
      if (ratio < 3) fails.push(`${family} ${hex} ${ratio.toFixed(2)}:1 on ${stop}`);
    }
    const peers = Object.fromEntries(Object.entries(hues).filter(([other]) => other !== family));
    for (const [other, otherHex] of Object.entries({ ...peers, ...OTHERS })) {
      for (const view of VISION_VIEWS) {
        const d = Math.min(deltaE(view, parseHex(hex), parseHex(otherHex)), deltaE2000(view, parseHex(hex), parseHex(otherHex)));
        floor = Math.min(floor, d);
        if (d < 8) fails.push(`${family} ${d.toFixed(1)} ΔE from ${other} in ${view}`);
      }
    }
    for (const [other, otherHex] of Object.entries(peers)) {
      const gap = angle(hueOf(hex), hueOf(otherHex));
      if (gap < 24) fails.push(`${family} ${gap.toFixed(0)}° of hue from ${other}`);
    }
  }
  return { fails, floor };
}
for (const key of WORN) {
  const onCap = lifted(OTHERS[key]);
  for (const stop of plateStops) {
    const ratio = contrastRatio(parseHex(onCap), parseHex(stop));
    assert.ok(ratio >= 3, `${key} ${onCap} holds 3:1 on the key cap's ${stop} (${ratio.toFixed(2)})`);
  }
}
assert.ok(read('src/pad/pad.css').includes('color:oklch(from var(--key-hue) max(l,.68) c h)'), 'pad.css lifts a key\'s badge hue to lightness .68');
const real = audit(HUES);
assert.deepEqual(real.fails, [], 'every shell hue holds 3:1 on the key plate, 8 ΔE and 24° from the rest');
// the check bites: one family set to a badge hue fails it
const bitten = audit({ ...HUES, heat: OTHERS['badge-equip-recon'] });
assert.ok(bitten.fails.some((f) => f.startsWith('heat') && f.includes('badge-equip-recon')), 'a shell hue equal to a badge hue fails the audit');

// 3. the controller paints each family's glyph with its hue
const padCss = read('src/pad/pad.css');
const padPage = read('src/pad/padPage.ts');
for (const family of FAMILIES) {
  assert.ok(padCss.includes(`.pad-shell[data-family='${family}'] .cot-i{color:var(--pad-shellhue-${family});}`), `pad.css paints the ${family} round's glyph`);
}
assert.match(padPage, /\^shell\(Ap\|Apcr\|Apfsds\|Heat\|He\|Atgm\)\$/, 'padPage.ts names the six families on the rounds');

// 4. one source
const literal = new Set(Object.values(HUES).map((h) => h.toLowerCase()));
const walk = (dir) => readdirSync(join(ROOT, dir)).flatMap((name) => {
  const path = `${dir}/${name}`;
  return statSync(join(ROOT, path)).isDirectory() ? walk(path) : [path];
});
for (const path of walk('src').filter((p) => /\.(ts|css|mjs|html)$/.test(p) && !p.startsWith('src/ui/tokens/'))) {
  const text = read(path).toLowerCase();
  for (const hex of literal) assert.ok(!text.includes(hex), `${path} writes the shell hue ${hex} as a literal (use var(--pad-shellhue-*))`);
}

console.log(`shellColours.selftest: 6 families, one token each, 3:1 on the key plate, ${real.floor.toFixed(1)} ΔE apart at worst from each other, the badges, the accent and danger; a badge-equal hue fails PASS`);
