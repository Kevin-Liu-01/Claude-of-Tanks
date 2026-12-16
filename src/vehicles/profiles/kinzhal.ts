// The Kinzhal (DUBM-57) unmanned combat module (russia-ifv-285), drawn for the T-15 Armata (profiles/t15X.ts) only.
// Datums and references: kinzhalDatums.ts (the Army-2018 photographs). Kevin 12-14: "give t15 a better gun and turret".
// Frame: turret-local (the ring plane at y 0), +Z forward, +X the vehicle's LEFT.
//
// Built in the fleet IFVs' language (Kevin 12-14: "we should take more inspiration from our existing ifvs"): one strong
// armour box with bolted side panels, a long gun that reads past the hull's middle, and a launcher that stands proud of
// the turret, as the Kurganets-25's Epokha and the Type 100's canisters do.
import * as THREE from 'three';
import { KIT, FITTINGS } from './kit.ts';
import { sectionSolid, type SectionPoint } from './sectionSolid.ts';
import { openTube } from './europeSourcePrimitives.ts';
import { mount } from './fittingMount.ts';
import { weaponAssembly } from './weaponStock.ts';
import { antennaPart } from './antennaPart.ts';
import { moldedBox } from '../accessoryPrimitives.ts';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import { KINZHAL as K } from '../kinzhalDatums.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';

const { box, cylX, cylY, cylZ, xform } = KIT;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * Math.min(1, Math.max(0, t));

/** A chamfered section: `under` off the floor's two edges (in toward the neck), `bevel` off the roof's two edges. */
function chamferRing(h: number, floor: number, roof: number, bevel: number, under: number): SectionPoint[] {
  const b = Math.min(bevel, (roof - floor) * 0.4, h * 0.4), u = Math.min(under, (roof - floor) * 0.4, h * 0.4);
  return [[-h + u, floor], [h - u, floor], [h, floor + u], [h, roof - b], [h - b, roof], [-h + b, roof], [-h, roof - b],
    [-h, floor + u]];
}

type PlanPoint = readonly [number, number];
/** A solid lofted upward between plan outlines ([x, z] corners, the same corners at every height): a sectionSolid built
 * along +z, then stood up (rx -90 degrees: local (x, y, z) -> (x, z, -y)). */
function standing(stations: readonly { y: number; plan: readonly PlanPoint[] }[]): THREE.BufferGeometry {
  const rings = stations.map(({ y, plan }) => ({ z: y, ring: plan.map(([x, z]) => [x, -z] as SectionPoint) }));
  let area = 0;
  for (let i = 0; i < rings[0].ring.length; i++) {
    const a = rings[0].ring[i], b = rings[0].ring[(i + 1) % rings[0].ring.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const sections = area > 0 ? rings : rings.map((r) => ({ z: r.z, ring: [...r.ring].reverse() }));
  return xform(sectionSolid(sections), 0, 0, 0, -Math.PI / 2, 0, 0);
}
/** An octagon in plan: half-width h from rearZ to frontZ, its four corners cut by c, inset all round by `inset`. */
function octagon(h: number, rearZ: number, frontZ: number, c: number, inset = 0): PlanPoint[] {
  const x = h - inset, z0 = rearZ + inset, z1 = frontZ - inset;
  return [[x, z0 + c], [x, z1 - c], [x - c, z1], [-x + c, z1], [-x, z1 - c], [-x, z0 + c], [-x + c, z0], [x - c, z0]];
}
/** Points every `step` metres along an octagon's outline, for the bolts and ribs that follow it. */
function alongOctagon(plan: readonly PlanPoint[], step: number): PlanPoint[] {
  const out: PlanPoint[] = [];
  for (let i = 0; i < plan.length; i++) {
    const a = plan[i], b = plan[(i + 1) % plan.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * (k + 0.5)) / n, a[1] + ((b[1] - a[1]) * (k + 0.5)) / n]);
  }
  return out;
}

