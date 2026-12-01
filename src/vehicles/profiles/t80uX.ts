import { markSmokeTube } from '../vehicleAuxiliaryGeometry.ts';
// First-party T-80U solids, authored from scalar studies of the supplied fused
// two-object model. No donor builder or external source topology is imported.
import * as THREE from 'three';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import {KIT} from './kit.ts';
import {sectionSolid} from './sectionSolid.ts';
import {rubberSkirtRun} from './rubberSkirt.ts';
import {t80uXSkirtRuns} from './t80uXApron.ts';
import {boxSections,castSections,roofSheet,beamBetween,blindTube,cappedTube,type Point3} from './measuredPrimitives.ts';
import {markEraHitFaces,markEraFurniture} from './eraHitFaces.ts';
import { libraryRoofMg } from './libraryRoofMg.ts';
import { captureAuxiliaryStock } from './auxiliaryStation.ts';
import {machinedRing} from '../machineGunGeometry.ts';
import {T80U_X_RING_RAISE_M} from '../t80uXArmor.ts';
import type {TankBuilderPort} from '../tankFactoryCore.ts';

const YAW:Point3=[0,1.55158,.0718698169];
const GUN:Point3=[0,1.7564274071,1.4199398169];
const T80U_X_DATUMS={
  dims:{hullLengthM:6.720291335,overallLengthM:9.534282731,widthM:3.60,heightM:2.172451481},
  turretPivot:YAW,trunnion:GUN,muzzleZ:6.002754533,highestFittingM:2.496602805,
  structuralRoofM:2.172451481,sourceHullBoundsZ:[-3.360145667,3.360145667],
} as const;
const {box,cylX,cylZ,torus}=KIT;
const cylY=(r:number,h:number,n=24)=>KIT.cylY(r,r,h,n);
function onTurret(P:TankBuilderPort,bucket:string,g:THREE.BufferGeometry,x:number,y:number,z:number,rx=0,ry=0,rz=0):void {
  P.addEquipment(bucket,g,x-YAW[0],y-YAW[1],z-YAW[2],rx,ry,rz);
}
function sight(P:TankBuilderPort,bucket:string,g:THREE.BufferGeometry,x:number,y:number,z:number,rx=0):void {
  P.addModuleVisual('optics',bucket,g,x-YAW[0],y-YAW[1],z-YAW[2],rx,0,0);
}

export function buildT80UXHullCore(P:TankBuilderPort):void {
  P.add('hull',boxSections([
    [-3.36,.533,1.347,1.126],[-3.13,1.038,1.547,1.119],[-2.99,1.038,1.558,.950],
    [-2.65,1.038,1.559,.623],[-2.41,1.038,1.560,.478],[-1.50,1.038,1.563,.478],
    [0,1.038,1.544,.478],[1.50,1.038,1.522,.478],[1.84,1.038,1.487,.478],
    [2.10,1.038,1.387,.478],[2.40,1.038,1.252,.548],[2.70,1.038,1.150,.728],
    [3.015,1.038,1.010,.916],
  ]));
}

function hull(P:TankBuilderPort,apron=true,skirts=true):void {
  buildT80UXHullCore(P);
  for(const side of [-1,1]) {
    fenderShell(P,side);
    if(skirts)skirt(P,side);
    fenderReinforcements(P,side);
  }
  if(!apron)return;
  // The broad low apron is a separate thin hanging sheet, not a filled hull: the T-80U's rubber mat over the lower
  // front plate, bare rubber (owner 2026-10-21: "they are technically supposed to be made of rubber"). Art fixes 230:
  // a bolted steel clamp strip holds its top edge under the hanger struts. Its measured extent is unchanged.
  P.addMudguard('t80u-x-bow-apron','hullRubber',box(2.04451,.68890,.00902),0,.566517,3.011124);
  P.addEquipment('hullDetail',box(2.03,.046,.014),0,.885,3.0215);
  const apronHangers=[-.72,-.591,-.463,-.067,.067,.463,.591,.72];
  for(const x of apronHangers)P.addEquipment('hullDetail',beamBetween([x,.925,3.025],[x,.976,3.129],.018));
  for(const x of [-.98,...apronHangers,.98])P.addEquipment('hullDetail',cylZ(.0125,.010,10),x,.885,3.0325);
}

