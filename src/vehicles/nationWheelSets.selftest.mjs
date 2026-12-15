// Nation road-wheel sets (owner 2026-09-22: "standardize our wheels across NATIONS! then we can delete any
// wheels we dont use anymore"; correction: "sabra uses the m60a3 wheels"). Pure table/resolver/builder receipt:
// no tank is built here (the fleet build is fleetPassHigh.selftest and tools/wheel-review.mjs --all --gate).
import assert from 'node:assert/strict';
import './tankFactory.ts';
import { ALL_TANK_IDS, TANK_SPECS } from './specs.ts';
import {
  NATION_WHEEL_SETS, PERIOD_WHEEL_HULLS, T54_STARFISH_WHEELS, WHEEL_DONORS, WHEEL_DONOR_IDS, WHEEL_STANDARD_EXCEPTIONS, resolveNationWheel,
} from './nationWheelSets.ts';
import { BUILDABLE_WHEEL_CONSTRUCTIONS, NATION_WHEEL_AXIAL_FIT, buildNationWheel } from './nationWheelConstructions.ts';
import { WHEEL_PATTERN_DEFINITIONS, wheelPatternFor } from './wheelPatterns.ts';

const playable = new Set(ALL_TANK_IDS);
const kinds = { keep: [], donor: [], standard: [] };
const consumersByConstruction = new Map();
for (const id of ALL_TANK_IDS) {
  const spec = TANK_SPECS[id];
  const resolution = resolveNationWheel(spec);
  kinds[resolution.kind].push(id);
  if (resolution.kind !== 'keep') {
    assert.ok(WHEEL_DONORS[resolution.donor], `${id}: resolves to a listed donor`);
    assert.equal(resolution.pattern, WHEEL_DONORS[resolution.donor].pattern, `${id}: pattern is the donor's`);
    assert.equal(resolution.construction, WHEEL_DONORS[resolution.donor].construction, `${id}: construction is the donor's`);
    assert.ok(WHEEL_PATTERN_DEFINITIONS[resolution.pattern], `${id}: donor pattern is authored`);
    assert.equal(wheelPatternFor(spec).id, resolution.pattern, `${id}: wheelPatternFor reads the nation table`);
  }
  if (resolution.kind === 'standard') {
    assert.ok(BUILDABLE_WHEEL_CONSTRUCTIONS.includes(resolution.construction),
      `${id}: standardized hull needs a buildable construction (${resolution.construction})`);
    consumersByConstruction.set(resolution.construction, (consumersByConstruction.get(resolution.construction) ?? 0) + 1);
  }
  assert.ok(resolution.reason.length > 8, `${id}: every resolution carries its reason`);
}
assert.equal(kinds.keep.length + kinds.donor.length + kinds.standard.length, ALL_TANK_IDS.length);

// Period hulls: exactly the pre-1950 (era 'ww2') roster, and every one keeps its own wheel code.
const ww2 = ALL_TANK_IDS.filter((id) => TANK_SPECS[id].era === 'ww2').sort();
assert.deepEqual([...PERIOD_WHEEL_HULLS].sort(), ww2, 'PERIOD_WHEEL_HULLS lists exactly the ww2-era roster');
assert.deepEqual(kinds.keep.sort(), ww2, 'only the period hulls keep their own wheels (community hulls are not playable)');

