import * as THREE from 'three';
import {KIT,FITTINGS,orientedSlab} from './kit.ts';
import {mount} from './fittingMount.ts';
import {MG_CLASSES,addPintleBarrel,addPintleReceiver,createPintleLayout,type MgClassKey} from '../machineGunGeometry.ts';
import {sourceMachineGun} from './sourceMachineGun.ts';
import {stationSink} from './stationSlots.ts';
import {ammunitionBox,chainGunBarrel,chainGunReceiver,feedChute,recoilCylinders,sightHead,type StationSink} from './remoteCannonStation.ts';
import {ammunitionDrum,armouredPedestal,boltedPlate,boredBearing,cutYoke,liftingEye,louvres,railCradle,sideBracket,slewBearing} from './remoteGunStation.ts';
import {bevelled,cutPlate,facePlate,turned,type XY,type XYZ} from './stationHardware.ts';
import {sweptTube} from '../accessoryPrimitives.ts';
import {sectionSolid} from './sectionSolid.ts';
import {captureAuxiliaryStock} from './auxiliaryStation.ts';
import {markVehicleNightLens} from '../vehicleNightLighting.ts';
import {crosswiseSolid} from './eraModuleKit.ts';
import {nationalStationWidth,type NationalRoofLoadout,type NationalRoofMount} from '../nationalRoofConfig.ts';
import type {NationalPintleSocket} from '../nationalDonorTurrets.ts';
import type {TankBuilderPort} from '../tankFactoryCore.ts';
import {NATIONAL_MODERNIZATION_CONFIG} from '../nationalModernizationConfig.ts';
import {NATIONAL_LEGACY_CONFIG} from '../nationalLegacyConfig.ts';
type Point=readonly[number,number,number];
type Gun=ReturnType<typeof sourceMachineGun>;
const {box,cylX,cylY,cylZ}=KIT;

/** All pieces share an actual yaw/pitch owner, including the feed and sight.
 * The pedestal and fork stay below pitch stock; the trunnion passes through it.
 * A null cupola leaves the turret's own commander's cupola (a donor turret's)
 * as the station's seat instead of adding a second one. */
export function nationalRoofWeapon(P:TankBuilderPort,rws:Point,cupola:Point|null,l:NationalRoofLoadout):void {
 const [x,b,z]=rws,y=b+l.axisHeight;
 const gun=sourceMachineGun(P,[0,0,0],{name:l.name,caliberMm:l.caliber,
  yaw:rws,pivot:[x,y,z],muzzle:[x,y,z+l.muzzleZ]},{merged:true,barrelFrom:z+l.muzzleZ/2});
 const q=Boolean(P.q),S:Built={add:stationSink(gun,x,y,z,q),q,seat:-l.axisHeight,g:gun,at:[x,y,z]};
 const cannon=l.caliber===30,w=nationalStationWidth(l),half=supportHalfWidth(l,w),mount=nationalMount(l.mount);
 gun.stage('yaw');
 // roof-guns-292 (Kevin, 2026-12-29: the older mounts "a lot more realistic like our other realistic detailed machine gun
 // emplacements"): the station turns on a bolted slew bearing under an eight-sided armoured pedestal with its access cover
 // and conduit, and two cut yoke arms with their doublers and elevation drive carry the bored trunnions. Before it: a
 // plain disc, a four-sided plinth and a square U of boxes (rounds 3 and 4, 2026-10-10/11).
 if(mount.bearing)mount.bearing(S);
 else slewBearing(S.add,q,0,0,S.seat,bearingTop(S.seat),.258);
 // (a low seat, the Upior's, brings the beam down onto the bearing itself)
 if(-.3805-(S.seat+.10)>.04)armouredPedestal(S.add,q,0,0,S.seat+.10,-.3805,[.150,.140],[.120,.062]);
 // (the Zubr's stands between the two: a packing plate closes the 15 mm no pedestal fits)
 else if(-.3805>bearingTop(S.seat))S.add('paint',bevelled(.300,-.3785-bearingTop(S.seat)+.004,.200,.004,.004),0,(-.3785+bearingTop(S.seat)-.004)/2,0);
 boredYoke(S,half,l.feedSide>0?-1:1);
 gun.stage('pitch');
 gun.add('turretDark',cylX(TRUNNION.pin,half*2+.095,20),x,y,z);
 // 2026-10-10 (fleet-weapons lane, round 3; wave 348a's critics on these stations: "a fat, featureless dark-grey tube
 // with only a muzzle ring and a collar, no receiver, feed or cooling"): the 12.7 mm gun is the fleet's heavy machine
 // gun construction (machineGunGeometry.ts: receiver with feed cover and feedway, barrel, gas tube and flash hider) lying
 // in an open cradle of two side rails on a tray, its bore on the station's axis and its muzzle at the loadout's muzzle;
 // the 30 mm gun keeps its receiver and gains a cooling jacket, a gas cylinder and a baffled muzzle brake.
 if(cannon)nationalCannon(S,l,w);
 else nationalMachineGun(gun,l,x,y,z,w,nationalMgClass(P),mount.cradle!==false?S:null);
 mount.housing(S,l,w);
 (mount.feed??feed)(S,l,w);
 (mount.sight??sight)(S,l,w);
 const root=gun.finish();root.userData.nationalRoofLoadout=l.name;
 // the pitch group recoils inside its bored bearing's air only (the presentation's whole-group recoil)
 root.userData.auxiliaryRecoilM=TRUNNION.air/2;
 if(l.yawArc)root.userData.yawArc=[...l.yawArc];
 if(l.depressionByYaw)root.userData.depressionByYaw=l.depressionByYaw.map(r=>[...r]);
 mount.finish?.(P,l,x,y,z,w);
 if(!cupola)return;
 const [cx,cy,cz]=cupola;KIT.cupola(P,'turret',cx,cy-.006,cz,.27,.11,8);
}

