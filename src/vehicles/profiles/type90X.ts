import { markSmokeTube } from '../vehicleAuxiliaryGeometry.ts';
import { antennaPart } from './antennaPart.ts';
// Original parametric Type90 X; local source supplies scalar landmarks only.
// Visual X follows the supplied uniformly registered source. Published
// 9.80×3.40×2.30m dimensions remain separately documented, never oracle warps.
import * as THREE from 'three';
import {markFixedPaintedPanel} from './fixedPaintedPanel.ts';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import {KIT} from './kit.ts';
import {sectionSolid,type SolidSection} from './sectionSolid.ts';
import {sourceMachineGun} from './sourceMachineGun.ts';
import {libraryStationGun,libraryStationGunBounds} from './libraryRoofMg.ts';
import {ammunitionBox} from './remoteCannonStation.ts';
import {bolts,ringPoints,sideBracket} from './remoteGunStation.ts';
import {bevelled,cutPlate,turnedX,turnedY,type XYZ} from './stationHardware.ts';
import {bucketSink,stationSink} from './stationSlots.ts';
import {sweptTube} from '../accessoryPrimitives.ts';
import {roundedTrackContact} from './roundedTrackContact.ts';
import {type90RoadWheelCore} from '../nationWheelConstructions.ts';
import type {TankBuilderPort} from '../tankFactoryCore.ts';

const {box,cylX,cylZ}=KIT;
const cylinder=(r:number,h:number,n=32)=>KIT.cylY(r,r,h,n);
const PIVOT=[0,1.681682,.156993] as const;
const GUN=[0,1.997083,1.650032] as const;
export const TYPE90_X_DATUMS=Object.freeze({
  dims:{hullLengthM:7.798844,overallLengthM:9.80,widthM:3.61781384,heightM:2.459472},
  roofHeightM:2.459472,highestFittingM:4.657996,
  turretPivot:PIVOT,trunnion:GUN,muzzleZ:5.754624,
  wheelStations:[-2.228306,-1.303397,-.252275,.546421,1.492415,2.438410] as const,
  wheelRadiusM:.357347,wheelY:.44142,
});

function turret(P:TankBuilderPort,slot:string,g:THREE.BufferGeometry,
  x:number,y:number,z:number,rx=0,ry=0,rz=0):void {
  P.addEquipment(slot,g,x-PIVOT[0],y-PIVOT[1],z-PIVOT[2],rx,ry,rz);
}

function gun(P:TankBuilderPort,slot:string,g:THREE.BufferGeometry,
  x:number,y:number,z:number):void {
  P.add(slot,g,x-GUN[0],y-GUN[1],z-GUN[2]);
}

function hullRow(z:number,roof:number,floor:number):SolidSection {
  const bevel=Math.min(.055,(roof-floor)*.3);
  return{z,ring:[[-.922,floor],[.922,floor],[.94,roof-bevel],
    [.915,roof],[-.915,roof],[-.94,roof-bevel]]};
}

function hull(P:TankBuilderPort):void {
  P.add('hull',sectionSolid([
    hullRow(-3.899422,1.849889,1.545),hullRow(-3.6356,1.846384,.91),
    hullRow(-3.0938,1.839188,.582),hullRow(-2.551999,1.831992,.447),
    hullRow(-2.250,1.734454,.447),hullRow(-1.797,1.702761,.447),
    hullRow(-.40,1.702761,.447),hullRow(-.30,1.639667,.447),
    hullRow(1.355,1.639666,.447),hullRow(2.324,1.467672,.447),
    hullRow(3.408,1.275149,.647),hullRow(3.570,1.0827,.902),
  ]));
  P.add('hull',cylinder(1.159,.062,64),0,1.659,.156993);
  for(const side of [-1,1]) {shoulder(P,side);skirts(P,side);endSheets(P,side);}
  frontEquipment(P);rearEquipment(P);
}

function shoulder(P:TankBuilderPort,side:number):void {
  const rows=[[-3.899422,1.849889,1.849889,1.58],[-3.6356,1.846384,1.831422,1.39],
    [-3.094,1.839191,1.793512,1.287],[-2.55,1.831965,1.755435,1.287],
    [-2.250,1.734454,1.734454,1.287],[-1.797,1.702761,1.702761,1.287],
    [-.40,1.702761,1.702761,1.287],[-.30,1.639667,1.639667,1.287],
    [1.355,1.639666,1.639666,1.287],[2.324,1.467672,1.467672,1.287],
    [2.834,1.377,1.377,1.287],[3.57,1.377,1.377,1.287],
    [3.899422,1.251,1.251,1.15]];
  P.add('hull',sectionSolid(rows.map(([z,top,sideTop,bottom])=>{
    const ring:[number,number][]=[[.932,bottom],[1.681714,bottom],
      [1.681714,sideTop],[1.40,sideTop],[1.398,top],[.932,top]];
    return{z,ring:side<0?ring.map(([x,y])=>[-x,y] as [number,number]).reverse():ring};
  })));
  // Source high shoulder ends at X1.6817. The separate lowered wing reaches
  // X1.7868; widening the high block would erase this full-length step.
  P.add('hull',sectionSolid([[-3.49,1.377,1.287],[3.563,1.377,1.287],
    [3.899422,1.251,1.15]].map(([z,top,bottom])=>{
    const ring:[number,number][]=[[1.674,bottom],[1.786824,bottom],[1.786824,top],[1.674,top]];
    return{z,ring:side<0?ring.map(([x,y])=>[-x,y] as [number,number]).reverse():ring};
  })));
}

