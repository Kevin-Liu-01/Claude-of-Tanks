// The per-tank pictures as regen-chain dependents (tank-photos-281; Kevin 2026-12-01: "we need new tank photos for our
// new tanks"). Until 281 the hero cards were checked against their tank-asset rows but nothing rewrote them after a
// geometry change (97 stale at 280), and the technical drawings recorded no input at all (64 production tanks had none,
// and no check could tell an old drawing from a current one). Both are now chain dependents after the icons step
// (tools/changed-only/steps.mjs DEPENDENTS), whose check forms this receipt holds to the pass rule. CPU only, no lock.
//  1. The table: heroCards and drawings follow icons with a --check and a --write, `renders` (their own holds, un-niced
//     on a wall-clock limit), no outer hold; every dependent without a hold is either CPU-only or a picture writer below.
//     The pages built from the pictures follow them: the Field Manual prerender (the fleet chapter reads hero-cards.json,
//     the combat chapter a drawing) and the landing's blocks (home-premiere reads hero-cards.json). The chain runs its
//     dependents once per phase ('fleet' after the tank steps, 'world' after the world steps), in order, so each
//     follows every dependent it names (planted: a same-phase swap, and a picture writer moved to the world phase, fail).
//  2. Hero cards (tools/hero-cards-plan.mjs planHeroCards): on real rows, a current pair is clean (control); a planted
//     stale row (its geometry key moved) and a planted missing card each are due; a roster id with no tank-asset row is
//     reported unrowed.
//  3. Drawings (tools/drawings-plan.mjs planDrawings): a keyed, audited drawing on its row is clean (control); a planted
//     stale key (geometry, metadata, technical sidecar), a drawing drawn off its row, an unkeyed drawing, a missing
//     drawing and an id without a row are each due; a drawing off the roster is extra.
//  4. Renders only inside a hold (Main 2026-12-01: the established warm-while-queued rule, capture-240): each picture
//     writer's generator holds through capture-hold runWarmHold, and its render call sits inside the hold's `shoot`
//     callback, never in `warm` or outside the hold. Planted: a genDrawings that draws in `warm`, one that draws after its
//     hold, and one with no hold each fail; the current sources are the control.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEPENDENTS } from './changed-only/steps.mjs';
import { drawingInputs, planDrawings } from './drawings-plan.mjs';
import { fleetRecords, heroPlanDue, planHeroCards, readHeroManifest, tankInputs, tankPolicyKey } from './hero-cards-plan.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The picture writers: dependent -> the generator its write spawns and the page call that renders. */
const PICTURE_WRITERS = Object.freeze({
  heroCards: { spawns: 'tools/genHeroCards.mjs', render: '__HERO_RENDER(' },
  drawings: { spawns: 'tools/genDrawings.mjs', render: '__drawTank(' },
});
/** Dependents without a hold that render nothing (they run as niced CPU children). */
const CPU_DEPENDENTS = Object.freeze(['docsPrerender', 'homePremiere', 'publicShell']);

// 1. the table
for (const name of Object.keys(PICTURE_WRITERS)) {
  const entry = DEPENDENTS.find((dependent) => dependent.name === name);
  assert.ok(entry, `${name} is a chain dependent`);
  assert.deepEqual([entry.after, entry.check, entry.write, entry.renders, entry.hold], [['icons'], ['--check'], ['--write'], true, undefined],
    `${name}: follows icons, --check then --write, renders through its own holds (no outer hold)`);
  assert.ok(entry.timeoutS >= 3600, `${name}: a wall-clock limit that lets a queued write finish`);
  assert.ok(existsSync(join(ROOT, entry.tool)), `${name}: ${entry.tool} exists`);
}
for (const entry of DEPENDENTS.filter((dependent) => !dependent.hold)) {
  assert.ok(CPU_DEPENDENTS.includes(entry.name) || PICTURE_WRITERS[entry.name],
    `${entry.name}: a dependent without a hold is either CPU-only or a picture writer this receipt holds to the lock rule`);
  assert.equal(!!entry.renders, !!PICTURE_WRITERS[entry.name], `${entry.name}: renders exactly when it is a picture writer`);
}

