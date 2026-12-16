// Schützenpanzer Puma (Kevin, 2026-12-13: "redesign the spa puma german tank", shipping in 284).
//
// The production Puma at protection level C, replacing the 42manako-print build (modern3.ts buildPuma, retired).
// References (docs/references/tanks/spz_puma.md, "284 redesign"): de/en Wikipedia, the Bundeswehr's equipment page,
// army-technology, Diehl's MELLS release. The spec row (modern3Specs.ts: stats, armour envelope, dims 7.6 x 3.9 x 3.6,
// the turret ring at x 0.15 / z -1.374 and the gun pivot) is unchanged; only the drawn vehicle is new.
// Frame: bow +Z, up +Y, +X the vehicle's LEFT (vehicleSide.ts); the hull group is the world frame at rest.
//
// Hull: one long shallow upper glacis (15.6 deg) from the roof break at z 1.20 to a low nose, the powerpack's cooling
// grille on its right half and the driver's hatch on its left, a flat roof back to the stern and the bottom-hinged
// ramp with its door. Level C armour: per side one deep upper flank panel and a bolted skirt of four plates below a
// ledge, the front raked down along the glacis, the skirt's hem at mid-wheel (the lower wheels and the track show) and
// its flared outer face the 3.9 m width. Six evenly pitched road wheels, the sprocket at the front, the return run
// covered.
// Turret: the "double-asymmetrical" unmanned turret: a low wide faceted body standing LEFT of the ring with the
// MK30-2/ABM on its right edge (the barrel near the hull centreline) and the MG4 right of the gun; the gunner's
// armoured sight front left, the commander's PERI head on the roof, the twin Spike-LR (MELLS) box on the left flank
// (it elevates with the gun), four-tube smoke groups on the rear corners, MUSS sensors on the roof corners.
import { weaponAssembly } from './weaponStock.ts';
import * as THREE from 'three';
import { KIT, FITTINGS, orientedSlab } from './kit.ts';
import { sectionSolid, type SectionPoint } from './sectionSolid.ts';
import { openTube } from './europeSourcePrimitives.ts';
import { mount } from './fittingMount.ts';
import { moldedBox } from '../accessoryPrimitives.ts';
import { mirrorX } from '../runningGearPrimitives.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';

const { box, cylX, cylY, cylZ, xform } = KIT;

/** The hull's stations (metres, hull frame). */
export const SPZ_PUMA_HULL = Object.freeze({
  bowZ: 3.72, faceZ: 3.78, sternZ: -3.62, belly: 0.48, tubHalfW: 1.00,
  sideX: 1.66, sponsonY: 1.40, roofY: 2.10, roofEdgeX: 1.56,
  // the body's roof stops at 2.02 (the combat hull roof, docs/geometry-gate/sim-floors.json); the deck plate over it
  coreRoofY: 2.02,
  glacisTopZ: 1.20, glacisSlope: 0.278, noseY: 1.40,
  // level C armour: the flank panel x 1.66..1.88 from the 1.42 ledge to 2.04; the skirt x 1.70..1.915 (1.94 at its hem)
  panelOutX: 1.88, ledgeY: 1.42, panelTopY: 2.04,
  skirtInX: 1.70, skirtOutX: 1.915, skirtHemX: 1.94, hemY: 0.58,
});
const H = SPZ_PUMA_HULL;
/** The glacis plane's height at z (forward of the roof break). */
const glacisY = (z: number): number => H.roofY - H.glacisSlope * Math.max(0, z - H.glacisTopZ);
const GLACIS_RX = Math.atan(H.glacisSlope);
/** The sponson's underside: 1.40, raised over the sprocket (shoe stack tops 1.482 at z 2.658), down to the nose. */
function sponsonY(z: number): number {
  if (z <= 1.9) return H.sponsonY;
  if (z <= 2.35) return H.sponsonY + (z - 1.9) / 0.45 * 0.13;
  if (z <= 2.95) return 1.53;
  return 1.53 - (z - 2.95) / (H.bowZ - 2.95) * 0.25;
}

