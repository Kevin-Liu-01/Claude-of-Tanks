import { markSmokeTube } from '../vehicleAuxiliaryGeometry.ts';
// Independently authored T-72B3 X. Only measured dimensions/planes inform these
// mathematical solids; no source mesh, rig, texture or donor builder is used.
import * as THREE from 'three';
import { withSeatRole } from '../spareTrackSeat.ts';
import {markFixedPaintedPanel} from './fixedPaintedPanel.ts';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import {KIT} from './kit.ts';
import {sectionSolid} from './sectionSolid.ts';
import {boxSections,roofSheet,beamBetween,blindTube,cappedTube,type Point3} from './measuredPrimitives.ts';
import {markEraHitFaces,markEraFurniture} from './eraHitFaces.ts';
import {sourceMachineGun} from './sourceMachineGun.ts';
import { libraryRoofMg, libraryStationGun } from './libraryRoofMg.ts';
import {bolts,collimator,trunnionArms} from './remoteGunStation.ts';
import {bevelled,cutPlate,turned,turnedY,type XYZ} from './stationHardware.ts';
import {bucketSink,stationSink} from './stationSlots.ts';
import {sweptTube} from '../accessoryPrimitives.ts';
import {T72B3_X_SOURCE_DATUMS} from '../t72b3XArmor.ts';
import {addT72B3Stowage,addT72B3Optics} from './t72b3XEquipment.ts';
import {addT72B3RearDrums} from './t72b3XRearDrums.ts';
import type {TankBuilderPort} from '../tankFactoryCore.ts';

const T72B3_X_DATUMS=T72B3_X_SOURCE_DATUMS;
const YAW=T72B3_X_DATUMS.turretPivot,GUN=T72B3_X_DATUMS.trunnion;
const {box,cylX,cylZ,torus}=KIT;
const cylY=(r:number,h:number,n=28)=>KIT.cylY(r,r,h,n);
function turretPart(P:TankBuilderPort,bucket:string,g:THREE.BufferGeometry,x:number,y:number,z:number,rx=0,ry=0,rz=0):void {
  P.addEquipment(bucket,g,x-YAW[0],y-YAW[1],z-YAW[2],rx,ry,rz);
}

export function buildT72B3XHullCore(P:TankBuilderPort):void {
  P.add('hull',boxSections([
    [-3.17815,1.1104,1.222,1.206],[-3.10,1.1104,1.285,1.145],[-2.93,1.1104,1.390,.954],
    [-2.70,1.1104,1.3925,.585],[-2.46,1.1104,1.3949,.418],[-1.402,1.1104,1.4053,.4160],
    [-1.401,1.1104,1.4571,.4160],[1.81,1.1104,1.4599,.4096],
    [2.20,1.1104,1.3078,.4090],[2.49,1.1104,1.1637,.397],
    [2.80,1.1104,1.0096,.611],[3.17815,1.1104,.8215,.819],
  ]));
  // The real collar projects beyond the narrow tub, above the return course.
  P.add('hull',roofSheet([
    [-.85,-1.11,1.11,1.4571,1.4571],[-.35,-1.316,1.316,1.4571,1.4571],
    [.067,-1.3911,1.3911,1.4571,1.4571],[.49,-1.316,1.316,1.4571,1.4571],
    [.88,-1.11,1.11,1.4571,1.4571],
  ],.021));
}

function hull(P:TankBuilderPort,frontMudguards:boolean):void {
  buildT72B3XHullCore(P);
  for(const side of [-1,1])fender(P,side,frontMudguards);
}

function fender(P:TankBuilderPort,side:number,frontMudguards:boolean):void {
  fenderShell(P,side,frontMudguards);
  const x=side<0?-1.769:1.781;
  // Forward sections behind the soft-ERA bank are rigid painted panels; the
  // rear rubber-fabric run is painted in the vehicle scheme like the rest of
  // the skirt (fleet paint standard 2026-09-11), so only mud flaps stay black.
  P.addMudguard('t72b3-x-lower-skirt-rear','hullFixedPaintedBodywork',markFixedPaintedPanel(sectionSolid([
    [-3.023,.851,1.238],[-2.84,.721,1.128],[-1.40,.7205,1.128],
  ].map(([z,low,top])=>({z,ring:[[x-.010,low],[x+.010,low],[x+.010,top],[x-.010,top]]}))),'t72b3-x-lower-skirt-rear','hullRubber'));
  P.addMudguard('t72b3-x-lower-skirt','hullFixedPaintedBodywork',markFixedPaintedPanel(sectionSolid([
    [-1.40,.7205,1.128],[2.90,.719,1.128],[3.459,.782,1.123],
  ].map(([z,low,top])=>({z,ring:[[x-.010,low],[x+.010,low],[x+.010,top],[x-.010,top]]}))),'t72b3-x-lower-skirt','hullRubber'));
  const upper=side<0?-1.66:1.674;
  P.addMudguard('t72b3-x-inner-apron','hullRubber',box(.018,.200,5.62),upper,1.340,-.209);
  for(const z of [-2.12,-.587,.805,2.222,3.178])P.addEquipment('hullDetail',box(.019,.26,.022),x+side*.012,1.02,z);
  rearFenderGuard(P,side);
}

