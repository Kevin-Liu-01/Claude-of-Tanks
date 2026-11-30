// national-realism-280 (owner 2026-11-30: "redesign the bars m, bulat m, bastion m, and zoria to look more realistic"):
// the three Russian concepts on their base vehicles' own turrets and complete hulls (nationalDonorTurrets.ts nativeHull),
// each with the field kit the lane's gap table read off Wikimedia Commons photographs (lane notes, national-realism-280):
//  - Bars-M, a T-80U with the T-80BVM's kit (T-80BVM_MBT_Army-2022_2022-08-20_2611/2400/2606.jpg, T80BVM_del_2023.png):
//    four sloped Relikt boxes in each cheek's Kontakt-5 seats, Relikt boxes down each turret flank ending at a bar cage
//    round the bustle with a lidded bin, the Sosna-U box in the 1G46's seat, a smoke cluster on a curved arm each side, a
//    louvred sensor box on a rear roof mast, two rows of Relikt boxes on the skirts' armoured panels, slat sections over
//    the skirts' rear run and a slat cage past the hull's rear;
//  - Bulat-M, the T-72B3M (2016) as built, under the 2022 field cope cage: a sloped grille roof on posts with open sides
//    (File:T-72Б3_образца_2016.jpg, 2022-03-10), open round the commander's station;
//  - Bastion-M, the T-72B3 as built, under a field roof on posts covered with a tarpaulin (File:Destruction_of_Russian_tanks
//    _by_Ukrainian_troops_in_Mariupol_(3).jpg), open round the commander's station.
// Every foot is found by a ray on the donor's own steel (or a part this kit laid before it), never on removable ERA, and
// every roof screen stays under the commander's station's barrel and clear of its yaw base.
import * as THREE from 'three';
import {KIT} from './kit.ts';
import {beamBetween,blindTube} from './measuredPrimitives.ts';
import {sectionSolid} from './sectionSolid.ts';
import {eraCassette} from './modernizationFittings.ts';
import {markEraHitFaces,markEraFurniture} from './eraHitFaces.ts';
import {markSmokeTube} from '../vehicleAuxiliaryGeometry.ts';
import {addRearFieldStowage} from './rearFieldStowage.ts';
import {T80U_X_CHEEK_SEATS} from './t80uX.ts';
import {t80uXApronAt,t80uXApronX,T80U_X_APRON_X0,T80U_X_APRON_X1} from './t80uXApron.ts';
import type {NationalModernizationConfig} from '../nationalModernizationConfig.ts';
import type {TankBuilderPort} from '../tankFactoryCore.ts';
import type {TankProfileBuild} from '../tankBuildCooperation.ts';

const {box,cylY}=KIT;
export type V3=readonly[number,number,number];
export type Plan=readonly(readonly[number,number])[];
/** The T-80U X turret frame's origin in the hull frame (the source's yaw datum; its parts are authored against it). */
export const T80U_YAW:V3=[0,1.55158,.0718698169];

// ------------------------------------------------------------------------------------------------------------ seating --

/** Ray targets: the owner's permanent stock in these buckets (removable ERA left out), in the owner's frame. */
export function stockMeshes(P:TankBuilderPort,buckets:readonly string[]):{meshes:THREE.Mesh[];dispose:()=>void}{
  const mat=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),meshes:THREE.Mesh[]=[];
  P.forEachBucketPart([...buckets],g=>{
    if(Object.hasOwn(g.userData,'eraHitFaceVertexStarts'))return;
    const m=new THREE.Mesh(g,mat);m.updateMatrixWorld(true);meshes.push(m);
  });
  return {meshes,dispose:()=>mat.dispose()};
}
const ray=new THREE.Raycaster();
/** The highest surface under (x, z), or throws: a fitting is never left standing on nothing. */
export function surfaceY(meshes:readonly THREE.Mesh[],x:number,z:number,what:string):number{
  ray.set(new THREE.Vector3(x,6,z),new THREE.Vector3(0,-1,0));ray.far=12;
  const h=ray.intersectObjects([...meshes],false)[0];
  if(!h)throw new Error(`${what}: no seat under ${x.toFixed(3)}, ${z.toFixed(3)}`);
  return h.point.y;
}
/** The outermost surface |x| on one side at (y, z), or null. */
export function surfaceX(meshes:readonly THREE.Mesh[],side:number,y:number,z:number):number|null{
  ray.set(new THREE.Vector3(side*6,y,z),new THREE.Vector3(-side,0,0));ray.far=12;
  const h=ray.intersectObjects([...meshes],false)[0];
  return h?Math.abs(h.point.x):null;
}

