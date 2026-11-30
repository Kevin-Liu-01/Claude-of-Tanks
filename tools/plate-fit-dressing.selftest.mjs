// A camouflage suit is never a layer's part (leo2a7-cheeks-fenders-280; Main's ruling (a)). The plate fit
// (hitbox-fit-census-lib.mjs plateFitReceipts) read a suit's net and garnish as drawn build: leo2a5's
// turret_chevron_L_upper_2 was fitted onto a plane through its turret faces and 12 grid hits on its turret leaves, where
// the leo2a5dk, the same turret without the net, dropped it, and the suited ids below had their skirts and screens
// measured against the cloth hanging over them. visibleTriangles now carries a dressing mask (suitDressing.ts
// isSuitDressing, the one suit-cloth rule the marking seats and the impact decals share) and the fit leaves it out of its
// distance, support, stock and backing. Read on the ids the fleet regen moved:
//  1. with the suit = without it: each id's receipts with its suit drawn are exactly those with the suit hidden;
//  2. reverted control: the mask cleared (the old fit) moves a plate on every one of them;
//  3. planted control: the suit's meshes retagged as parts (no longer dressing) move the same plates the same way;
//  4. the mask is the suit: isSuitDressing holds for a suit's own <id>_ghillie_<owner>_net / _leaves draws, each
//     nonArmor, and for nothing else; the merged open-lattice buckets (leo2_revolution's slat lattice, nonArmor
//     open-lattice too) stay drawn stock, so a build with only those has an empty mask.
import assert from 'node:assert/strict';
import { enableCombatAnatomyMeasurementMode } from '../src/vehicles/combatAnatomyMeasurementMode.ts';
import { betweenBuilds } from './build-loop-yield.mjs';

// the fit reads the authored anatomy as the generator does (tools/gen-combat-anatomy.mjs plateFitsFor)
enableCombatAnatomyMeasurementMode();
const { createTank } = await import('../src/vehicles/tankFactory.ts');
const { applyEraPlateReceipts, authoredCombatAnatomy, finalizeCombatAnatomy } = await import('../src/vehicles/combatAnatomy.ts');
const { FLEET_GROUP_BY_ID } = await import('../src/vehicles/fleetManifest.ts');
const { isSuitDressing } = await import('../src/vehicles/suitDressing.ts');
const { plateFitReceipts, visibleTriangles } = await import('./hitbox-fit-census-lib.mjs');
const { rigidHullFrame, rigidTurretFrame } = await import('./rigid-hull-frame.mjs');
const { isOpenLatticeMesh } = await import('./standard-continuity-policy.mjs');

/** The ids whose plate fits the dressing rule moved (the 280 fleet regen), and a plate each must move on. */
const MOVED = Object.freeze({
  type90a: 'skirt_R', leo2_revolution: 'skirt_heavy_R', leo2a7v: 'skirt_rear_R', leo2a5: 'skirt_rear_R', cv90: 'skirt_R',
  t90am: 'skirt_rubber_L', type96b: 'turret_stowage_screen_R',
});
const SUIT_MESH = /_ghillie_(?:hull|turret|gun)_(?:net|leaves)$/;

const build = (id) => {
  const tank = createTank(id, null, { proceduralOnly: true, geometryReceipt: true });
  rigidHullFrame(tank, id);
  rigidTurretFrame(tank);
  tank.root.updateMatrixWorld(true);
  return tank;
};
const anatomy = async (id) => {
  const { COMBAT_ANATOMY_CALIBRATIONS } = await import(`../src/vehicles/combatAnatomyGroups/${FLEET_GROUP_BY_ID[id]}.generated.ts`);
  const { plateFits, ...row } = COMBAT_ANATOMY_CALIBRATIONS[id];
  void plateFits;
  return () => {
    const probe = authoredCombatAnatomy(id);
    finalizeCombatAnatomy(probe, row);
    applyEraPlateReceipts(probe.armor, row.eraPlates);
    return probe.armor;
  };
};
const meshes = (tank, keep) => { const out = []; tank.root.traverse((o) => { if (o.isMesh && keep(o)) out.push(o); }); return out; };
const byName = (fits) => new Map(fits.map((fit) => [fit.name, fit]));
const flagged = (T) => T.dressing.reduce((sum, flag) => sum + flag, 0);

