import { tankSeedId } from '../tankIdAliases.ts';
import { armouredCase, bolts, liftingEye, ringPoints, serviceHatch, sightWindow, slewHousing, trunnionArms } from './remoteGunStation.ts';
import { bevelled, cutPlate, turnedY, type XYZ } from './stationHardware.ts';
import { bucketSink, placed } from './stationSlots.ts';
import { LEOPARD_A7_FORWARD_CHEEK, LEOPARD_X_CHEEKS, LEOPARD_X_WEDGES, leopardA7ForwardCheekRing, leopardXCheekBacks,
  leopardXCheekStations, leopardXShellRing, leopardXWedgePieces, type LeopardXCheekFront } from '../leopardXWedges.ts';
import { antennaPart } from './antennaPart.ts';
import { captureAuxiliaryStock } from './auxiliaryStation.ts';
import { withSpareTrackRun } from '../spareTrackSeat.ts';
import { addFieldRoofWeapon } from './fieldRoofWeapon.ts';
import { markSmokeTube } from '../vehicleAuxiliaryGeometry.ts';
// Four additive, independently authored source-study Leopards. No donor
// builder, source loader, external topology, or texture is used here.
import * as THREE from 'three';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import { KIT, FITTINGS, orientedSlab } from './kit.ts';
import { markFixedPaintedPanel } from './fixedPaintedPanel.ts';
import { addLeopardTurretWithGunOpening, addLeopardMovingMantlet } from './leopardGunOpening.ts';
import { sectionSolid, type SolidSection } from './sectionSolid.ts';
import { bindPartitionedEraCover } from './sourceEraCover.ts';
import { markEraFurniture } from './eraHitFaces.ts';
import { addLeopardA5XSourceDetails } from './leopardA5XDetails.ts';
import { leopardReturnRollers } from './leopardReturnRollers.ts';
import { lineUpperReturnBand } from '../upperReturnBandStock.ts';
import { cappedSmokeLauncherGeometry } from '../smokeLauncherGeometry.ts';
import { machinedRing } from '../machineGunGeometry.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';
import { addVehicleGhillieSuit } from '../ghillieSuit.ts';

const { box, cylX, cylY, cylZ, torus } = KIT;
type Station = readonly [z: number, half: number, bottom: number, top: number];
type ShellStation = readonly [z: number, left: number, right: number, bottom: number, top: number];
interface Datum {
  readonly widthM: number;
  readonly hullLengthM: number;
  readonly overallLengthM: number;
  readonly heightM: number;
  readonly turretPivot: readonly [number, number, number];
  readonly trunnion: readonly [number, number, number];
  readonly muzzleZ: number;
}

// Physical meters in the same hull-centered, ground-zero frame as the local
// source receipt. These are integration datums, not self-certifying tests.
export const LEOPARD_X_DATUMS: Readonly<Record<string, Datum>> = Object.freeze({
  leo2a7v: { widthM: 4, hullLengthM: 7.72, overallLengthM: 10.97, heightM: 2.64,
    turretPivot: [0, 1.79, .52], trunnion: [0, 2.0326, 2.02], muzzleZ: 6.969 },
  leo2a6m: { widthM: 3.98, hullLengthM: 7.72, overallLengthM: 10.97, heightM: 3.03,
    turretPivot: [.006, 1.719, .508], trunnion: [-.0005, 2.0894, 1.95], muzzleZ: 7.025 },
  leo2a5m: { widthM: 3.77, hullLengthM: 7.72, overallLengthM: 9.96, heightM: 2.62,
    turretPivot: [-.05, 1.65, .36], trunnion: [-.1273, 1.908, 1.91], muzzleZ: 6.10 },
  leo2a5: { widthM: 3.75, hullLengthM: 7.72, overallLengthM: 9.97, heightM: 2.64,
    turretPivot: [0, 1.662, .661], trunnion: [.0238, 1.9979, 1.659], muzzleZ: 6.11 },
});

/** A national fit of a source-study Leopard (release 265): the Danish 2A5 DK and 2A7 DK (profiles/leopard2Dk.ts) drop
 * the German build's PERI R17 head and remote 30 mm station for their own kit. */
export interface LeopardXKit { readonly danish?: boolean }

function begin(P: TankBuilderPort, d: Datum): void {
  P.hullG.position.set(0, 0, 0);
  P.turretG.position.set(...d.turretPivot);
  P.gunG.position.set(d.trunnion[0] - d.turretPivot[0],
    d.trunnion[1] - d.turretPivot[1], d.trunnion[2] - d.turretPivot[2]);
  P.topY = d.heightM - d.turretPivot[1];
}

/** A geometric tub, not a family hull template. The concave shoulder keeps
 * lower armor inboard of the moving belt until the return-run clearance. */
function tub([z, half, bottom, top]: Station, shoulderY: number): SolidSection {
  const keel = Math.min(.99, half * .82);
  const shoulder = Math.min(top - Math.min(.055, (top - bottom) * .18),
    Math.max(bottom + .01, shoulderY));
  return { z, ring: [
    [-keel, bottom], [keel, bottom], [keel + .014, shoulder],
    [half, shoulder], [half, top], [-half, top], [-half, shoulder], [-keel - .014, shoulder],
  ] };
}

function shellSection(d: Datum, station: ShellStation, bevelWidth=.12,upperDepth=.16): SolidSection {
  const x = d.turretPivot[0], y = d.turretPivot[1];
  return { z: station[0] - d.turretPivot[2],
    ring: leopardXShellRing(station,bevelWidth,upperDepth).map(([px,py]) => [px - x, py - y] as [number, number]) };
}

function shell(P: TankBuilderPort, d: Datum, stations: readonly ShellStation[],
  bevelWidth=.12,upperDepth=.16): void {
  addTurretSections(P,d,stations.map((station) => shellSection(d, station,bevelWidth,upperDepth)));
}

/** The frontal wedge, fitted on the turret's own drawn cheeks (leopardXWedges.ts, which its armour reads too): its root
 *  is the cheeks' front section at their mouth, so no cheek front shows beside it (the owner 2026-10-30 and 2026-11-28:
 *  roots authored inside the cheeks' mouths left their front faces showing round the wedge), then its forward stations. */
function wedge(P:TankBuilderPort,d:Datum,id:keyof typeof LEOPARD_X_WEDGES):void {
  const [x,y,z]=d.turretPivot;
  for(const piece of leopardXWedgePieces(id)) addTurretSections(P,d,piece.map((section)=>({z:section.z-z,
    ring:section.ring.map(([px,py])=>[px-x,py-y] as [number,number])})));
}

function addTurretSections(P:TankBuilderPort,d:Datum,sections:readonly SolidSection[]):void {
  if(d===LEOPARD_X_DATUMS.leo2a5) P.add('turret',sectionSolid(sections));
  else addLeopardTurretWithGunOpening(P,sections,
    d.trunnion[0]-d.turretPivot[0],d.trunnion[1]-d.turretPivot[1],d.trunnion[2]-d.turretPivot[2]);
}

function equip(P: TankBuilderPort, d: Datum, bucket: string, geometry: THREE.BufferGeometry,
  x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
  P.addEquipment(bucket, geometry, x - d.turretPivot[0], y - d.turretPivot[1], z - d.turretPivot[2], rx, ry, rz);
}

/** Actual open sight approach: closed floor, two closed armor reveals, and
 * rear bulkhead. The glass is behind the opening; no hidden face spans it.
 * (Its cheeks' numbers live in leopardXWedges.ts, which fits the wedge on them.) */
function opticPocket(P: TankBuilderPort, d: Datum, cfg: LeopardXCheekFront): void {
  const { x0, x1, floor, roof } = cfg, back = cfg.body[0];
  const { left, right, floor: sightFloor } = leopardXCheekStations(cfg);
  // each starts on the body's front section (leopardXCheekBacks), then runs to its own stations
  const backs = leopardXCheekBacks(cfg);
  const from = (ring: readonly (readonly [number, number])[], stations: readonly ShellStation[]): SolidSection[] => [
    { z: backs.z - d.turretPivot[2], ring: ring.map(([x, y]) => [x - d.turretPivot[0], y - d.turretPivot[1]] as [number, number]) },
    ...stations.map((station) => shellSection(d, station))];
  addTurretSections(P,d,from(backs.left,left));
  if(cfg.sourceA7Cheek)a7ForwardCheek(P,d,backs.right);
  else addTurretSections(P,d,from(backs.right,right));
  addTurretSections(P,d,from(backs.floor,sightFloor));
  const mid = (x0 + x1) / 2;
  // the window wall fills the approach's back from its floor to the body's top, where the cheeks start (it stood 1 cm in
  // from the cheeks and 2.5 cm off the floor, framed in body face: leo2a7-cheeks-fenders-280)
  const wallTop = Math.max(roof, cfg.body[4]);
  equip(P, d, 'turretDark', box(x1 - x0, wallTop - floor, .055), mid, (floor + wallTop) / 2, back + .025);
  equip(P, d, 'turretGlass', box(x1 - x0 - .09, roof - floor - .12, .012), mid,
    (floor + roof) / 2, back + .060);
  equip(P, d, 'turretDetail', box(x1 - x0 + .04, .028, .18), mid, roof + .007, back + .02);
}

function a7ForwardCheek(P:TankBuilderPort,d:Datum,back:readonly (readonly [number,number])[]): void {
  // Actual source positive cheek is not transversely flat (leopardXWedges.ts LEOPARD_A7_FORWARD_CHEEK); it starts as the
  // body's own front section right of the sight's approach. The negative-X optic opening remains independent.
  const local=(ring:readonly (readonly [number,number])[])=>ring.map(([x,y])=>[
    x-d.turretPivot[0],y-d.turretPivot[1],
  ] as [number,number]);
  addTurretSections(P,d,[{z:LEOPARD_X_CHEEKS.leo2a7v.body[0]-d.turretPivot[2],ring:local(back)},
    ...LEOPARD_A7_FORWARD_CHEEK.map((row)=>({z:row[0]-d.turretPivot[2],ring:local(leopardA7ForwardCheekRing(row))}))]);
}

function mainGun(P: TankBuilderPort, d: Datum, radius: number, long: boolean): void {
  const length = d.muzzleZ - d.trunnion[2];
  // Release 240 (gun sweep): the A7V and A5M trunnions stand only 19-25 cm over the deck round the turret, and their
  // mounts hung under it. The .275 m bearing drum stood in the deck at every pitch (A7V 1.758 under 1.796, A5M 1.633
  // under 1.662), so neither gun had a clear pitch at any yaw. The rocker's -.205 keel took the deck in depression abeam,
  // and the kit's breech collar (.177 m at its rear, recoiling) took it at full elevation. Both now sit inside the rocker:
  // a .16 m drum, a keel 1 cm under the barrel tube, and a collar no wider than the tube's root. The nose's receiving
  // collar (.195 m, 7-10 cm under the barrel) took the engine deck astern; it now stands 2 cm proud of the sleeve.
  const trimmed = d !== LEOPARD_X_DATUMS.leo2a6m;
  KIT.buildGun(P, { len: length, r: radius, baseR: radius * (trimmed ? 1 : 1.6),
    sleeve: true, evac: long ? .43 : .35, evacR: 1.66, collar: true, paintSleeveBands: true });
  // (the 2A7 DK's Barracuda wrap, 265 r6-r12 a sand sleeve and coat bands, 267 a khaki sleeve, is its coat: the coat is
  // the cover, catalogCamoPainter paintBarracuda; profiles/leopard2Dk.ts)
  // The existing physical collar pitches but is not part of barrel recoil.
  const fit=d===LEOPARD_X_DATUMS.leo2a7v
    ? {crown:.515,noseZ:1.10,noseRoof:.145,drumR:.16,keel:-.13,collarR:.14}
    : d===LEOPARD_X_DATUMS.leo2a6m
      ? {crown:.390,noseZ:1.24,noseRoof:.105}
      : {crown:.445,noseZ:1.04,noseRoof:.120,drumR:.16,keel:-.11,collarR:.12};
  addLeopardMovingMantlet(P,fit);
  P.add('gunDark', cylZ(radius * .84, .016, 24), 0, 0, length + .001);
  P.add('gun', torus(radius * .93, radius * .10, 24, 6), 0, 0, length + .007, Math.PI / 2);
  P.addEquipment('gun', box(.066, .055, .15), 0, radius + .025, length - .41);
}

/** A5's complete gun includes the breech behind the trunnion and a long
 * armored moving mantlet. These are physical parts, not diagnostic masks. */
