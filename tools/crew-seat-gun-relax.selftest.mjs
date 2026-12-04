// seat-search-279 (282, Main's ruling 2026-12-03): where no seat clears the gun, the seat fitter takes the seat least deep
// into it before any other preference (tools/crew-seat-fit.mjs PENETRATION_COST). Planted: m41a3's fit probe with its
// gun's capsule grown to PLANT_RADIUS_M, so no turret crew seat clears it (each relaxes past "modules"). Its turret crew
// are fitted three ways:
//  - the fitter as it is (2 per mm of depth);
//  - depth outranking every other preference (SHALLOWEST_WEIGHT: the branch and bound is exact over the costs, so this is the
//    shallowest set the crew can take);
//  - the reverted control, no depth term (placed by distance, as before 282).
// PASS: every turret seat is relaxed past "modules" in all three; the fitter's seats are within 5 mm (3D, the published
// shapes against the planted capsule, 2 mm of the reference's resolution and 3 of the fitter's) of the shallowest set's, seat by seat; the control's deepest seat is at least 1 cm
// deeper than the fitter's.
import assert from 'node:assert/strict';
import { enableCombatAnatomyMeasurementMode } from '../src/vehicles/combatAnatomyMeasurementMode.ts';
enableCombatAnatomyMeasurementMode();
await import('../src/vehicles/tankFactory.ts');
const { fleetLoaded } = await import('./changed-only/fleet-loaded.mjs');
fleetLoaded();
const { authoredCombatAnatomy, finalizeCombatAnatomy } = await import('../src/vehicles/combatAnatomy.ts');
const { INTERNAL_LAYOUT_BY_TANK } = await import('../src/vehicles/internalLayoutRegistry.ts');
const { COMBAT_ANATOMY_CALIBRATIONS } = await import('../src/vehicles/combatAnatomyCalibrations.ts');
const { fitCrewSeats } = await import('./crew-seat-fit.mjs');
const { shapeGap } = await import('../src/vehicles/crewModuleClearance.test-support.mjs');

const ID = 'm41a3';
const PLANT_RADIUS_M = 0.85;
// 4 per mm: a station's distance and posture never outweigh 2 mm, and a seat 1.2 m deep stays under the
// search's cost ceiling (8 relaxations)
const SHALLOWEST_WEIGHT = 4000;
const calibration = COMBAT_ANATOMY_CALIBRATIONS[ID];

function fit(penetrationWeight) {
  const probe = authoredCombatAnatomy(ID);
  finalizeCombatAnatomy(probe, calibration);
  const gun = probe.armor.modules.find((m) => m.module === 'gun' && m.turretLocal);
  const capsule = gun.shapes.find((shape) => shape.kind === 'capsule');
  capsule.radius = PLANT_RADIUS_M;
  gun.shapes = [capsule];
  const options = penetrationWeight === undefined ? {} : { penetrationWeight };
  const seats = fitCrewSeats(probe, INTERNAL_LAYOUT_BY_TANK[ID]?.layoutKey ?? null, calibration.turretRing ?? null, options);
  return seats.filter((seat) => seat.frame === 'turret').map((seat) => {
    let gap = Infinity;
    for (const shape of seat.shapes) gap = Math.min(gap, shapeGap(shape, capsule));
    return { crew: seat.crew, relaxed: seat.relaxed ?? null, gap };
  });
}

const fitter = fit(undefined), shallowest = fit(SHALLOWEST_WEIGHT), control = fit(0);
const line = (seats) => seats.map((s) => `${s.crew} ${s.gap.toFixed(3)} (${s.relaxed})`).join(', ');
assert.ok(fitter.length >= 2, `${ID}: its turret crew are fitted (${fitter.length})`);
for (const seats of [fitter, shallowest, control]) {
  for (const s of seats) assert.ok(['modules', 'modules+crew'].includes(s.relaxed), `${ID} ${s.crew}: the planted gun leaves no seat clear of it (${s.relaxed})`);
}
for (const s of fitter) {
  const best = shallowest.find((t) => t.crew === s.crew);
  assert.ok(s.gap >= best.gap - 0.005, `${ID} ${s.crew}: within 5 mm of the shallowest seat (${s.gap.toFixed(3)} vs ${best.gap.toFixed(3)})`);
}
const deepest = (seats) => Math.min(...seats.map((s) => s.gap));
assert.ok(deepest(control) <= deepest(fitter) - 0.01, `the reverted control (no depth term) is caught: its deepest seat ${deepest(control).toFixed(3)} vs ${deepest(fitter).toFixed(3)}`);
console.log(`crew-seat-gun-relax: ${ID} with its gun grown to ${PLANT_RADIUS_M} m: fitter ${line(fitter)}; shallowest ${line(shallowest)}; control ${line(control)} PASS`);
