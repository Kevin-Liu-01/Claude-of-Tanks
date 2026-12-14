// The AS21 Redback CT40 (release 285; Kevin 2026-12-14: "make an as21 variants that goes to a uk as well"): Hanwha
// Aerospace and Lockheed Martin UK's NATO-oriented offer, shown at DVD 2026 (Millbrook, 16-17 September 2026). The same
// AS21 hull, running gear and side armour as the Australian Redback (buildRedbackHullSteps, profiles/redback.ts), under the
// Lockheed Martin UK turret from the cancelled Warrior CSP with the CTA International 40 mm CT40 (Janes and Calibre
// Defence, 18 September 2026; docs/references/tanks/redback_uk_40.md).
// - turret: two-man and boxy, wider and taller than the T2000 (2.4 m over the walls, 1.0 m to the sight hood): the cheeks
//   raked in plan to a blunt nose either side of the CT40's mantlet, the upper front face falling from the roof to the
//   cheeks' ridge, the walls near vertical under add-on armour boxes, the bustle astern with an open basket on it.
// - sights: the Safran PASEO panoramic dome on the right (the commander), the gunner's armoured sight head on the left.
// - Kevin's reference sheet (ref-redback-30mm-vs-40mm-infographic.png; the press names neither): the larger
//   next-generation remote station on the roof behind the hatches, and the counter-UAS suite: four radar panels on the
//   turret's quarters, the jammer array on its mast at the right rear, the loitering-munition pack on the left wall (a
//   listed option, Calibre); hard-kill launchers at the rear corners (the APS option).
// - kit: smoke banks on both cheeks, the bustle basket with its load, jerrycans, the rolled cam net, antennas.
// A +Z hull's left is +X: the gunner sits on the left, the commander on the right. First-party procedural geometry:
// Kevin B. Liu (NOTICE.md).
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { KIT, FITTINGS, muzzleBore } from './kit.ts';
import { mount } from './fittingMount.ts';
import { antennaPart } from './antennaPart.ts';
import { markSmokeTube } from '../vehicleAuxiliaryGeometry.ts';
import { steppedBuilder, type TankProfileBuild } from '../tankBuildCooperation.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';
import { REDBACK as R, REDBACK_UK40 as U } from '../redbackDatums.ts';
import { buildRedbackHullSteps } from './redback.ts';

type P3 = readonly [number, number, number];