/** frontMudguard false: the shell ends over the idler (z 3.08), its flat front mudguard's bend left to a vehicle that
 * draws its own (the PZA Loara's curved shells, loara.ts); the default draws every station as before. */
function fenderShell(P:TankBuilderPort,side:number,frontMudguard=true):void {
  const left=side<0?-1.7905:1.105,right=side<0?-1.105:1.8113;
  const stations:[number,number,number,number,number][]=[
    [-3.36035,left,right,1.118,1.118],[-3.18,left,right,1.2395,1.2395],[-2.96,left,right,1.400,1.400],
    [-2.76,left,right,1.422,1.422],[-1.89,left,right,1.444,1.444],[.395,left,right,1.4438,1.4438],
    [1.70,left,right,1.392,1.392],[2.50,left,right,1.30735,1.30735],[3.08,left,right,1.242,1.242],
    [3.22,left,right,1.209,1.209],[3.34,left,right,1.120,1.120],[3.43,left,right,1.026,1.026],
    [3.51805,left,right,.838, .838],
  ];
  P.addMudguard('t72b3-x-fender','hull',roofSheet(frontMudguard?stations:stations.filter(([z])=>z<=3.08),.020));
}

function rearFenderGuard(P:TankBuilderPort,side:number):void {
  // 266 (roof-pocket census): the guard follows the fender's bend at -3.18 up under its rising run (2 mm into it); it ran
  // straight on to 1.242 and left a wedge up to 8 cm tall under the fender (0.05 m2 a side)
  const l=Math.min(side*1.052,side*1.786),r=Math.max(side*1.052,side*1.786);
  P.addMudguard('t72b3-x-rear-guard','hullRubber',roofSheet([
    [-3.36035,l,r,1.116,1.116],[-3.18,l,r,1.2215,1.2215],[-3.03395,l,r,1.328,1.328],
  ],.014));
}

function runningGear(P:TankBuilderPort):void {
  // owner 2026-09-22 ("standardize our wheels across NATIONS"): the road-wheel face is the Russia nation construction
  // (T-90 donor, nationWheelSets.ts), fitted by the running-gear builder into this hull's own wheel envelope.
  P.gear=KIT.buildRunningGear(P,{style:'rubber',wheelR:.3568,wheelY:.395,
    wheelW:.453,wheelZs:[-1.70205,-.91970,-.12865,.67990,1.47690,2.28460],
    xc:1.4491,xcLeft:1.4518,xcRight:1.4464,trackW:.5564,trackTh:.030, // Russian X track standard 2026-09-12: band .030, pad .036, web .018
    sprocket:{z:-2.55065,y:.7365,r:.3305,trackR:.291},idler:{z:2.96555,y:.78960,r:.2844,trackR:.270},
    // FSP-03 2026-09-25 (owner: rollers wherever the real vehicle has them): the T-72/T-90 family carries three
    // return rollers per side (FAS T-72 entry; the source `support wheels` node, docs/references/tanks/t90a_x.md);
    // the 2026-09-23 rollerless reading is reversed and the source-measured stations return byte-for-byte.
    rollers:[{z:-1.51910,y:.98965,r:.10905},{z:.34900,y:.98965,r:.10905},{z:1.94500,y:.98965,r:.10905}],
    rollerR:.10905,returnRollerWidthM:.312,returnRollerInsetM:.190,
    topY:1.117,botY:.055,paintedEnds:true,arms:true,coveredTop:true,linkPitchM:.137,
    sprocketDepthScale:.80,idlerDepthScale:.80,
    trackShoeDimensions:{padHeight:.036,grouserHeight:.009,webHeight:.018,hornHeight:.052,pinRadius:.010,pinCentreY:0},
  });
}

/** The deck's own fittings (the engine plate, louvre grilles, fender plates and the driver's hatch) are left out by a hull
 * that covers this deck with its own (deckFittings: false; the PZA Loara's raised superstructure, profiles/loara.ts). */
