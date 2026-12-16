// south-africa-modern-285 (Kevin's pick, 2026-12-14: "TTD 120 + TTD 140 + Mk 2 GT-9"): the production TTD with the 120 mm
// GT6 (ttd_120) and its 140 mm step (ttd_140), both paper, on the TTD's own build (profiles/ttd.ts marks '120' and '140').
// Each is South Africa's, on the Loggim line after the Olifant Mk 2, its gun's calibre and length drawn at its muzzle
// station at both qualities, its field kit and net drawn (Kevin: "a lot more equipment and tank decorations and camo
// netting"); the 140's autoloader bustle, cheek modules and three-man crew in its armour. Control: the demonstrator
// ('105', ttd) builds none of it and keeps its 275 receipt, so the marks cannot leak into it.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from '../tankFactory.ts';
import { getSpec } from '../specs.ts';
import { ensureInteriorFills } from '../interiorFills.ts';
import { nodeForVehicle } from '../../techTree/trees.ts';
import { displayTier } from '../../techTree/tiers.ts';
import { TTD_DATUMS, ttdMarkDatums } from './ttd.ts';
import { TTD_140_BUSTLE_EXTENSION_M, TTD_140_CHEEK_MODULE_M, ttdTurretFor } from '../ttdArmor.ts';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

const MARKS = {
  ttd_120: { mark: '120', caliber: 120, calibres: 50, crew: 4, line: 'loggim', parent: 'olifant_mk2_gt9', mg: 'ttd120CommanderMag' },
  ttd_140: { mark: '140', caliber: 140, calibres: 46, crew: 3, line: 'loggim', parent: 'ttd_120', mg: 'ttd140CommanderMag' },
};
await ensureInteriorFills([...Object.keys(MARKS), 'ttd']);

const build = (id, quality) => createTank(id, null, { proceduralOnly: true, geometryReceipt: true, quality, camoSeed: 4242 });
/** Names of every object under the root (the fittings and the suit name their groups). */
const names = (root) => { const out = new Set(); root.traverse((o) => { if (o.name) out.add(o.name); }); return out; };

// the datums: the 120's 50-calibre GT6 4.70 m ahead of its trunnion, the 140's 46-calibre 5.00 m on a bustle 0.55 m longer
assert.equal(ttdTurretFor('105'), TTD_DATUMS.turret, 'the demonstrator keeps its own turret datums object');
assert.equal(ttdTurretFor('120').barrelM, 4.70);
assert.equal(ttdTurretFor('140').barrelM, 5.00);
assert.ok(Math.abs(ttdTurretFor('140').rearRoofZ - (TTD_DATUMS.turret.rearRoofZ - TTD_140_BUSTLE_EXTENSION_M)) < 1e-9, 'the 140\'s longer bustle');
assert.throws(() => ttdTurretFor('125'), /unknown mark/, 'an unknown mark throws');

