import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import { markSmokeTube } from '../vehicleAuxiliaryGeometry.ts';
import { weaponAssembly } from './weaponStock.ts';
// Independent owner-source CV90 Mk.IV; existing cv90_mk4_concept stays untouched.
import * as THREE from 'three';
import { preserveSourceStudyGunMountAppearance } from './sourceStudyGunMount.ts';
import { KIT } from './kit.ts';
import { buildFleetTrackShoe } from './abramsSourceXTrackShoe.ts';
import { sectionSolid } from './sectionSolid.ts';
import { clipStock } from './castGunSeat.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';
import { armorLoft, turretEquipment, openTube, optic, antenna, deckGrille, sideWall, chassisLoft } from './europeSourcePrimitives.ts';
const {box,cylY,cylZ,cylX}=KIT;

/** One cheek smoke tube at its source-measured mouth centre, `length` long down its bore (to 5 mm inside its plate). */
function smokeMouth(P: TankBuilderPort, x: number, y: number, z: number, length: number): void {
  const angle=-.77,dy=Math.sin(.77),dz=Math.cos(.77),n=P.q?16:8;
  const shell=new THREE.CylinderGeometry(.043,.043,length,n,1,true).rotateX(Math.PI/2);
  turretEquipment(P,'turretDetail',shell,x,y-dy*length/2,z-dz*length/2,angle);
  const wall=new THREE.CylinderGeometry(.031,.031,.060,n,1,true).rotateX(Math.PI/2);
  const index=wall.index!;
  for(let i=0;i<index.count;i+=3){const a=index.getX(i+1);index.setX(i+1,index.getX(i+2));index.setX(i+2,a);}
  wall.computeVertexNormals();
  turretEquipment(P,'turretDark',wall,x,y-dy*.030,z-dz*.030,angle);
  turretEquipment(P,'turretDetail',markSmokeTube(new THREE.RingGeometry(.031,.043,n)),x,y,z,angle);
  turretEquipment(P,'turretDark',new THREE.CircleGeometry(.031,n),x,y-dy*.060,z-dz*.060,angle);
}

function towerStrut(P: TankBuilderPort, a: readonly number[], b: readonly number[], width: number, depth: number): void {
  const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),direction=end.clone().sub(start);
  const geometry=box(width,direction.length(),depth).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize()));
  const mid=start.add(end).multiplyScalar(.5);
  turretEquipment(P,'turretDetail',geometry,mid.x,mid.y,mid.z);
}

function addCv90FendersAndLamps(P: TankBuilderPort, side: number): void {
    const guardX=side<0?-1.2412:1.1700;
    P.addMudguard('cv90-mkiv-front-'+side,'hullRubber',box(.703,.341,.024),guardX,.887,3.270,-.80);
    P.hangMudguard('cv90-mkiv-rear-'+side,'hullRubber',box(.50,.30,.07),side*1.25,.79,-3.09,.13);
    // Broad source corner receivers carry the low forward lamps and their cap.
    const lampX=side<0?-1.337:1.204,lampW=side<0?.49:.626;
    P.addEquipment('hullDetail',box(lampW,.116,.27),lampX,1.059,3.065);
    P.addEquipment('hullDetail',box(lampW,.031,.307),lampX,1.157,3.084,.09);
    P.addEquipment('hullDetail',box(lampW,.035,.041),lampX,1.132,3.21,.09);
    const mainLightX=side<0?-1.406:1.336;
    P.addEquipment('hullDark',cylZ(.045,.024,P.q?18:10),mainLightX,1.064,3.193);
    P.addEquipment('hullGlass',markVehicleNightLens(cylZ(.035,.012,P.q?18:10), 'headlight'),mainLightX,1.064,3.208);
    for(const dx of [-.093,.093])P.addEquipment('hullGlass',markVehicleNightLens(box(.025,.052,.013), 'marker'),mainLightX+dx,1.066,3.205);
    P.addEquipment('hullGlass',markVehicleNightLens(box(.098,.04,.012), 'marker'),side<0?-1.17:.966,1.073,3.201);
    for(const dx of [-lampW*.38,0,lampW*.38])P.addEquipment('hullDetail',cylY(.006,.006,.009,6),lampX+dx,1.18,3.08);
    P.addEquipment('hullDetail',box(.03,.04,1.48),side*1.32,1.53,1.13,0,0,-side*.02);
    // (release 240: the aft hatch on the raised cell, the forward one on the lowered roof ahead of it)
    P.addHatch('hullDetail',box(.84,.025,.51),side*.89,1.748,-2.915);
    P.addHatch('hullDetail',box(.84,.025,.51),side*.89,1.5495,-2.01);
}

function buildCv90RearRamp(P: TankBuilderPort): void {
  P.addEquipment('hullDetail',box(1.30,1.06,.055),.02,1.125,-3.207);
  // Rear ramp perimeter, separate access leaf, hinge barrels and lifting handles.
  for(const x of [-.60,.64])P.addEquipment('hullDetail',box(.033,1.02,.038),x,1.13,-3.249);
  for(const y of [.62,1.64])P.addEquipment('hullDetail',box(1.26,.031,.038),.02,y,-3.249);
  P.addHatch('hull',box(.50,.82,.026),.14,1.09,-3.25);
  for(const y of [.87,1.25]) {
    P.addEquipment('hullDetail',box(.10,.016,.034),.18,y,-3.277);
    for(const x of [.135,.225])P.addEquipment('hullDetail',box(.014,.022,.040),x,y,-3.263);
  }
  for(const x of [-.7125,.7525])P.addEquipment('hullDetail',cylX(.043,.175,P.q?16:8),x,.69,-3.245); // 2026-10-19 (owner float sweep): 35 mm longer inboard; ended 30 mm short of the bracket
  for(const side of [-1,1]) {
    P.addEquipment('hullDetail',box(.47,.024,.07),side*1.12,1.678,-3.192);
    P.addEquipment('hullGlass',box(.22,.074,.012),side*(side<0?1.46:1.39),1.654,-3.197);
  }
}

