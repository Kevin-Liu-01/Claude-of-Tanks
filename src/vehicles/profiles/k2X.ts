import { markSmokeTube } from '../vehicleAuxiliaryGeometry.ts';
import { antennaPart } from './antennaPart.ts';
// First-party K2 X. The owner's quarantined source is a measurement/reference
// input only; this module has no source loader, mesh buffers or donor builder.
import * as THREE from 'three';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import { KIT, FITTINGS, orientedSlab } from './kit.ts';
import { sectionSolid, type SolidSection } from './sectionSolid.ts';
import { efficientReturnRoller } from '../efficientReturnRoller.ts';
import { K2_ROAD_WHEELS, k2WheelGear } from './k2RoadWheels.ts';
import { seatArc } from './gunSeat.ts';
import type { RunningGearConfig, TankBuilderPort } from '../tankFactoryCore.ts';

const { box, cylX, cylZ, torus } = KIT;
const cylY = (radius: number, height: number, segments: number): THREE.BufferGeometry =>
  KIT.cylY(radius, radius, height, segments);
const CENTER_Z = 0.13185;
const GROUND = 0.0045;
const YAW_Y = 1.59 + GROUND;
const YAW_Z = 0.35 - CENTER_Z;
const GUN_Y = 1.99253;
const GUN_Z = 1.50 - CENTER_Z;

const K2_X_DATUMS = Object.freeze({
  hullLengthM: 7.8535, widthM: 3.71906, overallLengthM: 10.8448,
  roofHeightM: 2.369, overallHeightM: 4.73527,
  turretPivot: [0, YAW_Y, YAW_Z] as const,
  trunnion: [0, GUN_Y, GUN_Z] as const,
  muzzleZ: 7.0499 - CENTER_Z,
  wheelStations: [-2.044, -1.149, -0.254, 0.641, 1.536, 2.431] as const,
});

function tub(z: number, half: number, top: number, bottom: number): SolidSection {
  const shoulder = Math.max(bottom + 0.015, top - Math.min(z >= 2.885 ? .032 : .18, (top - bottom) * .25));
  return { z: z - CENTER_Z, ring: [
    [-1.045, bottom + GROUND], [1.045, bottom + GROUND],
    [1.055, shoulder + GROUND], [half, shoulder + GROUND],
    [half, top + GROUND], [-half, top + GROUND],
    [-half, shoulder + GROUND], [-1.055, shoulder + GROUND],
  ] };
}

function turret(z: number, half: number, roofHalf: number, low: number, high: number): SolidSection {
  const depth = high - low;
  const lowerBevel = Math.min(.11, depth * .22);
  const upperBevel = Math.min(.22, depth * .35);
  return { z: z - CENTER_Z - YAW_Z, ring: [
    [-half + 0.07, low + GROUND - YAW_Y], [half - 0.07, low + GROUND - YAW_Y],
    [half, low + lowerBevel + GROUND - YAW_Y], [half, high - upperBevel + GROUND - YAW_Y],
    [roofHalf, high + GROUND - YAW_Y], [-roofHalf, high + GROUND - YAW_Y],
    [-half, high - upperBevel + GROUND - YAW_Y], [-half, low + lowerBevel + GROUND - YAW_Y],
  ] };
}

function onTurret(P: TankBuilderPort, bucket: string, geometry: THREE.BufferGeometry,
  x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
  // Armor cassettes and the carrier floor are structural surfaces. Routing
  // them through addEquipment would silently relabel them turretEquipment.
  if (bucket === 'turret') {
    P.add(bucket, geometry, x, y + GROUND - YAW_Y, z - CENTER_Z - YAW_Z, rx, ry, rz);
  } else {
    P.addEquipment(bucket, geometry, x, y + GROUND - YAW_Y, z - CENTER_Z - YAW_Z, rx, ry, rz);
  }
}

