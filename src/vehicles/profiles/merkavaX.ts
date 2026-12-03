import { markSmokeTube } from '../vehicleAuxiliaryGeometry.ts';
import { antennaPart } from './antennaPart.ts';
import { spareTrackPart, spareTrackRunTag } from '../spareTrackSeat.ts';
import { spareLinkBlock } from '../spareLinkGeometry.ts';
// Independent first-party Merkava X constructions. Source archives are local
// comparison inputs only; neither builder calls an earlier Merkava profile.
import * as THREE from 'three';
import {markFixedPaintedPanel} from './fixedPaintedPanel.ts';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import { KIT, FITTINGS, orientedSlab } from './kit.ts';
import { sectionSolid, type SolidSection } from './sectionSolid.ts';
import { profileSkirtGeometry, skirtBottomAt, skirtTopAt, type ProfileSkirt } from './profileSkirt.ts';
import { addGunFloodlight } from './gunFloodlight.ts';
import { onBore } from '../factoryGeometry.ts';
import { markEraHitFaces } from './eraHitFaces.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { merkava4RearFoldSolids } from './merkava4RearHull.ts';
import { addMerkavaXShoulderReturns } from './merkavaXShoulderReturns.ts';
import { addMerkava3dXFrontReturns } from './merkava3dXFrontReturn.ts';
import { addMerkava4XEndReturns } from './merkava4XEndReturns.ts';
import { merkavaXReturnRollers, lineMerkavaXUpperBand } from './merkavaXReturnRollers.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';
import { addBarakBowEquipment } from './merkavaBarakBow.ts';
import { barakEndStock } from './merkavaBarakEndStock.ts';
import { addBarakRearGuards } from './merkavaBarakRear.ts';
import { barakHullBody, addBarakRearCases } from './merkavaBarakRearBody.ts';
import { addBarakMeasuredRoofStock, addBarakCrewRoof, addBarakBasket, addBarakWhips } from './merkavaBarakTurret.ts';
import { buildFleetTrackShoe } from './abramsSourceXTrackShoe.ts';
import { addNamerSourceHull } from './namerSourceHull.ts';
import { addNamerSourceChassis } from './namerSourceChassis.ts';
import { addNamerSourceTurret } from './namerSourceTurret.ts';
import { addNamerSourceSupport } from './namerSourceSupport.ts';
import { namerWheelStock } from './namerWheelStock.ts';

const { box, cylZ, cylX, torus } = KIT;
const cylY = (radius: number, height: number, segments: number): THREE.BufferGeometry =>
  KIT.cylY(radius, radius, height, segments);
type Frame = { y: number; z: number; ground: number; center: number };
const MK3: Frame = { y: 1.68034, z: -.72418, ground: .02034, center: -.2258175 };
const MK4: Frame = { y: 1.605, z: -.3906, ground: 0, center: 0 };
const NAMER: Frame = { y: 2.10, z: -1.15, ground: 0, center: 0 };

export const MERKAVA3D_X_DATUMS = Object.freeze({
  hullLengthM: 7.9645, widthM: 3.976352, overallLengthM: 8.8382,
  roofHeightM: 2.59, overallHeightM: 5.15869,
  turretPivot: [0,MK3.y,MK3.z] as const,
  trunnion: [0,2.0898,1.4258] as const, muzzleZ: 4.8560,
  wheelStations: [-2.5495,-1.6665,-.5365,.3215,1.180,2.033] as const,
});
export const MERKAVA4_X_DATUMS = Object.freeze({
  hullLengthM: 7.60, widthM: 3.7768898, overallLengthM: 8.7050,
  roofHeightM: 2.565, overallHeightM: 4.9327283,
  turretPivot: [0,MK4.y,MK4.z] as const,
  trunnion: [0,1.9934619,1.93] as const, muzzleZ: 4.8055,
  wheelStations: [-2.062,-1.267,-.199,.739,1.617,2.417] as const,
});

function bodyStation(z: number, half: number, roof: number, floor: number, frame: Frame, inner: number, shoulderDepth = .19): SolidSection {
  const depth=roof-floor, bevel=Math.min(.06,depth*.2);
  const shoulder=roof-Math.min(shoulderDepth,depth*.32);
  return {z:z-frame.center,ring:[
    [-inner,floor+frame.ground],[inner,floor+frame.ground],
    [inner+.015,shoulder+frame.ground],[half,roof-bevel+frame.ground],
    [half-.025,roof+frame.ground],[-half+.025,roof+frame.ground],
    [-half,roof-bevel+frame.ground],[-inner-.015,shoulder+frame.ground],
  ]};
}


function topPart(P: TankBuilderPort, frame: Frame, slot: string, geometry: THREE.BufferGeometry,
  x: number,y: number,z: number,rx=0,ry=0,rz=0): void {
  P.addEquipment(slot,geometry,x,y+frame.ground-frame.y,z-frame.center-frame.z,rx,ry,rz);
}

function armorTile(P: TankBuilderPort, frame: Frame, side: number, rear: number, front: number,
  innerRear: number, outerRear: number, innerFront: number, outerFront: number,
  roofRear: number, edgeRear: number, roofFront: number, edgeFront: number, reactive = false): void {
  const ring = (inner: number, outer: number, roof: number, edge: number): [number,number][] => {
    const p: [number,number][]=[[inner,roof-.042],[outer,edge-.042],[outer,edge],[inner,roof]];
    return side<0?p.map(([x,y])=>[-x,y] as [number,number]).reverse():p;
  };
  const sections=[{z:rear-frame.center-frame.z,ring:ring(innerRear,outerRear,roofRear,edgeRear)},
    {z:front-frame.center-frame.z,ring:ring(innerFront,outerFront,roofFront,edgeFront)}];
  for(const s of sections)s.ring=s.ring.map(([x,y])=>[x,y+frame.ground-frame.y]);
  const geometry=sectionSolid(sections);
  P.add('turret',reactive?markEraHitFaces(geometry,[0,1,0]):geometry);
}

function handrail(P: TankBuilderPort, frame: Frame, x: number, rear: number, front: number, y: number): void {
  topPart(P,frame,'turretOpenLattice',box(.025,.025,front-rear),x,y,(front+rear)/2);
  for(const z of[rear,front])topPart(P,frame,'turretOpenLattice',box(.025,.17,.025),x,y-.082,z);
}

type LatticeSlot='turretOpenLattice'|'turretOpenLatticeDark';
function cageBar(P: TankBuilderPort, frame: Frame, a: [number,number,number], b: [number,number,number], width = .025, slot: LatticeSlot = 'turretOpenLattice'): void {
  const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),delta=end.clone().sub(start);
  const rotation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),delta.clone().normalize());
  const g=box(width,delta.length(),width).applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(rotation));
  const mid=start.add(end).multiplyScalar(.5);
  topPart(P,frame,slot,g,mid.x,mid.y,mid.z);
}

function chainCurtain(P: TankBuilderPort, frame: Frame, rear: number, half: number, railY: number, drop = .25): void {
  // Real separated rail-and-chain equipment; open space remains open.
  topPart(P,frame,'turretOpenLattice',box(half*2,.035,.035),0,railY,rear);
  // Fleet lane 2026-10-08 (accessories sweep: "the ball-and-chain fringe"): 23 identical rods at one pitch, one drop
  // and one ball height read as a picket fence. A fringe hangs about 5 cm apart: each chain takes its own pitch, drop
  // and sway, a few are missing, and the steel balls vary in size and height. Hashed from the index, so every build
  // hangs the same fringe. (2026-09-12: chains and balls stay bare steel; painted spheres read as a white fence.)
  const span=half*2-.10,n=Math.max(12,Math.round(span/.052))+1,pitch=span/(n-1);
  const jit=(i:number,k:number):number=>{
    let h=Math.imul(i+1,0x9e3779b1)^Math.imul(k+7,0x85ebca6b);
    h^=h>>>15;h=Math.imul(h,0x2c1b3c6d);h^=h>>>12;
    return (h>>>0)/4294967296-.5;
  };
  for(let i=0;i<n;i++){
    if(i>0&&i<n-1&&jit(i,1)>.42)continue;
    const x=-half+.05+i*pitch+jit(i,2)*pitch*.35,d=drop*(1+jit(i,3)*.3),lean=jit(i,4)*.07,z=rear+jit(i,5)*.012;
    topPart(P,frame,'turretOpenLatticeDark',box(.008,d,.008),x+Math.sin(lean)*d/2,railY-.015-Math.cos(lean)*d/2,z,0,0,lean);
    const r=.019*(1+jit(i,6)*.3);
    topPart(P,frame,'turretOpenLatticeDark',new THREE.SphereGeometry(r,7,5),x+Math.sin(lean)*d,railY-.015-Math.cos(lean)*d-r*.8,z);
  }
}

function hullBar(P: TankBuilderPort, a: [number,number,number], b: [number,number,number], width = .025, slot = 'hullDark'): void {
  const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),delta=end.clone().sub(start);
  const rotation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),delta.clone().normalize());
  const g=box(width,delta.length(),width).applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(rotation));
  const mid=start.add(end).multiplyScalar(.5);
  P.addEquipment(slot,g,mid.x,mid.y,mid.z);
}

function deckField(P: TankBuilderPort, slot: string, stations: readonly (readonly number[])[], depth: number): void {
  P.addEquipment(slot,sectionSolid(stations.map(([z,left,right,yl,yr])=>({z,ring:[
    [left,yl-depth],[right,yr-depth],[right,yr],[left,yl],
  ]}))));
}

function merkava3FrontDeck(P: TankBuilderPort): void {
  // Canonical source armor has three slopes and a raised left-center field.
  // The earlier uniform wedge sat 15–20 cm below these visible armor planes.
  // Release 240 (the owner: "make sure all tank turrets are clear of hulls"): the raised field and the crest stand to
  // 1.79 forward of z 1.6, under the turret's flat floor (1.800 to 2.3 m off the ring's axis); at 1.82-1.837 the turret
  // sat 4 cm in them at rest and swept them at every forward bearing. The access pack and hinge saddles below follow.
  deckField(P,'hull',[
    [.82,-1.24,.47,1.79,1.79],[1.057,-1.24,.47,1.79,1.79],
    [1.502,-1.24,.47,1.765,1.79],[2.068,-1.20,.40,1.728,1.7647],
    [2.656,-1.17,.35,1.659,1.659],
  ],.24);
  // The flatter central crest is separate from the left transverse bevel.
  deckField(P,'hull',[
    [1.502,-.648,.165,1.79,1.79],[1.836,-.495,.408,1.807,1.807],
    [2.068,-.495,.294,1.785,1.785],[2.656,-1.10,.215,1.659,1.659],
  ],.09);
  deckField(P,'hull',[[1.502,-1.24,-.648,1.765,1.79],
    [2.068,-1.20,-.495,1.727,1.785],[2.656,-1.17,-1.10,1.659,1.659]],.065);
  deckField(P,'hull',[[.82,.50,1.39,1.75972,1.75972],[1.40,.50,1.39,1.75972,1.75972],
    [1.77,.50,1.39,1.726,1.726],[2.69,.50,1.39,1.471,1.471]],.13);
  deckField(P,'hull',[[1.77,.949,1.25,1.759,1.759],
    [2.69,.949,1.25,1.504,1.504]],.050);
  deckField(P,'hullDetail',[[1.731,.516,.949,1.769,1.769],
    [2.692,.516,.949,1.5022,1.5022]],.03325);
  deckField(P,'hullDetail',[[2.687,-1.195,.43,1.636,1.636],
    [2.80,-1.195,.43,1.6055,1.6055],[3.074,-1.18,.296,1.523,1.523],
    [3.171,-1.175,.282,1.4906,1.4906]],.055);
  // Driver cover, transverse hinge and right-hand access cover are distinct
  // fitted parts, not a generic grille repeated over the entire glacis.
  // 2026-10-19 (owner float sweep): the driver cover stood 43 mm and its hinge 69 mm over the glacis; both drop onto it
  // 2026-10-21 (float-gaps 230): the cover keeps its source top (westXGeometry.selftest's shaped front clamp body); it
  // grows down instead, 22 -> 72 mm, so its sides reach 4-5 mm into the parallel glacis plate 45 mm under it.
  deckField(P,'hullDetail',[[2.79,-.67,-.53,1.675,1.675],
    [2.97,-.78,-.52,1.622,1.622],[3.119,-.81,-.55,1.576,1.576]],.072);
  P.addEquipment('hullDetail',torus(.084,.016,20,8),-.527,1.671,2.73,1.285);
  P.snapGroup('merkava3-driver-cover',()=>P.addEquipment('hullDetail',box(.21,.019,.033),-.666,1.626,3.005,.29,.16),{reachM:.08,mode:'down'});
  P.addEquipment('hullDetail',box(.649,.022,.4816),.88868,1.771,1.20122);
  P.addEquipment('hullDetail',box(.5413,.012,.2621),1.08541,1.788,1.26188);
  for(const x of[.6397,1.1070]){
    P.addEquipment('hullDetail',box(.183,.020,.186),x,1.76972,1.458);
    P.addEquipment('hullDetail',cylX(.025,.161,16),x,1.768,1.448);
    P.addEquipment('hullDetail',box(.12,.035,.070),x,1.779,1.516);
  }
  P.addEquipment('hullDetail',box(1.429,.026,.070),-.4414,1.481,3.211);
  for(const x of[-1.06,-.76,-.06,.20])P.addEquipment('hullDetail',cylX(.024,.10,12),x,1.488,3.215);
}