// Running gear: the print-measured stations the build has carried since 2026-09 (unchanged by this redesign).
const PUMA_GEAR = Object.freeze({
  style: 'rubber', wheelR: 0.34, wheelW: 0.22, xc: 1.25, dishR: 0.85,
  wheelZs: [1.791, 1.009, 0.247, -0.680, -1.430, -2.173],
  sprocket: { z: 2.658, y: 0.965, r: 0.34 }, idler: { z: -2.814, y: 0.84, r: 0.29 },
  rollers: [{ z: 1.40, y: 1.02, r: 0.07 }, { z: 0.0, y: 1.02, r: 0.07 }, { z: -1.55, y: 1.02, r: 0.07 }],
  trackW: 0.44, topY: 1.28, coveredTop: true, paintedEnds: true,
  contactZF: 2.10, contactZR: -2.45,
  padHex: 0x33342a, chainHex: 0x2b2c25, gearFloor: true,
});

// ------------------------------------------------------------------------------------------------- hull
function hullRing(z: number, belly: number): SectionPoint[] {
  const roof = Math.min(H.coreRoofY, glacisY(z));
  const spon = Math.min(Math.max(sponsonY(z), belly + 0.03), roof - 0.06);
  const edge = Math.max(spon + 0.02, roof - 0.07);
  const half: SectionPoint[] = [[H.tubHalfW, belly], [H.tubHalfW, spon], [H.sideX, spon], [H.sideX, edge],
    [H.roofEdgeX, roof]];
  const left = half.map(([x, y]) => [-x, y] as SectionPoint).reverse();
  return [[-H.tubHalfW, belly], ...half, ...left.slice(0, -1)];
}

function addHullCore(P: TankBuilderPort): void {
  const st = (z: number, belly: number) => ({ z, ring: hullRing(z, belly) });
  P.add('hull', sectionSolid([
    st(H.sternZ, 1.31),                // the stern wall round the ramp
    st(-3.46, 0.93),                   // undercut rising to the ramp
    st(-2.88, H.belly),
    st(H.glacisTopZ, H.belly),
    st(1.90, H.belly),
    st(2.35, H.belly),                 // the sponson clears the sprocket from here
    st(2.42, H.belly),                 // toe of the belly sweep
    st(2.92, 0.67),
    st(2.95, 0.69),
    st(3.30, 0.99),
    st(H.bowZ, 1.25),
  ], { sideQuadDiagonal: 'convex' }));
  // the deck plate over the body's roof, its front edge running down the glacis to the 2.02 roof line (a thin slab:
  // the combat hull roof stays the body's, as the old build's crown plates left it)
  const zFlush = H.glacisTopZ + (H.roofY - H.coreRoofY) / H.glacisSlope;
  P.add('hull', orientedSlab(
    [-H.roofEdgeX, H.coreRoofY - 0.01, H.sternZ], [H.roofEdgeX, H.coreRoofY - 0.01, H.sternZ],
    [H.roofEdgeX, H.coreRoofY - 0.01, zFlush], [-H.roofEdgeX, H.coreRoofY - 0.01, zFlush],
    [-H.roofEdgeX + 0.05, H.roofY, H.sternZ], [H.roofEdgeX - 0.05, H.roofY, H.sternZ],
    [H.roofEdgeX - 0.05, H.roofY, H.glacisTopZ], [-H.roofEdgeX + 0.05, H.roofY, H.glacisTopZ]));
  // the nose plate under the glacis lip between the tracks, with its two towing eyes
  P.add('hull', box(2.00, 0.18, 0.06), 0, 1.31, H.faceZ - 0.03);
  for (const side of [-1, 1]) {
    P.add('hullDetail', box(0.16, 0.14, 0.08), side * 0.80, 1.16, H.faceZ - 0.06);
    P.add('hullDark', xform(KIT.torus(0.055, 0.016, 10), 0, 0, 0, Math.PI / 2, 0, 0), side * 0.80, 1.14, H.faceZ);
  }
  P.hullG.userData.spzPumaHullReceipt = Object.freeze({ revision: 'spz-puma-284-r1', ...H });
}

