import { beginAuxiliaryStation } from './auxiliaryStation.ts';
import { antennaPart } from './antennaPart.ts';
import { markSmokeTube } from '../vehicleAuxiliaryGeometry.ts';
// Four independently authored September 2026 owner-reference reconstructions.
// Source assets are quarantined comparison inputs only. Every runtime surface
// below is an original solid primitive, not a source contour or mesh buffer.
import * as THREE from 'three';
import { KIT } from './kit.ts';
import { sectionSolid, type SolidSection } from './sectionSolid.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { t90SourcePressedFaceLayers } from '../nationWheelConstructions.ts';
import { markEraHitFaces, markEraFurniture as eraFurniture } from './eraHitFaces.ts';
import { addT90MFenders, addT90MInnerSidePlates, addT90MRearDrums } from './t90MXHullEnds.ts';
import { addT90MEngineDeck } from './t90MXEngineDeck.ts';
import { addT90ARwsBracket } from './t90AXRwsBracket.ts';
import { addT90AGun } from './t90AXGun.ts';
import { addT90MRwsHousing } from './t90MXRwsHousing.ts';
import { addT90ASmokeTubes } from './t90AXSmoke.ts';
import { addT90VRearGuards } from './t90VXRearGuards.ts';
import { addT90VFrontGuard } from './t90VXFrontGuards.ts';
import {feedChute,type StationSink} from './remoteCannonStation.ts';
import {armouredCase,boltedPlate,bolts,liftingEye,opticEyes,railCradle,ringPoints,roofHatch,serviceHatch,sightWindow,trunnionArms} from './remoteGunStation.ts';
import {bevelled,cutPlate,facePlate,turned,turnedX,turnedY,type XY,type XYZ} from './stationHardware.ts';
import {bucketSink,placed,stationSink} from './stationSlots.ts';
import { sourceMachineGun } from './sourceMachineGun.ts';
import { addPintleBarrel, addPintleFeed, addPintleReceiver, createPintleLayout, MG_AMMO_CAN_SLOT, MG_CARTRIDGE_SLOT, MG_CLASSES,
  MG_TRUE_SCALE_FLOOR } from '../machineGunGeometry.ts';
import { moldedBox, roundBar, sweptTube } from '../accessoryPrimitives.ts';
import { addT90SMRearBasket } from './t90SMXRearBasket.ts';
import { stowagePart } from './stowagePart.ts';
import { STOWAGE_KIT_IDS } from '../stowagePacker.ts';
import { addT90ARearGuard } from './t90AXRearGuard.ts';
import { addT90AXFenderClosures, addT90AXFrontGuard } from './t90AXFenderClosures.ts';
import { addT90SMEngineDeck, smEngineDeckSupportRoof } from './t90SMXEngineDeck.ts';
import { smHullTub } from './t90SMXHullTub.ts';
import { addT90SMTowCable } from './t90SMXTowCable.ts';
import { addT90SMFenderShoulders } from './t90SMXFenderShoulders.ts';
import { addT90SMFrontEra } from './t90SMXFrontEra.ts';
import { addT90SMGunSaddles } from './t90SMXGunSaddles.ts';
import { addT90SMSmoke } from './t90SMXSmoke.ts';
import { addT90SMRwsBase } from './t90SMXRwsBase.ts';
import { addT90SMLeftLauncherShelf, t90SMLeftCarrierRoof, t90SMLeftCarrierBreakpoints } from './t90SMXLauncherShelf.ts';
import { addT90SMRightLauncherBracket } from './t90SMXRightLauncherBracket.ts';
import { addT90SMLeftSmokeMounts } from './t90SMXLeftSmokeMounts.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';
import { addShtoraEyes } from './shtora.ts';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import { libraryStationGun } from './libraryRoofMg.ts';

const { box, cylX, cylZ, torus } = KIT;
const cylY=(radius:number,height:number,segments=24): THREE.BufferGeometry => KIT.cylY(radius,radius,height,segments);
type V3 = readonly [number, number, number];
type Station = readonly [number, number, number, number];
type Datum = { yaw: V3; gun: V3; muzzle: number; roof: number; height: number };
const A: Datum = { yaw: [.010,1.468,-.0039], gun: [.005,1.8174,1.30], muzzle: 6.2642, roof: 2.2049, height: 2.8266 };
const V: Datum = { yaw: [0,1.416,.298], gun: [0,1.7287,1.34], muzzle: 6.5964, roof: 2.2595, height: 3.8069 };
const M: Datum = { yaw: [.018092,1.336748,-.104459], gun: [.001973,1.608251,1.140604], muzzle: 6.2542, roof: 2.0309, height: 2.9739 };
const S: Datum = { yaw: [.008,1.532,.359], gun: [.001,1.90309,1.56], muzzle: 7.0399, roof: 2.2893, height: 3.1501 };

export const T90_X_DATUMS = Object.freeze({
  t90a: { ...A, widthM: 3.78, hullLengthM: 6.86, exteriorHullLengthM: 7.9922, overallLengthM: 10.4586 },
  t90a_vladimir: { ...V, widthM: 3.78, hullLengthM: 6.86, exteriorHullLengthM: 8.1115, overallLengthM: 10.7863 },
  t90m: { ...M, widthM: 3.78, hullLengthM: 6.86, exteriorHullLengthM: 7.8329, overallLengthM: 10.3513 },
  t90sm: { ...S, widthM: 3.78, hullLengthM: 6.86, exteriorHullLengthM: 8.0598, overallLengthM: 11.1371 },
});

function frame(P: TankBuilderPort, d: Datum): void {
  P.hullG.position.set(0,0,0);
  P.turretG.position.set(...d.yaw);
  P.gunG.position.set(d.gun[0]-d.yaw[0],d.gun[1]-d.yaw[1],d.gun[2]-d.yaw[2]);
  P.muzzleZ = d.muzzle-d.gun[2];
  P.topY = d.height-d.yaw[1];
}

function sourceWheelFaces(P: TankBuilderPort,r:number,halfWidth:number,zScale:number): void {
  // The T-90 X pressed face is the Russia MBT wheel construction (nationWheelConstructions.ts, owner 2026-09-22).
  for(const layer of t90SourcePressedFaceLayers(r,halfWidth,zScale))
    P.gear?.addRoadWheelLayer(layer.geometry,layer.paint==='dark'?P.mats.dark:P.mats.wheels,{outset:layer.outset,name:layer.name,appearanceRole:layer.role});
}

function hullStation([z,half,roof,keel]: Station): SolidSection {
  const bevel = Math.min(.11,(roof-keel)*.2);
  return { z, ring: [
    [-half+.075,keel],[half-.075,keel],[half,keel+bevel],
    [half,roof-bevel],[half-.018,roof],[-half+.018,roof],
    [-half,roof-bevel],[-half,keel+bevel],
  ] };
}

function shellStation(d: Datum,[z,half,roof,chin]: Station): SolidSection {
  const depth=roof-chin,lower=Math.min(.16,depth*.27);
  const transition=Math.min(1,Math.max(0,(z+.12)/.627));
  const upper=d===M?Math.min(depth*.60,.060+transition*.116):Math.min(.23,depth*.39);
  const crown=Math.max(.035,d===M?(z<=-.12?half-.20:.94-transition*.44):half-Math.min(.24,half*.28));
  // Modern castings neck into a circular bearing footprint. Their maximum
  // shoulder width is not the width of the underside at the same station.
  const ringFoot=d===S&&chin<1.59;
  const footHalf=ringFoot?Math.min(half-.055,Math.sqrt(Math.max(.002,.95*.95-(z-d.yaw[2])**2))):half-.055;
  return { z:z-d.yaw[2],ring:[
    [-footHalf-d.yaw[0],chin-d.yaw[1]],[footHalf-d.yaw[0],chin-d.yaw[1]],
    [half-d.yaw[0],chin+lower-d.yaw[1]],[half-d.yaw[0],roof-upper-d.yaw[1]],
    [crown-d.yaw[0],roof-d.yaw[1]],[-crown-d.yaw[0],roof-d.yaw[1]],
    [-half-d.yaw[0],roof-upper-d.yaw[1]],[-half-d.yaw[0],chin+lower-d.yaw[1]],
  ] };
}

function hullSolid(stations: readonly Station[]): THREE.BufferGeometry {
  return sectionSolid(stations.map(hullStation));
}

function turretSolid(d: Datum,stations: readonly Station[]): THREE.BufferGeometry {
  return sectionSolid(stations.map(s=>shellStation(d,s)));
}

function forkedFore(P: TankBuilderPort,d: Datum,stations: readonly Station[],opening: number): void {
  for(const side of [-1,1]) {
    const sections=stations.map(station=>{
      const full=shellStation(d,station),r=full.ring;
      const inner=side*opening-d.yaw[0];
      const profile=side>0?[ [inner,r[1][1]],r[1],r[2],r[3],r[4],[inner,r[4][1]] ]:
        [r[0],[inner,r[0][1]],[inner,r[5][1]],r[5],r[6],r[7]];
      return {z:full.z,ring:profile as readonly (readonly [number,number])[]};
    });
    P.add('turret',sectionSolid(sections));
  }
}

function onTurret(P: TankBuilderPort,d: Datum,bucket: string,g: THREE.BufferGeometry,
  x: number,y: number,z: number,rx=0,ry=0,rz=0): void {
  P.addEquipment(bucket,g,x-d.yaw[0],y-d.yaw[1],z-d.yaw[2],rx,ry,rz);
}

function ring(P: TankBuilderPort,_d: Datum,r: number): void {
  // the ring collar reaches the turret floor (it stood 42 mm below it)
  P.add('turret',cylY(r,.13,48),0,.053,0);
}

function barrel(P: TankBuilderPort,d: Datum,r: number,evacZ: number,evacLength: number): void {
  const len=d.muzzle-d.gun[2];
  KIT.buildGun(P,{len,r,baseR:r*1.36,sleeve:false,collar:false});
  // Independently measured thermal sleeve spans and long Soviet evacuator.
  const spans: readonly (readonly [number,number,number])[] = [
    [.20,.94,r*1.19],[1.01,evacZ-d.gun[2]-.48,r*1.10],
    [evacZ-d.gun[2]+evacLength*.5,len-.22,r*1.035],
  ];
  for(const [start,end,radius] of spans) {
    if(end<=start)continue;
    P.add('gun',cylZ(radius,end-start,28),0,0,(start+end)/2);
    for(const z of [start,end])P.add('gun',cylZ(radius*1.055,.026,28),0,0,z);
  }
  P.add('gun',cylZ(d===M?.11216:r*1.26,evacLength,28),0,0,evacZ-d.gun[2]);
  P.add('gun',box(.055,.055,.12),0,r+.019,len-.18);
}

function mantlet(P: TankBuilderPort,d: Datum,width: number,front: number,back: number): void {
  if(d===V) { vMantlet(P);return; }
  const sections=[
    {z:back-d.gun[2],ring:[[-width*.46,-.22],[width*.46,-.22],[width*.50,.18],[-width*.50,.18]] as const},
    {z:front-d.gun[2],ring:[[-width*.35,-.15],[width*.35,-.15],[width*.40,.14],[-width*.40,.14]] as const},
  ];
  P.add('gunMount',sectionSolid(sections));
  P.add('gunMount',cylX(.245,width,28),0,-.015,-.05);
  P.addGunExtra(cylZ(.15,.08,24),0,0,front-d.gun[2]+.03);
  if(d===M)mGunBoot(P);
  if(d===S)smGunBoot(P);
}

function smGunBoot(P:TankBuilderPort):void {
  // Source misc_b has a canted, asymmetric upper cradle cover and a
  // separate narrow sight housing above it. These pitch with the cradle;
  // they are not recoil-mounted barrel furniture or a filled muzzle.
  const rows:readonly(readonly[number,number,number,number])[]=[
    [1.328,1.950,2.198,.30],[1.500,1.950,2.211,.30],
    [1.730,1.750,2.112,.30],[1.900,1.790,2.0762,.30],
    [2.140,1.810,2.0278,.28],[2.205,1.810,2.0249,.235],
  ];
  P.add('gunMount',sectionSolid(rows.map(([z,low,high,half]):SolidSection=>{
    const left=-half,right=half+.085,inner=high-.007;
    const ring:readonly(readonly[number,number])[]=[
      [left,low],[left+.007,low],[left+.007,inner-.014],[-.08,inner],[.04,inner],
      [right-.007,inner-.014],[right-.007,low],[right,low],[right,high-.014],
      [.04,high],[-.08,high],[left,high-.014],
    ];
    return {z:z-S.gun[2],ring:ring.map(([x,y])=>[x-S.gun[0],y-S.gun[1]] as const)};
  })));
  const x=-.028627,z=1.76018;
  for(const side of [-1,1])P.addEquipment('gunMount',box(.006,.10056,.32794),
    x+side*.04723-S.gun[0],2.15649-S.gun[1],z-S.gun[2]);
  for(const y of [2.10921,2.20377])P.addEquipment('gunMount',box(.10046,.006,.32794),
    x-S.gun[0],y-S.gun[1],z-S.gun[2]);
  P.addEquipment('gunMount',box(.09446,.09456,.006),x-S.gun[0],2.15649-S.gun[1],1.59921-S.gun[2]);
  P.addEquipment('gunMount',box(.09446,.036,.006),x-S.gun[0],2.18877-S.gun[1],1.92115-S.gun[2]);
  P.addEquipment('gunMount',box(.09,.062,.004),x-S.gun[0],2.13817-S.gun[1],1.91747-S.gun[2]);
}

function mGunBoot(P:TankBuilderPort):void {
  // Source canvas covers a longer pitching cradle than the steel trunnion.
  // Original positive U-section cloth skins keep the underside and forward
  // barrel aperture open; they do not fill a rectangular bounding volume.
  // Owner 2026-09-16 ("fix this green mantlet on the t90am"): the Proryv's cradle cover is painted with
  // the vehicle scheme like the turret around it, not left in bare olive canvas — 'gunMount' paint.
  const rows:readonly(readonly[number,number,number,number,number])[]=[
    [.987,-.4149,.3123,1.969,1.982],[1.140,-.4149,.3123,1.421,1.926],
    [1.450,-.4149,.3188,1.4865,1.830],[1.800,-.4149,.3187,1.583,1.718],
  ];
  const sections=rows.map(([z,left,right,low,high]):SolidSection=>({z:z-M.gun[2],ring:[
    [left-M.gun[0],low-M.gun[1]],[left+.007-M.gun[0],low-M.gun[1]],
    [left+.007-M.gun[0],high-.007-M.gun[1]],[right-.007-M.gun[0],high-.007-M.gun[1]],
    [right-.007-M.gun[0],low-M.gun[1]],[right-M.gun[0],low-M.gun[1]],
    [right-M.gun[0],high-M.gun[1]],[left-M.gun[0],high-M.gun[1]],
  ]}));
  P.add('gunMount',sectionSolid(sections));
  for(const side of [-1,1]) {
    const flap:readonly(readonly[number,number,number,number])[]=side<0?
      [[1.800,-.4149,1.583,1.718],[1.950,-.2404,1.6265,1.671],[2.005,-.131,1.641,1.654]]:
      [[1.800,.3187,1.5846,1.718],[1.950,.1854,1.6272,1.671],[2.005,.115,1.641,1.654]];
    P.add('gunMount',sectionSolid(flap.map(([z,outer,low,high]):SolidSection=>{
      const left=Math.min(outer,side*.097),right=Math.max(outer,side*.097);
      return {z:z-M.gun[2],ring:[[left-M.gun[0],low-M.gun[1]],[right-M.gun[0],low-M.gun[1]],
        [right-M.gun[0],high-M.gun[1]],[left-M.gun[0],high-M.gun[1]]]};
    })));
  }
}

function vMantlet(P:TankBuilderPort):void {
  // Canvas boot: a rounded inflated rear collar, tucked shoulder and long
  // circular front cuff. The independently measured station envelope is
  // markedly different from the old triangular steel mantlet approximation.
  const rows:readonly(readonly[number,number,number,number])[]=[
    [1.115,.282,1.514,2.062],[1.230,.329,1.491,2.086],
    [1.370,.298,1.473,2.051],[1.512,.199,1.559,1.954],[1.713,.150,1.579,1.876],
  ];
  const sections=rows.map(([z,r,low,high],station):SolidSection=>({z:z-V.gun[2],ring:Array.from({length:24},(_,i)=>{
    const a=i*Math.PI/12,fold=1+(station===0||station===4?0:.012*Math.cos(a*6+station*.7));
    return [Math.cos(a)*r*fold,(low+high)/2+Math.sin(a)*(high-low)/2*fold-V.gun[1]] as const;
  })}));
  P.add('gunMountCanvasSkin',sectionSolid(sections));
  P.add('gunMount',cylZ(.199,.040,32),0,1.754-V.gun[1],1.514-V.gun[2]); // centred in x like its boot (gun-collar-fleet-280)
  P.add('gunMount',cylZ(.151,.026,32),0,0,1.707-V.gun[2]);
}

// 267 (Main 2026-10-31): the drums, their straps, bands, clasps and caps, each drum's cradle arm and its fuel hose are
// stowage (stowagePart.ts); the arm's bracket on the hull's rear deck (z -3.35) stays body.
function fuelDrums(P: TankBuilderPort,rearZ: number,y: number,r: number,length: number,spacing: number,
  strapWidth=.025,zScale=1,strapRatio=.39): void {
  for(const side of [-1,1]) {
    const x=side*spacing,z=rearZ+r*zScale;
    P.addEquipment('hullDetail',stowagePart(cylX(r,length,32).scale(1,1,zScale)),x,y,z);
    for(const offset of [-length*strapRatio,length*strapRatio]) {
      P.addEquipment('hullDark',stowagePart(cylX(r+.007,strapWidth,32).scale(1,1,zScale)),x+offset,y,z);
      P.addEquipment('hullDetail',stowagePart(cylX(r*.96,.029,32).scale(1,1,zScale)),x+offset+Math.sign(offset)*.018,y,z);
      P.addEquipment('hullDetail',stowagePart(box(strapWidth+.012,.034,.062)),x+offset,y+r+.015,z+.033);
    }
    P.addEquipment('hullDetail',stowagePart(cylX(r*.16,length+.014,12)),x,y,z);
    P.addEquipment('hullDetail',stowagePart(box(.11,.09,.60)),x,y-.23,z+.22,-.22);
    P.addEquipment('hullDark',box(.095,.10,.21),x,y-.18,-3.35);
    const hose=new THREE.CatmullRomCurve3([
      new THREE.Vector3(x,y+r*.55,z+.11),new THREE.Vector3(x*.55,y+r*.7,z+.4),
      new THREE.Vector3(x*.5,1.39,-3.19),
    ]);
    P.addEquipment('hullDark',stowagePart(new THREE.TubeGeometry(hose,12,.018,6,false)));
  }
}

function engineDeck(P: TankBuilderPort,y: number,rear: number,width: number): void {
  for(const side of [-1,1]) {
    const x=side*width*.25;
    P.addEquipment('hullDark',box(width*.46,.025,1.13),x,y,rear+.69);
    for(let i=0;i<15;i++)P.addEquipment('hullDetail',box(width*.445,.023,.025),x,y+.02,rear+.18+i*.071);
    P.addEquipment('hullDetail',box(width*.465,.02,.035),x,y+.024,rear+.10);
    P.addEquipment('hullDetail',box(width*.465,.02,.035),x,y+.024,rear+1.29);
    P.addEquipment('hullDetail',box(.18,.045,.04),side*.82,y+.034,rear+.2);
  }
  P.addEquipment('hullDetail',box(1.52,.08,.30),0,y+.04,rear+1.38);
}

/** A glacis headlight's seat in the builder frame: its housing's axis at (±x, y, z), and the hull plate under it,
 * plateY at z, falling `fall` metres per metre forward. The bracket stands on that plate from 45 mm behind z to
 * `footFront` ahead of it. */
type GlacisLamp = readonly [x: number, y: number, z: number, plateY: number, fall: number, footFront?: number];

