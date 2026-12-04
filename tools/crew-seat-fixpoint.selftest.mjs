// seat-fixpoint-282: gen-crew-seats fits a tank from its own output until a pass reproduces its incumbent
// (crew-seat-fixpoint.mjs). Fixture fits: one that settles after a move converges and returns its fixed point; one that
// never settles throws with the id and its last move; a cap of 1 throws on any incumbent the fit moves. Real: cv9040c,
// fitted from its pre-282 seats (c4057ae55e's committed row, OLD_CV9040C below), reaches the committed seats (the 282
// whole-fleet fit took one pass from them and wrote a seat its next pass moved 1.6 mm); with the cap planted at 1 the
// same fit throws. Its committed row refits in one pass.
import assert from 'node:assert/strict';
import { fitToFixedPoint, FIXPOINT_PASSES } from './crew-seat-fixpoint.mjs';

// fixtures: a seat row is [{ crew, frame, pelvis }]
const seat = (y) => [{ crew: 'gunner', frame: 'turret', pelvis: [0, y, 0] }];
const settling = (from) => seat(Math.min((from?.[0].pelvis[1] ?? 0) + 0.001, 0.003));
assert.deepEqual(fitToFixedPoint(settling, seat(0), { id: 'fx' }), { seats: seat(0.003), passes: 4 }, 'a fit that settles converges');
assert.deepEqual(fitToFixedPoint(settling, seat(0.003), { id: 'fx' }), { seats: seat(0.003), passes: 1 }, 'a fixed point refits in one pass');
assert.deepEqual(fitToFixedPoint(settling, null, { id: 'fx' }).seats, seat(0.003), 'no incumbent: from its first pass');
const drifting = (from) => seat((from?.[0].pelvis[1] ?? 0) + 0.002);
assert.throws(() => fitToFixedPoint(drifting, seat(0), { id: 'fx' }),
  /^Error: fx: the crew fit reached no fixed point in 4 passes \(the last moved gunner 2\.00 mm\)$/, 'a fit that never settles throws');
assert.throws(() => fitToFixedPoint(settling, seat(0), { id: 'fx', maxPasses: 1 }), /no fixed point in 1 pass /, 'cap 1');
assert.equal(FIXPOINT_PASSES, 4);

