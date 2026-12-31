// The working parts of a remote 30 mm roof station (roof-guns-292; Kevin, 2026-12-29: "upgrade and make these older auto
// cannon/ auto turret / machine guns a lot more realistic like our other realistic detailed machine gun emplacements").
// Every part is drawn round the bore: x to the gun's right as authored, y up, z to the muzzle, the origin where the
// trunnion axis meets the gun's own frame. A builder hands in a sink that places a part in its vehicle's frame and files
// it under its own material slot, so one receiver, cradle or sight serves the Leclerc, the Leopards and the Sheridan.
// Shapes follow what the public photographs of these stations show (KNDS ARX30 and FLW 200, the M230LF/XM914 family);
// no outside model was measured or copied.
import * as THREE from 'three';
import { KIT } from './kit.ts';
import { sectionSolid } from './sectionSolid.ts';
import { sweptTube } from '../accessoryPrimitives.ts';
import { bevelled, boltHead, cutPlate, turned, turnedX, turnedY, type Facing, type RZ, type XY } from './stationHardware.ts';

/** steel: bare gun metal. paint: the vehicle's paint. drab: issue ammunition stock. rounds: belted cartridges. */
export type StationSlot = 'steel' | 'paint' | 'drab' | 'rounds' | 'glass';
export type StationSink = (slot: StationSlot, geometry: THREE.BufferGeometry,
  x?: number, y?: number, z?: number, rx?: number, ry?: number, rz?: number) => void;
type XYZ = readonly [x: number, y: number, z: number];

const { box, xform } = KIT;

/** Hexagon bolt heads standing on a face. */
function bolts(add: StationSink, slot: StationSlot, at: readonly XYZ[], facing: Facing, r?: number, h?: number): void {
  for (const [x, y, z] of at) add(slot, boltHead(facing, r, h), x, y, z);
}
const circle = (n: number, r: number, phase = 0): XY[] =>
  Array.from({ length: n }, (_, i): XY => { const a = phase + i / n * Math.PI * 2; return [r * Math.cos(a), r * Math.sin(a)]; });

// ---- the seat, the pedestal and the yoke (these turn with the station) ---------------------------------------------

export interface PedestalShape {
  /** the roof under the seat and the underside of the yoke's cross-beam, bore frame */
  readonly foot: number; readonly head: number;
  /** a fielded lift: the round tapered riser (FLW looks); otherwise the short eight-sided pedestal (ARX looks) */
  readonly riser: boolean;
}
/** The bolted roof flange, the pedestal and the slew ring under the yoke. */
export function slewPedestal(add: StationSink, q: boolean, { foot, head, riser }: PedestalShape): void {
  const n = q ? 20 : 12, f = foot - .008, race = head - .042;
  // a riser's bolted flange stands on a short drum, over the hatch rings and netting the Leopards' roofs carry round it
  const flange = riser ? .238 : .235, waist = riser ? .190 : .178, seat = riser ? foot + .152 : foot;
  add('paint', turnedY([...(riser ? [[0, f], [.222, f], [.222, seat - .004], [flange, seat]] as const : [[0, f], [flange, f]] as const),
    [flange, seat + .018], [flange - .010, seat + .026], [waist + .010, seat + .026], [waist, seat + .050], [0, seat + .050]], n));
  bolts(add, 'steel', circle(q ? 8 : 6, (flange + waist) / 2 + .008, .2).map(([x, z]): XYZ => [x, seat + .026, z]), 'y+', .010, .010);
  if (riser) {
    const y0 = seat + .048, span = race - y0, rAt = (y: number): number => waist - .004 - (waist - .130) * (y - y0) / span;
    add('paint', turnedY([[rAt(y0), y0], [rAt(race - .03), race - .03], [.150, race - .010], [0, race - .010]], n));
    // two rolled stiffening bands, the bolted service door on the front and the cable gland on the back
    for (const u of [.34, .70]) {
      const y = y0 + span * u, r = rAt(y);
      add('paint', turnedY([[r - .004, y - .012], [r + .007, y], [r - .005, y + .012]], n));
    }
    const doorY = y0 + span * .52, lean = Math.atan2(waist - .130, span), doorZ = rAt(doorY) - .002;
    const doorH = Math.min(.15, span * .28);
    add('paint', bevelled(.118, doorH, .020, .006, .004), 0, doorY, doorZ, -lean);
    bolts(add, 'steel', [[-.047, doorY - doorH * .36, doorZ + .010 + Math.tan(lean) * doorH * .36], [.047, doorY - doorH * .36, doorZ + .010 + Math.tan(lean) * doorH * .36],
      [-.047, doorY + doorH * .36, doorZ + .010 - Math.tan(lean) * doorH * .36], [.047, doorY + doorH * .36, doorZ + .010 - Math.tan(lean) * doorH * .36]], 'z+', .006, .005);
    // gussets tie the riser to its flange
    for (const [i, [x, z]] of circle(6, 1, Math.PI / 6).entries()) {
      if (!q && i % 2) continue;
      const plate = cutPlate([[.150, seat + .022], [flange - .020, seat + .022], [flange - .020, seat + .034], [.170, seat + .105], [.150, seat + .105]], .014);
      add('paint', xform(plate, 0, 0, 0, 0, Math.atan2(x, z)));
    }
  } else {
    add('steel', turnedY([[.172, foot + .046], [.166, foot + .075], [.128, race - .020], [.150, race - .004], [0, race - .004]], 8, true));
    // the faceted pedestal's bolted covers, fore and aft
    const mid = (foot + .075 + race - .020) / 2, lean = Math.atan2(.038, race - .095 - foot), r = .147 * Math.cos(Math.PI / 8);
    for (const s of [1, -1] as const) {
      add('steel', bevelled(.078, .070, .016, .005, .004), 0, mid, s * r, -s * lean);
      if (s > 0) bolts(add, 'steel', [[-.029, mid - .024, s * (r + .012)], [.029, mid - .024, s * (r + .012)],
        [-.029, mid + .024, s * (r + .004)], [.029, mid + .024, s * (r + .004)]], s > 0 ? 'z+' : 'z-', .005, .005);
    }
  }
  // the slew ring: two races with a dark gap between them
  add('steel', turnedY([[0, race - .012], [.164, race - .012], [.164, race + .012], [.148, race + .016], [.148, race + .022],
    [.166, race + .026], [.166, head + .004], [0, head + .004]], n));
}

