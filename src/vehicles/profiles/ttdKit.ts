// The production TTDs' field kit (south-africa-modern-285; Kevin, 2026-12-14: "make these tanks look a lot better and have
// a lot more equipment and tank decorations and camo netting"). The demonstrator ('105') carried trials kit only and
// takes none of this. The 120 and the 140 load the way the SANDF's Olifants were photographed in the field: an open
// basket on the bustle's back stuffed with bedrolls, tarps and rucksacks under a rolled net; bedrolls and jerrycans on
// the bins; spare track on the glacis; tow cables along the deck's flanks; jerrycans racked on the stern; rubber
// mudflaps under the corner boxes; a second FN MAG at the commander's cupola. The 140 adds its armour: bolt-on modules
// over the cheeks, the turret's sides and the front skirt panels, and the autoloader bustle's blow-off panels and
// loading hatch (all assumed, docs/references/tanks/ttd_140.md). The field nets are ghillieFleetSuits.ts rows.
// Hull metres (ground y 0, +Z forward); the turret's are the ring frame. A +Z hull's right is -X.
// First-party procedural geometry: Kevin B. Liu (NOTICE.md).
import { KIT, FITTINGS } from './kit.ts';
import { mount } from './fittingMount.ts';
import { TTD_HULL as H, TTD_140_BUSTLE_EXTENSION_M, TTD_140_CHEEK_MODULE_M, ttdLineY, type TtdMark } from '../ttdArmor.ts';
import type { LoggimTurretDatums } from './loggimTurret.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';

const deckY = (z: number): number => ttdLineY(H.deck, z);
/** The raked rear plate's z at height y. */
const rakeZ = (y: number): number => H.rakeFootZ - (y - H.rakeFootY) / (H.sternTopFootY - H.rakeFootY) * (H.rakeFootZ - H.sternTopZ);
const RAKE = -Math.atan2(H.rakeFootZ - H.sternTopZ, H.sternTopFootY - H.rakeFootY);

/** The hull's field kit: glacis track, deck-flank tow cables, stern jerrycans, the rolled tarp astern, the mudflaps. */
export function buildTtdHullKit(P: TankBuilderPort, mark: Exclude<TtdMark, '105'>): void {
  const { box, cylX, xform } = KIT;
  const glacis = Math.atan2(deckY(2.02) - deckY(3.55), 3.55 - 2.02);
  // spare track on the glacis' loader's side (+X), five links laid flat, and two on the right of the driver's block
  mount(P, 'hull', FITTINGS.spareTrackLinks({ mats: P.mats, links: 5, width: 0.56, seed: 2851 }),
    0.78, deckY(3.00) + 0.035, 3.00, [glacis, 0, 0]);
  mount(P, 'hull', FITTINGS.spareTrackLinks({ mats: P.mats, links: 2, width: 0.44, seed: 2852 }),
    -1.02, deckY(3.10) + 0.035, 3.10, [glacis, 0, 0]);
  for (const s of [-1, 1] as const) {
    // the tow cable along the fender ledge against the upper side, behind the rucksack to the engine deck's corner: on the
    // ledge, 0.35 m under the deck's edge, it clears the gun's sweep over the flanks (tools/gun-depression-sweep.mjs; on
    // the deck it held the gun level from 75 to 105 degrees of yaw)
    const x = s * 1.735, ly = H.ledgeY + 0.022;
    P.hullG.add(FITTINGS.towCable({ mats: P.mats, r: 0.020, seg: 24, seed: 2853 + (s > 0 ? 1 : 0), pts: [
      [x, ly + 0.01, 2.25], [x, ly, 1.20], [x, ly, -0.20], [x, ly, -1.60], [x, ly + 0.01, -2.85]] }));
    for (const z of [1.70, -0.40, -2.40]) P.add('hullDark', box(0.05, 0.045, 0.05), x, H.ledgeY + 0.022, z);
    // rubber mudflaps under the corner boxes (the Mk 2's photographs carry them)
    P.add('hullRubber', box(0.42, 0.30, 0.018), s * 1.555, 0.92, 3.80);
    // a water can and a rucksack on the fender ledge behind the corner box
    P.add('hullCloth', box(0.24, 0.30, 0.34), s * 1.76, H.ledgeY + 0.17, 2.55);
    P.add('hullDark', box(0.25, 0.02, 0.35), s * 1.76, H.ledgeY + 0.25, 2.55);
  }
  // four jerrycans racked across the raked stern between the lights, on their frame
  const cy = 1.10;
  const cans = FITTINGS.jerryCans({ mats: P.mats, count: 4, gap: 0.05, seed: 2855, slot: 'hull' });
  mount(P, 'hull', cans, 0, cy, rakeZ(cy + 0.25) - 0.22, [RAKE, Math.PI, 0]);
  P.add('hullDark', xform(box(1.00, 0.04, 0.05), 0, 0, 0, RAKE, 0, 0), 0, cy - 0.02, rakeZ(cy) - 0.03);
  P.add('hullDark', xform(box(1.00, 0.04, 0.05), 0, 0, 0, RAKE, 0, 0), 0, cy + 0.40, rakeZ(cy + 0.40) - 0.03);
  // a rolled tarp lashed across the raked rear plate under the stern's top edge, its top below the deck line so the gun
  // laid astern clears it
  const ty = 1.72, tz = rakeZ(ty) - 0.115;
  P.add('hullCloth', cylX(0.11, 1.90, 16), 0, ty, tz);
  for (const x of [-0.65, 0, 0.65]) P.add('hullDark', cylX(0.116, 0.04, 16), x, ty, tz);
  if (mark === '140') buildTtd140SkirtModules(P);
}