// ------------------------------------------------------------------------------------------------- plan arithmetic --

/** The segments of the line `axis` = c inside the polygon `outer` and outside the polygon `hole`. */
export function lineSegments(outer:Plan,hole:Plan|null,axis:'x'|'z',c:number):[number,number][]{
  const cuts=(poly:Plan)=>{
    const out:number[]=[];
    for(let i=0;i<poly.length;i++){
      const a=poly[i],b=poly[(i+1)%poly.length];
      const [ca,cb,ta,tb]=axis==='x'?[a[0],b[0],a[1],b[1]]:[a[1],b[1],a[0],b[0]];
      if((ca<=c&&cb>c)||(cb<=c&&ca>c))out.push(ta+(tb-ta)*(c-ca)/(cb-ca));
    }
    return out.sort((p,q)=>p-q);
  };
  const o=cuts(outer),h=hole?cuts(hole):[];
  const spans:[number,number][]=[];
  for(let i=0;i+1<o.length;i+=2)spans.push([o[i],o[i+1]]);
  for(let i=0;i+1<h.length;i+=2){
    const [h0,h1]=[h[i],h[i+1]];
    for(let k=spans.length-1;k>=0;k--){
      const [s0,s1]=spans[k];if(h1<=s0||h0>=s1)continue;
      spans.splice(k,1,...([[s0,h0],[h1,s1]] as [number,number][]).filter(([p,q])=>q-p>.02));
    }
  }
  return spans;
}

// --------------------------------------------------------------------------------------------------- roof screens --

export interface RoofScreen {
  /** The screen's outline and the opening left round the commander's station (turret frame, x z). */
  outer:Plan; hole:Plan|null;
  /** The frame's height at (x, z). */
  y:(x:number,z:number)=>number;
  /** Plan seats of the posts (each stands on the turret's own steel under it). */
  posts:Plan;
  fill:'grille'|'tarp'|'none';
  /** The grille's pitch (m). */
  pitch?:number;
  /** The frame tubes' draw: welded steel (default), or open lattice where a dock's bearers rest on the frame. */
  frameBucket?:'turretDetail'|'turretOpenLattice';
}
/** Field roof screens over the turret: a tube frame on posts, filled with a welded grille (the 2022 cope cage) or a
 * tarpaulin, or left bare for a net laid over it. Returns the frame's posts and edges for the receipts. */