function merkava3SmokeTube(P: TankBuilderPort, side: number, row: number, i: number): void {
  const right=side>0,baseY=right?2.163:1.984,baseZ=right?1.173:.936;
  const rx=right?-.18:-.22,ry=side*.157;
  const x=side*(1.196+i*.0901+(row===0?.010:0));
  const y=baseY+(row? .087:.005)+(right?i*.0081:0);
  const z=baseZ+.088-i*.0143-(row?.017:0);
  const tube=new THREE.LatheGeometry([
    new THREE.Vector2(.043,-.124),new THREE.Vector2(.043,.124),
    new THREE.Vector2(.034,.124),new THREE.Vector2(.034,.045),
  ],16);tube.rotateX(Math.PI/2);
  topPart(P,MK3,'turretDetail',markSmokeTube(tube,[0,0,1],true),x,y-MK3.ground,z+MK3.center,rx,ry);
  topPart(P,MK3,'turretDark',cylZ(.034,.005,16),x,y-.020-MK3.ground,z-.047+MK3.center,rx,ry);
}

function merkava3SmokeBanks(P: TankBuilderPort): void {
  for(const side of[-1,1]){
    const right=side>0,baseY=right?2.163:1.984,baseZ=right?1.173:.936;
    const slope=right?.09:0,rx=right?-.18:-.22,ry=side*.157;
    // The asymmetric banks follow their different cheek seats; the outboard
    // bank is neither a mirrored floating box nor a six-disc decal.
    const g=box(.337,.152,.335);g.rotateX(rx);g.rotateY(ry);g.rotateZ(side*slope);
    topPart(P,MK3,'turretDetail',g,side*1.294,baseY-MK3.ground,baseZ+MK3.center);
    for(let row=0;row<2;row++)for(let i=0;i<3;i++)merkava3SmokeTube(P,side,row,i);
  }
}

/** Forged towing-eye plate, upright in the YZ plane with a lateral (X) bore. */
function towEyePlate(): THREE.BufferGeometry {
  const plate=new THREE.Shape();plate.absellipse(0,0,.0995*1.15,.0995,0,Math.PI*2,false,0);
  const bore=new THREE.Path();bore.absellipse(0,0,.0585*1.15,.0585,0,Math.PI*2,true,0);
  plate.holes.push(bore);
  const geometry=new THREE.ExtrudeGeometry(plate,{depth:.041,bevelEnabled:false,curveSegments:16});
  geometry.translate(0,0,-.0205);geometry.rotateY(-Math.PI/2);
  return geometry;
}

function merkava3HullDetails(P: TankBuilderPort): void {
  for(const side of[-1,1]){
    for(let i=0;i<10;i++){
      const z=-3.49+i*.648;
      const hem=i===0?.745:i===9?.726:.663;
      P.add('hull',box(.082,1.416-hem,.634),side*1.92,(hem+1.416)/2+MK3.ground,z+.317-MK3.center);
      for(const at of[z+.12,z+.49]){
        P.addEquipment('hullDetail',box(.037,.055,.13),side*1.968,1.356,at-MK3.center);
        P.addEquipment('hullDark',cylX(.016,.030,8),side*1.973176,1.356,at-MK3.center);
      }
    }
    P.addMudguard('merkava3d-x-front-shoulder','hull',orientedSlab(
      [side*1.18,1.39,3.45-MK3.center],[side*1.84,1.39,3.45-MK3.center],
      [side*1.84,1.47,2.78-MK3.center],[side*1.18,1.47,2.78-MK3.center],
      [side*1.18,1.44,3.58-MK3.center],[side*1.84,1.44,3.58-MK3.center],
      [side*1.84,1.55,2.78-MK3.center],[side*1.18,1.55,2.78-MK3.center],
    ));
    P.addMudguard('merkava3d-x-front-flap','hullRubber',box(.56,.36,.045),side*1.56,1.25,3.59-MK3.center,-.12);
    P.addMudguard('merkava3d-x-rear-flap','hullRubber',box(.74964,.40821,.05),side*1.4531,1.13577,-3.95226-MK3.center,.10);
    P.addMudguard('merkava3d-x-rear-hanger','hullDark',box(.72,.28,.36),side*1.475,1.47,-3.78-MK3.center);
    const z=side<0?2.90:2.28;
    P.addEquipment('hullDetail',box(.24,.23,.20),side*1.55,1.575,z-MK3.center);
    P.addEquipment('hullDark',box(.19,.17,.032),side*1.55,1.575,z+.105-MK3.center);
    P.addEquipment('hullGlass',markVehicleNightLens(box(.13,.11,.010), 'headlight'),side*1.55,1.575,z+.124-MK3.center);
    // Rear containers have a separate overhanging cap and horizontal ribs.
    P.addEquipment('hullDetail',box(.7399,.5649,.4767),side*.73815,1.22325+MK3.ground,-3.91415-MK3.center);
    P.addEquipment('hullDetail',box(.7781,.1323,.515),side*.75655,1.52955+MK3.ground,-3.9305-MK3.center);
    for(let i=0;i<5;i++)P.addEquipment('hullDetail',box(.735,.022,.019),side*.751,.9507+i*.120+MK3.ground,-4.164-MK3.center);
    P.addEquipment('hullDetail',torus(.068,.021,12,6),side*.69,.97,-3.38-MK3.center);
    // The forward towing eyes, not an extended armored nose, set this
    // source's hull exterior length. Preserve their open side-view aperture.
    // KIT.torus is authored flat (axis +Y), so the former ring lay flat with
    // its aperture to the sky (a top-down hole inside each eye). The eye is now
    // the forged plate it represents, upright in the YZ plane with a straight
    // lateral bore: same 41 mm thickness, outer and bore ellipses (1.15 forward
    // stretch), nose reach (z 3.756) and lug bite. A plate's bore has flat
    // walls through its thickness, so no voxel inside the aperture reads as
    // enclosed body the way the torus tube's curved lower arc did.
    P.addEquipment('hullDetail',towEyePlate(),side*.6768,1.0131+MK3.ground,3.6452-MK3.center);
    P.addEquipment('hullDetail',box(.1038,.101,.099),side*.6768,1.024+MK3.ground,3.566-MK3.center);
  }
  merkava3FrontDeck(P);
}

function merkava3TurretDetails(P: TankBuilderPort): void {
  const put=(slot:string,g:THREE.BufferGeometry,x:number,y:number,z:number,rx=0,ry=0,rz=0)=>topPart(P,MK3,slot,g,x,y,z,rx,ry,rz);
  for(const side of[-1,1]){
    // Only the three existing bolt-on panels deplete. The independently
    // closed turret shell, handrail, smoke mounts and roof furniture remain.
    P.destructibleCluster(`merkava_merkava3d_turret_era_${side<0?'L':'R'}`,()=>{
      // 2026-10-19 (owner float sweep): the forward panel stood 31 mm off the cheek; each panel seats on it
      for(let i=0;i<3;i++){
        const rear=-2.20+i*.65,front=rear+.626;
        P.snapGroup('merkava3-turret-era',()=>armorTile(P,MK3,side,rear,front,1.24,1.68+i*.06,1.24,1.74+i*.045,
          2.578-i*.043,2.34-i*.035,2.54-i*.043,2.30-i*.035,true),{reachM:.04});
      }
    });
    handrail(P,MK3,side*1.64,-2.33,-.05,2.18);
    // The forward eyes sit on unequal cheek slopes, not the rear roof datum.
    for(const [z,y]of[[-2.38,2.565],[-1.14,2.565],[.24,side<0?2.213:2.426]])
      put('turretDetail',torus(.035,.011,10,6),side*1.03,y,z,Math.PI/2);
  }
  merkava3SmokeBanks(P);
  for(const [x,z]of[[-.42,-1.55],[.42,-1.45]]){
    P.addCupola('turret',cylY(.303,.10,28),x,2.612+MK3.ground-MK3.y,z-MK3.center-MK3.z);
    put('turretDetail',box(.21,.027,.042),x,2.675,z+.10);
  }
  put('turretDetail',cylY(.171,.27,24),-.41,2.671,-.98);
  // 2026-10-19 (owner float sweep): the window frame stood clear of the round sight head; seated on it
  P.snapGroup('merkava3-sight-window',()=>{
    put('turretDark',box(.27,.15,.017),-.41,2.706,-.80);
    put('turretGlass',box(.21,.095,.008),-.41,2.707,-.788);
  },{reachM:.05});
  put('turretDetail',box(.42,.18,.37),-.91,2.529,-.34);
  put('turretDark',box(.31,.12,.02),-.91,2.537,-.14);
  put('turretGlass',box(.24,.083,.008),-.91,2.547,-.126);
  put('turretDetail',box(.81,.044,.66),.41,2.565,-2.43);
  for(let j=0;j<12;j++)put('turretDark',box(.74,.011,.020),.41,2.592,-2.71+j*.045);
  put('turretDetail',box(.56,.042,.46),-.79,2.560,-2.65);
  // Sloping basket floor and open braces are separate from its stored links.
  // The source rear rail is lower than its forward mounting plane.
  for(const side of[-1,1]){
    cageBar(P,MK3,[side*1.04,2.3847,-4.10],[side*1.04,2.55,-3.115]);
    cageBar(P,MK3,[side*1.04,2.024,-4.10],[side*1.04,2.118,-3.115]);
    for(let j=0;j<6;j++){
      const z=-4.07+j*.165,y=2.39+(z+4.10)*.168;
      cageBar(P,MK3,[side*1.04,2.024+(z+4.1)*.095,z],[side*1.04,y,z+.16]);
    }
    cageBar(P,MK3,[side*1.04,2.06,-4.02],[side*1.61,2.145,-2.30]);
    cageBar(P,MK3,[side*1.04,2.04,-3.99],[side*1.63,2.11,-2.60]);
    // 2026-10-19 (owner float sweep): the three middle rear rails ended in air 38-71 mm off the side frame; a rear
    // corner post joins every rail end to the side rails
    cageBar(P,MK3,[side*1.04,2.024,-4.10],[side*1.04,2.3847,-4.10]);
  }
  for(let j=0;j<5;j++)put('turretOpenLattice',box(2.08,.024,.024),0,2.04+j*.084,-4.10);
  P.add('turretDetail',sectionSolid([
    {z:-3.912-MK3.center-MK3.z,ring:[[-1.04,2.024+MK3.ground-MK3.y],[1.04,2.024+MK3.ground-MK3.y],[1.04,2.038+MK3.ground-MK3.y],[-1.04,2.038+MK3.ground-MK3.y]]},
    {z:-3.135-MK3.center-MK3.z,ring:[[-1.04,2.118+MK3.ground-MK3.y],[1.04,2.118+MK3.ground-MK3.y],[1.04,2.132+MK3.ground-MK3.y],[-1.04,2.132+MK3.ground-MK3.y]]},
  ]));
  // VEH-13: each basket stack pair of links is one registered run (spareTrackSeat.ts)
  const stackRuns=new Map<number,ReturnType<typeof spareTrackRunTag>>();
  for(const [x,y,z]of[[.354,2.14,-3.727],[.354,2.162,-3.576],[-.446,2.13,-3.805],[-.446,2.152,-3.655]]){
    const run=stackRuns.get(x)??spareTrackRunTag({site:'merkava3d-basket-links',source:'adhoc',rotation:[.145,0,0]});
    stackRuns.set(x,run);
    // VEH-13 (blind critics m1, "flat grey blocks"): three of the fleet's links stacked over the old block's envelope
    for(const dy of[-.05,0,.05])put('turretTrack',spareTrackPart(run,KIT.xform(spareLinkBlock(.64,.05,.18),0,dy,0)),x,y,z,.145);
  }
  chainCurtain(P,MK3,-4.04,1.04,2.06,.10);
  // Measured mounting flange, lower neck and spring base seat the whip on
  // the actual turret roof; none of these sections is suspended in space.
  put('turretDetail',box(.1565,.0242,.1565),.21147,2.5174,-3.1848);
  put('turretDetail',cylY(.0496,.1051,16),.21144,2.58133,-3.18473);
  put('turretDetail',cylY(.02725,.22533,14),.21147,2.74652,-3.18475);
  put('turretDark',antennaPart(cylY(.0055,2.28859,8)),.21147,3.994055,-3.18475);
  // Source right MAG pedestal: roof foot, vertical neck and forward cantilever.
  // The receiver retains its measured firing height, with an actual load path.
  put('turretDetail',box(.2808,.1189,.1135),1.0387,2.48885,-1.20835);
  put('turretDetail',cylY(.04055,.095,14),1.12405,2.5893,-1.20765);
  put('turretDetail',cylY(.06675,.010,14),1.12405,2.63675,-1.20765);
  put('turretDetail',cylY(.04465,.073,14),1.12405,2.674,-1.20765);
  put('turretDetail',box(.0581,.058,.5552),1.12405,2.7177,-.9707);
  put('turretDetail',box(.0581,.080,.091),1.12405,2.7567,-.7215);
  put('turretDetail',box(.0581,.052,.130),1.112,2.7758,-.6635);
  for(const [x,y,z,cls,scale]of[[-.87,2.528,-.91,'mag',.96],[1.12405,2.7498,-.61,'mag',.8667]] as const){
    // VH.14 (coordinator ruling 2026-10-14: every drawn gun works): a working station (the commander's and loader's MAGs)
    const mg=FITTINGS.pintleMG({mats:P.mats,cls,scale,seed:330+Math.round(x*10),tone:'two-tone',ammo:true,shield:false,ring:false,barrelBridge:true,working:true,ridingCradle:true});
    mg.name=x<0?'merkava3dXCommanderMag':'merkava3dXLoaderMag';
    mg.position.set(x,y+MK3.ground-MK3.y,z-MK3.center-MK3.z);P.turretG.add(mg);
  }
}