/** The ring guard on the hull roof and the recessed neck the box stands on (k2: no slab, as the photographs show). */
function addRingAndNeck(P: TankBuilderPort): void {
  const C = K.collar, N = K.neck, q = P.q;
  // the ring guard: a low octagon on the roof, its top edge bevelled, a bolt every 20 cm round its top
  const collar = octagon(C.halfW, C.rearZ, C.frontZ, C.corner);
  P.add('turret', standing([
    { y: C.footY, plan: collar }, { y: C.topY - 0.045, plan: collar },
    { y: C.topY, plan: octagon(C.halfW, C.rearZ, C.frontZ, C.corner, 0.05) },
  ]));
  if (q) for (const [x, z] of alongOctagon(octagon(C.halfW, C.rearZ, C.frontZ, C.corner, 0.03), 0.20)) {
    P.add('turretDark', cylY(0.016, 0.016, 0.014, 6), x, C.topY - 0.008, z);
  }
  // the seam where the guard meets the roof, a drain notch at each rear corner
  P.add('turretDark', standing([{ y: C.footY, plan: octagon(C.halfW + 0.006, C.rearZ - 0.006, C.frontZ + 0.006, C.corner) },
    { y: C.footY + 0.012, plan: octagon(C.halfW + 0.006, C.rearZ - 0.006, C.frontZ + 0.006, C.corner) }]), 0, 0, 0);
  for (const side of [-1, 1]) P.add('turretDark', box(0.10, 0.03, 0.012), side * (C.halfW - C.corner / 2), C.footY + 0.03, C.rearZ + C.corner / 2 - 0.002, 0, side * Math.PI / 4, 0);

  // the neck: an octagon set well in under the box, its shadow the gap the photographs show
  const neck = octagon(N.halfW, N.rearZ, N.frontZ, N.corner);
  P.add('turret', standing([{ y: C.topY - 0.01, plan: neck }, { y: N.topY, plan: neck }]));
  // the slip-ring band round its foot and a rib at each of its eight corners, bolted top and bottom
  P.add('turretDark', standing([{ y: C.topY, plan: octagon(N.halfW + 0.012, N.rearZ - 0.012, N.frontZ + 0.012, N.corner) },
    { y: C.topY + 0.035, plan: octagon(N.halfW + 0.012, N.rearZ - 0.012, N.frontZ + 0.012, N.corner) }]));
  const ribH = K.box.floorY - C.topY - 0.03;
  for (const [x, z] of neck) {
    const ry = Math.atan2(x, z);
    P.add('turretDetail', box(0.05, ribH, 0.035), x * 1.012, C.topY + 0.035 + ribH / 2, z + Math.sign(z) * 0.004, 0, ry, 0);
    if (q) for (const y of [C.topY + 0.07, K.box.floorY - 0.03]) P.add('turretDark', cylY(0.013, 0.013, 0.02, 6), x * 1.03, y, z * 1.01);
  }
  // a band of bolts round the neck's middle (the slip ring's housing joint)
  if (q) for (const [x, z] of alongOctagon(octagon(N.halfW + 0.006, N.rearZ - 0.006, N.frontZ + 0.006, N.corner), 0.18)) {
    P.add('turretDark', xform(cylZ(0.012, 0.014, 6), 0, 0, 0, 0, Math.atan2(x, z), 0), x, (C.topY + K.box.floorY) / 2 + 0.04, z);
  }
  // on the neck's flanks: an access panel each side, the power and data trunks running up its rear into the box
  for (const side of [-1, 1]) {
    P.add('turretDetail', moldedBox(0.02, 0.15, 0.44, 0.008, 1), side * (N.halfW + 0.010), (C.topY + K.box.floorY) / 2 + 0.03, -0.42);
    if (q) for (const dz of [-0.18, 0.18]) P.add('turretDark', cylX(0.011, 0.012, 6), side * (N.halfW + 0.021), (C.topY + K.box.floorY) / 2 + 0.03, -0.42 + dz);
  }
  // the power and data trunk up the neck's rear into the box: one flat bolted duct cover (no slot between two trunks)
  P.add('turretDetail', moldedBox(0.66, ribH - 0.02, 0.05, 0.01, 1), 0.03, C.topY + 0.035 + ribH / 2, N.rearZ - 0.024);
  if (q) for (const x of [-0.24, 0.30]) for (const y of [C.topY + 0.09, K.box.floorY - 0.05]) {
    P.add('turretDark', cylZ(0.012, 0.012, 6), x, y, N.rearZ - 0.052);
  }
  // the junction box on the neck's right flank, behind the access panel
  P.add('turretDetail', moldedBox(0.10, 0.18, 0.24, 0.01, 1), -(N.halfW + 0.05), (C.topY + K.box.floorY) / 2 + 0.02, -0.85);
}