function a5Gun(P: TankBuilderPort, d: Datum): void {
  const [gx,gy,gz]=d.trunnion;
  const length=d.muzzleZ-gz;
  KIT.buildGun(P,{len:length,r:.0795,baseR:.175,sleeve:false,evac:null});
  const add=(geometry:THREE.BufferGeometry,x:number,y:number,z:number) =>
    P.add('gun',geometry,x-gx,y-gy,z-gz);
  const breech:Station[]=[[-.062,.246,2.025,2.085],[.002,.246,1.75,2.188],
    [.05,.246,1.639,2.072],[.15,.246,1.64,2.00],
    [.55,.246,1.64,2.03],[.65,.295,1.64,2.14],[.96,.295,1.627,2.20],
    [1.055,.295,1.64,2.173]];
  P.add('gun',sectionSolid(breech.map(([z,half,bottom,top])=>({z:z-gz,
    ring:[[-half+.024-gx,bottom-gy],[half+.024-gx,bottom-gy],
      [half+.024-gx,top-gy],[-half+.024-gx,top-gy]]}))));
  add(cylZ(.174,1.60,28),.024,1.997,1.47);
  P.add('gunMount',cylX(.224,.70,28),.048-gx,2.017-gy,1.659-gz);
  for(const x of [-.194,.292]) add(cylZ(.043,.58,16),x,1.885,1.306);
  add(cylZ(.169,.22,28),.024,1.997,2.355);
  add(cylZ(.1484,.060,28,.169),.024,1.997,2.495);
  add(cylZ(.1484,.753,28),.024,1.997,2.9015);
  a5Evacuator(P,d);
  add(cylZ(.130,.075,28),.024,1.997,4.13);
  add(cylZ(.107,1.63,28),.024,1.997,5.015);
  add(cylZ(.094,.77,28),.024,1.997,5.69);
  // Original first-party folded mantlet loft, with the measured exposed top
  // descending toward the cannon sleeve; the cannon remains independently
  // visible below it in the shallow air channel.
  P.add('gunMount',sectionSolid([
    {z:1.80-gz,ring:[[-.17-gx,2.23-gy],[.09-gx,2.23-gy],[.09-gx,2.48-gy],[-.17-gx,2.48-gy]]},
    {z:1.85-gz,ring:[[-.17-gx,2.23-gy],[.09-gx,2.23-gy],[.09-gx,2.51-gy],[-.17-gx,2.51-gy]]},
    {z:2.00-gz,ring:[[-.15-gx,2.19-gy],[.12-gx,2.19-gy],[.12-gx,2.489-gy],[-.15-gx,2.489-gy]]},
    {z:2.10-gz,ring:[[-.15-gx,2.19-gy],[.12-gx,2.19-gy],[.12-gx,2.489-gy],[-.15-gx,2.489-gy]]},
    {z:2.15-gz,ring:[[-.15-gx,2.16-gy],[.12-gx,2.16-gy],[.12-gx,2.375-gy],[-.15-gx,2.375-gy]]},
    {z:2.50-gz,ring:[[-.17-gx,2.13-gy],[.29-gx,2.13-gy],[.29-gx,2.345-gy],[-.17-gx,2.345-gy]]},
    {z:2.65-gz,ring:[[-.17-gx,2.10-gy],[.29-gx,2.10-gy],[.29-gx,2.331-gy],[-.17-gx,2.331-gy]]},
    {z:2.93-gz,ring:[[-.17-gx,2.06-gy],[.29-gx,2.06-gy],[.29-gx,2.184-gy],[-.17-gx,2.184-gy]]},
    {z:3.23-gz,ring:[[-.16-gx,2.04-gy],[.285-gx,2.04-gy],[.285-gx,2.14-gy],[-.16-gx,2.14-gy]]},
  ]));
  for(const x of [-.157,.277]) P.add('gunMount',sectionSolid([
    {z:1.90-gz,ring:[[x-.013-gx,1.70-gy],[x+.013-gx,1.70-gy],[x+.013-gx,2.34-gy],[x-.013-gx,2.34-gy]]},
    {z:2.37-gz,ring:[[x-.013-gx,1.828-gy],[x+.013-gx,1.828-gy],[x+.013-gx,2.34-gy],[x-.013-gx,2.34-gy]]},
  ]));
  P.add('gunDark',cylZ(.069,.014,28),0,0,length+.001);
  P.add('gun',torus(.075,.0075,28,6),0,0,length+.007,Math.PI/2);
  // Two source-measured MRS housings project to the negative-X muzzle side.
  // The aft bracket and the wider forward box are distinct physical parts.
  add(box(.05922,.06232,.08931),-.0941,1.99791,5.92395);
  add(box(.08771,.06389,.06897),-.08363,1.99795,5.96821);
}

function a5Evacuator(P:TankBuilderPort,d:Datum): void {
  // Source radial section witnesses distinguish the narrow rear collar
  // from the eccentric evacuator. The generic centered cone began too far
  // aft, removing the lower collar and lifting the forward taper off bore.
  // The round collars fore and aft of it ride the bore (gun-collar-fleet-280 R1 batch, Main 2026-12-03: the source rays
  // put their centres 3 mm under it; only the evacuator is eccentric), each grown in height by that offset so its
  // underside stays where the source put it, its width held (the underside rule: at their measured radii the depression
  // floors moved; grown in width too, the sides came closer to the hull). Below the old centre each new section lies
  // inside the old one; the top stands 6.3 mm over the measured 2.12760.
  const onBore=([z,y,rx,ry]:readonly number[]):number[]=>{const o=d.trunnion[1]-y;return [z,d.trunnion[1],rx,ry+o];};
  const rows=[
    onBore([3.278,1.99475,.1328,.13285]),onBore([3.420,1.99475,.1328,.13285]),
    [3.516,2.0366,.1781,.1767],[3.900,2.0365,.1781,.1766],
    [3.950,2.0256,.17555,.1657],[4.000,2.00075,.14515,.14085],
    onBore([4.025,1.9948,.1322,.1322]),onBore([4.125,1.99475,.1307,.13175]),
  ];
  const sections=rows.map(([z,y,rx,ry])=>({z:z-d.trunnion[2],
    ring:Array.from({length:32},(_,i)=>{
      const angle=i*Math.PI/16;
      return [.0238+rx*Math.cos(angle)-d.trunnion[0],
        y+ry*Math.sin(angle)-d.trunnion[1]] as [number,number];
    }),
  }));
  P.add('gun',sectionSolid(sections));
}

// (`flat`, release 240: a 1 cm rim and the guard bars on the disc, 3.4 cm over the deck for the 4.6 cm default, where a
// bustle passes low over the fans)
function fans(P: TankBuilderPort, y: number, z: number, radius = .51, flat = false): void {
  const rim = flat ? .010 : .021, rimY = flat ? .016 : .024, barY = flat ? .016 : .028;
  for (const x of [-.54, .54]) {
    P.addEquipment('hullDark', cylY(radius, radius, .026, 36), x, y, z);
    P.addEquipment('hullDetail', torus(radius - .015, rim, 36, 7), x, y + rimY, z);
    for (let i = -8; i <= 8; i++) {
      const off = i * radius / 9;
      const length = 2 * Math.sqrt(Math.max(0, (radius - .035) ** 2 - off ** 2));
      P.addEquipment('hullDetail', box(Math.max(.04, length), .012, .015), x, y + barY, z + off);
    }
  }
}

function bowFittings(P: TankBuilderPort, y: number, z: number, spareTracks: boolean): void {
  for (const side of [-1, 1]) {
    P.addEquipment('hullDark', box(.35, .17, .09), side * 1.22, y, z);
    P.addEquipment('hullGlass', markVehicleNightLens(box(.22, .085, .014), 'headlight'), side * 1.22, y + .018, z + .05);
    P.addEquipment('hullDetail', box(.41, .025, .18), side * 1.22, y + .108, z - .008);
    for (const x of [1.04, 1.4]) P.addEquipment('hullDetail', cylY(.012, .012, .15, 8), side * x, y + .057, z + .085);
    P.addEquipment('hullDark', cylZ(.092, .12, 12), side * .82, y - .07, z + .06);
    P.addEquipment('hullDetail', torus(.072, .026, 12, 6), side * .82, y - .065, z + .12, Math.PI / 2);
    // VEH-13: each side's three links are one registered run (spareTrackSeat.ts)
    if (spareTracks) withSpareTrackRun(P, { site: `leopardx-bow-links-${side < 0 ? 'L' : 'R'}`, source: 'adhoc',
      rotation: [-.20, 0, 0] }, (P) => {
      for (let i = 0; i < 3; i++) {
        const x = side * (.15 + i * .18);
        P.addEquipment('hullDark', box(.16, .027, .36), x, y + .105, z - .11, -.20);
        P.addEquipment('hullDetail', box(.12, .044, .12), x, y + .135, z - .11, -.20);
        P.addEquipment('hullDetail', cylX(.018, .19, 8), x, y + .125, z + .04);
      }
    });
  }
}

function sternFittings(P: TankBuilderPort, y: number, z: number, half: number): void {
  P.add('hull', box(1.9, .48, .24), 0, y - .37, z + .09);
  for (const side of [-1, 1]) {
    P.addEquipment('hullDark', box(.60, .24, .04), side * (half - .38), y - .05, z - .055);
    for (let i = 0; i < 7; i++) P.addEquipment('hullDetail', box(.53, .014, .024), side * (half - .38), y - .14 + i * .029, z - .084);
    P.addEquipment('hullDark', cylZ(.078, .035, 12), side * .84, y - .40, z - .07);
    P.addEquipment('hullDetail', torus(.07, .022, 12, 6), side * .85, y - .50, z - .09, Math.PI / 2);
    P.addEquipment('hullDetail', box(.19, .083, .052), side * (half - .16), y + .09, z - .04);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * .85, y - .48, z - .11),
      new THREE.Vector3(side * .30, y - .37, z - .13),
      new THREE.Vector3(-side * .65, y - .02, z - .12),
    ]);
    P.addEquipment('hullDark', new THREE.TubeGeometry(curve, 12, .016, 6, false));
  }
}

/** Measured recovery rope only. Its exterior loop is not armored interior;
 * keep the actual tube visible and subject to running-gear clearance. */
function recoveryCable(P:TankBuilderPort,name:string,path:THREE.CatmullRomCurve3,
  segments:number,radius=.018): void {
  const geometry=new THREE.TubeGeometry(path,segments,radius,7,false);
  const mesh=new THREE.Mesh(geometry,P.mats.detail);
  mesh.name=name;
  mesh.userData={appearanceRole:'fittingPaint',combatHitboxRole:'equipment',
    continuityRole:'open-lattice',sourceEquipment:'recovery-cable'};
  mesh.castShadow=mesh.receiveShadow=true;
  P.disposables.push(geometry);
  P.hullG.add(mesh);
}

// Release 240 (the owner: "make sure all tank turrets are clear of hulls"): the station lies under the turret's lower
// body, whose seated underside stands 3 cm over the deck round the ring, and the periscope heads stood 11 cm over the hatch,
// into the turret at rest and through it in traverse; `sink` sets the heads and the handle down into the hatch's frame
// under that underside (they show when the turret is turned off the station).
// `rake`: the plate the station lies on falls toward the bow by this angle (the upper glacis plate), the station flat on
// it, `y` that plate's height under the hatch's middle.
function driver(P: TankBuilderPort, y: number, x: number, z: number, sink = 0, rake = 0): void {
  const at = (dy: number, dz: number): [number, number] =>
    [y + dy * Math.cos(rake) - dz * Math.sin(rake), z + dy * Math.sin(rake) + dz * Math.cos(rake)];
  const [hy, hz] = at(.011, 0);
  P.addHatch('hull', box(.66, .027, .58), x, hy, hz, rake, 0, 0);
  for (let i = -1; i <= 1; i++) {
    const [py, pz] = at(.07 - sink, .18), [gy, gz] = at(.08 - sink, .245);
    P.addEquipment('hullDark', box(.145, .085, .12), x + i * .165, py, pz, rake, 0, 0);
    P.addEquipment('hullGlass', box(.114, .043, .009), x + i * .165, gy, gz, rake, 0, 0);
  }
  const [ly, lz] = at(.041 - Math.min(sink, .03), -.06);
  P.addEquipment('hullDetail', box(.18, .028, .035), x, ly, lz, rake, 0, 0);
}

function roofHatch(P: TankBuilderPort, d: Datum, x: number, y: number, z: number, r = .32): void {
  equip(P, d, 'turretDark', cylY(r + .027, r + .027, .025, 28), x, y + .012, z);
  // 2026-10-11 (fleet-weapons lane, round 3b; wave 348's critics on the Leopard 2A7V: the hatch rings "broken chains of
  // separate dark grey blocks with gaps between them ... loose beads", "chains of loose dark-grey rectangular blocks lying
  // in arcs on the deck ... like rubble"): the periscope heads stand in a continuous armoured collar round the hatch, so
  // they read as the vision blocks of one ring. The collar stays under the heads' tops and inside the roof's envelope.
  equip(P, d, 'turretDetail', machinedRing(r + .03, r + .145, .05, .008, 32), x, y, z);
  P.addHatch('turretHatch', cylY(r, r, .032, 28), x - d.turretPivot[0], y + .039 - d.turretPivot[1], z - d.turretPivot[2]);
  equip(P, d, 'turretDetail', box(.16, .034, .035), x, y + .074, z);
  equip(P, d, 'turretDetail', box(.24, .040, .083), x, y + .041, z - r + .025);
  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * .42;
    equip(P, d, 'turretDark', box(.12, .055, .075), x + Math.sin(a) * (r + .09), y + .055, z + Math.cos(a) * (r + .09), 0, a);
    equip(P, d, 'turretGlass', box(.091, .024, .008), x + Math.sin(a) * (r + .133), y + .063, z + Math.cos(a) * (r + .133), 0, a);
  }
}

function panorama(P: TankBuilderPort, d: Datum, x: number, y: number, z: number): void {
  equip(P, d, 'turretDetail', cylY(.215, .235, .17, 24), x, y + .085, z);
  equip(P, d, 'turretDetail', box(.34, .25, .34), x, y + .286, z);
  equip(P, d, 'turretDark', box(.245, .17, .022), x, y + .30, z + .18);
  equip(P, d, 'turretGlass', box(.19, .119, .01), x, y + .307, z + .196);
  equip(P, d, 'turretDetail', box(.39, .024, .39), x, y + .42, z);
}

function sightHousing(P: TankBuilderPort, d: Datum, x: number, bottom: number,
  z: number, width: number, height: number): void {
  equip(P,d,'turretDetail',box(width,height,.31),x,bottom+height/2,z);
  equip(P,d,'turretDark',box(width-.055,height-.045,.022),x,bottom+height/2,z+.165);
  equip(P,d,'turretGlass',box(width-.115,height-.105,.010),x,bottom+height/2,z+.182);
  equip(P,d,'turretDetail',box(width+.035,.026,.38),x,bottom+height+.009,z+.015);
}