function addMerkava3dRightCheekModule(P: TankBuilderPort): void {
  // The supplied display tree leaves the vehicle-right (+X) Dor-Dalet cheek
  // course off the forward casting.  The naked shell is intentionally
  // asymmetric around the sight and gun tunnel, but the fielded Mk.3D wraps
  // that shell in fourth-generation modular side armor.  Keep the source
  // casting untouched and add the missing, independently closed module as
  // permanent structural armor.  World-space stations are converted into the
  // turret-local frame so the complete course follows turret yaw.
  const module = sectionSolid([
    {z:-.05-MK3.z,ring:[
      [.28,1.92-MK3.y],[1.82,1.90-MK3.y],
      [1.76,2.30-MK3.y],[.38,2.54-MK3.y],
    ]},
    {z:.65-MK3.z,ring:[
      [.24,1.91-MK3.y],[1.72,1.86-MK3.y],
      [1.66,2.27-MK3.y],[.34,2.52-MK3.y],
    ]},
    {z:1.30-MK3.z,ring:[
      [.18,1.90-MK3.y],[1.36,1.86-MK3.y],
      [1.28,2.18-MK3.y],[.28,2.37-MK3.y],
    ]},
  ]);
  // This is passive Dor-Dalet composite, not one of the three depleted ERA
  // cassettes authored below. Keep it in the permanent turret hit shell so a
  // right-side ERA strike cannot erase the repaired silhouette.
  P.add('turret', module);
  P.turretG.userData.merkava3dRightCheekReceipt = Object.freeze({
    side: '+X',
    configuration: 'Dor-Dalet modular forward cheek course',
    stationWorldZ: Object.freeze([-.05,.65,1.30]),
    outerWorldX: Object.freeze([1.82,1.72,1.36]),
  });
}

function merkava3Shell(): THREE.BufferGeometry {
  // The owner-marked -X panels must form a continuous shoulder, not a
  // recessed shelf below the roof. Keep every roof/outer-edge station and
  // the asymmetric envelope; straighten only the intermediate forward bend.
  return sectionSolid([
    // world z, left/right envelope, keel, left/right roof half-width,
    // left/right roof height, ridge, left drop, left/right shoulder height.
    [-3.054,1.04,1.04,2.065,.85,.85,2.52,2.52,2.54,2.49,2.27,2.27],
    [-2.50,1.30,1.26,2.05,1.05,1.04,2.572,2.572,2.572,2.54,2.42,2.40],
    [-1.90,1.72,1.71,1.88,1.18,1.18,2.57,2.57,2.572,2.54,2.34,2.34],
    [-.90,1.875,1.87,1.82,1.14,1.14,2.545,2.54,2.572,2.51,2.23,2.24],
    [-.10,1.82,1.825,1.80,.60,1.02,2.55,2.48,2.61,2.28,2.12,2.26],
    [.60,1.35,1.56,1.80,.30,.90,2.53,2.433,2.565,2.31,2.04,2.19],
    [1.10,1.20,1.32,1.80,.30,.86,2.42,2.35,2.46,2.13,1.92,2.11],
    [1.60,.72,.80,1.82,.24,.60,2.26,2.30,2.34,2.08,1.91,2.06],
    [1.85,.31,.41,1.86,.21,.25,2.19,2.19,2.21,2.12,1.99,1.99],
  ].map(([z,left,right,low,roofL,roofR,highL,highR,ridge,drop,edgeL,edgeR])=>{
    const leftBend = z >= -.10 && z <= 1.60
      ? highL + (edgeL-highL) * .04 / (left-.08-roofL)
      : drop;
    return {z:z-MK3.z,ring:[
      [-left+.04,low-MK3.y],[right-.04,low-MK3.y],[right,low+.04-MK3.y],
      [right-.08,edgeR-MK3.y],[roofR,highR-MK3.y],[0,ridge-MK3.y],
      [-roofL,highL-MK3.y],[-roofL-.04,leftBend-MK3.y],
      [-left+.08,edgeL-MK3.y],[-left,low+.04-MK3.y],
    ]};
  }));
}

export function buildMerkava3DX(P: TankBuilderPort): void {
  P.hullG.position.set(0,0,0);P.turretG.position.set(0,MK3.y,MK3.z);
  P.gunG.position.set(0,2.0898-MK3.y,1.4258-MK3.z);
  P.add('hull',sectionSolid([
    bodyStation(-3.69,1.835,1.62,.93,MK3,1.10),bodyStation(-2.96,1.865,1.734,.405,MK3,1.10),
    bodyStation(-2.21,1.865,1.687,.405,MK3,1.10),bodyStation(.58,1.865,1.687,.405,MK3,1.10),
    bodyStation(2.18,1.865,1.49,.43,MK3,1.10),bodyStation(2.69,1.865,1.44,.48,MK3,1.10,.035),
    bodyStation(3.18,1.865,1.42,.73,MK3,1.10,.035),bodyStation(3.556,1.08,1.10,.96,MK3,.99,.025),
  ]));
  P.gear=KIT.buildRunningGear(P,merkavaXReturnRollers(P,{style:'rubber',wheelR:.371,wheelW:.38,wheelY:.446,xc:1.532,
    wheelZs:MERKAVA3D_X_DATUMS.wheelStations.map(z=>z-MK3.center),trackW:.637,trackTh:.068,
    sprocket:{z:3.040-MK3.center,y:.874,r:.350},idler:{z:-3.365-MK3.center,y:.844,r:.342},
    // Inferred supports occupy existing axle gaps at full suspension stroke.
    topY:1.230,botY:.0976,paintedEnds:true,arms:true,coveredTop:true},[-1.8821825,-.8756825,.9765675,1.8323175],1.075,.25,.0027));
  merkava3HullDetails(P);
  addMerkavaXShoulderReturns(P, 'merkava3d');
  addMerkava3dXFrontReturns(P);
  P.add('turret',merkava3Shell());
  P.add('turret',cylY(1.07,.23,40),0,.09,0);
  addMerkava3dRightCheekModule(P);
  merkava3TurretDetails(P);
  P.add('gunMount',sectionSolid([
    {z:-.40,ring:[[-.31,-.27],[.40,-.27],[.40,.54],[-.31,.54]]},
    {z:.18,ring:[[-.31,-.27],[.40,-.27],[.40,.51],[-.31,.51]]},
    {z:.43,ring:[[-.20,-.15],[.20,-.15],[.20,.20],[-.20,.20]]},
  ]));
  // The tube runs to the measured muzzle face (westXGeometry: it ended 20 mm short, 4.836 vs the source 4.856, once the
  // carved cannon bores stopped adding the factory's seated lip).
  KIT.buildGun(P,{len:3.4302,r:.08485,baseR:.14,sleeve:true,evac:.43,evacR:2.0,collar:true});
  const coax=FITTINGS.pintleMG({mats:P.mats,cls:'m2',scale:1.073,seed:333,tone:'two-tone',ammo:true,shield:false,ring:false});
  coax.position.set(.17,.2967,-.16);P.gunG.add(coax);
  P.muzzleZ=3.4302;P.topY=3.04-MK3.y;
  P.hullG.userData.xRebuild={candidate:'merkava3d',independent:true,datumVersion:1,sourceLocalOnly:true};
}

function merkava4HullDetails(P: TankBuilderPort, candidate: 'merkava4'|'merkava4_trophy'|'merkava4_barak'|'namer_ifv'): void {
  for(const side of[-1,1]){
    for(let i=0;i<8;i++){
      const z=-2.98+i*.75,hem=.65+(i%2)*.018;
      P.add('hull',box(.07,1.25-hem,.733),side*1.8384,(1.25+hem)/2,z+.366);
      P.addEquipment('hullDetail',box(.035,.045,.16),side*1.8709449,1.228,z+.20);
      for(const at of[z+.10,z+.63])P.addEquipment('hullDark',cylX(.016,.023,8),side*1.8769449,1.196,at);
    }
    // The source fender descends to the beak. A level raised guard made the
    // draft 14–22 cm too high at the bow. The 20 mm skin has only a modest
    // local crown for the native animated sprocket wrap, not a lifted nose.
    P.addMudguard('merkava4-x-front-guard','hull',sectionSolid([
      [2.78,1.351,1.316,1.81],[3.0,1.295,1.285,1.79],
      [3.15,1.250,1.250,1.77],[3.30,1.235,1.235,1.77],
      [3.45,1.219,1.219,1.77],[3.60,1.115,1.115,1.77],
      [3.76,1.048,1.048,1.77],
    ].map(([z,innerY,outerY,outer])=>{
      const ring: [number,number][]=[[1.04,innerY-.020],[outer,outerY-.020],[outer,outerY],[1.04,innerY]];
      return {z,ring:side<0?ring.map(([x,y])=>[-x,y] as [number,number]).reverse():ring};
    })));
    P.addMudguard('merkava4-x-front-flap','hullRubber',box(.57,.235,.045),side*1.44,.928,3.76,-.13);
    P.hangMudguard('merkava4-x-rear-flap','hullRubber',box(.58,.45,.043),side*1.45,.92,-3.56,.09);
    // The modern source rear openings replace the generic closed Mk.4 case.
    if(candidate!=='merkava4_trophy'&&candidate!=='merkava4_barak')
      P.addEquipment('hullDetail',box(.66,.36,.35),side*.66,1.37,-3.69);
    // Fleet lane 2026-10-08 (accessories sweep: "the rear tow eye"): the lower towing eyes were flat rings lying half
    // inside the end plates, a washer pushed into the armour. Each is a pair of lugs welded to the plate, a transverse
    // pin through them and an upright eye hanging on the pin (KIT.torus lies flat; rz turns it into the YZ plane).
    for(const [plate,out] of[[-3.475,-1],[3.524,1]] as const){
      for(const x of[.625,.715])P.addEquipment('hullDetail',box(.03,.08,.10),side*x,.80,plate+out*.045);
      P.addEquipment('hullDetail',cylX(.016,.12,12),side*.67,.80,plate+out*.07);
      P.addEquipment('hullDetail',torus(.046,.014,14,6),side*.67,.775,plate+out*.09,0,0,Math.PI/2);
    }
    // Measured paired glacis tow lugs, with transverse pins and open eyes.
    for(const x of[.930,1.010])P.addEquipment('hullDetail',box(.033,.065,.105),side*x,1.1875,3.3065);
    P.addEquipment('hullDetail',cylX(.020,.117,16),side*.970,1.185,3.322);
    P.addEquipment('hullDetail',torus(.044,.0145,16,8),side*.970,1.1925,3.373,0,Math.PI/2);
    P.addEquipment('hullDark',box(.24,.15,.07),side*1.48,1.414,2.80);
    P.addEquipment('hullGlass',markVehicleNightLens(box(.17,.082,.010), 'headlight'),side*1.48,1.420,2.840);
    P.addEquipment('hullDetail',box(.125,.025,.23),side*1.80,1.199,3.20);
    P.addEquipment('hullDetail',box(.025,.055,.15),side*1.773,1.220,3.16);
    P.addEquipment('hullDetail',cylY(.028,.1999,12),side*1.8237,1.30635,3.2452);
    P.addEquipment('hullDark',antennaPart(cylY(.0044,.555,8)),side*1.8237,1.6743,3.2452);
  }
  P.addEquipment('hullDetail',orientedSlab(
    [-.204,1.388,2.719],[.186,1.388,2.719],[.186,1.277,3.230],[-.204,1.277,3.230],
    [-.204,1.410,2.719],[.186,1.410,2.719],[.186,1.300,3.230],[-.204,1.300,3.230],
  ));
  P.addEquipment('hullDetail',box(.366,.084,.163),-.009,1.404,2.6495);
  P.addEquipment('hullDark',box(.29,.050,.010),-.009,1.414,2.736);
  P.addEquipment('hullDetail',box(.384,.084,.092),-.009,1.258,3.177);
  merkava4EngineAccess(P,candidate==='merkava4'||candidate==='merkava4_trophy');
}