function engineDeck(P:TankBuilderPort,fittings=true):void {
  if(fittings){
    // 2026-10-19 (owner float sweep): the engine-deck plate stood 66 mm over the deck behind the ring step (14 mm off its
    // edge), the louvre grilles 15-20 mm and a fender plate 34 mm over theirs; each is dropped onto the deck under it
    P.snapGroup('t72b3-engine-plate',()=>P.addEquipment('hullDetail',box(1.874,.039,.619),.00315,1.4905,-1.71335),{reachM:.08,mode:'down'});
    for(const x of [-.455,.46])P.snapGroup('t72b3-engine-grille',()=>{
      P.addEquipment('hullDetail',box(.856,.043,.995),x,1.4352,-2.590);
      for(let i=0;i<17;i++)P.addEquipment('hullDark',box(.794,.006,.016),x,1.4598,-3.04+i*.055);
    },{reachM:.04,mode:'down'});
    for(const [x,z,w,d,y]of [[-1.42,-2.44,.50,.92,1.428],[1.42,-1.7,.51,1.04,1.489],
      [-1.42,-.22,.48,2.64,1.441],[1.43,-.63,.49,.98,1.447],[1.43,.91,.47,1.13,1.439]])P.snapGroup('t72b3-fender-plate',()=>{
      P.addEquipment('hullDetail',box(w,.022,d),x,y,z);
      for(const dz of [-d*.38,d*.38])P.addEquipment('hullDetail',box(.075,.024,.043),x,y+.021,z+dz);
    },{reachM:.05,mode:'down'});
  }
  P.addEquipment('hullDark',box(.173,.106,.654),1.752,1.3365,-1.70625);
  for(const z of [-1.934,-1.79,-1.646,-1.502])P.addEquipment('hullDetail',box(.024,.122,.029),1.837,1.336,z);
  if(fittings){
    P.addEquipment('hullDetail',cylY(.338,.036,32),-.0429,1.4813,1.61995);
    P.addEquipment('hullDark',box(.365,.019,.064),.039,1.49165,1.7325);
  }
  for(const x of [-.859,.866]){
    P.snapGroup('t72-headlight',()=>{
      P.addEquipment('hullDetail',markVehicleNightLens(cylZ(.082,.104,24),'headlight'),x,1.144,2.777);
      // 2026-10-19 (owner float sweep): the outer guard bar passed 11 mm clear of the lamp (25 mm off the glacis); both bars
      // close in onto the lamp's barrel
      for(const dx of [-.085,.085])P.addEquipment('hullDetail',beamBetween([x+dx,1.11,2.699],[x+dx,1.30,2.79],.008));
    },{reachM:.06});
  }
}

function rearFittings(P:TankBuilderPort,drums=true):void {
  if(drums)addT72B3RearDrums(P);
  P.addEquipment('hullDetail',cylX(.1156,3.1592,24),-.0002,.8958,-3.15755);
  // 266 (roof-pocket census): the beam's bed, the brackets' web across the stern between the lower rear plate, which
  // faces down over the beam, and the beam's front half (its top and bottom just inside each; its underside 0.86): the
  // beam hung 11 cm off the plate with daylight between them along the whole width (0.42 m2 of see-through pocket)
  P.addEquipment('hullDetail',boxSections([[-3.17,1.10,1.21,1.0],[-3.13,1.10,1.18,.99],[-3.06,1.10,1.115,.86],
    [-2.93,1.10,.97,.86],[-2.85,1.10,.90,.86]]));
  // 2026-10-19 (owner float sweep): the towing rings hung 28-42 mm clear of the beam cradles; each is seated on its cradle
  for(const x of [-.760,.768])P.snapGroup('t72b3-tow-ring',()=>P.addEquipment('hullDetail',torus(.070,.021,20,8),x,.720,-2.944),{reachM:.06});
  // One retained physical rear mount, not its five coincident source options.
  // its cradles run aft into the unditching beam they carry (owner 2026-10-19 sweep: the beam hung 6 cm behind them)
  P.addEquipment('hullDetail',box(.54,.19,.228),-.364,.817,-2.946);
  P.addEquipment('hullDetail',box(.54,.19,.228),.387,.817,-2.946);
  P.addEquipment('hullDetail',box(.08,.055,.078),-.30645,.726,-2.82);
}

function hullEra(P:TankBuilderPort):void {
  const cells:readonly(readonly[number,number,number,number,number])[]=[
    [-.6625,2.4845,.405,.580,1.2026],[-.2331,2.4914,.431,.580,1.2026],
    [.2123,2.4987,.437,.580,1.2026],[.6417,2.5057,.399,.580,1.2026],
    [-.6349,2.9772,.331,.383,.9545],[-.2407,2.9818,.436,.384,.9551],
    [.2059,2.9871,.437,.381,.9551],[.5988,2.9973,.326,.382,.9545],
  ];
  // owner 2026-10-19 sweep: each cell stood 14-20 mm off the glacis plate and its strips off the cell; the cell is
  // seated on the plate (P.snapGroup) and the strips sit on its face, their offsets along its 0.464 rad rake (level, the
  // aft strip stood 0.14 m over the cell and the fore one sank into it)
  for(const [x,z,w,d,y]of cells)P.destructibleCluster(`glacis_era_${x<0?'L':'R'}`,()=>P.snapGroup('t72-glacis-era-cell',()=>{
    P.addExternalArmor('hull',markEraHitFaces(box(w,.029,d/.895),[0,1,0]),x,y,z,.464);
    for(const dz of [-d*.38,d*.38]){
      const along=dz/.895;
      P.addExternalArmor('hull',markEraFurniture(box(w*.90,.012,.025)),x,y+.0185*Math.cos(.464)-along*Math.sin(.464),z+.0185*Math.sin(.464)+along*Math.cos(.464),.464);
    }
  }));
  for(const side of [-1,1])for(const [z,y,d]of side<0?[[2.3098,1.0328,1.701529775],[1.6327,1.1537,1.701982646],[.9518,1.1717,1.700164178]]:
    [[2.3695,1.0327,1.78502],[1.6925,1.1537,1.784594155],[1.0115,1.1716,1.783052918]])sideCassette(P,side,z,y,d);
}