/** A bolted armour cassette along one flank (left side = +1): a slab standing `t` proud of the flank at x = h, its top
 * and bottom edges bevelled back to the flank, from z0 to z1 and y0 to y1. */
function flankCassette(side: 1 | -1, h: number, t: number, z0: number, z1: number, y0: number, y1: number): THREE.BufferGeometry {
  const e = Math.min(0.06, (y1 - y0) * 0.25);
  const left: SectionPoint[] = [[h, y0], [h + t, y0 + e], [h + t, y1 - e], [h, y1]];
  const ring = side > 0 ? left : left.map(([x, y]) => [-x, y] as SectionPoint).reverse();
  return sectionSolid([{ z: z0, ring }, { z: z1, ring }]);
}

function addBox(P: TankBuilderPort): void {
  const X = K.box, q = P.q;
  // the armour box (k4): chamfered rear corners, flat flanks from sideZ0 to sideZ1, the cheeks cut back to the front
  // foot, the front face leaning back from its foot to the roof
  const roofAt = (z: number) => z <= X.frontTopZ ? X.roofY
    : lerp(X.roofY, X.floorY + 0.06, (z - X.frontTopZ) / (X.frontFootZ - X.frontTopZ));
  const cheekAt = (z: number) => lerp(X.halfW, X.cheekHalfW, (z - X.sideZ1) / (X.frontFootZ - X.sideZ1));
  const stations: [number, number, number][] = [
    [X.rearZ, X.rearHalfW, X.roofY - 0.08], [X.sideZ0, X.halfW, X.roofY], [X.sideZ1, X.halfW, X.roofY],
    [X.frontTopZ, cheekAt(X.frontTopZ), X.roofY], [X.frontFootZ, X.cheekHalfW, roofAt(X.frontFootZ)],
  ];
  P.add('turret', sectionSolid(stations.map(([z, h, roof]) => ({ z, ring: chamferRing(h, X.floorY, roof, 0.10, X.underBevel) })),
    { sideQuadDiagonal: 'convex' }));
  P.turretG.userData.turretSeatKeepR = 0.80;
  const y0 = X.floorY + X.underBevel + 0.02, y1 = X.roofY - 0.11, ym = (y0 + y1) / 2;
  for (const side of [-1, 1] as const) {
    // the flank's armour cassette: two plates one over the other, a seam between, bolted in rows, a grab handle on each
    P.add('turretDetail', flankCassette(side, X.halfW - 0.002, 0.07, X.sideZ0 + 0.04, X.sideZ1 + 0.02, y0, y1));
    P.add('turretDark', box(0.012, 0.014, X.sideZ1 - X.sideZ0 - 0.04), side * (X.halfW + 0.072), ym, (X.sideZ0 + X.sideZ1) / 2 + 0.03);
    for (const dz of [-0.24, 0.24]) {
      P.add('turretDark', box(0.012, y1 - y0 - 0.12, 0.010), side * (X.halfW + 0.072), ym, (X.sideZ0 + X.sideZ1) / 2 + 0.03 + dz);
    }
    if (q) for (const y of [y0 + 0.08, ym - 0.05, ym + 0.05, y1 - 0.08]) for (let z = X.sideZ0 + 0.10; z < X.sideZ1; z += 0.16) {
      P.add('turretDark', cylX(0.012, 0.014, 6), side * (X.halfW + 0.075), y, z);
    }
    P.add('turretDetail', box(0.03, 0.03, 0.22), side * (X.halfW + 0.10), ym + 0.10, -0.78);
    for (const dz of [-0.10, 0.10]) P.add('turretDetail', box(0.03, 0.03, 0.03), side * (X.halfW + 0.085), ym + 0.10, -0.78 + dz);
    // the chamfered rear corner: a stowage box for the crew's kit on it
    const rz = (X.rearZ + X.sideZ0) / 2, rx = (X.rearHalfW + X.halfW) / 2, ry = side * Math.atan2(X.halfW - X.rearHalfW, X.sideZ0 - X.rearZ);
    P.add('turretDetail', moldedBox(0.10, 0.32, 0.30, 0.015, 1), side * (rx + 0.04), ym + 0.02, rz, 0, -ry, 0);
    // the cheek: its seam line, the smoke bank on it firing forward and out
    const cz = (X.sideZ1 + X.frontTopZ) / 2, cx = cheekAt(cz);
    P.add('turretDark', box(0.012, y1 - y0, 0.012), side * (X.halfW + 0.004), ym, X.sideZ1 + 0.004);
    mount(P, 'turret', FITTINGS.smokeBank({ mats: P.mats, count: 3, r: 0.042, len: 0.24, pitch: -0.20,
      splay: side * 0.85, spacing: 0.10, seed: 6280 + side }), side * (cx + 0.06), ym + 0.04, cz);
    KIT.liftEye(P, 'turretDetail', side * (X.halfW - 0.16), X.roofY, X.sideZ0 + 0.10);
    KIT.liftEye(P, 'turretDetail', side * (X.halfW - 0.16), X.roofY, X.sideZ1 - 0.10);
  }
  // the roof: two access plates and a grab rail
  P.add('turretDetail', moldedBox(0.60, 0.03, 0.50, 0.01, 1), 0.36, X.roofY + 0.015, -0.95);
  P.add('turretDetail', moldedBox(0.44, 0.03, 0.40, 0.01, 1), -0.10, X.roofY + 0.015, -0.55);
  P.add('turretDetail', box(0.025, 0.025, 0.70), X.halfW - 0.12, X.roofY + 0.04, -0.95);
  // the stowage bin across the rear face
  P.add('turretDetail', moldedBox(1.80, 0.42, 0.22, 0.02, 1), 0, 0.56, X.rearZ - 0.11);
  P.add('turretDark', box(1.76, 0.010, 0.010), 0, 0.72, X.rearZ - 0.225);
}

