// riding-parts-rows.selftest.mjs — a scoped run of the riding-parts manifest moves only the rows of the tanks it measures
// (arch-34, T-gen-4: the regen chain's ridingParts step).
// Pass rules, written before measuring (~/cot-lanes/arch-governance/r34/PASS-RULES.md, R1 and R3 as revised: the worker,
// a fleet-core file whose edit would re-key every step, keeps reading the same shape):
// R1 a scoped re-seat of one tank (the committed list kept, a new set appended, a set no longer read left as a hole) moves
//    that tank's row alone. Control: written whole, the same moved fleet renumbers other tanks' rows.
// R3 a scoped run over current rows writes the whole run's text; a scoped run's rows read back as the moved fleet's; a
//    whole run leaves no hole; an id that reads none, and a retired id, drop out; the worker's shape (an index list into
//    an array whose holes it skips) holds in the committed manifest.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { manifestRows, manifestText, mergeRows } from './riding-parts-rows.mjs';
import { RIDING_PARTS_BY_SPEC, RIDING_PARTS_KEYS } from '../src/vehicles/ridingPartsManifest.generated.ts';

const exportsOf = (text) => ({
  keys: JSON.parse(/RIDING_PARTS_KEYS[^=]*= (\[[\s\S]*?\]);\n/.exec(text)[1]),
  bySpec: JSON.parse(/RIDING_PARTS_BY_SPEC[^=]*= (\{.*\});\n/.exec(text)[1]),
});
const roster = ['a1', 'a2', 'b1', 'c1'];
const set = (n) => `{"cls":"mag","seed":${n}}`;
const rows = { a1: [set(1), set(2)], a2: [set(2)], b1: [set(3)], c1: [set(4)] };
const whole = manifestText(rows, roster);
const committed = exportsOf(whole);

// R1: a1 re-seated: it reads two new sets and drops set 1
const reseated = { ...rows, a1: [set(0), set(2), set(5)] };
const scoped = exportsOf(manifestText(mergeRows(manifestRows(committed.bySpec, committed.keys), { a1: reseated.a1 }, roster), roster, committed.keys));
const movedRows = (next) => roster.filter((id) => JSON.stringify(next.bySpec[id]) !== JSON.stringify(committed.bySpec[id]));
assert.deepEqual(movedRows(scoped), ['a1'], 'R1: a scoped re-seat moves a1\'s row alone');
assert.equal(scoped.keys[0], null, 'R1: the set no longer read is a hole');
assert.deepEqual(scoped.keys.slice(-2), [set(0), set(5)], 'R1: the new sets are appended');
assert.ok(movedRows(exportsOf(manifestText(reseated, roster))).length > 1, 'R1 control: written whole, the same fleet renumbers other tanks\' rows');

// R3
assert.equal(manifestText(mergeRows(rows, { b1: rows.b1 }, roster), roster, committed.keys), whole, 'R3: a scoped run over current rows writes the whole run\'s text');
assert.deepEqual(manifestRows(scoped.bySpec, scoped.keys), Object.fromEntries(roster.map((id) => [id, [...reseated[id]].sort()])),
  'R3: a scoped run\'s rows read back as the moved fleet\'s');
assert.ok(!exportsOf(manifestText(reseated, roster)).keys.includes(null), 'R3: a whole run leaves no hole');
assert.ok(!Object.hasOwn(exportsOf(manifestText(mergeRows(rows, { c1: [] }, roster), roster, committed.keys)).bySpec, 'c1'), 'R3: an id that reads none drops out');
assert.ok(!Object.hasOwn(mergeRows(rows, {}, ['a1', 'a2', 'b1']), 'c1'), 'R3: a retired id drops out');
// the committed manifest: the worker's shape, every index a set
assert.ok(Array.isArray(RIDING_PARTS_KEYS) && RIDING_PARTS_KEYS.length > 0, 'the committed manifest is the worker\'s list');
for (const [id, indexes] of Object.entries(RIDING_PARTS_BY_SPEC)) {
  assert.ok(indexes.length && indexes.every((at) => typeof RIDING_PARTS_KEYS[at] === 'string'), `${id}: every index names a set`);
}
console.log(`riding-parts-rows.selftest: PASS (R1 a scoped re-seat moves one row, control: a whole write renumbers others; R3 scoped = whole over `
  + `current rows, read-back, no hole after a whole run, drops; ${Object.keys(RIDING_PARTS_BY_SPEC).length} tanks, ${RIDING_PARTS_KEYS.length} sets committed)`);