function merkava4EngineAccess(P: TankBuilderPort, slimHinges: boolean): void {
  // The source access pack sits on the right, with a stepped sliding cover
  // and two separated hinge saddles. It is not a central radiator grille.
  P.addEquipment('hullDetail',box(.7399,.0211,.5017),.74765,1.62294,1.40051);
  P.addEquipment('hullDetail',box(.4980,.02477,.2301),.99953,1.64587,1.47904);
  P.addEquipment('hullDetail',box(.1883,.0081,.1883),1.18837,1.61714,1.53830);
  // (release 240: on the Merkava 4 and 4 Trophy the hinge barrels are .033 m, not .0486, seated on their saddles: their
  // turrets' rear chain curtain (1.674, 2.2-2.3 m off the ring's axis) swept the outer one's 1.702 top; the Barak's and
  // the Namer's clear it)
  for(const x of[.5243,1.0121]){
    P.addEquipment('hullDetail',box(.1923,.00762,.1706),x,1.60096,1.68669);
    P.addEquipment('hullDetail',slimHinges?cylX(.033,.1634,16):cylX(.0486,.1634,16),x,slimHinges?1.635:1.6534,1.6892);
    P.addEquipment('hullDetail',box(.12,.022,.075),x,1.615,1.724);
  }
  P.addEquipment('hullDetail',box(.2587,.008,.0965),.7682,1.601,1.734);
  P.addEquipment('hullDetail',cylX(.030,.193,16),.7682,1.6347,1.722);
  for(const [x,y,z]of[[-.1649,1.5758,2.0756],[.7694,1.3879,2.6885],[-.8750,1.3879,2.6885],
    [.9808,1.3376,2.889],[-.9808,1.3376,2.889]]){
    P.addEquipment('hullDetail',torus(.027,.010,14,6),x,y,z,1.273);
  }
}

function merkava4GunnerStation(P: TankBuilderPort): void {
  const put=(slot:string,g:THREE.BufferGeometry,x:number,y:number,z:number,rx=0,ry=0,rz=0)=>topPart(P,MK4,slot,g,x,y,z,rx,ry,rz);
  put('turretDetail',box(.5507,.2593,.6035),-.40125,2.53105,-1.14625);
  put('turretDark',box(.29,.15,.024),-.40125,2.549,-.837);
  put('turretGlass',box(.22,.10,.010),-.40125,2.555,-.818);
  for(const x of[-.68255,-.12045]){
    put('turretDetail',box(.0481,.2014,.0352),x,2.5007,-1.6831);
    put('turretDetail',box(.0119,.1008,.456),x,2.6193,-1.4695);
  }
  for(const [x,z,w,d,ry]of[[-.79435,-1.1394,.0779,.2386,0],[-.00365,-1.15305,.0779,.2386,0],
    [-.689,-.842,.25,.05,-.7854],[-.1097,-.842,.25,.05,.7854],[-.399,-.7223,.2386,.0778,0]]){
    // 2026-10-19 (owner float sweep): the outer guard pads stood 19-67 mm clear of the station and roof; each drops onto it
    P.snapGroup('merkava4-gunner-guard',()=>put('turretDetail',box(w,.0973,d),x,2.62765,z,0,ry),{reachM:.08});
  }
}

function merkava4BarakRoof(P: TankBuilderPort): void {
  addBarakCrewRoof(P);
}

function merkava4Roof(P: TankBuilderPort, candidate: 'merkava4'|'merkava4_trophy'|'merkava4_barak'): void {
  if(candidate==='merkava4_barak'){
    merkava4BarakRoof(P);
    return;
  }
  const put=(slot:string,g:THREE.BufferGeometry,x:number,y:number,z:number,rx=0,ry=0,rz=0)=>topPart(P,MK4,slot,g,x,y,z,rx,ry,rz);
  P.addCupola('turret',cylY(.34,.25,8),-.635,2.550-MK4.y,.046-MK4.z);
  put('turretDetail',cylY(.31,.052,8),-.635,2.676,.046);
  // Fleet lane round 2 (2026-10-08; wave 257: "the periscope blocks around the octagonal cupola stick out like stuck-on
  // stubs"): each of the eight periscope heads sat on an octagon CORNER as a 2.7 cm slab turned edge-on, radially out.
  // They now stand on the crown as one armoured periscope ring: eight housings meeting corner to corner round the
  // hatch, inside the crown's outline, each with its window outboard (separate heads hung over the drum's oblique faces,
  // or standing apart on the crown, closed voxel columns the watertight census then read as pockets).
  const ringOuter=.285*Math.cos(Math.PI/8),ringSide=2*.285*Math.sin(Math.PI/8);
  for(let i=0;i<8;i++){
    const a=Math.PI/8+i*Math.PI/4,c=Math.cos(a),sn=Math.sin(a),ry=Math.PI/2-a;
    const at=(r:number):[number,number]=>[-.635+c*r,.046+sn*r];
    const [hx,hz]=at(ringOuter-.03),[gx,gz]=at(ringOuter+.0015);
    put('turretDark',box(ringSide,.05,.06),hx,2.727,hz,0,ry);
    put('turretGlass',box(.09,.028,.004),gx,2.729,gz,0,ry);
  }
  // the hatch lid inside the ring, standing a little proud of the crown
  put('turretDetail',cylY(.205,.03,16),-.635,2.717,.046);
  put('turretDetail',cylY(.23,.3015,24),.507,2.6823,-.516);
  put('turretDark',box(.26,.12,.016),.507,2.727,-.278);
  put('turretGlass',box(.20,.075,.009),.507,2.736,-.266);
  merkava4GunnerStation(P);
  put('turretDetail',box(1.10,.038,.60),.10,2.422,-2.13);
  for(let i=0;i<14;i++)put('turretDark',box(.43,.013,.024),-.20,2.449,-2.38+i*.035);
  for(const side of[-1,1]){
    handrail(P,MK4,side*1.23,-2.28,-.81,2.43);
    handrail(P,MK4,side*1.25,-3.30,-2.58,2.42);
    for(const [x,y,z]of[[1.114,2.415,.037],[1.041,2.418,.176],[.969,2.421,.319],[1.134,2.369,.219],[1.062,2.372,.354],[.988,2.375,.499]]){
      put('turretDetail',markSmokeTube(cylZ(.043,.42,14)),side*(x+(side<0?-.055:0)),y,z,-.22,side*.46);
      put('turretDark',cylZ(.034,.016,14),side*(x+.090+(side<0?-.055:0)),y+.044,z+.184,-.22,side*.46);
    }
    for(const z of[-2.22,-.95,.55])put('turretDetail',torus(.035,.011,10,6),side*.89,2.415,z,Math.PI/2);
    if(candidate==='merkava4_trophy'){
      // The source carries six separate launcher cradles on a thin layered
      // cheek shelf. A solid support envelope buried the already-authored
      // inclined tubes and made the bank read as one rectangular block.
      put('turretDetail',box(.40,.052,.64),side*1.06,2.315,.285,0,0,side*.08);
      for(const [x,y,z]of[[1.114,2.415,.037],[1.041,2.418,.176],[.969,2.421,.319],
        [1.134,2.369,.219],[1.062,2.372,.354],[.988,2.375,.499]])
        put('turretDetail',box(.105,.048,.19),side*(x+(side<0?-.055:0)),y-.070,z-.025,-.16,side*.46);
    }
  }
  if(candidate==='merkava4_trophy')
    P.turretG.userData.trophySmokeBankReceipt=Object.freeze({tubes:12,cradles:12,solidEnvelope:false});
  if(candidate==='merkava4_trophy'){
    type WhipStation=readonly [number,number,number,number];
    // 2026-10-19 (owner float sweep): the long aerials' spring feet stood 17-111 mm clear of the turret/basket; each
    // aerial is seated on its nearest stock
    const taperedWhip=(stations: readonly WhipStation[])=>P.snapGroup('merkava4-trophy-whip',()=>{
      for(let i=1;i<stations.length;i++){
        const a=stations[i-1],b=stations[i];
        const start=new THREE.Vector3(a[0],a[1],a[2]);
        const end=new THREE.Vector3(b[0],b[1],b[2]);
        const delta=end.clone().sub(start);
        const rotation=new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0,1,0),delta.clone().normalize());
        // Calipers record diameters. A true frustum preserves both endpoint
        // sections; a midpoint-width square bar overfilled every taper.
        const g=KIT.cylY(b[3]/2,a[3]/2,delta.length(),10)
          .applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(rotation));
        const mid=start.add(end).multiplyScalar(.5);
        topPart(P,MK4,'turretOpenLatticeDark',antennaPart(g),mid.x,mid.y,mid.z);
      }
    },{reachM:.12});
    // Exact horizontal source calipers: the five long aerials curve aft and
    // taper from broad spring feet to 9 mm tips. Fixed-Z cylinders collapsed
    // that swept stock and produced the wrong source-only p95 silhouette.
    const rearCurve=[
      [2.20,0,-3.2051,.152],[2.50,.003,-3.2251,.076],[3.00,.0085,-3.2285,.023],
      [3.50,.0123,-3.2441,.0187],[4.00,.0182,-3.2676,.0143],
      [4.18,.0215,-3.2806,.0127],[4.40,.0256,-3.2965,.0107],[4.6617,.0293,-3.3193,.0090],
    ] as const;
    for(const baseX of[-.9973,-.1703,1.0052])
      taperedWhip(rearCurve.map(([y,dx,z,w])=>[baseX+dx,y,z,w] as const));
    taperedWhip([
      [-1.5512,2.20,-2.3373,.0763],[-1.5485,2.50,-2.3369,.0254],[-1.5466,3.00,-2.3453,.0210],
      [-1.5413,3.50,-2.3670,.0166],[-1.5336,4.00,-2.3975,.0122],[-1.5302,4.18,-2.4105,.0105],
      [-1.5262,4.40,-2.4264,.0085],[-1.5278,4.4153,-2.4233,.0085],
    ]);
    taperedWhip([
      [1.6441,2.20,-2.0386,.0763],[1.6468,2.50,-2.0387,.0253],[1.6488,3.00,-2.0477,.0208],
      [1.6542,3.50,-2.0694,.0164],[1.6621,4.00,-2.1006,.0120],[1.6654,4.18,-2.1136,.0103],
      [1.6677,4.30,-2.1223,.0092],[1.6674,4.3930,-2.1248,.0085],
    ]);
    // The two short spring aerials share the same source taper vocabulary.
    taperedWhip([[1.2864,2.20,-2.9316,.206],[1.3221,2.50,-2.9558,.099],[1.3213,2.5613,-2.9558,.080]]);
    taperedWhip([[-1.2595,2.20,-3.0139,.206],[-1.2952,2.50,-3.0381,.099],[-1.2944,2.5926,-3.0381,.080]]);
  }else for(const [x,z,base,tip] of [
    [-.82038,-3.10476,2.6732,4.9327283],[.89347,-3.10476,2.6732,4.9327283],
    [-1.5179,-2.203,2.4419,4.70146],[1.674,-1.898,2.4004,4.6600],
  ]){
    // 2026-10-19 (owner float sweep): the right aerial's base stood 51 mm off the turret side; each aerial seats on it
    P.snapGroup('merkava4-aerial',()=>{
      put('turretDetail',cylY(.042,.17,12),x,base-.078,z);
      put('turretDark',antennaPart(cylY(.0047,tip-base-.020,8)),x,(tip+base-.020)/2,z);
      put('turretDetail',antennaPart(new THREE.SphereGeometry(.020,8,6)),x,tip-.020,z);
    },{reachM:.06});
  }
  for(const x of[-.82038,.89347])put('turretDetail',box(.21,.29,.26),x,2.527,-3.015);
  merkava4Basket(P);
  const mg=FITTINGS.pintleMG({mats:P.mats,cls:'mag',scale:1.0,remoteControlled:true,ridingCradle:true,seed:444,tone:'two-tone',ammo:true,shield:false,ring:false,barrelBridge:candidate==='merkava4_trophy'}); // true scale (round 3; was 1.48, a 115 % GPMG)
  // 2026-10-19 (owner float sweep): on the Mk.4 the MG stood 33 mm over the roof furniture and its pintle 176 mm over
  // the low roof beside the raised shoulder; it drops to the shoulder line (2.551) on a pintle pedestal from the roof
  const mgSeatY={merkava4:2.551,merkava4_trophy:2.400}[candidate];
  mg.position.set(-.83,mgSeatY-MK4.y,-.752-MK4.z);P.turretG.add(mg);
  if(candidate==='merkava4')put('turretDark',cylY(.03,.157,12),-.83,2.4765,-.752);
}

