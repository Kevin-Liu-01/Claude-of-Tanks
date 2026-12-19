// Upiór hull (284, Kevin 12-13: "redesign the upior hull"). An invented Polish next-generation IFV. Its layout follows
// the HSW Borsuk: engine and transmission at the front right (internalLayoutRegistry fictionalIfv), driver at the front
// left, front drive sprocket, rear idler, six road wheels and a rear ramp. Its faceted plates follow the OBRUM PL-01, its
// child in the Polish tree: a long shallow upper glacis meeting a short lower glacis at a crisp nose, tumblehome upper
// sides, and cut plan corners at both ends. The ring station (z -0.74) is unchanged; the turret on it is redesigned
// in the same plate language (upiorUpgrade.ts, Kevin 12-14). The running gear was made 0.30 m taller (Kevin 12-14), then
// its track run lower (Kevin 12-17, UPIOR_TRACK_RUN_M). The side cassettes and cages are the escort field kit,
// fitted to these sides in escortFieldKitLayout.ts.
import type * as THREE from 'three';
import { KIT, FITTINGS } from './kit.ts';
import { sectionSolid, type SectionPoint } from './sectionSolid.ts';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';
import { UPIOR_RIDE_DY, upiorRide } from '../escortFieldKitLayout.ts';

/** Hull stations (m, +z forward), drawn on the 12-14 1.20 m track run. The nose and stern are thin end slivers, so the
 *  glacis and stern plates are planar lofts. Kevin 12-14 ("raise the upiors tracks, make the assembly taller") drew
 *  everything over the road wheels 0.30 m higher; Kevin 12-17 ("upior tracks need to be 1/4 less", height, then "make it
 *  5% taller", "5% more") takes the run to 0.992 m, so the hull, sprocket, idler, return rollers, top run and turret ring ride
 *  UPIOR_RIDE_DY (-0.208 m) off these numbers (escortFieldKitLayout.ts). The road wheels stay on the ground. */
export const UPIOR_HULL = Object.freeze({
  noseZ: 3.15, sternZ: -3.15, roofY: 1.90, sponsonY: 1.32, sponsonHalfW: 1.30, roofHalfW: 1.06, tumbleY: 1.55,
  glacisBreakZ: 1.85, noseY: 1.35, bellyY: 0.72, tubHalfW: 0.72, lowerGlacisZ: 2.50,
});
const H = UPIOR_HULL;
/** Upper glacis height at z (the plane from the glacis break to the nose). */
export function upiorGlacisY(z: number): number {
  if (z <= H.glacisBreakZ) return H.roofY;
  return H.roofY + (z - H.glacisBreakZ) * (H.noseY - H.roofY) / (H.noseZ - H.glacisBreakZ);
}
const GLACIS_PITCH = Math.atan((H.roofY - H.noseY) / (H.noseZ - H.glacisBreakZ));
/** Tumblehome facet roll (right side; mirror for the left). */
const TUMBLE_ROLL = Math.atan2(H.sponsonHalfW - H.roofHalfW, H.roofY - H.tumbleY);

function upperRing(hs: number, hr: number, ys: number, yt: number, yb = H.sponsonY): SectionPoint[] {
  return [[-hs, yb], [hs, yb], [hs, ys], [hr, yt], [-hr, yt], [-hs, ys]];
}
function tubRing(yb: number, yt: number, hw = H.tubHalfW): SectionPoint[] {
  return [[-hw, yb], [hw, yb], [hw, yt], [-hw, yt]];
}

