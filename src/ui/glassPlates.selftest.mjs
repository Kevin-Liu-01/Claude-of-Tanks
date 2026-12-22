// glassPlates.selftest.mjs — the glass plates' one mechanism (translucent-plates-283; owner 2026-12-08: "for all the ui
// background stuff like these instead of gray backgrounds, make them like semitransparent in the backround instead of gray.
// and do it for all applicable ui areas"). Copyright © 2026 Kevin B. Liu.
// - R1: every census surface (glassPlates.ts GLASS_PLATES) fills from the plate tokens: no rule styling the surface (or its
//   ::before/::after) writes a colour literal, a primitive, or another surface's token into its fill, and at least one of
//   its rules reads a plate token. The control: the same check fails a surface given a hard-coded grey;
// - the one rule: the scope sets the plate tokens to the glass tokens, never under high contrast or on a touch layout, and
//   draws no backdrop-filter over the live canvas (translucent-plates-286 R3: the blur cost frame time); under reduced
//   transparency the glass tokens are the opaque plates.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { GLASS_PLATES, glassPlateCss } from './glassPlates.ts';
import { TOKENS } from './tokens/tokens.ts';

const ROOT = new URL('../../', import.meta.url).pathname;
const read = (file) => readFileSync(join(ROOT, file), 'utf8');
/** Every stylesheet and CSS-in-TS module under src (a surface's fill may be restyled anywhere), the token package aside. */
const SOURCES = readdirSync(join(ROOT, 'src'), { recursive: true })
  .filter((f) => /\.(css|ts)$/.test(f) && !f.startsWith('ui/tokens/') && !f.endsWith('.d.ts')).map((f) => `src/${f}`).sort();

/** The plate tokens a census fill may read (and the custom properties the hexagon plates carry them in). */
const PLATE_VARS = new Set(['hud-plate', 'hud-plate-strong', 'surface-plate', 'plate-fill', 'hud-glass', 'hud-glass-strong']);
const FILL_PROPS = new Set(['--notice-fill', '--kc-fill', '--medal-fill']);
const FILL_DECL = /^(background|background-color|background-image)$/;
const COLOUR_LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\((?!from )|\b(?:black|white|gray|grey|silver|dimgray|dimgrey|darkgray|darkgrey|slategray|slategrey)\b/i;
/** A var() a fill may not read: another surface, the scene, a primitive ramp. */
/** A selector under another page's root styles that page's copy of a shared part, not the census surface (the gallery's
 *  notices are the kit's notice on a full page, no scene behind it). */
const ELSEWHERE = /\.(?:gallery|docs|studio|st|media|home|public|pad)(?:-[\w-]*)?\b/;
const FOREIGN_VAR = /var\(--(surface-(?!plate)[\w-]+|scrim|graphite-\d+|paper-\d+|tungsten-\d+)\b/;

/** Split on commas outside parentheses. */
function topLevel(text) {
  const parts = []; let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++; else if (text[i] === ')') depth--;
    else if (text[i] === ',' && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts.map((s) => s.trim()).filter(Boolean);
}

/** The classes a selector's subject compound names (its last compound; :is() lists flattened), pseudo-elements noted. */
function subject(selector) {
  const compounds = selector.trim().split(/\s+|>(?![^(]*\))/).filter(Boolean);
  // (a bare element subject, `.cot-vehicle-controls>button`, is named by its parent's class)
  const last = compounds.length > 1 && !/[.:]/.test(compounds.at(-1).replace(/::?(before|after)$/, '')) ? compounds.at(-2) + compounds.at(-1).replace(/^[a-z]+/, '')
    : compounds.at(-1) ?? '';
  const isList = /:is\(([^)]*)\)/.exec(last)?.[1] ?? '';
  const bare = last.replace(/:is\([^)]*\)/g, '').replace(/:not\([^)]*\)/g, '').replace(/:has\([^)]*\)/g, '');
  const classes = new Set([...`${bare} ${isList}`.matchAll(/\.([\w-]+)/g)].map((m) => m[1]));
  return { classes, pseudo: /::(before|after)/.exec(last)?.[1] ?? null };
}

/** The flat rules of a stylesheet or a CSS-in-TS module: each `{...}` holding no brace, with the text since the brace or
 *  semicolon before it as its selector (a linear scan: template interpolations, comments and code around the CSS fall
 *  out as selectors nothing matches). */