function sideCassette(P:TankBuilderPort,side:number,z:number,y:number,planeDistance:number):void {
  const normal=new THREE.Vector3(side*.99605885,-.08720394,side*.01619345).normalize();
  const point=new THREE.Vector3((planeDistance-normal.y*y-normal.z*z)/normal.x,y,z);
  const rotation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(side,0,0),normal);
  // Source frame inner plane is about19.7mm behind its removable outer skin.
  // Close the source's uncapped rear with a12mm cover and separate8mm carrier;
  // their0.3mm lap preserves real physical contact and leaves the belt air.
  const backing=point.clone().addScaledVector(normal,-.0157);
  P.addEquipment('hullDetail',new THREE.BoxGeometry(.008,.45,.622).applyQuaternion(rotation),...backing.toArray());
  const center=point.clone().addScaledVector(normal,-.006);
  P.destructibleCluster(`skirt_era_${side<0?'L':'R'}`,()=>P.addExternalArmor('hull',
    markEraHitFaces(new THREE.BoxGeometry(.012,.488,.637),[side,0,0]).applyQuaternion(rotation),...center.toArray()));
  // 2026-10-19 (owner float sweep): the struts ended 12 mm short of the raked carrier (each cassette stood 9-41 mm off
  // the skirt) and on the low bow cassette 14 mm under the inner apron, the right fore one past its end; each runs from
  // inside the apron onto the carrier's mid-plane
  const sy=Math.max(y+.18,1.236);
  for(const dz of [-.27,.27]){
    const sz=Math.min(z+dz,2.585),sx=(planeDistance-.0157-normal.y*sy-normal.z*sz)/normal.x;
    P.addEquipment('hullDetail',beamBetween([side*1.67,sy,sz],[sx,sy,sz],.014));
  }
}

// The cast shell's transverse sections (world frame): z, left and right half-widths, top. Each section has broad cast
// shoulders rather than an ellipse; the right course is fuller than the left around the sights.
const CASTING_STATIONS:readonly(readonly[z:number,left:number,right:number,top:number])[]=[
  [-1.32765,.026,.046,1.902],[-1.15,.5103,.5398,2.057],[-.85,.9317,.9105,2.195],
  [-.55,1.1223,1.1415,2.274],[-.25,1.2315,1.2574,2.254],
  [.05,1.2654,1.2999,2.187],[.35,1.2438,1.287,2.1255],[.65,1.1212,1.179,2.0449],
  [.95,.8663,.9434,1.9433],[1.10,.6679,.7381,1.8857],
];
const CASTING_LOW=1.446,LEFT_SHOULDER=1.575,RIGHT_SHOULDER=1.650;
// The cheek blocks either side of the gun opening: z, outer half-width, top.
const CHEEK_BLOCKS:readonly(readonly[z:number,width:number,top:number])[]=[[1.09,.746,1.89],[1.20,.38,1.82],[1.259,.20,1.643]];

function casting(P:TankBuilderPort):void {
  const rows=CASTING_STATIONS.map(([z,l,r,top])=>{
    const low=CASTING_LOW,leftShoulder=LEFT_SHOULDER,rightShoulder=RIGHT_SHOULDER;
    const ring:Array<readonly[number,number]>=[[-l*.98,low],[r*.98,low],[r,rightShoulder]];
    for(let i=1;i<24;i++){
      const a=i*Math.PI/24,c=Math.cos(a),w=c<0?l:r,shoulder=c<0?leftShoulder:rightShoulder;
      ring.push([c*w,shoulder+(top-shoulder)*Math.pow(Math.sin(a),c<0?.72:.60)]);
    }
    ring.push([-l,leftShoulder]);return{z:z-YAW[2],ring:ring.map(([x,y])=>[x-YAW[0],y-YAW[1]] as const)};
  });
  P.add('turret',sectionSolid(rows));
  for(const side of [-1,1])P.add('turret',sectionSolid(CHEEK_BLOCKS.map(([z,w,y])=>{
    const a=side<0?-w:.18,b=side<0?-.18:w;
    return{z:z-YAW[2],ring:[[a,1.447-YAW[1]],[b,1.447-YAW[1]],[b,y-YAW[1]],[a,y-YAW[1]]]};
  })));
  P.add('turret',cylY(1.10204,.030,40),0,-.005,0);
}

/** True for a world-frame point inside the cast shell or its cheek blocks (the analytic courses the sections sample),
 * for fittings seated on the casting by another build (t64bvK1.ts). */
export function t72b3XCastingContains(x:number,y:number,z:number):boolean {
  if(y<CASTING_LOW)return false;
  for(const side of [-1,1]){
    if(side*x<.18||z<CHEEK_BLOCKS[0][0]||z>CHEEK_BLOCKS[CHEEK_BLOCKS.length-1][0])continue;
    const k=z<CHEEK_BLOCKS[1][0]?0:1,[z0,w0,t0]=CHEEK_BLOCKS[k],[z1,w1,t1]=CHEEK_BLOCKS[k+1],f=(z-z0)/(z1-z0);
    if(side*x<=w0+(w1-w0)*f&&y<=1.447+(t0-1.447+(t1-t0)*f))return true;
  }
  const last=CASTING_STATIONS.length-1;
  if(z<CASTING_STATIONS[0][0]||z>CASTING_STATIONS[last][0])return false;
  const above=CASTING_STATIONS.findIndex(s=>s[0]>z),k=above<0?last-1:Math.max(0,above-1),a=CASTING_STATIONS[k],b=CASTING_STATIONS[k+1];
  const f=(z-a[0])/(b[0]-a[0]),left=x<0,w=left?a[1]+(b[1]-a[1])*f:a[2]+(b[2]-a[2])*f,top=a[3]+(b[3]-a[3])*f;
  const shoulder=left?LEFT_SHOULDER:RIGHT_SHOULDER;
  if(y>=top)return false;
  if(y<=shoulder)return Math.abs(x)<=w*(.98+.02*(y-CASTING_LOW)/(shoulder-CASTING_LOW));
  const sinA=((y-shoulder)/(top-shoulder))**(1/(left?.72:.60));
  return Math.abs(x)<=w*Math.sqrt(1-sinA*sinA);
}