/**
 * Release 227 (owner 2026-10-16: "make their machine guns much smalelr and make thhem into the more classic machine gunn
 * emplacement on the turrets"): the loadout's emplacement on the commander's cupola, its foot at `seat` (the cupola's
 * own top, 2 mm into it). It is the fleet's open pintle mount (FITTINGS.pintleMG: flange, column, cradle and trunnion,
 * the class's receiver, feed, ammunition can and barrel, a race ring round the foot and a light shield) in the working
 * station's rig, so the auxiliary roof-gun control (src/sim/auxiliarySystems.ts) turns and fires it by itself; a
 * crew-served emplacement keeps its spade grips, leaf sight and true crew barrel, the solenoid form its back plate.
 * There is no second cupola and no collar: any riser is the pintle's own sleeve and clamp. Round 3 (critic D4): its
 * cradle, trunnion pin and shield ride the gun on a low yoke with one side arm (FittingOptions.ridingCradle), so the
 * moving gun never passes through its own mount; its race ring and shield recesses take the mount's and the gun's steel.
 * Round 4 (critics D10, S1): on a rim socket (nationalPintleSocket) the foot is the socket's collar and the emplacement
 * draws no race ring of its own.
 */
export function nationalCupolaPintle(P:TankBuilderPort,seat:Point,l:NationalRoofLoadout):THREE.Group {
 const e=l.emplacement;
 if(l.mount!=='pintle'||!e)throw new Error(`${P.spec?.id}: ${l.name} is not a pintle emplacement`);
 const fitting=FITTINGS.pintleMG({mats:P.mats,cls:e.cls,scale:1,tone:'two-tone',elev:.08,shield:e.shield,ammo:true,
  ring:e.ring?{...e.ring}:false,riser:e.riserM,working:e.crewServed,remoteControlled:!e.crewServed,datumBarrel:false,ridingCradle:true,
  seed:emplacementSeed(l.name)}) as THREE.Group;
 if(fitting.userData.caliberMm!==l.caliber)throw new Error(`${P.spec?.id}: ${l.name} draws a ${fitting.userData.caliberMm} mm gun`);
 fitting.name=l.name;
 fitting.userData.nationalRoofLoadout=l.name;
 fitting.userData.auxiliaryMuzzle=[0,fitting.userData.barrelAxisLocalY,fitting.userData.muzzleLocalZ];
 if(l.yawArc)fitting.userData.yawArc=[...l.yawArc];
 if(l.depressionByYaw)fitting.userData.depressionByYaw=l.depressionByYaw.map(r=>[...r]);
 mount(P,'turret',fitting,seat[0],seat[1],seat[2]);
 return fitting;
}

/**
 * Release 227, round 4 (geometry critic D10, visual critic S1: "the pintle column stands on the hatch lid, so the hatch
 * could not open"): the emplacement's socket post at the cupola's rim, a classic hatch-side pintle socket. A turned
 * post stands 8 mm into the turret roof under it (`seat`: its plan seat and that roof's height) and 4 mm into the
 * cupola's fixed ring, with a clamp collar 6 mm wider at its top (the pintle flange's seat, `socket.topY`) and the
 * collar's lock bolt facing outboard; a tall post (`socket.web`) is welded to the cupola by a web plate on the radial.
 * It is turret stock in the turret's detail paint; the pintle turns in it and the hatch lid inside the ring stays free.
 * Returns the seat's height.
 */
export function nationalPintleSocket(P:TankBuilderPort,seat:Point,socket:NationalPintleSocket):number {
 const [x,roof,z]=seat,{topY,postR}=socket,collarH=.024,collarR=postR+.006,bottom=roof-.008,postH=topY-collarH-bottom;
 if(postH<.02)throw new Error(`${P.spec?.id}: no room for the pintle socket's post (roof ${roof.toFixed(3)}, top ${topY})`);
 const seg=P.q?20:12,out=Math.atan2(x-socket.cupola[0],z-socket.cupola[1]),ox=Math.sin(out),oz=Math.cos(out);
 P.add('turretDetail',cylY(postR,postR+.004,postH,seg),x,bottom+postH/2,z);
 P.add('turretDetail',cylY(collarR,collarR,collarH,seg),x,topY-collarH/2,z);
 // the lock bolt: its stem 18 mm into the collar, its head 7 mm proud of it (cylX turned onto the outboard radial)
 const boltY=topY-collarH/2,ry=out-Math.PI/2;
 P.add('turretDark',cylX(.006,.022,8),x+ox*(collarR-.007),boltY,z+oz*(collarR-.007),0,ry,0);
 P.add('turretDark',cylX(.011,.007,6),x+ox*(collarR+.0035),boltY,z+oz*(collarR+.0035),0,ry,0);
 // a tall post's web plate (22 mm thick) on the radial, from inside the cupola's stock to the post's axis
 if(socket.web){
  const {innerR,topY:webTop}=socket.web,outerR=Math.hypot(x-socket.cupola[0],z-socket.cupola[1]),h=webTop-bottom,mid=(innerR+outerR)/2;
  if(h<.02||outerR-innerR<postR)throw new Error(`${P.spec?.id}: the pintle socket's web plate has no room`);
  P.add('turretDetail',box(.022,h,outerR-innerR),socket.cupola[0]+ox*mid,bottom+h/2,socket.cupola[1]+oz*mid,0,out,0);
 }
 return topY;
}

/** A stable fitting seed from the loadout's name (FITTINGS seeds only small finish variations). */
function emplacementSeed(name:string):number {
 let h=2166136261;
 for(let i=0;i<name.length;i++){h^=name.charCodeAt(i);h=Math.imul(h,16777619);}
 return (h>>>0)%100000;
}

/** The 12.7 mm class each nation's concept station carries: the NSV family in Ukraine and Poland, the Kord in Russia,
 * the QJC-88 in China (MG_CLASSES). */
// The station's heavy machine gun is a nation item, like the markings (polish-trio-281, Main 2026-12-01): the config row's
// package picks it, never the id's spelling (it read the schema-1 nation prefix until then). A station outside the national
// configs (the Longwei family's) keeps the NSVT it drew.
const MG_CLASS_BY_PACKAGE:Readonly<Record<string,MgClassKey>>={ru:'kord',cn:'qjc88',pl:'nsvt',ua:'nsvt'};
const PACKAGE_BY_ID:ReadonlyMap<string,string>=new Map([...NATIONAL_MODERNIZATION_CONFIG,...NATIONAL_LEGACY_CONFIG].map(c=>[c.id,c.package]));
function nationalMgClass(P:TankBuilderPort):MgClassKey {
 const pkg=PACKAGE_BY_ID.get(String(P.spec?.id??''));
 return pkg?MG_CLASS_BY_PACKAGE[pkg]:'nsvt';
}

/** The cradle rails' bolt heads: on a yoke as wide as the receiver they pitch past the arms' inner faces, 6 mm off the
 * rails, and keep 2 mm from them. */