function fenderShell(P:TankBuilderPort,side:number):void {
  const a=Math.min(side*1.030,side*1.722),b=Math.max(side*1.030,side*1.722);
  P.addMudguard('t80u-x-fender','hull',roofSheet([
    [-3.36,a,b,1.180,1.180],[-2.86,a,b,1.411,1.411],[-2.40,a,b,1.451,1.451],
    [-1.20,a,b,1.497,1.497],[.60,a,b,1.467,1.467],[2.40,a,b,1.430,1.430],
    [2.90,a,b,1.414,1.414],[3.07,a,b,1.363,1.363],[3.20,a,b,1.226,1.226],
    [3.36,a,b,.939,.939],
  ],.024));
}

function fenderReinforcements(P:TankBuilderPort,side:number):void {
  for(const z of [-1.834,-1.270,-.705,-.141,.424,.988,1.552])P.addEquipment('hullDetail',box(.028,.045,.561),side*1.709,1.484,z);
}

function skirt(P:TankBuilderPort,side:number):void {
  // Kevin, 2026-11-21 (t80-skirts-274: "fix these rubber sideskirts they look so bad"): the apron hangs as separate
  // rubber-fabric sections (profiles/rubberSkirt.ts), five stiff armoured panels forward (the T-84 seats its Kontakt-5
  // on them) and two loose rubber sheets aft, each under its own clamp strip, in place of two continuous slabs. Forward armored sections under the Kontakt-5 bank carry paint;
  // the rear rubber-fabric apron is painted in the vehicle scheme too (fleet paint standard 2026-09-11), so only the bow
  // apron and mud flaps stay black.
  for(const run of t80uXSkirtRuns(side))rubberSkirtRun(P,{...run,bucket:'hullFixedPaintedBodywork'});
}

function runningGear(P:TankBuilderPort):void {
  // owner 2026-09-22 ("standardize our wheels across NATIONS"): the road-wheel face is the Russia nation construction
  // (T-90 donor, nationWheelSets.ts), fitted by the running-gear builder into this hull's own wheel envelope.
  P.gear=KIT.buildRunningGear(P,{style:'rubber',wheelR:.35247,wheelY:.42629,
    wheelW:.347,wheelZs:[-1.96246,-1.107005,-.274385,.47443,1.317665,2.088745],
    xc:1.35185,trackW:.55684,trackTh:.030, // Russian X track standard 2026-09-12: band .030, pad .036, web .018
    sprocket:{z:-2.676505,y:.917215,r:.292985,trackR:.286},
    idler:{z:2.83887,y:.917215,r:.292985,trackR:.286},
    rollers:[{z:-1.38,y:1.073,r:.10},{z:.20,y:1.073,r:.10},{z:1.78,y:1.073,r:.10}],
    rollerR:.10,returnRollerWidthM:.18,returnRollerInsetM:.10,
    topY:1.173,botY:.082,paintedEnds:true,arms:true,coveredTop:true,linkPitchM:.143,
    sprocketDepthScale:.83,idlerDepthScale:.83,
    trackShoeDimensions:{padHeight:.036,grouserHeight:.012,webHeight:.018,hornHeight:.070,pinRadius:.011,pinCentreY:0},
  });
}

