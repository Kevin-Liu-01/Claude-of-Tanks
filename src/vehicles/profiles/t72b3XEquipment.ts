// Original analytic equipment from the T-72B3 source's measured planes.
// Scalar case axes and supporting sections, never source topology or textures.
import * as THREE from 'three';
import {KIT} from './kit.ts';
import {sectionSolid,type SectionPoint} from './sectionSolid.ts';
import {roofSheet} from './measuredPrimitives.ts';
import {T72B3_X_SOURCE_DATUMS} from '../t72b3XArmor.ts';
import type {TankBuilderPort} from '../tankFactoryCore.ts';
const SHIFT=.172150015831,YAW=T72B3_X_SOURCE_DATUMS.turretPivot;
const CASE_ANGLE=Math.atan2(.54883,.835934);
function add(P:TankBuilderPort,g:THREE.BufferGeometry,x=0,y=0,z=0,dark=false):void{
  P.addEquipment(dark?'turretDark':'turretDetail',g,x-YAW[0],y-YAW[1],z-YAW[2]);
}
function sight(P:TankBuilderPort,g:THREE.BufferGeometry,x=0,y=0,z=0,dark=false):void{
  P.addModuleVisual('optics',dark?'turretDark':'turretDetail',g,x-YAW[0],y-YAW[1],z-YAW[2]);
}

/** The side case's inner (turret-facing) wall at its lid, u in the case frame at station v. */
const caseInner=(v:number)=>Math.max(1.32672,Math.min(1.41494,1.32672+.28221*(v+.6496),1.32672+.27668*(.3843-v)));
function caseSection(v:number,side:number):readonly SectionPoint[]{
  // Intersections of the measured inner approach, outer vertical wall, and
  // chamfer planes. The lower outer wall slopes inward, leaving turret air.
  const inner=caseInner(v);
  const outer=Math.min(1.73557,1.55555+1.29643*(v+.7287),1.55633+1.327745*(.46321-v));
  const lowOuter=Math.min(1.5563,outer-.0003),shoulder=1.6165+Math.max(.0005,outer-1.5563)*1.8140;
  const ring:Array<SectionPoint>=[[inner+.04982,1.6165],[lowOuter,1.6165],[outer,shoulder],[outer,2.0467],[inner,2.0467]];
  return side>0?ring:ring.map(([u,y])=>[-u,y] as const).reverse();
}
function sideCase(P:TankBuilderPort,side:number):void{
  const stations=[-.728,-.6496,-.58984,-.337,-.01,.06543,.3282,.3843,.462];
  const g=sectionSolid(stations.map(v=>({z:v,ring:caseSection(v,side)}))).rotateY(side*CASE_ANGLE);
  add(P,g,side>0?-.0007:0,0,SHIFT);
  // The lid is a small separate yawed plate, not a full bounding-box roof.
  for(const [u,v,w,d]of [[1.574225,-.277232,.26406,.64104],[1.540834,.247482,.22350,.27289]]){
    const lid=KIT.box(w,.0148,d).rotateY(side*CASE_ANGLE);
    add(P,lid,side*(Math.cos(CASE_ANGLE)*u+Math.sin(CASE_ANGLE)*v)+(side>0?-.0007:0),2.05410,
      -Math.sin(CASE_ANGLE)*u+Math.cos(CASE_ANGLE)*v+SHIFT);
  }
}
/** The rear case's vertical front (turret-facing) wall, world z at x (linear between its stations). */
function rearCaseFront(x:number):number{
  const inset=Math.max(0,Math.min(1,(x+.4469)/.2972,(.5207-x)/.2937));
  return -1.3949-.1323*inset+SHIFT;
}
function rearCase(P:TankBuilderPort):void{
  const xs=[-.5207,-.4469,-.3929,-.1497,.227,.4667,.5207,.5946];
  const rows=xs.map(x=>{
    const front=rearCaseFront(x);
    const rear=-1.6828-.0797*Math.max(0,Math.min(1,(x+.5207)/.1278,(.5946-x)/.1279))+SHIFT;
    return{z:x,ring:[[-front,1.6585],[-rear-.1618,1.6585],[-rear,2.0326],[-rear,2.1419],[-front,2.1419]] as readonly SectionPoint[]};
  });
  add(P,sectionSolid(rows).rotateY(Math.PI/2));
  add(P,sectionSolid([[-1.57595,.4091,2.149],[-1.56035,.42505,2.1568],[-1.37535,.42505,2.1568],[-1.35935,.4091,2.149]]
    .map(([z,r,top])=>({z,ring:[[.03725-r,2.1419],[.03725+r,2.1419],[.03725+r,top],[.03725-r,top]]}))));
  for(const x of [-.2123,.03855,.28945])add(P,KIT.box(.0469,.0074,.0857),x,2.1586,-1.53850);
}
// 2026-10-21 (float-gaps 230): the source cases stand where they were measured (t72b3XEquipment.selftest.mjs pins
// their roofs, lids and inclined rear wall), 10-17 cm off this narrower cast turret (the source's wall sits outside it);
// welded bracket plates carry them instead of moving them. Each plate runs from 6 cm inside the case wall to 2 cm
// inside the casting at the plate's top, where the cast wall has curved farthest in (measured by ray on the shell).
const SIDE_CASE_BRACKETS:readonly(readonly[v:number,leftU:number,rightU:number])[]=[[-.45,1.257,1.265],[.20,1.239,1.283]];
const REAR_CASE_BRACKETS:readonly(readonly[x:number,wallZ:number])[]=[[-.35,-1.1655],[.35,-1.1848]];
function caseBrackets(P:TankBuilderPort):void{
  const c=Math.cos(CASE_ANGLE),sn=Math.sin(CASE_ANGLE);
  for(const side of [-1,1])for(const [v,leftU,rightU]of SIDE_CASE_BRACKETS){
    const uIn=side<0?leftU:rightU,uOut=caseInner(v)+.06,u=(uIn+uOut)/2;
    add(P,KIT.box(uOut-uIn,.18,.016).rotateY(side*CASE_ANGLE),side*(c*u+sn*v)+(side>0?-.0007:0),1.71,-sn*u+c*v+SHIFT);
  }
  for(const [x,wallZ]of REAR_CASE_BRACKETS){
    const zOut=rearCaseFront(x)-.04;
    add(P,KIT.box(.016,.185,wallZ-zOut),x,1.7575,(wallZ+zOut)/2);
  }
}
export function addT72B3Stowage(P:TankBuilderPort):void{
  sideCase(P,-1);sideCase(P,1);rearCase(P);caseBrackets(P);
}