function addCv90SideArmor(P: TankBuilderPort, side: number, x: number, curtain = true): void {
    sideWall(P,side,Math.abs(x)-.0225,Math.abs(x)+.0225,[
      [-3.16,.97,1.725],[-2.66,.97,1.725],[-2.60,.97,1.537],
      [1.25,.97,1.515],[2.55,.97,1.266],[3.17,.995,1.15],
    ]);
    // Independently hinged lower panels leave the lower wheel faces exposed.
    for(let i=0;i<6;i++) {
      const z=-2.44+i*.88;
      P.addExternalArmor('hull',box(.035,.42,.855),x,.765,z);
      for(const dz of [-.31,.31])P.addEquipment('hullDetail',box(.034,.07,.08),x+side*.0035,.985,z+dz);
    }
    // The source's lower curtain is a separate part below the upper side cells.
    // Source-only lateral rays put its central lower edge at0.307–0.310m rawY.
    // (the CV9035 DK goes without it: the c2 critics on the SIAF and Holstebro photographs, the wheels shown nearly whole)
    if(!curtain)return;
    sideWall(P,side,Math.abs(x)-.0175,Math.abs(x)+.0175,[
      [-2.754,.830,.856],[-2.70,.789,.856],[-2.48,.515,.565],
      [-2.40,.422,.563],[-2.18,.314,.562],[0,.312,.557],
      [2.40,.310,.552],[2.80,.366,.551],[2.905,.510,.551],
    ]);
    for(const z of [-2.13,-1.24,.211,1.72,2.55]) {
      P.addEquipment('hullDetail',box(.044,.068,.185),x,.344,z);
      for(const dz of [-.055,.055])P.addEquipment('hullDark',cylX(.007,.012,6),x+side*.021,.363,z+dz);
    }
}

// Release 240 (the owner: "make sure all tank turrets are clear of hulls"; closed hulls at real dimensions): the source's
// raised troop roof (1.727) starts at -2.66, 2.06 m off the ring's axis, past the sweep of the turret's lower shoulders
// and cheek smoke arrays (1.58-1.73, out to 1.99 m). It rose from -1.22, and they ran up to 21 cm through it at every
// rear bearing: a source error. Its walls step with it.
function buildCv90Hull(P: TankBuilderPort, danish = false): void {
  P.add('hull',chassisLoft([
    [-3.185,.76,1.535,1.515,.91,1.03,1.727],[-2.75,.78,1.555,1.535,.35,.99,1.727],
    [-2.66,0.7715,1.555,1.535,0.3453,0.9881,1.727],[-2.6,0.7658,1.555,1.535,0.3421,0.9868,1.537],
    [-1.80,.69,1.555,1.535,.30,.97,1.537],[-1.22,.68,1.555,1.535,.30,.97,1.537],
    [1.25,.65,1.555,1.525,.30,.97,1.515],[2.50,.73,1.545,1.495,.36,.96,1.276],
    [3.23,.82,1.515,1.445,.75,.99,1.14],
  ],.923).translate(-.035,0,0));
  for(const side of [-1,1]) {
    const x=side<0?-1.6094:1.5381;
    addCv90SideArmor(P,side,x,!danish);
    addCv90FendersAndLamps(P,side);
  }
  for(const x of [-.5432,.4682]) {
    P.addEquipment('hullDetail',box(.067,.142,.225),x,.71,3.075);
    const points=Array.from({length:13},(_,i)=>{
      const a=i*Math.PI/6;return new THREE.Vector3(x,.644+Math.cos(a)*.073,3.143+Math.sin(a)*.036);
    });
    P.addEquipment('hullOpenLattice',new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),P.q?24:12,.010,6,true));
  }
  // Only the source's small +X towing loop reaches the 1.672m extremum;
  // the continuous side sheet remains at x1.560, offset from the left side.
  const towLoop=new THREE.CatmullRomCurve3([
    new THREE.Vector3(1.555,.645,2.075),new THREE.Vector3(1.665,.645,2.13),
    new THREE.Vector3(1.665,.645,2.32),new THREE.Vector3(1.555,.645,2.375),
  ]);
  // This open towing eye is separate equipment, never continuous armor.
  // (the CV9035 DK carries shackles on its nose instead: c4 Sonnet, the side loop stood past the hull)
  if(!danish)P.addEquipment('hullOpenLattice',new THREE.TubeGeometry(towLoop,P.q?16:8,.007,6,false));
  buildCv90RearRamp(P);
  // Large paired deck service covers follow the actual glacis slope.
  for(const side of [-1,1]) {
    P.addHatch('hull',box(.72,.022,.67),side*.88,1.451,1.65,.188);
    for(const dx of [-.30,.30])P.addEquipment('hullDetail',box(.046,.038,.12),side*.88+dx,1.512,1.39,.188);
    for(const dz of [-.25,.25])P.addEquipment('hullDetail',box(.15,.022,.036),side*.88,1.467-dz*.19,1.65+dz,.188);
  }
  P.addHatch('hullDetail',cylY(.315,.315,.044,8),-.66,1.546,1.18);
  P.addEquipment('hullDetail',box(.36,.16,.16),-.66,1.60,1.48);
  P.addEquipment('hullGlass',box(.27,.065,.018),-.66,1.646,1.569);
  deckGrille(P,.81,1.522,.73,.83,.64);
}