function rules(source) {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\$\{[^{}`]*\}/g, '0');
  const out = [];
  const braces = [...css.matchAll(/[{}]/g)].map((m) => m.index);
  for (let i = 0; i + 1 < braces.length; i++) {
    const open = braces[i], close = braces[i + 1];
    if (css[open] !== '{' || css[close] !== '}') continue;
    const prev = i > 0 ? braces[i - 1] : -1;
    const head = css.slice(Math.max(prev, css.lastIndexOf(';', open)) + 1, open);
    const next = close - open - 1;
    const selectorText = head.replace(/^[\s\S]*`/, '').trim();
    const decls = css.slice(open + 1, open + 1 + next).split(';').map((d) => d.split(':')).filter((d) => d.length > 1)
      .map(([p, ...v]) => [p.trim(), v.join(':').trim()]);
    if (selectorText) out.push({ selectors: topLevel(selectorText), decls });
  }
  return out;
}

/**
 * R1 for one surface: the problems in `source`'s rules that style it, and whether any of them reads a plate token.
 * @returns {{ problems: string[], readsPlate: boolean, ruleCount: number }}
 */
export function fillProblems(plate, source) {
  const want = subject(topLevel(plate.scope).pop()).classes;
  const problems = []; let readsPlate = false, ruleCount = 0;
  if (![...want].some((c) => source.includes(`.${c}`))) return { problems, readsPlate, ruleCount };
  for (const rule of rules(source)) {
    const hits = rule.selectors.filter((s) => !ELSEWHERE.test(s) && [...subject(s).classes].some((c) => want.has(c)));
    if (!hits.length) continue;
    for (const [prop, value] of rule.decls) {
      if (!FILL_DECL.test(prop) && !FILL_PROPS.has(prop)) continue;
      ruleCount++;
      if ([...value.matchAll(/var\(--([\w-]+)/g)].some((m) => PLATE_VARS.has(m[1]) || FILL_PROPS.has(`--${m[1]}`))) readsPlate = true;
      const stripped = value.replace(/var\(--[\w-]+(?:,[^()]*)?\)/g, 'V');
      if (COLOUR_LITERAL.test(stripped)) problems.push(`${hits[0]} { ${prop}: ${value} } writes a colour literal`);
      if (FOREIGN_VAR.test(value)) problems.push(`${hits[0]} { ${prop}: ${value} } reads another surface's token`);
    }
  }
  return { problems, readsPlate, ruleCount };
}

// ---- R1: every census surface fills from the plate tokens
assert.ok(GLASS_PLATES.length >= 8, 'the census');
assert.equal(new Set(GLASS_PLATES.map((p) => p.id)).size, GLASS_PLATES.length, 'census ids are unique');
/** The reasoned exceptions: a census surface drawn solid on purpose where no scene shows behind it. */
const REASONED = [
  { problem: "src/ui/tablet.css: body[data-cot-panels='overlay'][data-cot-orientation='portrait']:not([data-cot-width='phone']) .cot-set-panel",
    why: 'Settings upright over the Garage on a tablet is a solid sheet (tablet.css: the wordmark, the nations and Deploy read through its title); the plate token stays its top layer' },
  { problem: "src/ui/garage.css: body[data-cot-panels='overlay'] .cot-garage",
    why: 'the overlay Garage (small windows) slides the readout over the bay as a solid sheet; the glass readout is the persistent column (the census scope names data-cot-panels=persistent)' },
];
const sources = SOURCES.map((file) => [file, read(file)]);
const readers = new Map();
for (const plate of GLASS_PLATES) {
  const results = sources.map(([file, text]) => [file, fillProblems(plate, text)]);
  readers.set(plate.id, results.filter(([, r]) => r.readsPlate).map(([file]) => file));
  if (process.env.GLASS_CENSUS_DEBUG) console.log(plate.id, readers.get(plate.id).join(' '));
  assert.ok(readers.get(plate.id).includes(plate.owner), `${plate.id}: ${plate.owner} fills ${plate.scope} from a plate token (${[...PLATE_VARS].join(', ')}); readers: ${readers.get(plate.id).join(', ')}`);
  const problems = results.flatMap(([file, r]) => r.problems.map((p) => `${file}: ${p}`))
    .filter((p) => !REASONED.some((r) => p.startsWith(r.problem)));
  assert.deepEqual(problems, [], `${plate.id}: every sheet fills it from the plate tokens only`);
}

// ---- R1 control: a surface with a hard-coded grey fails, and so does a real owner given one
{
  const score = GLASS_PLATES.find((p) => p.id === 'score');
  assert.match(fillProblems(score, '.cot-hud .cot-top{background:#1c1f24}').problems.join(), /colour literal/, 'a grey hex fails');
  assert.match(fillProblems(score, '.cot-top{background:rgba(13,16,20,.92)}').problems.join(), /colour literal/, 'a grey rgba fails');
  assert.match(fillProblems(score, '.cot-top{background:var(--surface-raised)}').problems.join(), /another surface/, 'a raised-surface fill fails');
  const hud = read(score.owner);
  const greyed = hud.replace('background:var(--hud-plate);border-radius:0;', 'background:oklch(25% 0.01 255);border-radius:0;');
  assert.notEqual(greyed, hud, 'the control edits the score plate\'s own fill');
  assert.ok(fillProblems(score, greyed).problems.length > 0, 'the score plate given its own grey fails');
  const notices = GLASS_PLATES.find((p) => p.id === 'notices');
  assert.ok(fillProblems(notices, '.cot-battle-notices .cot-c-notice{--notice-fill:#202428}').problems.length > 0, 'a notice fill literal fails');
}

// ---- the one rule
const css = glassPlateCss();
for (const plate of GLASS_PLATES) {
  const on = ':root:not([data-contrast=high])>body:not(.cot-touch-layout)';
  assert.ok(css.includes(plate.scope.startsWith('[') ? `${on}${plate.scope}` : `${on} ${plate.scope}`), `${plate.id}: its scope is in the rule`);
  assert.ok(!/^\s*(body|html|:root)\b/.test(plate.scope),
    `${plate.id}: a scope never names body again (the rule's own body qualifier would make it a descendant of itself)`);
}
assert.match(css, /\{--hud-plate:var\(--hud-glass\);--hud-plate-strong:var\(--hud-glass-strong\);--surface-plate:var\(--hud-glass\);--plate-fill:var\(--hud-glass\);/);
// (Kevin 2026-12-08: "brighten the small gray and red labels on glass") the scope lifts the inks the glass dims: the greys
// from the glass sheet, the enemy's and danger's reds from the live colours at :root (so a colour-vision preset lifts too)
assert.match(css, /;--ink-2:var\(--hud-glass-ink-2\);--ink-3:var\(--hud-glass-ink-3\);--text-enemy:var\(--hud-glass-enemy\);--hud-enemy:var\(--hud-glass-enemy\);--danger:var\(--hud-glass-danger\);--text-danger:var\(--hud-glass-danger\)\}/);
const LIFTS = /^:root\{--hud-glass-enemy:oklch\(from var\(--team-enemy\) var\(--hud-glass-text-l\) min\(c,var\(--hud-glass-text-c\)\) h\);--hud-glass-danger:oklch\(from var\(--danger\) var\(--hud-glass-text-l\) min\(c,var\(--hud-glass-text-c\)\) h\)\}/;
assert.match(css, LIFTS, 'the reds are lifted at :root, where the presets set them (a lift inside the scope would read its own --danger)');
assert.match(css, /@media \(prefers-reduced-transparency:reduce\)\{:root\{[^}]*--hud-glass-ink-2:var\(--ink-2\);--hud-glass-ink-3:var\(--ink-3\);--hud-glass-enemy:var\(--team-enemy\);--hud-glass-danger:var\(--danger\)\}\}/,
  'reduced transparency gives the plates back their own inks');