function skirts(P:TankBuilderPort,side:number):void {
  // Type 90 side skirts are painted steel panels, not rubber curtains. The
  // former full-height rubber buckets rendered the whole side as one black
  // uncamouflaged slab that hid the running gear.
  P.addEquipment('hullPaintedDetail',markFixedPaintedPanel(sectionSolid([[-3.50,1.103646],[-3.0,1.103646],[-2.54,.694]].map(([z,bottom])=>{
    const ring:[number,number][]=[[1.694,bottom],[1.786824,bottom],[1.786824,1.377],[1.694,1.377]];
    return{z,ring:side<0?ring.map(([x,y])=>[-x,y] as [number,number]).reverse():ring};
  })),'type90-x-skirt-rear-course','hullDetail'));
  for(const [a,b,bottom]of[[-2.54,-1.60,.694],[-1.60,-.56,.694],[-.56,.49,.694],
    [.49,1.55,.694],[1.55,2.57,.694],[2.57,3.40,.8456]]) {
    P.addEquipment('hullFixedPaintedBodywork',markFixedPaintedPanel(box(.024,1.377-bottom,b-a-.014),'type90-x-side-skirt','hullRubber'),side*1.774824,(1.377+bottom)/2,(a+b)/2);
    P.addEquipment('hullDetail',box(.032,.030,.10),side*1.770,1.381,(a+b)/2);
  }
}

function endSheets(P:TankBuilderPort,side:number):void {
  for(const [tag,points,width,x]of[
    ['forward',[[3.889,1.167],[4.0397,.8432],[4.026,.837],[3.8753,1.1606]],.853471,.955435],
  ] as const) {
    const shape=new THREE.Shape(points.map(([z,y])=>new THREE.Vector2(-side*z,y)));
    const g=new THREE.ExtrudeGeometry(shape,{depth:width,steps:1,bevelEnabled:false});g.rotateY(side*Math.PI/2);
    P.addMudguard(`type90-x-${tag}-fold`,'hullRubber',g,side*x,0,0);
  }
  P.addMudguard('type90-x-rear-flat-sheet','hullRubber',box(.735774,.388895,.010468),
    side*1.376871,.9092,-3.494915);
  // 2026-10-22 (owner float calls): the fold's flat 1.3475 top stood 4.6-66 mm under the shoulder's rising underside;
  // its top now follows that underside station by station (1.3522 at -3.437 up to 1.4135 at -3.668).
  const rearFold=sectionSolid([[-3.668232,1.156132,1.4135],[-3.50,1.156132,1.3642],[-3.437043,1.336,1.3522]]
    .map(([z,bottom,top])=>{
    const ring:[number,number][]=[[1.003795,bottom],[1.61867,bottom],[1.61867,top],
      [1.15616,top],[1.003795,1.198285]];
    if(bottom>1.198285)ring[4][1]=bottom+.004;
    return{z,ring:side<0?ring.map(([x,y])=>[-x,y] as [number,number]).reverse():ring};
  }));
  P.addEquipment('hullDetail',rearFold);
  // (round 4, the photo critic: the source's two triangular side returns boxed the front flap into "thick blocks";
  // type90_front.jpg shows thin plain rubber flaps hanging from the guard ends, so the fold hangs alone)
}

