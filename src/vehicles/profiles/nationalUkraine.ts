// Ukrainian hull packages fitted to the native T-72B3M and T-72B3 hull cores and running gear under the Hetman's and the
// Sich's donor turrets (ukraineDonorTurretKit.ts). (national-realism-280: the Zoria, the last cast concept turret here,
// moved onto the fleet T-80U's own turret and hull, zoriaDonorKit.ts.)
import * as THREE from 'three';
import { KIT } from './kit.ts';
import { sectionSolid } from './sectionSolid.ts';
import { beamBetween } from './measuredPrimitives.ts';
import { glacisEraCassette } from './modernizationFittings.ts';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import { ukrainianSkirtEra } from './nationalUkraineProtection.ts';
import type { NationalModernizationConfig } from '../nationalModernizationConfig.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';

const { box, cylY, cylZ, torus } = KIT;

/** Real first-hit height, so stock rests on each retained native surface. */
function surfaceY(P:TankBuilderPort,owner:'hull'|'turret',x:number,z:number,armor=false):number {
  const ray=new THREE.Raycaster(new THREE.Vector3(x,5,z),new THREE.Vector3(0,-1,0),0,10);
  const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  let height=-Infinity;
  P.forEachBucketPart(armor?[owner,`${owner}ExternalArmor`]:[owner],g=>{
    if(armor&&Object.hasOwn(g.userData,'eraHitFaceVertexStarts'))return;
    const mesh=new THREE.Mesh(g,material);mesh.updateMatrixWorld(true);
    const hit=ray.intersectObject(mesh)[0];if(hit)height=Math.max(height,hit.point.y);
  });
  material.dispose();
  if(!Number.isFinite(height))throw new Error(`${P.spec.id}: missing native ${owner} seat at ${x},${z}`);
  return height;
}

type ArmorRow=readonly [z:number,inner:number,outer:number,bottom:number,top:number];

/** Closed, chamfered armor housing. Mirrored contours keep outward winding. */
function sideHousing(side:number,rows:readonly ArmorRow[]):THREE.BufferGeometry {
  return sectionSolid(rows.map(([z,inner,outer,bottom,top])=>{
    const ring:[number,number][]=[
      [inner,bottom],[outer-.045,bottom],[outer,bottom+.045],
      [outer,top-.045],[outer-.045,top],[inner,top],
    ];
    if(side<0){for(const p of ring)p[0]*=-1;ring.reverse();}
    return {z,ring};
  }));
}

/** ERA goes onto the new permanent receiving stock, never the buried dome.
 * The stock-only list excludes earlier tiles, so every cassette has a seat. */
function sichHullRails(P:TankBuilderPort):void {
  for(const side of [-1,1]) {
    P.addEquipment('hullDetail',box(.026,.026,3.82),side*2.19,1.36,-.15);
    for(const z of [-1.85,-.37,1.11])P.addEquipment('hullDetail',box(.15,.022,.033),side*2.12,1.36,z);
  }
}

/** The hull half of the Hetman and Sich packages, unchanged beneath their donor
 * turrets (nationalDonorTurret.ts): skirts, glacis cassettes, rails, lamps and
 * deck fittings in the same order the cast-turret builds emitted them. */
export function ukrainianDonorHull(P:TankBuilderPort,c:NationalModernizationConfig):void {
  if(c.model===1){
    skirtPackage(P,c,7);
    glacisTiles(P,[2.15,2.59,3.04],.63,.55,.33);
  }else if(c.model===2){
    skirtPackage(P,c,6);
    // The T-72B3 donor gun sits lower and further forward than the cast concept's: the glacis rows start past the
    // roof break, clear of its full depression (the first row stood on the flat roof under the barrel).
    glacisTiles(P,[2.15,2.55,2.92],.61,.52,.30);
    sichHullRails(P);
  }else throw new Error(`${c.id}: no donor-turret hull package`);
  hullEquipment(P,c);
}

/** A permanent carrier backs each removable face. Chamfered front/rear
 * returns wrap toward (but never inside) x=1.89, keeping the wheel bays open
 * and the donor's curved front fenders exposed inboard of the modern armor. */
