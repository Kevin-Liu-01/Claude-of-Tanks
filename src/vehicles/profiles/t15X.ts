// T-15 Armata heavy IFV (Kevin, 2026-12-14: "redesign the kurganets 25 and add the t15 armata", shipping in 285;
// then, on the first stills: "make them look a lot more accurate look at more reference and our local model").
//
// The Army-2018 configuration with the 57 mm Kinzhal module (kinzhal.ts; Kevin 12-14: "give t15 a better gun and
// turret"), in place of the 2015 parade's 30 mm Bumerang-BM. Built at true size (metres, hull frame).
// Frame: bow +Z, up +Y, +X the vehicle's LEFT (vehicleSide.ts); the hull group is the world frame at rest.
//
// Stations (r2) are measured off the near-orthographic 2015 rehearsal side photograph (Commons `4mayrehearsal_03.jpg`,
// Vitaly V. Kuzmin, CC BY-SA 4.0) at 126.6 px/m, the scale its seven road wheels give at the T-14's 0.82 m pitch, and
// checked against the Alabino head-on view (`T-15_in_Alabino_frontview.jpg`); docs/references/tanks/t15_armata.md.
//
// Hull: 9.6 m; a flat roof at 2.27 m from the stern to z 0.85 over the crew and troops, a 0.3 m break ahead of the crew
// hatches, then the long shallow engine deck running down to a chisel beak whose edge stands at 1.34 m across the full
// width (r3: stations checked by overlaying the build's orthographic outline on the rehearsal photograph). The module rides a short pedestal
// 2.4 m behind the hull's middle. Sides, outboard of the hull wall: at the rear two tiers of four bolted panels up to
// 2.12 m with a chamfered box behind them; at the middle one tier of four to 1.72 m with the hull wall standing bare
// above it; at the front seven outward-tilted hinged flaps over a row of flat panels, closing into the beak; under all
// of them a hinged strip from 0.50 to 0.86 m that leaves the road wheels' lower halves in view. Running gear: the
// Armata's seven road wheel stations on the fleet's eastern IFV track (the Kurganets-25's shoe and rollers), the sprocket
// at the FRONT under the beak.
// Afghanit: radar panels on the roof's four corners, a hard-kill bank a side on the ledge above the middle panels, four
// soft-kill launchers. No T-14 file is imported or edited.
import * as THREE from 'three';
import { KIT, FITTINGS } from './kit.ts';
import { sectionSolid, type SectionPoint } from './sectionSolid.ts';
import { mount } from './fittingMount.ts';
import { moldedBox } from '../accessoryPrimitives.ts';
import { mirrorX } from '../runningGearPrimitives.ts';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import { buildFleetTrackShoe } from './abramsSourceXTrackShoe.ts';
import { buildKinzhal } from './kinzhal.ts';
import { afghanitHardKillBank, afghanitRadar, afghanitSoftKill } from './afghanitKit.ts';
import type { RunningGearConfig, TankBuilderPort } from '../tankFactoryCore.ts';

const { box, cylX, cylY, cylZ, xform } = KIT;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * Math.min(1, Math.max(0, t));