function frontEquipment(P:TankBuilderPort):void {
  // Three separate cast periscope hoods; source puts the driver to +X.
  for(const [x,width,roof,z]of[[.14447,.24489,1.618727,2.04362],
    [.438826,.278455,1.639666,2.028519],[.708669,.245111,1.618727,2.03914]]) {
    const g=sectionSolid([[z-.105,roof-.10],[z-.035,roof],[z+.105,roof]].map(([station,top])=>({z:station,
      ring:[[-width/2,1.492539],[width/2,1.492539],[width/2,top],[-width/2,top]] as [number,number][],
    })));
    P.addEquipment('hullDetail',g,x,0,0);
    P.addEquipment('hullGlass',box(width*.74,.038,.004),x,roof-.033,z+.107);
  }
  for(const side of [-1,1]) {
    // the round headlight in its guard ring on the upper nose plate, inboard of the track (round 3, the photo critic and
    // type90_front.jpg: "at the inner edge of the track, nearer the tow hooks"); the plate rises from (y 1.0827, z 3.570)
    // to (1.2751, 3.408), its face looking forward and up
    const n=new THREE.Vector3(0,.162,.1924).normalize(),seat=new THREE.Vector3(side*.80,1.179,3.4888);
    const along=(g:THREE.BufferGeometry,o:number):void=>{
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),n));
      const at=seat.clone().addScaledVector(n,o);P.addEquipment(g===lens?'hullGlass':'hullDetail',g,at.x,at.y,at.z);
    };
    const lens=markVehicleNightLens(cylZ(.062,.004,24),'headlight');
    // a deep housing standing proud of the plate (round 4: "round lamps in prominent housings")
    along(cylZ(.088,.13,24),.045);along(lens,.111);
    const ring=new THREE.TorusGeometry(.09,.014,8,24);along(ring,.104);
    // the corner guard on the fender keeps its small marker lamp
    P.addEquipment('hullDetail',cylZ(.034,.05,16),side*1.317,1.442,3.510617-.025);
    P.addEquipment('hullGlass',markVehicleNightLens(cylZ(.028,.004,16),'marker',{tint:'warm'}),side*1.317,1.442,3.510617);
    P.addEquipment('hullDetail',box(.0252,.042017,.020936),side*1.317,1.360,3.468446);
    for(const z of [3.400256,3.526319]) {
      for(const x of [1.210,1.424])P.addEquipment('hullDetail',box(.016,.13917,.031403),side*x,1.446544,z);
      P.addEquipment('hullDetail',box(.230095,.016,.031403),side*1.317029,1.508129,z);
    }
    for(const [x,y,z]of[[.819851,.93502,3.689617],[.630664,1.15166,3.571928]]) {
      const eye=new THREE.TorusGeometry(.052,.017,8,24);eye.rotateY(Math.PI/2);
      P.addEquipment('hullDetail',eye,side*x,y,z);
      // 2026-10-22 (owner float calls): the lower eye's lug stood 42 mm proud of the 3.570 nose face; it now runs back
      // onto the face and stops at the face's .902 lower edge.
      if(z>3.6)P.addEquipment('hullDetail',box(.041955,.055,z-.018-3.570),side*x,.9295,(z-.018+3.570)/2);
      else P.addEquipment('hullDetail',box(.041955,.10,.06),side*x,y-.028,z-.048);
    }
  }
}

function rearEquipment(P:TankBuilderPort):void {
  const stern=sectionSolid([[-3.962528,1.10365,1.828951,1.129884],
    [-3.889,1.07642,1.828951,1.129884],[-3.80,1.043457,1.477149,.914473],
    [-3.6787,.998536,1.015,.914473]].map(([z,low,top,outer])=>({z,
    ring:[[-.914473,low],[.914473,low],[outer,Math.min(top-.006,1.50)],
      [outer,Math.min(top-.003,1.75)],[Math.min(.94594,outer),top],
      [-Math.min(.94594,outer),top],[-outer,Math.min(top-.003,1.75)],
      [-outer,Math.min(top-.006,1.50)]] as [number,number][],
  })));
  P.addEquipment('hullDetail',stern);
  for(const side of [-1,1]) {
    P.addEquipment('hullDetail',sectionSolid([[-3.962528,1.439916,1.755248],
      [-3.87,1.439916,1.754],[-3.789061,1.439916,1.442]].map(([z,low,top])=>({z,
      ring:[[1.292849,low],[1.602881,low],[1.602881,top],[1.292849,top]] as [number,number][],
    }))),side<0?-2.89573:0,0,0);
    const eye=new THREE.TorusGeometry(.105,.021033,8,28);eye.rotateY(Math.PI/2);
    P.addEquipment('hullDetail',eye,side*1.639703,1.7039,-3.9185);
    P.addEquipment('hullDetail',box(.042066,.075,.11),side*1.639703,1.8111,-3.8801);
  }
}

function armorRow(z:number,left:number,right:number,low:number,top:number):SolidSection {
  const rightRoof=Math.min(top,2.459472-.874946*(right-1.05105));
  const leftRoof=Math.min(top,2.459472-.874946*(left-1.14567));
  return{z:z-PIVOT[2],ring:[[-left+.030,low-PIVOT[1]],[right-.030,low-PIVOT[1]],
    [right,low+.036-PIVOT[1]],[right,rightRoof-PIVOT[1]],
    [Math.min(right-.003,1.05105),top-PIVOT[1]],
    [-Math.min(left-.003,1.14567),top-PIVOT[1]],
    [-left,leftRoof-PIVOT[1]],[-left,low+.036-PIVOT[1]]]};
}