function buildCv90RunningGear(P: TankBuilderPort): void {
  P.gear=KIT.buildRunningGear(P,{
    trackShoeBuilder:buildFleetTrackShoe,
    style:'rubber',wheelPattern:'armored-hub-six',trackPattern:'nato-double-pin',
    wheelR:.303,wheelW:.2924,wheelY:.3626, wheelZs:[-1.8908,-1.2202,-.5675,.075,.7192,1.383,2.0629],
    wheelZsLeftM:[-1.8908,-1.2202,-.5675,.075,.7192,1.383,2.0629],
    wheelZsRightM:[-1.7898,-1.1191,-.4664,.1759,.8202,1.484,2.1639],
    xc:1.266,xcLeft:1.3009,xcRight:1.2306,trackW:.55,trackTh:.026,
    trackShoeDimensions:{padHeight:.022,grouserHeight:.008,webHeight:.016,hornHeight:.070,pinRadius:.012,pinCentreY:0},
    sprocket:{z:2.9828,y:.6313,r:.275,trackR:.273,toothTipRadiusM:.299},idler:{z:-2.5524,y:.5408,r:.2622,trackR:.238},
    // Return-course rays at the source lane measure 0.81–0.84m, below the skirt lip.
    rollers:[{z:-1.55,y:.685,r:.09},{z:-.18,y:.665,r:.09},{z:1.24,y:.702,r:.09}],
    topY:.82,botY:.045,coveredTop:true,paintedEnds:true,arms:true,fitLoadedRun:true,dedupeLoopPoints:true,
  });
}

// Lower turret shell stations (world z; belly, shoulder and roof half-widths about the turret axis at the floor, knee
// and roof heights).
const CV90_MKIV_TURRET_STATIONS: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [-2.08,.76,.83,.75,1.83,2.01,2.081],[-1.65,1.14,1.48,1.41,1.74,1.95,2.10],
  [-.85,1.37,1.52,1.39,1.58,1.82,2.155],[.36,1.38,1.53,1.38,1.58,1.82,2.13],
  [.85,1.05,1.27,1.10,1.61,1.87,2.01],[1.12,.35,.66,.51,1.64,1.80,1.92],
];

/** The shell's upper-wall section at world z, exactly as armorLoft's sectionSolid triangulates it: the knee K and roof
 *  edge R interpolate between stations, and each side quad is split along one diagonal (K_i to R_i+1 on +X, R_i to
 *  K_i+1 on -X; the -X contour runs the other way), so the section bends at that diagonal's crossing D. Turret frame x
 *  (about the turret axis), world y. */
function cv90MkivUpperWallSection(side: number, z: number): { K: [number, number], D: [number, number], R: [number, number] } {
  const S=CV90_MKIV_TURRET_STATIONS;
  let i=0; while(i<S.length-2&&z>S[i+1][0])i++;
  const t=(z-S[i][0])/(S[i+1][0]-S[i][0]);
  const K0:[number,number]=[side*S[i][2],S[i][5]],K1:[number,number]=[side*S[i+1][2],S[i+1][5]];
  const R0:[number,number]=[side*S[i][3],S[i][6]],R1:[number,number]=[side*S[i+1][3],S[i+1][6]];
  const lerp=(a: readonly number[],b: readonly number[]):[number,number]=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  return {K:lerp(K0,K1),D:side>0?lerp(K0,R1):lerp(R0,K1),R:lerp(R0,R1)};
}

/** A 23 mm applique plate lying on the shell's in-leaning upper wall from the knee ridge upward, conforming to the
 *  loft's own section (bend included) at ten stations along its length: inner face 4 mm under the skin, so no air is
 *  left behind it. */