function bowGear(P: TankBuilderPort,y: number,z: number,modern: boolean,lamp: GlacisLamp,driverY=modern?1.54:1.50,driverZ=1.81,sourceM=false,finalBowStrip=true): void {
  // 273 (lamps lane; photographs in docs/references/tanks/t90-family.md "Front lights"): every T-90 carries one lamp a
  // side on the upper glacis near its corner, in a guard, standing on the glacis. The cluster hung at the nose's top
  // edge on every build (65-340 mm of air under it; the SM's 420 mm ahead of its Relikt cover). Each build now seats it
  // where its glacis carries it: the housing's rear rim rests on the top stock and a bracket under it runs down to the
  // hull plate, through the Relikt cover where there is one, so it still stands when the cover is spent.
  const [lx,ly,lz,plateY,fall,footFront=.045]=lamp;
  const plate=(at: number): number => plateY-fall*(at-lz)-.002;
  for(const side of [-1,1]) {
    P.snapGroup('t90-headlight',()=>{
      P.addEquipment('hullDark',cylZ(.09,.10,14),side*lx,ly,lz);
      P.addEquipment('hullGlass',markVehicleNightLens(cylZ(.066,.015,16), 'headlight'),side*lx,ly,lz+.057);
      P.addEquipment('hullDetail',box(.27,.028,.28),side*lx,ly+.115,lz-.018,-.12);
      // the guard's posts stand on the housing's face (they stood 24 mm clear of it, outside its rim)
      for(const dx of [-.07,.07])P.addEquipment('hullDetail',cylY(.013,.16,8),side*lx+dx,ly+.034,lz+.06);
      // the bracket: 90 mm wide, from 2 mm into the plate to 13 mm up into the housing's underside
      const x0=side*lx-.045,x1=side*lx+.045,top=ly-.077;
      P.addEquipment('hullDetail',sectionSolid([lz-.045,lz+footFront].map((at): SolidSection =>
        ({z:at,ring:[[x0,plate(at)],[x1,plate(at)],[x1,top],[x0,top]]}))));
    },{reachM:.12});
    // the tow hook and its block are seated on the nose (on the SM they stood 128 mm ahead of it)
    P.snapGroup('t90-tow-hook',()=>{
      P.addEquipment('hullDetail',torus(.055,.020,12,6),side*.79,.64,z+.02);
      P.addEquipment('hullDetail',box(.07,.08,.10),side*.79,.64,z-.05);
    },{reachM:.15});
  }
  if(sourceM)mDriverHatch(P);
  else {
    P.addHatch('hull',box(.64,.045,.49),0,driverY,driverZ);
    for(const x of [-.18,0,.18]) {
      P.addEquipment('hullDark',box(.145,.046,.09),x,driverY+.04,driverZ+.17);
      P.addEquipment('hullGlass',box(.115,.026,.008),x,driverY+.042,driverZ+.218);
    }
  }
  if(finalBowStrip) {
    // the strip is seated on the bow and its bolt heads sit in its face (they stood 4 mm proud of it)
    P.snapGroup('t90-bow-strip',()=>{
      P.addEquipment('hullDark',box(1.88,.055,.06),0,y-.08,z-.10);
      for(let i=0;i<7;i++)P.addEquipment('hullDetail',cylZ(.019,.012,8),-.79+i*.264,y-.08,z-.072);
    },{reachM:.05});
  }
}

function mDriverHatch(P: TankBuilderPort): void {
  P.addHatch('hull',box(.5211,.0158,.385),.002,1.3456,1.6383);
  P.addEquipment('hullDetail',box(.0458,.0697,.0479),-.4032,1.3555,1.6859);
  P.addEquipment('hullDark',box(.1597,.0611,.0485),.002,1.3264,1.911);
  P.addEquipment('hullGlass',box(.133,.026,.008),.002,1.337,1.936);
  // the two pads lie on the hatch leaf (they stood 19 mm above it)
  P.addEquipment('hullDetail',box(.070,.0165,.1089),.182,1.3608,1.6948);
  P.addEquipment('hullDetail',box(.0977,.0165,.0434),-.0928,1.3608,1.748);
}

function fenders(P: TankBuilderPort,tag: string,half: number,top: number): void {
  for(const side of [-1,1]) {
    const inner=1.08,outer=half;
    // A supported longitudinal mudguard skin, above the actual shoe course.
    P.add('hull',box(outer-inner,.06,5.72),side*(outer+inner)/2,top-.03,-.18);
    addT90VFrontGuard(P, side, `${tag}-bow`);
    P.addEquipment('hullDetail',box(.035,.065,5.88),side*(half-.04),top+.019,-.17);
    for(const z of [-2.80,-1.53,-.28,.99,2.20]) {
      P.addEquipment('hullDetail',box(.69,.023,.038),side*1.42,top+.022,z);
      P.addEquipment('hullDetail',torus(.031,.010,10,6),side*(half-.08),top+.04,z,Math.PI/2);
    }
  }
}

function aFenders(P: TankBuilderPort): void {
  for(const side of [-1,1]) {
    P.add('hull',box(.595,.025,6.495),side*1.395,1.289,.053);
    P.add('hull',box(.148,.027,3.054),side*1.754,1.247,1.657);
    addT90AXFrontGuard(P,side);
    addT90ARearGuard(P,side);
    for(const z of [-2.80,-1.53,-.28,.99,2.20])P.addEquipment('hullDetail',box(.59,.022,.035),side*1.39,1.319,z);
  }
}

function classicSkirts(P: TankBuilderPort,tag: string,roof: number,rear: number,front: number): void {
  for(const side of [-1,1]) {
    if(tag==='kontakt5-source-a')aHangingSkirts(P,side);
    else {
      const hem:HemSpan[]=[];
      for(let i=0;i<6;i++) {
        const z0=rear+i*(front-rear)/6,z1=rear+(i+1)*(front-rear)/6-.014;
        const top=roof-Math.max(0,z0-1.5)*.105,low=.733;
        P.add('hull',box(.032,top-low,z1-z0),side*1.812,(top+low)/2,(z0+z1)/2);
        P.addEquipment('hullDetail',box(.026,.042,.14),side*1.834,top-.043,(z0+z1)/2);
        hem.push([z0,z1,()=>1.812,low,.016]);
      }
      rubberHem(P,side,hem);
    }
    // Three distinct forward Kontakt-5 heavy side modules, not full-length ERA.
    for(let i=0;i<3;i++) {
      const z=.98+i*.735,high=roof+.11-Math.max(0,z-1.4)*.12;
      if(tag==='kontakt5-source-a') { aSideArmor(P,side,i);continue; }
      bindEra(P,'skirt',side,()=>{
        // (267, S3) a K-5 box with its lid's edges chamfered, not a plain slab: same footprint, plate and outer face
        P.addExternalArmor('hull',eraHitFaces(sideContainer(side,1.825,1.880,high-.49,high,z-.3435,z+.3435,.012),side));
        for(const dz of [-.26,.26])P.addEquipment('hullDetail',eraFurniture(box(.022,.07,.040)),side*1.879,high-.10,z+dz);
        for(const dz of [-.27,0,.27])P.addEquipment('hullDetail',eraFurniture(cylX(.010,.010,8)),side*1.880,high-.455,z+dz);
      });
    }
    if(tag==='kontakt5-source-a'&&side<0)aLeftFenderCase(P);
    else P.addEquipment('hullDetail',box(.57,.17,1.35),side*1.40,roof+.075,-2.06);
    P.addEquipment('hullDetail',box(.57,.17,1.46),side*1.40,roof+.075,-.55);
    P.addEquipment('hullDetail',box(.57,.14,1.39),side*1.40,roof+.06,.96);
    P.addEquipment('hullDark',box(.025,.13,.41),side*1.705,roof+.015,-1.59);
    P.addEquipment('hullDetail',box(.035,.035,.52),side*1.71,roof+.088,-1.59);
  }
  if(tag==='kontakt5-source-a') {
    P.addEquipment('hullDark',box(.058,.147,.336),-1.7145,1.367,-1.8528);
    P.addEquipment('hullDetail',box(.070,.017,.349),-1.7145,1.438,-1.8528);
  }
  P.hullG.userData.sourceSkirtDesign=tag;
}

/** [rear, front, the skirt sheet's centre x along it, its low edge, its thickness] */
type HemSpan=readonly [number,number,(z:number)=>number,number,number];
/** 267 (S3, blind critics: "the side skirts read as plain slabs with flat hems"): the rubber-fabric hem along the foot of
 * a hanging skirt, cut in 0.36-0.40 m flaps with 10 mm slots between and chamfered lower corners, so the hem reads as a
 * row of separate rubber flaps, not a flat edge; 46 mm deep, 12 mm up over the sheet's foot on both faces. One merged
 * solid per side. Its lowest point stays 34 mm under the sheet, outboard of the track and over the road wheels. */
function rubberHem(P:TankBuilderPort,side:number,spans:readonly HemSpan[]):void {
  const parts:THREE.BufferGeometry[]=[];
  for(const [rear,front,centre,low,thick]of spans) {
    const n=Math.max(1,Math.round((front-rear)/.38)),pitch=(front-rear)/n;
    for(let k=0;k<n;k++) {
      const a=rear+k*pitch+.005,b=rear+(k+1)*pitch-.005,cw=Math.min(.06,(b-a)*.18);
      const at=(z:number,lift:number):SolidSection=>{
        const x=centre(z),h=thick/2+.004,r:readonly(readonly[number,number])[]=[[x-h,low-.034+lift],[x+h,low-.034+lift],[x+h,low+.012],[x-h,low+.012]];
        return {z,ring:side>0?r:r.map(([px,py])=>[-px,py] as const).reverse()};
      };
      parts.push(sectionSolid([at(a,.020),at(a+cw,0),at(b-cw,0),at(b,.020)]));
    }
  }
  const merged=mergeGeometries(parts);
  for(const part of parts)part.dispose();
  P.addMudguard('t90-x-rubber-hem','hullRubber',merged);
}

/** 267: a side ERA container from x0 to x1 (|x|; the outer face at x1), its outer face's four edges chamfered by c. */
function sideContainer(side:number,x0:number,x1:number,y0:number,y1:number,z0:number,z1:number,c:number):THREE.BufferGeometry {
  const at=(z:number,i:number):SolidSection=>{
    const r:readonly(readonly[number,number])[]=[[x0,y0+i],[x1-c-i,y0+i],[x1-i,y0+c+i],[x1-i,y1-c-i],[x1-c-i,y1-i],[x0,y1-i]];
    return {z,ring:side>0?r:r.map(([x,y])=>[-x,y] as const).reverse()};
  };
  return sectionSolid([at(z0,c*.7),at(z0+c,0),at(z1-c,0),at(z1,c*.7)]);
}

function aHangingSkirts(P:TankBuilderPort,side:number):void {
  const spans:readonly(readonly[number,number])[]=[[-3.277,-1.351],[-1.403,.123],[.064,1.665],[1.608,3.184]];
  for(const [rear,front]of spans) {
    const sections=[0,.22,.50,.80,1].map((t):SolidSection=>{
      const center=1.804-(t===.22?.028:t===.50?.017:0),low=t===0?.85:.72953;
      const r:readonly(readonly[number,number])[]=[[center-.006,low],[center+.006,low],[1.813,1.1444],[1.801,1.1444]];
      return {z:rear+t*(front-rear),ring:side>0?r:r.map(([x,y])=>[-x,y] as const).reverse()};
    });
    P.add('hull',sectionSolid(sections));
  }
  // (267, S3) the rubber hem under each span, and a clamp strap over each joint between spans
  const centre=(rear:number,front:number)=>(z:number)=>{
    const t=(z-rear)/(front-rear),rows=[[0,1.804],[.22,1.776],[.50,1.787],[.80,1.804],[1,1.804]] as const;
    let i=1;while(i<rows.length-1&&t>rows[i][0])i++;
    const [t0,a]=rows[i-1],[t1,b]=rows[i];return a+(b-a)*(t-t0)/(t1-t0);
  };
  // the A skirt's hem rides its sheet's foot, its flaps' lower edge on the sheet's (the source's skirt line: hung 34 mm
  // under it, the front view's outer station read 4 cm low against the source, geometry gate 267)
  rubberHem(P,side,spans.map(([rear,front]):HemSpan=>[rear+.22*(front-rear),front,centre(rear,front),.72953+.034,.012]));
  for(const z of [-1.377,.0935,1.6365])P.addEquipment('hullDetail',box(.010,.39,.050),side*1.8125,.94,z);
  for(const [rear,front,high]of [[-3.272,-1.517,1.4617],[-1.511,.309,1.4622],[.316,1.689,1.4617],[1.693,2.808,1.4354]] as const) {
    const sections=[rear,front].map((z):SolidSection=>{
      const top=rear>1.69&&z===front?1.278:high;
      const r:readonly(readonly[number,number])[]=[[1.683,1.258],[1.702,1.258],[1.722,top],[1.704,top]];
      return {z,ring:side>0?r:r.map(([x,y])=>[-x,y] as const).reverse()};
    });
    P.addEquipment('hullDetail',sectionSolid(sections));
  }
}

function aLeftFenderCase(P:TankBuilderPort):void {
  // The left aft fuel/tool case is taller and shorter than the right one.
  P.addEquipment('hullDetail',box(.6355,.2845,.928),-1.4083,1.3903,-1.8497);
  for(const [x,z]of [[-1.5327,-1.6569],[-1.2909,-2.0400]] as const)
    P.addEquipment('hullDetail',box(.0324,.0086,.4126),x,1.535,z);
}

function aDrums(P:TankBuilderPort):void {
  fuelDrums(P,-4.1654,1.4645,.3160,.9590,.6143,.06476,1.0660,.311);
  for(const side of [-1,1]) {
    // the cradle hoops and the drum's cap and clasp are stowage too (stowagePart.ts, 267)
    for(const x of [.4439,.7634])P.addEquipment('hullDetail',stowagePart(cylX(.34436,.020,32).scale(1,1,1.0653)),side*x,1.46641,-3.8275);
    P.addEquipment('hullDetail',stowagePart(box(.07654,.1097,.1078)),side*.5956,1.7694,-3.6273);
    P.addEquipment('hullDetail',stowagePart(box(.09876,.060,.1473)),side*.5977,1.738,-3.6456,.50);
  }
}

function aSideArmor(P: TankBuilderPort,side:number,index:number): void {
  const z=[1.0545,1.7911,2.5238][index],top=[1.4379,1.4198,1.2969][index],low=top-.4973;
  const ring:readonly (readonly [number,number])[]=[[1.8348,low],[1.8465,low],[1.8900,top],[1.8783,top]];
  const cross=side>0?ring:ring.map(([x,y])=>[-x,y] as const).reverse();
  bindEra(P,'skirt',side,()=> {
    P.addExternalArmor('hull',eraHitFaces(sectionSolid([{z:z-.346,ring:cross},{z:z+.346,ring:cross}]),side));
    for(const dz of [-.26,.26])P.addEquipment('hullDetail',eraFurniture(box(.012,.036,.040)),side*1.880,top-.08,z+dz);
    // (267, S3: "plain slabs") the K-5 lid's raised 6 mm rim round its face and the six bolts through it, on the
    // leaning face (x 1.8465 at its foot, 1.890 at its top)
    const face=(y:number)=>1.8465+(y-low)*(1.89-1.8465)/(top-low);
    const strip=(h0:number,h1:number,z0:number,z1:number)=>{
      const r:readonly(readonly[number,number])[]=[[face(h0)-.002,h0],[face(h0)+.006,h0],[face(h1)+.006,h1],[face(h1)-.002,h1]];
      const c=side>0?r:r.map(([x,y])=>[-x,y] as const).reverse();
      P.addEquipment('hullDetail',eraFurniture(sectionSolid([{z:z0,ring:c},{z:z1,ring:c}])));
    };
    strip(top-.035,top-.010,z-.336,z+.336);strip(low+.010,low+.035,z-.336,z+.336);
    for(const e of [-1,1])strip(low+.035,top-.035,z+e*.336-(e>0?.025:0),z+e*.336+(e<0?.025:0));
    for(const y of [top-.0225,low+.0225])for(const dz of [-.22,0,.22])
      P.addEquipment('hullDetail',eraFurniture(cylX(.009,.010,8)),side*(face(y)+.007),y,z+dz);
  });
  // the backing runs from a plumb inner face on the hull side (the slanted copy stood 13 mm off it) into the tile
  const backing=([[1.808,low],[1.8398,low],[1.8833,top],[1.808,top]] as const).map(([x,y])=>[side*x,y] as const);
  const backingCross=side>0?backing:backing.reverse();
  P.addEquipment('hullDetail',sectionSolid([{z:z-.346,ring:backingCross},{z:z+.346,ring:backingCross}]));
}

type ReactiveSector='glacis'|'skirt'|'turret'|'side';
function bindEra(P:TankBuilderPort,sector:ReactiveSector,side:number,fill:()=>void):void {
  P.destructibleCluster(`${sector}_era_${side<0?'L':'R'}`,fill);
}

// Select existing exterior triangles, never a fitted rectangle spanning a
// folded cassette. Local +Z/+Y are the exposed cheek/glacis faces; skirt
// skins instead expose their physical left/right outer wall.
function eraHitFaces(g:THREE.BufferGeometry,side=0):THREE.BufferGeometry {
  if(side!==0)return markEraHitFaces(g,[side,0,0],1e-6);
  markEraHitFaces(g,[0,1,0],1e-6);
  const upper:readonly number[]=g.userData.eraHitFaceVertexStarts;
  markEraHitFaces(g,[0,0,1],1e-6);
  g.userData.eraHitFaceVertexStarts=[...new Set([...upper,...g.userData.eraHitFaceVertexStarts])];
  return g;
}

/** 267 (S3, "the glacis armour reads flat"): a K-5 container in its plate's frame (width x thickness x length, centred),
 * its lid's four edges chamfered (35 % of its thickness, at most 16 mm) so the 8 mm seams between neighbours open into
 * grooves and each reads as a separate box; the same plate, footprint and lid plane. */
function eraContainer(width:number,thickness:number,length:number):THREE.BufferGeometry {
  const c=Math.min(.016,thickness*.35),w=width/2,t=thickness/2,l=length/2;
  const at=(z:number,i:number):SolidSection=>({z,ring:[[-w+i,-t],[w-i,-t],[w-i,t-c-i],[w-c-i,t-i],[-w+c+i,t-i],[-w+i,t-c-i]]});
  return sectionSolid([at(-l,c*.7),at(-l+c,0),at(l-c,0),at(l,c*.7)]);
}

function inclinedHullPlate(P:TankBuilderPort,x:number,width:number,rear:number,front:number,high:number,low:number,thickness:number,reactive=false):void {
  const angle=Math.atan2(high-low,front-rear),length=Math.hypot(front-rear,high-low);
  const fill=()=> {
    const cover=reactive?eraContainer(width,thickness,length):box(width,thickness,length);
    P.addExternalArmor('hull',reactive?eraHitFaces(cover):cover,x,(high+low)/2,(front+rear)/2,angle);
    if(!reactive) {
      for(const side of [-1,1])P.addEquipment('hullDetail',eraFurniture(box(.027,.016,.036)),x+side*width*.30,(high+low)/2+.018,(front+rear)/2,angle);
      return;
    }
    // (267) the K-5 container's four lid bolts, seated in its lid inside the chamfers
    const c=Math.cos(angle),sn=Math.sin(angle);
    for(const lx of [-1,1])for(const lz of [-1,1]) {
      const ly=thickness/2,dz=lz*(length/2-.035);
      P.addEquipment('hullDetail',eraFurniture(cylY(.011,.010,8)),x+lx*(width/2-.035),(high+low)/2+ly*c-dz*sn,(front+rear)/2+ly*sn+dz*c,angle);
    }
  };
  if(reactive)bindEra(P,'glacis',x,fill);
  else fill();
}