/** The 140's bolt-on modules over the front skirt panels, from the hem's knee to the first joint (assumed). */
function buildTtd140SkirtModules(P: TankBuilderPort): void {
  const { box, cylX } = KIT;
  const z0 = H.skirtJointZs[0] + 0.02, z1 = H.skirtHemRiseZ - 0.02, y0 = H.skirtLowY + 0.05, y1 = H.ledgeY - 0.03;
  for (const s of [-1, 1] as const) {
    const x = s * (H.skirtOutX + 0.040);
    P.addExternalArmor('hull', box(0.07, y1 - y0, z1 - z0), x, (y0 + y1) / 2, (z0 + z1) / 2);
    for (const z of [z0 + 0.10, (z0 + z1) / 2, z1 - 0.10]) for (const y of [y0 + 0.08, y1 - 0.08]) {
      P.add('hullDark', cylX(0.022, 0.02, 8), x + s * 0.04, y, z);
    }
  }
}

/** The turret's field kit: the bustle basket and its load under a rolled net, bedrolls and cans on the bins, the
 * commander's MAG; the 140's armour modules and autoloader bustle. */
export function buildTtdTurretKit(P: TankBuilderPort, T: LoggimTurretDatums & { readonly rearRoofZ: number }, mark: Exclude<TtdMark, '105'>): void {
  const { box, cylX, cylZ } = KIT;
  const hw = T.halfWidthM, roof = T.roofY;
  // the open basket on the bustle's back, filled, its top rail over the roof's edge. The fitting hangs from its mount
  // face at local -Z with its fence at +Z: turned half round, the mount face meets the rear plate and the fence faces
  // out (Kevin 12-14: "the caged part is facing the tank"); the footprint is symmetric, so it does not move
  const d = 0.56, w = 2.20;
  mount(P, 'turret', FITTINGS.stowageRack({ mats: P.mats, w, d, h: 0.58, fill: 0.75, rails: 3, seed: mark === '140' ? 2861 : 2860 }),
    0, 0.27, T.rearRoofZ - d / 2 - 0.04, [0, Math.PI, 0]);
  for (const s of [-1, 1] as const) {
    // the basket's brackets to the rear plate
    P.add('turretDark', box(0.05, 0.05, 0.16), s * 0.80, 0.30, T.rearRoofZ - 0.02);
    P.add('turretDark', box(0.05, 0.05, 0.16), s * 0.80, 0.70, T.rearRoofZ - 0.02);
  }
  // the field net rolled along the basket's top, lashed in three places
  const nz = T.rearRoofZ - d / 2 - 0.04, ny = 0.27 + 0.58 + 0.10;
  P.add('turretCloth', cylX(0.13, w - 0.10, 18), 0, ny, nz);
  for (const x of [-0.75, 0, 0.75]) P.add('turretDark', cylX(0.136, 0.04, 18), x, ny, nz);
  for (const s of [-1, 1] as const) {
    // bedrolls along the side bins' tops, strapped
    const bz = -2.00;
    P.add('turretCloth', cylZ(0.085, 0.92, 14), s * (hw + 0.07), 0.80, bz);
    for (const z of [bz - 0.30, bz + 0.30]) P.add('turretDark', cylZ(0.09, 0.03, 14), s * (hw + 0.07), 0.80, z);
    // two jerrycans on the turret's flank behind the bin, upright on a shelf
    const jz = T.rearRoofZ + 0.42;
    P.add('turretDark', box(0.14, 0.03, 0.42), s * (hw + 0.07), 0.20, jz);
    mount(P, 'turret', FITTINGS.jerryCans({ mats: P.mats, count: 2, gap: 0.03, seed: 2862 + (s > 0 ? 1 : 0), slot: 'hull' }),
      s * (hw + 0.13), 0.215, jz, [0, s * Math.PI / 2, 0]);
  }
  // the commander's FN MAG on his cupola (the field Olifants carry one there)
  const mg = FITTINGS.pintleMG({ mats: P.mats, cls: 'mag', tone: 'two-tone', scale: 0.86, elev: 0.04, shield: false, ammo: true,
    seed: 2864, feed: 'left', working: true, ridingCradle: true });
  mg.name = mark === '140' ? 'ttd140CommanderMag' : 'ttd120CommanderMag';
  mg.position.set(-0.58 - 0.30, roof + 0.16, -0.62 - 0.12);
  mg.rotation.y = 0.12;
  P.turretG.add(mg);
  // ammunition boxes for the MAGs on the roof's rear corner
  for (const x of [0.62, 0.84]) P.add('turretDark', box(0.18, 0.13, 0.30), x, roof + 0.065, -1.90);
  if (mark === '140') buildTtd140TurretArmour(P, T);
}