export interface YokeShape {
  /** the cross-beam's underside and half width across the arms, bore frame */
  readonly head: number; readonly half: number;
  /** which side carries the elevation drive */
  readonly drive: 1 | -1;
  /** the half width of the cradle's trunnion pads the shafts run into */
  readonly cradle: number;
}
/** The yoke: a bevelled cross-beam, two cut arms with bolted trunnion bosses, the elevation drive and its cable. */
export function slewYoke(add: StationSink, q: boolean, { head, half, drive, cradle }: YokeShape): void {
  const beamTop = head + .070, arm = .047, armX = half - arm / 2;
  add('paint', bevelled(half * 2 + .004, .070, .236, .015, .010), 0, head + .035, 0);
  add('paint', bevelled(.36, .022, .17, .006, .006), 0, beamTop + .007, 0);
  bolts(add, 'steel', ([[-.15, -.06], [.15, -.06], [-.15, .06], [.15, .06]] as const).map(([x, z]): XYZ => [x, beamTop + .018, z]), 'y+', .009, .008);
  const boss = .084, arc = q ? 8 : 5;
  const outline: XY[] = [[-.116, beamTop - .018], [.116, beamTop - .018], [.116, beamTop + .030], [.078, -.050]];
  for (let i = 0; i <= arc; i++) { const a = -.36 + (Math.PI + .72) * i / arc; outline.push([boss * Math.cos(a), boss * Math.sin(a)]); }
  outline.push([-.078, -.050], [-.116, beamTop + .030]);
  const n = q ? 14 : 10;
  for (const s of [-1, 1] as const) {
    add('paint', cutPlate(outline, arm, .006), s * armX, 0, 0);
    // the arm's foot is bolted through a doubler on its outer face
    add('paint', box(.012, .060, .180), s * (half + .003), beamTop + .020, 0);
    bolts(add, 'steel', [-.062, .062].map((z): XYZ => [s * (half + .009), beamTop + .020, z]), s > 0 ? 'x+' : 'x-', .009, .008);
    // the trunnion runs from the arm to the cradle, inside a bearing cap with its bolt circle
    const cap = turnedX([[.066, -.004], [.066, .012], [.046, .016], [.043, .008], [0, .008]], n);
    add('steel', s > 0 ? cap : xform(cap, 0, 0, 0, 0, Math.PI), s * half, 0, 0);
    bolts(add, 'steel', circle(4, .055, .4).map(([z, y]): XYZ => [s * (half + .014), y, z]), s > 0 ? 'x+' : 'x-', .006, .005);
    const shaft = turnedX([[0, cradle - .006], [.040, cradle - .006], [.040, half - arm - .012], [.058, half - arm - .012], [.058, half - arm + .004]], n);
    add('steel', s > 0 ? shaft : xform(shaft, 0, 0, 0, 0, Math.PI));
  }
  // the elevation drive stands on the outside of one arm: a gearcase, its motor and the cable to the slip ring
  const dx = drive * (half + .028);
  add('steel', bevelled(.052, .094, .104, .012, .008), dx, -.112, .004);
  add('steel', turned([[0, -.075], [.031, -.075], [.031, .064], [.024, .075], [0, .075]], q ? 10 : 8), dx + drive * .004, -.136, -.094);
  bolts(add, 'steel', ([[-.034, -.034], [.034, .034]] as const)
    .map(([z, y]): XYZ => [dx + drive * .026, -.112 + y, .004 + z]), drive > 0 ? 'x+' : 'x-', .005, .004);
  add('steel', sweptTube([[dx, -.140, -.164], [dx - drive * .012, -.172, -.192], [dx - drive * .080, beamTop + .024, -.150],
    [dx - drive * .200, beamTop + .010, -.086]], .009, 5, q ? 9 : 6));
}