function mg(P: TankBuilderPort, d: Datum, x: number, y: number, z: number, remote = false,
  lengthScale = 1, heightScale = 1, automatic = remote): void {
  equip(P, d, 'turretDetail', cylY(.12, .15, remote ? .23 : .105, 20), x, y + (remote ? .11 : .05), z);
  // 2026-10-07 (round 4): keeps the right-hand feed; the left-hand can would stand in the source-measured roof stations beside these guns (feed-side collision census).
  // 2026-10-08 (owner, 6763d7cc0): `automatic` makes the gun a working remote station (the 2A5M's original 7.62 mm)
  // VH.14 (coordinator ruling 2026-10-14: every drawn gun works): where it is not the remote station it is the working
  // crew-served loader's gun
  const weapon = FITTINGS.pintleMG({ mats: P.mats, cls: 'mag', scale: .76, sourceScale: true, remoteControlled: automatic,
    working: !automatic, ridingCradle: true, tone: 'two-tone', elev: 0, ammo: true, shield: false, ring: false, seed: 260905, feed: 'right' });
  weapon.name = `${tankSeedId(P.spec.id)}RoofMachineGun`; // schema-1 name (tankIdAliases.ts)
  weapon.scale.set(1,heightScale,lengthScale);
  weapon.position.set(x-d.turretPivot[0], y+(remote ? .22 : .08)-d.turretPivot[1], z-d.turretPivot[2]);
  P.turretG.add(weapon);
  if (remote) {
    equip(P, d, 'turretDetail', box(.25, .19, .27), x - .29, y + .30, z);
    equip(P, d, 'turretDark', box(.18, .14, .024), x - .29, y + .31, z + .145);
    equip(P, d, 'turretGlass', box(.115, .086, .01), x - .29, y + .31, z + .163);
  }
}

function smokeBank(P: TankBuilderPort, d: Datum, side: number, x: number, y: number, z: number, count = 8): void {
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / 4), col = i % 4;
    const zz = z + (col - 1.5) * .18 + row * .13;
    const yy = y + row * .17;
    // 2026-10-19 (owner float sweep): launchers stood 23-50 mm off the narrowing flank (leo2a7v); each slides in onto it.
    P.snapGroup(`leo-x-smoke-${side}-${x}-${i}`, () => {
      equip(P, d, 'turretDark', box(.10, .12, .13), side * (x - .045), yy - .045, zz);
      const launcher = cappedSmokeLauncherGeometry(.043, .22, .034, .012, 12);
      equip(P, d, 'turretDetail', launcher.body, side * x, yy, zz, -.48, side * 1.00);
      equip(P, d, 'turretDark', launcher.cap, side * x, yy, zz, -.48, side * 1.00);
    }, { reachM: .10, direction: [-side, 0, 0] });
  }
}

type PlanPoint = readonly [x:number,z:number];

/** First-party panel seams are physically seated on the authored carrier.
 * The hand-planned corner stations describe removable plates, not source
 * vertices. Sampling the carrier keeps each thin rim and bolt attached when
 * its surrounding armor slope is refined. No plane spans an optic opening. */
function surfacePanel(P:TankBuilderPort,d:Datum,owner:'hull'|'turret',corners:readonly PlanPoint[],reactive=false): void {
  const offset=owner==='turret'?new THREE.Vector3(...d.turretPivot):new THREE.Vector3();
  const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const carriers:THREE.Mesh[]=[];
  P.forEachBucketPart([owner,`${owner}ExternalArmor`],geometry=>carriers.push(new THREE.Mesh(geometry,material)));
  const cast=new THREE.Raycaster();
  const project=(x:number,z:number):THREE.Vector3|null=>{
    cast.set(new THREE.Vector3(x-offset.x,8,z-offset.z),new THREE.Vector3(0,-1,0));
    const hit=cast.intersectObjects(carriers,false)[0];
    return hit?hit.point.clone().add(new THREE.Vector3(0,.008,0)):null;
  };
  for(let edge=0;edge<corners.length;edge++) {
    const a=corners[edge],b=corners[(edge+1)%corners.length];
    const path:THREE.Vector3[]=[];
    for(let i=0;i<=8;i++) {
      const p=project(a[0]+(b[0]-a[0])*i/8,a[1]+(b[1]-a[1])*i/8);
      if(p)path.push(p);
    }
    if(path.length!==9)continue;
    const seam=new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path),12,.0045,5,false);
    P.addEquipment(`${owner}Dark`,reactive?markEraFurniture(seam):seam);
    for(const i of [1,4,7]) {
      const p=path[i];
      const bolt=cylY(.017,.019,.013,6);
      P.addEquipment(`${owner}Detail`,reactive?markEraFurniture(bolt):bolt,p.x,p.y+.002,p.z);
    }
  }
  material.dispose();
}

function roofPlateEdges(P:TankBuilderPort,d:Datum,front:number,rear:number,eraPrefix?:string): void {
  // Positive cheek's broad top cover, the narrow opposite outer cheek, and
  // two accessible roof lids. The EMES approach at negative X is untouched.
  const inner=d===LEOPARD_X_DATUMS.leo2a5?.25:d.trunnion[0]+.44;
  const right:PlanPoint[]=[[inner,rear],[1.04,rear+.08],[.66,front],[inner+.04,front+.05]];
  const left:PlanPoint[]=[[-1.24,rear],[-1.11,rear+.04],[-1.10,front-.43],[-1.22,front-.48]];
  if(eraPrefix) {
    bindPartitionedEraCover(P,'turret',`${eraPrefix}_R`,right);
    bindPartitionedEraCover(P,'turret',`${eraPrefix}_L`,left);
    P.destructibleCluster(`${eraPrefix}_R`,()=>surfacePanel(P,d,'turret',right,true));
    P.destructibleCluster(`${eraPrefix}_L`,()=>surfacePanel(P,d,'turret',left,true));
  } else {
    surfacePanel(P,d,'turret',right);
    surfacePanel(P,d,'turret',left);
  }
  for(const side of [-1,1]) surfacePanel(P,d,'turret',[
    [side*.95,-1.55],[side*.39,-1.55],[side*.39,-.68],[side*.95,-.68],
  ]);
}

function hullDeckEdges(P:TankBuilderPort,d:Datum,eraName?:string): void {
  const cover:PlanPoint[]=[[-.88,2.03],[.85,2.03],[.88,3.14],[-.88,3.14]];
  if(eraName) {
    bindPartitionedEraCover(P,'hull',eraName,cover);
    P.destructibleCluster(eraName,()=>surfacePanel(P,d,'hull',cover,true));
  } else surfacePanel(P,d,'hull',cover);
  for(const side of [-1,1]) surfacePanel(P,d,'hull',[
    [side*1.05,-3.27],[side*1.54,-3.27],[side*1.54,-1.74],[side*1.05,-1.74],
  ]);
}

function skirt(P: TankBuilderPort, side: number, rear: number, front: number,
  x: number, inner: number, bottom: number, rearTop: number, frontTop = rearTop): void {
  P.add('hull', orientedSlab(
    [side*inner,bottom,rear], [side*x,bottom,rear], [side*x,bottom,front], [side*inner,bottom,front],
    [side*inner,rearTop,rear], [side*x,rearTop-.09,rear], [side*x,frontTop-.09,front], [side*inner,frontTop,front],
  ));
  for (const z of [rear+.11, front-.11]) {
    const y = rearTop + (frontTop-rearTop)*(z-rear)/(front-rear) - .15;
    P.addEquipment('hullDetail', box(.022,.051,.13), side*(x+.012), y, z);
    P.addEquipment('hullDark', cylX(.015,.018,8), side*(x+.029), y, z);
  }
}

function a7Skirts(P: TankBuilderPort): void {
  // Narrow hanging rear panels and stepped forward AMAP modules are not a
  // uniform four-metre-wide box. These broad dimensions precede rendering.
  const rear=[-3.665,-2.791,-1.939,-1.081,-.219,.642,1.497];
  const outer=[1.933,1.899,1.878,1.951,1.882,1.878];
  const bottom=[1.253,.997,.985,.970,.957,.945];
  const top=[1.478,1.465,1.451,1.441,1.426,1.411];
  const front=[1.50,2.08,2.71,3.305];
  const cap=[1.783,1.700,1.580,1.575];
  for(const side of [-1,1]) {
    for(let i=0;i<6;i++) {
      skirt(P,side,rear[i],rear[i+1]-.012,outer[i],1.855,bottom[i],top[i]+.09);
    }
    P.add('hull',box(.025,.10,5.16),side*1.868,1.54,-1.08);
    for(let i=0;i<3;i++) {
      skirt(P,side,front[i],front[i+1]-.012,1.967,1.855,.922-i*.006,1.54-i*.009);
      skirt(P,side,front[i],front[i+1]-.012,1.912,1.855,1.44-i*.009,cap[i],cap[i+1]);
    }
    a7TerminalSkirt(P,side);
    P.add('hull',box(.30,.39,1.49),side*1.71,1.76,-3.06);
    P.hangMudguard('a7v-x-rear-flap','hullRubber',box(.63,.50,.045),side*1.48,.76,-3.86,.10);
  }
}

/**
 * The 2A7's front fenders (the owner 2026-11-30: "add the front parts of the fenders to the 2a7s"), from the 2A7V's and
 * 2A7DK's photos (leo2a7-cheeks-fenders-280 notes: Commons, the 2A7V at NATO Days 2023 and Bad Frankenhausen 2024, the
 * DK 68.630 at the 2018 tank challenge): over each track at the hull's front corner, from the hull side to the skirt's
 * inner face, a block whose top runs on from the upper glacis and whose front face leans back with the lower glacis,
 * its outer top edge cut; a bolted clamp bar on its bottom ledge, and the black rubber flap of track width hung from it.
 * The two marks' fenders are the same in the photos; the German flap carries a V retaining wire the Danish one does not
 * show. A drawn track guard: no armour plates. (The flap hung 11 cm ahead of everything on a bracket, owner 2026-10-19;
 * the hull's corner face left the track open from above, the owner's mark at x 1.02-1.98, z 2.43-3.21.)
 */
interface A7FrontFender {
  /** the V retaining wire on the flap's face (the 2A7V's photos show it, the 2A7 DK's do not) */
  readonly flapWire: boolean;
}

/** Each mark's front fender: one description, the marks differing only in its fields (the owner 2026-11-30, through Main:
 *  "Match photos"; a further split lands here as a field). */
const A7_FRONT_FENDERS = Object.freeze({ german: { flapWire: true }, danish: { flapWire: false } } as const satisfies
  Record<string, A7FrontFender>);

function a7FrontFenders(P:TankBuilderPort,fender:A7FrontFender): void {
  const inner=1.02,outer=1.855;
  // [z, underside, top]: the back meets the hull's sponson (shoulder 1.51, deck 1.628 at z 2.43); the underside clears
  // the track's top run and the idler's wrap by 4 cm or more
  const rows:readonly (readonly [number,number,number])[]=[[2.43,1.51,1.628],[3.00,1.38,1.52],[3.30,1.30,1.46],
    [3.62,1.21,1.215]];
  for(const side of [-1,1]) {
    const sections:SolidSection[]=rows.map(([z,bottom,top])=>{
      const cut=Math.min(.06,(top-bottom)*.4),bevel=Math.min(.08,cut*4/3);
      const ring:[number,number][]=[[side*inner,bottom],[side*outer,bottom],[side*outer,top-cut],
        [side*(outer-bevel),top],[side*inner,top]];
      return {z,ring:side<0?ring.reverse():ring};
    });
    P.addMudguard(`a7v-x-front-fender-${side}`,'hullPaintedDetail',
      markFixedPaintedPanel(sectionSolid(sections),'a7-fixed-front-fender','hullDetail'));
    // the bolted clamp bar on the ledge, and the flap of track width hung from it
    P.addMudguard(`a7v-x-front-fender-clamp-${side}`,'hullDetail',box(outer-inner-.04,.04,.035),
      side*(inner+outer)/2,1.205,3.625);
    for(let i=0;i<5;i++) P.addEquipment('hullDark',cylZ(.011,.012,8),side*(inner+.10+i*(outer-inner-.20)/4),1.205,3.644);
    P.hangMudguard('a7v-x-front-flap','hullRubber',box(.66,.17,.045),side*1.48,1.10,3.645,-.14);
    if(fender.flapWire) {
      // the flap's V retaining wire (2A7V photos), from its top corners to its bottom centre, on its face
      for(const end of [-1,1]) {
        const top:[number,number]=[side*1.48+end*.30,1.175],low:[number,number]=[side*1.48,1.03];
        const length=Math.hypot(top[0]-low[0],top[1]-low[1]);
        // laid in the flap's leaned plane, 7 mm proud of its face
        P.addEquipment('hullDetail',cylY(.006,.006,length,6),(top[0]+low[0])/2,(top[1]+low[1])/2,3.645+.0292,
          -.14,0,Math.atan2(top[0]-low[0],low[1]-top[1]));
      }
    }
  }
}