function hullFurniture(P: TankBuilderPort): void {
  for (const side of [-1, 1]) {
    // Bow shoulder follows the glacis and stays above the single native belt.
    P.addMudguard('k2-x-front-shoulder', 'hull', orientedSlab(
      [side * 1.08, 1.265, 3.73 - CENTER_Z], [side * 1.86, 1.265, 3.73 - CENTER_Z],
      [side * 1.86, 1.350, 3.29 - CENTER_Z], [side * 1.08, 1.350, 3.29 - CENTER_Z],
      [side * 1.08, 1.335, 4.05 - CENTER_Z], [side * 1.86, 1.335, 4.05 - CENTER_Z],
      [side * 1.86, 1.402, 3.29 - CENTER_Z], [side * 1.08, 1.402, 3.29 - CENTER_Z],
    ));
    P.addMudguard('k2-x-front-flap', 'hullRubber', box(.64, .34, .045), side * 1.43, 1.17, 3.99 - CENTER_Z, -.12);
    // Object_4's continuous inner skirt lies at X 1.7285..1.7754. The six
    // additional outer plates do not replace it: doing so left an exposed
    // 70 mm longitudinal hole between the body and forward skirt.
    for (const [rear,front,hem] of [
      [-3.3926,-1.8926,.7389],[-1.8906,-.4092,.7389],
      [-.4077,.8604,.6940],[.8618,2.123,.6944],[2.125,3.5703,.6940],
    ]) {
      P.add('hull',box(.0424,1.3404-hem,front-rear),side*1.7542,(1.3404+hem)/2,(rear+front)/2-CENTER_Z);
      // The upper return lip closes onto the deck. The plate below it is
      // relieved 5.5 mm inboard for the native animated band's real width.
      P.add('hull',box(.0481,.014,front-rear),side*1.75145,1.3334,(rear+front)/2-CENTER_Z);
    }
    // Fender-to-skirt closure 2026-09-13 (owner: "a huge gap between the top
    // fender area and the sideskirts"): the inner skirt skin crowns at 1.3404
    // for its whole run while the sponson shelf undersides at 1.5235 aft of
    // raw z -1.98 and 1.3975 through the centre, so an 18 cm slot showed the
    // bare hull wall behind the skirt. The skin now rises to the shelf in
    // each run (conservative tops where the shelf slopes, so nothing pokes
    // above the sponson).
    for (const [rear,front,top] of [
      [-3.3926,-1.8926,1.505],[-1.8906,-1.02,1.3975],[-1.02,-.4092,1.3975],
      [-.4077,.8604,1.3975],[.8618,2.123,1.380],[2.125,3.5703,1.358],
    ]) {
      P.add('hull',box(.0424,top-1.3404,front-rear),side*1.7542,(top+1.3404)/2,(rear+front)/2-CENTER_Z);
    }
    // the sloped shelf between raw z -1.8906 and -1.02: a wedge from 1.505 down to 1.3975
    P.add('hull',orientedSlab(
      [side*1.7330,1.3975,-1.8906-CENTER_Z],[side*1.7754,1.3975,-1.8906-CENTER_Z],[side*1.7754,1.3975,-1.02-CENTER_Z],[side*1.7330,1.3975,-1.02-CENTER_Z],
      [side*1.7330,1.505,-1.8906-CENTER_Z],[side*1.7754,1.505,-1.8906-CENTER_Z],[side*1.7754,1.3975,-1.02-CENTER_Z],[side*1.7330,1.3975,-1.02-CENTER_Z],
    ));
    for (const [rear,front] of [[-.4054,.222],[.224,.8486],[.8681,1.4907],[1.4927,2.1163],[2.1327,2.5563],[2.5582,2.9848]]) {
      P.add('hull',box(.1255, .6021,front-rear),side*1.79675,1.03958,(rear+front)/2-CENTER_Z);
      P.addEquipment('hullDetail',box(.025,.024,.070),side*1.7565,1.352,(rear+front)/2-CENTER_Z);
    }
    // Distinct upper corner lamp berths (Object_29), above the front guards.
    P.addEquipment('hullDetail',box(.637,.031,.525),side*1.4775,1.3853,3.204-CENTER_Z);
    P.addEquipment('hullDetail',box(.156,.134,.090),side*1.627,1.4555,2.969-CENTER_Z);
    P.addEquipment('hullDark',cylZ(.051,.012,20),side*1.627,1.4555,3.019-CENTER_Z);
    P.addEquipment('hullGlass',markVehicleNightLens(cylZ(.036,.014,20), 'headlight'),side*1.627,1.4555,3.027-CENTER_Z);
    for(const x of[1.549,1.705])P.addEquipment('hullDetail',box(.018,.132,.128),side*x,1.460,2.985-CENTER_Z);
    P.addEquipment('hullDetail',box(.184,.018,.132),side*1.627,1.531,2.985-CENTER_Z);
    // Low paired towing lugs are not the headlamps. Their real seats are on
    // the sloped beak near Y1.21, not below the lower glacis at Y.82.
    for(const x of[.687,.911])P.addEquipment('hullDetail',box(.038,.15,.19),side*x,1.210,3.641-CENTER_Z);
    P.addEquipment('hullDetail',cylX(.036,.248,16),side*.799,1.229,3.628-CENTER_Z);
    // 2026-10-19 (owner float sweep): the lug cover plate stood 15-46 mm over the lug pair; it rests on their tops
    P.addEquipment('hullDetail',box(.278,.024,.278),side*.799,1.305,3.643-CENTER_Z,.10);
    P.addEquipment('hullDetail',torus(.071,.022,12,6),side*.86,.82,-3.24-CENTER_Z);
    // 2026-10-19 (owner float sweep): the tail-lamp box stood 16 mm behind the hull; seated on it
    P.snapGroup('k2-tail-lamp',()=>{
      P.addEquipment('hullDetail',box(.1573,.1972,.1504),side*1.48585,1.5045,-3.6826-CENTER_Z);
      P.addEquipment('hullDark',box(.103,.095,.013),side*1.48585,1.509,-3.764-CENTER_Z);
      P.addEquipment('hullGlass',box(.070,.058,.010),side*1.48585,1.509,-3.776-CENTER_Z);
    },{reachM:.03});
    // These measured aft supports, not the armor shell, define the exterior
    // hull endpoint at raw Z -3.7949.
    P.addEquipment('hullDetail',box(.0312,.3642,.2051),side*1.0967,1.5206+GROUND,-3.69235-CENTER_Z);
    P.addMudguard('k2-x-rear-flap', 'hullRubber', box(.7148, .6758, .043), side * 1.4053, 1.0035, -3.3428 - CENTER_Z, .07);
    P.addMudguard('k2-x-rear-hanger', 'hullDark', box(.68, .22, .055), side * 1.4053, 1.437, -3.3428 - CENTER_Z);
  }
  // Three central radiator bays occupy the source rear bulkhead. The draft's
  // two side boxes left the recognizable central louvered panel absent.
  P.addEquipment('hullDetail',box(2.0566,.5537,.4454),0,1.28955+GROUND,-3.4375-CENTER_Z);
  P.addEquipment('hullDark',box(1.995,.396,.013),0,1.278,-3.668-CENTER_Z);
  for(let j=0;j<18;j++)P.addEquipment('hullDetail',box(1.995,.009,.018),0,1.091+j*.021,-3.680-CENTER_Z);
  for(const x of[-.343,.343])P.addEquipment('hullDetail',box(.024,.410,.023),x,1.280,-3.686-CENTER_Z);
  P.addEquipment('hullDetail',box(2.0566,.066,.04),0,1.525,-3.668-CENTER_Z);
  for (const x of [-.57, .57]) {
    P.addEquipment('hullDark', box(.88, .019, 1.04), x, 1.710, -2.87 - CENTER_Z);
    for (let j = 0; j < 15; j++) P.addEquipment('hullDetail', box(.83, .013, .033), x, 1.725, -3.33 + j * .066 - CENTER_Z);
  }
  hullDeckFittings(P);
}

function deckPanel(x0: number,x1: number,z0: number,z1: number,
  rearY: number,frontY: number,thickness: number): THREE.BufferGeometry {
  return sectionSolid([
    {z:z0,ring:[[x0,rearY-thickness],[x1,rearY-thickness],[x1,rearY],[x0,rearY]]},
    {z:z1,ring:[[x0,frontY-thickness],[x1,frontY-thickness],[x1,frontY],[x0,frontY]]},
  ]);
}

