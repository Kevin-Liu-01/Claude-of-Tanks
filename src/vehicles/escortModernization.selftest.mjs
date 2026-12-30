import assert from 'node:assert/strict';
import {Vector3,Mesh,MeshBasicMaterial,DoubleSide,Raycaster} from 'three';
import {createTank} from './tankFactory.ts';
import {getSpec} from './specs.ts';
import {ESCORT_FIELD_KITS} from './escortFieldKitLayout.ts';
import {VEHICLE_SIZE_FACTORS} from './vehicleSizePolicy.ts';
import {traceTank,tankPoseFromState} from '../sim/armor.ts';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';
const mat=new MeshBasicMaterial({side:DoubleSide}),ray=new Raycaster();
const pose=tankPoseFromState({pos:new Vector3(),yaw:0,visualPitch:0,visualRoll:0,turretYaw:0,gunPitch:0});
for(const quality of ['high','low'])for(const [id,c] of Object.entries(ESCORT_FIELD_KITS)){
 await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
 const spec=getSpec(id),f=VEHICLE_SIZE_FACTORS[id]??1,t=createTank(id,null,{quality,geometryReceipt:true,proceduralOnly:true,batchStatic:false});
 const proxies=[];
 try{
  t.root.updateMatrixWorld(true);
  t.root.traverse(o=>{if(o.isMesh&&o.name==='hullExternalArmor'){const m=new Mesh(o.geometry,mat);m.updateMatrixWorld(true);proxies.push(m);}});
  const plates=spec.armor.hullPlates.filter(p=>p.surfaceGroup?.startsWith('escort:fieldKit:'));
  assert.equal(new Set(plates.map(p=>p.name.replace(/_\d+$/,''))).size,c.panels*2,'every cassette retains finite armor on both sides');
  for(const p of plates){
   const verts=p.verts.map(v=>new Vector3(...v)),center=verts.reduce((a,b)=>a.add(b),new Vector3()).multiplyScalar(1/3);
   const normal=verts[1].clone().sub(verts[0]).cross(verts[2].clone().sub(verts[0])).normalize();
   ray.set(center.clone().addScaledVector(normal,.006),normal.clone().negate());ray.near=0;ray.far=.012;
   assert(ray.intersectObjects(proxies).some(h=>h.point.distanceTo(center)<1e-4),`${id}/${quality}/${p.name}: finite armor follows the rendered cassette`);
  }
  const kitHits=(a,b)=>traceTank(new Vector3(...a),new Vector3(...b),pose,spec.armor)
   .filter(h=>h.kind==='plate'&&h.plate.surfaceGroup?.startsWith('escort:fieldKit:'));
  for(const side of [-1,1])for(let i=0;i<c.panels;i++){
   const z=(c.rear+(i+.5)*(c.front-c.rear)/c.panels)*f;
   assert.equal(kitHits([side*(c.outer+.3)*f,(c.hem+.2)*f,z],[side*(c.inner+.01)*f,(c.hem+.2)*f,z]).length,1,`${id}: side panel absorbs once`);
   assert.equal(kitHits([side*(c.outer+.3)*f,(c.hem-.1)*f,z],[side*(c.inner+.01)*f,(c.hem-.1)*f,z]).length,0,`${id}: cage air never becomes invisible armor`);
  }
  if(id==='pl01_105'){
   // Independent hull drawing datums: the add-on roof must share the native
   // upper-glacis plane, including real hit stock in the formerly square corner.
   const roof=z=>1.975+(z-1.30)*(1.46-1.975)/(3.425-1.30);
   for(const mesh of proxies){
    const p=mesh.geometry.getAttribute('position');
    for(let i=0;i<p.count;i++){
     const x=Math.abs(p.getX(i))/f,y=p.getY(i)/f,z=p.getZ(i)/f;
     if(x<1.869||x>2.081||z<1.38)continue;
     assert(y<=roof(z)+1e-5,'front side armor cannot protrude above the glacis plane');
    }
   }
   for(const side of [-1,1])for(const z of [1.70,2.30,2.90]){
    const hit=(y)=>kitHits([side*2.38*f,y*f,z*f],[side*1.88*f,y*f,z*f]);
    assert.equal(hit(roof(z)+.055).length,0,'chopped upper corner remains real empty space');
    assert.equal(hit(roof(z)-.15).length,1,'sloped cassette retains its lower protection');
   }
   const cage=[];t.root.traverse(o=>{if(o.isMesh&&o.name==='hullOpenLattice')cage.push(o)});
   assert(cage.length>0);
   for(const mesh of cage){const p=mesh.geometry.getAttribute('position');for(let i=0;i<p.count;i++){
    const y=p.getY(i)/f,z=p.getZ(i)/f;
    if(y<.50)assert(z<2.65,'bottom of front cage is raked back from the idler nose');
   }}
  }
  if(id==='upior'){
   // 292: the gun shield's plate lies on the cheeks' slope with the donor mantlet's strengths and lifts with the gun
   const shield=spec.armor.turretPlates.find(p=>p.name==='mantlet');
   assert.deepEqual([shield.physicalMm,shield.keMm,shield.ceMm,shield.gunFollow],[50,90,130,true],'upior: the gun shield plate');
   const turret=t.root.getObjectByName('rig_turret'),gun=t.root.getObjectByName('rig_gun');
   // 284 (Kevin 12-14: the running gear made 0.30 m taller) the ring rode at 1.94 (was 1.64); 285 (Kevin 12-17: the
   // track run a quarter lower, then 5% taller twice: 1.20 -> 0.992 m) it rides the run's top down to 1.732
   assert(Math.abs(turret.position.y-1.732*f)<1e-5,'turret ring on the 0.992 m track run');
   // 284 (upior-hull-284, Kevin 12-14): the Spike box rides two arms off the redesigned turret's left shell
   const mouth=spec.gun.launcherMuzzles[0];assert.deepEqual([mouth.x,mouth.y,mouth.z],[1.27*f,.40*f,.83*f]);
   // 286 (Kevin 12-14: Upior 8 Spikes + 2700 hp + twin cell): the second cell .22 under the first
   const low=spec.gun.launcherMuzzles[1];assert.deepEqual([low.x,low.y,low.z],[1.27*f,.18*f,.83*f]);
   const stock=[];turret.traverse(o=>{if(o.isMesh&&!/Fill|Proxy|Shadow|gun/i.test(o.name)){
    const m=new Mesh(o.geometry,mat);m.updateMatrixWorld(true);stock.push(m);
   }});
   ray.set(new Vector3(mouth.x,mouth.y,mouth.z+.01),new Vector3(0,0,-1));ray.near=0;ray.far=.9*f;
   // (264: the owner's launch-tube standard, 233 ce18a5030c: the Spike cell is a 45 cm dark bore with a sealed end, so
   // the first stock behind the mouth is that terminal, at least 45 cm (sized) deep, never a cap at the mouth)
   const deep=ray.intersectObjects(stock)[0];
   assert.ok(deep&&deep.distance-.01>=.45*f,`launcher has a real deep mouth, not a capped tube (${deep?.distance})`);
   for(const yaw of [-1.4,0,1.4]){
    turret.rotation.y=yaw;gun.rotation.x=-.2;t.root.updateMatrixWorld(true);
    const expected=turret.localToWorld(new Vector3(mouth.x,mouth.y,mouth.z));
    assert(t.gunMuzzleWorld(new Vector3(),0,true).distanceTo(expected)<1e-5,'missile launches from its independently owned side pod');
   }
   // 284: the redesigned hull's running gear (profiles/upiorHull.ts): six 0.31 m wheels, front sprocket
   const gear=t.root.getObjectByName('rig_hull').userData.runningGearReceipts.at(-1);
   assert.equal(gear.wheelZs.length,6);assert.equal(gear.wheelR,.31);assert.equal(gear.trackW,.44);
  }
 }finally{t.dispose();}
}
mat.dispose();console.log('escortModernization: high/low finite cassette armor, open cage air, raised Upior turret and open articulated missile tube PASS');