function cv90MkivUpperWallPlate(P: TankBuilderPort, side: number, z0: number, z1: number, height: number, py: number, pz: number): void {
  const zs=Array.from({length:10},(_,k)=>z0+(z1-z0)*k/9);
  const inset=.004,thick=.023;
  const sub=(a: readonly number[],b: readonly number[])=>[a[0]-b[0],a[1]-b[1]],len=(v: readonly number[])=>Math.hypot(v[0],v[1]);
  const outward=(a: readonly number[],b: readonly number[])=>{const d=sub(b,a),l=len(d);return [side*d[1]/l,-side*d[0]/l];};
  P.addEquipment('turretDetail',sectionSolid(zs.map((z)=>{
    const {K,D,R}=cv90MkivUpperWallSection(side,z);
    const kd=len(sub(D,K)),dr=len(sub(R,D)),up=Math.min(height,.9*(kd+dr)),from=.006;
    // the plate's top U along the section; its middle M is the bend when the bend lies inside the plate
    const U=up<=kd?[K[0]+(D[0]-K[0])*up/kd,K[1]+(D[1]-K[1])*up/kd]:[D[0]+(R[0]-D[0])*(up-kd)/dr,D[1]+(R[1]-D[1])*(up-kd)/dr];
    const bend=kd>from+.01&&up-kd>.01;
    const M=bend?D:[(K[0]+U[0])/2,(K[1]+U[1])/2];
    const B=[K[0]+(M[0]-K[0])*from/len(sub(M,K)),K[1]+(M[1]-K[1])*from/len(sub(M,K))];
    // the bend's offsets ride the mitre (the two faces' mean normal, lengthened by 1/cos of the half angle)
    const nB=outward(B,M),nU=outward(M,U),nM=[(nB[0]+nU[0])/2,(nB[1]+nU[1])/2],lM=len(nM),nMu=[nM[0]/lM,nM[1]/lM];
    const at=(p: readonly number[],n: readonly number[],out: number):[number,number]=>[p[0]+n[0]*out,p[1]-py+n[1]*out];
    const mIn=at(M,nMu,-inset/lM),mOut=at(M,nMu,(thick-inset)/lM);
    const ring:[number,number][]=[at(B,nB,-inset),at(B,nB,thick-inset),mOut,at(U,nU,thick-inset),at(U,nU,-inset),mIn];
    let area=0; for(let k=0;k<ring.length;k++){const a=ring[k],b=ring[(k+1)%ring.length];area+=a[0]*b[1]-b[0]*a[1];}
    return {z:z-pz,ring:area>0?ring:ring.reverse()};
  })),0,0,0);
}

/** The asymmetric cheek smoke arrays (world metres): each base plate (size, centre, rotation), the inboard wall (world
 *  x) of the seat cut for it in the lower shell, and the source-measured mouth centres of the tubes it carries. The tubes
 *  fire along the plates' normal, 0.77 rad up from the bow. +X is three across in two rows on the source plate, its rows
 *  85 and 96 mm proud of it. -X is two columns of three, the outer column's mouths 138 mm deeper down the bore than the
 *  inner's: the source's one plate, yawed 0.30 rad across them, left the inner tubes 97-109 mm proud and the outer 9-21
 *  mm, so each column has its own plate 85 mm under its mouths, stepped (284). */
const CV90_MKIV_SMOKE_ARRAYS: readonly { readonly side: number, readonly size: readonly [number, number, number],
  readonly at: readonly [number, number, number], readonly rot: readonly [number, number, number], readonly innerX: number,
  readonly mouths: readonly (readonly [number, number, number])[] }[] = [
  {side:1,size:[.52,.34,.035],at:[.655,1.86,1.00],rot:[-.77,0,0],innerX:.38,mouths:[
    [.5437,1.9680,1.0378],[.6976,1.9680,1.0379],[.8516,1.9680,1.0379],
    [.4586,1.8879,1.1317],[.6126,1.8879,1.1317],[.7664,1.8879,1.1317],
  ]},
  {side:-1,size:[.145,.38,.035],at:[-.8286,1.7965,.8945],rot:[-.77,0,0],innerX:-.74,mouths:[
    [-.8447,1.9656,.8768],[-.8291,1.8633,.9725],[-.8125,1.7719,1.0613],
  ]},
  {side:-1,size:[.145,.385,.035],at:[-.9775,1.7815,.7166],rot:[-.77,0,0],innerX:-.903,mouths:[
    [-.9939,1.9524,.6971],[-.9797,1.8491,.7938],[-.9612,1.7553,.8852],
  ]},
];
const cv90MkivPlateNormal=(plate: typeof CV90_MKIV_SMOKE_ARRAYS[number])=>new THREE.Vector3(0,0,1).applyEuler(new THREE.Euler(...plate.rot));
/** How far the seat face stands above each plate's back face: the plate's back lies 4 mm in the armour, never on it. */
const CV90_MKIV_SMOKE_SEAT_INSET_M=.004;

/** The lower turret shell with a seat cut into each front corner for its cheek smoke array (284, the owner 12-14: "the
 *  smoke canisters glitching into turret"). The station loft is symmetric and full to the front corners, where the source
 *  arrays stand: their measured mouths sat up to 18 cm inside it (the -X array's under the shoulder roof, shown only as
 *  dark discs in it), and every tube's skin was cut by the shell, the +X mouths themselves at the top row. Moving the
 *  arrays out instead took at least 11 cm (+X) and 28 cm (-X) in any direction, and the -X move swept past the raised
 *  troop roof. Under each plate (the -X corner's two, stepped) the shell keeps behind a plane 4 mm over the plate's
 *  back face, inboard of a wall clear of the gun cradle and above the plate's upper edge; the seat face carries the
 *  plate and the tubes stand out of it, each ending 5 mm inside its plate. Each cut face is capped (clipStock). */
