import type * as THREE from 'three';
import { KIT } from './kit.ts';
import { sourceMachineGun } from './sourceMachineGun.ts';
import { MG_CLASSES, addPintleBarrel, createPintleLayout } from '../machineGunGeometry.ts';
import { ammunitionBox, ammunitionCarrier, cartridgeBelt, chainGunBarrel, chainGunReceiver, feedChute, openCradle, sightHead,
 slewPedestal, slewYoke, slopedCowl, type StationSink, type StationSlot } from './remoteCannonStation.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';
type Point=readonly[number,number,number];
type Slot=Parameters<ReturnType<typeof sourceMachineGun>['add']>[0];
const SLOTS:Readonly<Record<StationSlot,Slot>>={steel:'turretDark',paint:'turretDetail',drab:'turretAmmo',rounds:'turretRounds',glass:'turretGlass'};

/** The looks the field stations take: the Leclerc's cowled gun on a short faceted pedestal, or the Leopards' open cradle on
 *  a round riser. */
type StationLook='cowl'|'open';

/** Functional independent yaw/pitch station: a bolted slew base, a yoke with its elevation drive, the gun in its cradle,
 * a linked feed from an issue ammunition box, and a hooded day and thermal sight. The parts are
 * remoteCannonStation.ts's; the seat, pivot, muzzle, calibre and scale are this station's own. */
export function addFieldRoofWeapon(P:TankBuilderPort,seat:Point,caliber:12.7|30,name:string,mastLift=0,scale=1,
 look:StationLook='open'):void{
 const [x,b,z]=seat,y=b+.59+mastLift,tip=caliber===30?1.10:.91,q=Boolean(P.q);
 const g=sourceMachineGun(P,[0,0,0],{name,caliberMm:caliber,yaw:seat,pivot:[x,y,z],muzzle:[x,y,z+tip]});
 // one mesh a material and stage: the parts are gathered in the gun's own frame, then handed over merged
 const stock=new Map<Slot,THREE.BufferGeometry[]>();
 const add:StationSink=(slot,geometry,px=0,py=0,pz=0,rx=0,ry=0,rz=0)=>{
  const key=SLOTS[slot],part=KIT.xform(KIT.xform(geometry,px,py,pz,rx,ry,rz),x,y,z);
  stock.set(key,[...stock.get(key)??[],part]);
 };
 const file=(stage:'yaw'|'pitch'):void=>{
  g.stage(stage);
  for(const [slot,parts]of stock)g.add(slot,KIT.mergeAll(parts),0,0,0);
  stock.clear();
 };
 // 2026-10-11 (fleet-weapons lane, round 3b; wave 348's critics on the Leopard 2A7V: the station "perched on a thin stick
 // high above the roof ... reads as a box on a pole rather than a seated station"): a lifted station stands on a broad
 // riser from the roof to the yoke. The lift itself stays the owner's (6763d7cc0).
 const head=-.350,half=.4235,cradle=.200;
 slewPedestal(add,q,{foot:-(.59+mastLift),head,riser:mastLift>0});
 slewYoke(add,q,{head,half,drive:1,cradle});
 file('yaw');
 if(look==='cowl')slopedCowl(add,q,-1);else openCradle(add,q);
 if(caliber===30){
  if(look==='open')chainGunReceiver(add,q,-1,-.27,.26);
  chainGunBarrel(add,q,{root:look==='cowl'?.375:.335,tip,r:.034,bore:caliber/2000});
 } else {
  // the 12.7 mm gun is the fleet's NSV-family barrel (gas cylinder and block, flash hider) from the crosshead to the muzzle
  const front=.33,sink={add(){}};
  chainGunReceiver(add,q,-1,-.27,.26);
  const probe=createPintleLayout({cls:'nsvt',scale:1,remote:true,ammo:false,mount:'external-cradle'},sink);
  const barrelLength=tip-front-.10*probe.s-MG_CLASSES.nsvt.flashL*probe.s-.011;
  const layout=createPintleLayout({cls:'nsvt',scale:1,remote:true,ammo:false,mount:'external-cradle',barrelLength},{
   add(slot:string,geometry:THREE.BufferGeometry,px=0,py=0,pz=0,rx=0,ry=0,rz=0){
    if(slot!=='shadow')add('steel',KIT.xform(geometry,px,py,pz,rx,ry,rz),0,-probe.trunY,front-probe.trunZ);
   },
  });
  addPintleBarrel(layout);
 }
 // (round 4's critics: station ammunition boxes "camo-painted instead of issue drab": the box and its lid are issue drab)
 const can={x:-.670,y:.054,z:-.10,w:.232,h:.306,d:.380,out:-1}as const;
 ammunitionBox(add,q,can);
 ammunitionCarrier(add,q,-1,half+.012,-can.x-can.w/2+.004,can.h,can.d,can.z);
 if(look==='cowl')cartridgeBelt(add,q,[[-.612,.210],[-.592,.272],[-.470,.300],[-.300,.248],[-.158,.098]],can.z);
 else feedChute(add,q,[[-.612,.212],[-.588,.262],[-.470,.280],[-.270,.215],[-.120,.070]],can.z);
 sightHead(add,q,{x:.287,y:.190,z:.030,w:.160,h:.250,d:look==='cowl'?.260:.310,inner:-1,cradleX:.150,hood:look==='cowl'?.060:.110});
 file('pitch');
 const station=g.finish();
 station.scale.setScalar(scale);
 station.userData.fieldWeaponScale=scale;
 // Field kit, not reconstructed source: audits that witness a hull's source
 // surfaces skip it (src/vehicles/fieldKitSurface.test-support.mjs).
 station.userData.fieldKitStation=true;
}
