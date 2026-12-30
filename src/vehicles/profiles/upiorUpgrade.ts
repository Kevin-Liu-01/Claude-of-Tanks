// Upior turret (284, Kevin 12-14: "redesign the upior turret too"). A low faceted two-man turret in the same
// PL-01 plate language as the 284 hull: one welded shell from a stowage bustle to the ring front, two wedge
// cheeks in plan that flank the open gun channel, a diamond side section (lower plates rake out, upper plates
// rake in), a gunner sight in the right (-x) cheek roof, a commander panoramic sight beside his hatch, a remote
// 12.7 mm station on the roof (Kevin 12-14: "add a remote turret on top"), and the single Spike cell in an armoured box
// carried off the left (+x) shell on two arms. The gun, ring,
// pivots and the channel the gun sweeps through (cheek faces x 0.275, shell front z 0.17) are as before; since 292 a
// shield on the cheeks' own planes fills that channel and lifts with the gun.
import {KIT,muzzleBore} from './kit.ts';
import { antennaPart } from './antennaPart.ts';
import {sectionSolid} from './sectionSolid.ts';
import {shieldAcross,type ZY} from './cheekMatchedShield.ts';
import {weaponAssembly} from './weaponStock.ts';
import {strappedPack,attachedCage} from './modernizationFittings.ts';
import {addEscortFieldKit} from './escortFieldKit.ts';
import {ESCORT_FIELD_KITS,upiorRide} from '../escortFieldKitLayout.ts';
import {launchCellParts,perforatedPlate} from './missileCanisterStock.ts';
import {markVehicleNightLens} from '../vehicleNightLighting.ts';
import {markSmokeTube} from '../vehicleAuxiliaryGeometry.ts';
import {nationalRoofWeapon} from './nationalRoofWeapon.ts';
import type {NationalRoofLoadout} from '../nationalRoofConfig.ts';
import type {TankBuilderPort} from '../tankFactoryCore.ts';
const {box,cylX,cylY,cylZ}=KIT;
type Ring=[number,number][];
/** Spike cell mouths in turret space: the launcher registry (fleetLauncherMuzzles) fires from here. 286 (Kevin 12-14,
 *  IFV balance decision 3: "8 Spikes + 2700 hp + twin cell"): a second cell stacks .22 under the first, the Redback's
 *  twin pitch; under, not over, so the box keeps the turret roof's line and the remote station's sightline (the box's
 *  floor clears the hull's highest roof part by 3.4 cm through a full traverse). */
export const UPIOR_LAUNCH_MOUTH=[1.27,.40,.83] as const;
export const UPIOR_LAUNCH_MOUTH_LOW=[1.27,.18,.83] as const;
const [LX,LY]=UPIOR_LAUNCH_MOUTH;
const LY2=UPIOR_LAUNCH_MOUTH_LOW[1];
/** 284 (Kevin 12-14: "add a remote turret on top"): a WKM-B 12.7 mm armoured remote station on the roof's left rear,
 *  the Polish heavy machine gun the Zubr II carries (nationalRoofConfig.ts), on the shared roof-weapon stock. */
const UPIOR_RWS:NationalRoofLoadout=Object.freeze({name:'Upior remote WKM-B 12.7 mm station',caliber:12.7,mount:'casemate',
  feedSide:-1,axisHeight:.50,muzzleZ:1.10,eyes:'monocle-right',eyeRadius:.15,roof:'split-panels',roofZ:-.04,lamp:'square'});
/** The station's bearing seat (turret frame). The roof falls from 0.567 to 0.552 m across the station's footprint
 *  toward the bustle; the seat sits 1 cm under its low edge so the ring guard stands in the roof all round
 *  (tank-sealed-check). */