function engineDeck(P:TankBuilderPort,turbineDeck=true):void {
  // the GTD-1000 gas turbine's deck plate, rear grille and stern outlet (274: the T-84's 6TD-2 draws its own, profiles/t84.ts)
  if(turbineDeck){
    P.addEquipment('hullDetail',box(1.33,.028,.846),0,1.572,-1.647);
    P.addEquipment('hullDetail',box(1.891,.052,.56),-.0015,1.586,-2.801);
    for(let i=0;i<13;i++)P.addEquipment('hullDark',box(1.759,.006,.014),0,1.615,-3.045+i*.041);
  }
  for(const side of [-1,1]) {
    P.addEquipment('hullDetail',box(.494,.052,1.388),side*1.35,1.516,-2.043);
    // 2026-10-19 (owner float sweep): the tread strips kept one flat seat over the bowed fender and stood 20-82 mm over
    // it at the ends and the middle; each drops onto the fender.
    for(const z of [-2.884,-2.10,-1.04,.32,1.73])P.snapGroup('t80u-fender-strip',()=>P.addEquipment('hullDetail',box(.568,.029,.079),side*1.364,1.507,z),{reachM:.10,mode:'down'});
    for(const z of [-2.855,-2.61]) {
      P.addEquipment('hullDetail',box(.118,.016,.021),side*.346,1.646,z);
      for(const dx of [-.053,.053])P.addEquipment('hullDetail',box(.014,.05,.021),side*.346+dx,1.629,z);
    }
    P.addEquipment('hullDetail',box(.08,.096,.41),side*1.688,1.235,-.482);
    // This supplied T-80U carries empty drum cradles. Do not invent fuel drums.
    for(const x of [side*1.179,side*1.542]) {
      P.addEquipment('hullDetail',beamBetween([x,1.238,-2.98],[x,1.368,-3.516],.015));
      P.addEquipment('hullDetail',beamBetween([x,1.368,-3.516],[x,1.454,-3.418],.013));
    }
    P.addEquipment('hullDetail',beamBetween([side*1.18,1.30,-3.225],[side*1.542,1.30,-3.225],.017));
  }
  if(turbineDeck)P.addEquipment('hullDark',box(1.094,.181,.286),0,1.329,-3.17);
}

function glacisEra(P:TankBuilderPort,era=true):void {
  for(const side of [-1,1]) {
    const a=side<0?-1.025:.077,b=side<0?-.077:1.025;
    if(era){
    const g=roofSheet([[1.85,a,b,1.504,1.504],[2.10,a,b,1.424,1.424],
      [2.40,a,b,1.289,1.289],[2.70,a,b,1.187,1.187],[3.005,a,b,1.053,1.053]],.041);
    P.destructibleCluster(`glacis_era_${side<0?'L':'R'}`,()=>{
      P.addExternalArmor('hull',markEraHitFaces(g,[0,1,0]));
      P.addExternalArmor('hull',markEraFurniture(box(.325,.011,.268)),side*.647,1.277,2.480,.40);
      for(const x of [side*.546,side*.670])P.addExternalArmor('hull',markEraFurniture(box(.029,.018,.143)),x,1.351,2.291,.38);
    });
    }
    P.addEquipment('hullDetail',markVehicleNightLens(cylZ(.0735,.074,24),'headlight'),side*.8475,1.28473,2.62253);
    for(const dx of [-.066,.066])P.addEquipment('hullDetail',beamBetween([side*.8475+dx,1.199,2.60],[side*.8475+dx,1.346,2.67],.0108));
    // 2026-10-19 (owner float sweep): the guard's cross bar ran 90 mm behind its uprights' tops; it now joins them.
    P.addEquipment('hullDetail',beamBetween([side*.8475-.067,1.346,2.67],[side*.8475+.067,1.346,2.67],.010));
  }
  // 2026-10-19 (owner float sweep): the splash strip stood 16 mm over the ERA sheet (y 1.216); seated 2 mm in.
  P.addEquipment('hullDetail',box(.79994,.022,.089),0,1.199,2.7015,.42);
}

/** The cast turret's stations (world z, left and right half-widths, top, base, shoulder; measuredPrimitives castSections),
 * shared with the Object 292's cast cheek noses (profiles/object292X.ts), which loft from this shell's own section. */
