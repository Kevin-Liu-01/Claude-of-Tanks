import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from '../tankFactory.ts';
import '../sourceXFleetSpecs.ts';
import { registerProfiledBuilders } from '../tankFactoryCore.ts';
import { K2_X_PROFILES } from './k2X.ts';
import { near } from '../../../tools/receipt-kit.test-support.mjs';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

registerProfiledBuilders({ k2_black_panther: K2_X_PROFILES.k2_black_panther.build });
const top=(root,x,z)=>new THREE.Raycaster(new THREE.Vector3(x,5,z),
  new THREE.Vector3(0,-1,0),0,6).intersectObject(root,true)[0]?.point.y;

for(const quality of ['high','low']) {
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
  const tank=createTank('k2_black_panther',null,{proceduralOnly:true,geometryReceipt:true,quality});
  try {
    tank.root.updateMatrixWorld(true);
    const mount=tank.root.getObjectByName('gunMount');
    assert.ok(mount?.isMesh);
    // Independently sampled canonical source planes. Bounding-box agreement
    // alone allowed a 28 cm excess above the previous flat forward face.
    // r280 (k2-mantlet-light-280): the hood's rear run is the turret-fixed light cover (turretDetail) on the same top
    // line; z 1.668..1.748 is its elevation-clearance slot ahead of the gun-slaved light box, so the 1.7 station moved
    // back onto the line at 1.55.
    const cover=[];
    tank.root.getObjectByName('rig_turret').traverse((o)=>{ if(o.isMesh&&o.name==='turretDetail') cover.push(o); });
    const hood=(x,z)=>new THREE.Raycaster(new THREE.Vector3(x,5,z),new THREE.Vector3(0,-1,0),0,6)
      .intersectObjects([mount,...cover],true)[0]?.point.y;
    for(const [z,y] of [[1.4,2.47436],[1.55,2.50345],[1.9,2.52989],
      [2.1,2.51604],[2.2,2.40483],[2.3,2.19385],[2.36,2.05666]]) {
      near(hood(-.25,z),y,.002,`${quality}: mantlet/hood station ${z}`);
    }
    near(top(mount,.2,2.2),2.36023,.002,`${quality}: optic opening has a real lower floor`);
    assert.ok(top(mount,-.25,2.2)-top(mount,.2,2.2)>.04,
      `${quality}: asymmetric hood cutout remains physically open`);
    const ray=new THREE.Raycaster(new THREE.Vector3(.2112,2.43173,2.5),
      new THREE.Vector3(0,0,-1),0,1);
    const hit=ray.intersectObject(tank.root.getObjectByName('rig_gun'),true)[0];
    near(hit?.point.z,2.123,.002,`${quality}: recessed glass is visible beyond the hood nose`);
    assert.equal(hit?.object.name,'gunMountGlass',`${quality}: window is not occluded by a dark filler box`);
    near(top(tank.root.getObjectByName('hullDetail'),.323,2.07),1.5433,.004,
      `${quality}: driver's vision bank is seated on +X`);
    near(top(tank.root.getObjectByName('hullDetail'),-.65,2.4),1.4436,.004,
      `${quality}: port service plate follows the glacis plane`);
    const pivot=tank.root.getObjectByName('rig_gun');
    assert.ok(mount.parent === pivot,`${quality}: shaped armor moves with the actual trunnion`);
  } finally {tank.dispose();}
}
console.log('k2XDetail: measured mantlet slopes, real optic cavity/glazing and source-seated hull fittings pass in both LODs');
