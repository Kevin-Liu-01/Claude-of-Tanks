// Owner 2026-10-08: every cannon gets a real bore with a sparse interior; flat masks are retired.
import assert from 'node:assert/strict';
import { ALLOWED_BORE_METHODS, inventoryOne } from './muzzle-bore-inventory.mjs';
import { betweenBuilds } from './build-loop-yield.mjs';

// Representative formerly capped tubes, shaped brakes and low-detail mouths.
// Their outer source geometry remains covered by separate profile regressions.
const CONVERTED = ['k2b', 'k1e1', 'type10_tk_x', 'chieftain_mk10',
  'c1_ariete', 'c2_ariete', 'ares_apc', 'leo2a6', 'amx30b', 'jpz_e100', 'amx40',
  't72b3m_2016', 'challenger1_mk3', 't72bu', 'chieftain5', 't90', 't90a_burlak', 't90ms_tagil', 'm60a2'];
for (const id of CONVERTED) {
  for (const quality of ['high', 'low']) {
    await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
    const row = inventoryOne(id, quality);
    assert.equal(row.method, 'physical-carved', `${id} ${quality}: native muzzle has a verified physical recess`);
    assert.ok(row.recess.inwardWallTris >= 12, `${id} ${quality}: real inward-facing stock is present`);
    assert.ok(row.seatPass, `${id} ${quality}: native rim, wall and floor pass the ray course`);
    assert.equal(row.fallback.total, 0, `${id} ${quality}: no flat black mask or overlaid ring remains`);
    assert.equal(row.conversion.interiorTriangles, 34 * row.expectedBores,
      `${id} ${quality}: one sparse wall and floor per mouth`);
    assert.ok(row.conversion.removedTriangles > 0, `${id} ${quality}: actual native cap stock was removed`);
  }
}

// A declared physical bore keeps its measured recess and passes the seat policy under node with the
// same assembled disc-depth witness the browser probe adds.
const physical = inventoryOne('kf41_lynx', 'high');
assert.equal(physical.method, 'physical-declared');
assert.ok(physical.recess.carvedTris > 0 && Math.abs(physical.recess.deepestM - .11 * .90) < .002,
  'KF41 keeps its measured 11 cm recess at the owner-approved 0.90 vehicle scale');
assert.ok(physical.seatPass, 'authored physical receipts pass the seat policy under node');
// An authored physical recess supplies its own rim, walls and backstop.
assert.equal(physical.fallback.rim + physical.fallback.throat, 0, 'no barrel-paint fallback rim or throat duplicates the physical mouth');
assert.equal(physical.fallback.total, physical.fallback.disc, 'the physical mouth has no generated overlay');
assert.equal(physical.fallback.disc, 0, 'the real recessed floor needs no second dark overlay');

// The redesigned SPz Puma (puma-redesign-284) authors its own open bore (openTube), no longer a carved former cap.
for (const quality of ['high', 'low']) {
  await betweenBuilds();
  const puma = inventoryOne('spz_puma', quality);
  assert.equal(puma.method, 'physical-declared', `spz_puma ${quality}: the redesign declares its physical bore`);
  assert.ok(puma.seatPass && puma.recess.inwardWallTris >= 12 && puma.recess.deepestM >= .15,
    `spz_puma ${quality}: a real recess with inward walls passes the seat policy`);
  assert.equal(puma.fallback.total, 0, `spz_puma ${quality}: no flat mask or overlaid ring`);
}

// Formerly capped tubes are carved; sealed launch canisters are not cannons.
assert.equal(inventoryOne('m1a1_abrams_hc', 'high').method, 'physical-carved');
assert.equal(inventoryOne('aft10', 'high').method, 'none');
for (const method of ['physical-carved', 'physical-declared', 'none']) assert.ok(ALLOWED_BORE_METHODS.includes(method));
assert.ok(!ALLOWED_BORE_METHODS.includes('fallback-only') && !ALLOWED_BORE_METHODS.includes('authored-recess') && !ALLOWED_BORE_METHODS.includes('carved-undeclared'),
  'a recess carved under the fallback is never an allowed method');

console.log('muzzle-bore-inventory.selftest: converted hulls have native open mouths, authored bores retain their depth, no flat overlays remain');