// Donors: every self id is playable, resolves as a donor of that record, and no id belongs to two donors.
const seenSelf = new Set();
for (const donor of WHEEL_DONOR_IDS) {
  const record = WHEEL_DONORS[donor];
  assert.equal(record.donor, donor);
  for (const id of record.self) {
    assert.ok(playable.has(id), `${donor}: self id ${id} is playable`);
    assert.ok(!seenSelf.has(id), `${id} listed under two donors`); seenSelf.add(id);
    const resolution = resolveNationWheel(TANK_SPECS[id]);
    assert.equal(resolution.kind, 'donor', `${id}: draws its donor construction natively`);
    assert.equal(resolution.donor, donor);
  }
  // A donor-only construction (no builder) must not be consumed by any other hull.
  if (!BUILDABLE_WHEEL_CONSTRUCTIONS.includes(record.construction)) {
    assert.equal(consumersByConstruction.get(record.construction) ?? 0, 0,
      `${record.construction} has no builder, so no non-donor hull may resolve to it`);
  }
}
// Every listed donor tank id itself is playable (the owner named real roster tanks).
for (const donor of WHEEL_DONOR_IDS) assert.ok(playable.has(donor), `donor ${donor} is a playable id`);
// Every nation set rule names a listed donor and ends with a catch-all rule.
for (const [nation, rules] of Object.entries(NATION_WHEEL_SETS)) {
  assert.ok(rules.length >= 1, `${nation}: has rules`);
  for (const rule of rules) assert.ok(WHEEL_DONORS[rule.donor], `${nation}: rule donor ${rule.donor} listed`);
  const last = rules[rules.length - 1];
  assert.ok(!last.roles && !last.eras && !last.ids, `${nation}: last rule matches every remaining hull`);
}
for (const [id, exception] of Object.entries(WHEEL_STANDARD_EXCEPTIONS)) {
  assert.ok(playable.has(id), `exception ${id} is playable`);
  assert.ok(WHEEL_DONORS[exception.donor], `exception ${id} names a listed donor`);
}

// The owner's rulings, one assertion each.
const expect = (id, donor, kind = 'standard') => {
  const r = resolveNationWheel(TANK_SPECS[id]);
  assert.equal(`${r.kind}:${r.donor}`, `${kind}:${donor}`, `${id} → ${kind}:${donor} (got ${r.kind}:${r.donor}; ${r.reason})`);
};
expect('sabra_mk2', 'm60a3');                 // owner 2026-09-22 correction
expect('m60a1', 'm60a3'); expect('m48a5_patton', 'm60a3'); expect('m46_patton', 'm60a3');
expect('m1a3', 'm1a1_abrams_hc'); expect('abramsx', 'm1a1_abrams_hc'); // m1a2_legacy retired 2026-09-23 (owner: "no hidden tanks")
expect('m1a1_abrams_hc', 'm1a1_abrams_hc', 'donor'); expect('ua_m1a1', 'm1a1_abrams_hc', 'donor');
expect('m551_sheridan', 'm551a1_tts'); expect('ua_m2a3_bradley', 'm551a1_tts');
expect('griffin_viper', 'm1a1_abrams_hc'); expect('griffin50mm', 'm1a1_abrams_hc'); // round 40 axial fit: paired ASCOD wheels, not the single Sheridan rim
expect('type59', T54_STARFISH_WHEELS ? 'type59' : 'ztz100'); expect('ztz100_prototype', 'ztz100', 'donor'); expect('ztz20', 'ztz100', 'donor'); expect('ztz20_prototype', 'ztz100', 'donor'); expect('aft10', 'type100');
expect('merkava1b', 'merkava4b'); expect('merkava4_barak', 'merkava4b'); expect('namer_ifv', 'namer_ifv', 'donor');
expect('strv81', 'strv121'); expect('strv103b', 'strv121'); expect('strv121', 'strv121'); expect('cv90', 'cv90_mk4');
expect('k1e1', 'k1e1'); expect('k2b', 'xk2_black_panther', 'donor'); expect('bmp3_rok', 'bmp3m_dragun125'); // round 40: the Korean BMP-3 keeps the BMP-3 wheel
// 252: buildK2 draws the K2 source wheel natively for K2B as for XK2, so K2B is a donor self, not a fitted standard
expect('k21', 'bmp3m_dragun125'); // owner 2026-09-23 (round 46): the K21 takes the BMP-3 ROK wheel construction
expect('pt91m', 't90_1992'); // owner 2026-10-06: actual T-72BU donor running gear
assert.equal(resolveNationWheel(TANK_SPECS.pt91m).donor, resolveNationWheel(TANK_SPECS.t72bu).donor);
 expect('t72m1_jaguar', 'pl01'); expect('upior', 'bwp1');
