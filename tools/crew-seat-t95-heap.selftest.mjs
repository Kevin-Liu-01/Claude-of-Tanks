// seat-search-279 (282): t95's crew fit completes inside a 3 GB heap. Its gun and gun mount sit in the hull frame, so
// every hull crew candidate has gun chords; the fit keeps a candidate's chords only once it is resolved at "modules" or
// past it (tools/crew-seat-fit.mjs planStation), never for every candidate the bound measures. Kept for each one, they
// held the fit past a 4 GB heap (the whole-fleet fit's part 1 died on t95). Fitted alone in a child at HEAP_MB.
// PASS: the child exits 0 and seats t95's 4 crew. The control (this receipt run against the fitter before the fix, the
// commit that adds it records the run) runs out of heap.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ID = 't95';
const HEAP_MB = 3072;
const root = fileURLToPath(new URL('..', import.meta.url));
const child = `
const root = ${JSON.stringify(root)};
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
const id = ${JSON.stringify(ID)}, calibration = COMBAT_ANATOMY_CALIBRATIONS[id];
const probe = authoredCombatAnatomy(id);
finalizeCombatAnatomy(probe, calibration);
const seats = fitCrewSeats(probe, INTERNAL_LAYOUT_BY_TANK[id]?.layoutKey ?? null, calibration.turretRing ?? null,
  { incumbent: CREW_SEATS[id]?.crewSeats ?? null });
console.log('SEATED ' + seats.map((seat) => seat.crew).join(','));
`;
const started = Date.now();
const run = spawnSync(process.execPath, [`--max-old-space-size=${HEAP_MB}`, '--input-type=module', '-e', child],
  { cwd: root, encoding: 'utf8', maxBuffer: 64 * 2 ** 20 });
const seconds = Math.round((Date.now() - started) / 1000);
const heapDied = /heap out of memory/.test(run.stderr);
assert.equal(run.status, 0, `${ID}: the crew fit completes inside ${HEAP_MB} MB of heap (exit ${run.status}${heapDied ? ', out of heap' : ''}, ${seconds} s)\n${run.stderr.split('\n').filter((line) => !/^\s*\d+: 0x/.test(line)).slice(-8).join('\n')}`);
const seated = run.stdout.match(/^SEATED (.*)$/m)?.[1].split(',') ?? [];
assert.equal(seated.length, 4, `${ID}: its 4 crew are seated (${seated.join(', ')})`);
console.log(`crew-seat-t95-heap: ${ID} seats ${seated.join(', ')} inside ${HEAP_MB} MB of heap in ${seconds} s PASS`);