// (Kevin 2026-12-08: "fix the dark part of the notification under the scoreboard") a surface's own dark layer follows the
// glass: the hint's picture (noticeDiagrams.ts) marks its ground and its key tile, which the scope fills (CSS over the
// SVG's own fill attributes, which stay for everywhere else)
for (const id of ['notices', 'hud-notices']) {
  const plate = GLASS_PLATES.find((p) => p.id === id);
  assert.deepEqual(plate.rules, { '.cot-art-ground': 'fill:transparent', '.cot-art-tile': 'fill:var(--hud-glass)' }, `${id}: its picture's ground clears and its tile is the glass`);
  for (const [sel, decls] of Object.entries(plate.rules)) assert.ok(css.includes(`${plate.scope} ${sel}{${decls}}`), `${id}: the rule fills ${sel} in its scope`);
}
const diagrams = read('src/ui/noticeDiagrams.ts');
const artFills = (text) => [...text.matchAll(/<rect\b[^>]*>/g)].map((m) => m[0]).filter((r) => !/fill="none"|fill="\$\{/.test(r) && /\brx="3"/.test(r) && !/x="9"/.test(r));
const opaqueArt = (text) => artFills(text).filter((r) => !/class="cot-art-(ground|tile)"/.test(r));
assert.ok(artFills(diagrams).length >= 2, 'the picture\'s ground and tile are found');
assert.deepEqual(opaqueArt(diagrams), [], 'the picture\'s ground and tile carry cot-art-ground and cot-art-tile');
assert.equal(opaqueArt(diagrams.replace(' class="cot-art-ground"', '')).length, 1, 'control: an unmarked ground fails');
const medal = GLASS_PLATES.find((p) => p.id === 'medal');
assert.match(medal.vars ?? '', /--medal-edge:var\(--line-2\)/, 'the medal\'s edge, the element\'s own fill, is the translucent line under the glass');
const ownColour = (text) => /#[0-9a-f]{3,8}|rgba?\(|oklch\(/i.test(text.replace(LIFTS, ''));
assert.ok(!ownColour(css), 'the rule writes no colour of its own (the lifts take hue and chroma from the live tokens)');
assert.ok(ownColour(css.replace('--ink-3:var(--hud-glass-ink-3)', '--ink-3:oklch(.89 0 0)')), 'control: a literal ink fails');
assert.match(read('src/main.ts'), /\ninstallGlassPlates\(\);\n/, 'main.ts installs the sheet at boot');

// ---- the tokens: glass thinner than the plates, the reduced-transparency preset restores them
const GLASS_SHEET = read('src/ui/tokens/surface-glass.css');
const glassToken = (name) => new RegExp(`--${name}:([^;]+);`).exec(GLASS_SHEET)?.[1];
const alpha = (v) => Number(/\/\s*([\d.]+)\)|,\s*([\d.]+)\)$/.exec(v)?.slice(1).find(Boolean) ?? 1);
assert.ok(alpha(glassToken('hud-glass')) < alpha(TOKENS['hud-plate']) && alpha(glassToken('hud-glass-strong')) < alpha(TOKENS['hud-plate-strong']),
  'the glass is thinner than the plates it stands in for');