export const UPIOR_RWS_SEAT=[.42,.545,-.80] as const;
/** Shell: bottom half-width, waist half-width at y .30, roof half-width, roof height. */
function shellRing(bottom:number,waist:number,roof:number,top:number,floor=-.01):Ring {
  return [[-bottom,floor],[bottom,floor],[waist,.30],[roof,top],[-roof,top],[-waist,.30]];
}
/** The cheeks' crown line at the channel (cheek rings' inner top edge) in the gun frame (trunnion y .35, z .76): 7.6
 *  degrees down from the shell to z .60, then 20.7 degrees to the nose at .97, and on past it at that slope. */
const upiorCrownY=(z:number):number=>z<=-.16?.17+(-.16-z)*(.06/.45):.17-(z+.16)*(.14/.37);
/** The shield stands 2.3 cm off the channel faces; its front carries on the cheeks' plan sweep (.44 m out over .37 m back)
 *  from the cheek noses to the gun, cut square within SHIELD_POINT_X. */
const SHIELD_HALF_W=.252,SHIELD_POINT_X=.12;
/** One side section of the shield at |x| = a: crown on the cheeks' two slopes, a front edge at the cheeks' waist height
 *  (.27) with the lower plate raked back under it, and an underside inside the drum the pitch sweep clears. */