const RAIL_BOLT=.004;
/** The fleet heavy machine gun in an open cradle: receiver centred where the old receiver block stood (z - 0.08),
 * bore on the trunnion axis, muzzle at the loadout's muzzle. */
function nationalMachineGun(g:Gun,l:NationalRoofLoadout,x:number,y:number,z:number,w:number,cls:MgClassKey,cradle:Built|null):void {
 const def=MG_CLASSES[cls];
 const sink:{add(slot:string,geometry:THREE.BufferGeometry,px?:number,py?:number,pz?:number,rx?:number,ry?:number,rz?:number):void}={
  add(){},
 };
 // the Kord at 102 %: its ported brake's mouth (29.7 mm in radius at the class's scale) then meets the station's 30 mm
 // muzzle-rim receipt, as the NSV's and the QJC-88's wider devices already do
 const scale=cls==='kord'?1.02:1;
 const probe=createPintleLayout({cls,scale,remote:true,ammo:false,mount:'external-cradle',feed:l.feedSide>0?'left':'right'},sink);
 const recCentreZ=z-.08, dz=recCentreZ-probe.recZ, dy=y-probe.trunY;
 const flash=def.flashL*probe.s;
 // the muzzle device's front on the loadout's firing socket, with a real 70 mm recessed bore behind it (the station's
 // bore receipt looks into it from the socket, as it did into the old station gun's blind tube)
 const barrelLength=z+l.muzzleZ-dz-probe.trunZ-.10*probe.s-flash;
 const parts={add(slot:string,geometry:THREE.BufferGeometry,px=0,py=0,pz=0,rx=0,ry=0,rz=0):void{
  if(slot==='shadow')return;
  g.add(slot==='glass'?'turretGlass':'turretDark',KIT.xform(geometry,px,py,pz,rx,ry,rz),x,dy,dz);
 }};
 const layout=createPintleLayout({cls,scale,remote:true,ammo:false,mount:'external-cradle',
  feed:l.feedSide>0?'left':'right',barrelLength,muzzleBoreDepth:.07},parts);
 addPintleReceiver(layout);
 addPintleBarrel(layout);
 if(!cradle)return;
 // the open cradle: a ribbed tray under the receiver and two cut side rails the trunnion, the sight foot and the feed bear on
 const floor=dy+layout.bodyBottom-.014-y;
 railCradle(cradle.add,w/2,floor,.060,-.31,.15,'steel',RAIL_BOLT);
}

/** The 30 mm gun (roof-guns-292): the fleet's chain gun, its receiver on its slides in an open cradle, two recoil cylinders
 * under the barrel and the slotted brake round a blind bore, its muzzle at the loadout's muzzle. */
function nationalCannon({add,q}:Built,l:NationalRoofLoadout,w:number):void {
 // (its feeder 1 mm further in than the other stations': it pitches past the narrow yoke's arm and keeps 2.5 mm from it)
 chainGunReceiver(add,q,l.feedSide,-.34,.17,.126);
 chainGunBarrel(add,q,{root:.18,tip:l.muzzleZ,r:.036,bore:l.caliber/2000});
 recoilCylinders(add,q,.17,.56,.036);
 railCradle(add,w/2,-.094,.070,-.35,.20,'steel',RAIL_BOLT);
}

/** A light tube frame over the open gun: two rails from the cradle's rear corners up over the trunnions and down to its
 * front, tied by a rear hoop and carrying the bolted blast plate under the sight's line. */
function forkHousing({add,q}:Built,l:NationalRoofLoadout,w:number):void {
 const half=supportHalfWidth(l,w),out=half+.038,rear=l.caliber===30?-.33:-.29,front=.17;
 for(const s of [-1,1])add('paint',sweptTube([[s*(w/2-.004),.030,rear+.02],[s*(w/2+.010),.100,rear+.03],[s*out,.126,-.13],[s*out,.128,.24],
  [s*(w/2+.006),.080,.30],[s*(w/2-.006),.030,front-.045]],.011,q?7:5,q?14:9));
 add('paint',sweptTube([[-out,.126,-.14],[-out*.8,.150,-.145],[out*.8,.150,-.145],[out,.126,-.14]],.009,5,q?8:6));
 const W=out+.012,y=.137;
 boltedPlate(add,[[-W,y+.008,.06],[W,y+.008,.06],[W,y+.008,.25],[W*.72,y+.008,.29],[-W*.72,y+.008,.29],[-W,y+.008,.25]],.014,.003,[0,0,.15],.016,.006);
 for(const s of [-1,1])add('paint',box(.016,.016,.20),s*W*.50,y-.012,.17);
}

/** The shielded station: a raked front plate round the gun's port with two swept wings, tall over the ammunition and low
 * under the sight's line, and an armoured hood over the receiver with its louvres and lifting eyes. */
function shieldHousing({add,q}:Built,l:NationalRoofLoadout,w:number):void {
 const cannon=l.caliber===30,f=l.feedSide,half=supportHalfWidth(l,w),P=.072,W=w/2+.045,from:XYZ=[0,0,-.4];
 const lean=(y:number):number=>.335-(y+.07)*.28,low=-.075,high=.205;
 const p=(x:number,y:number,back=0):XYZ=>[x,y,lean(y)-back];
 // the front plate in four pieces round the port
 boltedPlate(add,[p(-W,P),p(W,P),p(W*.86,high),p(-W*.86,high)],.016,.004,from,.016,.006,.16);
 boltedPlate(add,[p(-W,low),p(W,low),p(W,-P*.72),p(-W,-P*.72)],.016,.002,from,.010,.005);
 for(const s of [-1,1])add('paint',facePlate4(p(s*W,-P*.72),p(s*P,-P*.72),p(s*P,P),p(s*W,P),from));
 // the port's collar
 add('steel',turned([[P*.76,.262],[P*.98,.262],[P*.98,.352],[P*.90,.360],[P*.76,.360]],q?18:10));
 // the wings: tall in front of the ammunition, low under the sight
 for(const s of [-1,1]){
  const top=s===f?.185:.075,X=half+(s===f?.300:.215),z=s===f?.115:.165;
  boltedPlate(add,[p(s*(W-.004),low),[s*X,low+.030,z],[s*X,top-.030,z-.020],p(s*(W-.004),top)],.014,.004,from,.020,.006,.20);
  // a stay from the wing back to the cradle's bracket
  add('steel',sweptTube([[s*(W+.05),low+.030,lean(low)-.055],[s*(w/2+.028),low+.026,.19],[s*(w/2-.004),-.040,.12]],.008,5,q?6:4));
 }
 // the hood over the receiver: two walls clear of the bearings and a bolted roof ahead of the feed's mouth
 const hx=w/2+.018,z0=.000,z1=lean(high)-.010;
 for(const s of [-1,1])add('paint',cutPlate([[z0,.092],[lean(.092)-.012,.092],[z1,high],[z0+.020,high]],.012,.003),s*hx,0,0);
 boltedPlate(add,[[-hx-.012,high+.010,z0],[hx+.012,high+.010,z0],[hx+.012,high+.010,z1+.006],[-hx-.012,high+.010,z1+.006]],.014,.004,[0,0,.1],.016,.006);
 louvres(add,0,high+.012,z0+.065,z1-.065,w*.62,3);
 for(const s of [-1,1])liftingEye(add,q,s*(hx-.026),high+.009,z0+.030);
 // the hood stands on two posts off the cradle's rails, ahead of the trunnion
 for(const s of [-1,1])add('paint',box(.014,.060,.050),s*(w/2-.004),.080,cannon?.105:.100);
}
const facePlate4=(a:XYZ,b:XYZ,c:XYZ,d:XYZ,from:XYZ):THREE.BufferGeometry=>facePlate([a,b,c,d],.016,0,from);