function hullDeckFittings(P: TankBuilderPort): void {
  // Source Object_29 places the driver's low hatch and vision bank on +X.
  // The former elevated -X box invented a second, much taller hatch.
  P.addEquipment('hullDetail',deckPanel(.1694,.8975,1.88185,2.34085,1.518,1.455,.014));
  for(const [x,width,rear,front,roof] of [
    [.323,.148,1.99115,2.16505,1.5524],[.729,.148,1.99115,2.16505,1.5524],
    [.5315,.2182,1.95605,2.22165,1.5611],
  ]) {
    P.addEquipment('hullDetail',deckPanel(x-width/2,x+width/2,rear,front,roof,roof-.020,.066));
    P.addEquipment('hullDark',box(width-.025,.038,.011),x,roof-.039,front+.002);
    P.addEquipment('hullGlass',box(width-.046,.025,.005),x,roof-.039,front+.009);
  }
  for(const x of[.253,.818])P.addEquipment('hullDetail',cylX(.018,.088,12),x,1.517,1.953);
  // Independent central vision hood ahead of the turret: a low sloping
  // armored housing, not another flat block on the hatch.
  P.addEquipment('hullDetail',deckPanel(-.1627,.0809,1.75775,2.06155,1.6236,1.598,.100));
  P.addEquipment('hullDark',box(.1121,.0839,.011),-.03075,1.55235,2.04395);
  P.addEquipment('hullGlass',box(.091,.061,.004),-.03075,1.55235,2.0515);
  // The asymmetric port service panel follows the glacis exactly. Its
  // stepped footprint leaves room for the center hood; it is not raised ERA.
  P.addEquipment('hullDetail',deckPanel(-1.07018,-.22,1.9578,2.396,1.504,1.444,.011));
  P.addEquipment('hullDetail',deckPanel(-1.07018,-.04958,2.397,2.68988,1.444,1.4035,.011));
  for(const x of[-1.025,-.264])for(const z of[2.012,2.32]) {
    const y=1.504-(z-1.9578)*.137;
    P.addEquipment('hullDark',cylY(.009,.006,8),x,y+.002,z);
  }
  P.addEquipment('hullDetail',deckPanel(.1621,.2581,2.63575,3.41115,1.424,1.315,.014));
  for(const side of[-1,1]) {
    P.addEquipment('hullDetail',box(.6387,.0137,.0117),side*1.40915,1.40585,3.1592);
    P.addEquipment('hullDetail',cylZ(.0742,.1484,16),side*1.6494,1.32575,3.60645);
    P.addEquipment('hullGlass',markVehicleNightLens(cylZ(.0464,.009,20), 'headlight'),side*1.6494,1.32575,3.6875);
  }
}

function worldTurretEquipment(P: TankBuilderPort, slot: string, geometry: THREE.BufferGeometry,
  x: number,y: number,z: number,rx=0,ry=0): void {
  P.addEquipment(slot,geometry,x,y-YAW_Y,z-YAW_Z,rx,ry);
}

function roundedSightRing(radius: number): [number,number][] {
  const halfSlot=.0835,cut=Math.asin(halfSlot/radius),points: [number,number][]=[];
  for(let i=0;i<=28;i++){
    const a=cut+(Math.PI*2-cut*2)*i/28;
    points.push([-.6365+Math.sin(a)*radius,-(.65412+Math.cos(a)*radius)]);
  }
  points.push([-.7200,-.78607],[-.5530,-.78607]);
  return points;
}

function gunnerRoundedSight(P: TankBuilderPort): void {
  // Object_20 is rounded, with a true open-front slot. The glass belongs at
  // canonical Z .78627, not 112 mm ahead on a rectangular housing face.
  worldTurretEquipment(P,'turretDetail',cylY(.1272,.0879,16),-.6365,2.33859,.66212);
  const base=new THREE.LatheGeometry([
    new THREE.Vector2(.146,0),new THREE.Vector2(.146,.0317),
    new THREE.Vector2(.190,.1123),
  ],28);
  worldTurretEquipment(P,'turretDetail',base,-.6365,2.37814,.65412);
  const shell=sectionSolid([[2.49044,.190],[2.58314,.218],[2.69594,.218],[2.73114,.184]]
    .map(([y,r])=>({z:y,ring:roundedSightRing(r)}))).rotateX(-Math.PI/2);
  worldTurretEquipment(P,'turretDetail',shell,0,0,0);
  worldTurretEquipment(P,'turretDark',box(.153,.242,.014),-.63645,2.58514,.77877);
  // the glass stands in the shell's own open-front slot, which is its frame (tankFactoryCore.ts armouredGlassSurround)
  const slotGlass=box(.1479,.2412,.002);
  slotGlass.userData.apertureFrame='housing';
  worldTurretEquipment(P,'turretGlass',slotGlass,-.63645,2.58514,.78527);
}

function commanderEyeBank(P: TankBuilderPort): void {
  // The source head has eight separate round apertures in three staggered
  // rows. A single large blue rectangle erased its recognizable structure.
  worldTurretEquipment(P,'turretDetail',box(.3642,.2827,.090),.0078,2.82529,-1.608, -.166);
  for(const [x,y,z,r]of[
    [-.1222,2.75314,-1.4474,.040],[.0373,2.75994,-1.4474,.039],[.1370,2.75314,-1.4474,.040],
    [-.1222,2.84784,-1.4640,.040],[-.0142,2.85469,-1.4659,.040],[.1370,2.84784,-1.4640,.040],
    [-.07505,2.93424,-1.4776,.040],[.08335,2.93424,-1.4776,.040],
  ]){
    const bezel=new THREE.LatheGeometry([
      new THREE.Vector2(r,-.096),new THREE.Vector2(r,0),
      new THREE.Vector2(r*.74,0),new THREE.Vector2(r*.74,-.091),
    ],20).rotateX(Math.PI/2);
    worldTurretEquipment(P,'turretDetail',bezel,x,y,z,-.166);
    worldTurretEquipment(P,'turretDark',cylZ(r*.74,.004,20),x,y-.0152,z-.0908,-.166);
    worldTurretEquipment(P,'turretGlass',cylZ(r*.59,.002,20),x,y-.0149,z-.0897,-.166);
  }
}

function sourceSmokeTube(P: TankBuilderPort, side: number, datum: readonly number[]): void {
  const [x,y,z,ax,ay,az]=datum;
  const direction=new THREE.Vector3(side*ax,ay,az).normalize();
  const rotation=new THREE.Matrix4().makeRotationFromQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),direction));
  const shape=new THREE.LatheGeometry([
    new THREE.Vector2(.050,-.160),new THREE.Vector2(.050,.014),
    new THREE.Vector2(.039,.014),new THREE.Vector2(.039,.006),
  ],20).rotateX(Math.PI/2).applyMatrix4(rotation);
  worldTurretEquipment(P,'turretDetail',shape,side*x,y,z);
  const mouth=markSmokeTube(cylZ(.038,.003,20)).applyMatrix4(rotation);
  worldTurretEquipment(P,'turretDark',mouth,side*x+direction.x*.005,y+direction.y*.005,z+direction.z*.005);
}

function sourceSmokeBanks(P: TankBuilderPort): void {
  const mouths=[
    [1.39065,2.01214,1.80947,.494,.218,.842],
    [1.53905,1.92169,1.64687,.786,.289,.548],
    [1.50245,2.01004,1.64442,.729,.417,.544],
    [1.42385,1.92029,1.80947,.642,.098,.760],
    [1.29930,1.93954,1.96767,.310,.150,.939],
    [1.25245,2.02849,1.97202,.174,.356,.918],
  ];
  for(const side of[-1,1])for(const datum of mouths)sourceSmokeTube(P,side,datum);
}