function merkava4Basket(P: TankBuilderPort): void {
  const put=(slot:string,g:THREE.BufferGeometry,x:number,y:number,z:number)=>topPart(P,MK4,slot,g,x,y,z);
  const backAt=(y:number)=>-3.626-(y-1.826)*.23;
  put('turretPaintedDetail',markFixedPaintedPanel(box(1.882,.009,.601),'merkava4-x-basket-floor','turretDetail'),.022,1.8225,-3.3205);
  // 2026-09-12 fleet visual standard: the real basket is a painted frame
  // closed with dark welded mesh; six identical painted rails read as louvres
  // on every study. The frame (floor and top rails, corner and door posts)
  // stays painted at .024; the four intermediate courses are thin dark mesh
  // strands and dark verticals close each panel about every 0.31 m. Every
  // rail height, corner station and the basket floor are unchanged.
  const Y0=1.826,Y1=2.348,MESH=.011,DARK:LatticeSlot='turretOpenLatticeDark';
  for(const y of[Y0,1.93,2.034,2.138,2.242,Y1]){
    const frame=y===Y0||y===Y1,slot:LatticeSlot=frame?'turretOpenLattice':DARK,w=frame?.024:MESH;
    put(slot,box(1.86,w,w),.022,y,backAt(y));
    for(const side of[-1,1]){
      cageBar(P,MK4,[side*.930+.022,y,backAt(y)],[side*1.167+.022,y,-3.015],w,slot);
      cageBar(P,MK4,[side*1.167+.022,y,-3.015],[side*1.58+.022,y,-1.98],w,slot);
    }
  }
  for(const x of[-.62,-.31,0,.31,.62])
    cageBar(P,MK4,[x+.022,Y0,backAt(Y0)],[x+.022,Y1,backAt(Y1)],MESH,DARK);
  for(const side of[-1,1]){
    cageBar(P,MK4,[side*.930+.022,Y0,backAt(Y0)],[side*.930+.022,Y1,backAt(Y1)]);
    for(const [x,z]of[[1.167,-3.015],[1.40,-2.43],[1.58,-1.98]])
      cageBar(P,MK4,[side*x+.022,Y0,z],[side*x+.022,Y1,z]);
    // Mesh verticals on the two slanted side panels: the front panel between
    // the corner post and the door post, and the long panel to the shoulder.
    for(const t of[.5])cageBar(P,MK4,
      [side*(.930+t*(1.167-.930))+.022,Y0,backAt(Y0)+t*(-3.015-backAt(Y0))],
      [side*(.930+t*(1.167-.930))+.022,Y1,backAt(Y1)+t*(-3.015-backAt(Y1))],MESH,DARK);
    for(const t of[.25,.5,.75])cageBar(P,MK4,
      [side*(1.167+t*(1.58-1.167))+.022,Y0,-3.015+t*(-1.98+3.015)],
      [side*(1.167+t*(1.58-1.167))+.022,Y1,-3.015+t*(-1.98+3.015)],MESH,DARK);
    for(let i=0;i<19;i++){
      const z=-3.61+i*.086,x=.944+(z+3.645)*.365;
      put('turretOpenLatticeDark',cylY(.009,.145,6),side*x+.022,1.735,z);
      put('turretOpenLatticeDark',new THREE.SphereGeometry(.030,8,6),side*x+.022,1.647,z);
    }
  }
  chainCurtain(P,MK4,backAt(1.826),.930,1.826,.146);
}

function merkava4CoaxMount(P: TankBuilderPort): void {
  // 2026-10-08 (round 5, wave 257 on the Merkava 4: the over-gun M2 "perched on a stack of rounded camo-painted blocks
  // instead of a cradle"; "standing on two stacked rounded slabs instead of a real pintle"): the mount is machined
  // gunmetal with square edges (the gun mount's dark stock), and the gun lies in a cradle: the saddle, a floor plate
  // under the receiver's forward half, a cheek either side with its bolt heads, and the trunnion pin through both. The
  // cheeks stop under the feed tray, so the belt from the can on the gun's left runs over them into the feedway. Every
  // block keeps its round-3 seat, and the dark stock keeps the painted blocks' place in the gun's shadow.
  const put=(g:THREE.BufferGeometry,x:number,y:number,z:number)=>P.addEquipment('gunMountDark',g,x,y-1.9934619,z-1.93);
  const block=(w:number,h:number,d:number,sz=1)=>new THREE.BoxGeometry(w,h,d,1,1,sz);
  // Source coax has a long receiver stock and an offset two-post cradle.
  // These parts move with the pitching mount, not with cannon recoil.
  // (round 3: the long receiver stock and the twin tubes over the rear block read as a second gun beside the M2,
  // which now lies in this cradle itself; the cradle's rear block, posts and rails stay, and a saddle carries the
  // receiver from the rail top (2.445) to its underside (2.539).)
  put(block(.14716,.12013,.16549),.02212,2.59413,.94149);
  put(block(.10,.10,.36,3),.02212,2.492,1.32);
  put(block(.27459,.13384,.07214),.02212,2.32365,1.37610);
  put(cylY(.0226,.11067,14),.02212,2.36305,1.07010);
  put(block(.13742,.05403,.43933,4),.02212,2.41759,1.19975);
  put(cylY(.02061,.10961,14),.02212,2.46520,1.58029);
  put(block(.16092,.09972,.26879,2),.06785,2.47435,1.44589);
  const cx=.02212, cheekX=.059+.004+.006;
  put(block(.150,.014,.20,2),cx,2.532,1.44);
  for(const side of[-1,1]){
    put(block(.012,.09,.16,2),cx+side*cheekX,2.545,1.48);
    for(const [dy,dz] of[[-.025,-.05],[-.025,.05],[.025,-.05],[.025,.05]])
      put(cylX(.0065,.008,8),cx+side*(cheekX+.008),2.545+dy,1.48+dz);
  }
  put(cylX(.014,.168,12),cx,2.565,1.50);
  const previous=P.postAssemble;
  P.postAssemble=rig=>{
    previous?.(rig);
    const dark=rig.gunG.getObjectByName('gunMountDark');
    if(dark)dark.userData.preserveRecoilShadowSource=true;
  };
}

type TrophyConfiguration = 'mk4'|'barak'|'namer';
function addTrophySuite(P: TankBuilderPort, frame: Frame, configuration: TrophyConfiguration): void {
  const put=(slot:string,g:THREE.BufferGeometry,x:number,y:number,z:number,rx=0,ry=0,rz=0)=>
    topPart(P,frame,slot,g,x,y,z,rx,ry,rz);
  const roof=configuration==='namer'?2.48:2.55;
  // The supplied non-Barak Mark IV carries conspicuously outboard Trophy
  // housings; Barak's later installation stays inside the turret envelope.
  const sideX=configuration==='namer'?1.25:configuration==='mk4'?1.78:1.55;
  const frontZ=configuration==='namer'?0:configuration==='mk4'?-.55:-.18;
  const rearZ=configuration==='namer'?-2.55:configuration==='mk4'?-2.90:-2.18;
  for(const side of[-1,1]){
    // Trophy radar faces are dark, slightly canted plates on actual armored
    // pedestals.  They are sensors, not unexplained passive-armor thickness.
    for(const z of[frontZ,rearZ]){
      if(configuration==='mk4')put('turretDetail',sectionSolid([
        {z:-.33,ring:[[-.12,-.30],[.12,-.30],[.12,.22],[0,.37],[-.12,.22]]},
        {z:.33,ring:[[-.12,-.37],[.12,-.37],[.12,.22],[0,.32],[-.12,.22]]},
      ]),side*1.66,2.07,z,0,0,side*.16);
      put('turretDetail',box(.18,.31,.42),side*(sideX-.07),roof-.20,z,0,0,side*.16);
      // Radar faces are black ceramic panels inside a thick armored brow. A
      // full-height blue glass slab made the Namer look like a sci-fi tank
      // and erased the stepped Trophy housing in the native-material view.
      put('turretDark',box(.022,.245,.335),side*sideX,roof-.20,z,0,0,side*.16);
      for(const dy of[-.142,.142])put('turretDetail',box(.035,.035,.40),side*(sideX+.004),roof-.20+dy,z,0,0,side*.16);
      for(const dz of[-.19,.19])put('turretDetail',box(.035,.31,.035),side*(sideX+.004),roof-.20,z+dz,0,0,side*.16);
    }
    const launcherZ=(frontZ+rearZ)*.5;
    put('turretDetail',box(.28,.20,.36),side*(sideX-.16),roof+.02,launcherZ);
    if(configuration==='mk4'){
      // 2026-10-07 (tank-accessories round 4, wave 217: "the six-tube launcher box hangs in mid-air above the
      // commander's MG, with background visible between them"): the outboard launcher stood 0.36 m over the sloping
      // turret side between the radar pedestals. A pedestal now carries it down into the side armour (its foot
      // embedded where the side falls to 2.11-2.24) and a cantilever arm ties its inboard edge back to the roof
      // shoulder; both stay 0.8 m outboard of the commander's gun and its elevation arc.
      put('turretDetail',box(.14,.40,.24),side*1.52,roof-.25,launcherZ);
      put('turretDetail',box(.28,.07,.16),side*1.37,roof-.115,launcherZ);
    }
    for(let row=0;row<2;row++)for(let i=0;i<3;i++)
      put('turretDark',cylZ(.033,.20,12),side*(sideX-.16)+(i-1)*.075,roof+.055+row*.075,launcherZ+.14,0,side*.12);
  }
  if(configuration==='mk4'){
    // Outboard rear radar pedestals retain their silhouette. Short transverse
    // mounting arms meet both their inboard faces and the real turret sides;
    // basket strands are not structural substitutes for these receivers.
    put('turretDetail',box(.36,.10,.24),-1.40,2.04,-2.75);
    put('turretDetail',box(.36,.10,.24),1.40,2.04,-2.75);
    put('turretDetail',box(1.30,.10,.50),0,2.48,-2.30);
  }
  P.turretG.userData.trophySuiteReceipt=Object.freeze({configuration,radarFaces:4,launchers:2,owner:'rig_turret'});
}

function addTrophyGlacisSignature(P: TankBuilderPort): void {
  // The older Trophy-equipped Mk.4 keeps the workmanlike bow hardware that
  // separates it from Barak's cleaner sensor-led face: guarded lamps, large
  // towing eyes, a central access cover and two visibly seated cable runs.
  P.addEquipment('hullDetail',box(.62,.045,.48),0,1.30,2.61,-.18);
  // Two independently closed source islands form the compact centre-nose
  // service covers.  Keep their measured envelopes instead of extending the
  // whole glacis upward: world Y is converted through the +.010 m hull seat.
  P.addEquipment('hullDetail',box(.117779,.040207,.080719),-.000300,1.251252,3.086978);
  P.addEquipment('hullDetail',box(.178496,.034115,.033303),-.000300,1.265974,3.089465);
  for(const side of[-1,1]){
    // Complete source front-light bounds, mirrored on the left:
    // X 1.341265..1.559867, Y 1.214445..1.376492,
    // Z 2.895739..3.052812. The old generic box was 89 mm too low and
    // 268 mm too far aft, where it penetrated the native shoe return.
    const lampX=side*1.450566;
    P.addEquipment('hullDetail',box(.218602,.162047,.157073),lampX,1.285469,2.974276);
    // Seat the thin emissive face 4 mm ahead of the measured casing envelope
    // so unlike materials cannot z-fight while the primitive lamp stays true.
    P.addEquipment('hullGlass',markVehicleNightLens(box(.16,.09,.004),'headlight'),
      lampX,1.285469,3.054812);
    for(const x of[side*.73,side*1.02])
      P.addEquipment('hullDetail',torus(.072,.023,18,8),x,.91,3.53,Math.PI/2);
    hullBar(P,[side*.76,1.31,2.15],[side*.94,1.13,2.70],.032);
    hullBar(P,[side*.94,1.13,2.70],[side*.78,.96,3.25],.032);
  }
}