/** A part laid on the glacis plane (its bottom face on the plate, `lift` above it). */
function onGlacis(P: TankBuilderPort, bucket: string, g: THREE.BufferGeometry, x: number, z: number, h: number,
  lift = 0, ry = 0): void {
  const n = { y: Math.cos(GLACIS_RX), z: Math.sin(GLACIS_RX) };
  const off = h / 2 + lift;
  P.addEquipment(bucket, g, x, glacisY(z) + n.y * off, z + n.z * off, GLACIS_RX, ry, 0);
}

function boltHead(): THREE.BufferGeometry { return cylX(0.024, 0.018, 6); }

/** One left-side (+X) armour plate lofted along z: stations [z, bottomY, topY], inner x, outer x at bottom/top. */
function flankPlate(stations: readonly (readonly [number, number, number])[], inX: number, outBottom: number,
  outTop: number): THREE.BufferGeometry {
  return sectionSolid(stations.map(([z, bottom, top]) => ({ z,
    ring: [[inX, bottom], [outBottom, bottom], [outTop, top], [inX, top]] as SectionPoint[] })));
}

function addLevelCArmour(P: TankBuilderPort): void {
  const q = P.q !== false;
  // the upper flank panel's top follows the roof edge, then the glacis down to its raked nose
  const panelTop = (z: number) => Math.min(H.panelTopY, glacisY(z) - 0.02);
  const PANELS: ReadonlyArray<readonly [number, number]> = [[-3.56, -1.72], [-1.70, 0.30], [0.32, 3.42]];
  // the skirt's four plates under the ledge: front edge raked over the sprocket, rear edge over the idler
  const SKIRTS: ReadonlyArray<readonly [number, number]> = [[-3.50, -1.82], [-1.80, -0.12], [-0.10, 1.58], [1.60, 3.42]];
  const skirtHem = (z: number) => (z > 2.72 ? H.hemY + (z - 2.72) / 0.70 * (H.ledgeY - 0.08 - H.hemY) : H.hemY);
  for (const side of [-1, 1]) {
    // structural 'hull' stock, as the old modules were: the combat hull box keeps its 3.9 m width
    const add = (g: THREE.BufferGeometry) => P.add('hull', side < 0 ? mirrorX(g) : g);
    for (const [z0, z1] of PANELS) {
      const zs = [z0, ...[1.42, 2.30, 3.00].filter((z) => z > z0 + 0.05 && z < z1 - 0.05), z1];
      add(flankPlate(zs.map((z) => [z, H.ledgeY, panelTop(z)] as const), H.sideX - 0.02, H.panelOutX, H.panelOutX - 0.02));
      // seam strip at the plate's rear edge and a bolt row along its top
      P.addEquipment('hullDark', box(0.012, panelTop(z0) - H.ledgeY - 0.04, 0.03), side * (H.panelOutX + 0.002),
        (panelTop(z0) + H.ledgeY) / 2, z0 + 0.015);
      if (q) {
        const n = Math.max(2, Math.round((z1 - z0) / 0.45));
        for (let i = 0; i <= n; i++) {
          const z = z0 + 0.08 + (z1 - z0 - 0.16) * i / n;
          P.addEquipment('hullDetail', boltHead(), side * (H.panelOutX - 0.005), panelTop(z) - 0.07, z);
        }
      }
    }
    // the ledge between panel and skirt, a stowage rail along its outer edge
    add(flankPlate([[-3.56, H.ledgeY - 0.04, H.ledgeY], [3.42, H.ledgeY - 0.04, H.ledgeY]], H.sideX - 0.02,
      H.skirtOutX + 0.01, H.skirtOutX + 0.01));
    P.addEquipment('hullDetail', box(0.03, 0.03, 6.60), side * (H.skirtOutX + 0.012), H.ledgeY - 0.06, -0.10);
    for (const [z0, z1] of SKIRTS) {
      const zs = [z0, ...[2.72].filter((z) => z > z0 + 0.05 && z < z1 - 0.05), z1];
      const top = H.ledgeY - 0.04;
      add(flankPlate(zs.map((z) => [z, z0 < -3 && z === z0 ? H.hemY + 0.20 : skirtHem(z), top] as const),
        H.skirtInX, H.skirtHemX, H.skirtOutX));
      P.addEquipment('hullDark', box(0.012, top - H.hemY - 0.06, 0.03), side * (H.skirtOutX + 0.016),
        (top + H.hemY) / 2 + 0.02, z0 + 0.015);
      if (q) for (const z of [z0 + 0.12, (z0 + z1) / 2, z1 - 0.12]) {
        for (const y of [top - 0.08, skirtHem(z) + 0.10]) {
          const face = H.skirtOutX + (H.skirtHemX - H.skirtOutX) * (top - y) / (top - H.hemY);
          P.addEquipment('hullDetail', boltHead(), side * (face + 0.003), y, z);
        }
      }
    }
  }
}

