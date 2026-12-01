// (arch-23, T-gen-1) The roofPockets regen step keys each id's fleet-ledger row (steps.mjs rowReads, as gunLines does):
// docs/geometry-gate/roof-pockets.json binds each tank's hull, turret and gun digests from
// docs/references/fleet-geometry-ledger.json, and the census measures the gun (the turret soup is every mesh under
// rig_turret), so a geometry edit that moves an id's ledger row must re-run the census on that id alone. Before, no step
// refreshed the ledger and every gun edit left roof-pocket-census.selftest red for the lane to re-bind by hand. On the
// real rows, without building a tank: one id's ledger row moving moves the roofPockets key of that id and of the ids built
// on it (their chain, as for every step), no other; a
// row of a table the census does not read moves nothing; the control, the same step without rowReads, misses the edit.
// The step decomposes (its dynamic reads declared and pinned) and reaches no table whole. First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { computeState, readRows } from './fingerprint.mjs';
import { STEPS, TABLES, WORLD_STEPS } from './steps.mjs';

const root = resolve(import.meta.dirname, '../..');
const rows = readRows(root, process.env);
const step = STEPS.find((entry) => entry.name === 'roofPockets');
assert.ok(step, 'the roofPockets step is in the chain');
assert.deepEqual([step.rowReads, step.outputs, step.after, step.tool], [['geometryLedger'], ['roofPockets'], true, 'tools/roof-pocket-census.mjs'],
  'it reads each id\'s fleet-ledger row, writes the roof-pocket ledger and runs after the geometry ledger');
assert.ok(STEPS.findIndex((entry) => entry.name === 'ledger') < STEPS.indexOf(step), 'it follows the ledger step in chain order');
assert.ok(!step.flags.some((flag) => flag.startsWith('--allow-growth')), 'the chain never re-baselines a grown row: --allow-growth is the lane\'s, by hand');
// the run writes the table the step's key records (a run that only measured would record new keys over a stale ledger)
const ledgerFlag = `--ledger=${TABLES.roofPockets.files[0]}`;
assert.ok(step.flags.includes('--update') && step.flags.includes(ledgerFlag), `the step updates ${TABLES.roofPockets.files[0]}`);
assert.ok(step.checkFlags.includes('--check') && step.checkFlags.includes(ledgerFlag) && !step.checkFlags.includes('--update'),
  'its check form checks the same ledger and writes nothing');

const stateOf = (data, steps = STEPS) => computeState({ root, rows: data, steps, worldSteps: WORLD_STEPS });
const base = stateOf(rows);
const entry = base.steps.roofPockets;
assert.deepEqual([entry.decomposed, entry.reasons], [true, []], 'the step decomposes: its dynamic reads are declared and pinned');
assert.deepEqual(entry.foreignTables, [], 'it reaches no table whole (the fleet ledger is covered, keyed per id)');
assert.ok(entry.rowTables.includes('geometryLedger'), 'it keys each id\'s fleet-ledger row');

const ids = base.ids;
const keysOf = (state, name = 'roofPockets') => Object.fromEntries(ids.map((id) => [id, state.inKey(name, id)]));
const moved = (before, after) => ids.filter((id) => before[id] !== after[id]);
const withRow = (table, id, value) => ({ ...rows, rows: { ...rows.rows, [table]: { ...rows.rows[table], [id]: value } } });
const target = ids.find((id) => rows.rows.geometryLedger?.[id]);
assert.ok(target, 'a tank with a fleet-ledger row');

// (1) a gun edit moves that id's ledger row (its gun digest): the step is due on that id and the ids built on it alone
const before = keysOf(base);
const builtOn = ids.filter((id) => base.chainOf(id).includes(target));
const gunEdit = stateOf(withRow('geometryLedger', target, `${rows.rows.geometryLedger[target]}-gun-moved`));
assert.deepEqual(moved(before, keysOf(gunEdit)), builtOn, `a ledger-row move on ${target} marks roofPockets on ${builtOn.join(', ')} alone`);
assert.ok(builtOn.includes(target) && builtOn.length < ids.length / 10, `${target} and the few ids built on it (${builtOn.length})`);
assert.deepEqual(moved(keysOf(base, 'gunLines'), keysOf(gunEdit, 'gunLines')), builtOn, 'as it marks the gun lines (the precedent)');
// a row of a table the census does not read (another census's ledger) moves no roofPockets key
const fillEdit = stateOf(withRow('gunJunction', target, 'another census\'s row'));
assert.deepEqual(moved(before, keysOf(fillEdit)), [], 'another census\'s row moves no roofPockets key');

// (4) control: without rowReads the step keys the tool alone, and the same gun edit leaves it current
const blind = STEPS.map((candidate) => (candidate.name === 'roofPockets' ? { ...candidate, rowReads: [] } : candidate));
assert.deepEqual(moved(keysOf(stateOf(rows, blind)), keysOf(stateOf(withRow('geometryLedger', target, `${rows.rows.geometryLedger[target]}-gun-moved`), blind))),
  [], 'control: keyed without rowReads, a gun edit leaves the step current (the stale binding stays for a lane to fix by hand)');

console.log(`roof-pockets-step.selftest: PASS (a ledger-row move on ${target} marks roofPockets on it and the ${builtOn.length - 1} built on it alone; another table's row marks none; `
  + 'without rowReads the edit is missed)');