function aGlacis(P:TankBuilderPort):void {
  // Separate short rear tiles, a four-panel middle course and the shorter
  // forward course; the outer forward panels narrow at the bow corners.
  const mid:readonly (readonly[number,number])[]=[[-.6505,.4079],[-.2146,.4465],[.2376,.4403],[.6735,.4140]];
  for(const [x,w] of mid)inclinedHullPlate(P,x,w,2.387,2.995,1.352,1.086,.070,true);
  const fore:readonly (readonly[number,number])[]=[[-.6153,.3350],[-.2164,.4477],[.2371,.4473],[.6372,.3406]];
  for(const [x,w]of fore)inclinedHullPlate(P,x,w,3.025,3.418,1.055,.869,.054,true);
  for(const side of [-1,1]) {
    inclinedHullPlate(P,side*.782,.306,2.057,2.325,1.482,1.381,.046,true);
    inclinedHullPlate(P,side*.401,.440,2.125,2.306,1.456,1.388,.046,true);
    plateBacker(P,side*.782,.306,2.057,2.325,1.482,1.381,.046,-1);
    plateBacker(P,side*.401,.440,2.125,2.306,1.456,1.388,.046,-1);
  }
  inclinedHullPlate(P,.0177,2.150,2.650,3.187,.479,.816,.041);
  P.addEquipment('hullDetail',box(.372,.257,1.430),-1.087,1.481,-2.535);  // (release 240: its front 24 cm aft, past the front's sweep)
  // Release 240 (the owner: "make sure all tank turrets are clear of hulls"): the housing behind the ring stood 24 cm
  // over the deck, 1.54-2.07 m off the ring's axis, where the cast bustle's floor (1.57-1.68) and the front's low edge
  // (1.567 out to 1.9 m) pass: it sat 7 cm in the bustle at rest and 18 cm in its sweep. It is a low cover at 1.53.
  P.addEquipment('hullDetail',box(1.220,.0475,.334),-.2753,1.50625,-1.710);
  // the unditching log stood 108 mm behind the sloped lower stern plate (its end brackets stand over the sprockets):
  // log and brackets run 95 mm forward, the log's crown on the plate
  P.addEquipment('hullDetail',cylX(.099,3.008,20),.0114,.913,-3.324);
  for(const side of [-1,1])P.addEquipment('hullDetail',box(.112,.225,.239),.0114+side*1.548,.910,-3.326);
}

function mGlacis(P:TankBuilderPort):void {
  // The reference laminate has three stepped fields across a 2.035 m face,
  // with a short rear course rather than two generic half-length rows.
  const courses:readonly(readonly[number,number,number,number,number])[]=[
    [1.949,2.168,1.359,1.280,.044],[2.182,2.687,1.305,1.124,.067],
    [2.704,3.456,1.172, .902,.118],
  ];
  // 267 (S3, "the glacis armour reads flat"): each Relikt container is a box with 12 mm chamfers round its lid, so the
  // 8 mm seams between the 21 containers open into V grooves and every course reads as a row of separate boxes stepping
  // down the glacis; the same footprint, plate and hit faces (the lid and its chamfers).
  for(const [rear,front,high,low,depth]of courses)for(let i=0;i<7;i++) {
    const x0=-1.0157+i*2.0354/7+.004,x1=x0+2.0354/7-.008,c=.012;
    const lid=(z:number,inset:number):SolidSection=>{
      const y=high+(low-high)*(z-rear)/(front-rear)-inset,b=high+(low-high)*(z-rear)/(front-rear)-depth;
      return {z,ring:[[x0+inset,b],[x1-inset,b],[x1-inset,y-c],[x1-c-inset,y],[x0+c+inset,y],[x0+inset,y-c]]};
    };
    bindEra(P,'glacis',(x0+x1)/2,()=> {
      P.addExternalArmor('hull',eraHitFaces(sectionSolid([lid(rear,c*.7),lid(rear+c,0),lid(front-c,0),lid(front,c*.7)])));
      for(const x of [x0+.046,x1-.046])P.addEquipment('hullDetail',eraFurniture(cylY(.012,.014,6)),x,high-.035,rear+.09);
    });
  }
  // Real lower-front applique follows the rising tub face. It is not a
  // horizontal block bridging a black gap between the front shoulders.
  inclinedHullPlate(P,.0065,1.621,2.758,3.282,.379,.649,.047);
  for(const side of [-1,1])inclinedHullPlate(P,.0065+side*.778,.574,2.760,3.205,.388,.542,.040);
  mLowerFrontBacking(P);
}

// 267 (Main's T-90M roof-pocket list: 688 + 508 cm2 on the t90m, 836 x 2 on the Proryv and the BMPT): the lower-front
// applique plates stood 3-8 cm under the rising belly with open air between, a see-through slot from the sides. The
// welded backing fills that air, plate to belly (6 mm into the plates' tops, 8 mm into the keel and its side bevel).
function mLowerFrontBacking(P:TankBuilderPort):void {
  const lerp=(rows:readonly(readonly[number,number])[],z:number)=>{
    let i=1;while(i<rows.length-1&&z>rows[i][0])i++;
    const [z0,a]=rows[i-1],[z1,b]=rows[i];return a+(b-a)*(z-z0)/(z1-z0);
  };
  const keel=(z:number)=>lerp([[2.52,.348],[3.04,.556],[3.43,.756]],z);
  const bevel=(z:number)=>lerp([[2.52,.11],[3.04,.0746],[3.43,.0068]],z);
  const plateTop=(rear:number,front:number,high:number,low:number,t:number,z:number)=>{
    const angle=Math.atan2(low-high,front-rear);return high+(z-rear)*Math.tan(angle)+t/2/Math.cos(angle);
  };
  const centre=(z:number)=>plateTop(2.758,3.282,.379,.649,.047,z),wing=(z:number)=>plateTop(2.760,3.205,.388,.542,.040,z);
  P.addEquipment('hullDetail',sectionSolid([2.768,2.90,3.04,3.17,3.272].map((z):SolidSection=>({z,ring:[
    [-.795,centre(z)-.006],[.808,centre(z)-.006],[.808,keel(z)+.008],[-.795,keel(z)+.008]]}))));
  for(const side of [-1,1]) {
    const x0=.0065+side*.79,x1=.0065+side*1.062;
    P.addEquipment('hullDetail',sectionSolid([2.768,2.90,3.04,3.197].map((z):SolidSection=>{
      const r:readonly(readonly[number,number])[]=[[Math.abs(x0),wing(z)-.006],[Math.abs(x1),wing(z)-.006],
        [Math.abs(x1),keel(z)+bevel(z)*(Math.abs(x1)-1.013)/.075+.008],[1.013,keel(z)+.008],[Math.abs(x0),keel(z)+.008]];
      return {z,ring:side>0?r:r.map(([x,y])=>[-x,y] as const).reverse()};
    })));
  }
}

// 2026-10-19 (owner float sweep): the Vladimir's lower nose plates and the T-90A's upper glacis tiles stood 15-17 mm
// proud of the hull; a 24 mm backer under each closes that seam (hidden behind the plate, it carries no armour).
// `inward` is the side of the plate's local +y the hull lies on.
function plateBacker(P:TankBuilderPort,x:number,width:number,rear:number,front:number,high:number,low:number,thickness:number,inward:1|-1=1):void {
  const angle=Math.atan2(high-low,front-rear),length=Math.hypot(front-rear,high-low),out=inward*(thickness/2+.012);
  P.addEquipment('hullDetail',box(width*.96,.024,length*.96),x,(high+low)/2+Math.cos(angle)*out,(front+rear)/2+Math.sin(angle)*out,angle);
}

function vGlacis(P:TankBuilderPort):void {
  // Source Vladimir has shallow, staggered fittings on a continuous glacis,
  // not eight thick rectangular blocks standing above the hull plane.
  for(const side of [-1,1]) {
    // (267, S3) the K-5 fittings are 30 mm containers (they were 12-14 mm sheets that read as paint on the glacis), on
    // the same centre planes, footprints and plates
    inclinedHullPlate(P,side*.580,.735,1.965,2.133,1.428,1.373,.030,true);
    inclinedHullPlate(P,side*.197,.3366,2.636,2.862,1.202,1.127,.030,true);
    inclinedHullPlate(P,side*.707,.3366,2.636,2.862,1.202,1.127,.030,true);
    inclinedHullPlate(P,side*.365,.3366,2.943,3.169,1.102,1.028,.030,true);
    inclinedHullPlate(P,side*.882,.508,2.906,3.431,.491,.839,.029);
    plateBacker(P,side*.882,.508,2.906,3.431,.491,.839,.029);
  }
  inclinedHullPlate(P,0,1.7336,2.873,3.308,.399,.811,.026);
  plateBacker(P,0,1.7336,2.873,3.308,.399,.811,.026);
  vLowerNoseBacking(P);
  P.snapGroup('t90-glacis-strip',()=>P.addEquipment('hullDetail',box(1.682,.014,.036),0,1.132,2.917),{reachM:.03});
  for(let i=0;i<9;i++)P.snapGroup('t90-glacis-bolt',()=>P.addEquipment('hullDetail',cylZ(.013,.017,6),-.778+i*.1945,.828,3.324),{reachM:.08});
}

// 267: the Vladimir's lower nose plate stands 3-13 cm under the belly it covers (its rear edge lowest), and the open
// air between them was a see-through slot from the sides (a 504 cm2 roof pocket, 1152 on the obr. 2006). The welded
// backing fills it, plate to belly, inside the hull's narrowing nose (6 mm into the plate, 8 mm into the keel).
function vLowerNoseBacking(P:TankBuilderPort):void {
  const keel=(z:number)=>z<3.08?.414+(z-2.56)*(.643-.414)/.52:.643+(z-3.08)*(.934-.643)/.24;
  const half=(z:number)=>z<3.08?1.123:1.123+(z-3.08)*(.73-1.123)/.24;
  const angle=Math.atan2(.811-.399,3.308-2.873),plate=(z:number)=>.399+(z-2.873)*Math.tan(angle)+.013/Math.cos(angle);
  P.addEquipment('hullDetail',sectionSolid([2.879,2.98,3.08,3.18,3.29].map((z):SolidSection=>{
    const w=Math.min(.85,half(z)-.085);
    return {z,ring:[[-w,plate(z)-.006],[w,plate(z)-.006],[w,keel(z)+.008],[-w,keel(z)+.008]]};
  })));
}

type EraModule = { w:number; depth:number; low:number; high:number; nose:number; backLow?:number; noseLow?:number };

function eraWedge(P: TankBuilderPort,d: Datum,x: number,z: number,rotation: number,p: EraModule,sector:ReactiveSector='turret',hitFace=true): void {
  const half=p.w*.5;
  const g=sectionSolid([
    {z:-p.depth*.5,ring:[[-half,p.backLow??p.low],[half,p.backLow??p.low],[half,p.high],[-half,p.high]]},
    {z:p.depth*.5,ring:[[-half,p.noseLow??p.low],[half,p.noseLow??p.low],[half,p.nose],[-half,p.nose]]},
  ]);
  bindEra(P,sector,x-d.yaw[0],()=> {
    P.addExternalArmor('turret',hitFace?eraHitFaces(g):eraFurniture(g),x-d.yaw[0],-d.yaw[1],z-d.yaw[2],0,rotation);
    // the seam strip lies on the module's sloped top on every datum (level at the back height, it stood up to 4 cm
    // over the falling top of the T-90M/SM/B3M modules; owner 2026-10-19 sweep)
    const seam=box(p.w*.70,.018,.043).rotateX(Math.atan2(p.high-p.nose,p.depth))
      .translate(0,p.high+(p.nose-p.high)*.13+.007,-p.depth*.37).rotateY(rotation);
    onTurret(P,d,'turretDetail',eraFurniture(seam),x,0,z);
  });
}

type CheekCourse={count:number;lowerCount:number;x:number;z:number;dx:number;dz:number;angle:number;
  lowerDx:number;lowerDz:number;centerX?:number;firstLift?:number;upper:EraModule;lower:EraModule};

function placeCheekCourse(P: TankBuilderPort,d: Datum,side:number,p:CheekCourse): void {
  for(let i=0;i<p.count;i++) {
    const x=side*(p.x+i*p.dx)+(p.centerX??0),z=p.z-i*p.dz;
    const upper={...p.upper,high:p.upper.high+(i===0?(p.firstLift??0):0)};
    // M's rearmost upper/lower cassette pair wraps around the flank.
    // Its stowage boxes and folded carrier remain permanent geometry.
    const sector=d===M&&i===p.count-1?'side':'turret';
    eraWedge(P,d,x,z,side*p.angle,upper,sector);
    if(i<p.lowerCount)eraWedge(P,d,x+side*p.lowerDx,z+p.lowerDz,side*p.angle,p.lower,sector);
  }
}

function classicCheeks(P: TankBuilderPort,d: Datum,vladimir: boolean): void {
  const common={count:3,lowerCount:3,angle:.73,lowerDx:.040,lowerDz:.051,firstLift:.034};
  const p:CheekCourse=vladimir?{...common,x:1.111,z:1.236,dx:.179,dz:.247,
    upper:{w:.275,depth:.535,low:1.806,high:2.043,nose:1.856},
    lower:{w:.25,depth:.465,low:1.690,high:1.857,nose:1.857}}:
    {...common,x:1.106,z:1.172,dx:.172,dz:.206,
      upper:{w:.275,depth:.535,low:1.754,high:2.024,nose:1.804,backLow:1.919},
      lower:{w:.25,depth:.465,low:1.577,high:1.805,nose:1.805,noseLow:1.745}};
  for(const side of [-1,1])placeCheekCourse(P,d,side,p);
}

function modernCheeks(P: TankBuilderPort,d: Datum,sm: boolean): void {
  if(!sm) {
    const p:CheekCourse={count:4,lowerCount:4,x:.89862,centerX:.018092,z:1.381,dx:.18567,dz:.21047,angle:.80,lowerDx:.012,lowerDz:.013,
      upper:{w:.270,depth:.500,low:1.638,high:1.913,nose:1.738,backLow:1.823},
      lower:{w:.270,depth:.510,low:1.399,high:1.687,nose:1.570,noseLow:1.535}};
    for(const side of [-1,1])placeCheekCourse(P,d,side,p);
    return;
  }
  smCheekPanels(P);
}

function smCheekPanels(P:TankBuilderPort):void {
  const sides:readonly(readonly[number,number,number,number,number,number,number,number,number])[]=[
    [-1,2.165,1.699,.884,1.605,.967,1.692,.823,1.761],
    [1,2.130,1.660,.918,1.635,1.000,1.718,.858,1.792],
  ];
  for(const [side,high,low,coverX,coverZ,lowerX,lowerZ,ribX,ribZ]of sides) {
    for(let i=0;i<5;i++) {
      const dx=i*.204,dz=i*.230,angle=side*.84;
      // Close-seated broad folded covers carry only shallow seams. The
      // narrow tall source islands are their ribs, not the cover width.
      if(i<4) {
        eraWedge(P,S,side*(coverX+dx),coverZ-dz,angle,
          {w:.319,depth:.444,low:high-.231,high,nose:high-.223,backLow:high-.016,noseLow:high-.239});
        if(i===3)smOuterLowerCheek(P,side);
        else eraWedge(P,S,side*(lowerX+dx),lowerZ-dz,angle,
          {w:.324,depth:.451,low,high:low+.016,nose:low+.298,backLow:low,noseLow:low+.282});
      }
      smCheekRib(P,side,i,ribX+dx,ribZ-dz,low,high);
    }
  }
  smCentralCheeks(P);
}

function smOuterLowerCheek(P:TankBuilderPort,side:number):void {
  // The outboard lower cover is a clipped sheet, not a full rotated
  // rectangle. Its corner relief retains the measured outermost air gap.
  const left=side<0,w=left?.33568:.32703,depth=left?.45304:.45680;
  const low=left?1.69664:1.66113,high=left?1.99212:1.94849;
  const x=left?-1.58447:1.60503,z=left?1.00898:1.02933;
  const rows=[[-depth/2,w*.375],[-depth/2+.028,w/2],[depth/2-.028,w/2],[depth/2,w*.375]];
  const sections=rows.map(([along,half]):SolidSection=>{
    const y=low+(high-low-.016)*(along/depth+.5);
    return {z:along,ring:[[-half,y],[half,y],[half,y+.016],[-half,y+.016]]};
  });
  bindEra(P,'turret',side,()=>P.addExternalArmor('turret',eraHitFaces(sectionSolid(sections)),x-S.yaw[0],-S.yaw[1],z-S.yaw[2],0,side*.84));
}

function smCheekRib(P:TankBuilderPort,side:number,index:number,x:number,z:number,low:number,high:number):void {
  const terminal=index===4,terminalX=side>0?1.66653:-1.64553,terminalZ=side>0?.87307:.85182;
  const angle=side*(terminal?(side>0?.780:.752):.840);
  eraWedge(P,S,terminal?terminalX:side*x,terminal?terminalZ:z,angle,
    {w:.030,depth:terminal?.535:.550,low:low+.012,high,nose:low+.296,backLow:high-.018,noseLow:low+.275},'turret',false);
}

type ArmorCross=readonly[number,number,number,number,number];
function smSectionArmor(P:TankBuilderPort,rows:readonly ArmorCross[]):void {
  const sections=rows.map(([z,x0,x1,low,high]):SolidSection=>({z,
    ring:[[x0,low],[x1,low],[x1,high],[x0,high]],
  }));
  bindEra(P,'turret',rows[0][1],()=>P.addExternalArmor('turret',eraHitFaces(sectionSolid(sections)),-S.yaw[0],-S.yaw[1],-S.yaw[2]));
}

function smCentralCheeks(P:TankBuilderPort):void {
  // The final pairs are forward-facing plates, not another repeated
  // diagonal tile. Their positive skins leave the real center gun opening.
  smSectionArmor(P,[[1.594,-.590,-.421,2.116,2.126],[1.622,-.591,-.299,2.101,2.157],
    [2.007,-.599,-.307,1.919,1.976],[2.037,-.476,-.308,1.948,1.959]]);
  smSectionArmor(P,[[1.631,.389,.661,2.067,2.080],[1.658,.389,.662,2.056,2.111],
    [2.036,.386,.660,1.899,1.954],[2.066,.387,.660,1.929,1.943]]);
  smSectionArmor(P,[[1.694,-.601,-.434,1.746,1.753],[1.723,-.602,-.309,1.697,1.768],
    [2.129,-.602,-.308,1.903,1.974],[2.161,-.476,-.309,1.918,1.925]]);
  smSectionArmor(P,[[1.747,.382,.656,1.709,1.721],[1.775,.382,.656,1.667,1.736],
    [2.158,.386,.661,1.889,1.958],[2.188,.386,.661,1.904,1.916]]);
  smCornerCheek(P,-1);smCornerCheek(P,1);
}

function smCornerCheek(P:TankBuilderPort,side:number):void {
  const rows:readonly(readonly[number,number,number])[]=side<0?
    [[1.640,-.721,-.712],[1.705,-.783,-.599],[1.950,-1.020,-.600],[2.127,-.688,-.601],[2.162,-.622,-.615]]:
    [[1.696,.760,.769],[1.758,.654,.830],[2.000,.659,1.055],[2.161,.662,.743],[2.195,.673,.680]];
  const sections=rows.map(([z,x0,x1],i):SolidSection=>{
    // Independently measured broad panel planes have lateral crossfall.
    // Small terminal folds clip the otherwise planar 67 mm armor skin.
    const top=(x:number):number=>side<0?Math.min(1.9997,-.3152*x+.5085*z+.6995):Math.min(1.9512,.2801*x+.5671*z+.5383);
    const left=i===rows.length-1?(side<0?1.9298:1.9084):top(x0);
    const right=i===rows.length-1?left:top(x1),depth=i===0||i===rows.length-1?.007:.067;
    return {z,ring:[[x0,left-depth],[x1,right-depth],[x1,right],[x0,left]]};
  });
  bindEra(P,'turret',side,()=>P.addExternalArmor('turret',eraHitFaces(sectionSolid(sections)),-S.yaw[0],-S.yaw[1],-S.yaw[2]));
}

function mFrontFixtures(P: TankBuilderPort): void {
  for(const side of [-1,1]) {
    const x=side<0?-.697:.733;
    onTurret(P,M,'turretDetail',box(.311,.136,.435),x,1.752,1.586);
    onTurret(P,M,'turretDark',cylZ(.040,.043,14),x+side*.038,1.750,1.786);
    eraWedge(P,M,side<0?-.761:.797,1.583,0,
      {w:.449,depth:.531,low:1.399,high:1.687,nose:1.630,noseLow:1.620});
    eraWedge(P,M,side<0?-.499:.446,1.500,0,
      {w:side<0?.141:.250,depth:.384,low:1.641,high:1.872,nose:1.724,backLow:1.80});
    onTurret(P,M,'turretDetail',box(.13,.14,.290),side<0?-.499:.446,1.594,1.572);
    mForkUnderside(P,side);
  }
}