function a7TerminalSkirt(P:TankBuilderPort,side:number): void {
  // The source has a fourth terminal module ahead of the three long lower
  // panels. Its outboard face tapers in plan and its lower edge rises.
  const sections:SolidSection[]=[];
  // A 38 mm relief on the hidden inner return clears the unchanged native
  // belt. The exposed source face and tapered outer silhouette stay fixed.
  for(const [z,inner,outer,bottom,top] of [
    [3.302,1.838,2.0,.909,1.421],[3.405,1.838,2.0,.914,1.420],
    [3.58,1.838,1.863,1.030,1.387],[3.61,1.813,1.839,1.050,1.381],
    [3.642,1.8004,1.814,1.071,1.375],[3.644,1.8004,1.807,1.20,1.375],
  ]) {
    const ring:[number,number][]=[
      [side*inner,bottom],[side*outer,bottom],[side*outer,top],[side*inner,top],
    ];
    if(side<0)ring.reverse();
    sections.push({z,ring});
  }
  P.add('hull',sectionSolid(sections));
}

// (release 240: posts and rails top out at 1.80, 4 cm under the turret's low cheek corners, which swing 2 m off the
// ring's axis over the side cage; they stood to 1.905)
function a6HullCage(P: TankBuilderPort): void {
  for(const side of [-1,1]) {
    for(let i=0;i<7;i++) skirt(P,side,-3.65+i*1.01,-2.66+i*1.01,1.805,1.68,
      i<2?1.0:.92,1.68,i===6?1.41:1.68);
    for(let i=0;i<8;i++) {
      const z=-3.90+i*1.00;
      P.addEquipment('hullOpenLattice',box(.035,.82,.035),side*1.972,1.385,z);
      P.addEquipment('hullOpenLatticeDark',box(.26,.035,.044),side*1.86,1.64,z);
    }
    for(let j=0;j<13;j++) P.addEquipment('hullOpenLattice',box(.027,.018,7.05),side*1.972,.983+j*.0675,-.38);
    P.hangMudguard('a6m-x-rear-flap','hullRubber',box(.55,.48,.045),side*1.34,.72,-3.69);
  }
  for(let j=0;j<13;j++) P.addEquipment('hullOpenLattice',box(3.96,.018,.027),0,.983+j*.0675,-3.93);
  for(const x of [-1.96,-.66,.66,1.96]) P.addEquipment('hullOpenLattice',box(.036,.83,.036),x,1.39,-3.93);
}

function a5Skirts(P: TankBuilderPort): void {
  for(const side of [-1,1]) {
    for(const [rear,front,bottom,top] of [
      [1.493,2.274,.896,1.343],[2.274,2.877,.814,1.343],
      [2.877,3.483,.896,1.343],[3.483,3.793,.905,1.432],
    ]) P.add('hull',box(.139,top-bottom,front-rear-.010),side*1.8055,(top+bottom)/2,(front+rear)/2);
    for(const [rear,front,top] of [[1.672,2.269,1.684],[2.277,2.875,1.610],[2.881,3.478,1.509]]) {
      P.add('hull',orientedSlab(
        [side*1.738,1.344,rear],[side*1.779,1.344,rear],[side*1.779,1.344,front],[side*1.738,1.344,front],
        [side*1.738,top,rear],[side*1.779,top-.06,rear],[side*1.779,top-.12,front],[side*1.738,top-.06,front],
      ));
    }
    const rear=[-3.49,-2.65,-1.77,-.91,-.05,.81,1.50];
    for(let i=0;i<rear.length-1;i++) {
      const hem=i===0?1.10:i%2===0?.88:.70;
      P.add('hull',box(.016,1.308-hem,rear[i+1]-rear[i]-.014),side*1.729,(1.308+hem)/2,(rear[i]+rear[i+1])/2);
      for(const z of [rear[i]+.10,rear[i+1]-.10]) P.addEquipment('hullDetail',box(.012,.033,.09),side*1.729,1.28,z);
    }
    P.add('hull',box(.12,.10,5.21),side*1.66,1.515,-.94);
    // Fender-to-skirt closure 2026-09-13 (owner: "a huge gap between the top
    // fender area and the sideskirts"): the rear six panels crown at 1.308
    // while the sponson shelf undersides at 1.480, leaving a 17 cm slot that
    // showed the bare hull wall. A flush continuation of the skirt skin
    // (hull wall x 1.704 -> skirt face x 1.737) rises to the shelf, and the
    // 1.50..1.672 slot ahead of the rear run closes against the first hanger.
    P.add('hull',box(.033,1.480-1.308,1.50-(-3.49)),side*1.7205,(1.480+1.308)/2,(1.50+(-3.49))/2);
    P.add('hull',box(.041,1.480-1.344,1.672-1.493),side*1.7585,(1.480+1.344)/2,(1.672+1.493)/2);
    a5FrontGuard(P,side);
    P.hangMudguard('a5-x-rear-flap','hullRubber',box(.60,.45,.045),side*1.371,.85,-3.53);
    a5BowTowEye(P,side);
    P.addEquipment('hullDetail',box(.10,.11,.08),side*.646,1.207,3.74);
  }
}

function a5BowTowEye(P:TankBuilderPort,side:number): void {
  // KIT torus starts in XZ. The forged shackle stands in YZ, not flat
  // across the plan view; its source opening is transverse to the hull.
  const geometry=torus(.082,.018,20,8).scale(1,2.74,1);
  const mesh=new THREE.Mesh(geometry,P.mats.detail);
  mesh.name=`leo2a5_xBowTowEye_${side}`;
  mesh.position.set(side*.646,1.151,3.855);mesh.rotation.z=Math.PI/2;
  mesh.userData={appearanceRole:'fittingPaint',combatHitboxRole:'equipment'};
  mesh.castShadow=mesh.receiveShadow=true;
  P.disposables.push(geometry);P.hullG.add(mesh);
}

function a5FrontGuard(P:TankBuilderPort,side:number): void {
  const sections:SolidSection[]=[];
  for(const [z,bottom,top,drop] of [
    [3.790,1.280,1.288,0],[3.823,1.295,1.314,0],
    [3.850,1.288,1.304,0],[3.954,1.107,1.140,.030],
  ]) {
    const ring:[number,number][]=[
      [side*1.001,bottom],[side*1.705,bottom-drop],[side*1.705,top-drop],[side*1.001,top],
    ];
    if(side<0)ring.reverse();
    sections.push({z,ring});
  }
  P.addMudguard('a5-x-front-flap','hullRubber',sectionSolid(sections));
  for(const x of [1.027,1.682]) P.addEquipment('hullDetail',box(.052,.092,.085),
    side*x,1.316,3.790);
}

function a5Stern(P:TankBuilderPort): void {
  // The source's wide louvres and two recovery cables are separate from the
  // main hull island. Their rear envelope must not become a solid apron.
  P.addEquipment('hullDark',box(3.23,.438,.036),0,1.547,-3.615,-.17);
  for(let i=0;i<12;i++) P.addEquipment('hullDetail',box(3.205+i*.00655,.023,.048),
    0,1.745-i*.03617,-3.656+i*.00615,-.42);
  for(const side of [-1,1]) {
    P.addEquipment('hullDetail',box(.16,.075,.036),side*1.37,1.64,-3.661);
    P.addEquipment('hullDetail',torus(.062,.020,14,6),side*.49,.856,-3.521,Math.PI/2);
    P.addEquipment('hullDetail',box(.09,.075,.11),side*.49,.887,-3.473);
    const path=new THREE.CatmullRomCurve3([
      new THREE.Vector3(side*1.525,1.744,-1.744),
      new THREE.Vector3(side*1.629,1.77,-2.49),
      new THREE.Vector3(side*1.61,1.806,-3.03),
      new THREE.Vector3(side*1.409,1.826,-3.576),
      new THREE.Vector3(side*1.304,1.616,-3.838),
      new THREE.Vector3(side*1.064,1.346,-3.743),
      new THREE.Vector3(side*.815,1.240,-3.636),
      new THREE.Vector3(side*.69,1.227,-3.620),
      new THREE.Vector3(side*.25,1.136,-3.580),
      new THREE.Vector3(-side*.26,.960,-3.550),
      new THREE.Vector3(-side*.46,.819,-3.535),
      new THREE.Vector3(-side*.49,.845,-3.499),
    ]);
    recoveryCable(P,`leo2a5_xRecoveryCable_${side}`,path,56);
  }
}

function a5InnerSuspension(P:TankBuilderPort): void {
  // Source x_root_107 contains separate inboard torsion/crank housings;
  // the .553 m armored keel itself must not be lowered to their .419 m feet.
  for(const side of [-1,1]) for(const z of [-1.77,-.92,-.084,.76,1.532,2.319]) {
    P.addEquipment('hullDetail',cylX(.1759,.304,18),side*.8249,.5951,z);
    P.addEquipment('hullDetail',box(.070,.18,.39),side*.992,.677,z+.135);
    P.addEquipment('hullDark',cylX(.1425,.04,18),side*1.005,.5806,z-.085);
  }
  for(const side of [-1,1]) {
    P.addEquipment('hullDetail',cylX(.166,.28,18),side*.844,.6383,3.04);
    P.addEquipment('hullDetail',box(.062,.20,.27),side*.989,.758,3.16);
  }
}

function a5HullShell(P:TankBuilderPort): void {
  const stations:Station[]=[[-3.6927,1.612,1.742,1.755],
    [-3.31677,1.704,.96975,1.78672],[-2.94279,1.704,.55806,1.76938],
    [-.64,1.704,.556,1.665],[1.74,1.704,.553,1.661],
    [2.78,1.704,.553,1.5003],[3.20,1.704,.6442,1.44445],
    [3.30,1.015,.6598,1.42939],[3.40,1.015,.7122,1.38614],
    [3.55,1.015,.8291,1.27006],[3.70,1.015,.9465,1.15456],
    [3.7907,1.015,1.029,1.084]];
  P.add('hull',sectionSolid(stations.map(s=>tub(s,1.48))));
  // Forward fenders are thin sheets over exterior air, not the maximum
  // width of a solid central nose. Their source skin stays near Y1.34 as
  // the narrower center glacis descends toward Y1.09 at its lip.
  for(const side of [-1,1]) {
    const rows=[[3.195,1.3411,1.3587],[3.40,1.3411,1.3556],
      [3.55,1.3283,1.3451],[3.70,1.3151,1.3337],[3.7907,1.302,1.330]];
    const sections=rows.map(([z,bottom,top])=>{
      const ring:[number,number][]=[[side*1.001,bottom],[side*1.704,bottom],
        [side*1.704,top],[side*1.001,top]];
      if(side<0)ring.reverse();
      return {z,ring};
    });
    P.add('hull',sectionSolid(sections));
  }
}

function a5BowSpare(P:TankBuilderPort,x:number,y:number,z:number): void {
  const slope=.637;
  P.addEquipment('hullDetail',box(.1207,.018,.239),x,y-.0295,z-.012,slope);
  P.addEquipment('hullDark',box(.105,.025,.056),x,y-.003,z-.015,slope);          // 2026-10-19 (owner float sweep): stood 17 mm off its plate
  for(const k of [-1,1]) {
    const along=k*.094;
    P.addEquipment('hullDetail',cylX(.014,.130,10),x,
      y-Math.sin(slope)*along,z+Math.cos(slope)*along);
  }
}

function a5BowFittings(P:TankBuilderPort): void {
  for(const side of [-1,1]) {
    for(const x of [.4055,.5355,.66645])a5BowSpare(P,side*x,1.3533,3.5042);
    a5BowSpare(P,side*.4055,1.2122,3.6926);
    // Source circular headlamp has a separate low mounting clevis and
    // forward glass face; it is not a raised generic rearward light box.
    P.addEquipment('hullDetail',box(.191,.045,.110),side*.8359,1.1753,3.7372);
    P.addEquipment('hullDark',cylZ(.093,.089,18),side*.8359,1.276,3.751);
    P.addEquipment('hullDetail',torus(.083,.012,18,6),side*.8359,1.276,3.797,Math.PI/2);
    P.addEquipment('hullGlass',markVehicleNightLens(cylZ(.077,.008,18), 'headlight'),side*.8359,1.276,3.799);
    P.addEquipment('hullDetail',box(.126,.1512,.0764),side*1.5705,1.4092,3.648);
  }
}

function a7Stern(P:TankBuilderPort): void {
  // Full-width sloped louvre field and suspended recovery cables visible in
  // the source rear elevation, not a generic pair of low exhaust boxes.
  P.add('hull',box(3.50,.44,.075),0,1.738,-3.752,-.18);
  for(let i=0;i<11;i++) P.addEquipment('hullDetail',box(3.50,.024,.058),0,
    1.548+i*.0366,-3.723-i*.00696,-.18);
  for(const side of [-1,1]) {
    for(const x of [.527,1.223]) P.addEquipment('hullDark',box(.038,.425,.030),side*x,1.735,-3.787,-.18);
    // 2026-10-19 (owner float sweep): stern light and tow eye stood 46-61 mm off the stern; the eye slides forward onto the
    // plate, the light (outboard of it) seats on the mudguard bracket behind it.
    P.snapGroup(`a7v-stern-light-${side}`,()=>P.addEquipment('hullDark',cylZ(.098,.08,16),side*1.219,1.353,-3.738),{reachM:.06});
    P.snapGroup(`a7v-stern-eye-${side}`,()=>P.addEquipment('hullDetail',torus(.068,.025,14,6),side*.94,1.162,-3.754,Math.PI/2),{reachM:.30,direction:[0,0,1]});
    const path=new THREE.CatmullRomCurve3([
      new THREE.Vector3(side*1.31,2.018,-3.076),
      new THREE.Vector3(side*1.31,2.018,-3.60),
      new THREE.Vector3(side*1.26,2.006,-3.83),
      new THREE.Vector3(side*1.08,1.45,-3.966),
      new THREE.Vector3(side*.91,1.01,-3.815),
      new THREE.Vector3(side*.88,1.00,-3.67),
      new THREE.Vector3(side*.99,1.20,-3.57),
    ]);
    recoveryCable(P,`leo2a7v_xRecoveryCable_${side}`,path,40);
  }
  P.snapGroup('a7v-stern-box',()=>P.addEquipment('hullDetail',box(.34,.16,.17),0,1.28,-3.69),{reachM:.08}); // 2026-10-19 (owner float sweep): stood 63 mm off the stern
}