function addDeckKit(P: TankBuilderPort): void {
  const q = P.q !== false;
  // driver's hatch front LEFT (+X) at the roof break, three periscopes ahead of it on the glacis
  P.addHatch('hull', moldedBox(0.62, 0.04, 0.66, 0.03, 1), 0.66, H.roofY + 0.02, 0.84);
  P.addEquipment('hullDark', box(0.05, 0.02, 0.44), 0.33, H.roofY + 0.03, 0.84);
  for (const x of [0.46, 0.66, 0.86]) {
    onGlacis(P, 'hullDetail', box(0.15, 0.06, 0.09), x, 1.32, 0.06);
    onGlacis(P, 'hullGlass', box(0.12, 0.03, 0.012), x, 1.37, 0.03, 0.02);
  }
  // the powerpack's cooling grille on the glacis's RIGHT half (-X) and its access hatch ahead of it
  onGlacis(P, 'hullDark', box(1.06, 0.02, 0.98), -0.70, 1.92, 0.02);
  for (let i = 0; i < (q ? 12 : 5); i++) {
    onGlacis(P, 'hullDetail', box(1.00, 0.018, 0.026), -0.70, 1.49 + i * (q ? 0.078 : 0.19), 0.018, 0.02);
  }
  onGlacis(P, 'hullHatch', moldedBox(1.10, 0.03, 0.70), -0.70, 2.86, 0.03);
  // headlight pods low on the glacis corners in their guards, grab handles at the roof break
  for (const side of [-1, 1]) {
    mount(P, 'hull', FITTINGS.lightCluster({ mats: P.mats, pods: 2, spacing: 0.14, r: 0.045, rake: -0.30,
      nightKind: 'headlight', seed: 5300 + side }), side * 1.18, glacisY(3.40) + 0.07, 3.40);
    onGlacis(P, 'hullDetail', box(0.36, 0.10, 0.04), side * 1.18, 3.52, 0.10);
    KIT.liftEye(P, 'hullDetail', side * 1.40, glacisY(2.70), 2.70);
    KIT.liftEye(P, 'hullDetail', side * 1.40, H.roofY, -3.30);
  }
  // the troop compartment's big roof hatch behind the turret, its railing low enough for the bustle to pass over
  P.addHatch('hull', moldedBox(1.12, 0.035, 0.84, 0.06, 2), 0, H.roofY + 0.017, -3.02);
  for (const x of [-0.62, 0.62]) {
    P.addEquipment('hullDetail', cylZ(0.016, 0.92, 8), x, H.roofY + 0.055, -3.02);
    for (const z of [-3.40, -2.64]) P.addEquipment('hullDetail', cylY(0.014, 0.014, 0.05, 6), x, H.roofY + 0.025, z);
  }
  // rear cameras on their swing mounts and the twin whips on the rear deck corners
  for (const side of [-1, 1]) {
    P.addEquipment('hullDetail', box(0.12, 0.10, 0.12), side * 1.20, H.roofY + 0.05, -3.50);
    P.addEquipment('hullGlass', box(0.07, 0.05, 0.012), side * 1.20, H.roofY + 0.05, -3.565);
    mount(P, 'hull', FITTINGS.antennaWhip({ mats: P.mats, h: side < 0 ? 0.95 : 0.85, r: 0.011, rake: 0.04 * side,
      seed: 5310 + side }), side * 1.40, H.roofY, -2.90);
  }
}

