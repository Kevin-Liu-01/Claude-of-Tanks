// htmlEscapeSites.selftest.mjs — a hostile value is inert at the sites the escaper migration moved (arch-29, T-ui-1 b).
// Pass rule, written before measuring: each site Node can drive renders a hostile value H and a plain token T; its output
// for H equals its output for T with every T replaced by escapeHtml(H), so H reaches the markup only escaped, in text and
// in attributes alike. The sites are the former partial copies' (attributes only, no quotes, no apostrophe) and the shot
// log's (arch-27). A source census holds the rest of the class: the weapon's name (shellName, a host's browser writes it)
// reaches a template only inside escapeHtml(). Control: the judge fails a site built on a partial copy.
// First-party: Kevin B. Liu.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { escapeHtml } from './htmlEscape.ts';
import { attrs } from './ui/components/escape.ts';
import { icon } from './ui/icons/icon.ts';
import { pictureMarkup } from './presentation/responsivePicture.ts';
import { withTankShare } from './presentation/tankShareMeta.ts';
import { markedText } from './docs/docsSearch.ts';
import { battleKeycap } from './ui/keyPrompt.ts';
import { hitOutcomeFor, shotLogRowMarkup } from './ui/hitEventFormat.ts';

const HOSTILE = [
  '"<>&\'<img src=x onerror=alert(1)>',
  '" onmouseover="alert(1)',
  "' onfocus='alert(1)' autofocus='",
  '</title><script>alert(1)</script>',
];
const TOKEN = 'zqxwvtokenzqxwv';

/** Rule: site(H) is site(T) with T replaced by escapeHtml(H); null when it holds, else what differs. */
function judge(site, hostile) {
  const plain = site(TOKEN);
  assert.ok(plain.includes(TOKEN), `the site writes its value: ${plain.slice(0, 120)}`);
  const expected = plain.split(TOKEN).join(escapeHtml(hostile));
  const actual = site(hostile);
  return actual === expected ? null : { expected: expected.slice(0, 200), actual: actual.slice(0, 200) };
}

const SITES = {
  'components attrs (an attribute value)': (value) => attrs({ 'data-x': value }),
  'icon label (formerly & " < only)': (value) => icon('close', { label: value }),
  'responsive picture alt (formerly no apostrophe)': (value) => pictureMarkup({ src: '/media/arch/x-1280.webp', width: 1280, height: 720, alt: value }, false),
  'tank share title and meta (formerly no apostrophe)': (value) => withTankShare(
    '<html><head><title>Gallery</title><meta property="og:title" content="Gallery"></head></html>',
    { id: 'm1a1', name: value, card: null }, new URL('https://cot.kevinliu.studio/gallery')),
  'manual search snippet (formerly no apostrophe)': (value) => markedText(value, ''),
  'battle keycap action': (value) => battleKeycap('W', { action: value }),
  'shot log row target name and zone (arch-27)': (value) => shotLogRowMarkup(
    { kind: 'pen', zone: value, targetName: value, flightDistM: 100 }, hitOutcomeFor({ kind: 'pen' })),
};

let judged = 0;
for (const [name, site] of Object.entries(SITES)) {
  for (const hostile of HOSTILE) {
    const failed = judge(site, hostile);
    assert.equal(failed, null, `${name}: ${JSON.stringify(failed)}`);
    judged += 1;
  }
}

// control: the same judge fails a site built on each partial copy the census found
const PARTIAL = {
  'attribute & " < (icon, garageConsumables)': (t) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'),
  'four, no apostrophe (docs, publicShell, tutorialRunner)': (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  'three (replayBar, fleetGrid, og images)': (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
};
for (const [name, partial] of Object.entries(PARTIAL)) {
  const site = (value) => `<span aria-label='${partial(value)}' title="${partial(value)}">${partial(value)}</span>`;
  assert.ok(HOSTILE.some((hostile) => judge(site, hostile)), `control: a site on the ${name} copy fails the judge`);
}

// the weapon's name reaches a template only escaped: every interpolation of its display forms sits inside escapeHtml()
const NAME_FORMS = ['shellDisplayName(', 'weaponDisplayName(', 'finalBlowLine('];
const SINKS = ['src/ui/shotInfo.ts', 'src/ui/endScreen.ts', 'src/game/killcamShotCard.ts', 'src/ui/finalBlow.ts', 'src/ui/hitEventFormat.ts'];
let interpolations = 0;
for (const file of SINKS) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  for (const match of source.matchAll(/\$\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)) {
    const hole = match[1];
    if (!NAME_FORMS.some((form) => hole.includes(form))) continue;
    interpolations += 1;
    assert.ok(hole.trimStart().startsWith('escapeHtml('), `${file}: the weapon's name is interpolated unescaped: \${${hole.slice(0, 100)}}`);
  }
}
assert.ok(interpolations >= 3, `the census finds the shot info and end screen sinks (${interpolations})`);

console.log(`htmlEscapeSites.selftest: PASS (${Object.keys(SITES).length} sites x ${HOSTILE.length} hostile values = ${judged} `
  + `renders inert; control: sites on the ${Object.keys(PARTIAL).length} partial copies fail; the weapon's name escaped at all `
  + `${interpolations} template sinks)`);
