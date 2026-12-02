// The dispose-ownership fleet audit's own controls (battle-growth-281; the whole fleet runs it in fleetPassDefault).
// - a clean build passes: every geometry it drew ends with the vehicle (the two Challengers whose profile-made stations
//   stranded theirs: the Challenger 2's pintle MG, the Challenger 3 TD RWS's remote M2 and sight);
// - planted: a part made after the build began and left out of the vehicle's disposables fails, naming the part;
// - planted: a geometry made before the build (shared stock) in the tree fails, naming it.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from './tankFactory.ts';
import { createDisposeOwnershipAudit } from './disposeOwnershipAudit.test-support.mjs';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';

const BUILD = { proceduralOnly: true, geometryReceipt: true };
const shared = new THREE.BoxGeometry(1, 1, 1);
const audit = createDisposeOwnershipAudit();
for (const id of ['challenger2', 'challenger3_td_rws']) {
  audit.check(id, createTank(id, null, BUILD));
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
}

// a part the build makes and lists nowhere (the shape of the Challenger 2's pintle before 281)
{
  const tank = createTank('challenger2', null, BUILD);
  const loose = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.6, 12), new THREE.MeshBasicMaterial());
  loose.name = 'plantedLoosePart';
  tank.root.add(loose);
  assert.throws(() => audit.check('challenger2', tank), /1 of \d+ built geometries outlive the vehicle's dispose \(plantedLoosePart\)/,
    'planted: a built part left out of the disposables fails');
}
// shared stock in the tree (made before the build)
{
  const tank = createTank('challenger2', null, BUILD);
  const stock = new THREE.Mesh(shared, new THREE.MeshBasicMaterial());
  stock.name = 'plantedSharedStock';
  tank.root.add(stock);
  assert.throws(() => audit.check('challenger2', tank), /1 geometries in its tree were made before its build \(plantedSharedStock\)/,
    'planted: shared stock in a vehicle tree fails');
}
audit.finish();
console.log('disposeOwnershipAudit.selftest: the two Challengers end every geometry they draw; a loose part and shared stock in the tree each fail');