function addStern(P: TankBuilderPort): void {
  const z = H.sternZ;
  // the bottom-hinged ramp, the door in its left half, the hinge line at its foot
  P.addHatch('hull', box(2.10, 0.78, 0.08), 0, 1.70, z - 0.04);
  P.addEquipment('hullDark', box(0.62, 0.66, 0.02), 0.45, 1.70, z - 0.085);
  P.addEquipment('hullGlass', box(0.16, 0.12, 0.012), 0.45, 1.86, z - 0.094);
  P.addEquipment('hullDetail', cylX(0.04, 2.00, 10), 0, 1.33, z - 0.05);
  P.addEquipment('hullDetail', box(0.08, 0.04, 0.04), 0.70, 1.62, z - 0.10);
  for (const side of [-1, 1]) {
    // armoured posts either side of the ramp with the tail-light clusters and stowage lockers
    P.add('hull', box(0.40, 0.80, 0.16), side * 1.40, 1.70, z - 0.04);
    mount(P, 'hull', FITTINGS.lightCluster({ mats: P.mats, pods: 2, spacing: 0.11, r: 0.038, lens: 'dark',
      nightKind: 'marker', seed: 5320 + side }), side * 1.40, 1.92, z - 0.10, [0, Math.PI, 0]);
    P.addEquipment('hullDark', box(0.30, 0.012, 0.012), side * 1.40, 1.55, z - 0.125);
    P.addEquipment('hullDark', xform(KIT.torus(0.06, 0.018, 12), 0, 0, 0, Math.PI / 2, 0, 0), side * 0.80, 1.12, z + 0.14);
  }
}

// ------------------------------------------------------------------------------------------------ turret
// Turret-local frame: the ring plane at the spec's turret pivot (x 0.15, y 2.03, z -1.374 in the hull), +Z forward.
// The body stands left (+X) of the ring, the gun at x -0.065 on its right. Plan: chamfered rear corners, full width
// x -0.56..0.96 over the ring, the left cheek running forward to a nose at z 0.92 and the right front cut back into the
// notch the cradle sits in. Section: an undercut lower band, the side's knee at 0.32, a tumblehome face up to the
// shoulder and a bevelled roof edge; the roof (0.78, a low turret) is flat back from z 0.20 and the front plate rakes
// down to the nose.
const T = Object.freeze({
  cx: 0.20, right: -0.56, left: 0.96, floor: 0.08, knee: 0.32, roof: 0.78,
  roofBreakZ: 0.20, noseZ: 0.92, noseRoof: 0.40, undercut: 0.07, tumble: 0.03, bevel: 0.11, bevelH: 0.14,
});
const lerp = (a: number, b: number, t: number): number => a + (b - a) * Math.min(1, Math.max(0, t));
/** The body's right (-X) edge at the knee: full back of z -0.10, cut back into the gun notch toward the nose. */
const turretRight = (z: number): number => (z <= 0.40 ? lerp(T.right, -0.20, (z + 0.10) / 0.50) : lerp(-0.20, 0.16, (z - 0.40) / 0.52));
/** The body's left (+X) edge at the knee: full back of z 0.30, the cheek narrowing to the nose. */
const turretLeft = (z: number): number => lerp(T.left, 0.66, (z - 0.30) / 0.62);
const turretRoof = (z: number): number => lerp(T.roof, T.noseRoof, (z - T.roofBreakZ) / (T.noseZ - T.roofBreakZ));

function turretRing(z: number, floor: number = T.floor, roofDrop = 0, inset = 0): SectionPoint[] {
  const xr = turretRight(z) + inset, xl = turretLeft(z) - inset;
  const roof = turretRoof(z) - roofDrop, shoulder = roof - T.bevelH;
  const knee = Math.min(T.knee, shoulder - 0.06);
  const fl = Math.min(Math.max(floor, lerp(T.floor, 0.16, (z - 0.50) / 0.42)), knee - 0.05);
  return [[xr + T.undercut, fl], [xl - T.undercut, fl], [xl, knee], [xl - T.tumble, shoulder], [xl - T.tumble - T.bevel, roof],
    [xr + T.tumble + T.bevel, roof], [xr + T.tumble, shoulder], [xr, knee]];
}