export const T80U_X_CAST_ROWS=[
  [-1.35564,.016,.016,1.744,1.55158,1.65],[-1.20,.631,.634,1.871,1.55158,1.74],
  [-.90,.942,.975,2.052,1.55158,1.75],[-.60,1.149,1.161,2.121,1.55158,1.75],
  [-.30,1.311,1.301,2.155,1.55158,1.75],[0,1.380,1.371,2.169,1.55158,1.75],
  [.15,1.401,1.366,2.172451,1.55158,1.75],[.45,1.367,1.314,2.147,1.55158,1.75],
  [.75,1.294,1.205,2.093,1.55158,1.75],[1.05,1.136,1.016,2.027,1.55158,1.75],
  [1.18,.990,.916,1.999,1.55158,1.75],
] as const;
function casting(P:TankBuilderPort,cheekNoses=true):void {
  P.add('turret',castSections(T80U_X_CAST_ROWS,YAW));
  // the cheek noses ahead of the shell's end, under the T-80U X's ERA (object292-cheeks-275: the Object 292 builds its own
  // cast noses from the shell's section instead, cheekNoses false)
  if(cheekNoses)for(const side of [-1,1])P.add('turret',sectionSolid([[1.17,1.001,2.001],[1.35,.695,1.911],[1.47,.227,1.825]].map(([z,w,y])=>{
    const a=side<0?-w:.222,b=side<0?-.222:w;
    return{z:z-YAW[2],ring:[[a,1.55158-YAW[1]],[b,1.55158-YAW[1]],[b,y-YAW[1]],[a,y-YAW[1]]]};
  })));
  P.add('turret',cylY(.994,.044,40),0,-.006,0);
}

function cheek(P:TankBuilderPort,side:number,x:number,z:number,w:number,depth:number,yaw:number,high:number):void {
  const g=sectionSolid([
    {z:-depth/2,ring:[[-w/2,1.566],[w/2,1.566],[w/2,high],[-w/2,high]]},
    {z:depth/2,ring:[[-w/2,1.566],[w/2,1.566],[w/2,1.605],[-w/2,1.605]]},
  ]);
  onTurret(P,'turretDetail',box(w*.88,.040,depth*.80),x,1.551,z,0,yaw);
  P.destructibleCluster(`turret_era_${side<0?'L':'R'}`,()=>{
    P.addExternalArmor('turret',markEraHitFaces(g,[0,1,0]),x,-YAW[1],z-YAW[2],0,yaw);
  });
}

/** The nine cheek Kontakt-5 blocks' seats (hull frame: side, x, z, width, depth, yaw, top), five on the left, four on the
 * right; national-realism-280's Relikt and Nizh kits fit their own boxes in these seats. */
export const T80U_X_CHEEK_SEATS=[
  [-1,-1.47,.032,.36,.255,-1.52,1.803],[-1,-1.438,.484,.48,.272,-1.23,1.831],[-1,-1.284,.915,.44,.266,-.91,1.834],
  [-1,-1.046,1.231,.43,.27,-.59,1.830],[-1,-.696,1.442,.44,.273,-.28,1.826],
  [1,1.443,.091,.459,.230,1.51,1.857],[1,1.345,.623,.551,.278,1.12,1.861],[1,1.134,1.047,.364,.274,.77,1.857],
  [1,.897,1.286,.336,.261,.46,1.841],
] as const;
function turretEra(P:TankBuilderPort):void {
  for(const [side,x,z,w,depth,yaw,high] of T80U_X_CHEEK_SEATS)cheek(P,side,x,z,w,depth,yaw,high);
}

