// layoutVars.selftest.mjs — a layout variable written on a rule over its readers reaches every rule that reads it
// (waste-292: on the body each write restyled the whole page, 6 to 10 ms of a battle frame). Every style sheet of the
// source is read: a rule using var(--hud-<name>) must be for one of the parts VAR_READERS names for it (or for something
// inside one), and only the body may set the variable too (a default under the readers' rule). Every variable the layout
// writes is in the table, so none restyles the page. Copyright © 2026 Kevin B. Liu.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { VAR_READERS, layoutVarStyle } from './layoutVars.ts';

const src = new URL('../', import.meta.url);
const uses = new Map(Object.keys(VAR_READERS).map((name) => [name, 0]));
const problems = [];
/** Parts drawn inside a reader, which inherit what its rule sets. */
const INSIDE = { '.cot-room-chat-log': '.cot-room-chat' };
/** The selectors of the rule holding `at` (comments blanked), split at the top level's commas. */
function selectorsAt(css, at) {
  let open = css.lastIndexOf('{', at);
  for (let close = css.lastIndexOf('}', at); close > open; close = css.lastIndexOf('}', open)) open = css.lastIndexOf('{', open - 1);
  const start = Math.max(css.lastIndexOf('}', open - 1), css.lastIndexOf('{', open - 1), css.lastIndexOf(';', open - 1), css.lastIndexOf('`', open - 1));
  const out = ['']; let depth = 0;
  for (const c of css.slice(start + 1, open)) { if (c === '(') depth++; else if (c === ')') depth--; if (c === ',' && !depth) out.push(''); else out[out.length - 1] += c; }
  return out.map((selector) => selector.replace(/\s+/g, ' ').trim());
}
const classes = (selector) => (selector.match(/\.[\w-]+/g) ?? []).map((name) => INSIDE[name] ?? name);
for (const file of readdirSync(src, { recursive: true })) {
  if (!/\.(css|ts)$/.test(file) || /battleHudLayout\.ts$|layoutVars\.ts$/.test(file)) continue;
  // comments and `${…}` values are blanked in place: a brace left in the text is a rule's
  const blank = (text) => ' '.repeat(text.length);
  const css = readFileSync(new URL(file, src), 'utf8').replace(/\/\*[\s\S]*?\*\//g, blank).replace(/\$\{[^{}]*\}/g, blank);
  if (!css.includes('--hud-')) continue;
  for (const match of css.matchAll(/(var\(\s*)?--hud-([a-z-]+)(\s*:)?/g)) {
    const [, read, name, set] = match;
    if (!uses.has(name)) continue;
    if (set && !read && !selectorsAt(css, match.index).every((selector) => /^body\S*$/.test(selector))) problems.push(`${file}: --hud-${name} is set here too`);
    if (!read) continue;
    uses.set(name, uses.get(name) + 1);
    const readers = VAR_READERS[name].split(',');
    for (const selector of selectorsAt(css, match.index)) {
      if (!readers.some((reader) => classes(selector).includes(reader))) problems.push(`${file}: var(--hud-${name}) in "${selector.slice(-90)}", not one of ${readers.join(' ')}`);
    }
  }
}
assert.deepEqual(problems, [], 'every rule reading a variable is for one of its readers, and nothing else sets it');
assert.deepEqual([...uses].filter(([, count]) => !count).map(([name]) => name), [], 'every variable of the table is read');

// every variable the layout writes has its readers' rule: a write on the body restyles the whole page (thirty of them in
// a battle's first pass, seven full restyles, 55 to 63 ms)
const layout = readFileSync(new URL('./battleHudLayout.ts', import.meta.url), 'utf8');
const table = layout.slice(layout.indexOf('const properties = {'), layout.indexOf('for (const [name, value] of Object.entries(properties))'));
const written = new Set([...layout.matchAll(/setLayoutVar\('--hud-([a-z-]+)'/g), ...table.matchAll(/^\s+(?:.*?, )??'([a-z-]+)': /gm), ...table.matchAll(/, '([a-z-]+)': /g)].map((match) => match[1]));
for (const [, call, name] of layout.matchAll(/\b(at|seatVar)\('([a-z]+)'/g)) for (const axis of 'xy') written.add(`${call === 'at' ? '' : 'strike-'}${name}-${axis}`);
assert.ok(written.size > 80, `the layout's writes are found (${written.size})`);
assert.deepEqual([...written].filter((name) => !(name in VAR_READERS)), [], 'every variable the layout writes is on its readers\' rule');
assert.deepEqual(Object.keys(VAR_READERS).filter((name) => !written.has(name)), [], 'and the table names no other');
assert.ok(!layout.includes('document.body.style'), 'the layout writes nothing in the body\'s style');

// where a variable is written: its readers' rule, the body for the rest and where the page has no style sheets
const rules = new Map(), made = [];
const body = { style: { body: true } };
const doc = { body, head: { appendChild: (style) => made.push(style) }, getElementById: (id) => made.find((style) => style.id === id) ?? null,
  createElement: () => ({ tagName: 'STYLE', set textContent(css) {
    this.sheet = { cssRules: [{}, { cssRules: [...css.slice(css.indexOf('{', css.indexOf('@layer surfaces{')) + 1).matchAll(/([^{}]+)\{\}/g)].map(([, selector]) => { const style = { selector }; rules.set(selector, style); return { style }; }) }] };
  } }) };
for (const [name, selector] of Object.entries(VAR_READERS)) assert.equal(layoutVarStyle(`--hud-${name}`, doc).selector, selector, name);
assert.equal(made.length, 1, 'one style element');
assert.equal(rules.size, new Set(Object.values(VAR_READERS)).size, 'one rule for each set of readers');
assert.ok(layoutVarStyle('--hud-side-width', doc) === body.style, 'a variable outside the table is the body\'s');
assert.ok(layoutVarStyle('--hud-notice-top', { body }) === body.style, 'and all are where the page has no style sheets');
console.log(`layoutVars.selftest: ${uses.size} layout variables on ${rules.size} rules over their readers, ${[...uses.values()].reduce((a, b) => a + b)} reads in the style sheets PASS`);