/** Dependents named in `after` that run at or after the one naming them: a later phase ('fleet' after the tank steps,
 *  'world' after the world steps), or the same phase at or below it in the table (the chain's single pass misses them). */
export function outOfOrder(table) {
  const rank = (entry, i) => (entry.phase === 'world' ? table.length : 0) + i;
  const at = new Map(table.map((entry, i) => [entry.name, rank(entry, i)]));
  return table.flatMap((entry, i) => entry.after.filter((name) => at.has(name) && at.get(name) >= rank(entry, i)).map((name) => `${entry.name} before ${name}`));
}
assert.deepEqual(outOfOrder(DEPENDENTS), [], 'control: every dependent follows the dependents it names');
const swapped = [...DEPENDENTS];
const pi = swapped.findIndex((entry) => entry.name === 'homePremiere'), hi = swapped.findIndex((entry) => entry.name === 'heroCards');
[swapped[pi], swapped[hi]] = [swapped[hi], swapped[pi]];
assert.ok(outOfOrder(swapped).includes('homePremiere before heroCards'), 'planted: the landing listed before the hero cards it reads fails');
const worldPictures = DEPENDENTS.map((entry) => (entry.name === 'heroCards' ? { ...entry, phase: 'world' } : entry));
assert.ok(outOfOrder(worldPictures).includes('homePremiere before heroCards'), 'planted: a fleet-phase page after a world-phase picture writer fails');
const afterOf = (name) => DEPENDENTS.find((entry) => entry.name === name)?.after ?? [];
for (const [reader, source, needs] of [['docsPrerender', 'src/docs/chapters/fleet.ts', 'heroCards'], ['docsPrerender', 'src/docs/chapters/combat.ts', 'drawings'],
  ['homePremiere', 'tools/home-premiere.mjs', 'heroCards']]) {
  const text = readFileSync(join(ROOT, source), 'utf8');
  assert.ok(text.includes(needs === 'heroCards' ? 'hero-cards.json' : '_drawing.json'), `${source} still reads the ${needs} output`);
  assert.ok(afterOf(reader).includes(needs), `${reader} follows ${needs}: ${source} reads its output`);
}
assert.ok(afterOf('publicShell').includes('homePremiere') && afterOf('publicShell').includes('docsPrerender'), 'the shell follows both page writers');

// 2. hero cards, on real rows: two ids whose cards are current today (the control), then planted cases
const fleet = fleetRecords(), manifest = readHeroManifest(), key = tankPolicyKey();
const current = [...fleet.values()].filter((record) => {
  const row = manifest.tanks[record.id];
  return row && record.kind !== 'aircraft' && JSON.stringify(row.in) === JSON.stringify(tankInputs(record)) && row.flag === record.flag;
}).slice(0, 2);
assert.equal(current.length, 2, 'two current hero cards to build the fixture from');
const [a, b] = current;
const heroFixture = (rows) => ({ ...manifest, tankPolicyKey: key, tanks: rows });
const fleetOf = (...records) => new Map(records.map((record) => [record.id, record]));
const heroPlan = (rows, records, roster) => planHeroCards({ manifest: heroFixture(rows), fleet: fleetOf(...records), roster, tankKey: key });
const control = heroPlan({ [a.id]: manifest.tanks[a.id], [b.id]: manifest.tanks[b.id] }, [a, b], [a.id, b.id]);
assert.deepEqual([control.stale, control.extra, control.unrowed, heroPlanDue(control)], [[], [], [], false], 'control: current cards are not due');
const moved = { ...manifest.tanks[a.id], in: ['00000000', manifest.tanks[a.id].in[1]] };
const staleRow = heroPlan({ [a.id]: moved, [b.id]: manifest.tanks[b.id] }, [a, b], [a.id, b.id]);
assert.deepEqual(staleRow.stale.map((row) => row.id), [a.id], 'planted: a row whose geometry key moved is stale');
assert.match(staleRow.stale[0].why.join(), /^geometry 00000000 -> /, 'planted: the reason names the geometry key');
const missingCard = heroPlan({ [a.id]: manifest.tanks[a.id] }, [a, b], [a.id, b.id]);
assert.deepEqual(missingCard.stale.map((row) => [row.id, row.why]), [[b.id, ['no card']]], 'planted: a production tank with no card is due');
const unrowed = heroPlan({ [a.id]: manifest.tanks[a.id] }, [a], [a.id, b.id]);
assert.deepEqual([unrowed.unrowed, heroPlanDue(unrowed)], [[b.id], true], 'planted: a production tank with no tank-asset row is reported');