/** A level C add-on module stood off the flank (a shadow gap at its inner edge), following the tumblehome. */
function flankModule(P: TankBuilderPort, side: 1 | -1, z0: number, z1: number): void {
  const e = side > 0 ? turretLeft(z0) : turretRight(z0);
  const x = (d: number): number => e + side * d;
  const inB: SectionPoint = [x(0.025), 0.14], outB: SectionPoint = [x(0.085), 0.16];
  const outT: SectionPoint = [x(0.055), 0.56], inT: SectionPoint = [x(-0.005), 0.56];
  const ring = side > 0 ? [inB, outB, outT, inT] : [outB, inB, inT, outT];
  P.add('turret', sectionSolid([{ z: z0, ring }, { z: z1, ring }]));
  if (P.q !== false) for (let z = z0 + 0.10; z < z1 - 0.05; z += 0.22) {
    P.add('turretDetail', cylX(0.020, 0.016, 6), x(0.060), 0.50, z);
    P.add('turretDetail', cylX(0.020, 0.016, 6), x(0.081), 0.22, z);
  }
}

function addTurretBody(P: TankBuilderPort): void {
  P.turretG.userData.turretSeatKeepR = 0.74;
  // the ring collar, a straight drum standing 1.5 cm over the deck (2.10, turret y .07) up into the body. It is the turret's
  // foot: the ring receipt measures footR from it and puts the race's rim 2 cm inside (turretRingWell.ts
  // measureTurretRing), so no part of it may run down into the hull; the seat collar walls the slit (integ 284, turretDeck)
  P.add('turret', cylY(0.575, 0.575, 0.035, 22), 0, 0.1025, 0);
  P.add('turret', sectionSolid([
    { z: -1.26, ring: turretRing(-1.26, 0.30, 0.03, 0.06) },   // rear face, its corners chamfered
    { z: -1.12, ring: turretRing(-1.12, 0.26) },                 // the bustle's undercut floor
    { z: -0.96, ring: turretRing(-0.96, 0.24) },
    { z: -0.90, ring: turretRing(-0.90) },                       // the body over the ring
    ...[-0.10, 0.20, 0.30, 0.40, 0.56, 0.74, 0.92].map((z) => ({ z, ring: turretRing(z) })),
  ], { sideQuadDiagonal: 'convex' }));
  P.turretG.userData.spzPumaTurretReceipt = Object.freeze({ revision: 'spz-puma-284-r2', ...T });
  // level C add-on modules: the right flank and the left flank behind the launcher
  flankModule(P, -1, -0.86, -0.16);
  flankModule(P, 1, -0.86, -0.36);
  // the bustle stowage box on the rear face and its lid line
  P.add('turretDetail', box(1.04, 0.28, 0.14), T.cx, 0.52, -1.33);
  P.add('turretDark', box(1.00, 0.012, 0.15), T.cx, 0.63, -1.33);
  // roof: the access panel seams, a grab rail along the right edge
  P.add('turretDark', box(0.60, 0.012, 0.50), 0.36, T.roof + 0.004, -0.62);
  P.add('turretDetail', box(0.025, 0.025, 0.60), -0.32, T.roof + 0.02, -0.56);
}

