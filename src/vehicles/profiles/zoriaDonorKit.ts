// national-realism-280 (owner 2026-11-30: "redesign the bars m, bulat m, bastion m, and zoria to look more realistic"):
// the T-80U Zoria on the fleet T-80U's own turret and complete hull (nationalDonorTurrets.ts nativeHull) with a Ukrainian
// kit. Its ERA is Nizh as photographed on the T-64BM Bulat (File:BM_«Bulat»_in_Kyiv.jpg: flat-topped angular boxes
// wrapping the turret front and sides, chevron rows across the glacis), applied to a T-80 hull: no photograph shows this
// vehicle; the Ukrainian ERA is the concept's premise (Main's ruling, 2026-11-30). From the Ukrainian T-80BVs of 2016-24
// (File:Ukrainian_T-80BV_MBT.jpg, File:Tank_T-80_Ukraine.jpg): a row of small bricks along each skirt's top and an overhead
// screen on posts under camouflage netting. Kept from the old concept: the Bureviy 12.7 mm cradle on the commander's
// cupola (fitDonorTurret), the drone receiver (missionAttachmentReceiver.ts, now on the screen's +x strip, out of the cradle's
// muzzle circle),
// and the owner's 2026-10-24 floodlight by the gun, which is the T-80U's own searchlight drum left of the gun, lensed.
import * as THREE from 'three';
import {KIT} from './kit.ts';
import {sectionSolid} from './sectionSolid.ts';
import {beamBetween} from './measuredPrimitives.ts';
import {eraCassette} from './modernizationFittings.ts';
import {markEraHitFaces,markEraFurniture} from './eraHitFaces.ts';
import {markVehicleNightLens} from '../vehicleNightLighting.ts';
import {k1} from './t80Marks.ts';
import {T80U_X_CHEEK_SEATS} from './t80uX.ts';
import {t80uXApronAt,t80uXApronX,T80U_X_APRON_X0,T80U_X_APRON_X1} from './t80uXApron.ts';
import {addMissionAttachmentReceiver,MISSION_RECEIVER_SEATS} from '../missionAttachmentReceiver.ts';
import {addVehicleGhillieSuit,type GhillieConfig} from '../ghillieSuit.ts';
import {addRoofScreen,stockMeshes,surfaceX,T80U_YAW,type RoofScreen} from './russiaDonorTurretKit.ts';
import type {NationalModernizationConfig} from '../nationalModernizationConfig.ts';
import type {TankBuilderPort} from '../tankFactoryCore.ts';
import type {TankProfileBuild} from '../tankBuildCooperation.ts';

const {box,cylZ}=KIT;
const NIZH_TOP=1.905;

/** Z1: a flat-topped Nizh box in each of the cheek Kontakt-5's seats, its top level with its neighbours' and its front top
 * edge chamfered, the boxes 32 mm apart. */
function nizhCheeks(P:TankBuilderPort):void{
  for(const [side,x,z,w,depth,yaw] of T80U_X_CHEEK_SEATS){
    const half=w/2-.016,base=1.566,ring=(top:number)=>[[-half,base],[half,base],[half,top],[-half,top]] as [number,number][];
    const g=sectionSolid([{z:-depth/2,ring:ring(NIZH_TOP)},{z:depth/2-.07,ring:ring(NIZH_TOP)},{z:depth/2,ring:ring(NIZH_TOP-.075)}]);
    P.addEquipment('turretDetail',box(w*.9,.040,depth*.85),x,1.551-T80U_YAW[1],z-T80U_YAW[2],0,yaw);
    P.destructibleCluster(`turret_era_${side<0?'L':'R'}`,()=>{
      P.addExternalArmor('turret',markEraHitFaces(g,[0,1,0]),x,-T80U_YAW[1],z-T80U_YAW[2],0,yaw);
      P.addExternalArmor('turret',markEraFurniture(box(w*.78,.010,depth*.70)),x,NIZH_TOP-T80U_YAW[1]+.005,z-T80U_YAW[2]-.04,0,yaw);
    });
  }
}

