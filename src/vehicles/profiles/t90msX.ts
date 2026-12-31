import { beginAuxiliaryStation } from './auxiliaryStation.ts';
import { antennaPart } from './antennaPart.ts';
import { markSmokeTube } from '../vehicleAuxiliaryGeometry.ts';
// Independent T-90MS Tagil X source-scalar construction. No existing vehicle
// builder, source mesh, texture, vertex table, or source rig is used at runtime.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {markVehicleNightLens} from '../vehicleNightLighting.ts';
import {KIT} from './kit.ts';
import {sectionSolid} from './sectionSolid.ts';
import {boxSections,castSections,roofSheet,beamBetween,blindTube} from './measuredPrimitives.ts';
import {markEraHitFaces,markEraFurniture} from './eraHitFaces.ts';
import {sourceMachineGun} from './sourceMachineGun.ts';
import {armouredCase,bolts,liftingEye,ringPoints,roofHatch,serviceHatch,sightWindow} from './remoteGunStation.ts';
import {bevelled,cutPlate,turnedX,type XY,type XYZ} from './stationHardware.ts';
import {bucketSink,stationSink} from './stationSlots.ts';
import {sweptTube} from '../accessoryPrimitives.ts';
import {T90MS_X_SOURCE_DATUMS} from '../t90msXArmor.ts';
import {addT90MSGunBase} from './t90msXGunBase.ts';
import {addT90MSAntennaSeat} from './t90msXMast.ts';
import {addT90MSSideAssembly} from './t90msXSideAssembly.ts';
import {addT90MSOpticalHead} from './t90msXOpticalHead.ts';
import {addT90MSRearCradles,addT90MSRearCase,addT90MSRearFenderCourses} from './t90msXHullEnds.ts';
import {addT90MSHullCages} from './t90msXHullCages.ts';
import {addT90BowGuard,toothedRubberStrip,type BowGuardStation} from './t90AwXFenders.ts';
import {glacisEraContainers,type GlacisEraBand} from './t90AwXDetails.ts';
import type {TankBuilderPort} from '../tankFactoryCore.ts';
import {addShtoraEyes} from './shtora.ts';
import { libraryStationGun } from './libraryRoofMg.ts';
const T90MS_X_DATUMS=T90MS_X_SOURCE_DATUMS;
const YAW=T90MS_X_DATUMS.turretPivot,GUN=T90MS_X_DATUMS.trunnion;
const {box,cylX,cylZ,torus}=KIT;
const cylY=(r:number,h:number,n=28)=>KIT.cylY(r,r,h,n);
function top(P:TankBuilderPort,bucket:string,g:THREE.BufferGeometry,x:number,y:number,z:number):void{
  P.addEquipment(bucket,g,x-YAW[0],y-YAW[1],z-YAW[2]);
}
function hull(P:TankBuilderPort):void{
  P.add('hull',boxSections([
    [-3.18265,1.035,1.19,1.175],[-3.1,1.035,1.349,1.13245],[-2.9,1.035,1.4766,.74485],[-2.7,1.035,1.55057,.52653],
    [-2.5,1.035,1.54594,.48482],[-2.3,1.033,1.54131,.53893],[-2.1,1.032,1.47474,.59420],[-1.9,1.0426,1.50474,.59587],
    [-1.5,1.0657,1.50340,.56008],[-1.3,1.0655,1.48533,.5186],[-1.1,1.0654,1.4941,.57243],[-.9,1.0652,1.495,.57261],
    [.9,1.0608,1.496,.57087],[1.3,1.0567,1.496,.5728],[1.5,1.0546,1.459,.55867],[1.9,1.052,1.43104,.52231],
    [2.3,1.047,1.25740,.52246],[2.5,1.043,1.17075,.52432],[2.7,1.0317,1.0841,.54593],
    [2.9,1.0216,.99746,.62666],[3.1,1.0115,.91081,.76988],[3.18265,1.007,.875,.86],
  ]));
  P.add('hull',cylY(1.24025,.053,48),-.00095,1.519,.118);
  for(const side of [-1,1])fenders(P,side);
}
// The source fender's top line (z, top, underside).
const FENDER:readonly(readonly[number,number,number])[]=[[-1.00495,1.515,1.287],[0,1.505,1.287],[1,1.469,1.287],[2,1.409,1.286],
  [2.8,1.351,1.267],[3.10,1.307,1.237],[3.30,1.256,1.210],[3.50,1.135,1.101],[3.67675,.809,.777]];
const fenderTop=(z:number):number=>{
  for(let i=1;i<FENDER.length;i++)if(z<=FENDER[i][0]){const[a,ya]=FENDER[i-1],[b,yb]=FENDER[i];return ya+(yb-ya)*(z-a)/(b-a);}
  return FENDER[FENDER.length-1][1];
};
// 267 (S1; the 266 critics: "the bow mudguards read as oversized wedges jutting forward over the tracks"): the shoulder
// fender ends with the side screens (z 2.985), its underside rising there to a 14 mm edge, and the bow guard ahead of it
// is sheet steel (t90AwXFenders addT90BowGuard): a 12 mm shelf with a turned lip, a hinge where the line breaks down at
// z 3.31, and a 10 mm toe flap on the source line to its 3.677 tip, narrowing to the source's nose (its sections: x
// 1.02-1.78 at z 3.5, 1.07-1.55 at 3.6, 1.10-1.28 at 3.65), never further forward or wider than the 266 guard.
const MS_SHOULDER_END=2.985;
const MS_TOE:readonly BowGuardStation[]=[[3.314,.956,1.792,fenderTop(3.314),.002,.030,.040],[3.42,.962,1.790,fenderTop(3.42),.006,.045,.035],
  [3.52,1.000,1.770,fenderTop(3.52),.018,.07,.030],[3.60,1.050,1.690,fenderTop(3.60),.025,.075,.025],
  [3.65,1.090,1.580,fenderTop(3.65),.02,.055,.020],[3.67675,1.140,1.440,fenderTop(3.67675),.01,.03,.015]];
