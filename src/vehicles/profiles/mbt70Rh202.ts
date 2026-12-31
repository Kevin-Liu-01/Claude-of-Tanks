// MBT-70 / KPz 70 secondary weapon (owner markup 2026-10-14 on the M2-derived machine gun body; coordinator ruling
// the same day: "YES to the 20 mm Rh 202 station and weapon profile. It's calibre-true per the owner's field-equipment
// standard"). The German KPz 70 carried a 20 mm Rheinmetall Rh 202 in a remotely controlled mount on the turret roof
// beside the commander's station (the US prototypes a 20 mm XM139 in the same role); the build's .50-calibre M2 was
// not that weapon. The station is the vehicle's working roof gun (the inventory generator finds it by its
// remote-control datum), firing the 20 mm profile in auxiliaryWeapons.ts.
//
// 2026-10-21 (owner: "the mbt 70 needs a proper gun turret with a gun housing for a machine gun"): the old station was a
// bare receiver box between two yoke plates, and it did not work as built: its trunnion pin ran through both plates
// and its ammunition box through the left one, so pitch carried them through the yoke (0 mm, 1,713 crossing triangles
// over the profile's range). It is now a small gun turret. On the turntable an armoured yoke of two cheek plates
// carries an armoured gun housing on trunnion bosses; the housing elevates with the gun and holds the receiver and its
// feed, and a round armoured sleeve on its sloped front plate carries the barrel. The sight rides on the housing roof.
// The gun recoils inside the housing in its own group (StationDatum.recoilM): the recoil jacket and barrel slide in
// the sleeve's bore, and the jacket's back stands clear of the housing's front plate at the full stroke. Nothing that
// moves passes through what does not (the owner's field-equipment standard): the housing's whole sweep stays above the
// turntable and inside the cheeks, and the gun stays inside the sleeve's bore through the weapon's pitch range and
// recoil (mbt70Rh202.selftest measures it with every station mesh, as workingPintleCradleAudit does).
// 2026-10-21 (owner, the same evening: "the barrel is too long on the machine gun, with no ammo or ammo feed or lights
// or other technology"): the gun reaches 1.45 m from its trunnion (it was 2.06 m), and the housing carries its kit on
// the roof: the ammunition box on the left with its belt chute into the feed cover, the sight on the right with its
// laser rangefinder port under the window, and a work light ahead of the ammunition box.
import type * as THREE from 'three';
import { KIT } from './kit.ts';
import { beginAuxiliaryStation } from './auxiliaryStation.ts';
import { feedChute, type StationSink } from './remoteCannonStation.ts';
import { armouredCase, bolts, opticEyes, ringPoints, searchlightDrum, windowFrame } from './remoteGunStation.ts';
import { bevelled, cutPlate, turned, turnedX, turnedY, type RZ, type XY, type XYZ } from './stationHardware.ts';
import { placed } from './stationSlots.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';

/** The gun's recoil stroke inside its housing (metres). */
export const MBT70_RH202_RECOIL_M = 0.025;

/**
 * Where a turret carries the station (turret-local): the yaw ring's centre, the station's name and its traverse stops.
 * The KPz 70 defaults sit the ring on the commander's station top (x 0.62, z -0.66). The Leopard 2 prototypes' turrets
 * T 05 and T 11 took the same mount from the KPz 70 (profiles/leopard2Prototype.ts seats it on the T 11's left roof).
 */
export interface Rh202Placement {
  readonly x: number;
  readonly z: number;
  readonly name: string;
  /** Traverse stops [min, max] (radians), measured against the vehicle's own turret. */
  readonly yawArc: readonly [number, number];
}
const MBT70_PLACEMENT: Rh202Placement = { x: 0.62, z: -0.66, name: 'mbt70Rh202Station', yawArc: [-2.6704, 2.6704] };