// ---- the gun ------------------------------------------------------------------------------------------------------

export interface BarrelShape {
  /** where the barrel leaves its mount, and the muzzle face */
  readonly root: number; readonly tip: number;
  /** radii of the tube behind the brake, and of the bore (half the calibre) */
  readonly r: number; readonly bore: number;
  /** the recoil spring stands bare round the barrel's root */
  readonly spring?: boolean;
}
/** The 30 mm barrel: a stepped tube, its bare recoil spring, and a slotted brake (discs held by a web above and below, so
 *  its two sides stand open) round a blind bore. */
export function chainGunBarrel(add: StationSink, q: boolean, { root, tip, r, bore, spring = true }: BarrelShape): void {
  const n = q ? 16 : 10, brake = .185, neck = tip - brake, coil: RZ[] = [];
  const s0 = root + .012, turns = q ? 4 : 3, pitch = .168 / turns;
  if (spring) for (let i = 0; i < turns; i++) coil.push([r + .008, s0 + pitch * i], [r + .017, s0 + pitch * (i + .5)]);
  const after = spring ? s0 + .168 : root + .06;
  add('steel', turned([[0, root - .02], [r + .008, root - .02], ...coil, [r + .008, after], [r + .019, after], [r + .019, after + .032],
    [r + .009, after + .036], [r + .009, after + .075], [r, after + .150], [r, neck], [r + .008, neck], [r + .008, neck + .024], [r - .006, neck + .026], [r - .006, tip - .012], [bore, tip - .012]], n)); // open round the bore: a closed end plugged it
  // the brake's discs and webs; the front disc carries the bore
  const R = r + .021;
  for (let i = 0; i < 3; i++) {
    const z = neck + .030 + i * .042;
    add('steel', turned([[r - .010, z], [R, z], [R, z + .016], [r - .010, z + .016]], n));
  }
  add('steel', turned([[r - .010, tip - .029], [R, tip - .029], [R, tip - .006], [R - .006, tip],
    [bore, tip], [bore, tip - .060], [0, tip - .060]], n));
  for (const s of [-1, 1]) add('steel', box(.030, .012, brake - .030), 0, s * (R - .009), neck + .026 + (brake - .030) / 2);
}

/** The chain gun's receiver: a bevelled body with its top cover, the feeder on the ammunition side, the drive motor, the
 *  buffer and the two recoil slides that carry it. */
export function chainGunReceiver(add: StationSink, q: boolean, feed: 1 | -1, back: number, front: number, feeder = .127): void {
  const length = front - back, mid = (front + back) / 2;
  add('steel', bevelled(.138, .126, length, .014, .010), 0, -.004, mid);
  add('steel', bevelled(.112, .034, length * .46, .010, .008), 0, .070, back + length * .40);      // the top cover
  add('steel', box(.128, .012, .020), 0, .083, back + length * .64);                                // its hinge
  add('steel', bevelled(.066, .104, .150, .014, .012), feed * (feeder - .033), .026, -.10);          // the feeder, its outer face at `feeder`
  bolts(add, 'steel', ([[-.05, .05], [.05, .05], [-.05, -.028], [.05, -.028]] as const)
    .map(([z, y]): XYZ => [feed * feeder, .020 + y, -.10 + z]), feed > 0 ? 'x+' : 'x-', .006, .005);
  add('steel', turned([[0, back - .060], [.034, back - .060], [.040, back - .052], [.040, back - .020], [.050, back - .014], [.050, back + .02]], q ? 12 : 8));
  const m = q ? 10 : 8;
  add('steel', turned([[0, -.088], [.030, -.088], [.030, .060], [.021, .070], [.021, .088], [0, .088]], m), -feed * .092, -.020, back + .15);
  for (const s of [-1, 1]) {
    add('steel', box(.018, .020, length + .04), s * .074, -.052, mid + .02);
    bolts(add, 'steel', [back + .06, front - .06].map((z): XYZ => [s * .069, .026, z]), s > 0 ? 'x+' : 'x-', .006, .004);
  }
}