function cv90MkivSeatedShell(px: number, py: number, pz: number): THREE.BufferGeometry[] {
  let pieces=[armorLoft(CV90_MKIV_TURRET_STATIONS,py,pz)];
  for(const plate of CV90_MKIV_SMOKE_ARRAYS) {
    const n=cv90MkivPlateNormal(plate);
    const seat=n.dot(new THREE.Vector3(plate.at[0]-px,plate.at[1]-py,plate.at[2]-pz))-plate.size[2]/2+CV90_MKIV_SMOKE_SEAT_INSET_M;
    const up=new THREE.Vector3(0,1,0).applyEuler(new THREE.Euler(...plate.rot));
    const top=up.dot(new THREE.Vector3(plate.at[0]-px,plate.at[1]-py,plate.at[2]-pz))+plate.size[1]/2;
    const inner=plate.innerX-px,next: THREE.BufferGeometry[]=[];
    for(const piece of pieces) {
      const behind=clipStock(piece,{n:[-n.x,-n.y,-n.z],c:-seat});
      const ahead=clipStock(piece,{n:[n.x,n.y,n.z],c:seat});
      const inboard=ahead&&clipStock(ahead,{n:[-plate.side,0,0],c:-plate.side*inner});
      const outboard=ahead&&clipStock(ahead,{n:[plate.side,0,0],c:plate.side*inner});
      // the seat ends at the plate's upper edge: the wall above it carries the side plates (cv90TurretSeating)
      const above=outboard&&clipStock(outboard,{n:[up.x,up.y,up.z],c:top});
      ahead?.dispose();outboard?.dispose();piece.dispose();
      for(const g of [behind,inboard,above])if(g)next.push(g);
    }
    pieces=next;
  }
  return pieces;
}

function buildCv90TurretArmor(P: TankBuilderPort, py: number, pz: number): void {
  for(const piece of cv90MkivSeatedShell(P.turretG.position.x,py,pz))P.add('turret',piece);
  // Compact sloped crew citadel rises from the much wider lower turret shoulders.
  P.add('turret',armorLoft([
    [-1.12,.65,.72,.61,2.07,2.15,2.30],[-.33,.65,.74,.58,2.07,2.17,2.34],
    [.39,.43,.62,.32,2.07,2.15,2.27],
  ],py,pz));
  // 227 gun-gaps (owner 2026-10-17, of this vehicle's roof: parts "sticking out ... not coming from the turret"): three
  // vertical 0.34 m plates per side straddled the knee ridge (y 1.82) while the wall above it leans in 23 deg, so air
  // opened behind each plate up to 0.12 m at its top edge; and they were placed symmetrically in WORLD x about a turret
  // whose axis sits at x -0.035, so the +X row also stood 24-47 mm off the ridge and the -X row sank into it. The plates
  // now lie on the in-leaning upper wall in the turret frame, from the ridge up 0.34 m (0.9 of the wall where it is
  // shorter), following the loft through each station they span.
  for(const side of [-1,1])for(const z of [-1.05,-.38,.24])cv90MkivUpperWallPlate(P,side,z-.29,z+.29,.34,py,pz);
  // Each cheek array: its plate on its seat, the tubes standing out of it, each ending 5 mm inside the plate (they ran
  // 0.19 m down their bores whatever stood over them, out through the corner under the seat).
  for(const plate of CV90_MKIV_SMOKE_ARRAYS) {
    turretEquipment(P,'turretDetail',box(...plate.size),...plate.at,...plate.rot);
    const n=cv90MkivPlateNormal(plate),centre=new THREE.Vector3(...plate.at);
    for(const [x,y,z] of plate.mouths)smokeMouth(P,x,y,z,n.dot(new THREE.Vector3(x,y,z).sub(centre))+plate.size[2]/2-.005);
  }
}

function buildCv90CrewHatch(P: TankBuilderPort, px: number, py: number, pz: number): void {
  // The circular hatch has separate base, narrow waist, raised lid and actual
  // asymmetric hinge/clamp furniture measured from the supplied configuration.
  // The outboard half stands beyond the raised citadel. A cast coaming
  // connects the entire hatch to the lower shoulder instead of hovering.
  P.addCupola('turret',cylY(.369,.393,.176,P.q?32:16),.7308-px,2.208-py,-.148-pz);
  turretEquipment(P,'turretDetail',cylY(.3774,.3774,.056,P.q?32:16),.7308,2.314,-.148);
  turretEquipment(P,'turretDark',cylY(.359,.359,.030,P.q?32:16),.7308,2.357,-.148);
  P.addHatch('turret',cylY(.359,.375,.036,P.q?32:16),.7308-px,2.394-py,-.148-pz);
  for(const z of [-.32,-.23]) {
    turretEquipment(P,'turretDetail',box(.19,.05,.075),1.106,2.307,z,0,-.34);
    turretEquipment(P,'turretDetail',box(.19,.040,.060),1.08,2.398,z,0,-.34);
    turretEquipment(P,'turretDetail',box(.068,.133,.058),1.188,2.37,z,0,-.34);
  }
  turretEquipment(P,'turretDetail',cylZ(.028,.19,P.q?16:8),1.18,2.35,-.282,0,-.34);
  turretEquipment(P,'turretDetail',box(.161,.038,.101),.823,2.359,.0915);
  turretEquipment(P,'turretDetail',box(.053,.087,.149),.56,2.381,-.349);
  turretEquipment(P,'turretDetail',box(.071,.045,.082),.6096,2.416,-.375);
  turretEquipment(P,'turretDetail',cylY(.010,.010,.027,8),.7308,2.425,-.146);
  for(const a of [-1.15,.25,1.65,2.7])turretEquipment(P,'turretDetail',box(.022,.040,.063),.7308+Math.sin(a)*.367,2.346,-.148+Math.cos(a)*.367,0,a);
}