type Rh202Port = Pick<TankBuilderPort, 'add' | 'addEquipment' | 'forEachBucketPart' | 'turretG'> & { readonly q?: boolean };
export function addMbt70Rh202(P: Rh202Port, top: number, place: Rh202Placement = MBT70_PLACEMENT): THREE.Group {
  const { box, cylX, cylY, cylZ, xform } = KIT;
  // The trunnion stands 0.25 m over the station top and 0.02 m ahead of the ring's centre. Measured in the pitch frame
  // (origin on the trunnion, +Z along the bore), the housing's lowest swept point is its rear lower edge at full
  // elevation, 0.157 m under the trunnion: 33 mm over the turntable.
  const { x, z } = place, axisY = top + 0.25, pivotZ = z + 0.02, reach = 1.45, muzzleZ = pivotZ + reach;
  const HW = 0.13; // the housing's half-width; the cheeks stand 12 mm outboard of it, its bosses 4 mm short of them
  const station = beginAuxiliaryStation(P, { name: place.name, caliberMm: 20,
    yaw: [x, top, z], pivot: [x, axisY, pivotZ], muzzle: [x, axisY, muzzleZ], recoilM: MBT70_RH202_RECOIL_M });
  const seg = P.q ? 20 : 12;
  /** A point in the pitch frame at rest (across, up, along the bore from the trunnion), turret-local. */
  const at = (dx: number, dy: number, dz: number): [number, number, number] => [x + dx, axisY + dy, pivotZ + dz];
  const body: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [];
  const flush = (stage: 'yaw' | 'pitch' | 'recoil') => {
    for (const g of body) P.addEquipment('turret', g);
    for (const g of dark) P.add('turretDark', g);
    for (const g of glass) P.add('turretGlass', g);
    body.length = 0; dark.length = 0; glass.length = 0; station.mark(stage);
  };

  /** Parts drawn round the trunnion (the pitch frame at rest), filed by material; the low tier leaves the bolts off. */
  const add: StationSink = (slot, g, px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0) => {
    if (!P.q && g.userData.fastener) return;
    const [ax, ay, az] = at(px, py, pz), part = xform(g, ax, ay, az, rx, ry, rz);
    if (slot === 'drab') part.userData.issueDrab = true;
    (slot === 'glass' ? glass : slot === 'steel' ? dark : body).push(part);
  };
  const q = Boolean(P.q), F = -0.193; // F: the turntable's top

  // ---- yaw stage: turntable, race and the armoured yoke ----
  // roof-guns-292 (Kevin, 2026-12-30: "do the rest"): the same turret on the same measurements, its plain blocks cut and
  // dressed: tapered cheeks with bolted feet, bearing caps and the elevation drive; a bevelled housing with its bolted
  // front plate and side panels; a cased sight and ammunition box; a stepped barrel with an open brake.
  add('paint', turnedY([[0, -0.250], [0.206, -0.250], [0.206, -0.226], [0.200, -0.219], [0.192, -0.196], [0.188, -0.190], [0, -0.190]], q ? 28 : 16), 0, 0, -0.02);
  add('steel', turnedY([[0.195, -0.249], [0.215, -0.249], [0.215, -0.240], [0.195, -0.238]], q ? 28 : 16), 0, 0, -0.02);
  bolts(add, 'steel', ringPoints(q ? 10 : 6, 0.176, 0.3).map(([a, b]): XYZ => [a, -0.190, b - 0.02]), 'y+', 0.007, 0.006);
  const cheekX = HW + 0.025, face = cheekX + 0.013;
  const cheek: XY[] = [[-0.084, F - 0.001], [0.084, F - 0.001], [0.084, -0.120], [0.062, 0.048], [0.040, 0.077], [-0.040, 0.077], [-0.062, 0.048], [-0.084, -0.120]];
  for (const s of [-1, 1] as const) {
    const flip = (g: THREE.BufferGeometry): THREE.BufferGeometry => s > 0 ? g : xform(g, 0, 0, 0, 0, Math.PI);
    add('paint', cutPlate(cheek, 0.026, 0.004), s * cheekX, 0, 0);
    // the bolted foot, the bearing cap with its ring of bolts and the ribs up to it
    add('paint', bevelled(0.026, 0.012, 0.130, 0.003, 0.003), s * (face + 0.010), -0.186, 0);
    bolts(add, 'steel', [-0.045, 0, 0.045].map((c): XYZ => [s * (face + 0.012), -0.181, c]), 'y+', 0.007, 0.006);
    add('steel', flip(turnedX([[0.052, face - 0.003], [0.052, face + 0.010], [0.042, face + 0.016], [0.038, face + 0.010], [0, face + 0.010]], q ? 20 : 12)));
    bolts(add, 'steel', ringPoints(q ? 6 : 4, 0.044, 0.3).map(([a, b]): XYZ => [s * (face + 0.012), a, b]), s > 0 ? 'x+' : 'x-', 0.005, 0.005);
    for (const c of [-0.030, 0.030]) add('paint', bevelled(0.010, 0.120, 0.010, 0.002, 0.002), s * (face + 0.004), -0.115, c);
  }
  // the elevation drive on the left cheek and its cable to the ring
  add('steel', bevelled(0.030, 0.056, 0.060, 0.005, 0.005), -(face + 0.014), -0.100, 0.004);
  add('steel', turned([[0, -0.050], [0.016, -0.050], [0.016, 0.030], [0, 0.034]], q ? 10 : 7), -(face + 0.016), -0.118, -0.046);
  flush('yaw');

  // ---- pitch stage: the armoured gun housing, its sleeve, bosses and sight ----
  // The housing's side profile: a flat floor, a sloped front plate (19 degrees) and a rear plate leaning back, its edges
  // broken. Side fittings stand at most 8 mm proud: the cheeks are 12 mm off.
  const yB = -0.09, yT = 0.11;
  add('paint', cutPlate([[-0.13, yB], [0.22, yB], [0.15, yT], [-0.15, yT], [-0.148, 0.02]], HW * 2, 0.007));
  // the front plate's bolted armour round the sleeve, the side panels and the rear door on its hinges
  const lean = Math.atan2(0.07, 0.20), front = placed(add, 0, 0.01, 0.1865, -lean);
  for (const s of [-1, 1]) {
    front('paint', bevelled(0.058, 0.150, 0.008, 0.003, 0.003), s * 0.093, 0, 0.001);
    bolts(front, 'steel', [-0.058, 0, 0.058].map((v): XYZ => [s * 0.102, v, 0.004]), 'z+', 0.006, 0.005);
    add('paint', bevelled(0.008, 0.110, 0.056, 0.002, 0.002), s * (HW + 0.001), -0.004, 0.118);
    add('paint', bevelled(0.008, 0.120, 0.050, 0.002, 0.002), s * (HW + 0.001), 0.010, -0.106);
  }
  add('paint', bevelled(0.190, 0.120, 0.010, 0.003, 0.003), 0, 0.050, -0.151);
  for (const s of [-1, 1]) add('steel', turnedY([[0, -0.016], [0.008, -0.016], [0.008, 0.016], [0, 0.016]], q ? 8 : 6), -0.098, 0.050 + s * 0.036, -0.156);
  add('steel', box(0.036, 0.010, 0.010), 0.070, 0.050, -0.160);
  // the gun's armoured sleeve: a banded tube from inside the front plate, its bore 31 mm (the jacket's 26 mm runs in it)
  const sleeveR = 0.031;
  add('paint', turned([[sleeveR, 0.160], [0.074, 0.160], [0.074, 0.212], [0.066, 0.224], [0.056, 0.228], [0.056, 0.262], [0.060, 0.264], [0.060, 0.276], [0.056, 0.278],
    [0.056, 0.300], [0.060, 0.302], [0.060, 0.314], [0.056, 0.316], [0.056, 0.330], [sleeveR, 0.330], [sleeveR, 0.160]], q ? 22 : 13));
  add('steel', turned([[sleeveR, 0.326], [0.062, 0.326], [0.062, 0.338], [0.056, 0.344], [sleeveR, 0.344], [sleeveR, 0.326]], q ? 22 : 13));
  // trunnion bosses (8 mm proud of the housing's sides)
  for (const s of [-1, 1]) add('steel', cylX(0.046, 0.014, seg), s * (HW + 0.001), 0, 0);
  // the sight on the roof's right side: its case, framed window under a hood, the rangefinder's eye and the cable gland
  add('paint', bevelled(0.078, 0.088, 0.130, 0.007, 0.006), 0.074, yT + 0.042, 0.025);
  add('paint', bevelled(0.088, 0.008, 0.156, 0.003, 0.003), 0.074, yT + 0.089, 0.036);
  windowFrame(add, 0.066, yT + 0.052, 0.090, 0.036, 0.034);
  add('glass', box(0.038, 0.036, 0.008), 0.066, yT + 0.052, 0.091);
  opticEyes(add, q, 0.088, [[0.094, yT + 0.018, 0.008], [0.060, yT + 0.018, 0.006]]);
  add('steel', cylY(0.009, 0.009, 0.020, 6), 0.075, yT + 0.006, -0.048);
  // the ammunition box on the roof's left half (issue drab, its lid and latches), and the belt chute over into the cover
  armouredCase(add, 'drab', { x: -0.072, y: yT + 0.043, z: -0.040, w: 0.100, h: 0.086, d: 0.200 }, [], 0.005);
  add('paint', bevelled(0.112, 0.008, 0.212, 0.002, 0.002), -0.072, yT + 0.002, -0.040);
  feedChute(add, q, [[-0.026, yT + 0.062], [-0.010, yT + 0.066], [0.006, yT + 0.044], [0.008, yT + 0.004]], -0.030, 0.062, 0.018);
  // the work light ahead of the ammunition box, facing along the bore
  searchlightDrum(add, q, -0.072, yT + 0.034, 0.134, 0.086, 0.021);
  add('glass', cylZ(0.018, 0.004, seg), -0.072, yT + 0.034, 0.126);
  add('steel', bevelled(0.020, 0.020, 0.030, 0.003, 0.003), -0.072, yT + 0.004, 0.108);
  // the spent-case chute under the floor
  add('steel', bevelled(0.074, 0.016, 0.092, 0.003, 0.003), 0, yB - 0.006, 0.02);
  flush('pitch');

  // ---- recoil stage: the Rh 202's recoil jacket, barrel and muzzle brake ----
  // The jacket's back stands 0.235 m ahead of the trunnion, 37 mm from the front plate at rest and 12 mm at the full
  // stroke (its lowest edge, where the plate leans furthest forward); the brake stands 1.0 m clear of the sleeve.
  const brakeL = 0.11, jacket0 = 0.235, jacket1 = 0.60, barrel1 = reach - brakeL, n = q ? 18 : 11;
  const coils: RZ[] = [];
  for (let i = 0, k = q ? 7 : 4; i < k; i++) { const c = 0.375 + i * 0.19 / k; coils.push([0.0215, c], [0.0255, c + 0.05 / k], [0.0255, c + 0.12 / k], [0.0215, c + 0.17 / k]); }
  add('steel', turned([[0, jacket0], [0.026, jacket0], [0.026, 0.365], ...coils, [0.031, 0.574], [0.031, jacket1], [0.024, jacket1 + 0.012], [0.021, jacket1 + 0.050],
    [0.0175, barrel1 - 0.030], [0.0175, barrel1 + 0.012], [0, barrel1 + 0.012]], n));
  // the brake: its collar, three baffles between open ports, the side webs that carry them and the mouth
  add('steel', turned([[0, barrel1], [0.026, barrel1], [0.029, barrel1 + 0.006], [0.029, barrel1 + 0.020], [0.013, barrel1 + 0.024], [0.013, reach - 0.012], [0, reach - 0.012]], n));
  for (const c of [0.044, 0.070]) add('steel', turned([[0.012, barrel1 + c - 0.006], [0.031, barrel1 + c - 0.009], [0.031, barrel1 + c + 0.001], [0.012, barrel1 + c + 0.006]], n));
  add('steel', turned([[0.010, reach - 0.070], [0.012, reach - 0.016], [0.031, reach - 0.018], [0.031, reach], [0.010, reach], [0.010, reach - 0.070], [0, reach - 0.070]], n));
  for (const s of [-1, 1]) add('steel', bevelled(0.007, 0.022, brakeL - 0.014, 0.002, 0.002), s * 0.0265, 0, barrel1 + brakeL / 2);
  flush('recoil');
  // Traverse and depression measured against the built turret (tools/roof-station-arcs.mjs, 2026-10-21): the 1.45 m
  // reach clears everything from -155 to +158 degrees; behind that the rear whip antennas stop it, so the arc keeps its
  // +-153 degrees. The gun depresses the profile's full 0.14 rad over the whole arc (a 0.25-degree scan): the left
  // whip, which held the 2.06 m barrel to 0.021 rad at -114 degrees, now stands 1.63 m out, beyond its reach.
  station.root.userData.yawArc = [...place.yawArc];
  return station.root;
}