function addCradle(P: TankBuilderPort): void {
  const C = K.cradle;
  // the gun's cradle block on the centreline, its front's elevation slot behind the mantlet
  P.add('turret', moldedBox(C.halfW * 2, C.roofY - K.box.floorY, C.frontZ - C.rearZ, 0.05, 2), 0,
    (C.roofY + K.box.floorY) / 2, (C.frontZ + C.rearZ) / 2);
  P.add('turretDark', box(0.34, 0.40, 0.012), K.gun.x, K.gun.y, C.frontZ + 0.002);
  // the searchlight on the block's right front
  P.add('turretDetail', box(0.18, 0.12, 0.08), -C.halfW + 0.10, C.roofY + 0.07, C.frontZ - 0.10);
  P.add('turretGlass', markVehicleNightLens(box(0.15, 0.09, 0.012), 'headlight'), -C.halfW + 0.10, C.roofY + 0.07, C.frontZ - 0.055);
}

/** The twin 9M120 Ataka launcher on the gun's left (fixed to the turret; the launches leave fleetLauncherMuzzles.ts's
 * exits): two containers stacked on a frame, its arm from the cradle block. */
function addAtaka(P: TankBuilderPort): void {
  const A = K.ataka, len = A.mouthZ - A.rearZ, zc = (A.mouthZ + A.rearZ) / 2;
  weaponAssembly(P, () => {
    const armIn = K.cradle.halfW, armOut = A.x - A.tubeR;
    P.add('turretDetail', moldedBox(armOut - armIn + 0.04, 0.40, 0.34, 0.02, 1), (armIn + armOut) / 2, (A.ys[0] + A.ys[1]) / 2, 0.20);
    P.add('turretDetail', box(0.05, A.ys[1] - A.ys[0] + 0.20, 0.10), A.x + A.tubeR + 0.02, (A.ys[0] + A.ys[1]) / 2, 0.20);
    for (const y of A.ys) {
      P.add('turretDetail', cylZ(A.tubeR, len, P.q ? 18 : 10), A.x, y, zc);
      for (const z of [A.rearZ + 0.28, A.mouthZ - 0.40]) P.add('turretDetail', cylZ(A.tubeR + 0.012, 0.05, P.q ? 18 : 10), A.x, y, z);
      // the container's rim at its mouth and the frangible cap set in it, the rear cap
      P.add('turretDetail', cylZ(A.tubeR + 0.014, 0.04, P.q ? 18 : 10), A.x, y, A.mouthZ - 0.02);
      P.add('turretDark', cylZ(A.tubeR - 0.008, 0.012, P.q ? 18 : 10), A.x, y, A.mouthZ + 0.004);
      P.add('turretDark', cylZ(A.tubeR - 0.012, 0.02, 12), A.x, y, A.rearZ - 0.005);
    }
  });
}