const report = [];
for (const [id, plate] of Object.entries(MOVED)) {
  const armor = await anatomy(id);
  const tank = build(id);
  // 4. the mask is the suit
  const suit = meshes(tank, isSuitDressing);
  assert.ok(suit.length > 0, `${id}: wears a suit`);
  for (const mesh of suit) {
    assert.match(mesh.name, SUIT_MESH, `${id}: ${mesh.name} reads as suit dressing but is not a suit's net or garnish`);
    assert.equal(mesh.userData.combatHitboxRole, 'nonArmor', `${id}: ${mesh.name} is suit cloth tagged as armour`);
  }
  for (const mesh of meshes(tank, (o) => SUIT_MESH.test(o.name))) assert.ok(isSuitDressing(mesh), `${id}: ${mesh.name} escapes the dressing rule`);
  const T = visibleTriangles(tank.root);
  assert.ok(flagged(T) > 0, `${id}: its drawn suit is masked`);
  const fixed = plateFitReceipts(armor(), T);
  // 2. reverted control: the old fit, the suit counted as drawn build
  const reverted = plateFitReceipts(armor(), Object.assign(Float64Array.from(T), { gear: T.gear, dressing: new Uint8Array(T.dressing.length) }));
  assert.notDeepEqual(byName(reverted).get(plate), byName(fixed).get(plate),
    `${id}: the reverted control (the suit counted as layer support) leaves ${plate} where the fix puts it`);
  // 3. planted control: the suit retagged as a part is no longer dressing, and the fit reads it as the old fit did
  const tags = suit.map((mesh) => ({ ...mesh.userData }));
  for (const mesh of suit) { mesh.userData.continuityRole = 'surface'; mesh.userData.combatHitboxRole = 'armor'; }
  const planted = visibleTriangles(tank.root);
  assert.equal(flagged(planted), 0, `${id}: the retagged suit is not dressing`);
  assert.deepEqual(plateFitReceipts(armor(), planted), reverted, `${id}: the suit retagged as a part moves its plates as the reverted control does`);
  suit.forEach((mesh, k) => { mesh.userData = tags[k]; });
  // 1. with the suit = without it
  for (const mesh of suit) mesh.visible = false;
  const bare = visibleTriangles(tank.root);
  assert.equal(flagged(bare), 0, `${id}: the hidden suit leaves no dressing`);
  assert.deepEqual(fixed, plateFitReceipts(armor(), bare), `${id}: its plate fits with its suit drawn are not those without it`);
  if (id === 'leo2_revolution') {
    // the merged lattice buckets, nonArmor open-lattice like the suit, are drawn stock: none masked once the suit is gone
    const lattice = meshes(tank, (o) => isOpenLatticeMesh(o) && o.visible && !SUIT_MESH.test(o.name));
    assert.ok(lattice.some((o) => o.userData.combatHitboxRole === 'nonArmor'), `${id}: draws merged open-lattice buckets`);
    assert.ok(lattice.every((o) => !isSuitDressing(o)), `${id}: a merged lattice bucket reads as suit dressing`);
    report.push(`${id}: ${lattice.length} merged lattice draws unmasked`);
  }
  const moved = fixed.filter((fit) => JSON.stringify(fit) !== JSON.stringify(byName(reverted).get(fit.name))).length;
  report.push(`${id} ${suit.length} suit draws, ${flagged(T)} masked, ${moved} plate(s) moved`);
  tank.dispose();
  await betweenBuilds();
}
console.log(`plate-fit-dressing.selftest: a camouflage suit is never a layer's part (${report.join('; ')})`);