function commanderOptic(P:TankBuilderPort):void{
  const ring=(rx:number,ry:number):readonly SectionPoint[]=>Array.from({length:8},(_,i)=>{
    const a=i*Math.PI/4;return[-.61415+rx*Math.cos(a),2.59865+ry*Math.sin(a)] as const;
  });
  sight(P,sectionSolid([{z:-.02155,ring:ring(.07855,.07445)},{z:.04715,ring:ring(.13685,.12965)},
    {z:.16535,ring:ring(.13685,.12965)}]));
  sight(P,sectionSolid([{z:.1650,ring:ring(.1051,.1025)},{z:.17885,ring:ring(.0947,.0822)}]),0,0,0,true);
  // The upright seats on a real inclined saddle over the cupola's front.
  add(P,roofSheet([[-.10435,-.7003,-.5267,2.4883,2.4883],[-.01685,-.7003,-.5267,2.453,2.453],
    [.07835,-.7003,-.5267,2.4021,2.4021]],.026));
  add(P,roofSheet([[-.16395,-.8581,-.3694,2.462,2.462],[-.12875,-.8581,-.3694,2.4894,2.4894],
    [-.09355,-.8581,-.3694,2.462,2.462]],.0273));
  // 2026-10-19 (owner float sweep): the sight stood 50 mm over its saddle; a pedestal carries it
  add(P,KIT.box(.10,.09,.07),-.61415,2.445,.035);
}
function sosnaHousing(P:TankBuilderPort):void{
  // Tall optical head only occupies the rear/right course. Front courses are
  // low separately supported covers, not one tall overall-envelope cuboid.
  sight(P,sectionSolid([
    {z:-.12585,ring:[[.6354,2.0951],[.9458,2.0951],[.9458,2.341],[.6354,2.341]]},
    {z:-.06815,ring:[[.6354,2.0951],[.9458,2.0951],[.9458,2.4014],[.6354,2.4014]]},
    {z:.066,ring:[[.6354,2.0951],[.9458,2.0951],[.9458,2.4014],[.6354,2.4014]]},
    {z:.20535,ring:[[.682,2.0951],[.887,2.0951],[.887,2.4014],[.682,2.4014]]},
  ]));
  sight(P,KIT.box(.1886,.273,.012),.7886,2.2483,.156,true);
  add(P,KIT.box(.2285,.0074,.0529),.78705,2.4059,.20330);
  add(P,KIT.box(.1971,.139,.1518),.50035,2.1358,-.00865);
  add(P,KIT.box(.2292,.0073,.0942),.499,2.21055,.07185);
  add(P,KIT.box(.2319,.1389,.2266).rotateY(.01643),.51035,2.06385,.51755);
  add(P,KIT.box(.3097,.0116,.2621).rotateY(.01643),.50705,2.1367,.4937);
  add(P,KIT.box(.1958,.0085,.2475).rotateY(.01643),.543,2.13745,.7482);
  for(const x of [.4681,.61445])add(P,sectionSolid([
    {z:.6510,ring:[[x-.0167,1.9459],[x+.0167,1.9459],[x+.0167,2.0848],[x-.0167,2.0848]]},
    {z:.8653,ring:[[x-.0167,1.9459],[x+.0167,1.9459],[x+.0167,2.0275],[x-.0167,2.0275]]},
  ]));
}
export function addT72B3Optics(P:TankBuilderPort,sosna=true):void{
  commanderOptic(P);if(sosna)sosnaHousing(P);
}