/** The faceted station's armoured cowl: eight-sided plate narrowing to the barrel, a joint band over the trunnion, roof
 * louvres, a hinged service hatch on the sight's side, lifting eyes and a bolted nose collar. */
function wedgeHousing({add,q}:Built,l:NationalRoofLoadout,w:number):void {
 const side=-l.feedSide,ring=(W:number,t:number,b:number,c:number,k:number):XY[]=>[[-W+k,b],[W-k,b],[W,b+k],[W,t-c],[W-c,t],[-W+c,t],[-W,t-c],[-W,b+k]];
 add('paint',sectionSolid([{z:-.390,ring:ring(w*.58,.095,-.115,.034,.018)},{z:-.365,ring:ring(w*.72,.120,-.140,.046,.026)},
  {z:.020,ring:ring(w*.685,.160,-.125,.056,.028)},{z:.240,ring:ring(w*.65,.190,-.110,.060,.028)},{z:.530,ring:ring(w*.31,.055,-.055,.018,.014)}]));
 for(const [z,W,t,b]of [[-.180,w*.704,.140,-.133],[.205,w*.655,.1855,-.1125]]as const)add('paint',sectionSolid([{z:z-.014,ring:ring(W+.006,t+.004,b-.004,.054,.028)},{z:z+.014,ring:ring(W+.006,t+.006,b-.003,.056,.028)}]));
 for(const s of [-1,1])for(const v of [-.070,-.010,.050])add('steel',turned([[.0065,0],[.006,.007],[0,.007]],6,true).rotateY(s*Math.PI/2),s*(w*.655+.005),v,.205);
 // the roof's louvres, on its slope, and the lifting eyes
 for(let i=0;i<4;i++){const z=-.13+i*.075;add('steel',box(w*.80,.010,.022),0,.143+(z+.13)*.115,z,.30);}
 for(const s of [-1,1])liftingEye(add,q,s*w*.36,.128,-.300);
 // the service hatch on the sight's side with its hinges and turn-latch
 const hx=side*w*.712;
 add('paint',bevelled(.014,.105,.150,.005,.005),hx,-.030,-.275);
 for(const dz of [-.045,.045])add('steel',cylY(.007,.007,.030,8),hx+side*.008,.026,-.275+dz);
 add('steel',cylX(.014,.010,q?10:6),hx+side*.009,-.062,-.275);
 add('steel',box(.010,.009,.032),hx+side*.015,-.062,-.275);
 // the nose collar, bolted
 add('steel',turned([[w*.17,.515],[w*.28,.515],[w*.28,.545],[w*.25,.552],[w*.17,.552]],q?18:10));
 for(let i=0;i<6;i++){const a=.52+i*Math.PI/3;add('steel',turned([[.006,-.001],[.0055,.006],[0,.006]],6,true),w*.232*Math.cos(a),w*.232*Math.sin(a),.551);}
}

/** A drum-fed gun lies open in its cradle: its receiver, feed cover and barrel in view under one hold-down bridge
 * (round 4, wave 386: "no receiver, feed or ammunition box" under the shroud it had). */
function drumHousing({add}:Built,_l:NationalRoofLoadout,w:number):void {
 add('paint',bevelled(w+.004,.014,.040,.004,.004),0,.112,-.225);
 for(const s of [-1,1]){
  add('paint',box(.012,.075,.040),s*(w/2-.006),.078,-.225);
  add('steel',turned([[.007,0],[.0065,.007],[0,.007]],6,true).rotateX(-Math.PI/2),s*(w/2-.016),.118,-.225);
 }
}

/** The feed's inner and outer faces off the station's axis, past the yoke's half span: the inner face 12.5 mm clear of
 * the bearing housing's outer end (half + .0775, boredYoke), the outer face where the 25 cm feeds' stood. */
const FEED = {inner: .09, outer: .305} as const;

/** The box-fed station's issue ammunition box on its bracket, and the flexible chute into the receiver (roof-guns-292).
 * Its inner face stands at FEED.inner off the yoke's half span (release 227: the box passed through the trunnion boss at
 * every pitch), its outer latches where the plain box's were, so the station's swept envelope does not grow. */
function feed({add,q}:Built,l:NationalRoofLoadout,w:number):void {
 const half=supportHalfWidth(l,w),inner=half+FEED.inner+.004,outer=half+FEED.outer-.004,side=l.feedSide,cannon=l.caliber===30;
 const h=cannon?.265:.200,y=cannon?.055:.052,z=-.15;
 ammunitionBox(add,q,{x:side*(inner+outer)/2,y,z,w:outer-inner,h,d:.36,out:side});
 sideBracket(add,side*(w/2-.004),side*(inner+.004),-.026,cannon?[-.29,-.20]:[-.275,-.185]);
 roofChute({add,q},side,half,(inner+outer)/2,y+h/2+.012,cannon?.200:.165,cannon?.120:.094);
}

/** The drum-fed station's ammunition drum and the chute from its top into the receiver, in the old drum's faces and radius
 * (its inner face at FEED.inner, release 227). */