/** The CV9035 DK's roof (the c2 critics on the SIAF Mk IV photograph): the commander's panoramic sight high on a round
 *  mast over the citadel roof, its drum head and window; laser warning heads in place of the rear twin-tube units. */
/** The twin-tube units on the turret roof's rear corners (Iron Fist-style protection launchers). */
function cv90RearUnits(P: TankBuilderPort): void {
  for(const side of [-1,1]) {
    const x=side<0?-.570:.923,baseY=side<0?2.193:2.173;
    turretEquipment(P,'turretDetail',box(.40,.15,.32),x,baseY,-1.425);
    for(const dx of [-.080,.080])turretEquipment(P,'turretDetail',box(.043,.31,.24),x+dx,baseY+.22,-1.425,-.16);
    turretEquipment(P,'turretDetail',box(.205,.045,.26),x,baseY+.080,-1.425);
    for(const dy of [0,.1465]) {
      const hx=side<0?-.710+dy*.36:1.063-dy*.36,hy=baseY+.219+dy;
      turretEquipment(P,'turretDetail',cylX(.088,.27,P.q?20:10),hx,hy,-1.422,0,0,side*.31);
      turretEquipment(P,'turretDark',cylX(.061,.012,P.q?16:8),hx+side*.132,hy+side*.041,-1.422,0,0,side*.31);
    }
  }
}

function buildCv9035DkRoofSights(P: TankBuilderPort): void {
  const x=.2341,z=-.66,n=P.q?20:12;
  turretEquipment(P,'turretDetail',cylY(.10,.11,.05,n),x,2.33,z);
  turretEquipment(P,'turretDetail',cylY(.058,.066,.30,n),x,2.49,z);
  turretEquipment(P,'turretDetail',cylY(.125,.125,.17,n),x,2.71,z);
  // (c4 critics: the dark cap read as a hole from above: in the coat)
  turretEquipment(P,'turretDetail',cylY(.13,.13,.025,n),x,2.805,z);
  turretEquipment(P,'turretGlass',box(.15,.085,.02),x,2.71,z+.124);
  // the Mk IV's rear twin-tube units (c4 Opus on the SIAF and Holstebro photographs: protection launchers at both rear
  // corners; c2 Sonnet had read them as missile pods)
  cv90RearUnits(P);
  turretEquipment(P,'turretDetail',cylY(.055,.072,.575,P.q?16:8),.313,2.367,-1.737);
  antenna(P,-.71,2.28,3.85279,-.65);antenna(P,1.10,2.149,3.72,-.65);
}

function buildCv90RoofSights(P: TankBuilderPort, px: number, py: number, pz: number): void {
  // Open A-frame feet carry the source sight neck; the space between them remains real air.
  for(const side of [-1,1])towerStrut(P,[.2341+side*.165,2.18,-.63],[.2341+side*.070,2.455,-.66],.055,.16);
  // Owner 2026-10-17 ("the part of its assembly that looks like its sticking out above the turret and its not coming
  // from the turret"): the 0.12 m neck topped out at y 2.515 while the head's lowest rings are 2.55/2.56, so the head
  // (the vehicle's highest point) hung 35-45 mm clear of everything over the whole neck footprint. The neck now runs
  // from the same 2.395 seat on the struts up into the head (top 2.585: 25 mm into its rear rings and 5 mm under the
  // raked front cap at the neck's z -.555 face), so the head is carried by the neck the struts already hold.
  turretEquipment(P,'turretDetail',box(.23,.19,.21),.2341,2.49,-.66);
  // Source sight head has raked front/rear caps; a bounding box overstates
  // its full-height roof coverage by roughly 0.1m in side elevation.
  P.addEquipment('turretDetail',sectionSolid([
    {z:-.821-pz,ring:[[.097-px,2.55-py],[.371-px,2.55-py],[.371-px,2.668-py],[.097-px,2.668-py]]},
    {z:-.730-pz,ring:[[.097-px,2.55-py],[.371-px,2.55-py],[.371-px,2.804-py],[.097-px,2.804-py]]},
    {z:-.563-pz,ring:[[.097-px,2.56-py],[.371-px,2.56-py],[.371-px,2.818-py],[.097-px,2.818-py]]},
    {z:-.515-pz,ring:[[.097-px,2.68-py],[.371-px,2.68-py],[.371-px,2.711-py],[.097-px,2.711-py]]},
  ]));
  turretEquipment(P,'turretGlass',box(.194,.135,.018),.2341,2.725,-.550,-.50);
  cv90RearUnits(P);
  turretEquipment(P,'turretDetail',cylY(.055,.072,.575,P.q?16:8),.313,2.367,-1.737);
  antenna(P,-.71,2.28,3.85279,-.65);antenna(P,1.10,2.149,3.72,-.65); // 2026-10-19 (owner float sweep): right base was 128 mm over the roof
}

function buildCv90MissileCanisters(P: TankBuilderPort): void {
  // Thin open awning over the source's outboard sight station.
  weaponAssembly(P, () => {
    for(const x of [-1.38,-1.05])turretEquipment(P,'turretDetail',box(.055,.235,.74),x,2.25,-.18,-.04);
    turretEquipment(P,'turretDetail',box(.62,.030,.99),-1.215,2.38,-.18,-.015);
    // Supplied model's paired missile canisters remain under their real awning.
    // Their source dimensions establish two launchers, not reserve ammunition.
    for(const x of [-1.0525,-1.3769]) {
      turretEquipment(P,'turretDetail',cylZ(.0553,.9508,P.q?24:12),x,2.235,-.1795,-.085);
      for(const z of [-.52,.13])turretEquipment(P,'turretDetail',cylZ(.073,.046,P.q?20:10),x,2.235,z,-.085);
      turretEquipment(P,'turretDark',cylZ(.046,.014,P.q?20:10),x,2.275,.303,-.085);
    }
  });
  optic(P,-.282,2.407,.25,.488,.245,.377);
}