// 267 (Main's T-90M turret-base pockets, 452 + 420 cm2): the cheek forks' chins rise 11 cm toward their front faces
// (z 1.18 to 1.426) and left an open wedge of air under each, between the cradle and the lower cheek cassette, seen
// from the front. The cast lower face closes it: a wedge from the chin down to a level 1.447 underside (under the 1.443
// chin behind it), clear outboard of the cradle cover's edge, and a 22 mm lip across the fork's front below the cover.
function mForkUnderside(P:TankBuilderPort,side:number):void {
  const chin=(z:number)=>z<1.18?1.443:1.443+(z-1.18)*(1.555-1.443)/(1.426-1.18);
  const [a,b]=side>0?[.320,.585]:[-.548,-.4165];
  onTurret(P,M,'turretDetail',sectionSolid([1.19,1.30,1.424].map((z):SolidSection=>({z,
    ring:[[a,1.447],[b,1.447],[b,chin(z)+.006],[a,chin(z)+.006]]}))),0,0,0);
  const cover=side>0?[.276,.322]:[-.4165,-.292];
  onTurret(P,M,'turretDetail',box(cover[1]-cover[0],.028,.022),(cover[0]+cover[1])/2,1.461,1.413);
  // inside the cover's open U (its 7 mm side walls at x -.415 to -.408 and .305 to .312) the lip runs up to the chin and
  // in to 165 mm off the bore, clear of the cradle's front disc (r .15) and, at full elevation, 12 mm ahead of the
  // mantlet's lower nose
  const [u0,u1]=side>0?[.165,.304]:[-.4075,-.165];
  onTurret(P,M,'turretDetail',box(u1-u0,chin(1.424)+.006-1.447,.022),(u0+u1)/2,(chin(1.424)+.006+1.447)/2,1.413);
}

function classicSensors(P: TankBuilderPort,d: Datum,_mirror: number): void {
  // Use the original fleet's round red OTShU drums, fins and cheek plates.
  // The narrow carrier overlaps the actual fore casting and emitter stock.
  addShtoraEyes({ mats: P.mats, turretG: P.turretG, disposables: P.disposables,
    add: (slot, geometry, x, y, z) => P.addEquipment(slot, geometry, x, y, z),
  }, { x: .82, y: d.gun[1] - .02, z: 1.65, scale: 1.3, round: true, kit: true,
    offset: [-d.yaw[0], -d.yaw[1], -d.yaw[2]] });
  for(const side of [-1,1]) {
    onTurret(P,d,'turretDetail',box(.16,.14,.52),side*.82,d.gun[1]-.12,1.29);
  }
  classicBins(P,d);
  const centerTop=d===V?2.295:2.148,centerZ=d===V?.918:.847;
  onTurret(P,d,'turretDetail',box(.47,.19,.30),0,centerTop-.095,centerZ);
  onTurret(P,d,'turretDark',box(.22,.10,.015),0,centerTop-.07,centerZ+.154);
  // The viewing optic remains a real glass aperture after the Shtora
  // projectors move to their own red-emitter material. Seat it in the
  // existing forward sight bezel, not in the dazzler's damage volume.
  onTurret(P,d,'turretGlass',box(.18,.07,.012),0,centerTop-.07,centerZ+.164);
  if(d===A) {
    onTurret(P,d,'turretDetail',box(.314,.311,.359),-.760,2.282,.023);
    onTurret(P,d,'turretDark',box(.225,.14,.013),-.760,2.32,.211);
    onTurret(P,d,'turretGlass',box(.185,.11,.009),-.760,2.32,.220);
    onTurret(P,d,'turretDetail',box(.284,.14,.26),-.485,2.095,.55);
    onTurret(P,d,'turretDetail',box(.196,.14,.265),-.521,2.103,.792);
  }
}

function classicBins(P: TankBuilderPort,d: Datum): void {
  const rows=d===A?[
    [-1.136,1.801,-.835,.37,.396,.91,-.34],[1.091,1.815,-.867,.37,.375,.75,.34],
  ]:[[-1.11,1.833,-.747,.39,.438,.83,-.35],[1.134,1.827,-.713,.42,.421,.89,.35]];
  for(const [x,y,z,w,h,len,angle] of rows) {
    onTurret(P,d,'turretDetail',box(w,h,len),x,y,z,0,angle);
    onTurret(P,d,'turretDetail',box(w+.02,.020,len+.025),x,y+h/2+.007,z,0,angle);
    // the latch tabs turn with the box (they stood off its yawed face)
    const ox=Math.sign(x)*w*.49,c=Math.cos(angle),sn=Math.sin(angle);
    for(const dz of [-.26,.26])onTurret(P,d,'turretDark',box(.036,.055,.020),x+ox*c+dz*sn,y+h*.28,z-ox*sn+dz*c,0,angle);
  }
  if(d===A) {
    onTurret(P,d,'turretDetail',box(1.454,.428,.457),.009,1.867,-1.530);
    onTurret(P,d,'turretDetail',box(1.416,.161,.211),.019,1.837,-1.855);
    for(const x of [-.647,.689])onTurret(P,d,'turretDetail',box(.062,.24,.27),x,1.836,-1.855);
  } else {
    onTurret(P,d,'turretDetail',box(1.233,.432,.400),0,1.913,-1.366);
    onTurret(P,d,'turretDetail',box(.39,.44,.79),-1.477,1.89,-.879,0,-.28);
    onTurret(P,d,'turretDetail',box(.44,.04,.83),-1.477,2.109,-.879,0,-.28);
  }
}

function smoke(P: TankBuilderPort,d: Datum,modern: boolean): void {
  if(d===A) { classicASmoke(P); return; }
  if(d===S) { addT90SMSmoke(P);addT90SMRightLauncherBracket(P);addT90SMLeftSmokeMounts(P); return; }
  if(d===M) { mSmoke(P);return; }
  for(const side of [-1,1]) {
    const count=modern?3:2;
    for(let row=0;row<3;row++)for(let c=0;c<count;c++) {
      const x=side*(1.25+c*.13-row*.06),y=d.roof-.42+row*.15,z=-.14+row*.048;
      onTurret(P,d,'turretDetail',box(.12,.085,.10),x,y-.08,z-.1,0,side*.50);
      onTurret(P,d,'turretDark',markSmokeTube(cylZ(.050,.25,12)),x,y,z,-.28,side*.60);
      onTurret(P,d,'turretDetail',cylZ(.057,.036,12),x+side*.064,y+.027,z+.10,-.28,side*.60);
    }
  }
}

function mSmoke(P:TankBuilderPort):void {
  const banks:readonly(readonly[number,number,number,number,number])[]=[
    [-1,-1.1978,1.84054,-.17335,.082],[-1,-1.24516,1.93939,-.20408,.082],
    [1,1.22192,1.81478,-.13633,.0495],[1,1.24439,1.92208,-.19792,.088],
    [1,1.04320,2.05796,-.08150,.0356],
  ];
  for(const [side,x,y,z,step]of banks)for(const i of [-1,0,1]) {
    const cx=x+i*step,cz=z+i*side*.03;
    onTurret(P,M,'turretDetail',box(.075,.036,.119),cx,y-.06,cz-.05,0,side*.72);
    onTurret(P,M,'turretDark',markSmokeTube(cylZ(.044,.23,16)),cx,y,cz,-.30,side*.72);
    onTurret(P,M,'turretDetail',cylZ(.049,.016,16),cx+side*.070,y+.034,cz+.080,-.30,side*.72);
  }
}

function classicASmoke(P: TankBuilderPort): void {
  // each bank's mounting plate is seated on the turret with its bank (t90AXSmoke.ts)
  addT90ASmokeTubes(P,(side)=>{
    const y=side<0?1.86:1.83,x=side<0?-1.278:1.389;
    onTurret(P,A,'turretDetail',box(.038,.39,.28),x,y,-.205,0,side*.42);
  });
  for(const side of [-1,1]) onTurret(P,A,'turretDetail',box(.30,.028,.40),side*1.18,2.115,-.17,0,side*.2,side*.17);
}

function classicRoof(P: TankBuilderPort,d: Datum,mirror: number): void {
  for(const side of [-1,1]) {
    const x=side*.56,z=-.37,roof=d.roof-(side===mirror?.015:.045),cupolaH=side===mirror?.145:.075;
    P.addCupola('turret',cylY(.36,cupolaH,32),x-d.yaw[0],roof-d.yaw[1],z-d.yaw[2]);
    // the hatch ring sits on its cupola (the low cupola's stood 38 mm above it)
    const ringY=Math.min(roof+.098,roof+cupolaH/2+.020);
    onTurret(P,d,'turretDetail',cylY(.32,.045,32),x,ringY,z);
    onTurret(P,d,'turretDetail',box(.18,.024,.035),x,ringY+.0325,z+.10);
    if(side===mirror)for(let i=0;i<6;i++) {
      const angle=i*Math.PI/3;
      onTurret(P,d,'turretDark',box(.11,.052,.10),x+Math.sin(angle)*.29,roof+.102,z+Math.cos(angle)*.29,0,angle);
    }
  }
  if(d===A) {
    classicACradle(P);
    classicMasts(P,d,mirror);
    return;
  }
  // roof-guns-292: the remote gun's seat ring on the roof (its base hung 8 cm over the plate)
  onTurret(P,d,'turretDetail',cylY(.175,.112,P.q?28:16),-.6353,2.206,.2909);
  onTurret(P,d,'turretDetail',cylY(.160,.028,P.q?28:16),-.6353,2.2663,.2909);
  classicVCradle(P);
  classicMasts(P,d,mirror);
}

function classicVCradle(P: TankBuilderPort): void {
  // This supplied gun has a slender NSVT body, not the dimensions of the
  // generic Browning fitting. All spans are authored from hardware bounds.
  const d=V;
  const weapon=sourceMachineGun(P,d.yaw,{name:'vladimirRemoteNSVT',caliberMm:12.7,
    yaw:[-.6353,2.5078,.2909],pivot:[-.6125,2.66,.294],muzzle:[-.6125,2.7254,1.83385]},{merged:true});
  // Owner 2026-10-28 ("... show actual machine guns that need to be actual machine guns of current dimensions"): the
  // remote NSVT is the fleet's NSVT construction (libraryRoofMg.ts libraryStationGun) on the station's bore and muzzle,
  // in place of the traced receiver block, rods and covers; its ammunition boxes stand on its right.
  libraryStationGun(weapon,{cls:'nsvt',x:-.6125,boreY:2.7254,pivotZ:.294,muzzleZ:1.83385,feed:'right'});
  // roof-guns-292 (Kevin, 2026-12-29/30: the older mounts "a lot more realistic like our other realistic detailed machine
  // gun emplacements ... do the rest"): each measured block keeps its place and size and becomes the thing it stands for: a
  // bolted drive base with its motor, two cut arms on bored trunnions, a railed cradle, the ammunition case with its lid,
  // latches and chute, the links case behind it and the sight's armoured pod. They were plain boxes.
  const q=Boolean(P.q),X=-.618,add=stationSink(weapon,X,2.7254,.294,q),py=-.0654;
  weapon.stage('pitch');
  railCradle(add,.083,-.100,.050,-.31,.20);
  add('steel',cylX(.026,.176,q?14:9),0,py,0);
  for(const s of [-1,1]as const)add('paint',bevelled(.012,.070,.090,.003,.004),s*.076,-.080,0);
  weapon.stage('yaw');
  // the drive base: its floor on the turning race, two bolted side plates, their cross plate and deck, the traverse motor's
  // case behind
  add('paint',bevelled(.320,.022,.320,.006,.005),-.0173,-.4070,-.0610);
  add('steel',cylY(.150,.028,q?24:14),-.0173,-.4300,-.0031);
  for(const x of [-.1755,.1408])boltedPlate(add,[[x+Math.sign(x)*.024,-.418,-.222],[x+Math.sign(x)*.024,-.418,.106],[x+Math.sign(x)*.024,-.240,.106],[x+Math.sign(x)*.024,-.214,.060],[x+Math.sign(x)*.024,-.214,-.222]],.046,.006,[0,-.3,0],.026,.008,.14);
  add('paint',bevelled(.300,.170,.034,.004,.004),-.017,-.307,-.215);
  add('paint',bevelled(.300,.030,.250,.006,.005),-.017,-.222,-.040);
  armouredCase(add,'paint',{x:-.0475,y:-.3386,z:-.3198,w:.208,h:.183,d:.140},['z-'],.012);
  add('paint',bevelled(.150,.120,.032,.004,.004),-.0475,-.3300,-.2410); // the motor's flange on the cross plate
  add('steel',turnedX([[0,-.150],[.028,-.150],[.028,.150],[0,.150]],q?14:9),-.230,-.240,-.159);
  trunnionArms(add,q,{arm:.107,t:.022,foot:-.208,low:[-.070,.070],boss:.046,cradle:.083,drive:0,y:py});
  // the sight's pod at the front right of the gun, on its bracket off the base
  armouredCase(add,'paint',{x:.188,y:-.1688,z:.2573,w:.170,h:.322,d:.306},['y+'],.014);
  serviceHatch(add,q,1,.276,-.180,.250,.180,.190);
  opticEyes(add,q,.410,[[.188,-.075,.046],[.150,-.190,.024],[.226,-.190,.018]]);
  add('paint',bevelled(.182,.012,.070,.003,.003),.188,-.012,.420);
  armouredCase(add,'paint',{x:.178,y:-.1211,z:-.1463,w:.088,h:.233,d:.192},['x+'],.010);
  add('steel',sweptTube([[.178,-.060,-.244],[.176,-.100,-.275],[.120,-.250,-.262],[.060,-.300,-.240]],.009,5,q?9:6));
  // the ammunition case with its lid, side covers, latches and handle, on its shelf; the links case behind it
  armouredCase(add,'paint',{x:-.4219,y:-.0386,z:.0328,w:.474,h:.277,d:.338},['x-','z+'],.014,false);
  add('paint',bevelled(.518,.066,.382,.012,.008),-.3993,.1034,.0495);
  for(const u of [-.12,.12]){add('steel',box(.034,.070,.010),-.415+u,.066,.206);add('steel',box(.020,.034,.012),-.415+u,.060,.214,.15);
    add('steel',cylX(.010,.050,q?10:6),-.415+u,.118,-.143);}
  add('steel',sweptTube([[-.500,.130,.050],[-.495,.166,.050],[-.385,.166,.050],[-.380,.130,.050]],.008,5,q?8:6));
  armouredCase(add,'paint',{x:-.3289,y:-.023,z:-.2172,w:.286,h:.285,d:.302},['z-','y+'],.014);
  for(const u of [-.10,.02])add('paint',bevelled(.120,.030,.040,.006,.005),-.200,-.196,u);
  add('paint',bevelled(.300,.016,.300,.005,.005),-.330,-.186,.000);
  feedChute(add,q,[[-.215,.136],[-.200,.172],[-.140,.168],[-.100,.110],[-.082,.050]],.0,.090,.032);
  weapon.finish();
}

function classicACradle(P: TankBuilderPort): void {
  const d=A;
  const weapon=sourceMachineGun(P,d.yaw,{name:'t90aRemoteNSVT',caliberMm:12.7,
    yaw:[.631,2.304,-.021],pivot:[.632,2.595,.275],muzzle:[.632,2.656,1.527]},{merged:true,barrelFrom:.90});
  // Owner 2026-10-28 ("... show actual machine guns that need to be actual machine guns of current dimensions"): the
  // remote NSVT is the fleet's NSVT construction (libraryRoofMg.ts libraryStationGun) on the station's bore and muzzle,
  // in place of the traced receiver block and rods; its two ammunition cases stand on its left.
  libraryStationGun(weapon,{cls:'nsvt',x:.632,boreY:2.656,pivotZ:.275,muzzleZ:1.527,feed:'left'});
  // Two physical ammunition cases flank the open receiver cradle. Their dimensions come from independent source equipment
  // islands. roof-guns-292: their lids, covers, latches and handles are drawn, a chute feeds the gun, and it lies in a
  // railed cradle.
  const q=Boolean(P.q),add=stationSink(weapon,.632,2.656,.275,q),py=-.061;
  railCradle(add,.074,-.092,.044,-.30,.20);
  add('steel',cylX(.024,.156,q?14:9),0,py,0);
  for(const s of [-1,1]as const)add('paint',bevelled(.012,.066,.080,.003,.004),s*.067,-.076,0);
  armouredCase(add,'paint',{x:.294,y:-.109,z:.028,w:.394,h:.244,d:.171},['x+','z+'],.012,false);
  add('paint',bevelled(.440,.062,.196,.010,.007),.283,.001,.028);
  for(const u of [-.11,.11]){add('steel',box(.030,.060,.009),.290+u,-.030,.118);add('steel',box(.018,.030,.011),.290+u,-.036,.124,.15);}
  add('steel',sweptTube([[.330,.026,.028],[.335,.060,.028],[.425,.060,.028],[.430,.026,.028]],.007,5,q?8:6));
  armouredCase(add,'paint',{x:.275,y:-.093,z:-.247,w:.308,h:.334,d:.206},['x+','z-','y+'],.014);
  for(const z of [-.20,.02])add('paint',bevelled(.060,.030,.040,.006,.005),.092,-.070,z);
  feedChute(add,q,[[.150,.034],[.145,.068],[.105,.076],[.080,.045]],.010,.086,.030);
  addT90ARwsBracket(P);weapon.markSupport();
  weapon.stage('yaw');
  // the sight's pod left of the gun, the drive's case on the bracket, its post and the cross shaft
  armouredCase(add,'paint',{x:-.132,y:-.118,z:.057,w:.112,h:.302,d:.273},['y+'],.012);
  serviceHatch(add,q,-1,.190,-.150,.050,.170,.180);
  opticEyes(add,q,.1935,[[-.132,-.035,.036],[-.132,-.135,.022],[-.132,-.205,.015]]);
  add('paint',bevelled(.122,.012,.060,.003,.003),-.132,.030,.204);
  armouredCase(add,'paint',{x:-.001,y:-.301,z:-.430,w:.203,h:.197,d:.153},['z-','y+'],.012);
  add('paint',turnedY([[0,-.0975],[.112,-.0975],[.112,-.078],[.104,-.070],[.092,-.066],[.092,.090],[.086,.0975],[0,.0975]],q?20:12),-.001,-.352,-.296);
  bolts(add,'steel',ringPoints(q?8:5,.103).map(([a,b]):XYZ=>[-.001+a,-.422,-.296+b]),'y+',.006,.006);
  add('steel',turnedX([[0,-.243],[.026,-.243],[.026,-.200],[.032,-.196],[.032,.196],[.040,.200],[.040,.236],[.032,.243],[0,.243]],q?16:10),.168,-.298,-.322);
  // the bracket's bolted caps over the cross shaft and the pivot, and the cable from the drive to the pod
  for(const [x,s]of [[-.2175,-1],[.1355,1]]as const){
    const cap=turnedX([[.046,-.004],[.046,.010],[.034,.014],[.030,.008],[0,.008]],q?14:9);
    add('steel',s>0?cap:KIT.xform(cap,0,0,0,0,Math.PI),x,.002,-.168);
  }
  add('steel',sweptTube([[-.070,-.250,-.500],[-.120,-.240,-.520],[-.170,-.180,-.360],[-.150,-.130,-.075]],.008,5,q?9:6));
  weapon.finish();
}

function classicMasts(P: TankBuilderPort,d: Datum,_mirror: number): void {
  if(d===V) { classicVMasts(P);return; }
  const x=-.36218,z=-1.00694;
  onTurret(P,d,'turretDetail',KIT.cylY(.0285,.0157,.445,24).scale(1,1,1.205),x,2.2683,z);
  onTurret(P,d,'turretDetail',cylY(.03619,.062,24).scale(1,1,1.970),x,2.522,z);
  onTurret(P,d,'turretDetail',cylY(.03132,.0956,24).scale(1,1,1.928),x,2.6008,z);
  onTurret(P,d,'turretDetail',cylY(.025735,.04294,24).scale(1,1,1.205),x,2.67007,z);
  onTurret(P,d,'turretDetail',KIT.cylY(.009495,.025735,.03406,24).scale(1,1,1.205),x,2.70857,z);
  onTurret(P,d,'turretDark',cylY(.009495,.10105,16).scale(1,1,1.205),x,2.776125,z);
  onTurret(P,d,'turretDetail',KIT.cylY(.01708,.0282,.292,20).scale(1,1,1.208),.2900,2.2571,-1.1932);
}

