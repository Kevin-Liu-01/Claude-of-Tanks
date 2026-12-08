import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {tankDisplayName} from './tankLabels.ts';
import {createTank} from './tankFactory.ts';
import {getSpec,TANK_SPECS} from './specs.ts';
import {applyVehicleSizePolicy,VEHICLE_SIZE_FACTORS} from './vehicleSizePolicy.ts';
import {synchronizeSuppliedSourceCombatMetadata} from './suppliedSourceFleetSpecs.ts';
import {synchronizeSecondWaveXCombatMetadata} from './sourceXSecondWaveSpecs.ts';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';
for(const [id,name] of Object.entries({k21:'K21',cv90105_tml:'CV90105 TML',cv9040c:'CV9040C',cv90_mk4:'CV90 Mk 4',sabra_mk2:'Sabra Mk 2',kf41_lynx:'KF41 Lynx',puma_s1:'Puma S1',ajax:'Ajax',griffin50mm:'Griffin 50 mm',spz_wotan:'SPz Wotan',marder2:'Marder 2'}))assert.equal(tankDisplayName(getSpec(id)),name,`${id}: owner-selected roster identity`);
const before=JSON.parse(readFileSync(new URL('./vehicleSizeBaseline.fixture.json',import.meta.url)));
const near=(a,b,label,tolerance=.00002)=>assert.ok(Math.abs(a-b)<tolerance,`${label}: ${a} != ${b}`);
// f88172442 measurements, taken before the owner's 2026-09-29 size request.
// These cover finished shell stock, pivots, muzzle and load-bearing contact.
// Upiór's baseline is its complete 0857fff5c AFV builder before the 2026-09-30
// enlargement, measured with the current shared factory and no size override.
// 2026-10-08: c6b60311c (main) rebuilt the KF41 Lynx X turret front after these
// measurements; its turret max z is re-measured as the current build / factor.
// 2026-10-16: r4b (f38db33a0) rebuilt the Ares L111A1 as the fleet M2HB receiver (gunMountDark) with a feed chute
// and a flash hider; its gunMount min z and gun x/y extents are re-measured as the current build / factor.
// 2026-10-28 (264): the turret seat (turretSeatRace.ts, 249-252's rollout) stands each seated turret's underside over its
// deck, so turret min y is re-measured as the current build / factor for k21, kf41_lynx, lrmv_lynx, griffin50mm,
// griffin_viper and type100; type100's gunMount x and max y since 233's launcher rebuild (ac9734829b, 3e77e2222a).
// 2026-10-30 (vickers-cr1-262): the Challenger 1 rebuild ends the hull shell at the hull length (the old shell ran 0.4 m
// past the bow), seats the turret over its deck and narrows the gun mount, so challenger1_mk3's hull max z, turret min y
// and gunMount x/y are re-measured as the current build / factor; its dims, pivots, contact and muzzle are unchanged.
// 2026-11-01 (italy-korea-bmp-267): the K21's in-turret cradle box became its real mantlet (jacket, collar, housing with
// the coaxial port) ahead of the turret face, so k21's gunMount box is re-measured as the current build / factor
// (re-measured again after the same lane's round-2 jacket/housing refinement).
// 2026-11-04 (owner: "tbf the k21 turret just neds to be completely redesigined. it just wrong"): the new K21 turret
// (profiles/k21Turret.ts, measured from the source study) is a slab-sided box 2.20 m wide whose rear wall stands at
// z -1.717 and whose raked central panel reaches z 0.799, and its gun mount is the long cradle housing lying in the
// roof channel with the coaxial box and jacket ahead: k21's turret and gunMount boxes are re-measured as the current
// build / factor. The roof (0.646 over the ring) and the seated underside are unchanged, so the turret's height is too.
// Round 3 (blind A/Bs k21turretr269/r269b): round 1's turret (roof 0.646 over the ring) with its mantlet a third
// larger (cradle housing, coaxial box, jacket and collar) so it reads at overview scale: k21's gunMount box is
// re-measured as the current build / factor.
// 2026-11-22 (274, turret-deck-gate-274b 0a971bb934 and fix3): the seat's foot band stands each turret's foot over its
// own hull's swept tops, so the turret's lowest corner rises: type100 and ares_apc's turret min y are re-measured as the
// current build / factor (type100 0.052 -> 0.068 m, ares_apc 0 -> 0.090 m); every other pinned extent is unchanged.
// 2026-11-28 (challenger1-front-280, Kevin's markup on the Mk 1's front wall): the L11A5 now rides in a real mantlet
// between the cheeks, centred on the turret axis (profiles/challenger1XSuppliedGun.ts addMantlet), so challenger1_mk3's
// gunMount box is re-measured as the current build / factor; dims, pivots, contact, muzzle and the turret box are unchanged.
// 2026-12-01 (gun-collar-fleet-280, 36f1d37927): the ARES APC's mouth sits on its L111A1's bore, not the trunnion line,
// so ares_apc's muzzle y is re-measured as the current build / factor (3.078 -> 3.088); x, z and every other extent unchanged.
for(const [id,b] of Object.entries(before)){
 if(id==='upior')continue; // rebuilt turret/course covered by escortModernization.selftest
 const factor=VEHICLE_SIZE_FACTORS[id];
 const spec=getSpec(id);
 for(const key of Object.keys(b.dims))near(spec.dims[key],b.dims[key]*factor,`${id}/${key}`);
 for(const quality of ['high','low']){
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
  const t=createTank(id,null,{proceduralOnly:true,geometryReceipt:true,quality});
  try{
   t.root.updateMatrixWorld(true);
   for(const name of ['rig_hull','rig_turret','rig_gun','rig_recoil'])assert.deepEqual(t.root.getObjectByName(name).scale.toArray(),[1,1,1]);
   for(const [name,box] of Object.entries(b.boxes)){
    const mesh=t.root.getObjectByName(name);assert.ok(mesh,`${id}/${name}`);mesh.geometry.computeBoundingBox();
    for(const side of ['min','max'])mesh.geometry.boundingBox[side].toArray().forEach((v,k)=>near(v,box[side][k]*factor,`${id}/${quality}/${name}/${side}/${k}`,quality==='low'?.015:.00002));
   }
   for(const [name,key] of [['rig_turret','turret'],['rig_gun','gun']])t.root.getObjectByName(name).position.toArray().forEach((v,k)=>near(v,b[key][k]*factor,`${id}/${key}/${k}`));
   // 2026-10-04 (aa5fdca05): the published track run is read off the drawn band, not the profile's pinned flat run the
   // f88172442 fixture measured, so its length and centre follow the spec's published contact (the combat anatomy's
   // 4-decimal receipt of this build); the band's width and floor still scale with the size factor.
   for(const key of ['halfWidM','bottomYM'])near(t.contactGeom[key],b.contact[key]*factor,`${id}/contact/${key}`);
   for(const key of ['halfLenM','zCenterM'])near(t.contactGeom[key],spec.armor.trackContact[key],`${id}/contact/${key} (published)`,.00006);
   t.gunMuzzleWorld(new THREE.Vector3()).toArray().forEach((v,k)=>near(v,b.muzzle[k]*factor,`${id}/muzzle/${k}`));
   const yaw=t.root.getObjectByName('rig_turret'),pitch=t.root.getObjectByName('rig_gun');
   for(const angle of [-Math.PI/2,Math.PI/2,Math.PI]){
    yaw.rotation.y=angle;pitch.rotation.x=-.1;t.root.updateMatrixWorld(true);
    const mouth=t.gunMuzzleWorld(new THREE.Vector3());assert.ok(mouth.toArray().every(Number.isFinite));
    for(let i=0;i<(spec.gun.launcherMuzzles?.length??0);i++){
     const declared=spec.gun.launcherMuzzles[i],owner=declared.frame==='turret'?yaw:pitch;
     const expected=owner.localToWorld(new THREE.Vector3(declared.x,declared.y,declared.z));
     assert.ok(t.gunMuzzleWorld(new THREE.Vector3(),i,true).distanceTo(expected)<.00001,`${id}: launcher ${i} follows the resized tube`);
    }
   }
   t.resetForGaragePresentation();assert.deepEqual(t.root.scale.toArray(),[1,1,1]);
  }finally{t.dispose();}
 }
}
const dims=JSON.stringify(Object.keys(VEHICLE_SIZE_FACTORS).map(id=>getSpec(id).dims));
applyVehicleSizePolicy(TANK_SPECS);
assert.equal(JSON.stringify(Object.keys(VEHICLE_SIZE_FACTORS).map(id=>getSpec(id).dims)),dims);
const installed=Object.fromEntries(Object.keys(VEHICLE_SIZE_FACTORS).map(id=>[id,JSON.stringify([getSpec(id).armor,getSpec(id).gun.launcherMuzzles])]));
for(let i=0;i<2;i++){
 synchronizeSuppliedSourceCombatMetadata();synchronizeSecondWaveXCombatMetadata();
 for(const id of Object.keys(VEHICLE_SIZE_FACTORS))assert.equal(JSON.stringify([getSpec(id).armor,getSpec(id).gun.launcherMuzzles]),installed[id],`${id}: donor refresh preserves the installed frame`);
}
await import('./fleetFactory.ts');
for(const id of Object.keys(VEHICLE_SIZE_FACTORS))assert.equal(JSON.stringify([getSpec(id).armor,getSpec(id).gun.launcherMuzzles]),installed[id],`${id}: both entry points preserve installed dimensions`);
console.log('vehicleSize: retained resize fixtures, high/low stock, articulation, launch exits and idempotence pass');