/** A closed faceted solid: the convex hull of its corners, its UVs in plan (as profiles/redback.ts). */
function facets(points: readonly P3[]): THREE.BufferGeometry {
  const g = new ConvexGeometry(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const p = g.getAttribute('position'), uv: number[] = [];
  for (let i = 0; i < p.count; i++) uv.push(p.getX(i), p.getZ(i));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** Both sides' corners of a solid symmetric about x = 0, given its +X corners. */
const mirrored = (half: readonly P3[]): P3[] => half.flatMap(([x, y, z]) => [[x, y, z], [-x, y, z]] as P3[]);

function* buildRedbackUk40Steps(P: TankBuilderPort): TankProfileBuild {
  const { box, cylX, cylY, cylZ, torus, xform, buildGun, liftEye, periscope } = KIT;
  const seg = P.q ? 20 : 12;
  const T = U.turret, W = T.halfWidthM, yF = T.floorY, yR = T.roofY;
  yield* buildRedbackHullSteps(P);

  // ---------------------------------------------------------------- turret (Lockheed Martin UK, ex-WCSP) --
  P.turretG.position.set(R.ring[0], R.ring[1], R.ring[2]);
  P.add('turret', cylY(1.04, 1.06, 0.12, P.q ? 32 : 20), 0, 0.05, 0);
  // the body: the walls from the floor to the bevelled roof edge, the rear face; ahead the cheeks raked in plan from the
  // walls' front to the blunt nose either side of the mantlet, the upper front face falling from the roof's front edge to
  // the cheeks' ridge, the lower face undercut back to the floor
  P.add('turret', facets(mirrored([
    [W, yF, T.rearZ], [W, yR - 0.07, T.rearZ], [W - 0.07, yR, T.rearZ],
    [W, yF, T.cheekZ - 0.10], [W, yR - 0.07, T.cheekZ - 0.18], [W - 0.07, yR, T.cheekZ - 0.24],
    [0.52, yR, 0.92],
    [W, T.cheekY, T.cheekZ], [T.noseHalfX, T.cheekY, T.noseZ],
    [T.noseHalfX - 0.05, yF, T.noseZ - 0.28], [W - 0.04, yF, T.cheekZ - 0.04],
  ])));
  // the gun's slot (Kevin 2026-12-14: "make it integrated into the turret better"): an armoured cheek block either side
  // of the mantlet, carrying the roof's edge forward and down to a front level with the mantlet's face (WCSP's CT40 sits
  // between its cheek armour, not on the front face), dark liners on the slot's walls past the mantlet's sides, and the
  // roof's brow carried forward over the mantlet's crown
  for (const s of [-1, 1] as const) {
    P.add('turret', facets(([
      [0.37, 0.18, 1.00], [0.37, yR, 0.92], [0.80, yR, 0.86], [0.80, 0.20, 1.02],
      [0.37, 0.20, 1.66], [0.37, 0.72, 1.62], [0.60, 0.70, 1.56], [0.68, 0.24, 1.48],
    ] as P3[]).map(([x, y, z]) => [s * x, y, z] as P3)));
    P.add('turretDark', box(0.006, 0.50, 0.50), s * 0.367, 0.46, 1.38);
    P.add('turretDark', box(0.18, 0.012, 0.012), s * 0.47, 0.70, 1.605, 0, 0, s * -0.09);
  }
  P.add('turret', facets(mirrored([[0.37, yR, 0.90], [0.37, yR - 0.04, 1.32], [0.37, 0.76, 1.32], [0.37, 0.76, 0.95]])));
  P.add('turretDark', box(0.74, 0.012, 0.03), 0, 0.765, 1.325);
  // the bustle astern: a lower box under the roof line, its back face raked in
  P.add('turret', facets(mirrored([
    [W - 0.12, 0.18, T.rearZ + 0.02], [W - 0.12, yR - 0.08, T.rearZ + 0.02],
    [W - 0.18, 0.24, T.bustleZ], [W - 0.18, yR - 0.14, T.bustleZ],
  ])));
  // the upper front face's add-on plate and the cheeks' bolted appliqué (the WCSP turret's armour kit): a raised plate on
  // each cheek, its bolt heads
  for (const s of [-1, 1] as const) {
    const a = new THREE.Vector3(s * W, T.cheekY, T.cheekZ), b = new THREE.Vector3(s * T.noseHalfX, T.cheekY, T.noseZ);
    const mid = a.clone().lerp(b, 0.5), len = a.distanceTo(b), yaw = Math.atan2(b.x - a.x, b.z - a.z);
    P.addExternalArmor('turret', xform(box(0.07, 0.30, len - 0.12), 0, 0, 0, 0, yaw, 0), mid.x + s * 0.03, T.cheekY - 0.12, mid.z + 0.025);
    if (P.q) for (const f of [0.2, 0.4, 0.6, 0.8]) {
      const p = a.clone().lerp(b, f);
      P.add('turretDetail', xform(cylZ(0.022, 0.02, 6), 0, 0, 0, 0, yaw + s * Math.PI / 2, 0), p.x + s * 0.07, T.cheekY - 0.05, p.z + 0.06);
    }
  }
  // add-on armour boxes on the walls, two a side, standing 8 cm proud with a dark seam between
  for (const s of [-1, 1] as const) {
    for (const [z0, z1] of [[-1.50, -0.52], [-0.46, 0.42]] as const) {
      P.addExternalArmor('turret', box(0.08, 0.56, z1 - z0), s * (W + 0.04), 0.44, (z0 + z1) / 2);
      P.add('turretDark', box(0.012, 0.50, 0.012), s * (W + 0.085), 0.44, z1 + 0.03);
      if (P.q) for (const y of [0.24, 0.64]) for (const z of [z0 + 0.10, z1 - 0.10]) P.add('turretDetail', cylX(0.022, 0.02, 6), s * (W + 0.088), y, z);
    }
  }
  // the hatches: the commander's on the right behind the PASEO, the gunner's on the left; their periscopes
  P.addHatch('turret', cylY(0.31, 0.32, 0.05, seg), -0.58, yR + 0.025, -0.62);
  P.add('turretDark', box(0.10, 0.04, 0.12), -0.58, yR + 0.07, -0.96);
  for (const [dx, ry] of [[-0.26, 0.6], [0, 0], [0.24, -0.6]] as const) periscope(P, 'turretDetail', -0.58 + dx, yR + 0.035, -0.62 + 0.38, ry);
  P.addHatch('turret', cylY(0.29, 0.30, 0.05, seg), 0.60, yR + 0.025, -0.72);
  P.add('turretDark', box(0.10, 0.04, 0.12), 0.60, yR + 0.07, -1.04);
  for (const [dx, ry] of [[-0.22, 0.5], [0.22, -0.5]] as const) periscope(P, 'turretDetail', 0.60 + dx, yR + 0.035, -0.72 + 0.36, ry);
  liftEye(P, 'turretDetail', 0.96, yR + 0.005, 0.20, 0.3);
  liftEye(P, 'turretDetail', -0.96, yR + 0.005, 0.20, -0.3);
  liftEye(P, 'turretDetail', 0.96, yR - 0.05, T.bustleZ + 0.12, 2.8);
  liftEye(P, 'turretDetail', -0.96, yR - 0.05, T.bustleZ + 0.12, -2.8);
  yield 'buildRedbackUk40Turret';

  // ---------------------------------------------------------------- sights --
  // the Safran PASEO on the right, forward of the commander's hatch: its turning pedestal, the domed head, the window
  // facing the gun's way under a hood (the sight hood is the turret's 1.0 m)
  {
    const sx = -0.62, sz = 0.30;
    P.addModuleVisual('optics', 'turretDetail', cylY(0.15, 0.17, 0.10, seg), sx, yR + 0.05, sz);
    P.addModuleVisual('optics', 'turretDetail', cylY(0.19, 0.21, 0.24, seg), sx, yR + 0.22, sz);
    P.add('turretDetail', new THREE.SphereGeometry(0.19, seg, P.q ? 8 : 5, 0, Math.PI * 2, 0, Math.PI / 2), sx, yR + 0.34, sz);
    P.add('turretGlass', box(0.22, 0.14, 0.03), sx, yR + 0.25, sz + 0.20);
    P.add('turretDark', box(0.28, 0.025, 0.12), sx, yR + 0.34, sz + 0.17);
  }
  // the gunner's sight on the left front: an armoured head on a plinth, its doors open over the day and thermal windows
  {
    const gx = 0.70, gz = 0.52;
    P.addModuleVisual('optics', 'turretDetail', box(0.40, 0.08, 0.44), gx, yR + 0.04, gz);
    P.addModuleVisual('optics', 'turretDetail', box(0.34, 0.24, 0.38), gx, yR + 0.20, gz);
    P.add('turretDark', box(0.38, 0.03, 0.16), gx, yR + 0.33, gz + 0.16);
    for (const dx of [-0.08, 0.08]) P.add('turretGlass', box(0.12, 0.10, 0.012), gx + dx, yR + 0.20, gz + 0.196);
    for (const s of [-1, 1] as const) P.add('turretDark', box(0.02, 0.20, 0.10), gx + s * 0.18, yR + 0.20, gz + 0.22, 0, s * 0.5, 0);
  }
  yield 'buildRedbackUk40Sights';

  // ---------------------------------------------------------------- remote station and counter-UAS --
  // the next-generation remote station on the roof's centre behind the gun's breech (Kevin's reference sheet): a broad
  // turning base, the armoured cradle with the 12.7 mm, its sight head on the right with a laser window and the
  // counter-UAS tracker's dome, the ammunition box on its left
  {
    const qx = 0.02, qz = -0.18, qb = yR;
    P.addEquipment('turret', cylY(0.30, 0.32, 0.10, seg), qx, qb + 0.05, qz);
    P.addEquipment('turret', box(0.36, 0.44, 0.58), qx, qb + 0.32, qz);
    P.addEquipment('turret', box(0.24, 0.52, 0.50), qx + 0.31, qb + 0.36, qz - 0.04);
    P.addEquipment('turretDetail', box(0.26, 0.34, 0.36), qx - 0.32, qb + 0.42, qz + 0.04);
    for (const [dx, dy] of [[0.05, 0.08], [-0.05, -0.04], [0.06, -0.10]] as const) {
      P.add('turretGlass', cylZ(0.045, 0.014, 14), qx - 0.32 + dx, qb + 0.42 + dy, qz + 0.224);
    }
    P.add('turretDetail', new THREE.SphereGeometry(0.11, seg, P.q ? 6 : 4, 0, Math.PI * 2, 0, Math.PI / 2), qx - 0.32, qb + 0.59, qz + 0.02);
    P.add('turretDark', box(0.12, 0.12, 0.64), qx, qb + 0.60, qz + 0.06);
    P.add('turretDark', cylZ(0.024, 0.92, 10), qx, qb + 0.60, qz + 0.84);
    P.add('turretDark', cylZ(0.036, 0.12, 10), qx, qb + 0.60, qz + 1.34);
    P.add('turretDark', box(0.30, 0.03, 0.40), qx, qb + 0.56, qz - 0.08);
  }
  // four radar panels on the turret's quarters, each on a short bracket and turned out 45 degrees: the hemisphere the
  // counter-UAS suite watches (Kevin's reference sheet: "enhanced counter-UAS sensor suite"; assumed, as the station, the
  // jammer, the loitering-munition pack and the hard-kill launchers below: accessories, never armour or a module)
  for (const [x, z, ry] of [[W - 0.12, 0.36, Math.PI / 4], [-(W - 0.12), 0.36, -Math.PI / 4],
    [W - 0.16, T.rearZ + 0.10, Math.PI * 3 / 4], [-(W - 0.16), T.rearZ + 0.10, -Math.PI * 3 / 4]] as const) {
    P.addEquipment('turret', box(0.10, 0.10, 0.10), x, yR + 0.05, z);
    P.addEquipment('turret', xform(box(0.34, 0.28, 0.06), 0, 0, 0, -0.12, ry, 0), x, yR + 0.24, z);
    P.add('turretDark', xform(box(0.28, 0.22, 0.012), 0, 0, 0.034, -0.12, ry, 0), x, yR + 0.24, z);
  }
  // the jammer array on its mast at the right rear: a radome ring of six blade antennas round a post, the effector the
  // reference sheet adds; the GPS and data-link puck on top
  {
    const jx = -0.86, jz = -1.22;
    P.addEquipment('turret', cylY(0.05, 0.06, 0.34, 10), jx, yR + 0.17, jz);
    P.addEquipment('turret', cylY(0.15, 0.15, 0.22, seg), jx, yR + 0.45, jz);
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3;
      P.add('turretDark', box(0.03, 0.30, 0.07), jx + Math.sin(a) * 0.17, yR + 0.47, jz + Math.cos(a) * 0.17, 0, a, 0);
    }
    P.add('turretDetail', cylY(0.08, 0.10, 0.05, seg), jx, yR + 0.585, jz);
  }
  // the loitering-munition pack on the left wall's rear: a box of four canisters in a two-by-two block, their caps aft
  // and up (Calibre's listed "loitering munition cluster")
  {
    const lx = W + 0.20, lz = -1.00;
    P.addEquipment('turret', box(0.30, 0.34, 0.92), lx, 0.62, lz, 0.26, 0, 0);
    for (const dx of [-0.07, 0.07]) for (const dy of [-0.08, 0.08]) {
      P.add('turretDark', xform(cylZ(0.055, 0.014, 12), dx, dy, 0.462, 0.26, 0, 0), lx, 0.62, lz);
    }
    for (const z of [lz - 0.30, lz + 0.30]) P.add('turretDark', box(0.16, 0.06, 0.06), lx - 0.20, 0.52, z);
  }
  // the hard-kill launchers at the rear corners (the active protection option): a pedestal stood off the wall, the
  // twin-tube launcher on its turntable aimed out and up
  for (const s of [-1, 1] as const) {
    const px = s * (W + 0.02), pz = T.rearZ + 0.30, ay = s * 0.55;
    P.addEquipment('turret', box(0.26, 0.22, 0.30), px, yR + 0.02, pz);
    P.addEquipment('turret', cylY(0.10, 0.11, 0.06, 14), px, yR + 0.16, pz);
    P.addEquipment('turret', xform(box(0.22, 0.15, 0.24), 0, 0, 0, 0, ay, 0), px, yR + 0.265, pz);
    for (const u of [-0.055, 0.055]) {
      const aim = <G extends THREE.BufferGeometry>(g: G): G => xform(g, 0, 0, 0, -0.45, ay, 0);
      P.add('turretDetail', aim(xform(cylZ(0.042, 0.32, 12), u, 0, 0.05)), px, yR + 0.30, pz);
      P.add('turretDark', aim(xform(cylZ(0.031, 0.012, 12), u, 0, 0.215)), px, yR + 0.30, pz);
    }
  }
  yield 'buildRedbackUk40Sensors';

  // ---------------------------------------------------------------- kit --
  // the smoke banks on the cheeks: four dischargers each on a bracket, fanned forward and out
  for (const s of [-1, 1] as const) {
    const bx = s * (W - 0.20), bz = T.cheekZ + 0.12;
    P.addEquipment('turret', box(0.36, 0.06, 0.18), bx, yR - 0.10, bz);
    for (let k = 0; k < 4; k++) {
      const f = k - 1.5;
      P.add('turretDetail', markSmokeTube(cylZ(0.036, 0.22, P.q ? 12 : 8)), bx + f * 0.085, yR - 0.02, bz + 0.06,
        -0.45, s * (0.55 + f * 0.12), 0);
    }
  }
  // the bustle basket with its load (the crew's packs and boxes, an open lattice), jerrycans and the rolled cam net
  mount(P, 'turret', FITTINGS.stowageRack({ mats: P.mats, w: 2.00, d: 0.34, h: 0.46, fill: 0.6, rails: 3, seed: 2850 }),
    0, 0.30, T.bustleZ - 0.18);
  for (const s of [-1, 1] as const) {
    P.add('turretDark', box(0.05, 0.05, 0.22), s * 0.80, 0.34, T.bustleZ - 0.08);
    P.add('turretDark', box(0.05, 0.05, 0.22), s * 0.80, 0.70, T.bustleZ - 0.08);
  }
  const cans = FITTINGS.jerryCans({ mats: P.mats, count: 2, gap: 0.04, seed: 285, rotation: [0, Math.PI / 2, 0] });
  cans.position.set(-(W + 0.16), 0.20, -0.95);
  P.turretG.add(cans);
  P.addEquipment('turretCloth', cylX(0.13, 1.70, P.q ? 14 : 8), 0, 0.92, T.bustleZ - 0.18);
  for (const dx of [-0.55, 0, 0.55]) P.addEquipment('turretDark', torus(0.132, 0.012, 14, 6), dx, 0.92, T.bustleZ - 0.18, 0, 0, Math.PI / 2);
  // stowage bins on the right wall's armour, a tarp roll strapped over the front box
  P.addEquipment('turretCloth', box(0.20, 0.30, 0.66), -(W + 0.18), 0.52, 0.00);
  P.add('turretDark', box(0.21, 0.02, 0.68), -(W + 0.18), 0.68, 0.00);
  P.addEquipment('turretCloth', cylZ(0.09, 0.62, P.q ? 12 : 8), -(W + 0.18), 0.78, 0.00);
  // the Bowman whips on the bustle's rear corners
  for (const s of [-1, 1] as const) {
    P.add('turretDetail', cylY(0.05, 0.06, 0.08, 10), s * 0.92, yR - 0.10, T.bustleZ + 0.10);
    P.addEquipment('turret', antennaPart(cylY(0.010, 0.014, 2.4, 6)), s * 0.92, yR + 1.14, T.bustleZ + 0.10, 0, 0, s * 0.03);
  }
  yield 'buildRedbackUk40Kit';

  // ---------------------------------------------------------------- the CT40 --
  // the cased telescoped 40 mm on the centre line (40CT: a 2.8 m, 70-calibre barrel ending in a muzzle brake; the
  // thermal sleeve rides the static weapon barrel support while the barrel recoils inside it, MoD DE&S 2025-03-27):
  // the deep mantlet block over the cradle under a bolted face plate, the barrel support collar and its rubber boot,
  // the three-segment thermal sleeve under clamp bands, the bare tube's last span to the open-sided brake; the coaxial
  // L94A1 in its armoured sleeve on the gun's left. The muzzle at hull z 3.77 (inside the 3.95 m nose, as the 30 mm's)
  P.gunG.position.set(U.trunnion[0], U.trunnion[1], U.trunnion[2]);
  const L = U.barrelM, rs = P.q ? 10 : 6;
  // the mantlet: the faceted block, a bolted face plate on its front (leaning forward 6 deg as the block's face does),
  // the cheek plates' edge strips, two lifting eyes on its crown
  P.addGunExtra(facets(mirrored([
    [0.32, -0.26, 0.08], [0.32, 0.20, 0.08], [0.28, 0.24, 0.08],
    [0.32, -0.22, 0.52], [0.32, 0.16, 0.56], [0.26, 0.22, 0.56], [0.22, -0.26, 0.46],
  ])));
  P.addGunExtra(xform(box(0.56, 0.33, 0.035), 0, 0, 0, 0.105, 0, 0), 0, -0.025, 0.560);
  for (const bx of [-0.25, -0.083, 0.083, 0.25]) for (const by of [-0.165, 0.115]) {
    P.addGunExtraDark(cylZ(0.011, 0.016, 6), bx, by, 0.572 + by * 0.105);
  }
  for (const by of [-0.08, 0.02]) for (const s of [-1, 1] as const) {
    P.addGunExtraDark(cylZ(0.011, 0.016, 6), s * 0.25, by, 0.572 + by * 0.105);
  }
  for (const s of [-1, 1] as const) {
    P.addGunExtraDark(box(0.012, 0.30, 0.012), s * 0.325, -0.03, 0.34);
    P.addGunExtraDark(box(0.012, 0.012, 0.36), s * 0.325, 0.17, 0.36);
    P.addGunExtra(xform(torus(0.026, 0.008, 8, 4), 0, 0, 0, 0, Math.PI / 2, 0), s * 0.18, 0.23, 0.44);
  }
  // the coaxial L94A1: an armoured sleeve proud of the face plate, its slotted barrel jacket, the barrel's tip
  P.addGunExtra(box(0.11, 0.095, 0.12), 0.20, -0.12, 0.60);
  P.addGunExtraDark(box(0.08, 0.065, 0.006), 0.20, -0.12, 0.663);
  P.addGunExtraDark(cylZ(0.021, 0.16, 10), 0.20, -0.12, 0.74);
  for (const z of [0.69, 0.74, 0.79]) P.addGunExtra(cylZ(0.024, 0.012, 10), 0.20, -0.12, z);
  P.addGunExtraDark(cylZ(0.009, 0.06, 8), 0.20, -0.12, 0.845);
  // the tube (buildGun's barrel, the anatomy's gun), then the parts dressing it
  buildGun(P, { len: L, r: 0.046, evac: null, baseR: 0.085, collar: false, tubeInset: 0.30 });
  // the static weapon barrel support out of the mantlet: a collar under a ring of twelve bolt heads, the barrel lock's
  // four lugs, and the rubber boot's three folds between it and the sleeve
  P.addGunExtra(cylZ(0.118, 0.05, seg, 0.128), 0, 0, 0.585);
  P.addGunExtraDark(torus(0.100, 0.008, seg, rs), 0, 0, 0.611);
  P.add('gun', cylZ(0.090, 0.12, seg), 0, 0, 0.63);
  P.add('gun', cylZ(0.078, 0.04, seg, 0.090), 0, 0, 0.71);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    P.add('gunDark', cylZ(0.008, 0.012, 6), Math.cos(a) * 0.074, Math.sin(a) * 0.074, 0.696);
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i / 4) * Math.PI * 2;
    P.add('gun', box(0.030, 0.022, 0.05), Math.cos(a) * 0.088, Math.sin(a) * 0.088, 0.60, 0, 0, a);
  }
  for (const [z, r] of [[0.745, 0.070], [0.772, 0.066], [0.799, 0.070]] as const) {
    P.add('gunDark', torus(r - 0.010, 0.012, seg, rs), 0, 0, z);
  }
  // the thermal sleeve: three segments from the boot to 0.34 m short of the muzzle, a hair narrower each, a clamp band
  // at every joint (its bolt block on the right), the sleeve seam along the top
  const sleeve0 = 0.82, sleeve1 = L - 0.34, segL = (sleeve1 - sleeve0) / 3;
  for (let i = 0; i < 3; i++) {
    const r0 = 0.064 - i * 0.003, z0 = sleeve0 + i * segL;
    P.add('gun', cylZ(r0 - 0.002, segL - 0.012, seg, r0), 0, 0, z0 + segL / 2);
  }
  for (let i = 0; i <= 3; i++) {
    const z = sleeve0 + i * segL, r = 0.069;
    P.add('gun', cylZ(r, 0.034, seg), 0, 0, z);
    P.add('gunDark', box(0.022, 0.030, 0.026), -r - 0.008, 0, z);
    P.add('gunDark', cylZ(0.008, 0.030, 6), r + 0.004, 0, z);
  }
  P.add('gun', cylZ(0.052, 0.03, seg, 0.062), 0, 0, sleeve1 + 0.015);
  P.add('gunDark', box(0.010, 0.006, sleeve1 - sleeve0), 0, 0.063, (sleeve0 + sleeve1) / 2);
  // the open-sided brake: rear and front rings joined by top and bottom bridges, the tube showing through the side
  // ports, a baffle between; its front face flush with the muzzle so the bore reads as before
  P.add('gun', cylZ(0.050, 0.10, seg), 0, 0, L - 0.28);
  P.add('gun', cylZ(0.064, 0.055, seg), 0, 0, L - 0.200);
  P.add('gun', cylZ(0.062, 0.045, seg), 0, 0, L - 0.0225);
  P.add('gunDark', cylZ(0.058, 0.012, seg), 0, 0, L - 0.108);
  for (const s of [-1, 1] as const) P.add('gun', box(0.060, 0.022, 0.15), 0, s * 0.052, L - 0.110);
  P.add('gunDark', cylZ(0.040, 0.13, seg), 0, 0, L - 0.110);
  muzzleBore(P, { z: L + 0.004, r: 0.052 });
  P.muzzleZ = U.barrelM;
  P.turretG.userData.redbackUk40TurretReceipt = Object.freeze({ revision: 'redback-uk-285-r3', roadWheels: R.roadWheelCount,
    gun: 'CT40', sight: 'PASEO', remoteStation: true, radarPanels: 4, jammer: true, loiteringMunitionPack: true,
    hardKill: true, smokeBanks: 2, gunAssembly: Object.freeze({ thermalSleeveSegments: 3, clampBands: 4,
      muzzleBrake: 'open-side', coax: 'L94A1' }) });
  P.topY = R.roofY;
}

/** The AS21 Redback CT40's builder (australia.ts registers it beside the Redback it shares its hull with). */
export const buildRedbackUk40: (P: TankBuilderPort) => void = steppedBuilder(buildRedbackUk40Steps);
