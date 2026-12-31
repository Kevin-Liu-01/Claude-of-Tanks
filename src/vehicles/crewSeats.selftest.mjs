// 235 crew fit: every playable vehicle's crew stations are seated P50 (1.75 m) bodies inside the exact shell.
//   - the posture policy: modern MBT drivers recline, other drivers sit, turret loaders stand where they can;
//   - every calibration row seats its internal layout's crew roster, in order, in each station's frame;
//   - the finalized anatomy (what every client and authority reads) carries each seat's literal box, head, posture and
//     hit shapes;
//   - every seated hit shape lies inside armour at every turret yaw (hull crew: the hull; turret crew: the turret, or
//     the hull under it at every yaw; never the open gap between them), every station box corner inside the crew
//     shell (which adds the turret ring), the head on its head shape, HE splash at head, torso and lap;
//   - only the pinned stations needed trimming (no posture fits their shell).
import assert from 'node:assert/strict';
import '../vehicles/tankFactory.ts';
import { ALL_TANK_IDS, getSpec } from './specs.ts';
import { COMBAT_ANATOMY_CALIBRATIONS } from './combatAnatomyCalibrations.ts';
import { CREW_SEATS } from './crewSeats.generated.ts';
import { INTERNAL_LAYOUT_BY_TANK } from './internalLayoutRegistry.ts';
import { crewArmour, crewFallbackLadders, crewPostureLadders, crewShell, shapeSurfaceSamples } from '../../tools/crew-seat-fit.mjs';