/** The hull's stations (metres, hull frame). The ring is the module's (russiaIfvSpecs.ts T15_FRAME mirrors it). */
export const T15_HULL = Object.freeze({
  sternZ: -4.80, noseZ: 4.80, belly: 0.45, tubHalfW: 1.00,
  /** the hull wall behind the skirts (r5: 6 cm out with the skirt, which it carries), the roof's chamfered edge, the
   * sponson floor over the track */
  sideX: 1.68, roofEdgeX: 1.50, sponsonY: 1.22,
  /** the flat roof, where it breaks down ahead of the crew hatches, the break's foot (r3: the rehearsal photograph's
   * outline overlay put the engine deck 0.2-0.3 m under r2's; r8, the critic's third round: the break is a 0.1 m step,
   * the deck about 2.12 m at z 1.5 falling to 1.80 m at z 4.0), the deck's foot at the beak and the beak's edge */
  roofY: 2.27, deckZ: 0.85, stepZ: 1.05, stepY: 2.17, beakZ: 4.10, beakY: 1.78, noseY: 1.34,
  /** the lower glacis: the beak's edge back down to the belly (r5, the critic: the undercut runs back to z 3.45, so the
   * front sprocket shows under the nose as the 2015 photographs show it) */
  chinZ: 3.45,
  /** the side armour's outer faces: the panels, the front flaps' lower edge, the recessed lower strip and the recessed
   * front panels under the flaps, the panels' inner face (r5: the T-15 stands 3.80 m over the flaps; the panels sit
   * 1.5 cm outboard of the track as the T-14's skirt boxes do, not 0.3 m) */
  panelOut: 1.86, flapOut: 1.90, stripOut: 1.80, frontPanelOut: 1.79, panelIn: 1.69,
  /** the side armour's bands: the lower strip's foot, the panels' foot, the middle tier's top (the roof ledge the
   * hard-kill banks stand on), the rear tiers' break and top (r5, the critic off the rehearsal side photograph: the skirt
   * ends at 0.63 m, the armour boxes at 0.95 m, the ledge at 1.94 m) */
  stripBottom: 0.63, panelBottom: 0.95, midTop: 1.94, rearBreak: 1.60, rearTop: 2.12,
  /** where the rear, middle and front sections meet along z */
  rearZ0: -3.86, rearZ1: -1.62, frontZ0: 1.26,
  ring: Object.freeze({ y: 2.46, z: -2.38 }),
});
const H = T15_HULL;

function roofY(z: number): number {
  if (z <= H.deckZ) return H.roofY;
  if (z <= H.stepZ) return lerp(H.roofY, H.stepY, (z - H.deckZ) / (H.stepZ - H.deckZ));
  if (z <= H.beakZ) return lerp(H.stepY, H.beakY, (z - H.stepZ) / (H.beakZ - H.stepZ));
  return lerp(H.beakY, H.noseY, (z - H.beakZ) / (H.noseZ - H.beakZ));
}
/** The front flaps' top hinge and outer foot along z (r4): the hinge 8 cm under the deck edge, the flaps 0.46 m deep (r5),
 * so the row runs up to the deck as the 2015 parade photographs show it (the prow's continuous chamfer). */
const flapTopAt = (z: number): number => roofY(z) - 0.08;
const flapBotAt = (z: number): number => flapTopAt(z) - 0.46;
function bellyY(z: number): number {
  // (r10, the critic's fifth round off the 4 May side photograph: one lower plate about 27 degrees from the beak's edge to
  // (3.90, 0.85), a flat underside at 0.85 back to z 3.55, then the floor; nothing under 0.78 m ahead of 3.55, so the
  // front sprocket shows)
  if (z > 3.90) return lerp(0.85, H.noseY - 0.08, (z - 3.90) / (H.noseZ - 3.90));
  if (z > 3.55) return 0.85;
  if (z > H.chinZ) return lerp(H.belly, 0.85, (z - H.chinZ) / (3.55 - H.chinZ));
  // (r8, the critic's third round: the hull's lower edge rises behind the last road wheel, so the idler shows)
  if (z < -3.75) return lerp(H.belly, 0.86, (-3.75 - z) / 0.70);
  if (z > H.chinZ) return lerp(H.belly, H.noseY - 0.08, (z - H.chinZ) / (H.noseZ - H.chinZ));
  return H.belly;
}
/** The engine deck's and the beak plate's pitches (positive: the face runs down toward the bow). */
const STEP_RX = Math.atan2(H.roofY - H.stepY, H.stepZ - H.deckZ);
const DECK_RX = Math.atan2(H.stepY - H.beakY, H.beakZ - H.stepZ);
const BEAK_RX = Math.atan2(H.beakY - H.noseY, H.noseZ - H.beakZ);

/** The middle section's upper wall stands in from the side panels' top (r5): the ledge the hard-kill banks stand on. */
const LEDGE = Object.freeze({ z0: -1.61, z1: 0.78, inset: 0.20 });
const ledgeInset = (z: number): number => (z >= LEDGE.z0 - 1e-6 && z <= LEDGE.z1 + 1e-6 ? LEDGE.inset : 0);