function a6Stern(P:TankBuilderPort): void {
  // Source Object_4 has one full-width raked louvre field and a narrow
  // returned top skin. The earlier pair of generic exhaust boxes omitted it.
  P.addEquipment('hullDark',orientedSlab(
    [-1.646,1.3713,-3.7242],[1.661,1.3713,-3.7242],[1.661,1.3713,-3.7134],[-1.646,1.3713,-3.7134],
    [-1.646,1.8474,-3.7626],[1.661,1.8474,-3.7626],[1.661,1.8474,-3.7497],[-1.646,1.8474,-3.7497],
  ));
  P.addEquipment('hullDetail',sectionSolid([
    {z:-3.803,ring:[[-1.646,1.80415],[1.661,1.80415],[1.661,1.82171],[-1.646,1.82171]]},
    {z:-3.760,ring:[[-1.646,1.80415],[1.661,1.80415],[1.661,1.84902],[-1.646,1.84902]]},
  ]));
  for(let i=0;i<12;i++)P.addEquipment('hullDetail',box(3.23-i*.0052,.023,.037),
    .00765,1.418+i*.0335,-3.745-i*.00275,-.38);
  for(const side of [-1,1]) {
    P.snapGroup(`a6-stern-light-${side}`,()=>P.addEquipment('hullDark',cylZ(.127,.047,20),side*.844,1.197,-3.662),{reachM:.07}); // 2026-10-19 (owner float sweep): stood 55 mm under the stern lip
    P.addEquipment('hullDetail',torus(.079,.023,18,7),side*.916,.840,-3.650,Math.PI/2);
    P.addEquipment('hullDetail',box(.083,.11,.10),side*.916,.928,-3.59);
    a6RecoveryCable(P,side);
  }
}

function a6RecoveryCable(P:TankBuilderPort,side:number): void {
  const centerX=.00765, zOffset=side>0?0:.02184;
  const path=new THREE.CatmullRomCurve3([
    new THREE.Vector3(centerX+side*1.462,1.792,-1.850),
    new THREE.Vector3(centerX+side*1.602,1.824,-2.48),
    new THREE.Vector3(centerX+side*1.602,1.8303,-2.65),
    new THREE.Vector3(centerX+side*1.602,1.844,-2.95),
    new THREE.Vector3(centerX+side*1.602,1.8555,-3.20),
    new THREE.Vector3(centerX+side*1.568,1.866,-3.456),
    new THREE.Vector3(centerX+side*1.445,1.870,-3.657),
    new THREE.Vector3(centerX+side*1.10,1.766,-3.843+zOffset),
    new THREE.Vector3(centerX+side*.610,1.438,-3.845+zOffset),
    new THREE.Vector3(centerX-side*.240,1.035,-3.750+zOffset),
    new THREE.Vector3(centerX-side*.567,.890,-3.645+zOffset),
    new THREE.Vector3(centerX-side*.890,.836,-3.628),
  ]);
  recoveryCable(P,`leo2a6m_xRecoveryCable_${side}`,path,56,.013);
}

function a6HullShell(P:TankBuilderPort): void {
  const stations:Station[]=[[-3.76,1.62,1.819,1.852],[-3.38,1.66,1.15,1.835],
    [-2.65,1.66,.64,1.803],[-.72,1.66,.63,1.72],[1.52,1.66,.63,1.72],
    [2.63,1.80,.63,1.58],[3.15,1.015,.73139,1.52003],
    [3.25,1.015,.78577,1.50842],[3.30,1.015,.82045,1.47173],
    [3.40,1.015,.8898,1.38043],[3.50,1.015,.95915,1.28914],
    [3.60,1.015,1.0285,1.19784],[3.70,1.01,1.084,1.10655],
    [3.705,1.01,1.088,1.102]];
  P.add('hull',sectionSolid(stations.map(s=>tub(s,1.45))));
  for(const side of [-1,1])a6FrontFender(P,side);
}

function a6FrontFender(P:TankBuilderPort,side:number): void {
  const plate=[[3.06,1.37176,1.47866],[3.40,1.37176,1.44419],
    [3.60,1.37176,1.42391],[3.70,1.37176,1.41376]];
  const flap=[[3.698,1.37176,1.41396],[3.75,1.33362,1.36963],
    [3.80,1.23945,1.27862],[3.85,1.16006,1.18459],[3.86,1.09879,1.133]];
  const sections=(rows:number[][]):SolidSection[]=>rows.map(([z,bottom,top])=>{
    const ring:[number,number][]=[[side*1.005,bottom],[side*1.665,bottom],
      [side*1.665,top],[side*1.005,top]];
    if(side<0)ring.reverse();
    return {z,ring};
  });
  P.add('hull',sectionSolid(sections(plate)));
  P.addMudguard('a6m-x-front-flap','hullRubber',sectionSolid(sections(flap)));
}

function a6BowSpare(P:TankBuilderPort,x:number,dy:number,dz:number): void {
  const rake=.7378;
  P.addEquipment('hullDetail',box(.10504,.0032,.268),x,1.4188+dy,3.36925+dz,rake);
  for(const side of [-1,1]) {
    P.addEquipment('hullDetail',box(.0198,.026,.237),x+side*.0648,1.415+dy,3.379+dz,rake);
    P.addEquipment('hullDetail',cylX(.019,.018,12),x+side*.0648,1.504+dy,3.285+dz);
    P.addEquipment('hullDetail',cylX(.019,.018,12),x+side*.0648,1.359+dy,3.444+dz);
  }
  P.addEquipment('hullDark',box(.077,.022,.038),x,1.454+dy,3.337+dz,rake);
}

function a6BowFittings(P:TankBuilderPort): void {
  for(const side of [-1,1]) {
    for(const x of [.39703,.5281,.66044])a6BowSpare(P,.00765+side*x,0,0);
    a6BowSpare(P,.00765+side*.39703,-.15465,.17012);
    const lampX=.00765+side*.82270;
    P.addEquipment('hullDetail',box(.12,.09,.10),lampX,1.300,3.520);
    P.addEquipment('hullDark',cylZ(.0952,.16797,22),lampX,1.34070,3.52656);
    P.addEquipment('hullDetail',torus(.084,.010,22,7),lampX,1.34070,3.6106,Math.PI/2);
    P.addEquipment('hullGlass',markVehicleNightLens(cylZ(.073,.005,22), 'headlight'),lampX,1.34070,3.60809);
    // An open protective hoop follows the circular lamp, not a broad
    // raised opaque box. Its lower feet land on the true lamp carrier.
    P.addEquipment('hullDetail',torus(.106,.006,24,6),lampX,1.3407,3.629,Math.PI/2);
    P.addEquipment('hullDetail',box(.038,.140,.130),.00765+side*.597,1.220,3.56);
    P.addEquipment('hullDetail',torus(.073,.012,20,8).scale(1,3.3,1.15),
      .00765+side*.597,1.224,3.68,0,0,Math.PI/2);
  }
}

function a7BowSpare(P:TankBuilderPort,x:number,dy:number,dz:number): void {
  const rake=.688;
  P.addEquipment('hullDetail',box(.15488,.017,.258),x,1.3663+dy,3.4015+dz,rake);
  // Separate side webs and end pins give the real folded shoe its depth;
  // these are not broad rectangles pasted over the glacis.
  for(const side of [-1,1]) {
    P.addEquipment('hullDetail',box(.01792,.043,.245),x+side*.06314,1.388+dy,3.419+dz,rake);
    P.addEquipment('hullDetail',cylX(.0287,.01792,12),x+side*.06314,1.466285+dy,3.342+dz);
    P.addEquipment('hullDetail',cylX(.0287,.01792,12),x+side*.06314,1.333155+dy,3.504+dz);
  }
  P.addEquipment('hullDark',box(.106,.021,.054),x,1.399+dy,3.420+dz,rake);
}

function a7BowFittings(P:TankBuilderPort): void {
  for(const side of [-1,1]) {
    for(const x of [.40916,.57280,.73085])a7BowSpare(P,side*x,0,0);
    a7BowSpare(P,side*.40916,-.15610,.190037);
    P.addEquipment('hullDetail',box(.06793,.07436,.0635),side*.911,1.17336,3.6338);
    P.addEquipment('hullDark',cylZ(.1065,.128,22),side*.911,1.2872,3.6187);
    P.addEquipment('hullDetail',torus(.095,.0115,22,7),side*.911,1.2872,3.6735,Math.PI/2);
    P.addEquipment('hullGlass',markVehicleNightLens(cylZ(.081,.007,22), 'headlight'),side*.911,1.2872,3.68151);
    // The vertical towing eye is normal to X; its slender width must not
    // become a horizontal ring across the roof-continuity projection.
    P.addEquipment('hullDetail',torus(.064,.018,20,8).scale(1,1,1.50),
      side*.68697,1.22550,3.7324,0,0,Math.PI/2);
    P.addEquipment('hullDetail',box(.10,.116,.126),side*.638,1.202,3.633);
    P.addEquipment('hullDetail',cylX(.0323,.123,16),side*.6619,1.25188,3.6617);
  }
}

function a5CrewBasket(P: TankBuilderPort,d:Datum): void {
  // Source floor extrema fix an ellipse: retain transverse radius and Y,
  // correcting only the former circular contour's 10.4 mm axial overhang.
  // Release 240: the carrier turns inside the hull's ring bore (rim .965 m), so its .986 m wall comes in to .975 m. At
  // .986 the wall stood past the turret seat's keep radius (rim + 2 cm), and the seat lifted the whole basket, floor and
  // all, from .82 m to the deck.
  const outer=.975,inner=outer-.065,axialScale=.97573431/.986,centerZ=.66115932;
  const band=(bottom:number,top:number) => new THREE.LatheGeometry([
    new THREE.Vector2(inner,bottom),new THREE.Vector2(outer,bottom),
    new THREE.Vector2(outer,top),new THREE.Vector2(inner,top),
    new THREE.Vector2(inner,bottom),
  ],48).scale(1,1,axialScale);
  equip(P,d,'turretDetail',band(.84,1.025),0,0,centerZ);
  equip(P,d,'turretDetail',band(1.515,1.71),0,0,centerZ);
  equip(P,d,'turretDetail',cylY(outer,outer,.025,40).scale(1,1,axialScale),0,.8328,centerZ);
  for(let i=0;i<4;i++) {
    const start=Math.PI/8+i*Math.PI/2;
    const outline:THREE.Vector2[]=[];
    for(let j=0;j<=12;j++) {
      const a=start+j*Math.PI/48;
      outline.push(new THREE.Vector2(outer*Math.cos(a),outer*Math.sin(a)));
    }
    for(let j=12;j>=0;j--) {
      const a=start+j*Math.PI/48;
      outline.push(new THREE.Vector2(inner*Math.cos(a),inner*Math.sin(a)));
    }
    const wall=new THREE.ExtrudeGeometry(new THREE.Shape(outline),{depth:.49,steps:1,bevelEnabled:false});
    wall.rotateX(-Math.PI/2);
    wall.scale(1,1,axialScale);
    equip(P,d,'turretDetail',wall,0,1.025,centerZ);
  }
  // Open cardinal windows are real: the source carrier is not a solid drum.
  equip(P,d,'turretDetail',box(.019,1.10,1.35),-.298,1.418,.846);
  for(const [x,z] of [[-.575,.866],[.560,.217]]) {
    equip(P,d,'turretDetail',box(.38,.04,.29),x,1.309,z);
    equip(P,d,'turretDetail',box(.045,.43,.045),x,1.067,z);
  }
}

function a5ArrowheadWraps(P:TankBuilderPort,d:Datum): void {
  for(const side of [-1,1]) {
    const sections:SolidSection[]=[];
    for(const [z,inner,outer,bottom,top] of [
      [side>0?.32:.44,1.50,1.515,2.01,2.055],
      [.70,1.242,side>0?1.516:1.485,1.704,2.455],
      [1.67,1.238,1.430,1.704,2.365],
    ]) {
      const middle=2.028;
      const shoulder=inner+(outer-inner)*.42;
      const contour:[number,number][]=[
        [inner,bottom],[shoulder,bottom+(middle-bottom)*.63],[outer,middle],
        [shoulder,middle+(top-middle)*.27],[inner,top],
      ];
      const ring=contour.map(([x,y])=>[side*x-d.turretPivot[0],y-d.turretPivot[1]] as [number,number]);
      if(side<0)ring.reverse();
      sections.push({z:z-d.turretPivot[2],ring});
    }
    P.add('turret',sectionSolid(sections));
  }
}

function a5Optics(P:TankBuilderPort,d:Datum,periHead=true): void {
  // The source EMES is a long shallow housing. A short tall substitute
  // incorrectly removes the forward roof silhouette and obscures its frame.
  const [px,py,pz]=d.turretPivot;
  P.addEquipment('turretDetail',sectionSolid([
    {z:1.28-pz,ring:[[-.958-px,2.33-py],[-.456-px,2.33-py],[-.456-px,2.605-py],[-.958-px,2.605-py]]},
    {z:1.94-pz,ring:[[-.958-px,2.315-py],[-.456-px,2.315-py],[-.456-px,2.56-py],[-.958-px,2.56-py]]},
  ]));
  equip(P,d,'turretDark',box(.445,.195,.018),-.707,2.438,1.949);
  equip(P,d,'turretGlass',box(.364,.13,.010),-.707,2.438,1.962);
  equip(P,d,'turretDetail',box(.47,.020,.23),-.687,2.578,1.834);
  equip(P,d,'turretDetail',box(.023,.25,.21),-.49,2.45,2.025);
  a5Panorama(P,d,periHead);
  equip(P,d,'turretDetail',box(.394,.114,.127),-.630,2.675,.562);
  equip(P,d,'turretDark',box(.344,.084,.015),-.630,2.681,.631);
  equip(P,d,'turretGlass',box(.301,.051,.009),-.630,2.681,.643);
}