expect('type10_tk_x', 'type10_tk_x'); expect('raiju_ifv', 'type10_tk_x'); expect('hayate_ifv', 'type90');
// owner 2026-10-25 (the Type 74 / STB-1 modernisation): their exposed wheels take the Type 10 face by exception
expect('type74', 'type10_tk_x'); expect('stb1', 'type10_tk_x');
expect('carro45t', 'c1_ariete_proto_serie1'); expect('c1_ariete_preserie', 'c1_ariete_proto_serie1'); expect('c2_ariete', 'c1_ariete_proto_serie1', 'donor');
expect('leclerc_s2', 'leclerc_sxxi'); expect('leclerc_sxxi', 'leclerc_sxxi'); expect('leclerc_s1', 'leclerc_sxxi'); expect('amx56', 'leclerc_sxxi');
expect('amx30', 'amx40_proto'); expect('amx40_proto', 'amx40_proto'); expect('amx40', 'amx40_proto', 'donor');
expect('chieftain3', 'challenger2e'); expect('challenger1_mk3', 'challenger2e'); expect('centurion3', 'challenger2e');
expect('challenger3', 'challenger3_proto', 'donor'); expect('ua_challenger2', 'challenger2e', 'donor');
expect('fv510', 'warrior_tes_h'); expect('ajax', 'warrior_tes_h'); expect('ares_apc', 'warrior_tes_h');
expect('t62_1975', T54_STARFISH_WHEELS ? 'type59' : 't90_1992'); expect('t62mv1', T54_STARFISH_WHEELS ? 'type59' : 't90_1992'); expect('t55a', T54_STARFISH_WHEELS ? 'type59' : 't90_1992'); // 262: the T-54/T-55 starfish exception while the switch holds expect('t80u', 't90am'); expect('t72b3m_2022', 't90am'); expect('t90_1992', 't90am'); expect('t90', 't90am');
expect('t90m', 't90am', 'donor'); expect('t14_armata', 'object148_proto', 'donor'); expect('t15_armata', 'object148_proto', 'donor'); expect('object148_proto', 'object148_proto', 'donor');
expect('bmpt_terminator2', 't90am'); expect('bmpt_t90', 't90am'); expect('bmpt_terminator', 't90am'); expect('tos1a_tagil', 't90am');
// 268: the GM-352 pair takes Russia's IFV wheel; the PLA air defence rolls on the ZTZ-100's solid dished wheel (photos);
// the Gepard rides the Leopard 1A5's
expect('tunguska_m', 'bmp3m_dragun125'); expect('pantsir_s1', 'bmp3m_dragun125'); expect('pgz95', 'ztz100'); expect('pgz09', 'ztz100');
expect('gepard_1a2', 'leo2a4'); assert.equal(resolveNationWheel(TANK_SPECS.gepard_1a2).donor, resolveNationWheel(TANK_SPECS.leo1a5).donor);
// 269: the second air-defence round draws its base hulls' wheels (the K30 the Korean IFV standard, the K1A1 wheel)
for (const [id, base] of [['type87_aw', 'type74'], ['marksman_t55', 't55a'], ['itpsv_leopard2', 'leo2a4'], ['lvkv9040', 'cv90_mk4'],
  ['pza_loara', 'pt91a_twardy']]) {
  assert.equal(resolveNationWheel(TANK_SPECS[id]).donor, resolveNationWheel(TANK_SPECS[base]).donor, `${id} draws ${base}'s wheel`);
}
expect('k30_biho', 'k1e1');
// 269: the M163 VADS draws the US M113A3's wheel (the same M113 running gear)
assert.equal(resolveNationWheel(TANK_SPECS.m163_vads).donor, resolveNationWheel(TANK_SPECS.m113a3).donor, 'm163_vads draws m113a3\'s wheel');
expect('bmp3', 'bmp3m_dragun125'); expect('bmp2', 'bmp3m_dragun125'); expect('kurganets25', 'bmp3m_dragun125'); expect('object695', 'bmp3m_dragun125');
// owner 2026-10-22: both T-64BVs are on the T-72B3 study (t64bvK1.ts) and draw the Russian older T-series wheel
expect('t64bv1', 't90_1992'); expect('t64bv_donbas', 't90_1992');
// 262: the new true T-64s (t64Foundation.ts) draw the T-64 dual wheel natively
for (const id of ['t64bm1m', 't64bv', 't64b1v_2022', 'pt64_tur']) expect(id, 't64bm1m', 'donor');
expect('t84', 't90_1992'); expect('t80u_kursk', 't90_1992');
expect('kf51_u', 'kf51_evo', 'donor'); expect('leo2a2', 'leo2a4'); expect('leo2a4', 'leo2a4'); expect('mbt70', 'leo2a4'); expect('leo2a6_ua', 'leo2a4', 'donor');
expect('spz_puma', 'kf41_lynx'); expect('marder1a3', 'kf41_lynx'); expect('leo2a6', 'leo2a4', 'donor');
// tiger1, t95 and m26_pershing retired 2026-09-23 (owner: "no hidden tanks"); the two period hulls left keep their wheels.
for (const id of ['kv2', 'jpz_e100']) {
  assert.equal(resolveNationWheel(TANK_SPECS[id]).kind, 'keep', `${id} keeps its period wheels`);
}