/** Z1: three flat Nizh boxes down each turret flank, turned to the casting's run (its side found by a ray at y 0.18). */
function nizhFlanks(P:TankBuilderPort,cast:readonly THREE.Mesh[]):void{
  for(const side of [-1,1])for(const z of [-.20,-.50,-.80]){
    const x=surfaceX(cast,side,.18,z),xa=surfaceX(cast,side,.18,z-.10),xb=surfaceX(cast,side,.18,z+.10);
    if(x===null||xa===null||xb===null)throw new Error(`${P.spec.id}: no turret flank at ${z}`);
    const yaw=Math.atan2(side*(xb-xa),.20);
    eraCassette(P,'turret',`turret_era_${side<0?'L':'R'}`,[side*(x+.088),.19,z],[.16,.34,.28],[0,yaw,0]);
    P.addEquipment('turretDetail',box(.05,.05,.22),side*(x+.006),.19,z,0,yaw);
  }
}

/** Z2: Nizh plates in three chevron rows across the upper glacis, each pair's apex forward on the centre line, seated on
 * the glacis steel (found by a ray) and clear of the lamps and the splash strip. */
function nizhGlacis(P:TankBuilderPort):void{
  const stock=stockMeshes(P,['hull']),ray=new THREE.Raycaster(),a=.32,len=.60,width=.19,T=.075;
  try{for(const side of [-1,1])for(const zc of [2.02,2.24,2.46]){
    const xc=side*.40;
    ray.set(new THREE.Vector3(xc,5,zc),new THREE.Vector3(0,-1,0));
    const hit=ray.intersectObjects(stock.meshes,false)[0];
    if(!hit?.face)throw new Error(`${P.spec.id}: no glacis under ${xc}, ${zc}`);
    const n=hit.face.normal.clone();if(n.y<0)n.negate();
    const plan=new THREE.Vector3(side*Math.cos(a),0,-Math.sin(a)),u=plan.sub(n.clone().multiplyScalar(plan.dot(n))).normalize();
    const v=new THREE.Vector3().crossVectors(u,n);
    const basis=new THREE.Matrix4().makeBasis(u,n,v);
    const c=hit.point.clone().addScaledVector(n,T/2-.004);
    const g=box(len,T,width).applyMatrix4(basis),lid=box(len*.9,.010,width*.8).translate(0,T/2+.004,0).applyMatrix4(basis);
    P.destructibleCluster(`glacis_era_${side<0?'L':'R'}`,()=>{
      P.addExternalArmor('hull',markEraHitFaces(g,[n.x,n.y,n.z]),c.x,c.y,c.z);
      P.addExternalArmor('hull',markEraFurniture(lid),c.x,c.y,c.z);
    });
  }}finally{stock.dispose();}
}

/** Z3: a row of twelve small bricks (the fleet's Kontakt-1 container) along each skirt's top, on its five armoured panels,
 * leaning with the apron. */
function skirtBricks(P:TankBuilderPort):void{
  const lean=Math.atan2(T80U_X_APRON_X1-T80U_X_APRON_X0,.66);
  for(const side of [-1,1])for(let i=0;i<12;i++){
    const z=-1.06+i*.32,{top}=t80uXApronAt(z),y=top-.10;
    k1(P,`skirt_era_${side<0?'L':'R'}`,'hull',[side*(t80uXApronX(z,y)+.012),y,z],side*Math.PI/2,-lean);
  }
}

/** Z4: the overhead screen on posts over the turret, open round the commander's cupola and its station (clear of the
 * Bureviy cradle's whole sweep), level at the old
 * roof-cage wing's height (1.04), with a lattice strip on its +x side (outside the station's muzzle circle) where the
 * drone receiver's bearers rest: a tie at x 1.30 and cross rows between the strip's rails at 0.98 and 1.62. */