// real: cv9040c
const root = new URL('..', import.meta.url).pathname;
const { enableCombatAnatomyMeasurementMode } = await import(root + 'src/vehicles/combatAnatomyMeasurementMode.ts');
enableCombatAnatomyMeasurementMode();
await import(root + 'src/vehicles/tankFactory.ts');
const { fleetLoaded } = await import(root + 'tools/changed-only/fleet-loaded.mjs');
fleetLoaded();
const { authoredCombatAnatomy, finalizeCombatAnatomy } = await import(root + 'src/vehicles/combatAnatomy.ts');
const { INTERNAL_LAYOUT_BY_TANK } = await import(root + 'src/vehicles/internalLayoutRegistry.ts');
const { COMBAT_ANATOMY_CALIBRATIONS } = await import(root + 'src/vehicles/combatAnatomyCalibrations.ts');
const { CREW_SEATS } = await import(root + 'src/vehicles/crewSeats.generated.ts');
const { fitCrewSeats } = await import(root + 'tools/crew-seat-fit.mjs');
const ID = 'cv9040c', calibration = COMBAT_ANATOMY_CALIBRATIONS[ID];
const probe = authoredCombatAnatomy(ID);
finalizeCombatAnatomy(probe, calibration);
const fit = (incumbent) => fitCrewSeats(probe, INTERNAL_LAYOUT_BY_TANK[ID]?.layoutKey ?? null, calibration.turretRing ?? null, { incumbent });
// c4057ae55e's committed cv9040c crew seats (the incumbent the 282 whole-fleet fit took)
const OLD_CV9040C = [{"crew":"driver","frame":"hull","posture":{"kind":"driverSeated","tuck":0.6,"trunk":-0.39,"hip":1.5,"knee":1.27,"shoulder":1.09,"elbow":0.41,"neck":-0.22},"pelvis":[0.3778,0.95,1.6275],"head":[0.3778,1.5883,1.3193],"min":[0.1481,0.43,1.1943],"max":[0.6075,1.51,2.4188],"shapes":[{"kind":"ellipsoid","center":[0.3778,1.5883,1.3193],"radii":[0.115,0.13,0.125]},{"kind":"capsule","a":[0.3078,0.9962,1.6085],"b":[0.3078,1.3237,1.4739],"radius":0.13},{"kind":"capsule","a":[0.4478,0.9962,1.6085],"b":[0.4478,1.3237,1.4739],"radius":0.13},{"kind":"capsule","a":[0.2231,0.95,1.6275],"b":[0.2231,0.9189,2.0656],"radius":0.075},{"kind":"capsule","a":[0.5325,0.95,1.6275],"b":[0.5325,0.9189,2.0656],"radius":0.075},{"kind":"capsule","a":[0.2186,0.9189,2.0656],"b":[0.2186,0.4998,2.1638],"radius":0.055},{"kind":"capsule","a":[0.5371,0.9189,2.0656],"b":[0.5371,0.4998,2.1638],"radius":0.055}],"blastPoints":[[0.3778,1.5883,1.3193],[0.3778,1.16,1.5412],[0.3778,0.9345,1.8466]],"relaxed":"modules"},{"crew":"gunner","frame":"turret","posture":{"kind":"gunner","tuck":0,"trunk":0.22,"hip":1.52,"knee":1.5,"shoulder":0.72,"elbow":0.86,"neck":0.18},"pelvis":[-0.4654,-0.0366,-0.2364],"head":[-0.4654,0.6478,-0.0477],"min":[-0.6951,-0.5743,-0.3114],"max":[-0.2357,0.7778,0.4331],"shapes":[{"kind":"ellipsoid","center":[-0.4654,0.6478,-0.0477],"radii":[0.115,0.13,0.125]},{"kind":"capsule","a":[-0.5354,0.234,-0.1759],"b":[-0.5354,0.3577,-0.1482],"radius":0.13},{"kind":"capsule","a":[-0.3954,0.234,-0.1759],"b":[-0.3954,0.3577,-0.1482],"radius":0.13},{"kind":"capsule","a":[-0.6201,-0.0366,-0.2364],"b":[-0.6201,-0.0589,0.2023],"radius":0.075},{"kind":"capsule","a":[-0.3107,-0.0366,-0.2364],"b":[-0.3107,-0.0589,0.2023],"radius":0.075},{"kind":"capsule","a":[-0.6246,-0.0589,0.2023],"b":[-0.6246,-0.4893,0.2109],"radius":0.055},{"kind":"capsule","a":[-0.3061,-0.0589,0.2023],"b":[-0.3061,-0.4893,0.2109],"radius":0.055}],"blastPoints":[[-0.4654,0.6478,-0.0477],[-0.4654,0.1849,-0.1869],[-0.4654,-0.0478,-0.0171]]},{"crew":"commander","frame":"turret","posture":{"kind":"commander","tuck":0,"trunk":0.04,"hip":1.5,"knee":1.45,"shoulder":0.34,"elbow":1.15,"neck":0},"pelvis":[-0.3922,-0.1568,-0.4555],"head":[-0.3922,0.5549,-0.427],"min":[-0.5722,-0.7028,-0.5835],"max":[-0.1625,0.6849,0.2592],"shapes":[{"kind":"ellipsoid","center":[-0.3922,0.5549,-0.427],"radii":[0.115,0.13,0.125]},{"kind":"capsule","a":[-0.4622,-0.1068,-0.4535],"b":[-0.4622,-0.07,-0.452],"radius":0.13},{"kind":"capsule","a":[-0.3222,-0.1068,-0.4535],"b":[-0.3222,-0.07,-0.452],"radius":0.13},{"kind":"capsule","a":[-0.5469,-0.1568,-0.4555],"b":[-0.5469,-0.1879,-0.0174],"radius":0.075},{"kind":"capsule","a":[-0.2375,-0.1568,-0.4555],"b":[-0.2375,-0.1879,-0.0174],"radius":0.075},{"kind":"capsule","a":[-0.5514,-0.1879,-0.0174],"b":[-0.5514,-0.6178,0.0042],"radius":0.055},{"kind":"capsule","a":[-0.2329,-0.1879,-0.0174],"b":[-0.2329,-0.6178,0.0042],"radius":0.055}],"blastPoints":[[-0.3922,0.5549,-0.427],[-0.3922,0.07,-0.4464],[-0.3922,-0.1723,-0.2364]]}];
const committed = JSON.stringify(CREW_SEATS[ID].crewSeats);
assert.notEqual(JSON.stringify(OLD_CV9040C), committed, 'the fixture is the pre-282 row');
const once = fitToFixedPoint(fit, CREW_SEATS[ID].crewSeats, { id: ID });
assert.deepEqual([once.passes, JSON.stringify(once.seats)], [1, committed], `${ID}: its committed row is a fixed point`);
const fromOld = fitToFixedPoint(fit, OLD_CV9040C, { id: ID });
assert.equal(JSON.stringify(fromOld.seats), committed, `${ID}: from its pre-282 seats it reaches the committed seats`);
assert.ok(fromOld.passes >= 3, `${ID}: through the pass the whole-fleet fit stopped at (${fromOld.passes} passes)`);
assert.throws(() => fitToFixedPoint(fit, OLD_CV9040C, { id: ID, maxPasses: 1 }), /cv9040c: the crew fit reached no fixed point in 1 pass/,
  'planted cap 1: the one-pass fit throws');
assert.throws(() => fitToFixedPoint(fit, OLD_CV9040C, { id: ID, maxPasses: fromOld.passes - 1 }), /gunner 1\.60 mm/,
  'one pass short of it: throws naming the gunner\'s 1.6 mm');
console.log(`crew-seat-fixpoint: fixtures converge, refit a fixed point in one pass, throw when unsettled or capped; ${ID} from its pre-282 seats reaches the committed seats in ${fromOld.passes} passes (the last reproducing its incumbent), its committed row in 1; capped at 1 and at ${fromOld.passes - 1} it throws PASS`);