function roofFurniture(P: TankBuilderPort): void {
  gunnerRoundedSight(P);
  onTurret(P, 'turretDetail', cylY(.163, .2681, 24), 0, 2.49689, -1.52743);
  onTurret(P, 'turretDetail', box(.20, .11, .16), .0078, 2.650, -1.43);
  commanderEyeBank(P);
  sourceSmokeBanks(P);
  for (const [x, z] of [[-.51, -.70], [.58, .21]]) {
    P.addCupola('turret', cylY(.285, .076, 28), x, 2.420 + GROUND - YAW_Y, z - CENTER_Z - YAW_Z);
    // 2026-10-19 (owner float sweep): the left cupola stood 18 mm over the roof and its grab bar 5 mm over the lid;
    // a collar ring carries the cupola and the bar sits on the lid
    onTurret(P, 'turretDetail', cylY(.29, .024, 28), x, 2.372, z);
    onTurret(P, 'turretDetail', box(.20, .019, .040), x, 2.4655, z + .11);
  }
  for (const side of [-1, 1]) {
    onTurret(P, 'turretDetail', box(.47, .035, .65), side * 1.15, 2.372, -.92);
    for (const z of [-1.40, -.66]) onTurret(P, 'turretDetail', torus(.043, .012, 12, 6), side * 1.21, 2.388, z, Math.PI / 2);
    // Source Object_21 has a projecting seat and spring base under Object_25's
    // continuous whip. The initial generic base left a real 60 mm air gap.
    onTurret(P, 'turretDetail', box(.415, .110, .393), side * .9365, 2.295, -1.9015);
    onTurret(P, 'turretDetail', cylY(.064, .097, 16), side * .8355, 2.3975, -2.0202);
    onTurret(P, 'turretDark', antennaPart(cylY(.006, 2.291, 8)), side * .8355, 3.58527, -2.0202);
    // Paired roof sensor cradles, including their open gap and inclined feet.
    // Their high cheek plates are not cupolas or an enlarged MG ammunition box.
    const cradle=():void=>{
      for(const z of[-1.078,-.715]){
        onTurret(P,'turretDetail',box(.184,.316,.073),side*.670,2.618,z,0,0,side*.20);
      }
      onTurret(P,'turretDetail',box(.118,.137,.285),side*.649,2.6915,-.897);
      for(const z of[-.970,-.8235]){
        onTurret(P,'turretDetail',box(.231,.105,.104),side*.735,2.6915,z);
        onTurret(P,'turretGlass',box(.012,.068,.079),side*.856,2.695,z);
      }
    };
    // 2026-10-19 (owner float sweep): the right cradle's feet stood 85 mm over the roof (the left one rests on the
    // cupola rim); it drops onto the roof
    if(side>0)P.snapGroup('k2-sensor-cradle',cradle,{reachM:.10,mode:'down'});
    else cradle();
  }
  const mg = FITTINGS.pintleMG({ mats: P.mats, cls: 'm2', scale: 1.275, remoteControlled: true, ridingCradle: true, seed: 2042, tone: 'two-tone', ammo: true, shield: false, ring: false });
  mg.position.set(-.74, 2.53032 + GROUND - YAW_Y, .5425 - CENTER_Z - YAW_Z);
  P.turretG.add(mg);
}

function launcherCheek(P: TankBuilderPort, side: number): void {
  // Object_21's source outer face retreats behind the forward launcher bank.
  // The prior two-station wall buried the upper mouth by 95 mm along its
  // firing axis. These local cross-sections retain a thick armored backing.
  const stations=[
    [1.28915,.432,1.521,1.6845,1.90,1.521,2.0945,.80,2.25,.48,2.3225],
    [1.65,.55,1.42677,1.769,2.00,1.30,2.08,.80,2.104,.55,2.14],
    [1.81,.58,1.3545,1.774,1.92,1.20,2.046,.80,2.085,.58,2.105],
    [1.972,.62,1.30,1.778,1.88,1.197585,2.03,.80,2.066,.62,2.083],
    [2.10,.65,1.222,1.783,1.94,1.18025,2.03,1.15,2.055,.65,2.061],
    [2.25,.67,1.22,1.80,1.83,1.15123,2.03,1.0,2.055,.67,2.059],
    [2.38,.69,1.05,1.814,1.83,1.03,1.869,.90,1.869,.69,1.884],
    [2.38915,.692,1.03,1.82,1.83,1.015,1.855,.90,1.855,.692,1.87],
  ];
  P.add('turret',sectionSolid(stations.map(([z,inner,outer,low,middle,xu,yu,xr,yr,xi,yi])=>{
    const ring: [number,number][]=[[inner,low],[outer,low],[outer,middle],[xu,yu],[xr,yr],[xi,yi]];
    const worldRing=ring.map(([x,y]): [number,number]=>[side*x,y-YAW_Y]);
    return {z:z-YAW_Z,ring:side<0?worldRing.reverse():worldRing};
  }),{sideQuadDiagonal:'convex'}));
  innerCheekBlade(P,side);
}

function innerCheekBlade(P: TankBuilderPort, side: number): void {
  // The smoke-bank relief stops at the steep inboard blade. Object_21's
  // permanent armor still occupies X .4568.. .522 beside the gun hood;
  // letting the relief grow inboard erased this real 21 cm tall face.
  const steepY=(x: number,z: number)=>(1.157558191-.95313666*x-.011928039*z)/.302304853;
  const roofY=(x: number,z: number)=>(2.346541267-.090977841*x-.116893650*z)/.988968608;
  const stations=[1.60,1.68347,1.79577,2.12,2.22837].map(z=>{
    const outer=Math.min(.85,(2.242527156-.819241068*z)/.573449276);
    const floor=1.693939917+(z-1.9)*.246368708;
    const crease=((1.157558191-.011928039*z)*.988968608
      -(2.346541267-.116893650*z)*.302304853)
      /(.95313666*.988968608-.090977841*.302304853);
    const ring: [number,number][]=[
      [.4568,floor],[outer,floor],[outer,roofY(outer,z)],
      [crease,roofY(crease,z)],[.4568,steepY(.4568,z)],
    ];
    const local=ring.map(([x,y]): [number,number]=>[side*x,y-YAW_Y]);
    return {z:z-YAW_Z,ring:side<0?local.reverse():local};
  });
  P.add('turret',sectionSolid(stations));
}