type CassettePlane=readonly[x:number,y:number,z:number,width:number,length:number,pitch:number,yaw:number];
function turretCassette(P:TankBuilderPort,plane:CassettePlane,thickness:number):void {
  const [x,y,z,w,d,pitch,yaw]=plane;
  const nx=Math.sin(yaw)*Math.sin(pitch),ny=Math.cos(pitch),nz=Math.cos(yaw)*Math.sin(pitch);
  // Apply the rotations to the original box in physical pitch-then-yaw order.
  // The measured point is on the exposed plane, not its bounds centroid.
  const g=markEraHitFaces(new THREE.BoxGeometry(w,thickness,d),[0,1,0]).rotateX(pitch).rotateY(yaw);
  P.destructibleCluster(`turret_era_${x<0?'L':'R'}`,()=>P.addExternalArmor('turret',g,
    x-nx*thickness/2-YAW[0],y-ny*thickness/2-YAW[1],z-nz*thickness/2-YAW[2]));
}

function cheekEra(P:TankBuilderPort):void {
  // Nine upper and nine separately inclined lower cassettes, with actual air
  // between their courses. Their retained narrow carriers are not ERA armor.
  const upper:readonly CassettePlane[]=[
    [-1.509584,1.919239,.330020,.302965,.582761,.290104,-1.047309],
    [-1.315550,1.919250,.633050,.302976,.582762,.290104,-.872803],
    [-1.129350,1.932351,.918400,.302925,.623033,.293590,-.785398],
    [-.867540,1.918100,1.149207,.303100,.633799,.294618,-.610617],
    [-.573150,1.919250,1.321350,.302961,.582678,.290147,-.523773],
    [.644700,1.919250,1.336100,.303006,.582761,.290104,.523609],
    [.939072,1.918089,1.163931,.303043,.633744,.294580,.611078],
    [1.200850,1.932350,.933200,.302925,.623033,.293591,.785398],
    [1.406600,1.919250,.672700,.302901,.582688,.290142,.872592],
  ];
  const lower:readonly CassettePlane[]=[
    [-1.523750,1.702201,.338150,.316823,.576011,.442408,2.094211],
    [-1.328100,1.702201,.643550,.316782,.576030,.442393,2.269011],
    [-1.154100,1.702200,.943200,.316855,.575963,.442448,2.356194],
    [-.896650,1.702200,1.190800,.316820,.576013,.442407,2.530737],
    [-.581323,1.702200,1.335565,.316837,.576011,.442446,2.618062],
    [.652860,1.702210,1.350268,.316858,.576011,.442408,-2.617904],
    [.968217,1.702200,1.205573,.316815,.576013,.442449,-2.530996],
    [1.225650,1.702200,.957950,.316855,.575963,.442447,-2.356195],
    [1.419130,1.702200,.683225,.316879,.576030,.442449,-2.269050],
  ];
  for(const plane of upper){
    turretCassette(P,plane,.084);
    const [x,,z,,,pitch,yaw]=plane,nx=Math.sin(yaw)*Math.sin(pitch),nz=Math.cos(yaw)*Math.sin(pitch);
    // the strut runs from inside the wall up into the cassette's underside (it stopped 3-4 cm short of both)
    turretPart(P,'turretDetail',beamBetween([x-nx*.36,1.70,z-nz*.36],[x-nx*.045,1.86,z-nz*.045],.015),0,0,0);
  }
  for(const plane of lower)turretCassette(P,plane,.0808);
}

function roofEra(P:TankBuilderPort):void {
  const covers:readonly CassettePlane[]=[
    [-.542549,2.149450,.332200,.147700,.314639,.262015,0],
    [-.374549,2.173650,.338700,.147700,.314639,.262015,0],
    [-.200099,2.160700,.414300,.147800,.314613,.261708,0],
    [-.03209965,2.16110032,.41440002,.147800,.314639,.261710,0],
    [.142851,2.169950,.416750,.147700,.314735,.261933,0],
    [-.115149,2.238300,.047650,.147700,.314575,.174451,0],
    [.05285036,2.23500029,.04710001,.147700,.314639,.174396,0],
    [.227801,2.244100,.048700,.147800,.314673,.174396,0],
    [-.0384496,2.3246002,-.3131,.147700,.314700,.087213,0],
  ];
  for(const plane of covers)turretCassette(P,plane,.0584);
  for(const [x,y,z,w,d,pitch]of [[-.031071,2.172685,.417496,.1594,.401793,.261821],
    [.052074,2.246823,.049195,.1593,.401792,.174355],[-.039120,2.336610,-.312099,.1594,.401827,.087213]]){
    P.destructibleCluster(`turret_era_${x<0?'L':'R'}`,()=>turretPart(P,'turretDetail',
      markEraFurniture(box(w,.012,d).rotateX(pitch)),x,y-.006*Math.cos(pitch),z-.006*Math.sin(pitch)));
  }
}