export function addRoofScreen(P:TankBuilderPort,s:RoofScreen):{posts:V3[]}{
  const stock=stockMeshes(P,['turret','turretDetail','turretCupola','turretHatch','turretEquipment','turretExternalArmor']);
  const posts:V3[]=[];
  const tube=(a:V3,b:V3,r:number,bucket='turretDetail')=>P.addEquipment(bucket,beamBetween(a,b,r,8));
  try{
    for(const ring of [s.outer,...(s.hole?[s.hole]:[])])for(let i=0;i<ring.length;i++){
      const [ax,az]=ring[i],[bx,bz]=ring[(i+1)%ring.length];
      tube([ax,s.y(ax,az),az],[bx,s.y(bx,bz),bz],.022,s.frameBucket);
    }
    for(const [x,z] of s.posts){
      const foot=surfaceY(stock.meshes,x,z,`${P.spec.id} roof screen post`),top=s.y(x,z);
      P.addEquipment('turretDetail',box(.10,.022,.10),x,foot+.006,z);
      tube([x,foot+.01,z],[x,top,z],.024);
      posts.push([x,foot,z]);
    }
  }finally{stock.dispose();}
  if(s.fill==='grille'){
    const pitch=s.pitch??.16,xs=s.outer.map(p=>p[0]),zs=s.outer.map(p=>p[1]);
    for(let x=Math.min(...xs)+pitch/2;x<Math.max(...xs);x+=pitch)for(const [z0,z1] of lineSegments(s.outer,s.hole,'x',x))
      P.addEquipment('turretOpenLattice',beamBetween([x,s.y(x,z0),z0],[x,s.y(x,z1),z1],.008,6));
    for(let z=Math.min(...zs)+pitch/2;z<Math.max(...zs);z+=pitch)for(const [x0,x1] of lineSegments(s.outer,s.hole,'z',z))
      P.addEquipment('turretOpenLattice',beamBetween([x0,s.y(x0,z),z],[x1,s.y(x1,z),z],.008,6));
  }else if(s.fill==='tarp'){
    // the sheet lies on the frame (its plan's own triangulation; the opening a hole in it), with a drooping hem
    const shape=new THREE.Shape(s.outer.map(([x,z])=>new THREE.Vector2(x,-z)));
    if(s.hole)shape.holes.push(new THREE.Path(s.hole.map(([x,z])=>new THREE.Vector2(x,-z))));
    const sheet=new THREE.ShapeGeometry(shape,1);
    const pos=sheet.attributes.position;
    for(let i=0;i<pos.count;i++){const x=pos.getX(i),z=-pos.getY(i);pos.setXYZ(i,x,s.y(x,z)+.026,z);}
    sheet.computeVertexNormals();
    const under=sheet.clone();const ip=under.attributes.position;
    for(let i=0;i<ip.count;i++)ip.setY(i,ip.getY(i)-.012);
    under.setIndex([...(under.index?.array??[])].reverse());under.computeVertexNormals();
    P.addEquipment('turretCloth',sheet);P.addEquipment('turretCloth',under);
    for(const ring of [s.outer])for(let i=0;i<ring.length;i++){
      const [ax,az]=ring[i],[bx,bz]=ring[(i+1)%ring.length],len=Math.hypot(bx-ax,bz-az);
      if(len<.25)continue;
      const hem=box(len,.14,.01);
      hem.rotateY(-Math.atan2(bz-az,bx-ax));
      const mx=(ax+bx)/2,mz=(az+bz)/2;
      P.addEquipment('turretCloth',hem,mx,(s.y(ax,az)+s.y(bx,bz))/2-.045,mz);
    }
  }
  return {posts};
}

// ----------------------------------------------------------------------------------------------------- slat screens --

/** A bar-armour screen: flat vertical bars at `pitch` between a top and a bottom rail run through `path` ([x, z] plan
 * points, each with its own bottom and top), in the owner's frame. */
export function addSlatScreen(P:TankBuilderPort,owner:'hull'|'turret',path:readonly(readonly[x:number,z:number,y0:number,y1:number])[],
  pitch=.09):void{
  const bucket=owner==='hull'?'hullDetail':'turretDetail';
  for(let i=0;i+1<path.length;i++){
    const [ax,az,a0,a1]=path[i],[bx,bz,b0,b1]=path[i+1],len=Math.hypot(bx-ax,bz-az),yaw=Math.atan2(bx-ax,bz-az);
    P.addEquipment(bucket,beamBetween([ax,a0,az],[bx,b0,bz],.014,6));
    P.addEquipment(bucket,beamBetween([ax,a1,az],[bx,b1,bz],.014,6));
    const n=Math.max(1,Math.round(len/pitch));
    for(let k=i===0?0:1;k<=n;k++){
      const t=k/n,x=ax+(bx-ax)*t,z=az+(bz-az)*t,y0=a0+(b0-a0)*t,y1=a1+(b1-a1)*t;
      P.addEquipment(bucket,box(.010,y1-y0,.045),x,(y0+y1)/2,z,0,yaw+Math.PI/2);
    }
  }
}