// 3. drawings, synthetic rows and drawings
const row = (id) => ({ id, geometryHash: `g-${id}`, metadataHash: `m-${id}`, assets: { technicalLabels: { sha256: `${id}`.padEnd(64, '0') } } });
const drawing = (id, over = {}) => ({ schema: 2, id, in: drawingInputs(row(id)), audit: [`g-${id}`], views: {}, ...over });
const drawingPlan = (drawings, rows, roster, drawn = Object.keys(drawings)) => planDrawings({
  roster, read: (id) => drawings[id] ?? null, rowOf: (id) => rows[id] ?? null, drawn });
const rows2 = { x: row('x'), y: row('y') };
const dControl = drawingPlan({ x: drawing('x'), y: drawing('y') }, rows2, ['x', 'y']);
assert.deepEqual([dControl.due, dControl.extra], [[], []], 'control: keyed drawings drawn on their rows are not due');
const dueOf = (drawings, rows = rows2, roster = ['x', 'y'], drawn) => drawingPlan(drawings, rows, roster, drawn).due.map((entry) => `${entry.id}: ${entry.why.join(', ')}`);
for (const [field, index] of [['geometry', 0], ['metadata', 1], ['technical', 2]]) {
  const key = drawingInputs(row('x')).map((value, i) => (i === index ? 'old' : value));
  const due = dueOf({ x: drawing('x', { in: key, audit: [key[0]] }), y: drawing('y') });
  assert.equal(due.length, 1, `planted: a moved ${field} key is due`);
  assert.ok(due[0].startsWith(`x: ${field} old -> `), `planted: the reason names the ${field} key (${due[0]})`);
}
assert.deepEqual(dueOf({ x: drawing('x', { audit: ['other'] }), y: drawing('y') }), ['x: drawn off its row (page measured other, row said g-x)'],
  'planted: a drawing whose page measured another geometry than its row said is due');
assert.deepEqual(dueOf({ x: drawing('x', { in: undefined, audit: undefined }), y: drawing('y') }), ['x: unkeyed (drawn before 281)'], 'planted: an unkeyed drawing is due');
assert.deepEqual(dueOf({ x: drawing('x') }), ['y: no drawing'], 'planted: a production tank with no drawing is due');
assert.deepEqual(dueOf({ x: drawing('x'), y: drawing('y') }, { x: row('x') }), ['y: no tank-asset row (run the icons step)'], 'planted: a production tank with no row is due');
assert.deepEqual(drawingPlan({ x: drawing('x'), y: drawing('y'), z: drawing('z') }, rows2, ['x', 'y']).extra, ['z'], 'planted: a drawing off the roster is extra');