/** Two recoil cylinders under the barrel and the clamp that ties them to it. */
export function recoilCylinders(add: StationSink, q: boolean, root: number, clamp: number, r: number): void {
  const n = q ? 12 : 8;
  for (const s of [-1, 1]) {
    add('steel', turned([[0, root - .02], [.019, root - .02], [.019, root + (clamp - root) * .56], [.011, root + (clamp - root) * .60],
      [.011, clamp + .024], [.014, clamp + .024], [.014, clamp + .034], [0, clamp + .034]], n), s * .058, -.050, 0);
  }
  add('steel', bevelled(.150, .034, .034, .008, .005), 0, -.050, clamp);
  add('steel', turned([[r, clamp - .020], [r + .022, clamp - .020], [r + .022, clamp + .020], [r, clamp + .020]], q ? 18 : 10));
}

// ---- ammunition ----------------------------------------------------------------------------------------------------

export interface AmmoBoxShape {
  readonly x: number; readonly y: number; readonly z: number;
  readonly w: number; readonly h: number; readonly d: number;
  /** the side that faces away from the gun */
  readonly out: 1 | -1;
}
/** An issue ammunition box: pressed ribs, an overhanging lid on its hinge, two toggle latches, a carrying handle, a
 *  retaining strap, and the bracket that carries it from the cradle. */
export function ammunitionBox(add: StationSink, q: boolean, { x, y, z, w, h, d, out }: AmmoBoxShape): void {
  const top = y + h / 2, face = x + out * w / 2;
  add('drab', bevelled(w, h, d, .012, .010), x, y, z);
  for (const u of [-.22, .16]) {
    add('drab', bevelled(.012, .026, d * .80, .004, .005), face + out * .003, y + h * u, z);
    add('drab', box(w * .74, .024, .010), x, y + h * u, z + d / 2 + .002);
    add('drab', box(w * .74, .024, .010), x, y + h * u, z - d / 2 - .002);
  }
  add('drab', bevelled(w + .016, .030, d + .016, .008, .006), x, top + .006, z);
  add('steel', xform(turned([[0, -d * .42], [.008, -d * .42], [.008, d * .42], [0, d * .42]], q ? 8 : 6), face + out * .010, top - .008, z));
  for (const s of [-1, 1]) {
    // toggle latch: its plate, its lever and the hook over the lid
    const zf = z + d / 2;
    add('steel', box(.030, .052, .006), x + s * w * .27, top - .034, zf + .004);
    add('steel', box(.016, .040, .010), x + s * w * .27, top - .026, zf + .010, .12);
    add('steel', box(.022, .012, .012), x + s * w * .27, top + .008, zf + .011);
  }
  const hy = top + .020;
  add('steel', sweptTube([[x, hy - .004, z - .064], [x, hy + .030, z - .058], [x, hy + .036, z], [x, hy + .030, z + .058], [x, hy - .004, z + .064]], .007, 5, q ? 8 : 6));
  // the strap: over the lid, down the outer face, its buckle, and the tray underneath
  const sz = z - d * .30;
  add('steel', box(w + .026, .005, .034), x, top + .0225, sz);
  add('steel', box(.005, h + .026, .034), face + out * .0105, y + .006, sz);
  add('steel', box(.012, .034, .046), face + out * .013, y + h * .30, sz);
  add('paint', bevelled(w * .96, .016, d * .92, .005, .005), x, y - h / 2 - .005, z);
  for (const s of [-1, 1]) add('paint', box(w * .96, .034, .010), x, y - h / 2 + .008, z + s * (d * .46 + .008));
}

/** The carrier that turns with the gun outside the yoke: the hollow axle's hub and the plate the box hangs on. */
export function ammunitionCarrier(add: StationSink, q: boolean, side: 1 | -1, hub: number, face: number, h: number, d: number, z: number): void {
  const axle = turnedX([[0, hub], [.050, hub], [.050, hub + .012], [.036, hub + .018], [.036, face - .016], [.062, face - .012], [.062, face]], q ? 12 : 8);
  add('steel', side > 0 ? axle : xform(axle, 0, 0, 0, 0, Math.PI));
  add('paint', cutPlate([[z - d / 2, -h * .40], [z + d / 2, -h * .40], [z + d / 2, -h * .12], [z + d * .36, .076], [z - d * .10, .076], [z - d / 2, -h * .12]], .014, .003),
    side * (face - .003), 0, 0);
}