export const ZORIA_SCREEN:Omit<RoofScreen,'fill'>={
  outer:[[1.10,1.00],[1.62,.30],[1.62,-.72],[1.12,-1.25],[-1.12,-1.25],[-1.62,-.72],[-1.62,.30],[-1.10,1.00]],
  hole:[[-1.15,.40],[.02,.40],[.02,-1.05],[-1.15,-1.05]],
  y:()=>1.04,
  posts:[[1.00,.70],[1.00,-.60],[.60,-1.12],[-.60,-1.12],[-1.15,.40],[.02,.40],[.02,-1.05],[-1.00,.70]],
};
function screen(P:TankBuilderPort):void{
  // its frame is lattice: the drone receiver's bearers rest on the strip's outer rail (missionAttachmentReceiver.ts)
  addRoofScreen(P,{...ZORIA_SCREEN,fill:'none',frameBucket:'turretOpenLattice'});
  const bar=(a:readonly[number,number,number],b:readonly[number,number,number],r=.010)=>P.addEquipment('turretOpenLattice',beamBetween(a,b,r,8));
  bar([.98,1.04,-.95],[.98,1.04,.34],.019);
  bar([1.30,1.04,-.95],[1.30,1.04,.34],.019);
  for(let z=-.82;z<.34;z+=.145)bar([.98,1.04,z],[1.62,1.04,z],.008);
  // two fore-and-aft rows; the one at x -.40 stops at the station's opening (its roof gun sweeps it)
  bar([.40,1.04,-1.25],[.40,1.04,1.0],.008);
  bar([-.40,1.04,-1.25],[-.40,1.04,-1.05],.008);bar([-.40,1.04,.40],[-.40,1.04,1.0],.008);
}

/** The netting over the screen (a field net at its height), open over the cupola's opening and the drone's dock. */
function screenNet():GhillieConfig{
  // the dock's opening clears the receiver's bearers (0.67 m across, missionAttachmentReceiver.ts) and the drone's cradle
  // and airframe (0.34 x 0.32) by 0.06-0.10 m
  const seat=MISSION_RECEIVER_SEATS.t80u_zoria,hx=.40,hz=.27,dock=[[seat.x-hx,seat.z+hz],[seat.x+hx,seat.z+hz],[seat.x+hx,seat.z-hz],[seat.x-hx,seat.z-hz]] as const;
  return {id:'t80u_zoria',seed:8460,style:'leafy',density:1.8,leafScale:.8,boughShare:.42,light:0x6d7e48,dark:0x31482d,
    netColor:'rgba(38,53,30,0.83)',
    turret:{top:[{x0:-1.62,x1:1.62,z0:-1.25,z1:1.00,nx:33,nz:23,yAt:()=>1.068,seed:151,garnishRiseM:.12,
      // it rests on the screen's rails and bars (the turret probe reads them) instead of sagging through them, as a roof-cage
      // wing's net does (ghillieSuit.ts cageWingCloths, FITTED_GAP_M)
      restOnProbeM:.007,outline:ZORIA_SCREEN.outer,holes:[ZORIA_SCREEN.hole!,dock]}]},
  } as GhillieConfig;
}

/** The T-80U's own searchlight drum left of the gun (t80uX.ts roofEquipment: r .1935 at .5355, 1.756, 1.439), lensed. */
function searchlightLens(P:TankBuilderPort):void{
  const [x,y,z]=[.5355-T80U_YAW[0],1.756-T80U_YAW[1],1.439-T80U_YAW[2]+.078];
  P.addEquipment('turretDark',cylZ(.188,.012,24),x,y,z);
  P.addEquipment('turretGlass',markVehicleNightLens(cylZ(.163,.006,24),'headlight',{searchlight:true}),x,y,z+.008);
}

export function* buildZoriaDonorKit(P:TankBuilderPort,c:NationalModernizationConfig):TankProfileBuild {
  if(c.id!=='t80u_zoria')throw new Error(`${c.id}: not the Zoria`);
  const stock=stockMeshes(P,['turret']);
  try{nizhCheeks(P);nizhFlanks(P,stock.meshes);}finally{stock.dispose();}
  nizhGlacis(P);skirtBricks(P);searchlightLens(P);
  yield 'ukrainian-kit';
  screen(P);
  addMissionAttachmentReceiver(P,'t80u_zoria');
  addVehicleGhillieSuit(P,screenNet());
  P.turretG.userData.nationalRealismKit=c.id;
}
