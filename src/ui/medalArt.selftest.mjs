// medalArt.selftest.mjs — every award's card has its own tones (Kevin 2026-12-08: "make the honors/acheivements hav eunique
// gradient backgrounds like the special ones already do"): medalArt.ts awardTones gives each medal a glow turned from its
// ribbon and each achievement its own hue, and the medal toast and the end screen's award tiles paint them.
// Copyright © 2026 Kevin B. Liu.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACHIEVEMENTS, MEDALS } from '../game/serviceRecord.ts';
import { awardTones, awardToneStyle, MEDAL_HUE_SPREAD } from './medalArt.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => readFileSync(join(ROOT, file), 'utf8');

/** The tones that collide: two awards with the same glow and metal. */
const collisions = (tones) => {
  const seen = new Map(); const out = [];
  for (const [id, tone] of tones) {
    const key = `${tone.glow}|${tone.metal}`;
    if (seen.has(key)) out.push(`${seen.get(key)} = ${id}`); else seen.set(key, id);
  }
  return out;
};

const medals = MEDALS.filter((medal) => medal.tier !== 'signature').map((medal) => [medal.id, awardTones({ def: medal })]);
const achievements = ACHIEVEMENTS.map((entry) => [entry.id, awardTones({ def: entry, tier: 2 })]);
assert.ok(medals.length >= 10 && achievements.length >= 10, 'the awards are read');
assert.deepEqual(collisions([...medals, ...achievements]), [], 'no two awards share their tones');
// a medal's glow stays in its ribbon's family; its group's medals are told apart by at least 8 degrees
for (const group of new Set(MEDALS.map((medal) => medal.group))) {
  const turns = MEDALS.filter((medal) => medal.group === group && medal.tier !== 'signature').map((medal) => awardTones({ def: medal }).hue).sort((a, b) => a - b);
  for (const turn of turns) assert.ok(Math.abs(turn) <= MEDAL_HUE_SPREAD, `${group}: a glow within ${MEDAL_HUE_SPREAD} degrees of its ribbon`);
  for (let i = 1; i < turns.length; i++) assert.ok(turns[i] - turns[i - 1] >= 8, `${group}: its medals' glows 8 degrees apart (${turns.join(',')})`);
}
// achievements: hues at least 10 degrees apart round the wheel
const hues = achievements.map(([, tone]) => tone.hue).sort((a, b) => a - b);
const gaps = hues.map((hue, i) => (hues[(i + 1) % hues.length] - hue + 360) % 360);
assert.ok(Math.min(...gaps) >= 10, `achievement hues 10 degrees apart (${hues.join(',')})`);
// the control: a list with one award repeated collides
assert.equal(collisions([...medals, medals[0]]).length, 1, 'control: a repeated tone is found');
assert.match(awardToneStyle(medals[0][1]), /^--award-glow:oklch\(from #[0-9a-f]{6} [^;]+\);--award-metal:#[0-9a-f]{6}$/, 'the card style sets the two tones');

// the cards paint them: the toast's fill and the end screen's tiles (a signature medal keeps the accent)
const toast = read('src/ui/medalToast.ts');
assert.match(toast, /--medal-fill:linear-gradient\(100deg,transparent 52%,oklch\(from var\(--award-metal/, 'the toast\'s fill ends in its metal');
assert.match(toast, /radial-gradient\(120% 140% at 0 50%,oklch\(from var\(--award-glow/, 'the toast is lit in its glow from the art\'s side');
assert.match(toast, /if \(medal\.tier !== 'signature'\) card\.setAttribute\('style', awardToneStyle\(awardTones\(\{ def: medal \}\)\)\);/, 'every other medal\'s card carries its tones');
const end = read('src/ui/endScreen.ts');
assert.match(end, /\.cot-es \.es-awards \.aw\[style\]\{[^}]*var\(--award-glow\)[^}]*var\(--award-metal\)/, 'the end screen\'s award tiles paint the tones');
assert.match(end, /class="aw tier" style="\$\{awardToneStyle\(awardTones\(\{def:def!,tier\}\)\)\}"/, 'every achievement tile carries its tones');
assert.match(read('src/ui/endScreenPresentation.css'), /\.cot-es--record \.es-awards \.aw\[style\]\{background:linear-gradient\(160deg,oklch\(from var\(--award-glow\)/, 'the record layout\'s tiles too');

console.log(`medalArt selftest: ${medals.length} medals and ${achievements.length} achievements each in their own tones; the repeat control collides`);