function drumFeed({add,q}:Built,l:NationalRoofLoadout,w:number):void {
 const half=supportHalfWidth(l,w),inner=half+FEED.inner,outer=half+FEED.outer,side=l.feedSide,cannon=l.caliber===30,r=cannon?.205:.165;
 ammunitionDrum(add,q,side,inner,outer,r,.005,-.10);
 sideBracket(add,side*(w/2-.004),side*(inner+.004),-.026,[-.215,-.150],.09);
 roofChute({add,q},side,half,(inner+outer)/2,.005+r-.006,.150,cannon?.120:.094);
}

/** The flexible chute from a feed's lid over the yoke into the receiver's feedway: `from` its foot, `mouth` the height it
 * clears the bearing at. */
function roofChute({add,q}:Pick<Built,'add'|'q'>,side:1|-1,half:number,x:number,from:number,mouth:number,wide:number):void {
 const over=Math.max(from+.050,mouth+.040),at=(u:number,v:number):XY=>[side*u,v];
 feedChute(add,q,[at(x-.045,from),at(x-.075,over-.004),at(half+.060,over),at(half-.010,over-.030),at(.045,.060)],-.05,wide,.034);
}

/** The station's day and thermal sight (roof-guns-292: remoteCannonStation.ts's hooded head on its bracket), its foot
 * running down the receiver's flank to the cradle's rail. */
function sight({add,q}:Built,l:NationalRoofLoadout,w:number):void {
 const half=supportHalfWidth(l,w),side=-l.feedSide as 1|-1,foot=side*(w/2-.025);
 add('paint',bevelled(.060,.235,.110,.006,.006),foot,.0875,.015);
 sightHead(add,q,{x:side*(half+.162),y:.2005,z:.075,w:.150,h:.171,d:.220,inner:-side as 1|-1,cradleX:foot,hood:.050});
}

// ---------------------------------------------------------------------------------------------------------------------
// Release 227 (owner 2026-10-16: "make thhe zubr 2 and zubr autocannons into proper machine gun emplacements that are
// aut ocontrolled"): the Zubr's and Zubr II's 12.7 mm WKM-B emplacements. Both lay the fleet's NSV-class heavy machine
// gun (machineGunGeometry.ts, Poland's class) in the open cradle; the auxiliary roof-station logic aims and fires them.

/** The Zubr's field emplacement: a square-cut 10 mm light shield of four bolted plates round a .10 x .09 barrel port,
 * braced by two gussets to the cradle rails. No receiver housing: the gun lies open in its cradle. (Round 2, 2026-10-16:
 * a splinter plate for the receiver's front.) Round 4 (2026-10-17; the critic's ST-1: "Zubr has no visible light
 * shield ... they read as two variants of the same open yoke remote station"): the shield is the station's front, .36 x
 * .28, twice the receiver's width, a bolted flange round its face and two short wings raked back 30 degrees under the
 * sight head; from the front quarters the open receiver, its feed and its box read behind and beside it, where the Zubr
 * II's casemate closes them in. */
const SHIELD = {z: .25, t: .010, half: .18, top: .17, bottom: -.11, port: [.10, .09] as const, wing: {depth: .09, top: .095, rake: 30 * Math.PI / 180},
  flange: {w: .022, t: .008}} as const;
const SHIELD_FLANGE_INSET = .002;
function cradleShield({g,at:[x,y,z]}:Built,l:NationalRoofLoadout,w:number):void {
 const c=SHIELD,sz=z+c.z,W=2*c.half,[pw,ph]=c.port;
 g.add('turretDetail',box(W,c.top-ph/2,c.t),x,y+(c.top+ph/2)/2,sz);
 g.add('turretDetail',box(W,-c.bottom-ph/2,c.t),x,y+(c.bottom-ph/2)/2,sz);
 for(const s of [-1,1])g.add('turretDetail',box((W-pw)/2,ph,c.t),x+s*(pw/2+(W-pw)/4),y,sz);
 // the bolted flange round the face (its bars 2 mm into the plate, the side bars between the top and bottom bars).
 // Round 6 (the critic's UAPL-R5C-6: the bars' outer faces lay in the plate's edge planes over their 2 mm seat, a
 // z-fight): the flange stands 2 mm in from the plate's edges, the side bars 1 mm clear of the top and bottom bars.
 const f=c.flange,fz=sz+c.t/2+f.t/2-.002,e=SHIELD_FLANGE_INSET;
 for(const v of [c.top-e-f.w/2,c.bottom+e+f.w/2])g.add('turretDark',box(W-2*e,f.w,f.t),x,y+v,fz);
 for(const s of [-1,1])g.add('turretDark',box(f.w,c.top-c.bottom-2*f.w-2*e-.002,f.t),x+s*(c.half-e-f.w/2),y+(c.top+c.bottom)/2,fz);
 // the wings: from the shield's side edges back and out at 30 degrees, under the sight head's floor (y + .105)
 for(const s of [-1,1]){
  const a=[x+s*c.half,sz-c.t/2],b=[x+s*(c.half+c.wing.depth*Math.sin(c.wing.rake)),sz-c.t/2-c.wing.depth*Math.cos(c.wing.rake)];
  const n=[-(b[1]-a[1]),b[0]-a[0]],ln=Math.hypot(n[0],n[1]),ox=n[0]/ln*c.t*s,oz=n[1]/ln*c.t*s;
  const y0=y+c.bottom,y1=y+c.wing.top;
  g.add('turretDetail',orientedSlab([a[0],y0,a[1]+.002],[b[0],y0,b[1]],[b[0]+ox,y0,b[1]+oz],[a[0]+ox,y0,a[1]+oz+.002],
   [a[0],y1,a[1]+.002],[b[0],y1,b[1]],[b[0]+ox,y1,b[1]+oz],[a[0]+ox,y1,a[1]+oz+.002]),0,0,0);
 }
 // the gussets from the cradle rails' front ends (z + .15) to the shield's back face (round 6: 10 mm, 1 mm inside the
 // 12 mm rails' side planes over their 2 mm lap: no shared face)
 const railX=w/2-.006,front=z-.08+.23;
 for(const s of [-1,1])g.add('turretDetail',box(.010,.08,sz-c.t/2-front+.004),x+s*railX,y-.03,(front+sz-c.t/2)/2);
 // bolt heads on the flange, top and bottom
 for(const v of [c.top-e-f.w/2,c.bottom+e+f.w/2])for(const s of [-.14,-.07,0,.07,.14])g.add('turretDark',cylZ(.007,.006,8),x+s,y+v,fz+f.t/2+.002);
 void l;
}