function addBarakSensorSuite(P: TankBuilderPort): void {
  const put=(slot:string,g:THREE.BufferGeometry,x:number,y:number,z:number,rx=0,ry=0,rz=0)=>
    topPart(P,MK4,slot,g,x,y,z,rx,ry,rz);
  // Existing receiving collars/braces remain seated; the independently
  // measured Object26 helper owns the tapered aerials and their actual rake.
  for(const side of[-1,1]){
    cageBar(P,MK4,[side*1.025,1.98,-3.57],[side*1.025,2.60,-3.63],.050);
    put('turretDetail',cylY(.052,.13,12),side*1.025,2.64,-3.63);
    // 2026-10-19 (owner float sweep): the mast stood 35 mm outboard of the basket's rear rails; two clamps tie it to them
    put('turretDetail',box(.105,.03,.03),side*.9825,2.12,-3.578);
    put('turretDetail',box(.105,.03,.03),side*.9825,2.283,-3.595);
  }
  addBarakWhips(P);
  P.turretG.userData.barakSensorReceipt=Object.freeze({crewHatchPeriscopes:5,cylindricalSight:true,rearWhips:2,owner:'rig_turret'});
}

function addBarakTurretArmor(P: TankBuilderPort): void {
  // The later turret carries a visibly different modular cheek course and a
  // clean roof-to-bustle transition. Separate closed plates preserve the
  // seams visible in the source without copying any source triangles.
  for(const side of[-1,1]){
    for(let i=0;i<3;i++){
      const rear=-1.72+i*.72,front=rear+.66;
      armorTile(P,MK4,side,rear,front,1.08,1.66-i*.08,1.00,1.55-i*.13,
        2.46-i*.015,2.18-i*.04,2.42-i*.03,2.12-i*.06);
    }
  }

}

function addBarakHullSignature(P: TankBuilderPort): void {
  // Barak source has a clean, deep side protection run. Deliberate panel
  // joints make it read independently from both the clean Mk.4 and the much
  // wider Trophy study while retaining a single physical armor course.
  for(const side of[-1,1]){
    P.addExternalArmor('hull',box(.12,.82,6.10),side*1.78,1.10,-.30);
    for(const z of[-2.75,-2.00,-1.25,-.50,.25,1.00,1.75,2.50])
      P.addEquipment('hullDark',box(.012,.67,.032),side*1.847,1.08,z);
    // Barak's source has a conspicuous flexible side-retention run. Model it
    // as an open chain with real gaps instead of a solid rope or another
    // armor strip; this is the side-profile signature missing from the draft.
    // 2026-10-19 (owner float sweep): the bow-end link and bar stood 27-50 mm off the falling skirt top; every link
    // and bar seats on the stock under it
    for(let i=0;i<15;i++){
      const z=-2.72+i*.38,y=1.61+(i%2)*-.07;
      P.snapGroup('merkava-side-chain',()=>P.addEquipment('hullDark',torus(.047,.011,10,6),side*1.857,y,z,Math.PI/2),{reachM:.06});
      if(i<14)P.snapGroup('merkava-side-chain',()=>hullBar(P,[side*1.857,y,z+.045],[side*1.857,1.61+((i+1)%2)*-.07,z+.335],.009),{reachM:.06});
    }
  }
  addBarakBowEquipment(P);
}

function addBarakRearStowage(P: TankBuilderPort): void {
  addBarakBasket(P);
}

/** The Barak roof GPMG's socket collar top (source frame), on the bracket outboard of the seated foot. */
export const BARAK_ARM_GPMG_SOCKET: readonly [number, number, number] = [-.976, 2.7238, -.86];

function addBarakRearMissionModule(P: TankBuilderPort): void {
  // The source rear is a closed roof terminating ahead of an open cage.
  addBarakMeasuredRoofStock(P);
  // Object_22 is one connected roof-weapon assembly in the source: a seated
  // square foot, an angled support, a narrow upright and the long receiver.
  // Emitting only the receiver left a detached island at turret yaw 90.
  topPart(P,MK4,'turretDetail',box(.2910,.1518,.2909),-.7176,2.6429,-.8552);
  // 2026-10-10 (fleet-weapons lane; the owner: "its changes need to be combined with your primitive updates like
  // updating machine guns and stuff"): the arm's 7.62 mm gun is the fleet's GPMG construction (machineGunGeometry.ts:
  // receiver with feed cover, gas cylinder, handle, pistol grip and butt, flash hider). Round 3 (wave 345's critics: "a
  // dark slab juts diagonally from under the receiver and drives into the roof like a clipping plate"): the angled
  // support is gone and the gun stands in its own cradle and pintle with its ammunition box.
  // 2026-10-11 (round 3c): the pintle's socket collar sits on a short bracket welded to the seated foot's outboard face,
  // on the source barrel's line (x -0.976), with the bracket's top just under the foot's. Round 3's upright post and
  // arm lifted the gun 0.26 m above the source silhouette (the geometry gate's height: 3.26 m against the source's
  // 2.99 m) and read as a thick blocky L; on the bracket the barrel rides 3 cm over the source barrel's axis. The bracket
  // and collar are the foot's painted steel. One gun, one fitting, no second roof weapon.
  const [ax,ay,az]=BARAK_ARM_GPMG_SOCKET, footX=-.7176, footHalfX=.2910/2;
  const bracketTop=ay-.02, bracketIn=footX-footHalfX+.013, bracketOut=ax-.045;
  topPart(P,MK4,'turretDetail',box(bracketIn-bracketOut,.045,.07),(bracketIn+bracketOut)/2,bracketTop-.0225,az);
  topPart(P,MK4,'turretDetail',cylY(.042,.02,P.q?16:12),ax,ay-.01,az);
  // VH.14 (coordinator ruling 2026-10-14: every drawn gun works): a working station
  const roofWeapon=FITTINGS.pintleMG({mats:P.mats,cls:'mag',ammo:true,tone:'two-tone',seed:4417,working:true,ridingCradle:true});
  roofWeapon.position.set(ax,ay-MK4.y,az-MK4.z);
  roofWeapon.name='merkava4BarakArmWeapon';
  P.turretG.add(roofWeapon);
}


// 2026-10-25 (the owner: "update the sideskirts of tanks like ... merkava mk 4 trophy to not be just rectangles, and
// instead match the geometries of their upperglacis and hull side profile (like the m6 linebacker)"): the wide course
// is one profile plate (profileSkirt.ts). Its 1.36 top holds aft and, from z 2.76, falls with the hull's glacis edge and
// the front mudguard under it (1.347 at 2.80, 1.284 at 3.00, 1.229 at 3.40), running on to 3.50 over the sprocket; its
// bottom rakes up over the sprocket (from 2.55) and the rear idler (aft of -2.55), where the box ended square.
const TROPHY_SKIRT: ProfileSkirt = { inner: 1.865, outer: 2.165, stations: [
  [-3.10, 0.95, 1.36], [-2.55, 0.515, 1.36], [2.55, 0.515, 1.36], [2.76, 0.60, 1.36], [2.80, 0.62, 1.347],
  [3.00, 0.72, 1.284], [3.40, 0.98, 1.229], [3.50, 1.05, 1.215],
] };

function addTrophyWideSkirts(P: TankBuilderPort): void {
  for(const side of[-1,1] as const){
    // This supplied Mk.4 study carries a continuous outboard protection run
    // beneath the Trophy pedestals. Keep it a thin, seated external plate—not
    // a second track course or a duplicate hull shell.
    // Canonical source skirt envelope after its certified transform:
    // y .515..1.360, z -3.100..3.264. Keep the broad Trophy course on those
    // planes; the draft's 1.16 m-high aft-shifted slab polluted every side.
    P.addExternalArmor('hull',profileSkirtGeometry(TROPHY_SKIRT,side));
    // the shelf from the hull side onto the plate's level top, ending where the top falls with the glacis
    P.addExternalArmor('hull',box(.18,.12,2.75+3.068),side*1.80,1.37,(2.75-3.068)/2);
    // the straps run from over the plate's bottom line onto the shelf
    for(const z of[-2.85,-1.95,-1.05,-.15,.75,1.65,2.55]){
      const bottom=skirtBottomAt(TROPHY_SKIRT,z)+.095,top=skirtTopAt(TROPHY_SKIRT,z)+.07;
      P.addEquipment('hullDark',box(.015,top-bottom,.035),side*2.173,(top+bottom)/2,z);
    }
  }
}

function addBarakEndGuards(P: TankBuilderPort): void {
  // Keep the existing front guards. The rear source parts are separate thin
  // folded sheets with real space around them, not tall enclosing blocks.
  for(const side of[-1,1])
    P.addEquipment('hullDetail',box(.26,.74,4.03-3.72),side*1.48,.80,(4.03+3.72)/2);
  addBarakRearGuards(P);
}

function addTrophyHullEndEquipment(P: TankBuilderPort): void {
  // Measured frontbowdetails and backbasquets are broad centreline fittings,
  // not a hidden extension of the 7.60 m primary hull skin.
  for(const side of[-1,1]){
    P.addEquipment('hullDetail',box(.0152,.4372,.6113),side*1.8102,1.0149,3.4646);
    P.addEquipment('hullDetail',box(.7925,.1732,.1023),side*1.4024,.9652,3.7907);
    P.addEquipment('hullDetail',box(.1494,.7005,.7005),side*.9457,.7839,3.2668);
    P.addEquipment('hullDetail',box(.0859,.2305,.2643),side*.6237,.8361,3.9220);
    // The source aft baskets are sheet-and-rail assemblies. Preserve their
    // open massing instead of filling the complete measured envelope.
    P.addEquipment('hullDetail',box(.6548,.5683,.0193),side*.6735,1.1689,-4.0437);
    P.addEquipment('hullDetail',box(.6548,.0164,.5430),side*.6735,.8716,-3.7692);
    P.addEquipment('hullDetail',box(.6694,.5074,.0385),side*.6747,1.2617,-3.5219);
    // The source receiver is open from above: vertical rays through its centre
    // first meet the y .88 floor. Preserve only the measured aft/front lips
    // and narrow edge rails, rather than filling their combined AABB as a lid.
    P.addEquipment('hullDetail',box(.6694,.012,.030),side*.6747,1.4589,-4.0437);
    P.addEquipment('hullDetail',box(.6694,.027,.040),side*.6747,1.5137,-3.5219);
    for(const edge of[-1,1])
      P.addEquipment('hullDetail',box(.035,.030,.522),side*.6747+edge*.317,1.500,-3.7828);
    // Source backmudguard is a folded sheet, separate from the baskets: an
    // outboard sloped rear face and a thin forward-running top return. Its
    // diagonal corner is visible in every quarter view, so do not replace it
    // with interior fill or a full solid block.
    P.addEquipment('hullDetail',box(.7878,.446,.018),side*1.4096,.9719,-3.8821,.259);
    P.addEquipment('hullDetail',box(.7878,.0107,.3443),side*1.4096,1.1906,-3.6467);
  }
}