function fenders(P:TankBuilderPort,side:number):void{
  addT90MSRearFenderCourses(P,side);
  const l=Math.min(side*.956,side*1.792),r=Math.max(side*.956,side*1.792);
  const rows=[...FENDER.filter(([z])=>z<=2.8),[MS_SHOULDER_END,fenderTop(MS_SHOULDER_END),fenderTop(MS_SHOULDER_END)-.014] as const];
  P.addMudguard('t90ms-x-source-fender','hull',sectionSolid(rows.map(([z,t,b])=>({z,ring:[[l,b],[r,b],[r,t-.007],[l,t]]}))));
  addT90BowGuard(P,side,'t90ms-x-bow-guard',[[MS_SHOULDER_END,0,.004],[3.10,0,.012],[3.20,.002,.02],[3.302,.004,.03]]
    .map(([z,fi,fo])=>[z,.956,1.792,fenderTop(z),fi,fo,.045] as const),MS_TOE,[[1.01,1.24],[1.30,1.52],[1.58,1.75]]);
  // The hanging curtain is a separate narrow sheet, not a filled side wall. 267 (S3; the 266 critics: "flat hems"):
  // each is cut into four trapezoid teeth between V notches 80 mm deep along its foot (t90AwXFenders toothedRubberStrip);
  // its 21 mm sheet, outer face (x 1.7765) and corners stay, which the spaced-armour recipe reads (sourceXSovietAuxArmor.ts).
  for(const[z,d]of [[-.669,.67],[-.001,.655],[.662,.650],[1.328,.655],[1.999,.661],[2.659,.634]]){
    const a=z-(d-.005)/2,b=z+(d-.005)/2;
    P.addMudguard('t90ms-x-lower-curtain','hullRubber',toothedRubberStrip(a,b,.719,.282,.08,(b-a)/4,.035,.021).translate(side*1.766,0,0));
    P.addEquipment('hullDetail',box(.02,.022,d-.012),side*1.766,.763,z);
  }
}
function runningGear(P:TankBuilderPort):void{
  // Source left axles are ~76 mm aft of right axles. Actual road stations use
  // the measured side arrays; the unchanged belt course uses pair midpoints.
  // owner 2026-09-22 ("standardize our wheels across NATIONS"): the road-wheel face is the Russia nation construction
  // (T-90 donor, nationWheelSets.ts), fitted by the running-gear builder into this hull's own wheel envelope.
  P.gear=KIT.buildRunningGear(P,{style:'rubber',trackPattern:'soviet-single-pin',wheelR:.3884,wheelY:.4485,wheelW:.4206,
    wheelZs:[-1.7806,-.9404,-.08855,.76255,1.6144,2.46025],
    wheelZsLeftM:[-1.81590002775,-.97714999318,-.12659997866,.72445000755,1.57635003328,2.42254996300],
    wheelZsRightM:[-1.74285000563,-.90240001678,-.05049999041,.80055001006,1.65250003338,2.49795007706],
    xc:1.437,trackW:.4876,trackTh:.030, // Russian X track standard 2026-09-12: band .030, pad .036, web .018
    idler:{z:3.14985,y:.87725,r:.26365,trackR:.250},sprocket:{z:-2.49745,y:.8275,r:.3627,trackR:.343},
    // FSP-03 2026-09-25 (owner: rollers wherever the real vehicle has them): the T-72/T-90 family carries three
    // return rollers per side (FAS T-72 entry; the source `support wheels` node, docs/references/tanks/t90a_x.md);
    // the 2026-09-23 rollerless reading is reversed and the source-measured stations return byte-for-byte.
    rollers:[{z:-1.5043,y:1.07865,r:.12335},{z:.1704,y:1.07865,r:.12335},{z:1.8357,y:1.07865,r:.12335}],rollerR:.12335,
    returnRollerWidthM:.0982,returnRollerInsetM:.103,topY:1.214,botY:.039,arms:true,coveredTop:true,paintedEnds:true,
    sprocketDepthScale:.82,idlerDepthScale:.82,linkPitchM:.138,
    trackShoeDimensions:{padHeight:.036,grouserHeight:.010,webHeight:.018,hornHeight:.040,pinRadius:.009,pinCentreY:0},
  });
}
// 267 (S3; the 266 critics: "the glacis armour reads flat"): the glacis Relikt as rows of welded containers over the
// source's two cover stations (t90AwXDetails glacisEraContainers), each band on the plate its 266 slab lay on (24 and
// 22 mm under that slab's face, the lower one with its knee at z 2.933): three rows of three a side above, two below.
const msGlacisEra=(side:number):readonly GlacisEraBand[]=>{
  const x0=side<0?.0104:-.008,x1=side<0?.8972:.878;
  return [{z0:2.024,z1:2.711,x0,x1,plate:[[2.024,1.409],[2.711,1.076]],rows:3,cols:3,h0:.030,h1:.046},
    {z0:2.6893,z1:3.1924,x0,x1,plate:[[2.6893,1.18764],[2.933,1.021],[3.1924,.83054]],rows:2,cols:3,h0:.028,h1:.040}];
};
function glacis(P:TankBuilderPort):void{
  for(const side of [-1,1]){
    P.destructibleCluster(`glacis_era_${side<0?'L':'R'}`,()=>{
      for(const band of msGlacisEra(side)){
        const {cover,bolts}=glacisEraContainers(side,band,P.q);
        P.addExternalArmor('hull',markEraHitFaces(cover,[0,1,0]));
        if(P.q)P.addExternalArmor('hull',markEraFurniture(bolts));
      }
      // 2026-10-19 (owner float sweep): the lower lugs stood 20 mm over the nose sheet (y 1.15); seated 2 mm in. 267: on
      // the lower band's first-row containers, which stand 14 mm over the 266 sheet there.
      for(const x of [side*.13,side*.72])P.addExternalArmor('hull',markEraFurniture(box(.068,.029,.090).rotateX(.53)),x,1.146,2.843);
    });
    P.addEquipment('hullDetail',markVehicleNightLens(cylZ(.066,.11,24),'headlight'),side*.774,1.108,2.858);
    for(const dx of [-.093,.093])P.addEquipment('hullDetail',beamBetween([side*.774+dx,1.015,2.874],[side*.774+dx,1.245,2.730],.008));
  }
  P.addEquipment('hullDetail',cylY(.294,.038,32).scale(1,1,.83),-.056,1.494,1.609);
}
/** 267 (S3; the 266 critics: "the side skirts read as plain slabs"): one Relikt container of a skirt screen, a closed
 * box from the screen's backing out to the 266 cover's 13 mm face, 10 mm chamfers round its face (square
 * ends at low quality). */