// 4. renders only inside a hold
/** A source's code with comments, strings, template literals and regex literals blanked to spaces (offsets kept). */
function blank(text) {
  let out = '', i = 0, prev = '';
  const n = text.length;
  while (i < n) {
    const c = text[i], d = text[i + 1];
    if (c === '/' && d === '/') { while (i < n && text[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && d === '*') { const end = text.indexOf('*/', i + 2) + 2 || n; out += text.slice(i, end).replace(/[^\n]/g, ' '); i = end; continue; }
    const regex = c === '/' && /[(,=:[!&|?{};]/.test(prev);
    if (c === '"' || c === "'" || c === '`' || regex) {
      const close = regex ? '/' : c;
      out += c; i++;
      while (i < n && text[i] !== close) { if (text[i] === '\\') { out += ' '; i++; } out += text[i] === '\n' ? '\n' : ' '; i++; }
      out += close; i++; prev = close; continue;
    }
    out += c; if (!/\s/.test(c)) prev = c; i++;
  }
  return out;
}
/** The span of the call that opens at `open` (index of its '('): [open, close]. */
function callSpan(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if ('([{'.includes(code[i])) depth++;
    else if (')]}'.includes(code[i]) && --depth === 0) return [open, i];
  }
  return [open, code.length];
}
/** Where `source` renders outside a capture hold's shoot: [] when every render call sits inside runWarmHold's shoot. */
export function rendersOutsideHold(source, render) {
  const code = blank(source), problems = [];
  const hold = code.indexOf('runWarmHold(');
  if (hold < 0) return ['holds no capture hold (runWarmHold)'];
  const [start, end] = callSpan(code, hold + 'runWarmHold'.length);
  const shoot = code.indexOf('shoot:', start);
  if (shoot < 0 || shoot > end) return ['its hold has no shoot'];
  const warm = code.indexOf('warm:', start);
  const shootEnd = callSpan(code, code.indexOf('(', shoot))[1];
  const shootBody = code.indexOf('{', code.indexOf('=>', shoot));
  const [, bodyEnd] = callSpan(code, shootBody);
  for (let at = code.indexOf(render); at >= 0; at = code.indexOf(render, at + 1)) {
    if (!(at > shoot && at < Math.max(bodyEnd, shootEnd) && at < end)) {
      problems.push(`renders at offset ${at} outside the hold's shoot${warm >= 0 && at > warm && at < shoot ? ' (in warm)' : ''}`);
    }
  }
  return problems;
}
for (const [name, { spawns, render }] of Object.entries(PICTURE_WRITERS)) {
  const tool = DEPENDENTS.find((entry) => entry.name === name).tool;
  assert.ok(readFileSync(join(ROOT, tool), 'utf8').includes(`'${spawns}'`), `${name}: ${tool} writes through ${spawns}`);
  const text = readFileSync(join(ROOT, spawns), 'utf8');
  assert.ok(text.includes(render), `${spawns} renders through ${render}`);
  assert.deepEqual(rendersOutsideHold(text, render), [], `control: ${spawns} renders only inside its hold's shoot`);
}
const drawings = readFileSync(join(ROOT, 'tools/genDrawings.mjs'), 'utf8');
const inWarm = drawings.replace('await rewarmPage(page);', "await rewarmPage(page);\n          await page.evaluate((id) => window.__drawTank(id), 'x');");
assert.notEqual(inWarm, drawings, 'the planted warm render was inserted');
assert.ok(rendersOutsideHold(inWarm, '__drawTank(').some((problem) => /in warm/.test(problem)), 'planted: a genDrawings that draws in warm fails');
const afterHold = drawings.replace('if (stopped) throw Object.assign', "await page.evaluate(() => window.__drawTank('x'));\n    if (stopped) throw Object.assign");
assert.notEqual(afterHold, drawings, 'the planted after-hold render was inserted');
assert.equal(rendersOutsideHold(afterHold, '__drawTank(').length, 1, 'planted: a genDrawings that draws after its hold fails');
const noHold = drawings.replaceAll('runWarmHold', 'runPlain');
assert.deepEqual(rendersOutsideHold(noHold, '__drawTank('), ['holds no capture hold (runWarmHold)'], 'planted: a genDrawings with no hold fails');

console.log(`picture-dependents.selftest: PASS (heroCards and drawings follow icons, render through their own holds; the pages follow them in order (planted: out of order); `
  + `hero: control, stale row, missing card, unrowed; drawings: control, 3 moved keys, off-row, unkeyed, missing, unrowed, extra; `
  + `renders only inside a hold: 2 controls, warm, after-hold and no-hold planted)`);