/** The pitching gun cradle both cannons ride in (gun frame). Its face stands 30 mm proud of the turret's nose (284, the
 *  owner 12-14: "the overlapping textures of gun assembly and turret"): it ended at z .42, on the nose station's plane
 *  (world z 1.12 with the trunnion at .70), so at rest 572 cm2 of the barrel-paint face lay on the armour-paint nose cap
 *  and flickered between them. */
function buildCv90MkivGunCradle(P: TankBuilderPort): void {
  P.add('gunMount',sectionSolid([
    {z:-.14,ring:[[-.26,-.24],[.26,-.24],[.29,.14],[.20,.26],[-.20,.26],[-.29,.14]]},
    {z:.45,ring:[[-.13,-.13],[.13,-.13],[.15,.10],[.10,.15],[-.10,.15],[-.15,.10]]},
  ]));
}

function buildCv90Cannon(P: TankBuilderPort): void {
  buildCv90MkivGunCradle(P);
  // The actual barrel ends inside a flared brake. Side-axis rays through its
  // mid-chamber hit no source stock; a full-length tube would fill that air.
  openTube(P,.0442,.30,2.54251,.0288);
  const channel=(rows:readonly (readonly [number,number,number])[],lower=false)=>sectionSolid(rows.map(([z,w,y])=>{
    const ring: [number,number][]=[[-w,y+.015-.008],[-w*.53,y-.008],[w*.53,y-.008],[w,y+.015-.008],
      [w,y+.015],[w*.53,y],[-w*.53,y],[-w,y+.015]];
    if(lower){for(const p of ring)p[1]*=-1;ring.reverse();}
    return{z,ring};
  }));
  P.add('gun',channel([[2.44,.044,.039],[2.58,.072,.049],[2.70,.091,.048],[2.88,.083,.046],[2.895,.038,.046]]));
  P.add('gun',channel([[2.44,.044,.049],[2.60,.083,.061],[2.78,.085,.064],[2.825,.039,.043]],true));
  P.add('gun',box(.030,.029,.010),0,.06305,2.90081);
  // Source baffle ends at worldZ3.50621; its metal lip projects99.60mm.
  // Supplied AW configuration uses the publisher-documented 50 mm Bushmaster.
  // Keep the measured outer brake, chamber air and 65 mm backstop unchanged.
  const mouth=2.80621,n=P.q?28:14,outer=.0505,inner=.025,depth=.065;
  P.add('gun',new THREE.CylinderGeometry(outer,outer,.0723,n,1,true).rotateX(Math.PI/2),0,0,mouth-.03615);
  const throat=new THREE.CylinderGeometry(inner,inner,depth,n,1,true).rotateX(Math.PI/2),index=throat.index!;
  for(let i=0;i<index.count;i+=3){const a=index.getX(i+1);index.setX(i+1,index.getX(i+2));index.setX(i+2,a);}throat.computeVertexNormals();
  P.add('gunDark',throat,0,0,mouth-depth/2);
  P.add('gun',new THREE.RingGeometry(inner,outer,n),0,0,mouth);
  P.add('gunDark',new THREE.CircleGeometry(inner,n),0,0,mouth-depth);
  // The forward upper tab has a measured low edge within the mouth radius.
  P.add('gun',box(.020,.013,.010),0,.049,2.90081);
  P.muzzleZ=mouth;P.physicalMuzzleBore={outerRadiusM:outer,innerRadiusM:inner,depthM:depth,rimProjectionM:.0996};
}

/** The CV9035 DK's nose (c4 critics on the Holstebro and SIAF photographs): two heavy shackles on the tow eyes in place
 *  of the source's side loop, and a black lamp cluster at each corner, two white lamps over the amber indicator. */
function addCv9035DkNose(P: TankBuilderPort): void {
  for(const x of [-.5432,.4682])P.addEquipment('hullFittingPaint',new THREE.TorusGeometry(.078,.024,8,P.q?20:12),x,.555,3.17);
  for(const side of [-1,1]) {
    const lx=side<0?-1.406:1.336;
    P.addEquipment('hullDark',box(.32,.15,.05),lx,1.064,3.23);
    for(const dx of [-.075,.075])P.addEquipment('hullGlass',markVehicleNightLens(cylZ(.045,.012,P.q?16:10),'headlight'),lx+dx,1.075,3.259);
    P.decal('hull','mlc','',.05,[lx,1.010,3.2565],0);
  }
}

/** The CV9035 DK's 35 mm Bushmaster III on the Mk IV's mount (release 265): a slimmer barrel than the 50 mm's and the
 *  35 mm's long ported brake, about twice the barrel across (the Danish CV9035 photographs), in plain steel: three rows
 *  of ports round the drum, a slimmer collar ahead of it and the open mouth, 60% of the drum, dark to its backstop (the
 *  c2 critics: rings on a closed drum), the muzzle just short of the bow. */