function armorModules(P: TankBuilderPort): void {
  // Vertical replaceable flank cassettes are separate from the central shell.
  // The paired transverse joints at -1.187/-1.156 are actual panel breaks.
  for (const side of [-1,1]) {
    for (const [rear,front] of [[-1.891,-1.187],[-1.156,-.384]]) {
      onTurret(P,'turret',box(.511,.499,front-rear),side*1.2655,2.0735,(rear+front)/2);
      onTurret(P,'turretDetail',box(.505,.025,front-rear-.015),side*1.2655,2.3365,(rear+front)/2);
    }
    for (const [rear,front] of [[-.333,.18],[.20,.786],[.808,1.421]]) {
      const roofRear=2.237-.104*rear,roofFront=2.237-.104*front;
      const sections: SolidSection[]=[
        {z:rear-CENTER_Z-YAW_Z,ring:[[1.271,1.760+GROUND-YAW_Y],[1.521,1.760+GROUND-YAW_Y],[1.521,roofRear+GROUND-YAW_Y],[1.271,roofRear+GROUND-YAW_Y]]},
        {z:front-CENTER_Z-YAW_Z,ring:[[1.271,1.760+GROUND-YAW_Y],[1.521,1.760+GROUND-YAW_Y],[1.521,roofFront+GROUND-YAW_Y],[1.271,roofFront+GROUND-YAW_Y]]},
      ];
      P.add('turret',sectionSolid(side<0?sections.map(station=>({...station,ring:station.ring.map(([x,y])=>[-x,y] as [number,number]).reverse()})):sections));
      onTurret(P,'turretDetail',box(.025,.34,front-rear-.045),side*1.5315,1.941,(rear+front)/2); // on the 1.521 cassette face (20 mm off it before; owner 2026-10-19 sweep)
    }
    launcherCheek(P,side);
    // 2026-10-19 (owner float sweep): the forward bolt heads stood 7-83 mm off the cassettes' falling top edge; they sit
    // on the face under it
    for(const z of[-1.81,-1.26,-1.06,-.48,.26,.68,1.31])onTurret(P,'turretDark',cylX(.016,.020,8),side*1.530,Math.min(2.20,2.207-.104*z),z);
  }
  // Rear bustle is a carrier with discrete stores, not a full-width solid loaf.
  onTurret(P,'turret',box(3.04,.034,1.04),0,1.813,-2.44);
  onTurret(P,'turretDetail',box(.828,.576,.828),-1.098,2.115,-2.518);   // on the carrier floor (8 mm over it before: owner 2026-10-19 float sweep)
  onTurret(P,'turretDetail',box(.901,.546,.629),1.0885,2.041,-2.2595);
  onTurret(P,'turretDetail',box(.503,.453,.457),-.1255,2.0355,-2.3185);
  // 2026-10-19 (owner float sweep): the side stowage rail stood 36 mm off the turret side; it is seated against it
  P.snapGroup('k2-side-rail',()=>{
    for(const y of[2.0115,2.113])onTurret(P,'turretOpenLattice',box(.032,.032,2.333),-1.573,y,-1.8215);
    for(const z of[-2.978,-2.52,-2.06,-1.60,-1.14,-.68])onTurret(P,'turretOpenLattice',box(.022,.345,.022),-1.573,1.982,z);
    onTurret(P,'turretOpenLattice',box(.70,.028,.028),-1.244,2.113,-2.978);
  },{reachM:.05});
  for(const z of[-2.88,-2.12])onTurret(P,'turretDetail',box(.82,.026,.035),-1.098,2.414,z); // straps sunk 2 mm into the box lid, inside its edges (the aft one read as loose: owner 2026-10-19 float sweep)
}

function gunPrism(x0: number, x1: number, outline: readonly (readonly [number,number])[]): THREE.BufferGeometry {
  // The owner's canonical Y/Z plane measurements define a fresh side
  // profile. Extrusion across X preserves its stepped back and raked face.
  const ring=outline.map(([y,z]): [number,number]=>[-(z-GUN_Z),y-GUN_Y]).reverse();
  return sectionSolid([{z:x0,ring},{z:x1,ring}]).rotateY(Math.PI/2);
}

/** The builder calls the K2's gun front makes (the K2B's prototype front draws it too: korea.ts). */
type GunFrontPort = Pick<TankBuilderPort, 'add' | 'addEquipment'> & { readonly spec?: TankBuilderPort['spec'] };

/** The K2 light's concentric seat (r280 r2; the owner, 2026-11-30: "the k2 boxes should be one connected box"), gun frame
 * at rest, about the trunnion (gunSeat.ts). The light box rides the gun and its floor is the circle r `floorR`; the turret
 * stock under it stands to r `seatR`, so the box and the turret meet in one 8 mm seam at every pitch -10..+20 and no slot
 * opens. `seatR` is the K2 turret's front roof edge (r 0.453 at 43.2 degrees, the furthest turret stock the box sweeps
 * over in every column); the K2B's crown, which overhung the mantlet, is cut to it (modern3.ts buildK2 `gunSeat`).
 * `rearDeg`: the box's rear (-0.8 degrees) carried back by full elevation. `frontZ`: the seat's front, gun-local z, 5 mm
 * inside the K2 roof's front edge. `floorFrontDeg`: where the floor circle ends and the box's front runs straight up to the
 * mantlet's lip; the K2B's turret loft (its gun bay's top, y 0.2475 under the lip) reaches the seat's radius at 56.9
 * degrees, and full depression carries the floor 10 degrees forward. */
export const K2_LIGHT_SEAT = Object.freeze({ floorR: .461, seatR: .453, rearDeg: -21.5, frontZ: .305, floorFrontDeg: 46.9 });

/** The K2's measured gun front on any K2 trunnion (gun-relative): the raked mantlet, the light box over it and the
 * collar, and the light's seat on the host turret. The K2B's prototype front (korea.ts) seats the same stock in its well.
 * `minDropM` (default none) trims the mantlet's lower rear corner to that depth under the bore, for a hull whose deck it
 * would otherwise sweep. `revealSeatM` (default 0; r269s3, the K2B) sets the light box's side reveals that far proud of
 * its lid's sides and rear and under its top, faces they shared. `pocket` (r3) closes the mantlet's upper-rear pocket
 * (addPocketFill): the K2's K2_POCKET; none by default. */
export function addK2GunFront(P: GunFrontPort, minDropM?: number, revealSeatM = 0, pocket: K2Pocket | null = null): void {
  addGunMantlet(P, minDropM, revealSeatM);
  if (pocket) addPocketFill(P, pocket);
  addLightSeat(P);
}