function skirtContainer(side:number,inner:number,face:number,y0:number,y1:number,a:number,b:number,fine:boolean):THREE.BufferGeometry{
  const c=.010,ring=(inset:number):Array<readonly[number,number]>=>{
    const pts:Array<readonly[number,number]>=[[inner,y0+inset],[face-c-inset,y0+inset],[face-inset,y0+c+inset],[face-inset,y1-c-inset],
      [face-c-inset,y1-inset],[inner,y1-inset]];
    return side<0?pts.map(([x,y])=>[-x,y] as const).reverse():pts;
  };
  return sectionSolid(fine?[{z:a,ring:ring(c)},{z:a+c,ring:ring(0)},{z:b-c,ring:ring(0)},{z:b,ring:ring(c)}]:[{z:a,ring:ring(0)},{z:b,ring:ring(0)}]);
}
function skirts(P:TankBuilderPort):void{
  for(const side of [-1,1])for(const[z,d]of [[-.67086,.6536],[-.00331,.6557],[.66249,.6498],[1.32764,.6547],[1.99864,.6613],[2.65939,.6344]]){
    const x=side<0?-1.78658:1.78406,t=z>2.5?1.36644:1.43438;
    P.addEquipment('hullDetail',box(.025,t-.763,d-.007),x-side*.035,(t+.763)/2,z);
    // the containers run from the backing's face (12.5 mm off its centre) to the old cover's outer face, the source's
    // plan width (30 mm past it read 19.5 % over the source's plan at its outer station: geometry gate, 267); two bolt
    // heads (high quality) hold each lid at its outer corners and go with it
    const inner=Math.abs(x)-.035+.0125,face=Math.abs(x)+.0065,a=z-(d-.003)/2,b=z+(d-.003)/2;
    P.destructibleCluster(`skirt_era_${side<0?'L':'R'}`,()=>{
      for(const[y0,y1]of [[1.139,t],[.7595,1.0597]]){
        P.addExternalArmor('hull',markEraHitFaces(skirtContainer(side,inner,face,y0,y1,a,b,P.q),[side,0,0]));
        if(P.q)P.addExternalArmor('hull',markEraFurniture(KIT.mergeAll([a+.045,b-.045].map(zz=>
          box(.010,.022,.022).translate(side*(face+.003),y0>1.1?y1-.035:y0+.035,zz)))));
      }
    });
  }
}
function engineDeck(P:TankBuilderPort):void{
  // 2026-10-19 (owner float sweep): the two grille sheets stood 15 mm over the falling deck; each is dropped onto it.
  for(const x of [-.47,.47])P.snapGroup('t90ms-deck-grille',()=>{
    P.addEquipment('hullDetail',roofSheet([[-2.76,x-.439,x+.439,1.570,1.570],[-2.168,x-.439,x+.439,1.553,1.553]],.014));
    for(let i=0;i<16;i++)P.addEquipment('hullDark',box(.85,.007,.014),x,1.572-i*.001,-2.736+i*.036);
  },{reachM:.05,mode:'down'});
  P.addEquipment('hullDetail',box(1.847,.029,.659),-.009,1.518,-1.67);
  for(const[x,z,w,d,y,p]of [[-1.36,-.41,.53,1.07,1.514,.02],
    [-1.36,.72,.53,1.09,1.478,.041],[-1.36,1.93,.53,.88,1.419,.063],[1.417,-.604,.291,.974,1.516,.022],
    [1.462,.87,.254,1.092,1.472,.041],[1.385,2.062,.335,.780,1.410,.066],[1.326,-1.6485,.507,1.037,1.517,.01]]){
    P.addEquipment('hullDetail',box(w,.027,d).rotateX(p),x,y,z);
    // 2026-10-19 (owner float sweep): the tread ribs kept the plate's mid height, so on pitched plates the forward rib
    // stood 18-22 mm proud and the aft one sank in; each now follows the plate's pitch, 1 mm into its face.
    for(const dz of [-d*.40,d*.40])P.addEquipment('hullDetail',box(w*.86,.013,.024).rotateX(p),x,y+.019-dz*Math.tan(p),z+dz);
  }
  // 2026-10-19 (owner float sweep): the two louvre boxes stood 73 mm off the falling stern deck; each is seated on it.
  for(const x of [-.18135,.5563])P.snapGroup('t90ms-stern-louvre',()=>P.addEquipment('hullDetail',box(.696,.090,.1816).rotateX(.37),x,1.57665,-3.04885),{reachM:.09});
}
function rearAndHullCages(P:TankBuilderPort):void{
  P.addEquipment('hullDetail',cylX(.105,3.35,28),-.008,1.0115,-3.213);
  addT90MSRearCradles(P);addT90MSRearCase(P);addT90MSHullCages(P);
  for(const side of [-1,1]){
    P.addEquipment('hullDetail',torus(.06,.024,20,8).rotateX(Math.PI/2),side*.967,.94,-3.177);
  }
  const a:readonly(readonly[number,number,number])[]=[[-1.30,1.32,-3.31],[-1.15,.91,-3.34],[-.54,.775,-3.34],[.23,.90,-3.34],[.89,1.315,-3.31]];
  for(let i=0;i<a.length-1;i++)P.addEquipment('hullDark',beamBetween(a[i],a[i+1],.013,12));
}
function turret(P:TankBuilderPort):void{
  const rows:readonly(readonly[number,number,number,number,number])[]=[[-1.59091,.74,.72,2.116,1.62],[-1.5,.7639,.7422,2.11729,1.61939],
    [-1.3,.8273,.8056,2.11751,1.61939],[-1.1,.8902,.8684,2.12097,1.53271],[-.9,.9511,.9294,2.14912,1.49677],
    [-.7,1.012,.9903,2.18559,1.44340],[-.5,1.0748,1.0512,2.18559,1.44339],[-.3,1.1418,1.1205,2.18559,1.44339],
    [-.1,1.2064,1.1886,2.15836,1.44339],[.1,1.2683,1.2546,2.14057,1.44339],[.3,1.3304,1.3196,2.12343,1.44339],
    [.5,1.3933,1.3771,2.10602,1.44339],[.7,1.3911,1.3878,2.08846,1.44339],[.9,1.1819,1.1792,2.07014,1.44339],
    [1.1,.9728,.9706,2.02477,1.47389],[1.2999,.7636,.7630,1.97461,1.51717],[1.38859,.65,.65,1.951,1.54]];
  P.add('turret',sectionSolid(rows.map(([z,l,r,t,b])=>({z:z-YAW[2],ring:[[-l*.95-YAW[0],b-YAW[1]],[r*.95-YAW[0],b-YAW[1]],
    [r-YAW[0],b+.055-YAW[1]],[r-YAW[0],t-.11-YAW[1]],[r-.07-YAW[0],t-YAW[1]],[-l+.07-YAW[0],t-YAW[1]],
    [-l-YAW[0],t-.11-YAW[1]],[-l-YAW[0],b+.055-YAW[1]]]}))));
  P.add('turret',cylY(.9367,.075,48),-.00095-YAW[0],1.48089-YAW[1],.12009-YAW[2]);
}
function cheekModule(P:TankBuilderPort,x:number,y:number,z:number,width:number,yaw:number):void{
  const d=.4466,pitch=Math.acos(.90947);
  P.destructibleCluster(`turret_era_${x<0?'L':'R'}`,()=>{
    P.addExternalArmor('turret',markEraHitFaces(box(width,.047,d),[0,1,0]).rotateX(pitch).rotateY(yaw),x-YAW[0],y-YAW[1],z-YAW[2]);
    // Source lower leaf is a separately pitched 57 mm plate, not a thin
    // inset roof sheet parallel to the upper leaf. Its forward lip reaches
    // the real chevron edge; these scalar stations are independent of any
    // candidate render or camera registration.
    const bottom=markEraHitFaces(box(width,.05702,.47171),[0,-1,0])
      .rotateX(-.530109).translate(0,-.19970,.11223).rotateY(yaw);
    P.addExternalArmor('turret',bottom,x-YAW[0],y-YAW[1],z-YAW[2]);
    if(Math.abs(x)>1||Math.abs(x)<.6){
      // Separate9.9 mm folded closing lip at the lower leaf's leading edge.
      // Its ~60 mm height is normal to that leaf, not a horizontal roof strip.
      const lip=markEraFurniture(box(width+.0012,.0602,.010))
        .rotateX(-.539).translate(Math.sign(x)*.0005,-.07837,.31986).rotateY(yaw);
      P.addExternalArmor('turret',lip,x-YAW[0],y-YAW[1],z-YAW[2]);
    }
  });
  for(const dx of [-width*.49,width*.49]){
    const g=sectionSolid([{z:-.09,ring:[[dx-.004,-.316],[dx+.004,-.316],[dx+.004,.043],[dx-.004,.043]]},
      {z:.203,ring:[[dx-.004,-.149],[dx+.004,-.149],[dx+.004,-.09],[dx-.004,-.09]]}]).rotateY(yaw);
    top(P,'turretDetail',g,x,y,z);
  }
  top(P,'turretDetail',beamBetween([x*.82,1.66,z*.76],[x,y-.22,z-.08],.018),0,0,0);
}
function cheeks(P:TankBuilderPort):void{
  for(const[x,y,z,w,yaw]of [[-1.49283,1.94349,.63886,.2862,-.786],[-1.28556,1.94348,.84644,.28647,-.787],
    [-1.07792,1.94345,1.05429,.28640,-.787],[-.87014,1.94343,1.26224,.28612,-.786],[-.48004,1.94309,1.45986,.1772,0],
    [1.49613,1.94346,.63247,.28630,.786],[1.28843,1.94343,.84039,.28622,.787],[1.08038,1.94350,1.04857,.28622,.787],
    [.87270,1.94345,1.25640,.28620,.786],[.43556,1.94191,1.45030,.28621,0]])cheekModule(P,x,y,z,w,yaw);
  for(const[x,z]of [[-.29,.74],[-.09,.74],[.11,.74],[-.29,.41],[-.09,.41],[.11,.41],[-.29,.06],[-.09,.06],[.11,.06]]){
    // 2026-10-19 (owner float sweep): the forward row stood 18 mm over the roof; it is seated 2 mm in.
    const y=2.18-z*.073-(z>.5?.02:0);
    P.destructibleCluster(`turret_era_${x<0?'L':'R'}`,()=>P.addExternalArmor('turret',markEraHitFaces(box(.19,.042,.308),[0,1,0]).rotateX(.073),x-YAW[0],y-YAW[1],z-YAW[2]));
  }
}
function sideArmor(P:TankBuilderPort):void{
  addT90MSSideAssembly(P);
}
function bustle(P:TankBuilderPort):void{
  // 267: the open bustle basket stays body, not stowage (stowagePart.ts): the print's basket node starts at y 1.81 and
  // matches the build's piece for piece nowhere, so the gate keeps it on both sides.
  top(P,'turretDetail',boxSections([[-2.4092,.61,2.100,1.66],[-2.28,.660,2.1163,1.6292],[-1.70,.66,2.1163,1.675],[-1.5899,.64,2.10,1.70]]),-.0127,0,0);
  top(P,'turretDetail',box(.5082,.0127,.751),-.00955,2.12014,-1.99081);
  top(P,'turretDetail',box(1.5049,.3445,.0957),.0088,1.91174,-2.49616);
  for(const x of [-.24575,.22745])top(P,'turretDetail',box(.0202,.3713,.2929),x,1.93,-2.55966);
  for(const y of [1.84159,1.89494,1.95339,2.00909,2.06449,2.12064])top(P,'turretDetail',box(1.721,.006,.0371),.003,y,-2.91216);
  for(const y of [1.85379,1.90969,1.96569,2.02154,2.07669,2.13284]){
    top(P,'turretDetail',beamBetween([-.86,y,-2.912],[-.998,y,-2.355],.003,8),0,0,0);
    top(P,'turretDetail',beamBetween([.852,y,-2.912],[1.0889,y,-1.7061],.003,8),0,0,0);
  }
  for(const x of [-.85,-.44,0,.44,.85])top(P,'turretDetail',box(.011,.306,.015),x,1.976,-2.906);
  for(const[x,z]of [[-.987,-2.390],[1.071,-1.79],[.970,-2.33]])top(P,'turretDetail',box(.009,.301,.011),x,1.981,z);
  for(const side of [-1,1])top(P,'turretDetail',beamBetween([side*.62,1.70,-2.30],[side*.83,1.83,-2.908],.011),0,0,0);
  top(P,'turretDetail',box(.2466,.2692,.5273),.73315,1.90299,-2.07526);
  // 286 (Main 12-14): the basket had no floor, so nothing could stand in it. Its floor: seven 30 x 5 mm flat bars across
  // the rear bay at the posts' foot (1.823), from the rear wall's bars to the bustle's back plate, on two 20 mm bearers.
  const floor=[...[0,1,2,3,4,5,6].map((i)=>box(1.70,.005,.03).translate(0,1.8255,-2.879+i*.0527)),
    ...[-.6,.6].map((x)=>box(.02,.02,.346).translate(x,1.813,-2.721))];
  top(P,'turretDetail',mergeGeometries(floor,false),.003,0,0);
}
function roofEquipment(P:TankBuilderPort):void{
  P.addCupola('turret',cylY(.4162,.0854,32),-.6981-YAW[0],2.15749-YAW[1],-.28881-YAW[2]);
  top(P,'turretDetail',cylY(.369,.0962,32).scale(1,1,.966),-.69845,2.21759,-.27691);
  // 2026-10-19 (owner float sweep): the cupola's top ring stood 20 mm over its drum; seated 1 mm in.
  top(P,'turretDetail',cylY(.307,.034,8).scale(1,1,.973),-.6997,2.2817,-.29336);
  P.addCupola('turret',cylY(.365,.08,32).scale(1,1,.88),.6966-YAW[0],2.126-YAW[1],-.82061-YAW[2]);
  top(P,'turretDetail',cylY(.353,.027,32).scale(1,1,.88),.6966,2.172,-.82061);
  top(P,'turretDetail',box(.7227,.0376,.4903).rotateY(.20),.4937,2.20149,-.53816);
  top(P,'turretDetail',cylY(.22875,.0523,28),.6922,2.09254,.06639);
  addT90MSOpticalHead(P);
  for(const[x,y,z,w,h,d]of [[-.7893,2.21074,-1.02396,.2739,.1695,.3877],
    [-.5509,2.21269,-1.44001,.4871,.189,.2978],[.3728,2.39604,-1.14116,.1611,.1611,.1143],
    [.2836,2.60454,-1.08261,.2415,.0635,.2568],[.2756,2.81889,-1.07821,.0841,.3066,.1094]])top(P,'turretDetail',box(w,h,d),x,y,z);
  // 2026-10-19 (owner float sweep): the met mast stood 30 mm over the roof and its head 30 mm over its plate; the mast
  // runs down into the roof and a short stem carries the head off the plate. The rear whip stood 416 mm over the bustle stowage with
  // nothing under it; it runs down onto that stowage, 42 mm further forward (top height unchanged).
  top(P,'turretDetail',cylY(.029,.4954,16),.27545,2.37489,-1.07821);
  top(P,'turretDetail',cylY(.02,.04,12),.2756,2.651,-1.07821);
  top(P,'turretDetail',antennaPart(cylY(.01735,.8253,12)),-.7956,2.51954,-2.345);
  antenna(P);
}
function antenna(P:TankBuilderPort):void{
  addT90MSAntennaSeat(P);
  const rows=[[0,0],[.0129,0],[.0185,.0694],[.0115,.1385],[.012,.5989],[.0094,.6042],[.0093,.7922],
    [.0064,.7986],[.0086,.8041],[.0082,1.0165],[.0078,1.2289],[.0074,1.4414],[.007,1.6538],[.0066,1.8662],[.0062,2.0786],[.0058,2.291],[0,2.291]];
  top(P,'turretDetail',antennaPart(new THREE.LatheGeometry(rows.map(([r,h])=>new THREE.Vector2(r,h)),6).rotateY(Math.PI/6)),.55525,2.45610,-1.42175);
}
function aps(P:TankBuilderPort,shtora:boolean):void{
  for(const side of [-1,1]){
    const x=side*.6735;
    top(P,'turretDetail',box(.4431,.4117,.030),x,2.07304,1.65329);
    top(P,'turretDetail',boxSections([[-.17,.1903,.095,-.1344],[-.10,.1903,.1344,-.1344],[.17,.174,.095,-.1344]]),x,2.09509,1.68259);
    top(P,'turretDetail',box(.33,.16,.30).rotateY(side*.785),side*.92,2.06129,1.30144);
    top(P,'turretDetail',beamBetween([side*.78,1.87,1.44],[x,1.984,1.65],.02),0,0,0);
  }
  // owner 2026-09-16 ("add proper shtora eyes to these"): the housings' blank dark faces become the
  // OTShU-1-7 emitter set — housing, ring and red night lens, louvre bars, side plates and bracket —
  // from the shared Shtora vocabulary, seated on the housing fronts (lens face ~1.86, proud of the plate)
  // owner 2026-09-16: "make the t-90ms tagil have blue shtora eyes"
  // 2026-10-30 (t90-family-266): the T-90MS obr. 2011 (t90.ts) keeps the housings blank; the T-90MS carries no Shtora
  if(shtora)addShtoraEyes(P,{x:.6735,y:2.09509-YAW[1],z:1.75-YAW[2],scale:.9,round:true,kit:true,offset:[-YAW[0],0,0],lens:'blue'});
}
/** A vertical round head of radius `r`, `h` tall about y 0, whose front (+z) is cut back to a flat pocket `2a` wide
 * with its floor `floor` ahead of the axis. */