function skirtPackage(P:TankBuilderPort,c:NationalModernizationConfig,count:number):void {
  shoulderPanels(P,c);
  const span=4.88,step=span/count,back=1.92,outer=c.model===0?2.09:c.model===1?2.12:2.10;
  const front=c.model===1?3.40:c.model===0?3.07:3.17,rear=c.model===1?-3.07:-3.10;
  for(const side of [-1,1]){
    // One longitudinal load rail joins every armor segment and corner return.
    P.addExternalArmor('hull',box(.105,.105,5.13),side*(back+.025),1.36,0);
    // Sich's field skirt keeps separate removable segments. Short folded
    // lap caps bridge their upper joints all the way across the ERA carrier,
    // overlapping the load rail and both adjacent panel tops for support.
    if(c.model===2)for(let i=1;i<count;i++){
      const joint=-span/2+i*step;
      P.addExternalArmor('hull',sectionSolid(([
        [-.115,1.354,1.388],[-.065,1.398,1.438],
        [.065,1.398,1.438],[.115,1.354,1.388],
      ] as const).map(([dz,low,high])=>{
        const ring:[number,number][]=[[1.95,low],[outer+.075,low],[outer+.075,high],[1.95,high]];
        if(side<0){for(const p of ring)p[0]*=-1;ring.reverse();}
        return {z:joint+dz,ring};
      })));
    }
    for(let i=0;i<count;i++) {
      const z=-span/2+(i+.5)*step,seat=surfaceY(P,'hull',side*1.67,z);
      P.addEquipment('hullDetail',beamBetween([side*1.62,seat+.021,z],[side*(back+.035),seat+.021,z],.027,10));
      const drop=Math.max(.07,seat-1.35);
      P.addEquipment('hullDetail',box(.052,drop,.17),side*(back+.035),seat-drop/2+.021,z);
      const lower=c.model===2?.81:.76,top=1.415;
      P.addExternalArmor('hull',sideHousing(side,[
        [z-step/2+.026,back,outer-.023,lower+.075,top-.045],
        [z-step/2+.10,back,outer,lower,top],
        [z+step/2-.10,back,outer,lower,top],
        [z+step/2-.026,back,outer-.023,lower+.075,top-.045],
      ]));
      ukrainianSkirtEra(P,side,z,step,outer);
      P.addEquipment('hullDetail',cylZ(.023,.16,10),side*(outer-.015),1.415,z);
    }
    P.addExternalArmor('hull',sideHousing(side,[
      [rear,1.89,2.005,1.00,1.30],[rear+.27,1.91,outer,.90,1.395],
      [-2.37,1.92,outer,.80,1.415],
    ]));
    P.addExternalArmor('hull',sideHousing(side,[
      [2.37,1.92,outer,.80,1.415],[front-.27,1.91,outer,.94,1.395],
      [front,1.89,2.005,1.05,1.31],
    ]));
    // Hinge strips show that the shaped end returns and armored main bank
    // belong to one supported assembly, without bridging across the tracks.
    for(const z of [-2.39,2.39])P.addEquipment('hullDetail',box(.038,.43,.068),side*(outer+.008),1.13,z);
  }
}

/** Closed connecting shoulders overlap the native thin fender along their
 * inner edge and the thick permanent skirt carrier along their outer edge.
 * Their authored stations follow every relevant donor fender fold; they never
 * extend downward through the moving track corridor. */