/** The Zubr's 150-round issue box on the feed side and the link chute into the receiver, clear of the trunnion boss at
 * every pitch (release 227 round 6, UAPL-R5C-7). */
function cradleFeed({add,q}:Built,l:NationalRoofLoadout,w:number):void {
 const half=supportHalfWidth(l,w),side=l.feedSide,x=half+.194;
 ammunitionBox(add,q,{x:side*x,y:.036,z:-.12,w:.192,h:.150,d:.30,out:side});
 sideBracket(add,side*(w/2-.004),side*(half+.102),-.026,[-.225,-.155],.09);
 roofChute({add,q},side,half,x,.036+.075+.012,.120,.094);
}

/** The Zubr II's armoured emplacement. Round 4 (2026-10-17; the critic's D1: "the casemate is not a closed armoured box.
 * Its side plates pierce the raked front plate and stand proud of it at the top. At the bottom the front plate hangs 5 cm
 * clear of the side plates, and the roof strips overhang its top edge with an open slot"; ST-1: "neither looks
 * armoured"): a closed armoured box round the receiver. Two side plates ride 1 cm inside the yoke's cheeks (they pitch
 * between them, the trunnion passing through them), a roof plate lies on them, a floor plate closes them under the
 * cradle tray, and all four end 2 mm into the back face of a front plate raked 30 degrees, built in four pieces round
 * the barrel port; the rear stays open for the gun's service. Station frame: v up from the bore axis, z along it. */
const CASEMATE = {xIn: .121, xOut: .133, bottom: -.10, top: .112, roof: .012, floor: .012, rear: -.30,
  /** the front plate's front face at its foot, its thickness, rake and half width; the port round the bore at its mid-plane */
  front: .29, plate: .014, rake: 30 * Math.PI / 180, half: .145, port: {half: .046, low: -.056, high: .082}} as const;
function casemateHousing({g,add,q,at:[x,y,z]}:Built,l:NationalRoofLoadout,_w:number):void {
 const c=CASEMATE,tan=Math.tan(c.rake),dz=c.plate/Math.cos(c.rake);
 const faceZ=(v:number)=>c.front-(v-c.bottom)*tan, backZ=(v:number)=>faceZ(v)-dz, seat=(v:number)=>backZ(v)+.002;
 const pt=(px:number,v:number,pz:number):[number,number,number]=>[x+px,y+v,z+pz];
 /** A plate between two x planes and two v planes, from the open rear to the front plate's back face. */
 const plate=(x0:number,x1:number,v0:number,v1:number)=>g.add('turretDetail',orientedSlab(
  pt(x0,v0,c.rear),pt(x1,v0,c.rear),pt(x1,v0,seat(v0)),pt(x0,v0,seat(v0)),
  pt(x0,v1,c.rear),pt(x1,v1,c.rear),pt(x1,v1,seat(v1)),pt(x0,v1,seat(v1))),0,0,0);
 // land stage 227 (UAPL-R6C-3: the side and floor plates' undersides lay in the front plate's underside over their 2 mm
 // seats, and the roof plate's top in the front plate's top over its seat, z-fights): the undersides stand 1 mm over the
 // front plate's foot and the roof's top 1 mm under the front plate's top
 const wallTop=c.top-c.roof,under=c.bottom+.001;
 for(const s of [-1,1])plate(Math.min(s*c.xIn,s*c.xOut),Math.max(s*c.xIn,s*c.xOut),under,wallTop);
 plate(-c.xOut,c.xOut,wallTop,c.top-.001);
 plate(-c.xIn,c.xIn,under,c.bottom+c.floor);
 // the front plate: four pieces between its back and front faces round the port
 const piece=(x0:number,x1:number,v0:number,v1:number)=>g.add('turretDetail',orientedSlab(
  pt(x0,v0,backZ(v0)),pt(x1,v0,backZ(v0)),pt(x1,v1,backZ(v1)),pt(x0,v1,backZ(v1)),
  pt(x0,v0,faceZ(v0)),pt(x1,v0,faceZ(v0)),pt(x1,v1,faceZ(v1)),pt(x0,v1,faceZ(v1))),0,0,0);
 const p=c.port;
 piece(-c.half,c.half,p.high,c.top);
 piece(-c.half,c.half,c.bottom,p.low);
 for(const s of [-1,1])piece(Math.min(s*p.half,s*c.half),Math.max(s*p.half,s*c.half),p.low,p.high);
 // bolt heads across the front plate's top and foot, square to its face
 const n=new THREE.Vector3(0,Math.sin(c.rake),Math.cos(c.rake));
 for(const v of [c.top-.016,c.bottom+.016])for(const s of [-.11,-.055,0,.055,.11]){
  const head=cylZ(.007,.006,8).rotateX(-c.rake);
  g.add('turretDark',head,x+s,y+v+n.y*.002,z+faceZ(v)+n.z*.002);
 }
 // roof-guns-292: the sight side's service hatch on its hinges with a turn-latch, the roof's louvres and lifting eyes
 const s=-l.feedSide,hx=s*(c.xOut+.003);
 add('paint',bevelled(.010,.070,.110,.003,.004),hx,.045,-.215);
 for(const dz of [-.034,.034])add('steel',cylY(.006,.006,.024,8),hx+s*.005,.080,-.215+dz);
 add('steel',cylX(.011,.008,q?10:6),hx+s*.006,.026,-.215);
 add('steel',box(.008,.008,.026),hx+s*.011,.026,-.215);
 louvres(add,-l.feedSide*.050,c.top,-.255,-.175,.110,3);
 for(const e of [-1,1])liftingEye(add,q,e*.100,c.top-.001,-.275,.012);
}

/** The Zubr II's 200-round bin on the feed side and the chute over the casemate's roof into the receiver (round 4: it
 * lies 4 mm into the roof plate, the receiver's feed port under it). Round 6: the bin stands 17.5 mm clear of the yoke's
 * trunnion boss (the critic's UAPL-R5C-7: it pitched 17.5 mm through it), and it is a fitted bin rather than a plain
 * cube (D8: "a plain olive cube ... toy-like"): its front-top edge chamfered, its lid on a rear hinge with a carry handle
 * and two latches on its outer face; on the lid's outer front stands the illuminator's housing (UAPL-R5C-2: under the
 * sensor head, .31 m off the main gun's line, the searchlight's cone took in the main gun's muzzle once the gun rose
 * past 4 degrees; here, a metre outboard of it, the cone passes beside the barrel at every main-gun pitch). The bin is
 * 4 cm shorter at the rear than round 5's box: at full elevation its rear corner swings down past the right rear
 * stanchion's sensor at yaw 280 (nationalRoof's 360-degree sweep). */