function roofEquipment(P:TankBuilderPort):void {
  P.addCupola('turret',cylY(.3455,.076,28),-.6265,2.193-YAW[1],-.225-YAW[2]);
  onTurret(P,'turretDetail',cylY(.328,.028,28),-.6265,2.235,-.225);
  P.addCupola('turret',cylY(.3555,.065,28),.4495,2.1815-YAW[1],-.4315-YAW[2]);
  onTurret(P,'turretDetail',cylY(.333,.025,28),.4495,2.219,-.4315);
  onTurret(P,'turretDetail',cylX(.1965,1.957,28),.0075,1.9205,-1.4725);
  for(const side of [-1,1]) {
    onTurret(P,'turretDetail',box(.025,.433,.422),side*.982,1.918,-1.466);
    onTurret(P,'turretDark',torus(.199,.011,28,6).rotateZ(Math.PI/2),side*.708,1.9205,-1.4725);
    onTurret(P,'turretDetail',beamBetween([side*.61,1.602,-1.02],[side*.80,1.724,-1.45],.015),0,0,0);
  }
  sight(P,'turretDetail',box(.190,.134,.217),.733,2.139,.2645);
  sight(P,'turretDark',box(.146,.062,.014),.733,2.148,.379);
  sight(P,'turretDetail',box(.325,.122,.410),-.7565,2.106,.534,.05);
  sight(P,'turretDark',box(.248,.074,.018),-.7565,2.111,.740);
  onTurret(P,'turretDetail',cylZ(.1935,.150,28),.5355,1.756,1.439);
  onTurret(P,'turretDetail',box(.095,.065,.095),.5355,1.586,1.394);
  // 2026-10-19 (owner float sweep): the small sensor block stood 78 mm ahead of the sight drum; it is seated on it.
  P.snapGroup('t80u-sight-block',()=>onTurret(P,'turretDetail',box(.058,.042,.064),.772,1.740,1.623),{reachM:.09});
  commanderSightHead(P);
}

/** 267 (Main's fused-box gate: "t80u's cupola-front sight block (to 2.40, 2.465 with the declared raise; the build's body
 * stops at 2.314)"): the commander's sight head standing in the cupola's front. Source (t80u_x_source.glb mesh_324, island
 * 1543, source frame): x -0.7111..-0.5333, a neck z 0.0556..0.0823 from the roof (2.1554) to 2.3109 under a head z
 * 0.0556..0.1266 to 2.3999. Here, in the same frame (the casting and its kit ride T80U_X_RING_RAISE_M higher): the neck
 * rising from the cupola race's top (foot 8 mm into it, inside its .328 radius) 15.5 cm wide, its back raked, under the
 * head at the source's width, depth and top with its upper edges chamfered, the dark window on its face 2 mm proud and an
 * armoured brow over it. The traced NSVT post the 264 pass replaced stood at x -0.955 (machineGun); this was never part
 * of it. Body (turret buckets), not a roof fitting. */
export function commanderSightHead(P:TankBuilderPort):void {
  const x0=-.7111,x1=-.5333,xm=(x0+x1)/2;
  const neck=[[.004,2.241],[.0823,2.241],[.0823,2.318],[.034,2.318]] as const;
  const head=[[.030,2.3109],[.1266,2.3109],[.1266,2.381],[.108,2.3999],[.048,2.3999],[.030,2.386]] as const;
  const along=(ring:readonly(readonly[number,number])[],a:number,b:number)=>sectionSolid([{z:a,ring},{z:b,ring}]).applyMatrix4(
    new THREE.Matrix4().makeBasis(new THREE.Vector3(0,0,1),new THREE.Vector3(0,1,0),new THREE.Vector3(-1,0,0)));
  onTurret(P,'turretDetail',along(neck,-(xm+.0775),-(xm-.0775)),0,0,0);
  onTurret(P,'turretDetail',along(head,-x1,-x0),0,0,0);
  onTurret(P,'turretDark',box(.150,.040,.006),xm,2.344,.1276);
  onTurret(P,'turretDetail',box(.178,.008,.026),xm,2.3735,.137);
}