/** The mantlet's upper rear (r3; Kevin, 2026-11-30: close the gun-port cavity). Above the bore the mantlet's rear stands
 * at z 1.897 (gun-local 0.529) while its lip and lower rear reach back to 1.740 and 1.645, so a pocket over the barrel,
 * open at both sides, lay between it and the turret front; the light box's floor hid it only near rest, and at full
 * elevation (its floor's front swung from 46.9 to 26.9 degrees) the seat, the turret face, the barrel's top and the
 * pocket's own walls showed. The fill closes the class the way the box does: its rear is the box floor's own circle about
 * the trunnion (K2_LIGHT_SEAT.floorR), carried on from the floor's front down to the mantlet's lower rear, so one gun body
 * runs from the box's rear to the lower mantlet on one circle and rides the turret's stock (inside r 0.457 there, the
 * light's seat at 0.453) clear at every pitch. It reaches 3 to 4 mm into the mantlet at its floor, wall and ceiling, and
 * on the K2 1.4 and 1.3 cm out past its sides, over the turret's cheek plates inside the circle (K2_POCKET_PLATES), so no
 * line of sight threads the corner between plate and fill (the cheeks stand at about -0.45 and 0.45). The K2B's loft
 * walls the pocket's sides, so its fill keeps 0.5 mm inside the mantlet's sides and its loft is held out of the fill's
 * sweep to the mantlet's sides (K2B_POCKET_SWEEP_X): a flange there would leave a notch in the loft beside the mantlet
 * whenever it swung clear. */
export const K2_POCKET_FILL = Object.freeze({ floorY: .045, wallZ: .533, ceilY: .318 });
export const K2_POCKET_FILL_X = Object.freeze([-.3300, .4450] as const), K2B_POCKET_FILL_X = Object.freeze([-.3157, .4314] as const);
/** The mantlet's sides: the K2B's loft shell between these is held out of the fill's sweep (gunSeat.ts holdOutOfGunSweep). */
export const K2B_POCKET_SWEEP_X = Object.freeze([-.3162, .4319] as const);
/** How far ahead of the trunnion the fill reaches over -10..+20 (its wall's top corner at full depression, 0.58) and an
 * 8 mm seam: the K2B's loft ahead of it stands as authored. */
export const K2B_POCKET_SWEEP_Z = .59;

function addPocketFill(P: GunFrontPort, { fillX: [x0, x1], plates }: K2Pocket): void {
  const { floorR, floorFrontDeg } = K2_LIGHT_SEAT, { floorY, wallZ, ceilY } = K2_POCKET_FILL;
  const lowDeg = Math.acos((floorY + .003) / floorR) * 180 / Math.PI;
  const frontZ = floorR * Math.sin(floorFrontDeg * Math.PI / 180);
  P.addEquipment('gunMount', gunPrism(x0, x1, [
    ...seatArc(floorR, floorFrontDeg, lowDeg), [floorY, floorR * Math.sin(lowDeg * Math.PI / 180)],
    [floorY, wallZ], [ceilY, wallZ], [ceilY, frontZ],
  ].map(([y, z]) => [y + GUN_Y, z + GUN_Z] as const)));
  // Inside the circle, between the turret's face and the gun body, the pocket stays open at the sides: from the mantlet's
  // sides (x -0.3162, 0.4319) out to the cheeks' inner faces (about -0.45 and 0.45), and, near the roof's front edge, over
  // the strips between the light box's sides (-0.2898, 0.4028) and the mantlet's, where no gun stock stands outside the
  // circle above the fill's top (46.9 degrees, 56.9 at full depression). The turret closes them with plates whose front is the light seat's circle
  // and whose rear is 1 cm behind the turret's face (K2_POCKET_PLATES).
  const pivot = P.spec?.armor?.gunPivot;
  if (!pivot) throw new Error('The K2 pocket plates need their trunnion datum (spec.armor.gunPivot)');
  for (const { x0: px0, x1: px1, lowDeg: plateLow } of plates) {
    const arc = seatArc(K2_LIGHT_SEAT.seatR, POCKET_PLATE_TOP_DEG, plateLow);
    P.addEquipment('turretDetail', gunPrism(px0, px1, [
      [arc[0][0], POCKET_PLATE_REAR_Z], ...arc, [arc[arc.length - 1][0], POCKET_PLATE_REAR_Z],
    ].reverse().map(([y, z]) => [y + GUN_Y, z + GUN_Z] as const)), pivot[0], pivot[1], pivot[2]);
  }
}

/** The pocket's side plates (gun-local at rest, turret-fixed; addPocketFill), from the roof's front edge (43.2 degrees,
 * the seat's front) down: the cheek plates past the bore (100 degrees) from 8 mm outside the mantlet into the cheeks; the
 * strip plates beside the box, from 5 mm under its sides (the box stands outside the circle, they inside it; the barrel
 * stays within x -0.181..0.151) out over the cheek plates, to 58 degrees: the fill's top (46.9) carried by full depression
 * to 56.9, short of the mantlet's lower rear, which full elevation carries up to 60. */
const POCKET_PLATE_TOP_DEG = 43.2, POCKET_PLATE_REAR_Z = .305;
export const K2_POCKET_PLATES = Object.freeze([
  Object.freeze({ x0: -.455, x1: -.3242, lowDeg: 100 }), Object.freeze({ x0: -.3245, x1: -.2850, lowDeg: 58 }),
  Object.freeze({ x0: .3980, x1: .4402, lowDeg: 58 }), Object.freeze({ x0: .4399, x1: .455, lowDeg: 100 }),
]);
/** A K2 gun front's pocket closure: the fill's width and the turret's plates. The K2: the flanged fill and all four
 * plates. The K2B: the fill inside the mantlet's sides and only the strip plates beside the box; its own well cheek and
 * loft wall the pocket's sides, where the cheek plates stood out as blocks in the gun well with a slot to the mantlet. */
export interface K2Pocket { readonly fillX: readonly [number, number]; readonly plates: readonly { x0: number; x1: number; lowDeg: number }[] }
export const K2_POCKET: K2Pocket = Object.freeze({ fillX: K2_POCKET_FILL_X, plates: K2_POCKET_PLATES });
export const K2B_POCKET: K2Pocket = Object.freeze({ fillX: K2B_POCKET_FILL_X, plates: Object.freeze(K2_POCKET_PLATES.filter((p) => p.lowDeg < 100)) });

/** The light box's width over the turret: the old rear lid's. */
const LIGHT_X0 = -.2898, LIGHT_X1 = .4028;
const LIGHT_SEAT_FOOT_Y = .30;