function roofEquipment(P:TankBuilderPort,sosna=true):void {
  P.addCupola('turret',cylY(.405,.111,32),-.6042,2.285-YAW[1],-.265-YAW[2]);
  turretPart(P,'turretDetail',cylY(.358,.078,28),-.61355,2.411,-.363);
  // 2026-10-19 (owner float sweep): this upper race stood 32 mm over the cupola; a collar carries it
  turretPart(P,'turretDetail',cylY(.30,.036,28),-.61355,2.356,-.363);
  P.addCupola('turret',cylY(.345,.068,28),.56485,2.205-YAW[1],-.462-YAW[2]);
  turretPart(P,'turretDetail',cylY(.323,.033,28),.56485,2.274,-.462);
  turretPart(P,'turretDetail',box(.402,.077,.337),.0657,2.271,-.75675);
  addT72B3Stowage(P);addT72B3Optics(P,sosna);
}

// the whips, their pots and the compact antenna carry the antenna seat role: the geometry gate's body leaves them out
// (tools/body-height-parts.mjs, Main's ruling 2026-10-30)
function antennae(P0:TankBuilderPort):void {
  withSeatRole(P0,'antenna',(P)=>{
  for(const [x,z,low,wideTop,neckTop]of [[-.2288,-1.0235,2.0291,2.0832,2.2685],[1.0391,-.18205,2.0272,2.1725,2.3577]]){
    turretPart(P,'turretDetail',cylY(.07895,wideTop-low,6),x,(low+wideTop)/2,z);
    turretPart(P,'turretDetail',cylY(.03095,neckTop-wideTop,6),x,(wideTop+neckTop)/2,z);
  }
  taperedWhip(P,-.2274,[[2.185,-1.02321667,.01266667],[2.983,-1.03671667,.01086667],
    [3.6303,-1.06755,.0084],[4.2775,-1.12241667,.00326667]]);
  taperedWhip(P,1.0405,[[2.2743,-.18178333,.01273333],[3.2332,-.18128333,.01093333],
    [4.2167,-.21335,.0084],[5.457,-.29361667,.00326667]]);
  compactAntenna(P);
  });
}

function taperedWhip(P:TankBuilderPort,x:number,sections:readonly(readonly[number,number,number])[]):void {
  // The source's three-sided low-poly rod has three distinct bend segments.
  // Independent radius/axis stations define an analytic prism loft, not a
  // straight needle or transferred source vertex/index array.
  const g=sectionSolid(sections.map(([y,z,r])=>({z:y,ring:Array.from({length:3},(_,i)=>{
    const a=-Math.PI/2+i*Math.PI*2/3;return[x+r*Math.cos(a),-z+r*Math.sin(a)] as const;
  })}))).rotateX(-Math.PI/2);
  turretPart(P,'turretDetail',g,0,0,0);
}

function compactAntenna(P:TankBuilderPort):void {
  const profile=[[0,2.0154],[.028,2.0154],[.028,2.333],[.0322,2.4574],
    [.0287,2.6058],[.0287,2.6516],[.01055,2.685],[.01055,2.7524],[0,2.7524]];
  const g=new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)),6).rotateY(-.0518);
  turretPart(P,'turretDetail',g,.4146,0,-.9184);
  for(const[w,low,high,d]of [[.06685,2.4542,2.5151,.12955],[.058,2.5106,2.6093,.10975],
    [.0198,2.7476,2.7847,.0518]])turretPart(P,'turretDetail',box(w,high-low,d),.4146,(low+high)/2,-.9184,0,-.0518);
}

function smoke(P:TankBuilderPort):void {
  const stations:readonly Point3[]=[[1.23465,2.10945,.04465],[1.37475,2.10965,.04485],[1.5124,2.10985,.04505],
    [1.30765,1.97605,.16515],[1.44775,1.97625,.16525],[1.58535,1.97645,.16545],
    [1.38285,1.85265,.27655],[1.52295,1.85285,.27675]];
  for(const [x,y,z]of stations){
    turretPart(P,'turretDetail',beamBetween([x,y-.080,z-.085],[1.17,y-.125,z-.15],.020),0,0,0);   // into the turret wall (it stopped 2-3 cm off it)
    turretPart(P,'turretDark',markSmokeTube(blindTube(.04825,.035,.273,.170,20),[0,0,1],true),x,y,z,-.70);
  }
}