function buildCv9035DkCannon(P: TankBuilderPort): void {
  buildCv90MkivGunCradle(P);
  const n=P.q?28:14,barrel=.050,brakeR=.098,collarR=.082,collarL=.06,brakeL=.47,mouth=2.42,z0=mouth-brakeL,drumEnd=mouth-collarL;
  // open shells (a capped cylinder would close the bore), the drum's back and shoulder closed by annuli
  const shell=(r: number,len: number)=>new THREE.CylinderGeometry(r,r,len,n,1,true).rotateX(Math.PI/2);
  P.add('gun',shell(barrel,z0+.02-.30),0,0,(z0+.02+.30)/2);
  P.add('gun',shell(brakeR,drumEnd-z0),0,0,(z0+drumEnd)/2);
  P.add('gun',new THREE.RingGeometry(barrel,brakeR,n).rotateY(Math.PI),0,0,z0);
  P.add('gun',new THREE.RingGeometry(collarR,brakeR,n),0,0,drumEnd);
  P.add('gun',shell(collarR,collarL),0,0,drumEnd+collarL/2);
  for(const dz of [.08,.20,.32])for(let k=0;k<8;k++){
    const a=(k+.5)*Math.PI/4,r=brakeR+.001;
    P.add('gunDark',box(.034,.006,.075).rotateZ(-a),Math.sin(a)*r,Math.cos(a)*r,z0+dz);
  }
  const inner=.058,depth=.08;
  const throat=new THREE.CylinderGeometry(inner,inner,depth,n,1,true).rotateX(Math.PI/2),index=throat.index!;
  for(let i=0;i<index.count;i+=3){const a=index.getX(i+1);index.setX(i+1,index.getX(i+2));index.setX(i+2,a);}throat.computeVertexNormals();
  P.add('gunDark',throat,0,0,mouth-depth/2);
  P.add('gun',new THREE.RingGeometry(inner,collarR,n),0,0,mouth);
  P.add('gunDark',new THREE.CircleGeometry(inner,n),0,0,mouth-depth);
  P.muzzleZ=mouth;P.physicalMuzzleBore={outerRadiusM:collarR,innerRadiusM:inner,depthM:depth,rimProjectionM:0};
}

/** The CV9035 DK's Danish Army registration plate, black with white figures and the small yellow emblem at its end, on
 *  the nose's upper plate left of centre (the Holstebro photograph's "75.177"). */
function addCv9035DkPlates(P: TankBuilderPort): void {
  // (the C gate: its figures' square seat on the nose's upright face, which ends at 1.13 under the glacis; at 1.05 its top
  // stood clear of the glacis's slope and showed the sky from below the bow)
  P.addEquipment('hullDark',box(.52,.12,.012),.38,.96,3.236);
  P.decal('hull','stencilWhite','75.145',.32,[.43,.96,3.244],0);
  P.decal('hull','mlc','',.07,[.17,.96,3.244],0);
}

/** The CV90 Mk IV (release 265: `danish` builds the CV9035 DK on it, profiles/denmark.ts; the owner 2026-10-30: "the
 *  cv9035 should be based on the cv90 mk 4"): the 35 mm in place of the 50 mm, no missile launcher (the Danish CV90s
 *  carry none) and the Danish plate. `hullOnly` (release 269, off by default: the Lvkv 9040, profiles/lvkv9040.ts; the
 *  owner 2026-11-03: "also based the lvkv 9040 on the correct cv9040 mk 4 hull") draws the hull and running gear alone,
 *  the rigs at the Mk IV's stations, for another turret on its ring. */
export function buildCv90MkivX(P: TankBuilderPort, kit: { readonly danish?: boolean, readonly hullOnly?: boolean } = {}): void {
  // Measured fixed armor extends the shadow silhouette; omit small fittings.
  P.additionalShadowSources = {
    hull: ['hullExternalArmor', 'hullHatch'],
    turret: ['turretHatch'],
  };
  P.hullG.position.set(0,0,0); P.turretG.position.set(-.035,1.55,-.60);
  P.gunG.position.set(.207, .294, 1.30);
  buildCv90Hull(P,kit.danish);
  buildCv90RunningGear(P);
  if(kit.hullOnly)return;
  const px=P.turretG.position.x,py=P.turretG.position.y,pz=P.turretG.position.z;
  buildCv90TurretArmor(P,py,pz);
  buildCv90CrewHatch(P,px,py,pz);
  if(kit.danish)buildCv9035DkRoofSights(P);else buildCv90RoofSights(P,px,py,pz);
  if(kit.danish){
    optic(P,-.282,2.407,.25,.488,.245,.377);
    buildCv9035DkCannon(P);
    addCv9035DkPlates(P);
    addCv9035DkNose(P);
    if(P.geometryReceipt)P.gunG.userData.cv9035DkReceipt=Object.freeze({
      host:'cv90_mk4',mainGunCaliberMm:35,muzzleZ:P.muzzleZ,missileLauncher:false,registrationPlate:'75.145',
    });
  }else{
    buildCv90MissileCanisters(P);
    buildCv90Cannon(P);
  }
  preserveSourceStudyGunMountAppearance(P);
  P.topY=2.82-py;
  P.hullG.userData.xRebuild={candidate:kit.danish?'cv9035dk':'cv90_mk4',independent:true,sourceLocalOnly:true,datumVersion:1};
}