// ----------------------------------------------------------------------------------------------------------- Bars-M --

/** Turret-frame point from a T-80U X hull-frame authored point. */
const tf=(x:number,y:number,z:number):V3=>[x-T80U_YAW[0],y-T80U_YAW[1],z-T80U_YAW[2]];

/** B1: a sloped Relikt box in each of the cheek Kontakt-5's seats: deeper at the front than the K-5 wedge it replaces
 * (front top 0.08 m under the back's, not falling to the casting's foot), its bolted lid on its top. */
function barsCheekRelikt(P:TankBuilderPort):void{
  for(const [side,x,z,w,depth,yaw,high] of T80U_X_CHEEK_SEATS){
    const half=w/2-.016,back=high+.025,front=high-.085,base=1.566;
    const g=sectionSolid([
      {z:-depth/2,ring:[[-half,base],[half,base],[half,back],[-half,back]]},
      {z:depth/2,ring:[[-half,base],[half,base],[half,front],[-half,front]]},
    ]);
    const lid=box(w*.80,.012,Math.hypot(depth,back-front)*.86).rotateX(Math.atan2(back-front,depth));
    lid.translate(0,(back+front)/2+.008,0);
    P.addEquipment('turretDetail',box(w*.9,.040,depth*.85),x,1.551-T80U_YAW[1],z-T80U_YAW[2],0,yaw);
    P.destructibleCluster(`turret_era_${side<0?'L':'R'}`,()=>{
      P.addExternalArmor('turret',markEraHitFaces(g,[0,1,0]),x,-T80U_YAW[1],z-T80U_YAW[2],0,yaw);
      P.addExternalArmor('turret',markEraFurniture(lid),x,-T80U_YAW[1],z-T80U_YAW[2],0,yaw);
    });
  }
}

/** B2: five Relikt boxes down each turret flank behind the cheeks (the casting's side at y 0.18 found by a ray, each box
 * turned to the side's run), then the bar cage round the bustle and its lidded bin. */
function barsFlankRelikt(P:TankBuilderPort,cast:readonly THREE.Mesh[]):void{
  for(const side of [-1,1])for(const z of [-.12,-.34,-.56,-.78,-.98]){
    const at=(zz:number)=>surfaceX(cast,side,.18,zz);
    const x=at(z),xa=at(z-.08),xb=at(z+.08);
    if(x===null||xa===null||xb===null)throw new Error(`${P.spec.id}: no turret flank at ${z}`);
    const yaw=Math.atan2(side*(xb-xa),.16);
    eraCassette(P,'turret',`turret_era_${side<0?'L':'R'}`,[side*(x+.078),.19,z],[.14,.30,.20],[0,yaw,0]);
    P.addEquipment('turretDetail',box(.05,.05,.16),side*(x+.004),.19,z,0,yaw);
  }
  // the bar cage: from the last flank box round the rear rack (the snorkel's side plates, x .982 at z -1.54) to the back
  for(const side of [-1,1]){
    const path=[[side*1.17,-1.08,.07,.50],[side*1.13,-1.55,.07,.52],[side*1.02,-2.04,.07,.52],[0,-2.10,.07,.52]] as const;
    addSlatScreen(P,'turret',path);
    // two brackets a side: from the casting's flank and from the rear rack's side plate out to the cage
    for(const [z,cage] of [[-1.08,1.17],[-1.54,1.13]] as const){
      const inner=z<-1.3?.982:(surfaceX(cast,side,.30,z)??1.0);
      P.addEquipment('turretDetail',beamBetween([side*inner,.30,z],[side*cage,.30,z],.016,8));
    }
  }
  const bin=[0,.21,-1.89] as const;
  P.addEquipment('turretDetail',box(1.10,.25,.26),...bin);
  P.addEquipment('turretDark',box(1.12,.018,.28),bin[0],bin[1]+.134,bin[2]);
  for(const x of [-.40,.40])P.addEquipment('turretDetail',box(.025,.06,.27),x,bin[1]+.11,bin[2]);
  for(const x of [-.52,.52])P.addEquipment('turretDetail',beamBetween([x,bin[1]-.12,bin[2]-.13],[x,.07,-2.08],.014,6));
}