// Round 5 (the photo critic: "the roof slopes down about 0.17 m over the front fifth of the turret"; round 6's A/B critic:
// "the real chamfer looks shorter and shallower, about 10 % drop over about 18 % of the length"; type90_turret_left_m2.jpg,
// type90_with_type92_roller_side.jpg): the roof holds level to z 1.24 and falls 80 mm to the cheek blocks' fronts, which
// rise to it either side of the recessed mantlet (the source's roof fell 0.25 m over the front 1.4 m).
function turretArmor(P:TankBuilderPort):void {
  P.add('turret',sectionSolid([
    armorRow(-2.007733,1.229805,1.114095,1.82880,2.459472),
    armorRow(-1.47,1.262868,1.152498,1.734308,2.459472),
    armorRow(-.927,1.296256,1.191278,1.734308,2.459472),
    armorRow(.157,1.313827,1.219205,1.681682,2.459472),
    armorRow(.557,1.313827,1.219205,1.681682,2.459472),
    armorRow(.699,1.313827,1.219205,1.681682,2.459472),
    armorRow(1.241,1.292065,1.193370,1.681682,2.455),
    armorRow(1.649,1.198815,1.082671,1.681682,2.42),
  ]));
  for(const side of [-1,1]) {
    const a=side<0?1.198815:1.082671,b=side<0?.767568:.692089;
    const rows=[[1.646,a,1.681682,2.42],[2.053,b,1.71295,2.39],
      [2.100,side<0?.663935:.602328,1.72152,2.385],[2.112711,.515,1.733,2.383]];
    P.add('turret',sectionSolid(rows.map(([z,out,low,top])=>{
      const ring:[number,number][]=[[.4729,low],[out,low],[out,top-.022],[.4729,top]];
      return{z,ring:side<0?ring.map(([x,y])=>[-x,y] as [number,number]).reverse():ring};
    })),0,-PIVOT[1],-PIVOT[2]);
  }
  turret(P,'turret',cylinder(1.155,.070,64),0,1.680,.156993);
}

function frameBar(P:TankBuilderPort,a:number[],b:number[],radius=.011):void {
  const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),axis=end.clone().sub(start);
  const g=cylinder(radius,axis.length(),10);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis.normalize()));
  const c=start.add(end).multiplyScalar(.5);turret(P,'turretOpenLattice',g,c.x,c.y,c.z);
}

function basket(P:TankBuilderPort):void {
  // Source three horizontal courses, inclined floor and narrow open posts.
  const rear=-2.465,front=-2.007733,left=-1.193,right=1.0774;
  for(const y of [2.03163,2.15468,2.35967]) {
    frameBar(P,[left,y,rear],[right,y,rear],.021);
    for(const x of [left,right])frameBar(P,[x,y,rear],[x,y,front],.021);
  }
  for(const x of [-.951737,-.688960,-.426184,-.163407,.047808,.310584,.573360,.836137])
    frameBar(P,[x,2.024374,rear],[x,2.359667,rear],.021);
  for(const x of [left,right])for(const [z,low]of[[-2.32296,1.97440],[-2.10748,1.898605]])
    frameBar(P,[x,low,z],[x,2.359667,z],.021);
  const g=sectionSolid([[-2.452168,1.876131],[-2.007733,2.032470]].map(([z,roof])=>({z,
    ring:[[-1.178243,roof-.01047],[1.062644,roof-.01047],[1.062644,roof],[-1.178243,roof]] as [number,number][],
  })));
  turret(P,'turretOpenLattice',g,0,0,0);
}

function optic(P:TankBuilderPort,commanderSight=true):void {
  // Right front hood: closed 10mm top over a true frontal recess.
  // (round 5: the box stands its full height on the level roof on a 45 mm plinth, 169 mm over the source's sunk seat)
  const SIGHT_RISE=.169;
  turret(P,'turretDetail',box(.60,.045,.38),.656886,2.4571+.0225,1.011185);
  turret(P,'turretDetail',box(.578108,.31533,.36187),.656886,2.491089+SIGHT_RISE,1.011185);
  const lid=sectionSolid([[1.145,2.650038+SIGHT_RISE,.289054],[1.312,2.679472+SIGHT_RISE,.289054],
    [1.467293,2.706543+SIGHT_RISE,.210]].map(([z,roof,half])=>({z,
    ring:[[-half,roof-.010646],[half,roof-.010646],[half,roof],[-half,roof]] as [number,number][],
  })));
  turret(P,'turretDetail',lid,.656886,0,0);
  // the two windows under the visor, either side of a mullion (JGSDF photographs, 267)
  for(const dx of [-.122,.122])turret(P,'turretGlass',box(.214,.170,.006),.656886+dx,2.526+SIGHT_RISE,1.19512);
  turret(P,'turretDetail',box(.034,.19,.012),.656886,2.526+SIGHT_RISE,1.1935);
  // the armoured flaps that close over the windows, hinged side by side along the box's top and swung up into a canopy
  // leaning forward over the windows, a seam between them (the turret roof's signature in the Type 90's photographs;
  // round 6: "raised as one canopy tilted forward about 30-45 degrees")
  for(const side of [-1,1]) {
    const flap=box(.275,.15,.02);flap.translate(0,.075,0);flap.rotateX(.55);
    turret(P,'turretDetail',flap,.656886+side*.1425,2.649+SIGHT_RISE,1.13);
  }
  turret(P,'turretDark',cylX(.016,.56,10),.656886,2.652+SIGHT_RISE,1.13);      // the flaps' hinge
  const cupola=cylinder(.38362,.115719,40);cupola.scale(1,1,.3599445/.38362);
  turret(P,'turretHatch',cupola,-.641153,2.517331,.123371);
  turret(P,'turretDetail',KIT.cylY(.1682,.2775,.157596,12),-.641153,2.653989,.115596);
  for(let i=0;i<7;i++) {
    const a=i*Math.PI*2/7;turret(P,'turretGlass',box(.09,.057,.030),-.641153+Math.sin(a)*.370,2.522,.123371+Math.cos(a)*.346,0,a);
  }
  turret(P,'turretHatch',box(.609575,.02108,.430976),.525553,2.47015,.152382);
  if(commanderSight)turret(P,'turretDetail',cylinder(.131388,.225994,24),-.494031,2.593546,.55704);  // the commander's sight
  for(const x of [-.31533,.31533]) {
    const eye=new THREE.TorusGeometry(.047,.013,8,20);eye.rotateY(Math.PI/2);
    turret(P,'turretDetail',eye,x,2.29692,1.90156);
  }
  // the two round openings in the left cheek block's front face beside the gun, the upper one large (photographs, 267)
  for(const [y,r] of [[2.06,.062],[1.86,.036]]) {
    turret(P,'turretDetail',cylZ(r+.012,.012,20),.57,y,2.111);
    turret(P,'turretDark',cylZ(r,.006,20),.57,y,2.116);
  }
}

