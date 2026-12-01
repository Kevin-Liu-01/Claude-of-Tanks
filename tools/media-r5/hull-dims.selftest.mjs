import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HULL_DIMS_FILE, hullDimsProblems, hullDimsRows } from './hull-dims.mjs';

// (281) hull-dims.json is chain-owned (hull-dims.mjs --check after the icons step): at the 280 READY 115 of the tanks the
// takes stage had no row and 62 rows no longer matched their specs, and every bar judged those hulls as an 8.2 x 3.9 m
// default. Planted: a stale row, a missing row and a row nobody owns each fail; control: rows recomputed from the specs
// pass, and the committed table holds every production tank, each row its spec's.
await import('../../src/vehicles/fleetRegistration.ts');
const { PRODUCTION_TANK_IDS } = await import('../../src/vehicles/specs.ts');
const ids = ['t14_152', 'strv152', 'leo2a7v_x'];
const rows = await hullDimsRows(ids);
assert.ok(rows.t14_152[4] === 152 && rows.leo2a7v_x[4] === 120 && rows.strv152[0] > 2, `each row carries its spec's hull and calibre (${JSON.stringify(rows)})`);
assert.deepEqual(hullDimsProblems({ ...rows }, rows), [], 'control: the rows their specs give are current');
const stale = hullDimsProblems({ ...rows, t14_152: [4.1, 1.95, 6.5, 2.4, 120] }, rows);
assert.ok(stale.length === 1 && /^t14_152: stale row/.test(stale[0]), `planted: a stale row fails (${stale})`);
const { strv152: _gone, ...missing } = rows;
assert.deepEqual(hullDimsProblems(missing, rows), ['strv152: no row'], 'planted: a missing row fails');
assert.ok(/^ghost_tank: a row no take stages/.test(hullDimsProblems({ ...rows, ghost_tank: [1, 1, 1, 1, 1] }, rows)[0]), 'planted: an unowned row fails');
const table = JSON.parse(readFileSync(HULL_DIMS_FILE, 'utf8'));
const fleet = await hullDimsRows(PRODUCTION_TANK_IDS);
assert.deepEqual(hullDimsProblems(Object.fromEntries(PRODUCTION_TANK_IDS.map((id) => [id, table[id]]).filter(([, r]) => r)), fleet), [],
  'the committed table holds every production tank, each row its spec\'s (node tools/media-r5/hull-dims.mjs)');
console.log(`hull-dims.selftest: planted stale, missing and unowned rows fail; all ${PRODUCTION_TANK_IDS.length} production tanks current`);
