// Named carries for the fleet receipts (tools/fleet-carry.mjs, fleet-reds-281), without a build: the shipped list
// (docs/geometry-gate/fleet-carry.json) is well formed against the fleet roster, each malformed row is caught, and the
// judge passes exactly the carried failing rows and names a new row, a carried row that passes now, a row of an audit the
// receipt no longer runs, and never calls a row healed that a limited run did not measure. The same rules inside a
// scripted fleet pass are in src/vehicles/fleetPass.selftest.mjs; fleetPassDefault, -High and -Low apply them to the fleet.
import assert from 'node:assert/strict';
import { FLEET_GROUP_BY_ID } from '../src/vehicles/fleetManifest.ts';
import {
  FLEET_CARRY_FILE, assertFleetCarry, carryKey, createFleetCarryRows, judgeFleetCarry, readFleetCarry, readFleetCarryList, validateFleetCarry,
} from './fleet-carry.mjs';

const roster = Object.keys(FLEET_GROUP_BY_ID);
const row = (extra = {}) => ({ birth: '9a95336245', class: 'a negative control row', note: 'for the carry selftest', ...extra });

// 1. the shipped list: every key '<audit> <id>' on a fleet id (or setup/fleet), sorted, with birth, class and note
const shipped = readFleetCarryList();
assert.deepEqual(validateFleetCarry(shipped, roster), [], 'the shipped carry list is well formed');
assert.ok(FLEET_CARRY_FILE.endsWith('docs/geometry-gate/fleet-carry.json'));
assert.deepEqual(readFleetCarry('no-such-receipt'), {}, 'an unlisted receipt carries nothing');

// 2. each malformed row is named (one seeded defect per row)
{
  const problems = validateFleetCarry({ receipts: {
    pass: {
      'audit leclerc_s2': row(),
      'audit no_such_tank': row(),
      'audit setup': row({ birth: 'HEAD' }),
      'audit fleet': row({ class: '' }),
      'bad-key': row(),
      'other leclerc_s1': { birth: '9a95336245', class: 'a negative control row' },
      'sized leclerc_s1': row({ size: 0 }),
      'sized leclerc_s2': row({ size: '3' }),
      'sized m1a1': row({ size: 2 }),
    },
    broken: [],
  } }, roster);
  assert.deepEqual(problems, [
    'pass: rows are not sorted by key',
    'pass [audit no_such_tank]: no_such_tank is not a fleet id (renamed or retired? move or delete the row)',
    'pass [audit setup]: birth HEAD is not the 10-hex commit that turned the row red',
    'pass [audit fleet]: no class',
    'pass [bad-key]: the key is not "<audit> <id>"',
    'pass [other leclerc_s1]: fields are birth, class; expected birth, class, note (and size, for a sized failure)',
    'pass [other leclerc_s1]: no note',
    'pass [sized leclerc_s1]: size 0 is not the positive number its failure measures',
    'pass [sized leclerc_s2]: size 3 is not the positive number its failure measures',
    'broken: the table is not an object',
  ]);
}

// 3. the judge
{
  const carry = { [carryKey('pintle', 'leclerc_s2')]: row(), [carryKey('assets', 'setup')]: row(), [carryKey('gone', 'a')]: row() };
  const all = () => true;
  const audits = ['pintle', 'assets'];
  assert.deepEqual(judgeFleetCarry({ failing: ['pintle leclerc_s2', 'assets setup'], carry, measured: all, audits }),
    { fresh: [], carried: ['pintle leclerc_s2', 'assets setup'], resized: [], healed: [], orphaned: ['gone a'] },
    'a row of an audit the receipt no longer runs is named apart');
  const judged = judgeFleetCarry({ failing: ['pintle leclerc_s1', 'assets setup'], carry, measured: all, audits });
  assert.deepEqual(judged.fresh, ['pintle leclerc_s1'], 'a failing row without a carry is new');
  assert.deepEqual(judged.healed, ['pintle leclerc_s2'], 'a carried row that passes now is healed');
  assert.deepEqual(judgeFleetCarry({ failing: ['assets setup'], carry, measured: (key) => !key.endsWith('leclerc_s2'), audits }).healed,
    [], 'a limited run never calls an unmeasured row healed');
}