/** B3: the Sosna-U sight's armoured box in the 1G46's seat, left of the gun ahead of the gunner's hatch: door-fronted,
 * its window behind two doors. */
function barsSosna(P:TankBuilderPort,cast:readonly THREE.Mesh[]):void{
  const [x,,z]=tf(.733,0,.2645),base=surfaceY(cast,x,z,`${P.spec.id} Sosna-U`)-.01,h=.40,w=.37,d=.44;
  P.addModuleVisual('optics','turretDetail',box(w,h,d),x,base+h/2,z);
  P.addModuleVisual('optics','turretDetail',box(w+.03,.025,d+.02),x,base+h+.012,z);
  for(const dx of [-w/4,w/4])P.addModuleVisual('optics','turretDark',box(w/2-.012,h*.62,.016),x+dx,base+h*.52,z+d/2+.008);
  P.addModuleVisual('optics','turretGlass',box(w*.55,.10,.008),x,base+h*.55,z+d/2+.018);
  for(const dx of [-w/2-.01,w/2+.01])P.addEquipment('turretDetail',box(.02,.04,.05),x+dx,base+h*.52,z+d/2-.03);
}

/** B4: a smoke cluster of four tubes on a curved arm each side, and the louvred sensor box on its mast at the rear roof. */
function barsSmokeAndMast(P:TankBuilderPort,cast:readonly THREE.Mesh[]):void{
  for(const side of [-1,1]){
    const fx=side*.80,fz=-.80,foot=surfaceY(cast,fx,fz,`${P.spec.id} smoke arm`);
    const elbow:V3=[side*.95,foot+.18,-.86],head:V3=[side*1.04,foot+.26,-.74];
    P.addEquipment('turretDetail',box(.12,.022,.12),fx,foot+.006,fz);
    P.addEquipment('turretDetail',beamBetween([fx,foot+.01,fz],elbow,.024,8));
    P.addEquipment('turretDetail',beamBetween(elbow,head,.024,8));
    P.addEquipment('turretDetail',box(.20,.16,.06),head[0],head[1],head[2],-.5,side*.5);
    for(const [dx,dy] of [[-.05,-.04],[.05,-.04],[-.05,.05],[.05,.05]] as const)
      P.addEquipment('turretDark',markSmokeTube(blindTube(.041,.029,.25,.09,12),[0,0,1],true),
        head[0]+dx*Math.cos(side*.5),head[1]+dy,head[2]+.09-dx*Math.sin(side*.5),-.55,side*.5);
  }
  const mx=.40,mz=-1.10,foot=surfaceY(cast,mx,mz,`${P.spec.id} sensor mast`);
  P.addEquipment('turretDetail',cylY(.05,.05,.03,12),mx,foot+.012,mz);
  P.addEquipment('turretDetail',cylY(.025,.025,.42,10),mx,foot+.22,mz);
  P.addEquipment('turretDetail',box(.20,.15,.14),mx,foot+.50,mz);
  for(let i=0;i<4;i++)P.addEquipment('turretDark',box(.17,.010,.008),mx,foot+.45+i*.03,mz+.074);
}

/** B5: Relikt boxes in two rows on the skirts' five armoured panels, slat sections over their two rear sheets, and a slat
 * cage on brackets past the hull's rear. */