function addTrophyRearFaceDetails(P: TankBuilderPort): void {
  // The source door is genuinely deep inside the two aft receivers: its first
  // face is z -2.8201 while the basket faces end at z -4.0533. Preserve that
  // 1.23 m opening instead of embossing a door onto a full-width rear slab.
  P.addEquipment('hullDark',box(.72,.96,.016),0,.9275,-2.753);
  P.addEquipment('hullDetail',box(.6506,.9016,.018),0,.9275,-2.8105);
  P.addEquipment('hullDark',box(.050,.78,.020),0,.9275,-2.822);
  // 2026-10-19 (owner float sweep): the door stood 15 mm clear of both receiver walls; hinge and latch blocks join them
  for(const side of[-1,1])for(const y of[.70,1.15])P.addEquipment('hullDark',box(.022,.07,.016),side*.3338,y,-2.8105);
  P.addEquipment('hullDetail',box(.6547,.1464,.2811),0,1.4907,-2.8824);
  for(const side of[-1,1]){
    // Independently closed primary-hull lamp islands: source envelopes are
    // about 195 mm in diameter at x -1.690/+1.699 m.
    const lampX=side<0?-1.6902:1.6992;
    const lampY=(side<0?1.3563:1.4266)-.010;
    P.addEquipment('hullDark',cylZ(.0975,.038,16),lampX,lampY,-4.018);
    P.addEquipment('hullDetail',cylZ(.064,.020,16),lampX,lampY,-4.041);
    // 2026-10-19 (owner float sweep): the lamps stood 176-210 mm aft of and above the back mudguard with nothing under
    // them; a bracket (a shelf on the mudguard's top return and a post behind the lamp body) carries each
    P.addEquipment('hullDetail',box(.09,.012,.20),lampX,1.190,-3.905);
    P.addEquipment('hullDetail',box(.09,lampY+.05-1.186,.012),lampX,(lampY+.05+1.186)/2,-3.9945);
    const x=side*.23;
    hullBar(P,[x-side*.040,.515,-2.812],[x-side*.042,.440,-2.790],.012);
    hullBar(P,[x-side*.042,.440,-2.790],[x+side*.035,.426,-2.774],.012);
    hullBar(P,[x+side*.035,.426,-2.774],[x+side*.038,.485,-2.806],.012);
  }
  P.hullG.userData.trophyRearFaceReceipt=Object.freeze({
    door:true,sideHousings:2,lamps:2,bentFittings:2,
    doorRecessM:1.23,upperReceiverDepthM:.526,fullWidthClosure:false,
  });
}


function trophyMerkavaGlacisCap(): THREE.BufferGeometry {
  // Trophy source sections keep the high engine-deck shoulder, then descend
  // onto the shared hull rather than carrying a second flat roof to the bow.
  // Exact source rays: y 1.396783 at z 2.637701, 1.362322 at z 2.75 and
  // 1.178201 at z 3.35.  The old generic cap was 136–168 mm too high there.
  return sectionSolid([
    // The Trophy hull rig is seated +.01 m, so these local ordinates are the
    // certified world sections above minus that authored source datum.
    {z:1.45,ring:[[-1.70,1.55],[1.70,1.55],[1.70,1.647741],[-1.70,1.647741]]},
    {z:2.05,ring:[[-1.70,1.46],[1.70,1.46],[1.70,1.567129],[-1.70,1.567129]]},
    {z:2.637701,ring:[[-1.70,1.33],[1.70,1.33],[1.70,1.386783],[-1.70,1.386783]]},
    {z:2.75,ring:[[-1.70,1.29],[1.70,1.29],[1.70,1.352322],[-1.70,1.352322]]},
    {z:3.22,ring:[[-1.14,1.20],[1.14,1.20],[1.14,1.208094],[-1.14,1.208094]]},
    {z:3.35,ring:[[-1.05,1.15],[1.05,1.15],[1.05,1.168201],[-1.05,1.168201]]},
    {z:3.72,ring:[[-1.02,.99],[1.02,.99],[1.02,1.054660],[-1.02,1.054660]]},
    {z:3.80,ring:[[-1.02,.97],[1.02,.97],[1.02,1.00],[-1.02,1.00]]},
  ]);
}

function trophyMerkavaLowerKeel(): THREE.BufferGeometry {
  // Source-world plane intersections of the primary hull, converted to the
  // Trophy hull's +.010 m local seat below. Pairwise lofts retain every
  // measured station breakpoint; the spans between stations are the bounded
  // first-party interpolation, not a claim to replay source triangle planes.
  const seat=.010;
  const sections=[
    {z:-2.750650,top:.419,knots:[[0,.402682951],[.325623,.401566020],[1.015139,.412070248]]},
    {z:0,top:.435,knots:[[0,.389208173],[.165572799,.388640244],[.650707614,.429043277],[1.015138507,.434595085]]},
    {z:2,top:.455,knots:[[0,.379410650],[.049200059,.379241901],[.887076584,.449021994],[1.015138507,.450972914]]},
    {z:2.845480,top:.494,knots:[[0,.375268960],[.26595,.397417],[.65018,.429417],[.986999202,.457467798],[1.015138507,.457896477]]},
    {z:3,top:.543,knots:[[0,.440924829],[.302925052,.440924775],[.658807367,.430157971],[1.005261068,.459011353],[1.015138507,.459161828]]},
    {z:3.083570,top:.569,knots:[[0,.476433893],[.466755055,.476433811],[1.015111046,.459843940],[1.015138507,.459846176]]},
  ] as const;
  const sample=(knots: readonly (readonly [number,number])[],x:number): number=>{
    for(let i=1;i<knots.length;i++)if(x<=knots[i][0]){
      const a=knots[i-1],b=knots[i],t=(x-a[0])/(b[0]-a[0]);
      return a[1]+(b[1]-a[1])*t-seat;
    }
    return knots[knots.length-1][1]-seat;
  };
  const pieces: THREE.BufferGeometry[]=[];
  for(let i=1;i<sections.length;i++){
    const pair=[sections[i-1],sections[i]] as const;
    const us=[...new Set(pair.flatMap(section=>{
      const outer=section.knots[section.knots.length-1][0];
      return section.knots.map(([x])=>+((x/outer).toFixed(9)));
    }))].sort((a,b)=>a-b);
    const stations=pair.map(section=>{
      const outer=section.knots[section.knots.length-1][0];
      const positive=us.map(u=>[u*outer,sample(section.knots,u*outer)] as [number,number]);
      return {z:section.z,ring:[
        [-outer,section.top] as [number,number],
        ...positive.slice().reverse().map(([x,y])=>[-x,y] as [number,number]),
        ...positive.slice(1),
        [outer,section.top] as [number,number],
      ]};
    });
    pieces.push(sectionSolid(stations));
  }
  const merged=mergeGeometries(pieces);
  for(const piece of pieces)piece.dispose();
  if(!merged)throw new Error('Trophy lower-keel sections did not merge');
  return merged;
}

function merkava4Shell(): THREE.BufferGeometry {
  // Measured transverse shoulder sections replace the coarse triangular
  // applique slabs: the rim steepens outward and rolls down toward the bow.
  const stations=[
    [-3.018,1.18,1.812,2.23,1.12,2.401,1.05,2.401,.94,2.401,2.401],
    [-2.21,1.57,1.815,2.09,1.40,2.23,1.20,2.40,1.0,2.42,2.401],
    [-1.50,1.72,1.78,2.05,1.40,2.296,1.20,2.447,1.0,2.542,2.401],
    [-.80,1.752,1.73,1.997,1.40,2.262,1.20,2.423,1.0,2.526,2.401],
    [0,1.752,1.70,1.963,1.40,2.238,1.20,2.397,1.0,2.483,2.401],
    [.60,1.665,1.69,2.00,1.40,2.092,1.20,2.221,1.0,2.422,2.374],
    [1.0,1.451,1.72,2.00,1.40,2.018,1.20,2.091,1.0,2.22,2.321],
    [1.40,1.251,1.735,1.985,1.20,2.012,1.0,2.086,.882,2.213,2.213],
    [1.86,.977,1.75,1.99,.91,2.025,.80,2.087,.58,2.087,2.087],
    [2.08,.69,1.77,1.88,.63,1.93,.59,1.99,.54,1.99,1.99],
  ];
  return sectionSolid(stations.map(([z,half,low,edge,xm,ym,xu,yu,xr,yr,center])=>({
    z:z-MK4.z,ring:[
      [-half+.06,low-MK4.y],[half-.06,low-MK4.y],[half,low+.06-MK4.y],
      [half,edge-MK4.y],[xm,ym-MK4.y],[xu,yu-MK4.y],[xr,yr-MK4.y],
      [.88*xr,center-MK4.y],[-.88*xr,center-MK4.y],[-xr,yr-MK4.y],
      [-xu,yu-MK4.y],[-xm,ym-MK4.y],[-half,edge-MK4.y],[-half,low+.06-MK4.y],
    ],
  })));
}

function merkava4RearHullStations(): SolidSection[] {
  // Canonical-source rear shoulder: a low folded end, flat landing and
  // forward-rising deck. The former high crest at Z -3.36 made a false wing
  // below the correctly seated basket. These are independent section/plane
  // measurements, not source buffers. Retain the existing closed lower tub.
  const roofs: readonly (readonly [number,number])[]=[
    [-3.800,.993577],[-3.764838,1.180262],[-3.749848,1.224095],
    [-3.666707,1.224095],[-3.602664,1.533695],[-3.3645,1.533695],
    [-3.3640,1.556411],[-3.360,1.556735],[-2.700,1.610190],
    [-2.670,1.612620],[-2.640,1.601641],
  ];
  return roofs.map(([z,roof])=>{
    const floor=z < -3.36 ? .73+(.419-.73)*(z+3.80)/.44 : .419;
    return bodyStation(z,1.77,roof,floor,MK4,.97);
  });
}

function merkava4Hull(barak = false): THREE.BufferGeometry {
  const sections: SolidSection[]=[
    ...merkava4RearHullStations(),
    bodyStation(-2.00,1.77,1.604,.419,MK4,.97),bodyStation(1.963,1.77,1.604,.419,MK4,.97),
    bodyStation(2.80,1.77,1.347,.48,MK4,.97,.03),bodyStation(3.15,1.04,1.284,.59,MK4,.97,.03),
    bodyStation(3.31,1.04,1.255,.64,MK4,.97,.03),bodyStation(3.80,1.025,1.034,.96,MK4,.96,.02),
  ];
  const body=barak?barakHullBody(sections):sectionSolid(sections);
  const pieces=[body,...merkava4RearFoldSolids()];
  const merged=mergeGeometries(pieces);
  for(const piece of pieces)piece.dispose();
  if(!merged)throw new Error('Merkava 4 rear hull primitives did not merge');
  return merged;
}

function trophyMerkava4Hull(): THREE.BufferGeometry {
  // The Trophy reference has a true rear portal. Its two basket receivers end
  // at z -4.05, their inner walls sit near z -3.52, and the centre door is all
  // the way forward at z -2.82. Build the hull around that void: outer shoulder
  // rails reach the rear fold, receiver backing starts at z -3.475, and the
  // ordinary closed hull resumes behind the door at z -2.75.
  const outerWing=(side:-1|1): THREE.BufferGeometry=>sectionSolid([
    [-3.800,.73,.993577,1.77],[-3.474993,.500,1.545,1.77],[-2.73,.419,1.609,1.77],
  ].map(([z,floor,roof,half])=>{
    const ring: [number,number][]=side>0
      ?[[.97,floor],[.985,roof-.19],[half,roof-.06],[half-.025,roof],[.97,roof]]
      :[[-.97,floor],[-.97,roof],[-half+.025,roof],[-half,roof-.06],[-.985,roof-.19]];
    return {z,ring};
  }));
  const receiverWing=(side:-1|1): THREE.BufferGeometry=>sectionSolid([
    {z:-3.474993,floor:.500,roof:1.545},{z:-2.73,floor:.419,roof:1.609},
  ].map(({z,floor,roof})=>({z,ring:side>0
    ?[[.34,floor],[1.02,floor],[1.02,roof],[.34,roof]]
    :[[-.34,floor],[-.34,roof],[-1.02,roof],[-1.02,floor]]} as SolidSection)));
  const pieces=[sectionSolid([
    bodyStation(-2.75,1.77,1.609,.419,MK4,.97),
    bodyStation(-2.00,1.77,1.604,.419,MK4,.97),bodyStation(1.963,1.77,1.604,.419,MK4,.97),
    bodyStation(2.80,1.77,1.347,.48,MK4,.97,.03),bodyStation(3.15,1.04,1.284,.59,MK4,.97,.03),
    bodyStation(3.31,1.04,1.255,.64,MK4,.97,.03),bodyStation(3.80,1.025,1.034,.96,MK4,.96,.02),
  ]),outerWing(-1),outerWing(1),receiverWing(-1),receiverWing(1),...merkava4RearFoldSolids()];
  const merged=mergeGeometries(pieces);
  for(const piece of pieces)piece.dispose();
  if(!merged)throw new Error('Trophy rear-portal hull primitives did not merge');
  return merged;
}

