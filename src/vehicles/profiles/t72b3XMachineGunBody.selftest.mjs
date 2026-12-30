// The T-64BV1's roof NSVT (t72b3X.ts machineGun; t64bvK1.ts builds the whole B3). Until roof-guns-292 (Kevin, 2026-12-30:
// "do the rest") this receipt pinned the traced low-poly gun by its measured faces; the gun is now the fleet's crew NSVT on a
// real pintle, and what must hold is what it kept: the traced bore line, trunnion, muzzle plane and aft rest bearing, an
// open 12.7 mm bore, and its owners. What it gained is pinned too: a fixed bracket on the cupola carries the turning fork.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createTank} from '../tankFactory.ts';
import { near } from '../../../tools/receipt-kit.test-support.mjs';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';
const BORE=[-.6155,2.5855],TRUNNION_Z=-1.1445,MUZZLE_Z=-2.20266;
const under=(o,a)=>{for(let p=o;p;p=p.parent)if(p===a)return true;return false;};
const meshesOf=(root)=>{const out=[];root.traverseVisible(m=>{if(m.isMesh&&!m.userData.shadowOnly)out.push(m);});return out;};
const cast=(meshes,from,dir,far)=>new THREE.Raycaster(new THREE.Vector3(...from),new THREE.Vector3(...dir),0,far).intersectObjects(meshes,false)[0];
for(const quality of ['high','low']){
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
  const tank=createTank('t64bv1',null,{quality,proceduralOnly:true,geometryReceipt:true,batchStatic:false});
  try{
    tank.root.updateMatrixWorld(true);
    const station=tank.root.getObjectByName('t72b3XRoofNsvt'),pitch=station.getObjectByName('auxiliaryWeaponPitch');
    const turret=tank.root.getObjectByName('rig_turret'),own=meshesOf(station),gun=own.filter(m=>under(m,pitch));
    assert.ok(under(station,turret),`${quality}: the station rides the turret`);
    assert.ok(gun.length&&gun.length<own.length,`${quality}: the gun pitches in a fork that only turns`);
    const pivot=pitch.getWorldPosition(new THREE.Vector3()),axis=new THREE.Vector3(0,0,1).transformDirection(pitch.matrixWorld);
    near(pivot.x,BORE[0],1e-4,'bore line x');near(pivot.y,BORE[1],1e-4,'bore line y');near(pivot.z,TRUNNION_Z,1e-4,'trunnion');
    near(axis.z,-1,1e-6,'rests facing aft');
    // the muzzle plane and the open bore behind it
    const box=new THREE.Box3();for(const m of gun)box.expandByObject(m,true);
    near(box.min.z,MUZZLE_Z,.004,`${quality}: muzzle plane`);
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4,h=cast(gun,[BORE[0]+.004*Math.cos(a),BORE[1]+.004*Math.sin(a),MUZZLE_Z-.1],[0,0,1],.6);
      assert.ok(!h||h.point.z>MUZZLE_Z+.05,`${quality}: the 12.7 mm bore is open at the muzzle`);
    }
    // a solid barrel and receiver along the bore, outward wound
    for(const z of [-2.1,-1.8,-1.5,-1.2,-1.0]){
      const h=cast(gun,[BORE[0],3,z],[0,-1,0],1);
      assert.ok(h&&h.point.y>BORE[1]+.008&&h.point.y<BORE[1]+.12&&h.face.normal.clone().transformDirection(h.object.matrixWorld).y>.3,`${quality}: gun stock over the bore at z ${z}`);
    }
    // the fork stands on fixed turret stock: directly under its turning head there is no gap down to the cupola
    const fork=own.filter(m=>!under(m,pitch)),fixed=meshesOf(turret).filter(m=>!under(m,station));
    const low=new THREE.Box3();for(const m of fork)low.expandByObject(m,true);
    const foot=cast(fixed,[BORE[0],low.min.y+.06,TRUNNION_Z],[0,-1,0],.5);
    assert.ok(foot&&foot.point.y>=low.min.y-.001,`${quality}: the pintle reaches into the fork's head (${foot?.point.y} vs ${low.min.y})`);
    // owners: the main gun's recoil leaves it alone, the turret carries it, its own traverse and elevation move the muzzle
    const tip=()=>pitch.localToWorld(new THREE.Vector3(0,0,1.05816)),rest=tip();
    tank.root.getObjectByName('rig_recoil').position.z=-.15;tank.root.updateMatrixWorld(true);
    near(rest.distanceTo(tip()),0,1e-9,'main gun recoil does not drag the roof gun');
    pitch.rotation.x=-.5;tank.root.updateMatrixWorld(true);assert.ok(tip().y>rest.y+.4,'elevation raises the muzzle');pitch.rotation.x=0;
    turret.rotation.y=.3;tank.root.updateMatrixWorld(true);assert.ok(rest.distanceTo(tip())>.4,'the turret carries the roof gun round');
  }finally{tank.dispose();}
}
console.log('t72b3XMachineGunBody (the T-64BV1 roof NSVT): bore, trunnion, muzzle, aft rest, open bore, fork on its pintle and owners pass at both tiers');