// wheelPatternFor: the table wins; a profile may only restate it.
assert.equal(wheelPatternFor(TANK_SPECS.leo2a2, 'rubber', 'plain-dish-twelve').id, 'plain-dish-twelve');
assert.throws(() => wheelPatternFor(TANK_SPECS.leo2a2, 'rubber', 'pressed-six'), /contradicts the nation standard/);
// jpz_e100 carries the interleaved period rule since its tiger1 exemplar retired on 2026-09-23 (owner: "no hidden tanks").
assert.equal(wheelPatternFor(TANK_SPECS.jpz_e100, 'dished').id, 'interleaved-dish', 'period rule');
assert.equal(wheelPatternFor(TANK_SPECS.jpz_e100, 'dished', 'christie-six').id, 'christie-six', 'period hulls may still override');
// No community placeholder hull remains (recon_tank / q_heavy retired 2026-09-23); the resolver branch is exercised with a synthetic record.
assert.equal(wheelPatternFor({ id: 'community_fixture', nation: 'Community', era: 'modern', role: 'light' }).id, 'split-rim-ten', 'community placeholder default');
assert.throws(() => wheelPatternFor(TANK_SPECS.leo2a2, 'rubber', 'no-such-pattern'), /Unknown wheel pattern/);

// Every buildable construction draws at a foreign size at both tiers: closed solids, a radius that matches the
// request, layers with paints and roles, an axial fit inside the window and a width between the hull's tire
// and cap bounds (unless the fit window clamped it).
const radialExtent = (g) => { const p = g.getAttribute('position'); let r = 0; for (let i = 0; i < p.count; i++) r = Math.max(r, Math.hypot(p.getY(i), p.getZ(i))); return r; };
const axialHalf = (g, outset = 0) => { g.computeBoundingBox(); const b = g.boundingBox; return Math.max(Math.abs(b.min.x), Math.abs(b.max.x)) + Math.abs(outset); };
for (const construction of BUILDABLE_WHEEL_CONSTRUCTIONS) {
  for (const high of [true, false]) {
    for (const [radiusM, tireWidthM] of [[.35, .23], [.42, .37], [.29, .18]]) {
      const maxWidthM = tireWidthM * 1.48;
      const built = buildNationWheel(construction, { radiusM, tireWidthM, maxWidthM, high, segments: high ? 26 : 12 });
      assert.ok(built.disc.getAttribute('position').count >= 12, `${construction}: disc has geometry`);
      const r = radialExtent(built.tire ?? built.disc);
      assert.ok(Math.abs(r - radiusM) < 1e-3 * radiusM + 1e-9, `${construction}/${high ? 'high' : 'low'}: radius ${r} fits ${radiusM}`);
      assert.ok(built.axialScale >= NATION_WHEEL_AXIAL_FIT.min && built.axialScale <= NATION_WHEEL_AXIAL_FIT.max, `${construction}: axial fit in window`);
      for (const layer of built.layers) {
        assert.ok(['dish', 'dark', 'detail', 'rubber'].includes(layer.paint) && ['wheelDish', 'wheelInset', 'wheelTire'].includes(layer.role), `${construction}: layer ${layer.name} typed`);
        assert.ok(layer.geometry.getAttribute('position').count >= 3, `${construction}: layer ${layer.name} has geometry`);
      }
      // The built wheel sits between the hull's tire width and its cap envelope unless the fit window clamped it.
      let half = 0;
      for (const g of [built.tire, built.disc, built.dark]) if (g) half = Math.max(half, axialHalf(g));
      for (const layer of built.layers) half = Math.max(half, axialHalf(layer.geometry, layer.outset));
      if (built.axialScale > NATION_WHEEL_AXIAL_FIT.min && built.axialScale < NATION_WHEEL_AXIAL_FIT.max) {
        assert.ok(2 * half >= tireWidthM - .012 && 2 * half <= maxWidthM + .06,
          `${construction}: width ${(2 * half).toFixed(4)} within [${tireWidthM}, ${maxWidthM.toFixed(3)}]`);
      }
      for (const g of [built.tire, built.disc, built.dark, ...built.layers.map((l) => l.geometry)]) g?.dispose();
    }
  }
}
// The fit window is 0.85-1.15 of the donor proportion (round 40); bounds that ask for more are clamped and recorded.
assert.deepEqual(NATION_WHEEL_AXIAL_FIT, { min: 0.85, max: 1.15 }, 'no construction is drawn outside 0.85-1.15 of its donor proportion');
{
  const squashed = buildNationWheel('leclerc-stepped-plate', { radiusM: .36, tireWidthM: .22, maxWidthM: .22 * 1.48, high: true, segments: 26 });
  assert.equal(squashed.axialScale, NATION_WHEEL_AXIAL_FIT.min, 'a narrow legacy cap clamps at the floor of the window');
  assert.ok(squashed.axialFitRequested < 0.6, `the request the bounds asked for is recorded (${squashed.axialFitRequested})`);
  const fitted = buildNationWheel('leclerc-stepped-plate', { radiusM: .36, tireWidthM: .22, maxWidthM: .63 * 0.90, high: true, segments: 26 });
  assert.ok(Math.abs(fitted.axialScale - 1) < 0.02 && Math.abs(fitted.axialFitRequested - fitted.axialScale) < 1e-9, `the track-width cap lets the Leclerc face keep its proportion (${fitted.axialScale})`);
  for (const b of [squashed, fitted]) for (const g of [b.tire, b.disc, b.dark, ...b.layers.map((l) => l.geometry)]) g?.dispose();
}
// Offset-seated dressing keeps its protrusion proportional to the radius under an axial stretch (the former griffin50mm envelope, 2026-09-22).
{
  const built = buildNationWheel('sheridan-pressed-rim', { radiusM: .3225, tireWidthM: .547, maxWidthM: .547 * 1.48, high: true, segments: 26 });
  assert.equal(built.axialScale, NATION_WHEEL_AXIAL_FIT.max, 'a 0.55 m lower bound on the single Sheridan rim hits the fit ceiling');
  assert.ok(built.axialFitRequested > 1.5, `and records the 2x stretch the bounds asked for (${built.axialFitRequested})`);
  const rim = built.layers.find((l) => l.name === 'gearRoadWheelPressedRims');
  const proud = axialHalf(rim.geometry, rim.outset) - axialHalf(built.tire);
  assert.ok(proud < .025 && proud > .010, `rim protrusion ${proud.toFixed(4)} stays seated`);
}
assert.throws(() => buildNationWheel('namer-stepped-hub', { radiusM: .3, tireWidthM: .3, maxWidthM: .44, high: true, segments: 20 }), /donor-only/);
assert.throws(() => buildNationWheel('k2-dished-hub', { radiusM: 0, tireWidthM: .3, maxWidthM: .44, high: true, segments: 20 }), /Invalid nation wheel request/);
assert.throws(() => buildNationWheel('k2-dished-hub', { radiusM: .3, tireWidthM: .3, maxWidthM: .2, high: true, segments: 20 }), /Invalid nation wheel request/);

console.log(`nationWheelSets.selftest: ${ALL_TANK_IDS.length} hulls — ${kinds.donor.length} donor, ${kinds.standard.length} standardized, ${kinds.keep.length} period; ${BUILDABLE_WHEEL_CONSTRUCTIONS.length} constructions build at foreign sizes`);