function a5Panorama(P:TankBuilderPort,d:Datum,head=true): void {
  // The .461 m round lower bearing stops at 2.799 m. The raised optical
  // head is only .273 m wide; a full-diameter top cap erases this step.
  equip(P,d,'turretDetail',cylY(.2304,.2304,.17186,32),-.27768,2.71286,-.37184);
  if(!head) return;
  equip(P,d,'turretDetail',box(.2495,.2189,.2425),-.27822,2.9072,-.38895);
  for(const x of [-.4122,-.1432]) equip(P,d,'turretDetail',box(.004,.2005,.232),x,2.9133,-.4014);
  equip(P,d,'turretDetail',box(.273,.012,.252),-.2777,3.0106,-.391);
  equip(P,d,'turretDark',box(.213,.151,.008),-.2793,2.9146,-.2655);
  equip(P,d,'turretGlass',box(.176,.118,.004),-.2793,2.9146,-.2599);
  equip(P,d,'turretDetail',box(.295,.08597,.0586),-.27784,2.83142,-.5608);
}

function a5SmokeBanks(P:TankBuilderPort,d:Datum): void {
  // Upper tubes are rearward and nearly forward-facing; lower tubes sit
  // further out and forward. A generic stacked outboard bank is not this
  // source arrangement and makes the roof silhouette too wide.
  // 2026-10-21 (float-gaps 230): the fifth value is the bracket's inboard arm, measured from its inner face to the
  // casting along -x at its four corners (largest + 8 mm, to the cm).
  for(const [x,y,z,yaw,arm] of [
    [1.289,2.279,-1.658,.03,.07],[1.296,2.279,-1.441,.03,.02],
    [1.303,2.278,-1.220,.03,.02],[1.310,2.277,-.987,.03,.02],
    [1.394,2.046,-1.192,.30,.11],[1.368,2.049,-.821,.25,.07],
    [1.353,2.049,-.615,.20,.05],[1.367,2.049,-.392,.03,.05],
    // The source's negative-X bank is staggered differently; mirroring the
    // positive bank creates a false long outboard shelf in the plan view.
    [-1.200,2.307,-1.646,-.055,.05],[-1.230,2.302,-1.433,-.055,.02],
    [-1.261,2.308,-1.217,-.055,.02],[-1.293,2.308,-.979,-.055,.03],
    [-1.325,2.071,-1.443,-.47,.12],[-1.343,2.071,-1.215,-.47,.11],
    [-1.355,2.073,-.850,-.39,.08],[-1.375,2.074,-.629,-.30,.07],
  ]) {
    // 2026-10-19 (owner float sweep): the lower bank stood 31-68 mm off the casting and the splayed tubes' caps 22 mm
    // off their muzzles; the caps follow the tube axis and each discharger seats on the casting.
    // 2026-10-21 (float-gaps 230): the tubes keep their source stations (leopardX.selftest's asymmetric negative-side
    // station and fan angle); each bracket grows inboard by its arm onto the casting instead of sliding the discharger.
    const ax=[Math.sin(yaw),Math.sin(.79)*Math.cos(yaw),Math.cos(.79)*Math.cos(yaw)],side=Math.sign(x);
    equip(P,d,'turretDetail',markSmokeTube(cylZ(.044,.26,14)),x,y,z,-.79,yaw);
    equip(P,d,'turretDark',cylZ(.034,.012,14),x+ax[0]*.134,y+ax[1]*.134,z+ax[2]*.134,-.79,yaw);
    equip(P,d,'turretDetail',box(.11+arm,.068,.13),x-side*(.014+arm/2),y-.089,z-.031);
  }
}

function a5Whip(P:TankBuilderPort,d:Datum,x:number,yOffset:number,zOffset:number): void {
  const put=(geometry:THREE.BufferGeometry,y:number,z:number,rx=0) =>
    equip(P,d,'turretDetail',geometry,x,y+yOffset,z+zOffset,rx);
  // The two source bases differ: the right socket is farther forward,
  // while the left has a low stem followed by a separate round bearing.
  if(x>0) equip(P,d,'turretDetail',cylY(.0409,.0409,.09144,20),x,2.54463,-1.78797);
  else {
    put(cylY(.046,.046,.0807,16),2.53333,-1.82227);
    put(cylY(.049,.049,.03476,20),2.590465,-1.82227);
  }
  put(box(.034,.025,.112),2.603,-1.779);
  put(cylY(.01295,.01295,.13717,14),2.67516,-1.745,-.087);
  put(cylY(.0103,.0103,.11449,12),2.79641,-1.7547,-.06);
  put(torus(.015,.004,12,6),2.777,-1.763,Math.PI/2);
  equip(P,d,'turretDark',antennaPart(cylY(.00455,.00455,1.279,8)),x,
    3.47994+yOffset,-1.81638+zOffset,-.088);
}

function a5RearClamps(P:TankBuilderPort,d:Datum): void {
  for(const x of [-.314,-.0515]) {
    equip(P,d,'turretDetail',box(.075,.48,.13),x,2.157,-2.711);
    equip(P,d,'turretDetail',box(.262,.060,.140),x,2.209,-2.759);
    equip(P,d,'turretDetail',cylZ(.025,.030,12),x,2.372,-2.821);
  }
  P.addHatch('turretHatch',box(.94,.026,.414),-.282-d.turretPivot[0],
    2.446-d.turretPivot[1],-2.537-d.turretPivot[2]);
}

function a7CurvedWhip(P:TankBuilderPort,d:Datum,x:number,bottom:number,top:number): void {
  // Independent horizontal ray sections fix the bow of the two whips;
  // their different lengths do not share one straight rake angle.
  const stations=x<0?[[bottom,-1.854],[3.4,-1.8626],[3.6,-1.8707],
    [4.2,-1.9191],[4.8,-1.9904],[top,-2.12]]:
    [[bottom,-1.854],[3.4,-1.8630],[3.6,-1.8726],
      [4.2,-1.9262],[4.8,-2.0092],[top,-2.12]];
  const points=stations.map(([y,z])=>new THREE.Vector3(0,y,z));
  const shaft=new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),40,.0167,8,false);
  shaft.scale(1.287,1,1);
  equip(P,d,'turretDark',antennaPart(shaft),x,0,0);
  // 2026-10-14 (the sealed-hull dump on leo2a7v: 11 of its open px at 256 were these whips' open tube ends, seen down
  // the tube from above): a whip ends in its rounded tip, not an open tube.
  const tip=new THREE.SphereGeometry(.0167,8,6);tip.scale(1.287,1,1);
  const end=points[points.length-1]!;
  equip(P,d,'turretDark',antennaPart(tip),x,end.y,end.z);
}

function a6Whip(P:TankBuilderPort,d:Datum,x:number): void {
  // 2026-10-19 (owner float sweep): the foot stood 74 mm off the bustle roof's edge.
  // 2026-10-21 (float-gaps 230): the foot and shaft keep their source station (leopardX.selftest); a 20 mm post under
  // the foot carries it down to the bustle's falling rear deck (embedded 7-43 mm), instead of sliding the whip 59 mm
  // down and 48 mm forward.
  equip(P,d,'turretDetail',cylY(.02,.02,.148,10),x,2.454,-1.8716);
  equip(P,d,'turretDetail',cylY(.0306,.0306,.0722,12),x,2.562,-1.87188);
  equip(P,d,'turretDark',cylY(.00348,.0171,.047,10),x,2.6215,-1.8716);
  equip(P,d,'turretDark',antennaPart(cylY(.00348,.00348,.74385,10)),x,3.016925,-1.8716);
}

function a6RoofEquipment(P:TankBuilderPort,d:Datum): void {
  // 2026-10-19 (owner float sweep): the panorama stood 59 mm over the commander's hatch and 64 mm over its collar.
  // 2026-10-21 (float-gaps 230): the panorama keeps its source crown and inset glass (leopardX.selftest); a 0.12 m
  // pedestal under its base, set 90 mm off the base's centre away from the hatch (clear of the hatch disc by 30 mm),
  // stands 6 mm into the roof and 2 mm into the base, instead of dropping the whole sight 61 mm.
  equip(P,d,'turretDetail',cylY(.12,.12,.122,20),-.1789,2.601,-.318);
  equip(P,d,'turretDetail',cylY(.2135,.2135,.06,28),-.2614,2.69,-.282);
  equip(P,d,'turretDetail',cylY(.195,.195,.1215,28),-.2614,2.757,-.282);
  a6PanoramaHead(P,d);
  // The 33.6 mm source island includes its foot; actual shaft rays measure
  // only 6.94 mm through Y 2.7–3.35. Do not extrude the foot up the whip.
  a6Whip(P,d,-.9885);
  a6Whip(P,d,1.0005);
  // This reference has an unarmed crew-hatch rail. Preserve it independently
  // of the low MG augmentation required by BUILD-STANDARD §B3 even when the
  // source is unarmed. The bearing sits directly on the measured roof skin.
  const rail=new THREE.Mesh(box(.324,.084,.066),P.mats.detail);
  rail.name='leo2a6m_xCrewHatchRail';
  rail.userData={appearanceRole:'fittingPaint',combatHitboxRole:'equipment'};
  rail.position.set(-.5985-d.turretPivot[0],2.698-d.turretPivot[1],.5335-d.turretPivot[2]);
  P.turretG.add(rail);
  P.disposables.push(rail.geometry);
  a6LowHatchMG(P,d);
}

function a6PanoramaHead(P:TankBuilderPort,d:Datum): void {
  // The source head has a curved/chamfered rear crown and a shallow inset
  // optical pane. Its front glass is not a slab laid outside the housing.
  const rows=[[-.40863,2.866,2.953],[-.400,2.8643,2.97555],
    [-.385,2.8612,2.99083],[-.370,2.8582,2.99741],[-.170,2.8191,2.99831]];
  const sections=rows.map(([z,bottom,top])=>({z,ring:[
    [-.3749,bottom],[-.1479,bottom],[-.1479,top],[-.3749,top],
  ] as [number,number][]}));
  equip(P,d,'turretDetail',sectionSolid(sections),0,0,0);
  for(const x of [-.3644,-.1584])
    equip(P,d,'turretDetail',box(.021,.1805,.0215),x,2.90795,-.16415);
  for(const y of [2.8235,2.9906])
    equip(P,d,'turretDetail',box(.227,.0154,.0215),-.2614,y,-.16415);
  equip(P,d,'turretDark',box(.183,.138,.003),-.2614,2.91,-.16735);
  equip(P,d,'turretGlass',box(.139,.09,.004),-.2614,2.91,-.16485);
}

function a6LowHatchMG(P:TankBuilderPort,d:Datum): void {
  // Full, unscaled-height pintle seats directly on the hatch flank. The
  // source rail remains alongside the barrel, not pierced by it; there is
  // no added tall pedestal above the already complete pintle assembly.
  // VH.14 (coordinator ruling 2026-10-14: every drawn gun works): a working station
  const weapon=FITTINGS.pintleMG({mats:P.mats,cls:'mag',scale:.76,sourceScale:true,
    tone:'two-tone',elev:0,ammo:true,shield:false,ring:false,seed:260905,working:true,ridingCradle:true});
  weapon.name='leo2a6m_xRoofMachineGun';
  weapon.scale.set(1,1,1.75);
  weapon.position.set(-.80-d.turretPivot[0],2.546-d.turretPivot[1],.12-d.turretPivot[2]);
  P.turretG.add(weapon);
}