function classicVMasts(P: TankBuilderPort): void {
  const d=V,x=.3834,z=-.7577;
  onTurret(P,d,'turretDetail',cylY(.046,.416,16),x,2.403,z);
  onTurret(P,d,'turretDetail',cylY(.034,.048,16),x,2.635,z);
  onTurret(P,d,'turretDetail',cylY(.0296,.1496,16),x,2.7337,z);
  onTurret(P,d,'turretDetail',cylY(.0258,.1398,16),x,2.8709,z);
  onTurret(P,d,'turretDetail',cylY(.030,.025,16),x,2.9533,z);
  onTurret(P,d,'turretDark',cylY(.0176,.0243,12),x,2.978,z);
  onTurret(P,d,'turretDetail',cylZ(.0769,.1175,20),.55,2.5142,-.7673);
  onTurret(P,d,'turretDetail',box(.09,.027,.045),.4467,2.4754,z);
  onTurret(P,d,'turretDetail',cylY(.0196,.242,12),-.2478,2.2886,-.9447);
  onTurret(P,d,'turretDark',antennaPart(cylY(.0073,1.398,10)),-.2478,3.1079,-.9447);
}

function modernSkirts(P: TankBuilderPort,roof: number): void {
  for(const side of [-1,1]) {
    addT90MInnerSidePlates(P,side);
    const binRoof=roof-.117;
    P.addEquipment('hullDetail',box(.53,.12,1.57),side*1.39,binRoof+.055,-2.23);
    P.addEquipment('hullDetail',box(.53,.10,1.54),side*1.39,binRoof+.045,-.56);
    P.addEquipment('hullDetail',box(.53,.065,1.43),side*1.39,binRoof+.027,1.02);
  }
  mSideCurtains(P);mRearCage(P);
  P.hullG.userData.sourceSkirtDesign='relikt-m';
}

function mCurtain(P:TankBuilderPort,side:number,rows:readonly(readonly[number,number,number])[]):void {
  const shift=side<0?.00394:0;
  const sections=rows.map(([z,low,high]):SolidSection=>{
    const a=side*1.8369+shift,b=side*1.84887+shift;
    const r:readonly(readonly[number,number])[]=[[a,low],[b,low],[b,high],[a,high]];
    return {z,ring:side>0?r:r.slice().reverse()};
  });
  P.addExternalArmor('hull',eraHitFaces(sectionSolid(sections),side));
}

function mSideCurtains(P:TankBuilderPort):void {
  // The source has an independent 12 mm hanging curtain outside the inner
  // upper armor. Its scalloped hem and upper mounting rails are distinct.
  for(const side of [-1,1]) {
    for(const [i,z]of [-1.14978,-.46946,.19725,.86214,1.53518].entries()) {
      const topRear=i===4?1.32591:1.32474,topFront=i===4?1.26351:1.32474;
      bindEra(P,'skirt',side,()=>{
        mCurtain(P,side,[[z,.52291,topRear],[z+.3289,.42440,(topRear+topFront)/2],[z+.6578,.52291,topFront]]);
        for(const dz of [.08,.578])P.addEquipment('hullDetail',eraFurniture(box(.022,.045,.041)),side*1.859,topRear-.112,z+dz);
        mReliktCassette(P,side,z,z+.6578,()=>topRear,.76);
      });
      P.addEquipment('hullDetail',box(.1152,.027,.5895),side*1.8075,topRear-.12,z+.329);
    }
    bindEra(P,'skirt',side,()=>{
      mCurtain(P,side,[[2.20882,.52291,1.26351],[3.16029,.75055,1.18364]]);
      mReliktCassette(P,side,2.20882,3.16029,z=>1.26351+(z-2.20882)*(1.18364-1.26351)/(3.16029-2.20882),.76,2.80);
    });
    mCurtain(P,side,[[-3.03672,.75055,1.14445],[-1.18271,.52291,1.14445]]);
    P.addEquipment('hullDetail',box(.160,.012,1.854),side*1.7898,1.138,-2.1097);
    // (267) the skirt's rear mounting block under the fender's last 19 cm, from the rear screen's top edge to the fender,
    // between the inner plate and the cassette line (an open slot there was a 144 cm2 roof pocket)
    P.addEquipment('hullDetail',box(.0835,.164,.200),side*(1.7535+.0835/2-(side<0?.00197:0)),1.2245,-1.246);
  }
}

// 267 (S3, blind critics: "the side skirts read as plain slabs with flat hems"): each Relikt skirt cassette is a box, not
// a 12 mm sheet. Its body fills the 85 mm between the inner side plate and the outer cover from the hanger rail to the
// fender (the see-through slots under the fender there were Main's T-90M roof pockets, 320-376 cm2 each), and the cover
// carries the two container lids the photographs show, an upper and a lower box 9 mm proud with 4 mm chamfers (inside
// the Proryv's slat screen, whose bars stand 10 mm off the cover) over the scalloped hem. All of it goes with the
// cassette: hardware of its ERA cluster, no added hit face.
function mReliktCassette(P:TankBuilderPort,side:number,rear:number,front:number,top:(z:number)=>number,split:number,lowerFront=front):void {
  const shift=side<0?.00394:0,cover=1.84887-shift,inner=1.8369-shift;
  const fender=(z:number)=>(z<.5?1.327+(z+1.3369)*(1.312-1.327)/1.8369:z<1.3?1.312-(z-.5)*.0125:1.302-(z-1.3)*.0325)-.022;
  const ring=(points:readonly(readonly[number,number])[])=>side>0?points:points.map(([x,y])=>[-x,y] as const).reverse();
  const along=[rear+.004,(rear+front)/2,front-.004];
  P.addEquipment('hullDetail',eraFurniture(sectionSolid(along.map((z):SolidSection=>({z,
    ring:ring([[1.7535,1.2165],[inner+.0005,1.2165],[inner+.0005,fender(z)+.002],[1.7535,fender(z)+.002]])})))));
  P.addEquipment('hullDetail',eraFurniture(reliktLid(side,cover,rear+.022,front-.022,()=>split+.225,z=>top(z)-.03)));
  P.addEquipment('hullDetail',eraFurniture(reliktLid(side,cover,rear+.022,lowerFront-.022,()=>split,()=>split+.21)));
}

/** 267: a skirt container's lid on an outer face at |x| = face: 9 mm proud (1 mm into the face), its edges chamfered 4 mm,
 * from y0(z) to y1(z) between z0 and z1. */
function reliktLid(side:number,face:number,z0:number,z1:number,y0:(z:number)=>number,y1:(z:number)=>number):THREE.BufferGeometry {
  const d=.010,c=.004,x=face-.001;
  const at=(z:number,inset:number):SolidSection=>{
    const r:readonly(readonly[number,number])[]=[[x,y0(z)+inset],[x+d-c-inset,y0(z)+inset],[x+d-inset,y0(z)+c+inset],
      [x+d-inset,y1(z)-c-inset],[x+d-c-inset,y1(z)-inset],[x,y1(z)-inset]];
    return {z,ring:side>0?r:r.map(([px,py])=>[-px,py] as const).reverse()};
  };
  return sectionSolid([at(z0,c),at(z0+c,0),at(z1-c,0),at(z1,c)]);
}

function mRearCage(P:TankBuilderPort):void {
  // Native open lattice. Coordinator 2026-10-15 (the owner's T-90M remake still: the cage read as a solid block at mid
  // range): the source's 3 mm bars vanished at any distance and left the hull behind them reading as one slab; the bars
  // are 12 mm steel flats at the source's 55 mm pitch and the uprights 14 mm, so the rack reads as open bar armour.
  for(const side of [-1,1]) {
    const x=side*(side<0?1.87472:1.87455);
    for(let j=0;j<8;j++) {
      const y=.93132+j*.055017;
      P.addEquipment('hullOpenLattice',box(.03057,.012,.7654),x,y,-2.70352);
      if(side>0&&j>=2&&j<=5) {
        P.addEquipment('hullOpenLattice',box(.03057,.012,.34069),x,y,-2.13459);
        P.addEquipment('hullOpenLattice',box(.03057,.012,.5708),x,y,-1.39344);
      } else P.addEquipment('hullOpenLattice',box(.03057,.012,1.19689),x,y,-1.70649);
    }
    // 2026-10-19 (owner float sweep): the front upright closes the bars' forward ends (the right side's split bars
    // hung free ahead of the -1.80 upright)
    for(const [z,low]of [[-2.9536,.92966],[-2.3902,.93022],[-2.2462,.84312],[-1.8015,.71449],[-1.1150,.5958]] as const) {
      P.addEquipment('hullOpenLattice',box(.02784,1.317-low,.014),x,(1.317+low)/2,z);
    }
    for(const [z,inset]of [[-2.8856,.198],[-2.3561,.166],[-2.2775,.166],[-1.1755,.128]] as const) {
      P.addEquipment('hullOpenLatticeDark',box(inset,.031,.03782),side*(1.8828-inset/2),1.236,z);
    }
    const dz=.9327,dy=-.27942;
    P.addEquipment('hullOpenLattice',box(.03057,.012,Math.hypot(dz,dy)),x,.74151,-1.8907,-Math.atan2(dy,dz));
    for(let j=0;j<6;j++) {
      const y=.6018+j*.055017,back=-1.4244-j*.1837;
      P.addEquipment('hullOpenLattice',box(.03057,.012,-1.10804-back),x,y,(back-1.10804)/2);
    }
  }
}

function smRearCage(P: TankBuilderPort): void {
  for(const side of [-1,1]) {
    const face=side>0?1.8513:1.8454;
    for(let j=0;j<9;j++)P.addEquipment('hullOpenLattice',box(.050,.005,2.24),side*face,.960+j*.0658,-2.203);
    for(const z of [-3.01,-2.414])P.addEquipment('hullOpenLattice',box(.051,.458,.0063),side*1.827,1.256,z);
    for(const z of [-2.218,-1.759,-1.094]) {
      P.addEquipment('hullOpenLattice',box(.05092,.458,.0063),side*1.82733,1.252,z);
      smCageFoot(P,side,z);
    }
    P.addEquipment('hullOpenLattice',box(.050,.006,1.305),side*face,.794,-1.713,.255);
    // Two rear support feet terminate at the fender; no occluding solid
    // standoff panel is added between the open rack and the body.
    for(const z of [-2.414,-1.094])P.addEquipment('hullOpenLatticeDark',box(.17,.024,.030),side*1.77,1.32,z);
  }
}

function smCageFoot(P:TankBuilderPort,side:number,z:number):void {
  // The outboard extremum belongs only to a short inclined bracket foot.
  // Its upper post stays inboard; the cage standoff remains real open air.
  const start=z===-2.218?-2.22598:z===-1.759?-1.76184:-1.09668;
  const fold=z===-2.218?-2.22177:z===-1.759?-1.75657:-1.09141;
  const end=z===-2.218?-2.21545:fold+.00526;
  const bottom:readonly(readonly[number,number])[]=[[1.80284,.91984],[1.890,.970],[1.890,1.01155],[1.80284,1.01155]];
  const upper:readonly(readonly[number,number])[]=[[1.80284,.96769],[1.88608,.999],[1.88608,1.01155],[1.80284,1.08831]];
  for(const [rear,front,r]of [[start,fold,bottom],[fold,end,upper]] as const) {
    const cross=side>0?r:r.map(([x,y])=>[-x,y] as const).reverse();
    P.addEquipment('hullOpenLattice',sectionSolid([{z:rear,ring:cross},{z:front,ring:cross}]));
  }
}

function smRearFixtures(P: TankBuilderPort): void {
  // The source rear exhaust casing is stepped over the drive wheel.
  // Its full bounding-box depth exists only aft of the wheel, not along
  // the entire 1.55 m housing. Preserve that functional clearance.
  const exhaustCross=(low:number):readonly (readonly [number,number])[]=>
    [[-1.6628,low],[-1.0282,low],[-1.0282,1.4941],[-1.6628,1.4941]];
  P.addEquipment('hullDetail',sectionSolid([
    {z:-3.8889,ring:exhaustCross(1.1641)},{z:-3.615,ring:exhaustCross(.9453)},
    {z:-3.180,ring:exhaustCross(.9453)},{z:-3.179,ring:exhaustCross(1.3196)},
    {z:-2.3375,ring:exhaustCross(1.3196)},
  ]));
  P.addEquipment('hullDetail',box(.4103,.015,.5452),-1.346,1.4985,-3.389);
  P.addEquipment('hullDetail',box(.247,.056,.095),-1.514,1.4193,-3.9362);
  P.addEquipment('hullDetail',box(2.003,.2452,.3221),.0024,1.3874,-3.2963);
  for(const x of [-.5578,.1819])P.addEquipment('hullDetail',box(.698,.2103,.1916),x,1.6052,-3.2837);
  // the four drum cradles, their root lugs and saddles: the stern rack, stowage (stowagePart.ts, 267)
  for(const x of [-.8059,-.3655,.3736,.8001]) {
    smDrumSupport(P,x);
    P.addEquipment('hullDetail',stowagePart(box(.0245,.0947,.20)),x,1.2164,-3.4521);
    P.addEquipment('hullDetail',stowagePart(box(.1116,.0907,.1137)),x,1.2473,-3.5268);
  }
  P.addEquipment('hullDetail',box(.4013,.3689,.2337),.0018,.855,-3.2142);
  for(const side of [-1,1]) {
    P.snapGroup('t90sm-tow-eye',()=>P.addEquipment('hullDark',torus(.10,.018,16,6),side*.839,1.057,-3.466,0,Math.PI/2),{reachM:.07});
  }
  addT90SMTowCable(P);
}

function smDrumSupport(P:TankBuilderPort,x:number):void {
  // Empty auxiliary-drum cradles retain two separate physical members:
  // a narrow curved web and a wider thin bearing rail. Their measured
  // section heights describe the bowl, not a solid rectangular envelope.
  const web:readonly(readonly[number,number,number])[]=[
    [-4.097,1.2436,1.2451],[-4.050,1.2083,1.2804],[-4.000,1.1828,1.2532],
    [-3.950,1.1690,1.2394],[-3.900,1.1648,1.2337],[-3.800,1.1707,1.2421],
    [-3.750,1.1737,1.2526],[-3.650,1.2079,1.2991],[-3.565,1.2411,1.3646],
    [-3.530,1.2625,1.3264],[-3.4953,1.2837,1.2838],
  ];
  const rail:readonly(readonly[number,number,number])[]=[
    [-4.0888,1.2920,1.3020],[-4.050,1.2713,1.2824],[-4.000,1.2464,1.2565],
    [-3.950,1.2338,1.2442],[-3.900,1.2285,1.2383],[-3.800,1.2355,1.2456],
    [-3.750,1.2463,1.2576],[-3.650,1.2966,1.3096],[-3.600,1.3318,1.3473],
    [-3.5648,1.3613,1.3615],
  ];
  const rightOuter=x>.79,dy=rightOuter?.00299:0,dz=rightOuter?.00842:0;
  for(const [width,rows]of [[.00979,web],[.05092,rail]] as const) {
    const sections=rows.map(([z,low,high]):SolidSection=>({z:z+dz,ring:[
      [x-width/2,low+dy],[x+width/2,low+dy],[x+width/2,high+dy],[x-width/2,high+dy],
    ]}));
    P.addEquipment('hullDetail',stowagePart(sectionSolid(sections)));
  }
}

function smFendersAndSkirts(P: TankBuilderPort): void {
  addT90SMFenderShoulders(P);
  for(const side of [-1,1]) {
    for(let i=0;i<6;i++) {
      const z0=-1.082+i*.716,z1=z0+.705,top=i===5?1.337:1.467;
      const inner=side>0?1.7813:1.77053,outer=inner+.01273;
      const cross=(low:number):readonly (readonly [number,number])[]=>{
        const a=Math.min(side*inner,side*outer),b=Math.max(side*inner,side*outer);
        return [[a,low],[b,low],[b,top],[a,top]];
      };
      P.addExternalArmor('hull',sectionSolid([{z:z0,ring:cross(.52)},{z:(z0+z1)/2,ring:cross(.4411)},{z:z1,ring:cross(.52)}]));
      for(const dz of [.08,.61])P.addEquipment('hullDetail',box(.095,.059,.063),side*1.739,top-.108,z0+dz);
      // (267, S3: "plain slabs") the screen's two Relikt container lids over its scalloped hem, as on the T-90M's
      P.addEquipment('hullDetail',reliktLid(side,outer,z0+.022,z1-.022,()=>.985,()=>top-.03));
      P.addEquipment('hullDetail',reliktLid(side,outer,z0+.022,z1-.022,()=>.76,()=>.97));
    }
  }
  smFrontGuards(P);smRearCage(P);smRearFixtures(P);
}

function smFrontGuards(P:TankBuilderPort):void {
  // Curved sheet roof and separate inner return: the narrowing rounded nose
  // cannot be represented by a full-width low rectangular flap.
  // 267 (S1, blind critics: "the bow mudguards read as oversized wedges"): the roof's outer edge turns down in a 30 mm
  // pressed lip under its measured edge line; the inner return is a 10 cm lip back of the nose (it hung 30-60 cm, a wall
  // that closed the guard into a block from ahead); and from the hinge at z 3.83 the steep nose is a separate toe flap, tucked 1.5 mm
  // under the roof's front edge. Measured crown, shoulder, edge and plan unchanged.
  const rows:readonly(readonly[number,number,number,number,number,number,number])[]=[
    [3.220,.980,1.796,1.620,1.348,1.257,.750],
    [3.500,.9714,1.8064,1.668,1.325,1.238,.9037],
    [3.700,1.0082,1.8012,1.683,1.273,1.155,.7928],
    [3.750,1.0309,1.7919,1.658,1.230,1.104,.8143],
    [3.830,1.0677,1.7210,1.536,1.136,1.044,.8487],
    [3.900,1.1015,1.4604,1.385,1.026,.964,.8788],
    [3.950,1.1639,1.2407,1.201,.9454,.928,.9134],
    [3.962,1.186,1.197,1.191,.925,.922,.920],
  ];
  const at=(z:number)=>{let i=1;while(i<rows.length-1&&z>rows[i][0])i++;
    const a=rows[i-1],b=rows[i],t=(z-a[0])/(b[0]-a[0]);return a.map((v,k)=>v+(b[k]-v)*t) as unknown as typeof rows[number];};
  const main=[...rows.slice(0,4),[3.832,...at(3.832).slice(1)] as unknown as typeof rows[number]];
  const toe=[[3.826,...at(3.826).slice(1)] as unknown as typeof rows[number],...rows.slice(5)];
  for(const side of [-1,1]) {
    const section=(z:number,points:readonly(readonly[number,number])[]):SolidSection=>({z,
      ring:side>0?points:points.map(([x,y])=>[-x+.01371,y] as const).reverse()});
    const roof=(list:readonly(typeof rows[number])[])=>list.map(([z,inner,outer,shoulder,top,edge])=>section(z,
      [[inner,top-.014],[shoulder,top-.014],[outer-.012,edge-.014],[outer-.012,edge-.030],[outer,edge-.030],[outer,edge],[shoulder,top],[inner,top]]));
    const toeRoof=(list:readonly(typeof rows[number])[],drop:number)=>list.map(([z,inner,outer,shoulder,top,edge])=>section(z,
      [[inner,top-.014-drop],[shoulder,top-.014-drop],[outer,edge-.014-drop],[outer,edge-drop],[shoulder,top-drop],[inner,top-drop]]));
    // the return stays full depth over the nose (z 3.75 on), where it closes the narrowing toe and the bow fittings
    // (the decor's bow shackles) read its diagonal face
    const returns=(list:readonly(typeof rows[number])[],drop:number)=>list.map(([z,inner,, ,top,,low])=>{
      const foot=z<3.74?Math.max(low,top-.10):low;
      return section(z,[[inner,foot],[inner+.012,foot],[inner+.012,top-.002-drop],[inner,top-.002-drop]]);
    });
    P.addMudguard('t90sm-x-rounded-bow','hull',sectionSolid(roof(main)));
    P.addMudguard('t90sm-x-inner-return','hull',sectionSolid(returns(main,0)));
    P.addMudguard('t90sm-x-toe-flap','hull',sectionSolid([...toeRoof(toe.slice(0,1),.0155),...toeRoof(toe.slice(1),0)]));
    P.addMudguard('t90sm-x-toe-return','hull',sectionSolid([...returns(toe.slice(0,1),.0155),...returns(toe.slice(1),0)]));
    // the hinge along the joint, half proud of the roof's front edge
    const hx=(x:number)=>side>0?x:-x+.01371,hy=at(3.832)[4]-.003;
    P.addEquipment('hullDetail',cylX(.008,.52,10),hx(1.38),hy,3.833);
    for(const x of [1.17,1.38,1.59])P.addEquipment('hullDetail',cylX(.015,.11,12),hx(x),hy,3.833);
  }
}

