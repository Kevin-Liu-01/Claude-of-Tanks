// The Warrior's hull shell is level across its tub (warrior-fix-284; Main WF3). The redesigned band (uk.ts) hangs at
// ±1.65 m with its underside at 1.21 m, over a tub whose walls stand at ±0.95 m on a 0.564 m belly. A slice's one
// convex cell (tools/gen-combat-anatomy.mjs convexCell, 26 support directions) kept only the left belly corner: the
// belly's corners tie straight down and lose both down-diagonals to the band's corners, so the shell's floor ran from
// the left corner up to the right band (0.57 m at x -0.9, 1.02 m at x +0.9) and the fuel and ammunition sketches
// stood half outside it. HULL_LATERAL_CUTS gives the tub and each band their own cells.
//
// For the FV510 and its MILAN, finalized against the committed row as gen-combat-anatomy measures them, the armour
// column's floor at x = -0.9 and x = +0.9 differs by at most 1 cm in every slice between the bow's and the stern's.
// Control: the same rows with their hull cells sheared 0.25 m of rise per metre of x (an affine lean, so each cell
// stays convex) fail.
import assert from 'node:assert/strict';
import { enableCombatAnatomyMeasurementMode } from '../combatAnatomyMeasurementMode.ts';

enableCombatAnatomyMeasurementMode();
await import('../tankFactory.ts');
const { TANK_SPECS } = await import('../specs.ts');
const { authoredCombatAnatomy, finalizeCombatAnatomy } = await import('../combatAnatomy.ts');
const { COMBAT_ANATOMY_CALIBRATIONS } = await import('../combatAnatomyCalibrations.ts');
const { crewArmour } = await import('../../../tools/crew-seat-fit.mjs');

const IDS = ['fv510', 'fv510_milan'];
const PROBE_X = 0.9;
const LEVEL_M = 0.01;

/** The floor (lowest armour y) of the hull column at (x, z), or null where the column is empty. */
function floorAt(shell, x, z) {
  const column = shell.column(x, z, 0);
  return column?.length ? Math.min(...column.map(([lo]) => lo)) : null;
}

/** Per slice between the bow's and the stern's: [z, floor at -x, floor at +x], for `id` finalized against `row`. */
function slicesOf(id, row) {
  void TANK_SPECS[id];
  const probe = authoredCombatAnatomy(id);
  assert.ok(probe, `${id}: an authored anatomy`);
  finalizeCombatAnatomy(probe, row);
  const shell = crewArmour(probe.armor, 'hull');
  // the mid slices: spans whose two ends both meet a neighbouring slice (each band's bow and stern cells end alone)
  const key = (z) => z.toFixed(3);
  const starts = new Set(row.hullCollision.map((cell) => key(cell.min[2])));
  const ends = new Set(row.hullCollision.map((cell) => key(cell.max[2])));
  const spans = [...new Map(row.hullCollision
    .filter((cell) => ends.has(key(cell.min[2])) && starts.has(key(cell.max[2])))
    .map((cell) => [key(cell.min[2]), [cell.min[2], cell.max[2]]])).values()].sort((a, b) => a[0] - b[0]);
  assert.ok(spans.length >= 5, `${id}: ${spans.length} mid hull slices`);
  return spans.map(([z0, z1]) => {
    const z = (z0 + z1) / 2;
    return [z, floorAt(shell, -PROBE_X, z), floorAt(shell, PROBE_X, z)];
  });
}

/** The slices of `rows` whose floors at ±x are missing or more than LEVEL_M apart. */
const tilted = (rows) => rows.filter(([, left, right]) => left === null || right === null || Math.abs(left - right) > LEVEL_M);

for (const id of IDS) {
  const row = COMBAT_ANATOMY_CALIBRATIONS[id];
  assert.ok(row?.hullCollision?.length, `${id}: a committed row with hull cells`);
  const rows = slicesOf(id, row);
  assert.deepEqual(tilted(rows), [], `${id}: the hull floor is level across the tub at x = ±${PROBE_X} m`
    + ` (z, floor -x, floor +x): ${JSON.stringify(rows.map((r) => r.map((v) => v?.toFixed(3))))}`);
  // control: the hull cells leaned 0.25 m per metre of x
  const leaned = structuredClone(row);
  for (const cell of leaned.hullCollision) {
    for (const v of cell.vertices) v[1] += 0.25 * v[0];
    cell.min[1] = Math.min(...cell.vertices.map((v) => v[1]));
    cell.max[1] = Math.max(...cell.vertices.map((v) => v[1]));
  }
  assert.ok(tilted(slicesOf(id, leaned)).length > 0, `${id}: a leaned hull floor fails`);
}
console.log(`warriorShellSymmetry.selftest: ${IDS.join(', ')}: the hull floor at x = ±${PROBE_X} m within ${LEVEL_M * 100} cm in every`
  + ' mid slice; a leaned floor fails');