for (const [id, row] of Object.entries(MARKS)) {
  const spec = getSpec(id);
  assert.equal(spec.nation, 'South Africa', `${id}: South Africa's`);
  assert.equal(spec.role, 'mbt', `${id}: a main battle tank`);
  assert.equal(spec.gun.caliberMm, row.caliber, `${id}: the ${row.caliber} mm GT6`);
  assert.ok(spec.gun.shells.every((shell) => shell.caliberMm === row.caliber), `${id}: every round is ${row.caliber} mm`);
  assert.equal(spec.enginePowerHp, 1234, `${id}: the TTD's 1,234 hp`);
  assert.equal(spec.armor.crew.length, row.crew, `${id}: ${row.crew} crew`);
  assert.equal(spec.armor.crew.some((c) => c.crew === 'loader'), row.crew === 4, `${id}: a loader only with four crew`);
  const node = nodeForVehicle(id);
  assert.equal(node?.tree.id, 'south_africa', `${id}: drawn in the South Africa tree`);
  assert.equal(node.node.line, row.line, `${id}: on the Loggim line`);
  assert.equal(node.node.parents.join(), row.parent, `${id}: researched from ${row.parent} alone`);
  assert.equal(displayTier(id), node.node.tier, `${id}: the shown tier is its column`);
  const muzzle = ttdMarkDatums(row.mark).muzzleHullZ;
  for (const quality of ['high', 'low']) {
    await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
    const tank = build(id, quality);
    try {
      tank.root.updateMatrixWorld(true);
      const t = tank.root.getObjectByName('rig_turret')?.userData.ttdTurretReceipt;
      let gunReceipt = null;
      tank.root.traverse((o) => { if (!gunReceipt && o.userData?.ttdGunReceipt) gunReceipt = o.userData.ttdGunReceipt; });
      assert.equal(t?.mark, row.mark, `${id} ${quality}: its mark's turret receipt`);
      assert.deepEqual([gunReceipt?.caliberMm, gunReceipt?.calibres, gunReceipt?.boreEvacuator], [row.caliber, row.calibres, true],
        `${id} ${quality}: the GT6's calibre, length and bore evacuator`);
      assert.deepEqual([t.bustleBasket, t.rolledNet, t.commanderMG, t.trialsNumber], [true, true, 'mag', null],
        `${id} ${quality}: the field kit (basket, rolled net, commander's MAG), no trials number`);
      assert.deepEqual([t.autoloader, t.cheekModules], [row.mark === '140', row.mark === '140'], `${id} ${quality}: the 140's autoloader and modules`);
      const box = new THREE.Box3().setFromObject(tank.root);
      // the gun at rest: the build's front is its muzzle
      assert.ok(Math.abs(box.max.z - muzzle) <= muzzle * 0.01, `${id} ${quality}: the muzzle at ${muzzle.toFixed(2)} m (drawn ${box.max.z.toFixed(3)})`);
      const n = names(tank.root);
      assert.ok(n.has(row.mg), `${id} ${quality}: the commander's MAG drawn`);
    } finally {
      tank.dispose?.();
    }
  }
}

// the 140's armour: its cheek plates on the modules' faces, the magazine in the bustle
{
  const plates = getSpec('ttd_140').armor.turretPlates;
  const cheek = plates.find((p) => p.name === 'turret_cheek_R');
  const base = getSpec('ttd').armor.turretPlates.find((p) => p.name === 'turret_cheek_R');
  assert.ok(cheek.keMm > base.keMm, 'the 140\'s cheek modules raise the cheeks\' protection');
  // the magazine as the module seat fit places it (crewSeatGroups): in the turret, reaching into the 0.55 m the 140's
  // bustle runs past the 105's, as its autoloader (the hull magazine beside the driver its one ammoRack); the TTD and
  // the 120 keep their rounds in the hull and no autoloader
  const bustleRack = (id) => getSpec(id).armor.modules.some((m) => m.module === 'autoloader' && m.turretLocal
    && m.min[2] < ttdTurretFor('105').rearFootZ);
  const ammoRacks = (id) => getSpec(id).armor.modules.filter((m) => m.module === 'ammoRack');
  assert.ok(bustleRack('ttd_140'), 'the 140\'s autoloader magazine in its bustle');
  assert.ok(!bustleRack('ttd') && !bustleRack('ttd_120'), 'the TTD and the 120 keep no rounds in the bustle (control)');
  for (const id of ['ttd', 'ttd_120', 'ttd_140']) {
    assert.equal(ammoRacks(id).length, 1, `${id}: one ammoRack, the hull magazine`);
    assert.ok(!ammoRacks(id)[0].turretLocal, `${id}: its ammoRack in the hull`);
  }
  assert.ok(TTD_140_CHEEK_MODULE_M > 0.2);
}

// control: the demonstrator builds none of the production kit and keeps its 275 receipt
{
  await betweenBuilds();
  const tank = build('ttd', 'low');
  try {
    const t = tank.root.getObjectByName('rig_turret').userData.ttdTurretReceipt;
    assert.deepEqual([t.revision, t.trialsNumber, t.mark], ['ttd-275-own', 'TTD 001 M', undefined], 'the TTD keeps its demonstrator receipt');
    const n = names(tank.root);
    assert.ok(!n.has('ttd120CommanderMag') && !n.has('ttd140CommanderMag'), 'the TTD carries no production commander\'s MAG');
  } finally { tank.dispose?.(); }
}
console.log('ttdMarks.selftest: the TTD 120 and TTD 140 at both qualities on their marks, kit, nets, tree and armour; the TTD untouched');