/** Points along a feed path in the plane across the gun, evenly spaced, with the path's heading at each. */
function along(path: readonly XY[], step: number): { x: number; y: number; angle: number }[] {
  const curve = new THREE.CatmullRomCurve3(path.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
  const count = Math.max(2, Math.round(curve.getLength() / step));
  return Array.from({ length: count + 1 }, (_, i) => {
    const p = curve.getPointAt(i / count), t = curve.getTangentAt(i / count);
    return { x: p.x, y: p.y, angle: Math.atan2(t.y, t.x) };
  });
}

/** An open belt of linked 30 mm rounds arching from the box to the feeder between two guide rails. */
export function cartridgeBelt(add: StationSink, q: boolean, path: readonly XY[], z: number): void {
  const sides = q ? 7 : 5;
  for (const { x, y, angle } of along(path, q ? .041 : .048)) {
    add('rounds', turned([[0, -.098], [.0155, -.098], [.0155, .018], [0, .102]], sides), x, y, z);
    // the link clips over the case
    add('steel', box(.030, .036, .046), x, y, z - .030, 0, 0, angle);
  }
  const rail = path.map(([x, y]): XY => [x, y]);
  for (const dz of [-.108, .088]) add('steel', sweptTube(rail.map(([x, y]) => [x, y - .012, z + dz]), .0065, 4, q ? 9 : 6));
}

/** A flexible feed chute: overlapping sheet links along the path, a collar at each end. */
export function feedChute(add: StationSink, q: boolean, path: readonly XY[], z: number, wide = .118, deep = .050): void {
  const stations = along(path, q ? .034 : .050), last = stations.length - 1;
  for (const [i, { x, y, angle }] of stations.entries()) {
    const end = i === 0 || i === last, k = end ? 1.20 : i % 2 ? 1 : .90;
    add('steel', end ? bevelled(.030, deep * k, wide * 1.12, .006, .006) : box(.0375, deep * k, wide * (i % 2 ? 1 : .94)), x, y, z, 0, 0, angle);
  }
}

// ---- cradles --------------------------------------------------------------------------------------------------------

/** The Leclerc station's long sloping cowl: eight-sided armour narrowing to the barrel, its side hatch, louvres, seams,
 *  lifting eyes and bolted front collar. `feed` is the side with the belt's port. */
export function slopedCowl(add: StationSink, q: boolean, feed: 1 | -1): void {
  const ring = (w: number, t: number, b: number, c: number, k: number): XY[] =>
    [[-w + k, b], [w - k, b], [w, b + k], [w, t - c], [w - c, t], [-w + c, t], [-w, t - c], [-w, b + k]];
  add('paint', sectionSolid([
    { z: -.335, ring: ring(.118, .092, -.098, .040, .020) }, { z: -.300, ring: ring(.156, .138, -.116, .056, .026) },
    { z: .020, ring: ring(.166, .158, -.122, .064, .030) }, { z: .270, ring: ring(.128, .104, -.100, .046, .026) },
    { z: .372, ring: ring(.086, .070, -.078, .028, .020) }]));
  // the joint between the rear cover and the sloping nose, and the cover's edge strips
  add('paint', sectionSolid([{ z: .000, ring: ring(.170, .162, -.126, .066, .031) }, { z: .034, ring: ring(.168, .160, -.124, .065, .031) }]));
  const joint: XYZ[] = [];
  for (const x of [-.074, 0, .074]) joint.push([x, .1605, .017]);
  bolts(add, 'steel', joint, 'y+', .007, .006);
  for (const s of [-1, 1] as const) bolts(add, 'steel', [[s * .169, .062, .017], [s * .169, -.012, .017], [s * .169, -.078, .017]], s > 0 ? 'x+' : 'x-', .007, .006);
  // the service hatch away from the feed: a raised plate on two hinges with a turn-latch
  const h = -feed;
  add('paint', bevelled(.014, .128, .196, .005, .005), h * .1600, .000, -.150);
  for (const dz of [-.058, .058]) add('steel', turnedY([[0, -.018], [.0075, -.018], [.0075, .018], [0, .018]], 8), h * .1695, .066, -.150 + dz);
  add('steel', turnedX([[0, -.006], [.015, -.006], [.015, .006], [0, .006]], q ? 10 : 8), h * .1690, -.040, -.150);
  add('steel', box(.012, .010, .036), h * .1760, -.040, -.150);
  // the belt's port on the feed side: a dark throat inside its flanged frame
  add('steel', box(.050, .072, .214), feed * .146, .080, -.10, 0, 0, -feed * .60);
  add('paint', box(.020, .012, .236), feed * .176, .046, -.10);
  add('paint', box(.020, .012, .236), feed * .112, .143, -.10, 0, 0, -feed * .60);
  // louvres let the motor's heat out of the back, and a cable gland
  for (const dy of [-.040, -.012, .016, .044]) add('steel', box(.150, .010, .018), 0, dy, -.336, .5);
  add('steel', turned([[0, -.372], [.013, -.372], [.013, -.352], [.019, -.348], [.019, -.330]], q ? 10 : 6), 0, .068, 0);
  // lifting eyes
  for (const [x, z] of [[-.060, -.225], [.060, -.225]] as const) {
    add('steel', sweptTube([[x - .020, .142, z], [x - .016, .172, z], [x + .016, .172, z], [x + .020, .142, z]], .0055, 4, q ? 6 : 5));
  }
  // the front collar the barrel runs out of
  add('steel', turned([[.074, .356], [.074, .386], [.068, .392], [.044, .392]], q ? 18 : 10));
  // the trunnion pads the yoke's shafts run into
  for (const s of [-1, 1] as const) {
    const pad = turnedX([[.078, 0], [.078, .034], [.070, .042], [0, .042]], q ? 14 : 10);
    add('paint', s > 0 ? pad : xform(pad, 0, 0, 0, 0, Math.PI), s * .160, 0, 0);
  }
}

/** The Leopard station's open cradle: two bevelled side plates cut away at the rear, a ribbed floor and a bolted crosshead
 *  round the barrel, so the gun stands in plain sight between them. */
export function openCradle(add: StationSink, q: boolean): void {
  const plate: XY[] = [[-.325, -.098], [-.290, -.120], [.200, -.120], [.318, -.070], [.318, .050], [.255, .092], [.070, .108],
    [-.030, .060], [-.215, .060], [-.250, .098], [-.325, .098]];
  for (const s of [-1, 1] as const) {
    add('paint', cutPlate(plate, .020, .005), s * .140, 0, 0);
    // outer stiffeners: a raised lower rail, two uprights, the trunnion pad and its bolts
    add('paint', box(.018, .030, .500), s * .153, -.090, -.050);
    for (const z of [-.285, .215]) add('paint', box(.016, .150, .032), s * .152, -.012, z);
    const pad = turnedX([[.078, -.004], [.078, .046], [.070, .054], [0, .054]], q ? 14 : 10);
    add('paint', s > 0 ? pad : xform(pad, 0, 0, 0, 0, Math.PI), s * .148, 0, 0);
    bolts(add, 'steel', [[s * .162, -.090, -.24], [s * .162, -.090, -.12], [s * .162, -.090, .10], [s * .160, .036, -.285], [s * .160, .036, .215]],
      s > 0 ? 'x+' : 'x-', .007, .006);
  }
  add('paint', bevelled(.284, .020, .560, .005, .006), 0, -.112, -.030);
  for (const z of [-.250, -.150, -.050, .050, .150]) add('paint', box(.250, .010, .022), 0, -.125, z);
  // the crosshead: two bolted halves round the barrel's sleeve
  add('paint', bevelled(.284, .130, .044, .018, .008), 0, -.012, .300);
  add('steel', turned([[.062, .312], [.062, .352], [.056, .358], [.038, .358]], q ? 18 : 10));
  bolts(add, 'steel', ([[-.098, -.052], [.098, -.052], [-.098, .028], [.098, .028]] as const).map(([x, y]): XYZ => [x, y, .322]), 'z+', .009, .008);
  // the hold-down bridge over the receiver
  add('paint', box(.300, .018, .048), 0, .102, -.288);
  bolts(add, 'steel', [[-.140, .111, -.288], [.140, .111, -.288]], 'y+', .008, .007);
}

// ---- sights --------------------------------------------------------------------------------------------------------

export interface SightHeadShape {
  readonly x: number; readonly y: number; readonly z: number;
  readonly w: number; readonly h: number; readonly d: number;
  /** the cradle's side of the head, and where its bracket meets the cradle */
  readonly inner: 1 | -1; readonly cradleX: number;
  /** how far the sun hood stands out over the windows */
  readonly hood: number;
}
/** A day and thermal sight in an armoured head: a hood over recessed windows, bezels, latches, a wiped main window, its
 *  bracket and the cable back to the cradle. */
export function sightHead(add: StationSink, q: boolean, { x, y, z, w, h, d, inner, cradleX, hood }: SightHeadShape): void {
  const front = z + d / 2, n = q ? 1 : .7;
  add('paint', bevelled(w, h, d, .016, .010), x, y, z);
  // hood: a roof plate and two raked cheeks bevelled into the head's edges
  add('paint', bevelled(w + .010, .014, hood + .050, .004, .004), x, y + h / 2 + .002, front + hood / 2 - .022);
  const cheek: XY[] = [[front - .030, y + h / 2 - .004], [front + hood, y + h / 2 - .004], [front + hood, y + h / 2 - .040],
    [front + hood * .34, y - h / 2 + .010], [front - .030, y - h / 2 + .010]];
  for (const s of [-1, 1]) add('paint', cutPlate(cheek, .010), x + s * (w / 2 - .001), 0, 0);
  // the dark window plate, the large thermal window and the small day and laser windows under it
  add('steel', bevelled(w - .022, h - .026, .014, .008, .003), x, y, front + .003);
  const big = Math.min(w * .34, h * .25), top = y + h * .16, low = y - h * .27;
  const eye = (ex: number, ey: number, r: number, sides: number): void => {
    const m = Math.round(sides * n);
    add('steel', turned([[r + .009, 0], [r + .008, .017], [r, .017], [r, .004]], m), ex, ey, front + .008);
    add('glass', turned([[r + .001, 0], [r * .7, .005], [0, .006]], m), ex, ey, front + .013);
  };
  eye(x, top, big, 20); eye(x - w * .20, low, big * .50, 14); eye(x + w * .20, low, big * .36, 12);
  // side access cover with two latches, away from the gun
  const out = -inner, side = x + out * w / 2;
  add('paint', bevelled(.012, h * .62, d * .62, .004, .004), side + out * .003, y - h * .02, z - d * .06);
  for (const dz of [-.20, .14]) {
    add('steel', box(.010, .030, .020), side + out * .012, y + h * .25, z + d * dz);
    add('steel', box(.008, .018, .012), side + out * .018, y + h * .25 - .012, z + d * dz);
  }
  // the bracket: a shelf from the cradle's cheek, two ribs under it, and the head's own pads
  const reach = Math.abs(x - cradleX), mid = (x + cradleX) / 2, shelf = y - h / 2 - .008;
  add('paint', bevelled(reach + w * .30, .020, d * .66, .005, .005), mid, shelf, z);
  for (const dz of [-.20, .20]) add('steel', turnedY([[0, -.012], [.012, -.012], [.012, .020], [0, .020]], 6), x, shelf + .010, z + d * dz);
  // the connector and its cable, looping back to the cradle
  const back = z - d / 2;
  add('steel', turned([[0, -.026], [.013, -.026], [.013, -.010], [.018, -.010], [.018, .004]], q ? 9 : 6), x, y - h * .18, back);
  add('steel', sweptTube([[x, y - h * .18, back - .022], [x + inner * .012, y - h * .24, back - .050],
    [(x + cradleX) / 2, y - h * .46, back - .046], [cradleX + inner * .006, y - h * .50, back - .006]], .0075, 5, q ? 8 : 6));
}

// ---- the low open mount (the Sheridan TTS) ----------------------------------------------------------------------------

export interface LowMountShape {
  /** the roof ring's height, the turntable's top, and the turntable's centre fore and aft (bore frame) */
  readonly ring: number; readonly top: number; readonly z: number;
  /** the trunnion axis below and behind the bore's datum, and the two lugs' centre lines */
  readonly axis: readonly [y: number, z: number]; readonly lug: number;
}
/** A low turntable on a bolted race, two short cut lugs with bearing caps, the elevation drive and its cable. */
export function lowTurntable(add: StationSink, q: boolean, { ring, top, z, axis: [ay, az], lug }: LowMountShape): void {
  const n = q ? 24 : 14;
  add('paint', turnedY([[0, ring - .010], [.292, ring - .010], [.292, ring + .014], [.280, ring + .022], [0, ring + .022]], n), 0, 0, z);
  bolts(add, 'steel', circle(q ? 10 : 6, .268, .3).map(([x, dz]): XYZ => [x, ring + .022, z + dz]), 'y+', .010, .009);
  add('steel', turnedY([[0, ring + .016], [.244, ring + .016], [.244, ring + .034], [.228, ring + .038], [.228, ring + .046], [.242, ring + .050], [.242, ring + .058], [0, ring + .058]], n), 0, 0, z);
  // the six-sided turntable, its bevelled deck and a bolted cover
  const deck = ring + .0575, h = top - deck;
  const hex = (w: number, d: number): XY[] => [[-w, -d * .45], [-w * .55, -d], [w * .55, -d], [w, -d * .45], [w, d * .62], [w * .72, d], [-w * .72, d], [-w, d * .62]];
  add('paint', xform(sectionSolid([{ z: 0, ring: hex(.262, .236) }, { z: h * .72, ring: hex(.248, .222) }, { z: h, ring: hex(.224, .198) }]), 0, 0, 0, -Math.PI / 2), 0, deck, z);
  add('paint', bevelled(.180, .012, .150, .004, .004), 0, top + .003, z - .085);
  bolts(add, 'steel', ([[-.074, -.058], [.074, -.058], [-.074, .058], [.074, .058]] as const).map(([x, dz]): XYZ => [x, top + .009, z - .085 + dz]), 'y+', .007, .006);
  const boss = .070, base = top - .012 - ay, arc = q ? 8 : 5;
  const outline: XY[] = [[-.110, base], [.092, base], [.066, -.030]];
  for (let i = 0; i <= arc; i++) { const a = -.30 + (Math.PI + .60) * i / arc; outline.push([boss * Math.cos(a), boss * Math.sin(a)]); }
  outline.push([-.082, -.030]);
  for (const s of [-1, 1] as const) {
    const facing = s > 0 ? 'x+' as const : 'x-' as const, outer = lug + .021;
    add('paint', cutPlate(outline, .042, .005), s * lug, ay, az);
    const shaft = turnedX([[0, lug - .055], [.034, lug - .055], [.034, lug - .023], [.050, lug - .023], [.050, lug]], q ? 14 : 8);
    add('steel', s > 0 ? shaft : xform(shaft, 0, 0, 0, 0, Math.PI), 0, ay, az);
    const cap = turnedX([[.054, -.004], [.054, .009], [.036, .013], [.034, .007], [0, .007]], q ? 14 : 10);
    add('steel', s > 0 ? cap : xform(cap, 0, 0, 0, 0, Math.PI), s * outer, ay, az);
    bolts(add, 'steel', circle(5, .045, .4).map(([dz, y]): XYZ => [s * (outer + .010), ay + y, az + dz]), facing, .006, .005);
  }
  // the traverse motor on the deck's back and the harness up from the ring
  add('steel', turned([[0, -.070], [.030, -.070], [.030, .058], [.022, .068], [0, .068]], q ? 12 : 8), .130, top + .018, z - .050);
  add('steel', sweptTube([[.130, top + .020, z - .122], [.128, top + .010, z - .200], [.120, top - .060, z - .236], [.110, ring + .030, z - .246]], .010, 5, q ? 9 : 6));
}

/** The gun's saddle on the low mount: two bevelled frames cut away round the receiver, their trunnion pads, three tie
 *  bars, a floor and a bolted crosshead at the front. */
export function saddleCradle(add: StationSink, q: boolean, [ay, az]: readonly [number, number], half: number): void {
  const frame: XY[] = [[-.335, -.050], [-.318, -.165], [az - .072, ay - .066], [az + .070, ay - .066], [.040, -.120], [.292, -.092], [.292, .052],
    [.205, .094], [.020, .094], [-.030, .052], [-.210, .052], [-.250, .104], [-.335, .104]];
  for (const s of [-1, 1] as const) {
    const facing = s > 0 ? 'x+' as const : 'x-' as const;
    add('paint', cutPlate(frame, .022, .005), s * half, 0, 0);
    add('paint', box(.012, .024, .290), s * (half + .015), -.074, .130);
    for (const z of [-.292, .240]) add('paint', box(.012, .118, .034), s * (half + .015), -.005, z);
    bolts(add, 'steel', [[s * (half + .020), .036, -.292], [s * (half + .020), .036, .240], [s * (half + .020), -.074, .070], [s * (half + .020), -.074, .180]], facing, .007, .006);
    const pad = turnedX([[.060, 0], [.060, .012], [0, .012]], q ? 14 : 10);
    add('paint', s > 0 ? pad : xform(pad, 0, 0, 0, 0, Math.PI), s * (half + .009), ay, az);
  }
  for (const [y, z] of [[-.128, -.262], [-.104, .030], [.084, -.292]] as const) {
    add('steel', turnedX([[0, -half + .006], [.013, -half + .006], [.013, half - .006], [0, half - .006]], q ? 10 : 6), 0, y, z);
  }
  add('paint', bevelled(half * 2 - .012, .018, .300, .005, .005), 0, -.090, .130);
  add('paint', bevelled(half * 2 + .030, .136, .040, .018, .007), 0, -.012, .298);
  add('steel', turned([[.074, .312], [.074, .344], [.066, .352], [.050, .352]], q ? 18 : 10));
  bolts(add, 'steel', ([[-1, -.054], [1, -.054], [-1, .030], [1, .030]] as const).map(([s, y]): XYZ => [s * (half - .034), y, .318]), 'z+', .009, .008);
}

/** The shelf that carries a side box off a saddle's frame: two bevelled arms and the plate they are bolted to. */
export function sideShelf(add: StationSink, from: number, to: number, y: number, zs: readonly number[]): void {
  const s = Math.sign(to), z0 = Math.min(...zs), z1 = Math.max(...zs);
  for (const z of zs) add('paint', bevelled(Math.abs(to - from) + .020, .032, .044, .008, .004), (from + to) / 2, y, z);
  add('paint', bevelled(.016, .150, z1 - z0 + .100, .005, .005), to - s * .004, y + .040, (z0 + z1) / 2);
  bolts(add, 'steel', zs.map((z): XYZ => [to - s * .012, y + .085, z]), s > 0 ? 'x-' : 'x+', .008, .007);
}