function a4RemoteMount(P:TankBuilderPort,d:Datum): void {
  const finishSupport=captureAuxiliaryStock(P,`${tankSeedId(P.spec.id)}RoofMachineGun`); // matches the literal schema-1 names
  // roof-guns-292 (Kevin, 2026-12-30: "do the rest"): a flanged, ribbed column, a faceted armoured body on the source
  // crossbar's outline, cut trunnion arms on the gun's own trunnion where two plain cheeks stood short of it, and the
  // sight as a cased head with a framed window on its bracket.
  const q=Boolean(P.q),add=bucketSink((bucket,g,x,y,z)=>equip(P,d,bucket,g,x,y,z),.743,0,-.926,q,true);
  add('paint',turnedY([[0,2.436],[.196,2.436],[.196,2.462],[.188,2.470],[.156,2.474],[.120,2.640],[.150,2.656],[.150,2.668],[0,2.668]],q?26:16));
  bolts(add,'steel',ringPoints(q?10:6,.176,.2).map(([a,b]):XYZ=>[a,2.468,b]),'y+',.010,.008);
  for(let i=0;i<4;i++){const a=Math.PI/4+i*Math.PI/2;add('paint',KIT.xform(cutPlate([[-.176,2.470],[-.128,2.470],[-.112,2.640],[-.136,2.640]],.014,.002),0,0,0,0,a));}
  slewHousing(add,2.655,[{z:-.202,half:.262,roof:.232,top:2.752},{z:-.150,half:.279,roof:.262,top:2.777},{z:.150,half:.279,roof:.262,top:2.777},{z:.202,half:.262,roof:.232,top:2.752}],.012);
  for(const s of [-1,1]as const)serviceHatch(add,q,s,.271,2.712,0,.070,.190);
  for(const f of [-1,1])bolts(add,'steel',[-.18,0,.18].map((a):XYZ=>[a,2.705,f*.202]),f>0?'z+':'z-',.009,.007);
  for(const [a,b]of [[-.205,.150],[.205,-.150]]as const)liftingEye(add,q,a,2.776,b,.015);
  // each arm's shaft ends 2.5 mm off the gun's can (left) and the head of the cradle's pin (right), which turn with the gun
  for(const [side,cradle] of [[-1,.0997],[1,.0757]]as const)
    trunnionArms(placed(add,.023,0,0),q,{arm:.112,t:.022,sides:[side],foot:2.776,low:[-.070,.060],boss:.036,cradle,drive:side>0?1:0,y:3.043,z:-.007});
  // 2026-10-08 (owner, 6763d7cc0): the original 7.62 mm station is activated (automatic), its support captured. A remote
  // station's gun has no crew butt, so the owner's own seat and stretch put its receiver back on the source stations
  // (push 5's leopardX receipt: rear -1.214, barrel -0.087). The lane's round-4 forward shift (-0.925, stretch 1.609)
  // corrected a crew gun's butt growth and does not apply to the activated station.
  mg(P,d,.766,2.79,-.969,false,1.713,.74,true);
  a4OutboardReceiver(P,d);
  armouredCase(add,'paint',{x:-.362,y:3.005,z:-.129,w:.257,h:.184,d:.306},['x-'],.012);
  sightWindow(add,-.362,3.008,.024,.160,.096);
  add('paint',bevelled(.274,.012,.080,.003,.003),-.362,3.098,.040);
  // its bracket: a cut post on the body and the plate under the case
  add('paint',cutPlate([[-.190,2.776],[-.060,2.776],[-.075,2.880],[-.050,2.914],[-.200,2.914]],.024,.004),-.262,0,0);
  add('paint',bevelled(.200,.014,.180,.004,.004),-.330,2.914,-.128);
  bolts(add,'steel',[-.170,-.085].map((c):XYZ=>[-.274,2.820,c]),'x-',.007,.006);
  finishSupport();
}

function a4OutboardReceiver(P:TankBuilderPort,d:Datum): void {
  equip(P,d,'turretDetail',box(.24246,.13465,.12096),1.00921,2.89435,-.89815);
  const cap=[[-.95863,0],[-.83767,.0001]].map(([z,dy])=>({z,
    ring:[[.88798,2.9614+dy],[1.13044,2.9622+dy],
      [1.13044,2.9663+dy],[.928,3.0397+dy],[.897,3.0398+dy],
      [.88798,3.0329+dy]] as [number,number][],
  }));
  equip(P,d,'turretDetail',sectionSolid(cap),0,0,0);
  // A small feed/yoke connection carries the outboard body from the low
  // measured cradle; it does not broaden the protected main MG receiver.
  equip(P,d,'turretDetail',box(.032,.101,.079),.902,2.817,-.914);
  equip(P,d,'turretDark',box(.126,.032,.085),.847,2.870,-.916);
}

function a7FrontalRack(P:TankBuilderPort,d:Datum): void {
  const trayRows=[[2.48247,2.44990,2.46519],[2.96793,2.59932,2.61461]];
  const tray=trayRows.map(([z,bottom,top])=>({z,
    ring:[[.3325,bottom],[1.26655,bottom],[1.26655,top],[.3325,top]] as [number,number][],
  }));
  equip(P,d,'turretDetail',sectionSolid(tray),0,0,0);
  for(const x of [.46,1.10])equip(P,d,'turretDetail',box(.030,.21,.047),x,2.390,2.492);
  const radius=.0480369,length=.2234353,rake=.27477,zScale=.92099385;
  const outline=new THREE.Shape();
  outline.absarc(0,0,radius,0,Math.PI*2,false);
  const hole=new THREE.Path();hole.absarc(0,0,.0345,0,Math.PI*2,true);outline.holes.push(hole);
  const tube=new THREE.ExtrudeGeometry(outline,{depth:length,steps:1,curveSegments:20,bevelEnabled:false});
  tube.translate(0,0,-length/2);tube.rotateX(-rake);tube.scale(1,1,zScale);
  const backstop=new THREE.CircleGeometry(.0345,24);
  backstop.translate(0,0,-length/2+.014);backstop.rotateX(-rake);backstop.scale(1,1,zScale);
  P.disposables.push(tube,backstop);
  const rack=new THREE.Group();rack.name='leo2a7v_xFrontalRack';
  rack.position.set(-d.turretPivot[0],-d.turretPivot[1],-d.turretPivot[2]);
  for(const [count,xStart,y,z] of [[9,.4056825,2.5411375,2.56696],[8,.4551395,2.6222165,2.5459115]]) {
    for(let i=0;i<count;i++) {
      const casing=new THREE.Mesh(tube,P.mats.detail);
      casing.name=`leo2a7v_xFrontalTube_${count}_${i}`;
      casing.position.set(xStart+i*.100876,y,z);
      casing.userData={appearanceRole:'fittingPaint',combatHitboxRole:'equipment'};
      const rear=new THREE.Mesh(backstop,P.mats.dark);
      rear.position.copy(casing.position);
      rear.userData={appearanceRole:'fittingDark',combatHitboxRole:'equipment'};
      rack.add(casing,rear);
    }
  }
  P.turretG.add(rack);
}

function a4Whip(P:TankBuilderPort,d:Datum,x:number,dy:number,dz:number): void {
  equip(P,d,'turretDetail',cylY(.045,.049,.13,12),x,2.487+dy,-1.956+dz);
  const rise=1.829,rake=.3264;
  equip(P,d,'turretDark',antennaPart(cylY(.0008,.0155,Math.hypot(rise,rake),10)),x,
    3.4645+dy,-2.1417+dz,-Math.atan2(rake,rise));
}

// A7V: separate authored tub, low broad asymmetric shell, deep actual EMES
// recess, full-height modules, and the source's two rear tall masts.
export function buildLeopard2A7VX(P: TankBuilderPort, kit: LeopardXKit = {}): void {
  // 2026-10-09 (owner): the field net and garnish (ghillieFleetSuits.ts), laid on the assembled build
  addVehicleGhillieSuit(P);
  const d = LEOPARD_X_DATUMS.leo2a7v;
  begin(P, d);
  const stations: Station[] = [
    [-3.86,1.80,1.955,2.00], [-3.47,1.80,1.22,1.994], [-3.08,1.80,.64,1.99],
    // (release 240: the engine deck stays under 1.875 out to -1.88, 2.4 m off the ring's axis, past the sweep of the
    // turret's low cheek corners (2 m at 1.88) and wedge nose (2.33 m at 1.91), and climbs behind it; it reached 1.967 at -1.52)
    [-2.10,1.80,.61,1.967], [-1.88,1.80,.61,1.872], [-1.56,1.80,.61,1.852], [-.85,1.80,.60,1.819], [1.64,1.80,.575,1.785],
    [2.43,1.98,.56,1.628],[3.21,1.015,.68394,1.48155],
    [3.25,1.015,.71025,1.47377],[3.30,1.015,.74314,1.43897],
    [3.40,1.015,.85212,1.35682],[3.50,1.015,.96001,1.27468],
    [3.60,1.015,1.02578,1.19254],[3.70,1.01,1.079,1.1104],
    [3.715,1.01,1.085,1.098],
  ];
  P.add('hull', sectionSolid(stations.map((s) => tub(s, 1.51))));
  P.gear = KIT.buildRunningGear(P, leopardReturnRollers(P,{ style:'rubber', wheelR:.375, wheelW:.37,
    wheelZs:[-2.38,-1.57,-.76,.05,.86,1.67,2.48], wheelY:.46, xc:1.48,
    trackW:.66, trackTh:.074, topY:1.32, botY:.105,
    sprocket:{z:-3.120,y:.9647,r:.3813}, idler:{z:3.247,y:.9063,r:.2785},
    paintedEnds:true, arms:true, coveredTop:true },[-2.05,-.35,1.25,2.20]));
  a7Skirts(P);
  a7FrontFenders(P,A7_FRONT_FENDERS[kit.danish?'danish':'german']);
  fans(P,2.018,-2.82,.54);
  // Release 240: the driver's station on the upper glacis plate 0.31 m ahead of the deck's break, as the 2A5's source
  // hatch lies (this source carries no hatch of its own), flat on that plate; it stood inside the ring's circle, so a
  // kill's ring cut took part of it.
  driver(P,1.6658,-.54,2.24,.03,Math.atan2(1.785-1.628,2.43-1.64));
  a7BowFittings(P);
  a7Stern(P);
  shell(P,d,[[-2.80,-1.11,1.25,2.092,2.235],[-2.49,-1.14,1.26,2.084,2.628],
    [-1.35,-1.30,1.29,2.057,2.658],[-.77,-1.38,1.30,2.01,2.672],
    [-.13,-1.43,1.30,1.778,2.674],[.75,-1.605,1.486,1.763,2.637],
    LEOPARD_X_CHEEKS.leo2a7v.body]);
  P.add('turret',cylY(1.02,1.02,.11,40),0,.023,0);
  opticPocket(P,d,LEOPARD_X_CHEEKS.leo2a7v);
  wedge(P,d,'leo2a7v');
  roofHatch(P,d,-.61,2.675,-.35);
  roofHatch(P,d,.66,2.670,-.35);
  equip(P,d,'turretDetail',cylY(.20,.22,.16,24),-.301,2.74,-.433);
  panorama(P,d,-.301,2.817,-.433);
  sightHousing(P,d,-.785,2.362,1.47,.54,.42);
  // 2026-10-07 (tank-accessories round 4): round 3's true-scale MAG grew its butt 4.2 cm (local) aft, which the 2.10
  // length stretch carried to 7 cm and put the source rear station at -0.527 (source -0.455). The mount moves 4.7 cm
  // forward and the stretch drops to 1.963, so the gun spans the source stations again (rear -0.455, muzzle 0.92).
  equip(P,d,'turretDetail',cylY(.075,.10,.21,20),.965,2.81,-.103);
  mg(P,d,.965,2.91,-.103,false,1.963,.82);
  a7CurvedWhip(P,d,-1.00,3.113,5.56);
  a7CurvedWhip(P,d,1.055,3.119,5.35);
  for(const x of [-1.00,1.055]) equip(P,d,'turretDetail',cylY(.037,.055,.48,12),x,2.89,-1.84);
  // The OBJ places the real two-row rack in a hull-detail node; physical
  // ownership is the turret. Every tube has an actual recessed open mouth.
  a7FrontalRack(P,d);
  for(const side of [-1,1]) {
    smokeBank(P,d,side,1.46,2.38,-1.12,8);
    for(const z of [-2.4,-1.7]) equip(P,d,'turretDetail',box(.025,.11,.12),side*1.14,2.65,z);
  }
  roofPlateEdges(P,d,2.77,1.72);
  hullDeckEdges(P,d,'a7v_upper_glacis_era');
  mainGun(P,d,.096,true);
  if(!kit.danish) addFieldRoofWeapon(P,[-.68,.882594,-1.10],30,'Leopard 2A7V remote 30 mm cannon',.54,.70);
}

// A6M CAN: clean low tub and compact central turret. The cage is genuine
// stand-off equipment, not solid armor sheets or a second running-gear copy.
export function buildLeopard2A6MX(P: TankBuilderPort): void {
  const d=LEOPARD_X_DATUMS.leo2a6m;
  begin(P,d);
  a6HullShell(P);
  P.gear=KIT.buildRunningGear(P,{style:'rubber',wheelR:.3579,wheelW:.35,
    wheelZs:[-2.389,-1.592,-.804,.021,.828,1.625,2.422],wheelY:.4586,xc:1.339,
    trackW:.558,trackTh:.040,topY:1.29678,botY:.07031,
    trackShoeDimensions:{padHeight:.040,grouserHeight:.016,webHeight:.03363,hornHeight:.11086},
    sprocket:{z:-3.080,y:.9733,r:.3579,trackR:.2785},
    idler:{z:3.401,y:1.0108,r:.2627,trackR:.2410},
    // Source outer return/web planes are measured; these occluded support
    // stations are mechanical inference, not fabricated source mesh islands.
    rollers:[{z:-2.0,y:1.167,r:.105},{z:-.75,y:1.169,r:.105},
      {z:.50,y:1.172,r:.105},{z:1.80,y:1.175,r:.105}],
    returnRollerWidthM:.18,returnRollerInsetM:.03,
    paintedEnds:true,arms:true,coveredTop:true});
  a6HullCage(P);
  fans(P,1.825,-2.86,.48,true);                                               // (release 240: flat, under the bustle cage's 1.88)
  // Release 240: the driver's station on the upper glacis plate 0.31 m ahead of the deck's break, as the 2A5's source
  // hatch lies (this source carries no hatch of its own), flat on that plate; it stood inside the ring's circle, so a
  // kill's ring cut took part of it.
  driver(P,1.6443,-.56,2.12,.03,Math.atan2(1.72-1.58,2.63-1.52));
  a6BowFittings(P);
  a6Stern(P);
  shell(P,d,[[-2.70,-1.14,1.15,1.948,1.979],[-2.39,-1.14,1.15,1.93,1.979],
    [-1.70,-1.14,1.16,1.908,2.546],
    [-.37,-1.27,1.283,1.869,2.546],[.34,-1.27,1.283,1.741,2.546],
    [.75,-1.27,1.283,1.741,2.536],LEOPARD_X_CHEEKS.leo2a6m.body]);
  P.add('turret',cylY(1.027,1.027,.16,40),0,.015,0);
  opticPocket(P,d,LEOPARD_X_CHEEKS.leo2a6m);
  wedge(P,d,'leo2a6m');
  // Turret cage extends around the bustle but never closes its stand-off air.
  for(const side of [-1,1]) {
    for(let j=0;j<9;j++) equip(P,d,'turretOpenLattice',box(.025,.017,2.60),side*1.496,1.947+j*.074,-1.45);
    for(const z of [-2.75,-1.85,-.15]) {
      equip(P,d,'turretOpenLattice',box(.033,.70,.033),side*1.496,2.23,z);
      equip(P,d,'turretOpenLatticeDark',box(.34,.03,.04),side*1.35,2.45,z);
    }
    smokeBank(P,d,side,1.30,2.30,-.72,8);
  }
  for(let j=0;j<9;j++) equip(P,d,'turretOpenLattice',box(3.01,.017,.025),.006,1.947+j*.074,-2.78);
  for(const x of [-1.49,0,1.49]) equip(P,d,'turretOpenLattice',box(.033,.69,.033),x,2.23,-2.78);
  roofHatch(P,d,-.61,2.546,-.13);
  roofHatch(P,d,.66,2.546,-.13);
  sightHousing(P,d,-.78,2.20,1.44,.48,.37);
  a6RoofEquipment(P,d);
  roofPlateEdges(P,d,2.85,1.68,'a6m_turret_cheek_era');
  hullDeckEdges(P,d,'a6m_upper_glacis_era');
  mainGun(P,d,.090,true);
}