type SideBin = { low:number; high:number; z0:number; z1:number; innerRear:number; outerRear:number; innerFront:number; outerFront:number };
function taperedSideBins(P: TankBuilderPort,d: Datum,p: SideBin): void {
  for(const side of [-1,1]) {
    const section=(z:number,inner:number,outer:number): SolidSection=>{
      const left=Math.min(side*inner,side*outer)-d.yaw[0],right=Math.max(side*inner,side*outer)-d.yaw[0];
      return {z:z-d.yaw[2],ring:[[left,p.low-d.yaw[1]],[right,p.low-d.yaw[1]],[right,p.high-d.yaw[1]],[left,p.high-d.yaw[1]]]};
    };
    P.addEquipment('turretDetail',sectionSolid([section(p.z0,p.innerRear,p.outerRear),section(p.z1,p.innerFront,p.outerFront)]));
    for(let j=0;j<3;j++)onTurret(P,d,'turretDark',box(.021,.05,.024),side*(p.outerRear+(p.outerFront-p.outerRear)*(j+.5)/3),p.high-.08,p.z0+(p.z1-p.z0)*(j+.5)/3);
  }
}

function modernBins(P: TankBuilderPort,d: Datum,sm: boolean): void {
  if(sm) {
    smSideBins(P);
    onTurret(P,d,'turretPermanentMarkingSurface',box(1.324,.497,.883),.013,1.970,-1.917);
    onTurret(P,d,'turretDetail',box(1.569,.355,.402),.02,2.007,-2.486);
    onTurret(P,d,'turretDetail',box(.46,.44,.94),.91,1.963,-1.81);
    addT90SMRearBasket(P);
    return;
  }
  taperedSideBins(P,d,{low:1.431,high:1.600,z0:-1.592,z1:-.293,innerRear:.739,outerRear:1.02,innerFront:1.11,outerFront:1.412});
  mMidFoldedSupports(P);
  mForwardFoldedSupports(P);
  // the flank baskets (the source's 'Rear turret basket.001/.002') are stowage (stowagePart.ts, 267)
  for(const side of [-1,1]) {
    const shift=.0181;
    onTurret(P,d,'turretDetail',stowagePart(box(.248,.3866,.940)),shift+side*.9675,1.7539,-1.0947,0,side*.345);
    onTurret(P,d,'turretDetail',stowagePart(box(.261,.0162,.950)),shift+side*.9675,1.9553,-1.095,0,side*.345);
    onTurret(P,d,'turretDetail',stowagePart(box(.252,.3866,.355)),shift+side*1.2192,1.7539,-.4554,0,side*.1);
  }
  onTurret(P,d,'turretPermanentMarkingSurface',box(.34,.41,.87),-.77,1.756,-2.023);
  mTurretBasket(P);
}

function mTurretBasket(P:TankBuilderPort):void {
  // 267: the bustle basket is stowage (stowagePart.ts), rails, posts and feet.
  // The bustle rail is asymmetric: short rounded left corner and a longer
  // swept right return. A centered rectangular fence misstates both sides.
  const path:readonly(readonly[number,number,number])[]=[
    [-.773,-2.463,1.9068],[-.764,-2.64,1.9068],[-.657,-2.802,1.9128],
    [.810,-2.800,1.9128],[.860,-2.700,1.9128],[.901,-2.320,1.9277],[.973,-1.604,1.9277],
  ];
  for(let row=0;row<7;row++)for(let i=0;i<path.length-1;i++) {
    const [x0,z0,top0]=path[i],[x1,z1,top1]=path[i+1],length=Math.hypot(x1-x0,z1-z0);
    const y=(top0+top1)/2-(6-row)*.0555;
    // coordinator 2026-10-15 (the owner's T-90M remake still: the basket read as a solid block at mid range): 12 mm
    // flats, not 3 mm, so the seven rails read as open bars over the bustle at any range
    onTurret(P,M,'turretDetail',stowagePart(box(.0306,.012,length)),
      (x0+x1)/2,y,(z0+z1)/2,0,Math.atan2(x1-x0,z1-z0));
  }
  for(const [x,z,top]of path)onTurret(P,M,'turretDetail',stowagePart(box(.016,.333,.0306)),x,top-.1665,z);
  for(const x of [-.60,.60])onTurret(P,M,'turretDetail',stowagePart(box(.046,.029,.253)),x,1.581,-2.674);
  // 286 (stowage-kits; the Tagil's floor, Main 12-14): on a kit vehicle the basket had only its two feet, so its kit stood
  // on one foot over open air (the Proryv's cans 3 mm into it, accessoryContact). Its floor: six 30 x 5 mm flat bars
  // across the bay (stowageRacks.ts LIVED_IN_RACKS.t90m, x -0.767..0.778, z -2.68..-2.354 in the turret's frame) on the
  // feet and two 20 mm bearers inboard of them, the bars' tops the rack's floor
  if(!STOWAGE_KIT_IDS.has(P.spec.id))return;
  for(const x of [-.42,.42])onTurret(P,M,'turretDetail',stowagePart(box(.02,.02,.34)),x,1.5855,-2.630);
  for(let i=0;i<6;i++)onTurret(P,M,'turretDetail',stowagePart(box(1.50,.005,.03)),.0235,1.598,-2.769+i*.0594);
}

function mForwardFoldedSupports(P:TankBuilderPort):void {
  // Broad canted armor carrier with an outer return fold. The front corner
  // drops to Y1.624; neither a full-height box nor a flat sheet fits it.
  mFoldedSupports(P,[
    [.175,1.608,1.630,1.610,1.879,1.494,1.909,1.906],
    [.250,1.556,1.646,1.618,1.829,1.508,1.907,1.883],
    [.487,1.389,1.687,1.645,1.407,1.556,1.910,1.817],
    [.600,1.497,1.707,1.658,1.471,1.578,1.844,1.786],
    [.700,1.605,1.720,1.669,1.531,1.591,1.781,1.756],
    [.830,1.739,1.746,1.744,1.619,1.621,1.625,1.624],
  ]);
}

type FoldedSupportStation=readonly[number,number,number,number,number,number,number,number];
function mFoldedSupports(P:TankBuilderPort,rows:readonly FoldedSupportStation[]):void {
  for(const side of [-1,1]) {
    const sections=rows.map(([z,inner,outer,roofX,lowInner,lowOuter,highInner,highOuter]):SolidSection=>{
      const x=(v:number):number=>side<0?-v:v+2*M.yaw[0];
      const r:readonly(readonly[number,number])[]=[[x(inner),lowInner],[x(outer),lowOuter],
        [x(roofX),highOuter],[x(inner),highInner]];
      return {z,ring:side>0?r:r.slice().reverse()};
    });
    onTurret(P,M,'turretDetail',sectionSolid(sections),0,0,0);
  }
}

function mMidFoldedSupports(P:TankBuilderPort):void {
  mFoldedSupports(P,[
    [-.365,1.330,1.333,1.333,1.570,1.572,1.733,1.734],
    [-.350,1.315,1.361,1.361,1.548,1.572,1.736,1.738],
    [0,1.221,1.507,1.503,1.413,1.534,1.787,1.832],
    [.250,1.328,1.610,1.552,1.395,1.507,1.856,1.905],
    [.487,1.38655,1.38692,1.38680,1.40594,1.40609,1.40917,1.40917],
  ]);
  for(const side of [-1,1]) {
    const x=side<0?-1.5608:1.5608+2*M.yaw[0];
    onTurret(P,M,'turretDetail',box(.0348,.3913,.399),x,1.7003,.086,0,side*.391);
  }
}

function smSideBins(P:TankBuilderPort):void {
  // Thin sloping upper shelves and the actual narrow stowage cases are
  // distinct equipment. A full-depth, full-length wedge fills absent air.
  addT90SMLeftLauncherShelf(P);
  for(const side of [1]) {
    const rear=side<0?-1.50:-1.21,front=side<0?.20:-.38;
    const rearInner=side<0?.737:.838,rearOuter=rearInner+.315;
    const frontInner=side<0?1.211:1.057,frontOuter=side<0?1.518:1.352;
    const profile=(z:number,inner:number,outer:number):SolidSection=>{
      const r:readonly(readonly[number,number])[]=[[inner,2.153],[outer,2.153],[outer,2.164],[inner,2.164]];
      return {z,ring:side>0?r:r.map(([x,y])=>[-x,y] as const).reverse()};
    };
    onTurret(P,S,'turretDetail',sectionSolid([
      profile(rear,rearInner,rearOuter),profile(front,frontInner,frontOuter),
    ]),0,0,0);
  }
  const cases:readonly(readonly[number,number,number,number,number])[]=[
    [-1.206,1.997,-1.059,.120,1.056],
    [1.263,1.988,-.865,.110,.800],
  ];
  for(const [x,y,z,w,len]of cases) {
    const a=Math.sign(x)*.27;
    onTurret(P,S,'turretDetail',box(w,.350,len),x,y,z,0,a);
    onTurret(P,S,'turretDetail',box(w+.014,.013,len+.012),x,y+.180,z,0,a);
  }
  smLeftForwardCase(P);
  smFoldedSideBodies(P);
}

function smLeftForwardCase(P:TankBuilderPort):void {
  // Source13977's cover slopes across the narrow case and has a separate
  // small inner bevel. Its bounding-box maximum is not a flat lid height.
  const c=Math.cos(.274),s=Math.sin(.274),lo=-1.49690,hi=-1.40233;
  const top=(u:number,v:number,bevel=false):number=>{
    const x=c*u-s*v,z=s*u+c*v;
    return bevel?(.1171492375-.7824918742*x-.2203618461*z)/.5823633948:
      (2.5792408888+.5692412495*x+.1600834040*z)/.8064351826;
  };
  const section=(z:number):SolidSection=>{
    const d0=top(lo,z)-top(lo,z,true),d1=top(hi,z)-top(hi,z,true);
    const peak=lo+(hi-lo)*(-d0)/(d1-d0);
    return {z,ring:[[lo,1.81344],[hi,1.81344],[hi,top(hi,z,true)],
      [peak,top(peak,z)],[lo,top(lo,z)]]};
  };
  onTurret(P,S,'turretDetail',sectionSolid([section(-.17491),section(.62451)]).rotateY(-.274),0,0,0);
}

type SmSideBodyStation=readonly[number,number,number,number,number];
function smFoldedSideBodies(P:TankBuilderPort):void {
  const left:readonly SmSideBodyStation[]=[
    [.2087,1.2112,1.6131,1.807,2.1637],[.3653,1.2537,1.6476,1.6876,2.1616],
    [.5219,1.2960,1.6821,1.6977,2.1589],[.6784,1.3314,1.7166,1.7079,2.1497],
    [.8350,1.6329,1.7511,1.7787,2.0414],[.9916,1.7823,1.7855,1.9002,1.9434],
  ];
  const right:readonly SmSideBodyStation[]=[
    [-.3801,1.407,1.4447,1.8009,2.1646],[-.2394,1.432,1.4851,1.7871,2.1249],
    [-.0987,1.4503,1.5255,1.7734,2.0042],[.0420,1.4687,1.5659,1.7597,2.0047],
    [.1827,1.3196,1.6064,1.7461,2.0955],[.3234,1.3612,1.6469,1.7332,2.1101],
    [.4641,1.4027,1.6875,1.7202,2.1247],[.6048,1.4438,1.7280,1.7073,2.1393],
    [.7455,1.5433,1.7686,1.6943,2.0901],[.8862,1.6708,1.8091,1.7987,2.0026],
    [1.0268,1.8075,1.8112,1.9108,1.9151],
  ];
  smSideBody(P,-1,left);smSideBody(P,1,right);
}

function smSideBody(P:TankBuilderPort,side:number,rows:readonly SmSideBodyStation[]):void {
  // Closed folded carrier with real roof crossfall and an underside which
  // rises sharply outboard. Section bounds alone must not become a box.
  const sections=rows.map(([z,inner,outer,low,high]):SolidSection=>{
    const width=outer-inner,spread=Math.min(1,width/(side<0?.386:.285));
    const knee=inner+width*(side<0?.61:.37),outerHigh=high-spread*(side<0?.135:.120);
    const outerLow=Math.min(outerHigh-.003,low+.20*spread),kneeLow=Math.min(outerLow,low+.035*spread);
    const kneeHigh=high-spread*(side<0?.017:.027);
    const r:readonly(readonly[number,number])[]=[[inner,low],[knee,kneeLow],[outer,outerLow],
      [outer,outerHigh],[knee,kneeHigh],[inner,high]];
    return side<0?smLeftCarrierSection(z,r):{z,ring:r};
  });
  // (269) the end caps keep their collinear edge stations in real faces, never in zero-area ones (18 zero normals)
  onTurret(P,S,'turretDetail',sectionSolid(sections,{preserveCapBoundary:true}),0,0,0);
}

function smLeftCarrierSection(z:number,original:SolidSection['ring']):SolidSection {
  const [inner,knee,outer]=[original[5],original[4],original[3]];
  const xs=Array.from({length:25},(_,i)=>inner[0]+(outer[0]-inner[0])*i/24);
  xs.push(knee[0],...t90SMLeftCarrierBreakpoints(z,-outer[0],-inner[0]).map(x=>-x));
  xs.sort((a,b)=>a-b);
  for(let i=1;i<xs.length;i++)xs[i]=Math.max(xs[i],xs[i-1]+.000002);
  const sourceRoof=(x:number):number=>{
    const [a,b]=x<=knee[0]?[inner,knee]:[knee,outer];
    const prior=a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]);
    return t90SMLeftCarrierRoof(-x,z,prior);
  };
  // Preserve the three original underside vertices. Extra roof subdivisions
  // resolve the independent sheet-plane/crown breaks; later sections remain
  // coplanar subdivisions of their original source-measured faces.
  const bottom=original.slice(0,3).map(([x,y])=>[x,Math.min(y,sourceRoof(x)-.003)] as const);
  const upper=xs.slice().reverse().map(x=>[x,sourceRoof(x)] as const);
  return {z,ring:[...bottom,...upper].map(([x,y])=>[-x,y] as const).reverse()};
}

function modernCupolas(P: TankBuilderPort,d: Datum,sm: boolean): void {
  if(sm){smCupolas(P);return;}
  const commanderX=sm?.70:-.61,roof=d.roof;
  const commanderZ=sm?-.06046:-.17;
  const commanderY=sm?2.341:2.121,commanderTop=sm?2.420:2.273;
  P.addCupola('turret',cylY(sm?.36992:.38,sm?.14:.21,32).scale(1,1,sm?1.0386:1),commanderX-d.yaw[0],commanderY-d.yaw[1],commanderZ-d.yaw[2]);
  onTurret(P,d,'turretDetail',cylY(sm?.318:.35,.044,32),commanderX,commanderTop,commanderZ);
  for(let i=0;i<6;i++) {
    const a=i*Math.PI/3;
    onTurret(P,d,'turretDark',box(.11,.07,.08),commanderX+Math.sin(a)*.31,commanderTop-.045,commanderZ+Math.cos(a)*.31,0,a);
  }
  const loaderX=sm?-.49502:.535,loaderZ=sm?-.34206:-.35;
  P.addCupola('turret',cylY(sm?.36233:.35,.07,32).scale(1,1,sm?.7291:1),loaderX-d.yaw[0],roof+.012-d.yaw[1],loaderZ-d.yaw[2]);
  onTurret(P,d,'turretDetail',cylY(sm?.332:.32,.035,28).scale(1,1,sm?.7291:1),loaderX,roof+.036,loaderZ);
  onTurret(P,d,'turretDetail',box(.17,.020,.038),loaderX,roof+.060,loaderZ+.12);
}

function smCupolas(P:TankBuilderPort):void {
  P.addCupola('turret',cylY(.36992,.0982,32).scale(1,1,1.0386),.70042-S.yaw[0],2.32193-S.yaw[1],-.060455-S.yaw[2]);
  const lid=new THREE.LatheGeometry([new THREE.Vector2(0,2.36804),new THREE.Vector2(.32867,2.36804),
    new THREE.Vector2(.318,2.400),new THREE.Vector2(.283,2.43832),new THREE.Vector2(0,2.43832)],32).scale(1,1,1.0494);
  onTurret(P,S,'turretDetail',lid,.70153,0,-.08766);
  for(let i=0;i<6;i++) {
    const a=i*Math.PI/3;
    onTurret(P,S,'turretDark',box(.103,.040,.072),.70042+Math.sin(a)*.31,2.351,-.060455+Math.cos(a)*.32,0,a);
  }
  P.addCupola('turret',cylY(.36233,.03838,32).scale(1,1,.7291),-.49502-S.yaw[0],2.30548-S.yaw[1],-.34206-S.yaw[2]);
  onTurret(P,S,'turretDetail',box(.167,.018,.038),-.49502,2.330,-.22206);
}

function modernSight(P: TankBuilderPort,d: Datum,sm: boolean): void {
  if(!sm){mSight(P);return;}
  const x=-.693,z=.311,y=2.375;
  onTurret(P,d,'turretDetail',cylY(.178,.045,24),x,y-.146,z);
  onTurret(P,d,'turretDetail',box(.387,.30,.280),x,y,.2645);
  const section=(z:number,half:number,top:number):SolidSection=>({z,ring:[
    [x-half,2.244],[x+half,2.244],[x+half,top],[x-half,top],
  ]});
  onTurret(P,d,'turretDetail',sectionSolid([section(.4045,.1935,2.5365),section(.490,.110,2.5365)]),0,0,0);
  // the window frame stands on the hood's front face (it stood 2.5 mm off it)
  onTurret(P,d,'turretDark',box(.285,.17,.025),x,y+.015,z+.190);
  onTurret(P,d,'turretGlass',box(.22,.13,.012),x,y+.015,z+.207);
  onTurret(P,d,'turretDetail',box(.387,.0115,.280),x,2.53075,.2645);
  for(const fx of [-.83263,-.55403]) {
    onTurret(P,d,'turretDetail',box(.01322,.21982,.013),fx,2.35383,.50011);
    onTurret(P,d,'turretDetail',box(.01322,.012,.134),fx,2.45774,.56061);
  }
}

function mSight(P:TankBuilderPort):void {
  const rows:readonly(readonly[number,number,number])[]=[
    [.048,.151,2.240],[.120,.181,2.276],[.230,.197,2.3124],[.350,.165,2.3124],[.420,.010,2.3124],
  ];
  onTurret(P,M,'turretDetail',sectionSolid(rows.map(([z,half,high])=>({z,ring:[
    [.52195-half,1.97976],[.52195+half,1.97976],[.52195+half,high],[.52195-half,high],
  ]}))),0,0,0);
  onTurret(P,M,'turretDark',box(.167,.130,.012),.52195,2.162,.391);
  onTurret(P,M,'turretGlass',box(.130,.103,.009),.52195,2.162,.400);
  onTurret(P,M,'turretDetail',box(.4261,.01181,.9900),.42208,2.00295,-2.02317);
}