// The roof M2 on its pintle (the Type 90's own mount; JGSDF Type 90 photographs, docs/references/photos/type90b-20261031.json):
// beside the inboard face of the gunner's sight's rear half, so the barrel reaches over the turret front. A slender square
// post on its base flange with the clamp collar high under the swivel block and the open yoke whose two uprights
// carry the cradle on its trunnions, the gun in the cradle's U with the deep tray under its receiver front and barrel
// root, the compact can hung low and outboard on the gun's right and the broad C-shaped feed chute arching out from the
// can and over into the receiver's side; the gun and its cradle in a dark olive-grey, the crew form's spade grips and sight
// at the back. Round 3 (the photo critic: "the pedestal is short and squat and hidden behind the can"): the receiver
// stands level with the raised flaps' tops, the post shows from every side. Round 4: the chute a flat band, the can
// upright, the paint darker than the issue drab.
const M2_POST={x:.20,z:.88,roofY:2.458,boreY:3.0} as const;

/** A flat band swept along a curve in the xy plane: `width` across z, `thick` in the plane, square-cut ends (the M2's
 *  belt chute; an extrudePath sweep's Frenet frames twist a planar band into a fan). */
function flatBand(curve:THREE.Curve<THREE.Vector3>,segments:number,width:number,thick:number):THREE.BufferGeometry {
  const pos:number[]=[],corners:[number,number][]=[[1,1],[-1,1],[-1,-1],[1,-1]];
  const ring=(i:number):THREE.Vector3[]=>{
    const p=curve.getPoint(i/segments),t=curve.getTangent(i/segments),n=new THREE.Vector3(-t.y,t.x,0).normalize();
    return corners.map(([a,b])=>p.clone().addScaledVector(n,a*thick/2).add(new THREE.Vector3(0,0,b*width/2)));
  };
  const quad=(a:THREE.Vector3,b:THREE.Vector3,c:THREE.Vector3,d:THREE.Vector3)=>{for(const v of [a,b,c,a,c,d])pos.push(v.x,v.y,v.z);};
  let prev=ring(0);quad(prev[3],prev[2],prev[1],prev[0]);
  for(let i=1;i<=segments;i++) {
    const next=ring(i);
    for(let k=0;k<4;k++)quad(prev[k],prev[(k+1)%4],next[(k+1)%4],next[k]);
    prev=next;
  }
  quad(prev[0],prev[1],prev[2],prev[3]);
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(pos.length/3*2),2));   // (the merge wants every part's uv)
  g.computeVertexNormals();return g;
}