/** P with every hull part it places moved UPIOR_RIDE_DY up: the hull is drawn on the 1.20 m run and rides the run's top. */
function riding(P: TankBuilderPort): TankBuilderPort {
  const lift = <T extends unknown[]>(t: T): T => {
    const r: unknown[] = [...t];
    r[0] ??= 0; r[1] = ((r[1] as number | undefined) ?? 0) + UPIOR_RIDE_DY; r[2] ??= 0;
    return r as T;
  };
  const port: TankBuilderPort = Object.create(P);
  port.add = (bucket, geometry, ...t) => P.add(bucket, geometry, ...lift(t));
  port.addModuleVisual = (module, bucket, geometry, ...t) => P.addModuleVisual(module, bucket, geometry, ...lift(t));
  port.decal = (parent, kind, text, size, [x, y, z], ...rot) => P.decal(parent, kind, text, size, [x, y + UPIOR_RIDE_DY, z], ...rot);
  return port;
}
/** A fitting the hull carries, moved with it. */
function ride<T extends THREE.Object3D>(o: T): T {
  o.position.y += UPIOR_RIDE_DY;
  return o;
}

export function buildUpiorHull(G: TankBuilderPort): void {
  const { box, cylX, cylY, cylZ, torus, xform, periscope, buildRunningGear } = KIT;
  const P = riding(G);
  // ---- upper hull: sponsons over the tracks, tumblehome sides, flat roof -------------------------------------------
  const glacisMid = 2.40, gy = upiorGlacisY(glacisMid);
  P.add('hull', sectionSolid([
    { z: H.sternZ, ring: upperRing(1.14, 1.00, 1.33, 1.36) },                        // stern foot (inclined stern plate)
    { z: -3.03, ring: upperRing(1.24, 1.02, H.tumbleY, H.roofY) },
    { z: -2.75, ring: upperRing(H.sponsonHalfW, H.roofHalfW, H.tumbleY, H.roofY) },
    { z: H.glacisBreakZ, ring: upperRing(H.sponsonHalfW, H.roofHalfW, H.tumbleY, H.roofY) },
    { z: glacisMid, ring: upperRing(H.sponsonHalfW, H.roofHalfW, H.tumbleY, gy) },     // plan chamfer starts here
    { z: H.noseZ, ring: upperRing(0.98, 0.90, 1.325, H.noseY) },                     // nose sliver
  ], { sideQuadDiagonal: 'convex' }));
  // ---- lower tub between the tracks: belly, lower glacis, stern ----------------------------------------------------
  P.add('hull', sectionSolid([
    { z: -3.12, ring: tubRing(0.90, 1.32) },
    { z: -2.80, ring: tubRing(H.bellyY, 1.32) },
    { z: H.lowerGlacisZ, ring: tubRing(H.bellyY, 1.32) },
    { z: 3.13, ring: tubRing(1.28, 1.33) },                                         // lower glacis meets the nose
  ], { sideQuadDiagonal: 'convex' }));
  // ---- nose: tow eyes and shackles on the lower glacis crest --------------------------------------------------------
  const lowerPitch = Math.atan((1.28 - H.bellyY) / (3.13 - H.lowerGlacisZ));
  for (const s of [-1, 1]) {
    P.add('hullDark', box(0.13, 0.16, 0.06), s * 0.50, 1.18, 3.02, -lowerPitch, 0, 0);
    P.add('hullDetail', xform(torus(0.055, 0.018, 10), 0, 0, 0, Math.PI / 2, 0, 0), s * 0.50, 1.14, 3.075);
  }
  // lower glacis stiffening ribs and a centre towing pintle
  for (const x of [-0.30, 0.30]) {
    P.add('hullDetail', box(0.06, 0.04, 0.80), x, 1.00 - Math.cos(lowerPitch) * 0.02, 2.815 + Math.sin(lowerPitch) * 0.02,
      -lowerPitch, 0, 0);
  }
  P.add('hullDark', box(0.16, 0.10, 0.10), 0, 1.04, 2.83, -lowerPitch, 0, 0);
  // ---- glacis furniture: appliqué panels, headlight pods, spare links ----------------------------------------------
  for (const s of [-1, 1]) {
    const z = 2.28;
    P.add('hullDetail', box(0.72, 0.03, 0.78), s * 0.46, upiorGlacisY(z) + 0.012, z, GLACIS_PITCH, 0, 0);
    for (const dz of [-0.30, 0, 0.30]) for (const dx of [-0.28, 0.28]) {
      const bz = z + dz;
      P.add('hullDark', cylY(0.022, 0.022, 0.02, 8), s * 0.46 + dx, upiorGlacisY(bz) + 0.032, bz, GLACIS_PITCH, 0, 0);
    }
    // headlight pods at the glacis corners, lenses facing forward
    const hz = 2.62, hy = upiorGlacisY(hz);
    P.add('hullDetail', box(0.22, 0.10, 0.12), s * 0.86, hy + 0.02, hz);
    P.add('hullGlass', markVehicleNightLens(box(0.15, 0.05, 0.015), 'headlight'), s * 0.86, hy + 0.035, hz + 0.062);
    P.add('hullDark', box(0.24, 0.015, 0.14), s * 0.86, hy + 0.078, hz + 0.01);                 // pod brow
  }
  {
    const links = FITTINGS.spareTrackLinks({ mats: P.mats, links: 3, width: 0.30, pitch: 0.13, seed: 11 });
    links.position.set(0.0, upiorGlacisY(2.86) + 0.02, 2.86);
    links.rotation.x = GLACIS_PITCH;
    P.hullG.add(ride(links));
  }
  // front mudguards over the drive sprockets, rubber flaps at their front edge. The guards stand clear of the track
  // shoes where they ride over the sprocket (shoe envelope top 1.313 m drawn, track-clip-audit) and the flaps hang ahead
  // of the track's front wrap (3.13 m)
  for (const s of [-1, 1]) {
    P.add('hull', box(0.34, 0.03, 0.66), s * 1.12, 1.35, 2.84);
    P.add('hullRubber', box(0.34, 0.18, 0.025), s * 1.12, 1.245, 3.16);
  }
  // ---- driver at the front left (+x, over the fitted driver seat): hatch, three forward periscopes, splash guard -----
  P.add('hull', cylY(0.25, 0.25, 0.035, 18), 0.40, H.roofY + 0.012, 1.42);
  P.add('hullDark', torus(0.25, 0.012, 18), 0.40, H.roofY + 0.03, 1.42);
  P.add('hullDetail', box(0.10, 0.05, 0.07), 0.40, H.roofY + 0.045, 1.14);                    // hatch hinge
  for (let k = 0; k < 3; k++) periscope(P, 'hullDetail', 0.18 + k * 0.22, H.roofY + 0.035, 1.74, (k - 1) * -0.18);
  P.add('hullDetail', box(0.80, 0.05, 0.035), 0.40, H.roofY + 0.025, 1.83);                   // splash guard
  // ---- engine deck at the front right (-x): grille field, access hatch seam, side exhaust -----------------------
  P.add('hullDark', box(0.74, 0.012, 1.02), -0.50, H.roofY + 0.006, 1.22);
  for (let k = 0; k < 10; k++) P.add('hullDetail', box(0.70, 0.018, 0.045), -0.50, H.roofY + 0.014, 0.78 + k * 0.098);
  P.add('hullDark', box(0.60, 0.010, 0.012), -0.50, H.roofY + 0.005, 0.62);                   // hatch seam
  P.add('hullDetail', box(0.10, 0.03, 0.05), -0.50, H.roofY + 0.015, 0.66);
  {
    // exhaust louvre on the right tumblehome facet, ahead of the turret
    const cx = -((H.sponsonHalfW + H.roofHalfW) / 2 + 0.012), cy = (H.tumbleY + H.roofY) / 2 + 0.008;
    P.add('hullDark', box(0.025, 0.30, 0.56), cx, cy, 1.05, 0, 0, -TUMBLE_ROLL);
    for (let k = 0; k < 5; k++) P.add('hullDetail', box(0.03, 0.035, 0.54), cx - 0.006, cy - 0.11 + k * 0.055, 1.05,
      0, 0, -TUMBLE_ROLL);
  }
  // ---- troop compartment roof: twin hatches, vision blocks on the tumblehome --------------------------------------
  for (const s of [-1, 1]) {
    P.add('hullDark', box(0.62, 0.010, 0.74), s * 0.47, H.roofY + 0.004, -2.50);
    P.add('hull', box(0.58, 0.03, 0.70), s * 0.47, H.roofY + 0.018, -2.50);
    P.add('hullDetail', box(0.05, 0.04, 0.12), s * 0.20, H.roofY + 0.035, -2.30);
    P.add('hullDetail', box(0.05, 0.04, 0.12), s * 0.20, H.roofY + 0.035, -2.70);
    P.add('hullDetail', box(0.14, 0.035, 0.04), s * 0.60, H.roofY + 0.04, -2.50);             // grab handle
    for (const z of [-2.05, -2.55]) {
      const cx = s * ((H.sponsonHalfW + H.roofHalfW) / 2 + 0.02), cy = (H.tumbleY + H.roofY) / 2 + 0.05;
      P.addModuleVisual('optics', 'hullDetail', box(0.06, 0.08, 0.16), cx, cy, z, 0, 0, s * TUMBLE_ROLL);
      P.addModuleVisual('optics', 'hullGlass', box(0.012, 0.05, 0.12), cx + s * 0.032, cy, z, 0, 0, s * TUMBLE_ROLL);
    }
    P.add('hullDetail', cylY(0.05, 0.06, 0.05, 10), s * 0.88, H.roofY + 0.02, -2.92);         // antenna bases
  }
  // lifting eyes at the roof corners
  for (const s of [-1, 1]) for (const z of [-2.92, 1.70]) {
    P.add('hullDetail', torus(0.045, 0.014, 10), s * 0.94, H.roofY + 0.045, z, 0, Math.PI / 2, 0);
    P.add('hullDark', box(0.10, 0.02, 0.06), s * 0.94, H.roofY + 0.01, z);
  }
  // pioneer tools on the left (+x) tumblehome (shovel and crowbar in brackets), tow cable on the right (-x) behind the exhaust
  {
    const fx = (H.sponsonHalfW + H.roofHalfW) / 2, fy = (H.tumbleY + H.roofY) / 2;
    const nx = Math.cos(TUMBLE_ROLL), ny = Math.sin(TUMBLE_ROLL);
    const on = (s: number, out: number): [number, number] => [s * (fx + nx * out), fy + ny * out];
    const [sx, sy] = on(1, 0.035);
    P.add('hullDetail', cylZ(0.018, 1.10, 8), sx, sy + 0.05, -0.55);                          // shovel haft
    P.add('hullDark', box(0.02, 0.20, 0.26), sx, sy + 0.05, -1.22, 0, 0, TUMBLE_ROLL);         // shovel blade
    P.add('hullDetail', cylZ(0.016, 1.30, 8), sx, sy - 0.06, -0.45);                          // crowbar
    for (const z of [-1.00, 0.05]) P.add('hullDark', box(0.04, 0.20, 0.05), ...on(1, 0.02), z, 0, 0, TUMBLE_ROLL);
    const [cx, cy] = on(-1, 0.04);
    const cable = FITTINGS.towCable({ mats: P.mats, eyes: true, seed: 6,
      pts: [[cx, cy + 0.04, -2.55], [cx - 0.01, cy - 0.02, -1.75], [cx, cy + 0.04, -0.95]] });
    P.hullG.add(ride(cable));
  }
  // roof edge grab rails along the tumblehome crest
  for (const s of [-1, 1]) P.add('hullDetail', cylZ(0.014, 1.20, 8), s * (H.roofHalfW - 0.04), H.roofY + 0.05, 0.95);
  // ---- stern: power ramp with its door, tail lights, tow hooks ---------------------------------------------------
  {
    const ramp = Math.atan(0.085 / 0.88);
    P.add('hullDark', box(1.44, 0.96, 0.05), 0, 1.36, -3.115, ramp, 0, 0);                     // ramp aperture gap
    P.add('hull', box(1.36, 0.90, 0.08), 0, 1.36, -3.15, ramp, 0, 0);                          // ramp leaf, proud
    for (const y of [1.10, 1.64]) P.add('hullDetail', box(1.30, 0.05, 0.035), 0, y, -3.19 + (y - 1.36) * 0.097 - 0.017, ramp, 0, 0);
    P.add('hullDark', box(1.40, 0.014, 0.06), 0, 0.91, -3.155, ramp, 0, 0);                    // bottom hinge line
    for (const x of [-0.50, 0, 0.50]) P.add('hullDetail', cylX(0.04, 0.18, 10), x, 0.92, -3.17);
    P.add('hullDark', box(0.48, 0.70, 0.012), -0.28, 1.38, -3.198, ramp, 0, 0);               // door in the ramp
    P.add('hullDetail', box(0.50, 0.72, 0.008), -0.28, 1.38, -3.194, ramp, 0, 0);
    P.add('hullDetail', box(0.04, 0.10, 0.04), -0.08, 1.38, -3.215, ramp, 0, 0);               // door handle
    P.addModuleVisual('optics', 'hullGlass', box(0.12, 0.05, 0.01), -0.28, 1.60, -3.203, ramp, 0, 0);
    for (const s of [-1, 1]) {
      P.add('hullDetail', box(0.05, 0.60, 0.05), s * 0.64, 1.38, -3.205, ramp, 0, 0);       // ramp frame posts
      P.add('hullDark', box(0.20, 0.08, 0.06), s * 0.93, 1.40, -3.16, 0.2, 0, 0);            // tail light clusters
      P.add('hullGlass', markVehicleNightLens(box(0.07, 0.04, 0.012), 'marker', { tint: 'red' }), s * 0.97, 1.41, -3.193, 0.2, 0, 0);
      P.add('hullDetail', box(0.32, 0.26, 0.14), s * 0.93, 1.66, -3.14, 0.22, 0, 0);         // stowage bins beside the ramp
      P.add('hullDark', box(0.28, 0.012, 0.012), s * 0.93, 1.73, -3.225, 0.22, 0, 0);
      P.add('hullDark', box(0.12, 0.10, 0.08), s * 0.55, 0.88, -3.15);                       // tow hooks
      P.add('hullDetail', xform(torus(0.05, 0.016, 10), 0, 0, 0, Math.PI / 2, 0, 0), s * 0.55, 0.83, -3.20);
    }
  }
  P.decal('hull', 'number', 'W-01', 0.22, [-1.537, 1.30, 0.60], -Math.PI / 2);
  P.decal('hull', 'emblem', null, 0.26, [1.537, 1.30, 0.30], Math.PI / 2);
  // ---- running gear: six road wheels on the ground, FRONT drive sprocket (front engine), raised rear idler. The
  // sprocket, idler, return rollers and top run are drawn on the 1.20 m run and ride it down (UPIOR_RIDE_DY, Kevin 12-17);
  // the ground run and road wheels do not move --------------------------------------------------------------------
  buildRunningGear(G, {
    style: 'rubber', wheelR: 0.31, wheelW: 0.22, wheelY: 0.36, xc: 1.06, dishR: 0.82,
    wheelZs: [2.02, 1.17, 0.32, -0.53, -1.38, -2.23],
    sprocket: { z: 2.80, y: upiorRide(0.96), r: 0.27 }, idler: { z: -2.86, y: upiorRide(0.88), r: 0.26 },
    rollers: [[1.60, 1.175], [0.20, 1.175], [-1.20, 1.175]].map(([z, y]) => ({ z, y: upiorRide(y), r: 0.07 })),
    trackW: 0.44, topY: upiorRide(1.25), botY: 0.05, arms: true, paintedEnds: true,
    contactZF: 2.02, contactZR: -2.23,
  });
  G.topY = upiorRide(1.25);
}
