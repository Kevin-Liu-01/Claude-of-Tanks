// Named carries for the fleet receipts (tools/fleet-carry.mjs, fleet-reds-281), without a build: the shipped list
// (docs/geometry-gate/fleet-carry.json) is well formed against the fleet roster, each malformed row is caught, and the
// judge passes exactly the carried failing rows and names a new row, a carried row that passes now, a row of an audit the
// receipt no longer runs, and never calls a row healed that a limited run did not measure. The same rules inside a
// scripted fleet pass are in src/vehicles/fleetPass.selftest.mjs; fleetPassDefault, -High and -Low apply them to the fleet.
import assert from 'node:assert/strict';
import { FLEET_GROUP_BY_ID } from '../src/vehicles/fleetManifest.ts';
import {
  FLEET_CARRY_FILE, carryKey, judgeFleetCarry, readFleetCarry, readFleetCarryList, validateFleetCarry,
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
    },
    broken: [],
  } }, roster);
  assert.deepEqual(problems, [
    'pass: rows are not sorted by key',
    'pass [audit no_such_tank]: no_such_tank is not a fleet id (renamed or retired? move or delete the row)',
    'pass [audit setup]: birth HEAD is not the 10-hex commit that turned the row red',
    'pass [audit fleet]: no class',
    'pass [bad-key]: the key is not "<audit> <id>"',
    'pass [other leclerc_s1]: fields are birth, class; expected birth, class, note',
    'pass [other leclerc_s1]: no note',
    'broken: the table is not an object',
  ]);
}

// 3. the judge
{
  const carry = { [carryKey('pintle', 'leclerc_s2')]: row(), [carryKey('assets', 'setup')]: row(), [carryKey('gone', 'a')]: row() };
  const all = () => true;
  const audits = ['pintle', 'assets'];
  assert.deepEqual(judgeFleetCarry({ failing: ['pintle leclerc_s2', 'assets setup'], carry, measured: all, audits }),
    { fresh: [], carried: ['pintle leclerc_s2', 'assets setup'], healed: [], orphaned: ['gone a'] },
    'a row of an audit the receipt no longer runs is named apart');
  const judged = judgeFleetCarry({ failing: ['pintle leclerc_s1', 'assets setup'], carry, measured: all, audits });
  assert.deepEqual(judged.fresh, ['pintle leclerc_s1'], 'a failing row without a carry is new');
  assert.deepEqual(judged.healed, ['pintle leclerc_s2'], 'a carried row that passes now is healed');
  assert.deepEqual(judgeFleetCarry({ failing: ['assets setup'], carry, measured: (key) => !key.endsWith('leclerc_s2'), audits }).healed,
    [], 'a limited run never calls an unmeasured row healed');
}

console.log(`fleet-carry.selftest: ${Object.values(shipped.receipts).reduce((n, rows) => n + Object.keys(rows).length, 0)} named carries `
  + `in ${Object.keys(shipped.receipts).length} receipts well formed against ${roster.length} ids; malformed rows, new, healed, orphaned and `
  + 'unmeasured rows judged PASS');