// A4M: full-width forward hull modules and the distinctive broad, low
// AMAP shell; the stern frame is intentionally left-offset, not a generic rack.
export function buildLeopard2A4MX(P: TankBuilderPort): void {
  const d=LEOPARD_X_DATUMS.leo2a5m;
  begin(P,d);
  // (release 240: the engine deck's climb ends 4 cm lower at -1.90, outside the sweep of the turret's low front corners,
  // 2.2 m off the ring's axis at 1.74, which ran into it with the turret turned aft)
  const stations: Station[]=[[-3.83,1.60,1.67,1.70],[-3.44,1.675,1.23,1.79],
    [-3.06,1.675,.523,1.816],[-1.90,1.675,.525,1.735],[-1.14,1.70,.528,1.616],
    [-.77,1.85,.529,1.618],[1.60,1.85,.533,1.684],[2.75,1.85,.536,1.45],
    [3.44,1.82,.75,1.32],[3.86,1.018,.97,.994]];
  P.add('hull',sectionSolid(stations.map(s=>tub(s,1.40))));
  P.gear=KIT.buildRunningGear(P,leopardReturnRollers(P,{style:'rubber',wheelR:.3459,wheelW:.35,
    wheelZs:[-2.469,-1.693,-.846,-.054,.719,1.516,2.353],wheelY:.444,xc:1.352,
    trackW:.590,trackTh:.072,topY:1.242,botY:.106,
    sprocket:{z:-3.064,y:.874,r:.368},idler:{z:3.209,y:.846,r:.290},
    // Rearward shift to the last axle-pair midpoint clears full compression.
    paintedEnds:true,arms:true,coveredTop:true},[-2.08,-.40,1.12,1.9345]));
  for(const side of [-1,1]) {
    for(let i=0;i<5;i++) skirt(P,side,-.79+i*.82,.012+i*.82,1.852,1.69,.87,
      i<3?1.68:1.68-(i-2)*.15,i<2?1.68:1.68-(i-1)*.15);
    for(let i=0;i<3;i++) skirt(P,side,-3.72+i*.97,-2.765+i*.97,1.72,1.687,1.00,1.69);
    P.addMudguard('a4m-x-front-flap','hullRubber',box(.57,.18,.045),side*1.36,1.07,3.73,-.11);
    P.addMudguard('a4m-x-rear-flap','hullRubber',box(.57,.43,.045),side*1.36,.75,-3.69,.07);
    // Owner 2026-10-19 (Gallery markup, "floating"): the rear flap hung 0.60 m under the hull's rear overhang with
    // nothing holding it. Two flat steel hangers run from 35 mm inside its top edge, within its thickness, up into
    // the overhang's underside (y 1.569 over the flap, 18-34 mm deep along its slope), and a clamp bar across the
    // flap's rear face, 4 mm into the rubber, carries them. Both stand 0.18 m behind the sprocket's track course.
    for(const dx of [-.19,.19])
      P.addMudguard('a4m-x-rear-flap-hanger','hullDetail',box(.06,.665,.022),side*1.36+dx,1.2625,-3.675);
    P.addEquipment('hullDetail',box(.53,.05,.014).translate(0,.185,-.0255),side*1.36,.75,-3.69,.07);
  }
  fans(P,1.81,-2.95,.51,true);                                                // (release 240: flat, under the bustle's 1.842)
  // Release 240: the driver's station on the upper glacis plate 0.31 m ahead of the deck's break, as the 2A5's source
  // hatch lies (this source carries no hatch of its own), flat on that plate; it stood inside the ring's circle, so a
  // kill's ring cut took part of it.
  driver(P,1.5619,-.58,2.20,.03,Math.atan2(1.684-1.45,2.75-1.60));
  bowFittings(P,1.33,3.56,false);
  sternFittings(P,1.47,-3.79,1.65);
  // (the owner 2026-10-30: the bustle's rear square across its width; its last station covered the left half only, so the
  // rear plate ran skewed)
  shell(P,d,[[-2.82,-1.02,.98,1.873,2.33],[-2.53,-1.05,.98,1.856,2.387],
    [-2.24,-1.405,1.33,1.842,2.437],[-1.36,-1.50,1.412,1.846,2.444],
    [-.78,-1.512,1.417,1.671,2.446],[.39,-1.519,1.408,1.674,2.448],
    LEOPARD_X_CHEEKS.leo2a5m.body]);
  P.add('turret',cylY(1.015,1.015,.11,40),0,.018,0);
  opticPocket(P,d,LEOPARD_X_CHEEKS.leo2a5m);
  wedge(P,d,'leo2a5m');
  roofHatch(P,d,-.62,2.448,-.24);
  roofHatch(P,d,.62,2.448,-.24);
  panorama(P,d,-.342,2.487,-.529);
  sightHousing(P,d,-.86,2.13,1.42,.48,.33);
  a4RemoteMount(P,d);
  a4Whip(P,d,-.954,0,0);
  a4Whip(P,d,.874,.0065,.0098);
  // Real left stern parapet with feet onto the bustle, not a floating deck.
  for(const z of [-2.73,-2.15]) equip(P,d,'turretDetail',box(.04,.22,.04),-.86,2.42,z);
  equip(P,d,'turretDetail',box(.04,.08,.63),-.86,2.565,-2.44);
  equip(P,d,'turretDetail',box(.82,.08,.04),-.45,2.565,-2.74);
  for(const side of [-1,1]) smokeBank(P,d,side,1.445,2.16,-1.25,8);
  roofPlateEdges(P,d,2.75,1.50);
  hullDeckEdges(P,d);
  mainGun(P,d,.079,false);
}

// A5: separately laid out basic armor tub and arrowhead modules, restrained
// thin rear skirts, clear frontal optic approach and L/44 instead of L/55.
// A5 web/horn stock hangs 14.03 mm inside the authored 38.9 mm band's inner face; on the 28 mm fleet band the same stock
// sits (38.9 − 28) mm further in, so the roller seat and the inner lining follow it (2026-09-17).
const A5_WEB_INSET_M = .01403 + (.0389 - .028);
export function buildLeopard2A5X(P: TankBuilderPort, kit: LeopardXKit = {}): void {
  // 2026-10-09 (owner): the field net and garnish (ghillieFleetSuits.ts), laid on the assembled build
  addVehicleGhillieSuit(P);
  const d=LEOPARD_X_DATUMS.leo2a5;
  begin(P,d);
  a5HullShell(P);
  P.gear=KIT.buildRunningGear(P,leopardReturnRollers(P,{style:'rubber',wheelR:.3516,wheelW:.34,
    wheelZs:[-2.25,-1.40,-.57,.28,1.06,1.86,2.70],wheelY:.44,xc:1.371,
    // Source flat-course rays: outer pad Y0, broad web to .08837, guide
    // tip .16344, return outer face1.31284. Rim and pitch radii differ.
    trackW:.648,trackTh:.0389,topY:1.24558,botY:.06726,
    trackShoeDimensions:{padHeight:.0389,grouserHeight:.01636,webHeight:.04948,
      hornHeight:.06464,pinRadius:.01636,pinCentreY:-.01945},
    shoeWidthScale:1.032,
    sprocket:{z:-2.91,y:.914,r:.360,trackR:.2712},idler:{z:3.46,y:.915,r:.273,trackR:.2471},
    // Actual native placement (including the 12 mm shoe/course offset)
    // puts the A5 web 14.03 mm inward of the carrier's inner face.
    paintedEnds:true,arms:true,coveredTop:true,trackCarrierFromOuterFace:true},[-1.94,-.16,1.48,2.30],A5_WEB_INSET_M));
  // Keep the actual near-shoe web and distant carrier load-bearing at the
  // same supports. Only inner stock grows; the protected shoe course stays.
  lineUpperReturnBand(P,[-1.94,-.16,1.48,2.30],A5_WEB_INSET_M);
  a5Skirts(P);
  a5InnerSuspension(P);
  fans(P,1.811,-2.89,.514);
  // Release 240: the driver's station at the source's hatch_01 (X -1.106..-.331, Z 2.050..2.571: on the upper glacis
  // plate, 0.31 m ahead of the deck's break), flat on that plate; it stood at Z 1.20 inside the ring's circle (the
  // source's basket, radius .986 about Z .661), so a kill's ring cut took part of it.
  driver(P,1.568,-.718,2.34,.03,Math.atan2(1.661-1.5003,2.78-1.74));
  a5BowFittings(P);
  a5Stern(P);
  // Rear hull marker rod, present in the supplied x_root_107 node; unlike
  // the roof masts it stays on the hull when the turret turns.
  // 2026-10-19 (owner float sweep): the rod's foot stood 92 mm off the stern deck edge; the rod seats on it.
  P.snapGroup('a5-stern-marker-rod',()=>{
    P.addEquipment('hullDetail',cylY(.018,.020,.062,12),-.085,1.87,-3.75);
    P.addEquipment('hullDetail',cylY(.0034,.0034,.49,8),-.085,2.135,-3.802,-.213);
    P.addEquipment('hullDetail',cylY(.009,.009,.019,10),-.085,2.37,-3.855);
  },{reachM:.10});
  shell(P,d,[[-2.725,-.56,.21,2.35,2.405],[-2.64,-.56,.50,1.92,2.414],
    [-2.48,-.68,.76,1.92,2.431],
    [-1.72,-1.10,1.18,1.869,2.511],[-1.50,-1.16,1.225,1.866,2.519],
    [-.78,-1.24,1.245,1.72,2.519],[-.45,-1.28,1.26,1.679,2.519],
    [.40,-1.26,1.245,1.679,2.519],LEOPARD_X_CHEEKS.leo2a5.body],...LEOPARD_X_CHEEKS.leo2a5.bodyBevel);
  P.add('turret',cylY(1.013,1.013,.12,40),0,.015,0);
  a5CrewBasket(P,d);
  a5ArrowheadWraps(P,d);
  a5SmokeBanks(P,d);
  a5RearClamps(P,d);
  opticPocket(P,d,LEOPARD_X_CHEEKS.leo2a5);
  wedge(P,d,'leo2a5');
  // Rear stowage and launchers remain separate from the faceted arrowheads.
  for(const side of [-1,1]) {
    const basketX=side>0?.994:-.911;
    equip(P,d,'turretDetail',box(.72,.53,.89),basketX,2.186,-2.337);
    // (the Danish cage leaves the bins' lids in the coat: r3 critics read the dark lids as bare plates)
    equip(P,d,kit.danish?'turretDetail':'turretDark',box(.67,.015,.84),basketX,2.457,-2.337);
  }
  for(const [x,z] of [[-.604,.070],[.589,.050]]) {
    P.add('turret',cylY(.37,.40,.049,32),x-d.turretPivot[0],2.543-d.turretPivot[1],z-d.turretPivot[2]);
    roofHatch(P,d,x,2.566,z);
  }
  a5Optics(P,d,!kit.danish);
  // 2026-10-07 (tank-accessories round 4): round 3's butt growth under the 1.92 stretch put the stock at -0.505 (source
  // -0.437). The gun moves 4.6 cm forward and the stretch drops to 1.795: stock -0.437, muzzle 0.820 again.
  mg(P,d,.954,2.612,-.115,false,1.795,1.077);
  equip(P,d,'turretDetail',box(.386,.036,.247),1.041,2.663,.013);
  equip(P,d,'turretDetail',box(.20,.13,.20),1.137,2.777,.030);
  equip(P,d,'turretDark',box(.20,.025,.22),1.137,2.854,.030);
  a5Whip(P,d,-.962,0,0);
  a5Whip(P,d,1.061,-.00646,-.05711);
  roofPlateEdges(P,d,2.84,1.73);
  hullDeckEdges(P,d);
  a5Gun(P,d);
  addLeopardA5XSourceDetails(P);
  if(!kit.danish) addFieldRoofWeapon(P,[-.65,.857,-1],30,'Leopard 2A5 remote 30 mm cannon',.43,.70);
}

export const LEOPARD_X_PROFILES = Object.freeze({
  // (the factory passes the profile record second; the German rows take the default kit)
  leo2a7v: { build: (P: TankBuilderPort) => buildLeopard2A7VX(P) },
  leo2a6m: { build: buildLeopard2A6MX },
  leo2a5m: { build: buildLeopard2A4MX },
  leo2a5: { build: (P: TankBuilderPort) => buildLeopard2A5X(P) },
});