function roofWeapon(P:TankBuilderPort):void {
  // Stacked face to face (the accessory receipt: a piece touches the rest without crossing it, never coplanar): the
  // receiver's underside stands 51.5 mm under the bore, the cradle's U under it, the yoke's uprights outboard of the
  // cradle's side plates down to the yoke plate, the swivel, the collar, the post and the flange on the roof.
  const {x,z,roofY,boreY}=M2_POST,pivotZ=z+.02;
  const gun={cls:'m2',x,boreY,pivotZ,crew:true,ammo:false,feed:'right',drab:true} as const;
  const gunBox=libraryStationGunBounds(gun);
  const cradleTop=boreY-.0515,cradleBottom=cradleTop-.07,trunnionY=cradleBottom+.035;
  const flangeTop=roofY+.016,collarBottom=roofY+.15,collarTop=collarBottom+.08;
  const swivelTop=collarTop+.031,yokeTop=swivelTop+.025;                               // each 1 mm over the last
  // roof-guns-292 (Kevin, 2026-12-30: "do the rest"): the same pintle, cradle, tray, can and chute on the same measurements,
  // drawn as the parts they are: a bolted flange, a ribbed post and its clamp collar with the lever; a turned swivel; a cut
  // yoke with capped trunnions; a railed cradle and a ribbed tray; the issue can on its bracket; spade grips on their plate.
  const q=Boolean(P.q),n=q?18:11;
  const fixed=bucketSink((bucket,g,px,py,pz)=>turret(P,bucket,g,px,py,pz),x,roofY,z,q,true);
  fixed('paint',turnedY([[0,-.004],[.078,-.004],[.078,.010],[.072,.016],[0,.016]],n));
  bolts(fixed,'steel',ringPoints(6,.060,.3).map(([a,b]):XYZ=>[a,.016,b]),'y+',.009,.008);
  fixed('paint',bevelled(.066,collarBottom-flangeTop+.004,.066,.008,.008),0,(flangeTop+collarBottom)/2-roofY,0);
  for(const turn of [0,Math.PI/2,Math.PI,-Math.PI/2])fixed('paint',cutPlate([[.028,.012],[.062,.012],[.062,.022],[.036,.090],[.028,.090]],.012,.002),0,0,0,0,turn);
  fixed('paint',turnedY([[0,.148],[.052,.148],[.058,.154],[.058,.176],[.054,.180],[.054,.200],[.058,.204],[.058,.224],[.052,.230],[0,.230]],n));
  fixed('steel',turnedX([[0,.050],[.011,.050],[.011,.082],[.018,.084],[.018,.096],[0,.098]],q?10:7).rotateY(Math.PI),0,.190,.012);
  fixed('steel',sweptTube([[-.090,.190,.012],[-.096,.172,.036],[-.098,.146,.052]],.0055,5,q?6:4));
  const w=sourceMachineGun(P,PIVOT,{name:'type90XRoofM2',caliberMm:12.7,
    yaw:[x,collarTop,z],pivot:[x,trunnionY,pivotZ],muzzle:[x,boreY,gunBox.max.z]},{drabShade:.72,merged:true});
  // the whole mount wears the gun's olive: painted parts file with the drab
  const put=stationSink(w,x,trunnionY,pivotZ,q),add:typeof put=(slot,...rest)=>put(slot==='paint'?'drab':slot,...rest);
  const v=(y:number):number=>y-trunnionY;
  // pitch: the gun (Owner 2026-10-28: the fleet's M2 in its crew form at true length, libraryRoofMg.ts), the cradle's floor
  // and cut side rails under its receiver, the deep tray under the receiver front and barrel root, the shaft in the yoke
  libraryStationGun(w,gun);
  add('paint',bevelled(.126,.014,.250,.003,.003),0,v(cradleBottom)+.009,0);
  for(const side of [-1,1] as const) {
    add('paint',cutPlate([[-.118,v(cradleBottom)+.012],[.118,v(cradleBottom)+.012],[.118,v(cradleTop)-.004],[.060,v(cradleTop)-.004],[.044,v(cradleTop)-.016],[-.044,v(cradleTop)-.016],[-.060,v(cradleTop)-.004],[-.118,v(cradleTop)-.004]],.011,.002),side*.064,0,0);
    bolts(add,'steel',[-.095,.095].map((c):XYZ=>[side*.0695,.004,c]),side>0?'x+':'x-',.006,.005);
    const cap=turnedX([[0,.060],[.012,.060],[.012,.096],[.020,.097],[.020,.106],[.015,.110],[0,.110]],q?14:9);
    add('steel',side>0?cap:cap.rotateY(Math.PI));
  }
  add('paint',cutPlate([[.119,v(cradleTop)-.074],[.140,v(cradleTop)-.100],[.480,v(cradleTop)-.088],[.541,v(cradleTop)-.050],[.541,v(cradleTop)-.002],[.119,v(cradleTop)-.002]],.106,.005));
  for(const c of [.190,.290,.390,.480])add('paint',bevelled(.114,.052,.012,.002,.002),0,v(cradleTop)-.044,c);
  // twin spade grips on the receiver's back plate: the frame, two turned handles and the trigger between them
  const back=gunBox.min.z-pivotZ,by=v(boreY);
  add('steel',bevelled(.092,.022,.018,.004,.004),0,by-.012,back+.002);
  for(const s of [-1,1])add('steel',turnedY([[0,-.050],[.008,-.050],[.013,-.036],[.012,0],[.013,.030],[.008,.044],[0,.044]],q?10:7),s*.040,by-.012,back-.024);
  for(const dy of [-.052,.040])add('steel',bevelled(.096,.010,.030,.002,.002),0,by-.012+dy*.9,back-.018);
  add('steel',bevelled(.026,.034,.008,.002,.002),0,by-.012,back-.010);
  // the compact 100-round can hung low and outboard on the gun's right, its bracket off the cradle's side plate, and the
  // broad chute rising from its lid, arching outboard and over into the receiver's side
  const canX=x-.20,canTop=boreY-.085;
  sideBracket(add,-.066,-.152,v(cradleBottom)+.030,[-.040,.050],.07);
  ammunitionBox(add,q,{x:-.200,y:v(canTop)-.085,z:0,w:.092,h:.160,d:.250,out:-1});
  // the chute: a flat band 85 mm wide and 18 mm thick swept along its C, from the lid to 1 mm off the receiver, its links
  const path=[[canX,canTop+.010],[canX-.03,canTop+.07],[canX-.035,boreY+.06],
    [canX+.03,boreY+.11],[gunBox.min.x-.06,boreY+.06],[gunBox.min.x-.001,boreY+.03]] as const;
  const chute=new THREE.CatmullRomCurve3(path.map(([cx,cy])=>new THREE.Vector3(cx,cy,0)));
  w.add('turretAmmo',flatBand(chute,q?28:16,.085,.018),0,0,pivotZ-.03);
  for(let i=0,k=q?9:5;i<=k;i++) {
    const c=chute.getPointAt(i/k),t=chute.getTangentAt(i/k);
    w.add('turretAmmo',bevelled(.012,.026,.092,.002,.002),c.x,c.y,pivotZ-.03,0,0,Math.atan2(t.y,t.x));
  }
  w.stage('yaw');
  // yaw: the turned swivel on the collar, the yoke's bolted base and its two cut uprights, outboard of the cradle
  add('paint',turnedY([[0,v(collarTop)-.006],[.046,v(collarTop)-.006],[.046,v(swivelTop)-.006],[.040,v(swivelTop)+.004],[0,v(swivelTop)+.004]],n),0,0,z-pivotZ);
  add('paint',bevelled(.212,.026,.100,.005,.005),0,v(swivelTop)+.013,0);
  for(const side of [-1,1] as const) {
    add('paint',cutPlate([[-.044,v(yokeTop)-.003],[.044,v(yokeTop)-.003],[.044,v(yokeTop)+.016],[.026,-.012],[.022,.020],[.012,.030],[-.012,.030],[-.022,.020],[-.026,-.012],[-.044,v(yokeTop)+.016]],.020,.003),side*.085,0,0);
    bolts(add,'steel',[-.032,.032].map((c):XYZ=>[side*.064,v(yokeTop)-.001,c]),'y+',.007,.006);
  }
  w.finish();
}