function machineGun(P:TankBuilderPort):void {
  // Owner 2026-10-28 ("... show actual machine guns that need to be actual machine guns of current dimensions"): the
  // commander's NSVT is the fleet's true-scale NSVT in a working station (libraryRoofMg.ts) on the cupola's rear rim,
  // pointing aft as the source's gun lies, in place of the traced fork, body and bracket. The T-64BV mod. 2017 and
  // T-64BV1 (t64bvK1.ts, the T-64 lane's: owner 2026-10-27) keep their build as it was.
  if(!P.spec.id.startsWith('t64')){
    libraryRoofMg(P,{station:'t72b3CommanderNsvtStation',cls:'nsvt',seat:[-.62-YAW[0],2.45-YAW[1],-.70-YAW[2]],yaw:Math.PI});
    return;
  }
  // roof-guns-292 (Kevin, 2026-12-30: "do the rest"): the gun is the fleet's NSVT in its crew form on the traced gun's bore,
  // trunnion, muzzle and traverse axis; it was a traced low-poly body in a sheet fork that all pitched, with nothing under
  // it. A cast bracket bolted to the cupola's drum now carries a pintle under the trunnion, low enough for the receiver to
  // swing over it at full elevation. Authored facing forward and turned aft at rest.
  const bore=[-.6155,2.5855,-1.1445]as const,muzzleZ=bore[2]+1.05816,q=Boolean(P.q);
  const post=bucketSink((bucket,g,x,y,z)=>turretPart(P,bucket,g,x,y,z),...bore,q);
  post('paint',cutPlate([[.490,-.250],[.420,-.254],[.330,-.330],[.040,-.330],[-.046,-.318],[-.052,-.350],[-.040,-.388],[.300,-.392],[.490,-.368]],.056,.006),0,0,0);
  post('paint',bevelled(.150,.012,.330,.003,.003),0,-.390,.235);
  post('paint',bevelled(.180,.112,.024,.006,.005),0,-.306,.470);
  bolts(post,'steel',([[-.072,-.270],[.072,-.270],[-.072,-.342],[.072,-.342]]as const).map(([a,b]):XYZ=>[a,b,.458]),'z-',.009,.009);
  post('paint',turnedY([[0,-.396],[.052,-.396],[.058,-.388],[.058,-.330],[.048,-.318],[.048,-.246],[.054,-.240],[.054,-.226],[0,-.226]],q?18:11));
  post('steel',turnedY([[0,-.232],[.040,-.232],[.040,-.194],[0,-.194]],q?16:10));
  const mg=sourceMachineGun(P,YAW,{name:'t72b3XRoofNsvt',caliberMm:12.7,yaw:[bore[0],bore[1]-.222,bore[2]],pivot:bore,muzzle:[bore[0],bore[1],muzzleZ]},{merged:true});
  // the fork's steel files with its paint and the sight's lens with the gun's steel: two draws, as the traced gun had
  const part=stationSink(mg,...bore,q);let turning=true;
  const add:typeof part=(slot,...rest)=>part(turning&&slot==='steel'?'paint':slot==='glass'?'steel':slot,...rest);
  mg.stage('yaw');
  // the fork's turning head on the pintle with its clamp lever, and the cast arm up to the trunnion on the gun's left
  add('paint',turnedY([[0,-.218],[.056,-.218],[.062,-.212],[.062,-.184],[.054,-.176],[0,-.176]],q?18:11));
  add('paint',bevelled(.150,.026,.086,.006,.005),.064,-.190,0);
  add('steel',sweptTube([[-.050,-.198,.010],[-.082,-.200,.022],[-.120,-.214,.046]],.007,5,q?6:4));
  add('steel',turned([[0,-.012],[.012,-.008],[.012,.008],[0,.012]],q?10:6),-.122,-.215,.048);
  trunnionArms(add,q,{arm:.118,t:.022,sides:[1],foot:-.180,low:[-.046,.046],boss:.040,cradle:.080,drive:0});
  mg.stage('pitch');turning=false;
  libraryStationGun(mg,{cls:'nsvt',x:bore[0],boreY:bore[1],pivotZ:bore[2],muzzleZ,crew:true});
  add('steel',bevelled(.150,.014,.110,.003,.003),.004,-.070,.010);
  add('steel',cutPlate([[-.060,-.074],[.070,-.074],[.070,-.052],[.032,-.018],[.032,.026],[-.032,.026],[-.032,-.018],[-.060,-.052]],.012,.003),.074,0,0);
  collimator(add,q,.140,.062,.075,.060);
  const station=mg.finish();
  station.rotation.y=Math.PI;
  station.userData.crewServed=true;
}

