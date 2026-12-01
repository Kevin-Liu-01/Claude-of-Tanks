// htmlEscape.selftest.mjs — the one HTML escaper is complete and its decoder reads it back (arch-29, T-ui-1 part b).
// Pass rules, written before measuring (docs/architecture/PROGRESS.md round 29):
// 1. escapeHtml maps & < > " ' to their entities and leaves every other UTF-16 unit (all 65,536, and astral pairs)
//    unchanged; its output holds no raw < > " ' and every & in it starts one of the five entities; null and undefined
//    read as ''.
// 2. unescapeHtml(escapeHtml(s)) === s over a seeded corpus and the hostile corpus, in one pass ("&amp;lt;" reads "&lt;").
// 3. Control: each partial escaper the census found, planted as the escaper, fails rule 1 on the hostile corpus.
// First-party: Kevin B. Liu.
import assert from 'node:assert/strict';
import { escapeHtml, unescapeHtml } from './htmlEscape.ts';

const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const HOSTILE = [
  '"<>&\'<img src=x onerror=alert(1)>',
  '" onmouseover="alert(1)',
  "' onfocus='alert(1)' autofocus='",
  '</textarea><script>alert(1)</script>',
  '<svg/onload=alert(1)>',
  '&lt;script&gt;',
  '&#60;img src=x&#62;',
  'x" /><a href="javascript:alert(1)">',
];

/** Rule 1's judge: what a value escaped by `escape` may contain. */
function complete(escape, value) {
  const out = escape(value);
  if (/[<>"']/.test(out)) return `raw < > " or ' in ${JSON.stringify(out)}`;
  const bareAmp = out.replace(/&(?:amp|lt|gt|quot|#39);/g, '').includes('&');
  if (bareAmp) return `an & that starts no entity in ${JSON.stringify(out)}`;
  return null;
}

// 1. every code unit: the five become entities, every other passes through
for (let unit = 0; unit < 0x10000; unit++) {
  const character = String.fromCharCode(unit);
  const expected = ENTITY[character] ?? character;
  if (escapeHtml(character) !== expected) assert.fail(`U+${unit.toString(16)} escaped as ${JSON.stringify(escapeHtml(character))}`);
}
assert.equal(escapeHtml('tank 🛡️ 𝔸'), 'tank 🛡️ 𝔸', 'astral pairs pass through');
assert.equal(escapeHtml(null), '');
assert.equal(escapeHtml(undefined), '');
assert.equal(escapeHtml(0), '0');
assert.equal(escapeHtml('a&b'), 'a&amp;b');
for (const value of HOSTILE) assert.equal(complete(escapeHtml, value), null, value);

// 2. the decoder reads the escaper back, in one pass
let seed = 0x2b1d;
const next = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed; };
const ALPHABET = ['&', '<', '>', '"', "'", ';', '#', 'a', 'm', 'p', 'l', 't', 'q', 'u', 'o', '3', '9', ' ', 'é', '🛡️'];
let corpus = 0;
for (let n = 0; n < 4000; n++) {
  let value = '';
  const length = next() % 24;
  for (let i = 0; i < length; i++) value += ALPHABET[next() % ALPHABET.length];
  assert.equal(unescapeHtml(escapeHtml(value)), value, JSON.stringify(value));
  corpus += 1;
}
for (const value of HOSTILE) assert.equal(unescapeHtml(escapeHtml(value)), value, value);
assert.equal(unescapeHtml('&amp;lt;'), '&lt;', 'one pass: an escaped entity reads as that entity, never its character');
assert.equal(unescapeHtml('&apos;&nbsp;&copy;'), "'&nbsp;&copy;", '&apos; reads back; other entities stay');

// 3. control: the census's partial copies fail rule 1
const PARTIAL = {
  'three characters (replayBar)': (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  'four, no apostrophe (the docs chapters, tutorialRunner)': (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  'attribute & " < (icon escapeAttr, garageConsumables)': (t) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
    .replace(/</g, '&lt;'),
  'attribute & " (endScreen attr)': (t) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;'),
};
for (const [name, escape] of Object.entries(PARTIAL)) {
  assert.ok(HOSTILE.some((value) => complete(escape, value)), `control: the ${name} copy must fail rule 1`);
}

console.log(`htmlEscape.selftest: PASS (65,536 code units: the five escaped, the rest unchanged; ${HOSTILE.length} hostile values `
  + `inert; ${corpus} seeded round trips; control: the ${Object.keys(PARTIAL).length} partial copies the census found each fail)`);