function barsHullKit(P:TankBuilderPort):void{
  const lean=Math.atan2(T80U_X_APRON_X1-T80U_X_APRON_X0,.66);
  for(const side of [-1,1]){
    const cols=7,z0=-1.10,z1=2.80,step=(z1-z0)/cols;
    for(let i=0;i<cols;i++){
      const z=z0+(i+.5)*step,{top}=t80uXApronAt(z);
      for(const [yc,h] of [[top-.175,.30],[top-.495,.30]] as const){
        const x=t80uXApronX(z,yc)+.012+.040;
        eraCassette(P,'hull',`skirt_era_${side<0?'L':'R'}`,[side*x,yc,z],[.07,h,step-.035],[0,0,side*lean]);
      }
      P.addEquipment('hullDetail',box(.05,.03,step-.02),side*(t80uXApronX(z,top-.01)+.035),top-.005,z);
    }
    const rear:[number,number,number,number][]=[];
    for(const z of [-2.86,-2.45,-1.85,-1.16]){const {top,foot}=t80uXApronAt(z);rear.push([side*(T80U_X_APRON_X1+.06),z,foot+.05,top-.03]);}
    addSlatScreen(P,'hull',rear);
    // the screen's bottom frame is a flat bar out to the apron's foot (x 1.80), so no slit shows between them from above;
    // its last run reaches the first Relikt column (z -1.10)
    for(let i=0;i+1<rear.length;i++){
      const [,az,a0]=rear[i],[,bz0,b0]=rear[i+1],bz=i+2===rear.length?-1.08:bz0,len=bz-az;
      P.addEquipment('hullDetail',box(.08,.010,len+.02),side*(T80U_X_APRON_X1+.025),(a0+b0)/2,(az+bz)/2,-Math.atan2(b0-a0,len),0,0);
    }
    for(const z of [-2.70,-1.95,-1.25]){
      const {top}=t80uXApronAt(z);
      P.addEquipment('hullDetail',beamBetween([side*(t80uXApronX(z,top-.05)+.01),top-.05,z],[side*(T80U_X_APRON_X1+.06),top-.05,z],.014,6));
    }
  }
  // the stern cage hangs from the drum cradles' tips (x .179/.542 either side, z -3.516) and the rear plate
  addSlatScreen(P,'hull',[[-1.62,-3.74,.86,1.42],[1.62,-3.74,.86,1.42]]);
  for(const x of [-1.36,1.36]){
    P.addEquipment('hullDetail',beamBetween([x,1.36,-3.51],[x,1.36,-3.74],.016,8));
    P.addEquipment('hullDetail',beamBetween([x*.45,1.22,-3.38],[x*.45,1.10,-3.74],.016,8));
  }
  // a sheet shelf on the two lower brackets between the drums, from the stern plate's edge to the cage: the stern's
  // centre has no drum, so without it the ground shows between the stern and the cage from above
  const run=-3.38-(-3.74),fall=1.22-1.10,len=Math.hypot(run,fall)+.04;
  P.addEquipment('hullDetail',box(1.26,.010,len),0,(1.22+1.10)/2+.016+.005,(-3.38-3.74)/2,-Math.atan2(fall,run),0,0);
}

function barsM(P:TankBuilderPort):void{
  const stock=stockMeshes(P,['turret']);
  try{barsCheekRelikt(P);barsFlankRelikt(P,stock.meshes);barsSosna(P,stock.meshes);barsSmokeAndMast(P,stock.meshes);}
  finally{stock.dispose();}
  barsHullKit(P);
}

// ------------------------------------------------------------------------------------------------------ drone docks --

/** The drone docks' landing plates (turret frame: x, plate top, z, width, depth), each outside its commander's station's
 * muzzle circle (the old docks lay on roofs the new stations sweep): the Bars-M's over the snorkel on its rear rack, the
 * Bulat-M's on the rear of its cage's grille, the Bastion-M's on its tarpaulin roof's rear frame. Each is a flat steel
 * plate on legs to what is under it (tools/mission-attachment-geometry.mjs WELDED_SUPPORT_PATCHES reads these). */