function modernMRws(P: TankBuilderPort): void {
  const d=M,x=-.426,z=-1.031;
  const station=beginAuxiliaryStation(P,{name:'modernMRws',caliberMm:12.7,yaw:[-0.426-d.yaw[0],2.059-d.yaw[1],-1.031-d.yaw[2]],pivot:[-0.154-d.yaw[0],2.759-d.yaw[1],-1.17-d.yaw[2]],muzzle:[-0.154-d.yaw[0],2.763-d.yaw[1],-0.132-d.yaw[2]]});
  const weapon=sourceMachineGun(P,d.yaw,undefined,{barrelFrom:-.65});
  onTurret(P,d,'turretDetail',cylY(.309,.291,28).scale(1,1,1.342),x,2.059,z);
  addT90MRwsHousing(P);
  // roof-guns-292: the housing's sight window in its framed recess, roof hatch and lifting eyes, the race's bolts, a
  // trunnion arm bolted to the housing's roof, and an armoured trough round the gun (outer wall, front plate cut for the
  // barrel, floor) that stands still while the gun lays in it. A plate used to pitch through the housing and the receiver.
  const q=Boolean(P.q),put=(bucket:string,g:THREE.BufferGeometry,px:number,py:number,pz:number):void=>onTurret(P,d,bucket,g,px,py,pz);
  const add=bucketSink(put,-.154,2.763,-1.17,q,true),house=bucketSink(put,-.4263,0,-.971,q,true);
  bolts(house,'steel',ringPoints(q?14:8,1,.1).map(([a,b]):XYZ=>[.268*a,2.2045,-.060+.355*b]),'y+',.009,.008);
  const face=placed(house,0,2.500,.0915,-.107);
  sightWindow(face,0,0,0,.205,.245);
  face('paint',bevelled(.250,.012,.060,.003,.003),0,.150,.020);
  roofHatch(house,q,-.030,2.700,-.040,.200,.160);
  for(const s of [-1,1])liftingEye(house,q,s*.130,2.699,.085,.014);
  bolts(house,'steel',([[-.150,-.075],[-.165,.030],[.090,-.150],[-.060,-.185]]as const).map(([a,b]):XYZ=>[a,2.700,b]),'y+',.007,.006);
  trunnionArms(add,q,{arm:.076,t:.022,sides:[-1],foot:-.063,low:[.008,.118],boss:.044,cradle:.060,drive:0});
  const wall:XY[]=[[-.228,-.300],[-.196,-.372],[.020,-.372],[.052,-.330],[.052,-.020],[.010,.030],[-.110,.030],[-.160,-.020],[-.228,-.090]];
  add('paint',cutPlate(wall,.016,.004),.142,0,0);
  add('paint',bevelled(.020,.030,.230,.005,.005),.148,-.330,-.080);
  bolts(add,'steel',([[-.20,-.29],[-.20,-.12],[-.10,-.29],[.03,-.29],[.03,-.05],[-.06,.005]]as const).map(([a,b]):XYZ=>[.150,b,a]),'x+',.008,.007);
  serviceHatch(add,q,1,.153,-.160,-.095,.150,.150);
  add('paint',facePlate([[-.058,-.372,.050],[.140,-.372,.050],[.140,-.022,.050],[.072,-.022,.050],[.072,-.135,.050],[-.058,-.135,.050]],.016,.004,[0,0,-.4]));
  bolts(add,'steel',([[-.035,-.345],[.118,-.345],[.110,-.060],[-.035,-.165]]as const).map(([a,b]):XYZ=>[a,b,.050]),'z+',.008,.007);
  add('paint',bevelled(.200,.014,.196,.004,.004),.042,-.366,-.052);
  add('paint',facePlate([[-.058,-.372,-.146],[.140,-.372,-.146],[.140,-.272,-.146],[-.058,-.272,-.146]],.014,.004,[0,0,0]));
  bolts(add,'steel',[-.030,.115].map((a):XYZ=>[a,-.310,-.153]),'z-',.007,.006);
  // the shaft from the trough's wall to the cradle, with its cap outside
  add('steel',turnedX([[0,.054],[.024,.054],[.024,.126],[.034,.126],[.034,.158],[.026,.164],[0,.164]],q?14:9));
  station.mark('yaw');
  // Owner 2026-10-28 ("... show actual machine guns that need to be actual machine guns of current dimensions"): the
  // remote Kord is the fleet's Kord construction (libraryRoofMg.ts libraryStationGun) on the station's bore and muzzle,
  // in place of the traced receiver block, rods and the cover box that hid them.
  libraryStationGun(weapon,{cls:'kord',x:-.154,boreY:2.763,pivotZ:-1.17,muzzleZ:-.132});
  // the gun's own steel cradle and the heat shield over its barrel's root, where the brow plate was
  const gun=stationSink(weapon,-.154,2.763,-1.17,q);
  kordTroughCradle(gun,q);
  station.attachPitch(weapon.finish());
}
/** The Kord's narrow steel cradle in the T-90M's trough: a ribbed tray under the receiver, two trunnion lugs, and the vented
 *  heat shield over the barrel's root on its two clamps. */
function kordTroughCradle(add:StationSink,q:boolean):void {
  add('steel',bevelled(.112,.014,.400,.003,.003),0,-.070,-.110);
  for(const s of [-1,1])add('steel',cutPlate([[-.300,-.074],[.080,-.074],[.080,-.050],[.030,-.040],[.020,.022],[-.020,.022],[-.030,-.040],[-.300,-.050]],.008,.002),s*.055,0,0);
  const hood:XY[]=[[-.052,-.012],[-.046,.030],[-.024,.050],[.024,.050],[.046,.030],[.052,-.012],[.046,-.012],[.040,.027],[.021,.044],[-.021,.044],[-.040,.027],[-.046,-.012]];
  add('steel',sectionSolid([{z:.130,ring:[...hood].reverse()},{z:.330,ring:[...hood].reverse()}]));
  for(const z of [.165,.295])add('steel',turned([[.016,z-.010],[.046,z-.010],[.046,z+.010],[.016,z+.010]],q?14:9));
  for(let i=0;i<4;i++)add('steel',box(.050,.006,.016),0,.052,.175+i*.036);
}

function modernSmRws(P: TankBuilderPort): void {
  const d=S;
  const station=beginAuxiliaryStation(P,{name:'modernSmRws',caliberMm:12.7,yaw:[0.553045-d.yaw[0],2.31421-d.yaw[1],-0.904605-d.yaw[2]],pivot:[0.581-d.yaw[0],2.987-d.yaw[1],-1.405-d.yaw[2]],muzzle:[0.584-d.yaw[0],3.035-d.yaw[1],-0.533-d.yaw[2]]});
  const weapon=sourceMachineGun(P,d.yaw);
  onTurret(P,d,'turretDetail',cylY(.299905,.17346,16).scale(1,1,.83672),.553045,2.31421,-.904605);
  addT90SMRwsBase(P);
  smRwsHousing(P);
  // Distinct rear-leaning folded hood, retaining the open weapon channel.
  smFoldedHood(P,.321,.519,.398,-1.621);
  smFoldedHood(P,.630,.790,.651,-1.595);
  smRwsDressing(P);
  station.mark('yaw');
  addSmRwsKord(weapon);
  station.attachPitch(weapon.finish());
}

/**
 * 2026-10-08 (tank-accessories round 5; wave 257 on the T-72B3M: "a square-section bar lying on a tall slab housing,
 * with no receiver, muzzle brake or ammunition box, so it does not read as a machine gun at all"): the station's 12.7 mm
 * Kord is the fleet's Kord construction in its remote form (its receiver section with the feed cover and the electric
 * trigger housing, the barrel with its gas tube and carrying handle, and the Kord's muzzle brake) instead of an 0.8 m
 * bar and a tube. It keeps the station's datum: the bore on 3.035 at x 0.584 and the muzzle at z -0.533. Its receiver
 * runs from the folded hoods' channel out over the housing, carried on a cradle floor with its column down to 2.904
 * (the old block's foot) and the trunnion axle across the channel at the pivot; the belt box stands on the housing's
 * roof against the right hood, on the gun's left, and its belt rises into the feed tray. The weapon's two stocks (dark
 * and the box's paint) stay the station's two collision parts.
 */
function addSmRwsKord(weapon: ReturnType<typeof sourceMachineGun>): void {
  const cls=MG_CLASSES.kord, s=Math.max(cls.s,MG_TRUE_SCALE_FLOOR.heavy);
  const bore=[.584,3.035] as const, muzzleZ=-.533, trayZ=-1.15;
  const off={x:bore[0],y:0,z:0};
  const slot=(name:string)=>name===MG_AMMO_CAN_SLOT||name===MG_CARTRIDGE_SLOT?'turretDetail' as const:'turretDark' as const;
  // the receiver's front face from the tray station; the barrel runs from it to the published muzzle
  const recZ=.06*s, trunZ=recZ+cls.rec[2]*s/2, front=trayZ-(recZ+.12*s)+trunZ;
  const kord=createPintleLayout({cls:'kord',scale:1,remote:true,ammo:false,mount:'external-cradle',feed:'left',
    barrelLength:muzzleZ-front-.10*s-cls.flashL*s-.011},{
    add(name,geometry,x=0,y=0,z=0,rx=0,ry=0,rz=0){
      weapon.add(slot(name),KIT.xform(geometry,x,y,z,rx,ry,rz),off.x,off.y,off.z);
    },
  });
  off.y=bore[1]-kord.trunY; off.z=front-kord.trunZ;
  addPintleReceiver(kord);
  addPintleBarrel(kord);
  // the belt box on the housing roof against the right hood's front face, and its belt into the feed tray
  const canW=.11, canH=.15, canD=.20, canX=bore[0]+kord.bodyW/2+.01+canW/2, canY=2.78+canH/2, canZ=-1.188+canD/2;
  weapon.add('turretDetail',moldedBox(canW,canH,canD,.008,1,.005),canX,canY,canZ);
  const mouthW=canW*.34, lidY=canY+canH/2;
  weapon.add('turretDetail',moldedBox(canW*1.04-mouthW,.01,canD*1.025,.006,1,.003),canX+mouthW/2,lidY+.005,canZ);
  weapon.add('turretDark',new THREE.BoxGeometry(mouthW*.86,.004,canD*.9),canX-canW/2+mouthW/2,lidY+.0005,canZ);
  weapon.add('turretDark',roundBar([canX+canW*.52,lidY,canZ-canD*.42],[canX+canW*.52,lidY,canZ+canD*.42],.0045,6),0,0,0);
  weapon.add('turretDark',new THREE.BoxGeometry(canW*.42,.034,.007),canX,lidY-.03,canZ+canD/2+.004);
  addPintleFeed(kord,[canX-canW/2+mouthW/2-off.x,lidY-.02-off.y,trayZ-off.z],lidY-off.y,.04,13);
  // the cradle floor under the receiver, its column down to the old block's foot, and the trunnion axle
  const floorTop=off.y;
  weapon.add('turretDark',new THREE.BoxGeometry(.094,.018,.30,1,1,3),.5805,floorTop-.009,-1.33);
  weapon.add('turretDark',new THREE.BoxGeometry(.06,floorTop-.018-2.904,.08),.5805,(floorTop-.018+2.904)/2,-1.405);
  weapon.add('turretDark',cylX(.02,.111,12),.5745,2.987,-1.405);
}

/** roof-guns-292: the station's bolted race, framed window, roof hatch and lifting eyes, the hoods' covers, hatch and trunnion
 * cap, and the rear plate with its louvres standing still with them (it pitched with the gun, through the hoods). */
function smRwsDressing(P:TankBuilderPort):void {
  const q=Boolean(P.q),add=bucketSink((bucket,g,x,y,z)=>onTurret(P,S,bucket,g,x,y,z),.5528,0,0,q,true);
  bolts(add,'steel',ringPoints(q?12:7,1,.26).map(([a,b]):XYZ=>[.262*a,2.4134,-.9762+.281*b]),'y+',.008,.007);
  // the window's frame in the recess, its wiper and the visor's bolts
  for(const s of [-1,1]){add('paint',bevelled(.200,.012,.022,.003,.003),0,2.653+s*.104,-.842);add('paint',bevelled(.012,.216,.022,.003,.003),s*.098,2.653,-.842);}
  add('steel',box(.006,.160,.006),-.030,2.645,-.844,0,0,.32);
  bolts(add,'steel',[-.075,0,.075].map((a):XYZ=>[a,2.7753,-.832]),'y+',.006,.005);
  roofHatch(add,q,-.055,2.7753,-.965,.170,.150);
  for(const [x,z]of [[-.130,-.880],[.030,-1.110]]as const)liftingEye(add,q,x,2.774,z,.013);
  // the right hood's outer face: a bolted cover, the service hatch and the trunnion's cap
  const R=.790-.5528,L=.321-.5528;
  boltedPlate(add,[[R+.006,2.560,-1.470],[R+.006,2.560,-1.225],[R+.006,2.760,-1.235],[R+.006,2.850,-1.300],[R+.006,2.850,-1.480]],.012,.003,[0,2.7,-1.4],.016,.006);
  serviceHatch(add,q,1,R+.010,2.690,-1.355,.120,.130);
  add('steel',turnedX([[.052,-.004],[.052,.010],[.038,.015],[.034,.008],[0,.008]],q?16:10),R,2.987,-1.405);
  bolts(add,'steel',ringPoints(5,.043,.4).map(([a,b]):XYZ=>[R+.011,2.987+b,-1.405+a]),'x+',.005,.004);
  boltedPlate(add,[[L-.006,2.560,-1.470],[L-.006,2.560,-1.225],[L-.006,2.700,-1.230],[L-.006,2.790,-1.320],[L-.006,2.790,-1.480]],.012,.003,[0,2.7,-1.4],.016,.006);
  // the rear plate between the hoods: bolted down both edges, louvred
  add('paint',bevelled(.440,.300,.035,.006,.006),.0022,2.633,-1.607);
  for(let i=0;i<5;i++)add('steel',box(.260,.008,.016),.0022,2.555+i*.034,-1.6255,.5);
  bolts(add,'steel',[-.195,.200].flatMap((x)=>[2.520,2.633,2.745].map((y):XYZ=>[x,y,-1.6245])),'z-',.008,.007);
}

function smRwsHousing(P:TankBuilderPort):void {
  const x=.5528,low=2.53203,high=2.77527;
  onTurret(P,S,'turretDetail',cylY(.21776,.1042,16).scale(1,1,1.073),x,2.47997,-.97564);
  // The four sloping side planes meet at the housing's middle, not at
  // two long constant-width side walls. Preserve the clipped rear/front
  // ends and the separate forward optical recess.
  const rows:readonly(readonly[number,number])[]=[[-1.14614,.11518],[-1.0716,.17178],[-.97564,.19585],[-.8796,.17178],[-.85356,.15098]];
  onTurret(P,S,'turretDetail',sectionSolid(rows.map(([z,half])=>({z,ring:[
    [x-half,low],[x+half,low],[x+half,high],[x-half,high],
  ]}))),0,0,0);
  for(const side of [-1,1]) {
    const cross=(outer:number):readonly(readonly[number,number])[]=>{
      const a=Math.min(x+side*.1087,x+side*outer),b=Math.max(x+side*.1087,x+side*outer);
      return [[a,low],[b,low],[b,high],[a,high]];
    };
    onTurret(P,S,'turretDetail',sectionSolid([{z:-.85356,ring:cross(.15098)},{z:-.80725,ring:cross(.11518)}]),0,0,0);
  }
  for(const y of [2.535,2.7718])onTurret(P,S,'turretDetail',box(.2174,.007,.0463),x,y,-.8304);
  // round 5 (2026-10-08; the coordinator: "a sensor window in dark smoked glass"): the optical recess is the station
  // sight's window in the glass role (it was a flat dark panel), drawn in the station's one glass stock
  onTurret(P,S,'turretGlass',box(.212,.222,.006),x,2.653,-.8505);
}

function smFoldedHood(P: TankBuilderPort,left:number,right:number,crown:number,rear:number): void {
  // Four folds measured on the independent hood cross-sections. The crown
  // rises from the raked rear, then descends at the front; a constant-Z
  // trapezoid incorrectly turns this supported sheet into a tall block.
  const rows:readonly (readonly [number,number,number])[]=[
    [rear,2.766,2.838],[-1.515,2.691,3.11521],[-1.380,2.4867,3.11521],
    [-1.320,2.4867,3.11521],[-1.194,2.4867,2.873],
  ];
  const leftHood=left<.6;
  onTurret(P,S,'turretDetail',sectionSolid(rows.map(([z,low,high]):SolidSection=>{
    // The outer left facet has measured lateral crossfall, independent of
    // the descending lower edge. Joining the crown directly to that lower
    // edge omitted 15–29 cm of the actual supported upper housing.
    const outerTop=leftHood?Math.min(high,2.1173+2.351*left):high;
    const plateau=leftHood?Math.max(left+.001,Math.min(right-.001,(high-2.1173)/2.351)):crown;
    const rightTop=leftHood?high:Math.min(high,3.22816-.17456*right);
    return {z,ring:[[left,low],[right,low],[right,rightTop],[plateau,high],[left,outerTop]]};
  })),0,0,0);
}

function modernSmRearAntenna(P: TankBuilderPort): void {
  // Separate bustle-mounted radio antenna, not the roof meteorological mast.
  // The source's four stepped cylinders rise from the permanent rear box.
  const x=.79786,z=-2.33438;
  onTurret(P,S,'turretDetail',box(.075,.089,.122),.7846,2.0515,-2.2807);
  onTurret(P,S,'turretDetail',cylY(.0644,.2522,16).scale(1,1,1.079),x,2.2170,z);
  onTurret(P,S,'turretDetail',cylY(.0198,.1515,12).scale(1,1,.903),x,2.4172,z);
  onTurret(P,S,'turretDetail',cylY(.0130,.1441,12).scale(1,1,.893),x,2.5640,z);
  onTurret(P,S,'turretDark',cylY(.0174,.4157,12).scale(1,1,.908),x,2.84357,z);
}

function modernRoof(P: TankBuilderPort,d: Datum,sm: boolean): void {
  modernCupolas(P,d,sm);modernSight(P,d,sm);
  if(sm){modernSmRws(P);modernSmRearAntenna(P);}else modernMRws(P);
  modernMasts(P,d,sm);
  if(!sm){mWarningReceivers(P);return;}
  // the laser-warning heads are seated on the roof edge (they stood 50 mm off it)
  for(const side of [-1,1]) P.snapGroup('t90sm-warning-head',()=>{
    onTurret(P,d,'turretDetail',box(.22,.13,.23),side*.88,d.roof+.02,-.86);
    onTurret(P,d,'turretGlass',box(.13,.071,.010),side*.88,d.roof+.025,-.7415);
  },{reachM:.10});
}

function mWarningReceivers(P:TankBuilderPort):void {
  const rows:readonly(readonly[number,number,number,number,number])[]=[
    [-1.004,.754,.910,1.991,2.055],[-.850,.7433,1.0768,2.020,2.174],[-.713,.808,.960,2.032,2.153],
  ];
  onTurret(P,M,'turretDetail',sectionSolid(rows.map(([z,left,right,low,high])=>({z,ring:[
    [left,low],[right,low],[right,high],[left,high-.020],
  ]}))),0,0,0);
  onTurret(P,M,'turretDetail',box(.2397,.1407,.2751),-1.1975,2.00056,-.44568);
  onTurret(P,M,'turretGlass',box(.126,.072,.010),.890,2.084,-.707);
  onTurret(P,M,'turretGlass',box(.126,.058,.010),-1.1975,2.016,-.303);
}

function modernMasts(P: TankBuilderPort,d: Datum,sm: boolean): void {
  const x=sm?-.284:.205,z=sm?-.928:-.879;
  if(sm) {
    // the mast's foot stands in the roof and its upper tube on the junction box (they stood 27 and 30 mm clear)
    onTurret(P,d,'turretDetail',cylY(.029,.52,12),x,2.475,z);
    onTurret(P,d,'turretDetail',box(.242,.065,.277),x,2.717,z);
    onTurret(P,d,'turretDetail',cylY(.042,.346,12),x,2.9195,z);
    onTurret(P,d,'turretDark',cylY(.014,.058,10),x,3.121,z);
    onTurret(P,d,'turretDetail',cylY(.081,.165,14),-.374,2.504,-.992);
    onTurret(P,d,'turretDetail',box(.064,.305,.069),-.952,2.393,-.201);
    onTurret(P,d,'turretDetail',cylY(.056065,.01944,24).scale(1,1,1.0958),-.95161,2.55520,-.20063);
    const warningCap=new THREE.LatheGeometry([
      new THREE.Vector2(0,2.56343),new THREE.Vector2(.054105,2.56343),
      new THREE.Vector2(.0393,2.60081),new THREE.Vector2(0,2.60081),
    ],24).scale(1,1,1.0772);
    onTurret(P,d,'turretDetail',warningCap,-.95161,0,-.20063);
    return;
  }
  // DVE-BS wind sensor: the source model's 92-108 mm post is kept for the
  // exemplar geometry gate (t90m 93.1/92 with it, 90.8 without); the real
  // mast is slimmer and reads better, recorded as an owner decision in
  // docs/tank-generation/history/fleet-visual-standard-20260911.md.
  onTurret(P,d,'turretDetail',cylY(.046,.482,12),x,2.260,z);
  onTurret(P,d,'turretDetail',cylY(.046,.092,12),x,2.541,z);
  onTurret(P,d,'turretDetail',cylY(.05396,.042,20).scale(1,1,1.364),.20521,2.608,z);
  onTurret(P,d,'turretDetail',cylY(.03771,.106,20).scale(1,1,1.502),.20521,2.682,z);
  const windHead=new THREE.LatheGeometry([
    new THREE.Vector2(.026,2.735),new THREE.Vector2(.04617,2.800),
    new THREE.Vector2(.03636,2.850),new THREE.Vector2(.02291,2.900),new THREE.Vector2(.02291,2.9352),
  ],24).scale(1,1,1.045);
  onTurret(P,d,'turretDetail',windHead,.20521,0,-.87908);
  onTurret(P,d,'turretDark',cylY(.0105,.0387,14).scale(1,1,1.376),.20530,2.9545,-.87972);
  onTurret(P,d,'turretDetail',cylY(.063,.126,14),.348,2.380,z);
  onTurret(P,d,'turretDetail',cylX(.018,.143,12),.2765,2.380,z);
}