// 4. sized rows ratchet: only the recorded size is carried (watertight's leakL rule, both ways)
{
  const carry = { 'caps a': row({ size: 2 }), 'caps b': row() };
  const judge = (sizes) => judgeFleetCarry({ failing: Object.keys(sizes).map((id) => `caps ${id}`), carry, measured: () => true,
    audits: ['caps'], sizeOf: (key) => sizes[key.slice(5)] ?? undefined });
  assert.deepEqual(judge({ a: 2, b: null }), { fresh: [], carried: ['caps a', 'caps b'], resized: [], healed: [], orphaned: [] });
  assert.deepEqual(judge({ a: 3, b: null }).resized, [{ key: 'caps a', problem: '3 grew past its carried size 2' }]);
  assert.deepEqual(judge({ a: 1, b: null }).resized, [{ key: 'caps a', problem: '1 is below its carried size 2: lower its row to 1' }]);
  assert.deepEqual(judge({ a: 2, b: 4 }).resized, [{ key: 'caps b', problem: 'its failure measures 4; record "size": 4 in its row' }]);
  assert.deepEqual(judge({ a: null, b: null }).resized, [{ key: 'caps a', problem: 'its row records size 2, its failure measures none' }]);
  assert.deepEqual(judge({ a: 3, b: null }).carried, ['caps b'], 'a resized row is not counted as carried');
}

// 5. the shared verdict standalone receipts call (assertFleetCarry): carried rows return their count; anything else throws once
{
  const quiet = { log() {}, logError() {} };
  const failures = [{ audit: 'caps', id: 'a', error: Object.assign(new Error('a: 2 groups'), { size: 2 }) },
    { audit: 'caps', id: 'a', error: new Error('a: a later failure of the same row is not judged') }];
  assert.deepEqual(assertFleetCarry({ receipt: 'r', failures, carry: { 'caps a': row({ size: 2 }) }, measured: () => true,
    audits: ['caps'], ...quiet }), { carried: 1 });
  assert.throws(() => assertFleetCarry({ receipt: 'r', failures, carry: {}, measured: () => true, audits: ['caps'], ...quiet }),
    /^AssertionError \[ERR_ASSERTION\]: r: 1 of 1 audits failed\n {2}\[caps\] a: a: 2 groups$/);
}

// 6. a standalone receipt's rows (createFleetCarryRows): only measured rows are judged, undeclared audits throw
{
  const quiet = { log() {}, logError() {} };
  const carry = { 'clipping a': row({ size: 2 }), 'clipping b': row() };
  const make = () => createFleetCarryRows('r', { audits: ['clipping', 'floating'], carry, ...quiet });
  const sized = (n) => Object.assign(new Error(`${n} pieces`), { size: n });
  let rows = make();
  rows.measure('clipping', 'a'); rows.fail('clipping', 'a', sized(2)); rows.fail('clipping', 'b', new Error('b clips'));
  assert.deepEqual(rows.judge(), { carried: 2 }, 'carried rows at their sizes pass');
  rows = make();
  rows.fail('clipping', 'a', sized(2));
  assert.deepEqual(rows.judge(), { carried: 1 }, 'an unmeasured carried row (b) is not healed');
  rows = make();
  rows.fail('clipping', 'a', sized(2)); rows.measure('clipping', 'b');
  assert.throws(() => rows.judge(), /\[clipping\] b: carried, passes now/, 'a measured carried row that passes is healed');
  rows = make();
  rows.fail('clipping', 'a', sized(3)); rows.fail('clipping', 'b', new Error('b clips')); rows.fail('floating', 'c', new Error('c floats'));
  assert.throws(() => rows.judge(), (error) => /\[floating\] c: c floats/.test(error.message)
    && /\[clipping\] a: 3 grew past its carried size 2/.test(error.message), 'a new row and a grown row both fail');
  assert.throws(() => make().measure('other', 'a'), /r: other is not one of its declared audits/);
}

console.log(`fleet-carry.selftest: ${Object.values(shipped.receipts).reduce((n, rows) => n + Object.keys(rows).length, 0)} named carries `
  + `in ${Object.keys(shipped.receipts).length} receipts well formed against ${roster.length} ids; malformed rows, new, resized, healed, `
  + 'orphaned and unmeasured rows judged; standalone receipt rows PASS');