// Stations where no P50 posture fits the measured shell (the body's share left outside at the best placement): kept
// there, shapes trimmed inside. The ZTZ-100's crew ride in its hull capsule (247); the Challenger 2 family's turret
// crews fit untrimmed on their 1.1-scaled combat hull (248, turret-scale fb37cd1b87).
// 2026-10-30 (crew-side 266): stations on their true sides, turret crew held within the drawn race under the deck and
// hull crew out of the basket's cylinder (crew-seat-fit ring limits). Each is re-seated first (every posture over the
// position grid); what remains is trimmed. Over 10 %: the gunners of five T-72/T-80-derived concept turrets
// (type96_72_long, t72b3_qilin, type96_80_feng, t80u_yun, t72b3m_kunlun), whose race (0.84 m) is shared with the
// carousel and breech: listed as data fixes (race or carousel sketch), not loosened here.
// 2026-11-03 (268): the r15 KF51-U hull seats its driver untrimmed (was 1 mm).
// 2026-11-05 (268 integration, MAIN-REDS item 5): the pin follows the regenerated fleet. It was taken in 9a5e1b8a0e
// (266 crew-only regen) before the rebuilds integ/266 merged beside it (1bc0e2c1fc): the Merkava family 817c0f490c, M60
// family afb54347a6, Longwei 0f4de03482, Centurion family e6892f8de2, Brazil line 55b96e2e8d, KF51 EVO front 29acc1ebba;
// the 266 whole-fleet regen 7a86184b44 re-fitted every seat on them. So the Merkava 2B/2D/3 Baz/3C/4B commanders, the
// M60A3 driver and the ZTZ-99 Longwei driver now fit untrimmed; the Olifant Mk 2 commander (6 mm) and the X1 Pioneiro
// driver and radio operator (11, 9 mm) trim slightly. 268: the IFV head's KF51 rebuilds (kf51_evo 17 mm, kf51_u
// untrimmed) and the Abrams/Bradley head's Ukrainian M2A3 (commander 61 mm, gunner 60 mm under the low Bradley turret;
// pinned in 268 by Main's ruling, rechecked with the 269 Bradley follow-up). Read from the 268 regen f25c0e7960.
// 269 integration: + the Olifant Mk 1B's commander (9 mm), trimmed by olifant-mk1b-tells-269's own regen 9bafdc391c
// under the sharpened turret (untrimmed before it; the Mk 2's commander already 6 mm). Read from the 269 regen 933f8820bf.
// 274.0 regen: the 274 turret-deck seat (turret-deck-gate-274b and its fixes) leaves the leopard2_proto driver untrimmed and trims the
// kf51_evo commander 21 mm (was 17 mm).
// Units (281): every value here, and every "N mm" in the history above, is the share of the body outside the measured
// shell at the best placement (crew-seat-fit.mjs ROUND3(outside); "21 mm" read 0.021, 2.1 %), not a depth in mm.
// 281 (seat-search-279, Main's ruling (a) 2026-12-02): the crewSeats bootstrap fa6c244d40 seats under 279's clear-first
// best effort (bestEffortPlacement ranks stations clear at MARGIN + CLEARANCE_M first, then by inside share), so twelve
// trimmed stations on eleven ids keep more clearance and leave a larger share outside. All twelve at modules+crew,
// postures held, no new trimmed station: ua_m2a3_bradley commander 0.061 -> 0.075 and gunner 0.06 -> 0.07, olifant_mk1b commander 0.009 ->
// 0.019, x1_pioneiro radioOperator 0.009 -> 0.018, kf51_evo commander 0.021 -> 0.025, kf51_panther commander 0.035 ->
// 0.039, kf41_lynx gunner 0.047 -> 0.049, t72b3_qilin gunner 0.077 -> 0.079, type96_72_long gunner 0.079 -> 0.081,
// m46_patton driver 0.016 -> 0.018, olifant_mk2 commander 0.006 -> 0.008, k2_black_panther commander 0.004 -> 0.005
// (the three other trimmed stations hold).
// 282 (seat-search-279, Main's rulings 2026-12-03): the whole-fleet fit 28d335ef39 under one clearance rule (the gun's
// and a hull gun mount's hit shapes are the crew's obstacles, a best effort takes the seat least deep into them first).
// The same fifteen trimmed stations, all at modules+crew, postures held; six leave a larger share outside:
// t72b3_qilin gunner 0.079 -> 0.118, type96_72_long gunner 0.081 -> 0.118, ua_m2a3_bradley gunner 0.07 -> 0.078 and
// commander 0.075 -> 0.078, k2_black_panther commander 0.005 -> 0.007, olifant_mk2 commander 0.008 -> 0.011.
// 284 (integ, Main ruling A 2026-12-15): the Bulat-M glacis fix 476eb7de2a seats t72b3m_bulat_m's driver trimmed, 0.001
// outside (as t72b3m_hetman_ii's driver); the fifteen others hold.
// 285 (olifant-redesign-285, Kevin 2026-12-14: the Olifant turrets redrawn): the regenerated seats of the two trimmed
// Olifant stations, postures held: olifant_mk1b commander 0.019 -> 0.011, olifant_mk2 commander 0.011 -> 0.027.
// south-africa-gt9-285 (Kevin 2026-12-15, "Looks good"): the GT-9 is the Mk 2 with the 120 mm gun, its seats the Mk 2's:
// olifant_mk2_gt9 commander 0.027, the Mk 2's own.
// gun-fit-292 (Kevin 2026-12-30: "need turret rings half as tall", then "lower the other two olifants to match", "Both look
// right"): five Olifant turrets sit 9-10 cm lower on the hull, so their seated commanders leave a slightly larger share
// outside the shell. Postures held (seatedHunched), every hit shape still inside the armour: olifant_mk1b commander
// 0.011 -> 0.015, olifant_mk2 and olifant_mk2_gt9 commanders 0.027 -> 0.033; newly trimmed, at modules+crew:
// olifant_mk1b_optimum commander 0.007 and olifant_optimum_2 commander 0.004.
const TRIMMED = Object.freeze({
  'm46_patton/driver': 0.018,
  'leclerc_xlr/driver': 0.013,
  't72b3m_hetman_ii/driver': 0.001,
  't72b3m_bulat_m/driver': 0.001,
  'type96_72_long/gunner': 0.118,
  'k2_black_panther/commander': 0.007,
  'kf51_evo/commander': 0.025,
  'kf51_panther/commander': 0.039,
  'kf41_lynx/gunner': 0.049,
  't72b3_qilin/gunner': 0.118,
  'olifant_mk1b/commander': 0.015,
  'olifant_mk1b_optimum/commander': 0.007,
  'olifant_mk2/commander': 0.033,
  'olifant_mk2_gt9/commander': 0.033,
  'olifant_optimum_2/commander': 0.004,
  'ua_m2a3_bradley/commander': 0.078,
  'ua_m2a3_bradley/gunner': 0.078,
  'x1_pioneiro/driver': 0.011,
  'x1_pioneiro/radioOperator': 0.018,
});

assert.deepEqual(crewPostureLadders('leo2a6', 'leopard', 'driver', 'hull'), ['driverReclined']);
assert.deepEqual(crewPostureLadders('m1a2_abrams_sepv3', 'abrams', 'driver', 'hull'), ['driverReclined']);
assert.deepEqual(crewPostureLadders('t72b3', 'sovietAz', 'driver', 'hull'), ['driverReclined']);
assert.deepEqual(crewPostureLadders('ztz100', 'ztz100HullCapsule', 'driver', 'hull'), ['driverReclined']);
assert.deepEqual(crewPostureLadders('leo1a5', 'leopard', 'driver', 'hull'), ['driverSeated', 'driverReclined']);
assert.deepEqual(crewPostureLadders('m60a3', 'westernManualHullAmmo', 'driver', 'hull'), ['driverSeated', 'driverReclined']);
assert.deepEqual(crewPostureLadders('chieftain5', 'westernManualHullAmmo', 'driver', 'hull'), ['driverReclined']);
assert.deepEqual(crewPostureLadders('m60a3', 'westernManualHullAmmo', 'loader', 'turret'), ['loaderStanding', 'loaderSeated', 'seatedHunched']);
assert.deepEqual(crewPostureLadders('m60a3', 'westernManualHullAmmo', 'commander', 'turret'), ['commander', 'seatedHunched']);
// where none of those fits, a hull crew capsule's gunner, commander or operator reclines; turret crew keep their ladder
assert.deepEqual(crewFallbackLadders('abramsx', 'abramsX', 'gunner', 'hull'), ['gunner', 'seatedHunched', 'driverReclined']);
assert.deepEqual(crewFallbackLadders('bmpt_t90', 'bmptFive', 'weaponOperatorLeft', 'hull'), ['gunner', 'seatedHunched', 'driverReclined']);
assert.deepEqual(crewFallbackLadders('t90a_2006', 'sovietAz', 'gunner', 'turret'), ['gunner', 'seatedHunched']);
assert.deepEqual(crewFallbackLadders('leo2a6', 'leopard', 'driver', 'hull'), ['driverReclined']);