function smoke(P:TankBuilderPort):void {
  for(const side of [-1,1])for(const [x,y,z]of [[1.262,1.935,.306],[1.204,1.953,.492],[1.129,1.980,.679],[1.048,1.980,.865]]) {
    onTurret(P,'turretDark',markSmokeTube(blindTube(.044,.033,.266,.168,20),[0,0,1],true),side*x,y,z,-.66,side*.11);
    onTurret(P,'turretDetail',beamBetween([side*x,y-.084,z-.09],[side*(x-.092),y-.145,z-.112],.016),0,0,0);
  }
}

export function machineGun(P:TankBuilderPort,cls:'nsvt'|'m2'='nsvt',stationName='t80uCommanderNsvtStation'):THREE.Group {
  // Owner 2026-10-28 ("... show actual machine guns that need to be actual machine guns of current dimensions"): the
  // commander's NSVT is the fleet's true-scale NSVT in a working station (libraryRoofMg.ts), its own pintle standing
  // where the traced post stood ahead of the cupola, in place of the post, boxes and rods.
  // 267 (coordinator: raise the mount the minimum that clears the commander's sight head by 25 mm at every yaw): the
  // pintle stood at 2.16 in this frame, 60 mm over the roof under it (2.095; the 264 seat read the post's top, not the
  // roof), with the gun's bore at 2.4572 against the source NSVT's 2.4315 (t80u_x_source.glb mesh_324 island 1110,
  // x -0.955). On the sight head (top 2.3999) its shield's lower edge at the heavy MG's full 10.3 degrees of depression
  // came within 25 mm over yaws 64-176; raised 0.116 it kept 24.0 mm, 0.118 26.0, so the pintle stands NSVT_RISE = 0.12
  // higher (27.9 mm at yaw 138, bore 2.5772: 14.6 cm over the source's) on a turned riser that also closes the old gap.
  // (274: the T-80U Kursk's field M2 stands on the same pintle and riser, profiles/t80uKursk.ts)
  const {station}=libraryRoofMg(P,{station:stationName,cls,seat:[NSVT_PINTLE[0]-YAW[0],NSVT_PINTLE[1]+NSVT_RISE-YAW[1],NSVT_PINTLE[2]-YAW[2]]});
  nsvtRiser(P,station);
  return station;
}
const NSVT_PINTLE=[-.955,2.16,.251] as const,NSVT_RISE=.12;
/** 267: the NSVT's riser on the sloping roof (2.079-2.106 within 7 cm of the pintle, falling outward to the left): a cast
 * boss r .075 from 8 mm under the roof's lowest point there to 2.118, a fillet into a turned shaft and a chamfered collar
 * whose top is the pintle's seat (the gun's own flange stands 5 mm into it), with three gusset webs from the shaft to the
 * boss and four bolt heads on it. It is the gun's mount, not the turret's body (Main's gate ruling, 267: the gate's body
 * heights leave roof weapons and their mounts out, tools/body-height-parts.mjs): the factory merges its stock
 * (captureAuxiliaryStock) into NSVT_RISER, a static group under the station tagged as a weapon-station mount (no weapon of
 * its own, so the controls inventory's drawn-weapon census passes it by), beside the gun's yawing fitting; it stays put
 * while the gun turns on it. */