function hullRing(z: number): SectionPoint[] {
  const roof = roofY(z), belly = bellyY(z);
  const spon = Math.max(belly + 0.03, Math.min(H.sponsonY, roof - 0.06));
  const edge = Math.max(spon + 0.03, roof - 0.12);
  // the ledge: the wall steps in at the middle panels' top (every station carries the step's two points, so the loft's
  // rings match; outside the middle section the step has no width)
  const inset = ledgeInset(z), wall = H.sideX - inset;
  const ledgeY = Math.max(spon + 0.006, Math.min(H.midTop, edge - 0.018));
  const half: SectionPoint[] = [[H.tubHalfW, belly], [H.tubHalfW, spon], [H.sideX, spon], [H.sideX, ledgeY],
    [wall - 0.012, ledgeY + 0.012], [wall - 0.012, edge], [Math.min(H.roofEdgeX, wall - 0.072), roof]];
  const right = half.map(([x, y]) => [-x, y] as SectionPoint).reverse();
  return [[-H.tubHalfW, belly], ...half, ...right.slice(0, -1)];
}

function addHullCore(P: TankBuilderPort): void {
  P.add('hull', sectionSolid([H.sternZ, -4.45, -3.75, LEDGE.z0 - 0.02, LEDGE.z0, LEDGE.z1, LEDGE.z1 + 0.02, H.deckZ, H.stepZ,
    H.chinZ, 3.55, 3.90, H.beakZ, H.noseZ].map((z) => ({ z, ring: hullRing(z) })), { sideQuadDiagonal: 'convex' }));
  // (r5: no plinth; the module's own collar stands on the roof, narrower than its body, the critic's second round)
  P.hullG.userData.t15HullReceipt = Object.freeze({ revision: 't15-armata-285-r11', ...H, ring: { ...H.ring } });
}

/** A part laid on the roof, the engine deck or the beak plate at (x, z), `lift` off the face. */
function onDeck(P: TankBuilderPort, bucket: string, g: THREE.BufferGeometry, x: number, z: number, lift: number,
  ry = 0): void {
  const rx = z > H.beakZ ? BEAK_RX : z > H.stepZ ? DECK_RX : z > H.deckZ ? STEP_RX : 0;
  const c = Math.cos(rx), s = Math.sin(rx);
  P.addEquipment(bucket, g, x, roofY(z) + c * lift, z + s * lift, rx, ry, 0);
}

function addFront(P: TankBuilderPort): void {
  const q = P.q !== false;
  // the beak plate: the headlights in their guards at its outer corners, a splash strip on the edge
  for (const side of [-1, 1]) {
    // (r4: proud boxes on the edge's corners, their two lamps looking forward, as the parade photographs show them)
    const hy = roofY(4.62) + 0.07, hz = 4.62;
    P.addEquipment('hullDetail', moldedBox(0.36, 0.15, 0.20, 0.02, 1), side * 1.24, hy, hz);
    P.addEquipment('hullDark', box(0.30, 0.10, 0.012), side * 1.24, hy, hz + 0.101);
    for (const dx of [-0.075, 0.075]) {
      P.addEquipment('hullGlass', markVehicleNightLens(box(0.11, 0.07, 0.012), 'headlight'), side * 1.24 + dx, hy, hz + 0.108);
    }
    P.addEquipment('hullDetail', box(0.40, 0.025, 0.04), side * 1.24, hy + 0.09, hz + 0.08);
  }
  P.addEquipment('hullDetail', box(3.10, 0.05, 0.05), 0, H.noseY, H.noseZ - 0.01);
  // (r5: the lower glacis is bare; r4's towing eyes and stowed bar had no photograph behind them, the critic)
  // the exhaust on the engine deck's RIGHT (-X) edge (r4: the flaps now reach the deck edge): its louvred grille
  // (r8: a low plate with three slats, no black ladder, the critic's third round)
  onDeck(P, 'hullDetail', moldedBox(0.36, 0.02, 0.86, 0.01, 1), -1.18, 2.70, 0.010);
  if (q) for (const z of [2.50, 2.70, 2.90]) onDeck(P, 'hullDark', box(0.28, 0.006, 0.012), -1.18, z, 0.021);
}