function mainGun(P:TankBuilderPort):void {
  const muzzle=T72B3_X_DATUMS.muzzleZ,floor=4.505949855;
  KIT.buildGun(P,{len:floor-GUN[2],r:.08535,baseR:.122,sleeve:false,collar:false});
  // 253: the breech's full-depth underside ends 0.2 m behind the trunnion, inside the casting, and is chamfered up to
  // the trunnion's underside at the casting's front (z 1.10), so the 3.4 cm of breech ahead of the casting no longer
  // hangs 5 cm under the trunnion in the gun opening, and at +14 deg, in battery or on full recoil, its lower front edge
  // stays 25 mm over the hull roof (nationalGunClearance). The sides and top keep their measured lines.
  P.add('gun',boxSections([[.02755-GUN[2],.187, .062,-.255],[.89655-GUN[2],.2089,.062,-.255],[.98-GUN[2],.211,.062,-.23245],
    [1.10005-GUN[2],.20243,-.00965,-.200],[1.13415-GUN[2],.20,-.03,-.200]]));
  for(const [a,b,r]of [[1.51715,2.087,.1231],[2.087,3.62795,.0959],[3.62795,4.45015,.114]])P.add('gun',cylZ(r,b-a,32),0,0,(a+b)/2-GUN[2]);
  // Source has a large conical hole; the approved physical 125 mm cylinder kept
  // its measured deep end until 2026-09-22, when the tube was closed at the tip
  // (below) with the full source exterior unchanged.
  // Owner 2026-09-22 (holes are added, not carved, to save triangles): the tube is closed at the source
  // tip; its measured 1.293 m bore (floor 4.505949855, radius .0625) sat entirely behind the factory's
  // dark mouth disc and stays recorded in t72b3XGeometry.selftest.mjs and the source-measurements note.
  P.add('gun',cappedTube(.08535,muzzle-4.45015,32),0,0,(muzzle+4.45015)/2-GUN[2]);
  for(const [a,b]of [[2.14685,2.76535],[2.88565,3.54455],[4.52255,4.98975],[5.11675,5.58865]])P.add('gun',box(.0053,.0296,b-a),.001,1.8572-GUN[1],(a+b)/2-GUN[2]);
  P.add('gunMount',cylX(.205,.586,28),0,0,.012);
  P.add('gunMount',boxSections([[.94005-GUN[2],.240,.060,-.260],[1.09655-GUN[2],.293,.15,-.15],[1.56425-GUN[2],.130,.123,-.123]]));
  P.add('gunMount',cylZ(.0081,.1607,12),-.31085,1.61635-GUN[1],1.17030-GUN[2]);
  P.muzzleZ=muzzle-GUN[2];
}

/** Options for a build on the whole B3 study. A vehicle that carries another reactive-armour layout (the T-64BV mod.
 * 2017's and the T-64BV1's Kontakt-1, t64bvK1.ts) leaves out the B3's Kontakt-5 glacis cells, side cassettes and turret cassettes. */
export interface T72B3XOptions { kontakt5?:boolean;
  /** false: no engine-deck plate, grilles, fender plates or driver's hatch (a raised deck built over this one) */
  deckFittings?:boolean;
  /** false: no fuel drums over the stern (a raised deck that carries its own rear equipment there) */
  rearDrums?:boolean;
  /** false: the fenders end over the idlers, without the flat front mudguards (a vehicle that draws its own there) */
  frontMudguards?:boolean }

export function buildT72B3XHull(P:TankBuilderPort,options:T72B3XOptions={}):void {
  P.hullG.position.set(0,0,0);
  hull(P,options.frontMudguards!==false);runningGear(P);engineDeck(P,options.deckFittings!==false);rearFittings(P,options.rearDrums!==false);if(options.kontakt5!==false)hullEra(P);
}

export function buildT72B3X(P:TankBuilderPort,options:T72B3XTurretOptions={}):void {
  P.hullG.position.set(0,0,0);P.turretG.position.set(...YAW);
  P.topY=T72B3_X_DATUMS.highestFittingM-YAW[1];
  buildT72B3XHull(P,options);buildT72B3XTurret(P,options);
}

/** Options for reusing the T-72B3 turret on another hull. A vehicle whose own
 * fitted remote station replaces the commander's machine gun omits that gun
 * (one working roof gun, never a duplicate); one whose station's barrel sweeps
 * the roof whips omits them and fits its own outside that sweep. One with its own smoke banks or gunner's sight (the
 * PT-91's two 12-tube banks and Drawa head, pt91Twardy.ts) omits the B3's 902A bank or Sosna-U housing. */
export interface T72B3XTurretOptions extends T72B3XOptions { commanderGun?:boolean; antennae?:boolean; smoke?:boolean; sosna?:boolean }

/** The complete T-72B3 turret in its own turret frame (the turret ring centre
 * is the origin): casting, Kontakt-5 cheek and roof cassettes, roof equipment,
 * antennae, smoke, the commander's gun and the main gun with its trunnion.
 * The caller places P.turretG on its hull's ring. */
export function buildT72B3XTurret(P:TankBuilderPort,options:T72B3XTurretOptions={}):void {
  P.gunG.position.set(GUN[0]-YAW[0],GUN[1]-YAW[1],GUN[2]-YAW[2]);
  P.muzzleZ=T72B3_X_DATUMS.muzzleZ-GUN[2];
  casting(P);if(options.kontakt5!==false){cheekEra(P);roofEra(P);}
  roofEquipment(P,options.sosna!==false);if(options.antennae!==false)antennae(P);if(options.smoke!==false)smoke(P);
  if(options.commanderGun!==false)machineGun(P);mainGun(P);
}
export const T72B3_X_PROFILES={t72b3:{build:buildT72B3X}} as const;

/** Native mechanical foundation for owner-authorized complete hull rebuilds. */
export function buildT72B3XRunningGear(P:TankBuilderPort):void { runningGear(P); }

/** Native folded track guards. Broad lower curtains, their straps and the
 * inner apron belong to the donor skirt and are deliberately absent. */
export function buildT72B3XFenders(P:TankBuilderPort):void {
  for(const side of [-1,1]) { fenderShell(P,side); rearFenderGuard(P,side); }
}