const NSVT_RISER='t80uCommanderNsvtRiser';
function nsvtRiser(P:TankBuilderPort,station:THREE.Group):void {
  const mount=new THREE.Group();mount.name=NSVT_RISER;
  Object.assign(mount.userData,{fitting:'weaponStationMount',hasWeapon:false,supportAssembly:station.name});
  station.add(mount);
  const finish=captureAuxiliaryStock(P,NSVT_RISER,'yaw');
  const [x,,z]=NSVT_PINTLE,foot=2.0706,boss=2.118,top=NSVT_PINTLE[1]+NSVT_RISE;
  const profile=[[0,foot],[.075,foot],[.075,boss-.006],[.069,boss],[.050,boss],[.044,boss+.012],[.040,top-.021],
    [.052,top-.017],[.052,top-.004],[.048,top],[0,top]] as const;
  onTurret(P,'turretDetail',new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)),24),x,0,z);
  for(let k=0;k<3;k++){
    const a=Math.PI/3+k*2*Math.PI/3,web:[number,number][]=[[.038,boss-.002],[.070,boss-.002],[.070,boss+.004],[.038,boss+.060]];
    onTurret(P,'turretDetail',sectionSolid([{z:-.004,ring:web},{z:.004,ring:web}]).applyMatrix4(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(Math.sin(a),0,Math.cos(a)),new THREE.Vector3(0,1,0),new THREE.Vector3(-Math.cos(a),0,Math.sin(a)))),x,0,z);
  }
  for(let k=0;k<4;k++){const a=k*Math.PI/2;onTurret(P,'turretDark',cylY(.008,.007,6),x+.062*Math.sin(a),boss+.0015,z+.062*Math.cos(a));}
  finish();
}

/** The T-80U X's 125 mm gun, its jacket and mantlet (the T-80 marks carry it too, profiles/t80Marks.ts). */
export function buildT80UXGun(P:TankBuilderPort):void { mainGun(P); }
function mainGun(P:TankBuilderPort):void {
  const muzzle=T80U_X_DATUMS.muzzleZ,floor=5.83777;
  KIT.buildGun(P,{len:floor-GUN[2],r:.100,baseR:.124,sleeve:false,collar:false});
  // Correct the source's nonphysical elliptical stock with a circular section
  // of equal area; no longitudinal source scaling or silhouette fitting.
  const jacket=(a:number,b:number,rx:number,ry:number)=>P.add('gun',cylZ(Math.sqrt(rx*ry),b-a,32),0,0,(a+b)/2-GUN[2]);
  jacket(1.47523,2.1578,.140465,.123664);jacket(2.1578,3.631,.116514,.102591);
  jacket(3.64995,4.48854,.138267,.121668);
  // Owner 2026-09-22 (holes are added, not carved, to save triangles): the tube is closed at the source
  // tip; its measured bore (radius .0625, floor recorded in sovietSecondWaveGeometry.selftest.mjs) sat
  // entirely behind the factory's dark mouth disc.
  P.add('gun',cappedTube(Math.sqrt(.116514*.102591),muzzle-4.5077,32),0,0,(muzzle+4.5077)/2-GUN[2]);
  P.add('gun',box(.03263,.03482,.83858),0,1.890702-GUN[1],4.069245-GUN[2]);
  P.add('gunMount',cylX(.203,.446,28),0,0,-.004);
  P.add('gunMount',boxSections([[1.18-GUN[2],.21,.238,-.17],[1.37-GUN[2],.224,.223,-.185],[1.58-GUN[2],.142,.126,-.127]]));
  P.muzzleZ=muzzle-GUN[2];
}

/** The hull, running gear and engine deck without the glacis Kontakt-5 (release 269: the Object 292's T-80BV-pattern
 * glacis carries its own Kontakt-1 studs, profiles/object292X.ts). */
export function buildT80UXHullBase(P:TankBuilderPort,{apron=true,skirts=true,turbineDeck=true}:
  {apron?:boolean;skirts?:boolean;turbineDeck?:boolean}={}):void {
  P.hullG.position.set(0,0,0);hull(P,apron,skirts);runningGear(P);engineDeck(P,turbineDeck);
}
/** The glacis Kontakt-5 sheet, its lamps and splash strip alone (274: the T-84 over its own deck, profiles/t84.ts); era false
 * draws the lamps and the splash strip without the sheet (national-realism-280: the Zoria lays its own glacis Nizh). */
export function buildT80UXGlacisEra(P:TankBuilderPort,{era=true}:{era?:boolean}={}):void { glacisEra(P,era); }

export function buildT80UXHull(P:TankBuilderPort):void {
  buildT80UXHullBase(P);glacisEra(P);
}