function addDecks(P: TankBuilderPort): void {
  const q = P.q !== false;
  // the engine deck (r4, the 2015 parade photographs): one broad smooth plate, its bolted seams across and along it, two
  // low access plates, a narrow intake louvre at its rear edge behind the break and the tow cable down its left edge
  // (r8: seams as raised welds, not drawn black lines, the critic's third round)
  for (const z of [1.95, 2.85, 3.70]) onDeck(P, 'hullDetail', box(2.70, 0.006, 0.012), 0, z, 0.003);
  for (const x of [-0.70, 0.70]) onDeck(P, 'hullDetail', box(0.012, 0.006, 2.30), x, 2.80, 0.003);
  onDeck(P, 'hullDetail', moldedBox(1.10, 0.025, 0.70, 0.02, 1), 0, 2.40, 0.012);
  onDeck(P, 'hullDetail', moldedBox(0.60, 0.025, 0.46, 0.02, 1), -1.05, 3.55, 0.012);
  onDeck(P, 'hullDetail', box(2.20, 0.006, 0.012), 0, 1.42, 0.003);
  if (q) for (const x of [-1.30, 1.30]) for (const z of [1.50, 2.40, 3.30]) onDeck(P, 'hullDetail', cylY(0.02, 0.02, 0.02, 6), x, z, 0.01);
  // the tow cable along the deck's left edge in the hull's paint (r9, the critic's fourth round off the 9 May photograph;
  // r8's black hose across the deck read as a toy), its two clamps
  const cable = new THREE.CatmullRomCurve3([[1.50, 3.80], [1.52, 2.60], [1.50, 1.30]]
    .map(([x, z]) => new THREE.Vector3(x, roofY(z) + 0.02, z)), false, 'centripetal');
  P.addEquipment('hullDetail', new THREE.TubeGeometry(cable, q ? 20 : 8, 0.022, 6, false), 0, 0, 0);
  for (const z of [1.70, 3.40]) onDeck(P, 'hullDetail', box(0.08, 0.03, 0.05), 1.51, z, 0.02);
  // the three crew hatches in a row on the roof's front, each with its periscope block ahead of it
  for (const x of [-0.62, 0, 0.62]) {
    P.addHatch('hull', moldedBox(0.52, 0.04, 0.56, 0.04, 2), x, H.roofY + 0.02, 0.42);
    P.addEquipment('hullDetail', box(0.18, 0.08, 0.10), x, H.roofY + 0.04, 0.82);
    P.addEquipment('hullGlass', box(0.13, 0.035, 0.012), x, H.roofY + 0.055, 0.875);
    if (q) P.addEquipment('hullDark', cylY(0.03, 0.03, 0.03, 8), x + 0.18, H.roofY + 0.05, 0.22);
  }
  // the roof plate between the crew hatches and the module
  P.addEquipment('hullDetail', box(1.90, 0.02, 0.60), 0, H.roofY + 0.01, -0.55);
  // the troop hatches behind the module, grab rails beside them, lifting eyes on the roof corners (the whips are the
  // module's, profiles/kinzhal.ts, as the photographs show them)
  for (const side of [-1, 1]) {
    P.addHatch('hull', moldedBox(0.56, 0.035, 0.66, 0.05, 2), side * 0.52, H.roofY + 0.017, -4.12);
    P.addEquipment('hullDetail', cylZ(0.014, 0.70, 8), side * 1.02, H.roofY + 0.07, -4.12);
    for (const z of [-4.42, -3.82]) P.addEquipment('hullDetail', cylY(0.012, 0.012, 0.07, 6), side * 1.02, H.roofY + 0.035, z);
    for (const z of [0.25, -4.62]) KIT.liftEye(P, 'hullDetail', side * 1.32, H.roofY, z);
  }
}