function smokeBank(P:TankBuilderPort,side:number):void {
  const x=side<0?-1.387471:1.28236;
  turret(P,'turretDetail',box(.157666,.052486,.630464),side*1.27706,2.075882,-.956462);
  for(const z of [-1.224102,-1.066486,-.908870,-.745871]) {
    const axis=new THREE.Vector3(0,.86627,.49957).normalize();
    const back=new THREE.Vector3(x,2.10355,z),front=back.clone().addScaledVector(axis,.30487);
    const outer=.052555,inner=.040,shape=new THREE.Shape();shape.absarc(0,0,outer,0,Math.PI*2,false);
    const hole=new THREE.Path();hole.absarc(0,0,inner,0,Math.PI*2,true);shape.holes.push(hole);
    const g=new THREE.ExtrudeGeometry(shape,{depth:.30487,steps:1,bevelEnabled:false,curveSegments:16});
    markSmokeTube(g).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),axis));
    turret(P,'turretDetail',g,back.x,back.y,back.z);
    const rimShape=new THREE.Shape();rimShape.absarc(0,0,.0631,0,Math.PI*2,false);rimShape.holes.push(hole.clone());
    const rim=new THREE.ExtrudeGeometry(rimShape,{depth:.04209,steps:1,bevelEnabled:false,curveSegments:16});
    rim.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),axis));
    const r=front.clone().addScaledVector(axis,-.04209);turret(P,'turretDetail',rim,r.x,r.y,r.z);
    const cap=cylZ(inner,.012,16);cap.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),axis));
    const c=front.clone().addScaledVector(axis,-.033);turret(P,'turretDark',cap,c.x,c.y,c.z);
  }
}

function antennas(P:TankBuilderPort):void {
  for(const side of [-1,1]) {
    const x=side*1.1772495;
    turret(P,'turretDetail',cylinder(.05255,.248,20),x,2.32,-1.91);
    const a=new THREE.Vector3(x,2.435,-1.91),b=new THREE.Vector3(x,4.657996,-2.516);
    const d=b.clone().sub(a),g=KIT.cylY(.0024,.011,d.length(),8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()));
    const c=a.add(b).multiplyScalar(.5);turret(P,'turretDark',antennaPart(g),c.x,c.y,c.z);
  }
  turret(P,'turretDetail',box(.126199,.262846,.157615),-.010489,2.443769,-2.086540);
  turret(P,'turretDetail',cylinder(.0578,.10511,20),-.010489,2.627747,-2.102242);
  turret(P,'turretDark',cylinder(.047311,.26,20),-.010489,2.8104,-2.102242);   // the crosswind sensor's mast (photographs: about 0.3 m)
}