export const RUSSIA_DOCK_LANDINGS={
  t80u_bars_m:[0,.62,-1.54,.40,.34],
  t72b3m_bulat_m:[.70,1.43,-1.75,.40,.34],
  t72b3_bastion_m:[.55,1.33,-1.20,.40,.34],
} as const;
function dockLanding(P:TankBuilderPort,id:keyof typeof RUSSIA_DOCK_LANDINGS):void{
  const [x,top,z,w,d]=RUSSIA_DOCK_LANDINGS[id],t=.016;
  const stock=stockMeshes(P,['turret','turretDetail','turretOpenLattice','turretCloth','turretExternalArmor']);
  try{
    for(const sx of [-1,1])for(const sz of [-1,1]){
      const px=x+sx*(w/2-.05),pz=z+sz*(d/2-.05),foot=surfaceY(stock.meshes,px,pz,`${P.spec.id} dock landing leg`);
      if(foot>top-t)throw new Error(`${P.spec.id}: dock landing leg stands over its plate`);
      if(top-t-foot>.004)P.addEquipment('turretDetail',box(.03,top-t-foot+.006,.03),px,(top-t+foot)/2-.003,pz);
    }
  }finally{stock.dispose();}
  P.addExternalArmor('turret',box(w,t,d),x,top-t/2,z);
}

// ---------------------------------------------------------------------------------------------- Bulat-M, Bastion-M --

/** U3: the 2022 cope cage on the T-72B3M turret: a welded grille sloping down to the brow (1.16 at the front edge, 6 cm
 * over the tallest roof sight as the 2022's flat deck stands, to 1.34 at the bustle, under the 30 mm cannon's depressed
 * sweep), on eight posts, open round the commander's hatch and the 30 mm station's whole sweep (x -1.45..-0.10,
 * z -1.00..0.62; the 2022's opening for its Kord is 0.18 m narrower). */
export const BULAT_M_CAGE:Omit<RoofScreen,'fill'>={
  outer:[[1.30,.70],[1.55,0],[1.55,-.75],[1.25,-1.20],[.90,-1.95],[-.90,-1.95],[-1.25,-1.20],[-1.55,-.75],[-1.55,0],[-1.30,.70]],
  hole:[[-1.45,.62],[-.10,.62],[-.10,-1.00],[-1.45,-1.00]],
  y:(_x,z)=>1.16+(.70-z)*.18/2.65,
  posts:[[1.15,.55],[1.40,-.40],[1.20,-1.00],[.70,-1.65],[-.75,-1.62],[-1.20,-1.10],[-.10,-1.00],[-.10,.60]],
};
/** T3: the Bastion-M's field roof on the T-72B3 turret: a tarpaulin over a tube frame on posts, falling to the brow, open
 * round the commander's raised cupola ring and its remote station (x -1.30..-0.12, z -1.10..0.12). */
export const BASTION_M_ROOF:Omit<RoofScreen,'fill'>={
  outer:[[1.15,.85],[1.45,.10],[1.40,-.80],[1.00,-1.40],[-1.00,-1.40],[-1.40,-.80],[-1.45,.10],[-1.15,.85]],
  hole:[[-1.30,.12],[-.12,.12],[-.12,-1.10],[-1.30,-1.10]],
  y:(x,z)=>1.06+(.85-z)*.18/2.25+.04*(1-Math.abs(x)/1.45),
  posts:[[1.00,.70],[1.00,-.50],[.60,-1.10],[-.60,-1.10],[-.12,-1.10],[-.12,.12],[-1.00,.70]],
};

export function* buildRussiaDonorKit(P:TankBuilderPort,c:NationalModernizationConfig):TankProfileBuild {
  if(c.id==='t80u_bars_m')barsM(P);
  else if(c.id==='t72b3m_bulat_m'){addRoofScreen(P,{...BULAT_M_CAGE,fill:'grille'});addRearFieldStowage(P,false);}
  else if(c.id==='t72b3_bastion_m')addRoofScreen(P,{...BASTION_M_ROOF,fill:'tarp'});
  else throw new Error(`${c.id}: not a Russian national concept`);
  dockLanding(P,c.id);
  P.turretG.userData.nationalRealismKit=c.id;
  yield 'russian-kit';
}
