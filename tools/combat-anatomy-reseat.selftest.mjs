// (279) A --crew-only re-seat writes its row byte for byte as a full measure of the same cells writes it, through the
// generator's own row assembly and serializer (tools/combat-anatomy-files.mjs) on a fixture row:
//   - a committed row re-seated with new seats serializes to the same group file as a full measure with those seats, with
//     plate fits and without, and from a committed row whose keys an older --crew-only left out of order;
//   - (the mutant) the old re-seat, the committed cells with the new seats appended, puts the seats after plateFits: the
//     bytes differ, which `--check` (a byte compare) reads as a stale row with equal values;
//   - gen-combat-anatomy builds its rows only through measuredRow and reseatedRow, so the generator cannot drift from
//     what this receipt holds.
// CPU only: no fleet, no fit. First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { anatomyOutputFiles, measuredRow, reseatedRow, unseatedRow } from './combat-anatomy-files.mjs';

const ID = 'fixture_tank';
const fileOf = (row) => Object.values(anatomyOutputFiles({ [ID]: row }, { [ID]: 'fixture' },
  { outPath: 'index.ts', groupDir: 'groups', loaderPath: 'loaders.ts' }).outputs)
  .find((text) => text.includes(`"${ID}"`) && text.includes('Object.freeze({'));
// cells shaped as the real ones are awkward to serialize: integer-like keys (enumerated first), -0, long floats, nulls
const measured = {
  hull: { min: [-1.66, 0.44, -3.545], max: [1.66, 1.64, 3.54], 10: 'ten', 2: 'two' },
  turret: { min: [-0.5, 1.1, -0.9], max: [0.5, 1.6, 0.9] },
  hullCollision: [[0.1, -0], [0.3333333, null]],
  eraPlates: [{ name: 'era_l', at: [1, 1.2, 0.5] }],
  turretRing: { radius: 0.92 },
  rig: { hull: [0, 0, 0] },
};
const seats = (dz) => ({
  crewSeats: [{ crew: 'driver', pelvis: [0, 0.6, 1.9 + dz] }, { crew: 'gunner', pelvis: [0.5, 0.9, -0.3 + dz] }],
  moduleSeats: [{ module: 'ammo', at: [-0.4, 0.7, 0.2 + dz] }],
});
const fits = [{ owner: 'hull', kind: 'era', name: 'era_l', action: 'trim', at: [1, 1.2, 0.5] }];
const oldReseat = (committed, next) => ({ ...unseatedRow(committed), ...next });

for (const plateFits of [fits, []]) {
  const label = plateFits.length ? 'with plate fits' : 'without plate fits';
  const committed = measuredRow(measured, seats(0), () => plateFits);
  const full = measuredRow(measured, seats(0.05), () => plateFits);
  assert.deepEqual(Object.keys(full).slice(-3), plateFits.length ? ['crewSeats', 'moduleSeats', 'plateFits'] : ['rig', 'crewSeats', 'moduleSeats'],
    `${label}: a full measure writes the seats, then the plate fits`);

  // 1. a re-seat is the full measure, byte for byte
  assert.equal(fileOf(reseatedRow(committed, seats(0.05))), fileOf(full), `${label}: a re-seat writes the full measure's bytes`);
  // a re-seat with the committed seats is the committed row (the fit's fixed point is written unchanged)
  assert.equal(fileOf(reseatedRow(committed, seats(0))), fileOf(committed), `${label}: re-seating the same seats changes no byte`);

  // 2. a committed row an older --crew-only wrote out of order comes back in the full measure's order
  const scrambled = { ...unseatedRow(committed), ...seats(0) };
  assert.equal(fileOf(reseatedRow(scrambled, seats(0.05))), fileOf(full), `${label}: an out-of-order committed row is laid out again`);

  // 3. the mutant: the old re-seat appends the seats after plateFits (only a row with plate fits can tell)
  if (plateFits.length) {
    const mutant = oldReseat(committed, seats(0.05));
    assert.deepEqual(mutant, full, 'the mutant row holds equal values');
    assert.notEqual(fileOf(mutant), fileOf(full), 'the old re-seat writes other bytes than the full measure (the stale --check)');
  }
}

// 4. the generator builds its rows only through these two
const generator = readFileSync(new URL('./gen-combat-anatomy.mjs', import.meta.url), 'utf8');
const measureAt = generator.indexOf('measure: (id) =>'), reseatAt = generator.indexOf('reseat: crewOnly ?');
assert.ok(measureAt > 0 && reseatAt > measureAt, 'gen-combat-anatomy hands anatomyRows a measure and a reseat');
assert.match(generator.slice(measureAt, reseatAt), /= measuredRow\(/, 'the full measure builds its row with measuredRow');
assert.match(generator.slice(reseatAt, generator.indexOf('} : null,', reseatAt)), /= reseatedRow\(/,
  'the --crew-only re-seat builds its row with reseatedRow');
assert.doesNotMatch(generator, /\.\.\.seatsFor\(/, 'no row spreads seatsFor() by hand');

console.log('combat-anatomy-reseat selftest: PASS (a --crew-only re-seat writes the full measure\'s bytes; the old re-seat does not)');