function addLightSeat(P: GunFrontPort): void {
  // The turret's seat under the light box: stock in the roof (its foot 0.30 over the bore, inside the turret) whose top is
  // the seat's circle from the roof's front edge back to where the box's rear reaches at full elevation, then a chamfer
  // down into the roof. It replaces r1's turret-fixed cover, whose flat front left an 8 cm slot to the box (owner
  // 2026-11-30: "the k2 boxes should be one connected box").
  const pivot = P.spec?.armor?.gunPivot;
  if (!pivot) throw new Error('The K2 light seat needs its trunnion datum (spec.armor.gunPivot)');
  const { seatR, rearDeg, frontZ } = K2_LIGHT_SEAT;
  const front = Math.asin(frontZ / seatR) * 180 / Math.PI;
  const outline = [
    [LIGHT_SEAT_FOOT_Y, -.27], [LIGHT_SEAT_FOOT_Y, frontZ], ...seatArc(seatR, front, rearDeg), [.345, -.27],
  ].map(([y, z]) => [y + GUN_Y, z + GUN_Z] as const);
  P.addEquipment('turretDetail', gunPrism(LIGHT_X0, LIGHT_X1, outline), pivot[0], pivot[1], pivot[2]);
}

function addGunMantlet(P: GunFrontPort, minDropM?: number, revealSeatM = 0): void {
  const floor = minDropM === undefined ? -Infinity : GUN_Y - minDropM;
  // The source face retreats at its top and bottom; the old full-height box
  // protruded 0.28 m above the real forward face at canonical Z2.36.
  P.add('gunMount',gunPrism(-.3162,.4319,([
    [1.63853,1.64502],[1.63853,1.732],[1.770,2.219],
    [1.955,2.36902],[2.0567,2.36],[2.188,2.302],[2.330,2.241],
    [2.34023,1.740],[2.310,1.771],[2.307,1.897],
    [2.042,1.897],[2.040,1.64502],
  ] as const).map(([y, z]) => [Math.max(y, floor), z] as const)));
  addGunHood(P, revealSeatM);
  // Source circular collar stands ahead of the raked face, not hidden in a
  // rectangular armored block. The ordinary circular barrel remains native.
  P.addEquipment('gunMount',cylZ(.1803,.23,28),0,.01045,2.29337-GUN_Z);
  P.addEquipment('gunMountDark',cylZ(.188,.026,28),0,.01045,2.184-GUN_Z);
}

function addGunHood(P: GunFrontPort, seat = 0): void {
  // The light box on the mantlet (the owner, r280: "part of the light"; r2: "one connected box"): its sloped lid, side
  // reveals, front plate and the positive-X (tank-left) lamp window over the coax, and aft of the lid the box's run over
  // the turret on the old rear lid's top line. One closed body fills it from the mantlet's lip to the lid: between the
  // reveals (0.5 mm inside their inner faces), under the lid's underside and flush with its rear, its front behind the
  // window's dark back. No sheet over a void, and no face it shares with a neighbour.
  // The run aft: from the lip down to the seat's floor circle, along it back to the rear, up the rear face to the top line.
  // It rides the turret's seat (addLightSeat) 8 mm clear at every pitch.
  const { floorR, floorFrontDeg } = K2_LIGHT_SEAT, rearZ = 1.36165 - GUN_Z;
  P.addEquipment('gunMount',gunPrism(LIGHT_X0,LIGHT_X1,[
    ...seatArc(floorR, Math.asin(rearZ / floorR) * 180 / Math.PI, floorFrontDeg).map(([y, z]) => [y + GUN_Y, z + GUN_Z] as const),
    [2.33553,1.74772], [2.5417,1.74772], [2.467,1.36165],
  ]));
  P.addEquipment('gunMount',gunPrism(-.2765,.3935,[
    [2.33553,1.74772],[2.31753,1.77115],[2.31753,2.04015],[2.48817,2.04015],[2.5084,1.74772],
  ]));
  // the pocket behind the front plate (tank-right of the window) filled from the lip into the plate and the lid
  P.addEquipment('gunMount',gunPrism(-.2765,.0105,[[2.3275,2.036],[2.3275,2.222],[2.4975,2.1465],[2.49246,2.036]]));
  // the two jambs beside the window, between the front plate and its rails, filled to 3 mm under the lid's front edge
  for(const [x0,x1] of [[.010,.0745],[.3475,.396]]) {
    P.addEquipment('gunMount',gunPrism(x0,x1,[[2.3275,2.036],[2.3275,2.148],[2.48471,2.148],[2.49246,2.036]]));
  }
  P.addEquipment('gunMount',gunPrism(-.2969,.4128,[
    [2.5084,1.74772],[2.4805,2.151],[2.5125,2.151],[2.54043,1.74772],
  ]));
  for(const [x0,x1] of [[-.2969-seat,-.277],[.394,.4128+seat]]) {
    P.addEquipment('gunMount',gunPrism(x0,x1,[
      [2.332,1.74772+seat],[2.32973,2.23422],[2.5125-seat,2.151],[2.54043-seat,1.74772+seat],
    ]));
  }
  P.addEquipment('gunMount',gunPrism(-.2969,.012,[
    [2.32973,2.217],[2.32973,2.23422],[2.5125,2.151],[2.496,2.143],
  ]));
  P.addEquipment('gunMount',box(.364,.028,.187),.210,2.34623-GUN_Y,2.1275-GUN_Z);
  addGunOptic(P);
}

function addGunOptic(P: GunFrontPort): void {
  // Four enclosing rails and recessed glazing; a solid dark cuboid would
  // occlude the window and erase the actual cavity under the hood.
  // r280 (the owner, 2026-11-30: "make it a lamp"): the glazing is the light's lens, a night searchlight boresighted with
  // the gun (vehicleNightLighting.ts; kept off its own gun by the CN-7 beam clearance, as every gun-mount lamp is).
  for(const x of[.07925,.34335]) {
    P.addEquipment('gunMountDark',box(.0105,.1396,.0774),x,2.43003-GUN_Y,2.08452-GUN_Z);
  }
  for(const y of[2.36718,2.49458]) {
    P.addEquipment('gunMountDark',box(.2536,.0105,.0774),.2113,y-GUN_Y,2.08452-GUN_Z);
  }
  P.addEquipment('gunMountDark',box(.2536,.1169,.004),.2113,2.43173-GUN_Y,2.04782-GUN_Z);
  P.addEquipment('gunMountGlass',markVehicleNightLens(box(.2534,.1152,.004),'headlight',{searchlight:true}),.2112,2.43173-GUN_Y,2.121-GUN_Z);
}