function mainGun(P:TankBuilderPort):void {
  // The muzzle section runs to the measured muzzle face, the muzzle/FX datum. It stopped 20 mm short (5.734625) for
  // the factory's seated bore lip, which the carved cannon bores (a28e4d8e6) no longer add.
  const boot=sectionSolid([[1.650032,1.6965,2.285962],[1.80,1.686893,2.262163],
    [1.99,1.701462,2.232012],[2.112711,1.72384,2.21254]].map(([z,low,top])=>({z,
    ring:[[-.515009,low],[.472942,low],[.472942,top],[-.515009,top]] as [number,number][],
  })));
  gun(P,'gunMount',boot,0,0,0);
  gun(P,'gunMount',cylX(.180,.930,32),-.021034,1.997083,1.876);
  // 267 (the photo critic): the thick cylindrical collar runs on to a rounded nose before the barrel steps down
  // round 3 (the photo critic: "a slim section of barrel between the boot and a shorter extractor near mid-barrel"): the
  // sleeved barrel steps down past the collar's nose and the fume extractor stands proud on it, tapered at both ends
  for(const [a,b,rr,rf]of[[2.106,2.62,.208,.208],[2.62,2.70,.208,.18],[2.70,2.765,.18,.134],
    [2.765,2.80,.134,.112],[2.80,3.38,.112,.108],[3.38,3.46,.108,.158],[3.46,3.84,.158,.158],[3.84,3.94,.158,.102],
    [3.94,5.541,.102,.095],[5.541,TYPE90_X_DATUMS.muzzleZ,.081,.081]])
    gun(P,'gun',cylZ(rf,b-a,P.q?32:20,rr),0,1.997083,(a+b)/2);
  for(const z of [2.71,3.95])gun(P,'gun',cylZ(.139,.014,28),0,1.997083,z);
  gun(P,'gun',box(.074,.068,.162),-.076,1.997083,5.6075);
  gun(P,'gun',box(.135584,.094641,.157616),.123494,1.997012,5.586391);
  P.muzzleZ=TYPE90_X_DATUMS.muzzleZ-GUN[2];
}

interface Type90XBuildOptions {
  /** False where a variant seats its own roof station. */
  readonly roofM2?:boolean;
  /** False where a variant carries its own bustle rack (the Type 90 (B)'s roller-crew rack, type90B.ts). */
  readonly basket?:boolean;
  /** False where a variant carries its own commander's sight head (the Type 90 (B)'s panoramic head, type90B.ts). */
  readonly commanderSight?:boolean;
}

export function buildType90X(P:TankBuilderPort,{roofM2=true,basket:withBasket=true,commanderSight=true}:Type90XBuildOptions={}):void {
  P.hullG.position.set(0,0,0);P.turretG.position.set(...PIVOT);
  P.gunG.position.set(GUN[0]-PIVOT[0],GUN[1]-PIVOT[1],GUN[2]-PIVOT[2]);
  hull(P);
  // 2026-09-17 ground datum: the flat run stands the shoe soles on hull y = 0 for the fleet-standard band
  // (KIT.groundSeatBotY) — the loop, its rounded contact and cfg.botY share one datum.
  const shoeDims = {padHeight:.064,grouserHeight:.022,webHeight:.032,hornHeight:.103};
  const botY = KIT.groundSeatBotY(P.spec, { trackTh: .032, trackShoeDimensions: shoeDims });
  P.gear=KIT.buildRunningGear(P,{style:'rubber',wheelR:.357347,wheelW:.493976,wheelY:.44142,
    wheelTireInnerRadiusM:.3158,wheelCoreGeometry:{disc:type90RoadWheelCore(Boolean(P.q))},roadWheelOutsetM:.015776,
    wheelZs:[...TYPE90_X_DATUMS.wheelStations],xc:1.366395,trackW:.630667,trackTh:.032,
    trackShoeDimensions: shoeDims,
    idler:{z:3.510616,y:.81982,r:.357347,trackR:.3161},
    sprocket:{z:-2.94311,y:.86132,r:.36981,trackR:.2852},
    rollerR:.10,rollers:[{z:-1.92,y:1.0559,r:.10},{z:.04,y:1.0559,r:.10},{z:2.03,y:1.0559,r:.10}],
    // One native course. Explicit source skin centerline compensates the
    // renderer's12mm band-to-shoe offset, so actual shoe inner faces contact
    // the unchanged physical rollers instead of hovering above them.
    loopPoints:roundedTrackContact(KIT.trackLoopPoints({
      // full end wheels (rim + measured datum) so the fleet end-wrap law places the band (2026-09-17)
      idler:{z:3.510616,y:.81982,r:.357347,trackR:.3161},sprocket:{z:-2.94311,y:.86132,r:.36981,trackR:.2852},
      botY,topY:1.242,sag:.022,
      contact:KIT.runningGearContactPatch(TYPE90_X_DATUMS.wheelStations,.357347),
      endWheels:KIT.endRoadWheels(TYPE90_X_DATUMS.wheelStations,KIT.seatedWheelY(botY,.032,.357347),.357347),
      supports:[-1.92,.04,2.03].map(z=>({z,y:1.1599})),
    }),botY,.389),
    topY:1.242,botY,paintedEnds:true,coveredTop:true,arms:true,
  });
  turretArmor(P);if(withBasket)basket(P);optic(P,commanderSight);if(roofM2)roofWeapon(P);smokeBank(P,-1);smokeBank(P,1);antennas(P);mainGun(P);
  P.topY=3.153229-PIVOT[1];
  P.hullG.userData.xRebuild={candidate:'type90',independent:true,sourceLocalOnly:true,datumVersion:1};
}

export const TYPE90_X_PROFILES={type90:{build:(P:TankBuilderPort)=>buildType90X(P)}} as const;