function upiorShieldSection(a:number):ZY[] {
  const front=.215+(SHIELD_HALF_W-Math.max(a,SHIELD_POINT_X))*(.37/.44);
  return [[-.46,-.05],[-.46,upiorCrownY(-.46)],[-.16,.17],[.205,upiorCrownY(.205)],[front,upiorCrownY(front)],[front,-.09],
    [front-.07,-.25],[-.05,-.285],[-.30,-.17]];
}
/** One cheek, x from the channel face out; mirrored for side -1. */
function cheekRing(side:number,outer:number,top:number):Ring {
  const r:Ring=[[.275,.01],[outer-.08,.01],[outer,.27],[outer-.20,top],[.275,top]];
  return side<0?r.map(([x,y])=>[-x,y] as [number,number]).reverse():r;
}
export function buildUpiorUpgrade(P:TankBuilderPort):void {
  // the ring is drawn at 1.94 on the 1.20 m track run (Kevin 12-14) and rides the run's top down with the hull (Kevin
  // 12-17, UPIOR_RIDE_DY; afvFamily.ts turretPivot)
  const ringY=upiorRide(1.94);
  P.turretG.position.set(-.10,ringY,-.74);P.gunG.position.set(0,.35,.76);
  P.add('turret',cylY(.74,.80,.10,32),0,-.045,-.10);
  // Shell: the bustle overhangs the ring rear, raised clear of the hull roof furniture as it traverses.
  P.add('turret',sectionSolid([
    {z:-1.52,ring:shellRing(.58,.66,.50,.46,.12)},
    {z:-1.36,ring:shellRing(.80,.92,.74,.55,.06)},
    {z:.17,ring:shellRing(.96,1.08,.84,.58)},
  ]));
  // Bustle seam and the shell's rear bolt strip.
  P.addEquipment('turretDetail',box(1.18,.03,.03),0,.30,-1.45);
  for(const side of [-1,1]){
    // Wedge cheeks: full width at the shell front, raked in plan and in elevation to a narrow nose.
    P.add('turret',sectionSolid([
      {z:.15,ring:cheekRing(side,1.08,.58)},
      {z:.60,ring:cheekRing(side,.94,.52)},
      {z:.97,ring:cheekRing(side,.50,.38)},
    ]));
    // Cheek-face appliqué break line and the add-on plate bolts.
    P.addEquipment('turretDetail',box(.03,.03,.46),side*1.03,.27,.40,0,-side*.30,0);
    for(const z of [.24,.44,.64])P.addEquipment('turretDark',cylX(.016,.012,8),side*(1.075-(z-.15)*.29),.19,z);
    // three smoke dischargers a side on the shell flank, marked as launchers (271, Main: the salvo is the drawn mouths)
    P.addEquipment('turretDetail',box(.10,.12,.36),side*.96,.46,-.18,0,side*.10,0);
    for(let i=0;i<3;i++)P.addEquipment('turretDark',markSmokeTube(cylZ(.04,.16,12)),side*.97,.47,-.06-i*.11,-.38,side*.42,0);
    // Bustle-corner antennas, short enough that the remote station's barrel passes over them.
    P.addEquipment('turretDetail',cylY(.05,.06,.08,12),side*.50,.53,-1.30);
    P.addEquipment('turretDark',antennaPart(cylY(.009,.009,.40,8)),side*.50,.77,-1.30);
    // Roof grab rails along the shell edge.
    P.addEquipment('turretDetail',box(.025,.025,.62),side*.78,.62,-.78);
    for(const z of [-1.05,-.51])P.addEquipment('turretDetail',box(.025,.06,.025),side*.78,.59,z);
  }
  // Roof hatches over the fitted seats (crewSeatGroups): the gunner forward right (-x) under his sight, the commander
  // behind him near the centreline with a ring of five vision blocks (angle 0 = straight ahead) on the hatch's front arc.
  const hatch=(x:number,z:number,r:number)=>{
    P.addEquipment('turretDetail',cylY(r,r+.01,.04,24),x,.60,z);
    P.addEquipment('turretDark',box(.12,.02,.05),x,.63,z-r+.04);
  };
  hatch(-.55,-.22,.24);
  hatch(-.20,-.90,.27);
  for(const a of [-1.4,-.7,0,.7,1.4])
    P.addModuleVisual('optics','turretGlass',box(.10,.04,.012),-.20+Math.sin(a)*.33,.60,-.90+Math.cos(a)*.33,0,a,0);
  // Gunner sight: an armoured box let into the right (-x) cheek roof ahead of the gunner, glass to the front.
  P.addEquipment('turretDetail',box(.24,.15,.30),-.62,.60,.22);
  P.addModuleVisual('optics','turretGlass',box(.17,.08,.014),-.62,.61,.378);
  P.addEquipment('turretDetail',box(.26,.02,.04),-.62,.685,.40);
  // Commander panoramic sight beside his hatch on the right (-x): low pedestal, rotating head, two glass faces.
  const [CX,CZ]=[-.60,-.66];
  P.addEquipment('turretDetail',cylY(.12,.15,.20,16),CX,.68,CZ);
  P.addEquipment('turretDetail',box(.30,.20,.26),CX,.88,CZ);
  P.addModuleVisual('optics','turretGlass',box(.20,.09,.012),CX,.89,CZ+.136);
  P.addEquipment('turretDetail',box(.32,.025,.28),CX,.995,CZ);
  for(const dx of [-.11,.11])P.addEquipment('turretDark',cylX(.018,.015,8),CX+dx,.89,CZ+.136);
  // Meteorological mast at the rear centre of the roof.
  P.addEquipment('turretDetail',cylY(.035,.04,.26,10),0,.71,-1.18);
  P.addEquipment('turretDark',box(.06,.06,.06),0,.86,-1.18);
  // Gun shield (292, Kevin 12-29): the cheeks' own planes carried across the channel, elevating with the gun, a squared
  // housing round the tube standing out of it. The trunnion drum it hides sits inside the crown line.
  P.add('gunMount',cylX(.115,.54,28),0,0,-.06);
  P.add('gunMount',shieldAcross([0,SHIELD_POINT_X,SHIELD_HALF_W],upiorShieldSection));
  const housing=(w:number,lo:number,hi:number,c:number):Ring=>[[-w+c,lo],[w-c,lo],[w,lo+c],[w,hi-c],[w-c,hi],[-w+c,hi],[-w,hi-c],[-w,lo+c]];
  P.add('gunMount',sectionSolid([
    {z:-.10,ring:housing(.115,-.11,.11,.035)},
    {z:.26,ring:housing(.115,-.11,.11,.035)},
    {z:.50,ring:housing(.088,-.085,.085,.03)},
  ]));
  P.add('gunMountDark',cylZ(.082,.03,P.q?24:14),0,0,.505);
  // bolted joint of the shield's crown plates, on the cheeks' break line
  for(const side of [-1,1])for(const z of [-.36,-.24])P.add('gunMountDark',cylY(.012,.012,.012,8),side*.20,upiorCrownY(z)+.004,z);
  KIT.buildGun(P,{len:2.40,r:.035,sleeve:false,collar:true,baseR:.085});
  muzzleBore(P,{len:2.40,r:.035});
  // Coaxial port in the +x cheek front face, beside the channel.
  P.addEquipment('turretDark',cylZ(.022,.06,10),.30,.30,.96);
  // Twin installed Spike cells (286) in an armoured box on two arms off the left (+x) shell. The mouths are the
  // launcher registry's; the housing/supports are missile-rack module stock.
  weaponAssembly(P,()=>{
    for(const z of [-.18,.46])P.addEquipment('turretDetail',box(.28,.10,.14),1.06,LY-.08,z);
    // Four housing walls and a mid wall between the cells surround the recessed bores; no cap crosses a mouth.
    const top=LY+.111,floor=LY2-.111,mid=(top+floor)/2,tall=top-floor+.018;
    for(const x of [LX-.102,LX+.102])P.addEquipment('turretDetail',box(.018,tall,1.15),x,mid,.255);
    for(const y of [top,(LY+LY2)/2,floor])P.addEquipment('turretDetail',box(.186,.018,1.15),LX,y,.255);
    // 2026-10-21 (owner: launch tubes "like the object 695, and tagil"): a perforated front plate 2 cm inside the
    // walls and a rear plate close the housing; each Spike cell is a rim collar 2 cm proud of the walls with a dark
    // liner and sealed terminal 45 cm deep.
    const plateH=tall-.026;
    P.addEquipment('turretDetail',perforatedPlate(.196,plateH,.02,[[0,LY-mid],[0,LY2-mid]],.082,P.q?24:12),LX,mid,.81);
    P.addEquipment('turretDetail',box(.196,plateH,.02),LX,mid,-.30);
    for(const y of [LY,LY2]){
      const cell=launchCellParts({bore:.073,wall:.018,proud:.04,behind:.02,depth:.45,segments:[24,12]},P.q,LX,y,.81);
      P.addEquipment('turretDetail',cell.rim);
      P.addEquipment('turretDark',cell.bore);
    }
  });
  // Searchlight on the shell front wall above the gun channel.
  P.addEquipment('turretDetail',box(.26,.08,.10),0,.54,.21);
  P.addEquipment('turretGlass',markVehicleNightLens(box(.20,.04,.015),'headlight'),0,.545,.265);
  // Remote weapon station on the roof's left rear.
  nationalRoofWeapon(P,UPIOR_RWS_SEAT,null,UPIOR_RWS);
  // The casemate's ring guard (nationalRoofWeapon.ts casemateBearing) is a lathe open on its inner face; on this low roof a
  // chase camera sees its back faces through the 1 cm gap to the bearing (tank-sealed-check). A fixed 32-sided disc closes
  // that well without touching the shared stock: its rim (r .276, past the guard's inner edge at .27 at any yaw, inside its
  // outer wall at .30) lies in the guard's hollow, and its top stands 2 mm under the guard's top so the two never z-fight.
  {const [x,b,z]=UPIOR_RWS_SEAT;P.addEquipment('turretDetail',cylY(.276,.276,.078,32),x,b+.025,z);}
  // Bustle stowage basket and a strapped pack on the bustle roof.
  attachedCage(P,'turret',[0,.32,-1.76],1.20,.30,.22);
  strappedPack(P,'turret',[.30,.62,-1.30],[.28,.14,.24]);
  addEscortFieldKit(P,ESCORT_FIELD_KITS.upior);
  P.topY=1.35;
  P.turretG.userData.upiorModernization={revision:'faceted-two-man-284',raisedPivotM:ringY};
}