function buildMeasuredGun(P: TankBuilderPort): void {
  // Source Object_19 dimensions: the thermal jacket continues to Z6.699,
  // followed by the tapered muzzle. A generic short sleeve left most of this
  // visible tube too thin. These are authored radial sections, not source faces.
  const segments = P.q ? 28 : 12;
  const radialSection = (z: number, radius: number, lift = 0): SolidSection => ({
    z: z - GUN_Z,
    ring: Array.from({length: segments}, (_, index) => {
      const angle = index * Math.PI * 2 / segments;
      return [Math.cos(angle) * radius, lift + Math.sin(angle) * radius];
    }),
  });
  P.add('gun', sectionSolid([
    radialSection(1.36815,.15), radialSection(2.540,.15,.0104),
    radialSection(2.591,.148,.0104), radialSection(2.616,.134,.0104),
    radialSection(3.078,.1422,.009), radialSection(3.688,.1422,.009),
    radialSection(3.756,.1223), radialSection(3.767,.1145),
    radialSection(3.857,.1145), radialSection(3.864,.1089),
    // The tube runs to the measured muzzle face, Z6.91805 (the muzzle/FX
    // datum). It used to stop 20 mm short for the factory's seated bore lip;
    // since the carved cannon bores (a28e4d8e6) the factory seats the throat
    // at the tube's own face and adds no lip, so the K2 read 2 cm short
    // (westXGeometry: physical muzzle endpoint 6.898 vs the source 6.918).
    radialSection(6.699,.1089), radialSection(6.91805,.0878),
  ]));
  // Raised, bevel-ended evacuator and the small muzzle-reference housing.
  P.add('gun', sectionSolid([
    radialSection(3.078,.1422,.009), radialSection(3.222,.1735,.055),
    radialSection(3.544,.1735,.055), radialSection(3.688,.1422,.009),
  ]));
  P.add('gun', box(.0926,.092,.133), 0, 2.11013-GUN_Y, 6.7775-GUN_Z);
  P.muzzleZ = K2_X_DATUMS.muzzleZ-GUN_Z;
}

export function buildK2X(P: TankBuilderPort): void {
  P.hullG.position.set(0, 0, 0);
  P.turretG.position.set(0, YAW_Y, YAW_Z);
  P.gunG.position.set(0, GUN_Y - YAW_Y, GUN_Z - YAW_Z);
  P.add('hull', sectionSolid([
    tub(-3.5918, 1.728, 1.699, .80), tub(-3.10, 1.728, 1.699, .426),
    tub(-1.98, 1.728, 1.699, .426), tub(-1.02, 1.728, 1.573, .426),
    tub(1.544, 1.728, 1.573, .426), tub(2.885, 1.728, 1.389, .48),
    tub(3.29, 1.728, 1.380, .67), tub(3.75, 1.080, 1.125, .83),
  ]));
  // Object_30 in the owner's original source has three narrow return wheels
  // per side. Fit their measured crowns and axes with shared closed stock;
  // the receiver-aware running gear supplies shafts into the existing tub.
  const returnStock = efficientReturnRoller({quality:P.q?'high':'low',
    radiusM:.095175,axialWidthM:.0826,spindleRadiusM:.025,spindleLengthM:.1282});
  returnStock.spindle.dispose();
  const gearConfig: RunningGearConfig = {
    style: 'rubber', ...K2_ROAD_WHEELS, wheelY: .405 + GROUND,
    // 2026-10-25: the source twin wheel itself (k2RoadWheels.ts), not the generic flanged disc
    ...k2WheelGear(!!P.q, P.mats.wheels),
    wheelZs: K2_X_DATUMS.wheelStations.map(z => z - CENTER_Z),
    xc: 1.407, trackW: .619, trackTh: .066,
    rollers: [-1.77835,.013,1.8319].map(z=>({z,y:1.005725,r:.095175})),
    rollerR:.095175,returnRollerInsetM:.1905,returnRollerWidthM:.0826,
    dedupeLoopPoints:true,
    returnRollerHullHalfWidthM:1.05,returnRollerGeometry:returnStock.rotor,
    sprocket: { z: -2.675 - CENTER_Z, y: .822 + GROUND, r: .351 },
    idler: { z: 3.316 - CENTER_Z, y: .813 + GROUND, r: .300 },
    topY: 1.175 + GROUND, botY: .095, paintedEnds: true, arms: true, coveredTop: true,
  };
  // 2026-09-17 ground datum: the flat run stands the shoe soles on y = 0 for the fleet-standard band.
  gearConfig.botY = KIT.groundSeatBotY(P.spec, gearConfig);
  // The finite inner carrier at the sloping crown needs 0.2 mm of clearance.
  // Keep the measured roller, road and end axes; lift only the three upper
  // support samples. The native lower course and articulation stay intact.
  gearConfig.loopPoints = KIT.trackLoopPoints({
    sprocket:{...gearConfig.sprocket},idler:{...gearConfig.idler},
    botY:gearConfig.botY,topY:gearConfig.topY,sag:.022,
    supports:gearConfig.rollers!.map(roller=>({z:roller.z,
      y:roller.y+.095175+.028/2+.0002})),
    contact:{zF:Math.max(...gearConfig.wheelZs)+gearConfig.wheelR*.5,
      zR:Math.min(...gearConfig.wheelZs)-gearConfig.wheelR*.5},
    endWheels:KIT.endRoadWheels(gearConfig.wheelZs,KIT.seatedWheelY(gearConfig.botY!,gearConfig.trackTh,gearConfig.wheelR),gearConfig.wheelR),
  });
  P.gear = KIT.buildRunningGear(P,gearConfig);
  hullFurniture(P);
  P.add('turret', sectionSolid([
    turret(-1.941,.982,.96,1.753,2.363),
    turret(-.788,1.271,.982,1.638,2.363),
    turret(-.377,1.271,.982,1.636,2.364),
    turret(.133,1.271,.465,1.636,2.397),
    turret(1.034,1.271,.43,1.636,2.355),
    turret(1.816,.432,.38,1.636,2.318),
  ], {sideQuadDiagonal:'convex'}));
  // The ring has a true solid seat, without broad hidden filler planes.
  P.add('turret', cylY(1.12, .085, 48), 0, .030, 0);
  armorModules(P);
  roofFurniture(P);
  addK2GunFront(P, undefined, 0, K2_POCKET);
  buildMeasuredGun(P);
  P.muzzleZ = K2_X_DATUMS.muzzleZ - GUN_Z;
  P.topY = 3.05 - YAW_Y;
  P.hullG.userData.xRebuild = { candidate: 'k2_black_panther', independent: true, datumVersion: 1, sourceLocalOnly: true };
}

export const K2_X_PROFILES = { k2_black_panther: { build: buildK2X } } as const;