/** The cast turret alone, authored against the yaw datum (release 269: under the Object 292's welded box); cheekNoses false
 * leaves off the flat-backed noses ahead of the shell (object292-cheeks-275). */
export function buildT80UXCasting(P:TankBuilderPort,{cheekNoses=true}:{cheekNoses?:boolean}={}):void { casting(P,cheekNoses); }
/** The source's yaw datum and trunnion (hull frame, before the ring raise). */
export const T80U_X_YAW=YAW,T80U_X_TRUNNION=GUN;

export function buildT80UX(P:TankBuilderPort,{commanderMg=true}:{commanderMg?:boolean}={}):void {
  // release 231 (t80uXArmor.ts T80U_X_RING_RAISE_M): the casting rides above the source's yaw datum on a stationary machined
  // race bedded into the sloping roof (its foot 0.7-3.4 cm under the roof, inside the hull's 1.038 m half-width), its top
  // 2 mm under the casting's ring collar (cylY .994 at -.028 to .016 in the turret frame). Turret parts stay authored
  // against YAW, so the whole casting, its gun and its kit rise together.
  P.hullG.position.set(0,0,0);P.turretG.position.set(...T80U_X_RING_PIVOT);
  buildT80UXRingRace(P);
  P.topY=T80U_X_DATUMS.highestFittingM-YAW[1];
  buildT80UXHull(P);buildT80UXTurret(P,{commanderMg});
}
/** The turret ring's centre on the T-80U X hull: the source's yaw datum raised T80U_X_RING_RAISE_M (release 231). */
export const T80U_X_RING_PIVOT:Point3=[YAW[0],YAW[1]+T80U_X_RING_RAISE_M,YAW[2]];
/** The stationary machined race under the raised casting (hull frame). */
export function buildT80UXRingRace(P:TankBuilderPort):void {
  P.addEquipment('hullDetail',machinedRing(.90,1.01,YAW[1]+T80U_X_RING_RAISE_M-.030-1.522,.004,P.q?32:20),YAW[0],1.522,YAW[2]);
}
/** Options for reusing the T-80U turret on another build (national-realism-280: the Bars-M's and the Zoria's). kontakt5
 * false leaves off the cheek Kontakt-5 blocks (a kit that fits its own cheek ERA in their seats); smoke false the eight
 * cheek tubes; commanderMg false the NSVT (a fitted remote station replaces it). */
export interface T80UXTurretOptions { commanderMg?:boolean; kontakt5?:boolean; smoke?:boolean }
/** The complete T-80U turret in its own turret frame (the source's yaw datum is the origin): the casting, the cheek
 * Kontakt-5, the roof equipment, the smoke banks, the commander's NSVT and the main gun. The caller places P.turretG on
 * its hull's ring (T80U_X_RING_PIVOT on the T-80U X hull). */
export function buildT80UXTurret(P:TankBuilderPort,{commanderMg=true,kontakt5=true,smoke:smokeBanks=true}:T80UXTurretOptions={}):void {
  P.gunG.position.set(GUN[0]-YAW[0],GUN[1]-YAW[1],GUN[2]-YAW[2]);
  P.muzzleZ=T80U_X_DATUMS.muzzleZ-GUN[2];
  casting(P);if(kontakt5)turretEra(P);roofEquipment(P);if(smokeBanks)smoke(P);if(commanderMg)machineGun(P);mainGun(P);
}
export const T80U_X_PROFILES={t80u:{build:buildT80UX}} as const;

/** Native mechanical foundation for owner-authorized complete hull rebuilds. */
export function buildT80UXRunningGear(P:TankBuilderPort):void { runningGear(P); }

/** Native thin track guards and their stiffeners for an independently rebuilt
 * hull. Excludes the main tub, broad side aprons, central bow apron and ERA. */
export function buildT80UXFenders(P:TankBuilderPort):void {
  for(const side of [-1,1]) { fenderShell(P,side); fenderReinforcements(P,side); }
}