const BIN = {at: .215, w: .24, h: .20, d: .30, y: .02, z: -.11, chamfer: .05, lid: .02} as const;
function binFrame(l:NationalRoofLoadout,x:number,y:number,z:number,w:number){
 const half=supportHalfWidth(l,w),side=l.feedSide,fx=x+side*(half+BIN.at);
 return {side,fx,y0:y+BIN.y-BIN.h/2,y1:y+BIN.y+BIN.h/2,z0:z+BIN.z-BIN.d/2,z1:z+BIN.z+BIN.d/2};
}
function casemateFeed({g,add,q,at:[x,y,z]}:Built,l:NationalRoofLoadout,w:number):void {
 const half=supportHalfWidth(l,w),B=BIN,{side,fx,y0,y1,z0,z1}=binFrame(l,x,y,z,w),c=B.chamfer;
 const ring:[number,number][]=[[z0,y0],[z1,y0],[z1,y1-c],[z1-c,y1],[z0,y1]];
 g.add('turretAmmo',crosswiseSolid([fx-B.w/2,fx+B.w/2].map(px=>({x:px,ring}))),0,0,0);
 // the lid over the flat top, 7 mm over the bin's sides and rear, its front edge 4 mm onto the chamfer's crest
 g.add('turretAmmo',box(B.w+.014,B.lid,z1-c+.004-(z0-.007)),fx,y1-.002+B.lid/2,(z1-c+.004+z0-.007)/2);
 // the hinge along the lid's rear edge, the carry handle on its inner half, the latches on the outer face
 g.add('turretDark',cylX(.011,B.w*.8,P_SEG),fx,y1+.006,z0-.012);
 // (land stage 227, UAPL-R6C-3: the posts 1 mm proud of the bar's sides, the bar's ends 2 mm inside the posts' outer
 // faces: no shared planes; the handle 25 mm further aft, its front post and bar 4-6 mm behind the link chute's rear
 // face, where they stood 17-19 mm inside the chute)
 const hx=fx-side*.06,ht=y1-.002+B.lid,hz=z0+.085;
 for(const dz of [-.055,.055])g.add('turretDark',box(.014,.032,.012),hx,ht+.014,hz+dz);
 g.add('turretDark',box(.012,.012,.118),hx,ht+.034,hz);
 for(const dz of [-.26,-.04])g.add('turretDark',box(.036,.048,.032),fx+side*.13,y+.015,z+dz);
 // the illuminator's housing on the lid's outer front: its foot 4 mm into the lid, its mouth 6 mm past the lid's front
 // edge over the chamfer's crest (no shared face)
 const I=ILLUMINATOR,ix=fx+side*I.out,hy=ht-.004+I.h/2,front=z1-c+I.lip,back=front-I.depth;
 g.add('turretDark',box(I.w,I.h,I.depth-I.bore.depth),ix,hy,back+(I.depth-I.bore.depth)/2);
 for(const s of [-1,1]){
  g.add('turretDark',box(I.w,(I.h-I.bore.h)/2,I.bore.depth),ix,hy+s*(I.bore.h/2+(I.h-I.bore.h)/4),front-I.bore.depth/2);
  g.add('turretDark',box((I.w-I.bore.w)/2,I.bore.h,I.bore.depth),ix+s*(I.bore.w/2+(I.w-I.bore.w)/4),hy,front-I.bore.depth/2);
 }
 // roof-guns-292: pressed ribs round the bin, its bracket off the casemate's wall and a flexible chute into the roof port
 const bin=fx-x,face=bin+side*B.w/2,yc=B.y;
 for(const u of [-.060,.030]){
  add('drab',bevelled(.010,.022,B.d*.78,.003,.004),face+side*.002,yc+u,B.z);
  for(const e of [-1,1])add('drab',box(B.w*.80,.020,.008),bin,yc+u-(e>0?.012:0),B.z+e*(B.d/2+.001));
 }
 sideBracket(add,side*(CASEMATE.xOut-.003),side*(half+BIN.at-B.w/2+.004),-.030,[-.215,-.155],.09);
 const lidTop=yc+B.h/2+.016;
 feedChute(add,q,[[side*(half+.130),lidTop],[side*(half+.118),lidTop+.044],[side*(half+.050),lidTop+.052],[side*(half-.030),lidTop+.030],[side*.050,CASEMATE.top-.006]],-.05,.094,.034);
}

/** The Zubr II's sensor head (a Horus-type concept: day, thermal and rangefinder windows) on its bracket opposite the
 * feed, its foot through the casemate's roof into the receiver. (Round 6: its illuminator moved to the feed bin.) */
function casemateSight({add,q}:Built,l:NationalRoofLoadout,w:number):void {
 const half=supportHalfWidth(l,w),side=-l.feedSide as 1|-1,foot=side*(w/2-.025);
 add('paint',bevelled(.060,.235,.110,.006,.006),foot,.0875,.015);
 sightHead(add,q,{x:side*(half+.162),y:.2005,z:.075,w:.190,h:.161,d:.240,inner:-side as 1|-1,cradleX:foot,hood:.045});
}

/** The illuminator: a searchlight boresighted with the weapon (the runtime's narrow searchlight cone, on the station's
 * line), .15 x .095, its .125 x .07 bore 22 mm deep, centred `out` towards the bin's outer side. */
const ILLUMINATOR = {w: .15, h: .095, depth: .12, out: .045, lip: .010, bore: {w: .125, h: .07, depth: .022},
  lens: [.124, .069, .017] as const, recess: .010} as const;
const P_SEG = 12;

/** The illuminator's lens, authored in the turret frame at the rest pose as factory stock captured into the station's
 * pitch stage (the factory moves it under auxiliaryWeaponPitch and registers its night emitter there). Its face 10 mm
 * inside the bore's mouth, its body lapping into the bore's floor. */