function addSensors(P: TankBuilderPort): void {
  // the gunner's armoured sight (WAO) front left on the roof, its window facing forward
  P.addEquipment('turret', sectionSolid([
    { z: -0.24, ring: [[0.44, T.roof - 0.02], [0.82, T.roof - 0.02], [0.82, T.roof + 0.28], [0.44, T.roof + 0.28]] },
    { z: 0.10, ring: [[0.44, T.roof - 0.02], [0.82, T.roof - 0.02], [0.82, T.roof + 0.28], [0.44, T.roof + 0.28]] },
    { z: 0.20, ring: [[0.45, T.roof - 0.02], [0.81, T.roof - 0.02], [0.81, T.roof + 0.20], [0.45, T.roof + 0.20]] },
  ]));
  P.addEquipment('turretDark', box(0.28, 0.13, 0.02), 0.63, T.roof + 0.10, 0.205);
  P.addEquipment('turretGlass', box(0.22, 0.08, 0.012), 0.63, T.roof + 0.10, 0.218);
  // the commander's PERI: a short armoured drum and the head (top 3.60 m, the spec's height datum)
  P.addEquipment('turret', cylY(0.17, 0.19, 0.40, 18), 0.10, T.roof + 0.19, -0.38);
  P.addEquipment('turret', box(0.34, 0.40, 0.36), 0.10, 1.37, -0.38);
  P.addEquipment('turretDark', box(0.26, 0.14, 0.02), 0.10, 1.40, -0.195);
  P.addEquipment('turretGlass', box(0.21, 0.09, 0.012), 0.10, 1.40, -0.183);
  P.addEquipment('turretDetail', box(0.36, 0.03, 0.12), 0.10, 1.545, -0.25);              // window hood
  // MUSS: laser/IR warning heads on the roof (two forward, two on the rear corners) and the jammer on the rear roof
  for (const [mx, mz] of [[-0.30, -0.08], [0.30, 0.14], [-0.34, -1.02], [0.74, -1.02]] as const) {
    P.add('turretDetail', cylY(0.05, 0.055, 0.09, 10), mx, T.roof + 0.035, mz);
    P.add('turretDark', cylY(0.044, 0.044, 0.02, 10), mx, T.roof + 0.09, mz);
  }
  P.addEquipment('turretDetail', cylY(0.08, 0.09, 0.20, 12), 0.50, T.roof + 0.09, -0.98);
  P.addEquipment('turretDark', cylY(0.085, 0.085, 0.05, 12), 0.50, T.roof + 0.15, -0.98);
  // four-tube smoke groups on the rear corners, firing out and forward
  for (const side of [-1, 1]) {
    const x = side < 0 ? turretRight(-1.02) - 0.04 : turretLeft(-1.02) + 0.04;
    P.add('turretDetail', box(0.08, 0.20, 0.30), x, 0.52, -1.02);
    mount(P, 'turret', FITTINGS.smokeBank({ mats: P.mats, count: 4, r: 0.036, len: 0.22, pitch: -0.40,
      splay: side * 1.15, spacing: 0.085, seed: 5330 + side }), x + side * 0.06, 0.62, -1.02);
  }
  // radio whips on the bustle roof
  for (const [x, h, seed] of [[-0.18, 0.45, 5341], [0.62, 0.40, 5342]] as const) {
    P.add('turretDetail', cylY(0.032, 0.042, 0.06, 10), x, T.roof + 0.02, -1.10);
    mount(P, 'turret', FITTINGS.antennaWhip({ mats: P.mats, h, r: 0.010, rake: -0.04, seed }), x, T.roof + 0.025, -1.10);
  }
}

function addMells(P: TankBuilderPort): void {
  // the twin Spike-LR box on the left flank, pitching with the gun (gun frame, pivot at turret x -0.065, y 0.52,
  // z 0.55); its mouths are fleetLauncherMuzzles.ts spz_puma (1.19 / 1.41, -0.02, 0.465)
  weaponAssembly(P, () => {
    P.addGunExtra(box(0.46, 0.37, 1.30), 1.30, -0.085, -0.19);                 // armoured twin-tube box
    P.addGunExtra(box(0.40, 0.05, 1.20), 1.30, 0.125, -0.19);                  // lid rib
    P.addGunExtraDark(cylZ(0.105, 0.05, 14), 1.19, -0.02, 0.44);               // left tube mouth
    P.addGunExtraDark(cylZ(0.105, 0.05, 14), 1.41, -0.02, 0.44);               // right tube mouth
    P.addGunExtra(box(0.30, 0.22, 0.30), 1.02, -0.10, -0.30);                  // elevation arm into the flank
    P.addGunExtraDark(box(0.42, 0.30, 0.05), 1.30, -0.09, -0.86);              // rear door
  });
}