function shoulderPanels(P:TankBuilderPort,c:NationalModernizationConfig):void {
  const outer=c.model===0?2.09:c.model===1?2.12:2.10;
  const rear=c.model===1?-3.07:-3.10,front=c.model===1?3.40:c.model===0?3.07:3.17;
  const zs=c.model===0?[rear,-2.86,-2.83,-2.40,-2.37,-1.20,.60,2.37,2.40,2.80,2.90,front]:
    c.model===1?[rear,-2.80,-2.37,1.65,2.37,2.70,3.06,3.08,3.13,3.23,front]:
    [rear,-2.96,-2.83,-2.76,-2.37,-1.89,.395,1.70,2.37,2.50,2.90,3.08,front];
  for(const side of [-1,1]){
    const inner=c.model===0?1.687:c.model===1?1.729:side<0?1.7555:1.7763;
    const sections=zs.map(z=>{
      const fenderY=surfaceY(P,'hull',side*inner,z);
      let out=outer,carrierY=1.415;
      if(z<rear+.27){const t=(z-rear)/.27;out=2.005+(outer-2.005)*t;carrierY=1.30+.095*t;}
      else if(z<-2.37)carrierY=1.395+.020*(z-(rear+.27))/(-2.37-rear-.27);
      else if(z>front-.27){const t=(z-(front-.27))/.27;out=outer+(2.005-outer)*t;carrierY=1.395-.085*t;}
      else if(z>2.37)carrierY=1.415-.020*(z-2.37)/(front-.27-2.37);
      const ring:[number,number][]=[
        [inner,fenderY-.007],[out-.025,carrierY-.027],
        [out-.025,carrierY+.028],[inner,fenderY+.034],
      ];
      if(side<0){for(const p of ring)p[0]*=-1;ring.reverse();}
      return {z,ring};
    });
    P.addExternalArmor('hull',sectionSolid(sections,{sideQuadDiagonal:side<0?'bd':'ac'}));
    // Shallow seams and fastening strips sit on top of the fitted shoulder.
    for(const z of [-2.15,-.55,1.10,2.18]){
      const y=surfaceY(P,'hull',side*inner,z)+.035;
      P.addEquipment('hullDetail',beamBetween([side*(inner+.01),y,z],[side*(outer-.05),1.447,z],.012,8));
    }
  }
}

/** Four finite feet follow the permanent body, making each level tray a real
 * installation instead of a floating box. ERA is excluded from these seats. */
function glacisTiles(P:TankBuilderPort,zs:readonly number[],x:number,w:number,d:number):void {
  for(const side of [-1,1])for(const z of zs)for(const dx of [-w*.255,w*.255])glacisEraCassette(P,
    `glacis_era_${side<0?'L':'R'}`,side*x+dx,z,[w*.455,.074,d]);
}

function hullEquipment(P:TankBuilderPort,c:NationalModernizationConfig):void {
  const engineZ=c.model===0?-2.31:c.model===1?-2.38:-2.34;
  for(const x of [-.47,.47]) {
    const y=surfaceY(P,'hull',x,engineZ);
    P.addEquipment('hullDetail',box(.80,.021,.67),x,y+.008,engineZ);
    for(let i=0;i<9;i++)P.addEquipment('hullDark',box(.69,.005,.027),x,y+.022,engineZ-.27+i*.067);
  }
  const driverZ=c.model===0?1.45:1.43,hy=surfaceY(P,'hull',0,driverZ);
  P.addHatch('hull',box(.53,.026,.39),0,hy+.009,driverZ);
  P.addEquipment('hullDark',box(.27,.026,.05),0,hy+.037,driverZ+.11);
  for(const side of [-1,1]) {
    const x=side*.84,z=c.model===1?2.80:2.61,y=surfaceY(P,'hull',x,z);
    P.addEquipment('hullDetail',cylY(.055,.076,.12,12),x,y+.05,z);
    P.addEquipment('hullDetail',markVehicleNightLens(cylZ(.071,.077,16),'headlight'),x,y+.13,z+.025);
    for(const dx of [-.10,.10])P.addEquipment('hullDetail',beamBetween([x+dx,y-.005,z-.03],[x+dx,y+.21,z+.10],.009));
    P.addEquipment('hullDetail',beamBetween([x-.10,y+.21,z+.10],[x+.10,y+.21,z+.10],.009));
    const rearZ=-3.13,ry=surfaceY(P,'hull',side*.67,rearZ);
    P.addEquipment('hullDetail',box(.15,.10,.16),side*.67,ry-.06,rearZ-.025);
    P.addEquipment('hullDetail',torus(.064,.021,14,6),side*.67,ry-.06,rearZ-.11);
  }
}