function casemateIlluminator(P:TankBuilderPort,l:NationalRoofLoadout,x:number,y:number,z:number,w:number):void {
 const I=ILLUMINATOR,{side,fx,y1,z1}=binFrame(l,x,y,z,w),ht=y1-.002+BIN.lid,front=z1-BIN.chamfer+I.lip;
 const done=captureAuxiliaryStock(P,l.name,'pitch');
 P.addEquipment('turretGlass',markVehicleNightLens(box(...I.lens),'headlight',{searchlight:true,tint:'cool'}),fx+side*I.out,ht-.004+I.h/2,front-I.recess-I.lens[2]/2);
 done();
}

/** The slew bearing's turning ring stops under the yoke's cross-beam on a low seat. */
const bearingTop=(seat:number):number=>Math.min(seat+.12,-.3795);
/** The Zubr II's slew bearing with a low armoured ring guard round it (16 sides). */
function casemateBearing({add,q,seat}:Built):void {
 slewBearing(add,q,0,0,seat,bearingTop(seat),.258);
 const profile=[[.27,0],[.30,0],[.30,.07],[.27,.07]].map(([r,h])=>new THREE.Vector2(r,h));
 add('paint',new THREE.LatheGeometry(profile,16).toNonIndexed(),0,seat-.004,0);
}

function supportHalfWidth(l:NationalRoofLoadout,w:number):number {
 return w*nationalMount(l.mount).halfShare;
}

/**
 * Release 227 land stage (geometry critic CN4-2 on the Yun's faceted station, and the same yoke under the Hetman II's,
 * the Wilk's and both Zubrs' stations: "its trunnion is modelled through solid uprights, and the whole pitch group
 * recoils 25 mm through them"; UAPL-R6C-2: the Zubr's sight foot slid through the cheek's top; UAPL-R6C-3: the cheeks'
 * outer and end faces lay in the cross-beam's planes): the yoke of a bored-trunnion row. Each cheek stops 5 mm under
 * the pitch group's trunnion pin (r .055); a bearing housing (a bored ring, r .058 to .073, capped at its outer end)
 * sits 13 mm into the cheek's top round the pin, so the pin turns in 3 mm of air and the pitch group never passes
 * through its yoke; the cross-beam ends 2 mm inside the cheeks' outer faces and its front and back faces 2 mm inside
 * theirs. The pitch group recoils 1.5 mm (`auxiliaryRecoilM`), half that air, so the pin keeps 1.5 mm from its bore. The plain yoke's
 * span, heights and the bosses' outer form are kept, so the station's silhouette does not change. The fork, shield and
 * drum rows had the same defects (the Zoria's, Hetman's, Sich's, Husarz's, Bulat-M's, Bars-M's and Bastion-M's stations:
 * the pin through solid cheeks and bosses, 25 mm of recoil through them, the box or drum 22.5 mm through the boss, and on
 * the 12.7 mm fork and shield stations the sight foot 1.5 mm through the cheek's top) and are bored as well.
 */
const TRUNNION = {pin: .055, air: .003, outer: .073, length: .065, cap: .003, cheekTop: -.060, sides: 16} as const;
function boredYoke({add,q}:Built,half:number,drive:1|-1):void {
 // the bore's flats stand the air off the pin's (circumscribed) radius
 const T=TRUNNION,n=T.sides,bore=(T.pin+T.air)/Math.cos(Math.PI/n);
 cutYoke(add,q,{arm:half+.028,t:.044,foot:-.38,beamTop:-.30,low:.084,high:.058,top:T.cheekTop,drive,beamDepth:.150});
 // the bored housing (16 sides) capped at its outer end, 13 mm into the cheek's top
 for(const side of [-1,1]as const){
  boredBearing(add,side,bore,T.outer,half+.045-T.length/2,half+.045+T.length/2,n);
  // the bearing cap's saddle down onto the arm, in two shoulders: their inner faces end inside the housing's wall, so the
  // pin's air stays open under it (293: one solid block reached the pin's underside and it rubbed there when it recoiled)
  for(const z of [-1,1])add('paint',box(.040,.030,.016),side*(half+.028),T.cheekTop-.010,z*.044);
 }
}

/** One station as its parts see it: the sink round the bore, the detail tier, the roof's height under the bore, and the gun
 * and pivot for pieces laid in the turret's frame. */
interface Built {readonly add:StationSink;readonly q:boolean;readonly seat:number;readonly g:Gun;readonly at:Point}
type StationPart=(s:Built,l:NationalRoofLoadout,w:number)=>void;
/** One row per mount type (nationalRoofConfig.ts NationalRoofMount). Release 227 S0 (2026-10-16): the per-mount
 * pieces that were branches on l.mount are table rows, so a new mount adds a row and changes no existing station. */
interface NationalMountRow {
 /** The yoke's half span as a share of the receiver width (nationalStationWidth). */
 halfShare:number;
 /** The pitching housing (shield, shroud, wedge or drum jacket) round the gun. */
 housing:StationPart;
 /** The ammunition feed (default: the drum on a drum mount, else the box) and the sight (default: the side sight). */
 feed?:StationPart;
 sight?:StationPart;
 /** The slew bearing at the station's foot (default: the plain bearing). */
 bearing?:(s:Built)=>void;
 /** Factory-bucket stock authored after the station is finished (e.g. a night lens through captureAuxiliaryStock). */
 finish?:(P:TankBuilderPort,l:NationalRoofLoadout,x:number,y:number,z:number,w:number)=>void;
 /** false: the 12.7 mm gun is laid without the open cradle's tray and rails (the mount carries its own). */
 cradle?:boolean;
}
const NATIONAL_MOUNTS:Readonly<Partial<Record<NationalRoofMount,NationalMountRow>>>={
 fork:{halfShare:.5,housing:forkHousing},
 shield:{halfShare:.5,housing:shieldHousing},
 wedge:{halfShare:.74,housing:wedgeHousing},
 drum:{halfShare:.74,housing:drumHousing,feed:drumFeed},
 cradle:{halfShare:.5,housing:cradleShield,feed:cradleFeed},
 casemate:{halfShare:.74,housing:casemateHousing,feed:casemateFeed,sight:casemateSight,bearing:casemateBearing,
  finish:casemateIlluminator},
};
function nationalMount(mount:NationalRoofMount):NationalMountRow {
 // the classic cupola emplacement has no station row: fitDonorTurret builds it with nationalCupolaPintle
 if(mount==='pintle')throw new Error("national roof station: a 'pintle' emplacement is built by nationalCupolaPintle, not nationalRoofWeapon");
 const row=NATIONAL_MOUNTS[mount];
 if(!row)throw new Error(`national roof station: no mount row for '${mount}'`);
 return row;
}