/** One left-side (+X) solid lofted along z: stations [z, ring]. */
function loft(stations: readonly (readonly [number, SectionPoint[]])[]): THREE.BufferGeometry {
  return sectionSolid(stations.map(([z, ring]) => ({ z, ring })));
}
const slab = (x0: number, x1: number, y0: number, y1: number): SectionPoint[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

function addSides(P: TankBuilderPort): void {
  const q = P.q !== false;
  const GAP = 0.024;   // (r10: the joints read as shadowed gaps, the critic's sixth round)
  const cols = (z0: number, z1: number, n: number) => Array.from({ length: n }, (_, i) =>
    [z0 + (z1 - z0) * i / n + GAP / 2, z0 + (z1 - z0) * (i + 1) / n - GAP / 2] as const);
  for (const side of [-1, 1]) {
    const add = (g: THREE.BufferGeometry) => P.addExternalArmor('hull', side < 0 ? mirrorX(g) : g);
    const bolt = (x: number, y: number, z: number) => { if (q) P.addEquipment('hullDetail', cylX(0.018, 0.014, 6), side * x, y, z); };
    // the rear section: two tiers of four panels, and behind them the stern's upper box and its chamfered lower box
    for (const [y0, y1] of [[H.panelBottom, H.rearBreak], [H.rearBreak, H.rearTop]] as const) {
      for (const [z0, z1] of cols(H.rearZ0, H.rearZ1, 4)) {
        add(loft([z0, z1].map((z) => [z, slab(H.panelIn, H.panelOut, y0 + GAP / 2, y1 - GAP / 2)] as const)));
        for (const z of [z0 + 0.07, z1 - 0.07]) bolt(H.panelOut + 0.004, y1 - 0.07, z);
      }
    }
    add(loft([[H.sternZ + 0.02, slab(H.panelIn, H.panelOut + 0.02, 1.84, H.roofY - 0.04)],
      [H.rearZ0 - GAP, slab(H.panelIn, H.panelOut + 0.02, 1.84, H.roofY - 0.04)]]));
    add(loft([[-4.58, slab(H.panelIn, H.panelOut, 1.00, 1.45)], [-4.40, slab(H.panelIn, H.panelOut, 1.00, 1.70)],
      [H.rearZ0 - GAP, slab(H.panelIn, H.panelOut, 1.00, 1.70)]]));
    // the middle section: one tier of four panels; the hull wall stands bare above it
    for (const [z0, z1] of cols(H.rearZ1, H.frontZ0, 4)) {
      add(loft([z0, z1].map((z) => [z, slab(H.panelIn, H.panelOut, H.panelBottom + GAP / 2, H.midTop)] as const)));
      if (q) for (const z of [z0 + 0.10, z1 - 0.10]) {
        P.addEquipment('hullDetail', box(0.03, 0.14, 0.05), side * (H.panelOut + 0.012), H.midTop - 0.18, z);
        P.addEquipment('hullDetail', box(0.03, 0.14, 0.05), side * (H.panelOut + 0.012), H.panelBottom + 0.14, z);
      }
    }
    // the front section: seven hinged flaps tilted out over a row of flat panels recessed 11 cm under them (the shadowed
    // lower side of the photographs), closing into the beak
    for (const [z0, z1] of cols(H.frontZ0, H.beakZ, 7)) {
      const ring = (z: number): SectionPoint[] => [[H.panelIn, flapBotAt(z)], [H.flapOut, flapBotAt(z)],
        [H.panelOut - 0.04, flapTopAt(z)], [H.panelIn, flapTopAt(z)]];
      add(loft([z0, z1].map((z) => [z, ring(z)] as const)));
      if (q) for (const z of [z0 + 0.09, z1 - 0.09]) {
        P.addEquipment('hullDetail', cylZ(0.022, 0.08, 8), side * (H.panelOut - 0.03), flapTopAt(z) - 0.015, z);
      }
    }
    add(loft([[H.beakZ + GAP / 2, [[1.40, flapBotAt(H.beakZ)], [H.flapOut, flapBotAt(H.beakZ)],
      [H.panelOut - 0.04, flapTopAt(H.beakZ) - 0.01], [1.40, flapTopAt(H.beakZ) - 0.01]]], [H.noseZ - 0.02, [[1.40, H.noseY - 0.05], [1.66, H.noseY - 0.05], [1.62, H.noseY + 0.02],
      [1.40, H.noseY + 0.02]]]]));
    for (const [z0, z1] of cols(H.frontZ0, 4.18, 4)) {
      // (r8, the critic's third round: a vertical band flush under the flaps' foot; r5's lean read as an open mouth)
      const ring = (z: number): SectionPoint[] =>
        slab(H.panelIn, H.panelOut, lerp(H.panelBottom, 1.10, (z - 3.72) / 0.46) + GAP / 2, flapBotAt(z) - 0.005);
      add(loft((z1 > 3.72 && z0 < 3.72 ? [z0, 3.72, z1] : [z0, z1]).map((z) => [z, ring(z)] as const)));
    }
    // the lower strip: hinged plates over the wheels' upper halves, recessed 6 cm under the panels, their ends chamfered up
    for (const [z0, z1] of cols(H.rearZ0, 3.54, 7)) {
      const lo = (z: number) => z > 3.30 ? lerp(H.stripBottom, 0.82, (z - 3.30) / 0.24)
        : z < -3.62 ? lerp(0.74, H.stripBottom, (z + 3.86) / 0.24) : H.stripBottom;
      const zs = [z0, ...[-3.62, 3.30].filter((z) => z > z0 + 0.02 && z < z1 - 0.02), z1];
      add(loft(zs.map((z) => [z, slab(H.panelIn + 0.01, H.stripOut, lo(z), H.panelBottom - GAP / 2)] as const)));
      if (q) for (const z of [z0 + 0.12, z1 - 0.12]) {
        P.addEquipment('hullDetail', cylZ(0.024, 0.09, 8), side * (H.stripOut - 0.01), H.panelBottom - 0.01, z);
      }
    }
    // the rear mudflap behind the idler
    P.hangMudguard('t15-rear-flap-' + side, 'hullRubber', box(0.56, 0.42, 0.02), side * 1.34, 1.06, H.sternZ - 0.03);
  }
  P.decal('hull', 'number', P.spec.visual.number || '', 0.30, [H.panelOut + 0.012, 1.86, -2.20], Math.PI / 2);
  P.decal('hull', 'number', P.spec.visual.number || '', 0.30, [-(H.panelOut + 0.012), 1.86, -2.20], -Math.PI / 2);
}

function addStern(P: TankBuilderPort): void {
  const z = H.sternZ;
  // the powered ramp, the door in its left half, the hinge at its foot
  P.addHatch('hull', box(1.80, 1.36, 0.08), 0, 1.50, z - 0.04);
  // (r8: the door is a plate with its seam, not a black hole, the critic's third round)
  P.addEquipment('hullDetail', moldedBox(0.60, 1.04, 0.02, 0.01, 1), 0.44, 1.56, z - 0.085);
  P.addEquipment('hullDark', box(0.14, 0.10, 0.012), 0.44, 1.92, z - 0.096);
  P.addEquipment('hullDetail', cylX(0.05, 1.70, 10), 0, 0.84, z - 0.05);
  for (const side of [-1, 1]) {
    // armoured stowage either side of the ramp with the tail lights high on the corners and the towing eyes low
    // (r10: wide enough to meet the ramp's edge, no dark slot between them, the critic's fifth round)
    P.add('hull', box(0.74, 1.10, 0.10), side * 1.29, 1.55, z - 0.05);
    mount(P, 'hull', FITTINGS.lightCluster({ mats: P.mats, pods: 2, spacing: 0.11, r: 0.038, lens: 'dark',
      nightKind: 'marker', seed: 6430 + side }), side * 1.40, 2.12, z - 0.04, [0, Math.PI, 0]);
    P.addEquipment('hullDark', xform(KIT.torus(0.065, 0.02, 12), 0, 0, 0, Math.PI / 2, 0, 0), side * 0.98, 0.92, z - 0.02);
  }
}

function addAfghanit(P: TankBuilderPort): void {
  for (const side of [-1, 1]) {
    // radar panels on the roof's four corners, faced out over the quarters
    afghanitRadar(P, 'hull', side * 1.32, H.roofY, 0.70, side * 0.70, { w: 0.40, h: 0.26 });
    afghanitRadar(P, 'hull', side * 1.32, H.roofY, -4.42, side * (Math.PI - 0.70), { w: 0.40, h: 0.26 });
    // two hard-kill banks (r5, the critic off the rehearsal photographs: on the roof ledge at 1.94 m, z -0.45..0.55, and
    // on the deck's edge at z 1.5-2.3, inboard of the armour's face), their heavy tubes aimed out, forward and up
    // (the row runs along the side, so the bank stays inside the flaps' 3.80 m; r5, the critic's second round: the tubes
    // lie nearly flat, aimed out and forward, as both 2015 photographs show them)
    // (r8, the critic's third round: the tubes lie level one behind another along the edge, three on the ledge turned
    // out about 27 degrees, two on the deck edge about 12 degrees; muzzles at z -0.24/0.12/0.49 and 1.76/2.33)
    // the stowage box on the ledge behind bank A (r10, the critic off the 4 May side photograph: z -1.07..-0.56, up to 2.28 m)
    P.addEquipment('hullDetail', moldedBox(0.18, 2.28 - H.midTop, 0.51, 0.02, 1), side * 1.58, (2.28 + H.midTop) / 2, -0.815);
    // (r9, the critic's fourth round: both rows sit low, bank A's axes about 1.98 m on the ledge, bank B's on the flaps'
    // shelf outboard of the deck edge, no posts)
    afghanitHardKillBank(P, 'hull', side * 1.62, H.midTop - 0.04, -0.01, side * 0.48,
      { count: 3, rowZ: 0.365, r: 0.075, len: 0.30, elev: 0 });
    afghanitHardKillBank(P, 'hull', side * 1.74, flapTopAt(1.905) - 0.08, 1.905, side * 0.21,
      { count: 2, rowZ: 0.57, r: 0.075, len: 0.30, elev: 0 });
    // soft-kill launchers: on the engine deck's front corners and the roof's rear corners (the rear pair at z -4.05, clear
    // of the turret's foot by the turret-deck gate's 0.30 m prop margin and the ring-zone guard: at -3.70 they stood 0.16 m
    // over the bustle's foot 0.27 m out, fleetPassDefault turretDeck, 285; -4.00 is the first clear step of a 5 cm sweep)
    afghanitSoftKill(P, 'hull', side * 1.24, roofY(3.60), 3.60, side * 0.40);
    afghanitSoftKill(P, 'hull', side * 1.30, H.roofY, -4.05, side * (Math.PI - 0.40));
  }
}

/** The running gear in the fleet's eastern IFV language (r12, Kevin 12-14: "we should take more inspiration from our
 * existing ifvs"): the Kurganets-25's track shoe, pattern and return rollers on the Armata's seven wheel stations, the
 * sprocket at the FRONT under the beak, the idler at the rear. */
const T15_GEAR: RunningGearConfig = {
  style: 'rubber', trackPattern: 'eastern-ifv',
  wheelR: 0.3385, wheelW: 0.46, wheelY: 0.4255,
  wheelZs: [-2.98, -2.10, -1.28, -0.47, 0.33, 1.14, 1.95],
  xc: 1.40, trackW: 0.55, trackTh: 0.040,
  trackShoeDimensions: { padHeight: 0.034, grouserHeight: 0.008, webHeight: 0.026, hornHeight: 0.08, pinRadius: 0.014 },
  trackShoeBuilder: buildFleetTrackShoe,
  sprocket: { z: 3.30, y: 0.78, r: 0.30, trackR: 0.29, toothTipRadiusM: 0.345 },
  idler: { z: -4.10, y: 0.85, r: 0.27, trackR: 0.25 },
  rollers: [-2.54, -0.875, -0.07, 1.545].map((z) => ({ z, y: 0.89, r: 0.105 })),
  rollerR: 0.105, topY: 1.085, botY: 0.040, paintedEnds: true,
  coveredTop: true, arms: true, dedupeLoopPoints: true, fitLoadedRun: true,
};

export function buildT15X(P: TankBuilderPort): void {
  P.hullG.position.set(0, 0, 0);
  P.turretG.position.set(0, H.ring.y, H.ring.z);
  addHullCore(P);
  P.gear = KIT.buildRunningGear(P, { ...T15_GEAR, wheelZs: [...T15_GEAR.wheelZs], rollers: T15_GEAR.rollers?.map((r) => ({ ...r })),
    trackShoeDimensions: { ...T15_GEAR.trackShoeDimensions }, sprocket: { ...T15_GEAR.sprocket }, idler: { ...T15_GEAR.idler } });
  addFront(P);
  addDecks(P);
  addSides(P);
  addStern(P);
  addAfghanit(P);
  buildKinzhal(P);
  P.additionalShadowSources = { hull: ['hullExternalArmor', 'hullHatch'] };
}

export const T15_X_PROFILES = {
  t15_armata: { build: buildT15X },
} as const;