/** The 140's turret armour (assumed): a module bolted over each outer cheek and inner block, standing 0.24 m proud, its top
 * chamfered; modules down the sides' front half; the longer bustle's blow-off panels and the autoloader's loading hatch
 * in the rear plate. */
function buildTtd140TurretArmour(P: TankBuilderPort, T: LoggimTurretDatums & { readonly rearRoofZ: number }): void {
  const { box, cylZ, cylX, xform } = KIT;
  const hw = T.halfWidthM, fz = T.faceZ, m = TTD_140_CHEEK_MODULE_M, top = T.roofY - T.chamferDownM, lift = T.floorY - 0.02;
  for (const s of [-1, 1] as const) {
    const x0 = T.slotHalfWidthM + 0.03, x1 = hw - 0.02, xc = s * (x0 + x1) / 2, h = top - 0.02 - (T.floorY + 0.02);
    P.addExternalArmor('turret', box(x1 - x0, h, m), xc, T.floorY + 0.02 + h / 2, fz + m / 2);
    // its chamfered top back to the roof's chamfer, the bolt heads across its face
    P.addExternalArmor('turret', xform(box(x1 - x0, 0.03, m + 0.06), 0, 0, 0, 0.32, 0, 0), xc, top + 0.01, fz + m / 2 - 0.03);
    for (const bx of [x0 + 0.10, (x0 + x1) / 2, x1 - 0.10]) for (const by of [0.10, h - 0.08]) {
      P.add('turretDark', cylZ(0.026, 0.02, 8), s * bx, T.floorY + 0.02 + by, fz + m + 0.008);
    }
    // the side module over the cheek's flank to the slot's back, then its rear edge
    const sz0 = T.slotBackZ - 0.70, sz1 = fz - T.frontCornerM;
    P.addExternalArmor('turret', box(0.08, T.roofY - 0.06 - T.floorY, sz1 - sz0), s * (hw + 0.045), (T.roofY - 0.04 + T.floorY) / 2, (sz0 + sz1) / 2);
    for (const z of [sz0 + 0.12, sz1 - 0.12]) for (const y of [T.floorY + 0.12, T.roofY - 0.16]) {
      P.add('turretDark', cylX(0.024, 0.02, 8), s * (hw + 0.09), y, z);
    }
  }
  // the bustle's extension: its blow-off panels' seams on the roof, the loading hatch in the rear plate and its handles
  const ez = T.rearRoofZ + TTD_140_BUSTLE_EXTENSION_M / 2;
  for (const x of [-0.70, 0.05, 0.80]) P.add('turretDark', box(0.012, 0.008, TTD_140_BUSTLE_EXTENSION_M - 0.08), x, T.roofY + 0.002, ez);
  P.add('turretDark', box(0.80, 0.34, 0.012), 0, 0.50 + lift, T.rearRoofZ + 0.03);
  for (const s of [-1, 1] as const) P.add('turretDark', box(0.04, 0.10, 0.04), s * 0.30, 0.50 + lift, T.rearRoofZ - 0.005);
}