assert.equal(glassToken('hud-glass-filter'), undefined, 'no backdrop token: the thinner plates are plain alpha (286 R3)');
assert.match(read('src/main.ts'), /\nimport '\.\/ui\/tokens\/surface-glass\.css';\n/, 'main.ts loads the glass tokens\' sheet (not glassPlates.ts: node receipts import the module)');
assert.ok(css.endsWith('@media (prefers-reduced-transparency:reduce){:root{--hud-glass:var(--hud-plate);'
  + '--hud-glass-strong:var(--hud-plate-strong);--hud-glass-ink-2:var(--ink-2);--hud-glass-ink-3:var(--ink-3);'
  + '--hud-glass-enemy:var(--team-enemy);--hud-glass-danger:var(--danger)}}'), 'reduced transparency: the plates and the plates\' inks');
// (translucent-plates-286 R3, frame time) no backdrop-filter over the live canvas: at 4K device pixels on Suzhou Creek at
// night the blurred glass held the frame at ~14.5 ms against ~11.0 ms without it, in every alternating block
const backdrops = (text) => (text.match(/backdrop-filter\s*:/g) ?? []).length;
assert.equal(backdrops(css), 0, 'the rule draws no backdrop-filter');
assert.equal(backdrops(css.replace('}@media', '}.cot-hud .cot-top{backdrop-filter:blur(6px)}@media')), 1, 'control: a blur in the rule is counted');

console.log(`glassPlates selftest: ${GLASS_PLATES.length} census surfaces fill from the plate tokens; the grey control fails`);