let stations = 0, shapes = 0, reclined = 0, standing = 0, basket = 0;
const trimmed = {};
for (const id of ALL_TANK_IDS) {
  const calibration = COMBAT_ANATOMY_CALIBRATIONS[id];
  const layout = INTERNAL_LAYOUT_BY_TANK[id];
  const seats = CREW_SEATS[id].crewSeats;
  assert.ok(Array.isArray(seats), `${id}: calibration carries crew seats`);
  assert.deepEqual(seats.map((seat) => [seat.crew, seat.frame]), layout.crew.map((station) => [station.role, station.frame]),
    `${id}: one seat per researched crew station, in order, in its frame`);
  const armor = getSpec(id).armor;
  for (const seat of seats) {
    stations++;
    const volume = armor.crew.find((entry) => entry.crew === seat.crew);
    assert.ok(volume, `${id}/${seat.crew}: finalized crew volume`);
    assert.deepEqual([volume.min, volume.max, volume.head, volume.shapes, volume.posture, volume.blastPoints],
      [seat.min, seat.max, seat.head, seat.shapes, seat.posture, seat.blastPoints], `${id}/${seat.crew}: the finalized station is the seat`);
    assert.equal(seat.blastPoints.length, 3, `${id}/${seat.crew}: HE splash strikes head, torso and lap`);
    for (const value of [...seat.min, ...seat.max, ...seat.head, ...seat.pelvis, ...Object.values(seat.posture).filter((v) => typeof v === 'number')]) {
      assert.ok(Number.isFinite(value), `${id}/${seat.crew}: finite seat`);
    }
    for (let axis = 0; axis < 3; axis++) assert.ok(seat.min[axis] < seat.max[axis], `${id}/${seat.crew}: ordered box`);
    const turretFrame = seat.frame === 'turret';
    const shell = crewShell(armor, seat.frame, seat.crew);
    const armour = crewArmour(armor, seat.frame, seat.crew);
    const head = seat.shapes[0];
    assert.equal(head.kind, 'ellipsoid', `${id}/${seat.crew}: head shape first`);
    assert.deepEqual(head.center, seat.head, `${id}/${seat.crew}: head on its head shape`);
    assert.ok(seat.shapes.slice(1).every((shape) => shape.kind === 'capsule'), `${id}/${seat.crew}: limbs are capsules`);
    if (seat.trimmed === undefined) assert.ok(seat.shapes.length >= 5, `${id}/${seat.crew}: head, torso, thighs, shins`);
    else trimmed[`${id}/${seat.crew}`] = seat.trimmed;
    for (const shape of seat.shapes) {
      shapes++;
      for (const point of shapeSurfaceSamples(shape)) {
        assert.ok(armour.inside(point, -0.003), `${id}/${seat.crew}: ${shape.kind} inside armour at ${point.map((v) => v.toFixed(3))}`);
      }
    }
    for (const x of [seat.min[0], seat.max[0]]) for (const y of [seat.min[1], seat.max[1]]) for (const z of [seat.min[2], seat.max[2]]) {
      assert.ok(shell.inside([x, y, z], -0.01), `${id}/${seat.crew}: station box corner inside the shell`);
    }
    if (seat.posture.kind === 'driverReclined') reclined++;
    if (seat.posture.kind === 'loaderStanding') standing++;
    if (turretFrame && seat.shapes.some((shape) => (shape.kind === 'capsule' ? Math.min(shape.a[1], shape.b[1]) : shape.center[1])
      < Math.min(...armor.collisionShells.turret.map((cell) => cell.min[1])))) basket++;
  }
}
assert.deepEqual(trimmed, TRIMMED, 'only the pinned stations are trimmed');
console.log(`crew seats: ${ALL_TANK_IDS.length} vehicles · ${stations} seated P50 crew (${reclined} reclined drivers, `
  + `${standing} standing loaders, ${basket} turret crew in the basket) · ${shapes} hit shapes inside the shell · `
  + `${Object.keys(trimmed).length} trimmed PASS`);