function addSights(P: TankBuilderPort): void {
  // the gunner's sight on the gun's right: an armoured housing, its two round windows forward under a brow
  const gx = -K.cradle.halfW - 0.18, gz = 0.28, gy = 0.56;
  P.add('turret', moldedBox(0.32, 0.40, 0.36, 0.03, 1), gx, gy, gz);
  // its bracket down onto the neck and the armoured cable gland on its inboard face
  P.add('turretDetail', box(0.20, gy - 0.20 - K.neck.topY + 0.02, 0.22), gx, (gy - 0.20 + K.neck.topY) / 2, gz - 0.02);
  P.add('turretDark', cylX(0.03, 0.06, 10), gx + 0.19, gy - 0.10, gz - 0.06);
  for (const dy of [-0.07, 0.08]) {
    P.add('turretDark', cylZ(0.060, 0.02, 16), gx, gy + dy, gz + 0.185);
    P.add('turretGlass', cylZ(0.045, 0.012, 16), gx, gy + dy, gz + 0.192);
  }
  P.add('turretDetail', box(0.34, 0.03, 0.08), gx, gy + 0.215, gz + 0.15);
  // the commander's panoramic sight on the box's roof, right front, on a short mast
  mount(P, 'turret', FITTINGS.roofSight({ mats: P.mats, colR: 0.08, colR2: 0.10, colH: 0.06,
    head: [0.34, 0.22, 0.32], window: [0.24, 0.09], seed: 6285 }), -0.55, K.box.roofY, -0.62);
  // laser-warning heads on the box's four upper corners
  for (const [x, z, ry] of [[1.10, -0.50, 0.6], [-1.10, -0.50, -0.6], [0.98, -1.30, 2.5], [-0.98, -1.30, -2.5]] as const) {
    P.add('turretDetail', box(0.11, 0.08, 0.08), x, K.box.roofY + 0.04, z, 0, ry, 0);
    P.add('turretDark', box(0.07, 0.04, 0.01), x + Math.sin(ry) * 0.042, K.box.roofY + 0.045, z + Math.cos(ry) * 0.042, 0, ry, 0);
  }
}