function pocketedHead(r:number,a:number,floor:number,h:number):THREE.BufferGeometry{
  const edge=Math.sqrt(r*r-a*a),from=Math.atan2(edge,-a),to=Math.atan2(edge,a)+Math.PI*2;
  const plan=new THREE.Shape();
  plan.moveTo(-a,edge);
  plan.absarc(0,0,r,from,to,false);
  plan.lineTo(a,floor);plan.lineTo(-a,floor);plan.lineTo(-a,edge);
  // the plan in x, z (shape y is +z) extruded down, then centred on y 0
  return new THREE.ExtrudeGeometry(plan,{depth:h,bevelEnabled:false,curveSegments:14}).rotateX(Math.PI/2).translate(0,h/2,0);
}
function remoteWeapon(P:TankBuilderPort):void{
  const station=beginAuxiliaryStation(P,{name:'t90msRemoteGun',caliberMm:12.7,
    yaw:[-.5514-YAW[0],2.28619-YAW[1],-1.12601-YAW[2]],
    pivot:[-.582-YAW[0],2.86869-YAW[1],-1.52451-YAW[2]],
    muzzle:[-.582-YAW[0],2.91609-YAW[1],-.71541-YAW[2]]});
  // 267 (the accessory-contact receipt: the sight window "touches nothing within 15 mm", 2.3 cm inside the drum): the
  // source station (rays round its yaw axis) is a 434 mm drum to y 2.423 under a 388 mm head to
  // 2.662 whose front carries a pocket 210 mm wide, its floor 124 mm ahead of the axis, under a lip at 156 mm, the dark
  // sight window standing in it. The build ran the drum to the head's top, which buried the window 63 mm deep. The
  // drum stops at the head, the head and lip carry the pocket, and the window stands on its floor (5 mm into it) with
  // its face where it was.
  for(const[y,r,h]of [[2.19559,.2553,.1636],[2.28619,.2881,.0244],[2.30229,.308,.0098],[2.36515,.21715,.1157]])
    top(P,'turretDetail',cylY(r,h,32),-.5514,y,-1.12601);
  top(P,'turretDetail',pocketedHead(.194,.105,.124,.222),-.5514,2.534,-1.12601);
  top(P,'turretDetail',pocketedHead(.194,.105,.156,.017),-.5514,2.6535,-1.12601);
  // roof-guns-292 (Kevin, 2026-12-29/30: the older mounts "a lot more realistic like our other realistic detailed machine
  // gun emplacements ... do the rest"): the drum's bolted race, framed sight window, roof hatch and eyes; the two raked
  // walls as bevelled, bolted plate on a real column and cross-beam, their trunnion shafts into the gun's cradle, a service
  // hatch, and two roof strips either side of the gun's slot (the gun's cover and barrel used to pass through one closed
  // roof); the ammunition case has its lid, latches and chute.
  const q=Boolean(P.q),add=bucketSink((bucket,g,x,y,z)=>top(P,bucket,g,x,y,z),-.5465,0,0,q,true),drum=-1.12601;
  bolts(add,'steel',ringPoints(q?12:7,.264,.26).map(([a,b]):XYZ=>[a-.005,2.3072,drum+b]),'y+',.008,.007);
  sightWindow(add,-.005,2.535,-.996,.158,.176);
  roofHatch(add,q,-.005,2.662,drum-.050,.210,.165);
  for(const s of [-1,1])liftingEye(add,q,s*.130-.005,2.661,drum+.060,.014);
  const wall:XY[]=[[-1.725,2.800],[-1.560,2.395],[-1.535,2.380],[-1.330,2.545],[-1.330,2.985],[-1.550,2.9947],[-1.725,2.900]];
  for(const s of [-1,1]as const){
    const x=s*.1935;
    add('paint',cutPlate(wall,.028,.005),x,0,0);
    bolts(add,'steel',([[-1.695,2.810],[-1.560,2.430],[-1.352,2.600],[-1.352,2.780],[-1.352,2.960],[-1.540,2.965],[-1.700,2.885]]as const)
      .map(([z,y]):XYZ=>[s*.2075,y,z]),s>0?'x+':'x-',.008,.007);
    // the trunnion: a bored cap outside the wall and the shaft to the gun's cradle, 3.6 cm off the walls' middle
    const cap=turnedX([[.050,-.004],[.050,.010],[.036,.015],[.032,.008],[0,.008]],q?16:10),from=s*.1795,to=-.0355+s*.060;
    add('steel',s>0?cap:KIT.xform(cap,0,0,0,0,Math.PI),s*.2075,2.86869,-1.52451);
    bolts(add,'steel',ringPoints(5,.041,.4).map(([a,b]):XYZ=>[s*.2185,2.86869+b,-1.52451+a]),s>0?'x+':'x-',.005,.004);
    add('steel',cylX(.024,Math.abs(from-to)+.008,q?14:9),(from+to)/2,2.86869,-1.52451);
    add('steel',cylX(.036,.014,q?14:9),from-s*.004,2.86869,-1.52451);
    // the wall's roof strip beside the gun's slot, turned down at its edge
    const inner=s<0?-.1175:.0445,outer=s*.2085,w=Math.abs(outer-inner),mid=(inner+outer)/2;
    add('paint',cutPlate([[-1.700,2.895],[-1.552,2.9862],[-1.330,2.9765],[-1.330,2.9935],[-1.548,3.0032],[-1.700,2.9125]],w,.004),mid,0,0);
    add('paint',cutPlate([[-1.690,2.885],[-1.552,2.970],[-1.330,2.960],[-1.330,2.985],[-1.548,2.995],[-1.690,2.910]],.010,.002),inner-s*.004,0,0);
    bolts(add,'steel',[-1.520,-1.435,-1.352].map((z):XYZ=>[outer-s*.020,3.0022-(z+1.548)*.0445,z]),'y+',.007,.006);
  }
  serviceHatch(add,q,1,.2115,2.720,-1.430,.170,.110);
  // the column off the drum's race, the cross-beam under the gun and its two gussets
  armouredCase(add,'paint',{x:-.0392,y:2.44879,z:-1.43366,w:.2251,h:.1328,d:.1015},['z-'],.010);
  // (its foot runs forward over the race into the drum: the column stood 4 cm behind the drum on nothing)
  add('paint',bevelled(.170,.116,.100,.006,.005),-.012,2.3640,-1.3650);
  add('paint',sectionSolid([{z:0,ring:[[-.086,-.054],[.074,-.054],[.074,.054],[-.086,.054]]},{z:.196,ring:[[-.066,-.046],[.054,-.046],[.054,.046],[-.066,.046]]}]).rotateX(-Math.PI/2),0,2.5201,-1.42976);
  add('paint',bevelled(.372,.052,.078,.010,.006),0,2.600,-1.4300);
  for(const s of [-1,1])add('paint',KIT.xform(cutPlate([[0,0],[.090,.0],[.0,.090]],.012),0,0,0,0,s*Math.PI/2),s*.060,2.624,-1.430);
  add('steel',sweptTube([[.060,2.420,-1.486],[.064,2.470,-1.520],[.052,2.590,-1.510],[.030,2.690,-1.480]],.009,5,q?9:6));
  // the ammunition case against the left wall: lid, latches, and the chute into the feedway
  armouredCase(add,'paint',{x:-.1500,y:2.8060,z:-1.37851,w:.066,h:.270,d:.1162},['z+'],.008,false);
  add('paint',bevelled(.074,.022,.126,.005,.004),-.1500,2.9480,-1.37851);
  for(const u of [-.018,.018])add('steel',box(.012,.034,.008),-.150+u,2.930,-1.3185);
  add('steel',bevelled(.040,.030,.084,.006,.005),-.108,2.9300,-1.4300);
  station.mark('yaw');
  const mg=sourceMachineGun(P,YAW);
  // Owner 2026-10-28 ("... show actual machine guns that need to be actual machine guns of current dimensions"): the
  // remote gun is the fleet's Kord construction (libraryRoofMg.ts libraryStationGun) on the station's bore and muzzle,
  // in place of the traced receiver block, cover, rod and side bar.
  libraryStationGun(mg,{cls:'kord',x:-.582,boreY:2.91609,pivotZ:-1.52451,muzzleZ:-.71541});
  // the gun's own steel cradle between the shafts
  const cradle=stationSink(mg,-.582,2.91609,-1.52451,q);
  cradle('steel',bevelled(.112,.014,.300,.003,.003),0,-.072,-.060);
  for(const s of [-1,1])cradle('steel',cutPlate([[-.200,-.076],[.090,-.076],[.090,-.056],[.034,-.044],[.026,-.016],[-.026,-.016],[-.034,-.044],[-.200,-.056]],.010,.002),s*.056,0,0);
  station.attachPitch(mg.finish());
}
function smoke(P:TankBuilderPort):void{
  const stocks:readonly(readonly[number,number,number,number,number,number])[]=[
    [1.372366,2.116363,-.3205,.434555,.230144,.870744],[1.251166,2.11809,-.273902,.274869,.212441,.937718],
    [1.360106,2.035186,-.147401,.203959,.213070,.955511],[1.181948,2.190428,-.387363,.434617,.333542,.836575],
    [1.285071,2.185995,-.44613,.509548,.329313,.794930],[1.385858,2.174387,-.520327,.649890,.313322,.692440],
    [-1.151412,2.130457,-.486438,-.337005,.269541,.902095],[-1.181796,2.056908,-.34493,-.288904,.264787,.920012],
    [-1.291329,2.058032,-.377959,-.375176,.268097,.887337],[-1.399681,2.05905,-.417944,-.451522,.264030,.852301],
    [-1.270919,1.956827,-.294797,-.369531,.285934,.884132],[-1.379696,1.953166,-.343418,-.535409,.273388,.799122],
  ];
  for(const[x,y,z,dx,dy,dz]of stocks){
    const q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),new THREE.Vector3(dx,dy,dz).normalize());
    // 2026-10-19 (owner float sweep): nine tubes and their struts stood 17-75 mm off the cheek stock; each is seated.
    P.snapGroup('t90ms-smoke-tube',()=>{
      top(P,'turretDark',markSmokeTube(blindTube(.0453,.032,.1947,.12,24),[0,0,1],true).applyQuaternion(q),x,y,z);
      top(P,'turretDetail',beamBetween([x*.94,y-.10,z-.09],[x-dx*.075,y-dy*.075,z-dz*.075],.011),0,0,0);
    },{reachM:.08});
  }
}
function mainGun(P:TankBuilderPort):void{
  const tip=T90MS_X_DATUMS.muzzleZ,floor=T90MS_X_DATUMS.boreFloorZ;
  KIT.buildGun(P,{len:floor-GUN[2],r:.078,baseR:.125,sleeve:false,collar:false});
  P.add('gunMount',castSections([[1.21923,.24,.24,1.987,1.579,1.81431],[1.370072,.278,.278,2.00441,1.55981,1.81431],
    [1.50,.20,.20,1.979,1.615,1.81431],[1.64223,.128,.128,1.94231,1.68631,1.81431]],GUN));
  addT90MSGunBase(P);
  // Owner 2026-09-22 ("the point of adding holes instead of carving them into the barrel is that we
  // save on triangles"): the tube is closed at the source tip. Until then it turned into the measured
  // 125 mm bore (radius .0625) down to the source opaque floor 4.99215984344482, a 1.3028 m recess
  // that sat entirely behind the factory's dark mouth disc; the depth stays recorded here, in
  // awSecondWaveGeometry.selftest.mjs (SOURCES.t90ms_tagil.floor) and docs/references/tanks/t90ms_x.source-measurements.json.
  const p=[[0,1.64246],[.1267,1.64246],[.10921,2.20456],[.10034,3.91206],[.11787,3.91206],[.120615,4.84766],
    [.09160,4.84766],[.093205,6.05276],[.086625,6.05276],[.086745,6.18166],[.093375,6.19726],[.093505,tip],[0,tip]];
  P.add('gun',new THREE.LatheGeometry(p.map(([r,z])=>new THREE.Vector2(r,z)),32).rotateX(Math.PI/2),0,0,-GUN[2]);
  // Actual muzzle-reference fixture, correctly recoil-owned, with the measured
  // small open optical stock. It is not an enlarged full muzzle collar.
  P.add('gun',box(.0484,.0222,.038),.0006,.12670,6.11916-GUN[2]);
  P.add('gun',blindTube(.01765,.0119,.020,.014,24),.00075,.11115,6.12866-GUN[2]);
  P.add('gun',box(.065,.041,.030),0,.103,6.079-GUN[2]);
  P.muzzleZ=tip-GUN[2];
}
/** Explicit family derivation: the complete original fixed chassis, without a turret. */
export function buildT90MSXChassis(P:TankBuilderPort):void{
  P.hullG.position.set(0,0,0);
  hull(P);runningGear(P);glacis(P);skirts(P);engineDeck(P);rearAndHullCages(P);
}
function buildT90MSX(P:TankBuilderPort,shtora=true):void{
  P.hullG.position.set(0,0,0);P.turretG.position.set(...YAW);P.gunG.position.set(GUN[0]-YAW[0],GUN[1]-YAW[1],GUN[2]-YAW[2]);
  P.topY=T90MS_X_DATUMS.highestFittingM-YAW[1];
  buildT90MSXChassis(P);turret(P);cheeks(P);sideArmor(P);bustle(P);roofEquipment(P);aps(P,shtora);remoteWeapon(P);smoke(P);mainGun(P);
}
export const T90MS_X_PROFILES={t90ms_tagil:{build:(P:TankBuilderPort):void=>buildT90MSX(P)}} as const;
/** The Tagil build with blank sensor housings, for the T-90MS obr. 2011 (t90.ts). */
export function buildT90MSXWithoutShtora(P:TankBuilderPort):void{buildT90MSX(P,false);}
