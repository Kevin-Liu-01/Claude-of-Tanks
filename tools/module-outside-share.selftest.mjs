// Every internal module sketch lies mostly inside its armour (267, Main: gen-combat-anatomy reported "N% outside its
// armour" and only warned; the M551's transmission sat 96% under its sloped rear plate). First-party tooling: Kevin B. Liu.
//
// The share is the generator's own (tools/crew-seat-fit.mjs moduleOutsideShares, the `outside` placeModules reports):
// each placeable sketch voxelized against its frame's armour shell, over the authored anatomy finalized against the
// committed row, as gen-combat-anatomy measures it. A sketch with MODULE_OUTSIDE_SHARE_LIMIT or more of its box outside
// fails, except the named carries (fleet-reds-281: moved from this file's KNOWN list to docs/geometry-gate/fleet-carry.json,
// receipt moduleOutsideShare, rows `<module>-<frame> <id>` sized by the share to 3 places): a carried share that grows
// fails, one that falls fails until its row is lowered, and a carried sketch that no longer offends (or no longer exists)
// fails until its row is deleted. Optics are sights on the armour's edge, not internal volumes. A sketch planted wholly above the
// hull roof fails (the control), and the shares equal placeModules' report on one tank. Manual (the fleet suite): it
// finalizes every tank's anatomy.
import assert from 'node:assert/strict';
import { createFleetCarryRows, readFleetCarry } from './fleet-carry.mjs';
import { enableCombatAnatomyMeasurementMode } from '../src/vehicles/combatAnatomyMeasurementMode.ts';

enableCombatAnatomyMeasurementMode();
await import('../src/vehicles/tankFactory.ts');
const { ALL_TANK_IDS, TANK_SPECS } = await import('../src/vehicles/specs.ts');
const { authoredCombatAnatomy, finalizeCombatAnatomy, moduleHitShapes } = await import('../src/vehicles/combatAnatomy.ts');
const { COMBAT_ANATOMY_CALIBRATIONS } = await import('../src/vehicles/combatAnatomyCalibrations.ts');
const { MODULE_OUTSIDE_SHARE_LIMIT, moduleOutsideShares, placeModules } = await import('./crew-seat-fit.mjs');

/** The finalized probe spec of `id` and the options the generator places its modules with. */
function probeOf(id) {
  void TANK_SPECS[id];
  const calibration = COMBAT_ANATOMY_CALIBRATIONS[id];
  const probe = authoredCombatAnatomy(id);
  assert.ok(probe && calibration, `${id}: an authored anatomy and a committed row`);
  finalizeCombatAnatomy(probe, calibration);
  const drawn = new Set((calibration.moduleShapes || []).map((receipt) => `${receipt.module}|${!!receipt.turretLocal}`));
  return { probe, options: { drawn, ring: calibration.turretRing ?? null } };
}
/** The audit (row key prefix) of one internal sketch: its module and frame. */
const auditOf = (row) => `${row.module}-${row.frame}`;
/** The internal sketches of `probe` at or past the limit, as [audit, share] pairs. */
const offendersOf = (probe, options) => moduleOutsideShares(probe, options)
  .filter((row) => row.module !== 'optics' && row.outside >= MODULE_OUTSIDE_SHARE_LIMIT)
  .map((row) => [auditOf(row), row.outside]);

// every (sketch, tank) is measured, so a carried row whose sketch moved inside, or no longer exists, is named
const offenders = new Map(), audits = new Set(Object.keys(readFleetCarry('moduleOutsideShare')).map((key) => key.split(' ')[0]));
for (const id of ALL_TANK_IDS) {
  const { probe, options } = probeOf(id);
  for (const [audit, outside] of offendersOf(probe, options)) offenders.set(`${audit} ${id}`, outside);
  for (const row of moduleOutsideShares(probe, options)) if (row.module !== 'optics') audits.add(auditOf(row));
}
const rows = createFleetCarryRows('moduleOutsideShare', { audits: [...audits] });
for (const audit of audits) for (const id of ALL_TANK_IDS) rows.measure(audit, id);
for (const [key, outside] of offenders) {
  const [audit, id] = key.split(' ');
  rows.fail(audit, id, Object.assign(new assert.AssertionError({ message: `${id}: its ${audit} sketch is `
    + `${(outside * 100).toFixed(1)}% outside its armour (the limit ${MODULE_OUTSIDE_SHARE_LIMIT * 100}%: move the sketch inside)` }),
  { size: +outside.toFixed(3) }));
}
const { carried } = rows.judge();

// the shares are the generator's: equal to placeModules' report, crew-free, on a tank with hull and turret sketches
{
  const { probe, options } = probeOf('m551_sheridan');
  const { report } = placeModules(structuredClone(probe), [], { ...options, hitShapes: moduleHitShapes });
  const listed = (list) => list.map((row) => `${row.module}/${row.frame} ${row.outside}`).sort();
  assert.deepEqual(listed(moduleOutsideShares(probe, options)), listed(report), 'moduleOutsideShares is placeModules\' outside share');
}
// control: a transmission planted a metre above the hull roof is an offender, and no carry excuses it
{
  const { probe, options } = probeOf('m551_sheridan');
  const roof = COMBAT_ANATOMY_CALIBRATIONS.m551_sheridan.hull.max[1];
  const planted = probe.armor.modules.find((box) => box.module === 'transmission' && !box.turretLocal);
  planted.min[1] = roof + 1; planted.max[1] = roof + 1.4;
  delete planted.parts;
  const plantedOffenders = offendersOf(probe, options);
  assert.deepEqual(plantedOffenders.filter(([audit]) => audit === 'transmission-hull').map(([, outside]) => outside), [1],
    'a planted sketch wholly outside the hull is an offender');
  assert.ok(!Object.hasOwn(readFleetCarry('moduleOutsideShare'), 'transmission-hull m551_sheridan'), 'and no carry excuses it');
}
console.log(`module-outside-share.selftest: ${ALL_TANK_IDS.length} tanks, ${offenders.size} internal sketches at or past `
  + `${MODULE_OUTSIDE_SHARE_LIMIT * 100}% outside their armour, all carried at their shares (${carried} rows); a planted sketch fails`);