function buildMerkava4Family(P: TankBuilderPort, candidate: 'merkava4'|'merkava4_trophy'|'merkava4_barak'): void {
  // The Trophy study's canonical ground recipe seats the complete assembly
  // 10 mm above the clean family datum; retain that measured registration.
  const sourceY=candidate==='merkava4_trophy'?.01:0;
  P.hullG.position.set(0,sourceY,0);P.turretG.position.set(0,MK4.y+sourceY,MK4.z);
  P.gunG.position.set(0,1.9934619-MK4.y,1.93-MK4.z);
  P.add('hull',candidate==='merkava4_trophy'?trophyMerkava4Hull():merkava4Hull(candidate==='merkava4_barak'));
  if(candidate==='merkava4_trophy')P.add('hull',trophyMerkavaGlacisCap());
  const trophyGear=candidate==='merkava4_trophy';
  const barakGear=candidate==='merkava4_barak';
  const wheelZs=trophyGear?[-2.334,-1.566,-.494,.444,1.408,2.189]
    :barakGear?[-2.0557,-1.2559,-.2015,.7238,1.5850,2.3770]:[...MERKAVA4_X_DATUMS.wheelStations];
  const wheelR=trophyGear?.364:barakGear?.332:.3467;
  const wheelY=trophyGear?.398:barakGear?.3788:.387;
  P.gear=KIT.buildRunningGear(P,merkavaXReturnRollers(P,{style:'rubber',wheelR,wheelW:.34,wheelY,xc:1.444,
    // LOW keeps the family shoe envelope with coarser relief; HIGH and the
    // established Mk.4 X retain their original native shoe construction.
    ...(!P.q && candidate!=='merkava4'?{trackShoeBuilder:buildFleetTrackShoe}:{}),
    ...barakEndStock(Boolean(P.q),barakGear),
    wheelZs,trackW:.548,trackTh:.064,
    sprocket:trophyGear?{z:3.267,y:.787,r:.359}:barakGear?{z:3.2069,y:.830,r:.353,trackR:.2575,axleOutsetM:.0183909,toothTipRadiusM:.347}:{z:3.285,y:.761,r:.336},
    idler:trophyGear?{z:-3.119,y:.758,r:.355}:barakGear?{z:-2.9871,y:.7946,r:.333,trackR:.2929,axleOutsetM:.0157426}:{z:-3.020,y:.722,r:.314},
    // Existing road axles stay fixed; supports sit between their swept wheels.
    // 4.7 mm seat: with the 19 mm heavy pins the rollers still meet the near-shoe stock within 2 mm (2026-09-17)
    topY:trophyGear?1.125:barakGear?1.1325:1.105,botY:.0956,paintedEnds:true,arms:true,coveredTop:true},[-1.6645,-.733,.27,2.017],.945,.29,.0047,true));
  lineMerkavaXUpperBand(P,[-1.6645,-.733,.27,2.017],.0038);
  merkava4HullDetails(P,candidate);
  addMerkavaXShoulderReturns(P, 'merkava4');
  addMerkava4XEndReturns(P);
  P.add('turret',merkava4Shell());
  // The source has a raised asymmetric central roof, not one flat turtle
  // shell: its rear ledge is right of the gunner's lower optic berth and
  // broadens around the forward cupola before descending into the cheeks.
  P.add('turret',sectionSolid([
    [-1.62,-.05,1.10,2.542,2.365],[-.90,-.08,1.10,2.565,2.365],[-.68,-.90,1.00,2.553,2.365],
    [-.20,-.91,.95,2.528,2.365],[.20,-.387,.92,2.504,2.365],
    [.338,-.353,.882,2.489,2.30],[.846,-.802,.882,2.363,2.23],[1.983,-.845,.882,2.054,1.97],
  ].map(([z,xl,xr,top,bottom])=>({z:z-MK4.z,ring:[
    [xl,bottom-MK4.y],[xr,bottom-MK4.y],[xr,top-.02-MK4.y],
    [xr-.04,top-MK4.y],[xl+.04,top-MK4.y],[xl,top-.02-MK4.y],
  ]}))));
  P.add('turret',cylY(1.08,.16,40),0,.064,0);
  merkava4Roof(P,candidate);
  P.add('gunMount',sectionSolid([
    {z:-.40,ring:[[-.27,-.27],[.27,-.27],[.27,.25],[-.27,.25]]},
    {z:.20,ring:[[-.25,-.25],[.25,-.25],[.25,.24],[-.25,.24]]},
    {z:.39,ring:[[-.15,-.14],[.15,-.14],[.15,.16],[-.15,.16]]},
  ]));
  P.add('gun',cylZ(.104,2.49,24),0,0,1.395);
  // The muzzle segment runs to the muzzle face (muzzleZ 2.8755). It stopped 20 mm short for the factory's old seated
  // bore lip, which the carved cannon bores (a28e4d8e6) no longer add (westXGeometry: 4.786 vs the source 4.806).
  P.add('gun',cylZ(.0811,.2355,24),0,0,2.75775);
  // gun-collar-fleet-280 (Kevin 2026-11-30, the Object 292's collars: the class across the fleet): the thick root
  // section and its step are round about the tube (Commons MerkavaMk4_ZE001m.jpg: it steps out evenly above and below),
  // so they are built on the bore; each radius is the old underside depth (.156 and .1395 at y +.0262), so no underside
  // moves and the depression stops hold.
  const gunOnBore=(g:THREE.BufferGeometry,x:number,y:number,z:number)=>P.add('gun',g,x,y,z);
  onBore(gunOnBore,.1298,.632,.886,24);
  onBore(gunOnBore,.1133,.052,.6151,20);
  // Source clamp centers: round bands on the bore with their real top clasps (MerkavaMk4_ZE001m.jpg: each band is a
  // round strap, the clasp a separate block on its crown). The radius is the old underside depth (.1165 at y +.0076);
  // the clasp and its pin drop with the band's crown (.0152) so they stay seated on it.
  // Draft .085 m rings were buried inside the thermal sleeve and invisible.
  const clampOnBore=(g:THREE.BufferGeometry,x:number,y:number,z:number)=>P.addEquipment('gun',g,x,y,z);
  for(const worldZ of[3.2669,3.5715,3.876,4.1805,4.4851]){
    onBore(clampOnBore,.1089,.042,worldZ-1.93,24);
    P.addEquipment('gun',box(.104,.020,.043),.013,.0968,worldZ-1.93);
    P.addEquipment('gunDark',cylX(.010,.125,10),.013,.0968,worldZ-1.93);
  }
  if(candidate!=='merkava4_barak'){
    // 2026-10-07 (tank-accessories round 3): the critics read "two full-size machine guns crowded onto a single shared
    // pintle" over the mantlet: the M2's own pintle column stood on the mantlet in front of the source cradle's long
    // receiver stock and its twin cradle tubes. The over-gun M2 is one weapon in the source cradle: no second pintle,
    // its receiver laid where the stock was (underside y 2.539, centre z 1.318 world), true scale.
    // 2026-10-08 (round 5; wave 257 on the Merkava 4 Trophy: "a plain dark-grey box receiver and smooth tube with no
    // ammunition box, feed chute, cocking handle or barrel-jacket holes, perched on a stack of rounded camo-painted
    // blocks instead of a cradle"): the M2 carries its can and belt on its left, and its cradle is machined gunmetal.
    const coax=FITTINGS.pintleMG({mats:P.mats,cls:'m2',scale:1.0,seed:445,tone:'two-tone',ammo:true,shield:false,ring:false,
      mount:'external-cradle'});
    coax.name='merkava4OverGunM2';
    coax.position.set(.0221,2.539-1.9934619,1.318-.06-1.93);P.gunG.add(coax);
  }
  if(candidate!=='merkava4_barak')merkava4CoaxMount(P);
  P.muzzleZ=2.8755;P.topY=2.75-MK4.y;
  if(candidate==='merkava4_trophy'){
    // 2026-10-24 (the owner: "make the ... merkava mk 4 trophy ... have floodlights at front by guns"): the gun floodlight
    // (gunFloodlight.ts) right of the gun, its back 6 cm ahead of the mount's 0.39 face and 30 cm ahead of the turret front
    // beside it; its bracket's foot runs back into the mount where it is 0.21 m wide (z 0.24), 11 mm clear of the sleeve
    addGunFloodlight(P,{side:'right',x:.40,y:.02,backZ:.45,anchorX:.19,anchorY:.05,anchorZ:.24});
    P.add('hull',trophyMerkavaLowerKeel());
    addTrophyHullEndEquipment(P);
    addTrophyWideSkirts(P);
    addTrophyRearFaceDetails(P);
    addTrophyGlacisSignature(P);
    addTrophySuite(P,MK4,'mk4');
  }
  if(candidate==='merkava4_barak'){
    addBarakEndGuards(P);
    addBarakRearCases(P);
    addBarakHullSignature(P);
    addBarakTurretArmor(P);
    addBarakRearMissionModule(P);
    addTrophySuite(P,MK4,'barak');
    addBarakSensorSuite(P);
    addBarakRearStowage(P);
    // Certified source width is 3.72 m. Keep the independently authored
    // turret unchanged while pulling the Mk.4 running-gear/hull course into
    // Barak's visibly tighter side envelope.
    P.hullG.scale.x=.972;
  }
  P.hullG.userData.xRebuild={candidate,independent:candidate==='merkava4',familyRecipe:'merkava4-first-party',datumVersion:1,sourceLocalOnly:true};
}

export function buildMerkava4X(P: TankBuilderPort): void { buildMerkava4Family(P,'merkava4'); }
export function buildMerkava4Trophy(P: TankBuilderPort): void { buildMerkava4Family(P,'merkava4_trophy'); }
export function buildMerkava4Barak(P: TankBuilderPort): void { buildMerkava4Family(P,'merkava4_barak'); }

export function buildNamerIfv(P: TankBuilderPort): void {
  P.hullG.position.set(0,0,0);P.turretG.position.set(0,NAMER.y,NAMER.z);
  P.gunG.position.set(.05,.28,1.02);
  addNamerSourceHull(P);
  // Source axle centres are reconstructed in world metres then divided by
  // the final .976 chassis length scale. This aligns every wheel gap rather
  // than shortening an already forward-biased Mk.4 pattern uniformly.
  const namerWheels=[-2.226,-1.491,-.464,.434,1.359,2.105];
  const namerRollers=[-1.6645,-.733,.27,2.017];
  P.gear=KIT.buildRunningGear(P,merkavaXReturnRollers(P,{style:'rubber',wheelR:.341,wheelW:.34,wheelY:.372,xc:1.444,
    ...namerWheelStock(P),
    // The same native course, instance palette and guide envelope at LOW.
    ...(!P.q?{trackShoeBuilder:buildFleetTrackShoe}:{}),
    wheelZs:namerWheels,trackW:.548,trackTh:.064,
    sprocket:{z:3.007,y:.831,r:.335},idler:{z:-2.978,y:.708,r:.332},topY:1.125,botY:.0956,
    paintedEnds:true,arms:true,coveredTop:true},namerRollers,.945,.29,.0047,true));
  lineMerkavaXUpperBand(P,namerRollers,.0038);
  addNamerSourceChassis(P);
  addNamerSourceTurret(P);
  P.add('gunMount',sectionSolid([
    {z:-.24,ring:[[-.28,-.20],[.28,-.20],[.28,.21],[-.28,.21]]},
    {z:.18,ring:[[-.22,-.16],[.22,-.16],[.22,.17],[-.22,.17]]},
    {z:.36,ring:[[-.10,-.10],[.10,-.10],[.10,.11],[-.10,.11]]},
  ]));
  P.add('gun',cylZ(.037,2.31,18),0,0,1.155);
  P.add('gun',cylZ(.069,.22,18),0,0,2.40);
  P.add('gunDark',box(.16,.07,.18),0,.015,.54);
  addNamerSourceSupport(P);
  // VH.14 (coordinator ruling 2026-10-14: every drawn gun works): a working station (the commander's MAG)
  const auxiliary=FITTINGS.pintleMG({mats:P.mats,cls:'mag',scale:.72,seed:904,tone:'two-tone',ammo:true,shield:false,ring:false,working:true,ridingCradle:true});
  // 2026-10-19 (owner float sweep): the mount's foot stood 65 mm over the roof (2.662); it stands 2 mm into it
  auxiliary.position.set(.46,2.697-NAMER.y,-1.17-NAMER.z);P.turretG.add(auxiliary);
  P.muzzleZ=2.51;P.topY=1.12;
  // The Namer source is a narrower/shorter Merkava-family chassis. Its turret
  // is authored directly at the registered envelope so each sensor and weapon
  // retains its independent world-space seat.
  P.hullG.scale.x=.95;P.hullG.scale.y=1.012;P.hullG.scale.z=.976;
  P.hullG.userData.xRebuild={candidate:'namer_ifv',independent:true,familyRecipe:'merkava4-chassis',datumVersion:1,sourceLocalOnly:true};
  P.hullG.userData.namerLayoutReceipt=Object.freeze({crew:3,dismounts:8,rearRamp:true,unmannedTurret:true,missiles:false});
}

export const MERKAVA_X_PROFILES = {
  merkava4: { build: buildMerkava4X }, merkava3d: { build: buildMerkava3DX },
  merkava4_trophy: { build: buildMerkava4Trophy },
  merkava4_barak: { build: buildMerkava4Barak },
  namer_ifv: { build: buildNamerIfv },
} as const;