function addMastsAndSmoke(P: TankBuilderPort): void {
  // two radio whips on the rear corners and the weather mast at the right rear (the photographs' lantern)
  for (const [x, z, h, seed] of [[0.92, -1.22, 1.00, 6291], [-0.40, -1.26, 0.70, 6292]] as const) {
    P.add('turretDetail', cylY(0.035, 0.045, 0.06, 10), x, K.box.roofY + 0.03, z);
    mount(P, 'turret', FITTINGS.antennaWhip({ mats: P.mats, h, r: 0.010, rake: -0.04, seed }), x, K.box.roofY + 0.06, z);
  }
  P.add('turretDetail', antennaPart(cylY(0.022, 0.026, 0.34, 8)), -0.92, K.box.roofY + 0.17, -1.20);
  P.add('turretDetail', antennaPart(cylY(0.05, 0.05, 0.10, 10)), -0.92, K.box.roofY + 0.39, -1.20);
}

/** The 57 mm gun and its PKTM (gun frame: origin on the trunnion). */
function addGun(P: TankBuilderPort): void {
  const q = P.q;
  // the trunnion drum and the mantlet's bolted plate over the slot
  P.addGunExtra(cylX(0.12, 0.50, q ? 20 : 12), 0, 0, 0);
  P.addGunExtra(moldedBox(0.42, 0.36, 0.08, 0.02, 1), 0, 0, K.cradle.frontZ - K.gun.z + 0.05);
  // the long faceted jacket: an octagon tapering from the mantlet to its collar
  const oct = (r: number): SectionPoint[] => Array.from({ length: 8 }, (_, i) => {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    return [Math.cos(a) * r, Math.sin(a) * r] as SectionPoint;
  });
  P.addGunExtra(sectionSolid([{ z: 0.10, ring: oct(0.17) }, { z: K.jacketZ, ring: oct(0.115) }]), 0, 0, 0);
  P.addGunExtra(cylZ(0.13, 0.06, q ? 18 : 10), 0, 0, K.jacketZ - 0.55);
  P.addGunExtra(cylZ(0.085, 0.10, q ? 18 : 10), 0, 0, K.jacketZ + 0.03);
  // the barrel, its thermal band, the perforated muzzle brake with its bore
  P.add('gun', cylZ(K.barrelR, K.muzzleZ - 0.32 - K.jacketZ, q ? 16 : 10), 0, 0, (K.jacketZ + K.muzzleZ - 0.32) / 2);
  if (q) P.add('gun', xform(KIT.torus(K.barrelR + 0.004, 0.006, 6, 14), 0, 0, 0, Math.PI / 2, 0, 0), 0, 0, 2.60);
  openTube(P, 0.058, K.muzzleZ - 0.32, K.muzzleZ, 0.024, { shadowedBore: true });
  if (q) for (const z of [K.muzzleZ - 0.24, K.muzzleZ - 0.14]) {
    for (const side of [-1, 1]) P.add('gunDark', box(0.012, 0.03, 0.05), side * 0.058, 0, z);
  }
  // the PKTM on the gun's right, its barrel through its own port in the mantlet plate
  P.addGunExtraDark(box(0.10, 0.10, 0.34), -0.25, -0.05, 0.16);
  P.addGunExtraDark(cylZ(0.012, 0.24, 8), -0.25, -0.05, 0.44);
  P.add('gunDark', cylZ(0.020, 0.02, 10), -0.25, -0.05, 0.33);
  P.muzzleZ = K.muzzleZ;
}

/** Build the module on an already positioned turret group: sets the gun pivot, the muzzle and topY. */
export function buildKinzhal(P: TankBuilderPort): void {
  P.gunG.position.set(K.gun.x, K.gun.y, K.gun.z);
  addRingAndNeck(P);
  addBox(P);
  addCradle(P);
  addAtaka(P);
  addSights(P);
  addMastsAndSmoke(P);
  addGun(P);
  P.topY = K.sightTopY;
  P.turretG.userData.kinzhalReceipt = Object.freeze({ revision: 'kinzhal-285-r4', ...K });
}

export type { THREE };