// The gun mount (turret frame): the MK30-2 sits in an armoured housing growing out of the body's right front, its
// trunnion drum on the elevation axis (turret x -0.065, y 0.52, z 0.55) showing through the housing's front face, the
// mantlet and the coax coming out of it and the trunnion boss bolted to its outer face. Its floor is the turret's
// (no roof over air: tools/roof-pocket-census.mjs).
const GUN_PIVOT = Object.freeze({ x: -0.065, y: 0.52, z: 0.55 });
function gunHousingRing(top: number, xr = -0.44, floor: number = T.floor): SectionPoint[] {
  const xl = 0.00;                                                        // inside the body
  return [[xr + 0.04, floor], [xl, floor], [xl, top], [xr + 0.10, top], [xr, top - 0.10], [xr, floor + 0.08]];
}
function addGunMount(P: TankBuilderPort): void {
  const { y, z } = GUN_PIVOT;
  P.add('turret', sectionSolid([
    { z: 0.00, ring: gunHousingRing(0.74) },
    { z: 0.60, ring: gunHousingRing(0.69) },
    { z: 0.68, ring: gunHousingRing(0.66, -0.42, 0.10) },                 // the front face's bevelled edge
  ], { sideQuadDiagonal: 'convex' }));
  P.add('turretDark', box(0.30, 0.36, 0.01), GUN_PIVOT.x - 0.02, y, 0.684);         // the elevation slot behind the mantlet
  P.add('turretDetail', cylX(0.10, 0.05, 16), -0.455, y, z);                          // trunnion boss
  P.add('turretDark', cylX(0.05, 0.054, 12), -0.455, y, z);
  if (P.q !== false) for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    P.add('turretDetail', cylX(0.016, 0.014, 6), -0.44, y + Math.sin(a) * 0.14, z + Math.cos(a) * 0.14);
  }
}

function addGun(P: TankBuilderPort): void {
  // gun frame (origin on the trunnion axis): the drum turning in the mount, the mantlet block joining it to the cast
  // collar, the recoil sleeve, the MK30-2 tube, the ABM programming coil and brake
  P.addGunExtra(cylX(0.15, 0.40, 22), -0.02, 0, 0);                            // trunnion drum, its left half in the body
  P.addGunExtra(box(0.26, 0.24, 0.16), -0.02, 0, 0.17);                        // mantlet block, drum to collar
  P.addGunExtra(cylZ(0.085, 0.26, 16), 0, 0, 0.38);                            // cast collar
  P.addGunExtra(cylZ(0.052, 0.62, 14, 0.06), 0, 0, 0.82);                      // recoil sleeve
  P.add('gun', cylZ(0.031, 1.74, 20), 0, 0, 2.00);                             // tube 1.13..2.87
  openTube(P, 0.050, 2.86, 3.29, 0.017, { shadowedBore: true });              // the ABM coil and brake, the muzzle
  if (P.q !== false) for (const z of [3.06, 3.18]) P.add('gunDark', xform(KIT.torus(0.051, 0.006, 6, 16), 0, 0, 0, Math.PI / 2, 0, 0), 0, 0, z);
  // the coaxial MG4 on the gun's right: its armoured housing on the drum's right end, firing through its own port
  P.addGunExtra(box(0.11, 0.13, 0.40), -0.20, -0.06, 0.18);
  const mg = FITTINGS.pintleMG({ mats: P.mats, cls: 'mag', scale: 0.55, tone: 'dark', elev: 0.0, ammo: false, seed: 21 });
  mg.position.set(-0.20, -0.28, -0.04);
  P.gunG.add(mg);
  P.add('gunDark', cylZ(0.024, 0.03, 10), -0.20, -0.06, 0.395);
}

/** The SPz Puma (Kevin's order 2026-12-13). */
export function buildSpzPuma(P: TankBuilderPort): void {
  addHullCore(P);
  addLevelCArmour(P);
  addDeckKit(P);
  addStern(P);
  P.gear = KIT.buildRunningGear(P, {
    ...PUMA_GEAR, wheelZs: [...PUMA_GEAR.wheelZs], rollers: PUMA_GEAR.rollers.map((r) => ({ ...r })),
    sprocket: { ...PUMA_GEAR.sprocket }, idler: { ...PUMA_GEAR.idler },
  });
  P.decal('hull', 'number', P.spec.visual.number || '', 0.30, [H.skirtOutX + 0.03, 1.02, -0.95], Math.PI / 2);
  P.decal('hull', 'number', P.spec.visual.number || '', 0.30, [-(H.skirtOutX + 0.03), 1.02, -0.95], -Math.PI / 2);
  addTurretBody(P);
  addSensors(P);
  addMells(P);
  addGunMount(P);
  addGun(P);
  P.topY = 1.52;
  P.additionalShadowSources = { hull: ['hullHatch'] };
}