type RoofStrip = readonly [number,number,number,number,number,number,number,number];
function roofArmorStrips(P: TankBuilderPort,d: Datum,rows: readonly RoofStrip[]): void {
  for(const [x,y,z,w,len,rx,rz,count] of rows) {
    for(let i=0;i<count;i++) {
      const step=len/count,localZ=(i+.5)*step-len*.5;
      const worldY=y-Math.sin(rx)*localZ,worldZ=z+Math.cos(rx)*localZ;
      P.addExternalArmor('turret',box(w,.075,step-.014),x-d.yaw[0],worldY-d.yaw[1],worldZ-d.yaw[2],rx,0,rz);
      onTurret(P,d,'turretDetail',box(w*.72,.018,.027),x,worldY+.041,worldZ-step*.29,rx,0,rz);
    }
  }
}

function sourceRoofArmor(P: TankBuilderPort,d: Datum): void {
  if(d===A) {
    roofArmorStrips(P,d,[[-.15,2.185,-.06,.23,.66,.055,0,3],[.09,2.185,-.06,.23,.66,.055,0,3],
      [-.43,2.171,-1.08,.28,.56,0,0,3],[-.13,2.171,-1.08,.28,.56,0,0,3],[.17,2.171,-1.08,.28,.56,0,0,3],
      [.70,2.071,.53,.23,.68,.15,.10,3],[.96,2.046,.45,.22,.50,.16,.13,2]]);
    return;
  }
  if(d===V) {
    roofArmorStrips(P,d,[[-.14,2.229,-.05,.25,.53,.075,0,3],[.13,2.218,.22,.25,.44,.12,0,2],
      [-.62,2.122,.78,.23,.47,.19,-.12,2],[.66,2.104,.82,.23,.58,.20,.13,3],
      [-.40,2.220,-.92,.27,.31,-.09,0,2],[.01,2.199,-.92,.28,.34,-.07,0,2]]);
    return;
  }
  if(d===M) {
    roofArmorStrips(P,d,[[-.19,2.001,.68,.32,.51,.21,0,3],[.15,2.001,.68,.29,.51,.21,0,3],
      [-.64,1.950,.91,.27,.43,.18,-.10,2],[-.91,1.966,.55,.27,.70,.15,-.15,3],
      [-1.18,1.924,.36,.24,.45,.17,-.18,2],[.80,1.914,.86,.23,.54,.18,.10,3],
      [1.06,1.923,.46,.23,.53,.16,.18,3],[.01,2.028,.20,.32,.35,.08,0,2]]);
    return;
  }
  roofArmorStrips(P,d,[[-.23,2.242,.62,.26,.70,.10,0,3],[.07,2.242,.62,.29,.70,.10,0,3],
    [-.72,2.216,.88,.25,.52,.11,-.10,3],[.85,2.194,1.01,.24,.58,.17,.11,3],
    [-1.05,2.183,.73,.25,.50,.18,-.14,2],[1.10,2.152,.78,.25,.55,.18,.17,3]]);
}

function buildT90AX(P: TankBuilderPort): void {
  frame(P,A);
  P.add('hull',hullSolid([
    [-3.43,1.138,1.265,1.250],[-3.10,1.138,1.412,.74],[-2.65,1.138,1.417,.402],
    [-1.36,1.138,1.425,.422],[-1.23,1.138,1.479,.422],[1.94,1.138,1.482,.415],
    [2.45,1.138,1.292,.415],[2.98,1.137,1.044,.600],[3.43,1.136,.839,.830],
  ]));
  P.gear=KIT.buildRunningGear(P,{style:'dished',wheelPattern:'pressed-six',wheelR:.351,wheelW:.438,wheelFaceDepthScale:.695,
    wheelZs:[-1.848,-1.002,-.147,.728,1.590,2.464],wheelY:.401,wheelZScale:1.084,
    xc:1.473,xcLeft:1.45825,xcRight:1.48365,trackW:.56712,trackTh:.030, // Russian X track standard 2026-09-12: band .030, pad .036, web .018
    sprocket:{z:-2.765,y:.748,r:.336,trackR:.280},idler:{z:3.200,y:.801,r:.289,trackR:.260},sprocketDepthScale:.715,idlerDepthScale:.855,
    // FSP-03 2026-09-25 (owner: rollers wherever the real vehicle has them): the T-72/T-90 family carries three
    // return rollers per side (FAS T-72 entry; the source `support wheels` node, docs/references/tanks/t90a_x.md);
    // the 2026-09-23 rollerless reading is reversed and the source-measured stations return byte-for-byte.
    rollers:[-1.6497,.3703,2.0961].map(z=>({z,y:1.00456,r:.110695})),rollerR:.110695,
    returnRollerWidthM:.1878,returnRollerInsetM:.14,
    topY:1.108,botY:.0535,paintedEnds:true,arms:true,coveredTop:true,linkPitchM:.15,
    trackShoeDimensions:{padHeight:.036,grouserHeight:.013,webHeight:.018,hornHeight:.100,pinRadius:.013,pinCentreY:0}});
  sourceWheelFaces(P,.351,.225,1.084);
  aFenders(P);
  classicSkirts(P,'kontakt5-source-a',1.312,-3.28,3.24);
  addT90AXFenderClosures(P);
  engineDeck(P,1.465,-3.36,1.91);aDrums(P);
  bowGear(P,1.092,3.207,false,[.90,1.0657,3.18,.9529,.4556],1.49);aGlacis(P);  // (release 240: the driver's station 1 cm lower, its periscopes under the turret's front corners)
  P.add('turret',turretSolid(A,[
    [-1.456,.105,2.088,1.522],[-1.10,.82,2.149,1.521],[-.58,1.028,2.205,1.519],
    [.05,1.286,2.154,1.515],[.515,1.476,2.096,1.513],[.84,1.23,2.056,1.512],
    [.98,1.112,2.024,1.511],
  ]));
  forkedFore(P,A,[[.98,1.112,2.024,1.511],[1.13,.985,1.99,1.511],[1.36,.783,1.903,1.510]],.27);
  // The aperture's inclined central seat terminates behind the mantlet.
  P.add('turret',turretSolid(A,[[.98,.27,2.024,1.511],[1.25,.27,1.568,1.510]]));
  ring(P,A,1.137);classicCheeks(P,A,false);classicSensors(P,A,1);classicRoof(P,A,1);smoke(P,A,false);sourceRoofArmor(P,A);
  mantlet(P,A,.59,1.69,1.02);addT90AGun(P);
}

function buildT90AVladimirX(P: TankBuilderPort): void {
  frame(P,V);
  P.add('hull',hullSolid([
    [-3.43,.997,1.285,1.273],[-3.15,1.123,1.514,.84],[-2.74,1.123,1.514,.48],
    [-1.10,1.123,1.514,.509],[.48,1.123,1.466,.509],[1.12,1.123,1.455,.438],
    [1.90,1.123,1.447,.414],[2.13,1.123,1.371,.414],[2.15,1.123,1.340,.414],
    [2.27,1.123,1.321,.414],[2.56,1.123,1.226,.414],[3.08,1.123,1.053,.643],
    [3.32,.73,1.035,.934],[3.43,.12,1.034,.997],
  ]));
  P.gear=KIT.buildRunningGear(P,{style:'rubber',wheelPattern:'pressed-six',wheelR:.368365,wheelW:.424,
    wheelZs:[-1.828225,-.94808,-.067935,.812205,1.69235,2.572495],wheelY:.439685,wheelZScale:1.03568,
    xc:1.449,trackW:.603,trackTh:.030,
    sprocket:{z:-2.70245,y:.80394,r:.36432,trackR:.290},idler:{z:3.31047,y:.87096,r:.23765,trackR:.223},
    // FSP-03 2026-09-25 (owner: rollers wherever the real vehicle has them): the T-72/T-90 family carries three
    // return rollers per side (FAS T-72 entry; the source `support wheels` node, docs/references/tanks/t90a_x.md);
    // the 2026-09-23 rollerless reading is reversed and the source-measured stations return byte-for-byte.
    rollers:[-1.55863,.39502,2.39302].map(z=>({z,y:.98969,r:.11452})),rollerR:.11452,
    returnRollerWidthM:.1172,returnRollerInsetM:.0983,
    topY:1.115,botY:.0605,paintedEnds:true,arms:true,coveredTop:true,linkPitchM:.155,
    trackShoeDimensions:{padHeight:.036,grouserHeight:.015,webHeight:.018,hornHeight:.125,pinRadius:.018,pinCentreY:-.003}});
  fenders(P,'t90a-vladimir-x',1.825,1.344);addT90VRearGuards(P);
  classicSkirts(P,'kontakt5-vladimir',1.344,-3.20,3.14);
  engineDeck(P,1.547,-3.39,2.00);
  // 2026-10-30 (Main's ruling A): 200 L drums (585 mm across, 880 mm long); the 732 mm drums read oversized. Same
  // centre station and bracket floor.
  fuelDrums(P,-4.1164,1.4435,.2925,.88,.59);
  // 2026-10-31: the smaller drums' fronts stand 100 mm off the hull's rear edge (-3.42), an enclosed slot in plan
  // (contig-phase-audit); each drum's cradle floor runs from under the deck edge to where it meets the drum's belly,
  // and out over the hull's rear ledge (x 1.15), closing the notch the stern corner leaves open between the deck and
  // that ledge (x 1.04-1.11, z -3.24 to -3.40, open to the ground in plan).
  for(const side of [-1,1])P.addEquipment('hullDetail',stowagePart(box(.98,.025,.355)),side*.68,1.278,-3.3975); // stowage (267)
  // 279: the bracket's foot runs to 10 mm ahead of the housing's axis (z 3.264), still on the nose ledge (flat at
  // y 1.04 to z 3.265, then the chamfer), so the housing's rear half stands on it (it stopped 4 mm behind the axis and
  // light passed under the housing 65 mm behind the aperture, here and on the 2006, which builds on this X)
  bowGear(P,1.174,3.27,false,[.80,1.1337,3.254,1.04,.075,.010],1.460);vGlacis(P);
  P.add('turret',turretSolid(V,[
    [-1.218,.12,2.055,1.884],[-1.04,.73,2.174,1.528],[-.55,.914,2.249,1.528],
    [-.37,1.04,2.2595,1.528],[.12,1.254,2.227,1.528],[.53,1.450,2.176,1.528],
    [.80,1.30,2.14,1.528],[1.15,1.03,2.052,1.528],[1.437,.775,1.964,1.542],
  ]));
  ring(P,V,1.023);classicCheeks(P,V,true);classicSensors(P,V,-1);classicRoof(P,V,-1);smoke(P,V,false);sourceRoofArmor(P,V);
  mantlet(P,V,.63,1.80,1.10);barrel(P,V,.095,4.54,.81);
}

function buildT90MX(P: TankBuilderPort): void {
  frame(P,M);
  P.add('hull',hullSolid([
    [-3.43,1.088,1.167,1.157],[-3.13,1.088,1.167,.682],[-3.00,1.088,1.167,.460],[-2.86,1.088,1.167,.348],
    [-2.01,1.088,1.150,.348],[-1.84,1.088,1.366,.348],[-1.22,1.088,1.339,.348],
    [1.89,1.088,1.339,.348],[2.52,1.088,1.115,.348],[3.04,1.088,.929,.556],
    [3.43,1.088,.790,.756],
  ]));
  P.gear=KIT.buildRunningGear(P,{style:'rubber',wheelPattern:'pressed-six',wheelR:.36455,wheelW:.438,wheelFaceDepthScale:.695,
    wheelZs:[-1.814,-.9455,-.0512,.8188,1.6715,2.5242],wheelY:.38544,wheelZScale:1.04465,
    xc:1.412,trackW:.608,trackTh:.030,sprocket:{z:-2.570,y:.737,r:.3305,trackR:.2605},idler:{z:3.148,y:.767,r:.2512},
    // Hidden support circles are inferred below the independently measured
    // source return-course height; source M omits their separate meshes.
    // FSP-03 2026-09-25 (owner: rollers wherever the real vehicle has them): the T-72/T-90 family carries three
    // return rollers per side (FAS T-72 entry; the source `support wheels` node, docs/references/tanks/t90a_x.md);
    // the 2026-09-23 rollerless reading is reversed and the source-measured stations return byte-for-byte.
    rollers:[-1.65,.37,2.096].map(z=>({z,y:.9354,r:.101})),rollerR:.101,
    returnRollerWidthM:.188,returnRollerInsetM:.14,
    topY:1.0454,botY:.038,paintedEnds:true,arms:true,coveredTop:true,linkPitchM:.157,
    // Owner source: outer shoe0.0334 m; complete central guide0.0871 m.
    // These are independent native casting dimensions, not a radial squash.
    trackShoeDimensions:{padHeight:.036,grouserHeight:.008,webHeight:.018,hornHeight:.054,pinRadius:.012,pinCentreY:0}});
  sourceWheelFaces(P,.36455,.225,1.04465);
  addT90MFenders(P);
  modernSkirts(P,1.335);
  addT90MEngineDeck(P);addT90MRearDrums(P);
  bowGear(P,1.115,3.31,true,[.87,1.0624,3.31,.8328,.3564],1.345,1.64,true);mGlacis(P);
  P.addEquipment('hullDetail',box(2.07,.028,.87),0,1.354,-1.694);
  // The external chin seats at 1.37 m. The separate source-visible internal
  // rotating neck extends down into the tub; it is not a hull body filler.
  P.add('turret',turretSolid(M,[
    [-2.597,.13,1.936,1.529],[-2.36,.615,2.003,1.49],[-1.57,.681,2.003,1.383],
    [-1.13,.805,2.017,1.372],[-.61,.98,2.031,1.37],[-.12,1.157,2.021,1.37],
    [.507,1.477,1.995,1.37],[.89,1.179,1.947,1.37],[.982,1.107,1.925,1.393],
  ]));
  forkedFore(P,M,[[.982,1.107,1.925,1.393],[1.18,.952,1.877,1.443],[1.426,.758,1.757,1.555]],.272);
  onTurret(P,M,'turretDetail',cylY(1.053955,.496,48).scale(1,1,.9526),.001973,1.127,-.11853);
  ring(P,M,1.058);modernCheeks(P,M,false);mFrontFixtures(P);modernBins(P,M,false);modernRoof(P,M,false);smoke(P,M,true);sourceRoofArmor(P,M);
  mantlet(P,M,.71,1.36,.871);barrel(P,M,.091,4.44,.74);
}

function buildT90SMX(P: TankBuilderPort): void {
  frame(P,S);
  const hullRows: readonly Station[] = [
    [-3.43,1.035,1.317,1.308],[-3.13,1.039,1.56,.81],[-2.85,1.039,1.56,.524],
    [-2.30,1.04,1.532,.579],[-1.15,1.07,1.533,.580],[-.88,1.07,1.574,.580],
    [1.25,1.062,1.571,.528],[1.88,1.057,1.47,.527],[2.64,1.05,1.213,.528],
    [3.05,1.030,1.045,.603],[3.43,1.006,.891,.881],
  ];
  P.add('hull',smHullTub(hullRows.map(([z,w,y,k]): Station => [z,w,smEngineDeckSupportRoof(z,y),k])));
  P.gear=KIT.buildRunningGear(P,{style:'dished',wheelPattern:'pressed-six',wheelR:.3981,wheelW:.40954,wheelFaceDepthScale:.69595,wheelTireInnerRadiusM:.342366,
    wheelZs:[-1.93988,-.98038,-.02818,.87757,1.77558,2.70061],wheelY:.45513,wheelZScale:1.05575,
    wheelYs:[.47202,.45513,.45513,.45513,.45513,.51461],roadWheelOutsetM:.015135,
    xc:1.40647,xcLeft:1.40818,xcRight:1.404765,trackW:.48891,trackTh:.030,
    sprocket:{z:-2.695,y:.8472,r:.37294,trackR:.3362,axialScaleLeft:.998011,axialScaleRight:1.026922},idler:{z:3.389,y:.8739,r:.2704,trackR:.2316},
    // FSP-03 2026-09-25 (owner: rollers wherever the real vehicle has them): the T-72/T-90 family carries three
    // return rollers per side (FAS T-72 entry; the source `support wheels` node, docs/references/tanks/t90a_x.md);
    // the 2026-09-23 rollerless reading is reversed and the source-measured stations return byte-for-byte.
    rollers:[-1.65,.37,2.096].map(z=>({z,y:1.055,r:.11})),rollerR:.11,
    returnRollerWidthM:.188,returnRollerInsetM:.14,
    sprocketDepthScale:.897,idlerDepthScale:.79,
    suspensionDimensions:{armWidthM:.07720,armHeightM:.161706555,armAxleHeightM:.194965059,
      armCenterAbsXM:1.14535,armCenterLeftAbsXM:1.144375,armCenterRightAbsXM:1.14633,
      anchorBossWidthM:.38471,anchorBossRadiusM:.066385,anchorBossCenterAbsXM:.92639,
      axleBossWidthM:.19207,axleBossRadiusM:.047265,axleBossCenterAbsXM:1.26208,anchorLiftM:.16946},
    topY:1.19,botY:.051,paintedEnds:true,arms:true,coveredTop:true,linkPitchM:.159,
    trackShoeDimensions:{padHeight:.036,grouserHeight:.0135,webHeight:.018,hornHeight:.0853,pinRadius:.012,pinCentreY:-.004}});
  sourceWheelFaces(P,.3981,.179,1.05575);
  smFendersAndSkirts(P);
  addT90SMEngineDeck(P);bowGear(P,1.068,3.46,true,[.85,1.0566,3.42,.8950,.4053,.005],1.54,1.81,false,false);addT90SMFrontEra(P);
  buildT90SMXTurret(P);
}

/** Complete SM upper assembly in its native frame; chassis remains untouched. */
export function buildT90SMXTurret(P: TankBuilderPort, customBustle=false): void {
  P.turretG.position.set(...S.yaw);
  P.gunG.position.set(S.gun[0]-S.yaw[0],S.gun[1]-S.yaw[1],S.gun[2]-S.yaw[2]);
  P.muzzleZ=S.muzzle-S.gun[2];P.topY=S.height-S.yaw[1];
  P.add('turret',turretSolid(S,[
    [-1.477,.728,2.2195,1.711],[-1.02,.868,2.22,1.711],[-.73,.957,2.252,1.565],
    [-.47,1.019,2.2893,1.532],[.04,1.184,2.278,1.532],[.56,1.337,2.226,1.532],
    [.954,1.439,2.193,1.532],[1.34,1.061,2.145,1.532],[1.54,.863,2.098,1.610],
    [1.734,.408,2.051,1.781],
  ]));
  ring(P,S,1.045);modernCheeks(P,S,true);
  if(!customBustle)modernBins(P,S,true);
  modernRoof(P,S,true);smoke(P,S,true);sourceRoofArmor(P,S);
  mantlet(P,S,.682,2.20,1.328);barrel(P,S,.096,4.90,.90);
  addT90SMGunSaddles(P);
}

export const T90_X_PROFILES = {
  t90a:{build:buildT90AX},t90a_vladimir:{build:buildT90AVladimirX},
  t90m:{build:buildT90MX},t90sm:{build:buildT90SMX},
} as const;
